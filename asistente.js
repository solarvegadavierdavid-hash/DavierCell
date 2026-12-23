// =============================================
// ASISTENTE DAVIERCELL (chat de ayuda, en todas las secciones)
// - Contesta al instante con lo que sabe (tabla asistente_conocimiento, SQL 16), usando asistente-motor.js.
//   Sin inteligencia artificial de pago: costo cero. Lo que sabe se edita en /admin > Asistente.
// - Si busca un producto, usa el MISMO buscador de la tienda (tienda.js > window.DC_TIENDA).
// - Acceso a TODA la pagina: si lo guardado no alcanza, lee el texto de todas las secciones, el pie,
//   los paneles de Condiciones y las preguntas frecuentes (siempre al dia: si cambia la pagina, cambia lo que sabe)
//   y contesta con las frases que mas se parecen, con un boton para ir a esa parte de la pagina.
// - Si una respuesta trae direccion, telefono, correo o redes, agrega botones: Como llegar (Google Maps),
//   Llamar, WhatsApp, Escribir correo, Facebook, Instagram, TikTok, YouTube (sacados del pie de la pagina).
// - Si no sabe, el cliente puede dejar la pregunta (asistente_preguntar). Un asesor la responde en /admin
//   y la respuesta aparece aqui mismo (asistente_respuestas con el codigo secreto de este navegador).
// - Todo se pinta con textContent (nunca HTML de la base ni del cliente).
// - En este navegador (localStorage) se guardan: la conversacion (dc-asistente, se puede borrar desde el chat),
//   el codigo secreto (dc-asistente-token) y los numeros de preguntas esperando respuesta (dc-asistente-pend).
// - Nada se descarga hasta que el cliente abre el chat (salvo revisar respuestas pendientes, si las hay).
// - MODO PRUEBA (/admin > Asistente > "Probar el chat"): <script src="asistente.js" data-modo="prueba">.
//   El mismo chat, dentro del panel: lee el texto de la pagina (index.htm), usa lo que sabe tal como esta en el panel,
//   no guarda nada en el navegador, no envia preguntas y debajo de cada respuesta dice de donde salio
//   (con botones para corregirla o ensenarle una nueva). Lo monta admin.js con DC_ASISTENTE_PRUEBA.montar().
// =============================================
(function () {
  'use strict';
  if (window.DC_ASISTENTE || typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_KEY === 'undefined') return;
  const PRUEBA = !!(document.currentScript && document.currentScript.dataset.modo === 'prueba');
  let prueba = null;            // opciones del panel en modo prueba: { conocimiento(), ensenar(pregunta), editar(k, pregunta) }
  let docPagina = PRUEBA ? null : document;   // de donde se lee el texto de la pagina
  let ultimoOrigen = null;      // de donde salio la ultima respuesta (para la barra del modo prueba)

  const WHATSAPP = '573205972997';
  const API = SUPABASE_URL + '/rest/v1/';
  const CAB = { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY };
  const K_HIST = 'dc-asistente';          // version vieja (guardaba la conversacion para siempre): se borra
  const K_CONV = 'dc-asistente-conv';     // { u: ultima actividad, m: mensajes }
  const INACTIVO = 30 * 60e3;             // 30 min sin escribir = conversacion nueva (como un asesor que atiende a otro cliente)
  const DIAS_ASESOR = 3;                  // las respuestas de un asesor se conservan 3 dias aunque la conversacion se reinicie
  const SABER_CLARO = 0.85;               // con la IA encendida, «Lo que sabe» contesta directo solo si coincide claramente
  const CUBRE_CLARO = 0.85;               // ...y si explica casi toda la pregunta ("quien es tecnomovilshop" no la explica)
  const CUBRE_MINIMO = 0.7;               // sin IA: por debajo de esto mejor "no se" + asesor que una respuesta que no viene al caso
  const K_TOKEN = 'dc-asistente-token';
  const K_PEND = 'dc-asistente-pend';
  const MAX_HIST = 40;
  const DIAS_PEND = 92;               // las preguntas se borran solas a los 3 meses
  const CADA_ABIERTO = 20000;         // revisa respuestas cada 20 s con el chat abierto
  const CADA_CERRADO = 90000;         // y cada 90 s con la pagina abierta (solo si hay preguntas esperando)
  const Q_CONOCIMIENTO = 'asistente_conocimiento?select=id,clave,pregunta,palabras,respuesta,enlace,enlace_texto,accion,orden&activo=eq.true&order=orden.asc&limit=500';
  const RUTAS = /^\/(servicios|tienda|tecnico|condiciones|pqrs|vender|app|privacidad|calificaciones)$/;
  const ERRORES = {
    asis_autoriza: 'Marca la casilla de autorización para enviar tu pregunta.',
    asis_celular: 'Revisa el celular: debe tener 10 dígitos y empezar por 3 (o déjalo vacío).',
    asis_pregunta: 'Escribe tu pregunta.',
    asis_muchas: 'Ya tienes varias preguntas esperando respuesta. Cuando te respondamos podrás enviar más; si es urgente, escríbenos por WhatsApp.',
    asis_tope: 'En este momento estamos recibiendo muchas preguntas. Intenta en unos minutos o escríbenos por WhatsApp.',
    asis_token: 'No pudimos enviar tu pregunta. Escríbenos por WhatsApp, por favor.'
  };
  const RAPIDAS = [
    ['Dirección y teléfono', '¿Cómo los contacto?'],
    ['Horario', '¿Cuál es el horario de atención?'],
    ['¿Cuánto cuesta?', '¿Cuánto cuesta una reparación?'],
    ['Garantía', '¿Las reparaciones tienen garantía?'],
    ['Agendar cita', '¿Cómo agendo una cita?'],
    ['Envíos de la tienda', '¿Hacen envíos?'],
    ['Hablar con un asesor', 'Quiero hablar con un asesor']
  ];

  const motor = window.DC_ASISTENTE_MOTOR;
  let buscador = null;          // motor.crear(conocimiento) cuando ya cargo
  let buscadorPagina = null;    // motor.crear(texto de toda la pagina), se arma en la primera pregunta
  let cargando = null;          // promesa de la carga del conocimiento
  let burbuja, aviso, panel, lista, campo, rapidas;
  let construido = false;
  let abierto = false;
  let reloj = null;
  let revisando = false;
  let historial = PRUEBA ? [] : leerConversacion();
  let bienvenidaPendiente = false;   // la conversacion esta vacia: al abrir el chat se saluda "escribiendo"
  let relojBienvenida = null;
  let puntosBienvenida = null;
  let pendientes = PRUEBA ? [] : leer(K_PEND, []).filter(function (p) { return p && p.n && Date.now() - p.t < DIAS_PEND * 864e5; });

  // ---------- almacenamiento local ----------
  function leer(k, def) { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(def) ? (Array.isArray(v) ? v : def) : (v || def); } catch (e) { return def; } }
  function guardar(k, v) { if (PRUEBA) return; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* modo privado */ } }
  // La conversacion dura mientras el cliente la use: tras 30 min sin escribir empieza de cero.
  // Solo se conservan las respuestas recientes de un asesor (para que no se pierdan).
  function leerConversacion() {
    try { localStorage.removeItem(K_HIST); } catch (e) { /* sin almacenamiento */ }
    let c = null;
    try { c = JSON.parse(localStorage.getItem(K_CONV)); } catch (e) { c = null; }
    const m = c && Array.isArray(c.m) ? c.m : [];
    return c && Date.now() - (Number(c.u) || 0) < INACTIVO ? m : soloAsesor(m);
  }
  function soloAsesor(m) {
    return m.filter(function (x) { return x && x.de === 'asesor' && x.h && Date.now() - x.h < DIAS_ASESOR * 864e5; });
  }
  function guardarConversacion() {
    if (PRUEBA) return;
    try { localStorage.setItem(K_CONV, JSON.stringify({ u: Date.now(), m: historial })); } catch (e) { /* modo privado */ }
  }
  function conversacionVencida() {
    if (PRUEBA) return false;
    let c = null;
    try { c = JSON.parse(localStorage.getItem(K_CONV)); } catch (e) { c = null; }
    return !!(c && Date.now() - (Number(c.u) || 0) >= INACTIVO && c.m && c.m.length);
  }
  function token() {
    let t = null;
    try { t = localStorage.getItem(K_TOKEN); } catch (e) { /* modo privado */ }
    if (t && /^[0-9a-f]{32}$/.test(t)) return t;
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    t = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    try { localStorage.setItem(K_TOKEN, t); } catch (e) { /* sin guardar: igual sirve en esta visita */ }
    return t;
  }
  function anotar(m) {
    historial.push(m);
    if (historial.length > MAX_HIST) historial = historial.slice(-MAX_HIST);
    guardarConversacion();
  }

  // ---------- utilidades de pantalla ----------
  function el(tag, clase, texto) {
    const e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto !== undefined && texto !== null) e.textContent = texto;
    return e;
  }
  function boton(texto, clase, accion) {
    const b = el('button', clase || 'as-opcion', texto);
    b.type = 'button';
    b.addEventListener('click', accion);
    return b;
  }
  function ico(path) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('class', 'as-ico');
    path.split('|').forEach(function (d) {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', d);
      s.appendChild(p);
    });
    return s;
  }
  const ICO_ENVIAR = 'M22 2 11 13|M22 2 15 22l-4-9-9-4 20-7z';
  const ICO_X = 'M18 6 6 18|M6 6l12 12';
  const ICO_NUEVA = 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8|M3 3v5h5';
  const ICO_WA = 'M3 21l1.7-5A8.5 8.5 0 1 1 8 19.3L3 21z';
  function pesos(n) { return '$ ' + Math.round(Number(n) || 0).toLocaleString('es-CO'); }
  function esCelular() { return window.matchMedia('(max-width: 640px)').matches; }
  function bajar() { requestAnimationFrame(function () { lista.scrollTop = lista.scrollHeight; }); }
  function waEnlace(texto) { return 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(texto); }

  // ---------- voz: "Escuchar" lee un mensaje en voz alta ----------
  // Usa la voz del propio navegador (gratis, no pasa por nuestro servidor) y escoge la mas natural que tenga.
  // Lee el texto tal como se ve al pulsar: si el cliente tradujo la pagina con el navegador, lo lee en su idioma.
  // Nunca habla solo: solo cuando el cliente pulsa el boton.
  const VOZ = !!window.speechSynthesis && typeof window.speechSynthesis.speak === 'function' && typeof window.SpeechSynthesisUtterance === 'function';
  const ICO_VOZ = 'M11 5 6 9H3v6h3l5 4V5z|M15.5 8.5a5 5 0 0 1 0 7|M18.5 5.5a9 9 0 0 1 0 13';
  const ICO_PARAR = 'M7 7h10v10H7z';
  let vozBoton = null;   // boton del mensaje que se esta leyendo
  let vozTurno = 0;      // cambia en cada lectura: los avisos de una lectura vieja no tocan la nueva
  if (VOZ) {
    try {
      speechSynthesis.getVoices();   // Chrome carga la lista de voces solo despues de pedirla una vez
      if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', function () { /* lista lista */ });
    } catch (e) { /* sin voces */ }
    window.addEventListener('pagehide', function () { pararVoz(); });
  }
  function idiomaVoz() {
    // el traductor del navegador cambia el lang de <html> (es-CO -> en, pt...)
    return String(document.documentElement.getAttribute('lang') || 'es').toLowerCase().replace('_', '-') || 'es';
  }
  function elegirVoz(lang) {
    let voces = [];
    try { voces = speechSynthesis.getVoices() || []; } catch (e) { voces = []; }
    const base = lang.split('-')[0];
    const delIdioma = voces.filter(function (v) { return String(v.lang || '').toLowerCase().replace('_', '-').split('-')[0] === base; });
    if (!delIdioma.length) return null;
    const REGIONES = ['es-co', 'es-mx', 'es-us', 'es-419', 'es-es'];
    const puntos = function (v) {
      const n = String(v.name || '').toLowerCase();
      const l = String(v.lang || '').toLowerCase().replace('_', '-');
      let p = 0;
      if (/natural|neural|online|enhanced|premium|mejorad/.test(n)) p += 40;   // voces humanas (Edge, iPhone, Android)
      if (/google/.test(n)) p += 25;
      if (/espeak|compact|robot/.test(n)) p -= 50;
      if (l === lang) p += 15;
      if (base === 'es') { const i = REGIONES.indexOf(l); if (i >= 0) p += 12 - i * 2; }   // acento latino primero
      if (/salome|paulina|dalia|elena|helena|sabina|monica|paloma|lupe|marisol|ximena/.test(n)) p += 6;   // voces suaves conocidas
      return p;
    };
    return delIdioma.slice().sort(function (a, b) { return puntos(b) - puntos(a); })[0];
  }
  // Texto en frases cortas: algunos navegadores se callan a los ~15 s si se les da todo de una vez
  function trozosVoz(t) {
    let s = String(t || '').replace(/https?:\/\/\S+/g, ' ');
    try { s = s.replace(/\p{Extended_Pictographic}/gu, ' '); } catch (e) { /* navegador viejo */ }
    s = s.replace(/\$\s?(\d[\d.,]*\d|\d)/g, '$1 pesos').replace(/[›»•*_#|]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return [];
    // "70.000", "3,5" y "9:00" no son fin de frase: se protegen mientras se parte
    s = s.replace(/(\d)([.,:])(?=\d)/g, function (x, d, c) { return d + (c === '.' ? '\u0001' : c === ',' ? '\u0002' : '\u0003'); });
    const frases = (s.match(/[^.!?;:]+[.!?;:]*\s*/g) || [s]).map(function (f) { return f.replace(/\u0001/g, '.').replace(/\u0002/g, ',').replace(/\u0003/g, ':'); });
    const out = [];
    let cur = '';
    frases.forEach(function (f) {
      f = f.trim();
      while (f.length > 200) {   // frase larguisima: se corta en una coma o un espacio
        let corte = f.lastIndexOf(',', 200);
        if (corte < 80) corte = f.lastIndexOf(' ', 200);
        if (corte < 1) corte = 200;
        if (cur) { out.push(cur); cur = ''; }
        out.push(f.slice(0, corte + 1).trim());
        f = f.slice(corte + 1).trim();
      }
      if (!f) return;
      if (cur && (cur + ' ' + f).length > 200) { out.push(cur); cur = f; } else cur = cur ? cur + ' ' + f : f;
    });
    if (cur) out.push(cur);
    return out;
  }
  function marcarVoz(b, leyendo) {
    b.setAttribute('aria-pressed', leyendo ? 'true' : 'false');
    b.classList.toggle('as-voz-on', leyendo);
    b.querySelector('.as-voz-si').hidden = leyendo;
    b.querySelector('.as-voz-no').hidden = !leyendo;
  }
  function pararVoz() {
    vozTurno++;
    if (vozBoton) marcarVoz(vozBoton, false);
    vozBoton = null;
    try { if (VOZ && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel(); } catch (e) { /* nada */ }
  }
  function leerEnVoz(b, fila) {
    const eraEste = vozBoton === b;
    pararVoz();
    if (eraEste) return;   // segundo toque = detener
    const nodo = fila.querySelector('.as-texto');
    const partes = trozosVoz(nodo ? (nodo.innerText || nodo.textContent) : '');
    if (!partes.length) return;
    const lang = idiomaVoz();
    const voz = elegirVoz(lang);
    const turno = ++vozTurno;
    vozBoton = b;
    marcarVoz(b, true);
    try {
      if (speechSynthesis.paused) speechSynthesis.resume();
      partes.forEach(function (p, i) {
        const u = new SpeechSynthesisUtterance(p);
        u.lang = voz ? voz.lang : lang;
        if (voz) u.voice = voz;
        u.rate = 0.95;   // un poquito mas despacio: suena tranquilo y se entiende mejor
        u.pitch = 1;
        u.volume = 1;
        u.onerror = function () { if (turno === vozTurno) pararVoz(); };
        if (i === partes.length - 1) u.onend = function () { if (turno === vozTurno) pararVoz(); };
        speechSynthesis.speak(u);
      });
    } catch (e) { pararVoz(); }
  }
  function botonVoz(fila) {
    const b = el('button', 'as-voz');
    b.type = 'button';
    b.title = 'Escuchar este mensaje en voz alta';
    const si = el('span', 'as-voz-si');
    si.appendChild(ico(ICO_VOZ));
    si.appendChild(el('span', '', 'Escuchar'));
    const no = el('span', 'as-voz-no');
    no.appendChild(ico(ICO_PARAR));
    no.appendChild(el('span', '', 'Detener'));
    b.appendChild(si);
    b.appendChild(no);
    marcarVoz(b, false);
    b.addEventListener('click', function () { leerEnVoz(b, fila); });
    return b;
  }

  // ---------- aprender: anota en silencio lo que no supo (SQL 24) ----------
  // Solo el texto de la pregunta, sin nada del cliente; la base ademas tapa correos y numeros largos.
  // Davier lo ve en /admin > Asistente > "Lo que no supo" y le ensena con un toque. Una vez por pregunta y visita.
  const anotadas = {};
  function anotarNoSupo(texto, tipo) {
    if (PRUEBA) return;
    let t = String(texto || '').replace(/\s+/g, ' ').trim();
    t = t.replace(/[^\s@]+@[^\s@]+/g, '[correo]').replace(/\+?\d(?:[\s.-]?\d){6,}/g, '[numero]').slice(0, 200);
    if (t.length < 3 || motor.intencion(t)) return;
    const k = tipo + '|' + motor.norm(t);
    if (anotadas[k]) return;
    anotadas[k] = 1;
    try {
      fetch(API + 'rpc/asistente_no_supo_anotar', { method: 'POST', headers: CAB, body: JSON.stringify({ p_texto: t, p_tipo: tipo }), keepalive: true })
        .catch(function () { /* sin SQL 24 o sin conexion: no pasa nada */ });
    } catch (e) { /* idem */ }
  }

  // ---------- construir la burbuja (al cargar) y el panel (al abrir) ----------
  function crearBurbuja() {
    burbuja = el('button', 'as-burbuja');
    burbuja.type = 'button';
    burbuja.setAttribute('aria-label', 'Abrir el asistente de DAVIERCELL');
    burbuja.setAttribute('aria-expanded', 'false');
    burbuja.setAttribute('aria-controls', 'as-panel');
    const img = el('img', 'as-burbuja-foto');
    img.src = '/img/asistente-robot.svg?v=2';
    img.alt = '';
    img.width = 64;
    img.height = 64;
    img.decoding = 'async';
    burbuja.appendChild(img);
    aviso = el('span', 'as-aviso');
    aviso.hidden = true;
    aviso.setAttribute('aria-hidden', 'true');
    burbuja.appendChild(aviso);
    burbuja.addEventListener('click', function () { if (abierto) cerrar(); else abrir(); });
    document.body.appendChild(burbuja);
  }

  function construir() {
    if (construido) return;
    construido = true;
    panel = el('div', 'as-panel' + (PRUEBA ? ' as-incrustado visible' : ''));   // div, no section: mostrarSeccion() oculta todas las <section>
    panel.id = 'as-panel';
    panel.hidden = !PRUEBA;
    panel.setAttribute('role', PRUEBA ? 'region' : 'dialog');
    if (!PRUEBA) panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-labelledby', 'as-titulo');

    const cab = el('div', 'as-cab');
    const foto = el('img', 'as-cab-foto');
    foto.src = '/img/asistente-robot.svg?v=2';
    foto.alt = '';
    foto.width = 64;
    foto.height = 64;
    const tit = el('div', 'as-cab-txt');
    const h = el('h2', 'as-titulo', 'Asistente DAVIERCELL');
    h.id = 'as-titulo';
    h.translate = false;
    tit.appendChild(h);
    tit.appendChild(el('p', 'as-sub', PRUEBA ? 'Modo prueba: te respondo como a un cliente · no se guarda nada' : 'Respuestas al instante · un asesor revisa lo que no sepa'));
    const borrar = el('button', 'as-cab-btn');
    borrar.type = 'button';
    borrar.setAttribute('aria-label', 'Empezar una conversación nueva');
    borrar.title = 'Conversación nueva';
    borrar.appendChild(ico(ICO_NUEVA));
    borrar.addEventListener('click', borrarConversacion);
    const x = el('button', 'as-cab-btn');
    x.type = 'button';
    x.setAttribute('aria-label', 'Cerrar el asistente');
    x.appendChild(ico(ICO_X));
    x.addEventListener('click', cerrar);
    cab.appendChild(foto);
    cab.appendChild(tit);
    cab.appendChild(borrar);
    if (!PRUEBA) cab.appendChild(x);

    lista = el('div', 'as-lista');
    lista.setAttribute('role', 'log');
    lista.setAttribute('aria-live', 'polite');
    lista.setAttribute('aria-label', 'Conversación');

    rapidas = el('div', 'as-rapidas');
    RAPIDAS.forEach(function (r) {
      rapidas.appendChild(boton(r[0], 'as-chip', function () { preguntar(r[1]); }));
    });

    const form = el('form', 'as-escribir');
    form.setAttribute('autocomplete', 'off');
    campo = el('input', 'as-campo');
    campo.type = 'text';
    campo.maxLength = 300;
    campo.placeholder = 'Escribe tu pregunta…';
    campo.setAttribute('aria-label', 'Escribe tu pregunta');
    campo.setAttribute('enterkeyhint', 'send');
    const enviar = el('button', 'as-enviar');
    enviar.type = 'submit';
    enviar.setAttribute('aria-label', 'Enviar');
    enviar.appendChild(ico(ICO_ENVIAR));
    form.appendChild(campo);
    form.appendChild(enviar);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      const t = campo.value.trim();
      if (!t) { campo.focus(); return; }
      campo.value = '';
      preguntar(t);
    });

    const pie = el('p', 'as-pie', 'Asistente automático con apoyo de inteligencia artificial. No escribas contraseñas ni datos bancarios. Lo que no sé responder se guarda, sin tus datos, para aprender.');

    panel.appendChild(cab);
    panel.appendChild(lista);
    panel.appendChild(rapidas);
    panel.appendChild(form);
    panel.appendChild(pie);
    (PRUEBA ? prueba.contenedor : document.body).appendChild(panel);
    if (!PRUEBA) panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } });
    // Un enlace a otra seccion: en celular se cierra el chat para ver la pagina
    // (en el modo prueba se abre la pagina en otra pestana: el panel no tiene esas secciones)
    panel.addEventListener('click', function (e) {
      const a = e.target.closest ? e.target.closest('[data-seccion]') : null;
      if (!a) return;
      if (PRUEBA) { e.preventDefault(); window.open(a.getAttribute('href'), '_blank', 'noopener'); return; }
      if (esCelular()) cerrar();
    });

    pintarHistorial();
  }

  function pintarHistorial() {
    cancelarBienvenida();
    lista.textContent = '';
    bienvenidaPendiente = false;
    if (!historial.length) {
      // En la pagina el saludo llega "escribiendo" al abrir el chat; en el panel de prueba sale de una vez
      if (PRUEBA) mensaje('bot', textoBienvenida(), null, true);
      else bienvenidaPendiente = true;
    } else {
      historial.forEach(function (m) { pintar(m); });
    }
    rapidas.hidden = bienvenidaPendiente || historial.some(function (m) { return m.de === 'yo'; });
    bajar();
  }
  function textoBienvenida() {
    const h = new Date().getHours();
    const hola = h >= 5 && h < 12 ? '¡Buenos días!' : h >= 12 && h < 19 ? '¡Buenas tardes!' : '¡Buenas noches!';
    return hola + ' Soy el asistente virtual de DAVIERCELL. ¿En qué te puedo ayudar hoy?\n\nPuedo contarte sobre reparaciones, la tienda, horarios, garantía y más. Si no sé algo, le paso tu pregunta a un asesor y te responde aquí mismo.';
  }
  function puntosEscribiendo() {
    const e = el('div', 'as-msg as-bot as-escribiendo');
    e.setAttribute('aria-label', 'Escribiendo');
    e.appendChild(el('span'));
    e.appendChild(el('span'));
    e.appendChild(el('span'));
    lista.appendChild(e);
    bajar();
    return e;
  }
  // Al abrir con la conversacion vacia: "escribiendo..." y luego el saludo (como un asesor que te recibe)
  function bienvenida() {
    if (!bienvenidaPendiente || relojBienvenida) return;
    puntosBienvenida = puntosEscribiendo();
    const lento = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    relojBienvenida = setTimeout(terminarBienvenida, lento ? 300 : 1100);
  }
  // Pinta el saludo ya (si el cliente escribe antes de que termine, el saludo sale primero)
  function terminarBienvenida() {
    if (!bienvenidaPendiente) return;
    cancelarBienvenida();
    bienvenidaPendiente = false;
    mensaje('bot', textoBienvenida(), null, true);
    rapidas.hidden = historial.some(function (m) { return m.de === 'yo'; });
    bajar();
  }
  function cancelarBienvenida() {
    clearTimeout(relojBienvenida);
    relojBienvenida = null;
    if (puntosBienvenida) { puntosBienvenida.remove(); puntosBienvenida = null; }
  }

  // ---------- mensajes ----------
  // m = { de: 'yo' | 'bot' | 'asesor', t: texto, x: { enlace, enlace_texto, accion, productos, buscar } }
  function mensaje(de, texto, extra, sinGuardar) {
    const m = { de: de, t: texto };
    if (extra) m.x = extra;
    if (!sinGuardar) anotar(m);
    return pintar(m);
  }
  function pintar(m) {
    const fila = el('div', 'as-msg as-' + m.de);
    if (m.de === 'asesor') fila.appendChild(el('p', 'as-quien', 'Respuesta de un asesor'));
    fila.appendChild(el('p', 'as-texto', m.t));
    const x = m.x || {};
    if (x.origen) fila.appendChild(el('p', 'as-fuente', 'Fuente: ' + x.origen));
    if (x.productos && x.productos.length) fila.appendChild(tarjetas(x.productos, x.buscar));
    const acciones = el('div', 'as-acciones');
    if (x.enlace && RUTAS.test(x.enlace)) {
      const a = el('a', 'as-opcion', (x.enlace_texto || 'Ver más') + ' ›');
      a.href = x.enlace;
      a.dataset.seccion = x.enlace.slice(1);
      acciones.appendChild(a);
    }
    if (x.ir) acciones.appendChild(boton('Ver en la página: ' + (x.ir.titulo || x.fuente || NOMBRES_SEC[x.ir.sec] || 'ir') + ' ›', 'as-opcion', function () { irA(x.ir); }));
    if (x.accion === 'cita') acciones.appendChild(boton('Agendar cita', 'as-opcion', abrirCita));
    if (x.accion === 'whatsapp' || x.wa) {
      const a = el('a', 'as-opcion as-wa');
      a.href = waEnlace(x.wa || 'Hola DAVIERCELL, tengo una pregunta.');
      a.target = '_blank';
      a.rel = 'noopener';
      a.appendChild(ico(ICO_WA));
      a.appendChild(document.createTextNode(' Escribir por WhatsApp'));
      acciones.appendChild(a);
    }
    if (m.de !== 'yo') botonesContacto(m.t, x.accion === 'whatsapp' || !!x.wa).forEach(function (b) { acciones.appendChild(b); });
    if (m.de !== 'yo' && VOZ) acciones.appendChild(botonVoz(fila));
    if (acciones.childNodes.length) fila.appendChild(acciones);
    lista.appendChild(fila);
    bajar();
    return fila;
  }
  // Botones que solo sirven en el momento (no se guardan): sugerencias, "¿Te sirvió?"...
  function opciones(fila, botones) {
    const caja = el('div', 'as-acciones as-temporal');
    botones.forEach(function (b) { caja.appendChild(b); });
    fila.appendChild(caja);
    bajar();
    return caja;
  }
  function quitarTemporales() { lista.querySelectorAll('.as-temporal, .as-form').forEach(function (n) { n.remove(); }); }

  function tarjetas(productos, texto) {
    const caja = el('div', 'as-productos');
    productos.forEach(function (p) {
      const b = el('button', 'as-prod');
      b.type = 'button';
      const img = el('img');
      img.src = p.imagen;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      const info = el('span', 'as-prod-info');
      info.appendChild(el('span', 'as-prod-nombre', p.nombre));
      const precio = el('span', 'as-prod-precio', p.disponible ? pesos(p.precio) : 'Agotado');
      precio.translate = false;
      info.appendChild(precio);
      b.appendChild(img);
      b.appendChild(info);
      b.addEventListener('click', function () {
        if (esCelular()) cerrar();
        if (window.DC_TIENDA) window.DC_TIENDA.abrir(p.codigo);
      });
      caja.appendChild(b);
    });
    if (texto) caja.appendChild(boton('Ver todo en la tienda ›', 'as-opcion', function () { verEnTienda(texto); }));
    return caja;
  }
  function verEnTienda(texto) {
    if (PRUEBA) { window.open('/tienda', '_blank', 'noopener'); return; }
    if (esCelular()) cerrar();
    if (typeof window.mostrarSeccion === 'function') window.mostrarSeccion('tienda');
    const campoT = document.getElementById('t-buscar');
    const formT = document.getElementById('t-buscar-form');
    if (!campoT || !formT) return;
    campoT.value = texto;
    campoT.dispatchEvent(new Event('input', { bubbles: true }));
    if (typeof formT.requestSubmit === 'function') formT.requestSubmit();
  }
  function abrirCita() {
    if (PRUEBA) { window.open('/pqrs', '_blank', 'noopener'); return; }
    cerrar();
    if (typeof window.mostrarSeccion === 'function') window.mostrarSeccion('pqrs');
    setTimeout(function () {
      const b = document.querySelector('#pqrs .ct-abrir');
      if (b) b.click();
    }, 60);
  }

  // ---------- acceso a toda la pagina ----------
  const NOMBRES_SEC = { inicio: 'Inicio', servicios: 'Servicios', tienda: 'Tienda', vender: 'Vende con nosotros', app: 'La app', tecnico: 'Sobre el técnico',
    condiciones: 'Condiciones', pqrs: 'PQRS', privacidad: 'Política de privacidad', pie: 'Contacto' };
  // Partes que no se leen: formularios, ventanas, el chat, y lo que se arma con datos de la base (productos, reseñas)
  // o que se lee aparte (paneles de Condiciones y preguntas frecuentes, desde sus datos en app.js)
  const NO_LEER = 'form, dialog, script, template, select, .as-panel, #t-grid, #t-videos, #cal-grid, #lista-faq, #detalle-condicion, .cd-detalle, .cd-pendiente, [aria-hidden="true"], .solo-navegador';
  function limpio(t) { return String(t || '').replace(/\s+/g, ' ').trim(); }
  // Texto de un elemento sin pegar las partes: <strong>Envías tu solicitud</strong><span>Con los datos...</span>
  // queda "Envías tu solicitud. Con los datos..." (y no "solicitudCon")
  function textoDe(n) {
    let out = '';
    let antesElemento = false;
    n.childNodes.forEach(function (c) {
      const t = c.nodeType === 3 ? c.nodeValue : c.nodeType === 1 ? textoDe(c) : '';
      if (!t || !t.trim()) { if (t) out += t; return; }
      if (c.nodeType === 1 && antesElemento && out && !/\s$/.test(out)) {
        out += /[a-záéíóúñ0-9)]$/i.test(out) && /^\s*[A-ZÁÉÍÓÚÑ¿¡]/.test(t) ? '. ' : ' ';
      }
      out += t;
      antesElemento = c.nodeType === 1;
    });
    return out;
  }
  function sinHtml(h) {
    // DOMParser: el texto se lee en un documento aparte que no carga imagenes ni corre nada; nunca se pinta
    const d = new DOMParser().parseFromString(String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|div)>/gi, '\n'), 'text/html');
    return (d.body ? d.body.textContent : '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  }
  function leerPagina() {
    const bloques = [];
    function nuevo(titulo, sec, ir) { const b = { titulo: titulo, sec: sec, ir: ir, partes: [] }; bloques.push(b); return b; }
    const doc = docPagina || document;
    const raices = Array.prototype.slice.call(doc.querySelectorAll('section[id]'));
    const pie = doc.querySelector('footer');
    if (pie) raices.push(pie);
    raices.forEach(function (raiz) {
      const sec = raiz.tagName === 'FOOTER' ? 'pie' : raiz.id;
      if (!NOMBRES_SEC[sec]) return;
      let actual = null;
      raiz.querySelectorAll('h1, h2, h3, h4, p, li, dt, dd, summary, figcaption, blockquote').forEach(function (n) {
        if (n.closest(NO_LEER)) return;
        // un <li> con titulos o parrafos adentro no se lee entero: se leen sus partes (tarjetas de Servicios)
        if (n.tagName === 'LI' && n.querySelector('h1, h2, h3, h4, p, li, dt, dd')) return;
        const t = limpio(textoDe(n));
        if (t.length < 3) return;
        if (/^H[1-4]$/.test(n.tagName)) { actual = nuevo(t, sec, { sec: sec, titulo: t }); return; }
        if (!actual) actual = nuevo(NOMBRES_SEC[sec], sec, { sec: sec });
        if (actual.partes.indexOf(t) === -1) actual.partes.push(t);
      });
    });
    // Paneles de Condiciones y preguntas frecuentes (datos de app.js)
    try {
      const conds = (window.DC_CONTENIDO && window.DC_CONTENIDO.condiciones) || {};
      Object.keys(conds).forEach(function (id) {
        const c = conds[id];
        if (/^\s*Pendiente\./.test(sinHtml(c.texto))) return;   // tema de la tienda que Davier aun no escribe
        const b = nuevo(c.titulo, 'condiciones', { sec: 'condiciones', cond: id });
        sinHtml(c.texto).split('\n').forEach(function (l) { l = limpio(l); if (l) b.partes.push(l); });
      });
    } catch (e) { /* sin condiciones */ }
    try {
      const preguntas = (window.DC_CONTENIDO && window.DC_CONTENIDO.faqs) || [];
      preguntas.forEach(function (f, i) {
        const b = nuevo(sinHtml(f.pregunta), 'pqrs', { sec: 'pqrs', faq: i });
        sinHtml(f.respuesta).split('\n').forEach(function (l) { l = limpio(l); if (l) b.partes.push(l); });
      });
    } catch (e) { /* sin preguntas frecuentes */ }
    // Cada bloque es una "respuesta" mas; los muy largos se parten para que la respuesta sea precisa
    const filas = [];
    bloques.forEach(function (b) {
      if (!b.partes.length) return;
      let grupo = [];
      let largo = 0;
      function cerrar() {
        if (!grupo.length) return;
        const texto = grupo.join('\n');
        filas.push({ id: 'p' + filas.length, pregunta: b.titulo, texto: texto.replace(/\n/g, ' '), respuesta: texto, orden: 500, ir: b.ir, seccion: NOMBRES_SEC[b.sec] });
        grupo = []; largo = 0;
      }
      b.partes.forEach(function (t) { if (largo + t.length > 900) cerrar(); grupo.push(t); largo += t.length; });
      cerrar();
    });
    return filas;
  }
  function paginaLista() {
    if (PRUEBA && !docPagina) return motor.crear([]);   // todavia no se pudo leer la pagina publica
    if (!buscadorPagina) buscadorPagina = motor.crear(leerPagina(), { titulo: 0.4 });
    return buscadorPagina;
  }
  // Modo prueba: el panel no tiene las secciones; se descarga la pagina publica (index.htm) y se lee igual
  let cargandoPagina = null;
  function cargarPaginaPrueba() {
    if (docPagina) return Promise.resolve(true);
    if (cargandoPagina) return cargandoPagina;
    cargandoPagina = fetch('/index.htm', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (html) {
      docPagina = new DOMParser().parseFromString(html, 'text/html');   // solo se lee: no corre scripts ni se pinta
      buscadorPagina = null;
      return true;
    }).catch(function (e) {
      console.warn('Asistente (prueba): no se pudo leer la página', e);
      cargandoPagina = null;
      return false;
    });
    return cargandoPagina;
  }
  // De un bloque largo, solo las frases que responden lo que pregunto (en su orden original)
  function extracto(texto, pregunta, max) {
    const partes = texto.replace(/([.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡0-9•])/g, '$1\n').split('\n').map(limpio).filter(Boolean);
    if (texto.length <= max) return partes.join('\n');
    const qs = motor.palabras(pregunta);
    const puntos = partes.map(function (f, i) {
      const ws = motor.palabras(f);
      let p = 0;
      qs.forEach(function (q) { if (ws.some(function (w) { return motor.parecido(q, w) >= 0.75; })) p++; });
      return { f: f, i: i, p: p };
    });
    const elegidas = [];
    let largo = 0;
    puntos.slice().sort(function (a, b) { return b.p - a.p || a.i - b.i; }).forEach(function (x) {
      if (largo && largo + x.f.length > max) return;
      if (!x.p && elegidas.length) return;
      elegidas.push(x);
      largo += x.f.length;
    });
    elegidas.sort(function (a, b) { return a.i - b.i; });
    return elegidas.map(function (x) { return x.f.length > max ? x.f.slice(0, max).replace(/\s+\S*$/, '') + '…' : x.f; }).join('\n') +
      (elegidas.length < partes.length ? '\n…' : '');
  }
  // Ir a esa parte de la pagina: seccion, panel de Condiciones, pregunta frecuente o titulo
  function irA(ir) {
    if (!ir) return;
    if (PRUEBA) { window.open(ir.sec && ir.sec !== 'pie' && ir.sec !== 'inicio' ? '/' + ir.sec : '/', '_blank', 'noopener'); return; }
    if (esCelular()) cerrar();
    const sec = ir.sec === 'pie' ? null : ir.sec;
    if (sec && typeof window.mostrarSeccion === 'function') window.mostrarSeccion(sec);
    setTimeout(function () {
      let destino = null;
      if (ir.cond && typeof window.mostrarCondicion === 'function') { destino = window.mostrarCondicion(ir.cond, true) || document.getElementById('detalle-condicion'); }
      else if (typeof ir.faq === 'number') {
        const r = document.getElementById('faq-' + ir.faq);
        if (r && r.classList.contains('oculto') && typeof window.toggleFaq === 'function') window.toggleFaq(ir.faq);
        destino = document.querySelector('[data-faq="' + ir.faq + '"]');
      } else if (ir.titulo) {
        const raiz = ir.sec === 'pie' ? document.querySelector('footer') : document.getElementById(ir.sec);
        if (raiz) destino = Array.prototype.find.call(raiz.querySelectorAll('h1, h2, h3, h4'), function (h) { return limpio(textoDe(h)) === ir.titulo; }) || null;
        // si esta dentro de algo plegado (los terminos completos), se despliega
        const plegado = destino && destino.closest('[hidden]');
        if (plegado && plegado.id === 'cond-terminos-completos') { const b = document.getElementById('cond-leer'); if (b) b.click(); }
      } else if (ir.sec === 'pie') destino = document.querySelector('footer');
      if (destino) destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }

  // ---------- botones de contacto (direccion, telefono, correo, redes) ----------
  const RE_TEL = /(\+?57[\s-]?)?3\d{2}[\s-]?\d{3}[\s-]?\d{4}/;
  const RE_CORREO = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
  const RE_DIRECCION = /cra\.?\s*60|carrera 60|20 de julio|nuestra sede en cartagena|d[oó]nde (estamos|quedamos)|c[oó]mo llegar/i;
  const REDES = [['facebook', 'Facebook', 'fab fa-facebook'], ['instagram', 'Instagram', 'fab fa-instagram'], ['tiktok', 'TikTok', 'fab fa-tiktok'], ['youtube', 'YouTube', 'fab fa-youtube']];
  function enlacePie(patron) {
    const a = Array.prototype.find.call((docPagina || document).querySelectorAll('footer a[href]'), function (x) { return patron.test(x.href); });
    return a ? a.href : null;
  }
  function enlaceExterno(texto, href, clase) {
    const a = el('a', 'as-opcion ' + (clase || ''), texto);
    a.href = href;
    if (/^https?:/.test(href)) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  }
  function botonesContacto(texto, yaWhatsapp) {
    const out = [];
    if (RE_DIRECCION.test(texto)) {
      out.push(enlaceExterno('Cómo llegar (Google Maps) ›', enlacePie(/google\.[a-z.]+\/maps/) || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('DAVIERCELL, Cra. 60 #3-18, 20 de Julio, Cartagena'), 'as-mapa'));
    }
    const tel = texto.match(RE_TEL);
    if (tel) {
      const num = tel[0].replace(/\D/g, '').replace(/^(?!57)/, '57');
      out.push(enlaceExterno('Llamar', 'tel:+' + num, 'as-llamar'));
      if (!yaWhatsapp && num === WHATSAPP) {
        const a = enlaceExterno(' WhatsApp', waEnlace('Hola DAVIERCELL, tengo una pregunta.'), 'as-wa');
        a.insertBefore(ico(ICO_WA), a.firstChild);
        out.push(a);
      }
    }
    const correo = texto.match(RE_CORREO);
    if (correo) out.push(enlaceExterno('Escribir correo', 'mailto:' + correo[0], 'as-correo'));
    REDES.forEach(function (r) {
      if (texto.toLowerCase().indexOf(r[0]) === -1) return;
      const href = enlacePie(new RegExp(r[0] === 'tiktok' ? 'tiktok' : r[0] + '\\.com', 'i'));
      if (href) out.push(enlaceExterno(r[1], href, 'as-red'));
    });
    return out;
  }

  // ---------- conocimiento ----------
  function cargarConocimiento() {
    // Modo prueba: siempre lo ultimo del panel (si acabas de guardar una respuesta, ya la usa)
    if (PRUEBA) {
      let filas = null;
      try { filas = prueba && prueba.conocimiento(); } catch (e) { filas = null; }
      if (!Array.isArray(filas)) return Promise.resolve(false);
      buscador = motor.crear(filas.filter(function (k) { return k.activo !== false; }));
      return cargarPaginaPrueba().then(function () { return true; });
    }
    if (buscador) return Promise.resolve(true);
    if (cargando) return cargando;
    cargando = fetch(API + Q_CONOCIMIENTO, { headers: CAB }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (filas) {
      buscador = motor.crear(filas);
      return true;
    }).catch(function (e) {
      console.warn('Asistente: no se pudo cargar lo que sabe', e);
      cargando = null;   // se reintenta en la proxima pregunta
      return false;
    });
    return cargando;
  }

  // ---------- responder ----------
  async function preguntar(texto) {
    texto = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!texto) return;
    iaFallo = null;   // el aviso de la barra de prueba es solo de esta pregunta
    iaIntentos = [];
    if (conversacionVencida()) { historial = soloAsesor(historial); pintarHistorial(); }   // volvio despues de 30 min
    terminarBienvenida();
    quitarTemporales();
    rapidas.hidden = true;
    mensaje('yo', texto);
    const escribiendo = puntosEscribiendo();
    const espera = new Promise(function (r) { setTimeout(r, 450); });   // que se sienta natural, no instantaneo
    let resp = null;
    ultimoOrigen = null;
    tiendaVacia = null;
    try { resp = await responder(texto); } catch (e) { console.warn('Asistente:', e); }
    await espera;
    escribiendo.remove();
    if (resp) resp();
    else { ultimoOrigen = { tipo: 'nose' }; noSe(texto, tiendaVacia); anotarNoSupo(texto, tiendaVacia ? 'tienda' : 'no_supo'); }
    // busco un producto que no esta publicado y el chat solo pudo ofrecer opciones: igual se anota la busqueda
    if (resp && tiendaVacia && ultimoOrigen && ultimoOrigen.tipo === 'duda') anotarNoSupo(texto, 'tienda');
    if (PRUEBA) barraPrueba(texto, ultimoOrigen);
    if (abierto && !esCelular()) campo.focus({ preventScroll: true });
  }

  let tiendaVacia = null;   // lo que busco en la tienda sin encontrarlo (para el mensaje final)

  // Decide que contestar. Devuelve una funcion que pinta la respuesta (o null si no sabe).
  async function responder(texto) {
    const intento = motor.intencion(texto);
    if (intento) ultimoOrigen = { tipo: 'intencion', nombre: intento };
    // Saludo, gracias o despedida: con la IA encendida contesta con charla natural (si falla, la frase fija)
    if ((intento === 'saludo' || intento === 'gracias' || intento === 'adios') && iaModelo() !== null) {
      const ia = await preguntarIA(texto, null, null, '', []);
      if (ia && ia.accion === 'responder') return contestarIA(texto, ia, null);
      ultimoOrigen = { tipo: 'intencion', nombre: intento };
    }
    if (intento === 'saludo') return function () { mensaje('bot', '¡Hola! Bienvenido a DAVIERCELL. Cuéntame en qué te ayudo: reparaciones, precios, garantía, la tienda, envíos, citas...'); };
    if (intento === 'gracias') return function () { mensaje('bot', '¡Con gusto! Si necesitas algo más, aquí estoy.'); };
    if (intento === 'adios') return function () { mensaje('bot', '¡Que te vaya muy bien! Aquí estaré si necesitas algo.'); };
    if (intento === 'si') return function () { mensaje('bot', '¡Perfecto! Escríbeme tu pregunta y te ayudo.'); };
    if (intento === 'no') return function () { mensaje('bot', 'Está bien. Si te surge otra duda, escríbeme.'); };
    if (intento === 'ayuda') return function () { temas('¡Claro que sí! Cuéntame qué necesitas. Estos son los temas que más nos consultan:'); };
    if (intento === 'humano') return function () { pasarAAsesor(texto, 'Claro. Puedes escribirle ya mismo a un asesor por WhatsApp, o dejar tu pregunta aquí y te respondemos en este chat.'); };

    const ok = await cargarConocimiento();
    if (!ok) return function () { pasarAAsesor(texto, 'No pude cargar mis respuestas en este momento (revisa tu conexión). Puedes escribirnos por WhatsApp y te atendemos.', true); };
    const r = buscador.buscar(texto);
    const kb = r.lista[0];

    // Cuenta una falla sin decir cual ("mi celular no funciona"): se le pregunta que le pasa (no se busca en la tienda)
    if (r.nivel === 'ninguno' && motor.esFalla(texto)) {
      ultimoOrigen = { tipo: 'intencion', nombre: 'falla' };
      return function () { fallas(texto); };
    }

    // ¿Busca un producto? Primero la tienda (mismo buscador de /tienda)
    const quiereProducto = motor.buscarEnTienda(texto, r);
    let enTienda = null;   // lo que encontro la tienda (se le pasa a la IA)
    if (quiereProducto || r.nivel === 'ninguno') {
      const q = motor.textoProducto(texto);
      let p = null;
      if (q && !PRUEBA && window.DC_TIENDA) {
        try { p = await window.DC_TIENDA.buscar(q, 4); } catch (e) { p = null; }
        enTienda = p;
        if (p && p.tipo === 'completo' && p.lista.length) {
          ultimoOrigen = { tipo: 'tienda', q: q, n: p.lista.length };
          return function () {
            mensaje('bot', p.lista.length === 1 ? 'Esto encontré en la tienda:' : 'Esto encontré en la tienda (toca uno para verlo):', { productos: p.lista, buscar: q });
            mensaje('bot', 'Los precios y la disponibilidad te los confirmamos por WhatsApp al hacer el pedido.');
          };
        }
      }
      // No esta en la tienda (en el panel no hay tienda: se explica en la barra de la prueba)
      if (q && quiereProducto && (PRUEBA || p)) {
        tiendaVacia = q;
        // pide un equipo por marca o modelo ("tienen iphone 13"): no se le contesta "reparamos iPhone", se le dice claro
        if (r.nivel === 'seguro' && kb.k.clave === 'equipos') {
          ultimoOrigen = { tipo: 'tienda', q: q, n: 0 };
          return function () { noEnTienda(q); anotarNoSupo(texto, 'tienda'); };
        }
      }
    }
    // Tambien se busca en el texto de toda la pagina. Gana lo guardado cuando cubre toda la pregunta;
    // si no, la pagina gana solo si tiene algo claramente mas preciso
    // (ej.: "cuantas fotos necesito para vender" esta en /vender, no en la respuesta general)
    let rp = null;
    if (!(r.nivel === 'seguro' && (kb.frase || kb.puntaje >= 1))) { try { rp = paginaLista().buscar(texto); } catch (e) { rp = null; } }
    // en la pagina un mismo tema sale en varias partes: se toma la mejor aunque haya otras parecidas
    const pag = rp && rp.lista[0] && rp.lista[0].puntaje >= 0.55 ? rp.lista[0] : null;
    // 2026-12-22: con la IA encendida, el TEXTO DE LA PAGINA ya no se pega tal cual: se le pasa a la IA para que
    // conteste solo si de verdad responde la pregunta (antes "desde cuando se fundo" pegaba los pasos de la app
    // porque compartian palabras). Lo ENSENADO en «Lo que sabe» sigue contestando directo (rapido y sin gastar cupo),
    // salvo que sea una pregunta de seguimiento ("¿y eso cuanto demora?"), que necesita la conversacion.
    const conIA = iaModelo() !== null;
    const sigue = conIA && esSeguimiento(texto);
    const saberDirecto = r.nivel === 'seguro' && (!pag || pag.puntaje < kb.puntaje + 0.25);
    const paginaDirecta = pag && (r.nivel !== 'duda' || pag.puntaje >= kb.puntaje);
    // Con IA: lo ensenado contesta directo solo si coincide CLARAMENTE (la frase tal cual o casi todas las palabras).
    // Si coincide a medias, la IA revisa si esa respuesta de verdad contesta lo que pregunto (la recibe como informacion).
    // Tambien debe explicar la pregunta completa (cubre) y no ser una pregunta de conocimiento general
    // ("¿que es un IMEI?" no es "no hacemos cambio de IMEI"): esas las contesta la IA.
    const saberClaro = saberDirecto && (kb.frase || kb.puntaje >= SABER_CLARO) && (kb.cubre === undefined || kb.cubre >= CUBRE_CLARO) && !esGeneral(texto);
    if (saberDirecto && (!conIA || (saberClaro && !sigue)) && cubreBien(kb)) {
      ultimoOrigen = { tipo: 'saber', k: kb.k };
      return function () { contestar(kb.k); };
    }
    if (paginaDirecta && !conIA && cubreBien(pag)) {
      ultimoOrigen = { tipo: 'pagina', k: pag.k };
      return function () { contestarPagina(pag.k, texto); };
    }
    // Lo que el motor no sabe, le da duda, el texto de la pagina o un seguimiento: la IA (si falla, lo de siempre)
    if (conIA) {
      if (!rp) { try { rp = paginaLista().buscar(texto); } catch (e) { rp = null; } }
      const cods = enTienda && enTienda.lista ? enTienda.lista.map(function (x) { return x.codigo; }) : [];
      const ia = await preguntarIA(texto, r, rp, quiereProducto || r.nivel === 'ninguno' ? motor.textoProducto(texto) : '', cods);
      if (ia) return contestarIA(texto, ia, enTienda && enTienda.lista);
      // la IA no contesto (cupo, demora, sin permiso): igual que antes
      if (saberDirecto && cubreBien(kb)) { ultimoOrigen = { tipo: 'saber', k: kb.k }; return function () { contestar(kb.k); }; }
      if (paginaDirecta && cubreBien(pag)) { ultimoOrigen = { tipo: 'pagina', k: pag.k }; return function () { contestarPagina(pag.k, texto); }; }
    }
    if (r.nivel === 'duda') {
      ultimoOrigen = { tipo: 'duda' };
      return function () {
        const fila = mensaje('bot', 'Para darte la información correcta, ¿te refieres a alguna de estas?', null, true);
        const bs = r.lista.filter(function (x) { return x.puntaje >= 0.2; }).slice(0, 3).map(function (x) {
          return boton(x.k.pregunta, 'as-opcion', function () { quitarTemporales(); mensaje('yo', x.k.pregunta); contestar(x.k); });
        });
        bs.push(boton('Ninguna: preguntarle a un asesor', 'as-opcion as-sec', function () { quitarTemporales(); anotarNoSupo(texto, 'duda'); formulario(texto); }));
        opciones(fila, bs);
      };
    }
    return null;
  }

  // ¿La respuesta explica la pregunta? (si no, mejor no contestarla: "no se" + asesor)
  function cubreBien(x) { return !!x && (x.cubre === undefined || x.cubre >= CUBRE_MINIMO); }
  // Preguntas de conocimiento general: "¿que es...?", "¿para que sirve...?", "¿como funciona...?", "diferencia entre..."
  function esGeneral(texto) {
    const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[¿?¡!]/g, '').trim();
    return /^(que|q) (es|son|significa|quiere decir)\b|para que (sirve|sirven)|como funciona|diferencia entre|que diferencia/.test(t);
  }
  // ¿La pregunta depende de lo que se hablo antes? ("¿y eso cuanto demora?", "¿y para iPhone?", "¿ese tiene garantia?")
  function esSeguimiento(texto) {
    const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    if (t.length > 70) return false;
    const antes = historial.slice(0, -1).filter(function (m) { return m.de === 'yo'; }).length;
    if (!antes) return false;
    return /^(y|e|pero|entonces|osea|o sea|ok y|vale y|bueno y)\b/.test(t) || /\b(eso|ese|esa|esos|esas|esto|ahi|alli|lo mismo|tambien|el mismo|la misma|cual de|de cual)\b/.test(t);
  }
  function contestar(k) {
    const fila = mensaje('bot', k.respuesta, { enlace: k.enlace, enlace_texto: k.enlace_texto, accion: k.accion, wa: k.accion === 'whatsapp' ? 'Hola DAVIERCELL, tengo una pregunta.' : null });
    sirvio(fila, function () {
      const ultima = historial.filter(function (m) { return m.de === 'yo'; }).pop();
      return ultima ? ultima.t : '';
    });
  }
  // Nombre de la parte de la pagina de donde sale una respuesta: "Condiciones › Garantía"
  function lugarPagina(k) {
    if (k.ir && (k.ir.cond || typeof k.ir.faq === 'number')) return (k.ir.cond ? 'Condiciones › ' : 'Preguntas frecuentes › ') + k.pregunta;
    return k.seccion + (k.pregunta !== k.seccion ? ' › ' + k.pregunta : '');
  }
  function contestarPagina(k, texto) {
    const fila = mensaje('bot', extracto(k.respuesta, texto, 480), { ir: k.ir, fuente: k.pregunta, origen: lugarPagina(k) });
    sirvio(fila, function () { return texto; });
  }
  function sirvio(fila, pregunta) {
    const caja = opciones(fila, []);
    caja.appendChild(el('span', 'as-sirvio', '¿Te sirvió?'));
    caja.appendChild(boton('Sí', 'as-mini', function () { caja.remove(); evento('si'); }));
    caja.appendChild(boton('No', 'as-mini', function () {
      caja.remove();
      evento('no');
      anotarNoSupo(pregunta(), 'no_sirvio');
      pasarAAsesor(pregunta(), 'Lamento no haberte ayudado. Un asesor de DAVIERCELL puede darte la respuesta exacta: escríbele por WhatsApp o déjale tu pregunta aquí y te responde en este chat.');
    }));
  }
  function evento(util) {
    if (PRUEBA) return;
    document.dispatchEvent(new CustomEvent('daviercell:asistente', { detail: { util: util } }));
  }
  // "Me pueden ayudar", "tengo una pregunta": se ofrecen los temas mas consultados
  function temas(frase) {
    const fila = mensaje('bot', frase);
    opciones(fila, RAPIDAS.map(function (r) { return boton(r[0], 'as-opcion', function () { quitarTemporales(); preguntar(r[1]); }); }));
  }
  // Fallas mas comunes: cada boton hace la pregunta como la haria el cliente
  const FALLAS = [
    ['No prende', 'Mi celular no prende'], ['Pantalla rota', 'Se me rompió la pantalla'], ['No carga', 'Mi celular no carga'],
    ['La batería dura poco', 'La batería dura poco'], ['Se mojó', 'Se me mojó el celular'], ['Está lento o se reinicia', 'Mi celular está lento'],
    ['Otra falla', '¿Cómo es el proceso de reparación?']
  ];
  function fallas(texto) {
    const fila = mensaje('bot', 'Lamento lo de tu equipo. Para orientarte bien, ¿qué le está pasando?');
    const bs = FALLAS.map(function (f) { return boton(f[0], 'as-opcion', function () { quitarTemporales(); preguntar(f[1]); }); });
    bs.push(waBoton(texto, 'Contarlo por WhatsApp'));
    opciones(fila, bs);
  }
  // Pidio un producto que no esta publicado en la tienda
  function noEnTienda(q) {
    mensaje('bot', 'En este momento no tengo «' + q + '» publicado en la tienda. Puede que esté agotado o que aún no lo hayamos publicado: escríbenos por WhatsApp y te confirmamos si lo tenemos y su precio.',
      { wa: 'Hola DAVIERCELL, ¿tienen ' + q + '?', enlace: '/tienda', enlace_texto: 'Ver la tienda' });
  }

  function noSe(texto, enTienda) {
    const fila = mensaje('bot', enTienda
      ? 'No encontré «' + enTienda + '» en la tienda y no tengo esa información confirmada, así que prefiero no darte un dato equivocado.\n\nEscríbenos por WhatsApp y te confirmamos, o deja tu pregunta aquí y un asesor te responde en este mismo chat.'
      : 'No tengo esa información confirmada y prefiero no darte un dato equivocado.\n\nUn asesor de DAVIERCELL te puede ayudar: escríbele ahora por WhatsApp o déjale tu pregunta aquí y te responde en este mismo chat.');
    opciones(fila, [
      waBoton(texto, 'Escribir por WhatsApp'),
      boton('Dejar mi pregunta aquí', 'as-opcion', function () { quitarTemporales(); formulario(texto); })
    ]);
  }
  function pasarAAsesor(texto, frase, soloWhatsapp) {
    const fila = mensaje('bot', frase);
    const bs = [waBoton(texto, 'Escribir por WhatsApp')];
    if (!soloWhatsapp) bs.push(boton('Dejar mi pregunta aquí', 'as-opcion', function () { quitarTemporales(); formulario(texto); }));
    opciones(fila, bs);
  }
  function waBoton(texto, etiqueta) {
    const a = el('a', 'as-opcion as-wa');
    a.href = waEnlace('Hola DAVIERCELL, tengo una pregunta' + (texto && motor.intencion(texto) !== 'humano' ? ': ' + texto : '.'));
    a.target = '_blank';
    a.rel = 'noopener';
    a.appendChild(ico(ICO_WA));
    a.appendChild(document.createTextNode(' ' + (etiqueta || 'WhatsApp')));
    return a;
  }

  // ---------- IA (Cloudflare Workers AI, por la funcion "asistente-ia" de Supabase) ----------
  // Solo entra cuando el motor no supo o dudo, y para la charla (hola, gracias, chao).
  // Se le manda solo texto PUBLICO: lo que sabe y la pagina. Los productos y sus precios los busca la funcion
  // en la base, y la funcion bloquea toda cifra que no venga de ahi. Si no esta segura, pasa a WhatsApp.
  // Si falla, se acaba el cupo o demora, devuelve null y el chat sigue con el motor de siempre (el cliente no nota nada).
  const IA_URL = SUPABASE_URL + '/functions/v1/asistente-ia';
  const IA_EN_PAGINA = true;    // ENCENDIDA 2026-12-20 (aprobada por Davier). Topes por dia y por persona en el SQL 27;
                                // para apagarla sin publicar: update asistente_ia_ajustes set activo = false where id = 1;
  const IA_ESPERA = 15000;
  let iaFallo = null;           // por que no contesto la IA (para la barra del modo prueba)
  let iaIntentos = [];          // que le paso a cada motor de Cloudflare (solo llega en la prueba del panel)
  function iaModelo() {
    if (PRUEBA) { try { return prueba && prueba.ia ? prueba.ia() : null; } catch (e) { return null; } }
    return IA_EN_PAGINA ? '' : null;
  }
  async function preguntarIA(texto, r, rp, q, codigos) {
    iaFallo = null;
    iaIntentos = [];
    const modelo = iaModelo();
    if (modelo === null) return null;
    const frags = [];
    ((r && r.lista) || []).filter(function (x) { return x.puntaje >= 0.15; }).slice(0, 3).forEach(function (x) {
      frags.push({ fuente: 'Lo que sabe: ' + x.k.pregunta, texto: x.k.respuesta });
    });
    ((rp && rp.lista) || []).filter(function (x) { return x.puntaje >= 0.15; }).slice(0, 4).forEach(function (x) {
      frags.push({ fuente: lugarPagina(x.k), texto: extracto(x.k.respuesta, texto, 600) });
    });
    // las ultimas frases de la conversacion (sin la pregunta de ahora), para que entienda "y ese cuanto dura?"
    const hist = historial.slice(0, -1).filter(function (m) { return m.de === 'yo' || m.de === 'bot'; }).slice(-4)
      .map(function (m) { return { de: m.de, t: String(m.t || '').slice(0, 300) }; });
    const cuerpo = { pregunta: texto, fragmentos: frags, historial: hist, q: q || '', codigos: codigos || [] };
    const cab = { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY };
    if (PRUEBA) {
      cuerpo.prueba = true;
      cuerpo.modelo = modelo;
      let tk = null;
      try { tk = prueba.token ? await prueba.token() : null; } catch (e) { tk = null; }
      if (!tk) { iaFallo = 'no_admin'; return null; }
      cab.Authorization = 'Bearer ' + tk;
    }
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const reloj = ctl ? setTimeout(function () { ctl.abort(); }, IA_ESPERA) : null;
    try {
      const res = await fetch(IA_URL, { method: 'POST', headers: cab, body: JSON.stringify(cuerpo), signal: ctl ? ctl.signal : undefined });
      const j = await res.json().catch(function () { return null; });
      if (j && (j.accion === 'responder' || j.accion === 'whatsapp')) return j;
      iaFallo = (j && j.motivo) || 'http_' + res.status;
      // en la prueba del panel la funcion dice que le paso a cada motor (asi se ve el error real de Cloudflare)
      iaIntentos = j && Array.isArray(j.intentos) ? j.intentos : [];
    } catch (e) { iaFallo = 'red'; }
    finally { if (reloj) clearTimeout(reloj); }
    return null;
  }
  function contestarIA(texto, ia, prods) {
    ultimoOrigen = { tipo: 'ia', ia: ia };
    if (ia.accion === 'whatsapp') return function () { pasarWhatsappIA(texto); };
    return function () {
      const cods = (ia.fuentes || []).map(function (f) { return f.codigo; }).filter(Boolean);
      const tarj = (prods || []).filter(function (p) { return cods.indexOf(p.codigo) >= 0; });
      const fila = mensaje('bot', ia.texto, tarj.length ? { productos: tarj } : null);
      if (ia.tipo === 'respuesta' || ia.tipo === 'general') sirvio(fila, function () { return texto; });
      // "no tengo esa informacion" (otra empresa, otro tema): lo dice con honestidad, queda anotado y puede preguntarle a un asesor
      if (ia.tipo === 'fuera') { opciones(fila, [waBoton(texto, 'Preguntarle a un asesor')]); anotarNoSupo(texto, 'no_supo'); }
    };
  }
  // Cuando la IA no esta segura: se pasa a WhatsApp con un mensaje humano, con la pregunta ya escrita
  const FRASES_WA = [
    'Esa prefiero confirmártela con el equipo para darte el dato exacto 👌 Toca el botón y te dejo la pregunta lista en WhatsApp.',
    'Buena pregunta. Para no darte un dato a medias, la confirmo con un asesor: toca aquí y te dejo el mensaje listo en WhatsApp.',
    'Déjame confirmarlo con el equipo para responderte con precisión. Te dejo la pregunta lista en WhatsApp, solo dale enviar.'
  ];
  let fraseWa = Math.floor(Math.random() * FRASES_WA.length);
  function pasarWhatsappIA(texto) {
    fraseWa = (fraseWa + 1) % FRASES_WA.length;
    const fila = mensaje('bot', FRASES_WA[fraseWa]);
    opciones(fila, [
      waBoton(texto, 'Continuar por WhatsApp'),
      boton('Prefiero dejarla aquí', 'as-opcion as-sec', function () { quitarTemporales(); formulario(texto); })
    ]);
    anotarNoSupo(texto, 'no_supo');
  }
  const IA_MOTIVOS = {
    sin_json: 'contestó en un formato raro', json_roto: 'contestó en un formato raro', vacia: 'no dijo nada',
    no_segura: 'dijo que no tiene esa información', sin_fuente: 'no dijo de qué parte de la página lo sacó',
    enlace: 'quiso poner un enlace', cifra_inventada: 'puso una cifra que no está en la página, y se bloqueó',
    precio_sin_producto: 'habló de precios sin un producto de la tienda, y se bloqueó'
  };
  const IA_FALLOS = {
    faltan_llaves: 'La IA todavía no está conectada: faltan las llaves de Cloudflare en Supabase.',
    no_admin: 'La IA de prueba solo funciona con tu sesión de administrador (vuelve a entrar al panel).',
    ia_no_contesto: 'Ningún motor de Cloudflare contestó bien (mira abajo el motivo de cada uno): siguió el motor de siempre.',
    ia_cupo: 'Se acabó el cupo gratis de Cloudflare de hoy (vuelve a las 7 p. m. de Colombia): siguió el motor de siempre.',
    ia_demora: 'Cloudflare tardó demasiado en contestar: siguió el motor de siempre.',
    sin_permiso: 'En la página la IA está apagada o llegó al tope del día (SQL 27): siguió el motor de siempre.',
    red: 'No se pudo hablar con la función de la IA (¿ya está desplegada en Supabase?): siguió el motor de siempre.'
  };

  // Lo que le paso a un motor de Cloudflare, en palabras (lo manda la funcion en la prueba del panel)
  function porQueMotor(m) {
    if (IA_MOTIVOS[m]) return IA_MOTIVOS[m];
    if (m === 'cupo') return 'cupo del día agotado';
    if (m === 'demora' || m === 'no_contesto') return 'no contestó a tiempo';
    if (m === 'sin_texto') return 'contestó vacío';
    if (m === 'red') return 'no se pudo conectar con Cloudflare';
    if (m === 'http_401' || m === 'http_403') return 'Cloudflare rechazó el token (' + m.slice(5) + '): hay que crear uno nuevo';
    if (m === 'http_400' || m === 'http_404') return 'Cloudflare no reconoce ese modelo o la cuenta (' + m.slice(5) + ')';
    return m || 'falló';
  }

  // ---------- modo prueba (panel): de donde salio la respuesta y botones para corregirla ----------
  function nombreModelo(m) {
    const n = String(m || '').split('/').pop();
    return n.indexOf('gemma') === 0 ? 'Gemma 4' : n.indexOf('mistral') === 0 ? 'Mistral Small' : n.indexOf('llama-3.3') === 0 ? 'Llama 70B' : n.indexOf('llama-4') === 0 ? 'Llama 4 Scout' : n.indexOf('llama') === 0 ? 'Llama 8B' : n || 'IA';
  }
  function barraPrueba(texto, o) {
    if (iaFallo && o && o.tipo === 'intencion' && o.nombre !== 'humano') o = { tipo: 'intencion', nombre: 'charla' };
    if (!o || (o.tipo === 'intencion' && o.nombre !== 'humano' && o.nombre !== 'ayuda' && o.nombre !== 'falla' && o.nombre !== 'charla')) return;
    const caja = el('div', 'as-prueba-barra');
    let dice = '';
    let corregir = null;
    if (o.tipo === 'saber') { dice = 'Respondió con «' + o.k.pregunta + '» (de «Lo que sabe»).'; corregir = o.k; }
    else if (o.tipo === 'pagina') dice = 'Respondió con el texto de la página: ' + lugarPagina(o.k) + '. Si quieres una respuesta más clara, enséñasela.';
    else if (o.tipo === 'duda') dice = 'No estuvo seguro y le ofreció opciones al cliente.';
    else if (o.tipo === 'tienda') dice = o.n ? 'Encontró ' + o.n + ' producto(s) en la tienda.' : 'Responde lo que ves arriba.';
    else if (o.tipo === 'ia' && o.ia.accion === 'responder') {
      const usadas = (o.ia.fuentes || []).map(function (f) { return f.fuente; });
      dice = o.ia.tipo === 'general' ? 'Respondió la IA (' + nombreModelo(o.ia.modelo) + ') con conocimiento general (no es información de la página). Si quieres que lo diga siempre así, enséñaselo.'
        : o.ia.tipo === 'fuera' ? 'La IA (' + nombreModelo(o.ia.modelo) + ') dijo con honestidad que no tiene esa información (otra empresa u otro tema) y ofreció un asesor.'
          : 'Respondió la IA (' + nombreModelo(o.ia.modelo) + ')' + (usadas.length ? ' con: ' + usadas.join(' · ') + '.' : ', como charla.') + ' Si quieres que lo diga siempre así, enséñaselo.';
    }
    else if (o.tipo === 'ia') dice = 'La IA (' + nombreModelo(o.ia.modelo) + ') no estuvo segura (' + (IA_MOTIVOS[o.ia.motivo] || o.ia.motivo || '') + ') y pasó al cliente a WhatsApp con un mensaje amable.';
    else if (o.tipo === 'intencion') dice = 'Respuesta fija (' + (o.nombre === 'humano' ? 'pide un asesor' : o.nombre === 'falla' ? 'cuenta una falla sin decir cuál' : o.nombre === 'charla' ? 'saludo, gracias o despedida' : 'pide ayuda sin decir el tema') + ').';
    else dice = 'No lo sabe: el cliente vería este mensaje y podría escribirte o dejarte la pregunta.';
    // en el panel no esta la tienda: se explica que en la pagina primero la revisa
    if (tiendaVacia) dice = 'En la página primero busca «' + tiendaVacia + '» en la tienda y, si lo encuentra, muestra los productos. Si no lo encuentra: ' + dice.charAt(0).toLowerCase() + dice.slice(1);
    caja.appendChild(el('p', '', dice));
    // cadena de motores: cuales fallaron antes del que contesto
    const intentos = o.tipo === 'ia' && Array.isArray(o.ia.intentos) ? o.ia.intentos : [];
    if (intentos.length) caja.appendChild(el('p', '', 'Antes probó: ' + intentos.map(function (x) { return nombreModelo(x.modelo) + ' (' + porQueMotor(x.motivo) + ')'; }).join(' · ') + '.'));
    if (iaFallo && o.tipo !== 'ia') {
      caja.appendChild(el('p', '', IA_FALLOS[iaFallo] || ('La IA no contestó (' + iaFallo + '): siguió el motor de siempre.')));
      if (iaIntentos.length) caja.appendChild(el('p', '', 'Qué pasó con cada motor: ' + iaIntentos.map(function (x) { return nombreModelo(x.modelo) + ' (' + porQueMotor(x.motivo) + ')'; }).join(' · ') + '.'));
    }
    // lo que dijo cada motor que no paso la revision (para afinarlos)
    intentos.concat(iaIntentos).filter(function (x) { return x && x.crudo; }).forEach(function (x) {
      const d = el('details', 'as-prueba-crudo');
      d.appendChild(el('summary', '', 'Ver lo que contestó ' + nombreModelo(x.modelo) + ' (no pasó la revisión)'));
      d.appendChild(el('pre', '', x.crudo));
      caja.appendChild(d);
    });
    if (o.tipo === 'ia' && o.ia.crudo) {
      const d = el('details', 'as-prueba-crudo');
      d.appendChild(el('summary', '', 'Ver lo que contestó la IA, tal cual'));
      d.appendChild(el('pre', '', o.ia.crudo));
      caja.appendChild(d);
    }
    const acc = el('div', 'as-prueba-acc');
    if (corregir && prueba.editar) acc.appendChild(boton('Corregir esta respuesta', 'as-opcion', function () { prueba.editar(corregir, texto); }));
    if (prueba.ensenar) acc.appendChild(boton(corregir ? 'Enseñarle otra respuesta' : 'Enseñarle la respuesta', 'as-opcion', function () { prueba.ensenar(texto); }));
    caja.appendChild(acc);
    lista.appendChild(caja);
    bajar();
  }

  // ---------- dejar la pregunta a un asesor ----------
  function formulario(texto) {
    const f = el('form', 'as-form');
    f.id = 'as-form';
    f.noValidate = true;
    const t1 = el('label', 'as-etq', 'Tu pregunta');
    const preg = el('textarea', 'as-in');
    preg.name = 'pregunta';
    preg.maxLength = 500;
    preg.rows = 3;
    preg.value = motor.intencion(texto) === 'humano' ? '' : (texto || '');
    preg.placeholder = 'Escribe aquí lo que necesitas saber';
    t1.appendChild(preg);
    const t2 = el('label', 'as-etq', 'Tu nombre (opcional)');
    const nom = el('input', 'as-in');
    nom.name = 'nombre';
    nom.maxLength = 60;
    nom.autocomplete = 'given-name';
    t2.appendChild(nom);
    const t3 = el('label', 'as-etq', 'Celular (opcional, si prefieres que te respondamos por WhatsApp)');
    const cel = el('input', 'as-in');
    cel.name = 'celular';
    cel.type = 'tel';
    cel.inputMode = 'numeric';
    cel.maxLength = 16;
    cel.autocomplete = 'tel-national';
    cel.placeholder = '3XX XXX XXXX';
    t3.appendChild(cel);
    const nota = el('p', 'as-nota');
    nota.appendChild(document.createTextNode('Usamos tu pregunta (y tu nombre y celular, si los escribes) solo para responderte. Se borra sola a los 3 meses. Responsable: DAVIERCELL. '));
    const priv = el('a', '', 'Política de privacidad ›');
    priv.href = '/privacidad';
    priv.dataset.seccion = 'privacidad';
    nota.appendChild(priv);
    const aut = el('label', 'as-autoriza');
    const caja = el('input');
    caja.type = 'checkbox';
    caja.name = 'autoriza';
    aut.appendChild(caja);
    aut.appendChild(el('span', '', 'Autorizo el tratamiento de mis datos para responder mi pregunta.'));
    const error = el('p', 'as-error');
    error.hidden = true;
    error.setAttribute('role', 'alert');
    const enviar = el('button', 'as-mandar', 'Enviar a un asesor');
    enviar.type = 'submit';
    [t1, t2, t3, nota, aut, error, enviar].forEach(function (n) { f.appendChild(n); });
    lista.appendChild(f);
    bajar();
    (preg.value ? nom : preg).focus({ preventScroll: true });

    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      error.hidden = true;
      const pregunta = preg.value.replace(/\s+/g, ' ').trim();
      const celular = cel.value.replace(/[^0-9]/g, '').replace(/^57(?=3[0-9]{9}$)/, '');
      let falla = null;
      if (pregunta.length < 2) falla = ERRORES.asis_pregunta;
      else if (celular && !/^3[0-9]{9}$/.test(celular)) falla = ERRORES.asis_celular;
      else if (!caja.checked) falla = ERRORES.asis_autoriza;
      if (falla) { error.textContent = falla; error.hidden = false; return; }
      if (PRUEBA) {
        f.remove();
        mensaje('bot', '(Prueba: no se envió nada.) En la página, aquí el cliente recibe un número (A-0001) y su pregunta te llega a «Preguntas sin responder». Cuando la respondas, le aparece en este chat.', null, true);
        return;
      }
      enviar.disabled = true;
      enviar.textContent = 'Enviando…';
      let numero = null;
      let clave = null;
      try {
        const r = await fetch(API + 'rpc/asistente_preguntar', {
          method: 'POST',
          headers: CAB,
          body: JSON.stringify({ p_token: token(), p_pregunta: pregunta, p_conversacion: resumen(), p_nombre: nom.value.trim(), p_celular: celular || null, p_autoriza: true })
        });
        const j = await r.json().catch(function () { return null; });
        if (r.ok && typeof j === 'string') numero = j;
        else clave = j && j.message && ERRORES[j.message] ? j.message : 'red';
      } catch (err) { clave = 'red'; }
      if (!numero) {
        enviar.disabled = false;
        enviar.textContent = 'Enviar a un asesor';
        error.textContent = ERRORES[clave] || 'No pudimos enviar tu pregunta (revisa tu conexión). Si prefieres, escríbenos por WhatsApp.';
        error.hidden = false;
        if (!f.querySelector('.as-wa')) f.appendChild(waBoton(pregunta));
        return;
      }
      f.remove();
      pendientes.push({ n: numero, t: Date.now() });
      guardar(K_PEND, pendientes);
      mensaje('bot', 'Listo, tu pregunta quedó con el número ' + numero + '. Un asesor te responde aquí mismo: si cierras la página, vuelve luego y abre este chat.' +
        (celular ? ' También podemos escribirte al ' + celular.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1 $2 $3') + '.' : '') + '\n\n¿Es urgente? Escríbenos por WhatsApp.',
        { wa: 'Hola DAVIERCELL, le dejé esta pregunta al asistente (' + numero + '): ' + pregunta });
      document.dispatchEvent(new CustomEvent('daviercell:form-ok', { detail: { form: 'asistente', lead: !!celular } }));
      programar();
    });
  }
  // Ultimos mensajes, para que el asesor entienda el contexto (max 3000 letras)
  function resumen() {
    let out = '';
    historial.slice(-10).forEach(function (m) {
      out += (m.de === 'yo' ? 'Cliente: ' : m.de === 'asesor' ? 'Asesor: ' : 'Asistente: ') + m.t.replace(/\s+/g, ' ').slice(0, 400) + '\n';
    });
    return out.slice(-3000);
  }

  // ---------- respuestas del asesor ----------
  async function revisar() {
    if (revisando || !pendientes.length) return;
    let t = null;
    try { t = localStorage.getItem(K_TOKEN); } catch (e) { return; }
    if (!t) return;
    revisando = true;
    try {
      const r = await fetch(API + 'rpc/asistente_respuestas', { method: 'POST', headers: CAB, body: JSON.stringify({ p_token: t }) });
      if (!r.ok) return;
      const filas = await r.json();
      if (!Array.isArray(filas) || !filas.length) return;
      filas.forEach(function (f) {
        const m = { de: 'asesor', h: Date.now(), t: 'Sobre tu pregunta ' + f.numero + ' («' + String(f.pregunta || '').slice(0, 120) + '»):\n\n' + f.respuesta };
        anotar(m);
        if (construido) pintar(m);
        pendientes = pendientes.filter(function (p) { return p.n !== f.numero; });
      });
      guardar(K_PEND, pendientes);
      if (!abierto) {
        aviso.textContent = String(Number(aviso.textContent || 0) + filas.length);
        aviso.hidden = false;
        burbuja.setAttribute('aria-label', 'Abrir el asistente: tienes ' + aviso.textContent + ' respuesta(s) nueva(s)');
        burbuja.classList.add('as-nuevo');
      }
    } catch (e) { /* sin internet: se intenta luego */ } finally { revisando = false; }
    programar();
  }
  function programar() {
    clearTimeout(reloj);
    if (!pendientes.length) return;
    reloj = setTimeout(function () {
      if (document.visibilityState === 'visible') revisar();
      else programar();
    }, abierto ? CADA_ABIERTO : CADA_CERRADO);
  }

  // ---------- abrir y cerrar ----------
  function abrir() {
    construir();
    abierto = true;
    panel.hidden = false;
    burbuja.setAttribute('aria-expanded', 'true');
    burbuja.classList.add('as-activa');
    document.documentElement.classList.add('as-abierto');
    aviso.hidden = true;
    aviso.textContent = '';
    burbuja.classList.remove('as-nuevo');
    burbuja.setAttribute('aria-label', 'Cerrar el asistente');
    requestAnimationFrame(function () { panel.classList.add('visible'); });
    // dejo la pagina abierta y volvio despues de 30 min: conversacion nueva
    if (conversacionVencida()) { pararVoz(); historial = soloAsesor(historial); guardarConversacion(); pintarHistorial(); }
    bajar();
    bienvenida();
    campo.focus({ preventScroll: true });
    cargarConocimiento();
    if (pendientes.length) revisar();
  }
  function cerrar() {
    if (!abierto) return;
    abierto = false;
    pararVoz();
    panel.classList.remove('visible');
    panel.hidden = true;
    burbuja.setAttribute('aria-expanded', 'false');
    burbuja.setAttribute('aria-label', 'Abrir el asistente de DAVIERCELL');
    burbuja.classList.remove('as-activa');
    document.documentElement.classList.remove('as-abierto');
    if (document.activeElement && panel.contains(document.activeElement)) burbuja.focus({ preventScroll: true });
    programar();
  }
  // Boton de la cabecera: empieza de cero (las preguntas enviadas a un asesor siguen llegando aqui)
  function borrarConversacion() {
    pararVoz();
    quitarTemporales();
    historial = [];
    guardarConversacion();
    pintarHistorial();
    bienvenida();
    if (!esCelular()) campo.focus({ preventScroll: true });
  }

  // Modo prueba: el panel monta el chat dentro de "contenedor"
  // opciones: { conocimiento: () => filas de Lo que sabe, ensenar(pregunta), editar(k, pregunta) }
  function montar(contenedor, opciones) {
    prueba = Object.assign({}, opciones, { contenedor: contenedor });
    if (construido) { if (panel.parentNode !== contenedor) contenedor.appendChild(panel); return; }
    construir();
    abierto = true;
    cargarPaginaPrueba();
  }

  function iniciar() {
    if (!motor) return;
    if (PRUEBA) {
      window.DC_ASISTENTE_PRUEBA = { montar: montar, preguntar: function (t) { preguntar(t); }, depurar: depurar };
      return;
    }
    crearBurbuja();
    // Si dejo preguntas, revisa al rato de entrar (no al instante, para no frenar la carga de la pagina)
    if (pendientes.length) setTimeout(revisar, 4000);
    guardar(K_PEND, pendientes);
  }
  // depurar(texto): que encontro en lo guardado y en la pagina, con puntajes (para revisar desde la consola)
  async function depurar(texto) {
    await cargarConocimiento();
    const resumir = function (r) { return r ? { nivel: r.nivel, palabras: r.palabras, lista: r.lista.slice(0, 3).map(function (x) { return x.k.pregunta + ' = ' + x.puntaje + (x.frase ? ' (frase)' : ''); }) } : null; };
    return { guardado: resumir(buscador && buscador.buscar(texto)), pagina: resumir(paginaLista().buscar(texto)), tienda: motor.buscarEnTienda(texto, buscador && buscador.buscar(texto)) };
  }
  if (!PRUEBA) window.DC_ASISTENTE = { abrir: abrir, cerrar: cerrar, preguntar: function (t) { abrir(); preguntar(t); }, depurar: depurar };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
