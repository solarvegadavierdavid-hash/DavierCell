// =============================================
// DAVIERCELL - Google Analytics 4 con consentimiento
// - No carga nada de Google hasta que el visitante acepta.
// - Si GA_ID esta vacio, este archivo no hace nada (ni banner ni medicion).
// - Nunca envia nombres, cedulas, telefonos, correos ni contenido de formularios.
// Debe cargarse DESPUES de app.js
// =============================================
(function () {
  'use strict';

  const GA_ID = 'G-DQ9LKGSTGC'; // Ej: 'G-XXXXXXXXXX' (ID de medicion de GA4)
  if (!/^G-[A-Z0-9]{6,}$/.test(GA_ID)) return;

  const CLAVE = 'dc-analitica';
  const FORMULARIOS = { 'form-aceptacion': 'aceptacion', 'form-pqrs': 'pqrs', 'form-calificacion': 'calificacion', 'form-vender': 'vender', 'tm-op-form': 'opinion_producto', 'ct-form': 'cita', 'as-form': 'asistente' };

  let activo = false;
  let seccion = null;
  const iniciados = {};

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });

  function leer() { try { return localStorage.getItem(CLAVE); } catch (e) { return null; } }
  function guardar(v) { try { localStorage.setItem(CLAVE, v); } catch (e) { /* sin almacenamiento */ } }

  function borrarCookies() {
    const host = location.hostname;
    document.cookie.split(';').forEach(function (c) {
      const n = c.split('=')[0].trim();
      if (n !== '_ga' && n.indexOf('_ga_') !== 0) return;
      document.cookie = n + '=; Max-Age=0; path=/';
      document.cookie = n + '=; Max-Age=0; path=/; domain=' + host;
      document.cookie = n + '=; Max-Age=0; path=/; domain=.' + host;
    });
  }

  function cargarGa() {
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(s);
    gtag('js', new Date());
    gtag('config', GA_ID, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
  }

  let cargado = false;
  function activar() {
    window['ga-disable-' + GA_ID] = false;
    gtag('consent', 'update', { analytics_storage: 'granted' });
    if (!cargado) { cargado = true; cargarGa(); }
    activo = true;
    if (seccion) vistaDePagina(seccion);
  }

  function desactivar() {
    activo = false;
    window['ga-disable-' + GA_ID] = true;
    gtag('consent', 'update', { analytics_storage: 'denied' });
    borrarCookies();
  }

  function evento(nombre, params) { if (activo) gtag('event', nombre, params || {}); }

  function vistaDePagina(id) {
    evento('page_view', {
      page_title: document.title,
      page_location: location.origin + location.pathname,
      page_path: location.pathname
    });
  }

  // ---- Banner de preferencias ----
  let banner = null;
  function decidir(si) {
    guardar(si ? 'si' : 'no');
    if (si) activar(); else desactivar();
    if (banner) banner.hidden = true;
  }

  function boton(texto, clase, alClic) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = clase;
    b.textContent = texto;
    b.addEventListener('click', alClic);
    return b;
  }

  function mostrarBanner() {
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'dc-consent';
      banner.setAttribute('role', 'region');
      banner.setAttribute('aria-label', 'Preferencias de privacidad');
      const p = document.createElement('p');
      p.appendChild(document.createTextNode('Usamos Google Analytics para contar visitas y clics y así mejorar el sitio. Solo se activa si lo aceptas y no enviamos tus datos personales. '));
      const a = document.createElement('a');
      a.href = '#';
      a.textContent = 'Política de privacidad';
      a.addEventListener('click', function (e) { e.preventDefault(); if (window.mostrarSeccion) window.mostrarSeccion('privacidad'); });
      p.appendChild(a);
      const acciones = document.createElement('div');
      acciones.className = 'dc-consent-acciones';
      acciones.appendChild(boton('Rechazar', 'dc-consent-btn', function () { decidir(false); }));
      acciones.appendChild(boton('Aceptar', 'dc-consent-btn principal', function () { decidir(true); }));
      banner.appendChild(p);
      banner.appendChild(acciones);
      document.body.appendChild(banner);
    }
    banner.hidden = false;
  }

  // ---- Eventos (todos opt-in: solo si el visitante acepto) ----
  document.addEventListener('daviercell:seccion', function (e) {
    const id = e.detail && e.detail.id;
    if (!id || id === seccion) return;
    seccion = id;
    vistaDePagina(id);
    if (id === 'servicios') evento('view_services');
  });

  document.addEventListener('daviercell:producto', function (e) {
    const d = e.detail || {};
    evento('view_products', { item_id: d.codigo, item_name: d.nombre, item_category: d.categoria });
  });

  // Carrito: eventos estandar de GA4 (add_to_cart y begin_checkout), tambien solo con autorizacion
  document.addEventListener('daviercell:carrito', function (e) {
    const d = e.detail || {};
    if (d.accion === 'agregar') {
      evento('add_to_cart', { currency: 'COP', value: d.precio, items: [{ item_id: d.codigo, item_name: d.nombre, price: d.precio, quantity: 1 }] });
    } else if (d.accion === 'checkout') {
      evento('begin_checkout', { currency: 'COP', value: d.valor, entrega: d.entrega || 'envio', items: (d.productos || []).map(function (x) {
        return { item_id: x.codigo, item_name: x.nombre, price: x.precio, quantity: x.cantidad };
      }) });
    }
  });

  document.addEventListener('click', function (e) {
    const a = e.target.closest && e.target.closest('a[href*="wa.me/"]');
    if (!a) return;
    const zona = a.closest('section, footer, header');
    evento('whatsapp_click', { ubicacion: (zona && (zona.id || zona.tagName.toLowerCase())) || 'flotante' });
  });

  document.addEventListener('focusin', function (e) {
    const f = e.target.closest && e.target.closest('form');
    const nombre = f && FORMULARIOS[f.id];
    if (!nombre || iniciados[nombre]) return;
    iniciados[nombre] = true;
    evento('form_start', { form_id: nombre });
  });

  // App instalable (pwa.js): app_boton, app_aceptada, app_rechazada, app_instalada, app_abierta
  document.addEventListener('daviercell:app', function (e) {
    const d = e.detail || {};
    evento('app_' + d.accion, { plataforma: d.plataforma });
  });

  // Productos en video (tienda.js > armarVideos): video_ver (lo abrio en grande) y video_producto (toco "Ver producto")
  document.addEventListener('daviercell:video', function (e) {
    const d = e.detail || {};
    evento('video_' + d.accion, { titulo: String(d.titulo || '').slice(0, 80), codigo: d.codigo || '' });
  });

  // Buscador de la tienda (tienda.js): evento estandar "search" con el texto y si hubo coincidencia
  // (completo, parecido o ninguno). Antes de enviarlo se quitan correos y numeros largos (telefonos, cedulas).
  document.addEventListener('daviercell:busqueda', function (e) {
    const d = e.detail || {};
    const termino = String(d.termino || '').replace(/[^ ]+@[^ ]+/g, '').replace(/[0-9][0-9 .-]{5,}[0-9]/g, '').trim().slice(0, 60);
    if (!termino) return;
    evento('search', { search_term: termino, coincidencia: d.tipo, resultados: Number(d.resultados) || 0 });
  });

  // Buscar con foto (tienda.js > fotoBusq): solo el resultado (igual, parecido o ninguno). La foto nunca sale del telefono.
  document.addEventListener('daviercell:foto', function (e) {
    const d = e.detail || {};
    evento('foto_busqueda', { resultado: String(d.resultado || '').slice(0, 12) });
  });

  document.addEventListener('daviercell:form-ok', function (e) {
    const d = e.detail || {};
    if (!d.form) return;
    iniciados[d.form] = false;
    evento('form_submit', { form_id: d.form });
    if (d.lead) evento('generate_lead', { form_id: d.form });
  });

  // ---- Arranque ----
  function iniciar() {
    const enlace = document.getElementById('pref-privacidad');
    if (enlace) {
      enlace.hidden = false;
      enlace.addEventListener('click', function (e) { e.preventDefault(); mostrarBanner(); });
    }
    const previo = leer();
    if (previo === 'si') activar();
    else if (previo === 'no') desactivar();
    else mostrarBanner();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
