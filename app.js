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
// CONTENIDO
// =============================================

const condiciones = {
  'revision-presupuesto': { titulo: "Revisión y Presupuesto", texto: "En nuestro centro de reparación, te ofrecemos un servicio eficiente y confiable. Las fallas comunes, como cambios de pantalla o batería, se resuelven en un plazo de 1 a 2 días hábiles. Para problemas más complejos, como dispositivos apagados, manipulados o mojados, el tiempo de reparación varía entre 4 y 7 días. Si tu dispositivo está en buen estado y no ha sido manipulado previamente, te damos prioridad para una reparación más rápida. Todos nuestros servicios incluyen un costo que varía según el modelo, y contamos con promociones especiales." },
  'pago-reparacion': { titulo: "Pago de Reparación", texto: "En nuestra empresa, no tienes que pagar nada por adelantado: la revisión y el diagnóstico inicial son 100% gratuitos. Solo pagas una vez que la reparación esté terminada y a tu total satisfacción.<br><br>Para tu comodidad, contamos con múltiples medios de pago:<br><br>📱 Pagos electrónicos: Nequi y Bancolombia.<br>💵 Efectivo." },
  'equipos-abandonados': { titulo: "Equipos Abandonados", texto: "En nuestra empresa nos tomamos muy en serio el cuidado de tus dispositivos. Sin embargo, por razones de espacio en el taller y para evitar riesgos de seguridad con las baterías, manejamos los siguientes plazos de retiro:<br><br>📅 Plazo máximo: Una vez que te notifiquemos que tu equipo está listo (o el diagnóstico terminado), tendrás un plazo máximo de dos (2) meses para recogerlo.<br><br>⚠️ Proceso de abandono: Si en este tiempo el equipo no es retirado por falta de presupuesto o desinterés, se considerará en estado de abandono.<br><br>♻️ Disposición final: Pasados los dos (2) meses, el dispositivo será enviado a un centro especializado de reciclaje tecnológico y no podremos hacernos responsables por el mismo." },
  'reparacion': { titulo: "Reparación", texto: "Nuestro proceso es transparente de principio a fin para que dejes tu equipo en las mejores manos:<br><br>1️⃣ Diagnóstico e ingreso: Evaluamos tu dispositivo y te entregamos un presupuesto claro con el tiempo estimado de entrega.<br><br>2️⃣ Garantía de confianza: Todas nuestras reparaciones cuentan con una garantía de hasta cuatro (4) meses (sujeta al estado inicial del equipo).<br><br>⚠️ Notas importantes sobre el servicio técnico<br>Al reparar tecnología existen riesgos inevitables debido a los daños previos del dispositivo. Al dejar tu equipo, aceptas las siguientes condiciones:<br><br>📱 Pantallas rotas: Si la pantalla llega fisurada o muy partida, puede deteriorarse más o dañarse por completo al intentar desmontarla. El cliente asume este riesgo técnico.<br><br>🔌 Equipos con fallas intermitentes: Si un dispositivo ingresa encendido pero con daños graves, los componentes pueden fallar definitivamente durante el proceso técnico y el equipo podría quedarse apagado. Esto es un riesgo propio del daño inicial y no responsabilidad de nuestra empresa.<br><br>🛠️ Nuestro compromiso: Haremos todo lo técnicamente posible por salvar tu equipo, pero si el daño de fábrica o del golpe es irreversible, la responsabilidad no recaerá sobre nuestro laboratorio." },
  'garantia': { titulo: "Garantía", texto: "Para tu tranquilidad, respaldamos la calidad de nuestro trabajo técnico bajo las siguientes condiciones claras:<br><br>✅ Equipos sin manipulación previa (Garantía Completa): Si tu dispositivo no ha sido abierto ni revisado por otro servicio técnico antes de ingresar a nuestro taller, cuentas con una garantía de cuatro (4) meses.<br><br>🔄 Equipos manipulados previamente (Garantía Reducida): Si el equipo ya fue revisado, abierto o trabajado en otro taller antes de traérnoslo, la garantía será de tres (3) meses debido al riesgo de daños preexistentes.<br><br>🔧 ¿Qué cubre la garantía?: La cobertura aplica únicamente sobre la pieza o componente que fue reparado o cambiado. Por ejemplo: si cambiamos la pantalla y luego te falla la batería, esa falla externa no estará cubierta.<br><br>🚫 ¿Qué anula por completo la garantía?<br>Para mantener vigente la garantía de tu reparación, es fundamental cumplir con lo siguiente:<br><br>❌ No llevarlo a otros talleres: Si durante el periodo de garantía el equipo es abierto, revisado o manipulado por otro técnico o por ti mismo, la garantía se anulará de inmediato.<br><br>📞 Reportar directamente con nosotros: Ante cualquier fallo o novedad con la reparación, debes ponerte en contacto directamente con nuestro equipo para darte soporte." },
  'desbloqueo': { titulo: "Desbloqueo", texto: "En nuestra empresa nos esforzamos por brindar un servicio profesional, honesto y totalmente transparente. Por esta razón, recordamos a toda nuestra clientela en Cartagena y sus alrededores nuestras políticas estrictas de seguridad:<br><br>🚫 No realizamos desbloqueos: En nuestro centro de servicios NO quitamos cuentas de iCloud, ni de iOS, ni bloqueos de operador.<br><br>⚖️ Cero manipulación ilegal: No alteramos software ni recibimos equipos que se encuentren reportados. Nuestro enfoque es 100% técnico y legal (reparación de hardware, pantallas, placas, etc.).<br><br>💰 No pedimos dinero por adelantado: Nosotros no solicitamos pagos anticipados por estos servicios a través de redes sociales o WhatsApp.<br><br>Si alguien te contacta a nombre de nuestra empresa ofreciéndote desbloqueos o pidiéndote dinero por adelantado para ello, es falso y se trata de una estafa.<br><br>Nuestra única sede y canales oficiales atienden directamente para brindarte soporte técnico real, seguro y garantizado. ¡No te dejes engañar!" },
  'revision-calidad': { titulo: "Revisión de Calidad", texto: "Para tu total tranquilidad, ningún dispositivo sale de nuestro taller sin pasar por un control estricto. Al concluir cada reparación, realizamos un test riguroso de calidad para asegurarnos de que todo funcione a la perfección:<br><br>📱 En Celulares: Revisamos minuciosamente las cámaras, los sensores, la señal y conectividad de la tarjeta SIM, el táctil y la batería.<br><br>💻 En Computadores: Chequeamos pantallas, cámaras de video, teclados, puertos de conexión y rendimiento general del sistema.<br><br>🎥 Transparencia total en tus manos<br>Antes de entregarte el equipo, realizamos un chequeo final completo y te enviamos un video detallado mostrando el dispositivo en perfecto estado y con todas sus funciones operativas.<br><br>Así tienes la certeza y la seguridad del estado óptimo en el que recibes tu equipo, garantizando un servicio totalmente honesto y sin sorpresas." }
};

