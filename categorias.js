// =============================================
// DAVIERCELL - Diccionario de categorias (lo usan la tienda y "Vende con nosotros")
// 1) PALABRAS: como busca la gente cada subcategoria. La tienda las suma a la busqueda, asi
//    "bafle" encuentra los parlantes aunque el nombre del producto no diga "bafle".
//    La clave es el nombre de la subcategoria en minusculas y sin tildes, tal como esta en la base.
// 2) PISTAS y MARCAS: en "Vende con nosotros", adivinan la categoria y la marca de lo que el
//    cliente escribe ("iPhone 12" -> Celulares, Apple). Solo sugieren: el cliente confirma.
// No guarda nada ni se conecta a ningun lado.
// =============================================
window.DC_CATEGORIAS = (function () {
  'use strict';

  function norm(s) { return (s || '').toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim(); }

  const PALABRAS = {
    'celulares': 'celular, celulares, telefono celular, smartphone, movil',
    'tablets': 'tablet, tableta',
    'audifonos bluetooth': 'audifonos, audifono, inalambricos, earbuds, tws, bluetooth',
    'autoradios': 'autoradio, radio para carro, radio carro, estereo',
    'manos libres con cable': 'manos libres, audifonos con cable, audifonos, handsfree',
    'microfonos y megafonos': 'microfono, megafono, lavalier, solapa',
    'parlantes': 'parlante, bafle, bocina, altavoz, cabina, speaker',
    'radios': 'radio, radio am fm',
    'vinchas bluetooth': 'vincha, diadema, audifonos de diadema, headset, audifonos',
    'cargadores de carro': 'cargador, cargador de carro, cargador para carro',
    'cargadores de pared': 'cargador, adaptador, cubo, carga rapida',
    'pilas y baterias': 'pila, pilas, bateria, baterias, recargables',
    'power banks': 'power bank, powerbank, bateria externa, cargador portatil',
    'regletas y multipuertos': 'regleta, multitoma, extension, multipuerto',
    'cables 4 en 1': 'cable, cable multiple, cable 3 en 1',
    'cables lightning (iphone)': 'cable, cable iphone, lightning',
    'cables usb tipo c': 'cable, tipo c, usb c',
    'cables de audio y video': 'cable, hdmi, auxiliar, aux, rca',
    'cables de datos y carga': 'cable, cable usb, cable de datos',
    'cables micro usb (v8)': 'cable, micro usb, v8',
    'smartwatch': 'reloj, reloj inteligente, smart watch, smartband, banda inteligente',
    'accesorios de juego': 'gamer, videojuego, videojuegos',
    'consolas': 'consola, videojuego, videojuegos',
    'controles y volantes': 'control, mando, joystick, volante, gamepad',
    'cortapelos y barberas': 'cortapelo, barbera, maquina de cortar pelo, motilar',
    'planchas para el cabello': 'plancha, alisadora, plancha de pelo, rizadora',
    'rasuradoras y recortadoras': 'rasuradora, afeitadora, recortadora, patillera, trimmer',
    'accesorios de foto y video': 'foto, video, accesorio de camara',
    'aros y luces para foto y video': 'aro de luz, aro, luz led, ring light',
    'cintas led': 'cinta led, luces led, tira led',
    'camaras de accion': 'camara, camara deportiva',
    'linternas': 'linterna, lampara de mano',
    'linternas de cabeza': 'linterna, linterna de cabeza, lampara de cabeza, frontal',
    'luces para bicicleta y llantas': 'luz para bicicleta, bicicleta, luces de llanta',
    'lamparas y bombillos': 'lampara, bombillo, foco, luz',
    'selfie y tripodes': 'selfie, palo de selfie, tripode',
    'camaras y candados de seguridad': 'camara de seguridad, camara wifi, candado, seguridad',
    'memorias': 'memoria, micro sd, memoria usb, sd',
    'redes y wifi': 'router, wifi, repetidor, red',
    'soportes para celular': 'soporte, soporte celular, holder, base',
    'tv y antenas': 'tv box, antena, television, tdt',
    'teclados y mouse': 'teclado, mouse, raton',
    'telefonos y calculadoras': 'telefono fijo, telefono, calculadora',
    'basculas': 'bascula, gramera, peso',
    'cintas adhesivas': 'cinta, cinta adhesiva, cinta aislante',
    'encendedores': 'encendedor, yesquero',
    'masajeadores': 'masajeador, masaje',
    'mini ventiladores': 'ventilador, abanico, mini ventilador',
    'piscinas': 'piscina, inflable',
    'raquetas mata mosquitos': 'raqueta, mata mosquitos, zancudos'
  };

  // Nombres de modelos que delatan la subcategoria (de lo mas especifico a lo mas general)
  const PISTAS = [
    [/\b(galaxy tab|ipad|redmi pad|matepad|lenovo tab|tab [as]\d)/, 'tablets'],
    [/\b(galaxy watch|apple watch|huawei watch|amazfit|mi band|smart band|garmin)/, 'smartwatch'],
    [/\b(airpods|galaxy buds|redmi buds|buds)/, 'audifonos bluetooth'],
    [/\b(dualshock|dualsense|joycon|joy con)/, 'controles y volantes'],
    [/\b(playstation|ps[2345]|xbox|nintendo|switch)\b/, 'consolas'],
    [/\b(iphone|galaxy|redmi|poco|moto [a-z]\d*|motorola|xiaomi|huawei|honor|oppo|realme|tecno|spark|camon|infinix|zte|nokia|alcatel|pixel)\b/, 'celulares'],
    [/\bgopro\b/, 'camaras de accion'],
    [/\bjbl\b/, 'parlantes']
  ];

  const MARCAS = [
    ['Apple', /\b(apple|iphone|ipad|airpods)\b/], ['Samsung', /\b(samsung|galaxy)\b/], ['Xiaomi', /\b(xiaomi|redmi|poco|mi band)\b/],
    ['Motorola', /\b(motorola|moto [a-z]\d*)\b/], ['Huawei', /\b(huawei|matepad)\b/], ['Honor', /\bhonor\b/], ['Oppo', /\boppo\b/],
    ['Vivo', /\bvivo [a-z]?\d/], ['Realme', /\brealme\b/], ['Tecno', /\b(tecno|spark|camon)\b/], ['Infinix', /\binfinix\b/],
    ['ZTE', /\bzte\b/], ['Nokia', /\bnokia\b/], ['Alcatel', /\balcatel\b/], ['Google', /\bpixel\b/], ['Lenovo', /\blenovo\b/],
    ['Sony', /\b(sony|playstation|ps[2345]|dualshock|dualsense)\b/], ['Microsoft', /\bxbox\b/], ['Nintendo', /\b(nintendo|switch|joy ?con)\b/],
    ['JBL', /\bjbl\b/], ['Amazfit', /\bamazfit\b/], ['Garmin', /\bgarmin\b/], ['GoPro', /\bgopro\b/],
    ['Wahl', /\bwahl\b/], ['Remington', /\bremington\b/], ['Philips', /\bphilips\b/], ['Kemei', /\bkemei\b/], ['Gama', /\bgama\b/]
  ];

  // Marcas que se sugieren al escribir, segun la categoria principal
  const MARCAS_DE = {
    'celulares y tablets': ['Apple', 'Samsung', 'Xiaomi', 'Motorola', 'Huawei', 'Honor', 'Oppo', 'Vivo', 'Realme', 'Tecno', 'Infinix', 'ZTE', 'Nokia', 'Alcatel', 'Lenovo'],
    'audio': ['JBL', 'Sony', 'Samsung', 'Apple', 'Xiaomi', 'Lenovo', 'Bose', 'Skullcandy', 'Soundcore', 'Philips'],
    'relojes inteligentes': ['Apple', 'Samsung', 'Xiaomi', 'Amazfit', 'Huawei', 'Garmin'],
    'videojuegos': ['Sony', 'Microsoft', 'Nintendo', 'Logitech'],
    'cuidado personal': ['Wahl', 'Remington', 'Philips', 'Gama', 'Kemei'],
    'cargadores y energia': ['Samsung', 'Apple', 'Xiaomi', 'Anker', 'Baseus'],
    'cables': ['Samsung', 'Apple', 'Xiaomi', 'Anker', 'Baseus']
  };

  const ICONOS = {
    'celulares y tablets': 'fas fa-mobile-screen-button', 'audio': 'fas fa-headphones', 'cargadores y energia': 'fas fa-plug-circle-bolt',
    'cables': 'fas fa-plug', 'relojes inteligentes': 'fas fa-stopwatch', 'videojuegos': 'fas fa-gamepad', 'cuidado personal': 'fas fa-scissors',
    'iluminacion y fotografia': 'fas fa-lightbulb', 'tecnologia y accesorios': 'fas fa-microchip', 'hogar y variedades': 'fas fa-house-chimney'
  };

  // Fotos reales de cada categoria (productos de la propia tienda; la de celulares es de Pexels, licencia libre)
  const FOTOS = {
    'celulares y tablets': 'celulares', 'audio': 'audio', 'cargadores y energia': 'cargadores', 'cables': 'cables',
    'relojes inteligentes': 'relojes', 'videojuegos': 'videojuegos', 'cuidado personal': 'cuidado',
    'iluminacion y fotografia': 'iluminacion', 'tecnologia y accesorios': 'tecnologia', 'hogar y variedades': 'hogar', 'otro': 'otro'
  };

  return {
    norm: norm,
    foto: function (categoria) { const f = FOTOS[norm(categoria)]; return f ? '/img/vd-cat-' + f + '.webp' : ''; },
    palabras: function (subcategoria) { return PALABRAS[norm(subcategoria)] || ''; },
    pistas: PISTAS,
    marcas: MARCAS,
    marcasDe: function (categoria) { return MARCAS_DE[norm(categoria)] || []; },
    icono: function (categoria) { return ICONOS[norm(categoria)] || 'fas fa-box-open'; }
  };
})();
