// =============================================
// DAVIERCELL - "Vende con nosotros" (consignacion)
// La solicitud NO se guarda en la pagina: se arma el mensaje y se abre WhatsApp con todo listo.
// La verificacion de seguridad (cedula, IMEI, estado del equipo, acuerdo firmado) se hace en persona en el taller.
// Categorias estilo marketplace: el cliente escribe que vende y se le sugiere la categoria, o la elige
// en la cuadricula (categoria -> tipo). Son las mismas categorias de la tienda (se leen de la base).
// =============================================
(function () {
  'use strict';
  const WHATSAPP = '573205972997';
  const PRECIO_MINIMO = 10000;
  const form = document.getElementById('form-vender');
  if (!form) return;
  const DC = window.DC_CATEGORIAS;
  const norm = DC ? DC.norm : function (s) { return (s || '').toString().toLowerCase().trim(); };
  const $ = function (id) { return document.getElementById(id); };
  const aviso = $('vd-aviso');
  const exito = $('vd-exito');
  const enlaceExito = $('vd-exito-wa');
  const busca = $('vd-busca');
  const lista = $('vd-sugerencias');
  const cuadricula = $('vd-cats');
  const cajaSubs = $('vd-subs');
  const chips = $('vd-chips');
  const elegidaCaja = $('vd-elegida');
  const campoImei = $('vd-imei-campo');
  const campoOtro = $('vd-otro-campo');
  const f = form.elements;
  const imei = f.vd_imei;
  const precio = f.vd_precio;
  form.noValidate = true;   // el orden de los avisos lo pone el envio: primero la categoria
  const peso = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });

  // Respaldo por si la base no responde: el mismo arbol de la tienda (diciembre 2026)
  const RESPALDO = [
    ['Audio', ['Audífonos Bluetooth', 'Autoradios', 'Manos libres con cable', 'Micrófonos y megáfonos', 'Parlantes', 'Radios', 'Vinchas Bluetooth']],
    ['Cargadores y energía', ['Cargadores de carro', 'Cargadores de pared', 'Pilas y baterías', 'Power banks', 'Regletas y multipuertos']],
    ['Cables', ['Cables 4 en 1', 'Cables Lightning (iPhone)', 'Cables USB tipo C', 'Cables de audio y video', 'Cables de datos y carga', 'Cables micro USB (V8)']],
    ['Relojes inteligentes', ['Smartwatch']],
    ['Videojuegos', ['Accesorios de juego', 'Consolas', 'Controles y volantes']],
    ['Cuidado personal', ['Cortapelos y barberas', 'Planchas para el cabello', 'Rasuradoras y recortadoras']],
    ['Iluminación y fotografía', ['Accesorios de foto y video', 'Aros y luces para foto y video', 'Cintas LED', 'Cámaras de acción', 'Linternas', 'Linternas de cabeza', 'Luces para bicicleta y llantas', 'Lámparas y bombillos', 'Selfie y trípodes']],
    ['Tecnología y accesorios', ['Cámaras y candados de seguridad', 'Memorias', 'Redes y WiFi', 'Soportes para celular', 'TV y antenas', 'Teclados y mouse', 'Teléfonos y calculadoras']],
    ['Hogar y variedades', ['Básculas', 'Cintas adhesivas', 'Encendedores', 'Masajeadores', 'Mini ventiladores', 'Piscinas', 'Raquetas mata mosquitos']]
  ];
  // Lo que mas se consigna. Si la tienda aun no tiene esta categoria, se agrega aqui de primera.
  const EQUIPOS = ['Celulares y tablets', ['Celulares', 'Tablets']];
  const OTRO = 'Otro';

  let arbol = armar(RESPALDO);
  let abierta = null;          // categoria abierta en la cuadricula
  let elegida = null;          // { cat, sub } o { cat: 'Otro' }
  let sugeridas = [];
  const auto = { marca: '', modelo: '' };   // lo ultimo que llenamos solos
  let activa = -1;

  function armar(lista) {
    const a = lista.map(function (x) { return { nombre: x[0], subs: x[1].slice() }; });
    const hay = a.some(function (c) { return c.subs.some(function (s) { return norm(s) === 'celulares'; }); });
    if (!hay) a.unshift({ nombre: EQUIPOS[0], subs: EQUIPOS[1].slice() });
    return a;
  }

  // ---------- Categorias de la base (las mismas de la tienda); se piden solo cuando se ve el formulario ----------
  let pedido = false;
  function cargarDeLaBase() {
    if (pedido || typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_KEY === 'undefined') return;
    pedido = true;
    fetch(SUPABASE_URL + '/rest/v1/categorias?select=id,padre_id,nombre,orden&order=orden.asc', {
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }
    }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (cats) {
      if (!Array.isArray(cats) || !cats.length) return;
      const orden = function (a, b) { return a.orden - b.orden; };
      const raices = cats.filter(function (c) { return c.padre_id === null; }).sort(orden);
      const nuevo = raices.map(function (r) {
        return [r.nombre, cats.filter(function (c) { return c.padre_id === r.id; }).sort(orden).map(function (c) { return c.nombre; })];
      });
      if (!nuevo.length) return;
      arbol = armar(nuevo);
      if (!elegida) pintarCuadricula();
    }).catch(function () { /* sin conexion: se queda el respaldo */ });
  }
  if ('IntersectionObserver' in window) {
    const ojo = new IntersectionObserver(function (e) { if (e.some(function (x) { return x.isIntersecting; })) { cargarDeLaBase(); ojo.disconnect(); } });
    ojo.observe(form);
  } else cargarDeLaBase();

  function el(tag, clase, texto) {
    const n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto) n.textContent = texto;
    return n;
  }
  function icono(clase) { const i = el('i', clase); i.setAttribute('aria-hidden', 'true'); return i; }
  // Foto real de la categoria; si es una categoria nueva sin foto, queda su icono
  function fotoCategoria(cat, clase) {
    const src = DC ? DC.foto(cat === OTRO ? 'otro' : cat) : '';
    const caja = el('span', clase);
    if (src) {
      const img = el('img');
      img.src = src; img.alt = ''; img.width = 360; img.height = 270;
      img.loading = 'lazy'; img.decoding = 'async';
      caja.appendChild(img);
    } else caja.appendChild(icono(DC ? DC.icono(cat) : 'fas fa-box-open'));
    return caja;
  }

  // ---------- Cuadricula: categoria principal -> tipo ----------
  function pintarCuadricula() {
    cuadricula.textContent = '';
    arbol.concat([{ nombre: OTRO, subs: [] }]).forEach(function (c) {
      const b = el('button', 'vd-cat-btn');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(abierta === c.nombre));
      b.appendChild(fotoCategoria(c.nombre, 'vd-cat-foto'));
      b.appendChild(el('span', 'vd-cat-nombre', c.nombre === OTRO ? 'Otro producto' : c.nombre));
      b.addEventListener('click', function () { abrirCategoria(c); });
      cuadricula.appendChild(b);
    });
  }
  function abrirCategoria(c) {
    if (c.nombre === OTRO) { elegir(OTRO, ''); return; }
    if (!c.subs.length) { elegir(c.nombre, ''); return; }
    abierta = c.nombre;
    cuadricula.querySelectorAll('.vd-cat-btn').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.querySelector('.vd-cat-nombre').textContent === c.nombre));
    });
    $('vd-subs-tit').textContent = c.nombre + ': ¿qué tipo de producto es?';
    chips.textContent = '';
    c.subs.forEach(function (s) {
      const b = el('button', 'vd-chip', s);
      b.type = 'button';
      b.addEventListener('click', function () { elegir(c.nombre, s); });
      chips.appendChild(b);
    });
    cajaSubs.hidden = false;
    const primero = chips.querySelector('button');
    if (primero && window.matchMedia('(max-width: 639px)').matches) cajaSubs.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ---------- Elegir y cambiar ----------
  function elegir(cat, sub) {
    elegida = { cat: cat, sub: sub };
    $('vd-ruta').textContent = cat === OTRO ? 'Otro producto' : (sub ? cat + ' › ' + sub : cat);
    const marco = $('vd-elegida-foto');
    marco.textContent = '';
    marco.appendChild(fotoCategoria(cat, 'vd-elegida-img'));
    elegidaCaja.hidden = false;
    cuadricula.hidden = true;
    cajaSubs.hidden = true;
    $('vd-buscar-caja').hidden = true;
    $('vd-o').hidden = true;
    cerrarSugerencias();
    aviso.hidden = true;
    ajustarCampos();
  }
  $('vd-cambiar').addEventListener('click', function () {
    elegida = null;
    elegidaCaja.hidden = true;
    cuadricula.hidden = false;
    $('vd-buscar-caja').hidden = false;
    $('vd-o').hidden = false;
    abierta = null;
    pintarCuadricula();
    ajustarCampos();
    busca.focus();
  });

  // Campos que dependen de la categoria
  function ajustarCampos() {
    const s = elegida ? norm(elegida.sub) : '';
    const esCel = s === 'celulares';
    const esTab = s === 'tablets';
    const esEquipo = esCel || esTab || s === 'smartwatch';
    const marcaObligatoria = esEquipo || s === 'consolas';
    // IMEI: obligatorio en celulares; en tablets solo si tiene SIM
    campoImei.hidden = !(esCel || esTab);
    imei.required = esCel;
    $('vd-imei-nota').textContent = esTab ? '(solo si tiene SIM; marca *#06# o míralo en Ajustes)' : '(marca *#06# en el equipo para verlo)';
    if (campoImei.hidden) { imei.value = ''; imei.setCustomValidity(''); }
    form.querySelectorAll('.vd-equipo').forEach(function (c) { c.hidden = !esEquipo; });
    form.querySelectorAll('.vd-solo-cel').forEach(function (c) { c.hidden = !(esCel || esTab); });
    if (!esEquipo) f.vd_color.value = '';
    if (!(esCel || esTab)) f.vd_capacidad.value = '';
    f.vd_marca.required = marcaObligatoria;
    $('vd-marca-opc').hidden = marcaObligatoria;
    // "Otro": cuenta que es
    const otro = !!elegida && elegida.cat === OTRO;
    campoOtro.hidden = !otro;
    f.vd_otro.required = otro;
    if (!otro) f.vd_otro.value = '';
    // Marcas sugeridas segun la categoria
    const dl = $('vd-marcas');
    dl.textContent = '';
    (elegida && DC ? DC.marcasDe(elegida.cat) : []).forEach(function (m) { const o = el('option'); o.value = m; dl.appendChild(o); });
  }

  // ---------- Buscador: "escribe que vendes" y se sugiere la categoria ----------
  function buscarCategorias(texto) {
    const q = norm(texto);
    if (q.length < 2) return [];
    const palabras = q.split(' ').filter(function (w) { return w.length >= 3; });
    const pistas = {};
    if (DC) DC.pistas.forEach(function (p, i) { if (p[0].test(q) && !(p[1] in pistas)) pistas[p[1]] = 40 - i; });
    const res = [];
    arbol.forEach(function (c) {
      const subs = c.subs.length ? c.subs : [''];
      subs.forEach(function (s) {
        const ns = norm(s);
        const terminos = [ns, norm(c.nombre)].concat(DC && s ? DC.palabras(s).split(',').map(norm) : []).filter(Boolean);
        let puntos = pistas[ns] || 0;
        terminos.forEach(function (t, i) {
          if (t.length >= 3 && (' ' + q + ' ').indexOf(' ' + t) !== -1) puntos = Math.max(puntos, 20 + t.length - (i === 1 ? 8 : 0));
          palabras.forEach(function (w) {
            if (t.split(' ').some(function (tw) { return tw.indexOf(w) === 0; })) puntos = Math.max(puntos, 8 + w.length - (i === 1 ? 4 : 0));
          });
        });
        if (puntos) res.push({ cat: c.nombre, sub: s, puntos: puntos });
      });
    });
    return res.sort(function (a, b) { return b.puntos - a.puntos; }).slice(0, 6);
  }
  function pintarSugerencias() {
    lista.textContent = '';
    activa = -1;
    if (norm(busca.value).length < 2) { cerrarSugerencias(); return; }
    sugeridas.forEach(function (r, i) {
      const li = el('li', 'vd-sug');
      li.id = 'vd-sug-' + i;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.appendChild(fotoCategoria(r.cat, 'vd-sug-foto'));
      const t = el('span');
      t.appendChild(el('strong', '', r.sub || r.cat));
      if (r.sub) t.appendChild(el('small', '', 'en ' + r.cat));
      li.appendChild(t);
      li.addEventListener('mousedown', function (e) { e.preventDefault(); });   // que el campo no pierda el foco
      li.addEventListener('click', function () { tomar(r); });
      lista.appendChild(li);
    });
    const otro = el('li', 'vd-sug vd-sug-otro');
    otro.id = 'vd-sug-' + sugeridas.length;
    otro.setAttribute('role', 'option');
    otro.setAttribute('aria-selected', 'false');
    otro.appendChild(icono('fas fa-ellipsis'));
    const t2 = el('span');
    t2.appendChild(el('strong', '', sugeridas.length ? 'No es ninguna de estas' : 'No encontramos esa categoría'));
    t2.appendChild(el('small', '', 'Elegir «Otro producto» y contarnos qué es'));
    otro.appendChild(t2);
    otro.addEventListener('mousedown', function (e) { e.preventDefault(); });
    otro.addEventListener('click', function () { tomar({ cat: OTRO, sub: '' }); });
    lista.appendChild(otro);
    lista.hidden = false;
    busca.setAttribute('aria-expanded', 'true');
  }
  function cerrarSugerencias() {
    lista.hidden = true;
    activa = -1;
    busca.setAttribute('aria-expanded', 'false');
    busca.removeAttribute('aria-activedescendant');
  }
  function marcarActiva(i) {
    const items = lista.querySelectorAll('.vd-sug');
    if (!items.length) return;
    activa = (i + items.length) % items.length;
    items.forEach(function (li, k) { li.setAttribute('aria-selected', String(k === activa)); });
    busca.setAttribute('aria-activedescendant', items[activa].id);
    items[activa].scrollIntoView({ block: 'nearest' });
  }
  // Al tomar una sugerencia se llenan marca y modelo con lo que escribio (si estan vacios)
  function tomar(r) {
    const texto = busca.value.trim().replace(/\s+/g, ' ');
    elegir(r.cat, r.sub);
    if (r.cat === OTRO) { if (!f.vd_otro.value) f.vd_otro.value = texto.slice(0, 60); f.vd_otro.focus(); busca.value = ''; return; }
    const q = norm(texto);
    let marca = '';
    if (DC) DC.marcas.some(function (m) { if (m[1].test(q)) { marca = m[0]; return true; } return false; });
    const libre = function (campo, clave) { return !campo.value || campo.value === auto[clave]; };
    if (libre(f.vd_marca, 'marca')) { f.vd_marca.value = marca; auto.marca = marca; }
    if (libre(f.vd_modelo, 'modelo')) {
      // sin repetir la marca al principio: "Samsung Galaxy A54" -> "Galaxy A54" (se respeta como lo escribio: "iPhone 12")
      const sinMarca = marca && norm(texto).indexOf(norm(marca) + ' ') === 0 ? texto.slice(marca.length).trim() : texto;
      const generico = norm(sinMarca) === norm(r.sub) || norm(sinMarca).length < 3;
      const modelo = generico ? '' : sinMarca.slice(0, 60);
      f.vd_modelo.value = modelo;
      auto.modelo = modelo;
    }
    busca.value = '';
    (f.vd_marca.value ? f.vd_modelo : f.vd_marca).focus();
  }
  busca.addEventListener('input', function () { sugeridas = buscarCategorias(busca.value); pintarSugerencias(); });
  busca.addEventListener('focus', function () { if (norm(busca.value).length >= 2) { sugeridas = buscarCategorias(busca.value); pintarSugerencias(); } });
  busca.addEventListener('blur', function () { setTimeout(cerrarSugerencias, 120); });
  busca.addEventListener('keydown', function (e) {
    if (lista.hidden) { if (e.key === 'Enter') e.preventDefault(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); marcarActiva(activa + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); marcarActiva(activa - 1); }
    else if (e.key === 'Escape') { cerrarSugerencias(); }
    else if (e.key === 'Enter') {
      e.preventDefault();   // Enter aqui elige la categoria; nunca envia el formulario
      const i = activa >= 0 ? activa : 0;
      if (i < sugeridas.length) tomar(sugeridas[i]);
      else tomar({ cat: OTRO, sub: '' });
    }
  });

  // ---------- IMEI y precio ----------
  // IMEI: 15 digitos y digito de control (algoritmo de Luhn), igual que lo valida la industria
  function imeiValido(v) {
    if (!/^\d{15}$/.test(v)) return false;
    let suma = 0;
    for (let i = 0; i < 15; i++) {
      let d = Number(v[i]);
      if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
      suma += d;
    }
    return suma % 10 === 0;
  }
  function mostrarAviso(texto) {
    aviso.textContent = texto;
    aviso.hidden = false;
  }
  imei.addEventListener('input', function () {
    imei.value = imei.value.replace(/\D/g, '').slice(0, 15);
    imei.setCustomValidity('');
  });
  // Precio con puntos de miles mientras se escribe (650.000)
  precio.addEventListener('input', function () {
    const d = precio.value.replace(/\D/g, '').slice(0, 9);
    precio.value = d ? Number(d).toLocaleString('es-CO') : '';
    precio.setCustomValidity('');
  });

  pintarCuadricula();
  ajustarCampos();

  // Etiquetas para publicarlo: lo que la gente escribiria en el buscador de la tienda
  function etiquetas() {
    const e = [];
    const poner = function (x) { const v = (x || '').toString().trim().toLowerCase(); if (v && e.indexOf(v) === -1) e.push(v); };
    if (elegida.cat !== OTRO) { poner(elegida.sub); poner(elegida.cat); } else poner(f.vd_otro.value);
    poner(f.vd_marca.value);
    poner(f.vd_modelo.value);
    if (f.vd_marca.value && f.vd_modelo.value) poner(f.vd_marca.value + ' ' + f.vd_modelo.value);
    poner(f.vd_capacidad.value && f.vd_capacidad.value !== 'No sé' ? f.vd_capacidad.value : '');
    poner(f.vd_color.value);
    poner(/^nuevo/i.test(f.vd_estado.value) ? 'nuevo' : 'usado');
    return e.slice(0, 12);
  }

  // ---------- Fotos del producto ----------
  // Cada foto se achica a 1600 px y se vuelve a guardar (asi pierde la ubicacion GPS y otros datos ocultos).
  // Se revisa luz y nitidez para avisarle al cliente antes de enviar. Se suben a un espacio PRIVADO:
  // el publico solo puede subir; ver y borrar solo lo puede el administrador con 2FA.
  const BUCKET_FOTOS = 'vender-fotos';
  const MIN_FOTOS = 3, MAX_FOTOS = 8, LADO_MAX = 1600, LADO_MIN = 500, MAX_BYTES = 2.8 * 1024 * 1024;
  const fotos = [];          // { blob, ext, vista, ancho, alto, avisos }
  let preparando = 0;
  let enviando = false;
  const zonaFotos = $('vd-fotos-zona');
  const entrada = $('vd-fotos-input');
  const listaFotos = $('vd-fotos-lista');
  const estadoFotos = $('vd-fotos-estado');

  function corto(n) { n = String(n || 'foto'); return n.length > 22 ? n.slice(0, 19) + '…' : n; }
  function aBlob(c, tipo, calidad) { return new Promise(function (ok) { c.toBlob(ok, tipo, calidad); }); }
  // Luz y nitidez en una copia pequena (no se envia nada: todo pasa en el telefono del cliente)
  function revisarCalidad(c) {
    const k = 320 / Math.max(c.width, c.height);
    const w = Math.max(16, Math.round(c.width * Math.min(1, k))), h = Math.max(16, Math.round(c.height * Math.min(1, k)));
    const m = document.createElement('canvas');
    m.width = w; m.height = h;
    const x = m.getContext('2d', { willReadFrequently: true });
    x.drawImage(c, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h);
    let suma = 0;
    for (let p = 0, q = 0; p < d.length; p += 4, q++) { g[q] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]; suma += g[q]; }
    const media = suma / (w * h);
    // nitidez: variacion del borde (laplaciano) en las zonas con detalle
    let n = 0, s1 = 0, s2 = 0;
    for (let yy = 1; yy < h - 1; yy++) for (let xx = 1; xx < w - 1; xx++) {
      const q = yy * w + xx;
      const v = 4 * g[q] - g[q - 1] - g[q + 1] - g[q - w] + g[q + w] * -1;
      s1 += v; s2 += v * v; n++;
    }
    const varianza = n ? s2 / n - (s1 / n) * (s1 / n) : 0;
    const avisos = [];
    if (media < 60) avisos.push('Muy oscura');
    else if (media > 248) avisos.push('Muy clara');
    if (varianza < NITIDEZ_MIN) avisos.push('Puede estar borrosa');
    return avisos;
  }
  const NITIDEZ_MIN = 20;   // calibrado: fotos de la tienda dan 160 a 1300; una foto movida da menos de 10
  async function prepararFoto(file) {
    if (file.type && !/^image\//.test(file.type)) throw new Error('«' + corto(file.name) + '» no es una foto.');
    if (file.size > 30 * 1024 * 1024) throw new Error('«' + corto(file.name) + '» pesa más de 30 MB.');
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { throw new Error('No pudimos abrir «' + corto(file.name) + '». Prueba con otra foto (JPG o PNG).'); }
    const ancho = bmp.width, alto = bmp.height;
    if (Math.min(ancho, alto) < LADO_MIN) {
      if (bmp.close) bmp.close();
      throw new Error('«' + corto(file.name) + '» es muy pequeña (' + ancho + ' × ' + alto + '). Tómala con la cámara del celular.');
    }
    const k = Math.min(1, LADO_MAX / Math.max(ancho, alto));
    const c = document.createElement('canvas');
    c.width = Math.round(ancho * k); c.height = Math.round(alto * k);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    const avisos = revisarCalidad(c);
    // WebP si el navegador lo sabe hacer; si no (algunos iPhone), JPG
    let blob = await aBlob(c, 'image/webp', 0.82), ext = 'webp';
    if (!blob || blob.type !== 'image/webp') { blob = await aBlob(c, 'image/jpeg', 0.85); ext = 'jpg'; }
    for (let calidad = 0.7; blob && blob.size > MAX_BYTES && calidad >= 0.4; calidad -= 0.15) blob = await aBlob(c, ext === 'webp' ? 'image/webp' : 'image/jpeg', calidad);
    if (!blob || blob.size > MAX_BYTES) throw new Error('No pudimos preparar «' + corto(file.name) + '». Prueba con otra foto.');
    const v = document.createElement('canvas');
    const kv = 260 / Math.max(c.width, c.height);
    v.width = Math.round(c.width * kv); v.height = Math.round(c.height * kv);
    v.getContext('2d').drawImage(c, 0, 0, v.width, v.height);
    return { blob: blob, ext: ext, vista: v.toDataURL('image/jpeg', 0.75), ancho: ancho, alto: alto, avisos: avisos };
  }
  function pintarFotos() {
    listaFotos.textContent = '';
    fotos.forEach(function (ft, i) {
      const li = el('li', 'vd-foto' + (ft.avisos.length ? ' con-aviso' : ''));
      const img = el('img');
      img.src = ft.vista; img.alt = 'Foto ' + (i + 1) + ' del producto';
      li.appendChild(img);
      li.appendChild(el('span', 'vd-foto-num', i === 0 ? 'Principal' : String(i + 1)));
      if (ft.avisos.length) {
        const a = el('span', 'vd-foto-aviso');
        a.appendChild(icono('fas fa-triangle-exclamation'));
        a.appendChild(document.createTextNode(' ' + ft.avisos.join(' · ')));
        li.appendChild(a);
      }
      const x = el('button', 'vd-foto-quitar');
      x.type = 'button';
      x.setAttribute('aria-label', 'Quitar foto ' + (i + 1));
      x.appendChild(icono('fas fa-xmark'));
      x.addEventListener('click', function () { fotos.splice(i, 1); pintarFotos(); });
      li.appendChild(x);
      listaFotos.appendChild(li);
    });
    zonaFotos.hidden = fotos.length >= MAX_FOTOS;
    contarFotos();
  }
  function contarFotos(extra) {
    estadoFotos.className = 'vd-fotos-estado';
    if (preparando) { estadoFotos.textContent = 'Preparando ' + preparando + (preparando === 1 ? ' foto…' : ' fotos…'); return; }
    if (extra) { estadoFotos.textContent = extra; estadoFotos.classList.add('error'); return; }
    const n = fotos.length;
    const malas = fotos.filter(function (ft) { return ft.avisos.length; }).length;
    if (!n) { estadoFotos.textContent = ''; return; }
    let t = n + ' de ' + MAX_FOTOS + (n === 1 ? ' foto' : ' fotos');
    if (n < MIN_FOTOS) t += ' · agrega ' + (MIN_FOTOS - n) + ' más';
    else if (malas) t += ' · revisa ' + (malas === 1 ? 'la marcada' : 'las marcadas') + ' (puedes enviarlas igual)';
    else t += ' · ¡se ven bien!';
    estadoFotos.textContent = t;
    if (n >= MIN_FOTOS && !malas) estadoFotos.classList.add('ok');
  }
  async function agregarFotos(lista) {
    const archivos = Array.prototype.slice.call(lista || []);
    if (!archivos.length) return;
    const cupo = MAX_FOTOS - fotos.length - preparando;
    const errores = cupo < archivos.length ? ['Solo caben ' + MAX_FOTOS + ' fotos; tomamos las primeras.'] : [];
    const tomar = archivos.slice(0, Math.max(0, cupo));
    preparando += tomar.length;
    contarFotos();
    for (let i = 0; i < tomar.length; i++) {
      try { fotos.push(await prepararFoto(tomar[i])); }
      catch (e) { errores.push(e.message); }
      preparando--;
      pintarFotos();
    }
    if (errores.length) contarFotos(errores.join(' '));
    aviso.hidden = true;
  }
  entrada.addEventListener('change', function () { agregarFotos(entrada.files); entrada.value = ''; });
  // En computador tambien se pueden arrastrar
  ['dragenter', 'dragover'].forEach(function (t) { zonaFotos.addEventListener(t, function (e) { e.preventDefault(); zonaFotos.classList.add('encima'); }); });
  ['dragleave', 'drop'].forEach(function (t) { zonaFotos.addEventListener(t, function () { zonaFotos.classList.remove('encima'); }); });
  zonaFotos.addEventListener('drop', function (e) { e.preventDefault(); if (e.dataTransfer) agregarFotos(e.dataTransfer.files); });

  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    const b = window.crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  const CABECERAS = typeof SUPABASE_KEY !== 'undefined' ? { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY } : {};
  async function subirFoto(ft) {
    const ruta = new Date().toISOString().slice(0, 10) + '/' + uuid() + '.' + ft.ext;
    const r = await fetch(SUPABASE_URL + '/storage/v1/object/' + BUCKET_FOTOS + '/' + ruta, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': ft.blob.type, 'x-upsert': 'false' }, CABECERAS),
      body: ft.blob
    });
    if (!r.ok) throw new Error('foto HTTP ' + r.status);
    return ruta;
  }
  async function crearSolicitud(datos) {
    const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/crear_solicitud_venta', {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, CABECERAS),
      body: JSON.stringify(datos)
    });
    if (!r.ok) throw new Error('solicitud HTTP ' + r.status);
    const numero = await r.json();
    if (typeof numero !== 'string' || !/^V-\d{4,}$/.test(numero)) throw new Error('respuesta rara');
    return numero;
  }
  function progreso(hecho, total, texto) {
    $('vd-progreso').hidden = false;
    $('vd-progreso-relleno').style.width = Math.round(100 * hecho / Math.max(1, total)) + '%';
    $('vd-progreso-txt').textContent = texto;
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (enviando) return;
    aviso.hidden = true;
    exito.hidden = true;
    if (!elegida) {
      mostrarAviso('Elige la categoría de tu producto: escríbela en el buscador o tócala en la lista.');
      busca.focus();
      busca.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const valor = Number(precio.value.replace(/\D/g, ''));
    precio.setCustomValidity(valor >= PRECIO_MINIMO ? '' : 'Escribe un precio de al menos ' + peso.format(PRECIO_MINIMO) + '.');
    if (!campoImei.hidden && imei.value && !imeiValido(imei.value)) imei.setCustomValidity('Ese IMEI no es válido. Márcalo de nuevo con *#06# y cópialo tal cual.');
    else imei.setCustomValidity('');
    if (!form.reportValidity()) return;
    if (preparando) { mostrarAviso('Espera un momento: estamos preparando tus fotos.'); return; }
    if (fotos.length < MIN_FOTOS) {
      mostrarAviso('Agrega al menos ' + MIN_FOTOS + ' fotos del producto (llevas ' + fotos.length + ').');
      zonaFotos.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const ruta = elegida.cat === OTRO ? 'Otro: ' + f.vd_otro.value.trim() : (elegida.sub ? elegida.cat + ' › ' + elegida.sub : elegida.cat);
    const conImei = !campoImei.hidden && imei.value ? imei.value : '';
    const detalles = f.vd_detalles.value.trim();
    function mensaje(numero) {
      const l = [numero
        ? 'Hola DAVIERCELL, envié la solicitud ' + numero + ' para vender en consignación (' + fotos.length + ' fotos en tu panel):'
        : 'Hola DAVIERCELL, quiero vender un producto en consignación:', '', '• Categoría: ' + ruta];
      if (f.vd_marca.value.trim()) l.push('• Marca: ' + f.vd_marca.value.trim());
      l.push('• Modelo: ' + f.vd_modelo.value.trim());
      if (f.vd_capacidad.value) l.push('• Capacidad: ' + f.vd_capacidad.value);
      if (f.vd_color.value.trim()) l.push('• Color: ' + f.vd_color.value.trim());
      l.push('• Estado: ' + f.vd_estado.value, '• Precio que espero: ' + peso.format(valor));
      if (conImei) l.push('• IMEI: ' + conImei);
      if (detalles) l.push('• Detalles: ' + detalles);
      l.push('• Mi nombre: ' + f.vd_nombre.value.trim(), '', 'Etiquetas para publicarlo: ' + etiquetas().join(', '), '',
        'Declaro que el producto es mío, que no está reportado como robado o perdido y que no tiene bloqueo de cuenta.' +
        (numero ? '' : ' Te envío las fotos por este chat.'));
      return 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(l.join('\n'));
    }

    // Un solo toque: guarda la solicitud (fotos + datos) en el panel y abre WhatsApp con el aviso.
    // La pestana de WhatsApp se abre YA (en el toque) para que el navegador no la bloquee; mientras
    // se suben las fotos muestra "Enviando..." y al terminar pasa al chat con el numero V-0012.
    // Si el navegador no deja abrirla, queda el boton verde "Avisar por WhatsApp" de siempre.
    let pestana = null;
    try { pestana = window.open('', '_blank'); } catch (e) { pestana = null; }
    if (pestana) {
      try {
        pestana.opener = null;
        pestana.document.title = 'Enviando tu solicitud…';
        pestana.document.body.textContent = 'Enviando tu solicitud a DAVIERCELL… En unos segundos se abre WhatsApp.';
      } catch (e) { /* no importa: igual se redirige */ }
    }

    enviando = true;
    const boton = $('vd-enviar');
    boton.disabled = true;
    let numero = '';
    try {
      const rutas = [];
      for (let i = 0; i < fotos.length; i++) {
        progreso(i, fotos.length + 1, 'Subiendo foto ' + (i + 1) + ' de ' + fotos.length + '…');
        rutas.push(await subirFoto(fotos[i]));
      }
      progreso(fotos.length, fotos.length + 1, 'Creando tu solicitud…');
      numero = await crearSolicitud({
        p_categoria: ruta, p_marca: f.vd_marca.value, p_modelo: f.vd_modelo.value, p_capacidad: f.vd_capacidad.value,
        p_color: f.vd_color.value, p_estado: f.vd_estado.value, p_precio: valor, p_imei: conImei,
        p_detalles: detalles, p_nombre: f.vd_nombre.value, p_fotos: rutas
      });
      progreso(1, 1, '¡Listo!');
    } catch (err) {
      console.error('Vender:', err);   // sin conexion o el servicio no respondio: queda el camino por WhatsApp
    }
    $('vd-progreso').hidden = true;
    enviando = false;

    const texto = $('vd-exito-txt');
    texto.textContent = '';
    if (numero) {
      texto.appendChild(el('strong', '', '¡Recibimos tu solicitud ' + numero + ' con ' + fotos.length + ' fotos!'));
      texto.appendChild(document.createTextNode(pestana && !pestana.closed
        ? ' Te abrimos WhatsApp con el aviso: solo dale enviar. Te respondemos para acordar la revisión en el taller.'
        : ' Último paso: avísanos por WhatsApp y te respondemos para acordar la revisión en el taller.'));
      boton.hidden = true;
      form.classList.add('vd-enviado');   // ya quedo guardada: las fotos no se pueden cambiar
      $('vd-otra').hidden = false;
      document.dispatchEvent(new CustomEvent('daviercell:form-ok', { detail: { form: 'vender', lead: true } }));
    } else {
      texto.appendChild(el('strong', '', 'No pudimos subir tus fotos.'));
      texto.appendChild(document.createTextNode(' Envíanos la solicitud por WhatsApp y adjunta las fotos en el chat, o inténtalo de nuevo en un momento.'));
      boton.disabled = false;
    }
    enlaceExito.href = mensaje(numero);
    if (pestana && !pestana.closed) {
      pestana.location.href = enlaceExito.href;
      enlaceExito.querySelector('span').textContent = numero ? 'Abrir WhatsApp otra vez' : 'Enviar por WhatsApp';
    } else {
      enlaceExito.querySelector('span').textContent = 'Avisar por WhatsApp';
    }
    exito.hidden = false;
    exito.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    enlaceExito.focus({ preventScroll: true });
  });

  // Despues de enviar: empezar una solicitud nueva desde cero
  $('vd-otra').addEventListener('click', function () {
    form.reset();
    form.classList.remove('vd-enviado');
    fotos.length = 0;
    pintarFotos();
    exito.hidden = true;
    $('vd-otra').hidden = true;
    const boton = $('vd-enviar');
    boton.hidden = false;
    boton.disabled = false;
    $('vd-cambiar').click();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
})();
