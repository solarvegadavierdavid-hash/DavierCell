// SUPABASE_URL y SUPABASE_KEY vienen de supabase-config.js

async function enviarASupabase(datos) {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/formularios`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify(datos)
    });
    if (!response.ok) {
      console.error('Supabase respondió', response.status, await response.text());
    }
    return response.ok;
  } catch (err) {
    console.error('Error Supabase:', err);
    return false;
  }
}

// =============================================
// CONTENIDO: condiciones y faqs estan en contenido.js (se carga antes que este archivo)
// =============================================
const condiciones = (window.DC_CONTENIDO && window.DC_CONTENIDO.condiciones) || {};
const faqs = (window.DC_CONTENIDO && window.DC_CONTENIDO.faqs) || [];

// =============================================
// RENDER DE LISTAS
// =============================================

// Respuesta con puntos ("<br>• ...") = parrafo + lista
function respuestaFaq(r) {
  const [texto, ...puntos] = r.split('<br><br>• ');
  if (!puntos.length) return '<p>' + r + '</p>';
  const items = puntos.join('<br>• ').split('<br>• ').map(l => '<li>' + l + '</li>').join('');
  return '<p>' + texto + '</p><ul class="faq-lista">' + items + '</ul>';
}
const listaFaq = document.getElementById("lista-faq");
if (listaFaq) {
  faqs.forEach((faq, index) => {
    listaFaq.innerHTML += `
      <div class="faq-item" data-faq="${index}">
        <div class="faq-pregunta">
          <span>${faq.pregunta}</span>
          <span class="faq-mas">+</span>
        </div>
        <div class="faq-respuesta oculto" id="faq-${index}">
          ${respuestaFaq(faq.respuesta)}
        </div>
      </div>
    `;
  });
}

// =============================================
// NAVEGACIÓN
// =============================================

// Cada seccion tiene su propia direccion (Netlify la sirve con index.htm, ver _redirects).
// Titulo y descripcion propios: es lo que Google muestra en cada acceso directo.
const RUTAS = {
  inicio: { ruta: '/', titulo: 'DAVIERCELL | Reparación de Celulares y Tienda en Cartagena',
    descripcion: 'Servicio técnico de celulares en Cartagena: microelectrónica, pantallas, baterías y software. Tienda en línea 24/7 de accesorios y tecnología con envíos.' },
  servicios: { ruta: '/servicios', titulo: 'Servicios de reparación de celulares en Cartagena | DAVIERCELL',
    descripcion: 'Pantallas, baterías, puertos de carga, daños por humedad, software y microsoldadura. Diagnóstico y garantía en Cartagena de Indias.' },
  tienda: { ruta: '/tienda', titulo: 'Tienda de accesorios para celular | DAVIERCELL',
    descripcion: 'Audífonos, cargadores, cables, relojes inteligentes y más. Retiro gratis en el taller y envíos a toda Colombia; compra por WhatsApp.' },
  tecnico: { ruta: '/tecnico', titulo: 'Sobre el técnico | DAVIERCELL',
    descripcion: 'Conoce a Davier, técnico en reparación de celulares y microelectrónica con más de 5 años de experiencia en Cartagena.' },
  condiciones: { ruta: '/condiciones', titulo: 'Condiciones del servicio técnico | DAVIERCELL',
    descripcion: 'Revisión y presupuesto, pago, garantía, equipos abandonados y demás condiciones del servicio técnico de DAVIERCELL.' },
  pqrs: { ruta: '/pqrs', titulo: 'PQRS: peticiones, quejas y reclamos | DAVIERCELL',
    descripcion: 'Radica una petición, queja, reclamo o sugerencia y revisa las preguntas frecuentes del servicio técnico DAVIERCELL.' },
  privacidad: { ruta: '/privacidad', titulo: 'Política de privacidad y tratamiento de datos | DAVIERCELL',
    descripcion: 'Cómo DAVIERCELL recoge, usa y protege tus datos personales, conforme a la Ley 1581 de 2012.' },
  vender: { ruta: '/vender', titulo: 'Vende tu celular o accesorio en consignación | DAVIERCELL',
    descripcion: 'Trae a DAVIERCELL el celular, la tablet o el accesorio que ya no usas: lo revisamos, lo publicamos en nuestra tienda y te pagamos cuando se venda. Cartagena.' },
  app: { ruta: '/app', titulo: 'Instala la app de DAVIERCELL | Tienda en tu celular',
    descripcion: 'Instala gratis la app de DAVIERCELL en Android o iPhone: abre directo en la tienda, carga más rápido y casi no ocupa espacio.' },
  calificaciones: { ruta: '/calificaciones', canonica: '/', titulo: 'Calificaciones de clientes | DAVIERCELL',
    descripcion: 'Opiniones y calificaciones de clientes del servicio técnico DAVIERCELL en Cartagena.' }
};
const DOMINIO = 'https://daviercell.com';

function seccionDeRuta(ruta) {
  const limpia = (ruta || '/').replace(/\/+$/, '') || '/';
  return Object.keys(RUTAS).find(id => RUTAS[id].ruta === limpia) || 'inicio';
}

// Titulo, descripcion y direccion canonica de la seccion visible
function ponerDatosDePagina(id) {
  const d = RUTAS[id] || RUTAS.inicio;
  document.title = d.titulo;
  const desc = document.querySelector('meta[name="description"]');
  if (desc) desc.setAttribute('content', d.descripcion);
  let canon = document.querySelector('link[rel="canonical"]');
  if (!canon) { canon = document.createElement('link'); canon.rel = 'canonical'; document.head.appendChild(canon); }
  canon.href = DOMINIO + (d.canonica || d.ruta);
}

// opciones.historial: 'agregar' (por defecto, al navegar) o 'ninguno' (al abrir la pagina o al usar Atras)
function mostrarSeccion(idSeccion, opciones) {
  const historial = (opciones && opciones.historial) || 'agregar';
  const pedida = idSeccion;
  // tema.js marco la seccion de la direccion para el primer pintado; desde aqui manda app.js
  document.documentElement.removeAttribute('data-ruta');
  const secciones = document.querySelectorAll('section');
  secciones.forEach(sec => { sec.classList.add('oculto'); });

  // Si el destino es un bloque dentro de una seccion (ej. #calificaciones dentro de Inicio),
  // se muestra su seccion y luego se baja hasta el bloque.
  let seccionActiva = document.getElementById(idSeccion);
  let bloque = null;
  if (seccionActiva && seccionActiva.tagName !== 'SECTION') {
    bloque = seccionActiva;
    seccionActiva = bloque.closest('section');
    idSeccion = seccionActiva ? seccionActiva.id : idSeccion;
  }
  if (seccionActiva) { seccionActiva.classList.remove('oculto'); }
  // La seccion visible queda marcada en <body> (la tienda, por ejemplo, oculta el boton de tema)
  document.body.dataset.vista = idSeccion;

  const enlacesNav = document.querySelectorAll('nav a');
  enlacesNav.forEach(enlace => {
    enlace.classList.remove('activo');
    if (enlace.dataset.seccion === idSeccion) { enlace.classList.add('activo'); }
  });

  const nav = document.getElementById('nav-menu');
  if (nav) nav.classList.remove('nav-abierto');

  // Direccion propia en la barra del navegador (solo en la web; abierto como archivo no se puede)
  const datos = RUTAS[pedida] ? pedida : idSeccion;
  ponerDatosDePagina(datos);
  if (historial === 'agregar' && RUTAS[datos] && /^https?:$/.test(location.protocol) && location.pathname !== RUTAS[datos].ruta) {
    history.pushState({ seccion: datos }, '', RUTAS[datos].ruta);
  }

  if (bloque) bloque.scrollIntoView({ behavior: 'smooth', block: 'start' });
  else window.scrollTo({ top: 0, behavior: 'smooth' });
  document.dispatchEvent(new CustomEvent('daviercell:seccion', { detail: { id: idSeccion } }));
}

function toggleMenu() {
  const nav = document.getElementById('nav-menu');
  nav.classList.toggle('nav-abierto');
}

function toggleFaq(index) {
  const respuesta = document.getElementById(`faq-${index}`);
  respuesta.classList.toggle('oculto');
}

// =============================================
// CONDICIONES
// =============================================

// Iconos propios (dibujados, no emojis) para los paneles de Condiciones: el texto sigue escrito con
// emojis en "condiciones" y aqui se cambian por un dibujo de trazo con relleno suave, en un cuadrito.
// Tono: ok (verde) = lo que si se hace, no (rojo) = lo que no, aviso (ambar) = atencion; sin tono = azul.
const ICONOS_COND = {
  '⭐': ['', '<path class="suave" d="m12 3.2 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.5l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>'],
  '🔁': ['', '<path d="M4 11a7 7 0 0 1 12.2-4.6L18 8"/><path d="M18 4v4h-4"/><path d="M20 13a7 7 0 0 1-12.2 4.6L6 16"/><path d="M6 20v-4h4"/>'],
  '🔄': ['aviso', '<path d="M4 11a7 7 0 0 1 12.2-4.6L18 8"/><path d="M18 4v4h-4"/><path d="M20 13a7 7 0 0 1-12.2 4.6L6 16"/><path d="M6 20v-4h4"/>'],
  '📱': ['', '<rect class="suave" x="6.5" y="2.5" width="11" height="19" rx="2.4"/><path d="M10.5 18.5h3"/>'],
  '💻': ['', '<rect class="suave" x="4" y="5" width="16" height="10.5" rx="1.6"/><path d="M2.5 19h19"/>'],
  '💵': ['ok', '<rect class="suave" x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>'],
  '📅': ['', '<rect class="suave" x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h2M14 14h2M8 17h2"/>'],
  '⚠️': ['aviso', '<path class="suave" d="M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.2"/><circle class="relleno" cx="12" cy="16.8" r="1"/>'],
  '💰': ['aviso', '<path class="suave" d="M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.2"/><circle class="relleno" cx="12" cy="16.8" r="1"/>'],
  '♻️': ['ok', '<path class="suave" d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19c3-4 6-7 10-9.5"/>'],
  '🔌': ['', '<path d="M9 3v4M15 3v4"/><path class="suave" d="M6.5 7h11v3.5a5.5 5.5 0 0 1-11 0z"/><path d="M12 16v5"/>'],
  '🛠️': ['', '<path class="suave" d="M14.7 6.3a4 4 0 0 0-5.3 5.3l-6 6a1.6 1.6 0 0 0 2.3 2.3l6-6a4 4 0 0 0 5.3-5.3l-2.4 2.4-2.3-.4-.4-2.3z"/>'],
  '🔧': ['', '<path class="suave" d="M14.7 6.3a4 4 0 0 0-5.3 5.3l-6 6a1.6 1.6 0 0 0 2.3 2.3l6-6a4 4 0 0 0 5.3-5.3l-2.4 2.4-2.3-.4-.4-2.3z"/>'],
  '✅': ['ok', '<circle class="suave" cx="12" cy="12" r="9"/><path d="m8 12.3 2.7 2.7L16 9.7"/>'],
  '🚫': ['no', '<circle class="suave" cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>'],
  '❌': ['no', '<circle class="suave" cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>'],
  '📞': ['', '<path class="suave" d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z"/><path d="M8.5 9h7M8.5 12h4.5"/>'],
  '🪪': ['', '<rect class="suave" x="2.5" y="5" width="19" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16c.6-1.6 1.7-2.3 3-2.3s2.4.7 3 2.3M14 10h4.5M14 13.5h3"/>'],
  '🎥': ['', '<rect class="suave" x="2.5" y="6.5" width="13" height="11" rx="2"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/>']
};
function iconoCond(e) {
  const d = ICONOS_COND[e];
  if (!d) return '';
  return '<span class="cd-ico' + (d[0] ? ' cd-ico-' + d[0] : '') + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + d[1] + '</svg></span>';
}
// Un parrafo del texto -> HTML: icono al inicio, el titulo del punto en negrita ("Titulo: texto" o
// primera linea sola) y las lineas que empiezan con "• " como lista.
function parrafoCond(p) {
  // Varias lineas seguidas que empiezan con icono (ej. medios de pago) = un punto por linea
  const partes = p.split('<br>');
  const conIcono = (l) => Object.keys(ICONOS_COND).some(k => l.startsWith(k));
  if (partes.length > 1 && partes.filter(conIcono).length > 1 && partes.every(conIcono)) return partes.map(parrafoCond).join('');
  let icono = '';
  const num = p.match(/^([0-9])\uFE0F?\u20E3\s*/);
  if (num) { icono = '<span class="cd-ico cd-num">' + num[1] + '</span>'; p = p.slice(num[0].length); }
  else {
    const clave = Object.keys(ICONOS_COND).find(k => p.startsWith(k));
    if (clave) { icono = iconoCond(clave); p = p.slice(clave.length).replace(/^[\uFE0F\s]+/, ''); }
  }
  const lineas = p.split('<br>');
  const vinetas = lineas.filter(l => l.startsWith('• ')).map(l => '<li>' + l.slice(2) + '</li>');
  let cabeza = lineas.filter(l => !l.startsWith('• '));
  let html;
  if (icono && vinetas.length && cabeza.length === 1) {
    html = '<strong>' + cabeza[0] + '</strong>';
  } else if (icono && cabeza.length > 1) {
    html = '<strong>' + cabeza[0] + '</strong><br>' + cabeza.slice(1).join('<br>');
  } else {
    html = cabeza.join('<br>');
    const dos = html.indexOf(': ');
    if (icono && dos > 0 && dos < 70) html = '<strong>' + html.slice(0, dos + 1) + '</strong>' + html.slice(dos + 1);
  }
  const lista = vinetas.length ? '<ul class="cd-lista">' + vinetas.join('') + '</ul>' : '';
  return icono ? '<div class="cd-punto">' + icono + '<div class="cd-txt"><p>' + html + '</p>' + lista + '</div></div>' : '<p>' + html + '</p>' + lista;
}

// Dos partes (2026-12-23): "Servicio tecnico" y "Tienda en linea". Un tema es de la tienda si su clave empieza
// con "tienda-"; cada parte tiene su lista, su detalle y su pestana. Un texto que empieza con "Pendiente." es un
// tema que Davier aun no escribe: sale como "En preparacion" (y el asistente no lo usa).
function parteDeCondicion(id) { return /^tienda-/.test(id || '') ? 'tienda' : 'taller'; }
function esCondicionPendiente(texto) { return /^Pendiente\./.test(String(texto || '').replace(/^\s+/, '')); }
function cambiarParte(parte, opciones) {
  const tab = document.getElementById('cd-tab-' + parte);
  if (!tab) return;
  document.querySelectorAll('#condiciones .cd-tab').forEach((b) => {
    const si = b === tab;
    b.setAttribute('aria-selected', si ? 'true' : 'false');
    b.tabIndex = si ? 0 : -1;
  });
  document.querySelectorAll('#condiciones .cd-parte').forEach((p) => { p.hidden = p.dataset.parte !== parte; });
  // La direccion recuerda la parte (para compartir el enlace), solo si se esta en /condiciones
  if (!(opciones && opciones.sinUrl) && location.pathname === '/condiciones' && /^https?:$/.test(location.protocol)) {
    history.replaceState(history.state, '', parte === 'tienda' ? '/condiciones?parte=tienda' : '/condiciones');
  }
}
// quieto = pintar sin cambiar la pestana que se ve (al cargar o al llegar los temas del panel)
function mostrarCondicion(id, sinMover, quieto) {
  // Lista de temas a la izquierda y detalle al lado: la lista ya no se oculta, se marca el tema activo
  const condicion = condiciones[id];
  const parte = parteDeCondicion(id);
  const caja = document.getElementById('cd-parte-' + parte);
  const detalle = caja ? caja.querySelector('.cd-detalle') : document.getElementById('detalle-condicion');
  if (!condicion || !detalle) return null;
  if (caja && caja.hidden && !quieto) cambiarParte(parte, { sinUrl: !!sinMover });
  (caja || document).querySelectorAll('.cond-item').forEach(b => {
    const activo = b.dataset.condicion === id;
    b.classList.toggle('activo', activo);
    b.setAttribute('aria-pressed', activo ? 'true' : 'false');
  });
  let cuerpo;
  if (esCondicionPendiente(condicion.texto)) {
    const resto = condicion.texto.replace(/^\s*Pendiente\.\s*/, '');
    cuerpo = '<div class="cd-pendiente"><span class="cd-pend-eti"><i class="fas fa-clock" aria-hidden="true"></i> En preparación</span>' +
      resto.split('<br><br>').map((p) => '<p>' + p + '</p>').join('') + '</div>';
  } else {
    cuerpo = condicion.texto.split('<br><br>').map(parrafoCond).join('');
  }
  detalle.innerHTML = `
    <div class="condicion-detalle">
      <h3>${condicion.titulo}</h3>
      ${cuerpo}
    </div>
  `;
  // En celular el detalle queda debajo de la lista: se baja hasta el
  if (!sinMover && window.matchMedia('(max-width: 899px)').matches) detalle.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return detalle;
}

// Temas de "Consulta por tema" editables desde el panel (SQL 28). La pagina trae los textos de fabrica
// (contenido.js) y, si la base tiene temas, los reemplaza: titulo, texto, foto, orden y cuales se ven.
// Una sola consulta por visita (se guarda 10 min en la sesion) y en un momento libre, para no frenar la carga.
// Si la tabla no existe, falla la red o viene vacia, se quedan los de fabrica: la seccion nunca queda en blanco.
// El texto llega como texto plano (renglones), se escapa y los renglones pasan a <br>: nada de HTML desde la base.
const K_COND_BASE = 'dc-condiciones-base';
function escaparCond(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
async function leerCondicionesBase() {
  try {
    const g = JSON.parse(sessionStorage.getItem(K_COND_BASE) || 'null');
    if (g && Date.now() - g.t < 600000 && Array.isArray(g.filas)) return g.filas;
  } catch (e) { /* sin sesion: se consulta */ }
  if (typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_KEY === 'undefined') return null;
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/condiciones_temas?select=clave,orden,titulo,texto,foto&activo=eq.true&order=orden.asc,clave.asc',
      { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY } });
    if (!r.ok) return null;
    const filas = await r.json();
    try { sessionStorage.setItem(K_COND_BASE, JSON.stringify({ t: Date.now(), filas: filas })); } catch (e) { /* sin sesion */ }
    return filas;
  } catch (e) { return null; }
}
function aplicarCondicionesBase(filas) {
  filas = (Array.isArray(filas) ? filas : []).filter((f) => f && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.clave || '') && f.titulo && f.texto);
  if (!filas.length) return false;
  let cambio = false;
  // Cada parte por separado: si la base tiene temas de esa parte, mandan ellos (titulo, texto, foto, orden y
  // cuales se ven); si no tiene ninguno, esa parte se queda con los de fabrica (contenido.js).
  ['taller', 'tienda'].forEach((parte) => {
    const caja = document.getElementById('cd-parte-' + parte);
    const menu = caja ? caja.querySelector('.condiciones-menu') : (parte === 'taller' ? document.querySelector('.condiciones-menu') : null);
    const suyas = filas.filter((f) => parteDeCondicion(f.clave) === parte);
    if (!menu || !suyas.length) return;
    cambio = true;
    const botones = {};
    menu.querySelectorAll('.cond-item').forEach((b) => { botones[b.dataset.condicion] = b; });
    Object.keys(condiciones).forEach((k) => { if (parteDeCondicion(k) === parte) delete condiciones[k]; });   // mismo objeto que lee el asistente
    suyas.forEach((f) => {
      condiciones[f.clave] = { titulo: escaparCond(f.titulo), texto: escaparCond(f.texto).replace(/\r?\n/g, '<br>') };
      let b = botones[f.clave];
      if (!b) {   // tema nuevo creado en el panel
        b = document.createElement('button');
        b.type = 'button'; b.className = 'cond-item'; b.setAttribute('aria-pressed', 'false'); b.dataset.condicion = f.clave;
        b.innerHTML = '<b class="cond-icono"><i class="fas fa-file-contract" aria-hidden="true"></i></b><strong class="cond-nombre"></strong><b class="cond-ir"><i class="fas fa-arrow-right" aria-hidden="true"></i></b>';
      }
      delete botones[f.clave];
      const nombre = b.querySelector('.cond-nombre');
      if (nombre) nombre.textContent = f.titulo;
      if (f.foto && /^cd-tema-[a-z]+\.webp$/.test(f.foto)) {
        let ico = b.querySelector('.cond-icono');
        if (ico && !ico.classList.contains('cond-foto')) { ico.className = 'cond-icono cond-foto'; ico.innerHTML = '<img width="160" height="160" alt="" loading="lazy" decoding="async">'; }
        const img = ico && ico.querySelector('img');
        if (img && img.getAttribute('src') !== '/img/' + f.foto) img.src = '/img/' + f.foto;
      }
      menu.appendChild(b);   // queda en el orden de la base
    });
    Object.keys(botones).forEach((k) => botones[k].remove());   // ocultos o borrados en el panel
    const activo = menu.querySelector('.cond-item[aria-pressed="true"]');
    const id = activo ? activo.dataset.condicion : (menu.querySelector('.cond-item') || { dataset: {} }).dataset.condicion;
    if (id && condiciones[id]) mostrarCondicion(id, true, true);
  });
  return cambio;
}
async function cargarCondicionesBase() {
  if (!document.querySelector('.condiciones-menu')) return;
  aplicarCondicionesBase(await leerCondicionesBase());
}

// =============================================
// FOTOS DE LA PAGINA CAMBIABLES DESDE EL ADMIN (SQL 29, tabla fotos_sitio)
// Cada foto cambiable lleva data-foto="clave" en el HTML. Si la clave tiene fila en la base, se pone esa
// foto (solo si viene de la carpeta sitio/ del almacen publico), su descripcion y su encuadre (object-position).
// Si no tiene fila, o la base falla, se queda la foto de fabrica. Lo ultimo que se supo se guarda en el
// navegador: al volver, la foto nueva sale de una vez; se pregunta otra vez a la base cada 10 minutos.
// =============================================
const K_FOTOS = 'dc-fotos-sitio';
function urlFotoValida(u) {
  if (typeof SUPABASE_URL === 'undefined' || typeof u !== 'string') return false;
  const base = SUPABASE_URL + '/storage/v1/object/public/daviercell/sitio/';
  return u.indexOf(base) === 0 && /^[A-Za-z0-9_-]+\.webp$/.test(u.slice(base.length));
}
function aplicarFotosSitio(filas) {
  const mapa = {};
  (Array.isArray(filas) ? filas : []).forEach(function (f) {
    if (f && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.clave || '') && urlFotoValida(f.url)) mapa[f.clave] = f;
  });
  document.querySelectorAll('img[data-foto]').forEach(function (img) {
    if (img.dataset.fotoOriginal === undefined) { img.dataset.fotoOriginal = img.getAttribute('src') || ''; img.dataset.altOriginal = img.getAttribute('alt') || ''; }
    const f = mapa[img.dataset.foto];
    const src = f ? f.url : img.dataset.fotoOriginal;
    if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    // la descripcion solo cambia en las fotos que la tienen (las decorativas siguen con alt="")
    img.alt = f && f.alt && img.dataset.altOriginal ? f.alt : img.dataset.altOriginal;
    img.style.objectPosition = f && /^\d{1,3}% \d{1,3}%$/.test(f.enfoque || '') ? f.enfoque : '';
  });
}
function leerFotosGuardadas() {
  try { const g = JSON.parse(localStorage.getItem(K_FOTOS) || 'null'); return g && Array.isArray(g.filas) ? g : null; } catch (e) { return null; }
}
async function cargarFotosSitio() {
  const g = leerFotosGuardadas();
  if (g && Date.now() - g.t < 600000) return;
  if (typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_KEY === 'undefined') return;
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/fotos_sitio?select=clave,url,alt,enfoque',
      { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY } });
    if (!r.ok && r.status !== 404) return;   // falla pasajera: se queda lo que ya habia
    const filas = r.ok ? await r.json() : [];  // 404 = la tabla aun no existe: fotos de fabrica
    try { localStorage.setItem(K_FOTOS, JSON.stringify({ t: Date.now(), filas: filas })); } catch (e) { /* sin almacenamiento */ }
    aplicarFotosSitio(filas);
  } catch (e) { /* sin red: se quedan las que hay */ }
}
// Lo guardado se aplica YA (antes de que se vea la pagina); la consulta va en un momento libre
(function () { const g = leerFotosGuardadas(); if (g && g.filas.length) aplicarFotosSitio(g.filas); })();
(window.requestIdleCallback || function (fn) { return setTimeout(fn, 1500); })(function () { cargarFotosSitio(); }, { timeout: 5000 });

function toggleTerminos() {
  const cuerpo = document.getElementById('cond-terminos-completos');
  const boton = document.getElementById('cond-leer');
  if (!cuerpo || !boton) return;
  const abrir = cuerpo.hidden;
  cuerpo.hidden = !abrir;
  boton.setAttribute('aria-expanded', abrir ? 'true' : 'false');
  boton.querySelector('.cond-leer-txt').textContent = abrir ? 'Ocultar términos' : 'Leer términos completos';
  if (abrir) cuerpo.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// =============================================
// FORMULARIOS
// =============================================

document.addEventListener('DOMContentLoaded', () => {
  const formAceptacion = document.getElementById('form-aceptacion');
  if (formAceptacion) {
    formAceptacion.addEventListener('submit', async (e) => {
      e.preventDefault();
      const boton = formAceptacion.querySelector('button[type="submit"]');
      boton.textContent = 'Enviando...';
      boton.disabled = true;

      const datos = {
        nombre: formAceptacion.querySelector('[name="nombre"]').value,
        identificacion: formAceptacion.querySelector('[name="identificacion"]').value,
        email: formAceptacion.querySelector('[name="email"]').value,
        whatsapp: formAceptacion.querySelector('[name="whatsapp"]').value,
        equipo: formAceptacion.querySelector('[name="equipo"]').value,
        acepta: formAceptacion.querySelector('[name="acepta"]:checked').value,
        tipo: 'aceptacion_terminos'
      };

      const ok = await enviarASupabase(datos);

      if (ok) {
        boton.textContent = '¡Enviado con éxito!';
        boton.style.backgroundColor = '#28a745';
        document.dispatchEvent(new CustomEvent('daviercell:form-ok', { detail: { form: 'aceptacion', lead: datos.acepta === 'acepto' } }));
        formAceptacion.reset();
        setTimeout(() => {
          boton.textContent = 'Enviar Formulario';
          boton.style.backgroundColor = '';
          boton.disabled = false;
        }, 3000);
      } else {
        boton.textContent = 'Error al enviar. Intenta de nuevo.';
        boton.style.backgroundColor = '#dc3545';
        boton.disabled = false;
      }
    });
  }

  const formPqrs = document.getElementById('form-pqrs');
  if (formPqrs) {
    formPqrs.addEventListener('submit', async (e) => {
      e.preventDefault();
      const boton = formPqrs.querySelector('button[type="submit"]');
      boton.textContent = 'Enviando...';
      boton.disabled = true;

      const datos = {
        nombre: (formPqrs.querySelector('[name="nombre"]')||{value:''}).value,
        email: (formPqrs.querySelector('[name="email"]')||{value:''}).value,
        celular: (formPqrs.querySelector('[name="celular"]')||{value:''}).value,
        rs: (formPqrs.querySelector('[name="rs"]')||{value:''}).value,
        mensaje: '[' + (formPqrs.querySelector('[name="tipo_solicitud"]:checked')||{value:''}).value + '] ' + (formPqrs.querySelector('[name="mensaje"]')||{value:''}).value,
        tipo: 'pqrs'
      };

      const ok = await enviarASupabase(datos);

      if (ok) {
        boton.textContent = '¡Enviado con éxito!';
        boton.style.backgroundColor = '#28a745';
        document.dispatchEvent(new CustomEvent('daviercell:form-ok', { detail: { form: 'pqrs' } }));
        formPqrs.reset();
        setTimeout(() => {
          boton.textContent = 'Enviar formulario';
          boton.style.backgroundColor = '';
          boton.disabled = false;
        }, 3000);
      } else {
        boton.textContent = 'Error al enviar. Intenta de nuevo.';
        boton.style.backgroundColor = '#dc3545';
        boton.disabled = false;
      }
    });
  }

  // Enlaces internos declarativos: <a data-seccion="privacidad"> abre esa seccion (sin onclick en linea)
  document.addEventListener('click', (e) => {
    const enlace = e.target.closest ? e.target.closest('[data-seccion]') : null;
    if (!enlace) return;
    e.preventDefault();
    mostrarSeccion(enlace.dataset.seccion);
    // Un enlace a Condiciones sin data-parte (ej. "Garantia de hasta 4 meses") es del servicio tecnico:
    // no se queda en la parte de la tienda que se vio antes
    if (enlace.dataset.seccion === 'condiciones' && !enlace.dataset.parte && typeof cambiarParte === 'function') cambiarParte('taller', { sinUrl: true });
  });

  // Resto de acciones declarativas (sin onclick en linea, para poder usar una politica de seguridad estricta)
  document.addEventListener('click', (e) => {
    const t = e.target.closest ? e.target.closest('[data-condicion], [data-accion], [data-faq], [data-calificar]') : null;
    if (!t) return;
    if (t.dataset.condicion) { mostrarCondicion(t.dataset.condicion); return; }
    if (t.dataset.faq !== undefined) { toggleFaq(parseInt(t.dataset.faq, 10)); return; }
    if (t.dataset.calificar) { calificar(parseInt(t.dataset.calificar, 10)); return; }
    const accion = t.dataset.accion;
    if (accion === 'menu') toggleMenu();
    else if (accion === 'terminos') toggleTerminos();
    else if (accion === 'ir-menu-condiciones') {
      e.preventDefault();
      const menu = document.querySelector('#condiciones .cd-parte:not([hidden]) .condiciones-menu') || document.querySelector('.condiciones-menu');
      if (menu) menu.scrollIntoView({ behavior: 'smooth' });
    }
    // Columna "Tu cuenta" del pie: el enlace lleva a /tienda si el script de la tienda o del carrito no esta
    else if (accion === 'cuenta') {
      const a = document.getElementById('mi-cuenta');
      if (a && window.DCCuenta && window.DCCuenta.activo()) { e.preventDefault(); a.click(); }
    } else if (accion === 'carrito') {
      if (window.DCCarrito) { e.preventDefault(); window.DCCarrito.abrir(); }
    } else if (accion === 'favoritos') {
      e.preventDefault();
      mostrarSeccion('tienda');
      if (window.DC_TIENDA && window.DC_TIENDA.favoritos) window.DC_TIENDA.favoritos();
    }
  });

  // Condiciones en dos partes: pestanas (clic y flechas del teclado) y enlaces del pie con data-parte
  // (y data-ir-tema para abrir un tema). Ojo: los paneles .cd-parte tambien llevan data-parte; por eso el selector.
  document.addEventListener('click', (e) => {
    const t = e.target.closest ? e.target.closest('.cd-tab, a[data-parte]') : null;
    if (!t) return;
    e.preventDefault();
    cambiarParte(t.dataset.parte);
    const tema = t.dataset.irTema;
    if (t.tagName === 'A') setTimeout(() => {   // despues de que mostrarSeccion suba al inicio
      if (tema && condiciones[tema]) mostrarCondicion(tema, true);
      const zona = document.querySelector('#cd-parte-' + t.dataset.parte + (tema ? ' .cd-temas' : ''));
      if (zona && tema) zona.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  });
  document.addEventListener('keydown', (e) => {
    const tab = e.target.closest ? e.target.closest('.cd-tab') : null;
    if (!tab || ['ArrowRight', 'ArrowLeft', 'Home', 'End'].indexOf(e.key) === -1) return;
    const tabs = Array.from(document.querySelectorAll('#condiciones .cd-tab'));
    let i = tabs.indexOf(tab);
    i = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    e.preventDefault();
    tabs[i].focus();
    cambiarParte(tabs[i].dataset.parte);
  });

  if (document.getElementById('detalle-condicion')) {
    mostrarCondicion('revision-presupuesto', true, true);
    const primeraTienda = document.querySelector('#cd-parte-tienda .cond-item');
    if (primeraTienda) mostrarCondicion(primeraTienda.dataset.condicion, true, true);
    let parteUrl = null;
    try { parteUrl = new URLSearchParams(location.search).get('parte'); } catch (e) { /* navegador viejo */ }
    if (parteUrl === 'tienda' && location.pathname === '/condiciones') cambiarParte('tienda', { sinUrl: true });
  }
  // y despues, en un momento libre, lo que Davier haya cambiado en el panel (SQL 28)
  (window.requestIdleCallback || function (fn) { return setTimeout(fn, 1200); })(function () { cargarCondicionesBase(); }, { timeout: 4000 });
  // Se abre la seccion de la direccion con la que se entro (ej. daviercell.com/tienda), sin tocar
  // la direccion: los enlaces de confirmacion de cuenta traen datos en el #hash que lee cuenta.js
  mostrarSeccion(seccionDeRuta(location.pathname), { historial: 'ninguno' });
});

// Boton Atras / Adelante del navegador
// (si la direccion sigue en la misma seccion, p. ej. al cerrar un panel de la app con Atras, no se toca nada:
// antes volvia a abrir la seccion y subia al comienzo de la pagina)
window.addEventListener('popstate', () => {
  const id = seccionDeRuta(location.pathname);
  if (id === document.body.dataset.vista) return;
  mostrarSeccion(id, { historial: 'ninguno' });
});


// =============================================
// PQRS: tipo de solicitud, zona de archivos y aviso por WhatsApp
// =============================================
(function () {
  const form = document.getElementById('form-pqrs');
  if (!form) return;
  const ayuda = document.getElementById('pq-ayuda-tipo');
  const AYUDA = 'Elige una opción para continuar.';
  form.addEventListener('change', (e) => {
    if (e.target.name === 'tipo_solicitud' && ayuda) ayuda.textContent = e.target.dataset.ayuda || AYUDA;
  });

  // Arrastrar y soltar archivos sobre la zona punteada
  const zona = form.querySelector('.pq-zona');
  const input = document.getElementById('pqrs-archivos');
  if (zona && input) {
    ['dragenter', 'dragover'].forEach(ev => zona.addEventListener(ev, (e) => { e.preventDefault(); zona.classList.add('encima'); }));
    ['dragleave', 'drop'].forEach(ev => zona.addEventListener(ev, () => zona.classList.remove('encima')));
    zona.addEventListener('drop', (e) => {
      e.preventDefault();
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      try { input.files = e.dataTransfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); } catch (err) { /* navegador viejo: usa el boton */ }
    });
  }

  // Al radicar con exito: aviso con el mensaje listo para WhatsApp
  const exito = document.getElementById('pq-exito');
  const wa = document.getElementById('pq-exito-wa');
  document.addEventListener('daviercell:form-ok', (e) => {
    if (!e.detail || e.detail.form !== 'pqrs' || !exito || !wa) return;
    const tipo = (form.querySelector('[name="tipo_solicitud"]:checked') || { value: 'solicitud' }).value;
    const nombre = (form.querySelector('[name="nombre"]') || { value: '' }).value.trim().slice(0, 60);
    const texto = 'Hola DAVIERCELL, soy ' + (nombre || 'un cliente') + '. Acabo de radicar ' + (tipo === 'Reclamo' ? 'un ' : 'una ') + tipo.toLowerCase() + ' en la página web.';
    wa.href = 'https://wa.me/573205972997?text=' + encodeURIComponent(texto);
    exito.hidden = false;
  });
  form.addEventListener('reset', () => { if (ayuda) setTimeout(() => { ayuda.textContent = AYUDA; }, 0); });
  form.addEventListener('input', () => { if (exito) exito.hidden = true; });
})();

// Firma de Davier en el formulario de aceptacion: se "escribe" sola cuando aparece en pantalla.
// Si el usuario prefiere menos movimiento (o no hay IntersectionObserver), se muestra quieta.
(function () {
  const firma = document.querySelector('.firma-svg');
  if (!firma || !('IntersectionObserver' in window)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  firma.classList.add('por-firmar');
  const obs = new IntersectionObserver((entradas) => {
    entradas.forEach((e) => {
      if (e.isIntersecting) { firma.classList.add('firmar'); obs.disconnect(); }
    });
  }, { rootMargin: '0px 0px -30% 0px' });
  // Se vigila el recuadro (la firma recortada no cuenta como visible para el navegador)
  obs.observe(firma.parentElement);
})();

// =============================================
// Aviso para quien tiene el telefono en otro idioma (ingles u otro que no sea espanol).
// La traduccion la hace el propio navegador (Chrome, Safari, Edge): traduce la pagina entera,
// gratis y sin descargar nada mas. Aqui solo se le recuerda, en ingles, como activarla y que
// los precios estan en pesos colombianos. No sale a quien tiene el telefono en espanol.
// "Got it" lo cierra para siempre (dc-aviso-idioma); si lo ignora, se va solo y no vuelve en
// esta visita. Si la persona ya tradujo la pagina, se quita solo.
// =============================================
(function avisoIdioma() {
  const CLAVE = 'dc-aviso-idioma';
  const lista = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'es'];
  const principal = String(lista[0] || 'es').toLowerCase();
  if (principal.indexOf('es') === 0) return;
  if (document.documentElement.classList.contains('dc-app')) return; // en la app instalada no hay menu del navegador
  try {
    if (localStorage.getItem(CLAVE) === '1' || sessionStorage.getItem(CLAVE) === '1') return;
  } catch (e) { return; }

  const raiz = document.documentElement;
  const traducida = function () { return /translated-(ltr|rtl)/.test(raiz.className); };

  function instruccion() {
    const ua = navigator.userAgent || '';
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios) return 'In Safari, tap the page menu (aA) next to the address, then "Translate to English".';
    if (/Android/.test(ua)) return 'In Chrome, tap the menu (three dots, top right), then "Translate".';
    return 'Right-click anywhere on the page and choose "Translate to English".';
  }

  function mostrar() {
    if (traducida() || document.querySelector('.dc-idioma')) return;
    const caja = document.createElement('div');
    caja.className = 'dc-idioma';
    caja.setAttribute('role', 'dialog');
    caja.setAttribute('aria-label', 'Translate this page');
    caja.lang = 'en';

    const ico = document.createElement('i');
    ico.className = 'fas fa-language';
    ico.setAttribute('aria-hidden', 'true');

    const txt = document.createElement('div');
    txt.className = 'dc-idioma-txt';
    const titulo = document.createElement('strong');
    titulo.textContent = 'Prefer English?';
    const detalle = document.createElement('span');
    detalle.textContent = instruccion() + ' Prices are in Colombian pesos (COP).';
    txt.appendChild(titulo);
    txt.appendChild(detalle);

    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'dc-idioma-ok';
    ok.textContent = 'Got it';

    caja.appendChild(ico);
    caja.appendChild(txt);
    caja.appendChild(ok);

    // Justo debajo de la barra de arriba (fija), sin tapar el menu
    const cab = document.querySelector('header');
    caja.style.top = ((cab ? Math.max(0, cab.getBoundingClientRect().bottom) : 0) + 10) + 'px';
    document.body.appendChild(caja);

    let reloj = null;
    let vigia = null;
    function cerrar(siempre) {
      clearTimeout(reloj);
      if (vigia) vigia.disconnect();
      try {
        sessionStorage.setItem(CLAVE, '1');
        if (siempre) localStorage.setItem(CLAVE, '1');
      } catch (e) { /* sin almacenamiento */ }
      caja.classList.add('sale');
      setTimeout(function () { caja.remove(); }, 260);
    }
    ok.addEventListener('click', function () { cerrar(true); });
    reloj = setTimeout(function () { cerrar(false); }, 25000);
    // Si la persona ya tradujo la pagina con el navegador, el aviso sobra
    vigia = new MutationObserver(function () { if (traducida()) cerrar(true); });
    vigia.observe(raiz, { attributes: true, attributeFilter: ['class'] });
  }

  function programar() { setTimeout(mostrar, 1500); }
  if (document.readyState === 'complete') programar();
  else window.addEventListener('load', programar);
})();
