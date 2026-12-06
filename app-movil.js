// =============================================
// DAVIERCELL - vista app en el celular (app instalada, o ?vista=app para revisarla en el navegador)
// tema.js pone <html class="dc-vista-app">; aqui se arma lo que hace que se vea como app y no como pagina web:
//   - Barra fija abajo: Inicio (tienda) · Categorias · Carrito · Taller · Mas.
//   - Arriba, pegadas al buscador de la tienda: pestanas de categorias que se deslizan.
//   - Fila de accesos con iconos y una franja corta de envios (el detalle sale en un panel).
//   - Paneles que suben desde abajo (Categorias, Mas, Envios).
// No duplica logica: usa lo que ya existe (botones de categoria de tienda.js, DCCarrito, mostrarSeccion y
// los enlaces data-seccion de app.js). Solo se ve en pantallas de celular (app-movil.css, max-width 760px).
// =============================================
(function () {
  'use strict';
  const raiz = document.documentElement;
  if (!raiz.classList.contains('dc-vista-app')) return;
  const deVistaPrevia = !raiz.classList.contains('dc-app'); // ?vista=app en el navegador
  const WA = 'https://wa.me/573205972997?text=' + encodeURIComponent('Hola DAVIERCELL, necesito información');
  const $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, txt) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt) n.textContent = txt;
    return n;
  }
  function ico(cls) { const i = el('i', cls); i.setAttribute('aria-hidden', 'true'); return i; }
  function seccionActual() { return document.body.dataset.vista || raiz.getAttribute('data-ruta') || ''; }
  function irA(id) { if (typeof window.mostrarSeccion === 'function') window.mostrarSeccion(id); }
  function arriba(suave) {
    window.scrollTo({ top: 0, behavior: suave && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  }
  function enTienda(despues) {
    if (seccionActual() !== 'tienda') irA('tienda');
    if (despues) despues();
  }

  // ---------- Panel que sube desde abajo ----------
  let hoja = null, hojaTit = null, hojaCuerpo = null, hojaX = null, focoAntes = null, alLlenar = null;
  // El boton Atras del telefono cierra el panel (como en las apps) en vez de salir de la app:
  // al abrir se agrega un paso al historial y al cerrar se quita.
  let hojaEnHistorial = false, irDespues = null;
  // En la app la posicion la maneja la pagina (cada seccion arranca arriba); si el navegador la restaura
  // al quitar el paso del panel, deshace el "subir al comienzo".
  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) { /* sin soporte */ }
  // Cerrar el panel y LUEGO hacer algo: history.back() termina despues, y si se navega antes la deshace.
  function despuesDeCerrar(fn) {
    if (hojaAbierta() && hojaEnHistorial) { irDespues = fn; cerrarHoja(); }
    else { cerrarHoja(); fn(); }
  }
  function crearHoja() {
    hoja = el('div', 'am-hoja');
    hoja.hidden = true;
    const fondo = el('div', 'am-hoja-fondo');
    fondo.addEventListener('click', function () { cerrarHoja(); });
    const panel = el('div', 'am-hoja-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'am-hoja-tit');
    const cab = el('div', 'am-hoja-cab');
    hojaTit = el('h2', 'am-hoja-tit');
    hojaTit.id = 'am-hoja-tit';
    hojaX = el('button', 'am-hoja-x');
    hojaX.type = 'button';
    hojaX.setAttribute('aria-label', 'Cerrar');
    hojaX.appendChild(ico('fas fa-xmark'));
    hojaX.addEventListener('click', function () { cerrarHoja(); });
    cab.appendChild(hojaTit);
    cab.appendChild(hojaX);
    hojaCuerpo = el('div', 'am-hoja-cuerpo');
    // Tocar una opcion que lleva a otra parte cierra el panel (los enlaces data-seccion los maneja app.js)
    hojaCuerpo.addEventListener('click', function (e) {
      const t = e.target.closest ? e.target.closest('a, [data-cierra]') : null;
      if (!t) return;
      if (t.dcAccion) { despuesDeCerrar(t.dcAccion); return; }
      // Ir a una seccion: primero se quita el paso del panel del historial y luego se navega
      // (si no, Atras despues volveria a la misma pagina sin hacer nada).
      if (hojaEnHistorial && t.dataset.seccion) {
        e.preventDefault();
        e.stopPropagation();
        const destino = t.dataset.seccion;
        despuesDeCerrar(function () { irA(destino); });
        return;
      }
      cerrarHoja();
    });
    window.addEventListener('popstate', function () {
      if (hojaEnHistorial) { hojaEnHistorial = false; cerrarHoja(true); }
      if (irDespues) { const fn = irDespues; irDespues = null; fn(); }
    });
    panel.appendChild(el('span', 'am-hoja-asa'));
    panel.appendChild(cab);
    panel.appendChild(hojaCuerpo);
    hoja.appendChild(fondo);
    hoja.appendChild(panel);
    document.body.appendChild(hoja);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && hojaAbierta()) cerrarHoja(); });
    // Si se cambia de seccion por otro lado con el panel abierto, se cierra sin tocar el historial
    document.addEventListener('daviercell:seccion', function () { hojaEnHistorial = false; cerrarHoja(true); });
  }
  // modo 'completa': pantalla entera que entra desde la derecha (Categorias), con flecha para volver
  function abrirHoja(titulo, llenar, modo) {
    if (!hoja) crearHoja();
    const completa = modo === 'completa';
    hoja.classList.toggle('am-completa', completa);
    hojaX.textContent = '';
    hojaX.appendChild(ico(completa ? 'fas fa-arrow-left' : 'fas fa-xmark'));
    hojaX.setAttribute('aria-label', completa ? 'Volver' : 'Cerrar');
    focoAntes = document.activeElement;
    hojaTit.textContent = titulo;
    alLlenar = llenar;
    hojaCuerpo.textContent = '';
    llenar(hojaCuerpo);
    hoja.hidden = false;
    raiz.classList.add('am-hoja-abierta');
    if (!hojaEnHistorial) {
      try { history.pushState(Object.assign({}, history.state, { amHoja: 1 }), '', location.href); hojaEnHistorial = true; } catch (e) { /* sin historial: igual funciona */ }
    }
    requestAnimationFrame(function () { hoja.classList.add('visible'); });
    hojaX.focus({ preventScroll: true });
  }
  function hojaAbierta() { return raiz.classList.contains('am-hoja-abierta'); } // (mientras baja ya cuenta como cerrada)
  function cerrarHoja(sinHistorial) {
    if (!hoja || !hojaAbierta()) return;
    if (hojaEnHistorial && sinHistorial !== true) { hojaEnHistorial = false; history.back(); }
    hoja.classList.remove('visible');
    raiz.classList.remove('am-hoja-abierta');
    alLlenar = null;
    setTimeout(function () { if (!hoja.classList.contains('visible')) hoja.hidden = true; }, 220);
    marcarBarra();
    if (focoAntes && focoAntes.focus && document.body.contains(focoAntes)) focoAntes.focus({ preventScroll: true });
  }
  function repintarHoja() { if (alLlenar && hojaAbierta()) { hojaCuerpo.textContent = ''; alLlenar(hojaCuerpo); } }

  // Fotos reales de la pagina para cada opcion (personas, el taller, Davier...), con el icono chiquito en la
  // esquina para que se entienda de un vistazo. Si una foto no carga, queda el icono como antes.
  const FOTO_DE = {
    'fas fa-bag-shopping': 'it-carrito.webp', 'fas fa-house': 'hero-pill-tecnico.webp', 'fas fa-screwdriver-wrench': 'sv-pill-herramientas.webp',
    'fas fa-calendar-check': 'ft-atencion.webp', 'fas fa-hand-holding-dollar': 'vd-traer.webp', 'fas fa-user-gear': 'tc-pill-davier.webp',
    'fab fa-whatsapp': 'ben-whatsapp.webp', 'fas fa-phone': 'itb-asesoria.webp', 'fas fa-headset': 'pq-atencion.webp',
    'fas fa-file-contract': 'cond-firma.webp', 'fas fa-heart': 'itb-compra.webp', 'fas fa-moon': 'cd-tema-abandonados.webp',
    'fas fa-sun': 'itb-productos.webp', 'fas fa-shield-halved': 'pv-pill-candado.webp', 'fas fa-sliders': 'cond-candado.webp',
    'fas fa-mobile-screen-button': 'app-icono-192.png', 'fas fa-desktop': 'esp-sistemas.webp',
    'fas fa-store': 'ben-taller.webp', 'fas fa-truck': 'ben-envio.webp', 'fas fa-gift': 'pq-precios.webp', 'fas fa-cart-shopping': 'it-carrito.webp'
  };
  function avatar(icono) {
    const i = el('span', 'am-fila-ico');
    const foto = FOTO_DE[icono];
    if (!foto) { i.appendChild(ico(icono)); return i; }
    i.classList.add('am-fila-foto');
    const img = el('img');
    img.src = '/img/' + foto; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.width = 44; img.height = 44;
    img.addEventListener('error', function () { i.classList.remove('am-fila-foto'); i.textContent = ''; i.appendChild(ico(icono)); });
    i.appendChild(img);
    if (foto.indexOf('app-icono') !== 0) {
      const b = el('span', 'am-fila-insignia' + (icono === 'fab fa-whatsapp' ? ' wa' : ''));
      b.appendChild(ico(icono));
      i.appendChild(b);
    }
    return i;
  }

  // Una fila del panel: enlace a una seccion (data-seccion), enlace externo o boton con accion
  function fila(icono, texto, sub, destino) {
    let n;
    if (typeof destino === 'function') {
      n = el('button', 'am-fila');
      n.type = 'button';
      n.setAttribute('data-cierra', '');
      n.dcAccion = destino; // la corre el panel cuando termina de cerrarse
    } else if (/^(https?:|tel:)/.test(destino)) {
      n = el('a', 'am-fila');
      n.href = destino;
      if (destino.indexOf('http') === 0) { n.target = '_blank'; n.rel = 'noopener noreferrer'; }
    } else {
      n = el('a', 'am-fila');
      n.href = '/' + (destino === 'inicio' ? '' : destino);
      n.setAttribute('data-seccion', destino);
    }
    n.appendChild(avatar(icono));
    const t = el('span', 'am-fila-txt');
    t.appendChild(el('strong', '', texto));
    if (sub) t.appendChild(el('span', '', sub));
    n.appendChild(t);
    n.appendChild(ico('fas fa-chevron-right am-fila-flecha'));
    return n;
  }
  function grupo(cuerpo, titulo) {
    if (titulo) cuerpo.appendChild(el('p', 'am-grupo', titulo));
    const g = el('div', 'am-lista');
    cuerpo.appendChild(g);
    return g;
  }

  // ---------- Categorias (salen de los botones que ya arma tienda.js en #t-cats) ----------
  function categorias() {
    const nav = $('t-cats');
    if (!nav) return [];
    return Array.prototype.map.call(nav.querySelectorAll('.t-cat'), function (b) {
      const nombre = b.querySelector('.nombre'), n = b.querySelector('.n');
      return { boton: b, nombre: nombre ? nombre.textContent : b.textContent, n: n ? n.textContent : '', activa: b.classList.contains('activo') };
    });
  }
  function elegirCategoria(c) {
    enTienda();
    c.boton.click();
    arriba(false);
  }
  // Pantalla de Categorias como en las apps de tiendas: a la izquierda las categorias, a la derecha sus
  // subcategorias en circulos con la foto de un producto de verdad de cada una (DC_TIENDA.arbol de tienda.js).
  let catVista = null; // categoria marcada a la izquierda (se recuerda mientras la pantalla esta abierta)
  function fotoCirculo(url, texto) {
    const c = el('span', 'am-cg-foto' + (url === 'todo' ? ' am-cg-todo' : ''));
    if (url === 'todo') c.appendChild(ico('fas fa-border-all'));
    else if (url) {
      const img = el('img');
      img.src = url; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      img.addEventListener('error', function () { img.remove(); c.appendChild(ico('fas fa-box-open')); });
      c.appendChild(img);
    } else c.appendChild(ico('fas fa-box-open'));
    const b = el('span', 'am-cg-txt', texto);
    return [c, b];
  }
  function itemCuadricula(url, texto, accion) {
    const b = el('button', 'am-cg-item');
    b.type = 'button';
    b.setAttribute('data-cierra', '');
    fotoCirculo(url, texto).forEach(function (x) { b.appendChild(x); });
    b.dcAccion = accion;
    return b;
  }
  function irACategoria(cat, sub) {
    enTienda();
    if (window.DC_TIENDA && window.DC_TIENDA.elegir) window.DC_TIENDA.elegir(cat, sub);
    arriba(false);
  }
  function panelCategorias() {
    enTienda(); // si el catalogo no estaba cargado, entrar a la tienda lo carga
    const arbol0 = window.DC_TIENDA && window.DC_TIENDA.arbol ? window.DC_TIENDA.arbol() : null;
    catVista = null;
    if (arbol0) arbol0.forEach(function (c) { if (c.activa) catVista = c.id; });
    abrirHoja('Categorías', function (cuerpo) {
      const arbol = window.DC_TIENDA && window.DC_TIENDA.arbol ? window.DC_TIENDA.arbol() : null;
      if (!arbol || !arbol.length) { cuerpo.appendChild(el('p', 'am-vacio', 'Cargando las categorías…')); return; }
      if (!arbol.some(function (c) { return c.id === catVista; })) catVista = arbol[0].id;
      const caja = el('div', 'am-cg');
      const lado = el('div', 'am-cg-lado');
      lado.setAttribute('role', 'tablist');
      lado.setAttribute('aria-label', 'Categorías');
      const zona = el('div', 'am-cg-zona');
      zona.setAttribute('role', 'tabpanel');
      function pintarZona(c) {
        zona.textContent = '';
        zona.scrollTop = 0;
        zona.appendChild(el('h3', 'am-cg-tit', c.nombre));
        const grid = el('div', 'am-cg-grid');
        grid.appendChild(itemCuadricula(c.subs.length ? 'todo' : c.foto, c.subs.length ? 'Ver todo' : (c.n === 1 ? 'Ver el producto' : 'Ver los ' + c.n + ' productos'), function () { irACategoria(c.id, null); }));
        c.subs.forEach(function (h) {
          grid.appendChild(itemCuadricula(h.foto, h.nombre, function () { irACategoria(c.id, h.id); }));
        });
        zona.appendChild(grid);
      }
      arbol.forEach(function (c) {
        const b = el('button', 'am-cg-cat' + (c.id === catVista ? ' activa' : ''), c.nombre);
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', c.id === catVista ? 'true' : 'false');
        b.addEventListener('click', function () {
          catVista = c.id;
          Array.prototype.forEach.call(lado.children, function (x) { x.classList.toggle('activa', x === b); x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
          pintarZona(c);
        });
        lado.appendChild(b);
        if (c.id === catVista) pintarZona(c);
      });
      caja.appendChild(lado);
      caja.appendChild(zona);
      cuerpo.appendChild(caja);
      const activa = lado.querySelector('.activa');
      if (activa && activa.offsetTop > lado.clientHeight - 60) lado.scrollTop = activa.offsetTop - 80;
    }, 'completa');
  }

  // Pestanas de categorias pegadas al buscador (como las apps de tiendas)
  let pestanas = null;
  function pintarPestanas() {
    if (!pestanas) return;
    const lista = categorias();
    pestanas.textContent = '';
    pestanas.hidden = !lista.length;
    let activa = null;
    lista.forEach(function (c, i) {
      const b = el('button', 'am-pest' + (c.activa ? ' activa' : ''), i === 0 ? 'Todo' : c.nombre);
      b.type = 'button';
      if (c.activa) { b.setAttribute('aria-current', 'true'); activa = b; }
      b.addEventListener('click', function () { elegirCategoria(c); });
      pestanas.appendChild(b);
    });
    if (activa) pestanas.scrollLeft = Math.max(0, activa.offsetLeft - (pestanas.clientWidth - activa.offsetWidth) / 2);
  }
  function montarPestanas() {
    const barra = document.querySelector('#tienda .ml-barra');
    const nav = $('t-cats');
    if (!barra || !nav) return;
    pestanas = el('div', 'am-pestanas');
    pestanas.setAttribute('role', 'navigation');
    pestanas.setAttribute('aria-label', 'Categorías');
    pestanas.hidden = true;
    barra.appendChild(pestanas);
    // tienda.js vuelve a pintar #t-cats al cargar y al elegir: se copian los cambios
    new MutationObserver(function () { pintarPestanas(); repintarHoja(); }).observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    pintarPestanas();
  }

  // ---------- Accesos con iconos y franja de envios (arriba de los productos) ----------
  // En la fila de accesos se prefieren fotos con personas (en el panel Mas algunas son objetos)
  const FOTO_ACCESO = { 'fas fa-screwdriver-wrench': 'esp-pantallas.webp', 'fas fa-circle-play': 'cal-v-rapido.webp' };
  function acceso(icono, texto, color, destino) {
    let n;
    if (typeof destino === 'function') {
      n = el('button', 'am-acceso');
      n.type = 'button';
      n.addEventListener('click', destino);
    } else if (destino.indexOf('http') === 0) {
      n = el('a', 'am-acceso');
      n.href = destino; n.target = '_blank'; n.rel = 'noopener noreferrer';
    } else {
      n = el('a', 'am-acceso');
      n.href = '/' + destino;
      n.setAttribute('data-seccion', destino);
    }
    // Circulo con foto real (personas atendiendo, reparando, comprando) + aro de colores DAVIERCELL + icono chiquito
    const c = el('span', 'am-acceso-ico ' + color);
    const foto = FOTO_ACCESO[icono] || FOTO_DE[icono];
    if (foto) {
      c.classList.add('con-foto');
      const img = el('img');
      img.src = '/img/' + foto; img.alt = ''; img.decoding = 'async'; img.width = 62; img.height = 62;
      img.addEventListener('error', function () { c.classList.remove('con-foto'); c.textContent = ''; c.appendChild(ico(icono)); });
      c.appendChild(img);
      const b = el('span', 'am-acceso-insignia');
      b.appendChild(ico(icono));
      c.appendChild(b);
    } else c.appendChild(ico(icono));
    n.appendChild(c);
    n.appendChild(el('span', 'am-acceso-txt', texto));
    return n;
  }
  function verFavoritos() {
    enTienda();
    const b = $('t-favs');
    if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
    arriba(false);
  }
  function verVideos() {
    const v = $('t-videos');
    if (v && !v.hidden) v.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function panelEnvios() {
    abrirHoja('Envíos y entregas', function (cuerpo) {
      const g = grupo(cuerpo);
      // El texto sale de la misma pagina (las cajas de beneficios y el pedido minimo), asi nunca se desactualiza
      Array.prototype.forEach.call(document.querySelectorAll('#tienda .t-beneficios .t-ben, #tienda .t-segura'), function (b) {
        const f = el('div', 'am-fila am-info');
        const original = b.querySelector('i');
        f.appendChild(avatar(original ? original.className : 'fas fa-circle-info'));
        const t = el('span', 'am-fila-txt');
        const fuerte = b.querySelector('strong');
        const titulo = fuerte ? fuerte.textContent : '';
        const resto = (b.querySelector('span') || b).textContent.replace(titulo, '').trim();
        t.appendChild(el('strong', '', titulo));
        if (resto) t.appendChild(el('span', '', resto));
        f.appendChild(t);
        g.appendChild(f);
      });
      const minimo = document.querySelector('#tienda .t-minimo p');
      if (minimo) {
        const f = el('div', 'am-fila am-info');
        f.appendChild(avatar('fas fa-cart-shopping'));
        const t = el('span', 'am-fila-txt');
        const s = minimo.querySelector('strong');
        t.appendChild(el('strong', '', s ? s.textContent : 'Pedido mínimo'));
        const d = minimo.querySelector('span');
        if (d) t.appendChild(el('span', '', d.textContent));
        f.appendChild(t);
        g.appendChild(f);
      }
    });
  }
  function montarAccesos() {
    const wrap = document.querySelector('#tienda .t-wrap');
    if (!wrap) return;
    const caja = el('div', 'am-inicio');
    const fila1 = el('div', 'am-accesos');
    fila1.setAttribute('role', 'navigation');
    fila1.setAttribute('aria-label', 'Accesos rápidos');
    fila1.appendChild(acceso('fas fa-screwdriver-wrench', 'Servicio técnico', 'c1', 'servicios'));
    fila1.appendChild(acceso('fas fa-calendar-check', 'Agenda tu cita', 'c2', 'agendar'));
    fila1.appendChild(acceso('fas fa-hand-holding-dollar', 'Vende tu equipo', 'c3', 'vender'));
    const vid = acceso('fas fa-circle-play', 'Videos', 'c4', verVideos);
    fila1.appendChild(vid);
    fila1.appendChild(acceso('fas fa-heart', 'Favoritos', 'c5', verFavoritos));
    fila1.appendChild(acceso('fab fa-whatsapp', 'WhatsApp', 'c6', WA));
    // "Videos" solo si la tienda tiene videos publicados
    const videos = $('t-videos');
    const verVid = function () { vid.hidden = !videos || videos.hidden; };
    verVid();
    if (videos) new MutationObserver(verVid).observe(videos, { attributes: true, attributeFilter: ['hidden'] });
    caja.appendChild(fila1);

    const franja = el('button', 'am-franja');
    franja.type = 'button';
    franja.appendChild(ico('fas fa-truck-fast'));
    const tx = el('span', 'am-franja-txt');
    tx.appendChild(el('strong', '', 'Envío gratis en Cartagena'));
    tx.appendChild(document.createTextNode(' desde $400.000'));
    franja.appendChild(tx);
    franja.appendChild(ico('fas fa-chevron-right'));
    franja.setAttribute('aria-label', 'Envío gratis en Cartagena desde $400.000. Ver envíos y entregas');
    franja.addEventListener('click', panelEnvios);
    caja.appendChild(franja);
    wrap.insertBefore(caja, wrap.firstChild);
  }

  // ---------- Mas ----------
  function panelMas() {
    abrirHoja('Más', function (cuerpo) {
      let g = grupo(cuerpo, 'DAVIERCELL');
      g.appendChild(fila('fas fa-bag-shopping', 'Tienda', 'Accesorios y tecnología', 'tienda'));
      g.appendChild(fila('fas fa-house', 'Página principal', 'Quiénes somos y opiniones', 'inicio'));
      g.appendChild(fila('fas fa-screwdriver-wrench', 'Servicio técnico', 'Reparación de celulares', 'servicios'));
      g.appendChild(fila('fas fa-calendar-check', 'Agenda tu cita', 'Elige el día y la hora', 'agendar'));
      g.appendChild(fila('fas fa-hand-holding-dollar', 'Vende con nosotros', 'Vendemos tu equipo por ti', 'vender'));
      g.appendChild(fila('fas fa-user-gear', 'Sobre el técnico', '', 'tecnico'));
      g = grupo(cuerpo, 'Ayuda');
      g.appendChild(fila('fab fa-whatsapp', 'Escribir por WhatsApp', 'Te respondemos en horario de atención', WA));
      g.appendChild(fila('fas fa-phone', 'Llamar', '320 597 2997', 'tel:+573205972997'));
      g.appendChild(fila('fas fa-headset', 'PQRS y contacto', 'Peticiones, quejas y reclamos', 'pqrs'));
      g.appendChild(fila('fas fa-file-contract', 'Condiciones del servicio', 'Garantía y revisión', 'condiciones'));
      g = grupo(cuerpo, 'Ajustes');
      g.appendChild(fila('fas fa-heart', 'Mis favoritos', '', verFavoritos));
      const claro = raiz.getAttribute('data-tema') === 'claro';
      g.appendChild(fila(claro ? 'fas fa-moon' : 'fas fa-sun', claro ? 'Modo oscuro' : 'Modo claro', '', function () { const b = $('btn-tema'); if (b) b.click(); }));
      g.appendChild(fila('fas fa-shield-halved', 'Políticas de privacidad', '', 'privacidad'));
      const pref = $('pref-privacidad');
      if (pref && !pref.hidden) g.appendChild(fila('fas fa-sliders', 'Preferencias de privacidad', '', function () { pref.click(); }));
      if (deVistaPrevia) {
        g = grupo(cuerpo, 'Vista previa');
        g.appendChild(fila('fas fa-mobile-screen-button', 'Instalar la app', 'Gratis, en segundos', 'app'));
        g.appendChild(fila('fas fa-desktop', 'Ver la página normal', 'Salir de la vista app', function () { hojaEnHistorial = false; location.href = location.pathname + '?vista=web'; }));
      }
    });
  }

  // ---------- Barra de abajo ----------
  let barra = null, numCarrito = null;
  const TABS = [
    { id: 'inicio', ico: 'fas fa-house', txt: 'Inicio' },
    { id: 'categorias', ico: 'fas fa-table-cells-large', txt: 'Categorías' },
    { id: 'carrito', ico: 'fas fa-cart-shopping', txt: 'Carrito' },
    { id: 'taller', ico: 'fas fa-screwdriver-wrench', txt: 'Taller' },
    { id: 'mas', ico: 'fas fa-bars', txt: 'Más' }
  ];
  function tocar(id) {
    if (id !== 'categorias' && id !== 'mas' && hojaAbierta()) { despuesDeCerrar(function () { tocar(id); }); return; }
    if (id === 'inicio') {
      if (seccionActual() !== 'tienda') { irA('tienda'); arriba(false); return; }
      if (window.scrollY > 10) { arriba(true); return; }
      const todos = categorias()[0];
      if (todos && !todos.activa) todos.boton.click();
    } else if (id === 'categorias') {
      if (hojaAbierta() && hojaTit.textContent === 'Categorías') { cerrarHoja(); return; }
      panelCategorias();
      marcarBarra('categorias');
    } else if (id === 'carrito') {
      if (window.DCCarrito) window.DCCarrito.abrir();
    } else if (id === 'taller') {
      irA('servicios');
      arriba(false);
    } else if (id === 'mas') {
      if (hojaAbierta() && hojaTit.textContent === 'Más') { cerrarHoja(); return; }
      panelMas();
      marcarBarra('mas');
    }
  }
  function marcarBarra(forzado) {
    if (!barra) return;
    const s = seccionActual();
    const activa = forzado || (s === 'tienda' ? 'inicio' : (s === 'servicios' ? 'taller' : ''));
    Array.prototype.forEach.call(barra.querySelectorAll('.am-tab'), function (b) {
      const si = b.dataset.tab === activa;
      b.classList.toggle('activa', si);
      if (si) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    // Barra de estado del telefono (Android) del mismo color que lo de arriba: celeste en la tienda, oscuro en lo demas
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && window.matchMedia && window.matchMedia('(max-width: 760px)').matches) {
      if (!meta.dataset.original) meta.dataset.original = meta.getAttribute('content') || '';
      meta.setAttribute('content', s === 'tienda' ? '#2fd0ff' : meta.dataset.original);
    }
  }
  function contarCarrito() {
    if (!numCarrito || !window.DCCarrito || !window.DCCarrito.unidades) return;
    const n = window.DCCarrito.unidades();
    numCarrito.textContent = n > 99 ? '99+' : String(n);
    numCarrito.hidden = n === 0;
    const b = numCarrito.parentNode.parentNode;
    b.setAttribute('aria-label', n ? 'Carrito: ' + n + (n === 1 ? ' producto' : ' productos') : 'Carrito (vacío)');
  }
  function montarBarra() {
    barra = el('nav', 'am-barra');
    barra.setAttribute('aria-label', 'Menú de la app');
    TABS.forEach(function (t) {
      const b = el('button', 'am-tab');
      b.type = 'button';
      b.dataset.tab = t.id;
      const i = el('span', 'am-tab-ico');
      i.appendChild(ico(t.ico));
      if (t.id === 'carrito') {
        numCarrito = el('span', 'am-tab-num', '0');
        numCarrito.setAttribute('aria-hidden', 'true');
        numCarrito.hidden = true;
        i.appendChild(numCarrito);
      }
      b.appendChild(i);
      b.appendChild(el('span', 'am-tab-txt', t.txt));
      b.addEventListener('click', function () { tocar(t.id); });
      barra.appendChild(b);
    });
    document.body.appendChild(barra);
    document.addEventListener('daviercell:seccion', function () { marcarBarra(); });
    document.addEventListener('daviercell:carrito', function () { setTimeout(contarCarrito, 0); });
    window.addEventListener('storage', contarCarrito);
    contarCarrito();
    marcarBarra();
  }

  function iniciar() {
    montarBarra();
    montarPestanas();
    montarAccesos();
    // por si carrito.js termino de cargar despues
    setTimeout(contarCarrito, 600);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
