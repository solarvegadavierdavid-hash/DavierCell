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
  var nav = navigator, con = nav.connection || {};
  if ((nav.deviceMemory && nav.deviceMemory <= 4) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) ||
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
