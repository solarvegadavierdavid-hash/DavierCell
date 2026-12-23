// =============================================
// TIENDA DAVIERCELL - catalogo (diseno neon)
// Usa SUPABASE_URL y SUPABASE_KEY definidas en app.js
// =============================================
(function () {
  'use strict';

  const WHATSAPP = '573205972997';
  const POR_PAGINA = 20;
  const ENVIO_GRATIS = 400000;   // mismo valor que el carrito (carrito.js) y el beneficio de la tienda
  const MINIMO_ENVIO = 40000;    // pedido minimo para envios fuera de Cartagena (carrito.js); en Cartagena no hay minimo
  // Rangos del filtro de precio (pensados para el catalogo actual: la mitad cuesta menos de $40.000)
  const RANGOS = [
    { id: 'r1', texto: 'Hasta $30.000', min: 0, max: 30000 },
    { id: 'r2', texto: '$30.000 a $100.000', min: 30001, max: 100000 },
    { id: 'r3', texto: 'Más de $100.000', min: 100001, max: Infinity }
  ];
  const API = SUPABASE_URL + '/rest/v1/';
  const HEADERS = { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY };
  const peso = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
  const SIN_FOTO = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#e9eef6"/>' +
    '<rect x="40" y="22" width="40" height="76" rx="7" fill="none" stroke="#9db4d6" stroke-width="4"/>' +
    '<circle cx="60" cy="88" r="3" fill="#9db4d6"/></svg>');

  const estado = { cargado: false, cargando: false, categorias: [], productos: [], cat: null, sub: null, precio: null, texto: '', orden: 'relevancia', pagina: 1, favoritos: false, ofertas: false, foto: null };

  // ---------- Favoritos: se guardan solo en este navegador (localStorage "dc-favoritos"), sin cuenta ni base de datos.
  // Solo codigos de producto, nunca datos personales. Mas adelante se pueden pasar a la cuenta del cliente.
  const FAVS = 'dc-favoritos';
  const MAX_FAVS = 100;
  const RE_COD = /^[A-Za-z0-9-]{3,24}$/;
  let favs = leerFavs();
  function leerFavs() {
    try {
      const l = JSON.parse(localStorage.getItem(FAVS) || '[]');
      return Array.isArray(l) ? l.filter(function (c) { return typeof c === 'string' && RE_COD.test(c); }).slice(0, MAX_FAVS) : [];
    } catch (e) { return []; }
  }
  function guardarFavs() { try { localStorage.setItem(FAVS, JSON.stringify(favs)); } catch (e) { /* sin almacenamiento: duran solo esta visita */ } }
  function esFav(codigo) { return favs.indexOf(codigo) !== -1; }

  // ---------- Recordatorio de favoritos: 7 minutos despues del ultimo favorito guardado se muestra un aviso
  // dentro de la pagina que lleva directo a "Mis favoritos". Solo una vez por visita y solo con la pagina abierta
  // (sessionStorage "dc-favs-aviso": la hora en que toca, o "hecho"). Sin notificaciones del sistema ni permisos.
  const AVISO_FAV = 'dc-favs-aviso';
  const ESPERA_AVISO = 7 * 60 * 1000;
  let temporizadorFav = null;
  function leerAvisoFav() { try { return sessionStorage.getItem(AVISO_FAV); } catch (e) { return null; } }
  function guardarAvisoFav(v) { try { sessionStorage.setItem(AVISO_FAV, v); } catch (e) { /* sin sessionStorage */ } }
  // nuevo = acaba de guardar un favorito: el reloj vuelve a empezar (si sigue mirando, no se le interrumpe)
  function programarAvisoFav(nuevo) {
    if (leerAvisoFav() === 'hecho') return;
    let cuando = Number(leerAvisoFav()) || 0;
    if (nuevo) { cuando = Date.now() + ESPERA_AVISO; guardarAvisoFav(String(cuando)); }
    if (!cuando) return;
    clearTimeout(temporizadorFav);
    temporizadorFav = setTimeout(mostrarAvisoFav, Math.max(1000, cuando - Date.now()));
  }
  function mostrarAvisoFav() {
    if (!favs.length || !window.DCCarrito || !window.DCCarrito.avisar) return;
    // Pestana en segundo plano: se espera a que vuelva para que lo vea
    if (document.hidden) {
      document.addEventListener('visibilitychange', function alVolver() {
        if (document.hidden) return;
        document.removeEventListener('visibilitychange', alVolver);
        setTimeout(mostrarAvisoFav, 1500);
      });
      return;
    }
    // Ya esta viendo sus favoritos: no hace falta avisar
    const enTienda = !document.getElementById('tienda').classList.contains('oculto');
    if (estado.favoritos && enTienda) { guardarAvisoFav('hecho'); return; }
    // Con una ventana abierta (producto, carrito, registro) se espera un poco para no interrumpir
    if (document.querySelector('.t-modal:not([hidden]), .cx-drawer:not([hidden]), .ct-modal:not([hidden])')) {
      temporizadorFav = setTimeout(mostrarAvisoFav, 30000);
      return;
    }
    const ultimo = estado.productos.find(function (p) { return p.codigo === favs[favs.length - 1]; });
    const otros = favs.length - 1;
    let nombre = ultimo ? ultimo.nombre : '';
    if (nombre.length > 48) nombre = nombre.slice(0, 46).trim() + '\u2026';
    const detalle = nombre
      ? '\u201c' + nombre + '\u201d' + (otros > 0 ? ' y ' + otros + (otros === 1 ? ' producto m\u00e1s siguen' : ' productos m\u00e1s siguen') : ' sigue') +
        ' en tu lista. \u00bf' + (otros > 0 ? 'Los' : 'Lo') + ' agregamos a tu pedido?'
      : 'Tus productos guardados siguen en tu lista. \u00bfLos agregamos a tu pedido?';
    window.DCCarrito.avisar('Tienes favoritos pendientes', detalle, { texto: 'Ver mis favoritos', fn: irAFavoritos }, 'favorito', 15000);
    guardarAvisoFav('hecho');
  }
  // Lleva a la tienda con la lista de favoritos abierta, desde cualquier seccion
  function irAFavoritos() {
    if (document.getElementById('tienda').classList.contains('oculto') && typeof window.mostrarSeccion === 'function') window.mostrarSeccion('tienda');
    estado.favoritos = true; estado.ofertas = false;
    estado.pagina = 1; estado.foto = null;
    pintarBotonFavs();
    if (estado.cargado) pintarTodo();
    setTimeout(irAlPanel, 350);
  }
  // Lleva a la tienda con las ofertas a la vista (lateral "Ofertas" y tarjeta de bienvenida).
  // limpiar: tambien quita la busqueda escrita y el filtro de precio (para que se vean TODAS las ofertas)
  function irAOfertas(limpiar) {
    if (document.getElementById('tienda').classList.contains('oculto') && typeof window.mostrarSeccion === 'function') window.mostrarSeccion('tienda');
    estado.ofertas = true; estado.favoritos = false; estado.cat = null; estado.sub = null;
    estado.pagina = 1; estado.foto = null;
    if (limpiar) {
      estado.precio = null; estado.orden = 'relevancia';
      const sel = $('t-orden'); if (sel) sel.value = 'relevancia';
      const inp = $('t-buscar');
      if (inp && inp.value) { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); }
      estado.texto = '';
    }
    pintarBotonFavs();
    if (estado.cargado) pintarTodo();
    setTimeout(irAlPanel, limpiar ? 350 : 0);
  }
  const $ = function (id) { return document.getElementById(id); };

  function el(tag, clase, texto) {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    // Traductor del navegador: precios ($ 18.000) y marcas se dejan tal cual
    if ((texto !== undefined && String(texto).trim().charAt(0) === '$') || (clase && clase.indexOf('marca') !== -1)) e.translate = false;
    return e;
  }
  function norm(s) { return (s || '').toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  // Oferta vigente: tiene precio de oferta y, si tiene fecha de fin (SQL 19), todavia no llega.
  // La base la quita sola al vencer; esto cubre los minutos entre el vencimiento y esa limpieza.
  function enOferta(p) { return !!p.precio_oferta && !(p.oferta_hasta && Date.parse(p.oferta_hasta) <= Date.now()); }
  function precioFinal(p) { return enOferta(p) ? p.precio_oferta : p.precio; }
  function pctOff(p) { return Math.round((1 - p.precio_oferta / p.precio) * 100) + '% OFF'; }
  function pctNum(p) { return Math.round((1 - p.precio_oferta / p.precio) * 100); }
  // Lo que cuenta como "en oferta" para la vista Ofertas y la tarjeta de bienvenida: oferta vigente y disponible
  // (un agotado en oferta no se puede comprar, asi que no se anuncia).
  function enOfertaVivo(p) { return enOferta(p) && !!p.disponible; }
  function finOferta(p) { const f = p.oferta_hasta ? Date.parse(p.oferta_hasta) : NaN; return isFinite(f) ? f : Infinity; }
  // Orden de las ofertas: primero las que terminan antes (las de fecha), luego el mayor descuento
  function ordenOfertas(a, b) { return (finOferta(a) - finOferta(b)) || (pctNum(b) - pctNum(a)) || a.nombre.localeCompare(b.nombre, 'es'); }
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
  // Funciones de la base (POST /rpc/nombre). Las usa "Buscar con foto" (SQL 13).
  async function llamar(nombre, datos) {
    const r = await fetch(API + 'rpc/' + nombre, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, HEADERS),
      body: JSON.stringify(datos || {})
    });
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
      // El resumen de opiniones (SQL 14) llega junto con los productos; si falla, la tienda sigue sin estrellas
      const res = await Promise.all([pedirCategorias(), pedirProductos(), cargarResumenOpiniones()]);
      procesar(res);
      estado.cargado = true;
      pintarTodo();
      actualizarLetrero();
      vitrina.cargar();
      videos.cargar();
      fotoBusq.revisar();
      abrirDesdeEnlace();
    } catch (e) {
      console.error('Error cargando tienda:', e);
      pintarEstado('No pudimos cargar los productos. Revisa tu conexi\u00f3n e intenta de nuevo.', true);
    } finally {
      estado.cargando = false;
    }
  }

  const Q_CATEGORIAS = 'categorias?select=id,padre_id,nombre,slug,orden&order=orden.asc';
  // Con el SQL 8, cada categoria trae su frase para el buscador y si sale o no en el.
  // Si esos campos aun no existen en la base (HTTP 400), se piden los de siempre.
  const Q_CATEGORIAS_LETRERO = 'categorias?select=id,padre_id,nombre,slug,orden,frase_buscador,en_buscador&order=orden.asc';
  let conFrases = true;
  async function pedirCategorias() {
    if (conFrases) {
      try { return await pedir(Q_CATEGORIAS_LETRERO); }
      catch (e) { if (!/^HTTP 4/.test(e.message)) throw e; conFrases = false; }
    }
    return pedir(Q_CATEGORIAS);
  }
  const Q_PRODUCTOS = 'productos?select=id,categoria_id,codigo,nombre,descripcion_corta,marca,etiquetas,precio,precio_oferta,oferta_hasta,disponible,imagenes,destacado&order=nombre.asc&limit=1000';
  const Q_PRODUCTOS_SIN_FIN = Q_PRODUCTOS.replace(',oferta_hasta', '');
  // Si la base todavia no tiene la fecha de fin de las ofertas (SQL 19), la tienda sigue igual que antes
  let conFinOferta = true;
  async function pedirProductos() {
    if (conFinOferta) {
      try { return await pedir(Q_PRODUCTOS); }
      catch (e) { if (!/^HTTP 4/.test(e.message)) throw e; conFinOferta = false; }
    }
    return pedir(Q_PRODUCTOS_SIN_FIN);
  }
  const Q_FIRMA = 'productos?select=id,categoria_id&order=id.asc&limit=1000';
  let firmaActual = '';
  // "Huella" de lo que arma el menu: categorias (nombre, orden, a cual pertenece) y en que
  // categoria esta cada producto. Si cambia algo en /admin, cambia la huella.
  function firma(categorias, productos) {
    return JSON.stringify(categorias) + '#' + productos.map(function (p) { return p.id + ':' + p.categoria_id; }).sort().join(',');
  }

  function procesar(res) {
    firmaActual = firma(res[0], res[1]);
    estado.categorias = res[0];
    // Solo productos cuya categoria esta activa (la base ya oculta las categorias desactivadas)
    const activas = {};
    estado.categorias.forEach(function (c) { activas[c.id] = c; });
    // El buscador tambien encuentra por categoria y por como la gente la llama ("bafle" -> Parlantes)
    const textoCat = {};
    estado.categorias.forEach(function (c) {
      const padre = c.padre_id !== null ? activas[c.padre_id] : null;
      textoCat[c.id] = [c.nombre, padre ? padre.nombre : '', window.DC_CATEGORIAS ? window.DC_CATEGORIAS.palabras(c.nombre) : ''].join(' ');
    });
    vocab = {};
    vocabTexto = {};
    estado.productos = res[1].filter(function (p) { return activas[p.categoria_id]; }).map(function (p) {
      indexar(p, textoCat[p.categoria_id]);
      return p;
    });
    cacheBase = null;
  }

  // ---------- Buscador: encuentra aunque el cliente escriba distinto y nunca lo deja sin opciones ----------
  // Todo pasa en el navegador con los productos ya cargados: sin IA, sin servicios externos y sin consultas extra.
  // - Ignora palabras de relleno ("cargador PARA iphone"), entiende plurales y perdona errores ("cargdor").
  // - Busca en nombre, marca, codigo, etiquetas, categoria (y como la llama la gente) y descripcion corta.
  // - Si ningun producto tiene TODAS las palabras, muestra lo mas parecido; si no hay nada, sugerencias,
  //   "¿Quisiste decir...?" y el boton de preguntar por WhatsApp (ver avisoBusqueda).
  const RELLENO = {};
  ('a al con de del el en la las lo los mi mis o para por que se su sus un una unos unas y me le busco buscar buscando ' +
    'necesito quiero tienen tiene tengo hay venden vende venta precio precios favor porfa hola').split(' ').forEach(function (w) { RELLENO[w] = 1; });
  // Cuanto vale encontrar la palabra en cada parte del producto
  const PESOS = { nombre: 3, marca: 3, codigo: 3, etiquetas: 2, categoria: 2, descripcion: 1 };
  let vocab = {};        // palabras de la tienda (nombres, marcas, categorias) para el "¿Quisiste decir...?"
  let vocabTexto = {};   // como se escribe esa palabra con tildes ("audífono")
  let cacheBase = null;
  let ultimaBusqueda = null;

  function palabrasDe(s) { return norm(s).split(/[^a-z0-9]+/).filter(Boolean); }
  // Singular sencillo: cargadores -> cargador, cables -> cable, luces -> luz
  function raiz(w) {
    if (w.length > 4 && /ces$/.test(w)) return w.slice(0, -3) + 'z';
    if (w.length > 4 && /[rlndj]es$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && /[aeiou]s$/.test(w)) return w.slice(0, -1);
    return w;
  }
  // Cuantas letras hay que cambiar, quitar, poner o voltear para pasar de a a b (corta apenas pasa de max)
  function distancia(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let antes = null;
    let prev = [];
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let menor = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, antes[j - 2] + 1);
        cur[j] = v;
        if (v < menor) menor = v;
      }
      if (menor > max) return max + 1;
      antes = prev;
      prev = cur;
    }
    return prev[b.length];
  }
  function tolerancia(w) { return w.length >= 8 ? 2 : 1; }

  function indexar(p, textoCategoria) {
    const idx = {};
    function sumar(w, peso) { if (!idx[w] || idx[w] < peso) idx[w] = peso; }
    function poner(texto, peso) {
      const crudas = String(texto || '').toLowerCase().split(/[^a-z0-9áéíóúüñ]+/).filter(Boolean);
      let previa = '';
      crudas.forEach(function (c) {
        const w = palabrasDe(c).join('');
        if (!w) return;
        const r = raiz(w);
        sumar(r, peso);
        if (previa) sumar(previa + w, peso);   // "power bank" tambien como "powerbank", "tipo c" como "tipoc"
        previa = w;
        if (peso >= 2 && w.length >= 4 && !/[0-9]/.test(w) && !RELLENO[w]) {
          vocab[r] = (vocab[r] || 0) + 1;
          // Se muestra con tildes si la palabra ya venia en singular ("audífono"); si no, sin tildes ("cargador")
          if (!vocabTexto[r] || (r === w && vocabTexto[r] === r)) vocabTexto[r] = r === w ? c : r;
        }
      });
    }
    poner(p.nombre, PESOS.nombre);
    poner(p.marca, PESOS.marca);
    poner(p.codigo, PESOS.codigo);
    poner((p.etiquetas || []).join(' '), PESOS.etiquetas);
    poner(textoCategoria, PESOS.categoria);
    poner(p.descripcion_corta, PESOS.descripcion);
    p.idx = idx;
    p.catw = palabrasDe(textoCategoria).map(raiz);
    p.frase = palabrasDe(p.nombre).join(' ');
    p.nom = palabrasDe(p.nombre).filter(function (w) { return w.length > 2 && !RELLENO[w]; }).map(raiz);
  }

  // Que tanto se parece la palabra buscada q a una palabra t del producto (0 = nada, 1 = igual)
  function parecido(q, t) {
    if (t === q) return 1;
    if (t.indexOf(q) === 0) return q.length >= 3 ? 0.9 : 0.5;          // la esta escribiendo: "carg"
    if (/[0-9]/.test(q)) return 0;                                     // numeros y codigos: exactos ("4205" no es "4206")
    if (q.length >= 4 && t.indexOf(q) !== -1) return 0.7;              // "phone" dentro de "iphone"
    if (q.length >= 4 && t.length >= 3) {
      const max = tolerancia(q);
      if (distancia(q, t, max) <= max) return 0.6;                     // error de escritura: "cargdor"
      if (t.length > q.length && (distancia(q, t.slice(0, q.length), max) <= max || distancia(q, t.slice(0, q.length + 1), max) <= max)) return 0.5;
    }
    return 0;
  }
  function consulta(texto) {
    const vistas = {};
    return palabrasDe(texto).filter(function (w) { return !RELLENO[w]; }).map(raiz).filter(function (w) {
      if (vistas[w]) return false;
      vistas[w] = 1;
      return true;
    });
  }
  function puntuar(p, qs, frase) {
    let total = 0;
    let hallados = 0;
    qs.forEach(function (q) {
      let mejor = 0;
      for (const k in p.idx) {
        const s = parecido(q, k);
        if (s && s * p.idx[k] > mejor) mejor = s * p.idx[k];
      }
      if (mejor) { hallados++; total += mejor; }
    });
    if (frase.length > 3 && p.frase.indexOf(frase) !== -1) total += 2;   // la frase completa esta en el nombre
    // La primera palabra suele ser el tipo de producto ("CABLE tipo c", "CARGADOR samsung"): sube esa categoria
    const tipo = qs[0];
    if (tipo && p.catw.some(function (w) { return w === tipo || (tipo.length >= 3 && w.indexOf(tipo) === 0); })) total += 4;
    p.pts = hallados * 100 + total;
    return hallados;
  }
  // tipo: 'todo' (sin texto), 'completo' (tienen todas las palabras), 'parecido' (algunas) o 'ninguno'
  function buscarEn(lista, texto) {
    const qs = consulta(texto);
    if (!qs.length) return { tipo: 'todo', lista: lista, qs: qs };
    const frase = palabrasDe(texto).filter(function (w) { return !RELLENO[w]; }).join(' ');
    const completos = [];
    const parciales = [];
    lista.forEach(function (p) {
      const h = puntuar(p, qs, frase);
      if (h === qs.length) completos.push(p);
      else if (h) parciales.push(p);
    });
    if (completos.length) return { tipo: 'completo', lista: completos, qs: qs };
    return { tipo: parciales.length ? 'parecido' : 'ninguno', lista: parciales, qs: qs };
  }
  // "¿Quisiste decir...?": cambia cada palabra que no existe en la tienda por la mas cercana que si existe
  function corregir(texto) {
    let cambio = false;
    const out = String(texto || '').trim().split(/[ ]+/).map(function (original) {
      const w = palabrasDe(original).join('');
      if (!w || RELLENO[w] || w.length < 4 || /[0-9]/.test(w)) return original;
      const r = raiz(w);
      if (vocab[r] || vocab[w]) return original;
      for (const v in vocab) { if (v.indexOf(r) === 0) return original; }   // la esta escribiendo
      const max = tolerancia(r);
      let mejor = null;
      let md = max + 1;
      for (const v in vocab) {
        if (Math.abs(v.length - r.length) > max) continue;
        const d = distancia(r, v, max);
        if (d < md || (d === md && mejor && vocab[v] > vocab[mejor])) { md = d; mejor = v; }
      }
      if (!mejor || md > max) return original;
      cambio = true;
      return vocabTexto[mejor] || mejor;
    });
    return cambio ? out.join(' ') : null;
  }

  // Lo que cambies en /admin (categoria o subcategoria nueva, renombrada, reordenada, desactivada,
  // o un producto que pasa a otra categoria) llega solo a la tienda abierta, sin recargar.
  // Cada minuto, con la tienda a la vista, se pide la huella (consulta pequena). Solo si cambio
  // se vuelven a pedir los productos y se repinta el menu, los chips y el letrero, sin perder
  // la busqueda ni la categoria elegida (si la categoria elegida ya no existe, vuelve a "Todos").
  const REVISAR_CADA = 60 * 1000;
  let revisado = Date.now();
  let revisando = false;
  async function revisarCambios() {
    if (!estado.cargado || revisando || document.hidden) return;
    const tienda = $('tienda');
    if (!tienda || tienda.classList.contains('oculto')) return;
    if (Date.now() - revisado < REVISAR_CADA) return;
    revisando = true;
    try {
      const res = await Promise.all([pedirCategorias(), pedir(Q_FIRMA)]);
      if (firma(res[0], res[1]) !== firmaActual) {
        const prods = await pedirProductos();
        procesar([res[0], prods]);
        const existe = function (id) { return id === null || estado.categorias.some(function (c) { return c.id === id; }); };
        if (!existe(estado.cat)) { estado.cat = null; estado.sub = null; }
        else if (!existe(estado.sub)) estado.sub = null;
        pintarTodo();
        actualizarLetrero();
        vitrina.cargar();
        videos.cargar(true);
        fotoBusq.huellas = null;   // productos nuevos o cambiados: se revisa la version de la lista
      }
    } catch (e) { /* sin conexion: se queda lo que ya se veia */ }
    revisado = Date.now();
    revisando = false;
  }
  setInterval(revisarCambios, 15 * 1000);
  document.addEventListener('visibilitychange', revisarCambios);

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
    const clave = [estado.texto, estado.cat, estado.sub, estado.favoritos ? favs.join(',') : '', estado.ofertas ? 'of' + Math.floor(Date.now() / 60000) : ''].join('|');
    if (cacheBase && cacheBase.clave === clave) { ultimaBusqueda = cacheBase.r; return cacheBase.r.lista.slice(); }
    const ids = estado.sub !== null ? [estado.sub] : (estado.cat !== null ? familia(estado.cat) : null);
    const dentro = estado.productos.filter(function (p) {
      if (estado.favoritos) return esFav(p.codigo);
      if (estado.ofertas) return enOfertaVivo(p);
      return !ids || ids.indexOf(p.categoria_id) !== -1;
    });
    const r = buscarEn(dentro, estado.texto);
    r.correccion = r.tipo === 'todo' ? null : corregir(estado.texto);
    // Si hay categoria, favoritos o precio elegidos: cuantos productos tienen todas las palabras en TODA la tienda
    r.enToda = 0;
    if (r.tipo !== 'todo' && r.tipo !== 'completo' && (ids || estado.favoritos || estado.ofertas)) {
      const g = buscarEn(estado.productos, estado.texto);
      if (g.tipo === 'completo') r.enToda = g.lista.length;
    }
    ultimaBusqueda = r;
    cacheBase = { clave: clave, r: r };
    return r.lista.slice();
  }

  // ---------- Orden del dia (marketing, pedido de Davier 2026-12-18) ----------
  // En "Mas relevantes" (sin busqueda escrita): disponibles primero, luego los destacados y luego el resto.
  //  - Los destacados se turnan el primer puesto: cada dia la fila avanza un lugar (el de primero pasa de ultimo).
  //  - El resto sale revuelto, distinto cada dia (antes era alfabetico y los de la Z casi nunca se veian).
  // Cambia a medianoche de Colombia, es igual para todos los clientes ese dia y no se mueve mientras el
  // cliente pasa de pagina (solo se recalcula al volver a la pagina 1).
  let ordenDia = null;
  function numeroDia() {
    const t = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
    return Math.round(Date.parse(t + 'T00:00:00Z') / 864e5);
  }
  function revueltoDia(id, dia) {
    let h = (Math.imul(id | 0, 2654435761) ^ Math.imul(dia | 0, 1597334677)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }
  function puestoDelDia() {
    const lista = estado.productos;
    if (ordenDia && ordenDia.lista === lista && (estado.pagina > 1 || ordenDia.dia === numeroDia())) return ordenDia.puesto;
    const dia = numeroDia();
    const puesto = {};
    // Solo se turnan los destacados disponibles (los agotados van al final y su turno no se veria)
    const dest = lista.filter(function (p) { return p.destacado && p.disponible; })
      .sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es') || a.id - b.id; });
    const n = dest.length;
    dest.forEach(function (p, i) { puesto[p.id] = ((i - dia) % n + n) % n; });
    lista.forEach(function (p) { if (!(p.id in puesto)) puesto[p.id] = n + revueltoDia(p.id, dia) / 4294967296; });
    ordenDia = { lista: lista, dia: dia, puesto: puesto };
    return puesto;
  }

  function filtrados() {
    const r = rango(estado.precio);
    const lista = r ? base().filter(function (p) { return enRango(p, r); }) : base();
    const o = estado.orden;
    const conTexto = ultimaBusqueda && ultimaBusqueda.tipo !== 'todo';
    const puesto = puestoDelDia();
    lista.sort(function (a, b) {
      if (a.disponible !== b.disponible) return a.disponible ? -1 : 1;
      if (conTexto && o === 'relevancia' && a.pts !== b.pts) return b.pts - a.pts;
      if (o === 'precio-asc') return precioFinal(a) - precioFinal(b);
      if (o === 'precio-desc') return precioFinal(b) - precioFinal(a);
      if (o === 'nombre') return a.nombre.localeCompare(b.nombre, 'es');
      if (estado.ofertas) return ordenOfertas(a, b);
      if (a.destacado !== b.destacado) return a.destacado ? -1 : 1;
      return (puesto[a.id] - puesto[b.id]) || a.nombre.localeCompare(b.nombre, 'es');
    });
    return lista;
  }

  function seleccionar(cat, sub) {
    estado.favoritos = false; estado.ofertas = false;
    pintarBotonFavs();
    estado.cat = cat;
    estado.sub = sub;
    estado.pagina = 1; estado.foto = null;
    pintarTodo();
  }

  function itemCat(nombre, n, activo, alClic) {
    const b = el('button', 't-cat' + (activo ? ' activo' : ''));
    b.type = 'button';
    b.appendChild(el('span', 'nombre', nombre));
    b.appendChild(el('span', 'n', String(n)));
    b.addEventListener('click', alClic);
    return b;
  }

  function pintarLateral() {
    const nav = $('t-cats');
    nav.innerHTML = '';
    nav.appendChild(itemCat('Todos', estado.productos.length, estado.cat === null && !estado.favoritos && !estado.ofertas, function () { seleccionar(null, null); }));
    // "Ofertas": solo aparece si hay productos en oferta (disponibles); se va sola cuando no queda ninguna
    const nOf = estado.productos.filter(enOfertaVivo).length;
    if (nOf) {
      const bOf = itemCat('Ofertas', nOf, estado.ofertas, function () { irAOfertas(false); });
      bOf.classList.add('t-cat-ofertas');
      bOf.insertBefore(el('span', 't-cat-fuego', '\uD83D\uDD25'), bOf.firstChild).setAttribute('aria-hidden', 'true');
      nav.appendChild(bOf);
    } else if (estado.ofertas) { estado.ofertas = false; }
    padres().forEach(function (c) {
      const n = contar(familia(c.id));
      if (!n) return;
      nav.appendChild(itemCat(c.nombre, n, estado.cat === c.id, function () { seleccionar(c.id, null); }));
    });
  }

  function chip(texto, activo, alClic) {
    const b = el('button', 't-chip' + (activo ? ' activo' : ''), texto);
    b.type = 'button';
    b.addEventListener('click', alClic);
    return b;
  }

  function pintarChips() {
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
  // Solo se muestra lo que es verdad: nada de cuotas ni estrellas inventadas (las estrellas salen de
  // opiniones reales de clientes, aprobadas en /admin).
  function tarjeta(p) {
    const card = el('article', 't-card' + (p.disponible ? '' : ' agotado'));
    const foto = el('button', 't-foto');
    foto.type = 'button';
    foto.setAttribute('aria-label', 'Ver ' + p.nombre);
    const imgCard = imagen(p.imagenes && p.imagenes[0], p.nombre);
    foto.appendChild(imgCard);
    activarZoom(foto, imgCard, 2);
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
    // Estrellas siempre debajo del nombre: doradas con el promedio real, o grises "(0)" si aun no tiene
    // opiniones aprobadas (nunca se inventan). Asi todas las tarjetas miden lo mismo y los precios alinean.
    if (opiniones.activa) info.appendChild(lineaCalificacion(opiniones.mapa[p.id] || { total: 0, promedio: 0 }, 't-cal'));

    if (enOferta(p)) info.appendChild(el('s', 't-antes', peso.format(p.precio)));
    const pr = el('div', 't-precio');
    pr.appendChild(el('strong', '', peso.format(precioFinal(p))));
    if (enOferta(p)) pr.appendChild(el('span', 't-off', pctOff(p)));
    info.appendChild(pr);
    const venceCard = cuentaRegresiva(p);
    if (venceCard) info.appendChild(venceCard);

    if (!p.disponible) info.appendChild(el('p', 't-sin', 'Sin unidades por ahora'));
    else if (precioFinal(p) >= ENVIO_GRATIS) info.appendChild(el('p', 't-envio', 'Env\u00edo gratis en Cartagena'));

    if (p.disponible && window.DCCarrito) {
      const add = el('button', 't-add');
      add.type = 'button';
      add.setAttribute('aria-label', 'Agregar al carrito: ' + p.nombre);
      add.appendChild(window.DCCarrito.imagen());
      add.appendChild(el('span', '', 'Agregar al carrito'));
      add.addEventListener('click', function () { window.DCCarrito.agregar(p, add); });
      info.appendChild(add);
    }

    card.appendChild(foto);
    card.appendChild(botonFav(p, 't-fav'));
    card.appendChild(info);
    return card;
  }

  // Boton de corazon (tarjeta: solo el icono; ventana del producto: icono + texto)
  function botonFav(p, clase, conTexto) {
    const b = el('button', clase);
    b.type = 'button';
    b.dataset.codigo = p.codigo;
    const ico = el('span', clase + '-ico');
    ico.setAttribute('aria-hidden', 'true');
    ico.appendChild(icono('far fa-heart'));
    b.appendChild(ico);
    if (conTexto) b.appendChild(el('span', clase + '-txt'));
    pintarFav(b, p.nombre);
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      alternarFav(p);
      b.classList.remove('pop');
      void b.offsetWidth;
      b.classList.add('pop');
    });
    return b;
  }
  function pintarFav(b, nombre) {
    const si = esFav(b.dataset.codigo);
    b.classList.toggle('activo', si);
    b.setAttribute('aria-pressed', si ? 'true' : 'false');
    const i = b.querySelector('i');
    if (i) i.className = (si ? 'fas' : 'far') + ' fa-heart';
    const txt = b.querySelector('[class$="-txt"]');
    if (txt) txt.textContent = si ? 'En tus favoritos' : 'Agregar a favoritos';
    else b.setAttribute('aria-label', (si ? 'Quitar de favoritos: ' : 'Agregar a favoritos: ') + (nombre || ''));
    if (si) b.title = 'Quitar de favoritos'; else b.title = 'Agregar a favoritos';
  }
  function alternarFav(p) {
    if (esFav(p.codigo)) favs = favs.filter(function (c) { return c !== p.codigo; });
    else {
      if (favs.length >= MAX_FAVS) favs.shift();
      favs.push(p.codigo);
      programarAvisoFav(true);
    }
    guardarFavs();
    document.querySelectorAll('.t-fav, .tm-fav').forEach(function (b) { if (b.dataset.codigo === p.codigo) pintarFav(b, p.nombre); });
    pintarBotonFavs();
    // En "Mis favoritos" la lista se actualiza al quitar uno
    if (estado.favoritos && estado.cargado) { pintarPrecios(); pintarGrid(); }
  }
  // Corazon de la franja: cuantos favoritos hay y si se esta viendo la lista
  function pintarBotonFavs() {
    const b = $('t-favs'), n = $('t-favs-n');
    if (!b || !n) return;
    const k = favs.length;
    n.textContent = k > 99 ? '99+' : String(k);
    n.hidden = k === 0;
    b.classList.toggle('activo', estado.favoritos);
    b.setAttribute('aria-pressed', estado.favoritos ? 'true' : 'false');
    b.setAttribute('aria-label', estado.favoritos ? 'Ver todos los productos' : 'Ver mis favoritos' + (k ? ': ' + k : ''));
    const i = b.querySelector('i');
    if (i) i.className = (estado.favoritos || k ? 'fas' : 'far') + ' fa-heart';
  }
  function verFavoritos() {
    estado.favoritos = !estado.favoritos; estado.ofertas = false;
    estado.pagina = 1; estado.foto = null;
    pintarBotonFavs();
    if (estado.cargado) { pintarTodo(); irAlPanel(); }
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
      b.addEventListener('click', function () { estado.precio = activo ? null : r.id; estado.pagina = 1; estado.foto = null; pintarPrecios(); pintarGrid(); });
      cont.appendChild(b);
    });
    if (estado.precio) {
      const q = el('button', 'ml-quitar');
      q.type = 'button';
      q.appendChild(icono('fas fa-xmark'));
      q.appendChild(document.createTextNode(' Quitar filtro de precio'));
      q.addEventListener('click', function () { estado.precio = null; estado.pagina = 1; estado.foto = null; pintarPrecios(); pintarGrid(); });
      cont.appendChild(q);
    }
  }

  // Ruta y titulo de lo que se esta viendo (como "Tienda > Audio")
  function pintarCabeza(cantidad) {
    const cat = estado.categorias.find(function (c) { return c.id === estado.cat; });
    const sub = estado.categorias.find(function (c) { return c.id === estado.sub; });
    const texto = estado.texto.trim();
    if (estado.favoritos) {
      $('t-ruta').textContent = 'Tienda \u203a Favoritos';
      $('t-titulo-cat').textContent = texto ? 'Mis favoritos: \u201c' + texto + '\u201d' : 'Mis favoritos';
      $('t-conteo').textContent = cantidad + (cantidad === 1 ? ' producto guardado' : ' productos guardados');
      return;
    }
    if (estado.ofertas) {
      $('t-ruta').textContent = 'Tienda \u203a Ofertas';
      $('t-titulo-cat').textContent = texto ? 'Ofertas: \u201c' + texto + '\u201d' : 'Ofertas';
      $('t-conteo').textContent = cantidad + (cantidad === 1 ? ' producto en oferta' : ' productos en oferta') + ' \u00b7 el descuento ya est\u00e1 en el precio';
      return;
    }
    $('t-ruta').textContent = 'Tienda' + (cat ? ' \u203a ' + cat.nombre : '') + (sub ? ' \u203a ' + sub.nombre : '');
    $('t-titulo-cat').textContent = texto ? '\u201c' + texto + '\u201d' : (sub ? sub.nombre : (cat ? cat.nombre : 'Todos los productos'));
    const b = ultimaBusqueda;
    if (b && b.tipo === 'parecido') $('t-conteo').textContent = 'Sin coincidencia exacta \u00b7 ' + cantidad + (cantidad === 1 ? ' parecido' : ' parecidos');
    else $('t-conteo').textContent = cantidad + (cantidad === 1 ? ' resultado' : ' resultados');
  }

  // Aviso cuando la busqueda no tiene coincidencia exacta: nunca deja al cliente sin salida.
  // Ofrece la correccion ("\u00bfQuisiste decir...?"), buscar en toda la tienda y preguntar por WhatsApp.
  function avisoBusqueda(b) {
    const texto = estado.texto.trim().slice(0, 60);
    const caja = el('div', 't-busca-aviso' + (b.tipo === 'ninguno' ? ' ninguno' : ''));
    caja.appendChild(icono('fas fa-magnifying-glass'));
    const cuerpo = el('div', 't-busca-txt');
    if (b.tipo === 'completo') {
      // Encontro, pero la palabra venia con un error: solo se ofrece la correccion
      caja.classList.add('solo-sug');
    } else {
      cuerpo.appendChild(el('strong', '', b.tipo === 'parecido'
        ? 'No encontramos \u201c' + texto + '\u201d exacto. Te mostramos lo m\u00e1s parecido.'
        : 'Por ahora no tenemos \u201c' + texto + '\u201d en la tienda.'));
    }
    if (b.correccion) {
      const linea = el('span', 't-busca-sug-linea', '\u00bfQuisiste decir ');
      const s = el('button', 't-busca-sug', b.correccion);
      s.type = 'button';
      s.addEventListener('click', function () { ponerBusqueda(b.correccion); });
      linea.appendChild(s);
      linea.appendChild(document.createTextNode('?'));
      cuerpo.appendChild(linea);
    }
    if (b.tipo !== 'completo') {
      cuerpo.appendChild(el('span', 't-busca-ayuda', 'Escr\u00edbenos y te confirmamos si lo tenemos o te recomendamos un reemplazo. Si tienes una foto del producto, env\u00edanosla por el chat.'));
      const acc = el('div', 't-busca-acc');
      if (b.enToda) {
        const toda = el('button', 't-busca-toda', 'Ver ' + b.enToda + (b.enToda === 1 ? ' resultado' : ' resultados') + ' en toda la tienda');
        toda.type = 'button';
        toda.addEventListener('click', function () {
          estado.cat = null; estado.sub = null; estado.precio = null; estado.favoritos = false; estado.ofertas = false; estado.pagina = 1; estado.foto = null;
          pintarTodo();
          pintarBotonFavs();
        });
        acc.appendChild(toda);
      }
      const wa = el('a', 't-busca-wa');
      wa.href = 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent('Hola DAVIERCELL, estoy buscando: ' + texto +
        '. \u00bfLo tienen o algo parecido que me sirva? Si quieren les env\u00edo una foto.');
      wa.target = '_blank';
      wa.rel = 'noopener';
      wa.appendChild(icono('fab fa-whatsapp'));
      wa.appendChild(document.createTextNode(' Preguntar por WhatsApp'));
      acc.appendChild(wa);
      cuerpo.appendChild(acc);
    }
    caja.appendChild(cuerpo);
    return caja;
  }
  // Pone un texto en el buscador como si el cliente lo hubiera escrito
  function ponerBusqueda(t) {
    const input = $('t-buscar');
    if (!input) return;
    input.value = t;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  }
  // Sin nada parecido: productos destacados y disponibles (de la categoria elegida si hay una)
  function alternativas() {
    const ids = estado.sub !== null ? [estado.sub] : (estado.cat !== null ? familia(estado.cat) : null);
    const pool = estado.productos.filter(function (p) { return p.disponible && (!ids || ids.indexOf(p.categoria_id) !== -1); });
    const lista = pool.length ? pool : estado.productos.filter(function (p) { return p.disponible; });
    const puesto = puestoDelDia();
    return lista.slice().sort(function (a, b) {
      if (a.destacado !== b.destacado) return a.destacado ? -1 : 1;
      return (puesto[a.id] - puesto[b.id]) || a.nombre.localeCompare(b.nombre, 'es');
    }).slice(0, 8);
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

  // Resultados de "Buscar con foto": el mas parecido primero (si es casi identico, se marca "Igual a tu foto")
  function pintarFoto() {
    const f = estado.foto;
    const grid = $('t-grid');
    grid.innerHTML = '';
    $('t-ruta').textContent = 'Tienda › Búsqueda por foto';
    $('t-titulo-cat').textContent = 'Resultados de tu foto';
    $('t-conteo').textContent = f.lista.length ? f.lista.length + (f.lista.length === 1 ? ' producto parecido' : ' productos parecidos') : 'Sin resultados';
    $('t-paginas').hidden = true;
    const caja = el('div', 't-busca-aviso t-foto-aviso' + (f.lista.length ? '' : ' ninguno'));
    caja.appendChild(icono('fas fa-camera'));
    const cuerpo = el('div', 't-busca-txt');
    cuerpo.appendChild(el('strong', '', f.igual
      ? '¡Lo encontramos! Este parece ser el mismo producto de tu foto.'
      : (f.lista.length ? 'No encontramos uno igual. Estos son los más parecidos a tu foto.' : 'No reconocimos un producto de la tienda en tu foto.')));
    cuerpo.appendChild(el('span', 't-busca-ayuda', f.lista.length
      ? '¿No es ninguno? Envíanos la foto por WhatsApp y te decimos si lo tenemos o te recomendamos un reemplazo.'
      : 'Prueba con una foto de cerca, con buena luz y el producto completo. O envíanosla por WhatsApp y te ayudamos.'));
    const acc = el('div', 't-busca-acc');
    const wa = el('a', 't-busca-wa');
    wa.href = 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent('Hola DAVIERCELL, busqué un producto con una foto en la tienda y no lo encontré. Les envío la foto por aquí.');
    wa.target = '_blank';
    wa.rel = 'noopener';
    wa.appendChild(icono('fab fa-whatsapp'));
    wa.appendChild(document.createTextNode(' Enviar la foto por WhatsApp'));
    acc.appendChild(wa);
    const quitar = el('button', 't-busca-toda', 'Ver todos los productos');
    quitar.type = 'button';
    quitar.addEventListener('click', function () { fotoBusq.quitar(); });
    acc.appendChild(quitar);
    cuerpo.appendChild(acc);
    caja.appendChild(cuerpo);
    grid.appendChild(caja);
    f.lista.forEach(function (x, i) {
      const t = tarjeta(x.p);
      if (i === 0 && f.igual) { t.classList.add('t-igual'); t.insertBefore(el('span', 't-igual-marca', 'Igual a tu foto'), t.firstChild); }
      grid.appendChild(t);
    });
    if (!f.lista.length) {
      const alt = alternativas();
      if (alt.length) {
        grid.appendChild(el('h3', 't-alt-titulo', 'Te pueden interesar'));
        alt.forEach(function (p) { grid.appendChild(tarjeta(p)); });
      }
    }
  }

  function pintarGrid() {
    if (estado.foto) { pintarFoto(); return; }
    // Salio del modo foto por otro camino (escribio, cambio de categoria...): se quita la miniatura
    if (fotoBusq.mostrando) { fotoBusq.mostrando = false; $('tf-estado').hidden = true; if (fotoBusq.previa) { URL.revokeObjectURL(fotoBusq.previa); fotoBusq.previa = null; } }
    const lista = filtrados();
    const total = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
    if (estado.pagina > total) estado.pagina = total;
    const grid = $('t-grid');
    grid.innerHTML = '';
    pintarCabeza(lista.length);
    const b = ultimaBusqueda;
    if (!lista.length && estado.ofertas && !estado.texto.trim() && !estado.precio) grid.appendChild(el('p', 't-vacio', 'En este momento no hay productos en oferta. Vuelve pronto: las ofertas nuevas tambi\u00e9n llegan al correo de quienes las aceptan en su cuenta.'));
    else if (!lista.length && estado.favoritos && !favs.length) grid.appendChild(el('p', 't-vacio', 'A\u00fan no tienes favoritos. Toca el coraz\u00f3n de un producto para guardarlo aqu\u00ed y encontrarlo f\u00e1cil despu\u00e9s.'));
    else if (b && b.tipo === 'ninguno') {
      grid.appendChild(avisoBusqueda(b));
      const alt = alternativas();
      if (alt.length) {
        grid.appendChild(el('h3', 't-alt-titulo', 'Te pueden interesar'));
        alt.forEach(function (p) { grid.appendChild(tarjeta(p)); });
      }
    }
    else if (!lista.length) grid.appendChild(el('p', 't-vacio', 'No encontramos productos con esa b\u00fasqueda. Prueba con otra palabra, cambia de categor\u00eda o quita el filtro de precio.'));
    else if (b && (b.tipo === 'parecido' || b.correccion)) grid.appendChild(avisoBusqueda(b));
    lista.slice((estado.pagina - 1) * POR_PAGINA, estado.pagina * POR_PAGINA).forEach(function (p) { grid.appendChild(tarjeta(p)); });
    $('t-paginas').hidden = lista.length <= POR_PAGINA;
    pintarPaginas(total);
    $('t-ant').disabled = estado.pagina <= 1;
    $('t-sig').disabled = estado.pagina >= total;
  }

  function pintarTodo() { pintarLateral(); pintarChips(); pintarPrecios(); pintarGrid(); }

  // ---------- Cuenta regresiva de las ofertas con fecha de fin ----------
  // Reloj en vivo (dias, horas, minutos y segundos): un solo reloj para toda la pagina, cada segundo,
  // solo si hay contadores a la vista y la pestana esta abierta. Las ofertas "fijas" (sin fecha) no llevan reloj.
  // Cuando una oferta vence mientras el cliente mira, la tienda se vuelve a pintar con el precio normal.
  // La fecha es real (la pone Davier en /admin): nunca se reinicia para "apurar" al cliente.
  const FECHA_FIN = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota' });
  function textoRestante(ms) {
    const min = Math.max(1, Math.ceil(ms / 60000));
    const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
    if (d >= 1) return d + (d === 1 ? ' día ' : ' días ') + h + ' h';
    if (h >= 1) return h + ' h ' + m + ' min';
    return m + ' min';
  }
  function partesReloj(ms) {
    const t = Math.max(0, Math.floor(ms / 1000));
    return { d: Math.floor(t / 86400), h: Math.floor((t % 86400) / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
  }
  function dos(n) { return n < 10 ? '0' + n : String(n); }
  // Tarjeta: "5d 08:14:32"; el ultimo dia: "08:14:32"
  function relojCorto(ms) {
    const t = partesReloj(ms);
    return (t.d ? t.d + 'd ' : '') + dos(t.h) + ':' + dos(t.m) + ':' + dos(t.s);
  }
  function cajaReloj(clase, unidad) {
    const c = el('span', 't-vence-caja ' + clase);
    c.appendChild(el('b', '', '00'));
    c.appendChild(el('small', '', unidad));
    return c;
  }
  function pintarReloj(c, falta) {
    const t = partesReloj(falta);
    c.classList.toggle('pronto', falta < 86400000);
    c.setAttribute('aria-label', 'La oferta termina en ' + textoRestante(falta));
    const corto = c.querySelector('.t-vence-reloj');
    if (corto) { corto.textContent = relojCorto(falta); return; }
    const dias = c.querySelector('.cd');
    dias.hidden = !t.d;
    dias.firstChild.textContent = String(t.d);
    dias.lastChild.textContent = t.d === 1 ? 'día' : 'días';
    c.querySelector('.ch').firstChild.textContent = dos(t.h);
    c.querySelector('.cm').firstChild.textContent = dos(t.m);
    c.querySelector('.cs').firstChild.textContent = dos(t.s);
  }
  function cuentaRegresiva(p, largo) {
    if (!enOferta(p) || !p.oferta_hasta) return null;
    const fin = Date.parse(p.oferta_hasta);
    if (!isFinite(fin)) return null;
    const c = el(largo ? 'div' : 'p', 't-vence' + (largo ? ' t-vence-grande' : ''));
    c.setAttribute('role', 'timer');
    c.dataset.fin = String(fin);
    const dia = function (t) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(t)); };
    const hasta = (dia(fin) === dia(Date.now()) ? 'Válida hasta hoy, ' : 'Válida hasta el ') + FECHA_FIN.format(new Date(fin));
    if (largo) {
      c.appendChild(el('span', 't-vence-txt', 'La oferta termina en'));
      const cajas = el('span', 't-vence-cajas');
      cajas.setAttribute('aria-hidden', 'true');
      cajas.appendChild(cajaReloj('cd', 'días'));
      cajas.appendChild(cajaReloj('ch', 'horas'));
      cajas.appendChild(cajaReloj('cm', 'min'));
      cajas.appendChild(cajaReloj('cs', 'seg'));
      c.appendChild(cajas);
      c.appendChild(el('span', 't-vence-fecha', hasta));
    } else {
      c.appendChild(el('span', 't-vence-txt', 'Termina en'));
      const r = el('span', 't-vence-reloj');
      r.setAttribute('aria-hidden', 'true');
      c.appendChild(r);
      c.title = hasta;
    }
    pintarReloj(c, fin - Date.now());
    relojOfertas();
    return c;
  }
  let relojId = null;
  function relojOfertas() {
    if (relojId) return;
    relojId = setInterval(function () {
      const marcas = document.querySelectorAll('.t-vence[data-fin]');
      if (!marcas.length) { clearInterval(relojId); relojId = null; return; }
      if (document.hidden) return;
      let vencio = false;
      const ahora = Date.now();
      marcas.forEach(function (c) {
        const falta = Number(c.dataset.fin) - ahora;
        if (falta <= 0) { vencio = true; return; }
        pintarReloj(c, falta);
      });
      if (vencio) {
        pintarTodo();
        const det = document.querySelector('#t-modal .t-vence[data-fin]');
        if (det && Number(det.dataset.fin) <= Date.now()) {
          const pr = det.parentNode.querySelector('.tm-precio');
          det.remove();
          if (pr) { const s = pr.querySelector('s.antes'), o = pr.querySelector('.t-off'); if (s) s.remove(); if (o) o.remove(); }
        }
      }
    }, 1000);
  }

  // Zoom de las tarjetas: con el mouse encima, la foto se agranda y sigue al cursor.
  // (La ficha del producto usa la lupa tipo Mercado Libre: lupaFicha.)
  function activarZoom(caja, img, base) {
    let activo = false;

    function tope() {
      const r = img.naturalWidth && img.clientWidth ? img.naturalWidth / img.clientWidth : base;
      return Math.max(1.3, Math.min(3, r * 1.6));   // no agranda mas de lo que la foto aguanta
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
      caja.classList.add('zoom');
      mover(e);
      img.style.transform = 'scale(' + Math.min(base, tope()).toFixed(2) + ')';
    }
    function salir() {
      activo = false;
      caja.classList.remove('zoom');
      img.style.transform = '';
      img.style.transformOrigin = '';
    }

    caja.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') entrar(e); });
    caja.addEventListener('pointermove', function (e) { if (activo) mover(e); });
    caja.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') salir(); });
  }
  let modal = null;
  let ultimoFoco = null;

  function enlaceWhatsApp(p) {
    const msg = 'Hola DAVIERCELL, quiero este producto: ' + p.nombre + ' (C\u00f3d. ' + p.codigo + ') - ' +
      peso.format(precioFinal(p)) + '. \u00bfEst\u00e1 disponible?\n' + enlaceProducto(p);
    return 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(msg);
  }

  // ---------- Enlace directo a un producto: daviercell.com/tienda?p=CODIGO ----------
  // (Netlify sirve /tienda con index.htm; la tienda abre la ficha del producto al cargar)
  function enlaceProducto(p) { return location.origin + '/tienda?p=' + encodeURIComponent(p.codigo); }
  function abrirDesdeEnlace() {
    let cod = null;
    try { cod = new URLSearchParams(location.search).get('p'); } catch (e) { /* navegador viejo */ }
    if (!cod) return;
    const p = RE_COD.test(cod) ? estado.productos.find(function (x) { return x.codigo === cod; }) : null;
    if (p) abrirDetalle(p);
    else ponerEnlaceEnBarra(null);   // producto que ya no existe: se limpia la direccion
  }
  // Mientras la ficha esta abierta, la barra del navegador muestra su enlace (sirve para copiarlo o recargar)
  function ponerEnlaceEnBarra(codigo) {
    if (!/^https?:$/.test(location.protocol) || location.pathname.replace(/\/+$/, '') !== '/tienda') return;
    const nueva = '/tienda' + (codigo ? '?p=' + encodeURIComponent(codigo) : '');
    if (location.pathname + location.search !== nueva) history.replaceState(history.state, '', nueva);
  }

  // ---------- Compartir este producto: WhatsApp, Facebook, copiar enlace y (en celular) el menu del telefono ----------
  function bloqueCompartir(p) {
    const caja = el('div', 'tm-compartir');
    caja.appendChild(el('p', 'tm-compartir-tit', 'Compartir este producto:'));
    const fila = el('div', 'tm-compartir-fila');
    const url = enlaceProducto(p);
    const texto = 'Mira este producto en DAVIERCELL: ' + p.nombre + ' - ' + peso.format(precioFinal(p));
    function red(clase, ico, etiqueta, href) {
      const a = el('a', 'tm-red ' + clase);
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = etiqueta;
      a.setAttribute('aria-label', etiqueta);
      a.appendChild(icono(ico));
      return a;
    }
    fila.appendChild(red('wa', 'fab fa-whatsapp', 'Compartir por WhatsApp', 'https://wa.me/?text=' + encodeURIComponent(texto + '\n' + url)));
    fila.appendChild(red('fb', 'fab fa-facebook-f', 'Compartir en Facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url)));

    const aviso = el('span', 'tm-compartir-aviso');
    aviso.setAttribute('role', 'status');
    aviso.setAttribute('aria-live', 'polite');
    const copiar = el('button', 'tm-red copiar');
    copiar.type = 'button';
    copiar.title = 'Copiar enlace';
    copiar.setAttribute('aria-label', 'Copiar enlace del producto');
    copiar.appendChild(icono('fas fa-link'));
    let temporizador = null;
    copiar.addEventListener('click', async function () {
      let ok = false;
      try { await navigator.clipboard.writeText(url); ok = true; } catch (e) {
        // Respaldo para navegadores sin acceso al portapapeles
        const area = el('textarea', 't-sr');
        area.value = url;
        area.setAttribute('readonly', '');
        document.body.appendChild(area);
        area.select();
        try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
        area.remove();
      }
      aviso.textContent = ok ? '\u00a1Enlace copiado! P\u00e9galo donde quieras.' : 'Copia este enlace: ' + url;
      copiar.classList.toggle('hecho', ok);
      copiar.querySelector('i').className = ok ? 'fas fa-check' : 'fas fa-link';
      clearTimeout(temporizador);
      temporizador = setTimeout(function () {
        aviso.textContent = '';
        copiar.classList.remove('hecho');
        copiar.querySelector('i').className = 'fas fa-link';
      }, 3000);
    });
    fila.appendChild(copiar);

    // En celulares: el menu propio del telefono (Instagram, Telegram, mensajes...)
    if (navigator.share) {
      const mas = el('button', 'tm-red mas');
      mas.type = 'button';
      mas.title = 'M\u00e1s opciones';
      mas.setAttribute('aria-label', 'M\u00e1s opciones para compartir');
      mas.appendChild(icono('fas fa-share-nodes'));
      mas.addEventListener('click', function () {
        navigator.share({ title: p.nombre + ' | DAVIERCELL', text: texto, url: url }).catch(function () { /* el cliente cancelo */ });
      });
      fila.appendChild(mas);
    }
    caja.appendChild(fila);
    caja.appendChild(aviso);
    return caja;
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
    document.addEventListener('keydown', function (e) {
      // Si encima esta abierta la ventana de la cuenta (iniciar sesion para calificar), Esc solo cierra esa
      if (e.key !== 'Escape' || !modal || modal.hidden || e.defaultPrevented || document.querySelector('.ct-modal:not([hidden])')) return;
      cerrarDetalle();
    });
    document.body.appendChild(modal);
  }

  // ---------- Opiniones de productos (SQL 14) ----------
  // Independientes de las resenas del taller. Solo califican clientes con cuenta y todo pasa por
  // revision en /admin antes de publicarse. Gasto minimo de la base:
  //  - al cargar la tienda llega UN resumen pequeno (estrellas de las tarjetas);
  //  - el detalle se pide solo al abrir un producto que SI tiene opiniones (y una vez por visita);
  //  - la libreria de cuentas solo se carga si el visitante ya inicio sesion alguna vez o toca "Calificar".
  // Si el SQL 14 aun no esta corrido, no se muestra nada de esto.
  const opiniones = { activa: false, mapa: {}, detalle: {}, actual: null };
  const TEXTO_ESTRELLAS = ['', 'Malo', 'Regular', 'Bueno', 'Muy bueno', 'Excelente'];
  async function cargarResumenOpiniones() {
    try {
      const l = await llamar('opiniones_resumen');
      const m = {};
      (Array.isArray(l) ? l : []).forEach(function (x) {
        if (Array.isArray(x) && Number(x[1]) > 0) m[x[0]] = { total: Number(x[1]), promedio: Number(x[2]) || 0 };
      });
      opiniones.mapa = m;
      opiniones.activa = true;
    } catch (e) { opiniones.activa = false; }
  }
  function coma(n) { return (Math.round(n * 10) / 10).toFixed(1).replace('.', ','); }
  function cuantas(n) { return n + (n === 1 ? ' opinión' : ' opiniones'); }
  // Cinco estrellas grises con las doradas encima, recortadas al promedio (4,5 = cuatro y media)
  function estrellas(valor) {
    const caja = el('span', 'op-est');
    caja.setAttribute('aria-hidden', 'true');
    caja.appendChild(el('span', 'op-est-fondo', '★★★★★'));
    const lleno = el('span', 'op-est-lleno', '★★★★★');
    lleno.style.width = (Math.max(0, Math.min(5, valor)) / 5 * 100) + '%';
    caja.appendChild(lleno);
    return caja;
  }
  function lineaCalificacion(o, clase, textoVacio) {
    const d = el('p', clase + (o.total ? '' : ' sin-op'));
    if (o.total) {
      d.appendChild(el('span', 'op-num', coma(o.promedio)));
      d.appendChild(estrellas(o.promedio));
      d.appendChild(el('span', 'op-cuantas', '(' + o.total + ')'));
      d.appendChild(el('span', 't-sr', ' de 5 estrellas, ' + cuantas(o.total)));
    } else {
      d.appendChild(estrellas(0));
      d.appendChild(el('span', 'op-cuantas', textoVacio || '(0)'));
      if (!textoVacio) d.appendChild(el('span', 't-sr', ' Sin opiniones todavía'));
    }
    return d;
  }
  function fechaOpinion(f) {
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(f || '');
    if (!m) return '';
    return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function bloqueOpiniones(p) {
    if (!opiniones.activa) return null;
    // div (no section): la pagina oculta y da margenes a todas las <section> al cambiar de pestana
    const b = el('div', 'tm-op');
    b.id = 'tm-op';
    b.setAttribute('role', 'region');
    b.setAttribute('aria-labelledby', 'tm-op-tit');
    // Cabecera: titulo + sello de que cada opinion se revisa (es cierto: se aprueban en /admin)
    const cabeza = el('div', 'tm-op-cabeza');
    const h = el('h4', 'tm-op-titulo', 'Opiniones del producto');
    h.id = 'tm-op-tit';
    const sello = el('p', 'tm-op-sello');
    sello.appendChild(svgFicha('escudo', 'tm-op-sello-ico'));
    sello.appendChild(document.createTextNode('Revisamos cada opinión antes de publicarla'));
    cabeza.appendChild(h);
    cabeza.appendChild(sello);
    // Dos columnas (como los marketplaces): a la izquierda el resumen y la invitacion a opinar;
    // a la derecha lo que dicen los clientes (o el estado vacio). En celular queda una debajo de otra.
    const cuerpo = el('div', 'tm-op-cuerpo');
    const lado = el('div', 'tm-op-lado');
    const resumen = el('div', 'tm-op-resumen');
    const cta = el('div', 'tm-op-cta');
    cta.hidden = true;   // aparece cuando se sabe si el visitante tiene sesion y si ya califico
    lado.appendChild(resumen);
    lado.appendChild(cta);
    const principal = el('div', 'tm-op-principal');
    const mia = el('div', 'tm-op-mia');
    const vacio = el('div', 'tm-op-vacio-caja');
    const vIco = el('span', 'tm-op-vacio-ico');
    vIco.appendChild(svgFicha('charla'));
    vacio.appendChild(vIco);
    vacio.appendChild(el('p', 'tm-op-vacio-tit', 'Todavía no hay opiniones'));
    vacio.appendChild(el('p', 'tm-op-vacio', 'Sé el primero en contar qué tal te pareció. Tu opinión ayuda a otros clientes a decidir.'));
    const lista = el('div', 'tm-op-lista');
    principal.appendChild(mia);
    principal.appendChild(vacio);
    principal.appendChild(lista);
    cuerpo.appendChild(lado);
    cuerpo.appendChild(principal);
    b.appendChild(cabeza);
    b.appendChild(cuerpo);
    const a = { p: p, bloque: b, resumen: resumen, mia: mia, lista: lista, cta: cta, vacio: vacio };
    opiniones.actual = a;
    const o = opiniones.mapa[p.id];
    if (o) {
      pintarResumenOp(a, o.total, o.promedio, null);
      cargarDetalleOp(p, false);
    } else {
      pintarResumenOp(a, 0, 0, [0, 0, 0, 0, 0]);
    }
    pintarMiOpinion(p, a);
    return b;
  }

  function pintarResumenOp(a, total, promedio, conteo) {
    const caja = a.resumen;
    caja.textContent = '';
    a.vacio.hidden = total > 0;
    a.bloque.classList.toggle('sin-op', !total);   // en celular se muestra mas compacto
    const izq = el('div', 'tm-op-score' + (total ? '' : ' sin-op'));
    if (total) {
      izq.appendChild(el('strong', 'tm-op-num', coma(promedio)));
      const col = el('div', 'tm-op-score-der');
      col.appendChild(estrellas(promedio));
      col.appendChild(el('span', 'tm-op-total', cuantas(total)));
      izq.appendChild(col);
      izq.appendChild(el('span', 't-sr', 'Calificación promedio ' + coma(promedio) + ' de 5'));
    } else {
      // Sin opiniones: estrellas grises, nunca un promedio inventado
      izq.appendChild(estrellas(0));
      izq.appendChild(el('span', 'tm-op-total', 'Sin calificaciones todavía'));
    }
    caja.appendChild(izq);
    if (!conteo) return;
    const ul = el('ul', 'tm-op-barras');
    ul.setAttribute('aria-label', 'Opiniones por número de estrellas');
    for (let n = 5; n >= 1; n--) {
      const c = Number(conteo[n - 1]) || 0;
      const li = el('li');
      li.appendChild(el('span', 'tm-op-bn', n + ' ★'));
      const pista = el('span', 'tm-op-pista');
      const lleno = el('span', 'tm-op-lleno');
      lleno.style.width = (total ? Math.round(c / total * 100) : 0) + '%';
      pista.appendChild(lleno);
      li.appendChild(pista);
      li.appendChild(el('span', 'tm-op-bc', String(c)));
      li.appendChild(el('span', 't-sr', n === 1 ? ' con 1 estrella' : ' con ' + n + ' estrellas'));
      ul.appendChild(li);
    }
    caja.appendChild(ul);
  }

  function itemOpinion(x) {
    const art = el('article', 'tm-op-item');
    // Quien opina: inicial en un circulo, nombre (nombre e inicial del apellido) y fecha
    const quien = el('div', 'tm-op-quien');
    const nombre = String(x.nombre || 'Cliente').trim();
    const avatar = el('span', 'tm-op-avatar', nombre.charAt(0).toUpperCase());
    avatar.setAttribute('aria-hidden', 'true');
    quien.appendChild(avatar);
    const autor = el('div', 'tm-op-autor');
    autor.appendChild(el('strong', 'tm-op-nombre', nombre));
    autor.appendChild(el('span', 'tm-op-fecha', fechaOpinion(x.fecha) + (x.editada ? ' · editada' : '')));
    quien.appendChild(autor);
    art.appendChild(quien);
    const cab = el('div', 'tm-op-cab');
    cab.appendChild(estrellas(x.estrellas));
    cab.appendChild(el('span', 't-sr', x.estrellas + ' de 5 estrellas. '));
    cab.appendChild(el('strong', 'tm-op-txt-est', TEXTO_ESTRELLAS[x.estrellas] || ''));
    art.appendChild(cab);
    art.appendChild(el('p', 'tm-op-texto', x.comentario));
    return art;
  }

  // Detalle de un producto: una sola vez por visita, salvo que el cliente acabe de cambiar la suya
  async function cargarDetalleOp(p, forzar) {
    let d = opiniones.detalle[p.id];
    if (!d || forzar) {
      try { d = await llamar('opiniones_de', { p_producto: p.id }); }
      catch (e) { console.error('Error cargando opiniones:', e); return; }
      opiniones.detalle[p.id] = d;
      // El resumen de la tarjeta se pone al dia con lo que de verdad hay publicado
      if (d && d.total > 0) opiniones.mapa[p.id] = { total: Number(d.total), promedio: Number(d.promedio) || 0 };
      else delete opiniones.mapa[p.id];
    }
    const a = opiniones.actual;
    if (!a || a.p !== p || !a.lista.isConnected) return;
    pintarResumenOp(a, Number(d.total) || 0, Number(d.promedio) || 0, d.conteo || [0, 0, 0, 0, 0]);
    pintarListaOp(a.lista, Array.isArray(d.lista) ? d.lista : []);
  }
  function pintarListaOp(caja, lista) {
    caja.textContent = '';
    let mostradas = 0;
    const mas = el('button', 'tm-op-mas');
    mas.type = 'button';
    function siguientes(n) {
      lista.slice(mostradas, mostradas + n).forEach(function (x) { caja.insertBefore(itemOpinion(x), mas); });
      mostradas = Math.min(lista.length, mostradas + n);
      const faltan = lista.length - mostradas;
      mas.hidden = faltan <= 0;
      mas.textContent = 'Ver más opiniones (' + faltan + ')';
    }
    mas.addEventListener('click', function () { siguientes(10); });
    caja.appendChild(mas);
    siguientes(3);
  }

  // Zona del cliente. Izquierda (a.cta): invitacion "¿Ya tienes este producto?" con el boton.
  // Derecha (a.mia): su opinion (en revision o publicada) o el formulario. Nunca las dos a la vez.
  async function pintarMiOpinion(p, a) {
    a.mia.textContent = '';
    // Mientras se confirma la sesion no queda un boton viejo (p. ej. "inicia sesion") que se pueda tocar
    a.cta.hidden = true;
    a.cta.textContent = '';
    const C = window.DCCuenta;
    if (!C || !C.activo() || !C.sesion) { a.cta.hidden = true; return; }   // registro apagado: no se puede calificar
    let s = null;
    try { s = await C.sesion(); } catch (e) { s = null; }
    if (!a.mia.isConnected) return;
    if (!s) {
      a.mia.textContent = '';
      invitarOpinion(a, function () { C.entrar('Inicia sesión o crea tu cuenta para calificar este producto.'); }, true);
      return;
    }
    let r;
    try {
      r = await s.sb.from('opiniones_productos').select('id,estrellas,comentario,aprobada,editada')
        .eq('producto_id', p.id).eq('cliente_id', s.user.id).maybeSingle();
    } catch (e) { r = { error: e }; }
    if (!a.mia.isConnected) return;
    a.mia.textContent = '';
    if (r && r.data) { mostrarMiOpinion(p, a, s, r.data, ''); return; }
    invitarOpinion(a, function () { formularioOpinion(p, a, s, null); }, false);
  }
  // Tarjeta de la izquierda que invita a opinar
  function invitarOpinion(a, alClic, sinSesion) {
    a.cta.textContent = '';
    a.cta.hidden = false;
    a.cta.appendChild(el('p', 'tm-op-cta-tit', '¿Ya tienes este producto?'));
    a.cta.appendChild(el('p', 'tm-op-cta-txt', 'Califícalo y cuéntales a otros clientes qué tal te pareció.'));
    a.cta.appendChild(botonCalificar(alClic));
    if (sinSesion) a.cta.appendChild(el('p', 'tm-op-cta-nota', 'Te pediremos iniciar sesión o crear tu cuenta.'));
    return a.cta.querySelector('.tm-op-calificar');
  }
  function botonCalificar(alClic) {
    const b = el('button', 'tm-op-calificar');
    b.type = 'button';
    b.appendChild(svgFicha('lapiz', 'tm-op-calificar-ico'));
    b.appendChild(document.createTextNode('Escribir una opinión'));
    b.addEventListener('click', alClic);
    return b;
  }

  function mostrarMiOpinion(p, a, s, o, mensaje) {
    const caja = a.mia;
    a.cta.hidden = true;
    caja.textContent = '';
    const card = el('div', 'tm-op-tuya' + (o.aprobada ? ' ok' : ''));
    const cab = el('div', 'tm-op-cab');
    cab.appendChild(el('strong', 'tm-op-tuya-tit', 'Tu opinión'));
    cab.appendChild(el('span', 'tm-op-estado', o.aprobada ? 'Publicada' : 'En revisión'));
    card.appendChild(cab);
    if (mensaje) {
      const m = el('p', 'tm-op-gracias', mensaje);
      m.setAttribute('role', 'status');
      card.appendChild(m);
    } else if (!o.aprobada) {
      card.appendChild(el('p', 'tm-op-nota', 'La publicamos apenas la revisemos. Solo tú la ves por ahora.'));
    }
    const est = el('div', 'tm-op-cab');
    est.appendChild(estrellas(o.estrellas));
    est.appendChild(el('span', 't-sr', o.estrellas + ' de 5 estrellas. '));
    est.appendChild(el('strong', 'tm-op-txt-est', TEXTO_ESTRELLAS[o.estrellas] || ''));
    card.appendChild(est);
    card.appendChild(el('p', 'tm-op-texto', o.comentario));
    const acc = el('div', 'tm-op-acc');
    const editar = el('button', 'tm-op-btn', 'Editar');
    editar.type = 'button';
    editar.addEventListener('click', function () { formularioOpinion(p, a, s, o); });
    const borrar = el('button', 'tm-op-btn sec', 'Borrar');
    borrar.type = 'button';
    borrar.addEventListener('click', async function () {
      if (!window.confirm('¿Borrar tu opinión de este producto?')) return;
      borrar.disabled = true;
      let r;
      try { r = await s.sb.from('opiniones_productos').delete().eq('id', o.id); } catch (e) { r = { error: e }; }
      if (r && r.error) { borrar.disabled = false; window.alert('No pudimos borrar tu opinión. Revisa tu conexión e intenta de nuevo.'); return; }
      if (o.aprobada) cargarDetalleOp(p, true);
      caja.textContent = '';
      const boton = invitarOpinion(a, function () { formularioOpinion(p, a, s, null); }, false);
      const ok = el('p', 'tm-op-gracias', 'Tu opinión se borró.');
      ok.setAttribute('role', 'status');
      a.cta.appendChild(ok);
      if (boton) boton.focus({ preventScroll: true });   // el boton que tenia el foco ya no existe
    });
    acc.appendChild(editar);
    acc.appendChild(borrar);
    card.appendChild(acc);
    caja.appendChild(card);
  }

  function formularioOpinion(p, a, s, actual) {
    const caja = a.mia;
    a.cta.hidden = true;
    caja.textContent = '';
    const f = el('form', 'tm-op-form');
    f.id = 'tm-op-form';
    f.noValidate = true;
    f.appendChild(el('p', 'tm-op-form-tit', actual ? 'Edita tu opinión' : '¿Qué te pareció este producto?'));

    // Estrellas para elegir (grupo de opciones accesible: flechas del teclado tambien funcionan)
    let valor = actual ? actual.estrellas : 0;
    const fila = el('div', 'tm-op-fila');
    const grupo = el('div', 'tm-op-elegir');
    grupo.setAttribute('role', 'radiogroup');
    grupo.setAttribute('aria-label', 'Tu calificación de 1 a 5 estrellas');
    const leyenda = el('span', 'tm-op-elegir-txt');
    const botones = [];
    function pintar() {
      botones.forEach(function (b, k) {
        b.classList.toggle('on', k < valor);
        b.setAttribute('aria-checked', String(k + 1 === valor));
        b.tabIndex = k + 1 === (valor || 1) ? 0 : -1;
      });
      leyenda.textContent = valor ? TEXTO_ESTRELLAS[valor] : 'Toca las estrellas';
    }
    for (let i = 1; i <= 5; i++) {
      const b = el('button', 'tm-op-estrella', '★');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', i + (i === 1 ? ' estrella' : ' estrellas') + ': ' + TEXTO_ESTRELLAS[i]);
      b.addEventListener('click', function () { valor = i; pintar(); });
      b.addEventListener('keydown', function (e) {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        valor = Math.max(1, Math.min(5, (valor || 0) + d));
        pintar();
        botones[valor - 1].focus();
      });
      botones.push(b);
      grupo.appendChild(b);
    }
    fila.appendChild(grupo);
    fila.appendChild(leyenda);
    f.appendChild(fila);

    const texto = document.createElement('textarea');
    texto.className = 'tm-op-area';
    texto.id = 'tm-op-comentario';
    texto.maxLength = 400;
    texto.rows = 4;
    texto.placeholder = 'Cuéntales a otros clientes: calidad, si es como en la foto, cómo te ha funcionado...';
    texto.setAttribute('aria-label', 'Tu opinión sobre el producto');
    texto.value = actual ? actual.comentario : '';
    const cuenta = el('span', 'tm-op-cuenta');
    function contar() { cuenta.textContent = texto.value.length + '/400'; }
    texto.addEventListener('input', contar);
    f.appendChild(texto);
    f.appendChild(cuenta);

    const aut = el('label', 'tm-op-autoriza');
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.id = 'tm-op-autoriza';
    aut.appendChild(chk);
    aut.appendChild(el('span', '', 'Autorizo la publicación de mi nombre (nombre e inicial del apellido) y de mi opinión, y el tratamiento de mis datos.'));
    f.appendChild(aut);
    f.appendChild(el('p', 'tm-op-nota', 'Tu opinión se publica después de revisarla.'));
    const aviso = el('p', 'tm-op-aviso');
    aviso.setAttribute('role', 'alert');
    aviso.hidden = true;
    f.appendChild(aviso);
    const acc = el('div', 'tm-op-acc');
    const enviar = el('button', 'tm-op-btn', actual ? 'Guardar cambios' : 'Enviar opinión');
    enviar.type = 'submit';
    const cancelar = el('button', 'tm-op-btn sec', 'Cancelar');
    cancelar.type = 'button';
    cancelar.addEventListener('click', function () {
      if (actual) { mostrarMiOpinion(p, a, s, actual, ''); return; }
      caja.textContent = '';
      const boton = invitarOpinion(a, function () { formularioOpinion(p, a, s, null); }, false);
      if (boton) boton.focus();
    });
    acc.appendChild(enviar);
    acc.appendChild(cancelar);
    f.appendChild(acc);

    function avisar(t) { aviso.textContent = t; aviso.hidden = !t; }
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      avisar('');
      const comentario = texto.value.trim();
      if (!valor) { avisar('Elige de 1 a 5 estrellas.'); botones[0].focus(); return; }
      if (comentario.length < 5) { avisar('Escribe tu opinión (mínimo 5 letras).'); texto.focus(); return; }
      if (!chk.checked) { avisar('Marca la casilla de autorización para poder publicar tu opinión.'); chk.focus(); return; }
      enviar.disabled = true;
      enviar.textContent = 'Enviando...';
      const datos = { estrellas: valor, comentario: comentario };
      const CAMPOS = 'id,estrellas,comentario,aprobada,editada';
      let r;
      try {
        r = actual
          ? await s.sb.from('opiniones_productos').update(datos).eq('id', actual.id).select(CAMPOS).single()
          : await s.sb.from('opiniones_productos').insert(Object.assign({ producto_id: p.id }, datos)).select(CAMPOS).single();
      } catch (x) { r = { error: x }; }
      if (r && r.error) {
        enviar.disabled = false;
        enviar.textContent = actual ? 'Guardar cambios' : 'Enviar opinión';
        avisar(mensajeErrorOpinion(r.error));
        return;
      }
      document.dispatchEvent(new CustomEvent('daviercell:form-ok', { detail: { form: 'opinion_producto' } }));
      // Si editó una que ya estaba publicada, vuelve a revision: se quita de la lista publica
      if (actual && actual.aprobada) cargarDetalleOp(p, true);
      mostrarMiOpinion(p, a, s, r.data, '¡Gracias! Tu opinión se publicará apenas la revisemos.');
    });
    caja.appendChild(f);
    pintar();
    contar();
    (botones[(valor || 1) - 1]).focus();
  }
  function mensajeErrorOpinion(err) {
    const c = err && err.code, m = String((err && err.message) || '');
    if (c === '23505') return 'Ya calificaste este producto. Cierra y vuelve a abrir el producto para ver o editar tu opinión.';
    if (c === '54000') return /editar/.test(m) ? 'Espera un minuto antes de volver a editar tu opinión.' : 'Ya enviaste muchas opiniones por hoy. Intenta de nuevo mañana.';
    if (c === '23503') return 'Este producto ya no está disponible para calificar.';
    if (/administrador/.test(m)) return 'La cuenta del administrador de la tienda no puede calificar productos.';
    if (c === '42501' || /JWT|sesion|session/i.test(m)) return 'Tu sesión se cerró. Vuelve a iniciar sesión para calificar.';
    return 'No pudimos enviar tu opinión. Revisa tu conexión e intenta de nuevo.';
  }
  // Si el cliente entra o sale de su cuenta con la ficha abierta, su zona se actualiza sola
  document.addEventListener('daviercell:sesion', function () {
    const a = opiniones.actual;
    if (a && a.mia.isConnected && modal && !modal.hidden) pintarMiOpinion(a.p, a);
  });

  async function cargarDescripcion(p, nodo, caja, verMas) {
    try {
      const r = await pedir('productos?id=eq.' + encodeURIComponent(p.id) + '&select=descripcion');
      const d = r[0] && r[0].descripcion;
      if (!d || !nodo.isConnected || String(d).trim() === String(p.descripcion_corta || '').trim()) return;
      nodo.textContent = d;
      if (caja) {
        caja.hidden = false;
        // "Ver mas" solo si el texto no cabe en las lineas que se muestran
        if (verMas) requestAnimationFrame(function () { verMas.hidden = nodo.scrollHeight <= nodo.clientHeight + 2; });
      }
    } catch (e) { console.error('Error cargando descripcion:', e); }
  }

  // Reemplazos: productos disponibles de la misma subcategoria (o categoria), con nombre y precio parecidos
  function similares(p, n) {
    const cat = estado.categorias.find(function (c) { return c.id === p.categoria_id; });
    const padre = cat ? (cat.padre_id !== null ? cat.padre_id : cat.id) : null;
    const padreDe = function (id) {
      const c = estado.categorias.find(function (x) { return x.id === id; });
      return c ? (c.padre_id !== null ? c.padre_id : c.id) : null;
    };
    const precio = precioFinal(p);
    return estado.productos.filter(function (x) { return x.disponible && x.codigo !== p.codigo; }).map(function (x) {
      let s = x.categoria_id === p.categoria_id ? 50 : (padre !== null && padreDe(x.categoria_id) === padre ? 20 : 0);
      const comunes = x.nom.filter(function (w) { return p.nom.indexOf(w) !== -1; }).length;
      s += comunes * 8;
      const px = precioFinal(x);
      s += 10 * (1 - Math.min(1, Math.abs(px - precio) / Math.max(px, precio, 1)));
      return { p: x, s: s, comunes: comunes };
    }).filter(function (o) { return o.s >= 30 || o.comunes >= 2; })
      .sort(function (a, b) { return b.s - a.s; }).slice(0, n).map(function (o) { return o.p; });
  }
  function bloqueSimilares(p) {
    const lista = similares(p, 4);
    if (!lista.length) return null;
    const bloque = el('div', 'tm-similares' + (p.disponible ? '' : ' agotado'));
    bloque.appendChild(el('h4', 'tm-sim-titulo', p.disponible ? 'También te puede interesar' : 'Este producto está agotado. Estos te pueden servir:'));
    const ul = el('ul', 'tm-sim-lista');
    lista.forEach(function (s) {
      const li = el('li');
      const b = el('button', 'tm-sim');
      b.type = 'button';
      b.setAttribute('aria-label', s.nombre + ', ' + peso.format(precioFinal(s)));
      b.appendChild(imagen(s.imagenes && s.imagenes[0], ''));
      b.appendChild(el('span', 'tm-sim-nombre', s.nombre));
      b.appendChild(el('strong', 'tm-sim-precio', peso.format(precioFinal(s))));
      b.addEventListener('click', function () { abrirDetalle(s); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    bloque.appendChild(ul);
    return bloque;
  }

  // ---------- Iconos de linea de la ficha (SVG propio: no dependen de la fuente de iconos recortada) ----------
  const SVG_FICHA = {
    casa: ['M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8', 'M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
    taller: ['m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7', 'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8', 'M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4', 'M2 7h20', 'M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7'],
    camion: ['M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2', 'M15 18H9', 'M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14', 'M15 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0', 'M5 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0'],
    caja: ['M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z', 'M12 22V12', 'm3.3 7 8.7 5 8.7-5', 'm7.5 4.27 9 5.15'],
    escudo: ['M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z', 'm9 12 2 2 4-4'],
    tarjeta: ['M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M2 10h20', 'M6 15h4'],
    asesor: ['M3 11h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Zm0 0a9 9 0 1 1 18 0m0 0v5a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3Z', 'M21 16v2a4 4 0 0 1-4 4h-5'],
    hoja: ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M10 9H8', 'M16 13H8', 'M16 17H8'],
    compartir: ['M15 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M3 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M15 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'm8.59 13.51 6.83 3.98', 'm15.41 6.51-6.82 3.98'],
    check: ['M20 6 9 17l-5-5'],
    lupa: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'm21 21-4.3-4.3'],
    abajo: ['m6 9 6 6 6-6'],
    x: ['M18 6 6 18', 'm6 6 12 12'],
    izq: ['m15 18-6-6 6-6'],
    der: ['m9 18 6-6-6-6'],
    lapiz: ['M12 20h9', 'M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z'],
    charla: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z', 'M8 9h8', 'M8 13h5']
  };
  function svgFicha(nombre, clase) {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    s.setAttribute('class', 'tm-svg' + (clase ? ' ' + clase : ''));
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '1.8');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    (SVG_FICHA[nombre] || []).forEach(function (d) {
      const pa = document.createElementNS(NS, 'path');
      pa.setAttribute('d', d);
      s.appendChild(pa);
    });
    return s;
  }

  // Ruta de la ficha: Tienda › Categoria › Subcategoria › Producto (tocar una la muestra en la tienda)
  function rutaFicha(p) {
    const nav = el('nav', 'tm-ruta');
    nav.setAttribute('aria-label', 'Ubicación del producto');
    const ol = el('ol');
    function paso(texto, alTocar, ico) {
      const li = el('li');
      if (alTocar) {
        const b = el('button', 'tm-ruta-btn');
        b.type = 'button';
        if (ico) { b.appendChild(svgFicha(ico, 'tm-ruta-ico')); b.setAttribute('aria-label', texto); b.title = texto; }
        else b.textContent = texto;
        b.addEventListener('click', function () { cerrarDetalle(); alTocar(); });
        li.appendChild(b);
      } else {
        li.appendChild(el('span', 'tm-ruta-actual', texto));
        li.setAttribute('aria-current', 'page');
      }
      ol.appendChild(li);
    }
    paso('Todos los productos de la tienda', function () { seleccionar(null, null); }, 'casa');
    paso('DavierCell', function () { seleccionar(null, null); });
    const cat = estado.categorias.find(function (c) { return c.id === p.categoria_id; });
    const padre = cat && cat.padre_id !== null ? estado.categorias.find(function (c) { return c.id === cat.padre_id; }) : null;
    if (padre) paso(padre.nombre, function () { seleccionar(padre.id, null); });
    if (cat) paso(cat.nombre, padre ? function () { seleccionar(padre.id, cat.id); } : function () { seleccionar(cat.id, null); });
    paso(p.nombre.length > 42 ? p.nombre.slice(0, 40).replace(/\s+\S*$/, '') + '…' : p.nombre, null);
    nav.appendChild(ol);
    return nav;
  }

  // Lo que respalda la compra (solo lo que es verdad: se confirma por WhatsApp, pagos reales, asesoria, condiciones)
  function confianzaFicha() {
    const ul = el('ul', 'tm-confianza');
    [
      ['escudo', 'Compra segura', 'confirmas por WhatsApp antes de pagar', null],
      ['tarjeta', 'Medios de pago', 'Nequi, Bancolombia o efectivo', null],
      ['asesor', 'Atención personalizada', 'te asesoramos antes de comprar', null],
      ['hoja', 'Condiciones', 'de compra y garantía', '/condiciones?parte=tienda']
    ].forEach(function (x) {
      const li = el('li');
      const caja = x[3] ? el('a', 'tm-conf') : el('div', 'tm-conf');
      if (x[3]) {
        caja.href = x[3];
        caja.dataset.seccion = x[3].slice(1).split('?')[0];
        const parte = /[?&]parte=([a-z]+)/.exec(x[3]);   // /condiciones?parte=tienda abre la parte de la tienda
        if (parte) caja.dataset.parte = parte[1];
        caja.addEventListener('click', cerrarDetalle);
      }
      caja.appendChild(svgFicha(x[0], 'tm-conf-ico'));
      const t = el('span', 'tm-conf-txt');
      t.appendChild(el('strong', '', x[1]));
      t.appendChild(el('span', '', x[2]));
      caja.appendChild(t);
      li.appendChild(caja);
      ul.appendChild(li);
    });
    return ul;
  }

  // Retiro, envio en Cartagena y otras ciudades, en tres casillas (los valores salen de las mismas constantes del carrito)
  function enviosFicha(p) {
    const gratis = precioFinal(p) >= ENVIO_GRATIS;
    const caja = el('ul', 'tm-envios ' + (gratis ? 't-envio' : 't-retiro'));
    caja.setAttribute('aria-label', 'Entrega');
    [
      ['taller', 'Retiro gratis', 'en nuestro taller, Cartagena'],
      ['camion', 'Envío gratis', gratis ? 'en Cartagena para este producto' : 'en Cartagena desde ' + peso.format(ENVIO_GRATIS)],
      ['caja', 'Otras ciudades', 'pedido mínimo de ' + peso.format(MINIMO_ENVIO)]
    ].forEach(function (x) {
      const li = el('li', 'tm-envio');
      li.appendChild(svgFicha(x[0], 'tm-envio-ico'));
      li.appendChild(el('strong', '', x[1]));
      li.appendChild(el('span', '', x[2]));
      caja.appendChild(li);
    });
    return caja;
  }

  // Foto en grande ("Ampliar imagen"): encima de la ficha, con flechas si hay varias. Esc cierra solo esta.
  function verFotoGrande(fotos, i, nombre, volverA) {
    let actual = i;
    const capa = el('div', 'tm-grande');
    capa.setAttribute('role', 'dialog');
    capa.setAttribute('aria-modal', 'true');
    capa.setAttribute('aria-label', 'Foto ampliada: ' + nombre);
    const img = imagen(fotos[actual], nombre);
    img.className = 'tm-grande-img';
    const x = el('button', 'tm-grande-x');
    x.type = 'button';
    x.setAttribute('aria-label', 'Cerrar la foto');
    x.appendChild(svgFicha('x'));
    capa.appendChild(img);
    capa.appendChild(x);
    function ir(d) { actual = (actual + d + fotos.length) % fotos.length; img.src = fotos[actual]; }
    if (fotos.length > 1) {
      [['izq', -1, 'Foto anterior'], ['der', 1, 'Foto siguiente']].forEach(function (f) {
        const b = el('button', 'tm-grande-' + f[0]);
        b.type = 'button';
        b.setAttribute('aria-label', f[2]);
        b.appendChild(svgFicha(f[0]));
        b.addEventListener('click', function (e) { e.stopPropagation(); ir(f[1]); });
        capa.appendChild(b);
      });
    }
    function cerrar() { capa.remove(); if (volverA && volverA.focus) volverA.focus(); }
    x.addEventListener('click', cerrar);
    capa.addEventListener('click', function (e) { if (e.target === capa) cerrar(); });
    capa.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); }
      else if (fotos.length > 1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); ir(e.key === 'ArrowRight' ? 1 : -1); }
    });
    modal.appendChild(capa);
    x.focus();
  }

  // ---------- Lupa de la ficha (como en los marketplaces) ----------
  // Computador con mouse: al pasar por la foto aparece un recuadro (lente) y al lado, encima de la
  // informacion, un panel con esa parte ampliada. La foto en si no se mueve.
  // Celular, tableta o clic: abre la foto en pantalla completa (alAbrir).
  function lupaFicha(zona, img, alLado, alAbrir) {
    const AUMENTO = 1.8;   // Davier: 2,2 acercaba demasiado
    const lente = el('span', 'tm-lente');
    lente.setAttribute('aria-hidden', 'true');
    lente.hidden = true;
    const vista = el('div', 'tm-lupa');
    vista.setAttribute('aria-hidden', 'true');
    vista.hidden = true;
    zona.appendChild(lente);
    let activo = false;
    function puede() {
      return window.matchMedia && matchMedia('(min-width: 901px) and (hover: hover) and (pointer: fine)').matches &&
        !img.dataset.fallo && img.naturalWidth > 0 && !!alLado();
    }
    // Lo que de verdad ocupa la foto dentro de su caja (object-fit: contain deja franjas)
    function area() {
      const r = img.getBoundingClientRect();
      const e = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
      const w = img.naturalWidth * e, h = img.naturalHeight * e;
      return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
    }
    function mover(e) {
      const a = area(), z = zona.getBoundingClientRect();
      const lw = Math.min(a.width, vista.clientWidth / AUMENTO), lh = Math.min(a.height, vista.clientHeight / AUMENTO);
      const x = Math.max(a.left, Math.min(a.left + a.width - lw, e.clientX - lw / 2));
      const y = Math.max(a.top, Math.min(a.top + a.height - lh, e.clientY - lh / 2));
      lente.style.left = (x - z.left) + 'px';
      lente.style.top = (y - z.top) + 'px';
      lente.style.width = lw + 'px';
      lente.style.height = lh + 'px';
      vista.style.backgroundSize = (a.width * AUMENTO) + 'px ' + (a.height * AUMENTO) + 'px';
      vista.style.backgroundPosition = (-(x - a.left) * AUMENTO) + 'px ' + (-(y - a.top) * AUMENTO) + 'px';
    }
    function entrar(e) {
      if (!puede()) return;
      const lado = alLado().getBoundingClientRect(), z = zona.getBoundingClientRect();
      if (!vista.isConnected) modal.appendChild(vista);
      vista.style.left = lado.left + 'px';
      vista.style.top = Math.max(8, z.top) + 'px';
      vista.style.width = lado.width + 'px';
      vista.style.height = Math.min(z.height, window.innerHeight - Math.max(8, z.top) - 8) + 'px';
      vista.style.backgroundImage = 'url("' + String(img.currentSrc || img.src).replace(/"/g, '%22') + '")';
      activo = true;
      lente.hidden = false;
      vista.hidden = false;
      zona.classList.add('con-lupa');
      mover(e);
      // si la ficha se desplaza, la lupa se cierra (no queda flotando fuera de sitio)
      document.addEventListener('scroll', salir, { capture: true, once: true });
    }
    function salir() {
      if (!activo) return;
      activo = false;
      lente.hidden = true;
      vista.hidden = true;
      zona.classList.remove('con-lupa');
    }
    zona.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') entrar(e); });
    zona.addEventListener('pointermove', function (e) { if (e.pointerType !== 'mouse') return; if (activo) mover(e); else entrar(e); });
    zona.addEventListener('pointerleave', salir);
    zona.addEventListener('click', function () { salir(); alAbrir(); });
    return salir;
  }

  function abrirDetalle(p) {
    if (!modal) crearModal();
    // Si ya estaba abierta (vino de "Estos te pueden servir"), se conserva a donde volver al cerrar
    if (modal.hidden) ultimoFoco = document.activeElement;
    const viejaFoto = modal.querySelector('.tm-grande');
    if (viejaFoto) viejaFoto.remove();
    const cuerpo = $('tm-cuerpo');
    cuerpo.innerHTML = '';
    if (cuerpo.parentNode) cuerpo.parentNode.scrollTop = 0;

    // ---- Arriba: ruta + compartir y favoritos ----
    const arriba = el('div', 'tm-arriba');
    arriba.appendChild(rutaFicha(p));
    const acciones = el('div', 'tm-arriba-acc');
    const comp = el('button', 'tm-arriba-btn');
    comp.type = 'button';
    comp.appendChild(svgFicha('compartir'));
    comp.appendChild(document.createTextNode('Compartir'));
    acciones.appendChild(comp);
    const favArriba = botonFav(p, 'tm-fav', true);
    favArriba.classList.add('tm-fav-arriba');
    acciones.appendChild(favArriba);
    arriba.appendChild(acciones);

    // ---- Izquierda: fotos, lo que respalda la compra y la descripcion ----
    const izq = el('div', 'tm-izq');
    const fotos = (p.imagenes || []).filter(urlSegura).slice(0, 8);
    const galeria = el('div', 'tm-galeria' + (fotos.length > 1 ? ' con-minis' : ''));
    const principal = imagen(p.imagenes && p.imagenes[0], p.nombre);
    principal.className = 'tm-principal';
    const zona = el('div', 'tm-zoom');
    zona.appendChild(principal);
    let fotoActual = 0;
    if (fotos.length > 1) {
      const minis = el('div', 'tm-minis');
      fotos.forEach(function (u, i) {
        const b = el('button', 'tm-mini' + (i === 0 ? ' activa' : ''));
        b.type = 'button';
        b.setAttribute('aria-label', 'Ver foto ' + (i + 1) + ' de ' + fotos.length);
        b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
        b.appendChild(imagen(u, ''));
        function ver() {
          fotoActual = i;
          principal.src = u;
          minis.querySelectorAll('.tm-mini').forEach(function (m, j) { m.classList.toggle('activa', j === i); m.setAttribute('aria-pressed', j === i ? 'true' : 'false'); });
        }
        b.addEventListener('click', ver);
        b.addEventListener('mouseenter', ver);
        minis.appendChild(b);
      });
      galeria.appendChild(minis);
    }
    const marco = el('div', 'tm-marco');
    marco.appendChild(zona);
    if (fotos.length) {
      const ampliar = el('button', 'tm-ampliar');
      ampliar.type = 'button';
      ampliar.appendChild(svgFicha('lupa'));
      ampliar.appendChild(document.createTextNode('Ampliar imagen'));
      ampliar.addEventListener('click', function () { verFotoGrande(fotos, fotoActual, p.nombre, ampliar); });
      marco.appendChild(ampliar);
    }
    galeria.appendChild(marco);
    // la lupa al estilo marketplace se arma cuando ya existe la columna de informacion (mas abajo)
    izq.appendChild(galeria);
    izq.appendChild(confianzaFicha());
    const descCaja = el('section', 'tm-desc-caja');
    descCaja.hidden = true;
    descCaja.setAttribute('aria-labelledby', 'tm-desc-tit');
    const dt = el('h4', 'tm-desc-tit', 'Descripción del producto');
    dt.id = 'tm-desc-tit';
    descCaja.appendChild(dt);
    const descLarga = el('p', 'tm-desc-largo');
    descLarga.id = 'tm-desc-largo';
    descCaja.appendChild(descLarga);
    const verMas = el('button', 'tm-ver-mas');
    verMas.type = 'button';
    verMas.hidden = true;
    verMas.setAttribute('aria-controls', 'tm-desc-largo');
    verMas.setAttribute('aria-expanded', 'false');
    verMas.appendChild(el('span', '', 'Ver más'));
    verMas.appendChild(svgFicha('abajo'));
    verMas.addEventListener('click', function () {
      const abierta = descCaja.classList.toggle('abierta');
      verMas.setAttribute('aria-expanded', abierta ? 'true' : 'false');
      verMas.firstChild.textContent = abierta ? 'Ver menos' : 'Ver más';
    });
    descCaja.appendChild(verMas);
    izq.appendChild(descCaja);

    // ---- Derecha: la tarjeta de compra ----
    const info = el('div', 'tm-info');
    if (fotos.length) {
      lupaFicha(zona, principal, function () { return info.isConnected ? info : null; }, function () {
        verFotoGrande(fotos, fotoActual, p.nombre, marco.querySelector('.tm-ampliar'));
      });
    }
    const disp = el('span', 'tm-disp' + (p.disponible ? '' : ' no'));
    if (p.disponible) disp.appendChild(svgFicha('check', 'tm-disp-ico'));
    disp.appendChild(document.createTextNode(p.disponible ? 'Disponible' : 'Agotado'));
    info.appendChild(disp);
    if (p.marca) info.appendChild(el('span', 'tm-marca', p.marca));
    const h = el('h3', 'tm-titulo', p.nombre);
    h.id = 'tm-titulo';
    info.appendChild(h);
    info.appendChild(el('span', 'tm-codigo', 'C\u00f3digo: ' + p.codigo));
    const opBloque = bloqueOpiniones(p);
    if (opBloque) {
      // Estrellas bajo el titulo (como en los marketplaces): al tocarlas baja a las opiniones.
      // Sin opiniones: estrellas grises e invitacion a ser el primero.
      const op = opiniones.mapa[p.id] || { total: 0, promedio: 0 };
      const ir = el('button', 'tm-cal' + (op.total ? '' : ' sin-op'));
      ir.type = 'button';
      const linea = lineaCalificacion(op, 'tm-cal-linea', 'Sin opiniones');
      while (linea.firstChild) ir.appendChild(linea.firstChild);
      ir.addEventListener('click', function () {
        const quieto = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
        opBloque.scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'start' });
        const calificar = opBloque.querySelector('.tm-op-calificar');
        if (!op.total && calificar) calificar.focus({ preventScroll: true });
      });
      info.appendChild(ir);
    }
    const precio = el('div', 'tm-precio');
    const fila1 = el('div', 'tm-precio-fila');
    fila1.appendChild(el('strong', 'ahora', peso.format(precioFinal(p))));
    if (enOferta(p)) fila1.appendChild(el('span', 't-off', pctOff(p)));
    precio.appendChild(fila1);
    if (enOferta(p)) {
      const fila2 = el('div', 'tm-precio-fila tm-precio-antes');
      fila2.appendChild(el('s', 'antes', peso.format(p.precio)));
      const ahorro = p.precio - precioFinal(p);
      if (ahorro > 0) fila2.appendChild(el('span', 'tm-ahorras', 'Ahorras ' + peso.format(ahorro)));
      precio.appendChild(fila2);
    }
    info.appendChild(precio);
    const venceDetalle = cuentaRegresiva(p, true);
    if (venceDetalle) info.appendChild(venceDetalle);
    // Campanas (SQL 20): regalo gratis y «Bájale el precio» (campanas.js; si no esta, no pasa nada)
    if (window.DCCampanas) window.DCCampanas.ficha(p, info, enOferta(p));
    if (p.descripcion_corta) info.appendChild(el('p', 'tm-desc', p.descripcion_corta));
    // La disponibilidad la define el campo "disponible" (se maneja a mano). No se muestra el numero de stock:
    // la venta se cierra por WhatsApp y nadie lo descuenta solo, asi que un numero se desactualizaria.
    if (p.disponible) info.appendChild(enviosFicha(p));
    const sim = bloqueSimilares(p);
    if (!p.disponible && sim) {
      const ir = el('button', 'tm-ver-sim', 'Ver productos disponibles que te pueden servir');
      ir.type = 'button';
      ir.addEventListener('click', function () {
        const quieto = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
        sim.scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'start' });
        const primero = sim.querySelector('.tm-sim');
        if (primero) primero.focus({ preventScroll: true });
      });
      info.appendChild(ir);
    }
    if (p.disponible && window.DCCarrito) {
      const agregar = el('button', 'tm-agregar');
      agregar.type = 'button';
      agregar.appendChild(window.DCCarrito.imagen());
      agregar.appendChild(document.createTextNode(' Agregar al carrito'));
      agregar.addEventListener('click', function () { window.DCCarrito.agregar(p, agregar); });
      info.appendChild(agregar);
    }
    const wa = el('a', 'btn-primario');
    wa.appendChild(icono('fab fa-whatsapp'));
    wa.appendChild(document.createTextNode('Consultar por WhatsApp'));
    wa.href = enlaceWhatsApp(p);
    wa.target = '_blank';
    wa.rel = 'noopener';
    info.appendChild(wa);
    info.appendChild(botonFav(p, 'tm-fav', true));
    const compartir = bloqueCompartir(p);
    info.appendChild(compartir);
    comp.addEventListener('click', function () {
      // En el celular: el menu de compartir del telefono. En el computador: baja a los botones (WhatsApp, Facebook, enlace)
      const mas = compartir.querySelector('.tm-red.mas');
      if (mas && navigator.share && window.matchMedia && matchMedia('(pointer: coarse)').matches) { mas.click(); return; }
      const quieto = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      compartir.scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'center' });
      const primero = compartir.querySelector('.tm-red');
      if (primero) primero.focus({ preventScroll: true });
    });

    cuerpo.appendChild(arriba);
    cuerpo.appendChild(izq);
    cuerpo.appendChild(info);
    if (opBloque) cuerpo.appendChild(opBloque);
    if (sim) cuerpo.appendChild(sim);
    modal.hidden = false;
    const cat = estado.categorias.find(function (c) { return c.id === p.categoria_id; });
    document.dispatchEvent(new CustomEvent('daviercell:producto', { detail: { codigo: p.codigo, nombre: p.nombre, categoria: cat ? cat.nombre : '' } }));
    document.body.style.overflow = 'hidden';
    ponerEnlaceEnBarra(p.codigo);
    $('tm-cerrar').focus();
    cargarDescripcion(p, descLarga, descCaja, verMas);
  }

  function cerrarDetalle() {
    if (!modal) return;
    modal.hidden = true;
    document.body.style.overflow = '';
    ponerEnlaceEnBarra(null);
    if (ultimoFoco && ultimoFoco.focus) ultimoFoco.focus();
  }

  function irAlPanel() {
    const panel = document.querySelector('.t-principal');
    if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Letrero del buscador: mientras el campo esta vacio, van pasando frases cortas que entran por la
  // derecha, se quedan un momento y salen por la izquierda ("¿Qué buscas hoy?", "Busca: Parlantes"...).
  // Si una frase no cabe (celular), se desliza hasta mostrar el final antes de salir.
  // Es decorativo (aria-hidden): el campo conserva su aria-label. Se esconde al escribir.
  // Si el sistema tiene las animaciones apagadas (Windows: "Efectos de animacion"), las frases
  // igual cambian, pero con un desvanecido quieto: nada se desliza.
  const LETRERO_PREGUNTAS = ['¿Qué buscas hoy?', '¿Qué categoría buscas?', 'Escribe el producto o la marca'];
  // Mientras cargan los productos (despues salen todas las categorias reales)
  const LETRERO_BASE = [{ texto: LETRERO_PREGUNTAS[0], clase: 'q' }, { pre: 'Busca: ', texto: 'Parlantes' },
    { pre: 'Busca: ', texto: 'Audífonos Bluetooth' }, { pre: 'Busca: ', texto: 'Cargadores' }, { pre: 'Busca: ', texto: 'Smartwatch' }]
    .map(function (f, i) { f.clave = 'base-' + i; return f; });
  const letrero = { listo: false, poner: function () {} };
  function armarLetrero(input) {
    const form = input.form;
    if (!form) return;
    const sinMovimiento = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    const guia = document.createElement('span');
    guia.className = 'ml-guia';
    guia.setAttribute('aria-hidden', 'true');
    const msg = document.createElement('span');
    msg.className = 'ml-guia-msg';
    guia.appendChild(msg);
    input.insertAdjacentElement('afterend', guia);
    const guiaTexto = input.getAttribute('placeholder') || '';
    input.setAttribute('placeholder', '');
    form.classList.add('ml-letrero');
    if (typeof msg.animate !== 'function') { msg.textContent = guiaTexto; return; }

    // Sin repetir: cada vuelta muestra todas las frases una sola vez, en orden. Se lleva la cuenta
    // de lo ya mostrado en la vuelta; si la lista cambia a mitad (algo cambio en el admin), se sigue
    // desde la ultima frase mostrada y se saltan las que ya salieron. Al terminar, vuelta nueva.
    let frases = [];
    let actual = '';
    let pos = 0;                 // siguiente posicion a revisar
    let ultima = '';             // clave de la ultima frase mostrada
    let vistas = new Set();      // claves ya mostradas en esta vuelta
    letrero.poner = function (lista) {
      const clave = JSON.stringify(lista);
      if (!lista.length || clave === actual) return;     // sin cambios: sigue donde iba
      actual = clave;
      frases = lista;
      const k = frases.findIndex(function (f) { return f.clave === ultima; });
      pos = k >= 0 ? k + 1 : 0;
    };
    function siguiente() {
      for (let paso = 0; paso < frases.length; paso++) {
        if (pos >= frases.length) { pos = 0; vistas = new Set(); }
        const f = frases[pos++];
        // la pregunta nunca va dos veces seguidas ni repite la del final de la vuelta anterior
        if (vistas.has(f.clave) || f.clave === ultima) continue;
        vistas.add(f.clave);
        ultima = f.clave;
        return f;
      }
      vistas = new Set();        // todo se mostro: vuelta nueva
      pos = 0;
      const f = frases[pos++];
      ultima = f.clave;
      vistas.add(f.clave);
      return f;
    }
    letrero.poner(LETRERO_BASE);
    letrero.listo = true;

    const esperar = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    const mover = function (de, a, ms, curva) {
      return msg.animate([de, a], { duration: ms, easing: curva, fill: 'forwards' }).finished;
    };
    (async function ciclo() {
      for (;;) {
        // quieto mientras escriben, la pestana esta oculta o la tienda no se ve
        if (form.classList.contains('ml-lleno') || document.hidden || !guia.clientWidth) { await esperar(400); continue; }
        const f = siguiente();
        msg.getAnimations().forEach(function (an) { an.cancel(); });
        msg.textContent = '';
        if (f.pre) msg.appendChild(document.createTextNode(f.pre));
        const b = document.createElement('b');
        b.textContent = f.texto;
        if (f.clase) b.className = f.clase;
        msg.appendChild(b);
        if (f.post) msg.appendChild(document.createTextNode(f.post));
        const quieto = sinMovimiento.matches;
        guia.classList.toggle('quieto', quieto);
        if (quieto) {
          try {
            await mover({ opacity: 0 }, { opacity: 1 }, 300, 'ease-out');
            await esperar(2000);
            await mover({ opacity: 1 }, { opacity: 0 }, 250, 'ease-in');
          } catch (e) { /* cancelada */ }
          continue;
        }
        const sobra = Math.max(0, Math.ceil(msg.scrollWidth - (guia.clientWidth - 32)));
        try {
          await mover({ transform: 'translateX(60px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }, 320, 'cubic-bezier(.2,.8,.2,1)');
          await esperar(sobra > 2 ? 500 : 1500);
          if (sobra > 2) {
            await mover({ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(' + (-sobra) + 'px)', opacity: 1 }, Math.max(600, sobra * 14), 'linear');
            await esperar(600);
          }
          await mover({ transform: 'translateX(' + (-sobra) + 'px)', opacity: 1 }, { transform: 'translateX(' + (-sobra - 60) + 'px)', opacity: 0 }, 260, 'ease-in');
        } catch (e) { /* animacion cancelada: sigue con la siguiente */ }
      }
    })();
  }

  // Frases del letrero: TODAS las categorias y subcategorias activas, en el orden del admin.
  // Cada grupo empieza con una pregunta, luego la categoria principal y sus subcategorias.
  // - Si en el admin la categoria tiene "Frase en el buscador", sale esa frase tal cual.
  // - Si no, se arma una: "Explora Audio", "Busca: Parlantes", "¿Buscas radios?", "Encuentra..."
  // - Si no tiene productos todavia: "Muy pronto: Celulares" (asi nunca promete lo que no hay).
  // - Si en el admin se quito "Mostrar en el buscador", no sale.
  const PLANTILLAS = [
    function (N) { return { pre: 'Busca: ', texto: N }; },
    function (N, n) { return { pre: '¿Buscas ', texto: n, post: '?' }; },
    function (N, n) { return { pre: 'Encuentra ', texto: n, post: ' aquí' }; },
    function (N, n) { return { pre: 'Tenemos ', texto: n }; }
  ];
  // "Parlantes" -> "parlantes", pero "TV y antenas" o "iPhone" quedan igual
  function enMinuscula(t) { return /^[A-ZÁÉÍÓÚÑ][a-záéíóúñü]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t; }
  function frasesLetrero(categorias, productos) {
    const n = {};
    productos.forEach(function (p) { n[p.categoria_id] = (n[p.categoria_id] || 0) + 1; });
    const porOrden = function (a, b) { return a.orden - b.orden; };
    const sale = function (c) { return c.en_buscador !== false; };
    const propia = function (c) { return String(c.frase_buscador || '').trim(); };
    const lista = [];
    const usados = new Set();
    let k = 0;
    let q = 0;
    categorias.filter(function (c) { return c.padre_id === null; }).sort(porOrden).forEach(function (p) {
      const subs = categorias.filter(function (c) { return c.padre_id === p.id; }).sort(porOrden);
      const total = (n[p.id] || 0) + subs.reduce(function (s, h) { return s + (n[h.id] || 0); }, 0);
      const grupo = [];
      // Cada categoria sale UNA vez por vuelta. Si dos dirian lo mismo (mismo texto, sin
      // importar mayusculas ni tildes), sale solo la primera.
      const agregar = function (c, f) {
        const txt = norm((f.pre || '') + f.texto + (f.post || '')).trim();
        if (usados.has(txt)) return;
        usados.add(txt);
        f.clave = 'c' + c.id;
        grupo.push(f);
      };
      if (sale(p)) {
        if (propia(p)) agregar(p, { texto: propia(p), clase: 'propia' });
        else agregar(p, total ? { pre: 'Explora ', texto: p.nombre } : { pre: 'Muy pronto: ', texto: p.nombre });
      }
      subs.forEach(function (h) {
        if (!sale(h)) return;
        if (propia(h)) agregar(h, { texto: propia(h), clase: 'propia' });
        else if (n[h.id]) agregar(h, PLANTILLAS[k++ % PLANTILLAS.length](h.nombre, enMinuscula(h.nombre)));
        else agregar(h, { pre: 'Muy pronto: ', texto: h.nombre });
      });
      if (grupo.length) {
        lista.push({ texto: LETRERO_PREGUNTAS[q % LETRERO_PREGUNTAS.length], clase: 'q', clave: 'q' + p.id });
        q++;
        Array.prototype.push.apply(lista, grupo);
      }
    });
    return lista;
  }
  function actualizarLetrero() {
    if (letrero.listo) letrero.poner(frasesLetrero(estado.categorias, estado.productos));
  }

  // ---------- Vitrina del banner: los productos van pasando uno por uno ----------
  // Cada 3 s entra un producto por la derecha y sale el de la izquierda.
  // Ahorro de datos SIN perder variedad (pedido de Davier, 2026-12-05):
  //  - La vitrina da vueltas con una "ronda" de 24 productos con foto: primero los destacados y el
  //    resto al azar. En cada visita la ronda es distinta.
  //  - Al terminar cada vuelta se cambian 8 de los 24 por productos que aun no salieron (los destacados
  //    se quedan), pero SOLO si el cliente esta activo (toco, movio el mouse o bajo por la pagina en los
  //    ultimos 2 min). Si dejo la pestana abierta y se fue, repite las fotos que ya tiene: no gasta nada.
  //  - Tope: 72 productos distintos por visita (~2 MB de fotos como maximo). Antes recorria los 268 y una
  //    tienda abierta un rato bajaba hasta ~8 MB de fotos de Supabase. El catalogo completo sigue abajo.
  // Se detiene con el mouse o el foco encima, cuando el banner no se ve y con la pestana oculta
  // (asi no gasta datos). Con las animaciones apagadas en el sistema, cambia una foto a la vez
  // con un desvanecido. Tocar una foto abre ese producto.
  const vitrina = { cargar: function () {} };
  function armarVitrina() {
    const caja = document.querySelector('.tb-vitrina');
    const pista = caja && caja.querySelector('.tb-pista');
    if (!pista || typeof pista.animate !== 'function') return;
    const sinMovimiento = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    const POR_RONDA = 24;          // productos en la ronda
    const CAMBIO = 8;              // cuantos se cambian al terminar cada vuelta (si el cliente esta activo)
    const TOPE_VISITA = 72;        // maximo de productos distintos por visita
    const ACTIVO_MS = 2 * 60 * 1000;
    let cola = [];
    let vistos = new Set();        // los que ya pasaron en esta vuelta
    let ronda = null;              // codigos de la ronda actual (arranca con las 4 fotos del banner)
    const usados = new Set();      // todos los que han estado en la ronda en esta visita
    let ultimaActividad = Date.now();
    ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(function (t) {
      document.addEventListener(t, function () { ultimaActividad = Date.now(); }, { passive: true, capture: true });
    });
    let pausa = false;
    let enPantalla = true;
    let moviendo = false;
    let turnoFade = 0;

    pista.addEventListener('click', function (e) {
      const b = e.target.closest('.tb-prod');
      if (!b) return;
      const p = estado.productos.find(function (x) { return x.codigo === b.dataset.codigo; });
      if (p) abrirDetalle(p);
    });
    caja.addEventListener('mouseenter', function () { pausa = true; });
    caja.addEventListener('mouseleave', function () { pausa = false; });
    caja.addEventListener('focusin', function () { pausa = true; });
    caja.addEventListener('focusout', function () { pausa = false; });
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { enPantalla = e[0].isIntersecting; }).observe(caja);

    function enVitrina() { return [].map.call(pista.querySelectorAll('.tb-prod'), function (b) { return b.dataset.codigo; }); }
    function revolver(a) {
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
      return a;
    }
    vitrina.cargar = function () {
      // las 4 fotos del arranque tambien muestran su precio
      [].forEach.call(pista.querySelectorAll('.tb-prod'), function (b) {
        if (b.querySelector('.tb-precio')) return;
        const p = estado.productos.find(function (x) { return x.codigo === b.dataset.codigo; });
        if (p) b.appendChild(el('span', 'tb-precio', peso.format(precioFinal(p))));
      });
      if (!ronda) { ronda = enVitrina(); ronda.forEach(function (c) { usados.add(c); }); }
      // Se quitan los que ya no sirven (si en /admin cambio algo) y se completa hasta 24
      const porCodigo = mapaCodigos();
      ronda = ronda.filter(function (c) { return sirve(porCodigo[c]); });
      completar();
      armarCola(false);
    };
    function sirve(p) { return !!(p && p.disponible !== false && p.imagenes && p.imagenes[0]); }
    function mapaCodigos() {
      const m = {};
      estado.productos.forEach(function (p) { m[p.codigo] = p; });
      return m;
    }
    // Completa la ronda con productos que aun no salieron en esta visita (primero los destacados)
    function completar() {
      const faltan = POR_RONDA - ronda.length;
      if (faltan <= 0) return;
      const enRonda = new Set(ronda);
      let libres = estado.productos.filter(function (p) { return sirve(p) && !enRonda.has(p.codigo) && !usados.has(p.codigo); });
      // (si ya salieron todos, se repiten de los que el telefono ya bajo)
      if (!libres.length) libres = estado.productos.filter(function (p) { return sirve(p) && !enRonda.has(p.codigo); });
      revolver(libres.filter(function (p) { return p.destacado; })).concat(revolver(libres.filter(function (p) { return !p.destacado; })))
        .slice(0, faltan).forEach(function (p) { ronda.push(p.codigo); usados.add(p.codigo); });
    }
    // Al terminar una vuelta: cambia 8 (no destacados) por nuevos, si el cliente esta activo y queda cupo
    function renovar() {
      const cupo = TOPE_VISITA - usados.size;
      if (!ronda || cupo <= 0 || Date.now() - ultimaActividad > ACTIVO_MS) return;
      const porCodigo = mapaCodigos();
      const enPista = new Set(enVitrina());
      const salen = revolver(ronda.filter(function (c) { return !enPista.has(c) && !(porCodigo[c] && porCodigo[c].destacado); }))
        .slice(0, Math.min(CAMBIO, cupo));
      ronda = ronda.filter(function (c) { return salen.indexOf(c) === -1; });
      completar();
    }
    // La cola de la vuelta: los de la ronda que no estan en pantalla ni salieron ya en esta vuelta
    function armarCola(mezclar) {
      const porCodigo = mapaCodigos();
      const fuera = new Set(enVitrina());
      vistos.forEach(function (c) { fuera.add(c); });
      const lista = (ronda || []).filter(function (c) { return !fuera.has(c); })
        .map(function (c) { return porCodigo[c]; }).filter(sirve);
      cola = mezclar ? revolver(lista) : lista;
    }
    function siguiente() {
      if (!cola.length) {                       // vuelta completa: se renueva una parte y empieza otra
        vistos = new Set();
        renovar();
        armarCola(true);
      }
      const p = cola.shift();
      if (p) vistos.add(p.codigo);
      return p;
    }
    function tarjeta(p) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tb-prod';
      b.dataset.codigo = p.codigo;
      b.setAttribute('aria-label', 'Ver ' + p.nombre + ', ' + peso.format(precioFinal(p)));
      const img = document.createElement('img');
      img.src = p.imagenes[0];
      img.width = 440;
      img.height = 440;
      img.alt = '';
      img.decoding = 'async';
      b.appendChild(img);
      b.appendChild(el('span', 'tb-precio', peso.format(precioFinal(p))));
      li.appendChild(b);
      return li;
    }
    function precargar(url) {
      return new Promise(function (r) { const im = new Image(); im.onload = function () { r(true); }; im.onerror = function () { r(false); }; im.src = url; });
    }
    async function paso() {
      if (moviendo || pausa || !enPantalla || document.hidden || !estado.cargado || !caja.clientWidth) return;
      moviendo = true;
      try {
        const p = siguiente();
        if (!p || !(await precargar(p.imagenes[0]))) return;
        const nuevo = tarjeta(p);
        if (sinMovimiento.matches) {
          const visibles = [].filter.call(pista.children, function (li) { return li.offsetLeft < caja.clientWidth; });
          const viejo = visibles[turnoFade++ % visibles.length];
          await viejo.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).finished;
          pista.replaceChild(nuevo, viejo);
          nuevo.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350 });
        } else {
          pista.appendChild(nuevo);
          const primero = pista.firstElementChild;
          const dx = primero.getBoundingClientRect().width + (parseFloat(getComputedStyle(pista).columnGap) || 0);
          await pista.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(' + (-dx) + 'px)' }],
            { duration: 700, easing: 'cubic-bezier(.4,0,.2,1)' }).finished;
          pista.removeChild(primero);
        }
      } catch (e) { /* animacion cancelada: sigue en el proximo turno */ }
      finally { moviendo = false; }
    }
    setInterval(paso, 3000);
  }

  // ---------- Productos en video (se suben desde /admin > Videos) ----------
  // Fila de videos cortos en vertical, como las historias de las redes. Uno se reproduce solo y sin
  // sonido mientras la fila esta a la vista; al terminar pasa al siguiente. Tocar un video lo abre en
  // grande, con sonido y con el boton "Ver producto".
  // Para no gastar datos ni bateria: ningun video se descarga hasta que la fila se ve, se detiene con la
  // pestana oculta, y en celulares sencillos (dc-liviano), con ahorro de datos o con las animaciones
  // apagadas solo se muestran las portadas (el video se ve al tocarlo).
  // Si la tabla aun no existe en la base o no hay videos activos, la fila no aparece.
  const VIDEOS = SUPABASE_URL + '/storage/v1/object/public/videos/';
  const Q_VIDEOS = 'videos_tienda?select=id,titulo,producto_codigo,video,poster,duracion&activo=eq.true&order=orden.asc,id.desc&limit=12';
  const RE_VIDEO = /^[a-z0-9-]{8,80}[.](mp4|webm)$/;
  const RE_PORTADA = /^[a-z0-9-]{8,80}[.]webp$/;
  const videos = { cargar: function () {} };
  function armarVideos() {
    const sec = $('t-videos');
    const pista = $('tv-pista');
    if (!sec || !pista) return;
    const fila = pista.parentNode;
    const raiz = document.documentElement;
    const red = navigator.connection || {};
    const reposo = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    const pausa = $('tv-pausa');
    let lista = [];
    let actual = 0;          // el video que toca en la fila
    let vivo = null;         // el <video> que se esta reproduciendo en la fila
    let enPantalla = false;
    let detenido = false;    // el cliente toco "Pausar"
    let bloqueado = false;   // el navegador no deja reproducir solo
    let fallos = 0;
    let firmaVideos = '';
    let moviendoFila = 0;    // la fila se esta moviendo sola (no fue el cliente)
    let visor = null;
    let enVisor = -1;
    let focoAntes = null;

    function soloPortada() { return raiz.classList.contains('dc-liviano') || red.saveData === true || reposo.matches; }
    function producto(v) { return v.producto_codigo ? estado.productos.find(function (p) { return p.codigo === v.producto_codigo; }) : null; }
    function tarjeta(i) { return pista.querySelector('.tv-card[data-i="' + i + '"]'); }

    // forzar = cambiaron los productos (precios): se vuelve a pintar aunque los videos sean los mismos
    videos.cargar = async function (forzar) {
      let filas;
      try { filas = await pedir(Q_VIDEOS); } catch (e) { return; }
      filas = (Array.isArray(filas) ? filas : []).filter(function (v) {
        return v && typeof v.titulo === 'string' && RE_VIDEO.test(v.video || '') && RE_PORTADA.test(v.poster || '');
      });
      const firma = JSON.stringify(filas);
      if (firma === firmaVideos && !forzar) return;
      const mismo = firma === firmaVideos;
      firmaVideos = firma;
      if (!mismo) { parar(); lista = filas; actual = 0; fallos = 0; }
      if (mismo) { precios(); return; }
      pintar();
      sec.hidden = !lista.length;
      if (pausa) pausa.hidden = soloPortada();
      flechas();
      decidir();
    };

    function pintar() {
      pista.textContent = '';
      lista.forEach(function (v, i) {
        const li = document.createElement('li');
        const b = el('button', 'tv-card');
        b.type = 'button';
        b.dataset.i = String(i);
        const img = document.createElement('img');
        img.className = 'tv-portada';
        img.src = VIDEOS + v.poster;
        img.alt = '';
        img.width = 270;
        img.height = 480;
        img.loading = 'lazy';
        img.decoding = 'async';
        b.appendChild(img);
        const play = el('span', 'tv-play');
        play.appendChild(icono('fas fa-play'));
        b.appendChild(play);
        const info = el('span', 'tv-info');
        info.appendChild(el('span', 'tv-nombre', v.titulo));
        info.appendChild(el('span', 'tv-precio'));
        b.appendChild(info);
        b.appendChild(el('span', 'tv-barra'));
        li.appendChild(b);
        pista.appendChild(li);
      });
      precios();
    }
    // Precio y nombre para lectores de pantalla (cambian si se edita el producto)
    function precios() {
      lista.forEach(function (v, i) {
        const b = tarjeta(i);
        if (!b) return;
        const p = producto(v);
        const pr = b.querySelector('.tv-precio');
        pr.textContent = p ? peso.format(precioFinal(p)) : '';
        pr.translate = false;
        pr.hidden = !p;
        b.setAttribute('aria-label', 'Ver video: ' + v.titulo + (p ? ', ' + peso.format(precioFinal(p)) : ''));
      });
    }

    // ---- Reproduccion en la fila ----
    function decidir() {
      const puede = lista.length && enPantalla && !document.hidden && !detenido && !bloqueado && enVisor < 0 &&
        !soloPortada() && fallos < lista.length;
      if (puede) reproducir(); else if (vivo) vivo.pause();
    }
    function reproducir() {
      const b = tarjeta(actual);
      if (!b) return;
      if (vivo && vivo.parentNode === b) { const r = vivo.play(); if (r && r.catch) r.catch(function () { /* se intenta en el proximo turno */ }); return; }
      parar();
      const v = document.createElement('video');
      v.className = 'tv-video';
      v.muted = true;
      v.defaultMuted = true;
      v.setAttribute('muted', '');
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.preload = 'auto';
      v.disablePictureInPicture = true;
      v.setAttribute('aria-hidden', 'true');
      v.addEventListener('playing', function () { if (vivo === v) { b.classList.add('tv-activo'); fallos = 0; } });
      v.addEventListener('timeupdate', function () { if (vivo === v && v.duration) b.style.setProperty('--avance', String(Math.min(1, v.currentTime / v.duration))); });
      v.addEventListener('ended', function () { if (vivo === v) siguiente(); });
      v.addEventListener('error', function () { if (vivo === v) { fallos++; siguiente(); } });
      v.src = VIDEOS + lista[actual].video;
      b.insertBefore(v, b.querySelector('.tv-play'));
      vivo = v;
      const r = v.play();
      if (r && r.catch) r.catch(function (e) {
        // El navegador no deja reproducir solo (ahorro de bateria, por ejemplo): quedan las portadas
        if (vivo === v && e && e.name === 'NotAllowedError') { bloqueado = true; parar(); if (pausa) pausa.hidden = true; }
      });
    }
    function parar() {
      if (!vivo) return;
      const v = vivo;
      vivo = null;
      const b = v.parentNode;
      v.pause();
      v.removeAttribute('src');
      try { v.load(); } catch (e) { /* nada */ }
      if (b) { b.removeChild(v); b.classList.remove('tv-activo'); b.style.removeProperty('--avance'); }
    }
    function siguiente() {
      if (!lista.length) return;
      parar();
      actual = (actual + 1) % lista.length;
      mostrarTarjeta(actual);
      decidir();
    }
    // Lleva la tarjeta que toca a la vista dentro de la fila (sin mover la pagina)
    function mostrarTarjeta(i) {
      const b = tarjeta(i);
      if (!b) return;
      const li = b.parentNode;
      if (li.offsetLeft >= fila.scrollLeft && li.offsetLeft + li.offsetWidth <= fila.scrollLeft + fila.clientWidth) return;
      moviendoFila = Date.now();
      fila.scrollTo({ left: Math.max(0, li.offsetLeft - 4), behavior: reposo.matches ? 'auto' : 'smooth' });
    }

    // El cliente desliza la fila: se reproduce el primer video que quede a la vista
    let tFila = null;
    fila.addEventListener('scroll', function () {
      flechas();
      if (Date.now() - moviendoFila < 900) return;
      clearTimeout(tFila);
      tFila = setTimeout(function () {
        const b = tarjeta(actual);
        const li = b && b.parentNode;
        if (li && li.offsetLeft + li.offsetWidth / 2 >= fila.scrollLeft && li.offsetLeft + li.offsetWidth / 2 <= fila.scrollLeft + fila.clientWidth) return;
        const lis = [].slice.call(pista.children);
        const primero = lis.findIndex(function (x) { return x.offsetLeft + 4 >= fila.scrollLeft; });
        if (primero === -1) return;
        parar();
        actual = primero;
        decidir();
      }, 250);
    }, { passive: true });

    // Flechas (computador): mueven la fila un tramo
    function flechas() {
      const ant = $('tv-ant'), sig = $('tv-sig');
      if (!ant || !sig) return;
      const sobra = fila.scrollWidth - fila.clientWidth > 4;
      ant.hidden = sig.hidden = !sobra;
      ant.disabled = fila.scrollLeft <= 4;
      sig.disabled = fila.scrollLeft >= fila.scrollWidth - fila.clientWidth - 4;
    }
    function mover(dir) { fila.scrollBy({ left: dir * Math.max(160, fila.clientWidth * 0.8), behavior: reposo.matches ? 'auto' : 'smooth' }); }
    if ($('tv-ant')) $('tv-ant').addEventListener('click', function () { mover(-1); });
    if ($('tv-sig')) $('tv-sig').addEventListener('click', function () { mover(1); });
    window.addEventListener('resize', flechas, { passive: true });

    // Pausar / reanudar
    if (pausa) pausa.addEventListener('click', function () {
      detenido = !detenido;
      pausa.setAttribute('aria-pressed', String(detenido));
      pausa.setAttribute('aria-label', detenido ? 'Reproducir los videos' : 'Pausar los videos');
      pausa.textContent = '';
      pausa.appendChild(icono(detenido ? 'fas fa-play' : 'fas fa-pause'));
      decidir();
    });

    pista.addEventListener('click', function (e) {
      const b = e.target.closest('.tv-card');
      if (b) abrirVisor(Number(b.dataset.i));
    });
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (e) { enPantalla = e[0].isIntersecting; decidir(); }, { threshold: 0.5 }).observe(sec);
    } else enPantalla = true;
    document.addEventListener('visibilitychange', decidir);
    if (reposo.addEventListener) reposo.addEventListener('change', function () { if (pausa) pausa.hidden = soloPortada(); decidir(); });

    // ---- Visor: el video en grande, con sonido ----
    function crearVisor() {
      visor = el('div', 't-modal tv-visor');
      visor.id = 'tv-visor';
      visor.hidden = true;
      const fondo = el('div', 't-modal-fondo');
      const caja = el('div', 'tv-caja');
      caja.setAttribute('role', 'dialog');
      caja.setAttribute('aria-modal', 'true');
      caja.setAttribute('aria-labelledby', 'tv-v-titulo');
      const x = el('button', 'tv-x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', 'Cerrar el video');
      const marco = el('div', 'tv-marco');
      const v = document.createElement('video');
      v.className = 'tv-v-video';
      v.controls = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.preload = 'auto';
      v.disablePictureInPicture = true;
      v.setAttribute('controlslist', 'nodownload noplaybackrate');
      marco.appendChild(v);
      const info = el('div', 'tv-v-info');
      info.appendChild(el('p', 'tv-v-cont'));
      const h = el('h3', 'tv-v-titulo');
      h.id = 'tv-v-titulo';
      info.appendChild(h);
      info.appendChild(el('p', 'tv-v-precio'));
      const ver = el('button', 'tv-v-ver');
      ver.type = 'button';
      ver.appendChild(icono('fas fa-bag-shopping'));
      ver.appendChild(document.createTextNode(' Ver producto'));
      info.appendChild(ver);
      const nav = el('div', 'tv-v-nav');
      const ant = el('button', 'tv-v-ant');
      ant.type = 'button';
      ant.appendChild(icono('fas fa-chevron-left'));
      ant.appendChild(document.createTextNode(' Anterior'));
      const sig = el('button', 'tv-v-sig');
      sig.type = 'button';
      sig.appendChild(document.createTextNode('Siguiente '));
      sig.appendChild(icono('fas fa-chevron-right'));
      nav.appendChild(ant);
      nav.appendChild(sig);
      info.appendChild(nav);
      caja.appendChild(marco);
      caja.appendChild(info);
      visor.appendChild(fondo);
      visor.appendChild(caja);
      visor.appendChild(x);
      fondo.addEventListener('click', cerrarVisor);
      x.addEventListener('click', cerrarVisor);
      ant.addEventListener('click', function () { verEnVisor(enVisor - 1); });
      sig.addEventListener('click', function () { verEnVisor(enVisor + 1); });
      v.addEventListener('ended', function () { if (lista.length > 1) verEnVisor(enVisor + 1); });
      ver.addEventListener('click', function () {
        const p = producto(lista[enVisor]);
        if (!p) return;
        document.dispatchEvent(new CustomEvent('daviercell:video', { detail: { accion: 'producto', titulo: lista[enVisor].titulo, codigo: p.codigo } }));
        cerrarVisor();
        abrirDetalle(p);
      });
      // Celular: deslizar a los lados cambia de video
      let x0 = null, y0 = 0;
      marco.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
      marco.addEventListener('touchend', function (e) {
        if (x0 === null) return;
        const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
        x0 = null;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && lista.length > 1) verEnVisor(enVisor + (dx < 0 ? 1 : -1));
      }, { passive: true });
      document.addEventListener('keydown', function (e) {
        if (!visor || visor.hidden) return;
        if (e.key === 'Escape') cerrarVisor();
        else if (e.target.tagName !== 'VIDEO' && lista.length > 1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) verEnVisor(enVisor + (e.key === 'ArrowRight' ? 1 : -1));
      });
      document.body.appendChild(visor);
    }
    function abrirVisor(i) {
      if (!lista[i]) return;
      if (!visor) crearVisor();
      focoAntes = tarjeta(i) || document.activeElement;
      parar();
      actual = i;
      verEnVisor(i);
      visor.hidden = false;
      document.body.style.overflow = 'hidden';
      visor.querySelector('.tv-x').focus();
    }
    function verEnVisor(i) {
      const n = lista.length;
      i = ((i % n) + n) % n;
      enVisor = i;
      const d = lista[i];
      const p = producto(d);
      const v = visor.querySelector('video');
      v.poster = VIDEOS + d.poster;
      v.src = VIDEOS + d.video;
      v.muted = false;
      const r = v.play();
      if (r && r.catch) r.catch(function () { /* sin permiso para sonar solo: el cliente toca reproducir */ });
      visor.querySelector('.tv-v-cont').textContent = n > 1 ? 'Video ' + (i + 1) + ' de ' + n : '';
      visor.querySelector('.tv-v-titulo').textContent = d.titulo;
      const pr = visor.querySelector('.tv-v-precio');
      pr.textContent = p ? peso.format(precioFinal(p)) + (p.disponible ? '' : ' · Agotado') : '';
      pr.translate = false;
      pr.hidden = !p;
      visor.querySelector('.tv-v-ver').hidden = !p;
      visor.querySelector('.tv-v-nav').hidden = n < 2;
      document.dispatchEvent(new CustomEvent('daviercell:video', { detail: { accion: 'ver', titulo: d.titulo, codigo: p ? p.codigo : '' } }));
    }
    function cerrarVisor() {
      if (!visor || visor.hidden) return;
      const v = visor.querySelector('video');
      v.pause();
      v.removeAttribute('src');
      try { v.load(); } catch (e) { /* nada */ }
      visor.hidden = true;
      document.body.style.overflow = '';
      // al cerrar, la fila sigue con el video que vino despues del que se estaba viendo
      if (enVisor >= 0) actual = (enVisor + 1) % lista.length;
      enVisor = -1;
      if (focoAntes && focoAntes.focus) focoAntes.focus({ preventScroll: true });
      mostrarTarjeta(actual);
      decidir();
    }
  }

  // ---------- Buscar con foto (franja encima de los productos) ----------
  // El cliente elige o toma una foto; huella.js (que se carga SOLO en ese momento) la convierte en una
  // huella en su telefono y se compara con las huellas de los productos (las calcula el admin). La foto
  // nunca sale del telefono.
  // Cuidar los datos de Supabase (SQL 13): las huellas estan en una tabla cerrada y solo llegan por la
  // funcion foto_huellas(), que tiene un tope diario. La lista (~100 KB) se guarda en el telefono con su
  // version: si no cambio, no se vuelve a descargar ni cuenta. Si el dia llego al tope, la franja queda
  // "en pausa" y manda al cliente al buscador escrito y a WhatsApp (el resto de la tienda sigue igual).
  const UMBRAL_IGUAL = 0.80;     // desde aqui se dice "parece ser el mismo producto" (probado: el mismo suele dar 0.80-0.95)
  const UMBRAL_MINIMO = 0.25;    // por debajo no se parece a nada de la tienda
  const MAX_FOTO = 12;
  const HUELLAS_VIGENCIA = 10 * 60 * 1000;
  const CAJA_FOTO = 'dc-foto-v1';                                 // la misma caja de huella.js (sw.js no la borra)
  const COPIA_HUELLAS = 'https://daviercell.local/huellas-tienda';
  const fotoBusq = {
    modulo: null, huellas: null, cuando: 0, turno: 0, previa: null, mostrando: false, pausada: false,
    puede: function () { return typeof WebAssembly === 'object' && typeof createImageBitmap === 'function' && !!(window.crypto && crypto.subtle) && 'caches' in window; },
    // Al abrir la tienda: ¿se muestra la franja? ¿esta en pausa hoy? (respuesta de pocas letras)
    revisar: async function () {
      const caja = $('t-foto');
      if (!caja || !fotoBusq.puede()) return;
      try {
        const r = await llamar('foto_estado');
        if (!r || !r.activa || !r.hay) { caja.hidden = true; return; }
        // En pausa, pero este telefono ya tiene la lista guardada: puede seguir buscando sin gastar nada
        fotoBusq.ponerPausa(!!r.pausada && !(await fotoBusq.leerCopia()));
        caja.hidden = false;
      } catch (e) { caja.hidden = true; }
    },
    leerCopia: async function () {
      try {
        const r = await (await caches.open(CAJA_FOTO)).match(COPIA_HUELLAS);
        const d = r ? await r.json() : null;
        return d && typeof d.version === 'string' && Array.isArray(d.huellas) ? d : null;
      } catch (e) { return null; }
    },
    guardarCopia: async function (d) {
      try { await (await caches.open(CAJA_FOTO)).put(COPIA_HUELLAS, new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json' } })); } catch (e) { /* sin espacio: se pide la proxima vez */ }
    },
    // Devuelve { codigo: huella }. Si no se puede (pausa, apagada, sin huellas) lanza un error con .pausa
    traerHuellas: async function (H) {
      if (fotoBusq.huellas && Date.now() - fotoBusq.cuando < HUELLAS_VIGENCIA) return fotoBusq.huellas;
      const copia = await fotoBusq.leerCopia();
      // Con sesion iniciada va con la cuenta del cliente: el limite por cliente (SQL 23) cuenta por cuenta
      // y no por la conexion (en una casa con el mismo Wi-Fi cada quien tiene su cupo)
      const args = { p_version: copia ? copia.version : null };
      let s = null;
      try { s = window.DCCuenta && window.DCCuenta.sesion ? await window.DCCuenta.sesion() : null; } catch (e) { s = null; }
      let r;
      if (s && s.sb) {
        const x = await s.sb.rpc('foto_huellas', args);
        if (x.error) throw x.error;
        r = x.data;
      } else r = await llamar('foto_huellas', args);
      let filas;
      if (r && r.estado === 'ok' && Array.isArray(r.huellas)) {
        filas = r.huellas;
        fotoBusq.guardarCopia({ version: String(r.version || ''), huellas: filas });
      } else if (r && (r.estado === 'igual' || r.estado === 'pausada') && copia) {
        filas = copia.huellas;      // al dia, o un poco vieja pero sin gastar datos
      } else {
        const e = new Error('foto: ' + (r && r.estado));
        e.pausa = (r && r.estado) || 'error';
        throw e;
      }
      const mapa = {};
      filas.forEach(function (f) { const v = Array.isArray(f) && RE_COD.test(f[0]) ? H.decodificar(f[1]) : null; if (v) mapa[f[0]] = v; });
      fotoBusq.huellas = mapa;
      fotoBusq.cuando = Date.now();
      return mapa;
    },
    // Franja en pausa: sin boton de foto; lleva al buscador escrito y a WhatsApp
    ponerPausa: function (si) {
      fotoBusq.pausada = si;
      const caja = $('t-foto');
      caja.classList.toggle('en-pausa', si);
      $('tf-titulo').textContent = si ? 'La búsqueda por foto está en pausa por hoy' : '¿Tienes una foto del producto?';
      $('tf-sub').textContent = si
        ? 'Escribe en el buscador lo que necesitas, o envíanos la foto por WhatsApp y te decimos si lo tenemos.'
        : 'Súbela y te mostramos el mismo producto o los más parecidos. Tu foto se analiza en tu teléfono y no se envía a ningún lado.';
      $('tf-accion').hidden = si;
      $('tf-pausa').hidden = !si;
    },
    alBuscador: function () {
      const b = $('t-buscar');
      if (!b) return;
      b.scrollIntoView({ block: 'center', behavior: 'smooth' });
      b.focus({ preventScroll: true });
    },
    paso: function (texto, avance) {
      $('tf-estado').hidden = false;
      $('tf-paso').textContent = texto;
      const barra = $('tf-barra');
      barra.hidden = avance === undefined;
      if (avance !== undefined) $('tf-avance').style.width = Math.round(avance * 100) + '%';
    },
    quitar: function () {
      fotoBusq.turno++;
      fotoBusq.mostrando = false;
      estado.foto = null;
      $('tf-estado').hidden = true;
      $('tf-archivo').value = '';
      if (fotoBusq.previa) { URL.revokeObjectURL(fotoBusq.previa); fotoBusq.previa = null; }
      $('tf-previa').removeAttribute('src');
      if (estado.cargado) { estado.pagina = 1; pintarGrid(); }
    },
    buscar: async function (archivo) {
      if (!archivo) return;
      const turno = ++fotoBusq.turno;
      const vigente = function () { return turno === fotoBusq.turno; };
      if (fotoBusq.previa) { URL.revokeObjectURL(fotoBusq.previa); fotoBusq.previa = null; }
      $('tf-previa').removeAttribute('src');
      if (!/^image\//.test(archivo.type || '') && !/\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i.test(archivo.name || '')) { fotoBusq.paso('Ese archivo no es una foto. Elige una imagen.'); return; }
      if (archivo.size > 30 * 1024 * 1024) { fotoBusq.paso('La foto es muy pesada. Prueba con otra o tómale una captura.'); return; }
      fotoBusq.previa = URL.createObjectURL(archivo);
      $('tf-previa').src = fotoBusq.previa;
      try {
        fotoBusq.paso('Preparando el buscador por foto...');
        const H = fotoBusq.modulo || (fotoBusq.modulo = await import('/huella.js'));
        // Primero la lista de la tienda: si hoy esta en pausa, no se descarga el modelo (~28 MB)
        const mapa = await fotoBusq.traerHuellas(H);
        if (!vigente()) return;
        const ya = await H.yaDescargado();
        if (!vigente()) return;
        fotoBusq.paso(ya ? 'Preparando el buscador por foto...' : 'Preparando el buscador por foto (solo la primera vez, unos ' + H.DESCARGA_MB + ' MB)...', ya ? undefined : 0);
        await H.preparar(function (p) { if (vigente() && !ya) fotoBusq.paso('Preparando el buscador por foto (solo la primera vez, unos ' + H.DESCARGA_MB + ' MB)... ' + Math.round(p * 100) + '%', p); });
        if (!vigente()) return;
        fotoBusq.paso('Mirando tu foto...');
        const v = await H.huellaDe(archivo);
        if (!vigente()) return;
        const todos = estado.productos.filter(function (p) { return mapa[p.codigo]; })
          .map(function (p) { return { p: p, s: H.similitud(v, mapa[p.codigo]) }; })
          .sort(function (a, b) { return b.s - a.s; });
        const mejor = todos.length ? todos[0].s : 0;
        estado.foto = { lista: todos.filter(function (x) { return x.s >= UMBRAL_MINIMO; }).slice(0, MAX_FOTO), igual: mejor >= UMBRAL_IGUAL };
        estado.pagina = 1;
        fotoBusq.paso(estado.foto.igual ? 'Listo: lo encontramos.' : (estado.foto.lista.length ? 'Listo: estos son los más parecidos.' : 'Listo: no encontramos nada parecido.'));
        fotoBusq.mostrando = true;
        pintarGrid();
        irAlPanel();
        document.dispatchEvent(new CustomEvent('daviercell:foto', { detail: { resultado: estado.foto.igual ? 'igual' : (estado.foto.lista.length ? 'parecido' : 'ninguno') } }));
      } catch (e) {
        if (!vigente()) return;
        if (e && e.pausa) { fotoBusq.sinFoto(e.pausa); return; }
        console.error('Buscar con foto:', e);
        fotoBusq.paso(/HEIC|decode|source image|InvalidState/i.test(String(e && (e.name + e.message)))
          ? 'No pudimos abrir esa foto. Prueba con otra (JPG o PNG) o tómale una captura.'
          : 'No pudimos preparar el buscador por foto. Revisa tu conexión e intenta de nuevo.');
      }
    }
  };
  // La base no entrego la lista (tope del dia, apagada desde el panel o sin huellas): se quita la foto
  // y el cliente sigue con el buscador escrito, sin perderlo
  fotoBusq.sinFoto = function (motivo) {
    fotoBusq.quitar();
    if (motivo === 'pausada') {
      fotoBusq.ponerPausa(true);
      document.dispatchEvent(new CustomEvent('daviercell:foto', { detail: { resultado: 'pausa' } }));
    } else if (motivo === 'apagada' || motivo === 'vacia') {
      $('t-foto').hidden = true;
    } else {
      fotoBusq.paso('No pudimos preparar el buscador por foto. Revisa tu conexión e intenta de nuevo.');
      return;
    }
    fotoBusq.alBuscador();
  };
  function armarFoto() {
    const input = $('tf-archivo');
    if (!input) return;
    $('tf-escribir').addEventListener('click', fotoBusq.alBuscador);
    input.addEventListener('change', function () {
      const f = input.files && input.files[0];
      input.value = '';           // asi se puede volver a elegir la misma foto
      fotoBusq.buscar(f);
    });
    $('tf-quitar').addEventListener('click', fotoBusq.quitar);
  }

  function enlazar() {
    const buscar = $('t-buscar');
    if (!buscar) return;
    armarLetrero(buscar);
    armarVitrina();
    armarVideos();
    armarFoto();
    let t = null;
    let tReg = null;
    let registrada = '';
    function aplicar() {
      estado.texto = buscar.value;
      estado.pagina = 1; estado.foto = null;
      if (estado.cargado) { pintarPrecios(); pintarGrid(); }
      clearTimeout(tReg);
      tReg = setTimeout(registrar, 2000);
    }
    // Para la analitica (solo si el visitante acepto): que se busco y si se encontro. Asi se ve que piden
    // los clientes que la tienda no tiene. Se registra cuando deja de escribir, no letra por letra.
    function registrar() {
      clearTimeout(tReg);
      const texto = estado.texto.trim();
      const b = ultimaBusqueda;
      if (!texto || texto === registrada || !b || b.tipo === 'todo' || !estado.cargado) return;
      registrada = texto;
      document.dispatchEvent(new CustomEvent('daviercell:busqueda', { detail: { termino: texto, tipo: b.tipo, resultados: b.lista.length } }));
    }
    // La X aparece cuando hay algo escrito; al tocarla borra y deja el cursor listo para escribir otra vez
    const borrar = $('t-borrar');
    function lleno() {
      const hay = buscar.value !== '';
      if (buscar.form) buscar.form.classList.toggle('ml-lleno', hay);
      if (borrar) borrar.hidden = !hay;
    }
    buscar.addEventListener('input', function () {
      lleno();
      clearTimeout(t);
      t = setTimeout(aplicar, 200);
    });
    window.addEventListener('pageshow', lleno);
    lleno();
    if (borrar) borrar.addEventListener('click', function () {
      buscar.value = '';
      lleno();
      clearTimeout(t);
      aplicar();
      buscar.focus();
    });
    // Enter o la lupa: busca de una vez y baja a los resultados (sin recargar la pagina)
    const form = $('t-buscar-form');
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); clearTimeout(t); aplicar(); registrar(); irAlPanel(); });
    const botonFavs = $('t-favs');
    if (botonFavs) botonFavs.addEventListener('click', verFavoritos);
    pintarBotonFavs();
    // Si recargo la pagina con un recordatorio en camino, se retoma donde iba
    programarAvisoFav(false);
    $('t-orden').addEventListener('change', function (e) { estado.orden = e.target.value; estado.pagina = 1; if (estado.cargado) pintarGrid(); });
    $('t-ant').addEventListener('click', function () { estado.pagina--; pintarGrid(); irAlPanel(); });
    $('t-sig').addEventListener('click', function () { estado.pagina++; pintarGrid(); irAlPanel(); });
  }

  // ---------- Aviso de bienvenida: como se compra (todo por WhatsApp) ----------
  // Sale una vez al entrar a la tienda, abajo y sin tapar la pagina (no es una ventana que bloquea).
  // Al cerrarlo ("Entendido" o la X) no vuelve a salir en 30 dias en ese navegador (localStorage
  // 'dc-aviso-compra', solo guarda la fecha). Si no lo cierra, vuelve a salir en la proxima visita.
  // Espera a que el cliente responda el aviso de privacidad, para no encimarse.
  const AVISO_COMPRA = 'dc-aviso-compra';
  const AVISO_DIAS = 30;
  let avisoCompra = null;
  let avisoTimer = null;
  function avisoCerradoHace() {
    try { return Date.now() - Number(localStorage.getItem(AVISO_COMPRA) || 0); } catch (e) { return Infinity; }
  }
  function cerrarAvisoCompra(recordar) {
    clearTimeout(avisoTimer);
    if (!avisoCompra) return;
    if (recordar) { try { localStorage.setItem(AVISO_COMPRA, String(Date.now())); } catch (e) { /* modo privado */ } }
    const a = avisoCompra;
    avisoCompra = null;
    a.classList.remove('visible');
    document.removeEventListener('keydown', escAviso);
    setTimeout(function () { a.remove(); }, 300);
  }
  function escAviso(e) { if (e.key === 'Escape') cerrarAvisoCompra(true); }
  // Mientras este aviso espera su turno, <html data-compra-aviso> le dice a pwa.js que la tarjeta del icono va despues.
  function marcaCompra(v) { if (v) document.documentElement.dataset.compraAviso = 'espera'; else delete document.documentElement.dataset.compraAviso; }
  function esperarAvisoCompra() { marcaCompra(true); avisoTimer = setTimeout(mostrarAvisoCompra, 1500); }
  function mostrarAvisoCompra() {
    marcaCompra(false);
    if (avisoCompra || avisoCerradoHace() < AVISO_DIAS * 864e5) return;
    const tienda = $('tienda');
    if (!tienda || tienda.classList.contains('oculto')) return;
    // primero que conteste el aviso de privacidad (si esta en pantalla)
    const consent = document.querySelector('.dc-consent');
    if (consent && !consent.hidden && getComputedStyle(consent).display !== 'none') { esperarAvisoCompra(); return; }
    // y que primero salga (o se descarte) la tarjeta de ofertas; tampoco encima de la del icono nuevo (iPhone)
    const icono = document.querySelector('.ap-icono');
    if (ofertasPendiente() || (icono && !icono.hidden)) { esperarAvisoCompra(); return; }

    const a = el('aside', 'dc-compra');
    a.setAttribute('role', 'dialog');
    a.setAttribute('aria-modal', 'false');
    a.setAttribute('aria-labelledby', 'dc-compra-tit');
    const x = el('button', 'dc-compra-x');
    x.type = 'button';
    x.setAttribute('aria-label', 'Cerrar aviso');
    x.innerHTML = '<i class="fas fa-xmark" aria-hidden="true"></i>';
    x.addEventListener('click', function () { cerrarAvisoCompra(true); });
    const cab = el('div', 'dc-compra-cab');
    cab.innerHTML = '<span class="dc-compra-ico"><i class="fab fa-whatsapp" aria-hidden="true"></i></span>';
    const tit = el('div', '');
    const h = el('h2', 'dc-compra-tit', 'Comprar aquí es fácil');
    h.id = 'dc-compra-tit';
    tit.appendChild(h);
    tit.appendChild(el('p', 'dc-compra-sub', 'Pedido, pago y entrega los cerramos contigo por WhatsApp. Sin registros ni pasarelas complicadas.'));
    cab.appendChild(tit);
    const pasos = el('ol', 'dc-compra-pasos');
    ['Agrega al carrito lo que te guste.',
     'Toca «Enviar pedido por WhatsApp».',
     'Te respondemos y acordamos contigo el pago y la entrega o el envío.'].forEach(function (t) {
      pasos.appendChild(el('li', '', t));
    });
    const acc = el('div', 'dc-compra-acc');
    const ok = el('button', 'dc-compra-ok', 'Entendido');
    ok.type = 'button';
    ok.addEventListener('click', function () { cerrarAvisoCompra(true); });
    const wa = el('a', 'dc-compra-wa');
    wa.href = 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent('Hola DAVIERCELL, tengo una pregunta sobre la tienda.');
    wa.target = '_blank';
    wa.rel = 'noopener';
    wa.innerHTML = '<i class="fab fa-whatsapp" aria-hidden="true"></i> Escribir por WhatsApp';
    acc.appendChild(ok);
    acc.appendChild(wa);
    a.appendChild(x);
    a.appendChild(cab);
    a.appendChild(pasos);
    a.appendChild(acc);
    document.body.appendChild(a);
    avisoCompra = a;
    document.addEventListener('keydown', escAviso);
    requestAnimationFrame(function () { requestAnimationFrame(function () { a.classList.add('visible'); }); });
  }

  // ---------- Tarjeta de bienvenida de las OFERTAS (pedido de Davier 2026-12-20) ----------
  // Al entrar a la tienda, si hay productos en oferta (vigentes y disponibles), sale abajo una tarjeta que NO
  // bloquea la pagina: cuantos son, hasta que descuento, fotos de algunos y, si alguna tiene fecha de fin,
  // cuanto le falta a la primera. Botones "Ver las ofertas" y "Ahora no".
  // Orden de los avisos al entrar: 1) privacidad (ley)  2) ESTA tarjeta  3) "Comprar aqui es facil" (clientes
  // nuevos)  4) regalo: en esa misma visita ya no sale (una sola promocion por visita); sale en la siguiente.
  // Frecuencia: 1 vez al dia por navegador, o antes si aparece una oferta nueva que el cliente no ha visto.
  // Todo sale de los productos que la tienda ya cargo: no hace ninguna consulta extra a la base.
  // Textos solo con datos reales (Ley 1480: publicidad clara): nunca "ultimas unidades" ni relojes inventados.
  const AVISO_OF = 'dc-ofertas-aviso';
  const PROMO_VISITA = 'dc-promo-visita';
  let avisoOf = null, avisoOfTimer = null, avisoOfIntentos = 0, avisoOfResuelto = false;
  function hoyTienda() {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date()); } catch (e) { return new Date().toISOString().slice(0, 10); }
  }
  function marcaOf(v) { if (v) document.documentElement.dataset.ofertasAviso = v; else delete document.documentElement.dataset.ofertasAviso; }
  function ofertasPendiente() { return !!avisoOf || (!avisoOfResuelto && !!document.documentElement.dataset.ofertasAviso); }
  function ofertasYaVistas(lista) {
    try {
      const g = JSON.parse(localStorage.getItem(AVISO_OF) || 'null');
      if (!g || g.dia !== hoyTienda() || !Array.isArray(g.ids)) return false;
      return lista.every(function (p) { return g.ids.indexOf(p.id) !== -1; });
    } catch (e) { return true; }   // sin almacenamiento: no se muestra (no sabriamos si ya salio)
  }
  function resolverOf() { avisoOfResuelto = true; clearTimeout(avisoOfTimer); if (!avisoOf) marcaOf(null); }
  function otroAvisoOf() {
    const vis = function (sel) { const n = document.querySelector(sel); return !!n && !n.hidden && getComputedStyle(n).display !== 'none'; };
    return vis('.dc-consent') || vis('.dc-compra') || vis('.ap-icono') || vis('.cp-modal') || vis('.ct-modal') ||
      !!document.querySelector('.t-modal:not([hidden]), .cx-drawer:not([hidden])');
  }
  function programarOfertas(ms) {
    clearTimeout(avisoOfTimer);
    if (avisoOf || avisoOfResuelto) return;
    marcaOf('espera');   // el regalo y "Comprar aqui es facil" esperan a que esta tarjeta decida
    avisoOfIntentos = 0;
    avisoOfTimer = setTimeout(intentarOfertas, ms);
  }
  function intentarOfertas() {
    if (avisoOf || avisoOfResuelto) return;
    const t = $('tienda');
    if (!t || t.classList.contains('oculto')) { marcaOf(null); return; }
    if (++avisoOfIntentos > 400) { resolverOf(); return; }   // nunca deja a los demas avisos esperando para siempre
    if (!estado.cargado) { avisoOfTimer = setTimeout(intentarOfertas, estado.cargando ? 500 : 2000); if (!estado.cargando && avisoOfIntentos > 30) resolverOf(); return; }
    const lista = estado.productos.filter(enOfertaVivo).sort(ordenOfertas);
    if (!lista.length || ofertasYaVistas(lista)) { resolverOf(); return; }
    if (document.querySelector('.cp-bienv')) { resolverOf(); return; }   // ya hay una promocion (regalo) en pantalla
    if (otroAvisoOf()) { avisoOfTimer = setTimeout(intentarOfertas, 1500); return; }
    mostrarAvisoOfertas(lista);
  }
  function titularOf(n) {
    const uno = n === 1;
    const frases = uno
      ? ['\u00a1Hay 1 producto en oferta!', '1 producto con precio rebajado', 'Oferta activa en la tienda']
      : ['\u00a1Hay ' + n + ' productos en oferta!', n + ' productos con precio rebajado', 'Ofertas activas: ' + n + ' productos', '\u00a1Aprovecha! ' + n + ' productos en oferta'];
    return frases[Math.abs(numeroDia()) % frases.length];   // cambia cada dia, igual para todos
  }
  function mostrarAvisoOfertas(lista) {
    const n = lista.length;
    try {
      localStorage.setItem(AVISO_OF, JSON.stringify({ dia: hoyTienda(), ids: lista.map(function (p) { return p.id; }) }));
      sessionStorage.setItem(PROMO_VISITA, 'ofertas');
    } catch (e) { /* sin almacenamiento */ }
    const pcts = lista.map(pctNum);
    const max = Math.max.apply(null, pcts), min = Math.min.apply(null, pcts);
    const a = el('aside', 't-of-aviso');
    a.setAttribute('role', 'dialog');
    a.setAttribute('aria-modal', 'false');
    a.setAttribute('aria-labelledby', 't-of-tit');
    const x = el('button', 't-of-x');
    x.type = 'button';
    x.setAttribute('aria-label', 'Cerrar aviso de ofertas');
    x.appendChild(icono('fas fa-xmark'));
    x.addEventListener('click', function () { cerrarAvisoOfertas(); });
    const cab = el('div', 't-of-cab');
    const ico = el('span', 't-of-ico', '\uD83D\uDD25');
    ico.setAttribute('aria-hidden', 'true');
    const txt = el('div', '');
    const h = el('h2', 't-of-tit', titularOf(n));
    h.id = 't-of-tit';
    txt.appendChild(h);
    txt.appendChild(el('p', 't-of-sub', (max === min ? 'Con ' + max + '% de descuento' : 'Hasta ' + max + '% de descuento') +
      ', ya aplicado en el precio. Sin c\u00f3digos ni cupones.'));
    cab.appendChild(ico);
    cab.appendChild(txt);
    const fotos = el('div', 't-of-fotos');
    lista.slice(0, 4).forEach(function (p) {
      const b = el('button', 't-of-foto');
      b.type = 'button';
      b.setAttribute('aria-label', p.nombre + ': ' + peso.format(p.precio_oferta) + ', antes ' + peso.format(p.precio));
      const img = el('img', '');
      img.alt = ''; img.width = 64; img.height = 64; img.decoding = 'async';
      img.src = urlSegura((p.imagenes || [])[0]) ? p.imagenes[0] : SIN_FOTO;
      b.appendChild(img);
      b.appendChild(el('span', 't-of-pct', '-' + pctNum(p) + '%'));
      b.addEventListener('click', function () { cerrarAvisoOfertas(); abrirDetalle(p); });
      fotos.appendChild(b);
    });
    if (n > 4) {
      const mas = el('button', 't-of-mas', '+' + (n - 4));
      mas.type = 'button';
      mas.setAttribute('aria-label', 'Ver las ' + n + ' ofertas');
      mas.addEventListener('click', function () { cerrarAvisoOfertas(); irAOfertas(true); });
      fotos.appendChild(mas);
    }
    a.appendChild(x);
    a.appendChild(cab);
    a.appendChild(fotos);
    const fin = finOferta(lista[0]);
    if (isFinite(fin) && fin > Date.now()) {
      const r = el('p', 't-of-reloj');
      r.appendChild(icono('fas fa-stopwatch'));
      r.appendChild(document.createTextNode(' ' + (n === 1 ? 'Termina en ' : 'La primera termina en ') + textoRestante(fin - Date.now())));
      a.appendChild(r);
    }
    const acc = el('div', 't-of-acc');
    const ver = el('button', 't-of-ver', n === 1 ? 'Ver la oferta' : 'Ver las ' + n + ' ofertas');
    ver.type = 'button';
    ver.addEventListener('click', function () { cerrarAvisoOfertas(); irAOfertas(true); });
    const no = el('button', 't-of-no', 'Ahora no');
    no.type = 'button';
    no.addEventListener('click', function () { cerrarAvisoOfertas(); });
    acc.appendChild(ver);
    acc.appendChild(no);
    a.appendChild(acc);
    document.body.appendChild(a);
    avisoOf = a;
    marcaOf('visible');
    document.addEventListener('keydown', escAvisoOf);
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (avisoOf === a) a.classList.add('visible'); }); });
  }
  function escAvisoOf(e) { if (e.key === 'Escape' && avisoOf && !document.querySelector('.t-modal:not([hidden])')) cerrarAvisoOfertas(); }
  function cerrarAvisoOfertas() {
    if (!avisoOf) return;
    const a = avisoOf;
    avisoOf = null;
    resolverOf();
    document.removeEventListener('keydown', escAvisoOf);
    a.classList.remove('visible');
    setTimeout(function () { a.remove(); }, 300);
  }

  // ---------- Puerta para el asistente del chat (asistente.js) ----------
  // Usa el MISMO buscador de la tienda (errores, plurales, categorias). Carga el catalogo si aun no estaba.
  async function listaLista() {
    if (!estado.cargado) {
      cargar();
      for (let i = 0; i < 60 && !estado.cargado; i++) await new Promise(function (r) { setTimeout(r, 250); });
    }
    return estado.cargado;
  }
  // Foto para una categoria o subcategoria: la de un producto suyo (disponible y destacado primero)
  function fotoDe(ids) {
    let mejor = null, pts = -1;
    estado.productos.forEach(function (p) {
      if (ids.indexOf(p.categoria_id) === -1 || !p.imagenes || !urlSegura(p.imagenes[0])) return;
      const v = (p.disponible ? 2 : 0) + (p.destacado ? 1 : 0);
      if (v > pts) { pts = v; mejor = p.imagenes[0]; }
    });
    return mejor;
  }
  window.DC_TIENDA = {
    // Pie de pagina > "Mis favoritos": deja la tienda mostrando los favoritos (no los apaga si ya estaban)
    favoritos: function () { if (!estado.favoritos) verFavoritos(); },
    // Categorias con sus subcategorias, cuantos productos tienen y una foto (lo usa la vista app: app-movil.js)
    arbol: function () {
      if (!estado.cargado) return null;
      return padres().map(function (c) {
        const n = contar(familia(c.id));
        if (!n) return null;
        const subs = hijos(c.id).map(function (h) { return { id: h.id, nombre: h.nombre, n: contar([h.id]), foto: fotoDe([h.id]) }; })
          .filter(function (h) { return h.n; });
        return { id: c.id, nombre: c.nombre, n: n, foto: fotoDe(familia(c.id)), activa: estado.cat === c.id, sub: estado.cat === c.id ? estado.sub : null, subs: subs };
      }).filter(Boolean);
    },
    elegir: function (cat, sub) { if (estado.cargado) seleccionar(cat == null ? null : cat, sub == null ? null : sub); },
    buscar: async function (texto, cuantos) {
      if (!(await listaLista())) return null;
      const antes = estado.productos.map(function (p) { return p.pts; });   // no dañar el orden que este viendo en la tienda
      const r = buscarEn(estado.productos, texto);
      const lista = r.tipo === 'todo' ? [] : r.lista.slice().sort(function (a, b) {
        return (b.disponible ? 1 : 0) - (a.disponible ? 1 : 0) || b.pts - a.pts;
      }).slice(0, cuantos || 4).map(function (p) {
        return { codigo: p.codigo, nombre: p.nombre, precio: precioFinal(p), antes: enOferta(p) ? p.precio : null, disponible: !!p.disponible, imagen: urlSegura((p.imagenes || [])[0]) ? p.imagenes[0] : SIN_FOTO };
      });
      estado.productos.forEach(function (p, i) { p.pts = antes[i]; });
      return { tipo: r.tipo, lista: lista };
    },
    abrir: async function (codigo) {
      if (typeof window.mostrarSeccion === 'function') window.mostrarSeccion('tienda');
      if (!(await listaLista())) return;
      const p = estado.productos.find(function (x) { return x.codigo === codigo; });
      if (p) abrirDetalle(p);
    }
  };

  const original = window.mostrarSeccion;
  if (typeof original === 'function') {
    window.mostrarSeccion = function (id) {
      original.apply(this, arguments);
      if (id === 'tienda' && !estado.cargado) cargar();
      // el aviso sale un momento despues de entrar a la tienda y se va si sale de ella
      clearTimeout(avisoTimer);
      if (id === 'tienda') { programarOfertas(1800); if (avisoCerradoHace() >= AVISO_DIAS * 864e5) marcaCompra(true); avisoTimer = setTimeout(mostrarAvisoCompra, 1200); }
      else { marcaCompra(false); cerrarAvisoCompra(false); cerrarAvisoOfertas(); clearTimeout(avisoOfTimer); if (!avisoOfResuelto) marcaOf(null); }
    };
  }
  // Entro directo a /tienda (sin pasar por el menu)
  if (document.getElementById('tienda') && !document.getElementById('tienda').classList.contains('oculto')) programarOfertas(1800);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', enlazar);
  else enlazar();
})();
