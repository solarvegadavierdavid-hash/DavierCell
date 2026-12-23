/* =====================================================================
   DAVIERCELL · Motor del asistente (sin inteligencia artificial de pago: costo cero)
   Encuentra la respuesta guardada que mas se parece a lo que escribe el cliente:
   - quita tildes, mayusculas y palabras de relleno ("hola, quisiera saber si...")
   - entiende plurales ("pantallas" = "pantalla") y sinonimos ("cuanto vale" = "precio", "display" = "pantalla")
   - perdona errores de escritura ("bateria" / "vateria" / "garantai")
   - las palabras raras pesan mas que las comunes (como un buscador)
   Lo usan la pagina y el chat de prueba del panel (/admin > Asistente > "Probar el chat"), los dos con asistente.js.
   ===================================================================== */
(function (raiz) {
  'use strict';

  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // Palabras que no dicen de que se trata la pregunta
  const RELLENO = new Set(('a al algo alguien algun alguna alguno algunos alla alli aqui asi aun bien buen bueno buena ' +
    'cada como con cual cuales cualquier cuando cuanto cuanta cuantos cuantas de del dia dias disculpe disculpa el ella ellos en entonces era es esa ese eso esta estan estas este esto estos estoy ' +
    'favor fue gracias ha habia hace hacen hacer hago han has hay he hola buenas buenos tardes noches ' +
    'informacion info la las le les lo los me mas mi mis mucho muchas muy nada ni no nos nosotros o otra otro para pero poco por porfa porque pregunta preguntar ' +
    'puede pueden puedo pudiera que quiero quisiera saber se sea senor senora ser si sin sobre solo son su sus tambien tan te tener tengo ti tiene tienen todo todos tu tus ' +
    'un una uno unos unas usted ustedes va vez y ya yo ok okey dale listo necesito ayuda ayudar ayudame tienes estar ustedes alguno ' +
    'mio mia queria quisiera gustaria seria podria podrian deberia hice hizo hacia sabes saben sabe dime digame decirme cuenten cuentame explicame ' +
    'hasta hoy ahora ahorita soy estoy reciben recibir aceptan acepta manejan dejar hijo hija novia novio esposo esposa mama papa nino nina amigo amiga usan usa utilizan utiliza mandame mandeme enviame envieme pasame paseme dame deme regalame regaleme consulta consultar duda dudas inquietud colaborar colaborarme orientar orientarme funciona funcionan funcionar funcione funcionamiento').split(' '));

  // Sinonimos: todas estas palabras se tratan como la primera
  const GRUPOS = [
    'celular telefono movil cel smartphone equipo dispositivo aparato',
    'precio cuesta cuestan vale valen valor costo costos cobran cobra cobrarian tarifa cotizacion cotizar presupuesto plata sale salen',
    'reparar reparan repara reparacion reparaciones arreglar arreglan arregla arreglo componer componen arreglos',
    'cambiar cambian cambia cambio reemplazar reemplazo reemplazan montar',
    'pantalla display tactil touch visor lcd oled',   // "vidrio" no: tambien es el vidrio trasero o el de la camara
    'bateria pila',
    'mojado mojo moje mojada agua humedad liquido piscina mar lluvia',
    'horario horarios hora horas abren abre abierto cierran cierra atienden atencion',
    // ("donde" y "local" no: salen en cualquier texto, como "almacenamiento local")
    'direccion ubicacion ubicados ubicada ubican queda quedan sede llegar llego mapa',
    // ("domicilio" no: es de la tienda; "enviar" tambien es mandar el celular a reparar)
    'envio envios envian enviar envia despacho despachan mandan mandar mando mande llega',
    // ciudades fuera de Cartagena: "soy de Medellin" = "otra ciudad"
    'ciudad ciudades bogota medellin cali barranquilla bucaramanga pereira manizales cucuta ibague monteria sincelejo valledupar pasto villavicencio neiva armenia tunja popayan riohacha quibdo yopal florencia leticia magangue turbaco',
    'whatsapp wasap wpp guasap whats wsp',
    'demora demoran demorar tarda tardan tardar tiempo rapido',
    'gratis gratuito gratuita',
    'factura facturacion comprobante recibo',
    'cita citas agendar agenda agendame turno reservar reserva',   // "apartar" no: tambien es apartar un producto
    'pago pagos pagar pago medios nequi bancolombia efectivo transferencia tarjeta datafono',
    'garantia garantias garantizado garantizan',
    'reportado reporte reportes robado robada hurto hurtado',   // "me robaron" no: eso es para un asesor
    'empacar empaco empaque embalar embalaje',
    'vender vendo compran compras usado usados consignacion',
    'cuenta sesion login ingresar',
    'registro registrarme registrar registrarse inscribirme',
    'contrasena clave password',
    'queja quejas reclamo reclamos pqrs peticion sugerencia inconformidad',
    'app aplicacion instalar instalo instala descargar descargo',
    'computador computadores portatil laptop pc',
    'revision revisar diagnostico'
  ];
  const CANON = {};
  GRUPOS.forEach(function (g) { const w = g.split(' '); w.forEach(function (x) { CANON[x] = w[0]; }); });

  // Singular sencillo (igual que la tienda): pantallas -> pantalla, celulares -> celular, luces -> luz
  function singular(w) {
    if (w.length > 4 && /ces$/.test(w)) return w.slice(0, -3) + 'z';
    if (w.length > 4 && /[rlndj]es$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && /[aeiou]s$/.test(w)) return w.slice(0, -1);
    return w;
  }
  function canon(w) { return CANON[w] || CANON[singular(w)] || singular(w); }

  // Palabras de la pregunta. todas=true deja el relleno (sirve para frases como "no carga")
  function palabras(texto, todas) {
    const out = [];
    norm(texto).split(' ').forEach(function (w) {
      if (!w) return;
      if (!todas && (RELLENO.has(w) || (w.length < 2 && !/[0-9]/.test(w)) || /^[0-9]+$/.test(w))) return;
      out.push(canon(w));
    });
    return out;
  }

  // Cuantas letras hay que cambiar, quitar, poner o voltear para pasar de a a b (corta apenas pasa de max)
  function distancia(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let antes = null;
    let prev = [];
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let menor = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, antes[j - 2] + 1);
        cur[j] = v;
        if (v < menor) menor = v;
      }
      if (menor > max) return max + 1;
      antes = prev;
      prev = cur;
    }
    return prev[b.length];
  }
  function prefijoComun(a, b) { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; }

  // Que tanto se parece la palabra del cliente q a la palabra guardada t (0 = nada, 1 = igual)
  function parecido(q, t) {
    if (q === t) return 1;
    if (/[0-9]/.test(q) || /[0-9]/.test(t)) return 0;
    const pc = prefijoComun(q, t);
    // mismo comienzo largo (reparacion ~ reparan), pero no palabras distintas que solo empiezan igual (instagram / instalar)
    const corta = Math.min(q.length, t.length);
    const larga = Math.max(q.length, t.length);
    if ((pc >= 5 && larga - pc <= 4 && corta - pc <= 2) || (pc >= 4 && pc === corta)) return 0.85;   // reparacion ~ reparan, garantizado ~ garantia
    if (q.length >= 4 && t.length >= 4) {
      const max = q.length >= 8 ? 2 : 1;
      if (distancia(q, t, max) <= max) return 0.75;                                   // error de escritura
    }
    return 0;
  }

  // opciones.titulo: cuanto premia que las palabras esten en el titulo (la pagina usa mas que lo guardado)
  function crear(lista, opciones) {
    const premioTitulo = (opciones && opciones.titulo) || 0.1;
    const entradas = [];
    const df = {};
    (lista || []).forEach(function (k) {
      if (!k || !k.pregunta || !k.respuesta || k.activo === false) return;
      const fuertes = {};
      const titulo = {};
      palabras(k.pregunta).forEach(function (w) { titulo[w] = 1; });
      // k.texto (texto de la pagina): cuenta como palabras, pero no forma frases (son parrafos, no formas de preguntar)
      palabras(k.pregunta).concat(palabras(k.palabras || ''), palabras(k.texto || '')).forEach(function (w) { fuertes[w] = 1; });
      const debiles = {};
      palabras(k.respuesta).forEach(function (w) { if (!fuertes[w]) debiles[w] = 0.25; });
      // frases de 2+ palabras ("no carga", "cuenta de google"): se buscan tal cual, con relleno incluido
      const frases = String(k.palabras || '').split(',').concat([k.pregunta]).map(function (f) { return palabras(f, true).join(' '); })
        .filter(function (f) { return f.indexOf(' ') !== -1 && f.length >= 6; });
      Object.keys(fuertes).forEach(function (w) { df[w] = (df[w] || 0) + 1; });
      entradas.push({ k: k, fuertes: fuertes, titulo: titulo, debiles: debiles, frases: frases });
    });
    const N = Math.max(entradas.length, 1);
    const idfMax = Math.log(1 + N);
    function idf(w) { return df[w] ? Math.log(1 + N / df[w]) : idfMax; }
    // palabras que el asistente conoce (para no castigar igual una palabra rara que un error de escritura)
    const vocab = Object.keys(df);
    function conocida(q) {
      if (df[q]) return q;
      let mejor = null;
      let ms = 0;
      for (let i = 0; i < vocab.length; i++) {
        const s = parecido(q, vocab[i]);
        if (s > ms) { ms = s; mejor = vocab[i]; }
      }
      return ms ? mejor : null;
    }

    function buscar(texto) {
      const qs = [];
      palabras(texto).forEach(function (w) { if (qs.indexOf(w) === -1) qs.push(w); });
      const conRelleno = ' ' + palabras(texto, true).join(' ') + ' ';
      if (!qs.length && conRelleno.trim().split(' ').length < 2) return { nivel: 'vacio', lista: [], palabras: qs };
      const pesos = qs.map(function (q) { const c = conocida(q); return c ? idf(c) : idfMax * 0.7; });
      const total = pesos.reduce(function (a, b) { return a + b; }, 0) || 1;
      const res = entradas.map(function (e) {
        let suma = 0;
        let cubiertas = 0;   // peso de las palabras de la pregunta que SI estan en esta respuesta (sin premios)
        let enTitulo = 0;
        let fuertesHalladas = 0;
        qs.forEach(function (q, i) {
          let mejor = 0;
          let fuerte = false;
          for (const t in e.fuertes) { const s = parecido(q, t); if (s > mejor) { mejor = s; fuerte = true; } if (mejor === 1) break; }
          if (fuerte) { for (const t in e.titulo) { if (parecido(q, t) >= 0.85) { enTitulo += pesos[i]; break; } } }
          if (mejor < 1) for (const t in e.debiles) { const s = parecido(q, t) * 0.25; if (s > mejor) { mejor = s; fuerte = false; } }
          if (fuerte && q !== 'celular') fuertesHalladas++;   // "celular" solo no dice de que tema se trata
          suma += mejor * pesos[i];
          if (mejor >= 0.8) cubiertas += pesos[i];
        });
        let cobertura = suma / total;
        let frase = false;
        e.frases.forEach(function (f) { if (conRelleno.indexOf(' ' + f + ' ') !== -1) frase = true; });
        if (frase) cobertura += 0.3;                       // la frase tal cual ("no carga") desempata
        cobertura += premioTitulo * enTitulo / total;     // y que las palabras esten en la pregunta principal
        if (!fuertesHalladas && !frase) cobertura = Math.min(cobertura, 0.2);   // solo coincide con el texto de la respuesta
        // cubre: que parte de la pregunta explica esta respuesta. "quien es tecnomovilshop" coincide con la frase
        // "quien es" del tecnico, pero "tecnomovilshop" no esta: cubre bajo = no es la respuesta a esa pregunta.
        return { k: e.k, puntaje: Math.round(cobertura * 100) / 100, frase: frase, cubre: Math.round(cubiertas / total * 100) / 100 };
      }).filter(function (r) { return r.puntaje > 0; }).sort(function (a, b) {
        return b.puntaje - a.puntaje || (a.k.orden || 100) - (b.k.orden || 100);
      });
      const p = res.length ? res[0].puntaje : 0;
      let nivel = p >= UMBRAL_SEGURO ? 'seguro' : p >= UMBRAL_DUDA ? 'duda' : 'ninguno';
      // Empate entre varios temas con una sola palabra general ("reparan"): mejor preguntar cual
      if (nivel === 'seguro' && !res[0].frase && res.length > 2 && res[2].puntaje >= p - 0.05) nivel = 'duda';
      return { nivel: nivel, lista: res.slice(0, 4), palabras: qs };
    }
    return { buscar: buscar, total: entradas.length };
  }
  const UMBRAL_SEGURO = 0.55;   // contesta de una vez
  const UMBRAL_DUDA = 0.3;      // pregunta "¿Te refieres a...?"

  // Mensajes que no son preguntas: saludo, gracias, despedida, "quiero hablar con una persona"
  const CORTESIA = /\b(chao|adios|bye|gracias|grax|thanks|muy amable|amable|agradezco|excelente|perfecto|genial|chevere|bacano|hola+|holi|ola|hey|hello|hi|saludos|buen|buena|buenas|buenos|dia|dias|tardes|noches|que tal|como estas|como esta|hasta luego|nos vemos)\b/g;
  const SALUDOS = /^(hola+|holi|buenas|buenos dias|buenas tardes|buenas noches|buen dia|hey|ola|saludos|que tal|como estas|como esta|hello|hi)( .*)?$/;
  // Charla de cortesia en frases completas ("¿que tal ha estado tu dia?", "como te ha ido", "como amaneciste"):
  // solo frases enteras, para no tocar preguntas reales ("estado de mi reparacion", "como va mi pedido")
  const CHARLA = /\b(como (te|le|les) (ha|han) ido|como (te|le|les) (va|fue)|como (vas|van|andas|anda)|como (has|ha|han) estado|(ha|has|han) estado (tu|su) dia|(tu|su) dia|como (amaneciste|amanecio|amaneces|amanecieron)|como (te|se) (encuentra|encuentras|encuentran)|espero (que )?(estes|este|esten|te encuentres|se encuentre) bien|quiubo|quibo|que mas|y (tu|usted|ustedes)|eres muy (amable|atento|atenta|chevere)|todo bien)\b/g;
  function intencion(texto) {
    const n = norm(texto);
    if (!n) return null;
    if (/\b(asesor|asesora|humano|persona real|una persona|alguien real|hablar con (alguien|davier|el tecnico|un tecnico|una persona|ustedes)|operador|agente)\b/.test(n)) return 'humano';
    const resto = palabras(n.replace(CHARLA, ' ').replace(CORTESIA, ' '));
    // "me pueden ayudar (con mi celular)", "tengo una pregunta", "necesito informacion": pide ayuda sin decir el tema
    const pideAyuda = /\b(ayuda|ayudar|ayudame|ayudarme|ayudan|colaborar|colaborarme|orientar|orientarme|pregunta|consulta|duda|dudas|inquietud|informacion|info)\b/.test(n);
    if (resto.length && !(pideAyuda && resto.every(function (w) { return w === 'celular'; }))) return null;
    if (/\b(gracias|grax|thanks|muy amable|te agradezco|excelente|perfecto|genial|chevere|bacano)\b/.test(n)) return 'gracias';
    if (/\b(chao|adios|hasta luego|nos vemos|bye)\b/.test(n)) return 'adios';
    if (pideAyuda) return 'ayuda';
    if (SALUDOS.test(n) || n.search(CHARLA) >= 0) return 'saludo';
    if (/^(si|sii+|claro|ok|okey|dale|listo|vale)$/.test(n)) return 'si';
    if (/^(no+|nop|nel)$/.test(n)) return 'no';
    return null;
  }

  // ¿Busca un producto de la tienda? ("tienen cargador tipo c", "cuanto vale el reloj")
  const COMPRA = /\b(tienen|tiene|tendran|venden|vende|hay|busco|buscando|necesito|quiero|quisiera|comprar|compro|consigo|disponible|disponibles|stock|precio|vale|valen|cuesta|cuestan)\b/;
  const TALLER = /\b(repar\w*|arregl\w*|cambi\w*|reemplaz\w*|dan\w*|roto|rota|partid\w*|quebr\w*|no (carga|prende|enciende|sirve|funciona)|mojad\w*|revision|diagnostico|garantia|servicio|falla\w*|desbloque\w*|liberar|formate\w*|software|instal\w*|cita|turno|agend\w*|vender|vendo|consign\w*|queja|reclamo|pqrs|resena|calific\w*|opinion|registr\w*|contrasena|cuenta|app|aplicacion|whatsapp|horario|direccion|factura|domicilio\w*|envio\w*|pago\w*|pagar|nequi|tarjeta|tecnico|datos)\b/;
  function esCompra(texto) { const n = norm(texto); return COMPRA.test(n) && !TALLER.test(n); }
  // Cuenta que el equipo tiene una falla sin decir cual ("mi celular no funciona", "tengo un problema con el celular")
  const FALLA = /\b(no (funciona|sirve|anda|trabaja)|danad[oa]|dano|malo|mala|falla|fallas|fallando|problema|problemas|averiad[oa])\b/;
  function esFalla(texto) { return FALLA.test(norm(texto)); }
  // Si busca un producto, se pregunta primero a la tienda; salvo que la frase sea claramente de otro tema
  const DE_TIENDA = { precio: 1, tienda: 1, comprar: 1, envios: 1 };
  function buscarEnTienda(texto, r) {
    if (!esCompra(texto)) return false;
    const mejor = r && r.lista[0];
    return !(r && r.nivel === 'seguro' && mejor.frase && !DE_TIENDA[mejor.k.clave]);
  }
  // Lo que se le pasa al buscador de la tienda: sin "tienen", "cuanto vale", etc.
  function textoProducto(texto) {
    return norm(texto).split(' ').filter(function (w) { return w && !RELLENO.has(w) && !COMPRA.test(w) && !/^(precio|cuanto|vale|valen)$/.test(w); }).join(' ');
  }

  const API = { crear: crear, intencion: intencion, esCompra: esCompra, esFalla: esFalla, buscarEnTienda: buscarEnTienda, textoProducto: textoProducto, norm: norm, palabras: palabras, parecido: parecido };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else raiz.DC_ASISTENTE_MOTOR = API;
})(typeof window !== 'undefined' ? window : this);
