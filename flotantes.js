/* =============================================
   DAVIERCELL - Boton de contacto unico en el celular (pedido de Davier, 2026-12-18).
   En pantallas de celular (hasta 767 px) WhatsApp y el asistente se juntan en un solo boton
   redondo: al tocarlo se abren las dos opciones. Asi no hay una columna de botones tapando texto.
   - Si el asistente no cargo, no se arma nada y queda el boton de WhatsApp de siempre.
   - En tablet y computador no cambia nada (los dos botones siguen separados; los acomoda el CSS).
   - El aviso rojo de "respuesta nueva" del asistente tambien se ve en este boton.
   Estilos en style.css (busca "BOTON DE CONTACTO UNICO").
============================================= */
(function () {
  'use strict';
  const raiz = document.documentElement;

  function iniciar() {
    const wa = document.querySelector('.boton-whatsapp-flotante');
    const burbuja = document.querySelector('.as-burbuja');
    if (!wa || !burbuja || !window.DC_ASISTENTE) return;   // sin asistente: queda WhatsApp solo, como antes
    const avisoAs = burbuja.querySelector('.as-aviso');

    function el(tag, clase, texto) {
      const n = document.createElement(tag);
      if (clase) n.className = clase;
      if (texto) n.textContent = texto;
      return n;
    }
    function icono(clases) { const i = el('i', clases); i.setAttribute('aria-hidden', 'true'); return i; }

    const caja = el('div', 'fl-caja');
    const menu = el('div', 'fl-menu');
    menu.id = 'fl-menu';
    menu.hidden = true;

    const opWa = el('a', 'fl-op fl-op-wa');
    opWa.href = wa.href;
    opWa.target = '_blank';
    opWa.rel = 'noopener noreferrer';
    const icoWa = el('span', 'fl-op-ico');
    icoWa.appendChild(icono('fab fa-whatsapp'));
    opWa.append(icoWa, el('span', 'fl-op-txt', 'WhatsApp'));

    const opAs = el('button', 'fl-op fl-op-as');
    opAs.type = 'button';
    const icoAs = el('span', 'fl-op-ico');
    const foto = el('img');
    foto.src = '/img/asistente-robot.svg?v=2';
    foto.alt = '';
    foto.width = 40;
    foto.height = 40;
    foto.decoding = 'async';
    icoAs.appendChild(foto);
    const numAs = el('span', 'fl-num');
    numAs.hidden = true;
    numAs.setAttribute('aria-hidden', 'true');
    opAs.append(icoAs, el('span', 'fl-op-txt', 'Asistente'), numAs);
    menu.append(opAs, opWa);

    const boton = el('button', 'fl-boton');
    boton.type = 'button';
    boton.setAttribute('aria-expanded', 'false');
    boton.setAttribute('aria-controls', 'fl-menu');
    boton.setAttribute('aria-label', 'Contáctanos: WhatsApp o asistente');
    boton.append(icono('fab fa-whatsapp fl-ico-wa'), icono('fas fa-xmark fl-ico-x'));
    const mini = el('img', 'fl-mini');
    mini.src = '/img/asistente-robot.svg?v=2';
    mini.alt = '';
    mini.width = 24;
    mini.height = 24;
    mini.decoding = 'async';
    boton.appendChild(mini);
    const punto = el('span', 'fl-punto');
    punto.hidden = true;
    punto.setAttribute('aria-hidden', 'true');
    boton.appendChild(punto);

    caja.append(menu, boton);
    document.body.appendChild(caja);
    raiz.classList.add('fl-activo');

    let abierto = false;
    function abrir() {
      abierto = true;
      menu.hidden = false;
      caja.classList.add('fl-abierto');
      boton.setAttribute('aria-expanded', 'true');
      boton.setAttribute('aria-label', 'Cerrar opciones de contacto');
    }
    function cerrar(volverFoco) {
      if (!abierto) return;
      abierto = false;
      menu.hidden = true;
      caja.classList.remove('fl-abierto');
      boton.setAttribute('aria-expanded', 'false');
      boton.setAttribute('aria-label', 'Contáctanos: WhatsApp o asistente');
      if (volverFoco) boton.focus({ preventScroll: true });
    }
    boton.addEventListener('click', function () { if (abierto) cerrar(false); else abrir(); });
    opAs.addEventListener('click', function () { cerrar(false); window.DC_ASISTENTE.abrir(); });
    opWa.addEventListener('click', function () { cerrar(false); });
    document.addEventListener('pointerdown', function (e) { if (abierto && !caja.contains(e.target)) cerrar(false); }, true);
    document.addEventListener('keydown', function (e) { if (abierto && e.key === 'Escape') { e.stopPropagation(); cerrar(true); } });
    window.addEventListener('hashchange', function () { cerrar(false); });
    window.addEventListener('popstate', function () { cerrar(false); });

    // Aviso de respuesta nueva del asistente -> punto rojo en el boton y numero en la opcion
    function copiarAviso() {
      const hay = !!avisoAs && !avisoAs.hidden;
      punto.hidden = !hay;
      numAs.hidden = !hay;
      numAs.textContent = hay ? avisoAs.textContent : '';
      boton.setAttribute('aria-label', abierto ? 'Cerrar opciones de contacto'
        : 'Contáctanos: WhatsApp o asistente' + (hay ? ' (el asistente tiene una respuesta nueva)' : ''));
    }
    if (avisoAs && 'MutationObserver' in window) {
      new MutationObserver(copiarAviso).observe(avisoAs, { attributes: true, attributeFilter: ['hidden'], childList: true, characterData: true, subtree: true });
      copiarAviso();
    }
    // Al cerrar el chat en el celular el foco volvia a la burbuja (oculta aqui): que vuelva a este boton
    // el foco quedo "perdido" (en la pagina, en la burbuja oculta o dentro del chat ya cerrado)
    function foco(a) {
      const panel = document.getElementById('as-panel');
      return !a || a === document.body || a === burbuja || (!!panel && panel.contains(a));
    }
    if ('MutationObserver' in window) {
      let estabaAbierto = raiz.classList.contains('as-abierto');
      new MutationObserver(function () {
        const ahora = raiz.classList.contains('as-abierto');
        if (estabaAbierto && !ahora && getComputedStyle(boton).display !== 'none'
          && foco(document.activeElement)) {
          boton.focus({ preventScroll: true });
        }
        estabaAbierto = ahora;
      }).observe(raiz, { attributes: true, attributeFilter: ['class'] });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
