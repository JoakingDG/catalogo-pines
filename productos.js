/* LISTA DE PRODUCTOS Y PRECIOS
   categoria: anime, mangas, comics, peliculas, series, famosos o adulto (+18, pide confirmar la edad)
   medidas:   38, 55 y/o 75
   foto:      nombre del archivo en img/pines, distinto para cada pin (la miniatura va en img/mini con el mismo nombre y .jpg) */
window.CATALOGO = {
  whatsapp: '5493705404735',

  precios: {
    38: {ahora: 1500, antes: 1900},
    55: {ahora: 1800, antes: 2400},
    75: {ahora: 2200, antes: 3300},
  },

  productos: [
    {nombre: 'Itadori',     categoria: 'anime',  medidas: [38],         foto: 'itadori.webp'},
    {nombre: 'Gohan SSJ1',  categoria: 'anime',  medidas: [38, 55, 75], foto: 'gohan-ssj1.webp'},
    {nombre: 'Goku SSJ1',   categoria: 'anime',  medidas: [38, 55, 75], foto: 'goku-ssj1.webp'},
    {nombre: 'Trunks SSJ1', categoria: 'anime',  medidas: [38, 55, 75], foto: 'trunks-ssj1.webp'},
    {nombre: 'Vegeta SSJ1', categoria: 'anime',  medidas: [38, 55, 75], foto: 'vegeta-ssj1.webp'},
    {nombre: 'Loona',       categoria: 'series', medidas: [38, 55, 75], foto: 'loona.webp'},
    {nombre: 'Octavia',     categoria: 'series', medidas: [38, 55, 75], foto: 'octavia.webp'},
    {nombre: 'Stolas',      categoria: 'series', medidas: [38, 55, 75], foto: 'stolas.webp'},
  ],
};
