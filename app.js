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

function mostrarSeccion(idSeccion) {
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

  const enlacesNav = document.querySelectorAll('nav a');
  enlacesNav.forEach(enlace => {
    enlace.classList.remove('activo');
    if (enlace.dataset.seccion === idSeccion) { enlace.classList.add('activo'); }
  });

  if (idSeccion === 'inicio') iniciarCircuitosEn('circuitos-canvas-inicio');
  if (idSeccion === 'condiciones') iniciarCircuitosEn('circuitos-canvas-condiciones');

  const nav = document.getElementById('nav-menu');
  if (nav) nav.classList.remove('nav-abierto');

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

function volverMenuCondiciones() {
  const menu = document.querySelector('.condiciones-menu');
  const terminos = document.querySelector('.terminos-generales-bloque');
  const detalle = document.getElementById('detalle-condicion');

  if (menu) menu.classList.remove('oculto');
  if (terminos) terminos.classList.remove('oculto');
  detalle.innerHTML = '';

  const spans = document.querySelectorAll('.condiciones-menu span');
  spans.forEach(span => span.classList.remove('activo'));

  if (menu) menu.scrollIntoView({ behavior: 'smooth' });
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
    else if (accion === 'volver-condiciones') volverMenuCondiciones();
    else if (accion === 'ir-menu-condiciones') {
      e.preventDefault();
      const menu = document.querySelector('.condiciones-menu');
      if (menu) menu.scrollIntoView({ behavior: 'smooth' });
    }
  });

  if (document.getElementById('detalle-condicion')) mostrarCondicion('revision-presupuesto', true);
  mostrarSeccion('inicio');
});


// =============================================
// ANIMACIÓN DE CIRCUITOS (una sola función)
// =============================================

const circuitosActivos = {};

function iniciarCircuitosEn(id) {
  const canvas = document.getElementById(id);
  if (!canvas || circuitosActivos[id]) return;
  circuitosActivos[id] = true;
  const ctx = canvas.getContext('2d');
  const resize = () => { canvas.width = canvas.offsetWidth; canvas.height = canvas.offsetHeight; };
  resize();
  window.addEventListener('resize', resize);
  const puntos = Array.from({ length: 60 }, () => ({
    x: Math.random() * canvas.width, y: Math.random() * canvas.height,
    vx: (Math.random() - 0.5) * 0.6, vy: (Math.random() - 0.5) * 0.6,
    color: Math.random() > 0.5 ? '#00c8ff' : '#0a84ff', radio: Math.random() * 2.5 + 1.5
  }));
  function animar() {
    if (canvas.offsetParent === null) { requestAnimationFrame(animar); return; } // oculto: no dibuja
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    puntos.forEach(p => {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
      if (p.y < 0 || p.y > canvas.height) p.vy *= -1;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radio, 0, Math.PI * 2);
      ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 8; ctx.fill();
    });
    for (let i = 0; i < puntos.length; i++) {
      for (let j = i + 1; j < puntos.length; j++) {
        const dx = puntos[i].x - puntos[j].x, dy = puntos[i].y - puntos[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 120) {
          ctx.beginPath(); ctx.moveTo(puntos[i].x, puntos[i].y); ctx.lineTo(puntos[j].x, puntos[j].y);
          ctx.strokeStyle = `rgba(0, 200, 255, ${1 - dist / 120})`; ctx.lineWidth = 0.6; ctx.shadowBlur = 0; ctx.stroke();
        }
      }
    }
    requestAnimationFrame(animar);
  }
  animar();
}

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
