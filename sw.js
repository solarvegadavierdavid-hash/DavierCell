// =============================================
// DAVIERCELL - motor de la app (service worker)
// Que hace:
// - Paginas (HTML): siempre las pide a internet, para que nunca se vea una version vieja. Si no
//   hay conexion, muestra la ultima que se vio y, si no hay ninguna, la pagina "Sin conexion".
// - Diseno y codigo (CSS/JS): primero internet; si la red no contesta en 4 s o no hay senal,
//   usa la copia guardada. Asi la app abre aunque la senal sea mala.
// - Fotos de la pagina y letras: usa la copia guardada (abre al instante). Solo la renueva por detras
//   si tiene mas de 1 dia (fotos) o 7 dias (letras, que nunca cambian). Antes preguntaba a Netlify por
//   cada foto y letra en CADA visita (~32 pedidos), y Netlify cobra los pedidos en creditos.
// - Productos, precios, cuentas y formularios (Supabase), Google y WhatsApp: NO pasan por aqui,
//   van directo a internet. Nunca se guarda ni se muestra un precio viejo.
// - El panel /admin no se toca.
// - El modelo de "Buscar con foto" lo guarda huella.js en su propia caja (dc-foto-v1); aqui solo se respeta.
// Si cambia el FORMATO de lo guardado, subir VERSION: se borran las copias viejas (y todos los
// clientes vuelven a bajar todo una vez, lo que gasta creditos). Cambiar cada cuanto se renueva no lo necesita.
// =============================================
const VERSION = 'dc-app-1';
const NUCLEO = VERSION + '-nucleo';
const PAGINAS = VERSION + '-paginas';
const ESTATICOS = VERSION + '-estaticos';
const PRECARGA = ['/offline.html', '/offline.css', '/img/app-icono-192.png', '/fonts/poppins-400-latin.woff2', '/fonts/poppins-700-latin.woff2'];
const ESPERA_RED = 4000;
const DIA = 24 * 60 * 60 * 1000;

self.addEventListener('install', function (evento) {
  evento.waitUntil(caches.open(NUCLEO).then(function (c) { return c.addAll(PRECARGA); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (evento) {
  evento.waitUntil((async function () {
    const vigentes = [NUCLEO, PAGINAS, ESTATICOS];
    const nombres = await caches.keys();
    // "dc-foto-..." es el modelo de "Buscar con foto" (huella.js, ~28 MB ya verificado): no se borra al actualizar la app
    await Promise.all(nombres.filter(function (n) { return vigentes.indexOf(n) === -1 && n.indexOf('dc-foto-') !== 0; }).map(function (n) { return caches.delete(n); }));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

function esAdmin(ruta) { return ruta === '/admin' || ruta.indexOf('/admin.') === 0 || ruta.indexOf('/admin/') === 0; }
function esEstatico(ruta) { return ruta.indexOf('/img/') === 0 || ruta.indexOf('/fonts/') === 0 || ruta.indexOf('/vendor/fontawesome/webfonts/') === 0; }

self.addEventListener('fetch', function (evento) {
  const pedido = evento.request;
  if (pedido.method !== 'GET') return;
  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin) return;
  if (esAdmin(url.pathname) || url.pathname === '/sw.js') return;

  if (pedido.mode === 'navigate') { evento.respondWith(pagina(evento)); return; }
  if (esEstatico(url.pathname)) { evento.respondWith(guardadaYRenovar(evento, pedido)); return; }
  if (pedido.destination === 'style' || pedido.destination === 'script') { evento.respondWith(redConRespaldo(pedido)); return; }
});

// Paginas: internet siempre; sin conexion, la ultima guardada o "Sin conexion"
async function pagina(evento) {
  const cache = await caches.open(PAGINAS);
  const clave = new URL(evento.request.url).pathname;
  try {
    const previa = await evento.preloadResponse;
    const resp = previa || await fetch(evento.request);
    if (resp && resp.ok && resp.type === 'basic') cache.put(clave, resp.clone());
    return resp;
  } catch (e) {
    const copia = (await cache.match(clave)) || (await cache.match('/')) || (await cache.match('/tienda')) || (await caches.match('/offline.html'));
    return copia ? limpia(copia) : new Response('Sin conexión', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

// Una copia que llego por una redireccion (ej. Netlify /offline.html -> /offline) no se puede
// entregar tal cual a una pagina: el navegador la rechaza. Se entrega una copia limpia.
async function limpia(resp) {
  if (!resp.redirected) return resp;
  const cuerpo = await resp.blob();
  return new Response(cuerpo, { status: resp.status, statusText: resp.statusText, headers: resp.headers });
}

// CSS y JS: internet primero (con limite de espera); si falla, la copia guardada
async function redConRespaldo(pedido) {
  const cache = await caches.open(ESTATICOS);
  const red = fetch(pedido).then(function (resp) {
    if (resp && resp.ok && resp.type === 'basic') cache.put(pedido, resp.clone());
    return resp;
  });
  const guardada = await cache.match(pedido);
  if (!guardada) return red;
  const tarde = new Promise(function (ok) { setTimeout(function () { ok(guardada); }, ESPERA_RED); });
  return Promise.race([red.catch(function () { return guardada; }), tarde]);
}

// Fotos y letras: la copia guardada al instante. Si es reciente, ni siquiera se pregunta a Netlify;
// si ya tiene sus dias, se renueva por detras para la proxima vez.
function vigencia(ruta) { return ruta.indexOf('/img/') === 0 ? DIA : 7 * DIA; }
function reciente(resp, ruta) {
  const fecha = Date.parse(resp.headers.get('date') || '');
  return !isNaN(fecha) && Date.now() - fecha < vigencia(ruta);
}
async function guardadaYRenovar(evento, pedido) {
  const cache = await caches.open(ESTATICOS);
  const guardada = await cache.match(pedido);
  if (guardada && reciente(guardada, new URL(pedido.url).pathname)) return guardada;
  const red = fetch(pedido).then(function (resp) {
    if (resp && resp.ok && resp.type === 'basic') cache.put(pedido, resp.clone());
    return resp;
  }).catch(function () { return guardada; });
  if (guardada) { evento.waitUntil(red); return guardada; }
  return red;
}
