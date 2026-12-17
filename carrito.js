// =============================================
// CARRITO DAVIERCELL - el pedido se cierra por WhatsApp
// Usa SUPABASE_URL y SUPABASE_KEY definidas en app.js
// No guarda datos personales: solo codigo y cantidad de cada producto (localStorage "dc-carrito").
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
  function datosCliente() { return window.DCCuenta && window.DCCuenta.datosPedido ? window.DCCuenta.datosPedido() : null; }
  // Ciudad de la cuenta: 'cartagena', 'fuera' o null (sin dato)
  function ciudadCuenta() {
    const dc = datosCliente();
    if (!dc || !dc.ciudad) return null;
    const c = String(dc.ciudad).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return /cartagena|cartajena|ctg/.test(c) ? 'cartagena' : 'fuera';
  }
  function entrega() { return entregaElegida || ciudadCuenta(); }
  // Envio a otra ciudad por debajo del minimo: no se puede enviar todavia
  function faltaMinimo() { return entrega() === 'fuera' && total() < MINIMO_ENVIO; }
  function lineaEntrega(e) {
    const dc = datosCliente();
    // La direccion de la cuenta solo se copia si coincide con lo que eligio (si no, se confirma por WhatsApp)
    const dir = dc && dc.direccion && ciudadCuenta() === e ? String(dc.ciudad).trim() + ', ' + String(dc.direccion).trim() : '';
    if (e === 'taller') return 'Entrega: recojo en la tienda';
    if (e === 'cartagena') return 'Entrega: envío en Cartagena' + (dir ? ' - ' + dir : ' (les paso la dirección)');
    return 'Entrega: envío a otra ciudad' + (dir ? ' - ' + dir : ' (les paso la ciudad y la dirección)');
  }
  // Lo que cuenta para el regalo gratis (campanas.js): sin productos en oferta; los retos cuentan a su precio
  function ctxCampanas() {
    const d = disponibles();
    return {
      base: d.filter(function (x) { return !x.o; }).reduce(function (s, x) { return s + x.p * x.q; }, 0),
      excluidos: d.some(function (x) { return x.o; })
    };
  }
  function mensaje() {
    const lineas = disponibles().map(function (x, i) {
      return (i + 1) + '. ' + x.n.slice(0, 55) + ' (Cód. ' + x.c + ') x' + x.q + ' - ' + peso.format(x.p * x.q) +
        (x.r ? '\n   Precio «Bájale el precio» con el código ' + x.r + ' (precio normal ' + peso.format(x.b) + ')' : '');
    });
    const extra = window.DCCampanas ? window.DCCampanas.lineasMensaje(ctxCampanas()) : [];
    if (extra.length) lineas.push('', extra.join('\n'));
    const e = entrega();
    const retiro = e === 'taller';
    const dc = datosCliente();
    const cliente = (dc ? 'Cliente: ' + dc.nombre + ' (Tel. ' + dc.telefono + ')\n' : '') + lineaEntrega(e) + '\n\n';
    return 'Hola DAVIERCELL, quiero hacer este pedido' + (retiro ? ' para recoger en la tienda' : '') + ':\n\n' + cliente + lineas.join('\n') +
      '\n\nTotal: ' + peso.format(total()) +
      (retiro ? '\n¿Me confirman disponibilidad para pasar a recogerlo? Gracias.' : '\n¿Me confirman disponibilidad y envío? Gracias.');
  }
  function enlaceWhatsApp() { return 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(mensaje()); }

  function evento(accion, d) {
    document.dispatchEvent(new CustomEvent('daviercell:carrito', { detail: Object.assign({ accion: accion }, d || {}) }));
  }

  // ---------- agregar / quitar ----------
  // extra (opcional, de campanas.js): { reto: 'DC-XXXXX', precio: precio del reto, base: precio normal }
  function agregar(p, boton, extra) {
    if (!p || typeof p.codigo !== 'string' || !RE_COD.test(p.codigo)) return;
    if (p.disponible === false) { avisar('Producto agotado', 'Este producto no se puede agregar por ahora.', null, 'alerta'); return; }
    // Registro obligatorio: si el cliente no tiene cuenta con sus datos completos, primero se registra y luego se agrega solo
    // (con precio de reto no se guarda como pendiente: al volver se agregaria a precio normal; se le pide tocar otra vez)
    if (window.DCCuenta && window.DCCuenta.activo() && !window.DCCuenta.listo()) {
      if (extra && extra.reto) { window.DCCuenta.pedirRegistro(null); avisar('Completa tus datos de entrega', 'Luego vuelve a tocar «Comprar» en tu reto para llevarlo a tu precio.', null, 'alerta'); }
      else window.DCCuenta.pedirRegistro(p);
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
      const foc = panel.querySelectorAll('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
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

  function pintar() {
    if (!drawer) return;
    cuerpo.innerHTML = '';
    pie.innerHTML = '';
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
      // Otra ciudad, ya con el minimo: el costo del envio se acuerda por WhatsApp
      const envio = el('p', 'cx-envio');
      envio.appendChild(icono('fas fa-truck'));
      envio.appendChild(document.createTextNode(' Envío a otra ciudad: te confirmamos el costo por WhatsApp.'));
      pie.appendChild(envio);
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
        : ' Sin pedido mínimo en Cartagena. Te faltan ' + peso.format(ENVIO_GRATIS - t) + ' para envío gratis.'));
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
      const retiro = e === 'taller';
      const wa = el('a', 'cx-btn whatsapp');
      wa.href = enlaceWhatsApp();
      wa.target = '_blank';
      wa.rel = 'noopener';
      wa.appendChild(icono('fab fa-whatsapp'));
      wa.appendChild(document.createTextNode(retiro ? ' Pedir para recoger en tienda' : ' Enviar pedido por WhatsApp'));
      wa.addEventListener('click', function () { evento('checkout', { valor: t, unidades: n, entrega: e, productos: disponibles().map(function (x) { return { codigo: x.c, nombre: x.n, precio: x.p, cantidad: x.q }; }) }); });
      pie.appendChild(wa);
    } else {
      pie.appendChild(el('p', 'cx-envio', 'Todos los productos de tu carrito están agotados. Quita los que no estén disponibles.'));
    }
    pie.appendChild(el('p', 'cx-nota', 'El pedido se confirma por WhatsApp. Precios y disponibilidad sujetos a confirmación.'));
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
