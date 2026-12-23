// =============================================
// CARRITO DAVIERCELL - el pedido se cierra por WhatsApp
// Usa SUPABASE_URL y SUPABASE_KEY definidas en app.js
// En localStorage ("dc-carrito") solo guarda codigo y cantidad de cada producto. Los datos de entrega van en la
// cuenta del cliente o, sin cuenta, solo en esta visita (sessionStorage). Pasos: carrito > datos > pedido PED-xxxx.
// =============================================
(function () {
  'use strict';
  if (typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_KEY === 'undefined') return;

  const WHATSAPP = '573205972997';
  const CLAVE = 'dc-carrito';
  const AVISO = 'dc-carrito-aviso';
  const MAX_ITEMS = 12;          // limite para que el mensaje de WhatsApp (con los datos del cliente) no se haga demasiado largo
  const MAX_CANT = 10;
  const ENVIO_GRATIS = 400000;   // mismo valor que el beneficio de la tienda (Cartagena)
  // Pedido minimo para ENVIOS FUERA DE CARTAGENA. En Cartagena se vende cualquier monto, y recoger en el
  // taller tampoco tiene minimo. El carrito pregunta "¿Donde recibes tu pedido?" (ver preguntaEntrega); si el
  // pedido va a otra ciudad y no llega al minimo, no deja enviarlo y ofrece "Prefiero recoger en tienda".
  // Mismo valor en tienda.js (ficha del producto) e index.htm (aviso de la tienda y beneficios).
  const MINIMO_ENVIO = 40000;
  const API = SUPABASE_URL + '/rest/v1/';
  const HEADERS = { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY };
  const RE_COD = /^[A-Za-z0-9-]{3,24}$/;
  const RE_CANJE = /^DC-[A-Z2-9]{5}$/;   // codigo de canje de "Bajale el precio" (SQL 20)
  const peso = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
  const SIN_FOTO = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#e9eef6"/>' +
    '<rect x="40" y="22" width="40" height="76" rx="7" fill="none" stroke="#9db4d6" stroke-width="4"/>' +
    '<circle cx="60" cy="88" r="3" fill="#9db4d6"/></svg>');

  let items = leer();
  let seccion = 'inicio';
  let fab = null, badge = null, carritoFranja = null, numFranja = null, franjaVisible = false, drawer = null, panel = null, cuerpo = null, pie = null, toastEl = null;
  let ultimoFoco = null, temporizadorToast = null, temporizadorVaciar = null, confirmaVaciar = false;

  // ---------- utilidades ----------
  function el(tag, clase, texto) {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    // Traductor del navegador: precios ($ 18.000) y marcas se dejan tal cual
    if ((texto !== undefined && String(texto).trim().charAt(0) === '$') || (clase && clase.indexOf('marca') !== -1)) e.translate = false;
    return e;
  }
  function icono(clases) { const i = el('i', clases); i.setAttribute('aria-hidden', 'true'); return i; }
  // Dibujo del carrito de DAVIERCELL (img/carrito.webp)
  function imgCarrito() {
    const i = document.createElement('img');
    i.src = '/img/carrito.webp';
    i.alt = '';
    i.width = 260;
    i.height = 240;
    i.className = 'cx-ico';
    i.decoding = 'async';
    i.draggable = false;
    return i;
  }
  function chipCarrito(extra) {
    const c = el('span', 'cx-chip' + (extra ? ' ' + extra : ''));
    c.appendChild(imgCarrito());
    return c;
  }
  function urlSegura(u) { return typeof u === 'string' && /^https:\/\//i.test(u) && u.length < 400; }
  function entero(n, min, max) {
    n = parseInt(n, 10);
    if (!isFinite(n)) n = min;
    return Math.max(min, Math.min(max, n));
  }
  function plural(n, uno, varios) { return n === 1 ? uno : varios; }

  // ---------- almacenamiento ----------
  function leer() {
    try {
      const raw = JSON.parse(localStorage.getItem(CLAVE) || '[]');
      if (!Array.isArray(raw)) return [];
      const vistos = {};
      const out = [];
      raw.forEach(function (x) {
        if (!x || typeof x.c !== 'string' || !RE_COD.test(x.c) || vistos[x.c] || out.length >= MAX_ITEMS) return;
        const p = Number(x.p);
        if (!isFinite(p) || p <= 0 || p > 100000000) return;
        vistos[x.c] = 1;
        const it = { c: x.c, q: entero(x.q, 1, MAX_CANT), n: String(x.n || x.c).slice(0, 120), p: Math.round(p), i: urlSegura(x.i) ? x.i : '', d: x.d !== false, o: x.o === true };
        // Precio de "Bajale el precio" (campanas.js, SQL 20): codigo de canje, precio normal y 1 sola unidad
        if (typeof x.r === 'string' && RE_CANJE.test(x.r) && Number(x.b) > p) { it.r = x.r; it.b = Math.round(Number(x.b)); it.q = 1; }
        out.push(it);
      });
      return out;
    } catch (e) { return []; }
  }
  function guardar() {
    try { localStorage.setItem(CLAVE, JSON.stringify(items)); } catch (e) { /* sin almacenamiento: el carrito vive solo en esta visita */ }
  }

  // ---------- calculos ----------
  function disponibles() { return items.filter(function (x) { return x.d; }); }
  function unidades() { return disponibles().reduce(function (s, x) { return s + x.q; }, 0); }
  function total() { return disponibles().reduce(function (s, x) { return s + x.p * x.q; }, 0); }

  // ---------- entrega: el cliente elige donde recibe el pedido ----------
  // 'cartagena' (sin minimo), 'fuera' (minimo MINIMO_ENVIO) o 'taller' (recoge en el taller, sin minimo).
  // Lo que importa es A DONDE VA el pedido, no donde esta la persona. Si aun no ha elegido, se sugiere segun la
  // ciudad de su cuenta (sin guardarla); cuando elige, se recuerda en localStorage "dc-entrega" (solo esa palabra).
  const CLAVE_ENTREGA = 'dc-entrega';
  const ENTREGAS = ['cartagena', 'fuera', 'taller'];
  let entregaElegida = leerEntrega();
  function leerEntrega() {
    try { const v = localStorage.getItem(CLAVE_ENTREGA); return ENTREGAS.indexOf(v) !== -1 ? v : null; } catch (e) { return null; }
  }
  function elegirEntrega(v) {
    if (ENTREGAS.indexOf(v) === -1) return;
    entregaElegida = v;
    try { localStorage.setItem(CLAVE_ENTREGA, v); } catch (e) { /* sin almacenamiento: vale solo para esta visita */ }
  }
  // Ciudad de la cuenta: 'cartagena', 'fuera' o null (sin dato)
  function ciudadCuenta() {
    const dc = datosCuenta();
    if (!dc || !dc.ciudad) return null;
    const c = String(dc.ciudad).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return /cartagena|cartajena|ctg/.test(c) ? 'cartagena' : 'fuera';
  }
  function entrega() { return entregaElegida || ciudadCuenta(); }
  // Envio a otra ciudad por debajo del minimo: no se puede enviar todavia
  function faltaMinimo() { return entrega() === 'fuera' && total() < MINIMO_ENVIO; }
  // Lo que cuenta para el regalo gratis (campanas.js): sin productos en oferta; los retos cuentan a su precio
  function ctxCampanas() {
    const d = disponibles();
    return {
      base: d.filter(function (x) { return !x.o; }).reduce(function (s, x) { return s + x.p * x.q; }, 0),
      excluidos: d.some(function (x) { return x.o; })
    };
  }
  function evento(accion, d) {
    document.dispatchEvent(new CustomEvent('daviercell:carrito', { detail: Object.assign({ accion: accion }, d || {}) }));
  }

  // ---------- agregar / quitar ----------
  // extra (opcional, de campanas.js): { reto: 'DC-XXXXX', precio: precio del reto, base: precio normal }
  function agregar(p, boton, extra) {
    if (!p || typeof p.codigo !== 'string' || !RE_COD.test(p.codigo)) return;
    if (p.disponible === false) { avisar('Producto agotado', 'Este producto no se puede agregar por ahora.', null, 'alerta'); return; }
    // Se compra sin cuenta (los datos se piden en el paso 2 del carrito). Solo el precio de "Bajale el precio" es de
    // una cuenta: si aun no tiene sus datos completos, primero los completa (y se le pide tocar «Comprar» otra vez).
    if (extra && extra.reto && window.DCCuenta && window.DCCuenta.activo() && !window.DCCuenta.listo()) {
      window.DCCuenta.pedirRegistro(null);
      avisar('Completa tus datos de entrega', 'Luego vuelve a tocar «Comprar» en tu reto para llevarlo a tu precio.', null, 'alerta');
      return;
    }
    const conReto = !!(extra && RE_CANJE.test(extra.reto || '') && Number(extra.precio) > 0 && Number(extra.base) > Number(extra.precio));
    const precio = conReto ? Math.round(Number(extra.precio)) : precioVigente(p);
    if (!isFinite(precio) || precio <= 0) return;
    const nombre = String(p.nombre || p.codigo).slice(0, 120);
    let it = items.filter(function (x) { return x.c === p.codigo; })[0];

    if (it && conReto) {
      // El precio del reto vale para 1 unidad: la linea pasa a ese precio
      it.r = extra.reto; it.b = Math.round(Number(extra.base)); it.q = 1; it.d = true;
    } else if (it && it.r) {
      avisar('Ya está con tu precio de reto', 'El precio de «Bájale el precio» vale para 1 unidad. Si quieres más unidades, pídelas en el mensaje de WhatsApp.', { texto: 'Ver carrito', fn: abrir }, 'alerta');
      return;
    } else if (it) {
      if (it.q >= MAX_CANT) { avisar('Máximo por producto', 'Puedes pedir hasta ' + MAX_CANT + ' unidades de cada producto.', null, 'alerta'); return; }
      it.q += 1;
      it.d = true;
    } else {
      if (items.length >= MAX_ITEMS) {
        avisar('Tu carrito está lleno', 'Envía este pedido por WhatsApp y luego haz otro (máximo ' + MAX_ITEMS + ' productos por pedido).', { texto: 'Ver carrito', fn: abrir }, 'alerta');
        return;
      }
      const img = (p.imagenes || []).filter(urlSegura)[0] || '';
      it = { c: p.codigo, q: 1, n: nombre, p: precio, i: img, d: true };
      if (conReto) { it.r = extra.reto; it.b = Math.round(Number(extra.base)); }
      items.push(it);
    }
    it.p = precio;
    it.o = !conReto && enOfertaVigente(p);
    guardar();
    actualizar(true);
    const n = unidades();
    avisar('Agregado al carrito: ' + nombre,
      'Tienes ' + n + ' ' + plural(n, 'producto pendiente', 'productos pendientes') + ' en tu carrito. ¡Termina tu pedido por WhatsApp!',
      { texto: 'Ver carrito', fn: abrir });
    if (boton) {
      boton.classList.add('agregado');
      setTimeout(function () { boton.classList.remove('agregado'); }, 1300);
    }
    evento('agregar', { codigo: p.codigo, nombre: nombre, precio: precio });
  }

  function cambiar(codigo, delta) {
    const it = items.filter(function (x) { return x.c === codigo; })[0];
    if (!it) return;
    const q = it.q + delta;
    if (q < 1) { quitar(codigo); return; }
    if (q > MAX_CANT) return;
    if (it.r && q > 1) return;   // el precio del reto es para 1 unidad
    it.q = q;
    guardar();
    actualizar(false);
  }
  function quitar(codigo) {
    items = items.filter(function (x) { return x.c !== codigo; });
    guardar();
    actualizar(false);
  }
  function vaciar() {
    items = [];
    guardar();
    confirmaVaciar = false;
    actualizar(false);
  }

  // ---------- precios al dia ----------
  // Precio que paga el cliente: el de oferta solo si la oferta no ha vencido (fecha de fin, SQL 19)
  function enOfertaVigente(p) {
    return !!p.precio_oferta && Number(p.precio_oferta) < Number(p.precio) && !(p.oferta_hasta && Date.parse(p.oferta_hasta) <= Date.now());
  }
  function precioVigente(p) {
    const vencida = p.oferta_hasta && Date.parse(p.oferta_hasta) <= Date.now();
    return Math.round(Number((!vencida && p.precio_oferta) || p.precio));
  }
  let conFinOferta = true;   // si la base aun no tiene oferta_hasta, se pide como antes
  async function refrescar() {
    if (!items.length) return;
    try {
      const cods = items.map(function (x) { return encodeURIComponent(x.c); }).join(',');
      const ruta = function (fin) { return API + 'productos?select=codigo,nombre,precio,precio_oferta,' + (fin ? 'oferta_hasta,' : '') + 'disponible,activo,imagenes&codigo=in.(' + cods + ')'; };
      let r = await fetch(ruta(conFinOferta), { headers: HEADERS });
      if (!r.ok && conFinOferta && r.status >= 400 && r.status < 500) { conFinOferta = false; r = await fetch(ruta(false), { headers: HEADERS }); }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const datos = await r.json();
      const mapa = {};
      datos.forEach(function (d) { mapa[d.codigo] = d; });
      let quitados = 0;
      items = items.filter(function (x) {
        const d = mapa[x.c];
        if (!d || d.activo === false) { quitados++; return false; }
        const precio = precioVigente(d);
        // Con precio de reto (SQL 20) se respeta ese precio: Davier lo valida con el codigo en /admin
        if (!x.r && isFinite(precio) && precio > 0) x.p = precio;
        x.o = !x.r && enOfertaVigente(d);
        if (d.nombre) x.n = String(d.nombre).slice(0, 120);
        x.d = d.disponible !== false;
        const img = (d.imagenes || []).filter(urlSegura)[0];
        if (img) x.i = img;
        return true;
      });
      guardar();
      actualizar(false);
      if (quitados) avisar('Actualizamos tu carrito', quitados + ' ' + plural(quitados, 'producto ya no está', 'productos ya no están') + ' disponible en la tienda y se quitó del pedido.', null, 'alerta');
    } catch (e) { console.error('Error actualizando el carrito:', e); }
  }

  // ---------- avisos en pantalla ----------
  // tipo: 'alerta' (rojo), 'favorito' (corazon) o nada (carrito). ms: cuanto dura en pantalla.
  function avisar(titulo, detalle, accion, tipo, ms) {
    if (!toastEl) {
      toastEl = el('div', 'cx-toast');
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      toastEl.hidden = true;
      document.body.appendChild(toastEl);
    }
    toastEl.innerHTML = '';
    toastEl.className = 'cx-toast' + (tipo === 'alerta' ? ' alerta' : '') + (tipo === 'favorito' ? ' favorito' : '');
    toastEl.appendChild(tipo === 'alerta' ? icono('fas fa-circle-exclamation cx-toast-ico')
      : tipo === 'favorito' ? icono('fas fa-heart cx-toast-ico') : chipCarrito('mini'));
    const txt = el('div', 'cx-toast-txt');
    txt.appendChild(el('strong', '', titulo));
    if (detalle) txt.appendChild(el('span', '', detalle));
    toastEl.appendChild(txt);
    if (accion) {
      const b = el('button', 'cx-toast-btn', accion.texto);
      b.type = 'button';
      b.addEventListener('click', function () { ocultarAviso(); accion.fn(); });
      toastEl.appendChild(b);
    }
    const x = el('button', 'cx-toast-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Cerrar aviso');
    x.addEventListener('click', ocultarAviso);
    toastEl.appendChild(x);
    toastEl.hidden = false;
    clearTimeout(temporizadorToast);
    temporizadorToast = setTimeout(ocultarAviso, ms || 7000);
  }
  function ocultarAviso() { if (toastEl) toastEl.hidden = true; }

  // ---------- boton flotante ----------
  function crearFab() {
    fab = el('button', 'cx-fab');
    fab.type = 'button';
    fab.appendChild(imgCarrito());
    badge = el('span', 'cx-badge', '0');
    badge.setAttribute('aria-hidden', 'true');
    fab.appendChild(badge);
    fab.addEventListener('click', abrir);
    document.body.appendChild(fab);
  }
  function actualizarFab(pulso) {
    if (!fab) return;
    const n = unidades();
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.hidden = n === 0;
    const etiqueta = n ? 'Abrir carrito: ' + n + ' ' + plural(n, 'producto', 'productos') : 'Abrir carrito (vacío)';
    fab.setAttribute('aria-label', etiqueta);
    // En la tienda el carrito vive en la franja de arriba; el flotante sale solo cuando la franja ya no se ve
    fab.hidden = seccion === 'tienda' ? (!!carritoFranja && franjaVisible) : n === 0;
    if (carritoFranja) {
      numFranja.textContent = badge.textContent;
      numFranja.hidden = n === 0;
      carritoFranja.setAttribute('aria-label', etiqueta);
    }
    if (pulso) {
      [fab, carritoFranja].forEach(function (b) {
        if (!b) return;
        b.classList.remove('pulso');
        void b.offsetWidth;
        b.classList.add('pulso');
      });
    }
  }
  function conectarFranja() {
    carritoFranja = $('t-carrito');
    numFranja = $('t-carrito-n');
    if (!carritoFranja || !numFranja) { carritoFranja = null; return; }
    carritoFranja.addEventListener('click', abrir);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entradas) {
        franjaVisible = entradas[entradas.length - 1].isIntersecting;
        actualizarFab(false);
      }).observe(carritoFranja);
    } else {
      franjaVisible = true;
    }
  }

  // ---------- panel del carrito ----------
  function crearPanel() {
    drawer = el('div', 'cx-drawer');
    drawer.hidden = true;
    const fondo = el('div', 'cx-fondo');
    fondo.addEventListener('click', cerrar);
    panel = el('aside', 'cx-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'cx-titulo');
    const cab = el('div', 'cx-cab');
    const h = el('h2', '', 'Tu carrito');
    h.id = 'cx-titulo';
    cab.appendChild(chipCarrito());
    cab.appendChild(h);
    const x = el('button', 'cx-cerrar', '×');
    x.type = 'button';
    x.id = 'cx-cerrar';
    x.setAttribute('aria-label', 'Cerrar carrito');
    x.addEventListener('click', cerrar);
    cab.appendChild(x);
    cuerpo = el('div', 'cx-cuerpo');
    pie = el('div', 'cx-pie');
    panel.appendChild(cab);
    panel.appendChild(cuerpo);
    panel.appendChild(pie);
    drawer.appendChild(fondo);
    drawer.appendChild(panel);
    document.body.appendChild(drawer);

    // Esc cierra el carrito (y no el detalle del producto que pueda estar debajo); Tab queda dentro del panel
    document.addEventListener('keydown', function (e) {
      if (!drawer || drawer.hidden) return;
      if (e.key === 'Escape') { e.stopPropagation(); cerrar(); return; }
      if (e.key !== 'Tab') return;
      const foc = panel.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!foc.length) return;
      const primero = foc[0], ultimo = foc[foc.length - 1];
      if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
    }, true);
  }

  function fila(x) {
    const li = el('li', 'cx-item' + (x.d ? '' : ' agotado'));
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', function () { if (!img.dataset.fallo) { img.dataset.fallo = '1'; img.src = SIN_FOTO; } });
    img.src = urlSegura(x.i) ? x.i : SIN_FOTO;
    li.appendChild(img);

    const info = el('div', 'cx-info');
    info.appendChild(el('span', 'cx-nombre', x.n));
    info.appendChild(el('span', 'cx-cod', 'Cód. ' + x.c));
    if (!x.d) {
      info.appendChild(el('span', 'cx-agot', 'Agotado: no se incluirá en el pedido'));
    } else {
      info.appendChild(el('span', 'cx-unit', peso.format(x.p) + ' c/u'));
      if (x.r) info.appendChild(el('span', 'cx-reto', 'Bájale el precio · ' + x.r + ' · antes ' + peso.format(x.b)));
    }
    const ctl = el('div', 'cx-ctl');
    if (x.d) {
      const menos = el('button', 'cx-q');
      menos.type = 'button';
      menos.setAttribute('aria-label', 'Quitar una unidad de ' + x.n);
      menos.appendChild(icono('fas fa-minus'));
      menos.addEventListener('click', function () { cambiar(x.c, -1); });
      const cant = el('span', 'cx-cant', String(x.q));
      cant.setAttribute('aria-label', x.q + ' ' + plural(x.q, 'unidad', 'unidades'));
      const mas = el('button', 'cx-q');
      mas.type = 'button';
      mas.setAttribute('aria-label', 'Agregar una unidad de ' + x.n);
      mas.disabled = x.q >= MAX_CANT || !!x.r;
      if (x.r) mas.title = 'El precio del reto es para 1 unidad';
      mas.appendChild(icono('fas fa-plus'));
      mas.addEventListener('click', function () { cambiar(x.c, 1); });
      ctl.appendChild(menos); ctl.appendChild(cant); ctl.appendChild(mas);
    }
    const del = el('button', 'cx-quitar');
    del.type = 'button';
    del.setAttribute('aria-label', 'Quitar ' + x.n + ' del carrito');
    del.appendChild(icono('fas fa-trash-can'));
    del.addEventListener('click', function () { quitar(x.c); });
    ctl.appendChild(del);
    info.appendChild(ctl);
    li.appendChild(info);
    if (x.d) li.appendChild(el('strong', 'cx-sub', peso.format(x.p * x.q)));
    return li;
  }

  // "¿Donde recibes tu pedido?": 3 opciones (radios reales, se manejan con teclado y lector de pantalla)
  function preguntaEntrega(actual) {
    const fs = el('fieldset', 'cx-entrega');
    fs.appendChild(el('legend', '', '¿Dónde recibes tu pedido?'));
    const opciones = [
      ['cartagena', 'fas fa-house', 'En Cartagena', 'Sin mínimo'],
      ['fuera', 'fas fa-truck', 'Otra ciudad', 'Mínimo ' + peso.format(MINIMO_ENVIO)],
      ['taller', 'fas fa-store', 'Recoger en tienda', 'Sin mínimo']
    ];
    const grupo = el('div', 'cx-entrega-ops');
    opciones.forEach(function (o) {
      const lab = el('label', 'cx-op' + (actual === o[0] ? ' activa' : ''));
      const r = el('input');
      r.type = 'radio';
      r.name = 'cx-entrega';
      r.value = o[0];
      r.checked = actual === o[0];
      r.addEventListener('change', function () { elegirEntrega(o[0]); pintar(); enfocarEntrega(o[0]); });
      lab.appendChild(r);
      lab.appendChild(icono(o[1]));
      const t = el('span', 'cx-op-txt');
      t.appendChild(el('strong', '', o[2]));
      t.appendChild(el('small', '', o[3]));
      lab.appendChild(t);
      grupo.appendChild(lab);
    });
    fs.appendChild(grupo);
    // Sugerencia sacada de la cuenta, aun sin confirmar
    if (actual && !entregaElegida) fs.appendChild(el('p', 'cx-entrega-nota', 'Lo marcamos según la ciudad de tu cuenta. Cámbialo si lo recibes en otro lugar.'));
    return fs;
  }
  // Al repintar se pierde el foco: se devuelve a la opcion elegida
  function enfocarEntrega(v) {
    const r = pie && pie.querySelector('.cx-entrega input[value="' + v + '"]');
    if (r) r.focus();
  }

  // ---------- pasos del pedido: 1 carrito > 2 datos de entrega > 3 pedido con numero (SQL 31) ----------
  // Se puede comprar SIN cuenta. Con cuenta, los datos vienen llenos y se guardan en la cuenta para la proxima vez.
  // Sin cuenta, lo escrito vive solo en esta visita (sessionStorage "dc-datos-envio"): se borra al cerrar el navegador.
  // El numero PED-xxxx y los precios los pone la base (crear_pedido). Si la base aun no tiene el SQL 31 o no hay
  // internet, el pedido sale igual por WhatsApp, solo que sin numero.
  const CLAVE_DATOS = 'dc-datos-envio';
  const CAMPOS_DATOS = ['nombre', 'apellidos', 'cedula', 'telefono', 'correo', 'departamento', 'ciudad', 'barrio', 'direccion'];
  const DEPARTAMENTOS = ['Amazonas', 'Antioquia', 'Arauca', 'Atlántico', 'Bogotá D.C.', 'Bolívar', 'Boyacá', 'Caldas', 'Caquetá', 'Casanare',
    'Cauca', 'Cesar', 'Chocó', 'Córdoba', 'Cundinamarca', 'Guainía', 'Guaviare', 'Huila', 'La Guajira', 'Magdalena', 'Meta', 'Nariño',
    'Norte de Santander', 'Putumayo', 'Quindío', 'Risaralda', 'San Andrés y Providencia', 'Santander', 'Sucre', 'Tolima',
    'Valle del Cauca', 'Vaupés', 'Vichada'];
  const RE_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  let paso = 'lista';            // 'lista' | 'datos' | 'listo'
  let borrador = null;           // lo que el cliente va escribiendo (no se pierde si el carrito se repinta)
  let pedidoHecho = null;        // { numero, total, items, firma, entrega, datos, aviso }
  let volverADatos = false;      // entro o creo cuenta desde el paso 2: al volver, el carrito se abre ahi
  let creando = false;

  function cuentaActiva() { return !!(window.DCCuenta && window.DCCuenta.activo()); }
  function datosCuenta() { return window.DCCuenta && window.DCCuenta.datosEnvio ? window.DCCuenta.datosEnvio() : null; }
  function leerDatosVisita() {
    try { const d = JSON.parse(sessionStorage.getItem(CLAVE_DATOS) || 'null'); return d && typeof d === 'object' ? d : {}; } catch (e) { return {}; }
  }
  // Solo se actualiza lo que trae valor (pedir para recoger en tienda no borra la direccion escrita antes)
  function guardarDatosVisita(d) {
    const v = leerDatosVisita();
    CAMPOS_DATOS.forEach(function (k) { if (d[k]) v[k] = d[k]; });
    try { sessionStorage.setItem(CLAVE_DATOS, JSON.stringify(v)); } catch (e) { /* sin sessionStorage */ }
  }
  function datosIniciales() {
    const c = datosCuenta() || {};
    const v = leerDatosVisita();
    const r = {};
    CAMPOS_DATOS.forEach(function (k) { r[k] = String((borrador && borrador[k]) || c[k] || v[k] || '').slice(0, 120); });
    if (c.correo) r.correo = c.correo;   // con cuenta, el correo es el de la cuenta
    return r;
  }
  // Huella del carrito: si no cambio, se reusa el mismo numero de pedido (no se crean pedidos repetidos)
  function firma() {
    const extra = window.DCCampanas ? window.DCCampanas.lineasMensaje(ctxCampanas()).join('/') : '';
    return entrega() + '|' + disponibles().map(function (x) { return x.c + 'x' + x.q + (x.r ? ':' + x.r : ''); }).join(',') + '|' + extra;
  }
  function soloDigitos(t) { return String(t || '').replace(/\D/g, ''); }
  function limpiarCedula(t) { return String(t || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase(); }

  // Validacion (la misma que hace la base). Devuelve [campo, mensaje] o null.
  function validarDatos(d, e) {
    const tel = soloDigitos(d.telefono).replace(/^57(?=\d{10}$)/, '');
    if (d.nombre.trim().length < 2) return ['nombre', 'Escribe tus nombres.'];
    if (d.apellidos.trim().length < 2) return ['apellidos', 'Escribe tus apellidos.'];
    if (!/^[0-9]{7,15}$/.test(tel)) return ['telefono', 'Escribe un celular válido (solo números).'];
    if (e !== 'taller' && !RE_CORREO.test(d.correo.trim())) return ['correo', 'Escribe un correo válido.'];
    if (e === 'taller' && d.correo.trim() && !RE_CORREO.test(d.correo.trim())) return ['correo', 'Revisa tu correo o déjalo vacío.'];
    if (e !== 'taller') {
      if (!/^[0-9A-Z]{5,15}$/.test(limpiarCedula(d.cedula))) return ['cedula', 'Escribe tu cédula (solo números). La transportadora la pide para la guía.'];
      if (e === 'fuera' && !d.departamento) return ['departamento', 'Elige tu departamento.'];
      if (e === 'fuera' && d.ciudad.trim().length < 2) return ['ciudad', 'Escribe tu ciudad o municipio.'];
      if (d.barrio.trim().length < 2) return ['barrio', 'Escribe tu barrio.'];
      if (d.direccion.trim().length < 5) return ['direccion', 'Escribe la dirección completa de entrega.'];
    }
    return null;
  }

  // Llama a crear_pedido: con sesion va con el token del cliente (asi la base sabe de quien es); sin sesion, como visitante
  async function llamarCrearPedido(datos) {
    let s = null;
    if (cuentaActiva() && window.DCCuenta.sesion) { try { s = await window.DCCuenta.sesion(); } catch (e) { s = null; } }
    if (s && s.sb) {
      const r = await s.sb.rpc('crear_pedido', { datos: datos });
      if (r.error) throw r.error;
      return r.data;
    }
    const res = await fetch(API + 'rpc/crear_pedido', {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, HEADERS),
      body: JSON.stringify({ datos: datos })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  async function confirmarDatos(form, aviso) {
    if (creando) return;
    const e = entrega();
    const d = leerFormulario(form);
    const malo = validarDatos(d, e);
    form.querySelectorAll('[aria-invalid]').forEach(function (x) { x.removeAttribute('aria-invalid'); });
    if (malo) { mostrarErrorDatos(form, aviso, malo[0], malo[1]); return; }
    const acepto = form.querySelector('#cx-acepto');
    if (acepto && !acepto.checked) { mostrarErrorDatos(form, aviso, 'acepto', 'Para enviar tu pedido, acepta el uso de tus datos.'); return; }
    d.cedula = limpiarCedula(d.cedula);
    d.telefono = soloDigitos(d.telefono);
    // Sin cuenta se recuerda solo en esta visita (en Cartagena no se pisa la ciudad escrita para otro envio)
    if (!datosCuenta()) guardarDatosVisita(d);
    if (e === 'cartagena') { d.ciudad = 'Cartagena'; d.departamento = 'Bolívar'; }
    // Con cuenta, en la cuenta (asi la proxima compra viene llena)
    if (datosCuenta()) window.DCCuenta.guardarEnvio(e === 'taller' ? { nombre: d.nombre, apellidos: d.apellidos, telefono: d.telefono } : d);
    const f = firma();
    if (pedidoHecho && pedidoHecho.firma === f && pedidoHecho.numero) {
      pedidoHecho.datos = d;
      irA('listo');
      return;
    }
    creando = true;
    const b = form.querySelector('button[type="submit"]');
    if (b) { b.disabled = true; b.textContent = 'Creando tu pedido…'; }
    const extra = window.DCCampanas ? window.DCCampanas.lineasMensaje(ctxCampanas()) : [];
    const envio = { nombre: d.nombre, apellidos: d.apellidos, cedula: d.cedula, telefono: d.telefono, correo: d.correo, entrega: e,
      departamento: d.departamento, ciudad: d.ciudad, barrio: d.barrio, direccion: d.direccion, extras: extra.join('\n'),
      items: disponibles().map(function (x) { const it = { codigo: x.c, cantidad: x.q }; if (x.r) { it.reto = x.r; it.precio = x.p; } return it; }) };
    let r = null, fallo = false;
    try { r = await llamarCrearPedido(envio); } catch (err) { console.warn('Pedido sin número (crear_pedido):', err && err.message); fallo = true; }
    creando = false;
    if (r && r.error === 'agotado') {
      const it = items.filter(function (x) { return x.c === r.codigo; })[0];
      if (it) { it.d = false; guardar(); }
      irA('lista');
      actualizar(false);
      avisar('Un producto se acaba de agotar', (it ? it.n : 'Uno de tus productos') + ' ya no está disponible. Quítalo del carrito para seguir con tu pedido.', null, 'alerta', 7000);
      refrescar();
      return;
    }
    if (r && r.error && r.error !== 'tope') {
      // No deberia pasar (la pagina valida lo mismo): se muestra y se deja corregir
      mostrarErrorDatos(form, aviso, CAMPOS_DATOS.indexOf(r.error) !== -1 ? r.error : null, 'Revisa tus datos e inténtalo de nuevo.');
      if (b) { b.disabled = false; b.textContent = 'Confirmar pedido'; }
      return;
    }
    pedidoHecho = {
      numero: r && r.numero ? String(r.numero).slice(0, 20) : null,
      total: r && typeof r.total === 'number' ? r.total : total(),
      items: r && Array.isArray(r.items) ? r.items : null,
      firma: f, entrega: e, datos: d,
      aviso: r && r.error === 'tope' ? 'tope' : fallo ? 'sin-numero' : (r && r.total !== total() ? 'precio' : '')
    };
    if (pedidoHecho.aviso === 'precio') refrescar();
    irA('listo');
  }

  function irA(p) {
    paso = p;
    pintar();
    if (cuerpo) cuerpo.scrollTop = 0;
    const h = $('cx-titulo');
    if (h) h.textContent = p === 'datos' ? 'Datos de entrega' : p === 'listo' ? 'Tu pedido' : 'Tu carrito';
    const foco = p === 'datos' ? cuerpo.querySelector('input:not([type=checkbox]), select') : p === 'listo' ? pie.querySelector('.cx-btn.whatsapp') : null;
    if (foco) foco.focus();
  }

  function leerFormulario(form) {
    const d = {};
    CAMPOS_DATOS.forEach(function (k) { const i = form.elements[k]; d[k] = i ? String(i.value || '').trim() : ''; });
    return d;
  }
  function mostrarErrorDatos(form, aviso, campo, texto) {
    aviso.textContent = texto;
    aviso.hidden = false;
    const i = campo ? (campo === 'acepto' ? form.querySelector('#cx-acepto') : form.elements[campo]) : null;
    if (i) { i.setAttribute('aria-invalid', 'true'); i.focus(); }
  }

  // Indicador de pasos (estilo pasarela)
  function pasos(actual) {
    const ol = el('ol', 'cx-pasos');
    ol.setAttribute('aria-label', 'Pasos de tu pedido');
    [['lista', 'Carrito'], ['datos', 'Datos'], ['listo', 'Enviar']].forEach(function (x, i) {
      const li = el('li', x[0] === actual ? 'activo' : (['lista', 'datos', 'listo'].indexOf(actual) > i ? 'hecho' : ''));
      li.appendChild(el('span', 'cx-paso-n', String(i + 1)));
      li.appendChild(document.createTextNode(x[1]));
      if (x[0] === actual) li.setAttribute('aria-current', 'step');
      ol.appendChild(li);
    });
    return ol;
  }

  function campoDatos(form, id, etiqueta, valor, o) {
    o = o || {};
    const f = el('div', 'cx-campo' + (o.ancho ? ' ancho' : ''));
    const l = el('label', '', etiqueta);
    l.htmlFor = 'cx-d-' + id;
    let i;
    if (o.opciones) {
      i = el('select');
      const v0 = el('option', '', 'Elige uno');
      v0.value = '';
      i.appendChild(v0);
      o.opciones.forEach(function (op) { const x = el('option', '', op); x.value = op; if (op === valor) x.selected = true; i.appendChild(x); });
    } else {
      i = el('input');
      i.type = o.tipo || 'text';
      i.value = valor || '';
      if (o.max) i.maxLength = o.max;
      if (o.modo) i.inputMode = o.modo;
      if (o.ph) i.placeholder = o.ph;
      if (o.soloLectura) { i.readOnly = true; i.classList.add('fijo'); }
    }
    i.id = 'cx-d-' + id;
    i.name = id;
    if (o.auto) i.autocomplete = o.auto;
    if (!o.opcional) i.required = true;
    f.appendChild(l);
    f.appendChild(i);
    if (o.ayuda) {
      const s = el('small', '', o.ayuda);
      s.id = 'cx-d-' + id + '-ayuda';
      i.setAttribute('aria-describedby', s.id);
      f.appendChild(s);
    }
    form.appendChild(f);
    return i;
  }

  function pintarDatos() {
    const e = entrega();
    const cuenta = datosCuenta();
    const d = datosIniciales();
    cuerpo.appendChild(pasos('datos'));

    // Invitacion a la cuenta (solo sin sesion): la cuenta es opcional
    if (!cuenta && cuentaActiva() && window.DCCuenta.desdeCarrito) {
      const inv = el('div', 'cx-invita');
      inv.appendChild(icono('fas fa-user-plus'));
      const t = el('div', 'cx-invita-txt');
      t.appendChild(el('strong', '', '¿Tienes cuenta? Tus datos se llenan solos'));
      t.appendChild(el('span', '', 'Con tu cuenta, tus datos quedan guardados para la próxima compra, te llegan nuestras ofertas (si lo autorizas) y puedes opinar sobre los productos. Es opcional.'));
      const bot = el('div', 'cx-invita-bot');
      [['login', 'Iniciar sesión'], ['signup', 'Crear cuenta']].forEach(function (x) {
        const b = el('button', 'cx-btn secundario mini', x[1]);
        b.type = 'button';
        b.addEventListener('click', function () { volverADatos = true; cerrar(); window.DCCuenta.desdeCarrito(x[0]); });
        bot.appendChild(b);
      });
      t.appendChild(bot);
      inv.appendChild(t);
      cuerpo.appendChild(inv);
    }

    const form = el('form', 'cx-form');
    form.id = 'cx-form-datos';
    form.noValidate = true;
    const aviso = el('p', 'cx-error');
    aviso.setAttribute('role', 'alert');
    aviso.hidden = true;
    form.appendChild(aviso);

    const titulo = el('p', 'cx-form-tit');
    titulo.appendChild(icono(e === 'taller' ? 'fas fa-store' : e === 'fuera' ? 'fas fa-truck' : 'fas fa-house'));
    titulo.appendChild(document.createTextNode(e === 'taller' ? ' Recoges en nuestra tienda de Cartagena' : e === 'fuera' ? ' Envío a otra ciudad' : ' Envío en Cartagena'));
    const cambiar = el('button', 'cx-link', 'Cambiar');
    cambiar.type = 'button';
    cambiar.addEventListener('click', function () { irA('lista'); enfocarEntrega(e); });
    titulo.appendChild(cambiar);
    form.appendChild(titulo);
    form.appendChild(notaEnvio(e, total()));   // como se cobra el envio, antes de confirmar

    campoDatos(form, 'nombre', 'Nombres', d.nombre, { auto: 'given-name', max: 60 });
    campoDatos(form, 'apellidos', 'Apellidos', d.apellidos, { auto: 'family-name', max: 60 });
    if (e !== 'taller') campoDatos(form, 'cedula', 'Cédula', d.cedula, { modo: 'numeric', max: 15, ayuda: 'La pide la transportadora para la guía. Solo la vemos tú y nosotros.' });
    campoDatos(form, 'telefono', 'Celular / WhatsApp', d.telefono, { tipo: 'tel', auto: 'tel', modo: 'tel', max: 20, ph: '3001234567' });
    campoDatos(form, 'correo', e === 'taller' ? 'Correo (opcional)' : 'Correo', d.correo, { tipo: 'email', auto: 'email', max: 120, opcional: e === 'taller', soloLectura: !!(cuenta && cuenta.correo), ancho: true });
    if (e === 'fuera') {
      campoDatos(form, 'departamento', 'Departamento', d.departamento, { opciones: DEPARTAMENTOS, auto: 'address-level1' });
      campoDatos(form, 'ciudad', 'Ciudad o municipio', /cartagena/i.test(d.ciudad) ? '' : d.ciudad, { auto: 'address-level2', max: 60 });
    }
    if (e !== 'taller') {
      campoDatos(form, 'direccion', 'Dirección', d.direccion, { auto: 'street-address', max: 120, ph: 'Ej.: Calle 30 # 17-25, apto 201', ancho: true });
      campoDatos(form, 'barrio', 'Barrio', d.barrio, { max: 60, ancho: e === 'cartagena' });
      if (e === 'cartagena') form.appendChild(el('p', 'cx-fijo', 'Ciudad: Cartagena, Bolívar'));
    }

    if (!cuenta) {
      // Sin cuenta: autorizacion para usar los datos en este pedido (con cuenta ya la dio al registrarse)
      const c = el('label', 'cx-check');
      const i = el('input');
      i.type = 'checkbox';
      i.id = 'cx-acepto';
      i.checked = !!(borrador && borrador.acepto);
      c.appendChild(i);
      const s = el('span');
      s.appendChild(document.createTextNode('Acepto que DAVIERCELL use estos datos para preparar y enviar mi pedido, según la '));
      const a = el('a', '', 'Política de Privacidad');
      a.href = '/privacidad';
      a.setAttribute('data-seccion', 'privacidad');
      a.addEventListener('click', cerrar);
      s.appendChild(a);
      s.appendChild(document.createTextNode('.'));
      c.appendChild(s);
      form.appendChild(c);
    } else {
      form.appendChild(el('p', 'cx-fijo', 'Guardamos estos datos en tu cuenta para tu próxima compra.'));
    }
    // Lo escrito se guarda en el borrador (si el carrito se repinta, no se pierde)
    form.addEventListener('input', function () {
      borrador = leerFormulario(form);
      const ac = form.querySelector('#cx-acepto');
      borrador.acepto = !!(ac && ac.checked);
    });
    form.addEventListener('submit', function (ev) { ev.preventDefault(); confirmarDatos(form, aviso); });
    cuerpo.appendChild(form);

    // Pie: total y botones
    const n = unidades();
    const fila1 = el('div', 'cx-total');
    fila1.appendChild(el('span', '', 'Total productos (' + n + ')'));
    fila1.appendChild(el('strong', '', peso.format(total())));
    pie.appendChild(fila1);
    const ok = el('button', 'cx-btn principal', 'Confirmar pedido');
    ok.type = 'submit';
    ok.setAttribute('form', 'cx-form-datos');
    pie.appendChild(ok);
    const volver = el('button', 'cx-btn texto', '‹ Volver al carrito');
    volver.type = 'button';
    volver.addEventListener('click', function () { irA('lista'); });
    pie.appendChild(volver);
  }

  // Como se cobra el envio (decision 2026-12-23): Cartagena se acuerda por WhatsApp; otras ciudades, al cobro
  function notaEnvio(e, t) {
    const p = el('p', 'cx-envio' + (e === 'taller' || (e === 'cartagena' && t >= ENVIO_GRATIS) ? ' ok' : ''));
    if (e === 'taller') {
      p.appendChild(icono('fas fa-store'));
      p.appendChild(document.createTextNode(' Te avisamos por WhatsApp cuando tu pedido esté listo para recoger.'));
    } else if (e === 'fuera') {
      p.appendChild(icono('fas fa-truck'));
      p.appendChild(document.createTextNode(' Enviamos por Coordinadora o Interrapidísimo. El envío se paga al recibir (al cobro) y te mandamos la guía para que rastrees tu paquete.'));
    } else {
      p.appendChild(icono('fas ' + (t >= ENVIO_GRATIS ? 'fa-gift' : 'fa-motorcycle')));
      p.appendChild(document.createTextNode(t >= ENVIO_GRATIS ? ' ¡Tu pedido tiene envío gratis en Cartagena!' : ' El valor del domicilio en Cartagena te lo confirmamos por WhatsApp.'));
    }
    return p;
  }

  function lineaDireccion(d, e) {
    if (e === 'taller') return 'Recoge en nuestra tienda de Cartagena';
    return d.direccion + ', barrio ' + d.barrio + ', ' + (e === 'cartagena' ? 'Cartagena (Bolívar)' : d.ciudad + ' (' + d.departamento + ')');
  }
  function lineasProductos() {
    const lista = pedidoHecho && pedidoHecho.items ? pedidoHecho.items.map(function (x) {
      const loc = items.filter(function (y) { return y.c === x.codigo; })[0];
      return { n: String(x.nombre || (loc && loc.n) || x.codigo), c: String(x.codigo), q: Number(x.cantidad) || 1, p: Number(x.precio) || 0, r: x.reto || '', b: loc && loc.b };
    }) : disponibles().map(function (x) { return { n: x.n, c: x.c, q: x.q, p: x.p, r: x.r || '', b: x.b }; });
    return lista;
  }
  // Mensaje final de WhatsApp: numero de pedido + datos + productos
  function mensajeFinal() {
    const h = pedidoHecho;
    const d = h.datos;
    const e = h.entrega;
    const lineas = lineasProductos().map(function (x, i) {
      return (i + 1) + '. ' + x.n.slice(0, 55) + ' (Cód. ' + x.c + ') x' + x.q + ' - ' + peso.format(x.p * x.q) +
        (x.r ? '\n   Precio «Bájale el precio» con el código ' + x.r + (x.b ? ' (precio normal ' + peso.format(x.b) + ')' : '') : '');
    });
    const extra = window.DCCampanas ? window.DCCampanas.lineasMensaje(ctxCampanas()) : [];
    if (extra.length) lineas.push('', extra.join('\n'));
    const cab = [];
    if (h.numero) cab.push('Pedido: ' + h.numero);
    cab.push('Nombre: ' + d.nombre + ' ' + d.apellidos);
    if (e !== 'taller') cab.push('Cédula: ' + d.cedula);
    cab.push('Celular: ' + d.telefono);
    if (d.correo) cab.push('Correo: ' + d.correo);
    cab.push(e === 'taller' ? 'Entrega: recojo en la tienda'
      : e === 'fuera' ? 'Entrega: envío a otra ciudad (Coordinadora o Interrapidísimo, al cobro)'
      : 'Entrega: domicilio en Cartagena');
    if (e !== 'taller') cab.push('Dirección: ' + lineaDireccion(d, e));
    return 'Hola DAVIERCELL, quiero hacer este pedido' + (e === 'taller' ? ' para recoger en la tienda' : '') + ':\n\n' + cab.join('\n') + '\n\n' +
      lineas.join('\n') + '\n\nTotal productos: ' + peso.format(h.total) +
      (e === 'taller' ? '\n¿Me confirman disponibilidad para pasar a recogerlo? Gracias.'
        : e === 'cartagena' && h.total < ENVIO_GRATIS ? '\n¿Me confirman disponibilidad y el valor del domicilio? Gracias.'
        : '\n¿Me confirman disponibilidad? Gracias.');
  }

  function pintarListo() {
    const h = pedidoHecho;
    const e = h.entrega;
    const d = h.datos;
    cuerpo.appendChild(pasos('listo'));
    const cab = el('div', 'cx-listo');
    cab.appendChild(icono('fas fa-circle-check'));
    const t = el('div');
    t.appendChild(el('strong', '', h.numero ? 'Tu pedido ' + h.numero + ' está listo' : 'Tu pedido está listo'));
    t.appendChild(el('span', '', 'Solo falta enviarlo por WhatsApp para que lo confirmemos.'));
    cab.appendChild(t);
    cuerpo.appendChild(cab);
    if (h.aviso === 'precio') cuerpo.appendChild(el('p', 'cx-envio minimo', 'El precio de algún producto cambió hace poco. Este es el total actualizado.'));
    if (h.aviso === 'tope' || h.aviso === 'sin-numero') cuerpo.appendChild(el('p', 'cx-envio', 'No pudimos darle número a tu pedido en este momento, pero puedes enviarlo igual por WhatsApp.'));

    const res = el('div', 'cx-resumen');
    const ul = el('ul');
    lineasProductos().forEach(function (x) {
      const li = el('li');
      li.appendChild(el('span', '', x.q + ' × ' + x.n));
      li.appendChild(el('strong', '', peso.format(x.p * x.q)));
      ul.appendChild(li);
    });
    res.appendChild(ul);
    const dl = el('dl');
    [['Recibe', d.nombre + ' ' + d.apellidos + ' · ' + d.telefono], ['Entrega', lineaDireccion(d, e)]].forEach(function (x) {
      dl.appendChild(el('dt', '', x[0]));
      dl.appendChild(el('dd', '', x[1]));
    });
    res.appendChild(dl);
    const editar = el('button', 'cx-link', 'Corregir mis datos');
    editar.type = 'button';
    editar.addEventListener('click', function () { irA('datos'); });
    res.appendChild(editar);
    cuerpo.appendChild(res);

    const fila1 = el('div', 'cx-total');
    fila1.appendChild(el('span', '', 'Total productos'));
    fila1.appendChild(el('strong', '', peso.format(h.total)));
    pie.appendChild(fila1);
    pie.appendChild(notaEnvio(e, h.total));
    const wa = el('a', 'cx-btn whatsapp');
    wa.href = 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(mensajeFinal());
    wa.target = '_blank';
    wa.rel = 'noopener';
    wa.appendChild(icono('fab fa-whatsapp'));
    wa.appendChild(document.createTextNode(h.numero ? ' Enviar ' + h.numero + ' por WhatsApp' : ' Enviar pedido por WhatsApp'));
    wa.addEventListener('click', function () {
      evento('checkout', { valor: h.total, unidades: unidades(), entrega: e, numero: h.numero,
        productos: lineasProductos().map(function (x) { return { codigo: x.c, nombre: x.n, precio: x.p, cantidad: x.q }; }) });
    });
    pie.appendChild(wa);
    pie.appendChild(el('p', 'cx-nota', 'Te respondemos por WhatsApp para confirmar la disponibilidad' + (e === 'fuera' ? ' y luego te enviamos la guía.' : '.')));
    const acciones = el('div', 'cx-acciones');
    const volver = el('button', 'cx-btn secundario', '‹ Volver');
    volver.type = 'button';
    volver.setAttribute('aria-label', 'Volver al carrito');
    volver.addEventListener('click', function () { irA('lista'); });
    const nuevo = el('button', 'cx-btn texto', 'Ya lo envié: vaciar carrito');
    nuevo.type = 'button';
    nuevo.addEventListener('click', function () { pedidoHecho = null; borrador = null; irA('lista'); vaciar(); });
    acciones.appendChild(volver);
    acciones.appendChild(nuevo);
    pie.appendChild(acciones);
  }

  function pintar() {
    if (!drawer) return;
    cuerpo.innerHTML = '';
    pie.innerHTML = '';
    // Si el carrito quedo vacio o sin nada disponible, se vuelve al paso 1
    if (paso !== 'lista' && !unidades()) paso = 'lista';
    if (paso === 'datos' && (!entrega() || faltaMinimo())) paso = 'lista';
    if (paso === 'listo' && (!pedidoHecho || pedidoHecho.firma !== firma())) paso = pedidoHecho ? 'datos' : 'lista';
    const h = $('cx-titulo');
    if (h) h.textContent = paso === 'datos' ? 'Datos de entrega' : paso === 'listo' ? 'Tu pedido' : 'Tu carrito';
    if (paso === 'datos') { pintarDatos(); return; }
    if (paso === 'listo') { pintarListo(); return; }
    if (!items.length) {
      const vacio = el('div', 'cx-vacio');
      vacio.appendChild(chipCarrito('grande'));
      vacio.appendChild(el('strong', '', 'Tu carrito está vacío'));
      vacio.appendChild(el('span', '', 'Agrega productos desde la tienda y cierra tu pedido por WhatsApp.'));
      const ir = el('button', 'cx-btn secundario', 'Ver productos');
      ir.type = 'button';
      ir.addEventListener('click', function () {
        cerrar();
        if (typeof window.mostrarSeccion === 'function') window.mostrarSeccion('tienda');
      });
      vacio.appendChild(ir);
      cuerpo.appendChild(vacio);
      return;
    }
    const ul = el('ul', 'cx-lista');
    items.forEach(function (x) { ul.appendChild(fila(x)); });
    cuerpo.appendChild(ul);

    const n = unidades();
    const t = total();
    if (n) cuerpo.insertBefore(pasos('lista'), ul);
    const fila1 = el('div', 'cx-total');
    fila1.appendChild(el('span', '', 'Total (' + n + ' ' + plural(n, 'producto', 'productos') + ')'));
    fila1.appendChild(el('strong', '', peso.format(t)));
    pie.appendChild(fila1);
    const e = n ? entrega() : null;
    if (n) pie.appendChild(preguntaEntrega(e));
    if (e === 'fuera' && t < MINIMO_ENVIO) {
      // Otra ciudad y menos del minimo: se explica y se ofrece recoger en el taller (sin minimo)
      const min = el('div', 'cx-envio minimo');
      min.appendChild(icono('fas fa-cart-shopping'));
      const txt = el('span');
      txt.appendChild(el('strong', '', 'Pedido mínimo para envíos fuera de Cartagena: ' + peso.format(MINIMO_ENVIO)));
      txt.appendChild(el('span', '', 'Te faltan ' + peso.format(MINIMO_ENVIO - t) + ' para enviarlo a otra ciudad. Si lo recoges en nuestra tienda de Cartagena, no hay mínimo.'));
      const cambio = el('button', 'cx-cambio', 'Prefiero recoger en tienda');
      cambio.type = 'button';
      cambio.addEventListener('click', function () { elegirEntrega('taller'); pintar(); enfocarEntrega('taller'); });
      txt.appendChild(cambio);
      min.appendChild(txt);
      pie.appendChild(min);
    } else if (e === 'fuera') {
      // Otra ciudad, ya con el minimo: va al cobro por la transportadora
      pie.appendChild(notaEnvio('fuera', t));
    } else if (e === 'taller') {
      const envio = el('p', 'cx-envio ok');
      envio.appendChild(icono('fas fa-store'));
      envio.appendChild(document.createTextNode(' Recoges tu pedido en nuestra tienda de Cartagena. Sin pedido mínimo.'));
      pie.appendChild(envio);
    } else if (e === 'cartagena') {
      const envio = el('p', 'cx-envio' + (t >= ENVIO_GRATIS ? ' ok' : ''));
      envio.appendChild(icono('fas ' + (t >= ENVIO_GRATIS ? 'fa-gift' : 'fa-truck')));
      envio.appendChild(document.createTextNode(t >= ENVIO_GRATIS
        ? ' ¡Tu pedido tiene envío gratis en Cartagena!'
        : ' Sin pedido mínimo en Cartagena. El domicilio te lo confirmamos por WhatsApp. Te faltan ' + peso.format(ENVIO_GRATIS - t) + ' para envío gratis.'));
      pie.appendChild(envio);
    }
    // Campanas (SQL 20): regalo gratis por compra minima; campanas.js lo pinta si esta activo
    if (n && window.DCCampanas) window.DCCampanas.carrito(pie, ctxCampanas());
    if (n && !e) {
      // Todavia no eligio: el boton espera la respuesta
      const espera = el('button', 'cx-btn whatsapp espera', 'Elige arriba dónde recibes tu pedido');
      espera.type = 'button';
      espera.disabled = true;
      pie.appendChild(espera);
    } else if (n && faltaMinimo()) {
      const espera = el('button', 'cx-btn whatsapp espera', 'Envío a otra ciudad desde ' + peso.format(MINIMO_ENVIO));
      espera.type = 'button';
      espera.disabled = true;
      pie.appendChild(espera);
    } else if (n) {
      // Paso 2: datos de entrega (el pedido se envia por WhatsApp en el paso 3, ya con numero)
      const seguir = el('button', 'cx-btn principal');
      seguir.type = 'button';
      seguir.appendChild(document.createTextNode(e === 'taller' ? 'Continuar para recoger en tienda' : 'Continuar con mis datos de entrega'));
      seguir.appendChild(icono('fas fa-arrow-right'));
      seguir.addEventListener('click', function () { irA('datos'); });
      pie.appendChild(seguir);
    } else {
      pie.appendChild(el('p', 'cx-envio', 'Todos los productos de tu carrito están agotados. Quita los que no estén disponibles.'));
    }
    pie.appendChild(el('p', 'cx-nota', 'Puedes pedir sin crear cuenta. El pedido se confirma por WhatsApp; precios y disponibilidad sujetos a confirmación.'));
    const acciones = el('div', 'cx-acciones');
    const seguir = el('button', 'cx-btn secundario', 'Seguir comprando');
    seguir.type = 'button';
    seguir.addEventListener('click', cerrar);
    const vac = el('button', 'cx-btn texto' + (confirmaVaciar ? ' peligro' : ''), confirmaVaciar ? 'Confirmar: vaciar todo' : 'Vaciar carrito');
    vac.type = 'button';
    vac.addEventListener('click', function () {
      if (confirmaVaciar) { clearTimeout(temporizadorVaciar); vaciar(); return; }
      confirmaVaciar = true;
      pintar();
      temporizadorVaciar = setTimeout(function () { confirmaVaciar = false; pintar(); }, 4000);
    });
    acciones.appendChild(seguir);
    acciones.appendChild(vac);
    pie.appendChild(acciones);
  }

  function bloquear(si) {
    const modalAbierto = document.querySelector('.t-modal:not([hidden])');
    document.body.style.overflow = (si || modalAbierto) ? 'hidden' : '';
  }
  function abrir() {
    if (!drawer) crearPanel();
    ocultarAviso();
    ultimoFoco = document.activeElement;
    confirmaVaciar = false;
    if (!volverADatos && paso !== 'listo') paso = 'lista';
    if (volverADatos) { paso = 'datos'; volverADatos = false; }
    pintar();
    drawer.hidden = false;
    bloquear(true);
    const c = $('cx-cerrar');
    if (c) c.focus();
    refrescar();
  }
  function cerrar() {
    if (!drawer || drawer.hidden) return;
    drawer.hidden = true;
    confirmaVaciar = false;
    clearTimeout(temporizadorVaciar);
    bloquear(false);
    if (ultimoFoco && ultimoFoco.focus && document.contains(ultimoFoco)) ultimoFoco.focus();
  }
  function $(id) { return document.getElementById(id); }

  function actualizar(pulso) {
    actualizarFab(pulso);
    if (drawer && !drawer.hidden) pintar();
  }

  // ---------- arranque ----------
  function iniciar() {
    const activa = document.querySelector('section:not(.oculto)');
    if (activa && activa.id) seccion = activa.id;
    crearFab();
    conectarFranja();
    actualizarFab(false);
    document.addEventListener('daviercell:seccion', function (e) {
      seccion = (e.detail && e.detail.id) || seccion;
      actualizarFab(false);
    });
    // Entro a su cuenta desde el paso 2: se vuelve al carrito con los datos ya llenos
    document.addEventListener('daviercell:sesion', function (e) {
      if (e.detail && e.detail.conectado && volverADatos && unidades()) { borrador = null; setTimeout(abrir, 150); }
      else if (drawer && !drawer.hidden && paso === 'datos') { borrador = null; pintar(); }
    });
    // Si el cliente dejo productos pendientes en una visita anterior, se lo recordamos una vez por sesion
    if (disponibles().length) {
      refrescar();
      let visto = false;
      try { visto = sessionStorage.getItem(AVISO) === '1'; } catch (e) { /* sin sessionStorage */ }
      if (!visto) {
        setTimeout(function () {
          const n = unidades();
          if (!n || (drawer && !drawer.hidden)) return;   // ya tiene el carrito abierto: no se le tapa
          avisar('Tienes ' + n + ' ' + plural(n, 'producto pendiente', 'productos pendientes') + ' en tu carrito',
            'Termina tu pedido por WhatsApp cuando quieras.', { texto: 'Ver carrito', fn: abrir });
          try { sessionStorage.setItem(AVISO, '1'); } catch (e) { /* sin sessionStorage */ }
        }, 2500);
      }
    }
  }

  window.DCCarrito = { agregar: agregar, abrir: abrir, cerrar: cerrar, unidades: unidades, imagen: imgCarrito, avisar: avisar,
    departamentos: DEPARTAMENTOS.slice(),   // la cuenta (cuenta.js) usa la misma lista
    // Lo usa campanas.js cuando cambia el regalo: se repinta y se devuelve el foco a la opcion de entrega si estaba ahi
    repintar: function () {
      if (!drawer || drawer.hidden) return;
      const a = document.activeElement;
      const radio = a && a.name === 'cx-entrega' && pie.contains(a) ? a.value : null;
      pintar();
      if (radio) enfocarEntrega(radio);
    } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
