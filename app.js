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

function mostrarCondicion(id, sinMover) {
  // Lista de temas a la izquierda y detalle al lado: la lista ya no se oculta, se marca el tema activo
  const condicion = condiciones[id];
  const detalle = document.getElementById("detalle-condicion");
  if (!condicion || !detalle) return;
  document.querySelectorAll('.cond-item').forEach(b => {
    const activo = b.dataset.condicion === id;
    b.classList.toggle('activo', activo);
    b.setAttribute('aria-pressed', activo ? 'true' : 'false');
  });
  const parrafos = condicion.texto.split('<br><br>').map(parrafoCond).join('');
  detalle.innerHTML = `
    <div class="condicion-detalle">
      <h3>${condicion.titulo}</h3>
      ${parrafos}
    </div>
  `;
  // En celular el detalle queda debajo de la lista: se baja hasta el
  if (!sinMover && window.matchMedia('(max-width: 899px)').matches) detalle.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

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
      const menu = document.querySelector('.condiciones-menu');
      if (menu) menu.scrollIntoView({ behavior: 'smooth' });
    }
  });

  if (document.getElementById('detalle-condicion')) mostrarCondicion('revision-presupuesto', true);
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
