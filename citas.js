// =============================================
// AGENDA TU CITA (/pqrs)
// El cliente escoge equipo, dia y franja. La cita se guarda con agendar_cita (SQL 15) y se abre
// WhatsApp con el numero (C-0012) para que Davier la vea al instante.
// Si la base no responde (sin internet o sin el SQL), igual se manda todo por WhatsApp.
// La pagina solo pregunta que franjas estan llenas (citas_llenas): nunca ve datos de otros clientes.
// Reglas (las mismas del SQL): nunca sabados, festivos de Colombia ni dias pasados, hasta 30 dias adelante (se muestran 14),
// hoy solo hasta 1 hora antes de que termine la franja, 3 citas por franja.
// =============================================
(function () {
  'use strict';
  const dialogo = document.getElementById('ct-dialogo');
  const form = document.getElementById('ct-form');
  if (!dialogo || !form) return;

  const WHATSAPP = '573205972997';
  const ZONA = 'America/Bogota';
  const DIAS_A_MOSTRAR = 14;
  const SABADO = 6;
  const FRANJAS = [
    { id: 'manana', nombre: 'Mañana', horas: '9:00 a 12:00', texto: 'en la mañana (9:00 a. m. a 12:00 m.)', corte: 11 },
    { id: 'mediodia', nombre: 'Mediodía', horas: '12:00 a 3:00', texto: 'al mediodía (12:00 m. a 3:00 p. m.)', corte: 14 },
    { id: 'tarde', nombre: 'Tarde', horas: '3:00 a 7:00', texto: 'en la tarde (3:00 p. m. a 7:00 p. m.)', corte: 18 }
  ];
  const ERRORES = {
    cita_llena: 'Esa franja se acaba de llenar. Escoge otra, por favor.',
    cita_paso: 'Esa franja ya pasó o está por terminar. Escoge otra, por favor.',
    cita_fecha: 'Ese día no atendemos (sábados y festivos descansamos). Escoge otro, por favor.',
    cita_franja: 'Escoge una franja.',
    cita_repetida: 'Ya tienes 2 citas pendientes con ese celular. Si necesitas cambiarlas, escríbenos por WhatsApp.',
    cita_tope: 'Estamos recibiendo muchas citas en este momento. Intenta en unos minutos o escríbenos por WhatsApp.',
    cita_celular: 'Revisa tu celular: deben ser 10 números y empezar por 3.',
    cita_nombre: 'Escribe tu nombre.',
    cita_datos: 'Revisa el equipo y lo que necesitas, y vuelve a intentarlo.',
    cita_autoriza: 'Para agendar debes autorizar el uso de tus datos.'
  };
  const CABECERAS = typeof SUPABASE_KEY !== 'undefined'
    ? { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }
    : null;

  const $ = function (id) { return document.getElementById(id); };
  const cajaDias = $('ct-dias'), cajaFranjas = $('ct-franjas'), error = $('ct-error'), exito = $('ct-exito'), enviar = $('ct-enviar');
  let llenas = {};          // 'AAAA-MM-DD|franja' -> true
  let diaElegido = null, franjaElegida = null, enviando = false, listo = false;

  // ---------- fechas en hora de Colombia ----------
  function partesAhora() {
    const p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return { hoy: p.year + '-' + p.month + '-' + p.day, hora: Number(p.hour) % 24 };
  }
  function aFecha(iso) { const a = iso.split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2], 12)); }
  function aIso(d) { return d.toISOString().slice(0, 10); }
  const fmtSemana = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'short' });
  const fmtMes = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', month: 'short' });
  const fmtLargo = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
  function limpio(t) { return t.replace(/[.,]/g, '').replace(/\s+/g, ' ').trim(); }

  // Festivos de Colombia (Ley 51 de 1983, "Ley Emiliani"): fijos, los que se corren al lunes siguiente
  // y los que dependen de la Pascua. Es el mismo calculo de festivos_co() en el SQL 15.
  const festivosCache = {};
  function festivos(anio) {
    if (festivosCache[anio]) return festivosCache[anio];
    const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const pascua = Date.UTC(anio, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1, 12);
    const dia = function (mes, d2) { return Date.UTC(anio, mes - 1, d2, 12); };
    const mas = function (t, n) { return t + n * 864e5; };
    const alLunes = function (t) { const w = new Date(t).getUTCDay(); return mas(t, (8 - (w || 7)) % 7); };
    const fijos = [dia(1, 1), dia(5, 1), dia(7, 20), dia(8, 7), dia(12, 8), dia(12, 25), mas(pascua, -3), mas(pascua, -2)];
    const corridos = [dia(1, 6), dia(3, 19), dia(6, 29), dia(8, 15), dia(10, 12), dia(11, 1), dia(11, 11), mas(pascua, 39), mas(pascua, 60), mas(pascua, 68)].map(alLunes);
    const lista = {};
    fijos.concat(corridos).forEach(function (t) { lista[new Date(t).toISOString().slice(0, 10)] = true; });
    festivosCache[anio] = lista;
    return lista;
  }
  function esFestivo(iso) { return !!festivos(Number(iso.slice(0, 4)))[iso]; }

  // Aviso "Taller abierto / cerrado" de la barra de arriba (diseno premium). Usa la hora de Colombia y los
  // mismos festivos: abierto lunes a viernes y domingos de 9:00 a 19:00; sabados y festivos descanso.
  (function estadoTaller() {
    const caja = $('be-estado'), barra = $('barra-estado');
    if (!caja || !barra) return;
    function pintar() {
      const a = partesAhora();
      const abierto = aFecha(a.hoy).getUTCDay() !== SABADO && !esFestivo(a.hoy) && a.hora >= 9 && a.hora < 19;
      caja.textContent = abierto ? 'Taller abierto' : 'Taller cerrado';
      barra.classList.toggle('abierto', abierto);
      barra.classList.toggle('cerrado', !abierto);
      document.querySelectorAll('[data-estado-taller]').forEach(function (el) { el.textContent = el.getAttribute(abierto ? 'data-si' : 'data-no'); });
    }
    try { pintar(); setInterval(pintar, 60000); } catch (e) { /* navegador sin zonas horarias: queda "Taller" */ }
  })();

  function franjaPasada(iso, f) { const a = partesAhora(); return iso === a.hoy && a.hora >= f.corte; }
  function franjaLibre(iso, f) { return !llenas[iso + '|' + f.id] && !franjaPasada(iso, f); }

  function diasAbiertos() {
    const a = partesAhora();
    const lista = [];
    const d = aFecha(a.hoy);
    while (lista.length < DIAS_A_MOSTRAR) {
      if (d.getUTCDay() !== SABADO && !esFestivo(aIso(d))) lista.push(aIso(d));
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return lista;
  }

  // ---------- pintar dias y franjas ----------
  function pintarDias() {
    const a = partesAhora();
    cajaDias.textContent = '';
    diasAbiertos().forEach(function (iso) {
      const libre = FRANJAS.some(function (f) { return franjaLibre(iso, f); });
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ct-dia';
      b.setAttribute('role', 'radio');
      b.dataset.dia = iso;
      const d = aFecha(iso);
      const arriba = document.createElement('small');
      arriba.textContent = iso === a.hoy ? 'Hoy' : limpio(fmtSemana.format(d));
      const num = document.createElement('strong');
      num.textContent = String(d.getUTCDate());
      const mes = document.createElement('small');
      mes.textContent = limpio(fmtMes.format(d));
      b.append(arriba, num, mes);
      b.disabled = !libre;
      if (!libre) b.title = 'Sin cupo';
      if (!libre && diaElegido === iso) diaElegido = null;
      b.setAttribute('aria-checked', String(diaElegido === iso));
      b.setAttribute('aria-label', limpio(fmtLargo.format(aFecha(iso))) + (libre ? '' : ', sin cupo'));
      cajaDias.appendChild(b);
    });
    if (!diaElegido) {
      const primero = cajaDias.querySelector('.ct-dia:not([disabled])');
      if (primero) { diaElegido = primero.dataset.dia; primero.setAttribute('aria-checked', 'true'); }
    }
    pintarFranjas();
  }

  function pintarFranjas() {
    cajaFranjas.textContent = '';
    FRANJAS.forEach(function (f) {
      const lab = document.createElement('label');
      lab.className = 'ct-franja';
      const i = document.createElement('input');
      i.type = 'radio';
      i.name = 'ct_franja';
      i.value = f.id;
      const libre = diaElegido && franjaLibre(diaElegido, f);
      i.disabled = !libre;
      if (!libre && franjaElegida === f.id) franjaElegida = null;
      i.checked = franjaElegida === f.id;
      const s = document.createElement('span');
      const n = document.createElement('strong');
      n.textContent = f.nombre;
      const h = document.createElement('small');
      h.textContent = !diaElegido ? f.horas : llenas[diaElegido + '|' + f.id] ? 'Lleno' : franjaPasada(diaElegido, f) ? 'Ya pasó' : f.horas;
      s.append(n, h);
      lab.append(i, s);
      cajaFranjas.appendChild(lab);
    });
  }

  cajaDias.addEventListener('click', function (e) {
    const b = e.target.closest('.ct-dia');
    if (!b || b.disabled) return;
    diaElegido = b.dataset.dia;
    cajaDias.querySelectorAll('.ct-dia').forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); });
    pintarFranjas();
    ocultarError();
  });
  cajaFranjas.addEventListener('change', function (e) { if (e.target.name === 'ct_franja') { franjaElegida = e.target.value; ocultarError(); } });

  // ---------- base de datos ----------
  async function cargarLlenas() {
    if (!CABECERAS || typeof SUPABASE_URL === 'undefined') return;
    try {
      const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/citas_llenas', { method: 'POST', headers: CABECERAS, body: '{}' });
      if (!r.ok) return;
      const datos = await r.json();
      llenas = {};
      (Array.isArray(datos) ? datos : []).forEach(function (x) { llenas[x.fecha + '|' + x.franja] = true; });
      pintarDias();
    } catch (e) { /* sin conexion: se muestran todas y la base decide al agendar */ }
  }

  // Devuelve { numero } si quedo guardada, { clave } si la base la rechazo por una regla, o {} si no hubo base
  async function agendar(datos) {
    if (!CABECERAS || typeof SUPABASE_URL === 'undefined') return {};
    try {
      const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/agendar_cita', { method: 'POST', headers: CABECERAS, body: JSON.stringify(datos) });
      const cuerpo = await r.json().catch(function () { return null; });
      if (r.ok && typeof cuerpo === 'string' && /^C-\d{4,}$/.test(cuerpo)) return { numero: cuerpo };
      const m = cuerpo && typeof cuerpo.message === 'string' ? cuerpo.message : '';
      if (ERRORES[m]) return { clave: m };
      console.error('Citas: respuesta', r.status, cuerpo);
    } catch (e) { console.error('Citas:', e); }
    return {};
  }

  // ---------- mensajes ----------
  function mostrarError(t) { error.textContent = t; error.hidden = false; error.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  function ocultarError() { error.hidden = true; }

  function celularLimpio(v) {
    let d = String(v || '').replace(/\D/g, '');
    if (d.length === 12 && d.indexOf('57') === 0) d = d.slice(2);
    return d;
  }

  function mensaje(datos, numero) {
    const f = FRANJAS.find(function (x) { return x.id === datos.p_franja; });
    const l = [];
    l.push(numero
      ? 'Hola DAVIERCELL, agendé la cita ' + numero + ' para el ' + limpio(fmtLargo.format(aFecha(datos.p_fecha))) + ', ' + f.texto + '.'
      : 'Hola DAVIERCELL, quiero agendar una cita para el ' + limpio(fmtLargo.format(aFecha(datos.p_fecha))) + ', ' + f.texto + '.');
    l.push('Nombre: ' + datos.p_nombre);
    const repite = datos.p_modelo && datos.p_modelo.toLowerCase().indexOf(datos.p_equipo.toLowerCase()) === 0;
    l.push('Equipo: ' + (repite ? datos.p_modelo : datos.p_equipo + (datos.p_modelo ? ' ' + datos.p_modelo : '')));
    l.push('Necesito: ' + datos.p_servicio);
    if (datos.p_detalle) l.push('Detalle: ' + datos.p_detalle);
    return 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(l.join('\n'));
  }

  // ---------- abrir y cerrar ----------
  function abrir() {
    if (listo) reiniciar();
    pintarDias();
    cargarLlenas();
    if (typeof dialogo.showModal === 'function') { if (!dialogo.open) dialogo.showModal(); }
    else dialogo.setAttribute('open', '');
  }
  function cerrar() { if (typeof dialogo.close === 'function') dialogo.close(); else dialogo.removeAttribute('open'); }
  function reiniciar() {
    form.reset();
    diaElegido = null; franjaElegida = null; listo = false;
    form.classList.remove('ct-hecho');
    exito.hidden = true;
    enviar.hidden = false;
    enviar.disabled = false;
    ocultarError();
  }

  document.addEventListener('click', function (e) {
    const t = e.target.closest ? e.target.closest('[data-accion="agendar-cita"]') : null;
    if (!t) return;
    e.preventDefault();
    abrir();
  });
  $('ct-cerrar').addEventListener('click', cerrar);
  // Tocar fuera de la ventana la cierra (solo si no se esta enviando)
  dialogo.addEventListener('click', function (e) {
    if (e.target === dialogo && !enviando) cerrar();
    else if (e.target.closest('[data-seccion]')) cerrar();   // enlace a la politica: se cierra y app.js abre la seccion
  });
  dialogo.addEventListener('cancel', function (e) { if (enviando) e.preventDefault(); });

  // ---------- enviar ----------
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (enviando || listo) return;
    ocultarError();
    const f = form.elements;
    const cel = celularLimpio(f.ct_celular.value);
    f.ct_celular.setCustomValidity(/^3\d{9}$/.test(cel) ? '' : ERRORES.cita_celular);
    if (!form.reportValidity()) return;
    if (!diaElegido) { mostrarError('Escoge el día de tu cita.'); return; }
    if (!franjaElegida) { mostrarError('Escoge la franja: mañana, mediodía o tarde.'); return; }

    const datos = {
      p_nombre: f.ct_nombre.value.trim().slice(0, 60),
      p_celular: cel,
      p_equipo: f.ct_equipo.value,
      p_modelo: f.ct_modelo.value.trim().slice(0, 60),
      p_servicio: f.ct_servicio.value,
      p_detalle: f.ct_detalle.value.trim().slice(0, 300),
      p_fecha: diaElegido,
      p_franja: franjaElegida,
      p_autoriza: f.ct_autoriza.checked
    };

    // La pestana de WhatsApp se abre YA (en el toque) para que el navegador no la bloquee
    enviando = true;
    enviar.disabled = true;
    enviar.textContent = 'Agendando…';
    let pestana = null;
    try { pestana = window.open('', '_blank'); } catch (err) { pestana = null; }
    if (pestana) {
      try {
        pestana.opener = null;
        pestana.document.title = 'Agendando tu cita…';
        pestana.document.body.textContent = 'Agendando tu cita en DAVIERCELL… En unos segundos se abre WhatsApp.';
      } catch (err) { /* sin acceso: no importa */ }
    }

    const r = await agendar(datos);
    enviando = false;
    enviar.textContent = 'Agendar cita';

    if (r.clave) {
      // La base la rechazo por una regla (franja llena, ya paso...): no se manda nada por WhatsApp
      if (pestana && !pestana.closed) pestana.close();
      enviar.disabled = false;
      mostrarError(ERRORES[r.clave]);
      if (r.clave === 'cita_llena' || r.clave === 'cita_paso' || r.clave === 'cita_fecha') { franjaElegida = null; await cargarLlenas(); pintarDias(); }
      return;
    }

    const enlace = mensaje(datos, r.numero);
    const txt = $('ct-exito-txt');
    txt.textContent = '';
    const fr = FRANJAS.find(function (x) { return x.id === datos.p_franja; });
    const cuando = limpio(fmtLargo.format(aFecha(datos.p_fecha))) + ', ' + fr.texto;
    const fuerte = document.createElement('strong');
    if (r.numero) {
      fuerte.textContent = '¡Tu cita ' + r.numero + ' quedó para el ' + cuando + '!';
      txt.append(fuerte, document.createTextNode(pestana && !pestana.closed
        ? ' Te abrimos WhatsApp con el aviso: solo dale enviar y te confirmamos la hora exacta.'
        : ' Último paso: avísanos por WhatsApp y te confirmamos la hora exacta.'));
    } else {
      fuerte.textContent = 'Envíanos tu cita por WhatsApp.';
      txt.append(fuerte, document.createTextNode(' Pedido para el ' + cuando + '. Te confirmamos la hora exacta por el chat.'));
    }
    const wa = $('ct-exito-wa');
    wa.href = enlace;
    if (pestana && !pestana.closed) {
      pestana.location.href = enlace;
      wa.querySelector('span').textContent = 'Abrir WhatsApp otra vez';
    } else {
      wa.querySelector('span').textContent = 'Avisar por WhatsApp';
    }
    listo = true;
    enviar.hidden = true;
    form.classList.add('ct-hecho');
    exito.hidden = false;
    exito.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    wa.focus({ preventScroll: true });
    document.dispatchEvent(new CustomEvent('daviercell:form-ok', { detail: { form: 'cita', lead: true } }));
  });
})();
