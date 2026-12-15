// =============================================
// DAVIERCELL - detalles del diseno premium (Inicio)
// "¿Que le paso a tu celular?": cada boton arma el mensaje de WhatsApp. Sin datos guardados, sin internet extra.
// (El aviso "Taller abierto / cerrado" lo pinta citas.js, que ya tiene los festivos de Colombia.)
// =============================================
(function () {
  'use strict';
  var WHATSAPP = '573205972997';
  var texto = document.getElementById('pm-diag-texto');
  var enviar = document.getElementById('pm-diag-enviar');
  if (!texto || !enviar) return;
  var botones = document.querySelectorAll('.pm-falla');
  function elegir(b) {
    botones.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    var msg = 'Hola DAVIERCELL, mi celular ' + b.getAttribute('data-falla') + '. ¿Me pueden ayudar?';
    texto.textContent = msg;
    enviar.href = 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(msg);
  }
  botones.forEach(function (b) { b.addEventListener('click', function () { elegir(b); }); });
})();
