// =============================================
// DAVIERCELL - app instalable (PWA)
// - Registra el motor de la app (sw.js).
// - Pagina /app: muestra a cada quien como instalarla segun su equipo:
//     Android (Chrome, Samsung, Edge): boton "Instalar app" con la ventana oficial del telefono.
//     iPhone: Apple no permite un boton; se muestran 3 pasos (Compartir > Agregar a inicio).
//     Computador: el codigo QR para el celular y, si el navegador lo permite, boton para instalar.
//     Ya instalada: "Ya tienes la app".
// - Cuenta instalaciones y aperturas de la app en la analitica (evento daviercell:app).
// tema.js ya marco <html class="dc-app"> si se esta usando la app instalada.
// =============================================
(function () {
  'use strict';
  const raiz = document.documentElement;
  const enApp = raiz.classList.contains('dc-app');
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const plataforma = ios ? 'iphone' : (android ? 'android' : 'computador');
  // Navegador interno de otra app (Instagram, Facebook, TikTok, Messenger, Snapchat...): no deja
  // instalar apps. Hay que abrir la pagina en Chrome o Safari.
  const interno = /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Bytedance|Snapchat|Pinterest|Line\/|; wv\)/.test(ua);
  let pedido = null; // la invitacion a instalar que entrega el navegador (Chrome, Edge, Samsung)
  let yaInstalada = false; // Android: la app ya esta en este telefono (se abre desde el navegador)

  function avisar(accion) {
    document.dispatchEvent(new CustomEvent('daviercell:app', { detail: { accion: accion, plataforma: plataforma } }));
  }

  // ---- Motor de la app ----
  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () { /* sin motor: la pagina funciona igual */ });
    });
  }

  // ---- Invitacion del navegador ----
  window.addEventListener('beforeinstallprompt', function (e) {
    pedido = e; // no se bloquea la barrita propia de Chrome: tambien sirve para instalar
    pintar();
  });
  window.addEventListener('appinstalled', function () {
    pedido = null;
    avisar('instalada');
    pintar(true);
  });

  async function instalar() {
    if (!pedido) { pintar(); return; }
    const p = pedido;
    pedido = null; // la invitacion solo se puede usar una vez
    avisar('boton');
    try {
      p.prompt();
      const r = await p.userChoice;
      avisar(r && r.outcome === 'accepted' ? 'aceptada' : 'rechazada');
    } catch (e) { /* el navegador no la mostro */ }
    pintar();
  }

  // ---- Pagina /app ----
  const $ = function (id) { return document.getElementById(id); };
  function ver(id, si) { const n = $(id); if (n) n.hidden = !si; }

  function pintar(recienInstalada) {
    if (!$('app')) return;
    if (recienInstalada === true) yaInstalada = true;
    const lista = enApp || yaInstalada;
    const navegador = !lista && !interno; // se puede instalar desde aqui
    ver('ap-lista', lista);
    ver('ap-interno', !lista && interno);
    ver('ap-interno-chrome', !lista && interno && android);
    ver('ap-android', navegador && !ios && android && !!pedido);
    ver('ap-android-manual', navegador && android && !pedido);
    ver('ap-iphone', navegador && ios);
    ver('ap-pc', navegador && !ios && !android);
    ver('ap-pc-boton', navegador && !ios && !android && !!pedido);
    const t = $('ap-lista-txt');
    if (t) t.textContent = enApp ? 'Estás usando la app de DAVIERCELL. Ábrela cuando quieras desde el ícono de tu pantalla.'
      : recienInstalada === true ? 'Listo: la app quedó instalada. Búscala en tu pantalla con el ícono de DAVIERCELL.'
        : 'Ya tienes la app en este teléfono. Ábrela desde el ícono de DAVIERCELL en tu pantalla.';
  }

  // Copiar el enlace para pegarlo en Chrome o Safari (desde Instagram, Facebook, TikTok...)
  function copiarEnlace() {
    const b = $('ap-copiar');
    const listo = function () { if (b) { b.textContent = 'Enlace copiado: pégalo en tu navegador'; } };
    const enlace = 'https://daviercell.com/app';
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(enlace).then(listo, function () { mostrarEnlace(); });
    else mostrarEnlace();
  }
  function mostrarEnlace() { const e = $('ap-enlace'); if (e) { e.hidden = false; } }

  function iniciar() {
    ['ap-boton', 'ap-pc-instalar'].forEach(function (id) { const b = $(id); if (b) b.addEventListener('click', instalar); });
    const c = $('ap-copiar'); if (c) c.addEventListener('click', copiarEnlace);
    pintar();
    // Android: si la app ya esta instalada en este telefono, decirlo en vez de pedir instalarla otra vez
    if (!enApp && navigator.getInstalledRelatedApps) {
      navigator.getInstalledRelatedApps().then(function (apps) { if (apps && apps.length) { yaInstalada = true; pintar(); } }).catch(function () { /* sin dato */ });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();

  // Abrir la app instalada cuenta en la analitica (una vez por visita)
  if (enApp) {
    window.addEventListener('load', function () {
      try { if (sessionStorage.getItem('dc-app-abierta')) return; sessionStorage.setItem('dc-app-abierta', '1'); } catch (e) { /* sin almacenamiento */ }
      avisar('abierta');
    });
  }
})();
