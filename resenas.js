// =============================================
// RESENAS (Supabase: tabla "resenas")
// Usa SUPABASE_URL y SUPABASE_KEY definidas en app.js
// =============================================

const RESENAS_URL = `${SUPABASE_URL}/rest/v1/resenas`;
const RESENAS_HEADERS = {
  'Content-Type': 'application/json',
  'apikey': SUPABASE_KEY,
  'Authorization': `Bearer ${SUPABASE_KEY}`
};

function el(tag, clase, texto) {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function estrellasTexto(n) {
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

async function cargarResenas() {
  const grid = document.getElementById('cal-grid');
  if (!grid) return;
  try {
    const r = await fetch(
      `${RESENAS_URL}?select=nombre,estrellas,comentario&aprobada=eq.true&order=created_at.desc&limit=100`,
      { headers: RESENAS_HEADERS }
    );
    if (!r.ok) throw new Error('HTTP ' + r.status);
    pintarResenas(grid, await r.json());
  } catch (err) {
    console.error('Error cargando resenas:', err);
    grid.innerHTML = '';
  }
}

// ---------- Resumen: promedio, estrellas y barras por puntaje ----------
function crearResumen(resenas) {
  const total = resenas.length;
  const promedio = resenas.reduce((suma, x) => suma + x.estrellas, 0) / total;

  const score = el('div', 'cal-score');
  score.appendChild(el('span', 'cal-score-tit', 'Valoración promedio'));
  const cifra = el('div', 'cal-score-cifra');
  cifra.appendChild(el('div', 'cal-num', promedio.toFixed(1)));
  const lado = el('div', 'cal-score-lado');
  lado.appendChild(el('div', 'cal-est', estrellasTexto(Math.round(promedio))));
  lado.appendChild(el('small', '', `${total} ${total === 1 ? 'opinión' : 'opiniones'}`));
  cifra.appendChild(lado);
  score.appendChild(cifra);

  const barras = el('ul', 'cal-barras');
  barras.setAttribute('aria-label', 'Opiniones por número de estrellas');
  for (let n = 5; n >= 1; n--) {
    const cuantas = resenas.filter(x => x.estrellas === n).length;
    const li = el('li');
    li.appendChild(el('span', 'cal-barra-n', `${n} ★`));
    const pista = el('span', 'cal-barra-pista');
    const lleno = el('span', 'cal-barra-lleno');
    lleno.style.width = `${total ? Math.round((cuantas / total) * 100) : 0}%`;
    pista.appendChild(lleno);
    li.appendChild(pista);
    li.appendChild(el('span', 'cal-barra-c', String(cuantas)));
    barras.appendChild(li);
  }
  score.appendChild(barras);

  const ir = el('button', 'cal-ir-form', 'Dejar mi opinión');
  ir.type = 'button';
  ir.addEventListener('click', () => {
    const destino = document.querySelector('.bloque-calificacion');
    if (destino) destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  score.appendChild(ir);
  return score;
}

// ---------- Tarjeta de una opinion ----------
function crearTarjeta(r, copia) {
  const card = el('article', 'cal-card cal-slide');
  if (copia) card.setAttribute('aria-hidden', 'true');
  card.appendChild(el('span', 'est', estrellasTexto(r.estrellas)));
  card.appendChild(el('p', 'cal-coment', r.comentario));
  const user = el('div', 'cal-user');
  user.appendChild(el('div', 'cal-av', r.nombre.trim().charAt(0).toUpperCase()));
  const info = document.createElement('div');
  info.appendChild(el('strong', '', r.nombre));
  info.appendChild(el('span', 'cal-rol', 'Cliente DAVIERCELL'));
  user.appendChild(info);
  card.appendChild(user);
  return card;
}

// ---------- Carrusel: pasa solo cada 2 s, en bucle, con flechas y puntos ----------
const CARRUSEL_MS = 2000;
let carrusel = null;

function crearCarrusel(resenas) {
  if (carrusel) carrusel.destruir();
  const total = resenas.length;
  const caja = el('div', 'cal-carrusel');
  caja.setAttribute('role', 'region');
  caja.setAttribute('aria-roledescription', 'carrusel');
  caja.setAttribute('aria-label', 'Opiniones de clientes');
  const ventana = el('div', 'cal-ventana');
  const pista = el('div', 'cal-pista');
  ventana.appendChild(pista);
  caja.appendChild(ventana);

  const controles = el('div', 'cal-controles');
  const atras = el('button', 'cal-flecha');
  atras.type = 'button'; atras.setAttribute('aria-label', 'Opinión anterior');
  atras.appendChild(el('i', 'fas fa-chevron-left')).setAttribute('aria-hidden', 'true');
  const puntos = el('div', 'cal-puntos');
  const adelante = el('button', 'cal-flecha');
  adelante.type = 'button'; adelante.setAttribute('aria-label', 'Opinión siguiente');
  adelante.appendChild(el('i', 'fas fa-chevron-right')).setAttribute('aria-hidden', 'true');
  controles.append(atras, puntos, adelante);
  caja.appendChild(controles);

  const reducir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let visibles = 1, indice = 0, timer = null, pausado = false, enPantalla = true, ocupado = false;

  function calcularVisibles() {
    const ancho = ventana.clientWidth || caja.clientWidth;
    return ancho >= 1000 ? 3 : ancho >= 600 ? 2 : 1;
  }

  // Se pintan las opiniones y, detras, copias de las primeras para que el bucle no tenga salto visible
  function construir() {
    visibles = Math.min(calcularVisibles(), total);
    caja.style.setProperty('--cal-vis', visibles);
    pista.innerHTML = '';
    resenas.forEach(r => pista.appendChild(crearTarjeta(r, false)));
    if (total > 1) for (let i = 0; i < visibles; i++) pista.appendChild(crearTarjeta(resenas[i % total], true));
    puntos.innerHTML = '';
    resenas.forEach((_, i) => {
      const p = el('button', 'cal-punto');
      p.type = 'button';
      p.setAttribute('aria-label', `Ver opinión ${i + 1} de ${total}`);
      p.addEventListener('click', () => { ir(i); reiniciar(); });
      puntos.appendChild(p);
    });
    controles.hidden = total < 2;
    ocupado = false;
    indice = indice % total;
    mover(false);
  }

  function paso() {
    const tarjeta = pista.firstElementChild;
    if (!tarjeta) return 0;
    const hueco = parseFloat(getComputedStyle(pista).columnGap) || 0;
    return tarjeta.getBoundingClientRect().width + hueco;
  }

  function mover(animar) {
    pista.classList.toggle('sin-animacion', !animar || reducir);
    pista.style.transform = `translateX(${-indice * paso()}px)`;
    [...puntos.children].forEach((p, i) => p.classList.toggle('activo', i === indice % total));
  }

  function ir(n) { indice = n; mover(true); }

  function siguiente() {
    if (total < 2 || ocupado || !paso()) return;
    indice += 1;
    if (indice >= total && !reducir) ocupado = true;
    else if (indice >= total) indice = 0;
    mover(true);
  }

  function anterior() {
    if (total < 2 || ocupado || !paso()) return;
    if (indice === 0) {
      // salta sin animacion a la copia del final y desde ahi retrocede
      indice = total;
      mover(false);
      void pista.offsetWidth;
    }
    indice -= 1;
    mover(true);
  }

  // Al llegar a las copias, vuelve al inicio real sin que se note
  pista.addEventListener('transitionend', (e) => {
    if (e.target !== pista) return;
    ocupado = false;
    if (indice >= total) { indice = 0; mover(false); }
  });

  function arrancar() {
    clearInterval(timer);
    if (reducir || total < 2) return;
    timer = setInterval(() => {
      if (!pausado && enPantalla && !document.hidden) siguiente();
    }, CARRUSEL_MS);
  }
  function reiniciar() { arrancar(); }

  adelante.addEventListener('click', () => { siguiente(); reiniciar(); });
  atras.addEventListener('click', () => { anterior(); reiniciar(); });
  caja.addEventListener('mouseenter', () => { pausado = true; });
  caja.addEventListener('mouseleave', () => { pausado = false; });
  caja.addEventListener('focusin', () => { pausado = true; });
  caja.addEventListener('focusout', () => { pausado = false; });

  let obs = null;
  if ('IntersectionObserver' in window) {
    obs = new IntersectionObserver((entradas) => { enPantalla = entradas[0].isIntersecting; });
    obs.observe(caja);
  }
  let espera = null;
  const alCambiarTamano = () => {
    clearTimeout(espera);
    espera = setTimeout(() => { if (calcularVisibles() !== visibles) construir(); else mover(false); }, 150);
  };
  window.addEventListener('resize', alCambiarTamano);

  carrusel = {
    caja, construir, arrancar,
    destruir() { clearInterval(timer); if (obs) obs.disconnect(); window.removeEventListener('resize', alCambiarTamano); }
  };
  return carrusel;
}

function pintarResenas(grid, resenas) {
  grid.innerHTML = '';

  if (resenas.length === 0) {
    const vacio = el('div', 'cal-card cal-vacio');
    vacio.appendChild(el('p', '', 'Aún no hay opiniones publicadas. ¡Sé el primero en calificarnos!'));
    grid.appendChild(vacio);
    return;
  }

  grid.appendChild(crearResumen(resenas));
  const c = crearCarrusel(resenas);
  grid.appendChild(c.caja);
  c.construir();
  c.arrancar();
  // Si la seccion estaba oculta al cargar, se mide de nuevo al mostrarse
  document.addEventListener('daviercell:seccion', () => requestAnimationFrame(() => c.construir()));
}

function calificar(n) {
  document.getElementById('input-valor').value = n;
  document.querySelectorAll('.estrellas-calificacion i').forEach((s, i) => {
    s.classList.toggle('activo', i < n);
  });
  document.getElementById('boton-enviar-calificacion').style.display = 'inline-block';
}

document.addEventListener('DOMContentLoaded', () => {
  cargarResenas();

  const form = document.getElementById('form-calificacion');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const estrellas = parseInt(document.getElementById('input-valor').value, 10);
    const nombre = document.getElementById('resena-nombre').value.trim();
    const comentario = document.getElementById('resena-comentario').value.trim();
    const boton = document.getElementById('boton-enviar-calificacion');
    const aviso = document.getElementById('resena-aviso');
    const avisar = (texto) => { aviso.textContent = texto; aviso.hidden = !texto; };
    avisar('');

    if (!estrellas) { avisar('Selecciona de 1 a 5 estrellas.'); return; }

    boton.disabled = true;
    boton.textContent = 'Enviando...';

    try {
      const r = await fetch(RESENAS_URL, {
        method: 'POST',
        headers: { ...RESENAS_HEADERS, 'Prefer': 'return=minimal' },
        body: JSON.stringify({ nombre, estrellas, comentario })
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      document.dispatchEvent(new CustomEvent('daviercell:form-ok', { detail: { form: 'calificacion' } }));
      form.style.display = 'none';
      document.getElementById('mensaje-gracias').classList.remove('oculto');
    } catch (err) {
      console.error('Error enviando resena:', err);
      boton.disabled = false;
      boton.textContent = 'Enviar Calificación';
      avisar('No se pudo enviar tu calificación. Intenta de nuevo.');
    }
  });
});
