// =============================================
// PANEL DE ADMINISTRACION DAVIERCELL
// - Ingreso: correo + contrasena + Turnstile, y luego codigo 2FA (TOTP).
// - Todo permiso real vive en la base (RLS: es_admin() exige administrador + aal2).
// - Todo texto se pinta con textContent (nunca innerHTML con datos).
// =============================================
(function () {
  'use strict';

  const BUCKET = 'daviercell';
  const PUBLICA = SUPABASE_URL + '/storage/v1/object/public/' + BUCKET + '/';
  const SITE_KEY = (window.DC_CONFIG || {}).turnstileSiteKey || '';
  const POR_PAGINA = 30;
  const RE_COD = /^[A-Za-z0-9-]{3,24}$/;
  // ---- Formato Colombia, sin importar el pais o la configuracion del computador ----
  // Pesos sin decimales y fechas en hora de Colombia (America/Bogota). Asi una fecha se ve igual
  // si abres el panel desde Cartagena, desde otro pais o con el computador en otro idioma.
  const ZONA = 'America/Bogota';
  const peso = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
  const fmtFecha = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  function fecha(iso) { const d = new Date(iso); return isNaN(d) ? '' : fmtFecha.format(d); }
  // "2026-12-04" segun el calendario de Colombia (no el de Londres, que va 5 horas adelante)
  function hoyColombia() { return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });

  const st = { productos: [], categorias: [], resenas: [], pagina: 1, factorId: null, capToken: '', capId: null, editando: null, fotos: [], subiendo: 0 };
  const $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined && txt !== null) e.textContent = txt;
    return e;
  }
  function ico(c) { const i = el('i', c); i.setAttribute('aria-hidden', 'true'); return i; }
  // "1 producto" / "3 productos"
  function cuenta(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
  function norm(s) { return (s || '').toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function slug(s) { return norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60); }

  let tToast = null;
  function aviso(texto, error) {
    const t = $('ad-toast');
    t.textContent = texto;
    t.className = 'ad-toast' + (error ? ' error' : '');
    t.hidden = false;
    clearTimeout(tToast);
    // Dura segun lo largo del texto (aprox. 55 ms por letra), entre 2,5 y 9 segundos
    tToast = setTimeout(function () { t.hidden = true; }, Math.min(9000, Math.max(error ? 6000 : 2500, String(texto).length * 55)));
  }
  function falla(contexto, err) {
    console.error(contexto, err);
    const m = String((err && (err.message || err.error_description)) || '');
    if (/JWT|token|expired|not authorized|permission denied|row-level security/i.test(m)) {
      aviso('Sin permiso o sesión vencida. Vuelve a entrar.', true);
    } else if (/duplicate key|unique/i.test(m)) {
      aviso('Ese código ya existe. Usa otro.', true);
    } else if (/precio_oferta|check constraint/i.test(m)) {
      aviso('Revisa los precios: la oferta debe ser menor que el precio.', true);
    } else {
      aviso(contexto + ': ' + (m || 'error desconocido'), true);
    }
  }

  // ---------------- vistas ----------------
  function vista(id) {
    ['v-login', 'v-2fa', 'v-no', 'v-panel'].forEach(function (v) { $(v).hidden = v !== id; });
    $('ad-cargando').hidden = true;
    $('ad-tabs').hidden = id !== 'v-panel';
    $('ad-salir').hidden = id === 'v-login';
    if (id !== 'v-panel') { $('ad-campana').hidden = true; $('ad-pendientes').hidden = true; document.title = 'Panel | DAVIERCELL'; }
  }

  // ---------------- Turnstile ----------------
  function cargarTurnstile() {
    return new Promise(function (ok, mal) {
      if (window.turnstile) { ok(); return; }
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = function () { const t = setInterval(function () { if (window.turnstile) { clearInterval(t); ok(); } }, 50); };
      s.onerror = function () { mal(new Error('No cargo Turnstile')); };
      document.head.appendChild(s);
    });
  }
  function montarCaptcha() {
    st.capToken = '';
    if (!SITE_KEY) return;
    cargarTurnstile().then(function () {
      const zona = $('l-captcha');
      zona.textContent = '';
      st.capId = window.turnstile.render(zona, {
        sitekey: SITE_KEY, theme: 'dark',
        callback: function (t) { st.capToken = t; },
        'expired-callback': function () { st.capToken = ''; },
        'error-callback': function () { st.capToken = ''; }
      });
    }).catch(function () { aviso('No se pudo cargar la verificación anti-robots. Recarga la página.', true); });
  }

  // ---------------- ingreso y 2FA ----------------
  async function decidir() {
    const r = await sb.rpc('admin_estado');
    if (r.error) {
      if (/admin_estado/.test(r.error.message || '')) { aviso('Falta correr el SQL 5_panel_admin.sql en Supabase.', true); }
      else falla('Comprobando permisos', r.error);
      vista('v-no');
      return;
    }
    const u = (await sb.auth.getUser()).data.user;
    $('ad-correo').textContent = u ? u.email : '';
    if (r.data === 'ok') { vista('v-panel'); await cargarTodo(); return; }
    if (r.data === 'falta_2fa') { await flujo2fa(); return; }
    vista('v-no');
  }

  async function flujo2fa() {
    vista('v-2fa');
    $('m-codigo').value = '';
    const f = await sb.auth.mfa.listFactors();
    if (f.error) { falla('2FA', f.error); return; }
    const verificados = (f.data.totp || []).filter(function (x) { return x.status === 'verified'; });
    if (verificados.length) {
      st.factorId = verificados[0].id;
      $('m-alta').hidden = true;
      $('m-pide').hidden = false;
      $('m-titulo').textContent = 'Código de tu app';
    } else {
      // Quita intentos anteriores sin terminar y crea uno nuevo
      const viejos = (f.data.all || []).filter(function (x) { return x.factor_type === 'totp' && x.status !== 'verified'; });
      for (let i = 0; i < viejos.length; i++) { await sb.auth.mfa.unenroll({ factorId: viejos[i].id }); }
      const e = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'DAVIERCELL panel' });
      if (e.error) { falla('Activando 2FA', e.error); return; }
      st.factorId = e.data.id;
      $('m-qr').src = e.data.totp.qr_code;
      $('m-secreto').textContent = e.data.totp.secret;
      $('m-alta').hidden = false;
      $('m-pide').hidden = false;
      $('m-titulo').textContent = 'Activa la verificación en dos pasos';
    }
    $('m-codigo').focus();
  }

  $('f-login').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    if (SITE_KEY && !st.capToken) { aviso('Marca la casilla anti-robots.', true); return; }
    const b = this.querySelector('button[type="submit"]');
    b.disabled = true;
    try {
      const r = await sb.auth.signInWithPassword({ email: $('l-email').value.trim(), password: $('l-pass').value, options: st.capToken ? { captchaToken: st.capToken } : {} });
      if (r.error) { aviso('Correo o contraseña incorrectos.', true); return; }
      $('l-pass').value = '';
      await decidir();
    } catch (e) { falla('Ingreso', e); }
    finally {
      b.disabled = false;
      st.capToken = '';
      if (st.capId !== null && window.turnstile) { try { window.turnstile.reset(st.capId); } catch (e) { /* nada */ } }
    }
  });

  $('f-2fa').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    const codigo = $('m-codigo').value.replace(/\D/g, '');
    if (codigo.length !== 6) { aviso('El código tiene 6 dígitos.', true); return; }
    const b = this.querySelector('button[type="submit"]');
    b.disabled = true;
    try {
      const r = await sb.auth.mfa.challengeAndVerify({ factorId: st.factorId, code: codigo });
      if (r.error) { aviso('Código incorrecto o vencido. Prueba con el siguiente.', true); return; }
      await decidir();
    } catch (e) { falla('2FA', e); }
    finally { b.disabled = false; }
  });

  $('ad-salir').addEventListener('click', async function () {
    await sb.auth.signOut();
    st.productos = []; st.categorias = []; st.resenas = []; st.ventas = null; st.opiniones = null; st.citas = null; st.pqrs = null; st.firmasPq = {}; st.cd = null; st.cdHist = []; st.cdBorrador = {}; Object.keys(st.fsBorr || {}).forEach(function (k) { const b = st.fsBorr[k]; if (b && b.local) URL.revokeObjectURL(b.local); }); st.fs = null; st.fsBorr = {}; st.consultas = null; st.saber = null; clearInterval(relojAsis); st.firmas = {};
    apagarPendientes();
    $('ad-correo').textContent = '';
    vista('v-login');
    montarCaptcha();
  });

  // ---------------- datos ----------------
  async function cargarTodo() {
    const r = await Promise.all([
      sb.from('categorias').select('*').order('orden', { ascending: true }),
      sb.from('productos').select('*').order('id', { ascending: true }),
      sb.from('resenas').select('*').order('created_at', { ascending: false })
    ]);
    for (let i = 0; i < r.length; i++) { if (r[i].error) { falla('Cargando datos', r[i].error); return; } }
    st.categorias = r[0].data;
    st.productos = r[1].data;
    st.resenas = r[2].data;
    llenarSelectsCategoria();
    pintarProductos();
    pintarCategorias();
    pintarResenas();
    const aparte = [
      cargarVentas(),   // aparte: si la tabla aun no existe, lo demas del panel sigue funcionando
      cargarVideos(),   // aparte: tambien borra solos los videos vencidos al entrar al panel
      cargarHuellas(),  // aparte: busqueda por foto (huellas, tope del dia y ajustes; SQL 13)
      cargarOpiniones(), // aparte: opiniones de productos de la tienda (SQL 14)
      cargarCitas(),     // aparte: citas del taller (SQL 15); tambien borra las de mas de 3 meses
      cargarPqrs(),      // aparte: PQRS y aceptaciones de terminos (SQL 26)
      cargarAsistente()  // aparte: chat de la pagina (SQL 16); tambien borra las preguntas de mas de 3 meses
    ];
    // Cuando todo cargo: la campana de pendientes y, si hay algo esperando, se abre sola al entrar
    Promise.allSettled(aparte).then(function () { iniciarPendientes(); });
  }

  function padres() { return st.categorias.filter(function (c) { return c.padre_id === null; }).sort(function (a, b) { return a.orden - b.orden; }); }
  function hijos(id) { return st.categorias.filter(function (c) { return c.padre_id === id; }).sort(function (a, b) { return a.orden - b.orden; }); }
  function catPorId(id) { return st.categorias.find(function (c) { return c.id === id; }); }
  function rutaCat(id) {
    const c = catPorId(id);
    if (!c) return 'Sin categoría';
    const p = c.padre_id ? catPorId(c.padre_id) : null;
    return p ? p.nombre + ' › ' + c.nombre : c.nombre;
  }

  function llenarSelectsCategoria() {
    const filtro = $('p-cat');
    const previo = filtro.value;
    filtro.textContent = '';
    filtro.appendChild(new Option('Todas las categorías', ''));
    const ed = $('e-cat');
    ed.textContent = '';
    padres().forEach(function (p) {
      filtro.appendChild(new Option(p.nombre, 'p' + p.id));
      const g = document.createElement('optgroup');
      g.label = p.nombre;
      g.appendChild(new Option(p.nombre + ' (general)', String(p.id)));
      hijos(p.id).forEach(function (h) {
        filtro.appendChild(new Option('   › ' + h.nombre, 'h' + h.id));
        g.appendChild(new Option(h.nombre, String(h.id)));
      });
      ed.appendChild(g);
    });
    filtro.value = previo;
  }

  // ---------------- productos: lista ----------------
  function filtrados() {
    const palabras = norm($('p-buscar').value).split(/\s+/).filter(Boolean);
    const cat = $('p-cat').value;
    const estado = $('p-estado').value;
    let ids = null;
    if (cat.charAt(0) === 'p') { const id = Number(cat.slice(1)); ids = [id].concat(hijos(id).map(function (h) { return h.id; })); }
    if (cat.charAt(0) === 'h') ids = [Number(cat.slice(1))];
    return st.productos.filter(function (p) {
      if (ids && ids.indexOf(p.categoria_id) === -1) return false;
      if (estado === 'visibles' && !p.activo) return false;
      if (estado === 'ocultos' && p.activo) return false;
      if (estado === 'agotados' && p.disponible) return false;
      if (estado === 'oferta' && !p.precio_oferta) return false;
      if (estado === 'destacados' && !p.destacado) return false;
      if (estado === 'sinfoto' && (p.imagenes || []).length) return false;
      if (!palabras.length) return true;
      const t = norm([p.nombre, p.codigo, p.marca, (p.etiquetas || []).join(' ')].join(' '));
      return palabras.every(function (w) { return t.indexOf(w) !== -1; });
    }).sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
  }

  function interruptor(p, campo, titulo) {
    const l = el('label', 'ad-sw');
    l.title = titulo;
    const c = el('input');
    c.type = 'checkbox';
    c.checked = !!p[campo];
    c.setAttribute('aria-label', titulo + ': ' + p.nombre);
    c.addEventListener('change', async function () {
      c.disabled = true;
      const cambio = {};
      cambio[campo] = c.checked;
      const r = await sb.from('productos').update(cambio).eq('id', p.id).select().single();
      c.disabled = false;
      if (r.error) { c.checked = !c.checked; falla('Guardando', r.error); return; }
      Object.assign(p, r.data);
      aviso(titulo + (c.checked ? ': sí' : ': no'));
      pintarResumen();
    });
    l.appendChild(c);
    l.appendChild(el('span', 'ad-sw-txt', titulo));
    return l;
  }

  // Pesos colombianos sin decimales: el punto y la coma son separadores de miles.
  // "10.000", "10,000", "$ 10.000" y "10000" valen 10000. Vacio = null.
  function leerPesos(t) {
    const d = String(t || '').replace(/\D/g, '');
    return d === '' ? null : Number(d);
  }
  function ponerPesos(i, v) { i.value = v === null || v === undefined || v === '' ? '' : peso.format(v).replace(/[^\d.]/g, ''); }
  // Un precio de mas de 20 millones casi siempre es un cero de mas: se pide confirmar
  const PRECIO_ALTO = 20000000;
  function precioRaro(v) {
    return v !== null && v > PRECIO_ALTO && !window.confirm('El precio ' + peso.format(v) + ' es muy alto. ¿Es correcto? (revisa que no tenga un cero de más)');
  }
  // Una oferta de menos del 20 % del precio casi siempre es un error de digitacion: se pide confirmar
  function ofertaRara(oferta, precio) {
    return oferta !== null && precio > 0 && oferta < precio * 0.2 &&
      !window.confirm('La oferta (' + peso.format(oferta) + ') es menos del 20 % del precio (' + peso.format(precio) + '). ¿Es correcto?');
  }

  // ---------- Duracion de las ofertas (SQL 19: oferta_hasta). La base quita la oferta sola al vencer. ----------
  // Dos tipos: CON TIEMPO (fecha de fin; la tienda muestra la cuenta regresiva en vivo y la oferta se quita sola)
  // o FIJA (sin fecha de fin; queda hasta que la quites). En la base: fija = oferta_hasta vacio.
  // "N dias" = hasta las 11:59 p. m. (hora Colombia) del dia N, contando hoy como el dia 1.
  const DURACIONES = [['1', 'Termina hoy'], ['3', '3 días'], ['7', '7 días'], ['15', '15 días'], ['30', '30 días']];
  const DURA_NUEVA = '7';   // una oferta con tiempo dura 7 dias, salvo que se elija otra cosa
  const CLAVE_TIPO = 'dc-admin-tipo-oferta';   // ultimo tipo que elegiste: lo usan las ofertas nuevas
  function tipoPreferido() { try { return localStorage.getItem(CLAVE_TIPO) === 'fija' ? 'fija' : 'tiempo'; } catch (e) { return 'tiempo'; } }
  function recordarTipo(t) { try { localStorage.setItem(CLAVE_TIPO, t); } catch (e) { /* sin almacenamiento */ } }
  function tipoDe(p) { return p && p.precio_oferta ? (p.oferta_hasta ? 'tiempo' : 'fija') : ((p && p._tipo) || tipoPreferido()); }
  // Botones "Con tiempo" | "Fija" (los usa la fila del producto y el editor)
  function botonesTipo(alElegir) {
    const g = el('div', 'ad-tipo');
    g.setAttribute('role', 'group');
    [['tiempo', 'fas fa-stopwatch', 'Con tiempo'], ['fija', 'fas fa-thumbtack', 'Fija']].forEach(function (x) {
      const b = el('button', 'ad-tipo-b');
      b.type = 'button';
      b.dataset.tipo = x[0];
      b.appendChild(ico(x[1]));
      b.appendChild(document.createTextNode(' ' + x[2]));
      b.addEventListener('click', function () { if (!b.classList.contains('activo')) alElegir(x[0]); });
      g.appendChild(b);
    });
    return g;
  }
  function marcarTipo(g, tipo, apagado) {
    g.querySelectorAll('.ad-tipo-b').forEach(function (b) {
      const on = b.dataset.tipo === tipo;
      b.classList.toggle('activo', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.disabled = !!apagado;
    });
  }
  const FECHA_CORTA = new Intl.DateTimeFormat('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });
  // Casilla «Participa en Bájale el precio»: solo si ya se corrio el SQL 20 (columna sin_reto)
  function hayReto() { return st.productos.length > 0 && Object.prototype.hasOwnProperty.call(st.productos[0], 'sin_reto'); }
  function hayFinOferta() { return st.productos.length > 0 && Object.prototype.hasOwnProperty.call(st.productos[0], 'oferta_hasta'); }
  function finOferta(dias) {
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return new Date(Date.parse(hoy + 'T23:59:59-05:00') + (Number(dias) - 1) * 86400000).toISOString();
  }
  function textoFin(iso) { return 'hasta el ' + FECHA_CORTA.format(new Date(iso)); }
  // "mar 22 dic": corto para que quepa en la fila; la fecha completa queda en el title del selector
  const FECHA_DIA = new Intl.DateTimeFormat('es-CO', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'America/Bogota' });
  function diaCorto(iso) {
    const t = {};
    FECHA_DIA.formatToParts(new Date(iso)).forEach(function (x) { t[x.type] = x.value; });
    return (t.weekday + ' ' + t.day + ' ' + t.month).replace(/\./g, '');
  }
  function armarDuracion(sel, p, nueva) {
    sel.innerHTML = '';
    sel.title = '';
    if (!nueva && p && p.precio_oferta && p.oferta_hasta) {
      const o = el('option', '', 'Hasta ' + diaCorto(p.oferta_hasta));
      o.value = 'actual';
      sel.title = 'La oferta vence el ' + FECHA_CORTA.format(new Date(p.oferta_hasta));
      sel.appendChild(o);
    }
    DURACIONES.forEach(function (d) { const o = el('option', '', d[1]); o.value = d[0]; sel.appendChild(o); });
    const otro = el('option', '', 'Escribir días…');
    otro.value = 'otro';
    sel.appendChild(otro);
    if (p && p._dias) opcionDias(sel, Number(p._dias));
    sel.value = !nueva && p && p.precio_oferta && p.oferta_hasta ? 'actual' : ((p && p._dias) || DURA_NUEVA);
  }
  function leerDuracion(sel, p) {
    if (sel.value === 'actual') return p ? p.oferta_hasta : null;
    const n = Number(sel.value);
    return finOferta(n >= 1 && n <= DIAS_MAX ? n : DURA_NUEVA);
  }
  // "Otro: escribe los días" (pedido de Davier 2026-12-18): cualquier numero de 1 a DIAS_MAX.
  // El numero escrito queda como una opcion mas del selector ("20 días").
  const DIAS_MAX = 180;
  function opcionDias(sel, n) {
    if (!(n >= 1 && n <= DIAS_MAX)) return;
    const v = String(n);
    if (![].some.call(sel.options, function (o) { return o.value === v; })) {
      const o = el('option', '', n === 1 ? 'Termina hoy' : n + ' días');
      o.value = v;
      // en su puesto segun el numero, antes de "Otro"
      const sig = [].find.call(sel.options, function (x) { return x.value === 'otro' || (x.value !== 'actual' && Number(x.value) > n); });
      sel.insertBefore(o, sig || null);
    }
  }
  // Cajita "[ 20 ] días ✓" que aparece al elegir "Otro". alListo(n) recibe los dias ya validados.
  function cajaDias(sel, alListo) {
    const w = el('span', 'ad-dias');
    w.hidden = true;
    const i = el('input');
    i.type = 'number'; i.min = '1'; i.max = String(DIAS_MAX); i.step = '1';
    i.inputMode = 'numeric';
    i.placeholder = 'Ej.: 20';
    i.setAttribute('aria-label', 'Cuántos días dura la oferta (de 1 a ' + DIAS_MAX + ')');
    const b = el('button', 'ad-dias-ok');
    b.type = 'button';
    b.title = 'Aplicar';
    b.setAttribute('aria-label', 'Aplicar los días');
    b.appendChild(ico('fas fa-check'));
    w.appendChild(i);
    w.appendChild(el('span', 'ad-dias-txt', 'días'));
    w.appendChild(b);
    let previo = DURA_NUEVA;
    function cerrar(volver) {
      w.hidden = true;
      if (volver && sel.value === 'otro') sel.value = previo;
    }
    function aplicar() {
      const n = Number(i.value);
      if (!Number.isInteger(n) || n < 1 || n > DIAS_MAX) { aviso('Escribe un número entero de días, de 1 a ' + DIAS_MAX + '.', true); i.focus(); return; }
      w.hidden = true;
      opcionDias(sel, n);
      sel.value = String(n);
      alListo(n);
    }
    i.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); aplicar(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(true); sel.focus(); }
    });
    b.addEventListener('click', aplicar);
    return {
      nodo: w,
      abrir: function (antes) { previo = antes && antes !== 'otro' ? antes : DURA_NUEVA; i.value = ''; w.hidden = false; i.focus(); },
      cerrar: cerrar
    };
  }
  // Cuando sale el correo de ofertas (SQL 19): no es al instante; una vuelta de lunes a sabado a las 9:00 a. m.
  // (hora Colombia), maximo 1 correo por semana a cada cliente. Festivos: la base los salta sola.
  function avisoCorreo() {
    const t = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Bogota', weekday: 'short', hour: 'numeric', hour12: false })
      .formatToParts(new Date()).forEach(function (x) { t[x.type] = x.value; });
    const dia = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(t.weekday);   // 0 lunes ... 6 domingo
    const hora = Number(t.hour) % 24;
    let cuando;
    if (dia < 6 && hora < 9) cuando = 'hoy a las 9:00 a. m.';
    else if (dia === 5 || dia === 6) cuando = 'el lunes a las 9:00 a. m.';
    else cuando = 'mañana a las 9:00 a. m.';
    return 'Los clientes que aceptan ofertas la reciben por correo ' + cuando + ' (máximo 1 correo por semana a cada uno).';
  }
  // Fila del producto: "Tipo de oferta" = [Con tiempo | Fija] y, si es con tiempo, cuanto dura.
  // Sin precio de oferta tambien se puede elegir: queda listo para cuando escribas la oferta.
  function campoDuracion(p) {
    const w = el('div', 'ad-precio ad-dura');
    const tit = el('span', '', 'Tipo de oferta');
    tit.id = 'tipo-of-' + p.id;
    w.appendChild(tit);
    let ocupado = false;
    const g = botonesTipo(elegir);
    g.setAttribute('aria-labelledby', tit.id);
    const sel = el('select');
    sel.setAttribute('aria-label', 'Duración de la oferta de ' + p.nombre);
    const nota = el('small', 'ad-tipo-nota', 'Sin cuenta regresiva');
    const caja = cajaDias(sel, function (n) {
      p._dias = String(n);
      if (!p.precio_oferta) { pintar(); return; }
      guardar(finOferta(n), msgTiempo);
    });
    let anterior = '';
    w.appendChild(g);
    w.appendChild(sel);
    w.appendChild(caja.nodo);
    w.appendChild(nota);
    function pintar() {
      const hay = !!p.precio_oferta;
      const tipo = tipoDe(p);
      marcarTipo(g, tipo, ocupado);
      armarDuracion(sel, p, !hay);
      sel.disabled = ocupado;
      sel.hidden = tipo !== 'tiempo';
      if (tipo !== 'tiempo' || ocupado) caja.cerrar(false);
      anterior = sel.value;
      nota.hidden = tipo !== 'fija';
      sel.title = hay && p.oferta_hasta ? 'La oferta vence el ' + FECHA_CORTA.format(new Date(p.oferta_hasta)) : (hay ? '' : 'Se aplica cuando escribas el precio de oferta');
      // Etiqueta verde de la fila ("Oferta hasta 22 dic" / "Oferta fija"): aparece, cambia o se quita al momento
      const filaP = w.parentNode && w.parentNode.parentNode;
      const marcas = filaP ? filaP.querySelector('.ad-marcas') : null;
      if (marcas) {
        let chip = marcas.querySelector('.ad-chip-oferta');
        if (hay && !chip) {
          chip = el('span', 'ad-chip verde ad-chip-oferta');
          // mismo orden que al pintar la fila: ... Agotado, Oferta, Destacado, Sin foto
          const sig = [].find.call(marcas.children, function (c) { return c.classList.contains('azul') || c.textContent === 'Sin foto'; });
          marcas.insertBefore(chip, sig || null);
        }
        if (chip && !hay) chip.remove();
        else if (chip) chip.textContent = textoChip(p);
      }
    }
    async function guardar(fin, mensaje) {
      ocupado = true;
      pintar();
      const r = await sb.from('productos').update({ oferta_hasta: fin }).eq('id', p.id).select().single();
      ocupado = false;
      if (r.error) { pintar(); falla('Guardando el tipo de oferta', r.error); return; }
      Object.assign(p, r.data);
      pintar();
      aviso(mensaje());
    }
    function msgTiempo() { return 'Oferta con tiempo: va ' + textoFin(p.oferta_hasta) + '. La tienda muestra la cuenta regresiva y al final se quita sola.'; }
    function elegir(tipo) {
      recordarTipo(tipo);
      p._tipo = tipo;
      if (!p.precio_oferta) { pintar(); return; }
      if (tipo === 'fija') guardar(null, function () { return 'Oferta fija: sin cuenta regresiva. Queda hasta que la quites.'; });
      else guardar(finOferta(p._dias || DURA_NUEVA), msgTiempo);
    }
    sel.addEventListener('change', function () {
      if (sel.value === 'otro') { caja.abrir(anterior); return; }
      caja.cerrar(false);
      anterior = sel.value;
      if (sel.value !== 'actual') p._dias = sel.value;
      if (!p.precio_oferta) return;
      const fin = leerDuracion(sel, p);
      if (fin !== p.oferta_hasta) guardar(fin, msgTiempo);
    });
    pintar();
    p._dura = pintar;
    return w;
  }
  function textoChip(p) {
    return p.oferta_hasta ? 'Oferta hasta ' + new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' }).format(new Date(p.oferta_hasta)) : 'Oferta fija';
  }

  function campoPrecio(p, campo, etiqueta) {
    const w = el('label', 'ad-precio');
    w.appendChild(el('span', '', etiqueta));
    const i = el('input');
    i.type = 'text';
    i.inputMode = 'numeric';
    i.autocomplete = 'off';
    ponerPesos(i, p[campo]);
    i.placeholder = campo === 'precio_oferta' ? '—' : '';
    i.setAttribute('aria-label', etiqueta + ' de ' + p.nombre);
    async function guardar() {
      const v = leerPesos(i.value);
      if (v === (p[campo] || null)) { ponerPesos(i, v); return; }
      if (campo === 'precio' && (!v || v <= 0)) { ponerPesos(i, p.precio); aviso('El precio debe ser mayor que 0.', true); return; }
      if (campo === 'precio_oferta' && v !== null && v <= 0) { ponerPesos(i, p.precio_oferta); aviso('La oferta debe ser mayor que 0 (o déjala vacía).', true); return; }
      if (campo === 'precio_oferta' && v !== null && v >= p.precio) { ponerPesos(i, p.precio_oferta); aviso('La oferta debe ser menor que el precio.', true); return; }
      if (campo === 'precio' && p.precio_oferta && v <= p.precio_oferta) { ponerPesos(i, p.precio); aviso('El precio debe ser mayor que la oferta actual.', true); return; }
      if (campo === 'precio_oferta' && ofertaRara(v, p.precio)) { ponerPesos(i, p.precio_oferta); return; }
      if (campo === 'precio' && precioRaro(v)) { ponerPesos(i, p.precio); return; }
      const cambio = {};
      cambio[campo] = v;
      const ofertaNueva = campo === 'precio_oferta' && v !== null && !p.precio_oferta && hayFinOferta();
      if (ofertaNueva) cambio.oferta_hasta = tipoDe(p) === 'fija' ? null : finOferta(p._dias || DURA_NUEVA);
      i.disabled = true;
      const r = await sb.from('productos').update(cambio).eq('id', p.id).select().single();
      i.disabled = false;
      if (r.error) { ponerPesos(i, p[campo]); falla('Guardando precio', r.error); return; }
      Object.assign(p, r.data);
      ponerPesos(i, p[campo]);
      if (p._dura) p._dura();
      aviso(ofertaNueva
        ? (p.oferta_hasta
          ? 'Oferta con tiempo guardada: ' + peso.format(v) + ', ' + textoFin(p.oferta_hasta) + '. La tienda muestra la cuenta regresiva. '
          : 'Oferta fija guardada: ' + peso.format(v) + ' (sin tiempo: queda hasta que la quites). ') + avisoCorreo()
        : 'Precio guardado: ' + (v ? peso.format(v) : 'sin oferta'));
      pintarResumen();
    }
    i.addEventListener('change', guardar);
    i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } });
    w.appendChild(i);
    return w;
  }

  function fila(p) {
    const f = el('article', 'ad-fila' + (p.activo ? '' : ' oculto') + (p.disponible ? '' : ' agotado'));
    const img = el('img', 'ad-mini');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    const u = (p.imagenes || [])[0];
    if (u && /^https:\/\//.test(u)) img.src = u; else img.classList.add('vacia');
    f.appendChild(img);
    const info = el('div', 'ad-info');
    info.appendChild(el('strong', '', p.nombre));
    info.appendChild(el('span', 'ad-meta', p.codigo + ' · ' + rutaCat(p.categoria_id) + ((p.imagenes || []).length > 1 ? ' · ' + p.imagenes.length + ' fotos' : '')));
    const marcas = el('div', 'ad-marcas');
    if (!p.activo) marcas.appendChild(el('span', 'ad-chip gris', 'Oculto'));
    if (!p.disponible) marcas.appendChild(el('span', 'ad-chip rojo', 'Agotado'));
    if (p.precio_oferta) marcas.appendChild(el('span', 'ad-chip verde ad-chip-oferta', textoChip(p)));
    if (p.destacado) marcas.appendChild(el('span', 'ad-chip azul', 'Destacado'));
    if (!(p.imagenes || []).length) marcas.appendChild(el('span', 'ad-chip gris', 'Sin foto'));
    info.appendChild(marcas);
    f.appendChild(info);
    const precios = el('div', 'ad-precios');
    precios.appendChild(campoPrecio(p, 'precio', 'Precio'));
    precios.appendChild(campoPrecio(p, 'precio_oferta', 'Oferta'));
    if (hayFinOferta()) precios.appendChild(campoDuracion(p));
    f.appendChild(precios);
    const sw = el('div', 'ad-sws');
    sw.appendChild(interruptor(p, 'disponible', 'Disponible'));
    sw.appendChild(interruptor(p, 'activo', 'Visible'));
    sw.appendChild(interruptor(p, 'destacado', 'Destacado'));
    f.appendChild(sw);
    const acc = el('div', 'ad-acc');
    const ed = el('button', 'ad-btn sec');
    ed.type = 'button';
    ed.appendChild(ico('fas fa-pen'));
    ed.appendChild(document.createTextNode(' Editar'));
    ed.addEventListener('click', function () { abrirEditor(p); });
    acc.appendChild(ed);
    acc.appendChild(botonBorrar('Borrar', function () { return borrarProducto(p); }));
    f.appendChild(acc);
    return f;
  }

  function botonBorrar(texto, accion) {
    const b = el('button', 'ad-btn peligro');
    b.type = 'button';
    b.appendChild(ico('fas fa-trash-can'));
    const t = document.createTextNode(' ' + texto);
    b.appendChild(t);
    let armado = false, tm = null;
    b.addEventListener('click', async function () {
      if (!armado) {
        armado = true;
        t.nodeValue = ' Confirmar';
        b.classList.add('armado');
        tm = setTimeout(function () { armado = false; t.nodeValue = ' ' + texto; b.classList.remove('armado'); }, 4000);
        return;
      }
      clearTimeout(tm);
      b.disabled = true;
      await accion();
      b.disabled = false;
    });
    return b;
  }

  function pintarResumen() {
    const P = st.productos;
    const n = function (f) { return P.filter(f).length; };
    $('p-resumen').textContent = cuenta(P.length, 'producto', 'productos') + ' · ' + cuenta(n(function (p) { return p.activo; }), 'visible', 'visibles') + ' · ' +
      cuenta(n(function (p) { return !p.disponible; }), 'agotado', 'agotados') + ' · ' + cuenta(n(function (p) { return !p.activo; }), 'oculto', 'ocultos') + ' · ' +
      n(function (p) { return !(p.imagenes || []).length; }) + ' sin foto';
  }

  function pintarProductos() {
    pintarResumen();
    const lista = filtrados();
    const total = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
    if (st.pagina > total) st.pagina = total;
    const cont = $('p-lista');
    cont.textContent = '';
    if (!lista.length) cont.appendChild(el('p', 'ad-centro', 'No hay productos con ese filtro.'));
    lista.slice((st.pagina - 1) * POR_PAGINA, st.pagina * POR_PAGINA).forEach(function (p) { cont.appendChild(fila(p)); });
    $('p-paginas').hidden = lista.length <= POR_PAGINA;
    $('p-pag').textContent = st.pagina + ' / ' + total + ' (' + lista.length + ')';
    $('p-ant').disabled = st.pagina <= 1;
    $('p-sig').disabled = st.pagina >= total;
  }

  let tBuscar = null;
  $('p-buscar').addEventListener('input', function () { clearTimeout(tBuscar); tBuscar = setTimeout(function () { st.pagina = 1; pintarProductos(); }, 200); });
  $('p-cat').addEventListener('change', function () { st.pagina = 1; pintarProductos(); });
  $('p-estado').addEventListener('change', function () { st.pagina = 1; pintarProductos(); });
  $('p-ant').addEventListener('click', function () { st.pagina--; pintarProductos(); window.scrollTo(0, 0); });
  $('p-sig').addEventListener('click', function () { st.pagina++; pintarProductos(); window.scrollTo(0, 0); });
  $('p-nuevo').addEventListener('click', function () { abrirEditor(null); });

  // ---------------- fotos ----------------
  function rutaDeUrl(u) { return typeof u === 'string' && u.indexOf(PUBLICA) === 0 ? decodeURIComponent(u.slice(PUBLICA.length)) : null; }

  async function aWebp(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(file.name + ': usa JPG, PNG o WebP');
    if (file.size > 25 * 1024 * 1024) throw new Error(file.name + ': supera 25 MB');
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) { throw new Error(file.name + ': no se pudo leer la imagen'); }
    const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    let calidad = 0.85, blob = null;
    while (calidad >= 0.5) {
      blob = await new Promise(function (ok) { c.toBlob(ok, 'image/webp', calidad); });
      if (blob && blob.size <= 1.9 * 1024 * 1024) break;
      calidad -= 0.15;
    }
    if (!blob || blob.type !== 'image/webp') throw new Error('Tu navegador no pudo convertir a WebP. Usa Chrome o Edge.');
    return blob;
  }

  async function subirFotos(files) {
    const cod = $('e-codigo').value.trim();
    const base = RE_COD.test(cod) ? cod : 'nuevo';
    const nota = $('e-subiendo');
    for (let i = 0; i < files.length; i++) {
      if (st.fotos.length >= 8) { aviso('Máximo 8 fotos por producto.', true); break; }
      st.subiendo++;
      nota.hidden = false;
      nota.textContent = 'Subiendo foto ' + (i + 1) + ' de ' + files.length + '…';
      try {
        const blob = await aWebp(files[i]);
        const ruta = base + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '.webp';
        const r = await sb.storage.from(BUCKET).upload(ruta, blob, { contentType: 'image/webp', cacheControl: '31536000', upsert: false });
        if (r.error) throw r.error;
        st.fotos.push({ url: PUBLICA + ruta, nueva: true });
        pintarFotos();
      } catch (e) { falla('Foto', e); }
      finally { st.subiendo--; }
    }
    nota.hidden = st.subiendo === 0;
  }

  function pintarFotos() {
    const cont = $('e-fotos');
    cont.textContent = '';
    if (!st.fotos.length) { cont.appendChild(el('p', 'ad-nota', 'Sin fotos todavía.')); return; }
    st.fotos.forEach(function (f, i) {
      const c = el('div', 'ad-foto' + (i === 0 ? ' principal' : ''));
      const img = el('img');
      img.src = f.url;
      img.alt = 'Foto ' + (i + 1);
      img.draggable = false;
      c.appendChild(img);
      arrastrable(c, i);
      if (i === 0) c.appendChild(el('span', 'ad-foto-tag', 'Principal'));
      const b = el('div', 'ad-foto-btns');
      function boton(icono, titulo, fn, deshab) {
        const x = el('button', 'ad-mini-btn');
        x.type = 'button';
        x.title = titulo;
        x.setAttribute('aria-label', titulo);
        x.disabled = !!deshab;
        x.appendChild(ico('fas ' + icono));
        x.addEventListener('click', fn);
        b.appendChild(x);
      }
      boton('fa-star', 'Poner como principal', function () { st.fotos.unshift(st.fotos.splice(i, 1)[0]); pintarFotos(); }, i === 0);
      boton('fa-arrow-left', 'Mover a la izquierda', function () { const t = st.fotos[i - 1]; st.fotos[i - 1] = st.fotos[i]; st.fotos[i] = t; pintarFotos(); }, i === 0);
      boton('fa-arrow-right', 'Mover a la derecha', function () { const t = st.fotos[i + 1]; st.fotos[i + 1] = st.fotos[i]; st.fotos[i] = t; pintarFotos(); }, i === st.fotos.length - 1);
      boton('fa-xmark', 'Quitar foto', function () { st.fotos.splice(i, 1); pintarFotos(); });
      c.appendChild(b);
      cont.appendChild(c);
    });
  }

  // Ordenar las fotos ARRASTRANDO con el mouse (pedido de Davier 2026-12-18). Los botones siguen igual
  // (en el celular se ordena con ellos). Soltar una foto sobre otra la pone en ese lugar.
  let arrastrada = null;
  function arrastrable(c, i) {
    c.draggable = true;
    c.title = 'Arrastra para cambiar el orden';
    c.addEventListener('dragstart', function (e) {
      arrastrada = i;
      c.classList.add('arrastrando');
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'foto-' + i); } catch (x) { /* navegador viejo */ }
    });
    c.addEventListener('dragend', function () {
      arrastrada = null;
      document.querySelectorAll('#e-fotos .ad-foto').forEach(function (x) { x.classList.remove('arrastrando', 'destino'); });
    });
    c.addEventListener('dragover', function (e) {
      if (arrastrada === null || arrastrada === i) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (x) { /* nada */ }
      c.classList.add('destino');
    });
    c.addEventListener('dragleave', function (e) { if (!c.contains(e.relatedTarget)) c.classList.remove('destino'); });
    c.addEventListener('drop', function (e) {
      if (arrastrada === null || arrastrada === i) return;
      e.preventDefault();
      const f = st.fotos.splice(arrastrada, 1)[0];
      st.fotos.splice(i, 0, f);
      arrastrada = null;
      pintarFotos();
      if (i === 0) aviso('Foto principal cambiada. Pulsa «Guardar» para que quede.');
    });
  }

  $('e-archivos').addEventListener('change', function () {
    const files = Array.prototype.slice.call(this.files || []);
    this.value = '';
    if (files.length) subirFotos(files);
  });

  // Borra del almacenamiento las fotos que ya no usa ningun producto
  async function limpiarFotos(urls, exceptoId) {
    const rutas = urls.filter(function (u) {
      if (!rutaDeUrl(u)) return false;
      return !st.productos.some(function (p) { return p.id !== exceptoId && (p.imagenes || []).indexOf(u) !== -1; });
    }).map(rutaDeUrl);
    if (!rutas.length) return;
    const r = await sb.storage.from(BUCKET).remove(rutas);
    if (r.error) console.error('No se pudieron borrar fotos viejas:', r.error);
  }

  // ---------------- editor ----------------
  function siguienteCodigo() {
    let max = 4000;
    st.productos.forEach(function (p) { const m = /^DC-(\d+)$/.exec(p.codigo || ''); if (m) max = Math.max(max, Number(m[1])); });
    return 'DC-' + (max + 1);
  }

  // Contador de codigos bajo la casilla "Código" (pedido de Davier 2026-12-18): por donde va la cuenta,
  // cual es el siguiente libre y aviso AL MOMENTO si el codigo escrito ya lo tiene otro producto.
  function pintarAyudaCodigo() {
    const ayuda = $('e-cod-ayuda');
    const sig = siguienteCodigo();
    const ult = Number(sig.slice(3)) - 1;
    const v = $('e-codigo').value.trim().toUpperCase();
    const otro = v ? st.productos.find(function (x) { return x.codigo === v && (!st.editando || x.id !== st.editando.id); }) : null;
    ayuda.textContent = '';
    ayuda.classList.toggle('mal', !!otro);
    const txt = function (t) { ayuda.appendChild(document.createTextNode(t)); };
    const cod = function (c) { ayuda.appendChild(el('b', 'ad-cod', c)); };
    if (otro) { txt('Ese código ya lo tiene: ' + recorte(otro.nombre, 60)); return; }
    if (ult > 4000) { txt('Último usado: '); cod('DC-' + ult); txt('. '); }
    if (st.editando) { txt('El siguiente libre es '); cod(sig); txt('.'); return; }
    if (v === sig) { txt('Este es el siguiente libre.'); return; }
    txt('El siguiente libre es '); cod(sig); txt('. ');
    const usar = el('button', 'ad-cod-usar', 'Usar ' + sig);
    usar.type = 'button';
    usar.addEventListener('click', function () { $('e-codigo').value = sig; pintarAyudaCodigo(); $('e-nombre').focus(); });
    ayuda.appendChild(usar);
  }
  function recorte(t, n) { t = String(t || ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
  $('e-codigo').addEventListener('input', pintarAyudaCodigo);

  function abrirEditor(p) {
    st.editando = p;
    st.origenSv = null;      // solicitud de venta de la que sale (ver productoDesdeSolicitud)
    st.fotos = (p ? (p.imagenes || []) : []).map(function (u) { return { url: u, nueva: false }; });
    $('ed-titulo').textContent = p ? 'Editar: ' + p.nombre : 'Nuevo producto';
    $('e-codigo').value = p ? p.codigo : siguienteCodigo();
    pintarAyudaCodigo();
    $('e-nombre').value = p ? p.nombre : '';
    $('e-cat').value = p && p.categoria_id ? String(p.categoria_id) : '';
    $('e-marca').value = p && p.marca ? p.marca : '';
    ponerPesos($('e-precio'), p ? p.precio : '');
    ponerPesos($('e-oferta'), p ? p.precio_oferta : '');
    $('e-dura-fila').hidden = !hayFinOferta();
    st.tipoEd = tipoDe(p);
    armarDuracion($('e-dura'), p, !(p && p.precio_oferta));
    cajaEd.cerrar(false);
    st.duraEd = $('e-dura').value;
    pintarTipoEditor();
    $('e-stock').value = p && p.stock !== null && p.stock !== undefined ? p.stock : '';
    $('e-disp').checked = p ? !!p.disponible : true;
    $('e-activo').checked = p ? !!p.activo : true;
    $('e-dest').checked = p ? !!p.destacado : false;
    $('e-reto-fila').hidden = !hayReto();
    $('e-reto').checked = p ? !p.sin_reto : true;
    $('e-corta').value = p && p.descripcion_corta ? p.descripcion_corta : '';
    $('e-larga').value = p && p.descripcion ? p.descripcion : '';
    $('e-tags').value = p && p.etiquetas ? p.etiquetas.join(', ') : '';
    $('e-error').hidden = true;
    pintarFotos();
    $('ed').hidden = false;
    document.body.classList.add('ad-bloqueo');
    $('e-nombre').focus();
  }

  async function cerrarEditor() {
    if (st.subiendo > 0) { aviso('Espera a que terminen de subir las fotos.', true); return; }
    // Fotos subidas en esta edicion que no se guardaron: se borran
    const nuevas = st.fotos.filter(function (f) { return f.nueva; }).map(function (f) { return f.url; });
    st.fotos = [];
    $('ed').hidden = true;
    document.body.classList.remove('ad-bloqueo');
    if (nuevas.length) await limpiarFotos(nuevas, null);
  }

  $('ed').addEventListener('click', function (e) { if (e.target.closest('[data-cerrar]')) cerrarEditor(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('ed').hidden) cerrarEditor(); });

  function errorEditor(t) { const x = $('e-error'); x.textContent = t; x.hidden = false; }

  // Editor: "Tipo de oferta" [Con tiempo | Fija]
  const tipoEditor = botonesTipo(function (t) { st.tipoEd = t; recordarTipo(t); pintarTipoEditor(); });
  tipoEditor.setAttribute('aria-labelledby', 'e-tipo-tit');
  $('e-tipo-botones').appendChild(tipoEditor);
  // "Otro: escribe los días" en el editor: el numero queda como opcion del selector y se guarda con "Guardar"
  const cajaEd = cajaDias($('e-dura'), function () { st.duraEd = $('e-dura').value; });
  $('e-dura').insertAdjacentElement('afterend', cajaEd.nodo);
  $('e-dura').addEventListener('change', function () {
    if (this.value === 'otro') { cajaEd.abrir(st.duraEd); return; }
    cajaEd.cerrar(false);
    st.duraEd = this.value;
  });
  function pintarTipoEditor() {
    const t = st.tipoEd || tipoPreferido();
    marcarTipo(tipoEditor, t, false);
    $('e-dura').hidden = t !== 'tiempo';
    if (t !== 'tiempo') cajaEd.cerrar(true);
    $('e-tipo-ayuda').textContent = t === 'tiempo'
      ? 'La tienda muestra la cuenta regresiva en vivo y, al vencer, la oferta se quita sola.'
      : 'Sin cuenta regresiva: la oferta queda hasta que la quites.';
  }

  $('f-ed').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    if (st.subiendo > 0) { errorEditor('Espera a que terminen de subir las fotos.'); return; }
    const codigo = $('e-codigo').value.trim().toUpperCase();
    const precio = leerPesos($('e-precio').value);
    const oferta = leerPesos($('e-oferta').value);
    const stock = leerPesos($('e-stock').value);
    const catId = Number($('e-cat').value);
    if (!RE_COD.test(codigo)) { errorEditor('Código inválido: 3 a 24 letras, números o guiones.'); return; }
    if (st.productos.some(function (x) { return x.codigo === codigo && (!st.editando || x.id !== st.editando.id); })) { errorEditor('Ya existe un producto con el código ' + codigo + '.'); return; }
    if ($('e-nombre').value.trim().length < 2) { errorEditor('Escribe el nombre.'); return; }
    if (!catId) { errorEditor('Elige la categoría.'); return; }
    if (!(precio > 0)) { errorEditor('El precio debe ser mayor que 0.'); return; }
    if (oferta !== null && !(oferta > 0 && oferta < precio)) { errorEditor('La oferta debe ser mayor que 0 y menor que el precio.'); return; }
    if (stock !== null && stock < 0) { errorEditor('El stock no puede ser negativo.'); return; }
    if (precioRaro(precio)) { $('e-precio').focus(); return; }
    if (ofertaRara(oferta, precio)) { $('e-oferta').focus(); return; }
    if (hayFinOferta() && oferta !== null && st.tipoEd !== 'fija' && $('e-dura').value === 'otro') { errorEditor('Escribe cuántos días dura la oferta y pulsa ✓ (o Enter).'); return; }
    const datos = {
      codigo: codigo,
      nombre: $('e-nombre').value.trim(),
      categoria_id: catId,
      marca: $('e-marca').value.trim() || null,
      precio: precio,
      precio_oferta: oferta,
      stock: stock,
      disponible: $('e-disp').checked,
      activo: $('e-activo').checked,
      destacado: $('e-dest').checked,
      descripcion_corta: $('e-corta').value.trim() || null,
      descripcion: $('e-larga').value.trim() || null,
      etiquetas: $('e-tags').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 20),
      imagenes: st.fotos.map(function (f) { return f.url; })
    };
    if (hayReto()) datos.sin_reto = !$('e-reto').checked;
    if (hayFinOferta()) datos.oferta_hasta = oferta === null || st.tipoEd === 'fija' ? null : leerDuracion($('e-dura'), st.editando);
    const b = $('e-guardar');
    b.disabled = true;
    try {
      const anterior = st.editando ? (st.editando.imagenes || []).slice() : [];
      const r = st.editando
        ? await sb.from('productos').update(datos).eq('id', st.editando.id).select().single()
        : await sb.from('productos').insert(datos).select().single();
      if (r.error) { falla('Guardando producto', r.error); return; }
      if (st.editando) Object.assign(st.editando, r.data); else st.productos.push(r.data);
      if (!st.editando && st.origenSv) {
        const sv = st.origenSv;
        const notaSv = ((sv.nota ? sv.nota + '\n' : '') + 'Producto ' + r.data.codigo + ' creado (oculto hasta revisarlo en el taller).').slice(0, 500);
        const y = await sb.from('solicitudes_venta').update({ nota: notaSv }).eq('id', sv.id).select().single();
        if (!y.error) Object.assign(sv, y.data);
        st.origenSv = null;
        if (st.ventas && st.ventas !== 'falta') pintarVentas();
      }
      const quitadas = anterior.filter(function (u) { return datos.imagenes.indexOf(u) === -1; });
      st.fotos = [];
      $('ed').hidden = true;
      document.body.classList.remove('ad-bloqueo');
      await limpiarFotos(quitadas, r.data.id);
      aviso('Producto guardado.');
      pintarProductos();
      pintarCategorias();
      // Foto principal nueva o cambiada: su huella para "Buscar con foto" se calcula sola, sin esperar
      const guardado = st.productos.find(function (x) { return x.id === r.data.id; });
      if (guardado) calcularHuellas([guardado], true);
    } finally { b.disabled = false; }
  });

  async function borrarProducto(p) {
    const r = await sb.from('productos').delete().eq('id', p.id);
    if (r.error) { falla('Borrando', r.error); return; }
    st.productos = st.productos.filter(function (x) { return x.id !== p.id; });
    await limpiarFotos(p.imagenes || [], p.id);
    aviso('Producto borrado.');
    pintarProductos();
    pintarCategorias();
  }

  // ---------------- busqueda por foto: huellas de los productos y tope diario ----------------
  // Cada producto tiene la huella de su foto principal en la tabla CERRADA huellas_productos (SQL 13):
  // solo el admin la lee y escribe; la tienda la recibe por la funcion foto_huellas(), que tiene un tope
  // diario para cuidar los datos de Supabase. Se calcula aqui, en el navegador, con el mismo huella.js de
  // la tienda. Pendientes: productos con foto y sin huella, o cuya foto principal cambio (huella_de
  // distinta). Sin foto: se borra la huella. Aqui tambien se ve el uso del dia y se cambia el tope.
  const huellas = { modulo: null, corriendo: false, parar: false, tabla: null, ajustes: null, uso: [] };
  function hayColumnaHuella() { return huellas.tabla === true; }
  function fotoPrincipal(p) { const u = (p.imagenes || [])[0]; return typeof u === 'string' && /^https:\/\//.test(u) ? u : null; }
  function huellaPendiente(p) {
    const u = fotoPrincipal(p);
    return u ? p.huella_de !== u : !!p.huella_de;
  }
  function diaColombia() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  async function cargarHuellas() {
    const mes = diaColombia().slice(0, 8) + '01';
    const r = await Promise.all([
      sb.from('huellas_productos').select('producto_id,huella_de').limit(5000),
      sb.from('foto_ajustes').select('activa,tope_diario,tope_por_cliente').eq('id', 1).single(),
      sb.from('foto_uso').select('dia,descargas,en_pausa,por_cliente').gte('dia', mes)
    ]);
    // Sin el SQL 23 (limite por cliente) esas columnas no existen: se piden las de siempre
    if (r[1].error) r[1] = await sb.from('foto_ajustes').select('activa,tope_diario').eq('id', 1).single();
    if (r[2].error) r[2] = await sb.from('foto_uso').select('dia,descargas,en_pausa').gte('dia', mes);
    huellas.tabla = !r[0].error;
    if (huellas.tabla) {
      const de = {};
      r[0].data.forEach(function (h) { de[h.producto_id] = h.huella_de; });
      st.productos.forEach(function (p) { p.huella_de = de[p.id] || null; });
    }
    huellas.ajustes = r[1].error ? null : r[1].data;
    huellas.uso = r[2].error ? [] : (r[2].data || []);
    pintarHuellas();
  }
  function pintarUso() {
    const caja = $('p-foto-control');
    const a = huellas.ajustes;
    caja.hidden = !a;
    if (!a) return;
    const hoy = diaColombia();
    const dia = huellas.uso.find(function (u) { return u.dia === hoy; }) || { descargas: 0, en_pausa: 0 };
    const mes = huellas.uso.reduce(function (t, u) { return t + (u.descargas || 0); }, 0);
    let txt;
    if (!a.activa) txt = 'Apagada: la tienda no muestra "Buscar con foto".';
    else {
      txt = 'Hoy: ' + dia.descargas + ' de ' + a.tope_diario + ' descargas de la lista · Este mes: ' + mes + ' (unos ' + Math.max(1, Math.round(mes * 0.1)) + ' MB).';
      if (dia.descargas >= a.tope_diario) txt += ' Llegó al tope: en pausa hasta mañana; los clientes van al buscador escrito y a WhatsApp.';
      if (dia.en_pausa) txt += ' ' + dia.en_pausa + (dia.en_pausa === 1 ? ' cliente la encontró' : ' clientes la encontraron') + ' en pausa hoy.';
      if (dia.por_cliente) txt += ' ' + dia.por_cliente + (dia.por_cliente === 1 ? ' vez se frenó' : ' veces se frenó') + ' a un cliente por pasar su límite.';
    }
    $('p-foto-uso').textContent = txt;
    if (document.activeElement !== $('p-foto-tope')) $('p-foto-tope').value = a.tope_diario;
    const hayCli = Object.prototype.hasOwnProperty.call(a, 'tope_por_cliente');
    $('p-foto-cli-fila').hidden = !hayCli;
    if (hayCli && document.activeElement !== $('p-foto-cli')) $('p-foto-cli').value = a.tope_por_cliente;
    $('p-foto-activa').checked = !!a.activa;
  }
  function pintarHuellas() {
    refrescarPendientes();
    const caja = $('p-foto');
    if (!caja) return;
    caja.hidden = !st.productos.length;
    const btn = $('p-foto-calc');
    if (huellas.tabla === null) { $('p-foto-estado').textContent = 'Revisando...'; btn.hidden = true; return; }
    if (!hayColumnaHuella()) {
      $('p-foto-estado').textContent = 'Para activar "Buscar con foto" en la tienda, falta correr el SQL 13 (13_tope_busqueda_por_foto.sql) en Supabase.';
      btn.hidden = true;
      $('p-foto-control').hidden = true;
      return;
    }
    pintarUso();
    if (huellas.corriendo) return;
    const conFoto = st.productos.filter(fotoPrincipal);
    const listos = conFoto.filter(function (p) { return !huellaPendiente(p); }).length;
    const faltan = st.productos.filter(huellaPendiente).length;
    $('p-foto-estado').textContent = faltan
      ? listos + ' de ' + conFoto.length + ' productos con foto ya se pueden encontrar por foto. Faltan ' + faltan + '.'
      : 'Listo: los ' + conFoto.length + ' productos con foto se pueden encontrar por foto.' + (huellas.ajustes && huellas.ajustes.activa ? ' La tienda ya muestra "Buscar con foto".' : '');
    btn.hidden = !faltan;
    $('p-foto-calc-txt').textContent = 'Calcular las que faltan (' + faltan + ')';
  }
  function avanceHuellas(texto, p) {
    $('p-foto-estado').textContent = texto;
    $('p-foto-barra').hidden = p === undefined;
    if (p !== undefined) $('p-foto-avance').style.width = Math.round(p * 100) + '%';
  }
  // Calcula y guarda la huella de los productos dados (o de todos los pendientes). silencioso: sin barra (al guardar un producto)
  async function calcularHuellas(lista, silencioso) {
    if (huellas.corriendo || !hayColumnaHuella()) return;
    const pendientes = (lista || st.productos).filter(huellaPendiente);
    if (!pendientes.length) { pintarHuellas(); return; }
    huellas.corriendo = true;
    huellas.parar = false;
    const btn = $('p-foto-calc');
    if (!silencioso) { btn.hidden = false; $('p-foto-calc-txt').textContent = 'Detener'; }
    let hechos = 0;
    let fallas = 0;
    try {
      const H = huellas.modulo || (huellas.modulo = await import('/huella.js'));
      if (!H.soportado()) throw new Error('Este navegador no puede calcular huellas. Usa Chrome o Edge actualizado.');
      const ya = await H.yaDescargado();
      await H.preparar(function (x) { if (!silencioso && !ya) avanceHuellas('Preparando el modelo (solo la primera vez en este computador, unos ' + H.DESCARGA_MB + ' MB)... ' + Math.round(x * 100) + '%', x); });
      for (const p of pendientes) {
        if (huellas.parar) break;
        if (!silencioso) avanceHuellas('Calculando ' + (hechos + fallas + 1) + ' de ' + pendientes.length + ': ' + p.nombre, (hechos + fallas) / pendientes.length);
        const u = fotoPrincipal(p);
        try {
          let r;
          if (u) {
            const resp = await fetch(u, { cache: 'no-store' });
            if (!resp.ok) throw new Error('foto HTTP ' + resp.status);
            const huella = H.codificar(await H.huellaDe(await resp.blob()));
            r = await sb.from('huellas_productos')
              .upsert({ producto_id: p.id, huella: huella, huella_de: u, actualizado: new Date().toISOString() }, { onConflict: 'producto_id' })
              .select('producto_id').single();
          } else {
            r = await sb.from('huellas_productos').delete().eq('producto_id', p.id);
          }
          if (r.error) throw r.error;
          p.huella_de = u;
          hechos++;
        } catch (e) { fallas++; console.error('Huella de ' + p.codigo + ':', e); }
      }
    } catch (e) {
      falla('Busqueda por foto', e);
    } finally {
      huellas.corriendo = false;
      $('p-foto-barra').hidden = true;
      pintarHuellas();
      if (!silencioso && (hechos || fallas)) aviso(hechos + ' huella' + (hechos === 1 ? '' : 's') + ' calculada' + (hechos === 1 ? '' : 's') + (fallas ? '. ' + fallas + ' no se pudieron (revisa su foto e intenta de nuevo).' : '.'), fallas > 0);
    }
  }
  $('p-foto-calc').addEventListener('click', function () {
    if (huellas.corriendo) { huellas.parar = true; $('p-foto-calc-txt').textContent = 'Deteniendo...'; return; }
    calcularHuellas(null, false);
  });
  window.addEventListener('beforeunload', function (e) { if (huellas.corriendo) { e.preventDefault(); e.returnValue = ''; } });
  // Encender/apagar y tope por dia (foto_ajustes, SQL 13)
  $('p-foto-guardar').addEventListener('click', async function () {
    const tope = Number($('p-foto-tope').value);
    if (!Number.isInteger(tope) || tope < 0 || tope > 5000) { aviso('El tope por día debe ser un número entero entre 0 y 5000.', true); $('p-foto-tope').focus(); return; }
    const conCli = !$('p-foto-cli-fila').hidden;
    const cli = Number($('p-foto-cli').value);
    if (conCli && (!Number.isInteger(cli) || cli < 0 || cli > 1000)) { aviso('El límite por cliente debe ser un número entero entre 0 y 1000 (0 = sin límite).', true); $('p-foto-cli').focus(); return; }
    const b = this;
    b.disabled = true;
    try {
      const cambio = { activa: $('p-foto-activa').checked, tope_diario: tope };
      if (conCli) cambio.tope_por_cliente = cli;
      const r = await sb.from('foto_ajustes').update(cambio).eq('id', 1).select(conCli ? 'activa,tope_diario,tope_por_cliente' : 'activa,tope_diario').single();
      if (r.error) { falla('Guardando ajustes de busqueda por foto', r.error); return; }
      huellas.ajustes = r.data;
      pintarHuellas();
      aviso(r.data.activa
        ? 'Listo: búsqueda por foto encendida, tope de ' + r.data.tope_diario + ' por día' +
          (conCli ? (r.data.tope_por_cliente ? ' y ' + r.data.tope_por_cliente + ' por cliente.' : ' y sin límite por cliente.') : '.')
        : 'Listo: búsqueda por foto apagada en la tienda.');
    } finally { b.disabled = false; }
  });

  // ---------------- producto desde una solicitud de venta ----------------
  // "Aceptar" en Ventas abre el editor de productos YA LLENO con los datos y las fotos de la
  // solicitud: solo revisas y das Guardar. Queda OCULTO en la tienda ("Visible" sin marcar) hasta
  // que recibas el equipo en el taller. El precio es el que pidio el cliente: ajusta tu comision.
  // El IMEI y el nombre del cliente NO pasan al producto (son privados).
  async function productoDesdeSolicitud(s) {
    if (st.subiendo > 0) { aviso('Espera a que terminen de subir las fotos.', true); return; }
    const partes = String(s.categoria || '').split('›').map(function (t) { return t.trim(); });
    const sub = partes.length > 1 ? st.categorias.find(function (c) { return c.padre_id !== null && norm(c.nombre) === norm(partes[1]); }) : null;
    abrirEditor(null);
    st.origenSv = s;
    $('ed-titulo').textContent = 'Nuevo producto desde ' + numeroSv(s);
    $('e-nombre').value = [s.marca, s.modelo, s.capacidad, s.color].filter(Boolean).join(' ').slice(0, 120);
    $('e-cat').value = sub ? String(sub.id) : '';
    $('e-marca').value = s.marca || '';
    ponerPesos($('e-precio'), s.precio);
    $('e-stock').value = '1';
    $('e-disp').checked = true;
    $('e-activo').checked = false;
    $('e-dest').checked = false;
    $('e-reto').checked = false;   // consignacion: el precio lo pone el dueno del equipo, no se le hace descuento
    $('e-corta').value = 'Usado · ' + (s.estado_equipo || '');
    $('e-larga').value = ['Estado: ' + (s.estado_equipo || ''), s.capacidad ? 'Capacidad: ' + s.capacidad : '', s.color ? 'Color: ' + s.color : '', s.detalles || '']
      .filter(Boolean).join('\n');
    $('e-tags').value = [s.marca, s.modelo, s.capacidad, s.color, 'usado'].filter(Boolean).join(', ');
    if (!sub) errorEditor('Elige la categoría: la solicitud dice "' + (s.categoria || 'sin categoría') + '".');
    // Las fotos pasan del almacen privado de solicitudes al de la tienda (se borran si cierras sin guardar)
    const rutas = (s.fotos || []).slice(0, 8);
    const nota = $('e-subiendo');
    const cod = $('e-codigo').value.trim();
    for (let i = 0; i < rutas.length; i++) {
      st.subiendo++;
      nota.hidden = false;
      nota.textContent = 'Copiando foto ' + (i + 1) + ' de ' + rutas.length + ' de la solicitud…';
      try {
        const d = await sb.storage.from(BUCKET_VENTAS).download(rutas[i]);
        if (d.error) throw d.error;
        const blob = await aWebp(d.data);
        const ruta = cod + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '.webp';
        const r = await sb.storage.from(BUCKET).upload(ruta, blob, { contentType: 'image/webp', cacheControl: '31536000', upsert: false });
        if (r.error) throw r.error;
        if ($('ed').hidden) { await limpiarFotos([PUBLICA + ruta], null); break; }   // cerro el editor a mitad
        st.fotos.push({ url: PUBLICA + ruta, nueva: true });
        pintarFotos();
      } catch (e) { falla('Copiando foto', e); }
      finally { st.subiendo--; }
    }
    nota.hidden = st.subiendo === 0;
    if (!$('ed').hidden) aviso('Revisa los datos y dale Guardar. Queda oculto en la tienda hasta que marques "Visible en la tienda".');
  }

  // ---------------- exportar ----------------
  $('p-exportar').addEventListener('click', function () {
    const cab = ['codigo', 'nombre', 'categoria', 'marca', 'precio', 'precio_oferta', 'disponible', 'visible', 'destacado', 'stock', 'descripcion_corta', 'etiquetas', 'imagenes'];
    const q = function (v) { v = v === null || v === undefined ? '' : String(v); return /[",;\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const filas = filtrados().map(function (p) {
      return [p.codigo, p.nombre, rutaCat(p.categoria_id), p.marca, p.precio, p.precio_oferta, p.disponible ? 'si' : 'no', p.activo ? 'si' : 'no',
        p.destacado ? 'si' : 'no', p.stock, p.descripcion_corta, (p.etiquetas || []).join(', '), (p.imagenes || []).join(' ')].map(q).join(';');
    });
    const blob = new Blob(['﻿' + cab.join(';') + '\r\n' + filas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'daviercell-productos-' + hoyColombia() + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });

  // ---------------- categorias ----------------
  function contarEn(id) { return st.productos.filter(function (p) { return p.categoria_id === id; }).length; }

  // ---- Frases del buscador: que no se repitan entre categorias ----
  // Se comparan sin mayusculas, tildes, signos (¿?¡!.,:) ni espacios de mas.
  function normFrase(t) { return norm(t).replace(/[¿?¡!.,;:"'«»()\-]/g, ' ').replace(/\s+/g, ' ').trim(); }
  // Devuelve el aviso si la frase choca con otra categoria; vacio si esta bien.
  function choqueFrase(c, texto) {
    const t = normFrase(texto);
    if (!t) return '';
    for (let i = 0; i < st.categorias.length; i++) {
      const o = st.categorias[i];
      if (o.id === c.id) continue;
      if (o.frase_buscador && normFrase(o.frase_buscador) === t) {
        return 'Esa frase ya la tiene "' + o.nombre + '". Escribe otra para que no se repita en el buscador.';
      }
      // tambien choca con lo que la pagina dice sola de otra categoria ("Busca: Parlantes"...)
      const n = normFrase(o.nombre);
      const auto = [n, 'busca ' + n, 'buscas ' + n, 'encuentra ' + n, 'encuentra ' + n + ' aqui', 'tenemos ' + n, 'explora ' + n, 'muy pronto ' + n];
      if (!o.frase_buscador && auto.indexOf(t) !== -1) {
        return 'Esa frase ya sale sola para "' + o.nombre + '". Escribe otra para que no se repita.';
      }
    }
    return '';
  }

  function filaCat(c, esHija) {
    const f = el('div', 'ad-cat' + (esHija ? ' hija' : ''));
    const nombre = el('input');
    nombre.type = 'text';
    nombre.value = c.nombre;
    nombre.maxLength = 60;
    nombre.setAttribute('aria-label', 'Nombre de la categoría');
    const orden = el('input');
    orden.type = 'number';
    orden.value = c.orden;
    orden.step = '1';
    orden.className = 'ad-orden';
    orden.setAttribute('aria-label', 'Orden');
    const lab = el('label', 'ad-check');
    const act = el('input');
    act.type = 'checkbox';
    act.checked = !!c.activa;
    lab.appendChild(act);
    lab.appendChild(document.createTextNode(' Activa'));
    const n = esHija ? contarEn(c.id) : contarEn(c.id) + hijos(c.id).reduce(function (s, h) { return s + contarEn(h.id); }, 0);
    // Letrero del buscador de la tienda (campos del SQL 8; si aun no existen, no se muestran)
    const conLetrero = Object.prototype.hasOwnProperty.call(c, 'frase_buscador');
    let frase = null;
    let enBuscador = null;
    let letrero = null;
    if (conLetrero) {
      letrero = el('div', 'ad-cat-letrero');
      const lf = el('label', 'ad-cat-frase');
      lf.appendChild(el('span', '', 'Frase en el buscador'));
      frase = el('input');
      frase.type = 'text';
      frase.value = c.frase_buscador || '';
      frase.placeholder = n ? 'Automática (ej.: Busca: ' + c.nombre + ')' : 'Automática (ej.: Muy pronto: ' + c.nombre + ')';
      lf.appendChild(frase);
      // aviso en vivo mientras escribe
      const avisoFrase = el('p', 'ad-cat-aviso');
      avisoFrase.setAttribute('role', 'status');
      avisoFrase.hidden = true;
      frase.addEventListener('input', function () {
        const m = choqueFrase(c, frase.value);
        avisoFrase.textContent = m ? '⚠ ' + m : '';
        avisoFrase.hidden = !m;
        frase.classList.toggle('choca', !!m);
        frase.setAttribute('aria-invalid', m ? 'true' : 'false');
      });
      lf.appendChild(avisoFrase);
      const lb = el('label', 'ad-check');
      enBuscador = el('input');
      enBuscador.type = 'checkbox';
      enBuscador.checked = c.en_buscador !== false;
      lb.appendChild(enBuscador);
      lb.appendChild(document.createTextNode(' Mostrar en el buscador'));
      letrero.appendChild(lf);
      letrero.appendChild(lb);
    }
    const guardar = el('button', 'ad-btn sec', 'Guardar');
    guardar.type = 'button';
    guardar.addEventListener('click', async function () {
      const nom = nombre.value.trim();
      if (nom.length < 2) { aviso('Nombre muy corto.', true); return; }
      const ord = Number(String(orden.value).replace(',', '.'));
      const datos = { nombre: nom, orden: isFinite(ord) ? Math.round(ord) : 0, activa: act.checked };
      if (conLetrero) {
        const fr = frase.value.replace(/\s+/g, ' ').trim();
        if (fr.length === 1) { aviso('La frase del buscador es muy corta (déjala vacía para que sea automática).', true); return; }
        const choque = choqueFrase(c, fr);
        if (choque) { aviso(choque, true); frase.focus(); return; }
        datos.frase_buscador = fr || null;
        datos.en_buscador = enBuscador.checked;
      }
      const r = await sb.from('categorias').update(datos).eq('id', c.id).select().single();
      // la base tambien lo impide (SQL 9): por si otra sesion del admin guardo la misma frase
      if (r.error && r.error.code === '23505') { aviso('Esa frase ya la usa otra categoría. Escribe otra.', true); frase && frase.focus(); return; }
      if (r.error) { falla('Guardando categoría', r.error); return; }
      Object.assign(c, r.data);
      llenarSelectsCategoria();
      pintarCategorias();
      aviso('Categoría guardada.');
    });
    f.appendChild(nombre);
    f.appendChild(orden);
    f.appendChild(lab);
    f.appendChild(el('span', 'ad-meta', cuenta(n, 'producto', 'productos')));
    f.appendChild(guardar);
    if (!esHija) {
      const sub = el('button', 'ad-btn sec', '+ Subcategoría');
      sub.type = 'button';
      sub.addEventListener('click', function () { crearCategoria(c); });
      f.appendChild(sub);
    }
    if (n === 0 && (esHija || !hijos(c.id).length)) {
      f.appendChild(botonBorrar('Borrar', async function () {
        const r = await sb.from('categorias').delete().eq('id', c.id);
        if (r.error) { falla('Borrando categoría', r.error); return; }
        st.categorias = st.categorias.filter(function (x) { return x.id !== c.id; });
        llenarSelectsCategoria();
        pintarCategorias();
        aviso('Categoría borrada.');
      }));
    }
    if (letrero) f.appendChild(letrero);
    return f;
  }

  async function crearCategoria(padre) {
    const nom = (window.prompt(padre ? 'Nombre de la nueva subcategoría de ' + padre.nombre + ':' : 'Nombre de la nueva categoría principal:') || '').trim();
    if (!nom) return;
    if (nom.length < 2 || nom.length > 60) { aviso('El nombre debe tener entre 2 y 60 caracteres.', true); return; }
    let s = slug(nom);
    if (st.categorias.some(function (c) { return c.slug === s; })) s = slug((padre ? padre.slug + '-' : '') + nom);
    if (st.categorias.some(function (c) { return c.slug === s; })) s = s + '-' + Date.now().toString(36).slice(-4);
    const hermanos = padre ? hijos(padre.id) : padres();
    const orden = hermanos.reduce(function (m, c) { return Math.max(m, c.orden || 0); }, 0) + 1;
    const r = await sb.from('categorias').insert({ nombre: nom, slug: s, orden: orden, activa: true, padre_id: padre ? padre.id : null }).select().single();
    if (r.error) { falla('Creando categoría', r.error); return; }
    st.categorias.push(r.data);
    llenarSelectsCategoria();
    pintarCategorias();
    aviso('Categoría creada.');
  }
  $('c-nueva').addEventListener('click', function () { crearCategoria(null); });

  function pintarCategorias() {
    const cont = $('c-lista');
    cont.textContent = '';
    padres().forEach(function (p) {
      const g = el('section', 'ad-catgrupo');
      g.appendChild(filaCat(p, false));
      hijos(p.id).forEach(function (h) { g.appendChild(filaCat(h, true)); });
      cont.appendChild(g);
    });
  }

  // ---------------- resenas ----------------
  function pintarResenas() {
    const pend = st.resenas.filter(function (r) { return !r.aprobada; }).length;
    const b = $('ad-pend');
    b.textContent = String(pend);
    b.hidden = pend === 0;
    refrescarPendientes();
    const filtro = $('r-filtro').value;
    const lista = st.resenas.filter(function (r) { return filtro === 'todas' || (filtro === 'aprobadas' ? r.aprobada : !r.aprobada); });
    const cont = $('r-lista');
    cont.textContent = '';
    if (!lista.length) { cont.appendChild(el('p', 'ad-centro', filtro === 'pendientes' ? 'No hay reseñas pendientes.' : 'No hay reseñas.')); return; }
    lista.forEach(function (r) {
      const c = el('article', 'ad-resena' + (r.aprobada ? ' ok' : ''));
      const cab = el('div', 'ad-resena-cab');
      cab.appendChild(el('strong', '', r.nombre || 'Anónimo'));
      cab.appendChild(el('span', 'ad-est', '★'.repeat(r.estrellas || 0) + '☆'.repeat(5 - (r.estrellas || 0))));
      cab.appendChild(el('span', 'ad-meta', fecha(r.created_at)));
      c.appendChild(cab);
      c.appendChild(el('p', '', r.comentario || ''));
      const acc = el('div', 'ad-acc');
      const t = el('button', 'ad-btn' + (r.aprobada ? ' sec' : ''), r.aprobada ? 'Ocultar' : 'Aprobar y publicar');
      t.type = 'button';
      t.addEventListener('click', async function () {
        const x = await sb.from('resenas').update({ aprobada: !r.aprobada }).eq('id', r.id).select().single();
        if (x.error) { falla('Reseña', x.error); return; }
        Object.assign(r, x.data);
        pintarResenas();
        aviso(r.aprobada ? 'Reseña publicada.' : 'Reseña ocultada.');
      });
      acc.appendChild(t);
      acc.appendChild(botonBorrar('Borrar', async function () {
        const x = await sb.from('resenas').delete().eq('id', r.id);
        if (x.error) { falla('Reseña', x.error); return; }
        st.resenas = st.resenas.filter(function (y) { return y.id !== r.id; });
        pintarResenas();
        aviso('Reseña borrada.');
      }));
      c.appendChild(acc);
      cont.appendChild(c);
    });
  }
  $('r-filtro').addEventListener('change', pintarResenas);

  // ---------------- opiniones de productos de la tienda (SQL 14) ----------------
  // Distintas de las resenas del taller. Las escriben clientes con cuenta desde la ficha del producto.
  // El trigger de la base no deja que el admin cambie el texto ni las estrellas: solo aprobar u ocultar.
  async function cargarOpiniones() {
    const r = await sb.from('opiniones_productos').select('id,producto_id,nombre,estrellas,comentario,aprobada,creada,editada')
      .order('creada', { ascending: false }).limit(1000);
    if (r.error) {
      if (/does not exist|could not find|PGRST205|42P01/i.test((r.error.code || '') + ' ' + (r.error.message || ''))) { st.opiniones = 'falta'; pintarOpiniones(); return; }
      falla('Opiniones de la tienda', r.error);
      return;
    }
    st.opiniones = r.data || [];
    pintarOpiniones();
  }
  function pintarOpiniones() {
    refrescarPendientes();
    const cont = $('op-lista');
    const b = $('op-pend');
    cont.textContent = '';
    if (st.opiniones === 'falta') {
      b.hidden = true;
      cont.appendChild(el('p', 'ad-centro', 'Falta correr el SQL 14 (opiniones de productos) en Supabase.'));
      return;
    }
    const todas = Array.isArray(st.opiniones) ? st.opiniones : [];
    const pend = todas.filter(function (o) { return !o.aprobada; }).length;
    b.textContent = String(pend);
    b.hidden = pend === 0;
    const filtro = $('op-filtro').value;
    const lista = todas.filter(function (o) { return filtro === 'todas' || (filtro === 'aprobadas' ? o.aprobada : !o.aprobada); });
    if (!lista.length) { cont.appendChild(el('p', 'ad-centro', filtro === 'pendientes' ? 'No hay opiniones pendientes.' : 'No hay opiniones.')); return; }
    const porId = {};
    st.productos.forEach(function (p) { porId[p.id] = p; });
    lista.forEach(function (o) {
      const p = porId[o.producto_id];
      const c = el('article', 'ad-resena' + (o.aprobada ? ' ok' : ''));
      c.appendChild(el('span', 'ad-op-prod', p ? p.codigo + ' · ' + p.nombre : 'Producto ' + o.producto_id));
      const cab = el('div', 'ad-resena-cab');
      cab.appendChild(el('strong', '', o.nombre || 'Cliente'));
      cab.appendChild(el('span', 'ad-est', '★'.repeat(o.estrellas || 0) + '☆'.repeat(5 - (o.estrellas || 0))));
      cab.appendChild(el('span', 'ad-meta', fecha(o.creada) + (o.editada ? ' · editada ' + fecha(o.editada) : '')));
      c.appendChild(cab);
      c.appendChild(el('p', '', o.comentario || ''));
      const acc = el('div', 'ad-acc');
      const t = el('button', 'ad-btn' + (o.aprobada ? ' sec' : ''), o.aprobada ? 'Ocultar' : 'Aprobar y publicar');
      t.type = 'button';
      t.addEventListener('click', async function () {
        t.disabled = true;
        const x = await sb.from('opiniones_productos').update({ aprobada: !o.aprobada }).eq('id', o.id).select('id,producto_id,nombre,estrellas,comentario,aprobada,creada,editada').single();
        t.disabled = false;
        if (x.error) { falla('Opinión', x.error); return; }
        Object.assign(o, x.data);
        pintarOpiniones();
        aviso(o.aprobada ? 'Opinión publicada en la tienda.' : 'Opinión ocultada.');
      });
      acc.appendChild(t);
      acc.appendChild(botonBorrar('Borrar', async function () {
        const x = await sb.from('opiniones_productos').delete().eq('id', o.id);
        if (x.error) { falla('Opinión', x.error); return; }
        st.opiniones = st.opiniones.filter(function (y) { return y.id !== o.id; });
        pintarOpiniones();
        aviso('Opinión borrada.');
      }));
      c.appendChild(acc);
      cont.appendChild(c);
    });
  }
  $('op-filtro').addEventListener('change', pintarOpiniones);

  // ---------------- solicitudes de venta (Vende con nosotros) ----------------
  // Las crea el cliente desde /vender (funcion crear_solicitud_venta del SQL 6). Las fotos estan en un
  // espacio PRIVADO: se ven con enlaces firmados que vencen en 1 hora. Solo un admin con 2FA puede verlas.
  const BUCKET_VENTAS = 'vender-fotos';
  const DIAS_GUARDAR = 180;            // politica de privacidad: lo no aceptado se borra a los 6 meses
  const PRECIO_RECOMENDADO = 50000;    // minimo sugerido en el borrador de consignacion
  const ESTADOS_SV = { nueva: ['Nueva', 'azul'], aceptada: ['Aceptada', 'verde'], rechazada: ['Rechazada', 'gris'] };
  st.ventas = null;                    // null = aun no carga; 'falta' = no se ha corrido el SQL 6
  st.firmas = {};                      // ruta -> { url, vence }
  let limpiezaHecha = false;

  function numeroSv(s) { return 'V-' + String(s.id).padStart(4, '0'); }
  function imeiOk(v) {
    if (!/^\d{15}$/.test(v || '')) return false;
    let suma = 0;
    for (let i = 0; i < 15; i++) { let d = Number(v[i]); if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; } suma += d; }
    return suma % 10 === 0;
  }
  function pintarPendVentas() {
    const n = Array.isArray(st.ventas) ? st.ventas.filter(function (s) { return s.estado === 'nueva'; }).length : 0;
    $('sv-pend').textContent = String(n);
    $('sv-pend').hidden = n === 0;
    refrescarPendientes();
  }

  async function cargarVentas() {
    const r = await sb.from('solicitudes_venta').select('*').order('created_at', { ascending: false }).limit(1000);
    if (r.error) {
      if (/does not exist|could not find|PGRST205|42P01/i.test((r.error.code || '') + ' ' + (r.error.message || ''))) { st.ventas = 'falta'; pintarPendVentas(); if (!$('t-ventas').hidden) pintarVentas(); return; }
      falla('Solicitudes de venta', r.error);
      return;
    }
    st.ventas = r.data || [];
    pintarPendVentas();
    if (!$('t-ventas').hidden) pintarVentas();
    if (!limpiezaHecha) { limpiezaHecha = true; limpiarVentas(); }
  }

  // Limpieza automatica, una vez por ingreso al panel:
  // 1) solicitudes NO aceptadas de hace mas de 6 meses (fotos y datos), 2) fotos sueltas de mas de 1 dia
  //    que no quedaron en ninguna solicitud (por ejemplo, el cliente cerro la pagina a mitad de la subida).
  async function limpiarVentas() {
    try {
      const limite = Date.now() - DIAS_GUARDAR * 864e5;
      const viejas = st.ventas.filter(function (s) { return s.estado !== 'aceptada' && new Date(s.created_at).getTime() < limite; });
      let borradas = 0, sueltas = 0;
      for (const s of viejas) {
        const f = await sb.storage.from(BUCKET_VENTAS).remove(s.fotos || []);
        if (f.error) { console.warn('Limpieza fotos', f.error); continue; }
        const x = await sb.from('solicitudes_venta').delete().eq('id', s.id);
        if (x.error) { console.warn('Limpieza solicitud', x.error); continue; }
        st.ventas = st.ventas.filter(function (y) { return y.id !== s.id; });
        borradas++;
      }
      if (st.ventas.length >= 1000) return;   // no se cargaron todas: mejor no tocar fotos que podrian estar en uso
      const usadas = new Set();
      st.ventas.forEach(function (s) { (s.fotos || []).forEach(function (p) { usadas.add(p); }); });
      const hace1dia = Date.now() - 864e5;
      const carpetas = await sb.storage.from(BUCKET_VENTAS).list('', { limit: 1000 });
      if (carpetas.error) throw carpetas.error;
      for (const c of carpetas.data || []) {
        if (c.id || !/^\d{4}-\d{2}-\d{2}$/.test(c.name)) continue;        // solo carpetas de fecha
        const a = await sb.storage.from(BUCKET_VENTAS).list(c.name, { limit: 1000 });
        if (a.error) continue;
        const quitar = (a.data || []).filter(function (o) {
          const ruta = c.name + '/' + o.name;
          return o.id && !usadas.has(ruta) && new Date(o.created_at).getTime() < hace1dia;
        }).map(function (o) { return c.name + '/' + o.name; });
        if (quitar.length) { const x = await sb.storage.from(BUCKET_VENTAS).remove(quitar); if (!x.error) sueltas += quitar.length; }
      }
      if (borradas || sueltas) {
        pintarPendVentas();
        if (!$('t-ventas').hidden) pintarVentas();
        aviso('Limpieza automática: ' + borradas + ' solicitudes de más de 6 meses y ' + sueltas + ' fotos sueltas borradas.');
      }
    } catch (e) { console.warn('Limpieza de ventas', e); }
  }

  async function firmar(rutas) {
    const ahora = Date.now();
    const faltan = rutas.filter(function (p) { const f = st.firmas[p]; return !f || f.vence < ahora + 5 * 60e3; });
    for (let i = 0; i < faltan.length; i += 100) {
      const r = await sb.storage.from(BUCKET_VENTAS).createSignedUrls(faltan.slice(i, i + 100), 3600);
      if (r.error) { falla('Fotos de venta', r.error); return; }
      (r.data || []).forEach(function (x) { if (x.signedUrl && x.path) st.firmas[x.path] = { url: x.signedUrl, vence: ahora + 3600e3 }; });
    }
  }

  // Revision rapida: lo que Davier tiene que mirar antes de aceptar
  function revision(s) {
    const r = [];
    const n = (s.fotos || []).length;
    r.push(n >= 3 ? [true, n + ' fotos'] : [false, 'Solo ' + n + (n === 1 ? ' foto' : ' fotos') + ' (pide más por WhatsApp)']);
    const esCel = /celular/i.test(s.categoria);
    if (s.imei) r.push(imeiOk(s.imei) ? [true, 'IMEI con formato válido (verifícalo en el taller)'] : [false, 'IMEI con formato inválido']);
    else if (esCel) r.push([false, 'Sin IMEI']);
    r.push(s.precio >= PRECIO_RECOMENDADO ? [true, 'Precio desde ' + peso.format(PRECIO_RECOMENDADO)] : [false, 'Precio bajo el mínimo recomendado (' + peso.format(PRECIO_RECOMENDADO) + ')']);
    const partes = (s.categoria || '').split('›').map(function (x) { return norm(x).trim(); });
    if (/^otro:/i.test(s.categoria)) r.push([false, 'Categoría "Otro": decide dónde publicarlo']);
    else {
      const sub = partes[partes.length - 1];
      const existe = st.categorias.some(function (c) { return c.padre_id !== null && norm(c.nombre).trim() === sub; });
      r.push(existe ? [true, 'La categoría existe en la tienda'] : [false, 'La categoría "' + (s.categoria.split('›').pop() || '').trim() + '" aún no existe en la tienda: créala antes de publicar']);
    }
    return r;
  }

  function textoSv(s) {
    const l = [numeroSv(s) + ' · ' + fecha(s.created_at), 'Categoría: ' + s.categoria];
    if (s.marca) l.push('Marca: ' + s.marca);
    l.push('Modelo: ' + s.modelo);
    if (s.capacidad) l.push('Capacidad: ' + s.capacidad);
    if (s.color) l.push('Color: ' + s.color);
    l.push('Estado: ' + s.estado_equipo, 'Precio que espera: ' + peso.format(s.precio));
    if (s.imei) l.push('IMEI: ' + s.imei);
    if (s.detalles) l.push('Detalles: ' + s.detalles);
    l.push('Cliente: ' + s.nombre);
    return l.join('\n');
  }

  function tarjetaSv(s) {
    const c = el('article', 'sv-card ' + s.estado);
    const cab = el('div', 'sv-cab');
    cab.appendChild(el('strong', 'sv-num', numeroSv(s)));
    const e = ESTADOS_SV[s.estado] || ['?', 'gris'];
    cab.appendChild(el('span', 'ad-chip ' + e[1], e[0]));
    cab.appendChild(el('span', 'ad-meta', fecha(s.created_at) + ' · ' + s.nombre));
    c.appendChild(cab);

    const cuerpo = el('div', 'sv-cuerpo');
    // Galeria: foto grande + miniaturas
    const gal = el('div', 'sv-galeria');
    const grande = el('a', 'sv-grande');
    grande.target = '_blank'; grande.rel = 'noopener noreferrer';
    grande.title = 'Abrir en tamaño completo';
    const img = el('img');
    img.alt = 'Foto 1 de ' + numeroSv(s);
    grande.appendChild(img);
    gal.appendChild(grande);
    const minis = el('div', 'sv-minis');
    function ver(i) {
      const f = st.firmas[s.fotos[i]];
      img.src = f ? f.url : '';
      img.alt = 'Foto ' + (i + 1) + ' de ' + numeroSv(s);
      grande.href = f ? f.url : '#';
      minis.querySelectorAll('button').forEach(function (b, j) { b.classList.toggle('activa', j === i); b.setAttribute('aria-pressed', String(j === i)); });
    }
    (s.fotos || []).forEach(function (p, i) {
      const b = el('button', 'sv-mini');
      b.type = 'button';
      b.setAttribute('aria-label', 'Ver foto ' + (i + 1));
      const m = el('img');
      const f = st.firmas[p];
      if (f) m.src = f.url;
      m.alt = '';
      b.appendChild(m);
      b.addEventListener('click', function () { ver(i); });
      minis.appendChild(b);
    });
    gal.appendChild(minis);
    cuerpo.appendChild(gal);
    if ((s.fotos || []).length) ver(0);

    // Datos y revision
    const info = el('div', 'sv-info');
    const dl = el('dl', 'sv-datos');
    function dato(k, v) { if (!v) return; dl.appendChild(el('dt', '', k)); dl.appendChild(el('dd', '', v)); }
    dato('Categoría', s.categoria);
    dato('Producto', [s.marca, s.modelo].filter(Boolean).join(' '));
    dato('Capacidad', s.capacidad);
    dato('Color', s.color);
    dato('Estado', s.estado_equipo);
    dato('Precio que espera', peso.format(s.precio));
    dato('IMEI', s.imei);
    dato('Detalles', s.detalles);
    info.appendChild(dl);
    if (s.imei) {
      const a = el('a', 'ad-link sv-imei', 'Consultar IMEI en imeicolombia.com.co ›');
      a.href = 'https://www.imeicolombia.com.co/'; a.target = '_blank'; a.rel = 'noopener noreferrer';
      info.appendChild(a);
    }
    const rev = el('ul', 'sv-revision');
    revision(s).forEach(function (x) {
      const li = el('li', x[0] ? 'si' : 'no');
      li.appendChild(ico(x[0] ? 'fas fa-circle-check' : 'fas fa-triangle-exclamation'));
      li.appendChild(document.createTextNode(' ' + x[1]));
      rev.appendChild(li);
    });
    info.appendChild(rev);
    const nota = el('textarea', 'sv-nota');
    nota.rows = 2; nota.maxLength = 500;
    nota.placeholder = 'Nota interna (opcional): por qué se rechaza, qué acordaron...';
    nota.value = s.nota || '';
    nota.setAttribute('aria-label', 'Nota de ' + numeroSv(s));
    info.appendChild(nota);
    cuerpo.appendChild(info);
    c.appendChild(cuerpo);

    const acc = el('div', 'ad-acc');
    async function cambiar(estado) {
      const x = await sb.from('solicitudes_venta').update({ estado: estado, nota: nota.value.trim() || null, revisada_at: estado === 'nueva' ? null : new Date().toISOString() }).eq('id', s.id).select().single();
      if (x.error) { falla('Solicitud', x.error); return; }
      Object.assign(s, x.data);
      pintarPendVentas();
      pintarVentas();
      if (estado !== 'aceptada') aviso(numeroSv(s) + (estado === 'rechazada' ? ' rechazada.' : ' vuelve a nuevas.'));
    }
    function boton(texto, icono, cls, fn) {
      const b = el('button', 'ad-btn ' + cls);
      b.type = 'button';
      b.appendChild(ico(icono));
      b.appendChild(document.createTextNode(' ' + texto));
      b.addEventListener('click', async function () { b.disabled = true; await fn(); b.disabled = false; });
      acc.appendChild(b);
    }
    if (s.estado !== 'aceptada') boton('Aceptar y crear producto', 'fas fa-check', 'sv-aceptar', async function () {
      await cambiar('aceptada');
      if (s.estado === 'aceptada') await productoDesdeSolicitud(s);
    });
    else boton('Crear producto', 'fas fa-box-open', 'sv-aceptar', function () { return productoDesdeSolicitud(s); });
    if (s.estado !== 'rechazada') boton('Rechazar', 'fas fa-xmark', 'sec', function () { return cambiar('rechazada'); });
    if (s.estado !== 'nueva') boton('Volver a nueva', 'fas fa-rotate-left', 'sec', function () { return cambiar('nueva'); });
    boton('Guardar nota', 'fas fa-floppy-disk', 'sec', async function () {
      const x = await sb.from('solicitudes_venta').update({ nota: nota.value.trim() || null }).eq('id', s.id).select().single();
      if (x.error) { falla('Nota', x.error); return; }
      Object.assign(s, x.data);
      aviso('Nota guardada.');
    });
    boton('Copiar datos', 'fas fa-copy', 'sec', async function () {
      try { await navigator.clipboard.writeText(textoSv(s)); aviso('Datos copiados.'); }
      catch (e) { aviso('No se pudo copiar. Selecciona el texto a mano.', true); }
    });
    acc.appendChild(botonBorrar('Borrar', async function () {
      const f = await sb.storage.from(BUCKET_VENTAS).remove(s.fotos || []);
      if (f.error) { falla('Borrando fotos', f.error); return; }
      const x = await sb.from('solicitudes_venta').delete().eq('id', s.id);
      if (x.error) { falla('Borrando solicitud', x.error); return; }
      st.ventas = st.ventas.filter(function (y) { return y.id !== s.id; });
      pintarPendVentas();
      pintarVentas();
      aviso(numeroSv(s) + ' borrada con sus fotos.');
    }));
    c.appendChild(acc);
    return c;
  }

  let pintandoSv = 0;
  async function pintarVentas() {
    const cont = $('sv-lista');
    if (st.ventas === null) { cont.textContent = ''; cont.appendChild(el('p', 'ad-centro', 'Cargando…')); return; }
    if (st.ventas === 'falta') {
      cont.textContent = '';
      const p = el('div', 'ad-caja sv-falta');
      p.appendChild(el('strong', '', 'Falta un paso en Supabase'));
      p.appendChild(el('p', 'ad-sub', 'Para recibir solicitudes con fotos hay que correr el archivo 6_solicitudes_de_venta.sql en Supabase › SQL Editor. Mientras tanto, la página de vender manda las solicitudes por WhatsApp.'));
      cont.appendChild(p);
      return;
    }
    const filtro = $('sv-filtro').value;
    const lista = st.ventas.filter(function (s) { return filtro === 'todas' || s.estado === filtro; }).slice(0, 60);
    const yo = ++pintandoSv;
    await firmar([].concat.apply([], lista.map(function (s) { return s.fotos || []; })));
    if (yo !== pintandoSv) return;       // otro pintado mas nuevo ya va en camino
    cont.textContent = '';
    if (!lista.length) { cont.appendChild(el('p', 'ad-centro', filtro === 'nueva' ? 'No hay solicitudes nuevas.' : 'No hay solicitudes.')); return; }
    lista.forEach(function (s) { cont.appendChild(tarjetaSv(s)); });
  }
  $('sv-filtro').addEventListener('change', pintarVentas);
  $('sv-recargar').addEventListener('click', async function () { const b = this; b.disabled = true; await cargarVentas(); b.disabled = false; });

  // ---------------- videos de la tienda ("Productos en video") ----------------
  // Davier sube videos cortos de sus productos y salen al inicio de la tienda.
  // Antes de subir, el panel los PREPARA en este mismo computador: los achica a maximo 720 x 1280,
  // corta a 60 segundos, los graba en MP4 liviano (unos 5 MB por cada 30 s) y saca una foto de portada.
  // Asi cargan en celulares sencillos y no se gasta el plan gratis de Supabase (1 GB de archivos).
  // Archivos en el espacio publico "videos"; la lista en la tabla videos_tienda (SQL 11).
  const BUCKET_VIDEOS = 'videos';
  const PUB_VIDEOS = SUPABASE_URL + '/storage/v1/object/public/' + BUCKET_VIDEOS + '/';
  const MAX_SEG = 60;
  const MAX_BYTES = 19 * 1024 * 1024;          // el espacio "videos" acepta hasta 20 MB por archivo
  const PLAN_BYTES = 1024 * 1024 * 1024;       // 1 GB de archivos en el plan gratis (fotos + videos)
  // Vida de cada video: sale DIAS_VIDEO dias en la tienda y luego se borra solo. Ese dia la base deja de
  // entregarlo a la tienda (SQL 11); el panel borra sus archivos la proxima vez que se abre.
  // Si un video nuevo no cabe, se borran los mas antiguos hasta que quepa (hacerEspacio).
  const DIAS_VIDEO = 30;
  const DIA = 86400000;
  const CUPO_VIDEOS = 500 * 1048576;           // los videos no pasan de 500 MB...
  const CUPO_TOTAL = 900 * 1048576;            // ...y fotos + videos no pasan de 900 MB (margen dentro del 1 GB)
  const fmtDia = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: 'numeric', month: 'short', year: 'numeric' });
  const nv = { archivo: null, url: '', duracion: 0, ancho: 0, alto: 0, trabajando: false };
  st.videos = [];
  // Hora oficial (la del servidor de Supabase), para no depender del reloj de este computador.
  // null = no se pudo saber: entonces no se borra nada solo (la tienda igual los esconde a tiempo).
  let desfase = null;
  async function sincronizarHora() {
    try {
      const antes = Date.now();
      const r = await sb.rpc('hora_servidor');
      if (r.error || !r.data) return;
      const servidor = new Date(r.data).getTime();
      if (!isNaN(servidor)) desfase = servidor - (antes + Date.now()) / 2;
    } catch (e) { /* sin hora oficial */ }
  }
  function ahora() { return Date.now() + (desfase || 0); }
  function venceAt(v) { return v.vence_at ? new Date(v.vence_at).getTime() : new Date(v.created_at).getTime() + DIAS_VIDEO * DIA; }
  function vencido(v) { return desfase !== null && venceAt(v) <= ahora(); }
  function textoVence(v) {
    const ms = venceAt(v) - ahora();
    const dias = Math.ceil(ms / DIA);
    if (ms <= 0) return 'Vencido: se borra al abrir el panel';
    if (ms < DIA) return 'Sale de la tienda hoy (' + Math.max(1, Math.round(ms / 3600000)) + ' h)';
    return 'Sale de la tienda en ' + dias + (dias === 1 ? ' día' : ' días') + ' (' + fmtDia.format(new Date(venceAt(v))) + ')';
  }

  // Borra un video: primero sus archivos y luego la fila (si algo falla, no queda una fila sin archivos a la vista)
  async function borrarVideo(v) {
    const x = await sb.storage.from(BUCKET_VIDEOS).remove([v.video, v.poster]);
    if (x.error) throw x.error;
    const r = await sb.from('videos_tienda').delete().eq('id', v.id);
    if (r.error) throw r.error;
    if (st.videos) st.videos = st.videos.filter(function (o) { return o.id !== v.id; });
  }

  // Limpieza automatica al abrir el panel: videos vencidos y archivos sueltos de subidas que fallaron
  let limpiado = 0;
  async function limpiarVideos() {
    if (!st.videos || Date.now() - limpiado < 3600000) return;   // una vez por hora basta
    limpiado = Date.now();
    const viejos = st.videos.filter(vencido);
    const borrados = [];
    for (let i = 0; i < viejos.length; i++) {
      try { await borrarVideo(viejos[i]); borrados.push(viejos[i].titulo); } catch (e) { console.error('No se pudo borrar el video vencido:', e); }
    }
    if (borrados.length) {
      aviso(borrados.length === 1 ? 'Se borró solo un video que cumplió ' + DIAS_VIDEO + ' días: "' + borrados[0] + '".'
        : 'Se borraron solos ' + borrados.length + ' videos que cumplieron ' + DIAS_VIDEO + ' días.');
    }
    try {
      const r = await sb.storage.from(BUCKET_VIDEOS).list('', { limit: 1000 });
      if (r.error) return;
      const usados = new Set();
      st.videos.forEach(function (v) { usados.add(v.video); usados.add(v.poster); });
      const sueltos = (r.data || []).filter(function (o) {
        return o.id && !usados.has(o.name) && o.created_at && Date.now() - new Date(o.created_at).getTime() > 2 * 3600000;
      }).map(function (o) { return o.name; });
      if (sueltos.length) { const x = await sb.storage.from(BUCKET_VIDEOS).remove(sueltos); if (x.error) console.error(x.error); }
    } catch (e) { console.error('Limpieza de videos:', e); }
  }

  // Despues de subir el nuevo: si se paso del cupo, borra los mas antiguos (por fecha de subida) hasta volver a caber.
  // Se sube primero y se recorta despues: si la subida fallara, no se habria perdido ningun video viejo.
  // (El cupo de 900 MB deja 100 MB de margen dentro del 1 GB, asi que el nuevo siempre alcanza a subir.)
  async function hacerEspacio(excepto) {
    let r;
    try { r = await Promise.all([pesoEspacio(BUCKET), pesoEspacio(BUCKET_VIDEOS)]); } catch (e) { console.error('Espacio:', e); return []; }
    const fotos = r[0].total, tam = r[1].tam;
    let vids = r[1].total;
    function falta() { return Math.max(vids - CUPO_VIDEOS, fotos + vids - CUPO_TOTAL); }
    const cola = st.videos.filter(function (v) { return v.id !== excepto; }).sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
    const quitados = [];
    while (falta() > 0 && cola.length) {
      const v = cola.shift();
      await borrarVideo(v);
      vids -= ((tam[v.video] || 0) + (tam[v.poster] || 0)) || v.peso || 0;
      quitados.push(v.titulo);
    }
    quitados.lleno = falta() > 0;   // ni borrando videos alcanza: las fotos ocupan casi todo
    return quitados;
  }

  function mb(b) { return (b / 1048576).toLocaleString('es-CO', { maximumFractionDigits: b < 10485760 ? 1 : 0 }) + ' MB'; }
  function minSeg(s) { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function sinTabla(err) {
    const m = String((err && (err.message || '')) || '') + ' ' + String((err && err.code) || '');
    return /PGRST205|42P01|videos_tienda/i.test(m);
  }
  function errorVideo(contexto, err) {
    const m = String((err && (err.message || err.error)) || '');
    if (/bucket not found/i.test(m)) aviso('Falta crear el espacio de videos en la base (SQL 11).', true);
    else if (/maximum allowed size|payload too large|too large/i.test(m)) aviso('El video quedó muy pesado. Usa uno más corto.', true);
    else if (/mime type/i.test(m)) aviso('Ese tipo de archivo no se acepta.', true);
    else falla(contexto, err);
  }

  async function cargarVideos() {
    const r = await sb.from('videos_tienda').select('*').order('orden', { ascending: true }).order('id', { ascending: false });
    if (r.error) {
      if (sinTabla(r.error)) {
        st.videos = null;
        $('vd-falta').hidden = false;
        $('vd-elegir').hidden = true;
        $('vd-lista').textContent = '';
        $('vd-espacio').hidden = true;
        return;
      }
      falla('Cargando videos', r.error);
      return;
    }
    $('vd-falta').hidden = true;
    $('vd-elegir').hidden = false;
    st.videos = r.data || [];
    if (desfase === null) await sincronizarHora();
    await limpiarVideos();
    llenarListaProductos();
    pintarVideos();
    medirEspacio();
  }

  // Lista para elegir el producto escribiendo el codigo o el nombre
  function llenarListaProductos() {
    const dl = $('vd-productos');
    dl.textContent = '';
    st.productos.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).forEach(function (p) {
      dl.appendChild(new Option(p.codigo + ' · ' + p.nombre));
    });
  }
  // "DC-4171 · Audifonos..." -> el producto; vacio -> null; algo que no existe -> undefined
  function productoEscrito(texto) {
    const t = String(texto || '').trim();
    if (!t) return null;
    const cod = t.split(' ')[0].toUpperCase();
    const p = st.productos.find(function (x) { return String(x.codigo).toUpperCase() === cod; });
    return p || undefined;
  }

  // ---- Espacio usado (fotos de productos + videos) ----
  async function pesoEspacio(bucket) {
    let total = 0, n = 0, desde = 0;
    const tam = {};
    for (let vuelta = 0; vuelta < 30; vuelta++) {
      const r = await sb.storage.from(bucket).list('', { limit: 1000, offset: desde });
      if (r.error) throw r.error;
      const d = r.data || [];
      d.forEach(function (o) { if (o.id && o.metadata && o.metadata.size) { const s = Number(o.metadata.size) || 0; total += s; n++; tam[o.name] = s; } });
      if (d.length < 1000) break;
      desde += 1000;
    }
    return { total: total, n: n, tam: tam };
  }
  async function medirEspacio() {
    const caja = $('vd-espacio');
    try {
      const r = await Promise.all([pesoEspacio(BUCKET), pesoEspacio(BUCKET_VIDEOS)]);
      const fotos = r[0], vids = r[1];
      const usado = fotos.total + vids.total;
      const parte = Math.min(1, usado / PLAN_BYTES);
      caja.textContent = '';
      const cab = el('div', 'vd-esp-cab');
      cab.appendChild(el('strong', '', 'Espacio usado: ' + mb(usado) + ' de 1 GB'));
      cab.appendChild(el('span', 'ad-nota', 'Fotos de productos ' + mb(fotos.total) + ' · Videos ' + mb(vids.total) + ' (' + vids.n + ' archivos)'));
      caja.appendChild(cab);
      const barra = el('div', 'vd-esp-barra' + (parte > 0.9 ? ' rojo' : parte > 0.7 ? ' amarillo' : ''));
      const lleno = el('span');
      lleno.style.width = Math.max(1, Math.round(parte * 100)) + '%';
      barra.appendChild(lleno);
      caja.appendChild(barra);
      caja.appendChild(el('p', 'ad-nota', 'Cada video sale ' + DIAS_VIDEO + ' días y luego se borra solo. Si un video nuevo no cabe (videos hasta 500 MB, todo junto hasta 900 MB), se borra el más antiguo para hacerle espacio. ' +
        'Además, cada vez que un cliente ve un video se gasta "transferencia" del plan gratis (unos 5 GB al mes, compartidos con las fotos): puedes revisarla en Supabase › Usage.'));
      caja.hidden = false;
    } catch (e) {
      console.error('Espacio:', e);
      caja.hidden = true;
    }
  }

  // ---- Lista de videos subidos ----
  function pintarVideos() {
    const cont = $('vd-lista');
    cont.textContent = '';
    if (!st.videos || !st.videos.length) {
      cont.appendChild(el('p', 'ad-centro', 'Todavía no hay videos. Toca "Subir video" para agregar el primero.'));
      return;
    }
    const activos = st.videos.filter(function (v) { return v.activo; }).length;
    cont.appendChild(el('p', 'ad-resumen', st.videos.length + (st.videos.length === 1 ? ' video' : ' videos') + ' · ' + activos + ' en la tienda' +
      (activos > 12 ? ' (la tienda muestra los 12 primeros)' : '') + '. El primero de la lista es el primero que sale. Cada video dura ' + DIAS_VIDEO + ' días en la tienda y luego se borra solo.'));
    st.videos.forEach(function (v, i) { cont.appendChild(filaVideo(v, i)); });
  }

  function filaVideo(v, i) {
    const f = el('div', 'vd-item' + (v.activo ? '' : ' apagado'));
    const ver = el('a', 'vd-portada');
    ver.href = PUB_VIDEOS + v.video;
    ver.target = '_blank';
    ver.rel = 'noopener';
    ver.title = 'Ver el video';
    ver.setAttribute('aria-label', 'Ver el video: ' + v.titulo);
    const img = el('img');
    img.src = PUB_VIDEOS + v.poster;
    img.alt = '';
    img.loading = 'lazy';
    ver.appendChild(img);
    ver.appendChild(ico('fas fa-play'));
    f.appendChild(ver);

    const datos = el('div', 'vd-datos');
    const lt = el('label', 'vd-campo');
    lt.appendChild(el('span', '', 'Título'));
    const tit = el('input');
    tit.type = 'text';
    tit.maxLength = 80;
    tit.value = v.titulo;
    lt.appendChild(tit);
    datos.appendChild(lt);
    const lp = el('label', 'vd-campo');
    lp.appendChild(el('span', '', 'Producto (opcional)'));
    const prod = el('input');
    prod.type = 'text';
    prod.maxLength = 200;
    prod.autocomplete = 'off';
    prod.setAttribute('list', 'vd-productos');
    const pv = v.producto_codigo ? st.productos.find(function (x) { return x.codigo === v.producto_codigo; }) : null;
    prod.value = pv ? pv.codigo + ' · ' + pv.nombre : (v.producto_codigo || '');
    prod.placeholder = 'Sin producto';
    lp.appendChild(prod);
    datos.appendChild(lp);
    const meta = [minSeg(v.duracion), mb(v.peso || 0), 'subido ' + fecha(v.created_at)];
    if (v.producto_codigo && !pv) meta.push('el producto ' + v.producto_codigo + ' ya no existe');
    datos.appendChild(el('p', 'ad-meta', meta.join(' · ')));
    // Contador: cuantos dias le quedan en la tienda (en amarillo los ultimos 5 dias)
    const quedan = venceAt(v) - ahora();
    const vence = el('p', 'vd-vence' + (quedan <= 5 * DIA ? ' pronto' : ''));
    vence.appendChild(ico('fas fa-hourglass-half'));
    vence.appendChild(document.createTextNode(' ' + textoVence(v)));
    const renovar = el('button', 'vd-renovar', '+' + DIAS_VIDEO + ' días');
    renovar.type = 'button';
    renovar.title = 'Dejarlo ' + DIAS_VIDEO + ' días más en la tienda, contados desde hoy';
    renovar.addEventListener('click', async function () {
      renovar.disabled = true;
      const r = await sb.from('videos_tienda').update({ vence_at: new Date(ahora() + DIAS_VIDEO * DIA).toISOString() }).eq('id', v.id).select().single();
      renovar.disabled = false;
      if (r.error) { errorVideo('Renovando', r.error); return; }
      Object.assign(v, r.data);
      aviso('Listo: ahora sale de la tienda el ' + fmtDia.format(new Date(venceAt(v))) + '.');
      pintarVideos();
    });
    vence.appendChild(renovar);
    datos.appendChild(vence);
    f.appendChild(datos);

    const acc = el('div', 'vd-acc');
    // Visible en la tienda
    const sw = el('label', 'ad-sw');
    const c = el('input');
    c.type = 'checkbox';
    c.checked = !!v.activo;
    c.setAttribute('aria-label', 'Mostrar en la tienda: ' + v.titulo);
    c.addEventListener('change', async function () {
      c.disabled = true;
      const r = await sb.from('videos_tienda').update({ activo: c.checked }).eq('id', v.id).select().single();
      c.disabled = false;
      if (r.error) { c.checked = !c.checked; errorVideo('Guardando', r.error); return; }
      Object.assign(v, r.data);
      aviso(c.checked ? 'El video ya sale en la tienda.' : 'El video quedó oculto (sigue guardado aquí).');
      pintarVideos();
    });
    sw.appendChild(c);
    sw.appendChild(el('span', 'ad-sw-txt', 'En la tienda'));
    acc.appendChild(sw);

    function boton(icono, titulo, fn, deshab) {
      const x = el('button', 'ad-mini-btn');
      x.type = 'button';
      x.title = titulo;
      x.setAttribute('aria-label', titulo);
      x.disabled = !!deshab;
      x.appendChild(ico('fas ' + icono));
      x.addEventListener('click', async function () { x.disabled = true; await fn(); x.disabled = false; });
      acc.appendChild(x);
    }
    boton('fa-arrow-up', 'Subir en el orden', function () { return mover(i, -1); }, i === 0);
    boton('fa-arrow-down', 'Bajar en el orden', function () { return mover(i, 1); }, i === st.videos.length - 1);

    const guardar = el('button', 'ad-btn sec', 'Guardar');
    guardar.type = 'button';
    guardar.addEventListener('click', async function () {
      const t = tit.value.trim().replace(/ +/g, ' ');
      if (t.length < 2) { aviso('Escribe un título (mínimo 2 letras).', true); tit.focus(); return; }
      const p = productoEscrito(prod.value);
      if (p === undefined) { aviso('Ese producto no existe. Elígelo de la lista o deja el campo vacío.', true); prod.focus(); return; }
      guardar.disabled = true;
      const r = await sb.from('videos_tienda').update({ titulo: t, producto_codigo: p ? p.codigo : null }).eq('id', v.id).select().single();
      guardar.disabled = false;
      if (r.error) { errorVideo('Guardando', r.error); return; }
      Object.assign(v, r.data);
      aviso('Video guardado.');
      pintarVideos();
    });
    acc.appendChild(guardar);
    acc.appendChild(botonBorrar('Borrar', async function () {
      try { await borrarVideo(v); } catch (e) { errorVideo('Borrando', e); return; }
      aviso('Video borrado.');
      pintarVideos();
      medirEspacio();
    }));
    f.appendChild(acc);
    return f;
  }

  // Cambia el orden: renumera 10, 20, 30... y guarda solo los que cambiaron
  async function mover(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= st.videos.length) return;
    const lista = st.videos.slice();
    const t = lista[i]; lista[i] = lista[j]; lista[j] = t;
    const cambios = [];
    lista.forEach(function (v, k) { if (v.orden !== (k + 1) * 10) cambios.push({ v: v, orden: (k + 1) * 10 }); });
    const r = await Promise.all(cambios.map(function (c) { return sb.from('videos_tienda').update({ orden: c.orden }).eq('id', c.v.id); }));
    const mal = r.find(function (x) { return x.error; });
    if (mal) { errorVideo('Ordenando', mal.error); await cargarVideos(); return; }
    cambios.forEach(function (c) { c.v.orden = c.orden; });
    st.videos = lista;
    pintarVideos();
  }

  // ---- Video nuevo: elegir, revisar y preparar ----
  function esperar(nodo, evento, ms) {
    return new Promise(function (ok, mal) {
      const t = setTimeout(function () { quitar(); mal(new Error('El video tardó demasiado en responder.')); }, ms || 20000);
      function bien() { quitar(); ok(); }
      function error() { quitar(); mal(new Error('No se pudo leer el video.')); }
      function quitar() { clearTimeout(t); nodo.removeEventListener(evento, bien); nodo.removeEventListener('error', error); }
      nodo.addEventListener(evento, bien);
      nodo.addEventListener('error', error);
    });
  }
  function errorNuevo(texto) { const e = $('vd-error'); e.textContent = texto; e.hidden = !texto; }
  function limpiarNuevo() {
    if (nv.url) URL.revokeObjectURL(nv.url);
    nv.archivo = null; nv.url = ''; nv.duracion = 0;
    const p = $('vd-previa');
    p.pause();
    p.removeAttribute('src');
    try { p.load(); } catch (e) { /* nada */ }
    $('vd-nuevo').hidden = true;
    $('vd-progreso').hidden = true;
    errorNuevo('');
  }

  $('vd-archivo').addEventListener('change', async function () {
    const file = this.files && this.files[0];
    this.value = '';
    if (!file || nv.trabajando) return;
    limpiarNuevo();
    if (!/^video[/]/.test(file.type || 'video/') && !/[.](mp4|mov|m4v|webm)$/i.test(file.name)) { aviso('Eso no es un video. Elige un archivo MP4 o MOV.', true); return; }
    if (file.size > 1024 * 1024 * 1024) { aviso('El video pesa más de 1 GB. Grábalo más corto o en menor calidad.', true); return; }
    nv.archivo = file;
    nv.url = URL.createObjectURL(file);
    const p = $('vd-previa');
    p.src = nv.url;
    $('vd-nuevo').hidden = false;
    $('vd-info').textContent = 'Revisando el video…';
    try {
      await esperar(p, 'loadedmetadata', 20000);
      let d = p.duration;
      if (!isFinite(d)) {                    // algunos WebM no traen la duracion: se busca el final
        p.currentTime = 1e7;
        await esperar(p, 'seeked', 10000).catch(function () { /* se usa la que haya */ });
        d = p.duration;
        p.currentTime = 0;
      }
      if (!p.videoWidth || !p.videoHeight) throw new Error('sin imagen');
      nv.duracion = isFinite(d) ? d : MAX_SEG;
      nv.ancho = p.videoWidth;
      nv.alto = p.videoHeight;
      const largo = nv.duracion > MAX_SEG;
      $('vd-info').textContent = file.name + ' · ' + minSeg(nv.duracion) + ' · ' + mb(file.size) + ' · ' +
        (nv.alto >= nv.ancho ? 'vertical' : 'horizontal (en la tienda se ve mejor vertical)') +
        (largo ? ' · Se usarán solo los primeros 60 segundos.' : '');
      $('vd-titulo').focus();
    } catch (e) {
      $('vd-info').textContent = '';
      errorNuevo('Este video no se puede abrir en este navegador. Si es de iPhone, en el iPhone ve a Ajustes › Cámara › Formatos y elige "Más compatible", o envíatelo por WhatsApp y sube ese.');
    }
  });

  $('vd-cancelar').addEventListener('click', function () { if (!nv.trabajando) limpiarNuevo(); });

  // El mejor formato que este navegador sabe grabar (MP4 lo ven todos, incluido iPhone)
  function formatoGrabacion(conSonido) {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return null;
    const op = conSonido
      ? [['video/mp4;codecs=avc1.4D401F,mp4a.40.2', 'mp4'], ['video/mp4;codecs=avc1,mp4a.40.2', 'mp4'], ['video/mp4', 'mp4'],
        ['video/webm;codecs=vp9,opus', 'webm'], ['video/webm;codecs=vp8,opus', 'webm'], ['video/webm', 'webm']]
      : [['video/mp4;codecs=avc1.4D401F', 'mp4'], ['video/mp4;codecs=avc1', 'mp4'], ['video/mp4', 'mp4'],
        ['video/webm;codecs=vp9', 'webm'], ['video/webm;codecs=vp8', 'webm'], ['video/webm', 'webm']];
    for (let i = 0; i < op.length; i++) if (MediaRecorder.isTypeSupported(op[i][0])) return { mime: op[i][0], ext: op[i][1] };
    return null;
  }

  // Foto de portada: un cuadro del primer segundo, en WebP (max. 720 px)
  async function sacarPortada(v) {
    v.currentTime = Math.min(1, (nv.duracion || 2) * 0.2);
    await esperar(v, 'seeked', 15000);
    const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.round(v.videoWidth * k));
    c.height = Math.max(2, Math.round(v.videoHeight * k));
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const b = await new Promise(function (ok) { c.toBlob(ok, 'image/webp', 0.74); });
    if (!b || b.type !== 'image/webp') throw new Error('Tu navegador no pudo crear la portada. Usa Chrome o Edge.');
    return b;
  }

  // Graba de nuevo el video, mas pequeno, mientras se reproduce (tarda lo mismo que dura el video)
  async function regrabar(conSonido, avance) {
    const tipo = formatoGrabacion(conSonido);
    if (!tipo) throw new Error('Este navegador no puede preparar videos. Usa Google Chrome o Microsoft Edge actualizados.');
    const v = document.createElement('video');
    v.playsInline = true;
    v.preload = 'auto';
    v.muted = !conSonido;
    v.src = nv.url;
    await esperar(v, 'loadeddata', 20000);
    const portada = await sacarPortada(v);
    v.currentTime = 0;
    await esperar(v, 'seeked', 15000).catch(function () { /* ya estaba al inicio */ });

    const k = Math.min(1, 1280 / Math.max(nv.ancho, nv.alto), 720 / Math.min(nv.ancho, nv.alto));
    const w = Math.max(2, Math.round(nv.ancho * k / 2) * 2);
    const h = Math.max(2, Math.round(nv.alto * k / 2) * 2);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(v, 0, 0, w, h);
    const flujo = c.captureStream(30);
    let ac = null;
    if (conSonido) {
      // El sonido pasa por aqui sin salir por los parlantes del computador
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const destino = ac.createMediaStreamDestination();
      ac.createMediaElementSource(v).connect(destino);
      destino.stream.getAudioTracks().forEach(function (t) { flujo.addTrack(t); });
      if (ac.state === 'suspended') await ac.resume();
    }
    const fin = Math.min(nv.duracion || MAX_SEG, MAX_SEG);
    const rec = new MediaRecorder(flujo, { mimeType: tipo.mime, videoBitsPerSecond: 1300000, audioBitsPerSecond: 96000 });
    const partes = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) partes.push(e.data); };
    const parado = new Promise(function (ok) { rec.onstop = ok; });
    let vivo = true, motivo = '';
    function terminar(porque) {
      if (!vivo) return;
      vivo = false;
      motivo = porque || '';
      v.pause();
      if (rec.state !== 'inactive') rec.stop();
    }
    function cuadro() {
      if (!vivo) return;
      ctx.drawImage(v, 0, 0, w, h);
      avance(Math.min(1, v.currentTime / fin));
      if (v.currentTime >= fin) { terminar(); return; }
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(cuadro); else requestAnimationFrame(cuadro);
    }
    function oculta() { if (document.hidden) terminar('pestana'); }
    v.addEventListener('ended', function () { terminar(); });
    v.addEventListener('timeupdate', function () { if (v.currentTime >= fin) terminar(); });
    v.addEventListener('error', function () { terminar('error'); });
    document.addEventListener('visibilitychange', oculta);
    try {
      rec.start(1000);
      await v.play();
      cuadro();
      await parado;
    } finally {
      document.removeEventListener('visibilitychange', oculta);
      flujo.getTracks().forEach(function (t) { t.stop(); });
      if (ac) ac.close();
      v.removeAttribute('src');
      try { v.load(); } catch (e) { /* nada */ }
    }
    if (motivo === 'pestana') throw new Error('Se detuvo porque cambiaste de pestaña o minimizaste. Vuelve a intentarlo y deja esta pestaña abierta hasta que termine.');
    if (motivo === 'error') throw new Error('El video se dañó mientras se preparaba. Intenta con otro archivo.');
    const video = new Blob(partes, { type: tipo.ext === 'mp4' ? 'video/mp4' : 'video/webm' });
    if (!video.size) throw new Error('No se pudo preparar el video. Intenta de nuevo.');
    return { video: video, ext: tipo.ext, portada: portada, duracion: Math.min(fin, nv.duracion || fin) };
  }

  $('vd-nuevo').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    if (nv.trabajando || !nv.archivo) return;
    errorNuevo('');
    const titulo = $('vd-titulo').value.trim().replace(/ +/g, ' ');
    if (titulo.length < 2) { errorNuevo('Escribe un título para el video (mínimo 2 letras).'); $('vd-titulo').focus(); return; }
    const p = productoEscrito($('vd-producto').value);
    if (p === undefined) { errorNuevo('Ese producto no existe. Elígelo de la lista o deja el campo vacío.'); $('vd-producto').focus(); return; }
    nv.trabajando = true;
    const botones = [$('vd-subir'), $('vd-cancelar'), $('vd-archivo')];
    botones.forEach(function (b) { b.disabled = true; });
    $('vd-previa').pause();
    $('vd-progreso').hidden = false;
    const barra = $('vd-barra'), paso = $('vd-paso');
    const subidos = [];
    try {
      paso.textContent = 'Preparando el video… deja esta pestaña abierta (tarda lo mismo que dura el video).';
      barra.value = 0;
      const listo = await regrabar($('vd-sonido').checked, function (x) { barra.value = Math.round(x * 90); });
      if (listo.video.size > MAX_BYTES) throw new Error('El video quedó de ' + mb(listo.video.size) + ' y el máximo es 19 MB. Usa uno más corto.');
      paso.textContent = 'Subiendo (' + mb(listo.video.size + listo.portada.size) + ')…';
      barra.value = 92;
      const base = 'v-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
      const nombre = base + '.' + listo.ext, portada = base + '-portada.webp';
      const a = await sb.storage.from(BUCKET_VIDEOS).upload(portada, listo.portada, { contentType: 'image/webp', cacheControl: '31536000', upsert: false });
      if (a.error) throw a.error;
      subidos.push(portada);
      const b = await sb.storage.from(BUCKET_VIDEOS).upload(nombre, listo.video, { contentType: listo.ext === 'mp4' ? 'video/mp4' : 'video/webm', cacheControl: '31536000', upsert: false });
      if (b.error) throw b.error;
      subidos.push(nombre);
      barra.value = 97;
      const primero = st.videos && st.videos.length ? Math.min.apply(null, st.videos.map(function (x) { return x.orden; })) : 10;
      const r = await sb.from('videos_tienda').insert({
        titulo: titulo, producto_codigo: p ? p.codigo : null, video: nombre, poster: portada,
        duracion: Math.round(listo.duracion * 10) / 10, peso: listo.video.size + listo.portada.size,
        orden: primero - 10, activo: $('vd-activo').checked
      }).select().single();
      if (r.error) throw r.error;
      barra.value = 100;
      st.videos.unshift(r.data);
      paso.textContent = 'Revisando el espacio…';
      let quitados = [];
      try { quitados = await hacerEspacio(r.data.id); } catch (e) { console.error('Espacio:', e); }
      $('vd-titulo').value = '';
      $('vd-producto').value = '';
      limpiarNuevo();
      aviso((r.data.activo ? '¡Listo! El video ya sale en la tienda por ' + DIAS_VIDEO + ' días.' : 'Video guardado (oculto en la tienda).') +
        (quitados.length ? ' Para hacerle espacio se borr' + (quitados.length === 1 ? 'ó el video más antiguo: "' + quitados[0] + '".' : 'aron los ' + quitados.length + ' videos más antiguos.') : '') +
        (quitados.lleno ? ' OJO: el espacio está casi lleno por las fotos de productos; borra fotos que no uses.' : ''), !!quitados.lleno);
      pintarVideos();
      medirEspacio();
    } catch (e) {
      console.error('Video:', e);
      if (subidos.length) { const x = await sb.storage.from(BUCKET_VIDEOS).remove(subidos); if (x.error) console.error(x.error); }
      $('vd-progreso').hidden = true;
      const m = String((e && e.message) || '');
      if (/bucket not found/i.test(m)) errorNuevo('Falta crear el espacio de videos en la base (SQL 11).');
      else if (sinTabla(e)) errorNuevo('Falta preparar la base para los videos (SQL 11).');
      else if (/JWT|token|expired|permission denied|row-level security|not authorized/i.test(m)) errorNuevo('Sin permiso o sesión vencida. Vuelve a entrar.');
      else errorNuevo(m || 'No se pudo subir el video.');
    } finally {
      nv.trabajando = false;
      botones.forEach(function (b) { b.disabled = false; });
    }
  });
  // Cerrar o recargar el panel mientras se prepara un video lo pierde: se pide confirmar
  window.addEventListener('beforeunload', function (e) { if (nv.trabajando) { e.preventDefault(); e.returnValue = ''; } });

  // ---------------- citas del taller ("Agenda tu cita" en /pqrs, SQL 15) ----------------
  // Activas: pendiente > confirmada > en el taller. Al marcar Entregado, No asistio o Cancelada pasa al historial
  // (la base anota sola la fecha de cierre). El historial se borra a los 3 meses: lo hace la base cada noche
  // y, por si acaso, tambien el panel al entrar.
  const MESES_CITAS = 3;
  const DIRECCION_TALLER = 'Cra. 60 #3-18, 20 de Julio, Cartagena';
  const ESTADOS_CI = {
    pendiente: ['Pendiente', 'azul'], confirmada: ['Confirmada', 'verde'], en_taller: ['En el taller', 'verde'],
    entregado: ['Entregado', 'gris'], no_asistio: ['No asistió', 'rojo'], cancelada: ['Cancelada', 'gris']
  };
  const CERRADOS_CI = ['entregado', 'no_asistio', 'cancelada'];
  const FRANJAS_CI = {
    manana: ['Mañana', 'en la mañana (9:00 a. m. a 12:00 m.)', 0],
    mediodia: ['Mediodía', 'al mediodía (12:00 m. a 3:00 p. m.)', 1],
    tarde: ['Tarde', 'en la tarde (3:00 p. m. a 7:00 p. m.)', 2]
  };
  st.citas = null;                     // null = aun no carga; 'falta' = no se ha corrido el SQL 15
  let limpiezaCitas = false;
  const fmtDiaCi = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
  function diaCi(iso) { const a = String(iso).split('-').map(Number); return fmtDiaCi.format(new Date(Date.UTC(a[0], a[1] - 1, a[2], 12))).replace(',', ''); }
  function sumarDias(iso, n) { const a = iso.split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2] + n, 12)).toISOString().slice(0, 10); }
  function numeroCi(c) { return 'C-' + String(c.id).padStart(4, '0'); }
  function cerradaCi(c) { return CERRADOS_CI.indexOf(c.estado) !== -1; }
  function seBorraEl(c) { const d = new Date(c.cerrada_at); d.setMonth(d.getMonth() + MESES_CITAS); return d; }
  function franjaCi(c) { return FRANJAS_CI[c.franja] || [c.franja, c.franja, 9]; }

  function pintarPendCitas() {
    const n = Array.isArray(st.citas) ? st.citas.filter(function (c) { return c.estado === 'pendiente'; }).length : 0;
    $('ci-pend').textContent = String(n);
    $('ci-pend').hidden = n === 0;
    refrescarPendientes();
  }

  async function cargarCitas() {
    const r = await sb.from('citas').select('*').order('fecha', { ascending: true }).limit(2000);
    if (r.error) {
      if (/does not exist|could not find|PGRST205|42P01/i.test((r.error.code || '') + ' ' + (r.error.message || ''))) { st.citas = 'falta'; pintarPendCitas(); if (!$('t-citas').hidden) pintarCitas(); return; }
      falla('Citas', r.error);
      return;
    }
    st.citas = r.data || [];
    pintarPendCitas();
    if (!$('t-citas').hidden) pintarCitas();
    if (!limpiezaCitas) { limpiezaCitas = true; limpiarCitas(); }
  }

  // Respaldo del borrado nocturno de la base: cerradas hace mas de 3 meses y activas cuya fecha paso hace mas de 3 meses
  async function limpiarCitas() {
    try {
      const lim = new Date(); lim.setMonth(lim.getMonth() - MESES_CITAS);
      const limDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(lim);
      const a = await sb.from('citas').delete().lt('cerrada_at', lim.toISOString()).select('id');
      const b = await sb.from('citas').delete().is('cerrada_at', null).lt('fecha', limDia).select('id');
      const ids = [].concat(a.data || [], b.data || []).map(function (x) { return x.id; });
      if (a.error || b.error) console.error('Limpieza de citas', a.error || b.error);
      if (!ids.length) return;
      st.citas = st.citas.filter(function (c) { return ids.indexOf(c.id) === -1; });
      pintarPendCitas();
      if (!$('t-citas').hidden) pintarCitas();
      aviso(ids.length + (ids.length === 1 ? ' cita vieja borrada' : ' citas viejas borradas') + ' (más de 3 meses).');
    } catch (e) { console.error('Limpieza de citas', e); }
  }

  function enlaceWaCi(c, texto) { return 'https://wa.me/57' + c.celular + '?text=' + encodeURIComponent(texto); }
  function textoConfirmar(c) {
    return 'Hola ' + c.nombre.split(' ')[0] + ', te confirmamos tu cita ' + numeroCi(c) + ' en DAVIERCELL para el ' + diaCi(c.fecha) + ', ' +
      franjaCi(c)[1] + '. Te esperamos en ' + DIRECCION_TALLER + '. Si no puedes venir, avísanos por aquí.';
  }

  function tarjetaCi(c, hoy) {
    const cerrada = cerradaCi(c);
    const card = el('article', 'sv-card ci-card ' + c.estado + (cerrada ? ' ci-cerrada' : ''));
    const cab = el('div', 'sv-cab');
    cab.appendChild(el('strong', 'sv-num', numeroCi(c)));
    const e = ESTADOS_CI[c.estado] || ['?', 'gris'];
    cab.appendChild(el('span', 'ad-chip ' + e[1], e[0]));
    if (!cerrada && c.fecha < hoy) cab.appendChild(el('span', 'ad-chip rojo', 'Ya pasó: ciérrala'));
    cab.appendChild(el('span', 'ad-meta', 'Pedida el ' + fecha(c.created_at)));
    card.appendChild(cab);

    const f = franjaCi(c);
    const cuando = el('p', 'ci-cuando');
    cuando.appendChild(ico('far fa-calendar'));
    cuando.appendChild(document.createTextNode(' ' + diaCi(c.fecha) + ' · ' + f[0] + ' ' + f[1].replace(/^[^(]*/, '')));
    card.appendChild(cuando);

    const dl = el('dl', 'sv-datos');
    function dato(t, v) { if (!v) return; dl.appendChild(el('dt', '', t)); const dd = el('dd'); if (typeof v === 'string') dd.textContent = v; else dd.appendChild(v); dl.appendChild(dd); }
    dato('Cliente', c.nombre);
    const tel = el('a', 'ad-link', c.celular.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3'));
    tel.href = enlaceWaCi(c, 'Hola ' + c.nombre.split(' ')[0] + ', te escribimos de DAVIERCELL por tu cita ' + numeroCi(c) + '.');
    tel.target = '_blank'; tel.rel = 'noopener';
    dato('Celular', tel);
    dato('Equipo', c.equipo + (c.modelo ? ' · ' + c.modelo : ''));
    dato('Necesita', c.servicio);
    dato('Detalle', c.detalle);
    if (cerrada && c.cerrada_at) dato('Historial', 'Cerrada el ' + fecha(c.cerrada_at) + ' · se borra sola el ' + fmtFechaCorta.format(seBorraEl(c)));
    card.appendChild(dl);

    const nota = el('textarea', 'sv-nota');
    nota.rows = 2; nota.maxLength = 500;
    nota.placeholder = 'Nota interna (opcional): hora exacta acordada, qué trae, presupuesto...';
    nota.value = c.nota || '';
    nota.setAttribute('aria-label', 'Nota de ' + numeroCi(c));
    card.appendChild(nota);

    const acc = el('div', 'ad-acc');
    async function cambiar(estado, texto) {
      const x = await sb.from('citas').update({ estado: estado, nota: nota.value.trim() || null }).eq('id', c.id).select().single();
      if (x.error) { falla('Cita', x.error); return; }
      Object.assign(c, x.data);
      pintarPendCitas();
      pintarCitas();
      aviso(numeroCi(c) + ' ' + texto);
    }
    function boton(texto, icono, cls, fn) {
      const b = el('button', 'ad-btn ' + cls);
      b.type = 'button';
      b.appendChild(ico(icono));
      b.appendChild(document.createTextNode(' ' + texto));
      b.addEventListener('click', async function () { b.disabled = true; await fn(); b.disabled = false; });
      acc.appendChild(b);
    }
    if (c.estado === 'pendiente') {
      boton('Confirmar por WhatsApp', 'fab fa-whatsapp', 'sv-aceptar', function () {
        window.open(enlaceWaCi(c, textoConfirmar(c)), '_blank', 'noopener');   // en el mismo toque, para que no la bloqueen
        return cambiar('confirmada', 'confirmada.');
      });
      boton('Marcar confirmada', 'fas fa-check', 'sec', function () { return cambiar('confirmada', 'confirmada.'); });
    }
    if (c.estado === 'pendiente' || c.estado === 'confirmada') boton('Llegó al taller', 'fas fa-store', c.estado === 'confirmada' ? 'sv-aceptar' : 'sec', function () { return cambiar('en_taller', 'está en el taller.'); });
    if (c.estado === 'en_taller') boton('Entregado', 'fas fa-circle-check', 'sv-aceptar', function () { return cambiar('entregado', 'entregada: pasó al historial.'); });
    if (c.estado === 'pendiente' || c.estado === 'confirmada') boton('No asistió', 'fas fa-user-xmark', 'sec', function () { return cambiar('no_asistio', 'pasó al historial (no asistió).'); });
    if (!cerrada) boton('Cancelar cita', 'fas fa-xmark', 'sec', function () { return cambiar('cancelada', 'cancelada: pasó al historial.'); });
    if (cerrada) boton('Volver a activa', 'fas fa-rotate-left', 'sec', function () { return cambiar('confirmada', 'vuelve a las activas.'); });
    boton('Guardar nota', 'fas fa-floppy-disk', 'sec', async function () {
      const x = await sb.from('citas').update({ nota: nota.value.trim() || null }).eq('id', c.id).select().single();
      if (x.error) { falla('Nota', x.error); return; }
      Object.assign(c, x.data);
      aviso('Nota guardada.');
    });
    acc.appendChild(botonBorrar('Borrar ahora', async function () {
      const x = await sb.from('citas').delete().eq('id', c.id);
      if (x.error) { falla('Borrando cita', x.error); return; }
      st.citas = st.citas.filter(function (y) { return y.id !== c.id; });
      pintarPendCitas();
      pintarCitas();
      aviso(numeroCi(c) + ' borrada con todos sus datos.');
    }));
    card.appendChild(acc);
    return card;
  }
  const fmtFechaCorta = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: 'numeric', month: 'short', year: 'numeric' });

  function pintarCitas() {
    const cont = $('ci-lista');
    cont.textContent = '';
    $('ci-resumen').textContent = '';
    if (st.citas === null) { cont.appendChild(el('p', 'ad-centro', 'Cargando…')); return; }
    if (st.citas === 'falta') {
      const p = el('div', 'ad-caja sv-falta');
      p.appendChild(el('strong', '', 'Falta un paso en Supabase'));
      p.appendChild(el('p', 'ad-sub', 'Para guardar las citas hay que correr el archivo 15_citas.sql en Supabase › SQL Editor. Mientras tanto, la página manda las citas por WhatsApp.'));
      cont.appendChild(p);
      return;
    }
    const hoy = hoyColombia();
    const filtro = $('ci-filtro').value;
    const q = norm($('ci-buscar').value).trim();
    let lista = st.citas.filter(function (c) {
      if (filtro === 'historial' ? !cerradaCi(c) : cerradaCi(c)) return false;
      if (filtro === 'hoy' && c.fecha !== hoy) return false;
      return !q || norm(c.nombre + ' ' + c.celular + ' ' + numeroCi(c) + ' ' + (c.modelo || '')).indexOf(q) !== -1;
    });
    if (filtro === 'historial') lista.sort(function (a, b) { return String(b.cerrada_at).localeCompare(String(a.cerrada_at)); });
    else lista.sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : franjaCi(a)[2] - franjaCi(b)[2] || a.id - b.id; });

    const activas = st.citas.filter(function (c) { return !cerradaCi(c); });
    $('ci-resumen').textContent = activas.length + ' activas · ' + activas.filter(function (c) { return c.fecha === hoy; }).length + ' para hoy · ' +
      activas.filter(function (c) { return c.estado === 'pendiente'; }).length + ' sin confirmar · ' + (st.citas.length - activas.length) + ' en el historial';
    if (!lista.length) {
      cont.appendChild(el('p', 'ad-centro', q ? 'Ninguna cita coincide con la búsqueda.' : filtro === 'historial' ? 'El historial está vacío.' : filtro === 'hoy' ? 'No hay citas para hoy.' : 'No hay citas activas.'));
      return;
    }
    let dia = null;
    const manana = sumarDias(hoy, 1);
    lista.slice(0, 200).forEach(function (c) {
      if (filtro !== 'historial' && c.fecha !== dia) {
        dia = c.fecha;
        const n = lista.filter(function (x) { return x.fecha === dia; }).length;
        const pre = dia === hoy ? 'Hoy · ' : dia === manana ? 'Mañana · ' : dia < hoy ? 'Ya pasó · ' : '';
        cont.appendChild(el('h3', 'ci-dia' + (dia === hoy ? ' hoy' : ''), pre + diaCi(dia) + ' (' + n + (n === 1 ? ' cita)' : ' citas)')));
      }
      cont.appendChild(tarjetaCi(c, hoy));
    });
  }
  $('ci-filtro').addEventListener('change', pintarCitas);
  let tBuscarCi;
  $('ci-buscar').addEventListener('input', function () { clearTimeout(tBuscarCi); tBuscarCi = setTimeout(pintarCitas, 200); });
  $('ci-recargar').addEventListener('click', async function () { const b = this; b.disabled = true; await cargarCitas(); b.disabled = false; });

  // ---------------- PQRS y aceptaciones de terminos (tabla formularios; SQL 26) ----------------
  // PQRS: nueva > en proceso > respondida. La pagina promete responder en maximo 15 dias habiles: aqui se cuentan
  // sin domingos ni festivos de Colombia (contar el sabado deja el plazo mas corto, nunca mas largo que la ley).
  // Las aceptaciones de terminos son la constancia de que el cliente acepto las condiciones del taller: solo se ven y se borran.
  // Borrar aqui borra la fila en la base y sus archivos del bucket privado pqrs-archivos.
  const BUCKET_PQRS = 'pqrs-archivos';
  const PLAZO_PQRS = 15;
  const ESTADOS_PQ = { nueva: ['Nueva', 'azul'], en_proceso: ['En proceso', 'amarillo'], respondida: ['Respondida', 'verde'] };
  const CAMPOS_PQ = 'id,created_at,nombre,email,celular,mensaje,tipo,archivos,identificacion,whatsapp,equipo,acepta,calificacion,estado,respuesta,atendida_en';
  st.pqrs = null;                      // null = aun no carga; 'falta' = no se ha corrido el SQL 26
  st.firmasPq = {};                    // ruta del adjunto -> { url, vence } (enlaces privados de 1 hora)

  // Festivos de Colombia (Ley 51 de 1983): el mismo calculo de citas.js y de festivos_co() en la base
  const festivosPqCache = {};
  function festivosPq(anio) {
    if (festivosPqCache[anio]) return festivosPqCache[anio];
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
    festivosPqCache[anio] = lista;
    return lista;
  }
  function esHabilPq(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay() !== 0 && !festivosPq(Number(iso.slice(0, 4)))[iso]; }
  const fmtDiaColPq = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });
  function venceElPq(f) {                // dia limite: 15 dias habiles despues del dia en que llego
    let d = fmtDiaColPq.format(new Date(f.created_at)), n = 0;
    while (n < PLAZO_PQRS) { d = sumarDias(d, 1); if (esHabilPq(d)) n++; }
    return d;
  }
  function habilesPq(desde, hasta) {     // dias habiles que faltan hasta el limite (0 = vence hoy; negativo = ya vencio)
    let n = 0, d = desde;
    if (hasta >= desde) { while (d < hasta) { d = sumarDias(d, 1); if (esHabilPq(d)) n++; } return n; }
    d = hasta; while (d < desde) { d = sumarDias(d, 1); if (esHabilPq(d)) n++; } return -n;
  }
  function esPq(f) { return f.tipo === 'pqrs'; }
  function esAceptacion(f) { return f.tipo === 'aceptacion_terminos'; }
  function esVieja(f) { return !esPq(f) && !esAceptacion(f); }   // p. ej. 'calificacion': la pagina vieja (antes del 26/10/2026) guardaba solo las estrellas aqui
  function tipoPq(f) { const m = /^\[([^\]]*)\]\s*/.exec(f.mensaje || ''); return (m && m[1]) || 'Solicitud'; }
  function textoPq(f) { return String(f.mensaje || '').replace(/^\[[^\]]*\]\s*/, ''); }
  function numeroPq(f) { return (esPq(f) ? 'P-' : esAceptacion(f) ? 'T-' : 'F-') + String(f.id).padStart(4, '0'); }
  function conPlazoPq(f) { return esPq(f) && f.estado !== 'respondida' && tipoPq(f) !== 'Felicitación'; }
  function faltanPq(f) { return habilesPq(hoyColombia(), venceElPq(f)); }
  function textoPlazoPq(n) {
    if (n < 0) return 'Vencida hace ' + (-n) + (n === -1 ? ' día hábil' : ' días hábiles');
    if (n === 0) return 'Vence hoy';
    return 'Quedan ' + n + (n === 1 ? ' día hábil' : ' días hábiles');
  }
  function celularWaPq(t) {
    let d = String(t || '').replace(/\D/g, '');
    if (d.length === 10 && d[0] === '3') d = '57' + d;
    return d;
  }
  function primerNombre(n) { return String(n || '').trim().split(/\s+/)[0] || 'cliente'; }
  function elDelTipo(f) { return 'tu ' + tipoPq(f).toLowerCase(); }

  function pintarPendPqrs() {
    const n = Array.isArray(st.pqrs) ? st.pqrs.filter(function (f) { return esPq(f) && f.estado === 'nueva'; }).length : 0;
    $('pq-pend').textContent = String(n);
    $('pq-pend').hidden = n === 0;
    refrescarPendientes();
  }

  async function cargarPqrs() {
    const r = await sb.from('formularios').select(CAMPOS_PQ).order('created_at', { ascending: false }).limit(2000);
    if (r.error) {
      if (/does not exist|could not find|PGRST204|PGRST205|42P01|42703/i.test((r.error.code || '') + ' ' + (r.error.message || ''))) { st.pqrs = 'falta'; pintarPendPqrs(); if (!$('t-pqrs').hidden) pintarPqrs(); return; }
      falla('PQRS', r.error);
      return;
    }
    st.pqrs = r.data || [];
    pintarPendPqrs();
    if (!$('t-pqrs').hidden) pintarPqrs();
  }

  // Enlaces privados de los adjuntos (1 hora), de a 100 por pedido
  async function firmarAdjuntosPq(pend) {
    const ahora = Date.now();
    const faltan = pend.map(function (x) { return x.ruta; }).filter(function (r, i, a) {
      const f = st.firmasPq[r];
      return a.indexOf(r) === i && !(f && f.vence > ahora + 60e3);
    });
    for (let i = 0; i < faltan.length; i += 100) {
      const r = await sb.storage.from(BUCKET_PQRS).createSignedUrls(faltan.slice(i, i + 100), 3600);
      if (r.error) { console.error('Adjuntos PQRS', r.error); break; }
      (r.data || []).forEach(function (x) { if (x.signedUrl && !x.error) st.firmasPq[x.path] = { url: x.signedUrl, vence: ahora + 3600e3 }; });
    }
    pend.forEach(function (x) {
      const f = st.firmasPq[x.ruta];
      if (!f) { x.a.classList.add('falta'); x.a.removeAttribute('href'); x.txt.nodeValue = ' No disponible'; return; }
      x.a.href = f.url;
      if (x.img) x.img.src = f.url;
    });
  }

  function tarjetaPq(f, adj) {
    if (esVieja(f)) return tarjetaVieja(f);
    const pq = esPq(f);
    const card = el('article', 'sv-card ci-card pq-card ' + (pq ? f.estado : 'aceptacion'));
    const cab = el('div', 'sv-cab');
    cab.appendChild(el('strong', 'sv-num', numeroPq(f)));
    if (pq) {
      cab.appendChild(el('span', 'ad-chip gris', tipoPq(f)));
      const e = ESTADOS_PQ[f.estado] || ['?', 'gris'];
      cab.appendChild(el('span', 'ad-chip ' + e[1], e[0]));
      if (conPlazoPq(f)) {
        const n = faltanPq(f);
        cab.appendChild(el('span', 'ad-chip ' + (n <= 0 ? 'rojo' : n <= 3 ? 'amarillo' : 'gris'), textoPlazoPq(n)));
      }
    } else {
      const si = f.acepta === 'acepto';
      cab.appendChild(el('span', 'ad-chip ' + (si ? 'verde' : 'rojo'), si ? 'Aceptó las condiciones' : 'No aceptó'));
    }
    cab.appendChild(el('span', 'ad-meta', (pq ? 'Llegó el ' : 'Firmada el ') + fecha(f.created_at)));
    card.appendChild(cab);

    const dl = el('dl', 'sv-datos');
    function dato(t, v) { if (!v) return; dl.appendChild(el('dt', '', t)); const dd = el('dd'); if (typeof v === 'string') dd.textContent = v; else dd.appendChild(v); dl.appendChild(dd); }
    function enlace(txt, href, fuera) { const a = el('a', 'ad-link', txt); a.href = href; if (fuera) { a.target = '_blank'; a.rel = 'noopener'; } return a; }
    dato('Cliente', f.nombre || 'Sin nombre');
    if (!pq) dato('Cédula', f.identificacion);
    if (f.email) dato('Correo', enlace(f.email, 'mailto:' + f.email, false));
    const tel = pq ? f.celular : f.whatsapp;
    if (tel) dato(pq ? 'Celular' : 'WhatsApp', enlace(tel, 'https://wa.me/' + celularWaPq(tel), true));
    if (!pq) dato('Equipo', f.equipo);
    if (pq && f.estado === 'respondida' && f.atendida_en) dato('Respondida', fecha(f.atendida_en));
    if (pq && conPlazoPq(f)) dato('Plazo', 'Hasta el ' + diaCi(venceElPq(f)));
    card.appendChild(dl);
    if (!pq) return terminarAceptacion(card, f);

    card.appendChild(el('p', 'as-pregunta', textoPq(f) || '(sin mensaje)'));
    const rutas = Array.isArray(f.archivos) ? f.archivos : [];
    if (rutas.length) {
      const caja = el('div', 'pq-adjuntos');
      rutas.forEach(function (ruta, i) {
        const pdf = /\.pdf$/i.test(ruta);
        const a = el('a', 'pq-adj' + (pdf ? ' pdf' : ''));
        a.target = '_blank'; a.rel = 'noopener';
        let img = null;
        if (pdf) a.appendChild(ico('fas fa-file-pdf'));
        else { img = el('img'); img.alt = ''; img.loading = 'lazy'; a.appendChild(img); }   // el enlace ya dice "Foto 1"
        const txt = document.createTextNode(' ' + (pdf ? 'PDF ' : 'Foto ') + (i + 1));
        const s = el('span'); s.appendChild(txt); a.appendChild(s);
        caja.appendChild(a);
        adj.push({ ruta: ruta, a: a, img: img, txt: txt });
      });
      card.appendChild(caja);
    }

    const nota = el('textarea', 'sv-nota');
    nota.rows = 2; nota.maxLength = 2000;
    nota.placeholder = 'Qué le respondiste (nota interna, el cliente no la ve)';
    nota.value = f.respuesta || '';
    nota.setAttribute('aria-label', 'Respuesta de ' + numeroPq(f));
    card.appendChild(nota);

    const acc = el('div', 'ad-acc');
    async function cambiar(estado, texto) {
      const x = await sb.from('formularios').update({ estado: estado, respuesta: nota.value.trim() || null }).eq('id', f.id).select(CAMPOS_PQ).single();
      if (x.error) { falla('PQRS', x.error); return; }
      Object.assign(f, x.data);
      pintarPendPqrs();
      pintarPqrs();
      if (texto) aviso(numeroPq(f) + ' ' + texto);
    }
    function boton(texto, icono, cls, fn) {
      const b = el('button', 'ad-btn ' + cls);
      b.type = 'button';
      b.appendChild(ico(icono));
      b.appendChild(document.createTextNode(' ' + texto));
      b.addEventListener('click', async function () { b.disabled = true; await fn(); b.disabled = false; });
      acc.appendChild(b);
    }
    // Responder: abre WhatsApp o el correo con el saludo listo y, si era nueva, pasa a "En proceso"
    function responder(texto, icono, cls, href, fuera) {
      const a = el('a', 'ad-btn ' + cls);
      a.href = href;
      if (fuera) { a.target = '_blank'; a.rel = 'noopener'; }
      a.appendChild(ico(icono));
      a.appendChild(document.createTextNode(' ' + texto));
      a.addEventListener('click', function () { if (f.estado === 'nueva') cambiar('en_proceso', 'pasó a En proceso.'); });
      acc.appendChild(a);
    }
    const saludo = 'Hola ' + primerNombre(f.nombre) + ', te escribimos de DAVIERCELL por ' + elDelTipo(f) + ' ' + numeroPq(f) + ' que radicaste en nuestra página.';
    if (f.celular) responder('Responder por WhatsApp', 'fab fa-whatsapp', f.estado === 'respondida' ? 'sec' : 'sv-aceptar', 'https://wa.me/' + celularWaPq(f.celular) + '?text=' + encodeURIComponent(saludo), true);
    if (f.email) responder('Responder por correo', 'fas fa-envelope', 'sec', 'mailto:' + f.email + '?subject=' + encodeURIComponent('Respuesta a ' + elDelTipo(f) + ' ' + numeroPq(f) + ' · DAVIERCELL') + '&body=' + encodeURIComponent(saludo + '\n\n'), false);
    if (f.estado === 'nueva') boton('Marcar en proceso', 'fas fa-hourglass-half', 'sec', function () { return cambiar('en_proceso', 'pasó a En proceso.'); });
    if (f.estado !== 'respondida') boton('Marcar respondida', 'fas fa-circle-check', 'sec', function () { return cambiar('respondida', 'quedó como respondida.'); });
    else boton('Volver a por responder', 'fas fa-rotate-left', 'sec', function () { return cambiar('en_proceso', 'vuelve a por responder.'); });
    boton('Guardar nota', 'fas fa-floppy-disk', 'sec', async function () {
      const x = await sb.from('formularios').update({ respuesta: nota.value.trim() || null }).eq('id', f.id).select(CAMPOS_PQ).single();
      if (x.error) { falla('Nota', x.error); return; }
      Object.assign(f, x.data);
      aviso('Nota guardada.');
    });
    acc.appendChild(botonBorrar('Borrar', function () { return borrarPq(f); }));
    card.appendChild(acc);
    return card;
  }

  function tarjetaVieja(f) {
    const card = el('article', 'sv-card ci-card pq-card aceptacion');
    const cab = el('div', 'sv-cab');
    cab.appendChild(el('strong', 'sv-num', numeroPq(f)));
    cab.appendChild(el('span', 'ad-chip gris', f.tipo === 'calificacion' ? 'Calificación antigua' : 'Formulario antiguo (' + (f.tipo || 'sin tipo') + ')'));
    if (Number(f.calificacion) > 0) cab.appendChild(el('span', 'ad-est', estrellas(f.calificacion)));
    cab.appendChild(el('span', 'ad-meta', 'Llegó el ' + fecha(f.created_at)));
    card.appendChild(cab);
    if (f.nombre || f.mensaje) card.appendChild(el('p', 'as-pregunta', [f.nombre, f.mensaje].filter(Boolean).join(': ')));
    return terminarAceptacion(card, f, 'Borrar');
  }

  function terminarAceptacion(card, f, texto) {
    const acc = el('div', 'ad-acc');
    acc.appendChild(botonBorrar(texto || 'Borrar constancia', function () { return borrarPq(f); }));
    card.appendChild(acc);
    return card;
  }

  // Borra primero los archivos (si no se pueden borrar, no borra la solicitud: asi no quedan fotos sueltas) y luego la fila
  async function borrarPq(f) {
    const rutas = Array.isArray(f.archivos) ? f.archivos : [];
    if (rutas.length) {
      const a = await sb.storage.from(BUCKET_PQRS).remove(rutas);
      if (a.error) { falla('Borrando archivos de ' + numeroPq(f), a.error); return; }
      rutas.forEach(function (r) { delete st.firmasPq[r]; });
    }
    const x = await sb.from('formularios').delete().eq('id', f.id).select('id');
    if (x.error) { falla('Borrando ' + numeroPq(f), x.error); return; }
    if (!x.data || !x.data.length) { aviso('No se pudo borrar ' + numeroPq(f) + ': la base no lo permitió. Revisa que el SQL 26 esté corrido.', true); return; }
    st.pqrs = st.pqrs.filter(function (y) { return y.id !== f.id; });
    pintarPendPqrs();
    pintarPqrs();
    aviso(numeroPq(f) + ' borrada' + (rutas.length ? ' con sus archivos.' : '.'));
  }

  function pintarPqrs() {
    const cont = $('pq-lista');
    cont.textContent = '';
    $('pq-resumen').textContent = '';
    if (st.pqrs === null) { cont.appendChild(el('p', 'ad-centro', 'Cargando…')); return; }
    if (st.pqrs === 'falta') {
      const p = el('div', 'ad-caja sv-falta');
      p.appendChild(el('strong', '', 'Falta un paso en Supabase'));
      p.appendChild(el('p', 'ad-sub', 'Para ver y responder las PQRS desde aquí hay que correr el archivo 26_pqrs_en_el_admin.sql en Supabase › SQL Editor. Mientras tanto, las solicitudes se siguen guardando en la base.'));
      cont.appendChild(p);
      return;
    }
    const vista = $('pq-vista').value;
    const q = norm($('pq-buscar').value).trim();
    const pqrs = st.pqrs.filter(esPq);
    const acept = st.pqrs.filter(esAceptacion);
    const viejas = st.pqrs.filter(esVieja);
    const opVieja = $('pq-op-viejas');
    opVieja.hidden = !viejas.length; opVieja.disabled = !viejas.length;
    opVieja.textContent = 'Formularios antiguos (' + viejas.length + ')';
    const abiertas = pqrs.filter(function (f) { return f.estado !== 'respondida'; });
    const vencidas = abiertas.filter(function (f) { return conPlazoPq(f) && faltanPq(f) < 0; }).length;
    const pronto = abiertas.filter(function (f) { if (!conPlazoPq(f)) return false; const n = faltanPq(f); return n >= 0 && n <= 3; }).length;
    $('pq-resumen').textContent = vista === 'viejas'
      ? viejas.length + (viejas.length === 1 ? ' formulario antiguo' : ' formularios antiguos') + ': la página vieja (antes del 26 de octubre de 2026) guardaba aquí las calificaciones, solo con las estrellas y sin nombre. Las de ahora están en Reseñas. Puedes borrarlas.'
      : vista === 'aceptaciones'
      ? acept.length + (acept.length === 1 ? ' aceptación guardada' : ' aceptaciones guardadas') + ' · cada una es tu constancia de que el cliente aceptó las condiciones del taller: bórrala solo si el cliente pide eliminar sus datos.'
      : abiertas.length + ' por responder' + (vencidas ? ' · ' + vencidas + (vencidas === 1 ? ' vencida' : ' vencidas') : '') +
        (pronto ? ' · ' + pronto + ' vencen en 3 días hábiles o menos' : '') + ' · ' + (pqrs.length - abiertas.length) + ' respondidas · ' + acept.length + ' aceptaciones de términos';

    let lista = (vista === 'viejas' ? viejas : vista === 'aceptaciones' ? acept : vista === 'pendientes' ? abiertas : vista === 'respondidas' ? pqrs.filter(function (f) { return f.estado === 'respondida'; }) : pqrs)
      .filter(function (f) {
        return !q || norm([f.tipo, f.nombre, f.email, f.celular, f.whatsapp, f.identificacion, f.equipo, numeroPq(f), f.mensaje].join(' ')).indexOf(q) !== -1;
      });
    if (vista === 'pendientes') lista = lista.slice().sort(function (a, b) {   // primero lo que vence antes; las felicitaciones al final
      const pa = conPlazoPq(a) ? faltanPq(a) : 999, pb = conPlazoPq(b) ? faltanPq(b) : 999;
      return pa - pb || String(a.created_at).localeCompare(String(b.created_at));
    });
    if (vista === 'respondidas') lista = lista.slice().sort(function (a, b) { return String(b.atendida_en).localeCompare(String(a.atendida_en)); });
    if (!lista.length) {
      cont.appendChild(el('p', 'ad-centro', q ? 'Nada coincide con la búsqueda.' : vista === 'aceptaciones' ? 'No hay aceptaciones de términos.' : vista === 'pendientes' ? 'Todo al día: no hay PQRS por responder.' : 'No hay PQRS.'));
      return;
    }
    if (vista === 'viejas' && !q && lista.length > 1) {   // borrar todas de una vez (14 tarjetas, una por una, serian 28 toques)
      const todo = el('div', 'ad-acc');
      todo.appendChild(botonBorrar('Borrar los ' + lista.length + ' formularios antiguos', async function () {
        const ids = viejas.map(function (f) { return f.id; });
        const x = await sb.from('formularios').delete().in('id', ids).select('id');
        if (x.error) { falla('Borrando formularios antiguos', x.error); return; }
        const fuera = (x.data || []).map(function (y) { return y.id; });
        st.pqrs = st.pqrs.filter(function (y) { return fuera.indexOf(y.id) === -1; });
        $('pq-vista').value = 'pendientes';
        pintarPqrs();
        aviso(fuera.length + (fuera.length === 1 ? ' formulario antiguo borrado.' : ' formularios antiguos borrados.'));
      }));
      cont.appendChild(todo);
    }
    const adj = [];
    lista.slice(0, 200).forEach(function (f) { cont.appendChild(tarjetaPq(f, adj)); });
    if (adj.length) firmarAdjuntosPq(adj);
  }
  $('pq-vista').addEventListener('change', pintarPqrs);
  let tBuscarPq;
  $('pq-buscar').addEventListener('input', function () { clearTimeout(tBuscarPq); tBuscarPq = setTimeout(pintarPqrs, 200); });
  $('pq-recargar').addEventListener('click', async function () { const b = this; b.disabled = true; await cargarPqrs(); b.disabled = false; });

  // ---------------- condiciones: "Consulta por tema" de /condiciones (SQL 28) ----------------
  // Cada tema: titulo, texto (renglones; linea en blanco = parrafo nuevo), foto de la lista, orden y si se ve.
  // La base guarda sola cada version anterior en condiciones_historial (con desde/hasta): nadie la puede borrar.
  // Lo que se escribe aqui se guarda como borrador mientras no toques Guardar (para no perderlo al repintar).
  const FOTOS_CD = [['cd-tema-revision.webp', 'Revisión (lista con chulo)'], ['cd-tema-reparacion.webp', 'Reparación (herramienta)'], ['cd-tema-pago.webp', 'Pago (tarjeta)'],
    ['cd-tema-garantia.webp', 'Garantía (escudo)'], ['cd-tema-abandonados.webp', 'Equipos abandonados (celular)'], ['cd-tema-desbloqueo.webp', 'Desbloqueo (candado)'], ['cd-tema-calidad.webp', 'Calidad (medalla)']];
  st.cd = null;                        // null = aun no carga; 'falta' = no se ha corrido el SQL 28
  st.cdHist = [];
  st.cdBorrador = {};
  let cdNuevo = false;
  const fmtCd = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  function fechaCd(iso) { const d = new Date(iso); return isNaN(d) ? '—' : fmtCd.format(d); }
  function claveDe(t) { return norm(t).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'tema'; }
  // Dos partes (2026-12-23): clave con "tienda-" = Tienda en linea; las demas = Servicio tecnico (igual que en app.js)
  function parteCd(clave) { return /^tienda-/.test(clave || '') ? 'tienda' : 'taller'; }
  function pendienteCd(texto) { return /^\s*Pendiente\./.test(texto || ''); }
  const PARTES_CD = [['taller', 'Servicio técnico'], ['tienda', 'Tienda en línea']];

  async function cargarCondiciones() {
    const r = await Promise.all([
      sb.from('condiciones_temas').select('*').order('orden', { ascending: true }).order('clave', { ascending: true }),
      sb.from('condiciones_historial').select('*').order('vigente_hasta', { ascending: false }).limit(500)
    ]);
    if (r[0].error) {
      if (/does not exist|could not find|PGRST205|42P01/i.test((r[0].error.code || '') + ' ' + (r[0].error.message || ''))) { st.cd = 'falta'; pintarCondiciones(); return; }
      falla('Condiciones', r[0].error);
      return;
    }
    st.cd = r[0].data || [];
    st.cdHist = r[1].error ? [] : (r[1].data || []);
    pintarCondiciones();
  }

  function borradorCd(t) { return st.cdBorrador[t.clave] || { titulo: t.titulo, texto: t.texto, foto: t.foto || '' }; }
  function cambiadoCd(t) { const b = st.cdBorrador[t.clave]; return !!b && (b.titulo !== t.titulo || b.texto !== t.texto || (b.foto || '') !== (t.foto || '')); }
  function revisarCd(titulo, texto) {
    if (titulo.trim().length < 2 || titulo.trim().length > 60) return 'El título debe tener entre 2 y 60 letras.';
    if (texto.trim().length < 10) return 'El texto es muy corto (mínimo 10 letras).';
    if (texto.length > 6000) return 'El texto es muy largo (máximo 6.000 letras).';
    return '';
  }

  function selectorFoto(valor, alCambiar, etiqueta) {
    const caja = el('div', 'cd-foto-sel');
    const mini = el('img', 'cd-foto-mini'); mini.alt = ''; mini.width = 46; mini.height = 46;
    const sel = el('select', 'ad-in');
    sel.setAttribute('aria-label', etiqueta);
    const o0 = el('option', '', 'Sin foto (icono de hoja)'); o0.value = ''; sel.appendChild(o0);
    FOTOS_CD.forEach(function (f) { const o = el('option', '', f[1]); o.value = f[0]; sel.appendChild(o); });
    sel.value = valor || '';
    function ver() { if (sel.value) { mini.src = '/img/' + sel.value; mini.hidden = false; } else mini.hidden = true; }
    sel.addEventListener('change', function () { ver(); alCambiar(sel.value); });
    ver();
    caja.appendChild(mini); caja.appendChild(sel);
    return caja;
  }
  function ayudaCd() {
    return el('p', 'ad-nota', 'Deja una línea en blanco entre párrafos. Si un párrafo empieza con un emoji (✅ ⚠️ 📱 🔧 ❌ …) la página le pone su icono; «Título: texto» pone el título en negrita; los renglones que empiezan con «• » salen como lista. Mientras el texto empiece con «Pendiente.», la página lo muestra como «En preparación».');
  }

  function tarjetaCd(t, i, total) {
    const b = borradorCd(t);
    const card = el('article', 'sv-card cd-card' + (t.activo ? '' : ' cd-oculto'));
    const cab = el('div', 'sv-cab');
    cab.appendChild(el('strong', 'sv-num', (i + 1) + '. ' + t.titulo));
    cab.appendChild(el('span', 'ad-chip ' + (t.activo ? 'verde' : 'gris'), t.activo ? 'Se ve en la página' : 'Oculto'));
    if (pendienteCd(t.texto)) cab.appendChild(el('span', 'ad-chip amarillo', 'Pendiente de escribir'));
    const aviso1 = el('span', 'ad-chip amarillo', 'Cambios sin guardar');
    aviso1.hidden = !cambiadoCd(t);
    cab.appendChild(aviso1);
    cab.appendChild(el('span', 'ad-meta', 'Texto publicado desde el ' + fechaCd(t.actualizado)));
    card.appendChild(cab);

    function marcar(campo, v) {
      const actual = borradorCd(t);
      st.cdBorrador[t.clave] = Object.assign({}, actual, { [campo]: v });
      aviso1.hidden = !cambiadoCd(t);
    }
    const fila = el('div', 'cd-fila');
    const lt = el('label', 'cd-campo');
    lt.appendChild(el('span', '', 'Título del botón'));
    const tit = el('input', 'ad-in'); tit.maxLength = 60; tit.value = b.titulo;
    tit.addEventListener('input', function () { marcar('titulo', tit.value); });
    lt.appendChild(tit);
    fila.appendChild(lt);
    const lf = el('div', 'cd-campo');
    lf.appendChild(el('span', '', 'Foto del botón'));
    lf.appendChild(selectorFoto(b.foto, function (v) { marcar('foto', v); }, 'Foto de ' + t.titulo));
    fila.appendChild(lf);
    card.appendChild(fila);

    const tx = el('textarea', 'sv-nota cd-texto');
    tx.maxLength = 6000; tx.value = b.texto;
    tx.rows = Math.min(18, Math.max(6, b.texto.split('\n').length + 2));
    tx.setAttribute('aria-label', 'Texto de ' + t.titulo);
    const cuenta = el('span', 'ad-nota cd-cuenta');
    function contar() { cuenta.textContent = tx.value.length.toLocaleString('es-CO') + ' / 6.000'; }
    tx.addEventListener('input', function () { marcar('texto', tx.value); contar(); });
    contar();
    card.appendChild(tx);
    const pie = el('div', 'cd-pie'); pie.appendChild(ayudaCd()); pie.appendChild(cuenta); card.appendChild(pie);

    const acc = el('div', 'ad-acc');
    function boton(texto, icono, cls, fn) {
      const x = el('button', 'ad-btn ' + cls);
      x.type = 'button';
      x.appendChild(ico(icono));
      x.appendChild(document.createTextNode(' ' + texto));
      x.addEventListener('click', async function () { x.disabled = true; try { await fn(); } finally { x.disabled = false; } });
      acc.appendChild(x);
      return x;
    }
    boton('Guardar cambios', 'fas fa-floppy-disk', 'sv-aceptar', async function () {
      const d = borradorCd(t);
      const error = revisarCd(d.titulo, d.texto);
      if (error) { aviso(error, true); return; }
      if (!cambiadoCd(t)) { aviso('No hay cambios para guardar.'); return; }
      const x = await sb.from('condiciones_temas').update({ titulo: d.titulo.trim(), texto: d.texto.replace(/\r\n/g, '\n').trim(), foto: d.foto || null }).eq('clave', t.clave).select().single();
      if (x.error) { falla('Guardando ' + t.titulo, x.error); return; }
      delete st.cdBorrador[t.clave];
      aviso('«' + x.data.titulo + '» guardado: ya se ve en la página. La versión anterior quedó en el historial.');
      await cargarCondiciones();
    });
    if (cambiadoCd(t)) boton('Descartar cambios', 'fas fa-rotate-left', 'sec', function () { delete st.cdBorrador[t.clave]; pintarCondiciones(); aviso('Cambios descartados.'); });
    boton(t.activo ? 'Ocultar de la página' : 'Mostrar en la página', t.activo ? 'fas fa-eye-slash' : 'fas fa-eye', 'sec', async function () {
      const x = await sb.from('condiciones_temas').update({ activo: !t.activo }).eq('clave', t.clave).select().single();
      if (x.error) { falla('Condiciones', x.error); return; }
      aviso(x.data.activo ? '«' + t.titulo + '» vuelve a verse en la página.' : '«' + t.titulo + '» ya no se ve en la página (no se borró).');
      await cargarCondiciones();
    });
    if (i > 0) boton('Subir', 'fas fa-arrow-up', 'sec', function () { return moverCd(t, -1); });
    if (i < total - 1) boton('Bajar', 'fas fa-arrow-down', 'sec', function () { return moverCd(t, 1); });
    acc.appendChild(botonBorrar('Borrar tema', async function () {
      const x = await sb.from('condiciones_temas').delete().eq('clave', t.clave).select('clave');
      if (x.error) { falla('Borrando ' + t.titulo, x.error); return; }
      if (!x.data || !x.data.length) { aviso('No se pudo borrar: la base no lo permitió.', true); return; }
      delete st.cdBorrador[t.clave];
      aviso('«' + t.titulo + '» borrado. Su texto queda guardado en el historial (abajo, en «Temas borrados»).');
      await cargarCondiciones();
    }));
    card.appendChild(acc);

    // Versiones anteriores de este tema
    const hist = st.cdHist.filter(function (h) { return h.clave === t.clave && h.accion === 'cambio'; });
    if (hist.length) card.appendChild(historialCd(hist, function (h) {
      st.cdBorrador[t.clave] = { titulo: h.titulo || t.titulo, texto: h.texto || '', foto: borradorCd(t).foto };
      pintarCondiciones();
      aviso('Se copió la versión del ' + fechaCd(h.vigente_hasta) + ' en el editor. Revísala y toca «Guardar cambios» para publicarla.');
    }, 'Usar este texto'));
    return card;
  }

  function historialCd(lista, usar, textoBoton) {
    const det = el('details', 'cd-hist');
    det.appendChild(el('summary', '', 'Versiones anteriores (' + lista.length + ') · constancia de lo que decía la página'));
    lista.slice(0, 50).forEach(function (h) {
      const v = el('div', 'cd-version');
      const c = el('div', 'cd-version-cab');
      c.appendChild(el('strong', '', h.titulo || '(sin título)'));
      c.appendChild(el('span', 'ad-meta', 'Publicada del ' + fechaCd(h.vigente_desde) + ' al ' + fechaCd(h.vigente_hasta) + (h.activo === false ? ' · estaba oculta' : '')));
      v.appendChild(c);
      v.appendChild(el('p', 'cd-version-txt', h.texto || ''));
      const b = el('button', 'ad-btn sec');
      b.type = 'button';
      b.appendChild(ico('fas fa-clock-rotate-left'));
      b.appendChild(document.createTextNode(' ' + textoBoton));
      b.addEventListener('click', function () { usar(h); });
      v.appendChild(b);
      det.appendChild(v);
    });
    return det;
  }

  // Sube o baja un tema dentro de SU parte (la pagina ordena cada parte por separado)
  async function moverCd(tema, paso) {
    const lista = st.cd.filter(function (x) { return parteCd(x.clave) === parteCd(tema.clave); });
    const i = lista.indexOf(tema);
    const t = lista.splice(i, 1)[0];
    lista.splice(i + paso, 0, t);
    // se renumera todo de 10 en 10 (asi nunca quedan dos con el mismo orden)
    const cambios = lista.map(function (x, k) { return { clave: x.clave, orden: (k + 1) * 10 }; }).filter(function (c, k) { return lista[k].orden !== c.orden; });
    for (let k = 0; k < cambios.length; k++) {
      const x = await sb.from('condiciones_temas').update({ orden: cambios[k].orden }).eq('clave', cambios[k].clave);
      if (x.error) { falla('Ordenando', x.error); break; }
    }
    await cargarCondiciones();
    aviso('Orden guardado: así se ven los botones en la página.');
  }

  function formNuevoCd() {
    const card = el('article', 'sv-card cd-card cd-nuevo');
    card.appendChild(el('strong', 'sv-num', 'Tema nuevo'));
    const d = st.cdBorrador['__nuevo'] || { titulo: '', texto: '', foto: '' };
    function marcar(c, v) { st.cdBorrador['__nuevo'] = Object.assign({}, st.cdBorrador['__nuevo'] || d, { [c]: v }); }
    const fila = el('div', 'cd-fila');
    const lt = el('label', 'cd-campo'); lt.appendChild(el('span', '', 'Título del botón'));
    const tit = el('input', 'ad-in'); tit.maxLength = 60; tit.value = d.titulo; tit.placeholder = 'Ej.: Envíos por mensajería';
    tit.addEventListener('input', function () { marcar('titulo', tit.value); });
    lt.appendChild(tit); fila.appendChild(lt);
    const lf = el('div', 'cd-campo'); lf.appendChild(el('span', '', 'Foto del botón'));
    lf.appendChild(selectorFoto(d.foto, function (v) { marcar('foto', v); }, 'Foto del tema nuevo')); fila.appendChild(lf);
    const lp = el('label', 'cd-campo'); lp.appendChild(el('span', '', 'Parte de la página'));
    const sp = el('select', 'ad-in');
    PARTES_CD.forEach(function (p) { const o = el('option', '', p[1]); o.value = p[0]; sp.appendChild(o); });
    sp.value = d.parte || 'taller';
    sp.addEventListener('change', function () { marcar('parte', sp.value); });
    lp.appendChild(sp); fila.appendChild(lp);
    card.appendChild(fila);
    const tx = el('textarea', 'sv-nota cd-texto'); tx.rows = 8; tx.maxLength = 6000; tx.value = d.texto;
    tx.placeholder = 'Escribe el texto del tema. Deja una línea en blanco entre párrafos.';
    tx.setAttribute('aria-label', 'Texto del tema nuevo');
    tx.addEventListener('input', function () { marcar('texto', tx.value); });
    card.appendChild(tx);
    card.appendChild(ayudaCd());
    const acc = el('div', 'ad-acc');
    const g = el('button', 'ad-btn sv-aceptar'); g.type = 'button'; g.appendChild(ico('fas fa-plus')); g.appendChild(document.createTextNode(' Crear tema (se ve en la página)'));
    g.addEventListener('click', async function () {
      const v = st.cdBorrador['__nuevo'] || d;
      const error = revisarCd(v.titulo || '', v.texto || '');
      if (error) { aviso(error, true); return; }
      // La clave dice la parte: "tienda-..." para la tienda; un tema del taller nunca empieza con "tienda-"
      const parte = v.parte === 'tienda' ? 'tienda' : 'taller';
      const base = (parte === 'tienda' ? 'tienda-' : (/^tienda(-|$)/.test(claveDe(v.titulo)) ? 'taller-' : '')) + claveDe(v.titulo);
      const raiz = base.slice(0, 40).replace(/-+$/, '');
      let clave = raiz, n = 2;
      const usadas = st.cd.map(function (x) { return x.clave; }).concat(st.cdHist.map(function (h) { return h.clave; }));
      while (usadas.indexOf(clave) !== -1) clave = raiz.slice(0, 36).replace(/-+$/, '') + '-' + (n++);
      const orden = st.cd.filter(function (x) { return parteCd(x.clave) === parte; }).reduce(function (m, x) { return Math.max(m, x.orden); }, 0) + 10;
      g.disabled = true;
      const x = await sb.from('condiciones_temas').insert({ clave: clave, orden: orden, titulo: v.titulo.trim(), texto: v.texto.replace(/\r\n/g, '\n').trim(), foto: v.foto || null }).select().single();
      g.disabled = false;
      if (x.error) { falla('Creando tema', x.error); return; }
      delete st.cdBorrador['__nuevo'];
      cdNuevo = false;
      aviso('«' + x.data.titulo + '» creado en «' + (parte === 'tienda' ? 'Tienda en línea' : 'Servicio técnico') + '»: ya aparece de último en esa parte de la página. Puedes subirlo con las flechas.');
      await cargarCondiciones();
    });
    acc.appendChild(g);
    const c = el('button', 'ad-btn sec'); c.type = 'button'; c.textContent = 'Cancelar';
    c.addEventListener('click', function () { cdNuevo = false; delete st.cdBorrador['__nuevo']; pintarCondiciones(); });
    acc.appendChild(c);
    card.appendChild(acc);
    return card;
  }

  function pintarCondiciones() {
    const cont = $('cd-lista');
    cont.textContent = '';
    $('cd-resumen').textContent = '';
    $('cd-nuevo').hidden = !Array.isArray(st.cd);
    if (st.cd === null) { cont.appendChild(el('p', 'ad-centro', 'Cargando…')); return; }
    if (st.cd === 'falta') {
      const p = el('div', 'ad-caja sv-falta');
      p.appendChild(el('strong', '', 'Falta un paso en Supabase'));
      p.appendChild(el('p', 'ad-sub', 'Para editar los temas desde aquí hay que correr el archivo 28_condiciones_desde_el_admin.sql en Supabase › SQL Editor. Mientras tanto, la página muestra los textos de siempre.'));
      cont.appendChild(p);
      return;
    }
    const vis = st.cd.filter(function (t) { return t.activo; }).length;
    $('cd-resumen').textContent = st.cd.length + (st.cd.length === 1 ? ' tema' : ' temas') + ' · ' + vis + ' se ven en la página · ' +
      st.cdHist.length + (st.cdHist.length === 1 ? ' versión guardada' : ' versiones guardadas') + ' en el historial';
    if (cdNuevo) cont.appendChild(formNuevoCd());
    const pend = st.cd.filter(function (t) { return pendienteCd(t.texto); }).length;
    if (pend) $('cd-resumen').textContent += ' · ' + pend + (pend === 1 ? ' pendiente de escribir' : ' pendientes de escribir');
    PARTES_CD.forEach(function (p) {
      const suyos = st.cd.filter(function (t) { return parteCd(t.clave) === p[0]; });
      cont.appendChild(el('h3', 'ci-dia cd-parte-tit', p[1] + ' (' + suyos.length + ')'));
      if (!suyos.length) {
        cont.appendChild(el('p', 'ad-nota', p[0] === 'tienda'
          ? 'Aún no hay temas de la tienda en la base: la página muestra los 9 temas «En preparación» de fábrica. Para escribirlos aquí, corre el archivo 30_condiciones_tienda.sql en Supabase › SQL Editor (o crea un tema con «Agregar tema» eligiendo «Tienda en línea»).'
          : 'No hay temas del taller en la base: la página muestra los textos de fábrica. Crea uno con «Agregar tema».'));
        return;
      }
      suyos.forEach(function (t, i) { cont.appendChild(tarjetaCd(t, i, suyos.length)); });
    });
    // Temas borrados: su ultima version, por si quieres volver a crearlos
    const vivos = st.cd.map(function (t) { return t.clave; });
    const borrados = st.cdHist.filter(function (h, k, a) { return h.accion === 'borrado' && vivos.indexOf(h.clave) === -1 && a.findIndex(function (y) { return y.clave === h.clave && y.accion === 'borrado'; }) === k; });
    if (borrados.length) {
      const caja = el('div', 'cd-borrados');
      caja.appendChild(el('h3', 'ci-dia', 'Temas borrados (' + borrados.length + ')'));
      caja.appendChild(historialCd(borrados, async function (h) {
        const orden = st.cd.reduce(function (m, x) { return Math.max(m, x.orden); }, 0) + 10;
        const x = await sb.from('condiciones_temas').insert({ clave: h.clave, orden: orden, titulo: h.titulo, texto: h.texto, activo: false }).select().single();
        if (x.error) { falla('Recuperando tema', x.error); return; }
        aviso('«' + h.titulo + '» recuperado como OCULTO: revísalo y toca «Mostrar en la página» cuando quieras.');
        await cargarCondiciones();
      }, 'Volver a crear (oculto)'));
      caja.querySelector('summary').textContent = 'Ver los temas borrados y su último texto';
      cont.appendChild(caja);
    }
  }
  $('cd-nuevo').addEventListener('click', function () { cdNuevo = true; pintarCondiciones(); const f = document.querySelector('.cd-nuevo input'); if (f) f.focus(); });
  $('cd-recargar').addEventListener('click', async function () {
    const b = this;
    if (Object.keys(st.cdBorrador).length && !window.confirm('Tienes cambios sin guardar. ¿Actualizar de todos modos? Se perderán.')) return;
    st.cdBorrador = {}; b.disabled = true; await cargarCondiciones(); b.disabled = false;
  });

  // ---------------- fotos de la pagina (SQL 29, tabla fotos_sitio) ----------------
  // Cada foto cambiable de la pagina lleva data-foto="clave" en index.htm. Aqui se elige la foto nueva,
  // se marca su punto importante (encuadre = object-position) y se ve como queda en cada forma en que la
  // pagina la recorta. Se achica en el navegador (WebP, ancho maximo por foto) y se sube a daviercell/sitio/.
  // La fila guarda url + descripcion + encuadre. "Volver a la original" borra la fila y el archivo.
  // Sin fila, la pagina muestra la foto de fabrica (la de img/).
  const FOTOS_SITIO = [
    { clave: 'inicio-portada', titulo: 'Portada de Inicio', donde: 'La foto grande al entrar a la página.', original: '/img/hero-tecnico.webp', ancho: 1600, kb: 380, alt: true, enfoque: '42% 50%', ver: '/', formas: [['Computador', 4, 5], ['Celular', 4, 3.4]] },
    { clave: 'servicio-pantallas', titulo: 'Servicio: Cambio de pantallas', donde: 'Inicio («Lo que más reparamos») y la página Servicios.', original: '/img/serv-pantallas.webp', ancho: 900, kb: 200, ver: '/servicios', formas: [['Inicio (computador)', 2, 1], ['Celular y Servicios', 1, 1]] },
    { clave: 'servicio-baterias', titulo: 'Servicio: Cambio de baterías', donde: 'Inicio («Lo que más reparamos») y la página Servicios.', original: '/img/serv-baterias.webp', ancho: 900, kb: 200, ver: '/servicios', formas: [['Inicio (computador)', 2, 1], ['Celular y Servicios', 1, 1]] },
    { clave: 'servicio-puertos', titulo: 'Servicio: Reparación de puertos', donde: 'Inicio («Lo que más reparamos») y la página Servicios.', original: '/img/serv-puertos.webp', ancho: 900, kb: 200, ver: '/servicios', formas: [['Inicio (computador)', 2, 1], ['Celular y Servicios', 1, 1]] },
    { clave: 'servicio-software', titulo: 'Servicio: Problemas de software', donde: 'Página Servicios.', original: '/img/serv-software.webp', ancho: 600, kb: 150, ver: '/servicios', formas: [['Servicios', 1, 1]] },
    { clave: 'servicio-humedad', titulo: 'Servicio: Daños por humedad', donde: 'Página Servicios.', original: '/img/serv-humedad.webp', ancho: 600, kb: 150, ver: '/servicios', formas: [['Servicios', 1, 1]] },
    { clave: 'servicio-otros', titulo: 'Servicio: Otros servicios', donde: 'Página Servicios.', original: '/img/serv-otros.webp', ancho: 600, kb: 150, ver: '/servicios', formas: [['Servicios', 1, 1]] },
    { clave: 'inicio-tienda', titulo: 'Inicio: tarjeta de la Tienda', donde: 'La tarjeta «Tecnología al alcance de tus manos» en Inicio.', original: '/img/tienda-manos.webp', ancho: 1300, kb: 280, alt: true, ver: '/', formas: [['Tarjeta', 4, 3]] },
    { clave: 'tecnico-perfil', titulo: 'Sobre el técnico: tu foto', donde: 'La foto grande de la página «Sobre el técnico».', original: '/img/davier-tecnico.jpeg', ancho: 1000, kb: 240, alt: true, ver: '/tecnico', formas: [['Foto de perfil', 419, 400]] },
    { clave: 'condiciones-terminos', titulo: 'Condiciones: foto de los términos', donde: 'Junto a «Términos y condiciones completos».', original: '/img/cond-firma.webp', ancho: 900, kb: 180, alt: true, ver: '/condiciones', formas: [['Términos', 3, 2]] },
    { clave: 'pqrs-taller', titulo: 'PQRS: foto del taller', donde: 'Foto del taller con tu firma, junto a las preguntas (solo en computador).', original: '/img/microscopio.webp', ancho: 1200, kb: 240, ver: '/pqrs', formas: [['PQRS', 4, 3]] },
    { clave: 'pqrs-firma', titulo: 'PQRS: tu foto en la firma', donde: 'La foto pequeña y redonda de tu firma en PQRS.', original: '/img/tc-pill-davier.webp', ancho: 320, kb: 60, ver: '/pqrs', formas: [['Firma', 1, 1, 'redonda']] }
  ];
  const CARPETA_SITIO = 'sitio/';
  st.fs = null;            // null = aun no carga; 'falta' = no se ha corrido el SQL 29; [] = filas
  st.fsBorr = {};          // borradores por clave: { blob, local, w, h, kb, chica, enfoque, alt }
  const fmtFs = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: 'numeric', month: 'short', year: 'numeric' });
  function filaFs(clave) { return Array.isArray(st.fs) ? st.fs.find(function (f) { return f.clave === clave; }) || null : null; }
  function partesEnfoque(e) { const m = /^(\d{1,3})% (\d{1,3})%$/.exec(e || ''); return m ? [Math.min(100, +m[1]), Math.min(100, +m[2])] : [50, 50]; }

  async function cargarFotosSitio() {
    const r = await sb.from('fotos_sitio').select('*');
    if (r.error) {
      if (/does not exist|could not find|PGRST205|42P01/i.test((r.error.code || '') + ' ' + (r.error.message || ''))) { st.fs = 'falta'; pintarFotosSitio(); return; }
      falla('Fotos de la página', r.error);
      return;
    }
    st.fs = r.data || [];
    pintarFotosSitio();
  }

  // Achica la foto al ancho de su lugar (WebP) y baja la calidad hasta que pese lo que debe
  async function prepararFotoSitio(file, cfg) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Usa una foto JPG, PNG o WebP.');
    if (file.size > 25 * 1024 * 1024) throw new Error('La foto pesa más de 25 MB.');
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) { throw new Error('No se pudo leer la foto.'); }
    const k = Math.min(1, cfg.ancho / bmp.width);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const chica = bmp.width < cfg.ancho * 0.6;
    if (bmp.close) bmp.close();
    let calidad = 0.84, blob = null;
    while (calidad >= 0.46) {
      blob = await new Promise(function (ok) { c.toBlob(ok, 'image/webp', calidad); });
      if (blob && blob.size <= cfg.kb * 1024) break;
      calidad -= 0.08;
    }
    if (!blob || blob.type !== 'image/webp') throw new Error('Tu navegador no pudo convertir la foto. Usa Chrome o Edge.');
    return { blob: blob, w: c.width, h: c.height, kb: Math.round(blob.size / 1024), chica: chica };
  }

  function tarjetaFs(cfg) {
    const fila = filaFs(cfg.clave);
    const bor = st.fsBorr[cfg.clave] || null;
    const src = bor && bor.local ? bor.local : (fila ? fila.url : cfg.original);
    const enfoque = bor ? bor.enfoque : (fila ? fila.enfoque : (cfg.enfoque || '50% 50%'));
    const alt = bor ? bor.alt : (fila && fila.alt ? fila.alt : '');
    const card = el('article', 'sv-card fs-card' + (bor ? ' fs-editando' : ''));
    card.dataset.clave = cfg.clave;

    const cab = el('div', 'sv-cab');
    cab.appendChild(el('strong', 'sv-num', cfg.titulo));
    if (bor && bor.local) cab.appendChild(el('span', 'ad-chip amarillo', 'Foto nueva sin publicar'));
    else if (bor) cab.appendChild(el('span', 'ad-chip amarillo', 'Cambios sin guardar'));
    else if (fila) cab.appendChild(el('span', 'ad-chip verde', 'Tu foto · desde el ' + fmtFs.format(new Date(fila.actualizado))));
    else cab.appendChild(el('span', 'ad-chip gris', 'Foto original'));
    card.appendChild(cab);
    card.appendChild(el('p', 'ad-nota', cfg.donde));

    const cuerpo = el('div', 'fs-cuerpo');
    // Foto completa: tocarla marca el punto importante
    const zona = el('div', 'fs-zona');
    const marco = el('div', 'fs-marco');
    marco.tabIndex = 0;
    marco.setAttribute('role', 'group');
    marco.setAttribute('aria-label', 'Punto importante de la foto. Tócalo con el dedo o el ratón, o muévelo con las flechas del teclado.');
    const img = el('img', 'fs-img');
    img.alt = 'Foto actual: ' + cfg.titulo;
    img.src = src;
    const punto = el('span', 'fs-punto');
    punto.setAttribute('aria-hidden', 'true');
    marco.appendChild(img);
    marco.appendChild(punto);
    zona.appendChild(marco);
    zona.appendChild(el('p', 'fs-ayuda', 'Toca lo más importante de la foto (o usa las flechas). Ese punto siempre se verá.'));
    cuerpo.appendChild(zona);

    // Como queda en cada forma
    const formas = el('div', 'fs-formas');
    const miniaturas = [];
    cfg.formas.forEach(function (f) {
      const fig = el('figure', 'fs-forma');
      const caja = el('div', 'fs-forma-caja' + (f[3] === 'redonda' ? ' redonda' : ''));
      caja.style.aspectRatio = f[1] + ' / ' + f[2];
      const m = el('img', '');
      m.alt = '';
      m.src = src;
      caja.appendChild(m);
      miniaturas.push(m);
      fig.appendChild(caja);
      fig.appendChild(el('figcaption', '', f[0]));
      formas.appendChild(fig);
    });
    const lado = el('div', 'fs-lado');
    lado.appendChild(el('p', 'fs-ayuda', 'Así se verá en la página:'));
    lado.appendChild(formas);
    cuerpo.appendChild(lado);
    card.appendChild(cuerpo);

    function ponerEnfoque(e) {
      const p = partesEnfoque(e);
      punto.style.left = p[0] + '%';
      punto.style.top = p[1] + '%';
      miniaturas.forEach(function (m) { m.style.objectPosition = p[0] + '% ' + p[1] + '%'; });
    }
    ponerEnfoque(enfoque);
    function cambiarEnfoque(x, y) {
      const e = Math.round(Math.max(0, Math.min(100, x))) + '% ' + Math.round(Math.max(0, Math.min(100, y))) + '%';
      const b = st.fsBorr[cfg.clave] || { enfoque: enfoque, alt: alt };
      b.enfoque = e;
      st.fsBorr[cfg.clave] = b;
      ponerEnfoque(e);
      if (!card.classList.contains('fs-editando')) pintarFotosSitio();   // aparecen los botones de guardar
    }
    marco.addEventListener('click', function (ev) {
      const r = img.getBoundingClientRect();
      if (!r.width || !r.height) return;
      cambiarEnfoque((ev.clientX - r.left) / r.width * 100, (ev.clientY - r.top) / r.height * 100);
    });
    marco.addEventListener('keydown', function (ev) {
      const d = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[ev.key];
      if (!d) return;
      ev.preventDefault();
      const p = partesEnfoque((st.fsBorr[cfg.clave] || {}).enfoque || enfoque);
      cambiarEnfoque(p[0] + d[0], p[1] + d[1]);
      const nuevo = document.querySelector('.fs-card[data-clave="' + cfg.clave + '"] .fs-marco');
      if (nuevo) nuevo.focus();
    });

    // Datos de la foto nueva
    if (bor && bor.local) {
      card.appendChild(el('p', 'ad-nota', 'Foto nueva: ' + bor.w + ' × ' + bor.h + ' px · ' + bor.kb + ' KB (ya achicada para la página).'));
      if (bor.chica) card.appendChild(el('p', 'fs-alerta', 'Ojo: la foto es pequeña para este lugar y puede verse borrosa. Si tienes una más grande, úsala.'));
    }

    // Descripcion (solo en las fotos que la usan)
    let inAlt = null;
    if (cfg.alt) {
      const lab = el('label', 'fs-campo');
      lab.appendChild(el('span', '', 'Descripción de la foto (la leen Google y las personas ciegas)'));
      inAlt = el('input', 'ad-in');
      inAlt.type = 'text'; inAlt.maxLength = 160;
      inAlt.placeholder = 'Ej: Davier reparando un celular en el taller';
      inAlt.value = alt;
      inAlt.addEventListener('input', function () {
        const b = st.fsBorr[cfg.clave] || { enfoque: enfoque, alt: alt };
        b.alt = inAlt.value;
        st.fsBorr[cfg.clave] = b;
        if (!card.classList.contains('fs-editando')) { card.classList.add('fs-editando'); pintarAcciones(); }
      });
      lab.appendChild(inAlt);
      card.appendChild(lab);
    }

    const pie = el('div', 'ad-acc');
    card.appendChild(pie);
    function pintarAcciones() {
      pie.textContent = '';
      const ed = !!st.fsBorr[cfg.clave];
      const subir = el('button', 'ad-btn' + (ed ? ' sec' : ''));
      subir.type = 'button';
      subir.appendChild(ico('fas fa-camera'));
      subir.appendChild(document.createTextNode(' Elegir foto nueva'));
      const file = el('input', '');
      file.type = 'file'; file.accept = 'image/jpeg,image/png,image/webp'; file.hidden = true;
      file.tabIndex = -1;
      file.setAttribute('aria-label', 'Elegir foto nueva para ' + cfg.titulo);
      file.addEventListener('change', async function () {
        const f = file.files && file.files[0];
        file.value = '';
        if (!f) return;
        try {
          aviso('Preparando la foto…');
          const listo = await prepararFotoSitio(f, cfg);
          const viejo = st.fsBorr[cfg.clave];
          if (viejo && viejo.local) URL.revokeObjectURL(viejo.local);
          st.fsBorr[cfg.clave] = { blob: listo.blob, local: URL.createObjectURL(listo.blob), w: listo.w, h: listo.h, kb: listo.kb, chica: listo.chica,
            enfoque: '50% 50%', alt: inAlt ? inAlt.value : alt };
          pintarFotosSitio();
          aviso('Lista. Toca lo más importante de la foto y luego «Publicar».');
        } catch (e) { aviso(e.message || 'No se pudo preparar la foto.', true); }
      });
      subir.addEventListener('click', function () { file.click(); });
      pie.appendChild(subir);
      pie.appendChild(file);
      if (ed) {
        const g = el('button', 'ad-btn', st.fsBorr[cfg.clave].local ? 'Publicar foto' : 'Guardar cambios');
        g.type = 'button';
        g.insertBefore(ico('fas fa-check'), g.firstChild);
        g.addEventListener('click', function () { guardarFs(cfg, g); });
        const d = el('button', 'ad-btn sec', 'Descartar');
        d.type = 'button';
        d.addEventListener('click', function () { descartarFs(cfg.clave); pintarFotosSitio(); });
        pie.insertBefore(g, pie.firstChild);
        pie.appendChild(d);
      }
      if (fila && !ed) {
        const o = el('button', 'ad-btn sec peligro', 'Volver a la original');
        o.type = 'button';
        o.addEventListener('click', function () { volverOriginalFs(cfg, o); });
        pie.appendChild(o);
      }
      const v = el('a', 'ad-btn sec', 'Ver en la página');
      v.href = cfg.ver; v.target = '_blank'; v.rel = 'noopener';
      v.insertBefore(ico('fas fa-arrow-up-right-from-square'), v.firstChild);
      pie.appendChild(v);
    }
    pintarAcciones();
    return card;
  }

  function descartarFs(clave) {
    const b = st.fsBorr[clave];
    if (b && b.local) URL.revokeObjectURL(b.local);
    delete st.fsBorr[clave];
  }
  function rutaSitio(u) { const r = rutaDeUrl(u); return r && r.indexOf(CARPETA_SITIO) === 0 ? r : null; }
  // El navegador del admin guarda lo que sabe de las fotos (app.js): se borra para que "Ver en la pagina" muestre lo nuevo ya
  function olvidarFotosGuardadas() { try { localStorage.removeItem('dc-fotos-sitio'); } catch (e) { /* sin almacenamiento */ } }

  async function guardarFs(cfg, boton) {
    const b = st.fsBorr[cfg.clave];
    if (!b) return;
    const alt = cfg.alt ? (b.alt || '').trim() : '';
    if (alt && (alt.length < 3 || alt.length > 160)) { aviso('La descripción debe tener entre 3 y 160 letras.', true); return; }
    const fila = filaFs(cfg.clave);
    if (!b.local && !fila) {
      // Solo cambio el encuadre o la descripcion de la foto ORIGINAL: hay que publicar una foto primero
      aviso('Para cambiar el encuadre o la descripción, primero elige una foto nueva. La original se queda como está.', true);
      return;
    }
    boton.disabled = true;
    let ruta = null;
    try {
      let url = fila ? fila.url : null;
      if (b.local) {
        ruta = CARPETA_SITIO + cfg.clave + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '.webp';
        aviso('Subiendo la foto…');
        const up = await sb.storage.from(BUCKET).upload(ruta, b.blob, { contentType: 'image/webp', cacheControl: '31536000', upsert: false });
        if (up.error) throw up.error;
        url = PUBLICA + ruta;
      }
      const r = await sb.from('fotos_sitio').upsert({ clave: cfg.clave, url: url, alt: alt || null, enfoque: b.enfoque }, { onConflict: 'clave' });
      if (r.error) throw r.error;
      // La foto anterior (si era una subida desde aqui) ya no la usa nadie
      const vieja = fila && b.local ? rutaSitio(fila.url) : null;
      if (vieja) { const x = await sb.storage.from(BUCKET).remove([vieja]); if (x.error) console.error('No se pudo borrar la foto anterior:', x.error); }
      descartarFs(cfg.clave);
      olvidarFotosGuardadas();
      aviso(b.local ? 'Foto publicada. Ya se ve en la página.' : 'Cambios guardados.');
      await cargarFotosSitio();
    } catch (e) {
      if (ruta) { const x = await sb.storage.from(BUCKET).remove([ruta]); if (x.error) console.error(x.error); }   // no dejar fotos sueltas
      falla('Foto de la página', e);
      boton.disabled = false;
    }
  }

  async function volverOriginalFs(cfg, boton) {
    const fila = filaFs(cfg.clave);
    if (!fila) return;
    if (!window.confirm('¿Volver a la foto original en «' + cfg.titulo + '»? Tu foto se borra del almacenamiento.')) return;
    boton.disabled = true;
    const r = await sb.from('fotos_sitio').delete().eq('clave', cfg.clave).select('clave');
    if (r.error || !(r.data || []).length) { falla('Volver a la original', r.error || new Error('No se pudo borrar (sin permiso).')); boton.disabled = false; return; }
    const ruta = rutaSitio(fila.url);
    if (ruta) { const x = await sb.storage.from(BUCKET).remove([ruta]); if (x.error) console.error('No se pudo borrar el archivo:', x.error); }
    olvidarFotosGuardadas();
    aviso('Listo: volvió la foto original.');
    await cargarFotosSitio();
  }

  function pintarFotosSitio() {
    const cont = $('fs-lista'), res = $('fs-resumen');
    cont.textContent = '';
    if (st.fs === null) { res.textContent = 'Cargando…'; return; }
    if (st.fs === 'falta') {
      res.textContent = '';
      const c = el('div', 'ad-caja sv-falta');
      c.appendChild(el('strong', '', 'Falta un paso en Supabase'));
      c.appendChild(el('p', 'ad-sub', 'Corre el SQL 29 (29_fotos_de_la_pagina.sql) en Supabase para poder cambiar las fotos desde aquí. Mientras tanto la página sigue con sus fotos de siempre.'));
      cont.appendChild(c);
      return;
    }
    const cambiadas = FOTOS_SITIO.filter(function (c) { return filaFs(c.clave); }).length;
    const pend = Object.keys(st.fsBorr).length;
    res.textContent = FOTOS_SITIO.length + ' fotos · ' + (cambiadas ? cambiadas + (cambiadas === 1 ? ' con tu foto' : ' con tus fotos') : 'todas originales') +
      (pend ? ' · ' + pend + ' sin guardar' : '');
    FOTOS_SITIO.forEach(function (cfg) { cont.appendChild(tarjetaFs(cfg)); });
  }

  $('fs-recargar').addEventListener('click', async function () {
    const b = this;
    if (Object.keys(st.fsBorr).length && !window.confirm('Tienes fotos o cambios sin publicar. ¿Actualizar de todos modos? Se perderán.')) return;
    Object.keys(st.fsBorr).forEach(descartarFs);
    b.disabled = true; await cargarFotosSitio(); b.disabled = false;
  });

  // ---------------- asistente de la pagina (chat, SQL 16) ----------------
  // - Preguntas sin responder: las que el chat no supo y el cliente dejo. Al guardar la respuesta, la base la marca
  //   como respondida y el chat del cliente la muestra (con su codigo secreto; nadie mas la ve).
  // - Lo que sabe: preguntas y respuestas con las que el chat contesta solo.
  // - Probar el chat: el MISMO chat de la pagina (asistente.js en modo prueba), con botones para corregir o ensenar.
  // - Las preguntas de clientes se borran a los 3 meses (la base cada noche y el panel al entrar).
  const MESES_ASIS = 3;
  const ENLACES_ASIS = {
    '': 'Sin botón', '/servicios': 'Ver servicios', '/tienda': 'Ir a la tienda', '/tecnico': 'Conocer al técnico', '/condiciones': 'Ver condiciones',
    '/pqrs': 'Ir a PQRS', '/vender': 'Vende con nosotros', '/app': 'Instalar la app', '/privacidad': 'Ver la política', '/calificaciones': 'Calificar'
  };
  const ACCIONES_ASIS = { '': 'Ninguno', cita: 'Agendar cita', whatsapp: 'Escribir por WhatsApp' };
  st.consultas = null;   // null = cargando; 'falta' = no se ha corrido el SQL 16
  st.saber = null;
  st.noSupo = null;      // null = cargando; 'falta' = no se ha corrido el SQL 24
  const K_NS_VISTO = 'dc-admin-nosupo-visto';   // ultimo id visto en "Lo que no supo" (para avisar las nuevas)
  let limpiezaAsis = false;
  let relojAsis = null;
  function numeroAs(c) { return 'A-' + String(c.id).padStart(4, '0'); }
  function faltaSql16(e) { return /does not exist|could not find|PGRST205|42P01/i.test((e.code || '') + ' ' + (e.message || '')); }

  function pintarPendAsis() {
    const n = Array.isArray(st.consultas) ? st.consultas.filter(function (c) { return c.estado === 'pendiente'; }).length : 0;
    $('as-pend').textContent = String(n);
    $('as-pend').hidden = n === 0;
    const ns = Array.isArray(st.noSupo) ? st.noSupo.length : 0;
    $('as-op-aprender').textContent = 'Lo que no supo' + (ns ? ' (' + ns + ')' : '') + ' (para enseñarle)';
    refrescarPendientes();
  }
  async function cargarAsistente() {
    const r = await Promise.all([
      sb.from('asistente_consultas').select('*').order('created_at', { ascending: false }).limit(1000),
      sb.from('asistente_conocimiento').select('*').order('orden', { ascending: true }).order('id', { ascending: true }).limit(1000),
      sb.from('asistente_no_supo').select('*').order('veces', { ascending: false }).order('ultima', { ascending: false }).limit(1000)
    ]);
    // "Lo que no supo" va aparte: si falta el SQL 24, lo demas del asistente sigue funcionando
    if (r[2].error) { st.noSupo = faltaSql16(r[2].error) ? 'falta' : []; if (st.noSupo !== 'falta') falla('Lo que no supo', r[2].error); }
    else { st.noSupo = r[2].data || []; avisarNoSupo(); }
    const err = r[0].error || r[1].error;
    if (err) {
      if (faltaSql16(err)) { st.consultas = 'falta'; st.saber = 'falta'; pintarPendAsis(); if (!$('t-asistente').hidden) pintarAsistente(); return; }
      falla('Asistente', err);
      return;
    }
    const antes = Array.isArray(st.consultas) ? st.consultas.filter(function (c) { return c.estado === 'pendiente'; }).length : null;
    st.consultas = r[0].data || [];
    st.saber = r[1].data || [];
    pintarPendAsis();
    const ahora = st.consultas.filter(function (c) { return c.estado === 'pendiente'; }).length;
    if (antes !== null && ahora > antes) aviso('Llegó una pregunta nueva al asistente.');
    if (!$('t-asistente').hidden && !document.activeElement.closest('#t-asistente .sv-card')) pintarAsistente();
    if (!limpiezaAsis) { limpiezaAsis = true; limpiarAsistente(); }
    // Mientras el panel este abierto, revisa cada minuto si llegaron preguntas nuevas
    clearInterval(relojAsis);
    relojAsis = setInterval(function () { if (document.visibilityState === 'visible') recargarConsultas(); }, 60000);
  }
  async function recargarConsultas() {
    const r = await sb.from('asistente_consultas').select('*').order('created_at', { ascending: false }).limit(1000);
    if (r.error) return;
    const antes = Array.isArray(st.consultas) ? st.consultas.filter(function (c) { return c.estado === 'pendiente'; }).length : 0;
    st.consultas = r.data || [];
    pintarPendAsis();
    const ahora = st.consultas.filter(function (c) { return c.estado === 'pendiente'; }).length;
    if (ahora > antes) aviso(ahora - antes === 1 ? 'Llegó una pregunta nueva al asistente.' : 'Llegaron ' + (ahora - antes) + ' preguntas nuevas al asistente.');
    // no repinta si estas escribiendo una respuesta
    if (!$('t-asistente').hidden && $('as-vista').value !== 'saber' && $('as-vista').value !== 'probar' && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#as-lista'))) pintarAsistente();
  }
  async function limpiarAsistente() {
    try {
      const lim = new Date(); lim.setMonth(lim.getMonth() - MESES_ASIS);
      if (Array.isArray(st.noSupo)) {
        const v = await sb.from('asistente_no_supo').delete().lt('ultima', lim.toISOString()).select('id');
        if (!v.error && v.data && v.data.length) {
          const ids = v.data.map(function (x) { return x.id; });
          st.noSupo = st.noSupo.filter(function (f) { return ids.indexOf(f.id) === -1; });
        }
      }
      const r = await sb.from('asistente_consultas').delete().lt('created_at', lim.toISOString()).select('id');
      if (r.error) { console.error('Limpieza del asistente', r.error); return; }
      const ids = (r.data || []).map(function (x) { return x.id; });
      if (!ids.length) return;
      st.consultas = st.consultas.filter(function (c) { return ids.indexOf(c.id) === -1; });
      pintarPendAsis();
      if (!$('t-asistente').hidden) pintarAsistente();
      aviso(ids.length + (ids.length === 1 ? ' pregunta vieja borrada' : ' preguntas viejas borradas') + ' (más de 3 meses).');
    } catch (e) { console.error('Limpieza del asistente', e); }
  }

  function botonAs(acc, texto, icono, cls, fn) {
    const b = el('button', 'ad-btn ' + cls);
    b.type = 'button';
    b.appendChild(ico(icono));
    b.appendChild(document.createTextNode(' ' + texto));
    b.addEventListener('click', async function () { b.disabled = true; try { await fn(); } finally { b.disabled = false; } });
    acc.appendChild(b);
    return b;
  }

  function tarjetaConsulta(c) {
    const card = el('article', 'sv-card as-card ' + c.estado);
    const cab = el('div', 'sv-cab');
    cab.appendChild(el('strong', 'sv-num', numeroAs(c)));
    cab.appendChild(el('span', 'ad-chip ' + (c.estado === 'pendiente' ? 'azul' : c.estado === 'respondida' ? 'verde' : 'gris'), c.estado === 'pendiente' ? 'Sin responder' : c.estado === 'respondida' ? 'Respondida' : 'Cerrada'));
    if (c.respuesta) cab.appendChild(el('span', 'ad-chip ' + (c.vista_at ? 'verde' : 'gris'), c.vista_at ? 'El cliente ya la vio' : 'El cliente aún no la ha visto'));
    cab.appendChild(el('span', 'ad-meta', fecha(c.created_at)));
    card.appendChild(cab);
    card.appendChild(el('p', 'as-pregunta', c.pregunta));
    const dl = el('dl', 'sv-datos');
    function dato(t, v) { if (!v) return; dl.appendChild(el('dt', '', t)); const dd = el('dd'); if (typeof v === 'string') dd.textContent = v; else dd.appendChild(v); dl.appendChild(dd); }
    dato('Nombre', c.nombre);
    if (c.celular) {
      const tel = el('a', 'ad-link', c.celular.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3'));
      tel.href = 'https://wa.me/57' + c.celular;
      tel.target = '_blank'; tel.rel = 'noopener';
      dato('Celular', tel);
    }
    if (dl.childNodes.length) card.appendChild(dl);
    if (c.conversacion) {
      const det = el('details', 'as-conv');
      det.appendChild(el('summary', '', 'Ver lo que habló con el asistente'));
      det.appendChild(el('pre', '', c.conversacion));
      card.appendChild(det);
    }
    const resp = el('textarea', 'sv-nota');
    resp.rows = 3; resp.maxLength = 1500;
    resp.placeholder = 'Escribe la respuesta. Le aparece al cliente en su chat de la página.';
    resp.value = c.respuesta || '';
    resp.setAttribute('aria-label', 'Respuesta para ' + numeroAs(c));
    card.appendChild(resp);
    const guardarSaber = el('label', 'ad-check as-guardar');
    const chk = el('input'); chk.type = 'checkbox';
    guardarSaber.appendChild(chk);
    guardarSaber.appendChild(document.createTextNode(' Guardar también en «Lo que sabe» para que la próxima vez conteste solo (escríbela sin saludar por el nombre)'));
    card.appendChild(guardarSaber);

    const acc = el('div', 'ad-acc');
    async function responder(soloGuardar) {
      const texto = resp.value.trim();
      if (!texto) { aviso('Escribe la respuesta primero.', true); resp.focus(); return false; }
      const x = await sb.from('asistente_consultas').update({ respuesta: texto }).eq('id', c.id).select().single();
      if (x.error) { falla('Respuesta', x.error); return false; }
      Object.assign(c, x.data);
      if (chk.checked) {
        const k = await sb.from('asistente_conocimiento').insert({ pregunta: c.pregunta.slice(0, 200), respuesta: texto, palabras: null }).select().single();
        if (k.error) falla('Guardando en lo que sabe', k.error);
        else st.saber.push(k.data);
      }
      pintarPendAsis();
      if (!soloGuardar) pintarAsistente();
      aviso(numeroAs(c) + ': respuesta enviada al chat del cliente' + (chk.checked ? ' y guardada en lo que sabe.' : '.'));
      return true;
    }
    botonAs(acc, c.respuesta ? 'Corregir respuesta' : 'Enviar respuesta', 'fas fa-paper-plane', 'sv-aceptar', function () { return responder(false); });
    if (c.celular) {
      botonAs(acc, 'Responder por WhatsApp', 'fab fa-whatsapp', 'sec', async function () {
        const texto = resp.value.trim();
        if (!texto) { aviso('Escribe la respuesta primero.', true); resp.focus(); return; }
        // la pestana se abre en el mismo toque (si no, el navegador la bloquea)
        window.open('https://wa.me/57' + c.celular + '?text=' + encodeURIComponent('Hola' + (c.nombre ? ' ' + c.nombre.split(' ')[0] : '') + ', te respondemos de DAVIERCELL tu pregunta ' + numeroAs(c) + ':\n\n' + texto), '_blank', 'noopener');
        await responder(false);
      });
    }
    if (c.estado !== 'cerrada') botonAs(acc, 'Cerrar sin responder', 'fas fa-box-archive', 'sec', async function () {
      const x = await sb.from('asistente_consultas').update({ estado: 'cerrada' }).eq('id', c.id).select().single();
      if (x.error) { falla('Cerrando', x.error); return; }
      Object.assign(c, x.data);
      pintarPendAsis();
      pintarAsistente();
      aviso(numeroAs(c) + ' cerrada.');
    });
    acc.appendChild(botonBorrar('Borrar', async function () {
      const x = await sb.from('asistente_consultas').delete().eq('id', c.id);
      if (x.error) { falla('Borrando pregunta', x.error); return; }
      st.consultas = st.consultas.filter(function (y) { return y.id !== c.id; });
      pintarPendAsis();
      pintarAsistente();
      aviso(numeroAs(c) + ' borrada con todos sus datos.');
    }));
    card.appendChild(acc);
    return card;
  }

  // Una respuesta de "Lo que sabe": se abre para editarla
  // alGuardar(fila): se llama despues de guardar (ej.: quitar de "Lo que no supo" la pregunta ya ensenada)
  function tarjetaSaber(k, nueva, alGuardar) {
    const card = el('details', 'sv-card as-saber' + (k.activo === false ? ' inactiva' : '') + (nueva ? ' as-nueva-card' : ''));
    if (nueva) card.open = true;
    const sum = el('summary', 'as-saber-cab');
    sum.appendChild(el('strong', '', nueva ? 'Respuesta nueva' : k.pregunta));
    if (k.activo === false) sum.appendChild(el('span', 'ad-chip gris', 'Apagada'));
    if (k.enlace) sum.appendChild(el('span', 'ad-chip azul', ENLACES_ASIS[k.enlace] || k.enlace));
    if (k.accion) sum.appendChild(el('span', 'ad-chip verde', ACCIONES_ASIS[k.accion] || k.accion));
    card.appendChild(sum);
    const f = el('div', 'ad-form as-saber-form');
    function campo(texto, nodo, ayuda) {
      const l = el('label', '', texto);
      l.appendChild(nodo);
      if (ayuda) l.appendChild(el('span', 'ad-meta', ayuda));
      f.appendChild(l);
      return nodo;
    }
    const preg = campo('Pregunta', el('input'), 'Como la haría un cliente.');
    preg.type = 'text'; preg.maxLength = 200; preg.value = k.pregunta || '';
    const pal = campo('Otras formas de preguntar (separadas por coma)', el('textarea'), 'Palabras y frases que usa la gente: «cuánto vale, precio, cotizar». Mientras más pongas, mejor entiende.');
    pal.rows = 2; pal.maxLength = 600; pal.value = k.palabras || '';
    const resp = campo('Respuesta', el('textarea'), 'Solo datos reales. No pongas precios fijos de reparaciones.');
    resp.rows = 5; resp.maxLength = 1500; resp.value = k.respuesta || '';
    const fila = el('div', 'ad-grid');
    f.appendChild(fila);
    const lEnl = el('label', '', 'Botón a una sección');
    const enl = el('select');
    Object.keys(ENLACES_ASIS).forEach(function (v) { const o = el('option', '', ENLACES_ASIS[v]); o.value = v; enl.appendChild(o); });
    enl.value = k.enlace || '';
    lEnl.appendChild(enl);
    fila.appendChild(lEnl);
    const lAcc = el('label', '', 'Botón especial');
    const acc2 = el('select');
    Object.keys(ACCIONES_ASIS).forEach(function (v) { const o = el('option', '', ACCIONES_ASIS[v]); o.value = v; acc2.appendChild(o); });
    acc2.value = k.accion || '';
    lAcc.appendChild(acc2);
    fila.appendChild(lAcc);
    const lAct = el('label', 'ad-check');
    const act = el('input'); act.type = 'checkbox'; act.checked = k.activo !== false;
    lAct.appendChild(act);
    lAct.appendChild(document.createTextNode(' El asistente la usa'));
    fila.appendChild(lAct);

    const acc = el('div', 'ad-acc');
    botonAs(acc, nueva ? 'Guardar respuesta nueva' : 'Guardar cambios', 'fas fa-floppy-disk', 'sv-aceptar', async function () {
      const datos = {
        pregunta: preg.value.trim(), palabras: pal.value.replace(/\s+/g, ' ').trim() || null, respuesta: resp.value.trim(),
        enlace: enl.value || null, enlace_texto: enl.value ? ENLACES_ASIS[enl.value] : null, accion: acc2.value || null, activo: act.checked
      };
      if (datos.pregunta.length < 2 || datos.respuesta.length < 2) { aviso('Escribe la pregunta y la respuesta.', true); return; }
      const x = nueva
        ? await sb.from('asistente_conocimiento').insert(datos).select().single()
        : await sb.from('asistente_conocimiento').update(datos).eq('id', k.id).select().single();
      if (x.error) { falla('Guardando', x.error); return; }
      if (nueva) st.saber.push(x.data); else Object.assign(k, x.data);
      if (alGuardar) await alGuardar(x.data);
      ultimaNotaPrueba = $('as-vista').value !== 'probar' ? '' : nueva ? 'Listo: respuesta nueva guardada. Vuelve a escribir la pregunta en el chat para comprobarla.' : 'Listo: cambios guardados. Vuelve a escribir la pregunta en el chat para comprobarlo.';
      pintarAsistente();
      aviso(nueva ? 'Respuesta nueva guardada: el asistente ya la usa.' : 'Cambios guardados.');
    });
    if (nueva) botonAs(acc, 'Cancelar', 'fas fa-xmark', 'sec', function () { pintarAsistente(); });
    else acc.appendChild(botonBorrar('Borrar', async function () {
      const x = await sb.from('asistente_conocimiento').delete().eq('id', k.id);
      if (x.error) { falla('Borrando', x.error); return; }
      st.saber = st.saber.filter(function (y) { return y.id !== k.id; });
      pintarAsistente();
      aviso('Respuesta borrada.');
    }));
    f.appendChild(acc);
    card.appendChild(f);
    return card;
  }

  // ---- Probar el chat (como cliente) ----
  // El chat de la izquierda es el mismo de la pagina; a la derecha se ensena o corrige una respuesta.
  let chatMontado = false;
  let ultimaNotaPrueba = '';
  function montarChatPrueba() {
    if (chatMontado || !window.DC_ASISTENTE_PRUEBA) return;
    chatMontado = true;
    window.DC_ASISTENTE_PRUEBA.montar($('as-chat'), {
      conocimiento: function () { return Array.isArray(st.saber) ? st.saber : null; },
      ensenar: ensenarPrueba,
      editar: editarPrueba,
      // IA de prueba: el modelo elegido abajo (null = apagada) y tu sesion (la funcion exige administrador con 2FA)
      ia: function () { return iaModeloPrueba() || null; },
      token: async function () { const s = await sb.auth.getSession(); return s.data && s.data.session ? s.data.session.access_token : null; }
    });
  }
  // Modelos de Cloudflare para comparar en la prueba (la funcion asistente-ia solo acepta estos;
  // 'cadena' = igual que en la pagina: si uno falla o no pasa la revision, sigue el otro y al final el motor)
  const K_IA_MODELO = 'dc-admin-ia-modelo';
  const IA_MODELOS = [
    ['', 'Apagada (solo el motor de siempre)'],
    ['cadena', 'Como en la página: Mistral → Llama 4 Scout → Gemma 4 → motor de siempre'],
    ['@cf/mistralai/mistral-small-3.1-24b-instruct', 'Mistral Small 3.1 (contesta directo)'],
    ['@cf/meta/llama-4-scout-17b-16e-instruct', 'Llama 4 Scout (rápida)'],
    ['@cf/google/gemma-4-26b-a4b-it', 'Gemma 4 (piensa antes de contestar, más lenta)'],
    ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'Llama 3.3 70B (la más lista, gasta más cupo)']
  ];
  function iaModeloPrueba() {
    let m = '';
    try { m = localStorage.getItem(K_IA_MODELO) || ''; } catch (e) { m = ''; }
    return IA_MODELOS.some(function (x) { return x[0] === m; }) ? m : '';
  }
  function selectorIA() {
    const caja = el('div', 'as-ia-caja');
    const lab = el('label', 'as-ia-tit', 'Inteligencia artificial (solo en esta prueba)');
    lab.htmlFor = 'as-ia-modelo';
    const sel = el('select', 'as-ia-sel');
    sel.id = 'as-ia-modelo';
    IA_MODELOS.forEach(function (x) { const o = el('option', '', x[1]); o.value = x[0]; sel.appendChild(o); });
    sel.value = iaModeloPrueba();
    sel.addEventListener('change', function () { try { localStorage.setItem(K_IA_MODELO, sel.value); } catch (e) { /* sin guardar */ } });
    caja.appendChild(lab);
    caja.appendChild(sel);
    caja.appendChild(el('p', 'ad-meta', 'Encendida, la IA contesta solo lo que el asistente no sabe y la charla (hola, gracias). Usa solo el texto de la página, lo que le enseñaste y los precios reales de la tienda; si no está segura, pasa al cliente a WhatsApp. En la página trabaja «Como en la página»: si un motor se cae, demora o contesta mal, sigue el siguiente, y si los tres fallan contesta el motor de siempre.'));
    return caja;
  }
  function ladoInicial(nota) {
    const lado = $('as-lado');
    lado.textContent = '';
    if (nota) lado.appendChild(el('p', 'as-lado-ok', nota));
    lado.appendChild(el('h3', 'as-lado-tit', 'Cómo usar la prueba'));
    const ol = el('ol', 'as-lado-pasos');
    ['Escríbele al chat como lo haría un cliente: «mándame la dirección», «agéndame una cita», «cómo funciona la tienda»...',
      'Debajo de cada respuesta te dice de dónde la sacó: de «Lo que sabe» o del texto de la página.',
      'Si la respuesta no te gusta o no la sabe, toca «Enseñarle la respuesta» (o «Corregir esta respuesta») y escríbela aquí.',
      'Al guardar, el chat la usa de inmediato, aquí y en la página. Vuelve a preguntar para comprobarlo.'
    ].forEach(function (t) { ol.appendChild(el('li', '', t)); });
    lado.appendChild(ol);
    lado.appendChild(el('p', 'ad-meta', 'Nada de lo que escribas en esta prueba llega como pregunta de cliente ni se guarda en este navegador.'));
    lado.appendChild(selectorIA());
  }
  function mostrarEnLado(titulo, ayuda, card, enfocar) {
    const lado = $('as-lado');
    lado.textContent = '';
    lado.appendChild(el('h3', 'as-lado-tit', titulo));
    if (ayuda) lado.appendChild(el('p', 'ad-sub', ayuda));
    lado.appendChild(card);
    const campo = enfocar || card.querySelector('textarea, input');
    if (campo) campo.focus({ preventScroll: true });
    if (window.matchMedia('(max-width: 900px)').matches) lado.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  // Respuesta nueva con la pregunta del cliente ya escrita
  function ensenarPrueba(pregunta) {
    const card = tarjetaSaber({ activo: true, pregunta: pregunta.slice(0, 200), palabras: pregunta.slice(0, 600) }, true);
    ultimaNotaPrueba = '';
    mostrarEnLado('Enseñarle una respuesta', 'La pregunta ya está escrita tal como la hizo el cliente. Escribe la respuesta (solo datos reales, sin precios fijos de reparaciones) y, si quieres, más formas de preguntar.',
      card, card.querySelectorAll('textarea')[1]);
  }
  // Corregir la respuesta guardada que uso; con un boton para que tambien entienda la forma en que pregunto el cliente
  function editarPrueba(k, pregunta) {
    const actual = Array.isArray(st.saber) ? st.saber.find(function (x) { return x.id === k.id; }) : null;
    if (!actual) { ensenarPrueba(pregunta); return; }
    const card = tarjetaSaber(actual, false);
    card.open = true;
    botonSumarForma(card, pregunta);
    ultimaNotaPrueba = '';
    mostrarEnLado('Corregir esta respuesta', 'Cambia lo que quieras y toca «Guardar cambios». Si la respuesta está bien pero no entendió la pregunta, agrégala a «Otras formas de preguntar».', card);
  }

  // Boton "+ Agregar «pregunta» a otras formas de preguntar" debajo del campo de una respuesta guardada
  function botonSumarForma(card, pregunta) {
    const pal = card.querySelector('textarea');
    const forma = formaDePreguntar(pregunta);
    const ya = !forma || (pal && (', ' + norm(pal.value) + ',').indexOf(', ' + norm(forma) + ',') !== -1);
    if (!pal || ya) return;
    const b = el('button', 'ad-btn sec as-sumar', '+ Agregar «' + forma.slice(0, 60) + '» a otras formas de preguntar');
    b.type = 'button';
    b.addEventListener('click', function () {
      pal.value = (pal.value.trim() ? pal.value.trim().replace(/,\s*$/, '') + ', ' : '') + forma;
      b.remove();
      pal.focus();
    });
    pal.parentNode.insertBefore(b, pal.nextSibling);
  }
  // La pregunta del cliente lista para "Otras formas de preguntar" (las comas separan formas: se quitan)
  function formaDePreguntar(t) {
    return String(t || '').replace(/\[(numero|correo)\]/g, ' ').replace(/[,;¿?¡!.:"«»()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
  }

  // ---- Lo que no supo (SQL 24) ----
  // El chat anota solo (sin datos del cliente) lo que no pudo contestar. Aqui se agrupan las preguntas
  // parecidas, lo mas preguntado primero, y se le ensena con un toque:
  //   - "Sí: que lo entienda así": la forma de preguntar se suma a una respuesta que ya existe;
  //   - "Enseñarle la respuesta": respuesta nueva con la pregunta ya escrita;
  //   - si ya lo sabe (se le enseno despues), se puede quitar de la lista.
  // Al ensenar, la pregunta sale de la lista. Lo viejo (3 meses sin preguntarse) se borra solo.
  const TIPOS_NS = {
    no_supo: ['No supo contestar', 'gris'], duda: ['Dudó y el cliente dijo «Ninguna»', 'azul'],
    no_sirvio: ['Contestó, pero no le sirvió', 'rojo'], tienda: ['Lo buscaron en la tienda y no está publicado', 'verde']
  };
  function avisarNoSupo() {
    if (!Array.isArray(st.noSupo) || !st.noSupo.length) return;
    let visto = 0;
    try { visto = Number(localStorage.getItem(K_NS_VISTO)) || 0; } catch (e) { visto = 0; }
    const nuevas = st.noSupo.filter(function (f) { return f.id > visto; }).length;
    if (nuevas && !(!$('t-asistente').hidden && $('as-vista').value === 'aprender')) {
      aviso('El asistente no supo ' + (nuevas === 1 ? '1 pregunta nueva' : nuevas + ' preguntas nuevas') + ': míralas en Asistente › Lo que no supo y enséñale.');
    }
  }
  function marcarNoSupoVisto() {
    if (!Array.isArray(st.noSupo) || !st.noSupo.length) return;
    const max = Math.max.apply(null, st.noSupo.map(function (f) { return f.id; }));
    try {
      // solo sube: si se borra la mas nueva, no debe volver a avisar de las que ya se vieron
      if (max > (Number(localStorage.getItem(K_NS_VISTO)) || 0)) localStorage.setItem(K_NS_VISTO, String(max));
    } catch (e) { /* sin almacenamiento: avisara otra vez */ }
  }
  // Une las preguntas que dicen lo mismo con otras palabras (las de la tienda van aparte)
  function agruparNoSupo(filas) {
    const motor = window.DC_ASISTENTE_MOTOR;
    const grupos = [];
    filas.forEach(function (f) {
      const tienda = f.tipo === 'tienda';
      let g = null;
      if (motor) {
        for (let i = 0; i < grupos.length && !g; i++) {
          const x = grupos[i];
          if (x.tienda !== tienda) continue;
          if (!x.m) x.m = motor.crear([{ pregunta: x.filas[0].texto, respuesta: x.filas[0].texto }]);
          if (x.m.buscar(f.texto).nivel !== 'seguro') continue;
          // y al reves (que una palabra suelta no se trague todo)
          if (motor.crear([{ pregunta: f.texto, respuesta: f.texto }]).buscar(x.filas[0].texto).nivel === 'seguro') g = x;
        }
      }
      if (!g) { g = { filas: [], veces: 0, tienda: tienda, m: null }; grupos.push(g); }
      g.filas.push(f);
      g.veces += f.veces;
    });
    return grupos.sort(function (a, b) { return b.veces - a.veces; });
  }
  async function quitarNoSupo(g, sinPintar) {
    const ids = g.filas.map(function (f) { return f.id; });
    const x = await sb.from('asistente_no_supo').delete().in('id', ids);
    if (x.error) { falla('Quitando de la lista', x.error); return false; }
    st.noSupo = st.noSupo.filter(function (f) { return ids.indexOf(f.id) === -1; });
    pintarPendAsis();
    if (!sinPintar) pintarAsistente();
    return true;
  }
  // "Sí: que lo entienda así": suma las formas de preguntar del grupo a una respuesta que ya existe
  async function sumarFormas(k, g) {
    let pal = String(k.palabras || '').trim().replace(/,\s*$/, '');
    const ya = ', ' + norm(pal) + ',';
    let n = 0;
    g.filas.forEach(function (f) {
      const forma = formaDePreguntar(f.texto);
      if (forma.length < 3 || ya.indexOf(', ' + norm(forma) + ',') !== -1 || (', ' + norm(pal) + ',').indexOf(', ' + norm(forma) + ',') !== -1) return;
      pal = pal ? pal + ', ' + forma : forma;
      n++;
    });
    if (pal.length > 600) { aviso('En «' + recorte(k.pregunta, 50) + '» ya no caben más formas de preguntar. Ábrela en «Lo que sabe» y quita las que sobren.', true); return; }
    if (n) {
      const x = await sb.from('asistente_conocimiento').update({ palabras: pal }).eq('id', k.id).select().single();
      if (x.error) { falla('Guardando', x.error); return; }
      Object.assign(k, x.data);
    }
    if (await quitarNoSupo(g)) aviso('Listo: ahora «' + recorte(g.filas[0].texto, 50) + '» lo contesta con «' + recorte(k.pregunta, 50) + '».');
  }
  function tarjetaNoSupo(g, sabe) {
    const f0 = g.filas[0];
    const card = el('article', 'sv-card as-card as-ns');
    const cab = el('div', 'sv-cab');
    cab.appendChild(el('strong', 'sv-num', g.veces === 1 ? '1 vez' : g.veces + ' veces'));
    const tipos = [];
    g.filas.forEach(function (f) { if (tipos.indexOf(f.tipo) === -1) tipos.push(f.tipo); });
    tipos.forEach(function (t) { const d = TIPOS_NS[t] || [t, 'gris']; cab.appendChild(el('span', 'ad-chip ' + d[1], d[0])); });
    const ultima = g.filas.reduce(function (m, f) { return f.ultima > m ? f.ultima : m; }, '');
    cab.appendChild(el('span', 'ad-meta', 'Última vez: ' + fecha(ultima)));
    card.appendChild(cab);
    card.appendChild(el('p', 'as-pregunta', f0.texto));
    if (g.filas.length > 1) {
      const det = el('details', 'as-conv');
      det.appendChild(el('summary', '', 'También lo preguntaron así (' + (g.filas.length - 1) + ')'));
      const ul = el('ul', 'as-ns-otras');
      g.filas.slice(1).forEach(function (f) { ul.appendChild(el('li', '', f.texto + (f.veces > 1 ? '  ·  ' + f.veces + ' veces' : ''))); });
      det.appendChild(ul);
      card.appendChild(det);
    }
    const zona = el('div', 'as-ns-zona');   // aqui se abre el editor de la respuesta
    const acc = el('div', 'ad-acc');
    function abrirEditor(k, nueva) {
      zona.textContent = '';
      const t = tarjetaSaber(k, nueva, function () { return quitarNoSupo(g, true); });
      t.open = true;
      if (!nueva) botonSumarForma(t, f0.texto);
      zona.appendChild(t);
      const campo = nueva ? t.querySelectorAll('textarea')[1] : t.querySelector('textarea');
      if (campo) campo.focus({ preventScroll: true });
      t.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    function nueva() {
      const formas = g.filas.map(function (f) { return formaDePreguntar(f.texto); }).filter(function (x) { return x.length >= 3; }).join(', ').slice(0, 600);
      abrirEditor({ activo: true, pregunta: f0.texto.slice(0, 200), palabras: formas }, true);
    }
    if (g.tienda) {
      card.appendChild(el('p', 'ad-sub', 'Un cliente buscó este producto y no lo encontró publicado. Si lo vendes, publícalo en Productos; si no, descártalo.'));
    } else {
      const r = sabe ? sabe.buscar(f0.texto) : null;
      const mejor = r && r.lista[0];
      const noSirvio = tipos.indexOf('no_sirvio') !== -1;
      if (mejor && r.nivel === 'seguro' && !noSirvio) {
        card.appendChild(el('p', 'as-lado-ok', 'Ya lo sabe: ahora lo contesta con «' + mejor.k.pregunta + '». Puedes quitarlo de la lista.'));
        botonAs(acc, 'Quitar de la lista', 'fas fa-check', 'sv-aceptar', async function () { if (await quitarNoSupo(g)) aviso('Quitada de la lista.'); });
        botonAs(acc, 'Ver esa respuesta', 'fas fa-pen', 'sec', function () { abrirEditor(mejor.k, false); });
      } else if (mejor && mejor.puntaje >= 0.2) {
        const p = el('p', 'as-ns-sug');
        p.appendChild(document.createTextNode(noSirvio ? 'Contestó con: ' : '¿Es lo mismo que '));
        p.appendChild(el('strong', '', '«' + mejor.k.pregunta + '»'));
        p.appendChild(document.createTextNode(noSirvio ? '. Corrige esa respuesta o enséñale una nueva.' : '? Si es así, con un toque aprende a entender esta forma de preguntar.'));
        card.appendChild(p);
        // el "Si" va en gris: unir por error dos temas distintos es peor que ensenar uno nuevo
        if (!noSirvio) botonAs(acc, 'Sí: que lo entienda así', 'fas fa-check', 'sec', function () { return sumarFormas(mejor.k, g); });
        botonAs(acc, 'Corregir «' + recorte(mejor.k.pregunta, 30) + '»', 'fas fa-pen', 'sec', function () { abrirEditor(mejor.k, false); });
        botonAs(acc, noSirvio ? 'Enseñarle una respuesta nueva' : 'No: es otra cosa, enseñarle', 'fas fa-plus', 'sv-aceptar', nueva);
      } else {
        botonAs(acc, 'Enseñarle la respuesta', 'fas fa-plus', 'sv-aceptar', nueva);
      }
    }
    botonAs(acc, 'Descartar', 'fas fa-xmark', 'sec', async function () { if (await quitarNoSupo(g)) aviso('Descartada.'); });
    card.appendChild(acc);
    card.appendChild(zona);
    return card;
  }
  function pintarAprender(cont, q) {
    if (st.noSupo === null) { cont.appendChild(el('p', 'ad-centro', 'Cargando…')); return; }
    if (st.noSupo === 'falta') {
      const p = el('div', 'ad-caja sv-falta');
      p.appendChild(el('strong', '', 'Falta un paso en Supabase'));
      p.appendChild(el('p', 'ad-sub', 'Para que el asistente anote lo que no sabe hay que correr el archivo 24_asistente_aprende.sql en Supabase › SQL Editor.'));
      cont.appendChild(p);
      return;
    }
    marcarNoSupoVisto();
    const intro = el('p', 'ad-sub as-ns-intro', 'Estas son las preguntas que el chat no supo contestar, lo más preguntado primero (las parecidas van juntas). Enséñale y la próxima vez contesta solo. No se guarda quién preguntó.');
    cont.appendChild(intro);
    const motor = window.DC_ASISTENTE_MOTOR;
    const sabe = motor && Array.isArray(st.saber) ? motor.crear(st.saber.filter(function (k) { return k.activo !== false; })) : null;
    const filas = st.noSupo.filter(function (f) { return !q || norm(f.texto).indexOf(q) !== -1; });
    if (!filas.length) { cont.appendChild(el('p', 'ad-centro', q ? 'Nada coincide con la búsqueda.' : 'Nada pendiente: el asistente supo contestar todo. ¡Bien!')); return; }
    const grupos = agruparNoSupo(filas);
    // las que ya sabe (se le enseno despues): se quitan todas de una vez
    const yaSabe = sabe ? grupos.filter(function (g) {
      if (g.tienda || g.filas.some(function (f) { return f.tipo === 'no_sirvio'; })) return false;
      return sabe.buscar(g.filas[0].texto).nivel === 'seguro';
    }) : [];
    if (yaSabe.length > 1) {
      const acc = el('div', 'ad-acc');
      botonAs(acc, 'Quitar las ' + yaSabe.length + ' que ya sabe', 'fas fa-broom', 'sec', async function () {
        const ids = [];
        yaSabe.forEach(function (g) { g.filas.forEach(function (f) { ids.push(f.id); }); });
        const x = await sb.from('asistente_no_supo').delete().in('id', ids);
        if (x.error) { falla('Quitando de la lista', x.error); return; }
        st.noSupo = st.noSupo.filter(function (f) { return ids.indexOf(f.id) === -1; });
        pintarPendAsis();
        pintarAsistente();
        aviso(yaSabe.length + ' quitadas: ya las sabe contestar.');
      });
      cont.appendChild(acc);
    }
    grupos.slice(0, 150).forEach(function (g) { cont.appendChild(tarjetaNoSupo(g, sabe)); });
  }

  function pintarAsistente() {
    const cont = $('as-lista');
    const vista = $('as-vista').value;
    cont.textContent = '';
    $('as-resumen').textContent = '';
    $('as-probar').hidden = vista !== 'probar' || !Array.isArray(st.saber);
    $('as-nueva').hidden = vista !== 'saber' || !Array.isArray(st.saber);
    $('as-buscar').parentNode.hidden = vista === 'probar';
    if (st.consultas === null) { cont.appendChild(el('p', 'ad-centro', 'Cargando…')); return; }
    if (st.consultas === 'falta') {
      const p = el('div', 'ad-caja sv-falta');
      p.appendChild(el('strong', '', 'Falta un paso en Supabase'));
      p.appendChild(el('p', 'ad-sub', 'Para usar el asistente hay que correr el archivo 16_asistente.sql en Supabase › SQL Editor. Ese archivo también le carga lo que sabe de entrada (horario, garantía, envíos, citas...).'));
      cont.appendChild(p);
      return;
    }
    const q = norm($('as-buscar').value).trim();
    const pend = st.consultas.filter(function (c) { return c.estado === 'pendiente'; }).length;
    $('as-resumen').textContent = pend + ' sin responder · ' + (st.consultas.length - pend) + ' respondidas o cerradas · ' + st.saber.filter(function (k) { return k.activo !== false; }).length + ' respuestas en lo que sabe' +
      (Array.isArray(st.noSupo) ? ' · ' + st.noSupo.length + ' que no supo' : '');
    if (vista === 'probar') {
      montarChatPrueba();
      ladoInicial(ultimaNotaPrueba);
      ultimaNotaPrueba = '';
      return;
    }
    if (vista === 'aprender') { pintarAprender(cont, q); return; }
    if (vista === 'saber') {
      const lista = st.saber.filter(function (k) { return !q || norm(k.pregunta + ' ' + (k.palabras || '') + ' ' + k.respuesta).indexOf(q) !== -1; });
      if (!lista.length) cont.appendChild(el('p', 'ad-centro', q ? 'Nada coincide con la búsqueda.' : 'Todavía no hay respuestas guardadas.'));
      lista.forEach(function (k) { cont.appendChild(tarjetaSaber(k, false)); });
      return;
    }
    const lista = st.consultas.filter(function (c) {
      if (vista === 'pendientes' ? c.estado !== 'pendiente' : c.estado === 'pendiente') return false;
      return !q || norm(numeroAs(c) + ' ' + c.pregunta + ' ' + (c.nombre || '') + ' ' + (c.celular || '') + ' ' + (c.respuesta || '')).indexOf(q) !== -1;
    });
    if (vista === 'pendientes') lista.reverse();   // la mas vieja primero: se responde en orden de llegada
    if (!lista.length) { cont.appendChild(el('p', 'ad-centro', q ? 'Ninguna pregunta coincide con la búsqueda.' : vista === 'pendientes' ? 'No hay preguntas sin responder. ¡Al día!' : 'Todavía no hay preguntas respondidas.')); return; }
    lista.slice(0, 200).forEach(function (c) { cont.appendChild(tarjetaConsulta(c)); });
  }
  $('as-vista').addEventListener('change', pintarAsistente);
  let tBuscarAs;
  $('as-buscar').addEventListener('input', function () { clearTimeout(tBuscarAs); tBuscarAs = setTimeout(pintarAsistente, 200); });
  $('as-recargar').addEventListener('click', async function () { const b = this; b.disabled = true; await cargarAsistente(); b.disabled = false; });
  $('as-nueva').addEventListener('click', function () {
    const cont = $('as-lista');
    const ya = cont.querySelector('.as-nueva-card');
    if (ya) { ya.querySelector('input').focus(); return; }
    const t = tarjetaSaber({ activo: true }, true);
    cont.insertBefore(t, cont.firstChild);
    t.querySelector('input').focus();
  });

  // ---------------- campanas (SQL 20) ----------------
  // Regalo gratis + "Bajale el precio con tus amigos". Las reglas viven en la base; aqui solo se ajustan y se ven.
  // La calculadora NO guarda ni envia nada: el costo mayorista se queda en esta pantalla.
  st.cp = { aj: null, regalos: [], falta: false, cargado: false };
  const RE_CANJE_AD = /^DC-[A-Z2-9]{5}$/;
  const RE_RETO_AD = /^[A-Z2-9]{6}$/;
  // Mismos calculos de la base (reto_descuento): pesos meta+1 ... 2, acumulado redondeado a $50
  function cpBajado(max, meta, n) {
    if (n <= 0) return 0;
    if (n >= meta) return max;
    return Math.round(max * (n * (2 * meta + 3 - n)) / (meta * (meta + 3)) / 50) * 50;
  }
  function cpDescMax(precio, pct) { return Math.floor(precio * pct / 10000 + 1e-9) * 100; }
  function cpPct(n) { return String(Math.round(n * 10) / 10).replace('.', ','); }
  function cpErrorBase(e) { return /campanas_ajustes|regalos|reto_|campanas_resumen|does not exist|schema cache|PGRST20|42P01|42883/i.test(String((e && (e.message || e.code)) || '')); }

  async function cargarCampanas() {
    const r = await Promise.all([
      sb.from('campanas_ajustes').select('*').eq('id', 1).maybeSingle(),
      sb.from('regalos').select('*').order('creado', { ascending: true })
    ]);
    if ((r[0].error && cpErrorBase(r[0].error)) || (!r[0].error && !r[0].data)) {
      st.cp.falta = true; st.cp.cargado = true;
      $('cp-falta').hidden = false;
      pintarCampanas();
      return;
    }
    if (r[0].error || r[1].error) { falla('Cargando campañas', r[0].error || r[1].error); return; }
    st.cp = { aj: r[0].data, regalos: r[1].data || [], falta: false, cargado: true };
    $('cp-falta').hidden = true;
    pintarCampanas();
    cargarResumenCampanas();
  }

  function pintarCampanas() {
    const aj = st.cp.aj, falta = st.cp.falta;
    $('cp-validar-caja').classList.toggle('cp-apagada', falta);
    ['cp-reto-form', 'cp-regalo-form', 'cp-canasta-form', 'cp-validar'].forEach(function (id) {
      $(id).querySelectorAll('input, button, select').forEach(function (x) { x.disabled = falta; });
    });
    $('cp-dias').disabled = falta;
    // lista de productos para elegir (canasta y calculadora)
    const dl = $('cp-productos');
    if (dl.childElementCount !== st.productos.length) {
      dl.textContent = '';
      st.productos.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).forEach(function (p) {
        dl.appendChild(new Option(p.codigo + ' · ' + p.nombre));
      });
    }
    if (!aj) { $('cp-canasta').textContent = ''; $('cp-reto-ejemplo').textContent = ''; $('cp-resumen').textContent = ''; return; }
    $('cp-reto-activo').checked = !!aj.reto_activo;
    $('cp-reto-pct').value = aj.reto_pct;
    $('cp-reto-ayudas').value = aj.reto_ayudas;
    $('cp-reto-horas').value = aj.reto_horas;
    ponerPesos($('cp-reto-minimo'), aj.reto_minimo);
    $('cp-regalo-activo').checked = !!aj.regalo_activo;
    ponerPesos($('cp-regalo-minimo'), aj.regalo_minimo);
    ponerPesos($('cp-regalo-tope'), aj.regalo_tope);
    $('cp-regalo-hasta').value = aj.regalo_hasta ? new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(aj.regalo_hasta)) : '';
    ejemploReto();
    pintarCanasta();
  }

  // "Ejemplo: un producto de $70.000 baja hasta $63.000 ..."
  function ejemploReto() {
    const pct = Number($('cp-reto-pct').value), m = Math.round(Number($('cp-reto-ayudas').value));
    const min = leerPesos($('cp-reto-minimo').value) || 0;
    const out = $('cp-reto-ejemplo');
    if (!(pct >= 1 && pct <= 30) || !(m >= 2 && m <= 10)) { out.textContent = 'Revisa el % (de 1 a 30) y los amigos (de 2 a 10).'; return; }
    const precio = Math.max(70000, min);
    const max = cpDescMax(precio, pct);
    const pasos = [];
    for (let i = 1; i <= m; i++) pasos.push('−\u2060' + peso.format(cpBajado(max, m, i) - cpBajado(max, m, i - 1)));
    out.textContent = 'Ejemplo: un producto de ' + peso.format(precio) + ' baja hasta ' + peso.format(precio - max) + ' con ' + m + ' amigos. Cada amigo le baja: ' + pasos.join(' · ') + '.';
  }
  ['cp-reto-pct', 'cp-reto-ayudas', 'cp-reto-minimo'].forEach(function (id) { $(id).addEventListener('input', ejemploReto); });
  // Los campos de pesos se ven con puntos de mil al salir del campo
  document.querySelectorAll('.cp-pesos').forEach(function (i) {
    i.addEventListener('blur', function () { ponerPesos(i, leerPesos(i.value)); });
  });

  async function guardarAjustes(datos, boton, que) {
    boton.disabled = true;
    try {
      const r = await sb.from('campanas_ajustes').update(datos).eq('id', 1).select('*').single();
      if (r.error) {
        if (/check constraint/i.test(r.error.message || '')) aviso('Revisa los valores: alguno está fuera del rango permitido.', true);
        else falla('Guardando ' + que, r.error);
        return;
      }
      st.cp.aj = r.data;
      pintarCampanas();
      const prendida = datos.reto_activo === true || datos.regalo_activo === true;
      aviso('«' + que + '»: guardado.' + (prendida ? ' Está prendida: ya se ve en la tienda (en los celulares que tenían la página abierta, en unos 5 minutos).' : ' Está apagada: no se ve en la tienda.'));
    } finally { boton.disabled = st.cp.falta; }
  }
  $('cp-reto-form').addEventListener('submit', function (e) {
    e.preventDefault();
    const pct = Number($('cp-reto-pct').value), m = Number($('cp-reto-ayudas').value), h = Number($('cp-reto-horas').value);
    const min = leerPesos($('cp-reto-minimo').value);
    if (!(pct >= 1 && pct <= 30)) { aviso('El descuento máximo va de 1 % a 30 %.', true); $('cp-reto-pct').focus(); return; }
    if (!(Number.isInteger(m) && m >= 2 && m <= 10)) { aviso('Los amigos van de 2 a 10.', true); $('cp-reto-ayudas').focus(); return; }
    if (!(Number.isInteger(h) && h >= 12 && h <= 168)) { aviso('Las horas van de 12 a 168 (7 días).', true); $('cp-reto-horas').focus(); return; }
    if (!(min >= 10000)) { aviso('El precio mínimo de los productos que participan debe ser de al menos $10.000.', true); $('cp-reto-minimo').focus(); return; }
    guardarAjustes({ reto_activo: $('cp-reto-activo').checked, reto_pct: pct, reto_ayudas: m, reto_horas: h, reto_minimo: min }, $('cp-reto-guardar'), 'Bájale el precio');
  });
  $('cp-regalo-form').addEventListener('submit', function (e) {
    e.preventDefault();
    const min = leerPesos($('cp-regalo-minimo').value), tope = leerPesos($('cp-regalo-tope').value);
    const hasta = $('cp-regalo-hasta').value;
    if (!(min >= 10000)) { aviso('La compra mínima debe ser de al menos $10.000.', true); $('cp-regalo-minimo').focus(); return; }
    if (!(tope >= 1000 && tope < min)) { aviso('El valor de los regalos debe ser menor que la compra mínima.', true); $('cp-regalo-tope').focus(); return; }
    let fin = null;
    if (hasta) {
      fin = new Date(Date.parse(hasta + 'T23:59:59-05:00')).toISOString();
      if (Date.parse(fin) <= Date.now()) { aviso('La fecha de fin ya pasó. Déjala vacía o pon una fecha de hoy en adelante.', true); $('cp-regalo-hasta').focus(); return; }
    }
    guardarAjustes({ regalo_activo: $('cp-regalo-activo').checked, regalo_minimo: min, regalo_tope: tope, regalo_hasta: fin }, $('cp-regalo-guardar'), 'Regalo gratis').then(function () {
      if (st.cp.aj && st.cp.aj.regalo_activo && !st.cp.regalos.some(function (g) { return g.activo && g.unidades > g.entregados; })) {
        aviso('Guardado, pero la canasta está vacía: agrega al menos un regalo. Sin regalos, la campaña no se muestra en la tienda.', true);
      }
    });
  });

  // ---- canasta de regalos ----
  function pintarCanasta() {
    const cont = $('cp-canasta');
    cont.textContent = '';
    const tope = st.cp.aj ? st.cp.aj.regalo_tope : 0;
    if (!st.cp.regalos.length) { cont.appendChild(el('p', 'ad-nota', 'Todavía no hay regalos. Agrega productos de bajo costo para ti (de hasta ' + peso.format(tope) + ' en la web).')); return; }
    st.cp.regalos.forEach(function (g) {
      const p = st.productos.find(function (x) { return x.id === g.producto_id; });
      const quedan = g.unidades - g.entregados;
      const fila = el('div', 'cp-regalo-fila' + (!g.activo || quedan <= 0 ? ' apagado' : ''));
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      if (p && (p.imagenes || [])[0]) img.src = p.imagenes[0];
      fila.appendChild(img);
      const info = el('div', 'cp-regalo-info');
      info.appendChild(el('strong', '', p ? p.nombre : 'Producto ' + g.producto_id));
      const avisos = [];
      if (!g.activo) avisos.push('en pausa');
      if (p && p.precio > tope) avisos.push('vale más que el tope (' + peso.format(tope) + '): no sale');
      if (p && (!p.disponible || !p.activo)) avisos.push('agotado u oculto en la tienda: no sale');
      info.appendChild(el('span', 'ad-meta', (p ? p.codigo + ' · ' + peso.format(p.precio) + ' · ' : '') + 'Entregados ' + g.entregados + ' de ' + g.unidades + ' · ' + (quedan > 0 ? cuenta(quedan, 'queda', 'quedan') : 'se acabaron')));
      if (avisos.length) info.appendChild(el('span', 'cp-alerta', avisos.join(' · ')));
      fila.appendChild(info);
      const acc = el('div', 'cp-regalo-acc');
      const ent = el('button', 'ad-btn sec', 'Entregué 1');
      ent.type = 'button';
      ent.disabled = quedan <= 0;
      ent.title = 'Suma 1 a los entregados (cuando lo entregues con un pedido)';
      ent.addEventListener('click', function () { cambiarRegalo(g, { entregados: g.entregados + 1 }, ent); });
      const mas = el('button', 'ad-btn sec', '+5 unidades');
      mas.type = 'button';
      mas.disabled = g.unidades >= 999;
      mas.addEventListener('click', function () { cambiarRegalo(g, { unidades: Math.min(999, g.unidades + 5) }, mas); });
      const act = el('button', 'ad-btn sec', g.activo ? 'Pausar' : 'Activar');
      act.type = 'button';
      act.addEventListener('click', function () { cambiarRegalo(g, { activo: !g.activo }, act); });
      const del = el('button', 'ad-btn peligro', 'Quitar');
      del.type = 'button';
      let arm = false, tArm = null;
      del.addEventListener('click', async function () {
        if (!arm) { arm = true; del.textContent = 'Confirmar'; del.classList.add('armado'); tArm = setTimeout(function () { arm = false; del.textContent = 'Quitar'; del.classList.remove('armado'); }, 4000); return; }
        clearTimeout(tArm);
        del.disabled = true;
        const r = await sb.from('regalos').delete().eq('producto_id', g.producto_id);
        if (r.error) { falla('Quitando el regalo', r.error); del.disabled = false; return; }
        st.cp.regalos = st.cp.regalos.filter(function (x) { return x !== g; });
        pintarCanasta();
        aviso('Regalo quitado de la canasta. El producto sigue en la tienda.');
      });
      [ent, mas, act, del].forEach(function (b) { acc.appendChild(b); });
      fila.appendChild(acc);
      cont.appendChild(fila);
    });
  }
  async function cambiarRegalo(g, cambios, b) {
    b.disabled = true;
    const r = await sb.from('regalos').update(cambios).eq('producto_id', g.producto_id).select('*').single();
    if (r.error) { falla('Cambiando el regalo', r.error); b.disabled = false; return; }
    Object.assign(g, r.data);
    pintarCanasta();
  }
  $('cp-canasta-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    const p = productoEscrito($('cp-canasta-prod').value);
    const und = Math.round(Number($('cp-canasta-und').value));
    if (!p) { aviso('Elige el producto de la lista (escribe el código o el nombre).', true); $('cp-canasta-prod').focus(); return; }
    if (!(und >= 1 && und <= 999)) { aviso('Las unidades van de 1 a 999.', true); $('cp-canasta-und').focus(); return; }
    if (st.cp.aj && p.precio > st.cp.aj.regalo_tope) { aviso('Ese producto vale ' + peso.format(p.precio) + ' en la web y el tope de los regalos es ' + peso.format(st.cp.aj.regalo_tope) + '. Elige uno más económico o sube el tope.', true); return; }
    if (st.cp.regalos.some(function (g) { return g.producto_id === p.id; })) { aviso('Ese producto ya está en la canasta. Usa «+5 unidades» en su fila.', true); return; }
    const b = this.querySelector('button[type=submit]');
    b.disabled = true;
    const r = await sb.from('regalos').insert({ producto_id: p.id, unidades: und }).select('*').single();
    b.disabled = false;
    if (r.error) { falla('Agregando el regalo', r.error); return; }
    st.cp.regalos.push(r.data);
    $('cp-canasta-prod').value = '';
    pintarCanasta();
    aviso('Agregado a la canasta: ' + p.nombre + ' (' + cuenta(und, 'unidad', 'unidades') + ').');
  });

  // ---- validar el codigo que llega por WhatsApp ----
  const CP_ERR = { sin_permiso: 'Sin permiso o sesión vencida. Vuelve a entrar.', formato: 'Escribe el código como llega: DC-XXXXX (o las 6 letras del enlace).', no_existe: 'No existe ningún reto con ese código. Revísalo letra por letra.', ya_canjeado: 'Ese código ya se usó en una venta.' };
  function pintarResultadoReto(r, okTexto) {
    const cont = $('cp-resultado');
    cont.textContent = '';
    if (!r || r.error) { cont.appendChild(el('p', 'cp-alerta', (r && CP_ERR[r.error]) || 'No se pudo revisar el código.')); return; }
    const caja = el('div', 'cp-reto-ad estado-' + r.estado);
    const est = { activo: 'Activo: todavía puede bajar', completo: 'Completo: llegó al precio más bajo', vencido: 'Terminado', canjeado: 'Ya vendido' }[r.estado] || r.estado;
    caja.appendChild(el('span', 'cp-estado', est));
    caja.appendChild(el('strong', 'cp-reto-nombre', r.producto.nombre + ' (' + r.producto.codigo + ')'));
    const pr = el('p', 'cp-reto-precios');
    pr.appendChild(el('span', 'cp-grande', peso.format(r.canjeado_at && r.precio_canje ? r.precio_canje : r.precio_actual)));
    pr.appendChild(el('s', '', peso.format(r.precio_base)));
    caja.appendChild(pr);
    const l = [
      'Cliente: ' + (r.cliente || 'sin nombre') + (r.telefono ? ' · ' + r.telefono : ''),
      'Amigos: ' + r.ayudas + ' de ' + r.meta + ' · ' + cuenta(r.cuentas_nuevas || 0, 'cuenta nueva', 'cuentas nuevas') + ' gracias a este reto',
      'Código ' + r.canje + ' · enlace ' + r.codigo + ' · empezó ' + fecha(r.creado) + ' · ' + (Date.parse(r.vence) > Date.now() ? 'termina ' : 'terminó ') + fecha(r.vence)
    ];
    if (r.canjeado_at) l.push('Vendido el ' + fecha(r.canjeado_at) + ' a ' + peso.format(r.precio_canje));
    l.forEach(function (t) { caja.appendChild(el('p', 'ad-meta', t)); });
    if (r.estado === 'vencido') caja.appendChild(el('p', 'cp-alerta', 'El reto ya terminó. Si el cliente te escribió antes de que terminara, puedes respetarle el precio.'));
    if (okTexto) caja.appendChild(el('p', 'cp-ok', okTexto));
    if (!r.canjeado_at) {
      // Con el control de ganancias (SQL 21): se registra la venta completa y el codigo queda usado ahi mismo
      const reg = el('button', 'ad-btn sv-aceptar', 'Registrar la venta (' + peso.format(r.precio_actual) + ')');
      reg.type = 'button';
      reg.addEventListener('click', async function () {
        reg.disabled = true;
        const listo = await registrarConCodigo(r.canje);
        reg.disabled = false;
        if (!listo) { aviso('Para registrar la venta con su ganancia falta correr el SQL 21. Mientras tanto usa «Solo marcar el código como usado».', true); }
      });
      caja.appendChild(reg);
      const texto = 'Solo marcar el código como usado';
      const b = el('button', 'ad-btn sec', texto);
      b.type = 'button';
      let arm = false, tArm = null;
      b.addEventListener('click', async function () {
        if (!arm) { arm = true; b.textContent = 'Confirmar: ya le vendí'; tArm = setTimeout(function () { arm = false; b.textContent = texto; }, 4000); return; }
        clearTimeout(tArm);
        b.disabled = true;
        const x = await sb.rpc('reto_canjear', { p_canje: r.canje });
        if (x.error) { falla('Marcando como vendido', x.error); b.disabled = false; return; }
        pintarResultadoReto(x.data, x.data && !x.data.error ? 'Listo: quedó vendido. El código ya no se puede usar otra vez.' : null);
        cargarResumenCampanas();
      });
      caja.appendChild(b);
    }
    cont.appendChild(caja);
  }
  $('cp-validar').addEventListener('submit', async function (e) {
    e.preventDefault();
    const c = $('cp-codigo').value.trim().toUpperCase().replace(/\s+/g, '');
    if (!RE_CANJE_AD.test(c) && !RE_RETO_AD.test(c)) { pintarResultadoReto({ error: 'formato' }); return; }
    const b = this.querySelector('button[type=submit]');
    b.disabled = true;
    const r = await sb.rpc('reto_admin', { p_codigo: c });
    b.disabled = false;
    if (r.error) { if (cpErrorBase(r.error)) { st.cp.falta = true; $('cp-falta').hidden = false; } else falla('Revisando el código', r.error); return; }
    pintarResultadoReto(r.data);
  });

  // ---- resultados ----
  async function cargarResumenCampanas() {
    if (st.cp.falta) return;
    const cont = $('cp-resumen');
    const r = await sb.rpc('campanas_resumen', { p_dias: Number($('cp-dias').value) || 30 });
    cont.textContent = '';
    if (r.error || !r.data || r.data.error) { cont.appendChild(el('p', 'ad-nota', 'No se pudieron cargar los resultados.')); if (r.error) console.error(r.error); return; }
    const d = r.data;
    const cifras = el('div', 'cp-cifras');
    [['Retos empezados', d.retos], ['Ayudas de amigos', d.ayudas], ['Cuentas nuevas', d.cuentas_nuevas], ['Retos completos', d.completos], ['Vendidos con reto', d.canjeados],
      ['Vendido con reto', peso.format(d.vendido)], ['Descuento que diste', peso.format(d.descuento_dado)],
      ['Costo por cuenta nueva', d.cuentas_nuevas ? peso.format(Math.round(d.descuento_dado / d.cuentas_nuevas)) : '—']].forEach(function (x) {
      const c = el('div', 'cp-cifra');
      c.appendChild(el('strong', '', String(x[1])));
      c.appendChild(el('span', '', x[0]));
      cifras.appendChild(c);
    });
    cont.appendChild(cifras);
    const lista = (d.lista || []).slice(0, 12);
    if (!lista.length) { cont.appendChild(el('p', 'ad-nota', 'Todavía no hay retos en este periodo.')); return; }
    cont.appendChild(el('h3', 'cp-sub', 'Últimos retos'));
    const ul = el('ul', 'cp-ultimos');
    lista.forEach(function (x) {
      const li = el('li');
      const b = el('button', 'cp-link', x.canje);
      b.type = 'button';
      b.title = 'Ver este reto';
      b.addEventListener('click', function () {
        $('cp-codigo').value = x.canje;
        $('cp-validar').requestSubmit();
        $('cp-validar-caja').scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
      li.appendChild(b);
      li.appendChild(el('span', '', (x.cliente || 'Cliente') + ' · ' + x.producto.nombre + ' · ' + x.ayudas + '/' + x.meta + ' amigos · ' + peso.format(x.precio_actual) + ' · ' + ({ activo: 'activo', completo: 'completo', vencido: 'terminado', canjeado: 'vendido' }[x.estado] || x.estado)));
      ul.appendChild(li);
    });
    cont.appendChild(ul);
  }
  $('cp-dias').addEventListener('change', cargarResumenCampanas);
  $('cp-recargar').addEventListener('click', async function () { const b = this; b.disabled = true; await cargarCampanas(); b.disabled = false; });

  // ---- calculadora de ganancia (no guarda nada) ----
  function calcular() {
    const out = $('cc-salida');
    out.textContent = '';
    const P = leerPesos($('cc-precio').value), C = leerPesos($('cc-costo').value);
    const pct = Number($('cc-pct').value), m = Math.round(Number($('cc-amigos').value)), u = Math.max(1, Math.round(Number($('cc-und').value) || 1));
    const O = leerPesos($('cc-otros').value) || 0, G = leerPesos($('cc-minima').value);
    const rp = leerPesos($('cc-rprecio').value), rc = leerPesos($('cc-rcosto').value);
    if (!P || C === null) { out.appendChild(el('p', 'ad-nota', 'Escribe el precio en la web y tu costo para ver las cuentas. Ejemplo: precio $70.000, costo $30.000, 10 %, 5 amigos.')); return; }
    if (!(pct > 0 && pct <= 30) || !(m >= 2 && m <= 10)) { out.appendChild(el('p', 'cp-alerta', 'El % va de 1 a 30 y los amigos de 2 a 10.')); return; }
    const max = cpDescMax(P, pct);
    const base = P - C - O;
    // Tabla: amigo por amigo
    const tabla = el('table', 'cp-tabla');
    tabla.appendChild(el('caption', '', 'Amigo por amigo (1 unidad)'));
    const th = el('tr');
    ['Amigos', 'Baja', 'Precio', 'Ganas', 'Margen'].forEach(function (t) { const c = el('th', '', t); c.scope = 'col'; th.appendChild(c); });
    const thead = el('thead'); thead.appendChild(th); tabla.appendChild(thead);
    const tb = el('tbody');
    for (let n = 0; n <= m; n++) {
      const b = cpBajado(max, m, n), precio = P - b, gan = precio - C - O;
      const tr = el('tr', gan < 0 ? 'pierde' : G && gan < G ? 'bajo' : '');
      [n === 0 ? 'Sin ayuda' : n + (n === m ? ' (máximo)' : ''), n === 0 ? '—' : '−\u2060' + peso.format(b - cpBajado(max, m, n - 1)), peso.format(precio), peso.format(gan), cpPct(gan / precio * 100) + ' %']
        .forEach(function (t) { tr.appendChild(el('td', '', t)); });
      tb.appendChild(tr);
    }
    tabla.appendChild(tb);
    const envoltura = el('div', 'cp-tabla-env');
    envoltura.appendChild(tabla);
    out.appendChild(envoltura);

    // Cifras clave
    const ganMin = base - max;
    const cifras = el('div', 'cp-cifras');
    function cifra(v, t, cls) { const c = el('div', 'cp-cifra' + (cls ? ' ' + cls : '')); c.appendChild(el('strong', '', v)); c.appendChild(el('span', '', t)); cifras.appendChild(c); }
    cifra(peso.format(base), 'Ganas sin campaña (por unidad)');
    cifra(peso.format(ganMin), 'Ganas en el peor caso (llegan todos los amigos)', ganMin < 0 ? 'mala' : G && ganMin < G ? 'regular' : 'buena');
    cifra(peso.format(max), 'Lo máximo que inviertes por unidad (' + cpPct(pct) + ' %)');
    cifra(peso.format(max * u), 'Inversión máxima con ' + cuenta(u, 'unidad', 'unidades'));
    cifra(String(m * u), 'Cuentas nuevas posibles (si todos los amigos son nuevos)');
    cifra(peso.format(Math.round(max / m)), 'Te cuesta cada amigo que ayuda');
    cifra(peso.format(ganMin * u), 'Ganancia total con ' + cuenta(u, 'unidad', 'unidades') + ' (peor caso)', ganMin < 0 ? 'mala' : '');
    out.appendChild(cifras);

    // Conclusion en palabras
    const conc = el('div', 'cp-conclusion');
    if (base <= 0) conc.appendChild(el('p', 'cp-alerta', 'Con ese costo ya pierdes sin descuento: revisa el precio antes de cualquier campaña.'));
    else if (ganMin < 0) conc.appendChild(el('p', 'cp-alerta', 'Con ' + cpPct(pct) + ' % pierdes ' + peso.format(-ganMin) + ' por unidad si llegan todos los amigos. Baja el %.'));
    else conc.appendChild(el('p', 'cp-ok', 'Aunque lleguen los ' + m + ' amigos, ganas ' + peso.format(ganMin) + ' por unidad (' + cpPct(ganMin / (P - max) * 100) + ' % de lo que paga el cliente).'));
    if (G) {
      const seguro = Math.max(0, base - G);
      const pctSeguro = Math.floor(seguro / P * 1000) / 10;
      conc.appendChild(el('p', seguro > 0 ? 'ad-nota' : 'cp-alerta', seguro > 0
        ? 'Para ganar al menos ' + peso.format(G) + ' puedes dar hasta ' + peso.format(seguro) + ' de descuento (' + cpPct(Math.min(30, pctSeguro)) + ' %' + (pctSeguro > 30 ? '; el sistema permite máximo 30 %' : '') + ').'
        : 'Con ese precio y ese costo no alcanzas la ganancia mínima de ' + peso.format(G) + ' ni sin descuento.'));
    }
    if (rc !== null && rc >= 0) {
      const ganRegalo = base - rc;
      conc.appendChild(el('p', 'ad-nota', 'Con regalo' + (rp ? ' de ' + peso.format(rp) + ' (para el cliente vale ' + cpPct(rp / P * 100) + ' % de su compra)' : '') + ': ganas ' + peso.format(ganRegalo) +
        ' por venta. Con «Bájale el precio» al máximo: ' + peso.format(ganMin) + '. ' + (ganRegalo > ganMin ? 'El regalo te sale más barato' : ganRegalo < ganMin ? 'El reto te sale más barato' : 'Te cuestan lo mismo') +
        ' (diferencia ' + peso.format(Math.abs(ganRegalo - ganMin)) + '). Ojo: el reto además te puede traer hasta ' + m + ' cuentas nuevas por venta.'));
    }
    out.appendChild(conc);
  }
  $('cp-calc').addEventListener('input', calcular);
  $('cc-prod').addEventListener('change', function () {
    const p = productoEscrito(this.value);
    if (p) { ponerPesos($('cc-precio'), p.precio); if (st.gn && st.gn.costos.has(p.id)) ponerPesos($('cc-costo'), st.gn.costos.get(p.id)); calcular(); $('cc-costo').focus(); }
  });
  $('cc-limpiar').addEventListener('click', function () { $('cp-calc').reset(); calcular(); });
  calcular();

  // ---------------- ganancias (SQL 21): precios mayoristas, ventas y lo que ganaste ----------------
  // Los costos viven en una tabla que solo ve el administrador con 2FA (RLS es_admin). Nada de esto llega a la tienda.
  // Cada venta guarda lo que valia, lo que pago el cliente y tu costo de ese dia: la ganancia vieja no cambia si cambias precios.
  st.gn = { costos: new Map(), ventas: [], falta: false, cargado: false, lineas: [], reto: null, vista: 'ventas', pagina: 1 };
  const GN_TIPO = { normal: 'Precio normal', oferta: 'En oferta', reto: 'Bájale el precio', regalo: 'Regalo gratis', especial: 'Precio especial' };
  const gnFmtDia = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
  const fmtHora = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, hour: 'numeric', minute: '2-digit' });
  function gnOferta(p) { return !!p && p.precio_oferta !== null && p.precio_oferta !== undefined && p.precio_oferta < p.precio && !(p.oferta_hasta && Date.parse(p.oferta_hasta) <= Date.now()); }
  function gnPct(a, b) { return b > 0 ? cpPct(a / b * 100) + ' %' : '—'; }
  function gnSumar(dias) { const d = new Date(hoyColombia() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); }
  function gnDiaTexto(iso) {
    const t = gnFmtDia.format(new Date(iso + 'T12:00:00Z'));
    return iso === hoyColombia() ? 'Hoy, ' + t : iso === gnSumar(-1) ? 'Ayer, ' + t : t.charAt(0).toUpperCase() + t.slice(1);
  }
  function gnErrorBase(e) { return /costos|ventas|venta_lineas|registrar_venta|anular_venta|does not exist|schema cache|PGRST20|42P01|42883/i.test(String((e && (e.message || e.code)) || '')); }
  function gnFalta() {
    st.gn.falta = true; st.gn.cargado = true;
    $('gn-falta').hidden = false;
    pintarVentas2(); pintarPrecios(); gnVista(st.gn.vista);
  }
  // Ajustes de "Bajale el precio" para los calculos (si no hay SQL 20: 10 % y 5 amigos)
  function gnReto() { const a = st.cp.aj; return { pct: a ? Number(a.reto_pct) : 10, m: a ? a.reto_ayudas : 5, min: a ? a.reto_minimo : 50000 }; }

  // ---- datos ----
  function gnRango() {
    const v = $('gn-periodo').value, hoy = hoyColombia();
    if (v === 'hoy') return [hoy, hoy];
    if (v === 'ayer') return [gnSumar(-1), gnSumar(-1)];
    if (v === 'mes') return [hoy.slice(0, 8) + '01', hoy];
    if (v === 'mespasado') {
      const d = new Date(hoy.slice(0, 8) + '01T12:00:00Z'); d.setUTCDate(0);
      const fin = d.toISOString().slice(0, 10);
      return [fin.slice(0, 8) + '01', fin];
    }
    return [gnSumar(-(Number(v) - 1)), hoy];
  }
  let gnCargando = null;
  function cargarGanancias() {
    if (!gnCargando) gnCargando = cargarGanancias0().finally(function () { gnCargando = null; });
    return gnCargando;
  }
  async function cargarGanancias0() {
    if (!st.cp.cargado) await cargarCampanas();   // ajustes de los retos y canasta de regalos
    const r = await sb.from('costos').select('producto_id,costo');
    if (r.error) { if (gnErrorBase(r.error)) { gnFalta(); return; } falla('Cargando precios mayoristas', r.error); return; }
    st.gn.costos = new Map((r.data || []).map(function (c) { return [c.producto_id, c.costo]; }));
    st.gn.falta = false; st.gn.cargado = true;
    $('gn-falta').hidden = true;
    gnVista(st.gn.vista);
    await cargarVentas2();
    pintarPrecios();
    llenarRegalos();
  }
  async function cargarVentas2() {
    const rg = gnRango();
    const r = await sb.from('ventas').select('*, venta_lineas(*)').gte('fecha', rg[0]).lte('fecha', rg[1]).order('fecha', { ascending: false }).order('id', { ascending: false });
    if (r.error) { if (gnErrorBase(r.error)) { gnFalta(); return; } falla('Cargando ventas', r.error); return; }
    st.gn.ventas = (r.data || []).filter(function (v) { return v.fecha >= rg[0] && v.fecha <= rg[1]; });
    pintarVentas2();
  }

  // ---- cuentas de una venta ----
  function cuentasVenta(v) {
    const L = v.venta_lineas || [];
    const x = { cobrado: 0, costo: 0, descuento: 0, regalos: 0, unidades: 0, otros: v.otros_costos || 0 };
    L.forEach(function (l) {
      x.cobrado += l.precio_venta * l.cantidad;
      if (l.tipo === 'regalo') x.regalos += l.costo * l.cantidad;
      else { x.costo += l.costo * l.cantidad; x.descuento += Math.max(0, l.precio_web - l.precio_venta) * l.cantidad; x.unidades += l.cantidad; }
    });
    x.ganancia = x.cobrado - x.costo - x.regalos - x.otros;
    return x;
  }
  // Explicacion en palabras de una linea: "Precio web $70.000 · Bajale el precio con 5 amigos: −$7.000 (10 %) → pagó $63.000 · mayorista $30.000 → ganaste $33.000"
  function explicarLinea(l, codigo, pasado) {
    const g = pasado ? 'ganaste ' : 'ganas ';
    const cant = l.cantidad > 1 ? l.cantidad + ' × ' : '';
    const desc = l.precio_web - l.precio_venta;
    const costo = l.costo > 0 ? 'mayorista ' + peso.format(l.costo) : 'sin precio mayorista';
    const gan = (l.precio_venta - l.costo) * l.cantidad;
    if (l.tipo === 'regalo') return 'Regalo gratis (en la web vale ' + peso.format(l.precio_web) + ') · te costó ' + peso.format(l.costo * l.cantidad);
    let antes = '';
    if (l.tipo === 'reto') antes = 'Precio web ' + peso.format(l.precio_web) + ' · «Bájale el precio» con ' + cuenta(l.ayudas || 0, 'amigo', 'amigos') + (codigo ? ' (' + codigo + ')' : '') + ': −⁠' + peso.format(desc) + ' (' + gnPct(desc, l.precio_web) + ') → pagó ' + peso.format(l.precio_venta);
    else if (l.tipo === 'oferta') antes = 'Precio web ' + peso.format(l.precio_web) + ' · en oferta: −⁠' + peso.format(desc) + ' (' + gnPct(desc, l.precio_web) + ') → ' + cant + peso.format(l.precio_venta);
    else if (l.tipo === 'especial') antes = 'Precio web ' + peso.format(l.precio_web) + ' · precio especial ' + (desc >= 0 ? '−⁠' + peso.format(desc) : '+' + peso.format(-desc)) + ' → ' + cant + peso.format(l.precio_venta);
    else antes = 'Precio normal ' + cant + peso.format(l.precio_venta);
    return antes + ' · ' + costo + ' → ' + g + peso.format(gan) + (l.costo > 0 ? ' (' + gnPct(gan, l.precio_venta * l.cantidad) + ')' : '');
  }

  // ---- vista 1: ventas y ganancias ----
  function pintarVentas2() {
    const res = $('gn-resumen'), cont = $('gn-lista');
    res.textContent = ''; cont.textContent = '';
    if (st.gn.falta) return;
    const V = st.gn.ventas;
    const T = { cobrado: 0, costo: 0, descuento: 0, regalos: 0, otros: 0, ganancia: 0, unidades: 0, sinCosto: 0 };
    V.forEach(function (v) {
      const x = cuentasVenta(v);
      Object.keys(T).forEach(function (k) { if (k in x) T[k] += x[k]; });
      (v.venta_lineas || []).forEach(function (l) { if (!l.costo && l.tipo !== 'regalo') T.sinCosto++; });
    });
    function cifra(v, t, cls) { const c = el('div', 'cp-cifra' + (cls ? ' ' + cls : '')); c.appendChild(el('strong', '', v)); c.appendChild(el('span', '', t)); res.appendChild(c); }
    cifra(String(V.length), V.length === 1 ? 'Venta' : 'Ventas');
    cifra(String(T.unidades), 'Productos vendidos');
    cifra(peso.format(T.cobrado), 'Lo que cobraste');
    cifra(peso.format(T.costo), 'Te costó la mercancía');
    cifra(peso.format(T.descuento), 'Descuentos que diste');
    cifra(peso.format(T.regalos), 'Regalos (tu costo)');
    if (T.otros) cifra(peso.format(T.otros), 'Otros costos');
    cifra(peso.format(T.ganancia), 'Tu ganancia (' + gnPct(T.ganancia, T.cobrado) + ')', T.ganancia < 0 ? 'mala' : 'buena');
    if (T.sinCosto) cont.appendChild(el('p', 'cp-alerta', 'Ojo: ' + cuenta(T.sinCosto, 'producto vendido no tenía', 'productos vendidos no tenían') + ' precio mayorista; su ganancia sale más alta de lo real. Ponlo en «Precios mayoristas» para las próximas ventas.'));
    if (!V.length) { cont.appendChild(el('p', 'ad-centro', 'No hay ventas registradas en este periodo. Toca «Registrar venta» cuando vendas algo.')); return; }
    // agrupadas por dia
    const dias = [];
    V.forEach(function (v) { let d = dias[dias.length - 1]; if (!d || d.fecha !== v.fecha) { d = { fecha: v.fecha, ventas: [] }; dias.push(d); } d.ventas.push(v); });
    dias.forEach(function (d) {
      const sec = el('section', 'gn-dia');
      let gan = 0, cob = 0, und = 0;
      d.ventas.forEach(function (v) { const x = cuentasVenta(v); gan += x.ganancia; cob += x.cobrado; und += x.unidades; });
      const cab = el('h3', 'gn-dia-cab');
      cab.appendChild(el('span', 'gn-dia-fecha', gnDiaTexto(d.fecha)));
      cab.appendChild(el('span', 'gn-dia-res', 'vendiste ' + cuenta(und, 'producto', 'productos') + ' por ' + peso.format(cob) + ' · ganaste ' + peso.format(gan)));
      sec.appendChild(cab);
      d.ventas.forEach(function (v) { sec.appendChild(tarjetaVenta(v)); });
      cont.appendChild(sec);
    });
  }
  function tarjetaVenta(v) {
    const x = cuentasVenta(v);
    const c = el('article', 'gn-venta' + (x.ganancia < 0 ? ' pierde' : ''));
    const cab = el('div', 'gn-venta-cab');
    cab.appendChild(el('strong', '', 'Venta #' + v.id + (v.cliente ? ' · ' + v.cliente : '')));
    cab.appendChild(el('span', 'ad-meta', 'Registrada ' + fmtHora.format(new Date(v.creado)) + (v.reto_canje ? ' · código ' + v.reto_canje + ' (ya usado)' : '')));
    c.appendChild(cab);
    const ul = el('ul', 'gn-venta-lineas');
    (v.venta_lineas || []).slice().sort(function (a, b) { return (a.tipo === 'regalo') - (b.tipo === 'regalo') || a.id - b.id; }).forEach(function (l) {
      const li = el('li', 'gn-l-' + l.tipo);
      const t = el('div', 'gn-l-tit');
      t.appendChild(el('span', 'gn-chip gn-chip-' + l.tipo, GN_TIPO[l.tipo] || l.tipo));
      t.appendChild(el('strong', '', (l.cantidad > 1 ? l.cantidad + ' × ' : '') + l.nombre));
      t.appendChild(el('span', 'ad-meta', l.codigo));
      li.appendChild(t);
      li.appendChild(el('p', 'gn-l-txt', explicarLinea(l, v.reto_canje, true)));
      ul.appendChild(li);
    });
    c.appendChild(ul);
    if (v.otros_costos) c.appendChild(el('p', 'ad-meta', 'Otros costos (envío, empaque…): ' + peso.format(v.otros_costos)));
    if (v.nota) c.appendChild(el('p', 'ad-meta', 'Nota: ' + v.nota));
    const pie = el('div', 'gn-venta-pie');
    const tot = el('p', 'gn-venta-tot');
    tot.appendChild(document.createTextNode('Cobraste ' + peso.format(x.cobrado) + ' − te costó ' + peso.format(x.costo + x.regalos + x.otros) + ' = '));
    tot.appendChild(el('strong', x.ganancia < 0 ? 'gn-rojo' : 'gn-verde', 'ganaste ' + peso.format(x.ganancia)));
    pie.appendChild(tot);
    const an = el('button', 'ad-btn peligro', 'Anular');
    an.type = 'button';
    an.title = 'Borra esta venta (si tenía código o regalo, vuelven a quedar como estaban)';
    let arm = false, tArm = null;
    an.addEventListener('click', async function () {
      if (!arm) { arm = true; an.textContent = 'Confirmar: anular'; an.classList.add('armado'); tArm = setTimeout(function () { arm = false; an.textContent = 'Anular'; an.classList.remove('armado'); }, 4000); return; }
      clearTimeout(tArm);
      an.disabled = true;
      const r = await sb.rpc('anular_venta', { p_id: v.id });
      if (r.error || (r.data && r.data.error)) { falla('Anulando la venta', r.error || { message: r.data.error }); an.disabled = false; return; }
      aviso('Venta #' + v.id + ' anulada.' + (v.reto_canje ? ' El código ' + v.reto_canje + ' quedó libre otra vez.' : ''));
      await cargarVentas2();
      if (st.cp.cargado && !st.cp.falta) cargarCampanas();
    });
    pie.appendChild(an);
    c.appendChild(pie);
    return c;
  }
  $('gn-periodo').addEventListener('change', cargarVentas2);
  // Descargar para Excel (CSV con ; y BOM, como lo abre Excel en Colombia)
  $('gn-excel').addEventListener('click', function () {
    if (!st.gn.ventas.length) { aviso('No hay ventas en este periodo para descargar.', true); return; }
    const filas = [['Fecha', 'Venta', 'Cliente', 'Código reto', 'Código producto', 'Producto', 'Cómo se vendió', 'Cantidad', 'Precio web c/u', 'Pagó c/u', 'Mayorista c/u', 'Ganancia', 'Otros costos de la venta', 'Nota']];
    st.gn.ventas.slice().reverse().forEach(function (v) {
      (v.venta_lineas || []).forEach(function (l, i) {
        const gan = l.tipo === 'regalo' ? -l.costo * l.cantidad : (l.precio_venta - l.costo) * l.cantidad;
        filas.push([v.fecha, v.id, v.cliente || '', v.reto_canje || '', l.codigo, l.nombre, GN_TIPO[l.tipo] || l.tipo, l.cantidad, l.precio_web, l.precio_venta, l.costo, gan, i === 0 ? (v.otros_costos || 0) : '', i === 0 ? (v.nota || '') : '']);
      });
    });
    // Celdas que empiezan con = + - @ se protegen (Excel no las ejecuta como formula)
    const csv = filas.map(function (f) { return f.map(function (x) { let s = String(x); if (/^[=+\-@]/.test(s) && isNaN(Number(s))) s = "'" + s; return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(';'); }).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const rg = gnRango();
    a.download = 'ventas_' + rg[0] + (rg[1] !== rg[0] ? '_a_' + rg[1] : '') + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  });

  // ---- vista 2: registrar venta ----
  function llenarRegalos() {
    const s = $('gn-regalo');
    s.textContent = '';
    s.appendChild(new Option('No, sin regalo', ''));
    (st.cp.regalos || []).forEach(function (g) {
      const p = st.productos.find(function (x) { return x.id === g.producto_id; });
      if (p) s.appendChild(new Option(p.nombre + ' (' + p.codigo + ')' + (g.unidades - g.entregados > 0 ? '' : ' · ya no quedan en la canasta'), String(p.id)));
    });
    $('gn-paso-regalo').hidden = s.options.length <= 1;
  }
  function nuevaVenta() {
    st.gn.lineas = []; st.gn.reto = null;
    $('gn-fecha').value = hoyColombia();
    $('gn-fecha').max = hoyColombia();
    $('gn-fecha').min = gnSumar(-90);
    ['gn-cliente', 'gn-nota', 'gn-codigo', 'gn-prod', 'gn-otros'].forEach(function (id) { $(id).value = ''; });
    $('gn-cant').value = '1';
    $('gn-codigo').disabled = false;
    $('gn-error').hidden = true;
    llenarRegalos();
    pintarLineas();
  }
  function lineaDeProducto(p, cant) {
    const of = gnOferta(p);
    return { producto_id: p.id, codigo: p.codigo, nombre: p.nombre, tipo: of ? 'oferta' : 'normal', cantidad: cant, precio_web: p.precio,
      precio_venta: of ? p.precio_oferta : p.precio, costo: st.gn.costos.has(p.id) ? st.gn.costos.get(p.id) : null, sinCostoGuardado: !st.gn.costos.has(p.id) };
  }
  function pintarLineas() {
    const cont = $('gn-lineas');
    cont.textContent = '';
    if (!st.gn.lineas.length) cont.appendChild(el('p', 'ad-nota gn-vacio', 'Todavía no hay productos en esta venta.'));
    st.gn.lineas.forEach(function (l, i) {
      const c = el('div', 'gn-linea gn-l-' + l.tipo);
      const t = el('div', 'gn-l-tit');
      t.appendChild(el('span', 'gn-chip gn-chip-' + l.tipo, GN_TIPO[l.tipo]));
      t.appendChild(el('strong', '', l.nombre));
      t.appendChild(el('span', 'ad-meta', l.codigo));
      c.appendChild(t);
      const campos = el('div', 'gn-l-campos');
      function campo(txt, valor, fn, opc) {
        const lab = el('label', 'gn-l-campo', txt);
        const inp = el('input');
        inp.type = 'text';
        inp.inputMode = 'numeric';
        inp.autocomplete = 'off';
        if (opc && opc.numero) inp.value = String(valor); else ponerPesos(inp, valor);
        if (opc && opc.fijo) { inp.readOnly = true; inp.title = opc.fijo; }
        inp.addEventListener('change', function () { fn(opc && opc.numero ? Math.round(Number(inp.value)) : leerPesos(inp.value)); pintarLineas(); });
        lab.appendChild(inp);
        campos.appendChild(lab);
        return inp;
      }
      campo('Cantidad', l.cantidad, function (v) { if (v >= 1 && v <= 999) l.cantidad = v; }, { numero: true, fijo: l.tipo === 'reto' ? 'El precio del reto es para 1 unidad' : null });
      if (l.tipo !== 'regalo') {
        campo('Pagó c/u', l.precio_venta, function (v) {
          if (v === null || v < 0) return;
          l.precio_venta = v;
          const p = st.productos.find(function (x) { return x.id === l.producto_id; });
          l.tipo = v === l.precio_web ? 'normal' : (p && gnOferta(p) && v === p.precio_oferta) ? 'oferta' : 'especial';
        }, { fijo: l.tipo === 'reto' ? 'Lo pone el sistema según los amigos que ayudaron' : null });
      }
      const ci = campo(l.tipo === 'regalo' ? 'Te costó' : 'Mayorista', l.costo, function (v) { l.costo = v; });
      if (l.costo === null) { ci.classList.add('gn-falta-costo'); ci.placeholder = 'Escríbelo'; }
      c.appendChild(campos);
      c.appendChild(el('p', 'gn-l-txt', l.costo === null ? 'Falta tu precio mayorista de este producto: escríbelo arriba (también queda guardado para las próximas ventas).' : explicarLinea(l, st.gn.reto && l.tipo === 'reto' ? st.gn.reto.canje : null, false)));
      const q = el('button', 'ad-btn peligro gn-quitar', 'Quitar');
      q.type = 'button';
      q.addEventListener('click', function () {
        if (l.tipo === 'reto') { st.gn.reto = null; $('gn-codigo').disabled = false; $('gn-codigo').value = ''; }
        st.gn.lineas.splice(i, 1);
        pintarLineas();
      });
      c.appendChild(q);
      cont.appendChild(c);
    });
    pintarTotal();
  }
  function pintarTotal() {
    const out = $('gn-total');
    out.textContent = '';
    if (!st.gn.lineas.length) return;
    const v = { venta_lineas: st.gn.lineas.map(function (l) { return Object.assign({}, l, { costo: l.costo || 0, precio_venta: l.tipo === 'regalo' ? 0 : l.precio_venta }); }), otros_costos: leerPesos($('gn-otros').value) || 0 };
    const x = cuentasVenta(v);
    const lista = el('dl', 'gn-cuentas');
    function fila(t, val, cls) { lista.appendChild(el('dt', cls || '', t)); lista.appendChild(el('dd', cls || '', val)); }
    fila('El cliente paga', peso.format(x.cobrado));
    fila('Te cuesta la mercancía', '−⁠' + peso.format(x.costo));
    if (x.regalos) fila('Regalo (tu costo)', '−⁠' + peso.format(x.regalos));
    if (x.otros) fila('Otros costos', '−⁠' + peso.format(x.otros));
    if (x.descuento) fila('Descuento que diste', peso.format(x.descuento), 'gn-gris');
    fila('Tu ganancia', peso.format(x.ganancia) + ' (' + gnPct(x.ganancia, x.cobrado) + ')', x.ganancia < 0 ? 'gn-final gn-rojo' : 'gn-final gn-verde');
    out.appendChild(lista);
    if (st.gn.lineas.some(function (l) { return l.costo === null; })) out.appendChild(el('p', 'cp-alerta', 'Falta el precio mayorista de algún producto: la ganancia todavía no es exacta.'));
  }
  $('gn-otros').addEventListener('input', pintarTotal);
  $('gn-agregar').addEventListener('click', function () {
    const p = productoEscrito($('gn-prod').value);
    const cant = Math.round(Number($('gn-cant').value));
    if (!p) { aviso('Elige el producto de la lista (escribe el código o el nombre).', true); $('gn-prod').focus(); return; }
    if (!(cant >= 1 && cant <= 999)) { aviso('La cantidad va de 1 a 999.', true); $('gn-cant').focus(); return; }
    const ya = st.gn.lineas.find(function (l) { return l.producto_id === p.id && l.tipo !== 'reto' && l.tipo !== 'regalo'; });
    if (ya) ya.cantidad = Math.min(999, ya.cantidad + cant);
    else st.gn.lineas.push(lineaDeProducto(p, cant));
    $('gn-prod').value = ''; $('gn-cant').value = '1';
    pintarLineas();
    $('gn-prod').focus();
  });
  $('gn-prod').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('gn-agregar').click(); } });
  $('gn-agregar-regalo').addEventListener('click', function () {
    const id = Number($('gn-regalo').value);
    const p = st.productos.find(function (x) { return x.id === id; });
    if (!p) { aviso('Elige el regalo de la lista.', true); return; }
    if (st.gn.lineas.some(function (l) { return l.tipo === 'regalo' && l.producto_id === id; })) { aviso('Ese regalo ya está en la venta.', true); return; }
    const l = lineaDeProducto(p, 1);
    l.tipo = 'regalo'; l.precio_venta = 0;
    st.gn.lineas.push(l);
    $('gn-regalo').value = '';
    pintarLineas();
  });
  async function usarCodigo() {
    const c = $('gn-codigo').value.trim().toUpperCase().replace(/\s+/g, '');
    if (!c) return true;
    if (!RE_CANJE_AD.test(c)) { aviso('El código se escribe así: DC-XXXXX (5 letras o números).', true); $('gn-codigo').focus(); return false; }
    if (st.gn.reto && st.gn.reto.canje === c) return true;
    const b = $('gn-usar-codigo');
    b.disabled = true;
    const r = await sb.rpc('reto_admin', { p_codigo: c });
    b.disabled = false;
    if (r.error) { falla('Revisando el código', r.error); return false; }
    const d = r.data;
    if (!d || d.error) { aviso((d && CP_ERR[d.error]) || 'No se pudo revisar el código.', true); return false; }
    if (d.canjeado_at) { aviso('Ese código ya se usó en una venta el ' + fecha(d.canjeado_at) + '. No se puede repetir.', true); return false; }
    if (d.estado === 'vencido') aviso('Ojo: ese reto ya terminó (' + fecha(d.vence) + '). Si el cliente te escribió antes, puedes respetarle el precio.', true);
    st.gn.reto = d;
    st.gn.lineas = st.gn.lineas.filter(function (l) { return l.tipo !== 'reto' && !(l.producto_id === d.producto.id && l.tipo !== 'regalo'); });
    const p = st.productos.find(function (x) { return x.id === d.producto.id; });
    st.gn.lineas.unshift({ producto_id: d.producto.id, codigo: d.producto.codigo, nombre: d.producto.nombre, tipo: 'reto', cantidad: 1, precio_web: d.precio_base,
      precio_venta: d.precio_actual, ayudas: d.ayudas, costo: p && st.gn.costos.has(p.id) ? st.gn.costos.get(p.id) : null, sinCostoGuardado: !(p && st.gn.costos.has(p.id)) });
    $('gn-codigo').value = c;
    $('gn-codigo').disabled = true;
    if (!$('gn-cliente').value && d.cliente) $('gn-cliente').value = d.cliente;
    pintarLineas();
    return true;
  }
  $('gn-usar-codigo').addEventListener('click', usarCodigo);
  $('gn-codigo').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); usarCodigo(); } });
  $('gn-cancelar').addEventListener('click', function () { nuevaVenta(); gnVista('ventas'); });
  $('gn-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    const err = $('gn-error');
    err.hidden = true;
    if ($('gn-codigo').value.trim() && !st.gn.reto) { if (!(await usarCodigo())) return; }
    const L = st.gn.lineas;
    function mal(t) { err.textContent = t; err.hidden = false; err.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    if (!L.some(function (l) { return l.tipo !== 'regalo'; })) { mal('Agrega al menos un producto vendido.'); return; }
    if (L.some(function (l) { return l.costo === null; })) { mal('Falta el precio mayorista de algún producto. Escríbelo (si no lo sabes, pon 0 y corrígelo después en «Precios mayoristas»).'); return; }
    const fechaV = $('gn-fecha').value || hoyColombia();
    if (fechaV > hoyColombia() || fechaV < gnSumar(-90)) { mal('La fecha debe ser de hoy o de los últimos 90 días.'); return; }
    const b = $('gn-guardar');
    b.disabled = true;
    const datos = { fecha: fechaV, cliente: $('gn-cliente').value.trim(), nota: $('gn-nota').value.trim(), otros_costos: leerPesos($('gn-otros').value) || 0,
      reto_canje: st.gn.reto ? st.gn.reto.canje : null,
      lineas: L.map(function (l) { return { producto_id: l.producto_id, codigo: l.codigo, nombre: l.nombre, tipo: l.tipo, cantidad: l.cantidad, precio_web: l.precio_web, precio_venta: l.tipo === 'regalo' ? 0 : l.precio_venta, costo: l.costo }; }) };
    const r = await sb.rpc('registrar_venta', { p: datos });
    b.disabled = false;
    if (r.error) { if (gnErrorBase(r.error)) gnFalta(); else falla('Guardando la venta', r.error); return; }
    const d = r.data || {};
    if (d.error) {
      mal({ ya_canjeado: 'Ese código ya se usó en otra venta: no se puede repetir.', no_existe: 'Ese código no existe.', reto_no_coincide: 'El código es de otro producto.', fecha: 'Revisa la fecha (hoy o los últimos 90 días).', datos: 'Revisa los valores: hay alguno que no es válido.', sin_productos: 'Agrega al menos un producto.', sin_permiso: 'Sin permiso o sesión vencida. Vuelve a entrar.' }[d.error] || 'No se pudo guardar la venta.');
      return;
    }
    // Los mayoristas que escribiste aqui quedan guardados para las proximas ventas
    const nuevos = L.filter(function (l) { return l.producto_id && l.sinCostoGuardado && l.costo !== null; }).map(function (l) { return { producto_id: l.producto_id, costo: l.costo }; });
    if (nuevos.length) {
      const g = await sb.from('costos').upsert(nuevos, { onConflict: 'producto_id' });
      if (!g.error) nuevos.forEach(function (n) { st.gn.costos.set(n.producto_id, n.costo); });
    }
    const x = cuentasVenta({ venta_lineas: datos.lineas, otros_costos: datos.otros_costos });
    aviso('Venta #' + d.id + ' guardada: ganaste ' + peso.format(x.ganancia) + '.' + (datos.reto_canje ? ' El código ' + datos.reto_canje + ' quedó usado.' : '') + (nuevos.length ? ' También guardé ' + cuenta(nuevos.length, 'precio mayorista', 'precios mayoristas') + '.' : ''));
    if (fechaV < gnRango()[0] || fechaV > gnRango()[1]) $('gn-periodo').value = '7';
    nuevaVenta();
    gnVista('ventas');
    await cargarVentas2();
    pintarPrecios();
    if (st.cp.cargado && !st.cp.falta) cargarCampanas();
  });

  // ---- vista 3: precios mayoristas y ganancia por producto ----
  function gananciasDe(p) {
    const costo = st.gn.costos.has(p.id) ? st.gn.costos.get(p.id) : null;
    const R = gnReto();
    const reto = !p.sin_reto && p.precio >= R.min && !gnOferta(p) ? p.precio - cpDescMax(p.precio, R.pct) : null;
    return { costo: costo, normal: costo === null ? null : p.precio - costo, oferta: gnOferta(p) ? p.precio_oferta : null, reto: reto,
      enCanasta: (st.cp.regalos || []).some(function (g) { return g.producto_id === p.id; }) };
  }
  function pintarPrecios() {
    const cont = $('gn-precios'), res = $('gn-p-resumen');
    cont.textContent = ''; res.textContent = '';
    if (st.gn.falta) return;
    const q = norm($('gn-buscar').value.trim()), f = $('gn-filtro').value, R = gnReto();
    const P = st.productos.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
    const conCosto = P.filter(function (p) { return st.gn.costos.has(p.id); }).length;
    const lista = P.filter(function (p) {
      if (q && norm(p.codigo + ' ' + p.nombre).indexOf(q) === -1) return false;
      const g = gananciasDe(p);
      if (f === 'sin') return g.costo === null;
      if (f === 'baja') return g.costo !== null && (p.precio - g.costo) / p.precio < 0.2;
      if (f === 'oferta') return g.oferta !== null;
      if (f === 'reto') return g.reto !== null;
      if (f === 'regalo') return g.enCanasta;
      return true;
    });
    res.textContent = cuenta(P.length, 'producto', 'productos') + ' · ' + conCosto + ' con precio mayorista · ' + (P.length - conCosto) + ' sin precio mayorista' +
      ' · «Bájale el precio»: ' + cpPct(R.pct) + ' % con ' + R.m + ' amigos, desde ' + peso.format(R.min) + (lista.length !== P.length ? ' · mostrando ' + lista.length : '');
    if (!lista.length) { cont.appendChild(el('p', 'ad-centro', 'Ningún producto coincide.')); $('gn-mas').hidden = true; return; }
    const ver = lista.slice(0, st.gn.pagina * 40);
    ver.forEach(function (p) { cont.appendChild(filaPrecio(p)); });
    $('gn-mas').hidden = ver.length >= lista.length;
    $('gn-mas').textContent = 'Ver más productos (' + (lista.length - ver.length) + ' más)';
  }
  function filaPrecio(p) {
    const g = gananciasDe(p);
    const f = el('div', 'gn-prod' + (g.costo === null ? ' sin' : ''));
    const info = el('div', 'gn-p-info');
    info.appendChild(el('strong', '', p.nombre));
    const meta = [p.codigo, 'Precio web ' + peso.format(p.precio)];
    if (!p.activo) meta.push('oculto'); else if (!p.disponible) meta.push('agotado');
    info.appendChild(el('span', 'ad-meta', meta.join(' · ')));
    f.appendChild(info);
    const lab = el('label', 'gn-p-costo', 'Mayorista');
    const inp = el('input');
    inp.type = 'text'; inp.inputMode = 'numeric'; inp.autocomplete = 'off'; inp.placeholder = 'Escríbelo';
    inp.setAttribute('aria-label', 'Precio mayorista de ' + p.nombre);
    ponerPesos(inp, g.costo);
    const estado = el('span', 'gn-p-estado');
    estado.setAttribute('aria-live', 'polite');
    async function guardar() {
      const v = leerPesos(inp.value);
      if (v === g.costo) return;
      if (v !== null && v > p.precio * 3 && !window.confirm('El mayorista (' + peso.format(v) + ') es mucho más alto que el precio web (' + peso.format(p.precio) + '). ¿Guardarlo así?')) { ponerPesos(inp, g.costo); return; }
      inp.disabled = true;
      const r = v === null ? await sb.from('costos').delete().eq('producto_id', p.id) : await sb.from('costos').upsert({ producto_id: p.id, costo: v }, { onConflict: 'producto_id' });
      inp.disabled = false;
      if (r.error) { falla('Guardando el precio mayorista', r.error); ponerPesos(inp, g.costo); return; }
      if (v === null) st.gn.costos.delete(p.id); else st.gn.costos.set(p.id, v);
      const nueva = filaPrecio(p);
      f.replaceWith(nueva);
      const ni = nueva.querySelector('input'); const ne = nueva.querySelector('.gn-p-estado');
      ne.textContent = v === null ? 'Borrado' : '✓ Guardado';
      if (ni && (document.activeElement === document.body || !document.activeElement)) ni.focus();
    }
    inp.addEventListener('change', guardar);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
    lab.appendChild(inp);
    lab.appendChild(estado);
    f.appendChild(lab);
    const cols = el('div', 'gn-p-cols');
    function col(t, precio, cls, extra) {
      const c = el('div', 'gn-p-col' + (cls ? ' ' + cls : ''));
      c.appendChild(el('span', 'gn-p-col-tit', t));
      if (precio === null) { c.appendChild(el('span', 'gn-p-col-v', extra || '—')); cols.appendChild(c); return; }
      c.appendChild(el('span', 'gn-p-col-precio', peso.format(precio)));
      if (g.costo !== null) {
        const gan = precio - g.costo;
        c.appendChild(el('strong', 'gn-p-col-v ' + (gan < 0 ? 'gn-rojo' : gan / precio < 0.2 ? 'gn-amarillo' : 'gn-verde'), 'ganas ' + peso.format(gan) + ' (' + gnPct(gan, precio) + ')'));
      } else c.appendChild(el('span', 'gn-p-col-v ad-meta', 'falta el mayorista'));
      cols.appendChild(c);
    }
    const R = gnReto();
    col('Precio normal', p.precio);
    col('En oferta', g.oferta, '', 'no está en oferta');
    col('Bájale el precio (' + cpPct(R.pct) + ' %, ' + R.m + ' amigos)', g.reto, '', p.sin_reto ? 'no participa' : gnOferta(p) ? 'no aplica (está en oferta)' : 'no aplica (menos de ' + peso.format(R.min) + ')');
    if (g.enCanasta) col('Como regalo', null, 'gn-regalo', g.costo !== null ? 'te cuesta ' + peso.format(g.costo) + ' cada uno' : 'en la canasta de regalos');
    f.appendChild(cols);
    return f;
  }
  let tBuscarGn;
  $('gn-buscar').addEventListener('input', function () { clearTimeout(tBuscarGn); tBuscarGn = setTimeout(function () { st.gn.pagina = 1; pintarPrecios(); }, 200); });
  $('gn-filtro').addEventListener('change', function () { st.gn.pagina = 1; pintarPrecios(); });
  $('gn-mas').addEventListener('click', function () { st.gn.pagina++; pintarPrecios(); });

  // Pegar desde Excel: dos columnas (codigo, mayorista)
  let gnPegados = [];
  $('gn-pegar-abrir').addEventListener('click', function () { $('gn-pegar').hidden = false; $('gn-pegar-txt').focus(); });
  $('gn-pegar-cerrar').addEventListener('click', function () { $('gn-pegar').hidden = true; $('gn-pegar-txt').value = ''; $('gn-pegar-vista').textContent = ''; gnPegados = []; $('gn-pegar-guardar').disabled = true; });
  $('gn-pegar-txt').addEventListener('input', function () {
    const porCod = new Map(st.productos.map(function (p) { return [String(p.codigo).toUpperCase(), p]; }));
    const malos = [], cambios = [];
    this.value.split(/\r?\n/).forEach(function (fila) {
      const c = fila.split(/\t|;/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (c.length < 2) return;
      const p = porCod.get(c[0].toUpperCase());
      const v = leerPesos(c[1].replace(/[,.]\d{1,2}$/, ''));   // "30.000,00" -> 30000
      if (!p || v === null) { if (!/c[oó]digo|mayorista|costo/i.test(fila)) malos.push(c[0]); return; }
      cambios.push({ producto_id: p.id, costo: v, p: p });
    });
    gnPegados = cambios;
    const out = $('gn-pegar-vista');
    out.textContent = '';
    if (!cambios.length && !malos.length) return;
    const nuevos = cambios.filter(function (x) { return !st.gn.costos.has(x.producto_id); }).length;
    const cambian = cambios.filter(function (x) { return st.gn.costos.has(x.producto_id) && st.gn.costos.get(x.producto_id) !== x.costo; }).length;
    out.appendChild(el('p', 'cp-ok', 'Listos para guardar: ' + cambios.length + ' (' + nuevos + ' nuevos, ' + cambian + ' que cambian, ' + (cambios.length - nuevos - cambian) + ' iguales).'));
    if (malos.length) out.appendChild(el('p', 'cp-alerta', 'No encontré ' + cuenta(malos.length, 'código', 'códigos') + ' en la tienda: ' + malos.slice(0, 8).join(', ') + (malos.length > 8 ? '…' : '') + '. Esos no se guardan.'));
    $('gn-pegar-guardar').disabled = !cambios.length;
  });
  $('gn-pegar-guardar').addEventListener('click', async function () {
    if (!gnPegados.length) return;
    const b = this;
    b.disabled = true;
    const filas = gnPegados.map(function (x) { return { producto_id: x.producto_id, costo: x.costo }; });
    for (let i = 0; i < filas.length; i += 200) {
      const r = await sb.from('costos').upsert(filas.slice(i, i + 200), { onConflict: 'producto_id' });
      if (r.error) { falla('Guardando precios mayoristas', r.error); b.disabled = false; return; }
    }
    filas.forEach(function (x) { st.gn.costos.set(x.producto_id, x.costo); });
    aviso('Guardé ' + cuenta(filas.length, 'precio mayorista', 'precios mayoristas') + '.');
    $('gn-pegar-cerrar').click();
    pintarPrecios();
  });

  // ---- cambiar de vista ----
  function gnVista(v) {
    st.gn.vista = v;
    document.querySelectorAll('.gn-vista').forEach(function (b) { const si = b.dataset.vista === v; b.classList.toggle('activo', si); b.setAttribute('aria-pressed', si ? 'true' : 'false'); });
    ['ventas', 'registrar', 'precios'].forEach(function (x) { $('gn-v-' + x).hidden = x !== v || st.gn.falta; });
    if (v === 'registrar' && !st.gn.lineas.length && !$('gn-fecha').value) nuevaVenta();
    if (v === 'precios') pintarPrecios();
  }
  document.querySelectorAll('.gn-vista').forEach(function (b) { b.addEventListener('click', function () { gnVista(b.dataset.vista); }); });
  // Desde Campanas > Validar codigo: "Registrar la venta" abre el formulario con el codigo puesto
  async function registrarConCodigo(canje) {
    document.querySelector('.ad-tab[data-tab="ganancias"]').click();
    if (!st.gn.cargado) await cargarGanancias();
    if (st.gn.falta) return false;
    nuevaVenta();
    gnVista('registrar');
    $('gn-codigo').value = canje;
    await usarCodigo();
    $('gn-prod').focus();
    return true;
  }

  // ---------------- PENDIENTES (campana) ----------------
  // Todo lo que espera por ti en un solo lugar: citas por confirmar, PQRS por responder, fotos de "Vende con nosotros",
  // preguntas del chat, resenas y opiniones por aprobar, lo que el asistente no supo, productos sin huella de foto.
  // Solo lo ve el administrador (sale de los mismos datos del panel, protegidos por RLS + 2FA). El cliente no ve nada.
  // - Al entrar al panel, si hay algo esperando, se abre sola (una vez por sesion del navegador).
  // - Cada 2 minutos (con el panel a la vista) revisa si llego algo nuevo: avisa, suena la campana y el titulo muestra (N).
  // - "Nuevo" = llego despues de la ultima vez que cerraste los pendientes (se guarda en este navegador).
  var K_PEND_VISTO = 'dc-admin-pend-visto';
  var K_PEND_SESION = 'dc-admin-pend-mostrado';
  var pendListo = false, pendEventos = false, pendClaves = null, pendTimer = null, pendReloj = null, pendItems = [];
  var TITULO_PANEL = document.title;

  function leerNum(k, almacen) { try { return Number((almacen || localStorage).getItem(k)) || 0; } catch (e) { return 0; } }
  function guardarNum(k, v, almacen) { try { (almacen || localStorage).setItem(k, String(v)); } catch (e) { /* sin guardar */ } }
  function diaCol(desplazar) {   // 'YYYY-MM-DD' en Colombia (hoy, o +1 = manana)
    return new Date(Date.now() - 5 * 3600e3 + (desplazar || 0) * 864e5).toISOString().slice(0, 10);
  }
  function cuandoCita(c) {
    const f = FRANJAS_CI[c.franja] ? FRANJAS_CI[c.franja][0].toLowerCase() : c.franja;
    if (c.fecha === diaCol()) return 'hoy en la ' + f;
    if (c.fecha === diaCol(1)) return 'mañana en la ' + f;
    if (c.fecha < diaCol()) return 'era el ' + fmtDiaCi.format(new Date(c.fecha + 'T00:00:00Z')) + ' (ya pasó)';
    return fmtDiaCi.format(new Date(c.fecha + 'T00:00:00Z')) + ', ' + f;
  }
  function estrellas(n) { n = Math.max(0, Math.min(5, Number(n) || 0)); return '★'.repeat(n) + '☆'.repeat(5 - n); }
  function corto(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }

  // Arma la lista. accion: cuenta en la campana; info: solo recordatorio (no suma)
  function juntarPendientes() {
    const visto = leerNum(K_PEND_VISTO);
    const esNuevo = function (iso) { return !!iso && Date.parse(iso) > visto; };
    const out = [];
    if (Array.isArray(st.citas)) {
      const orden = function (c) { return c.fecha + (FRANJAS_CI[c.franja] ? FRANJAS_CI[c.franja][2] : 9); };
      const pc = st.citas.filter(function (c) { return c.estado === 'pendiente'; }).sort(function (a, b) { return orden(a) < orden(b) ? -1 : 1; });
      if (pc.length) out.push({
        clave: 'citas', icono: 'fa-calendar-check', n: pc.length, urgente: pc.some(function (c) { return c.fecha <= diaCol(1); }),
        titulo: pc.length === 1 ? '1 cita por confirmar' : pc.length + ' citas por confirmar',
        lineas: pc.map(function (c) {
          const eq = c.modelo ? (norm(c.modelo).indexOf(norm(c.equipo)) === 0 ? c.modelo : c.equipo + ' ' + c.modelo) : c.equipo;
          return c.nombre + ' · ' + cuandoCita(c) + ' · ' + c.servicio + ' (' + eq + ')';
        }), nuevoTxt: 'Nueva cita: ',
        ids: pc.map(function (c) { return 'ci' + c.id; }), nuevas: pc.filter(function (c) { return esNuevo(c.created_at); }).length,
        ir: { tab: 'citas' }, boton: 'Ver citas'
      });
      const hoy = st.citas.filter(function (c) { return c.estado === 'confirmada' && c.fecha === diaCol(); })
        .sort(function (a, b) { return orden(a) < orden(b) ? -1 : 1; });
      if (hoy.length) out.push({
        clave: 'citas-hoy', icono: 'fa-clock', n: hoy.length, info: true,
        titulo: hoy.length === 1 ? 'Hoy tienes 1 cita confirmada' : 'Hoy tienes ' + hoy.length + ' citas confirmadas',
        lineas: hoy.map(function (c) { return c.nombre + ' · ' + (FRANJAS_CI[c.franja] ? FRANJAS_CI[c.franja][1] : c.franja) + ' · ' + c.servicio; }),
        ids: [], nuevas: 0, ir: { tab: 'citas' }, boton: 'Ver citas'
      });
    }
    if (Array.isArray(st.ventas)) {
      const sv = st.ventas.filter(function (s) { return s.estado === 'nueva'; });
      if (sv.length) out.push({
        clave: 'ventas', icono: 'fa-handshake', n: sv.length,
        titulo: sv.length === 1 ? '1 cliente quiere vender un equipo' : sv.length + ' clientes quieren vender un equipo',
        lineas: sv.map(function (s) {
          const n = (s.fotos || []).length;
          return s.nombre + ' te envió ' + n + (n === 1 ? ' foto' : ' fotos') + ': ' + [s.marca, s.modelo].filter(Boolean).join(' ') + ' · pide ' + peso.format(s.precio);
        }),
        ids: sv.map(function (s) { return 'sv' + s.id; }), nuevas: sv.filter(function (s) { return esNuevo(s.created_at); }).length,
        ir: { tab: 'ventas' }, boton: 'Revisar fotos', nuevoTxt: 'Nueva solicitud de venta: '
      });
    }
    if (Array.isArray(st.pqrs)) {
      const pr = st.pqrs.filter(function (f) { return esPq(f) && f.estado !== 'respondida'; })
        .sort(function (a, b) { return (conPlazoPq(a) ? faltanPq(a) : 999) - (conPlazoPq(b) ? faltanPq(b) : 999); });
      if (pr.length) out.push({
        clave: 'pqrs', icono: 'fa-inbox', n: pr.length, urgente: pr.some(function (f) { return conPlazoPq(f) && faltanPq(f) <= 2; }),
        titulo: pr.length === 1 ? '1 PQRS por responder' : pr.length + ' PQRS por responder',
        lineas: pr.map(function (f) {
          return tipoPq(f) + ' de ' + (f.nombre || 'un cliente') + (conPlazoPq(f) ? ' · ' + textoPlazoPq(faltanPq(f)).toLowerCase() : '') + ' · «' + corto(textoPq(f), 70) + '»';
        }),
        ids: pr.map(function (f) { return 'pq' + f.id; }), nuevas: pr.filter(function (f) { return esNuevo(f.created_at); }).length,
        ir: { tab: 'pqrs' }, boton: 'Ver PQRS', nuevoTxt: 'Nueva PQRS: '
      });
    }
    if (Array.isArray(st.consultas)) {
      const pq = st.consultas.filter(function (c) { return c.estado === 'pendiente'; });
      if (pq.length) out.push({
        clave: 'preguntas', icono: 'fa-comment-dots', n: pq.length, urgente: true,
        titulo: pq.length === 1 ? '1 cliente espera tu respuesta en el chat' : pq.length + ' clientes esperan tu respuesta en el chat',
        lineas: pq.map(function (c) { return (c.nombre || 'Un cliente') + ': «' + corto(c.pregunta, 90) + '»'; }),
        ids: pq.map(function (c) { return 'as' + c.id; }), nuevas: pq.filter(function (c) { return esNuevo(c.created_at); }).length,
        ir: { tab: 'asistente', vista: 'pendientes' }, boton: 'Responder', nuevoTxt: 'Nueva pregunta en el chat: '
      });
    }
    if (Array.isArray(st.resenas)) {
      const rs = st.resenas.filter(function (r) { return !r.aprobada; });
      if (rs.length) out.push({
        clave: 'resenas', icono: 'fa-star', n: rs.length,
        titulo: rs.length === 1 ? '1 reseña del taller por aprobar' : rs.length + ' reseñas del taller por aprobar',
        lineas: rs.map(function (r) { return (r.nombre || 'Anónimo') + ' · ' + estrellas(r.estrellas) + (r.comentario ? ' · «' + corto(r.comentario, 70) + '»' : ''); }),
        ids: rs.map(function (r) { return 'rs' + r.id; }), nuevas: rs.filter(function (r) { return esNuevo(r.created_at); }).length,
        ir: { tab: 'resenas' }, boton: 'Ver reseñas', nuevoTxt: 'Nueva reseña: '
      });
    }
    if (Array.isArray(st.opiniones)) {
      const op = st.opiniones.filter(function (o) { return !o.aprobada; });
      if (op.length) out.push({
        clave: 'opiniones', icono: 'fa-comments', n: op.length,
        titulo: op.length === 1 ? '1 opinión de producto por aprobar' : op.length + ' opiniones de productos por aprobar',
        lineas: op.map(function (o) {
          const p = st.productos.find(function (x) { return x.id === o.producto_id; });
          return (o.nombre || 'Cliente') + ' · ' + estrellas(o.estrellas) + (p ? ' · ' + corto(p.nombre, 50) : '');
        }),
        ids: op.map(function (o) { return 'op' + o.id; }), nuevas: op.filter(function (o) { return esNuevo(o.creada); }).length,
        ir: { tab: 'opiniones' }, boton: 'Ver opiniones', nuevoTxt: 'Nueva opinión: '
      });
    }
    if (Array.isArray(st.noSupo) && st.noSupo.length) {
      const ns = st.noSupo;
      out.push({
        clave: 'nosupo', icono: 'fa-graduation-cap', n: ns.length,
        titulo: ns.length === 1 ? 'El asistente no supo 1 pregunta' : 'El asistente no supo ' + ns.length + ' preguntas',
        lineas: ns.slice(0, 3).map(function (x) { return '«' + corto(x.texto, 80) + '»' + (x.veces > 1 ? ' (' + x.veces + ' veces)' : ''); }),
        ids: [], nuevas: ns.filter(function (x) { return esNuevo(x.primera); }).length, info: true,
        ir: { tab: 'asistente', vista: 'aprender' }, boton: 'Enseñarle'
      });
    }
    if (hayColumnaHuella() && Array.isArray(st.productos)) {
      const faltan = st.productos.filter(huellaPendiente).length;
      if (faltan && !huellas.corriendo) out.push({
        clave: 'huellas', icono: 'fa-camera', n: faltan, info: true,
        titulo: faltan === 1 ? '1 producto aún no se puede buscar con foto' : faltan + ' productos aún no se pueden buscar con foto',
        lineas: ['Toca «Calcular las que faltan» (tarda unos segundos por producto).'],
        ids: [], nuevas: 0, ir: { tab: 'productos', foco: 'p-foto-calc' }, boton: 'Calcular'
      });
    }
    if (Array.isArray(st.productos)) {
      const ahora = Date.now();
      const vencen = st.productos.filter(function (p) {
        const h = p.precio_oferta && p.oferta_hasta ? Date.parse(p.oferta_hasta) : 0;
        return h > ahora && h - ahora <= 864e5;
      });
      if (vencen.length) out.push({
        clave: 'ofertas', icono: 'fa-hourglass-half', n: vencen.length, info: true,
        titulo: vencen.length === 1 ? '1 oferta termina en menos de 24 horas' : vencen.length + ' ofertas terminan en menos de 24 horas',
        lineas: vencen.map(function (p) { return corto(p.nombre, 60) + ' · ' + peso.format(p.precio_oferta); }),
        ids: [], nuevas: 0, ir: { tab: 'productos' }, boton: 'Ver productos'
      });
    }
    // primero lo urgente (citas de hoy/manana, clientes esperando), luego lo que pide accion, al final los recordatorios
    const peso2 = function (x) { return x.urgente ? 0 : x.info ? 2 : 1; };
    return out.map(function (x, i) { x.i = i; return x; }).sort(function (a, b) { return peso2(a) - peso2(b) || a.i - b.i; });
  }

  function refrescarPendientes() {
    if (!pendListo) return;
    clearTimeout(pendTimer);
    pendTimer = setTimeout(pintarPendientes, 60);
  }
  function pintarPendientes() {
    pendItems = juntarPendientes();
    const acciones = pendItems.filter(function (x) { return !x.info; });
    const total = acciones.reduce(function (s, x) { return s + x.n; }, 0);
    const nuevas = pendItems.reduce(function (s, x) { return s + x.nuevas; }, 0);
    const n = $('ad-campana-n');
    n.textContent = total > 99 ? '99+' : String(total);
    n.hidden = total === 0;
    const c = $('ad-campana');
    c.hidden = false;
    c.classList.toggle('con', total > 0);
    c.setAttribute('aria-label', total ? 'Pendientes: ' + total + (nuevas ? ', ' + nuevas + ' nuevos' : '') : 'Pendientes: nada por ahora');
    c.title = c.getAttribute('aria-label');
    document.title = (total ? '(' + total + ') ' : '') + TITULO_PANEL;
    // lo nuevo desde la ultima revision (cada 2 minutos): aviso y la campana se mueve
    const claves = {};
    acciones.forEach(function (x) { x.ids.forEach(function (k, i) { claves[k] = (x.nuevoTxt || 'Nuevo: ') + (x.lineas[i] || x.titulo); }); });
    if (pendClaves) {
      const llegaron = Object.keys(claves).filter(function (k) { return !pendClaves[k]; });
      if (llegaron.length) {
        aviso(llegaron.length === 1 ? claves[llegaron[0]] : 'Llegaron ' + llegaron.length + ' pendientes nuevos. Toca la campana para verlos.');
        c.classList.remove('suena');
        void c.offsetWidth;
        c.classList.add('suena');
      }
    }
    pendClaves = claves;
    if (!$('ad-pendientes').hidden) pintarListaPendientes();
  }
  function pintarListaPendientes() {
    const cont = $('ad-pend-lista');
    cont.textContent = '';
    const acciones = pendItems.filter(function (x) { return !x.info; });
    const total = acciones.reduce(function (s, x) { return s + x.n; }, 0);
    $('ad-pend-resumen').textContent = total
      ? 'Tienes ' + total + (total === 1 ? ' cosa esperando por ti.' : ' cosas esperando por ti.')
      : 'Todo al día: no hay nada esperando por ti.' + (pendItems.length ? ' Abajo, solo recordatorios.' : '');
    pendItems.forEach(function (x) {
      const card = el('article', 'ad-pend-item' + (x.urgente ? ' urgente' : '') + (x.info ? ' info' : ''));
      const ico = el('span', 'ad-pend-ico');
      const i = el('i', 'fas ' + x.icono);
      i.setAttribute('aria-hidden', 'true');
      ico.appendChild(i);
      card.appendChild(ico);
      const cuerpo = el('div', 'ad-pend-cuerpo');
      const tit = el('h3', 'ad-pend-tit', x.titulo);
      if (x.nuevas) tit.appendChild(el('span', 'ad-pend-nuevo', x.nuevas === 1 ? 'Nuevo' : x.nuevas + ' nuevos'));
      cuerpo.appendChild(tit);
      const ul = el('ul', 'ad-pend-lineas');
      x.lineas.slice(0, 3).forEach(function (t) { ul.appendChild(el('li', '', t)); });
      if (x.lineas.length > 3) ul.appendChild(el('li', 'ad-pend-mas', 'y ' + (x.lineas.length - 3) + ' más'));
      cuerpo.appendChild(ul);
      card.appendChild(cuerpo);
      const b = el('button', 'ad-btn' + (x.info ? ' sec' : ''), x.boton + ' ›');
      b.type = 'button';
      b.addEventListener('click', function () { irAPendiente(x.ir); });
      card.appendChild(b);
      cont.appendChild(card);
    });
  }
  function abrirPendientes() {
    pintarPendientes();
    pintarListaPendientes();
    $('ad-pendientes').hidden = false;
    $('ad-campana').setAttribute('aria-expanded', 'true');
    $('ad-pend-cerrar').focus({ preventScroll: true });
  }
  function cerrarPendientes(devolverFoco) {
    if ($('ad-pendientes').hidden) return;
    $('ad-pendientes').hidden = true;
    $('ad-campana').setAttribute('aria-expanded', 'false');
    guardarNum(K_PEND_VISTO, Date.now());   // lo que viste deja de ser "Nuevo"
    refrescarPendientes();
    if (devolverFoco) $('ad-campana').focus({ preventScroll: true });
  }
  function irAPendiente(ir) {
    cerrarPendientes(false);
    const b = document.querySelector('.ad-tab[data-tab="' + ir.tab + '"]');
    if (b) b.click();
    if (ir.vista && $('as-vista')) {
      $('as-vista').value = ir.vista;
      $('as-vista').dispatchEvent(new Event('change'));
    }
    const destino = ir.foco ? $(ir.foco) : $('t-' + ir.tab);
    if (destino) {
      destino.scrollIntoView({ behavior: 'smooth', block: ir.foco ? 'center' : 'start' });
      if (ir.foco && !destino.hidden) destino.focus({ preventScroll: true });
    }
  }
  // Revisa si llego algo (sin repintar la pestana en la que estas trabajando, para no borrarte lo que escribes)
  async function revisarPendientes() {
    if (!pendListo || document.visibilityState !== 'visible') return;
    const trabajos = [];
    if ($('t-citas').hidden) trabajos.push(cargarCitas());
    if ($('t-pqrs').hidden) trabajos.push(cargarPqrs());
    if ($('t-ventas').hidden) trabajos.push(cargarVentas());
    if ($('t-opiniones').hidden) trabajos.push(cargarOpiniones());
    if ($('t-resenas').hidden) trabajos.push(sb.from('resenas').select('*').order('created_at', { ascending: false }).then(function (r) {
      if (!r.error && Array.isArray(r.data)) { st.resenas = r.data; pintarResenas(); }
    }));
    try { await Promise.allSettled(trabajos); } catch (e) { /* la proxima vuelta lo intenta de nuevo */ }
    refrescarPendientes();
  }
  function apagarPendientes() {
    pendListo = false;
    clearInterval(pendReloj);
    clearTimeout(pendTimer);
    try { sessionStorage.removeItem(K_PEND_SESION); } catch (e) { /* sin guardar */ }
    $('ad-campana').hidden = true;
    $('ad-pendientes').hidden = true;
    document.title = TITULO_PANEL;
  }
  function iniciarPendientes() {
    if (pendListo) return;
    pendListo = true;
    pendClaves = null;
    pintarPendientes();
    if (!pendEventos) {
      pendEventos = true;
      $('ad-campana').addEventListener('click', function () { if ($('ad-pendientes').hidden) abrirPendientes(); else cerrarPendientes(true); });
      $('ad-pend-cerrar').addEventListener('click', function () { cerrarPendientes(true); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('ad-pendientes').hidden) cerrarPendientes(true); });
      document.addEventListener('pointerdown', function (e) {
        if (!$('ad-pendientes').hidden && !e.target.closest('#ad-pendientes, #ad-campana')) cerrarPendientes(false);
      });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') revisarPendientes(); });
    }
    clearInterval(pendReloj);
    pendReloj = setInterval(revisarPendientes, 120000);
    // Al entrar: si hay algo esperando, se abre sola (una vez por sesion); si no, un aviso corto
    const total = pendItems.filter(function (x) { return !x.info; }).reduce(function (s, x) { return s + x.n; }, 0);
    if (!leerNum(K_PEND_SESION, sessionStorage)) {
      guardarNum(K_PEND_SESION, 1, sessionStorage);
      if (total) abrirPendientes();
      else aviso('Todo al día: no tienes pendientes.');
    }
  }

  // ---------------- pestanas ----------------
  $('ad-tabs').addEventListener('click', function (e) {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    document.querySelectorAll('.ad-tab').forEach(function (x) { x.classList.toggle('activo', x === b); if (x === b) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    // En celular y tablet las pestanas van en una sola tira que se desliza: dejar a la vista la elegida
    try { b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); } catch (e2) { /* navegador viejo */ }
    ['productos', 'categorias', 'resenas', 'opiniones', 'ventas', 'citas', 'pqrs', 'asistente', 'condiciones', 'fotos', 'videos', 'campanas', 'ganancias'].forEach(function (t) { $('t-' + t).hidden = t !== b.dataset.tab; });
    if (b.dataset.tab === 'ventas') pintarVentas();
    if (b.dataset.tab === 'citas') pintarCitas();
    if (b.dataset.tab === 'pqrs') pintarPqrs();
    if (b.dataset.tab === 'condiciones') { if (Array.isArray(st.cd)) pintarCondiciones(); else cargarCondiciones(); }
    if (b.dataset.tab === 'fotos') { if (Array.isArray(st.fs) || st.fs === 'falta') pintarFotosSitio(); else cargarFotosSitio(); }
    if (b.dataset.tab === 'asistente') pintarAsistente();
    if (b.dataset.tab === 'videos') cargarVideos();
    if (b.dataset.tab === 'ganancias') { if (!st.gn.cargado) cargarGanancias(); else { cargarVentas2(); llenarRegalos(); } }
    if (b.dataset.tab === 'campanas') { if (!st.cp.cargado) cargarCampanas(); else { pintarCampanas(); cargarResumenCampanas(); } }
  });

  // ---------------- arranque ----------------
  (async function () {
    try {
      const s = await sb.auth.getSession();
      if (s.data && s.data.session) { await decidir(); return; }
    } catch (e) { console.error(e); }
    vista('v-login');
    montarCaptcha();
  })();
})();
