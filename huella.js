// =============================================
// DAVIERCELL - Huella de una foto (busqueda por foto)
// Convierte una foto en una "huella": 384 numeros que describen como se ve el objeto. Dos fotos del
// mismo producto (o de productos parecidos) tienen huellas parecidas.
// - Todo pasa EN EL TELEFONO del cliente: la foto nunca se sube ni se envia a ningun lado.
// - Modelo: DINOv2-small de Meta (licencia Apache 2.0, uso comercial permitido), version fija de
//   Hugging Face. Motor: ONNX Runtime Web 1.31.1 (MIT), en /vendor/ort.
// - Ambos se descargan SOLO cuando alguien usa "Buscar con foto", se verifican con su SHA-256 (si no
//   coinciden, se rechazan) y quedan guardados en el telefono (Cache Storage "dc-foto-v1").
// - El motor viene de jsDelivr (comprimido, ~3 MB, no gasta creditos de Netlify); si falla, de esta pagina.
// - La tienda (tienda.js) y el admin (admin.js) usan este mismo archivo, asi las huellas son comparables.
// Si algun dia se cambia el modelo, cambiar VERSION: las huellas viejas dejan de compararse.
// =============================================
export const VERSION = 'd2s1';
const CACHE = 'dc-foto-v1';
const MOTOR_JS = '/vendor/ort/ort.wasm.bundle.min.mjs';
const MOTOR = {
  urls: ['https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm', '/vendor/ort/ort-wasm-simd-threaded.wasm'],
  sha: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
  bytes: 14848852
};
const MODELO = {
  urls: ['https://huggingface.co/Xenova/dinov2-small/resolve/c2bb04a51fab207c420665f1946016107bffc701/onnx/model_quantized.onnx'],
  sha: '3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917',
  bytes: 24451943
};
export const DESCARGA_MB = Math.round((3.2e6 + MODELO.bytes) / 1e6);   // lo que baja la primera vez (motor comprimido + modelo)
const LADO = 224;          // el modelo ve la foto en 224 x 224
const CORTO = 256;         // primero el lado corto a 256 y luego el centro (como se entreno)
const MEDIA = [0.485, 0.456, 0.406];
const DESV = [0.229, 0.224, 0.225];
const DIM = 384;

export function soportado() {
  return typeof WebAssembly === 'object' && typeof createImageBitmap === 'function' && !!(window.crypto && crypto.subtle) && typeof fetch === 'function';
}

async function hex(buf) {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(h)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}

// Lee la respuesta contando bytes (para la barra de progreso)
async function leer(resp, alAvance) {
  if (!resp.body || !resp.body.getReader) { const b = await resp.arrayBuffer(); alAvance(b.byteLength); return b; }
  const lector = resp.body.getReader();
  const partes = [];
  let total = 0;
  for (;;) {
    const r = await lector.read();
    if (r.done) break;
    partes.push(r.value);
    total += r.value.byteLength;
    alAvance(total);
  }
  const out = new Uint8Array(total);
  let i = 0;
  partes.forEach(function (p) { out.set(p, i); i += p.byteLength; });
  return out.buffer;
}

// Trae un archivo: primero del telefono (ya verificado), si no de internet; siempre comprueba el SHA-256
async function traer(arch, alAvance) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (e) { /* sin Cache Storage: solo en memoria */ }
  const clave = 'https://daviercell.local/' + arch.sha;
  if (cache) {
    const guardada = await cache.match(clave);
    if (guardada) {
      const b = await guardada.arrayBuffer();
      if (b.byteLength === arch.bytes) { alAvance(arch.bytes); return b; }
    }
  }
  let ultimoError = null;
  for (const url of arch.urls) {
    try {
      const resp = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const b = await leer(resp, alAvance);
      if ((await hex(b)) !== arch.sha) throw new Error('el archivo no coincide con su huella digital');
      if (cache) { try { await cache.put(clave, new Response(b, { headers: { 'Content-Type': 'application/octet-stream' } })); } catch (e) { /* telefono sin espacio */ } }
      return b;
    } catch (e) { ultimoError = e; }
  }
  throw ultimoError || new Error('sin conexion');
}

