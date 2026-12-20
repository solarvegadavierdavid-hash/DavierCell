// =============================================
// CAMPANAS DE LA TIENDA (SQL 20) - lo que ve el cliente
// - "Regalo gratis": por compras desde un monto (sin contar productos en oferta), el cliente elige 1 regalo
//   de la canasta que arma Davier en /admin > Campanas (productos de bajo costo para el).
// - "Bajale el precio con tus amigos": el cliente comparte su enlace (daviercell.com/tienda?reto=XXXXXX);
//   cada amigo con cuenta le baja un poco (primero mas y al final menos) hasta el % maximo.
//   "Lo que bajo, queda": vale para 1 unidad hasta que termina el reto.
// TODAS las reglas viven en la base (SQL 20): este archivo solo muestra y llama a sus funciones.
// Sin el SQL 20, o con las campanas apagadas en /admin, no aparece nada.
// Se conecta con: tienda.js (ficha del producto), carrito.js (regalo y precio del reto), cuenta.js (Mis retos).
// =============================================
(function () {
  'use strict';
  if (typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_KEY === 'undefined') return;

  const API = SUPABASE_URL + '/rest/v1/';
  const HEADERS = { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY };
  const peso = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
  const FECHA = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });
  const DIA = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', timeZone: 'America/Bogota' });
  const RE_RETO = /^[A-Z2-9]{6}$/;
  const RE_COD = /^[A-Za-z0-9-]{3,24}$/;
  const CLAVE_REGALO = 'dc-regalo';            // codigo del regalo elegido en el carrito (solo eso)
  const CLAVE_PEND = 'dc-reto-pendiente';      // accion que quedo esperando a que el cliente inicie sesion
  const VIGENCIA_DATOS = 5 * 60 * 1000;        // los ajustes se vuelven a pedir cada 5 minutos

  function el(tag, clase, texto) {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto !== undefined && texto !== null) e.textContent = texto;
    return e;
  }
  function icono(clases) { const i = el('i', clases); i.setAttribute('aria-hidden', 'true'); return i; }
  function urlSegura(u) { return typeof u === 'string' && /^https:\/\//i.test(u) && u.length < 400; }
  function boton(texto, clase, fn) {
    const b = el('button', clase, texto);
    b.type = 'button';
    if (fn) b.addEventListener('click', fn);
    return b;
  }

  // ---------- calculos (los mismos de la base: reto_descuento en el SQL 20) ----------
  // Pesos meta+1, meta, ..., 2 (con 5 amigos: 30/25/20/15/10 %). Acumulado redondeado a $50.
  function bajado(max, meta, n) {
    if (n <= 0) return 0;
    if (n >= meta) return max;
    return Math.round(max * (n * (2 * meta + 3 - n)) / (meta * (meta + 3)) / 50) * 50;
  }
  function descuentoMax(precio, pct) { return Math.floor(precio * pct / 10000 + 1e-9) * 100; }
  function escalones(max, meta) {
    const out = [];
    for (let i = 1; i <= meta; i++) out.push(bajado(max, meta, i) - bajado(max, meta, i - 1));
    return out;
  }
  function restante(ms) {
    const min = Math.max(1, Math.ceil(ms / 60000));
    const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
    if (d >= 1) return d + ' d ' + h + ' h';
    if (h >= 1) return h + ' h ' + m + ' min';
    return m + ' min';
  }

  // ---------- datos publicos: ajustes, canasta de regalos y productos sin reto ----------
  let datos = null, datosT = 0;
  async function pedir(ruta) {
    const r = await fetch(API + ruta, { headers: HEADERS });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  function cargar(forzar) {
    if (datos && !forzar && Date.now() - datosT < VIGENCIA_DATOS) return datos;
    datosT = Date.now();
    datos = (async function () {
      const aj = (await pedir('campanas_ajustes?select=*&id=eq.1'))[0] || null;
      if (!aj || (!aj.reto_activo && !aj.regalo_activo)) return { aj: aj, regalos: [], sinReto: new Set() };
      const r = await Promise.all([
        aj.regalo_activo ? pedir('regalos?select=producto_id,unidades,entregados&activo=eq.true') : [],
        aj.reto_activo ? pedir('productos?select=id&sin_reto=eq.true&limit=1000').catch(function () { return []; }) : []
      ]);
      let regalos = [];
      const vivos = r[0].filter(function (g) { return g.unidades - g.entregados > 0; });
      if (vivos.length) {
        const prods = await pedir('productos?select=id,codigo,nombre,precio,imagenes,disponible&id=in.(' + vivos.map(function (g) { return Number(g.producto_id); }).join(',') + ')');
        regalos = prods.filter(function (p) { return p.disponible && p.precio <= aj.regalo_tope && RE_COD.test(p.codigo); }).map(function (p) {
          const g = vivos.find(function (x) { return x.producto_id === p.id; });
          return { id: p.id, codigo: p.codigo, nombre: String(p.nombre).slice(0, 90), precio: p.precio, imagen: urlSegura((p.imagenes || [])[0]) ? p.imagenes[0] : '', quedan: g.unidades - g.entregados };
        }).sort(function (a, b) { return a.precio - b.precio; });
      }
      return { aj: aj, regalos: regalos, sinReto: new Set(r[1].map(function (x) { return x.id; })) };
    })().catch(function (e) {
      // Sin SQL 20 (HTTP 4xx): no se vuelve a preguntar hasta dentro de 5 minutos. Sin internet: se reintenta en la proxima ficha.
      if (!/HTTP 4/.test(String(e && e.message))) { console.error('Campañas:', e); datosT = 0; }
      return { aj: null, regalos: [], sinReto: new Set() };
    });
    return datos;
  }
  function regaloVivo(d) {
    return !!(d && d.aj && d.aj.regalo_activo && d.regalos.length && (!d.aj.regalo_hasta || Date.parse(d.aj.regalo_hasta) > Date.now()));
  }
  function retoVivo(d) { return !!(d && d.aj && d.aj.reto_activo); }

  // ---------- sesion y funciones de la base ----------
  async function sesion() {
    try { return window.DCCuenta && window.DCCuenta.sesion ? await window.DCCuenta.sesion() : null; } catch (e) { return null; }
  }
  async function rpc(nombre, args, s) {
    if (s && s.sb) {
      const r = await s.sb.rpc(nombre, args);
      if (r.error) throw r.error;
      return r.data;
    }
    const r = await fetch(API + 'rpc/' + nombre, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, HEADERS), body: JSON.stringify(args) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  let misRetos = null;          // null = sin cargar
  async function cargarMisRetos(s) {
    s = s || await sesion();
    if (!s) { misRetos = []; return misRetos; }
    try { misRetos = (await rpc('mis_retos', {}, s)) || []; } catch (e) { console.error('Mis retos:', e); misRetos = []; }
    return misRetos;
  }
  function retoDe(productoId) {
    return (misRetos || []).find(function (r) { return r.producto && r.producto.id === productoId && r.estado !== 'canjeado'; }) ||
      (misRetos || []).find(function (r) { return r.producto && r.producto.id === productoId; }) || null;
  }

  const ERRORES = {
    sin_sesion: 'Inicia sesión para continuar.',
    correo_sin_confirmar: 'Confirma tu correo (te llegó un enlace) para participar.',
    inactivo: 'Esta campaña no está activa en este momento.',
    no_participa: 'Este producto no participa en «Bájale el precio».',
    muchos_retos: 'Ya tienes 3 retos abiertos. Cuando termine uno, puedes empezar otro.',
    eres_dueno: 'Este es tu propio reto: compártelo con tus amigos para que te ayuden.',
    vencido: 'Este reto ya terminó.',
    canjeado: 'Este reto ya se usó en una compra.',
    completo: '¡Este reto ya llegó al precio más bajo! Gracias por pasar.',
    ya_ayudaste: 'Ya ayudaste en este reto. ¡Gracias!',
    limite: 'Hoy ya ayudaste en muchos retos. Inténtalo de nuevo mañana.',
    no_existe: 'No encontramos este reto. Revisa que el enlace esté completo.',
    intenta_otra_vez: 'No pudimos crear tu reto. Inténtalo de nuevo.'
  };
  function textoError(r) {
    if (r && r.error === 'espera') return 'Ya hiciste un reto con este producto. Podrás empezar otro desde el ' + DIA.format(new Date(r.desde)) + '.';
    return (r && ERRORES[r.error]) || 'No pudimos completar la acción. Revisa tu conexión e inténtalo de nuevo.';
  }

  // Accion pendiente mientras el cliente inicia sesion o crea su cuenta (vale 24 horas)
  function guardarPendiente(x) { try { localStorage.setItem(CLAVE_PEND, JSON.stringify(Object.assign({ t: Date.now() }, x))); } catch (e) { /* sin almacenamiento */ } }
  function tomarPendiente() {
    try {
      const x = JSON.parse(localStorage.getItem(CLAVE_PEND) || 'null');
      localStorage.removeItem(CLAVE_PEND);
      return x && Date.now() - x.t < 86400000 ? x : null;
    } catch (e) { return null; }
  }

  // ---------- condiciones (texto que ve el cliente) ----------
  // OJO: texto de reglas pendiente de aprobacion de Davier antes de publicar (Ley 1480, art. 33).
  function condicionesReto(aj) {
    return [
      'Descuento de hasta el ' + String(aj.reto_pct).replace('.', ',').replace(/,0$/, '') + ' % sobre el precio normal del producto, repartido entre ' + aj.reto_ayudas + ' amigos: cada amigo baja una parte, primero más y al final menos.',
      'Cada amigo ayuda entrando con su propia cuenta de daviercell.com (correo confirmado), una sola vez por reto. Nadie puede ayudarse a sí mismo.',
      'Tienes ' + aj.reto_horas + ' horas desde que empiezas. El precio que alcances, aunque no lleguen todos tus amigos, vale para 1 unidad hasta que termine el reto.',
      'Participan productos desde ' + peso.format(aj.reto_minimo) + ' que no estén en oferta. No se acumula con otras promociones.',
      'Pides por WhatsApp como siempre; tu código va en el mensaje. El pedido se confirma según disponibilidad.',
      'Máximo 3 retos abiertos a la vez y 1 reto por producto cada 30 días. Sin sorteos ni azar: el precio baja solo por las ayudas.'
    ];
  }
  function condicionesRegalo(aj) {
    return [
      'Por compras desde ' + peso.format(aj.regalo_minimo) + ' eliges 1 regalo gratis de la canasta (regalos de hasta ' + peso.format(aj.regalo_tope) + ' cada uno).',
      'Para el monto no cuentan los productos que ya están en oferta. Si bajaste un precio con tus amigos, cuenta el precio que pagas.',
      'Un regalo por pedido, hasta agotar las unidades de cada regalo' + (aj.regalo_hasta ? ', y hasta el ' + FECHA.format(new Date(aj.regalo_hasta)) : '') + '.',
      'El regalo se entrega junto con tu pedido, que se confirma por WhatsApp.'
    ];
  }
  function bloqueCondiciones(titulo, lineas, clase) {
    const d = el('details', 'cp-cond ' + (clase || ''));
    d.appendChild(el('summary', '', titulo));
    const ul = el('ul');
    lineas.forEach(function (t) { ul.appendChild(el('li', '', t)); });
    d.appendChild(ul);
    return d;
  }

  // ---------- compartir el reto ----------
  function enlaceReto(r) { return location.origin + '/tienda?reto=' + r.codigo; }
  function textoCompartir(r) {
    return '¡Ayúdame a bajarle el precio a ' + r.producto.nombre + ' en DAVIERCELL! Entra con tu cuenta y toca «Ayudar»: cada amigo le baja un poco 👉 ' + enlaceReto(r);
  }
  function botonesCompartir(r) {
    const fila = el('div', 'cp-compartir');
    const wa = el('a', 'cp-btn cp-wa');
    wa.href = 'https://wa.me/?text=' + encodeURIComponent(textoCompartir(r));
    wa.target = '_blank';
    wa.rel = 'noopener';
    wa.appendChild(icono('fab fa-whatsapp'));
    wa.appendChild(document.createTextNode(' Compartir por WhatsApp'));
    fila.appendChild(wa);
    const copiar = boton('', 'cp-btn cp-sec');
    copiar.appendChild(icono('fas fa-link'));
    copiar.appendChild(document.createTextNode(' Copiar enlace'));
    copiar.addEventListener('click', async function () {
      try { await navigator.clipboard.writeText(enlaceReto(r)); copiar.lastChild.nodeValue = ' ¡Enlace copiado!'; }
      catch (e) { window.prompt('Copia tu enlace:', enlaceReto(r)); }
      setTimeout(function () { copiar.lastChild.nodeValue = ' Copiar enlace'; }, 2500);
    });
    fila.appendChild(copiar);
    if (navigator.share) {
      const mas = boton('', 'cp-btn cp-sec cp-mas');
      mas.setAttribute('aria-label', 'Compartir por otra aplicación');
      mas.appendChild(icono('fas fa-share-nodes'));
      mas.addEventListener('click', function () { navigator.share({ title: 'DAVIERCELL', text: textoCompartir(r).replace(' 👉 ' + enlaceReto(r), ''), url: enlaceReto(r) }).catch(function () { /* cancelado */ }); });
      fila.appendChild(mas);
    }
    return fila;
  }

  // Barra de avance: "3 de 5 amigos"
  function avance(r) {
    const caja = el('div', 'cp-avance');
    const barra = el('div', 'cp-barra');
    barra.setAttribute('role', 'progressbar');
    barra.setAttribute('aria-valuemin', '0');
    barra.setAttribute('aria-valuemax', String(r.meta));
    barra.setAttribute('aria-valuenow', String(r.ayudas));
    barra.setAttribute('aria-label', r.ayudas + ' de ' + r.meta + ' amigos');
    for (let i = 0; i < r.meta; i++) barra.appendChild(el('span', i < r.ayudas ? 'lleno' : ''));
    caja.appendChild(barra);
    caja.appendChild(el('p', 'cp-avance-txt', r.ayudas + ' de ' + r.meta + ' ' + (r.meta === 1 ? 'amigo' : 'amigos') +
      (r.ayudas < r.meta ? ' · el próximo le baja ' + peso.format(r.siguiente) : ' · ¡llegaste al precio más bajo!')));
    return caja;
  }
  function relojReto(r) {
    const p = el('p', 'cp-reloj');
    p.appendChild(icono('far fa-clock'));
    const t = document.createTextNode('');
    p.appendChild(t);
    const fin = Date.parse(r.vence);
    function poner() {
      const falta = fin - Date.now();
      t.nodeValue = falta > 0 ? ' Termina en ' + restante(falta) : ' El reto terminó';
      return falta > 0;
    }
    poner();
    p.title = 'Hasta el ' + FECHA.format(new Date(fin));
    const id = setInterval(function () { if (!p.isConnected || !poner()) clearInterval(id); }, 30000);
    return p;
  }

  // ---------- ficha del producto (la llama tienda.js) ----------
  let fichaActual = null;      // { p, zona, enOferta } de la ficha abierta
  function ficha(p, info, enOferta) {
    if (!p || !info) return;
    const zona = el('div', 'cp-ficha');
    zona.hidden = true;
    info.appendChild(zona);
    fichaActual = { p: p, zona: zona, enOferta: !!enOferta };
    pintarFicha(fichaActual);
  }
  async function pintarFicha(f, accion) {
    const d = await cargar();
    if (!f.zona.isConnected) return;
    const p = f.p;
    const conRegalo = regaloVivo(d) && !f.enOferta && p.precio >= d.aj.regalo_minimo;
    const conReto = retoVivo(d) && !f.enOferta && p.disponible && p.precio >= d.aj.reto_minimo && !d.sinReto.has(p.id);
    f.zona.textContent = '';
    f.zona.hidden = !conRegalo && !conReto;
    if (conRegalo) {
      const g = el('div', 'cp-regalo-ficha');
      g.appendChild(el('span', 'cp-regalo-ico', '🎁'));
      const t = el('div');
      t.appendChild(el('strong', '', 'Con este producto eliges un regalo gratis'));
      t.appendChild(el('span', '', 'De hasta ' + peso.format(d.aj.regalo_tope) + ': ' + d.regalos.slice(0, 3).map(function (x) { return x.nombre; }).join(', ') + (d.regalos.length > 3 ? ' y más' : '') + '. Lo eliges en el carrito.'));
      g.appendChild(t);
      f.zona.appendChild(g);
      f.zona.appendChild(bloqueCondiciones('Condiciones del regalo', condicionesRegalo(d.aj), 'claro'));
    }
    if (!conReto) return;
    const box = el('section', 'cp-reto');
    box.setAttribute('aria-label', 'Bájale el precio con tus amigos');
    f.zona.appendChild(box);
    const s = await sesion();
    if (s && misRetos === null) await cargarMisRetos(s);
    if (!box.isConnected) return;
    const r = s ? retoDe(p.id) : null;
    pintarReto(box, f, d, r, s);
    if (accion === 'iniciar' && !r && s) iniciar(box, f, d, s, box.querySelector('.cp-aviso'), box.querySelector('.cp-btn.cp-pri'));
  }

  function cabeceraReto(box, titulo) {
    const cab = el('div', 'cp-reto-cab');
    cab.appendChild(el('span', 'cp-reto-sello', 'Bájale el precio'));
    cab.appendChild(el('strong', 'cp-reto-tit', titulo));
    box.appendChild(cab);
  }
  function pintarReto(box, f, d, r, s) {
    box.textContent = '';
    const p = f.p, aj = d.aj;
    const aviso = el('p', 'cp-aviso');
    aviso.setAttribute('role', 'status');
    aviso.hidden = true;
    if (!r || r.estado === 'vencido' || r.estado === 'canjeado') {
      const max = descuentoMax(p.precio, aj.reto_pct);
      cabeceraReto(box, 'Bájalo hasta ' + peso.format(p.precio - max) + ' con ' + aj.reto_ayudas + ' amigos');
      const pasos = escalones(max, aj.reto_ayudas).map(function (x) { return '−\u2060' + peso.format(x); }).join(' · ');
      box.appendChild(el('p', 'cp-reto-txt', 'Comparte tu enlace. Cada amigo que entra con su cuenta le baja: ' + pasos + '.'));
      if (r && r.estado === 'canjeado') box.appendChild(el('p', 'cp-reto-nota', 'Ya compraste este producto con tu precio de reto. ¡Gracias!'));
      else if (r && r.estado === 'vencido') box.appendChild(el('p', 'cp-reto-nota', 'Tu reto anterior con este producto terminó en ' + peso.format(r.precio_actual) + '.'));
      const b = boton('Quiero bajarlo', 'cp-btn cp-pri');
      b.addEventListener('click', function () { iniciar(box, f, d, s, aviso, b); });
      box.appendChild(b);
      box.appendChild(aviso);
      box.appendChild(bloqueCondiciones('Condiciones', condicionesReto(aj)));
      return;
    }
    // Reto abierto (activo o completo)
    cabeceraReto(box, r.estado === 'completo' ? '¡Lo lograste! Tu precio: ' + peso.format(r.precio_actual) : 'Tu precio ahora: ' + peso.format(r.precio_actual));
    const pr = el('p', 'cp-reto-precio');
    pr.appendChild(el('s', '', peso.format(r.precio_base)));
    pr.appendChild(el('span', 'cp-ahorro', 'Ahorras ' + peso.format(r.descuento)));
    box.appendChild(pr);
    const nov = novedadReto(r);
    if (nov) box.appendChild(nov);
    box.appendChild(avance(r));
    box.appendChild(relojReto(r));
    if (r.estado !== 'completo') box.appendChild(botonesCompartir(r));
    if (window.DCCarrito && r.producto.disponible) {
      const comprar = boton('', 'cp-btn cp-pri');
      comprar.appendChild(window.DCCarrito.imagen ? window.DCCarrito.imagen() : icono('fas fa-cart-shopping'));
      comprar.appendChild(document.createTextNode(' Comprar a ' + peso.format(r.precio_actual)));
      comprar.addEventListener('click', function () {
        window.DCCarrito.agregar(p, comprar, { reto: r.canje, precio: r.precio_actual, base: r.precio_base });
      });
      box.appendChild(comprar);
    }
    box.appendChild(el('p', 'cp-reto-nota', 'Tu código: ' + r.canje + '. Va solo en tu pedido de WhatsApp; no lo compartas.'));
    box.appendChild(bloqueCondiciones('Condiciones', condicionesReto(aj)));
  }

  async function iniciar(box, f, d, s, aviso, b) {
    s = s || await sesion();
    if (!s) {
      guardarPendiente({ tipo: 'iniciar', producto: f.p.id });
      if (window.DCCuenta && window.DCCuenta.entrar) window.DCCuenta.entrar('Inicia sesión o crea tu cuenta gratis para bajarle el precio a este producto con tus amigos.');
      return;
    }
    if (b) b.disabled = true;
    try {
      const r = await rpc('reto_iniciar', { p_producto: f.p.id }, s);
      if (r && r.error) {
        if (aviso) { aviso.textContent = textoError(r); aviso.hidden = false; }
        if (b) b.disabled = false;
        return;
      }
      await cargarMisRetos(s);
      pintarReto(box, f, d, r, s);
      document.dispatchEvent(new CustomEvent('daviercell:reto', { detail: { accion: 'iniciar', codigo: f.p.codigo } }));
    } catch (e) {
      console.error('Iniciar reto:', e);
      if (aviso) { aviso.textContent = textoError(null); aviso.hidden = false; }
      if (b) b.disabled = false;
    }
  }

  // ---------- el amigo llega por el enlace: daviercell.com/tienda?reto=XXXXXX ----------
  let modal = null, cajaModal = null, focoAntes = null;
  function crearModal() {
    modal = el('div', 'cp-modal');
    modal.hidden = true;
    const fondo = el('div', 'cp-modal-fondo');
    fondo.addEventListener('click', cerrarModal);
    cajaModal = el('div', 'cp-modal-caja');
    cajaModal.setAttribute('role', 'dialog');
    cajaModal.setAttribute('aria-modal', 'true');
    cajaModal.setAttribute('aria-labelledby', 'cp-modal-tit');
    modal.appendChild(fondo);
    modal.appendChild(cajaModal);
    document.body.appendChild(modal);
    document.addEventListener('keydown', function (e) {
      if (!modal || modal.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrarModal(); return; }
      if (e.key !== 'Tab') return;
      const foc = cajaModal.querySelectorAll('button:not([disabled]), a[href], summary');
      if (!foc.length) return;
      const pri = foc[0], ult = foc[foc.length - 1];
      if (e.shiftKey && document.activeElement === pri) { e.preventDefault(); ult.focus(); }
      else if (!e.shiftKey && document.activeElement === ult) { e.preventDefault(); pri.focus(); }
    }, true);
  }
  function abrirModal() {
    if (!modal) crearModal();
    if (modal.hidden) focoAntes = document.activeElement;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function cerrarModal() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    const otro = document.querySelector('.t-modal:not([hidden]), .cx-drawer:not([hidden]), .ct-modal:not([hidden])');
    document.body.style.overflow = otro ? 'hidden' : '';
    if (focoAntes && focoAntes.focus && document.contains(focoAntes)) focoAntes.focus();
  }
  function cerrarX() {
    const x = boton('×', 'cp-modal-x', cerrarModal);
    x.setAttribute('aria-label', 'Cerrar');
    return x;
  }

  async function abrirReto(codigo, ayudarYa) {
    abrirModal();
    cajaModal.textContent = '';
    cajaModal.appendChild(cerrarX());
    const tit = el('h2', 'cp-modal-tit', 'Bájale el precio');
    tit.id = 'cp-modal-tit';
    cajaModal.appendChild(tit);
    cajaModal.appendChild(el('p', 'cp-cargando', 'Cargando…'));
    const s = await sesion();
    let r = null;
    try { r = await rpc('reto_ver', { p_codigo: codigo }, s); } catch (e) { console.error('Ver reto:', e); }
    const d = await cargar();
    pintarAmigo(r, s, d, ayudarYa);
  }

  // El amigo tambien puede bajarle el precio a lo que el quiera: asi se vuelve viral
  function bloqueTuyo(r) {
    const tuyo = el('div', 'cp-tuyo');
    tuyo.appendChild(el('strong', '', '¿Tú también quieres bajarle el precio a algo?'));
    tuyo.appendChild(el('span', '', 'Escoge un producto en la tienda, toca «Quiero bajarlo» y comparte tu enlace.'));
    tuyo.appendChild(boton(r.producto.disponible ? 'Ver este producto' : 'Ir a la tienda', 'cp-btn cp-sec', function () {
      if (r.producto.disponible) irProducto(r.producto.codigo); else { cerrarModal(); if (window.mostrarSeccion) window.mostrarSeccion('tienda'); }
    }));
    return tuyo;
  }

  function pintarAmigo(r, s, d, ayudarYa, mensaje) {
    cajaModal.textContent = '';
    cajaModal.appendChild(cerrarX());
    const tit = el('h2', 'cp-modal-tit');
    tit.id = 'cp-modal-tit';
    cajaModal.appendChild(tit);
    if (!r || r.error) {
      tit.textContent = 'Bájale el precio';
      cajaModal.appendChild(el('p', 'cp-modal-txt', r && r.error ? textoError(r) : 'No pudimos cargar el reto. Revisa tu conexión e inténtalo de nuevo.'));
      cajaModal.appendChild(boton('Ir a la tienda', 'cp-btn cp-pri', function () { cerrarModal(); if (window.mostrarSeccion) window.mostrarSeccion('tienda'); }));
      cajaModal.querySelector('button.cp-btn').focus();
      return;
    }
    tit.textContent = r.soy_dueno ? 'Este es tu reto' : r.dueno + ' te pide ayuda';
    const prod = el('div', 'cp-modal-prod');
    const img = el('img');
    img.alt = '';
    img.width = 88;
    img.height = 88;
    img.decoding = 'async';
    if (urlSegura(r.producto.imagen)) img.src = r.producto.imagen; else img.className = 'vacia';
    prod.appendChild(img);
    const pt = el('div');
    pt.appendChild(el('strong', '', r.producto.nombre));
    const precio = el('p', 'cp-reto-precio');
    precio.appendChild(el('span', 'cp-ahora', peso.format(r.precio_actual)));
    if (r.descuento > 0) precio.appendChild(el('s', '', peso.format(r.precio_base)));
    pt.appendChild(precio);
    prod.appendChild(pt);
    cajaModal.appendChild(prod);
    cajaModal.appendChild(avance(r));
    if (r.estado === 'activo' || r.estado === 'completo') cajaModal.appendChild(relojReto(r));

    const aviso = el('p', 'cp-aviso');
    aviso.setAttribute('role', 'status');
    aviso.hidden = !mensaje;
    if (mensaje) { aviso.textContent = mensaje; aviso.classList.add('ok'); }

    let principal = null;
    if (r.soy_dueno) {
      const nov = novedadReto(r);
      if (nov) cajaModal.insertBefore(nov, cajaModal.querySelector('.cp-modal-prod'));
      cajaModal.appendChild(el('p', 'cp-modal-txt', 'Comparte tu enlace con tus amigos: cada uno que entre con su cuenta te baja el precio.'));
      if (r.estado === 'activo') cajaModal.appendChild(botonesCompartir(r));
      principal = boton('Ver el producto', 'cp-btn cp-pri', function () { irProducto(r.producto.codigo); });
    } else if (r.estado === 'activo' && !r.ya_ayude) {
      cajaModal.appendChild(el('p', 'cp-modal-txt', 'Juega un jueguito de segundos y le bajas ' + peso.format(r.siguiente) + ' a ' + r.dueno + '. Es gratis: solo necesitas tu cuenta de DAVIERCELL.'));
      principal = boton('', 'cp-btn cp-pri cp-grande cp-jugar', function () { ayudar(r, d); });
      principal.appendChild(el('span', 'cp-jugar-ico', '🎮'));
      principal.appendChild(document.createTextNode(' Jugar y bajarle ' + peso.format(r.siguiente)));
      if (ayudarYa && s) setTimeout(function () { abrirJuego(r, s, d); }, 0);
    } else {
      const txt = r.ya_ayude ? 'Ya ayudaste en este reto. ¡Gracias!' : r.estado === 'completo' ? r.dueno + ' ya llegó al precio más bajo. ¡Gracias por pasar!' : r.estado === 'canjeado' ? 'Este reto ya se usó en una compra.' : 'Este reto ya terminó.';
      cajaModal.appendChild(el('p', 'cp-modal-txt', txt));
    }
    if (principal) cajaModal.appendChild(principal);
    cajaModal.appendChild(aviso);
    if (!r.soy_dueno) cajaModal.appendChild(bloqueTuyo(r));
    if (d && d.aj) cajaModal.appendChild(bloqueCondiciones('Condiciones', condicionesReto(d.aj)));
    const foco = principal || cajaModal.querySelector('.cp-btn') || cajaModal.querySelector('.cp-modal-x');
    if (foco) foco.focus();
  }

  // "Jugar y bajarle": sin sesion pide entrar (y al volver abre el juego solo); con sesion abre el juego
  async function ayudar(r, d) {
    const s = await sesion();
    if (!s) {
      guardarPendiente({ tipo: 'ayudar', codigo: r.codigo });
      cerrarModal();
      if (window.DCCuenta && window.DCCuenta.entrar) window.DCCuenta.entrar('Inicia sesión o crea tu cuenta gratis para ayudar a tu amigo. Al terminar, vuelves al juego.');
      return;
    }
    abrirJuego(r, s, d);
  }

  // ---------- Jueguitos para ayudar (SIN AZAR) ----------
  // El amigo juega 10-15 segundos (globos, martillo o tijera; sale uno distinto cada vez) y al terminar
  // se envia la ayuda. El juego NO decide cuanto baja: el monto se dice ANTES, es el mismo para todos
  // (lo calcula la base) y no se puede perder. Sin suerte no es juego de azar (Ley 643 de 2001) y la
  // publicidad queda clara (Ley 1480). Sin animaciones si el telefono las tiene apagadas o es sencillo.
  const reposo = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  function sinAnimar() { return !!reposo.matches || document.documentElement.classList.contains('dc-liviano'); }
  function pausa(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function menos(x) { return '−\u2060' + peso.format(x); }
  // n partes iguales redondeadas a $50; la ultima completa el total exacto
  function partir(total, n) {
    const base = Math.max(0, Math.floor(total / n / 50) * 50);
    const out = [];
    for (let i = 0; i < n - 1; i++) out.push(base);
    out.push(total - base * (n - 1));
    return out;
  }
  // El numero corre de "desde" a "hasta" (como un contador)
  function contar(nodo, desde, hasta, ms) {
    if (sinAnimar() || desde === hasta) { nodo.textContent = peso.format(hasta); return; }
    const t0 = performance.now();
    nodo._cuenta = t0;
    (function paso(t) {
      if (nodo._cuenta !== t0) return;
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      nodo.textContent = peso.format(Math.round((desde + (hasta - desde) * e) / 50) * 50);
      if (k < 1) requestAnimationFrame(paso); else nodo.textContent = peso.format(hasta);
    })(t0);
  }
  // Etiqueta "−$420" que sube y se desvanece sobre el juego
  function flotar(campo, x, y, texto) {
    if (sinAnimar()) return;
    const f = el('span', 'cp-j-flota', texto);
    f.setAttribute('aria-hidden', 'true');
    f.style.left = x + 'px';
    f.style.top = y + 'px';
    campo.appendChild(f);
    setTimeout(function () { f.remove(); }, 900);
  }
  function confeti(caja) {
    if (sinAnimar()) return;
    const capa = el('div', 'cp-confeti');
    capa.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 28; i++) {
      const c = el('i', 'k' + (i % 5));
      c.style.left = (3 + Math.random() * 94) + '%';
      c.style.animationDelay = Math.round(Math.random() * 350) + 'ms';
      c.style.animationDuration = (1100 + Math.round(Math.random() * 700)) + 'ms';
      capa.appendChild(c);
    }
    caja.appendChild(capa);
    setTimeout(function () { capa.remove(); }, 2400);
  }

  // Juego 1: revienta los 5 globos
  function juegoGlobos(zona, monto, avanzar, fin) {
    zona.appendChild(el('p', 'cp-j-instr', 'Revienta los 5 globos'));
    const campo = el('div', 'cp-j-campo cp-globos');
    zona.appendChild(campo);
    let quedan = 5;
    partir(monto, 5).forEach(function (x, i) {
      const g = boton('', 'cp-globo c' + i);
      g.setAttribute('aria-label', 'Reventar globo ' + (i + 1) + ' de 5');
      g.addEventListener('click', function () {
        if (g.classList.contains('reventado')) return;
        g.classList.add('reventado');
        g.setAttribute('aria-disabled', 'true');
        flotar(campo, g.offsetLeft + g.offsetWidth / 2, g.offsetTop + 10, menos(x));
        avanzar(x);
        if (--quedan === 0) fin();
        else { const sig = campo.querySelector('.cp-globo:not(.reventado)'); if (sig && document.activeElement === g) sig.focus(); }
      });
      campo.appendChild(g);
    });
    return campo.querySelector('.cp-globo');
  }
  // Juego 2: tres martillazos al precio
  function juegoMartillo(zona, monto, avanzar, fin, precio) {
    zona.appendChild(el('p', 'cp-j-instr', 'Dale 3 martillazos al precio'));
    const campo = el('div', 'cp-j-campo cp-martillo');
    zona.appendChild(campo);
    const partes = partir(monto, 3);
    let golpes = 0;
    const tag = boton('', 'cp-etiqueta');
    tag.setAttribute('aria-label', 'Golpear el precio (faltan 3 golpes)');
    const txt = el('span', 'cp-etq-txt', peso.format(precio));
    tag.appendChild(txt);
    let actual = precio;
    ['k1', 'k2', 'k3'].forEach(function (k) { const g = el('span', 'cp-grieta ' + k); g.setAttribute('aria-hidden', 'true'); tag.appendChild(g); });
    const mazo = el('span', 'cp-mazo', '🔨');
    mazo.setAttribute('aria-hidden', 'true');
    campo.appendChild(tag);
    campo.appendChild(mazo);
    tag.addEventListener('click', function () {
      if (golpes >= 3) return;
      golpes++;
      [tag, mazo].forEach(function (x) { x.classList.remove('golpe'); void x.offsetWidth; x.classList.add('golpe'); });
      tag.classList.add('g' + golpes);
      flotar(campo, tag.offsetLeft + tag.offsetWidth / 2, tag.offsetTop, menos(partes[golpes - 1]));
      const nuevo = avanzar(partes[golpes - 1]);
      contar(txt, actual, nuevo, 300);
      actual = nuevo;
      if (golpes < 3) { tag.setAttribute('aria-label', 'Golpear el precio (faltan ' + (3 - golpes) + ' golpes)'); return; }
      tag.setAttribute('aria-disabled', 'true');
      tag.setAttribute('aria-label', 'Precio roto');
      tag.classList.add('rota');
      fin();
    });
    return tag;
  }
  // Juego 3: desliza la tijera para cortar el precio
  function juegoTijera(zona, monto, avanzar, fin) {
    zona.appendChild(el('p', 'cp-j-instr', 'Desliza la tijera hasta el final para cortar el precio'));
    const campo = el('div', 'cp-j-campo cp-tijera');
    zona.appendChild(campo);
    const pista = el('div', 'cp-tijera-pista');
    const tij = el('span', 'cp-tijera-ico', '✂️');
    tij.setAttribute('aria-hidden', 'true');
    const r = el('input', 'cp-tijera-rango');
    r.type = 'range';
    r.min = '0';
    r.max = '100';
    r.step = '1';
    r.value = '0';
    r.setAttribute('aria-label', 'Cortar el precio: desliza hasta el final');
    pista.appendChild(tij);
    pista.appendChild(r);
    campo.appendChild(pista);
    let hecho = 0, dado = 0, listo = false;
    function mover() {
      if (listo) { r.value = '100'; return; }
      const v = Math.max(hecho, Number(r.value) || 0);   // no se devuelve
      r.value = String(v);
      hecho = v;
      pista.style.setProperty('--avance', v + '%');
      const meta = v >= 100 ? monto : Math.floor(monto * v / 100 / 50) * 50;
      if (meta > dado) { avanzar(meta - dado); dado = meta; }
      if (v >= 100) { listo = true; r.disabled = true; pista.classList.add('cortada'); fin(); }
    }
    r.addEventListener('input', mover);
    r.addEventListener('change', mover);
    return r;
  }
  const JUEGOS = [juegoGlobos, juegoMartillo, juegoTijera];

  function abrirJuego(r, s, d) {
    cajaModal.textContent = '';
    cajaModal.appendChild(cerrarX());
    const tit = el('h2', 'cp-modal-tit', 'Juega y bájale el precio a ' + r.dueno);
    tit.id = 'cp-modal-tit';
    cajaModal.appendChild(tit);
    const monto = r.siguiente;
    cajaModal.appendChild(el('p', 'cp-j-regla', 'Tu ayuda le baja ' + peso.format(monto) + '. Es lo mismo para todos: aquí no hay suerte y nadie pierde.'));
    const marcador = el('div', 'cp-j-marcador');
    marcador.appendChild(el('span', '', 'Precio de ' + r.dueno));
    const pp = el('strong', 'cp-j-precio', peso.format(r.precio_actual));
    marcador.appendChild(pp);
    cajaModal.appendChild(marcador);
    const zona = el('div', 'cp-juego');
    cajaModal.appendChild(zona);
    const saltar = boton('Prefiero ayudar sin jugar', 'cp-j-saltar', function () { terminar(); });
    cajaModal.appendChild(saltar);
    let bajo = 0, listo = false;
    const juego = JUEGOS[Math.floor(Math.random() * JUEGOS.length)];
    const primero = juego(zona, monto, function (x) {
      const antes = r.precio_actual - bajo;
      bajo = Math.min(monto, bajo + x);
      contar(pp, antes, r.precio_actual - bajo, 450);
      return r.precio_actual - bajo;
    }, function () { terminar(); }, r.precio_actual);
    if (primero) primero.focus();
    async function terminar() {
      if (listo) return;
      listo = true;
      saltar.disabled = true;
      zona.classList.add('fin');
      if (bajo < monto) contar(pp, r.precio_actual - bajo, r.precio_actual - monto, 450);
      await pausa(sinAnimar() ? 0 : 650);
      const res = await enviarAyuda(r.codigo);
      if (!modal || modal.hidden) return;
      if (!res || res.error) {
        pintarAmigo(r, s, d, false);
        const av = cajaModal.querySelector('.cp-aviso');
        if (av) { av.textContent = textoError(res); av.classList.remove('ok'); av.hidden = false; }
        return;
      }
      pintarFiesta(res, s, d);
      document.dispatchEvent(new CustomEvent('daviercell:reto', { detail: { accion: 'ayudar' } }));
    }
  }
  async function enviarAyuda(codigo) {
    const s = await sesion();
    if (!s) return { error: 'sin_sesion' };
    try { return await rpc('reto_ayudar', { p_codigo: codigo }, s); } catch (e) { console.error('Ayudar:', e); return null; }
  }
  // Pantalla de celebracion: el precio baja rodando, confeti y la barra se llena
  function pintarFiesta(r, s, d) {
    cajaModal.textContent = '';
    cajaModal.appendChild(cerrarX());
    const completo = r.estado === 'completo';
    const tit = el('h2', 'cp-modal-tit', completo ? '¡' + r.dueno + ' llegó al precio más bajo!' : '¡Gracias por ayudar!');
    tit.id = 'cp-modal-tit';
    cajaModal.appendChild(tit);
    const fiesta = el('div', 'cp-fiesta');
    fiesta.appendChild(el('p', 'cp-fiesta-baja', menos(r.bajo)));
    fiesta.appendChild(el('p', 'cp-fiesta-txt', 'gracias a ti'));
    const pr = el('p', 'cp-fiesta-precio');
    pr.appendChild(el('s', '', peso.format(r.precio_base)));
    const ahora = el('strong', '', peso.format(r.precio_actual + r.bajo));
    pr.appendChild(ahora);
    fiesta.appendChild(pr);
    cajaModal.appendChild(fiesta);
    const av = avance(r);
    const nuevo = av.querySelectorAll('.cp-barra span')[r.ayudas - 1];
    if (nuevo && !sinAnimar()) nuevo.classList.add('nuevo');
    cajaModal.appendChild(av);
    const aviso = el('p', 'cp-aviso ok', '¡Listo! Le bajaste ' + peso.format(r.bajo) + ' a ' + r.dueno + '. Ahora el precio va en ' + peso.format(r.precio_actual) + '.');
    aviso.setAttribute('role', 'status');
    cajaModal.appendChild(aviso);
    cajaModal.appendChild(bloqueTuyo(r));
    if (d && d.aj) cajaModal.appendChild(bloqueCondiciones('Condiciones', condicionesReto(d.aj)));
    contar(ahora, r.precio_actual + r.bajo, r.precio_actual, 1300);
    confeti(fiesta);
    const foco = cajaModal.querySelector('.cp-tuyo .cp-btn') || cajaModal.querySelector('.cp-modal-x');
    if (foco) foco.focus({ preventScroll: true });
    cajaModal.scrollTop = 0;
  }
  // El dueno ve quien le ayudo desde la ultima vez que miro su reto
  function novedadReto(r) {
    const clave = 'dc-reto-visto-' + r.codigo;
    let antes = null;
    try { antes = JSON.parse(localStorage.getItem(clave) || 'null'); } catch (e) { /* sin almacenamiento */ }
    try { localStorage.setItem(clave, JSON.stringify({ a: r.ayudas, d: r.descuento })); } catch (e) { /* sin almacenamiento */ }
    if (!antes || !(r.ayudas > antes.a)) return null;
    const n = r.ayudas - antes.a, bajo = r.descuento - (antes.d || 0);
    const b = el('div', 'cp-novedad');
    b.setAttribute('role', 'status');
    b.appendChild(el('span', 'cp-novedad-ico', '🎉'));
    b.appendChild(el('span', '', (n === 1 ? '¡1 amigo te ayudó!' : '¡' + n + ' amigos te ayudaron!') + ' Le bajaron ' + menos(bajo) + ' desde la última vez.'));
    return b;
  }

  function irProducto(codigo) {
    cerrarModal();
    location.href = '/tienda?p=' + encodeURIComponent(codigo);
  }

  // ---------- carrito (lo llama carrito.js) ----------
  // ctx: { base: suma que cuenta para el regalo (sin productos en oferta; retos a su precio), excluidos: hay productos en oferta }
  function regaloElegido(d) {
    let cod = null;
    try { cod = localStorage.getItem(CLAVE_REGALO); } catch (e) { /* sin almacenamiento */ }
    return cod && d ? d.regalos.find(function (g) { return g.codigo === cod; }) || null : null;
  }
  function elegirRegalo(cod) {
    try { if (cod) localStorage.setItem(CLAVE_REGALO, cod); else localStorage.removeItem(CLAVE_REGALO); } catch (e) { /* sin almacenamiento */ }
  }
  let datosListos = null;      // copia sincronica de los datos para el carrito y el mensaje
  function firmaRegalo(d) {
    if (!regaloVivo(d)) return '';
    return [d.aj.regalo_minimo, d.aj.regalo_tope].concat(d.regalos.map(function (g) { return g.codigo + ':' + g.precio; })).join('|');
  }
  function carrito(pie, ctx) {
    // Datos al dia (cada 5 minutos se vuelven a pedir); si cambiaron, el carrito se repinta una vez
    // Solo se repinta si cambia lo que se ve (asi no se pierde el foco del teclado sin motivo)
    cargar().then(function (d) {
      if (d === datosListos) return;
      const antes = firmaRegalo(datosListos);
      datosListos = d;
      if (firmaRegalo(d) !== antes && window.DCCarrito && window.DCCarrito.repintar) window.DCCarrito.repintar();
    });
    if (!datosListos) return;
    const d = datosListos;
    if (!regaloVivo(d) || !ctx || ctx.base <= 0) return;
    const min = d.aj.regalo_minimo;
    const caja = el('div', 'cx-regalo');
    if (ctx.base < min) {
      const falta = min - ctx.base;
      const fila = el('p', 'cx-regalo-falta');
      fila.appendChild(el('span', 'cx-regalo-ico', '🎁'));
      fila.appendChild(document.createTextNode(' Te faltan ' + peso.format(falta) + ' para elegir un regalo gratis (hasta ' + peso.format(d.aj.regalo_tope) + ').'));
      caja.appendChild(fila);
      const barra = el('div', 'cx-regalo-barra');
      const lleno = el('span');
      lleno.style.width = Math.max(4, Math.min(100, Math.round(ctx.base / min * 100))) + '%';
      barra.appendChild(lleno);
      caja.appendChild(barra);
      if (ctx.excluidos) caja.appendChild(el('small', 'cx-regalo-nota', 'Los productos en oferta no cuentan para el regalo.'));
      pie.appendChild(caja);
      return;
    }
    const elegido = regaloElegido(d);
    caja.classList.add('listo');
    caja.appendChild(el('p', 'cx-regalo-tit', elegido ? '🎁 Tu regalo gratis: ' + elegido.nombre : '🎁 ¡Elige tu regalo gratis!'));
    const lista = el('div', 'cx-regalo-lista');
    lista.setAttribute('role', 'radiogroup');
    lista.setAttribute('aria-label', 'Elige tu regalo gratis');
    d.regalos.forEach(function (g) {
      const b = el('button', 'cx-regalo-op' + (elegido && elegido.codigo === g.codigo ? ' activo' : ''));
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', elegido && elegido.codigo === g.codigo ? 'true' : 'false');
      const im = el('img');
      im.alt = '';
      im.loading = 'lazy';
      if (g.imagen) im.src = g.imagen; else im.className = 'vacia';
      b.appendChild(im);
      b.appendChild(el('span', 'cx-regalo-nom', g.nombre));
      const pr = el('span', 'cx-regalo-pr');
      pr.appendChild(el('strong', '', 'Gratis'));
      pr.appendChild(el('s', '', peso.format(g.precio)));
      b.appendChild(pr);
      b.addEventListener('click', function () {
        elegirRegalo(elegido && elegido.codigo === g.codigo ? null : g.codigo);
        if (window.DCCarrito && window.DCCarrito.repintar) window.DCCarrito.repintar(g.codigo);
      });
      lista.appendChild(b);
    });
    caja.appendChild(lista);
    if (ctx.excluidos) caja.appendChild(el('small', 'cx-regalo-nota', 'Los productos en oferta no cuentan para el monto del regalo.'));
    pie.appendChild(caja);
  }
  function lineasMensaje(ctx) {
    const d = datosListos;
    if (!regaloVivo(d) || !ctx || ctx.base < d.aj.regalo_minimo) return [];
    const g = regaloElegido(d);
    return [g ? '🎁 Regalo gratis elegido: ' + g.nombre.slice(0, 55) + ' (Cód. ' + g.codigo + ')' : '🎁 Mi compra tiene regalo gratis (lo elijo con ustedes)'];
  }

  // ---------- Mi cuenta: "Mis retos" (lo llama cuenta.js) ----------
  function seccionCuenta(cont) {
    const sec = el('section', 'cp-cuenta');
    sec.hidden = true;
    cont.appendChild(sec);
    (async function () {
      const d = await cargar();
      if (!retoVivo(d)) return;
      const lista = await cargarMisRetos();
      if (!sec.isConnected) return;
      const vivos = lista.filter(function (r) { return r.estado === 'activo' || r.estado === 'completo'; });
      sec.hidden = false;
      sec.appendChild(el('h3', 'cp-cuenta-tit', 'Mis retos «Bájale el precio»'));
      if (!vivos.length) {
        sec.appendChild(el('p', 'cp-cuenta-vacio', 'No tienes retos abiertos. En la tienda, abre un producto y toca «Quiero bajarlo».'));
        return;
      }
      vivos.forEach(function (r) {
        const it = el('div', 'cp-cuenta-item');
        it.appendChild(el('strong', '', r.producto.nombre));
        it.appendChild(el('span', '', r.ayudas + ' de ' + r.meta + ' amigos · ahora ' + peso.format(r.precio_actual) + ' · termina en ' + restante(Date.parse(r.vence) - Date.now())));
        it.appendChild(boton('Ver mi reto', 'cp-btn cp-sec', function () { irProducto(r.producto.codigo); }));
        sec.appendChild(it);
      });
    })();
  }

  // ---------- arranque ----------
  function revisarEnlace() {
    let cod = null;
    try { cod = new URLSearchParams(location.search).get('reto'); } catch (e) { return; }
    if (cod === null) return;
    try {
      const u = new URL(location.href);
      u.searchParams.delete('reto');
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    } catch (e) { /* navegador viejo */ }
    cod = String(cod).trim().toUpperCase();
    if (!RE_RETO.test(cod)) { abrirModal(); pintarAmigo({ error: 'no_existe' }, null, null); return; }
    abrirReto(cod, false);
  }
  function alCambiarSesion(e) {
    misRetos = null;
    if (!e.detail || !e.detail.conectado) { if (fichaActual && fichaActual.zona.isConnected) pintarFicha(fichaActual); return; }
    const pend = tomarPendiente();
    if (pend && pend.tipo === 'ayudar' && RE_RETO.test(pend.codigo || '')) { abrirReto(pend.codigo, true); return; }
    if (fichaActual && fichaActual.zona.isConnected) {
      pintarFicha(fichaActual, pend && pend.tipo === 'iniciar' && pend.producto === fichaActual.p.id ? 'iniciar' : null);
    }
  }
  // ---------- tarjeta de bienvenida del regalo (como las tiendas grandes, pero sin trucos) ----------
  // Sale abajo, NO bloquea la pagina, maximo 1 vez al dia por navegador y solo si la campana del regalo
  // esta activa y tiene regalos con unidades. Siempre dice el monto minimo (Ley 1480: publicidad clara).
  // Espera a que se cierren el aviso de privacidad, el aviso "Comprar aqui es facil" y cualquier ventana.
  const CLAVE_BIENV = 'dc-regalo-aviso';
  let bienv = null, bienvTimer = null, bienvIntentos = 0, bienvRevisada = false;
  function hoyCO() {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date()); } catch (e) { return new Date().toISOString().slice(0, 10); }
  }
  function bienvVistaHoy() {
    try { return localStorage.getItem(CLAVE_BIENV) === hoyCO(); } catch (e) { return true; }   // sin almacenamiento: no se muestra (no sabriamos si ya salio)
  }
  function tiendaVisible() {
    const t = document.getElementById('tienda');
    return !!t && !t.classList.contains('oculto');
  }
  function visible(x) { return !!x && !x.hidden && getComputedStyle(x).display !== 'none'; }
  function hayOtroAviso() {
    if (document.querySelector('.dc-compra')) return true;
    // la tarjeta de ofertas (tienda.js) va primero: mientras decide o esta en pantalla, el regalo espera
    if (document.documentElement.dataset.ofertasAviso || document.querySelector('.t-of-aviso')) return true;
    if (visible(document.querySelector('.dc-consent'))) return true;
    if (document.querySelector('.ap-icono')) return true;   // tarjeta del icono nuevo (app de iPhone)
    // el aviso "Comprar aqui es facil" todavia no ha salido (sale a los 1,2 s y se recuerda 30 dias)
    try { if (Date.now() - Number(localStorage.getItem('dc-aviso-compra') || 0) > 30 * 864e5) return true; } catch (e) { return true; }
    if (modal && !modal.hidden) return true;
    return !!document.querySelector('.t-modal:not([hidden]), .cx-drawer:not([hidden]), .ct-modal:not([hidden])');
  }
  function programarBienvenida(ms) {
    clearTimeout(bienvTimer);
    if (bienv || bienvRevisada || bienvVistaHoy()) return;
    bienvTimer = setTimeout(intentarBienvenida, ms);
  }
  // Una sola promocion por visita: si en esta visita ya salio la tarjeta de ofertas, el regalo sale en la proxima
  // (no se marca como visto hoy, para que si salga en otra visita del mismo dia)
  function promoYaEnVisita() {
    try { return sessionStorage.getItem('dc-promo-visita') === 'ofertas'; } catch (e) { return false; }
  }
  function intentarBienvenida() {
    if (bienv || bienvRevisada || bienvVistaHoy() || !tiendaVisible()) return;
    if (hayOtroAviso()) {
      // reintenta cada 4 s mientras siga en la tienda (maximo 10 minutos)
      if (++bienvIntentos < 150) bienvTimer = setTimeout(intentarBienvenida, 4000);
      return;
    }
    if (promoYaEnVisita()) return;
    bienvRevisada = true;   // en esta visita se pregunta una sola vez a la base
    cargar().then(function (d) {
      if (!regaloVivo(d)) return;
      if (promoYaEnVisita()) return;
      if (!tiendaVisible() || hayOtroAviso() || bienvVistaHoy()) { bienvRevisada = false; programarBienvenida(4000); return; }
      mostrarBienvenida(d);
    });
  }
  function textoRegalo(aj) {
    return 'Por compras desde ' + peso.format(aj.regalo_minimo) + ' eliges 1 regalo de la canasta, de hasta ' + peso.format(aj.regalo_tope) + '.' +
      (aj.regalo_hasta ? ' Hasta el ' + DIA.format(new Date(aj.regalo_hasta)) + ' o hasta agotar unidades.' : ' Hasta agotar unidades.');
  }
  function fotoRegalo(g, clase) {
    const img = el('img', clase || '');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    if (g.imagen) img.src = g.imagen; else img.classList.add('vacia');
    return img;
  }
  function mostrarBienvenida(d) {
    try { localStorage.setItem(CLAVE_BIENV, hoyCO()); } catch (e) { /* sin almacenamiento */ }
    const a = el('aside', 'cp-bienv');
    a.setAttribute('role', 'dialog');
    a.setAttribute('aria-modal', 'false');
    a.setAttribute('aria-labelledby', 'cp-bienv-tit');
    const x = boton('', 'cp-bienv-x', function () { cerrarBienvenida(); });
    x.setAttribute('aria-label', 'Cerrar aviso del regalo');
    x.appendChild(icono('fas fa-xmark'));
    const cab = el('div', 'cp-bienv-cab');
    const ico = el('span', 'cp-bienv-ico');
    ico.appendChild(icono('fas fa-gift'));
    const txt = el('div', '');
    const h = el('h2', 'cp-bienv-tit', 'Regalo gratis con tu compra');
    h.id = 'cp-bienv-tit';
    txt.appendChild(h);
    txt.appendChild(el('p', 'cp-bienv-sub', textoRegalo(d.aj)));
    cab.appendChild(ico);
    cab.appendChild(txt);
    const fotos = el('div', 'cp-bienv-fotos');
    fotos.setAttribute('aria-hidden', 'true');
    d.regalos.slice(0, 4).forEach(function (g) { fotos.appendChild(fotoRegalo(g)); });
    if (d.regalos.length > 4) fotos.appendChild(el('span', 'cp-bienv-mas', '+' + (d.regalos.length - 4)));
    const acc = el('div', 'cp-bienv-acc');
    const ver = boton('Ver regalos', 'cp-btn cp-pri', function () { cerrarBienvenida(); abrirRegalos(d); });
    const no = boton('Ahora no', 'cp-btn cp-sec', function () { cerrarBienvenida(); });
    acc.appendChild(ver);
    acc.appendChild(no);
    a.appendChild(x);
    a.appendChild(cab);
    a.appendChild(fotos);
    a.appendChild(acc);
    document.body.appendChild(a);
    bienv = a;
    document.addEventListener('keydown', escBienvenida);
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (bienv === a) a.classList.add('visible'); }); });
  }
  function escBienvenida(e) { if (e.key === 'Escape' && bienv && !(modal && !modal.hidden)) cerrarBienvenida(); }
  function cerrarBienvenida() {
    clearTimeout(bienvTimer);
    if (!bienv) return;
    const a = bienv;
    bienv = null;
    document.removeEventListener('keydown', escBienvenida);
    a.classList.remove('visible');
    setTimeout(function () { a.remove(); }, 300);
  }
  // Ventana con todos los regalos y sus condiciones (no se puede "agregar" aqui: se elige en el carrito)
  function abrirRegalos(d) {
    abrirModal();
    cajaModal.textContent = '';
    cajaModal.appendChild(cerrarX());
    const tit = el('h2', 'cp-modal-tit', 'Regalo gratis con tu compra');
    tit.id = 'cp-modal-tit';
    cajaModal.appendChild(tit);
    cajaModal.appendChild(el('p', 'cp-modal-txt', textoRegalo(d.aj) + ' Lo escoges en el carrito antes de enviar tu pedido por WhatsApp.'));
    const ul = el('ul', 'cp-regalos');
    d.regalos.forEach(function (g) {
      const li = el('li', '');
      li.appendChild(fotoRegalo(g));
      li.appendChild(el('span', '', g.nombre));
      ul.appendChild(li);
    });
    cajaModal.appendChild(ul);
    cajaModal.appendChild(bloqueCondiciones('Condiciones del regalo', condicionesRegalo(d.aj)));
    const ir = boton('Ver la tienda', 'cp-btn cp-pri', function () {
      cerrarModal();
      if (!tiendaVisible() && window.mostrarSeccion) window.mostrarSeccion('tienda');
    });
    cajaModal.appendChild(ir);
    ir.focus({ preventScroll: true });
    cajaModal.scrollTop = 0;
  }

  function arrancar() {
    revisarEnlace();
    document.addEventListener('daviercell:sesion', alCambiarSesion);
    // Los datos se piden solo cuando hacen falta (ficha, carrito con productos o la tarjeta del regalo: 1 vez por visita)
    const original = window.mostrarSeccion;
    if (typeof original === 'function') {
      window.mostrarSeccion = function (id) {
        original.apply(this, arguments);
        if (id === 'tienda') programarBienvenida(2500); else cerrarBienvenida();
      };
    }
    if (tiendaVisible()) programarBienvenida(2500);
  }

  window.DCCampanas = {
    ficha: ficha,
    carrito: carrito,
    lineasMensaje: lineasMensaje,
    seccionCuenta: seccionCuenta,
    bajado: bajado,
    descuentoMax: descuentoMax
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar);
  else arrancar();
})();
