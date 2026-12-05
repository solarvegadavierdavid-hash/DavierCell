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

  aplicar(leer() === 'claro' ? 'claro' : 'oscuro');

  // Seccion de la direccion (ej. daviercell.com/tienda). Se marca desde ya, antes de que llegue
  // el resto de la pagina, para que un telefono lento no pinte primero el Inicio y luego salte.
  // app.js quita la marca cuando toma el control de las secciones.
  var SECCIONES = ['servicios', 'tienda', 'tecnico', 'condiciones', 'pqrs', 'vender', 'privacidad', 'app'];
  var ruta = location.pathname.replace(/\/+$/, '').slice(1);
  if (SECCIONES.indexOf(ruta) !== -1) raiz.setAttribute('data-ruta', ruta);

  // App instalada (abierta desde el icono): sin enlaces para instalarla y sin avisos del navegador
  if ((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true) raiz.classList.add('dc-app');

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