let preparando = null;
let sesion = null;
let ort = null;
// Deja listo el modelo. alProgreso(0..1). Si ya esta listo, no hace nada.
export function preparar(alProgreso) {
  if (sesion) { if (alProgreso) alProgreso(1); return Promise.resolve(); }
  if (preparando) return preparando;
  const avance = { motor: 0, modelo: 0 };
  const avisar = function () { if (alProgreso) alProgreso(Math.min(0.99, (avance.motor + avance.modelo) / (MOTOR.bytes + MODELO.bytes))); };
  preparando = (async function () {
    const res = await Promise.all([
      traer(MOTOR, function (n) { avance.motor = n; avisar(); }),
      traer(MODELO, function (n) { avance.modelo = n; avisar(); }),
      import(MOTOR_JS)
    ]);
    ort = res[2];
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmBinary = res[0];
    sesion = await ort.InferenceSession.create(new Uint8Array(res[1]), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    if (alProgreso) alProgreso(1);
  })();
  preparando.catch(function () { preparando = null; });
  return preparando;
}
// ¿Ya esta descargado en el telefono? (para avisar o no del tamano)
export async function yaDescargado() {
  if (sesion) return true;
  try {
    const cache = await caches.open(CACHE);
    return !!(await cache.match('https://daviercell.local/' + MODELO.sha)) && !!(await cache.match('https://daviercell.local/' + MOTOR.sha));
  } catch (e) { return false; }
}

// Foto -> 1 x 3 x 224 x 224 (lado corto a 256 con buena calidad, centro de 224, colores normalizados)
function lienzo(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function aTensor(bmp) {
  const k = CORTO / Math.min(bmp.width, bmp.height);
  const ancho = Math.max(CORTO, Math.round(bmp.width * k));
  const alto = Math.max(CORTO, Math.round(bmp.height * k));
  // Fotos grandes de celular: se reducen a la mitad varias veces para no perder detalle
  let fuente = bmp;
  let fw = bmp.width;
  let fh = bmp.height;
  while (fw / 2 >= ancho && fh / 2 >= alto) {
    const c = lienzo(Math.round(fw / 2), Math.round(fh / 2));
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(fuente, 0, 0, c.width, c.height);
    fuente = c; fw = c.width; fh = c.height;
  }
  const c = lienzo(ancho, alto);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#ffffff';                     // fotos con transparencia: fondo blanco
  x.fillRect(0, 0, ancho, alto);
  x.imageSmoothingQuality = 'high';
  x.drawImage(fuente, 0, 0, ancho, alto);
  const px = x.getImageData(Math.floor((ancho - LADO) / 2), Math.floor((alto - LADO) / 2), LADO, LADO).data;
  const n = LADO * LADO;
  const datos = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    datos[i] = (px[i * 4] / 255 - MEDIA[0]) / DESV[0];
    datos[n + i] = (px[i * 4 + 1] / 255 - MEDIA[1]) / DESV[1];
    datos[2 * n + i] = (px[i * 4 + 2] / 255 - MEDIA[2]) / DESV[2];
  }
  return datos;
}

function normalizar(v) {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  s = Math.sqrt(s) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / s;
  return out;
}

// Huella de una foto (File/Blob, imagen o lienzo). Respeta la orientacion de las fotos del celular.
export async function huellaDe(fuente) {
  await preparar();
  const bmp = fuente instanceof Blob ? await createImageBitmap(fuente, { imageOrientation: 'from-image' }) : await createImageBitmap(fuente);
  let datos;
  try { datos = aTensor(bmp); } finally { if (bmp.close) bmp.close(); }
  const entrada = new ort.Tensor('float32', datos, [1, 3, LADO, LADO]);
  const salida = await sesion.run({ [sesion.inputNames[0]]: entrada });
  const t = salida.last_hidden_state || salida[sesion.outputNames[0]];
  return normalizar(t.data.slice(0, DIM));     // el primer "token" resume toda la foto
}

// Para guardar en la base: "d2s1:" + 384 numeros de 8 bits en base64 (512 letras)
export function codificar(v) {
  let m = 0;
  for (let i = 0; i < v.length; i++) m = Math.max(m, Math.abs(v[i]));
  m = m || 1;
  const b = new Int8Array(v.length);
  for (let i = 0; i < v.length; i++) b[i] = Math.round((v[i] / m) * 127);
  const u = new Uint8Array(b.buffer);
  let s = '';
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return VERSION + ':' + btoa(s);
}
export function decodificar(txt) {
  if (typeof txt !== 'string' || txt.indexOf(VERSION + ':') !== 0) return null;
  try {
    const s = atob(txt.slice(VERSION.length + 1));
    if (s.length !== DIM) return null;
    const v = new Float32Array(DIM);
    for (let i = 0; i < DIM; i++) { const c = s.charCodeAt(i); v[i] = c > 127 ? c - 256 : c; }
    return normalizar(v);
  } catch (e) { return null; }
}
export function similitud(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
