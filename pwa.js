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
  // Navegador interno de otra app (Instagram, Facebook, TikTok, Messenger, Snapchat, app de Google, LinkedIn...):
  // no deja instalar apps. Hay que abrir la pagina en Chrome o Safari.
  // Ojo: la ventana de Safari que abren Gmail, Telegram o un lector QR en iPhone (SFSafariViewController) tiene el
  // MISMO user agent que Safari y tampoco trae "Agregar a inicio": no se puede detectar, por eso el paso 2 de la
  // guia explica que hacer si no aparece.
  const interno = /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Bytedance|Snapchat|Pinterest|Line\/|LinkedInApp|GSA\/|; wv\)/.test(ua);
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
  // Cualquier boton con data-copiar copia el enlace; si el telefono no deja copiar, se muestra el enlace escrito
  function copiarEnlace(e) {
    const b = e && e.currentTarget;
    const listo = function () { if (b) { b.textContent = 'Enlace copiado: pégalo en Safari'; } };
    const enlace = 'https://daviercell.com/app';
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(enlace).then(listo, function () { mostrarEnlace(b); });
    else mostrarEnlace(b);
  }
  function mostrarEnlace(b) {
    const id = b && b.getAttribute('data-copiar');
    const e = $(id || 'ap-enlace'); if (e) { e.hidden = false; }
  }

  // ---- Guia de iPhone ----
  // Que dibujo y que texto mostrar en el paso 1:
  //   v26: Safari de iOS 26 en adelante, iPhone 11 o mas nuevo (barra compacta por defecto: Compartir esta dentro de "...").
  //        Ojo: Safari 26 congela "OS 18_6" en el user agent; la version real esta en "Version/26".
  //   clasico: Safari anterior en iPhone (iOS 12 a 18: XR/XS se quedan en 18; Compartir en la barra de abajo).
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
    const guia = $('ap-guia'), ventana = $('ap-ventana'), lista = $('ap-diapos'), nav = $('ap-guia-nav');
    if (!guia || !ventana || !lista || !nav) return; // pagina vieja guardada: los pasos se ven uno debajo del otro
    if (ios) guia.dataset.var = varianteIos();
    if (ios && soloSafari()) ver('ap-ios-aviso', true);
    const diapos = Array.prototype.slice.call(lista.children);
    const total = diapos.length;
    const atras = $('ap-atras'), sig = $('ap-sig'), puntos = $('ap-puntos'), txt = $('ap-paso-txt'), num = $('ap-paso-num');
    let actual = 0;
    // Desde aqui la guia es de diapositivas (CSS .ap-js). Se mueve con transform: funciona igual en todo iPhone.
    guia.classList.add('ap-js');
    ventana.tabIndex = 0;
    ventana.setAttribute('aria-roledescription', 'carrusel');
    const botones = diapos.map(function (d, i) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', 'Ir al paso ' + (i + 1));
      b.addEventListener('click', function () { ir(i); });
      puntos.appendChild(b);
      d.setAttribute('aria-label', 'Paso ' + (i + 1) + ' de ' + total);
      return b;
    });
    function poner(px) {
      // px: arrastre del dedo en pixeles (0 = quieto en la diapositiva actual)
      lista.style.transform = px ? 'translate3d(' + (px - actual * ventana.clientWidth) + 'px,0,0)' : 'translate3d(' + (-100 * actual) + '%,0,0)';
    }
    function ir(i, anunciar) {
      actual = Math.max(0, Math.min(total - 1, i));
      lista.classList.remove('ap-arrastre');
      poner(0);
      botones.forEach(function (b, j) { if (j === actual) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
      diapos.forEach(function (d, j) { d.setAttribute('aria-hidden', j === actual ? 'false' : 'true'); });
      atras.disabled = actual === 0;
      sig.textContent = actual === total - 1 ? 'Repetir' : 'Siguiente ›';
      if (num) num.textContent = 'Paso ' + (actual + 1) + ' de ' + total;
      if (anunciar !== false && txt) txt.textContent = 'Paso ' + (actual + 1) + ' de ' + total;
    }
    atras.addEventListener('click', function () { ir(actual - 1); });
    sig.addEventListener('click', function () { ir(actual === total - 1 ? 0 : actual + 1); });
    ventana.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); ir(actual + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); ir(actual - 1); }
    });
    // Deslizar con el dedo: lo maneja la pagina. Si el dedo va mas de lado que hacia abajo, mueve la guia;
    // si va hacia abajo, la pagina sube y baja normal.
    let x0 = 0, y0 = 0, dx = 0, deLado = null;
    ventana.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { deLado = false; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; deLado = null;
    }, { passive: true });
    ventana.addEventListener('touchmove', function (e) {
      if (deLado === false || e.touches.length !== 1) return;
      const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
      if (deLado === null) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        deLado = Math.abs(mx) > Math.abs(my);
        if (!deLado) return;
      }
      if (e.cancelable) e.preventDefault();
      dx = mx;
      if ((actual === 0 && dx > 0) || (actual === total - 1 && dx < 0)) dx = dx / 3; // en los extremos se resiste
      lista.classList.add('ap-arrastre');
      poner(dx || 0.01);
    }, { passive: false });
    function soltar() {
      if (!deLado) { deLado = null; return; }
      deLado = null;
      const umbral = Math.min(60, ventana.clientWidth * 0.18);
      if (dx < -umbral) ir(actual + 1); else if (dx > umbral) ir(actual - 1); else ir(actual, false);
    }
    ventana.addEventListener('touchend', soltar);
    ventana.addEventListener('touchcancel', soltar);
    // Los botones flotantes (WhatsApp, robot, carrito) quedaban ENCIMA de "Siguiente" en el celular y el dedo
    // tocaba WhatsApp: mientras Atras / Siguiente esten en pantalla, se apartan; al seguir bajando vuelven.
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        raiz.classList.toggle('ap-guia-visible', es[es.length - 1].isIntersecting);
      }).observe(nav);
    }
    nav.hidden = false;
    ir(0, false);
  }

  function iniciar() {
    ['ap-boton', 'ap-pc-instalar'].forEach(function (id) { const b = $(id); if (b) b.addEventListener('click', instalar); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-copiar]'), function (c) { c.addEventListener('click', copiarEnlace); });
    iniciarGuia();
    pintar();
    // Android: si la app ya esta instalada en este telefono, decirlo en vez de pedir instalarla otra vez
    if (!enApp && navigator.getInstalledRelatedApps) {
      navigator.getInstalledRelatedApps().then(function (apps) { if (apps && apps.length) { yaInstalada = true; pintar(); } }).catch(function () { /* sin dato */ });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();

  // ---- iPhone: la app se instalo con un icono anterior (lo marca tema.js con data-icono) ----
  // Apple no deja cambiar el icono de la pantalla de inicio: solo se cambia quitando la app y agregandola otra vez.
  // Se pregunta UNA vez mostrando el icono nuevo (quien ya lo tiene toca "Si"). "Ahora no" vuelve a preguntar en 7 dias.
  let icono = null, iconoTimer = null, iconoIntentos = 0;
  function otroAviso() {
    const vis = function (sel) { const n = document.querySelector(sel); return !!n && !n.hidden && getComputedStyle(n).display !== 'none'; };
    // ofertas y "Comprar aqui es facil" van primero: mientras deciden (data-ofertas-aviso / data-compra-aviso,
    // los pone tienda.js) el icono espera
    if (raiz.dataset.ofertasAviso || raiz.dataset.compraAviso) return true;
    return vis('.dc-consent') || vis('.dc-compra') || vis('.t-of-aviso') || vis('.cp-bienv') || vis('.cp-modal') || vis('.ct-modal') || vis('.t-modal') || vis('.cx-drawer');
  }
  function cerrarIcono(como) {
    clearTimeout(iconoTimer);
    try {
      if (como === 'listo') { localStorage.setItem('dc-icono', raiz.getAttribute('data-icono')); localStorage.removeItem('dc-icono-luego'); }
      else localStorage.setItem('dc-icono-luego', String(Date.now()));
    } catch (e) { /* sin almacenamiento */ }
    raiz.removeAttribute('data-icono');
    if (!icono) return;
    const a = icono;
    icono = null;
    document.removeEventListener('keydown', escIcono);
    a.classList.remove('visible');
    setTimeout(function () { a.remove(); }, 300);
  }
  function escIcono(e) { if (e.key === 'Escape') cerrarIcono('luego'); }
  function nodo(tag, clase, texto) { const n = document.createElement(tag); if (clase) n.className = clase; if (texto) n.textContent = texto; return n; }
  function botonIcono(texto, clase, fn) { const b = nodo('button', clase, texto); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function avisoIcono() {
    if (!enApp || !raiz.getAttribute('data-icono') || icono) return;
    if (otroAviso()) { if (++iconoIntentos < 60) iconoTimer = setTimeout(avisoIcono, 4000); return; }
    const link = document.querySelector('link[rel="apple-touch-icon"]');
    const a = nodo('aside', 'ap-icono');
    a.setAttribute('role', 'dialog');
    a.setAttribute('aria-modal', 'false');
    a.setAttribute('aria-labelledby', 'ap-icono-tit');
    const x = botonIcono('', 'ap-icono-x', function () { cerrarIcono('luego'); });
    x.setAttribute('aria-label', 'Ahora no');
    x.innerHTML = '<i class="fas fa-xmark" aria-hidden="true"></i>';
    const cab = nodo('div', 'ap-icono-cab');
    const img = nodo('img');
    img.alt = 'Ícono nuevo de DAVIERCELL';
    img.width = 60;
    img.height = 60;
    if (link) img.src = link.href;
    const t = nodo('div');
    const h = nodo('h2', 'ap-icono-tit', 'Nuevo ícono de DAVIERCELL');
    h.id = 'ap-icono-tit';
    t.appendChild(h);
    t.appendChild(nodo('p', 'ap-icono-sub', '¿En tu pantalla de inicio la app ya se ve con este ícono?'));
    cab.appendChild(img);
    cab.appendChild(t);
    const acc = nodo('div', 'ap-icono-acc');
    const pasos = nodo('div', 'ap-icono-pasos');
    pasos.hidden = true;
    const ol = nodo('ol');
    ol.appendChild(nodo('li', '', 'Sal de la app, mantén presionado el ícono de DAVIERCELL y toca «Eliminar» (puede decir «Eliminar marcador»).'));
    ol.appendChild(nodo('li', '', 'Abre Safari, entra a daviercell.com/app y toca Compartir → «Agregar a inicio».'));
    pasos.appendChild(ol);
    pasos.appendChild(nodo('p', 'ap-icono-nota', 'Al agregarla otra vez quizá debas iniciar sesión de nuevo. Tu cuenta sigue igual; los favoritos y el carrito de este teléfono pueden empezar de cero.'));
    pasos.appendChild(botonIcono('Entendido', 'ap-icono-si', function () { cerrarIcono('listo'); }));
    acc.appendChild(botonIcono('Sí, ya lo tengo', 'ap-icono-si', function () { cerrarIcono('listo'); }));
    acc.appendChild(botonIcono('No, ¿cómo lo cambio?', 'ap-icono-no', function () {
      acc.hidden = true;
      pasos.hidden = false;
      pasos.querySelector('button').focus();
    }));
    a.appendChild(x);
    a.appendChild(cab);
    a.appendChild(acc);
    a.appendChild(pasos);
    document.body.appendChild(a);
    icono = a;
    document.addEventListener('keydown', escIcono);
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (icono === a) a.classList.add('visible'); }); });
  }
  if (enApp && raiz.getAttribute('data-icono')) window.addEventListener('load', function () { iconoTimer = setTimeout(avisoIcono, 2500); });

  // Abrir la app instalada cuenta en la analitica (una vez por visita)
  if (enApp) {
    window.addEventListener('load', function () {
      try { if (sessionStorage.getItem('dc-app-abierta')) return; sessionStorage.setItem('dc-app-abierta', '1'); } catch (e) { /* sin almacenamiento */ }
      avisar('abierta');
    });
  }
})();
