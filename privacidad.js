// =============================================
// PRIVACIDAD: "Contenido" de la politica
// Cada boton lleva a su seccion. No se usa #hash en la direccion
// porque cuenta.js lee el hash (enlaces de confirmacion de cuenta).
// =============================================
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('#privacidad .pv-indice button[data-pv]').forEach(b => {
    b.addEventListener('click', () => {
      const destino = document.getElementById(b.dataset.pv);
      if (destino) destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
});
