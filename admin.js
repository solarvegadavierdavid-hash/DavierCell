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
  function norm(s) { return (s || '').toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function slug(s) { return norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60); }

  let tToast = null;
  function aviso(texto, error) {
    const t = $('ad-toast');
    t.textContent = texto;
    t.className = 'ad-toast' + (error ? ' error' : '');
    t.hidden = false;
    clearTimeout(tToast);
    tToast = setTimeout(function () { t.hidden = true; }, error ? 6000 : 2500);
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
    st.productos = []; st.categorias = []; st.resenas = []; st.ventas = null; st.opiniones = null; st.citas = null; st.consultas = null; st.saber = null; clearInterval(relojAsis); st.firmas = {};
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
    cargarVentas();   // aparte: si la tabla aun no existe, lo demas del panel sigue funcionando
    cargarVideos();   // aparte: tambien borra solos los videos vencidos al entrar al panel
    cargarHuellas();  // aparte: busqueda por foto (huellas, tope del dia y ajustes; SQL 13)
    cargarOpiniones(); // aparte: opiniones de productos de la tienda (SQL 14)
    cargarCitas();     // aparte: citas del taller (SQL 15); tambien borra las de mas de 3 meses
    cargarAsistente(); // aparte: chat de la pagina (SQL 16); tambien borra las preguntas de mas de 3 meses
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
  // "N dias" = hasta las 11:59 p. m. (hora Colombia) del dia N, contando hoy como el dia 1.
  const DURACIONES = [['', 'Sin fecha de fin'], ['1', 'Termina hoy'], ['3', '3 días'], ['7', '7 días'], ['15', '15 días'], ['30', '30 días']];
  const DURA_NUEVA = '7';   // una oferta nueva dura 7 dias, salvo que se elija otra cosa
  const FECHA_CORTA = new Intl.DateTimeFormat('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });
  function hayFinOferta() { return st.productos.length > 0 && Object.prototype.hasOwnProperty.call(st.productos[0], 'oferta_hasta'); }
  function finOferta(dias) {
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return new Date(Date.parse(hoy + 'T23:59:59-05:00') + (Number(dias) - 1) * 86400000).toISOString();
  }
  function textoFin(iso) { return 'hasta el ' + FECHA_CORTA.format(new Date(iso)); }
  function armarDuracion(sel, p, nueva) {
    sel.innerHTML = '';
    if (!nueva && p && p.precio_oferta && p.oferta_hasta) {
      const o = el('option', '', 'Vence el ' + FECHA_CORTA.format(new Date(p.oferta_hasta)));
      o.value = 'actual';
      sel.appendChild(o);
    }
    DURACIONES.forEach(function (d) { const o = el('option', '', d[1]); o.value = d[0]; sel.appendChild(o); });
    sel.value = nueva ? DURA_NUEVA : (p && p.precio_oferta && p.oferta_hasta ? 'actual' : '');
  }
  function leerDuracion(sel, p) {
    if (sel.value === 'actual') return p ? p.oferta_hasta : null;
    return sel.value ? finOferta(sel.value) : null;
  }
  function campoDuracion(p) {
    const w = el('label', 'ad-precio ad-dura');
    w.appendChild(el('span', '', 'Dura'));
    const sel = el('select');
    sel.setAttribute('aria-label', 'Duración de la oferta de ' + p.nombre);
    armarDuracion(sel, p, false);
    sel.disabled = !p.precio_oferta;
    sel.addEventListener('change', async function () {
      const fin = leerDuracion(sel, p);
      if (fin === p.oferta_hasta) return;
      sel.disabled = true;
      const r = await sb.from('productos').update({ oferta_hasta: fin }).eq('id', p.id).select().single();
      sel.disabled = false;
      if (r.error) { armarDuracion(sel, p, false); falla('Guardando duración', r.error); return; }
      Object.assign(p, r.data);
      armarDuracion(sel, p, false);
      sel.disabled = !p.precio_oferta;
      aviso(p.oferta_hasta ? 'La oferta va ' + textoFin(p.oferta_hasta) + '. Luego se quita sola.' : 'Oferta sin fecha de fin: queda hasta que la quites.');
    });
    w.appendChild(sel);
    p._dura = sel;
    return w;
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
      if (ofertaNueva) cambio.oferta_hasta = finOferta(DURA_NUEVA);
      i.disabled = true;
      const r = await sb.from('productos').update(cambio).eq('id', p.id).select().single();
      i.disabled = false;
      if (r.error) { ponerPesos(i, p[campo]); falla('Guardando precio', r.error); return; }
      Object.assign(p, r.data);
      ponerPesos(i, p[campo]);
      if (p._dura) { armarDuracion(p._dura, p, false); p._dura.disabled = !p.precio_oferta; }
      aviso(ofertaNueva && p.oferta_hasta
        ? 'Oferta guardada: ' + peso.format(v) + ', ' + textoFin(p.oferta_hasta) + ' (7 días). Cámbialo en «Dura».'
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
    if (p.precio_oferta) marcas.appendChild(el('span', 'ad-chip verde', p.oferta_hasta ? 'Oferta hasta ' + new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' }).format(new Date(p.oferta_hasta)) : 'Oferta'));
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
    $('p-resumen').textContent = P.length + ' productos · ' + n(function (p) { return p.activo; }) + ' visibles · ' +
      n(function (p) { return !p.disponible; }) + ' agotados · ' + n(function (p) { return !p.activo; }) + ' ocultos · ' +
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
      c.appendChild(img);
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

  function abrirEditor(p) {
    st.editando = p;
    st.origenSv = null;      // solicitud de venta de la que sale (ver productoDesdeSolicitud)
    st.fotos = (p ? (p.imagenes || []) : []).map(function (u) { return { url: u, nueva: false }; });
    $('ed-titulo').textContent = p ? 'Editar: ' + p.nombre : 'Nuevo producto';
    $('e-codigo').value = p ? p.codigo : siguienteCodigo();
    $('e-nombre').value = p ? p.nombre : '';
    $('e-cat').value = p && p.categoria_id ? String(p.categoria_id) : '';
    $('e-marca').value = p && p.marca ? p.marca : '';
    ponerPesos($('e-precio'), p ? p.precio : '');
    ponerPesos($('e-oferta'), p ? p.precio_oferta : '');
    $('e-dura-fila').hidden = !hayFinOferta();
    armarDuracion($('e-dura'), p, !(p && p.precio_oferta));
    $('e-stock').value = p && p.stock !== null && p.stock !== undefined ? p.stock : '';
    $('e-disp').checked = p ? !!p.disponible : true;
    $('e-activo').checked = p ? !!p.activo : true;
    $('e-dest').checked = p ? !!p.destacado : false;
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
    if (hayFinOferta()) datos.oferta_hasta = oferta === null ? null : leerDuracion($('e-dura'), st.editando);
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
      sb.from('foto_ajustes').select('activa,tope_diario').eq('id', 1).single(),
      sb.from('foto_uso').select('dia,descargas,en_pausa').gte('dia', mes)
    ]);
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
    }
    $('p-foto-uso').textContent = txt;
    if (document.activeElement !== $('p-foto-tope')) $('p-foto-tope').value = a.tope_diario;
    $('p-foto-activa').checked = !!a.activa;
  }
  function pintarHuellas() {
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
    const b = this;
    b.disabled = true;
    try {
      const r = await sb.from('foto_ajustes').update({ activa: $('p-foto-activa').checked, tope_diario: tope }).eq('id', 1).select('activa,tope_diario').single();
      if (r.error) { falla('Guardando ajustes de busqueda por foto', r.error); return; }
      huellas.ajustes = r.data;
      pintarHuellas();
      aviso(r.data.activa ? 'Listo: búsqueda por foto encendida, tope de ' + r.data.tope_diario + ' por día.' : 'Listo: búsqueda por foto apagada en la tienda.');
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
    f.appendChild(el('span', 'ad-meta', n + ' productos'));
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
  let limpiezaAsis = false;
  let relojAsis = null;
  function numeroAs(c) { return 'A-' + String(c.id).padStart(4, '0'); }
  function faltaSql16(e) { return /does not exist|could not find|PGRST205|42P01/i.test((e.code || '') + ' ' + (e.message || '')); }

  function pintarPendAsis() {
    const n = Array.isArray(st.consultas) ? st.consultas.filter(function (c) { return c.estado === 'pendiente'; }).length : 0;
    $('as-pend').textContent = String(n);
    $('as-pend').hidden = n === 0;
  }
  async function cargarAsistente() {
    const r = await Promise.all([
      sb.from('asistente_consultas').select('*').order('created_at', { ascending: false }).limit(1000),
      sb.from('asistente_conocimiento').select('*').order('orden', { ascending: true }).order('id', { ascending: true }).limit(1000)
    ]);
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
  function tarjetaSaber(k, nueva) {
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
      editar: editarPrueba
    });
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
    const pal = card.querySelector('textarea');
    const ya = pal && (', ' + norm(pal.value) + ',').indexOf(', ' + norm(pregunta) + ',') !== -1;
    if (pal && !ya) {
      const b = el('button', 'ad-btn sec as-sumar', '+ Agregar «' + pregunta.slice(0, 60) + '» a otras formas de preguntar');
      b.type = 'button';
      b.addEventListener('click', function () {
        pal.value = (pal.value.trim() ? pal.value.trim().replace(/,\s*$/, '') + ', ' : '') + pregunta;
        b.remove();
        pal.focus();
      });
      pal.parentNode.insertBefore(b, pal.nextSibling);
    }
    ultimaNotaPrueba = '';
    mostrarEnLado('Corregir esta respuesta', 'Cambia lo que quieras y toca «Guardar cambios». Si la respuesta está bien pero no entendió la pregunta, agrégala a «Otras formas de preguntar».', card);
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
    $('as-resumen').textContent = pend + ' sin responder · ' + (st.consultas.length - pend) + ' respondidas o cerradas · ' + st.saber.filter(function (k) { return k.activo !== false; }).length + ' respuestas en lo que sabe';
    if (vista === 'probar') {
      montarChatPrueba();
      ladoInicial(ultimaNotaPrueba);
      ultimaNotaPrueba = '';
      return;
    }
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

  // ---------------- pestanas ----------------
  $('ad-tabs').addEventListener('click', function (e) {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    document.querySelectorAll('.ad-tab').forEach(function (x) { x.classList.toggle('activo', x === b); });
    ['productos', 'categorias', 'resenas', 'opiniones', 'ventas', 'citas', 'asistente', 'videos'].forEach(function (t) { $('t-' + t).hidden = t !== b.dataset.tab; });
    if (b.dataset.tab === 'ventas') pintarVentas();
    if (b.dataset.tab === 'citas') pintarCitas();
    if (b.dataset.tab === 'asistente') pintarAsistente();
    if (b.dataset.tab === 'videos') cargarVideos();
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
