// =============================================
// TIENDA DAVIERCELL - catalogo (diseno neon)
// Usa SUPABASE_URL y SUPABASE_KEY definidas en app.js
// =============================================
(function () {
  'use strict';

  const WHATSAPP = '573205972997';
  const POR_PAGINA = 20;
  const ENVIO_GRATIS = 400000;   // mismo valor que el carrito (carrito.js) y el beneficio de la tienda
  // Rangos del filtro de precio (pensados para el catalogo actual: la mitad cuesta menos de $40.000)
  const RANGOS = [
    { id: 'r1', texto: 'Hasta $30.000', min: 0, max: 30000 },
    { id: 'r2', texto: '$30.000 a $100.000', min: 30001, max: 100000 },
    { id: 'r3', texto: 'Más de $100.000', min: 100001, max: Infinity }
  ];
  const API = SUPABASE_URL + '/rest/v1/';
  const HEADERS = { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY };
  const peso = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
  const ICONOS = {
    todos: 'fa-store', audio: 'fa-headphones', 'cargadores-y-energia': 'fa-plug', cables: 'fa-link',
    'relojes-inteligentes': 'fa-clock', videojuegos: 'fa-gamepad', 'cuidado-personal': 'fa-scissors',
    'iluminacion-y-fotografia': 'fa-lightbulb', 'tecnologia-y-accesorios': 'fa-microchip', 'hogar-y-variedades': 'fa-house'
  };
  const SIN_FOTO = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#e9eef6"/>' +
    '<rect x="40" y="22" width="40" height="76" rx="7" fill="none" stroke="#9db4d6" stroke-width="4"/>' +
    '<circle cx="60" cy="88" r="3" fill="#9db4d6"/></svg>');

  const estado = { cargado: false, cargando: false, categorias: [], productos: [], cat: null, sub: null, precio: null, texto: '', orden: 'relevancia', pagina: 1 };
  const $ = function (id) { return document.getElementById(id); };

  function el(tag, clase, texto) {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }
  function norm(s) { return (s || '').toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function precioFinal(p) { return p.precio_oferta || p.precio; }
  function urlSegura(u) { return typeof u === 'string' && /^https:\/\//i.test(u); }

  function imagen(url, alt) {
    const img = document.createElement('img');
    img.alt = alt || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', function () { if (!img.dataset.fallo) { img.dataset.fallo = '1'; img.src = SIN_FOTO; } });
    img.src = urlSegura(url) ? url : SIN_FOTO;
    return img;
  }

  async function pedir(ruta) {
    const r = await fetch(API + ruta, { headers: HEADERS });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  function pintarEstado(mensaje, reintento) {
    const grid = $('t-grid');
    grid.innerHTML = '';
    grid.appendChild(el('p', 't-vacio', mensaje));
    if (reintento) {
      const b = el('button', 't-ver', 'Reintentar');
      b.type = 'button';
      b.addEventListener('click', cargar);
      grid.appendChild(b);
    }
    $('t-conteo').textContent = '';
    $('t-paginas').hidden = true;
  }

  async function cargar() {
    if (estado.cargando) return;
    estado.cargando = true;
    pintarEstado('Cargando productos...', false);
    try {
      const res = await Promise.all([
        pedir('categorias?select=id,padre_id,nombre,slug,orden&order=orden.asc'),
        pedir('productos?select=id,categoria_id,codigo,nombre,descripcion_corta,marca,etiquetas,precio,precio_oferta,disponible,imagenes,destacado&order=nombre.asc&limit=1000')
      ]);
      estado.categorias = res[0];
      // Solo productos cuya categoria esta activa (la base ya oculta las categorias desactivadas)
      const activas = {};
      estado.categorias.forEach(function (c) { activas[c.id] = true; });
      estado.productos = res[1].filter(function (p) { return activas[p.categoria_id]; }).map(function (p) {
        p.busqueda = norm([p.nombre, p.marca, p.codigo, (p.etiquetas || []).join(' ')].join(' '));
        return p;
      });
      estado.cargado = true;
      pintarTodo();
    } catch (e) {
      console.error('Error cargando tienda:', e);
      pintarEstado('No pudimos cargar los productos. Revisa tu conexi\u00f3n e intenta de nuevo.', true);
    } finally {
      estado.cargando = false;
    }
  }

  function padres() {
    return estado.categorias.filter(function (c) { return c.padre_id === null; }).sort(function (a, b) { return a.orden - b.orden; });
  }
  function hijos(id) {
    return estado.categorias.filter(function (c) { return c.padre_id === id; }).sort(function (a, b) { return a.orden - b.orden; });
  }
  function familia(id) { return [id].concat(hijos(id).map(function (h) { return h.id; })); }
  function contar(ids) { return estado.productos.filter(function (p) { return ids.indexOf(p.categoria_id) !== -1; }).length; }

  function rango(id) { return RANGOS.filter(function (r) { return r.id === id; })[0] || null; }
  function enRango(p, r) { const v = precioFinal(p); return v >= r.min && v <= r.max; }

  // Productos de la categoria y la busqueda actuales, SIN el filtro de precio (sirve para contar cada rango)
  function base() {
    const ids = estado.sub !== null ? [estado.sub] : (estado.cat !== null ? familia(estado.cat) : null);
    const palabras = norm(estado.texto).split(/\s+/).filter(Boolean);
    return estado.productos.filter(function (p) {
      if (ids && ids.indexOf(p.categoria_id) === -1) return false;
      return palabras.every(function (w) { return p.busqueda.indexOf(w) !== -1; });
    });
  }

  function filtrados() {
    const r = rango(estado.precio);
    const lista = r ? base().filter(function (p) { return enRango(p, r); }) : base();
    const o = estado.orden;
    lista.sort(function (a, b) {
      if (a.disponible !== b.disponible) return a.disponible ? -1 : 1;
      if (o === 'precio-asc') return precioFinal(a) - precioFinal(b);
      if (o === 'precio-desc') return precioFinal(b) - precioFinal(a);
      if (o === 'nombre') return a.nombre.localeCompare(b.nombre, 'es');
      if (a.destacado !== b.destacado) return a.destacado ? -1 : 1;
      return a.nombre.localeCompare(b.nombre, 'es');
    });
    return lista;
  }

  function seleccionar(cat, sub) {
    estado.cat = cat;
    estado.sub = sub;
    estado.pagina = 1;
    pintarTodo();
  }

  function itemCat(slug, nombre, n, activo, esSub, alClic) {
    const b = el('button', 't-cat' + (activo ? ' activo' : '') + (esSub ? ' sub' : ''));
    b.type = 'button';
    const i = el('i', 'fas ' + (ICONOS[slug] || 'fa-tag'));
    i.setAttribute('aria-hidden', 'true');
    b.appendChild(i);
    b.appendChild(el('span', 'nombre', nombre));
    b.appendChild(el('span', 'n', String(n)));
    b.addEventListener('click', alClic);
    return b;
  }

  function pintarLateral() {
    const nav = $('t-cats');
    nav.innerHTML = '';
    nav.appendChild(itemCat('todos', 'Todos', estado.productos.length, estado.cat === null, false, function () { seleccionar(null, null); }));
    padres().forEach(function (c) {
      const n = contar(familia(c.id));
      if (!n) return;
      nav.appendChild(itemCat(c.slug, c.nombre, n, estado.cat === c.id && estado.sub === null, false, function () { seleccionar(c.id, null); }));
      if (estado.cat === c.id) {
        hijos(c.id).forEach(function (h) {
          const k = contar([h.id]);
          if (k) nav.appendChild(itemCat(h.slug, h.nombre, k, estado.sub === h.id, true, function () { seleccionar(c.id, h.id); }));
        });
      }
    });
  }

  function chip(texto, activo, alClic) {
    const b = el('button', 't-chip' + (activo ? ' activo' : ''), texto);
    b.type = 'button';
    b.addEventListener('click', alClic);
    return b;
  }

  function pintarChips() {
    const cont = $('t-chips');
    cont.innerHTML = '';
    cont.appendChild(chip('Todos (' + estado.productos.length + ')', estado.cat === null, function () { seleccionar(null, null); }));
    padres().forEach(function (c) {
      const n = contar(familia(c.id));
      if (n) cont.appendChild(chip(c.nombre + ' (' + n + ')', estado.cat === c.id, function () { seleccionar(c.id, null); }));
    });
    const sub = $('t-subchips');
    sub.innerHTML = '';
    if (estado.cat === null || !hijos(estado.cat).length) return;
    sub.appendChild(chip('Todas', estado.sub === null, function () { seleccionar(estado.cat, null); }));
    hijos(estado.cat).forEach(function (h) {
      const k = contar([h.id]);
      if (k) sub.appendChild(chip(h.nombre + ' (' + k + ')', estado.sub === h.id, function () { seleccionar(estado.cat, h.id); }));
    });
  }

  function icono(clase) {
    const i = el('i', clase);
    i.setAttribute('aria-hidden', 'true');
    return i;
  }

  // Tarjeta estilo marketplace: foto grande, nombre, precio grande, % OFF y envio en verde.
  // Solo se muestra lo que es verdad: nada de cuotas ni estrellas inventadas.
  function tarjeta(p) {
    const card = el('article', 't-card' + (p.disponible ? '' : ' agotado'));
    const foto = el('button', 't-foto');
    foto.type = 'button';
    foto.setAttribute('aria-label', 'Ver ' + p.nombre);
    const imgCard = imagen(p.imagenes && p.imagenes[0], p.nombre);
    foto.appendChild(imgCard);
    activarZoom(foto, imgCard, 2, false, false);
    if (!p.disponible) foto.appendChild(el('span', 't-badge agotado', 'Agotado'));
    foto.addEventListener('click', function () { abrirDetalle(p); });

    const info = el('div', 't-info');
    // La linea de la marca siempre ocupa su espacio, asi los precios quedan alineados entre tarjetas
    info.appendChild(el('span', 't-marca', p.marca || ' '));
    const h = el('h3', 't-nombre');
    const nom = el('button', 't-nombre-btn', p.nombre);
    nom.type = 'button';
    nom.addEventListener('click', function () { abrirDetalle(p); });
    h.appendChild(nom);
    info.appendChild(h);

    if (p.precio_oferta) info.appendChild(el('s', 't-antes', peso.format(p.precio)));
    const pr = el('div', 't-precio');
    pr.appendChild(el('strong', '', peso.format(precioFinal(p))));
    if (p.precio_oferta) pr.appendChild(el('span', 't-off', Math.round((1 - p.precio_oferta / p.precio) * 100) + '% OFF'));
    info.appendChild(pr);

    if (!p.disponible) info.appendChild(el('p', 't-sin', 'Sin unidades por ahora'));
    else if (precioFinal(p) >= ENVIO_GRATIS) info.appendChild(el('p', 't-envio', 'Env\u00edo gratis en Cartagena'));

    if (p.disponible && window.DCCarrito) {
      const add = el('button', 't-add');
      add.type = 'button';
      add.setAttribute('aria-label', 'Agregar ' + p.nombre + ' al carrito');
      add.appendChild(window.DCCarrito.imagen());
      add.appendChild(el('span', '', 'Agregar al carrito'));
      add.addEventListener('click', function () { window.DCCarrito.agregar(p, add); });
      info.appendChild(add);
    }

    card.appendChild(foto);
    card.appendChild(info);
    return card;
  }

  // Filtro de precio de la barra lateral, con cuantos productos hay en cada rango
  function pintarPrecios() {
    const cont = $('t-precios');
    if (!cont) return;
    cont.innerHTML = '';
    const lista = base();
    RANGOS.forEach(function (r) {
      const n = lista.filter(function (p) { return enRango(p, r); }).length;
      const activo = estado.precio === r.id;
      if (!n && !activo) return;
      const b = el('button', 'ml-rango' + (activo ? ' activo' : ''));
      b.type = 'button';
      b.setAttribute('aria-pressed', activo ? 'true' : 'false');
      b.appendChild(el('span', '', r.texto));
      b.appendChild(el('span', 'n', '(' + n + ')'));
      b.addEventListener('click', function () { estado.precio = activo ? null : r.id; estado.pagina = 1; pintarPrecios(); pintarGrid(); });
      cont.appendChild(b);
    });
    if (estado.precio) {
      const q = el('button', 'ml-quitar');
      q.type = 'button';
      q.appendChild(icono('fas fa-xmark'));
      q.appendChild(document.createTextNode(' Quitar filtro de precio'));
      q.addEventListener('click', function () { estado.precio = null; estado.pagina = 1; pintarPrecios(); pintarGrid(); });
      cont.appendChild(q);
    }
  }

  // Ruta y titulo de lo que se esta viendo (como "Tienda > Audio")
  function pintarCabeza(cantidad) {
    const cat = estado.categorias.find(function (c) { return c.id === estado.cat; });
    const sub = estado.categorias.find(function (c) { return c.id === estado.sub; });
    const texto = estado.texto.trim();
    $('t-ruta').textContent = 'Tienda' + (cat ? ' \u203a ' + cat.nombre : '') + (sub ? ' \u203a ' + sub.nombre : '');
    $('t-titulo-cat').textContent = texto ? '\u201c' + texto + '\u201d' : (sub ? sub.nombre : (cat ? cat.nombre : 'Todos los productos'));
    $('t-conteo').textContent = cantidad + (cantidad === 1 ? ' resultado' : ' resultados');
  }

  // Numeros de pagina: 1 ... 4 5 6 ... 14
  function pintarPaginas(total) {
    const cont = $('t-pag-nums');
    cont.innerHTML = '';
    const actual = estado.pagina;
    const ver = [];
    for (let i = 1; i <= total; i++) {
      if (i === 1 || i === total || Math.abs(i - actual) <= 1) ver.push(i);
    }
    let previo = 0;
    ver.forEach(function (i) {
      if (i - previo > 1) cont.appendChild(el('span', 'ml-puntos', '\u2026'));
      previo = i;
      const b = el('button', 'ml-num' + (i === actual ? ' activo' : ''), String(i));
      b.type = 'button';
      b.setAttribute('aria-label', 'P\u00e1gina ' + i);
      if (i === actual) b.setAttribute('aria-current', 'page');
      b.addEventListener('click', function () { if (i !== estado.pagina) { estado.pagina = i; pintarGrid(); irAlPanel(); } });
      cont.appendChild(b);
    });
  }

  function pintarGrid() {
    const lista = filtrados();
    const total = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
    if (estado.pagina > total) estado.pagina = total;
    const grid = $('t-grid');
    grid.innerHTML = '';
    pintarCabeza(lista.length);
    if (!lista.length) grid.appendChild(el('p', 't-vacio', 'No encontramos productos con esa b\u00fasqueda. Prueba con otra palabra, cambia de categor\u00eda o quita el filtro de precio.'));
    lista.slice((estado.pagina - 1) * POR_PAGINA, estado.pagina * POR_PAGINA).forEach(function (p) { grid.appendChild(tarjeta(p)); });
    $('t-paginas').hidden = lista.length <= POR_PAGINA;
    pintarPaginas(total);
    $('t-ant').disabled = estado.pagina <= 1;
    $('t-sig').disabled = estado.pagina >= total;
  }

  function pintarTodo() { pintarLateral(); pintarChips(); pintarPrecios(); pintarGrid(); }

  // Zoom con el cursor: la imagen se agranda y se desplaza siguiendo el mouse (o el dedo)
  function activarZoom(caja, img, base, tactil, rueda) {
    let activo = false;
    let escala = base;
    let tipo = 'mouse';

    function tope() {
      const r = img.naturalWidth && img.clientWidth ? img.naturalWidth / img.clientWidth : base;
      return Math.max(1.5, Math.min(3, r * 1.6));
    }
    function mover(e) {
      const r = caja.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const x = Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100));
      const y = Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100));
      img.style.transformOrigin = x.toFixed(1) + '% ' + y.toFixed(1) + '%';
    }
    function entrar(e) {
      if (img.dataset.fallo) return;
      activo = true;
      escala = Math.min(base, tope());
      caja.classList.add('zoom');
      mover(e);
      img.style.transform = 'scale(' + escala.toFixed(2) + ')';
    }
    function salir() {
      activo = false;
      caja.classList.remove('zoom');
      img.style.transform = '';
      img.style.transformOrigin = '';
    }

    caja.addEventListener('pointerdown', function (e) { tipo = e.pointerType || 'mouse'; });
    caja.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') entrar(e); });
    caja.addEventListener('pointermove', function (e) { if (activo) mover(e); });
    caja.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') salir(); });
    if (tactil) {
      caja.addEventListener('click', function (e) {
        if (tipo === 'mouse') return;
        if (activo) salir(); else entrar(e);
      });
    }
    if (rueda) {
      caja.addEventListener('wheel', function (e) {
        if (!activo) return;
        e.preventDefault();
        escala = Math.max(1.3, Math.min(tope(), escala + (e.deltaY < 0 ? 0.2 : -0.2)));
        img.style.transform = 'scale(' + escala.toFixed(2) + ')';
        mover(e);
      }, { passive: false });
    }
  }
  let modal = null;
  let ultimoFoco = null;

  function enlaceWhatsApp(p) {
    const msg = 'Hola DAVIERCELL, quiero este producto: ' + p.nombre + ' (C\u00f3d. ' + p.codigo + ') - ' +
      peso.format(precioFinal(p)) + '. \u00bfEst\u00e1 disponible?';
    return 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(msg);
  }

  function crearModal() {
    modal = el('div', 't-modal');
    modal.id = 't-modal';
    modal.hidden = true;
    const fondo = el('div', 't-modal-fondo');
    const caja = el('div', 't-modal-caja');
    caja.setAttribute('role', 'dialog');
    caja.setAttribute('aria-modal', 'true');
    caja.setAttribute('aria-labelledby', 'tm-titulo');
    const cerrar = el('button', 't-modal-cerrar', '\u00d7');
    cerrar.type = 'button';
    cerrar.id = 'tm-cerrar';
    cerrar.setAttribute('aria-label', 'Cerrar');
    const cuerpo = el('div', 't-modal-cuerpo');
    cuerpo.id = 'tm-cuerpo';
    caja.appendChild(cerrar);
    caja.appendChild(cuerpo);
    modal.appendChild(fondo);
    modal.appendChild(caja);
    fondo.addEventListener('click', cerrarDetalle);
    cerrar.addEventListener('click', cerrarDetalle);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && modal && !modal.hidden) cerrarDetalle(); });
    document.body.appendChild(modal);
  }

  async function cargarDescripcion(p, nodo) {
    try {
      const r = await pedir('productos?id=eq.' + encodeURIComponent(p.id) + '&select=descripcion');
      const d = r[0] && r[0].descripcion;
      if (d && nodo.isConnected) nodo.textContent = d;
    } catch (e) { console.error('Error cargando descripcion:', e); }
  }

  function abrirDetalle(p) {
    if (!modal) crearModal();
    ultimoFoco = document.activeElement;
    const cuerpo = $('tm-cuerpo');
    cuerpo.innerHTML = '';

    const galeria = el('div', 'tm-galeria');
    const principal = imagen(p.imagenes && p.imagenes[0], p.nombre);
    principal.className = 'tm-principal';
    const zona = el('div', 'tm-zoom');
    zona.appendChild(principal);
    galeria.appendChild(zona);
    activarZoom(zona, principal, 1.7, true, true);
    const fotos = (p.imagenes || []).filter(urlSegura).slice(0, 8);
    if (fotos.length > 1) {
      const minis = el('div', 'tm-minis');
      fotos.forEach(function (u) {
        const b = el('button', 'tm-mini');
        b.type = 'button';
        b.setAttribute('aria-label', 'Ver foto');
        b.appendChild(imagen(u, ''));
        b.addEventListener('click', function () { principal.src = u; });
        minis.appendChild(b);
      });
      galeria.appendChild(minis);
    }

    const info = el('div', 'tm-info');
    if (p.marca) info.appendChild(el('span', 'tm-marca', p.marca));
    const h = el('h3', 'tm-titulo', p.nombre);
    h.id = 'tm-titulo';
    info.appendChild(h);
    info.appendChild(el('span', 'tm-codigo', 'C\u00f3digo: ' + p.codigo));
    const precio = el('div', 'tm-precio');
    precio.appendChild(el('strong', 'ahora', peso.format(precioFinal(p))));
    if (p.precio_oferta) {
      precio.appendChild(el('s', 'antes', peso.format(p.precio)));
      precio.appendChild(el('span', 't-off', Math.round((1 - p.precio_oferta / p.precio) * 100) + '% OFF'));
    }
    info.appendChild(precio);
    if (p.disponible) {
      info.appendChild(precioFinal(p) >= ENVIO_GRATIS
        ? el('p', 't-envio', 'Envío gratis en Cartagena')
        : el('p', 't-retiro', 'Retiro gratis en nuestro taller · envío gratis en Cartagena en compras desde $400.000'));
    }

    // La disponibilidad la define el campo "disponible" (se maneja a mano). No se muestra el numero de stock:
    // la venta se cierra por WhatsApp y nadie lo descuenta solo, asi que un numero se desactualizaria.
    const disp = p.disponible ? 'Disponible · confirma por WhatsApp' : 'Agotado';
    info.appendChild(el('span', 'tm-disp' + (p.disponible ? '' : ' no'), disp));

    const desc = el('div', 'tm-desc', p.descripcion_corta || '');
    info.appendChild(desc);
    if (p.disponible && window.DCCarrito) {
      const agregar = el('button', 'tm-agregar');
      agregar.type = 'button';
      agregar.appendChild(window.DCCarrito.imagen());
      agregar.appendChild(document.createTextNode(' Agregar al carrito'));
      agregar.addEventListener('click', function () { window.DCCarrito.agregar(p, agregar); });
      info.appendChild(agregar);
    }
    const wa = el('a', 'btn-primario', 'Consultar por WhatsApp');
    wa.href = enlaceWhatsApp(p);
    wa.target = '_blank';
    wa.rel = 'noopener';
    info.appendChild(wa);

    cuerpo.appendChild(galeria);
    cuerpo.appendChild(info);
    modal.hidden = false;
    const cat = estado.categorias.find(function (c) { return c.id === p.categoria_id; });
    document.dispatchEvent(new CustomEvent('daviercell:producto', { detail: { codigo: p.codigo, nombre: p.nombre, categoria: cat ? cat.nombre : '' } }));
    document.body.style.overflow = 'hidden';
    $('tm-cerrar').focus();
    cargarDescripcion(p, desc);
  }

  function cerrarDetalle() {
    if (!modal) return;
    modal.hidden = true;
    document.body.style.overflow = '';
    if (ultimoFoco && ultimoFoco.focus) ultimoFoco.focus();
  }

  function irAlPanel() {
    const panel = document.querySelector('.t-principal');
    if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function enlazar() {
    const buscar = $('t-buscar');
    if (!buscar) return;
    let t = null;
    function aplicar() { estado.texto = buscar.value; estado.pagina = 1; if (estado.cargado) { pintarPrecios(); pintarGrid(); } }
    buscar.addEventListener('input', function () {
      clearTimeout(t);
      t = setTimeout(aplicar, 200);
    });
    // Enter o la lupa: busca de una vez y baja a los resultados (sin recargar la pagina)
    const form = $('t-buscar-form');
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); clearTimeout(t); aplicar(); irAlPanel(); });
    $('t-orden').addEventListener('change', function (e) { estado.orden = e.target.value; estado.pagina = 1; if (estado.cargado) pintarGrid(); });
    $('t-ant').addEventListener('click', function () { estado.pagina--; pintarGrid(); irAlPanel(); });
    $('t-sig').addEventListener('click', function () { estado.pagina++; pintarGrid(); irAlPanel(); });
  }

  const original = window.mostrarSeccion;
  if (typeof original === 'function') {
    window.mostrarSeccion = function (id) {
      original.apply(this, arguments);
      if (id === 'tienda' && !estado.cargado) cargar();
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', enlazar);
  else enlazar();
})();
