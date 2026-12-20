// =============================================
// DAVIERCELL - modo oscuro / claro
// Se carga en el <head> para evitar parpadeos.
// =============================================
(function () {
  'use strict';
  var CLAVE = 'dc-tema';
  var raiz = document.documentElement;

  function leer() { try { return localStorage.getItem(CLAVE); } catch (e) { return null; } }
  function guardar(v) { try { localStorage.setItem(CLAVE, v); } catch (e) { /* sin almacenamiento */ } }

  function aplicar(t) {
    raiz.setAttribute('data-tema', t);
    var b = document.getElementById('btn-tema');
    if (!b) return;
    var claro = t === 'claro';
    b.setAttribute('aria-pressed', claro ? 'true' : 'false');
    b.setAttribute('aria-label', claro ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro');
    b.title = claro ? 'Modo oscuro' : 'Modo claro';
    var i = b.querySelector('i');
    if (i) i.className = claro ? 'fas fa-moon' : 'fas fa-sun';
  }

  aplicar(leer() === 'oscuro' ? 'oscuro' : 'claro');  // diseno premium: claro por defecto

  // Seccion de la direccion (ej. daviercell.com/tienda). Se marca desde ya, antes de que llegue
  // el resto de la pagina, para que un telefono lento no pinte primero el Inicio y luego salte.
  // app.js quita la marca cuando toma el control de las secciones.
  var SECCIONES = ['servicios', 'tienda', 'tecnico', 'condiciones', 'pqrs', 'vender', 'privacidad', 'app'];
  var appInstalada = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  // iPhone guarda en la pantalla la direccion donde estaba el cliente al instalar (casi siempre /app). Al abrir
  // la app desde el icono, que arranque en la Tienda para comprar (solo al abrirla, no si luego vuelve a /app).
  try {
    if (appInstalada && /^\/app\/?$/.test(location.pathname) && !sessionStorage.getItem('dc-app-inicio')) {
      history.replaceState(null, '', '/tienda' + location.search);
    }
    if (appInstalada) sessionStorage.setItem('dc-app-inicio', '1');
  } catch (e) { /* sin almacenamiento: se queda donde abrio */ }
  var ruta = location.pathname.replace(/\/+$/, '').slice(1);
  if (SECCIONES.indexOf(ruta) !== -1) raiz.setAttribute('data-ruta', ruta);

  // App instalada (abierta desde el icono): sin enlaces para instalarla y sin avisos del navegador
  if (appInstalada) raiz.classList.add('dc-app');

  // Icono de la app en iPhone: Apple lo guarda al agregarla a inicio y NUNCA lo cambia. Si esta app se instalo
  // antes del icono actual, pwa.js pregunta UNA vez si ya lo tiene y, si no, explica como ponerlo.
  // Se mira aqui (antes que cualquier otro archivo guarde algo): una app recien instalada llega sin datos.
  // Si algun dia cambia el icono: subir ICONO aqui y el ?v= del icono en index.htm y manifest.webmanifest.
  var ICONO = '2';
  var esIos = /iPhone|iPad|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (appInstalada && esIos) {
    try {
      var tiene = localStorage.getItem('dc-icono');
      var luego = Number(localStorage.getItem('dc-icono-luego') || 0);
      var usada = false;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || '';
        if (k.indexOf('dc-icono') !== 0 && (k.indexOf('dc-') === 0 || k.indexOf('sb-') === 0)) { usada = true; break; }
      }
      if (tiene === ICONO) { /* ya tiene el actual */ }
      else if (tiene === null && !usada) localStorage.setItem('dc-icono', ICONO);   // recien instalada: trae el icono nuevo
      else if (Date.now() - luego > 7 * 864e5) raiz.setAttribute('data-icono', ICONO);   // pwa.js muestra la tarjeta
    } catch (e) { /* sin almacenamiento: no se pregunta */ }
  }

  // Vista app en el celular (barra de abajo, accesos, categorias arriba): app-movil.js + app-movil.css.
  // Sale en la app instalada. Para revisarla sin instalar: daviercell.com/tienda?vista=app (se quita con ?vista=web).
  try {
    var pideVista = /[?&]vista=(app|web)\b/.exec(location.search);
    if (pideVista) sessionStorage.setItem('dc-vista-app', pideVista[1] === 'app' ? '1' : '0');
    if (appInstalada || sessionStorage.getItem('dc-vista-app') === '1') raiz.classList.add('dc-vista-app');
  } catch (e) { if (appInstalada) raiz.classList.add('dc-vista-app'); }

  // Modo liviano: en telefonos modestos (4 GB de RAM o menos, 4 nucleos o menos, ahorro de datos o
  // red lenta) se apagan los efectos caros (vidrio difuminado, desenfoques, pulso que no para).
  // La pagina se ve igual de ordenada, solo que sin esos adornos. ('Menos animaciones' lo maneja el CSS.)
  // Ojo: Safari en iPhone/iPad SIEMPRE dice 2 o 4 nucleos (lo recorta por privacidad), asi que ahi los
  // nucleos no sirven para medir: sin esto todo iPhone, hasta el mas nuevo, quedaba en modo liviano.
  // Y en computador (mouse) 4 nucleos sobran para estos efectos: los nucleos solo cuentan en celular.
  var nav = navigator, con = nav.connection || {};
  var ua = nav.userAgent || '';
  var esApple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  var tactil = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  var pocosNucleos = !esApple && tactil && nav.hardwareConcurrency && nav.hardwareConcurrency <= 4;
  if ((nav.deviceMemory && nav.deviceMemory <= 4) || pocosNucleos ||
      con.saveData || /2g|3g/.test(con.effectiveType || '')) raiz.classList.add('dc-liviano');

  document.addEventListener('DOMContentLoaded', function () {
    var b = document.getElementById('btn-tema');
    if (!b) return;
    aplicar(raiz.getAttribute('data-tema'));
    b.addEventListener('click', function () {
      var nuevo = raiz.getAttribute('data-tema') === 'claro' ? 'oscuro' : 'claro';
      aplicar(nuevo);
      guardar(nuevo);
    });
  });
})();