const faqs = [
  { pregunta: "¿Las reparaciones tienen garantía?", respuesta: "Sí, ofrecemos garantía en nuestras reparaciones, la cual varía según el tipo de servicio realizado." },
  { pregunta: "¿Cuánto tiempo tarda una reparación?", respuesta: "Dependiendo del daño, muchas reparaciones pueden hacerse el mismo día; otras más complejas pueden requerir más tiempo." },
  { pregunta: "¿Puedo enviar mi equipo por mensajería para reparación?", respuesta: "Sí, contamos con un servicio de recepción y entrega de equipos a distancia en algunos países." },
  { pregunta: "¿Ofrecen facturación?", respuesta: "Sí, emitimos factura o comprobante de pago según la legislación de cada país." },
  { pregunta: "¿Qué métodos de pago aceptan?", respuesta: "Aceptamos pagos en efectivo, tarjetas de crédito/débito y Nequi." },
  { pregunta: "¿Atienden sin cita previa?", respuesta: "Sí, aunque recomendamos agendar para evitar esperas, especialmente en reparaciones complejas." }
];

// =============================================
// RENDER DE LISTAS
// =============================================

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
          <p>${faq.respuesta}</p>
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
  inicio: { ruta: '/', titulo: 'DAVIERCELL | Reparación de Celulares y Software en Cartagena',
    descripcion: 'Servicio técnico profesional de celulares en Cartagena. Expertos en microelectrónica, reparación de pantallas, baterías y soluciones de software.' },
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
    descripcion: 'Trae al taller el celular, la tablet o el accesorio que ya no usas: lo revisamos, lo publicamos en nuestra tienda y te pagamos cuando se venda. Cartagena.' },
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
  const parrafos = condicion.texto.split('<br><br>').map(p => `<p>${p}</p>`).join('');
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
window.addEventListener('popstate', () => mostrarSeccion(seccionDeRuta(location.pathname), { historial: 'ninguno' }));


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
