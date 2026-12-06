// =============================================
// DAVIERCELL - app instalable (PWA)
// - Registra el motor de la app (sw.js).
// - Pagina /app: muestra a cada quien como instalarla segun su equipo:
//     Android (Chrome, Samsung, Edge): boton "Instalar app" con la ventana oficial del telefono.
//     iPhone: Apple no permite un boton; guia de 3 pasos deslizable (Atras / Siguiente) con dibujos que
//       cambian segun el navegador: Safari de iOS 26, Safari anterior, iPad/Chrome u otro.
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

  // ---- Guia de iPhone ----
  // Que dibujo y que texto mostrar en el paso 1:
  //   v26: Safari de iOS 26 en adelante (barra compacta: Compartir esta dentro de "...").
  //        Ojo: Safari 26 congela "OS 18_6" en el user agent; la version real esta en "Version/26".
  //   clasico: Safari anterior en iPhone (Compartir en la barra de abajo).
  //   arriba: iPad y Chrome en iPhone (Compartir arriba a la derecha).
  //   otro: Firefox, Edge u otro navegador de iPhone.
  function varianteIos() {
    const ipad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const otroNav = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|DuckDuckGo|GSA\//.test(ua);
    if (!otroNav) {
      if (ipad) return 'arriba';
      const v = /Version\/(\d+)/.exec(ua);
      return v && Number(v[1]) >= 26 ? 'v26' : 'clasico';
    }
    return /CriOS/.test(ua) ? 'arriba' : 'otro';
  }
  // Antes de iOS 16.4 solo Safari podia agregar paginas a la pantalla de inicio
  function soloSafari() {
    if (!/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua)) return false;
    const os = /OS (\d+)_(\d+)/.exec(ua);
    return !!os && (Number(os[1]) < 16 || (Number(os[1]) === 16 && Number(os[2]) < 4));
  }

  function iniciarGuia() {
    const guia = $('ap-guia'), lista = $('ap-diapos'), nav = $('ap-guia-nav');
    if (!guia || !lista || !nav) return; // pagina vieja guardada: los pasos se ven igual
    if (ios) guia.dataset.var = varianteIos();
    if (ios && soloSafari()) ver('ap-ios-aviso', true);
    const diapos = Array.prototype.slice.call(lista.children);
    const total = diapos.length;
    const atras = $('ap-atras'), sig = $('ap-sig'), puntos = $('ap-puntos'), txt = $('ap-paso-txt');
    let actual = 0;
    const botones = diapos.map(function (d, i) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', 'Ir al paso ' + (i + 1));
      b.addEventListener('click', function () { ir(i); });
      puntos.appendChild(b);
      d.setAttribute('aria-label', 'Paso ' + (i + 1) + ' de ' + total);
      return b;
    });
    function marcar(i, anunciar) {
      actual = i;
      botones.forEach(function (b, j) { if (j === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
      atras.disabled = i === 0;
      sig.textContent = i === total - 1 ? 'Repetir' : 'Siguiente ›';
      if (anunciar && txt) txt.textContent = 'Paso ' + (i + 1) + ' de ' + total;
    }
    function ir(i) {
      i = Math.max(0, Math.min(total - 1, i));
      lista.scrollTo({ left: i * lista.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      marcar(i, true);
    }
    atras.addEventListener('click', function () { ir(actual - 1); });
    sig.addEventListener('click', function () { ir(actual === total - 1 ? 0 : actual + 1); });
    lista.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); ir(actual + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); ir(actual - 1); }
    });
    // Deslizar con el dedo: al soltar, se actualizan los puntos y los botones
    let espera = 0;
    lista.addEventListener('scroll', function () {
      cancelAnimationFrame(espera);
      espera = requestAnimationFrame(function () {
        const w = lista.clientWidth || 1;
        const i = Math.round(lista.scrollLeft / w);
        if (i !== actual && i >= 0 && i < total) marcar(i, true);
      });
    }, { passive: true });
    // Si cambia el ancho (girar el telefono), quedarse en el mismo paso
    window.addEventListener('resize', function () { lista.scrollLeft = actual * lista.clientWidth; });
    nav.hidden = false;
    marcar(0, false);
  }

  function iniciar() {
    ['ap-boton', 'ap-pc-instalar'].forEach(function (id) { const b = $(id); if (b) b.addEventListener('click', instalar); });
    const c = $('ap-copiar'); if (c) c.addEventListener('click', copiarEnlace);
    iniciarGuia();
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
