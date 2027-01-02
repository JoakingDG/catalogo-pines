/* Pestaña «Visitas» del panel: quiénes se registraron, cuánto tiempo estuvieron y en qué secciones. Solo lectura y borrado. */
(() => {
'use strict';
const {api, h, boton, confirmar, secciones} = window.Panel;
const SEXOS = {mujer: 'Mujer', hombre: 'Hombre', otro: 'Otro', nd: 'No lo dijo'};
const EDADES = {'13-17': '13 a 17', '18-24': '18 a 24', '25-34': '25 a 34', '35-44': '35 a 44', '45-54': '45 a 54', '55+': '55 o más', nd: 'No lo dijo'};
const MAXIMO = 2000, DIA = 864e5, GUARDAR_DIAS = 365; // pasado un año se borran: así lo dice privacidad.html
const $ = id => document.getElementById(id);
const decir = (t, mal) => { $('v-estado').textContent = t; $('v-estado').classList.toggle('mal', !!mal); };
const fecha = new Intl.DateTimeFormat('es-AR', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
const tiempo = s => s < 60 ? Math.round(s) + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
const num = n => Number.isFinite(n) && n > 0 ? n : 0;

/* ---------- Firebase ---------- */
const filtro = (campo, op, value) => ({fieldFilter: {field: {fieldPath: campo}, op, value}});
const dia = ms => ({timestampValue: new Date(ms).toISOString()});
async function consultar(where, limit, orden) {
  const r = await api(':runQuery', {method: 'POST', body: {structuredQuery: {from: [{collectionId: 'visitas'}], where, limit, ...(orden && {orderBy: [{field: {fieldPath: 'inicio'}, direction: orden}]})}}});
  return r.filter(x => x.document).map(x => x.document);
}
async function borrarTodas(where) {
  for (let docs; (docs = await consultar(where, 400)).length;) {
    await api(':commit', {method: 'POST', body: {writes: docs.map(d => ({delete: d.name}))}});
    if (docs.length < 400) break;
  }
}
// los datos los escribe el navegador de cada visitante: se revisan antes de usarlos
function leer({fields: f}) {
  const t = k => f[k]?.stringValue || '';
  let lugares = {};
  try { lugares = JSON.parse(t('lugares')) || {}; } catch (e) {}
  return {persona: t('persona'), nombre: t('nombre'), correo: t('correo'), sexo: t('sexo') in SEXOS ? t('sexo') : 'nd', edad: t('edad') in EDADES ? t('edad') : 'nd',
    inicio: Date.parse(f.inicio?.timestampValue), segundos: num(Number(f.segundos?.integerValue)), lugares};
}

/* ---------- dibujo ---------- */
const ficha = (valor, t) => h('div', {class: 'ficha'}, h('b', {}, valor), h('span', {class: 'hint'}, t));
function barras(filas, decirValor) {
  const mayor = Math.max(1, ...filas.map(f => f[1]));
  return h('div', {role: 'list'}, filas.map(([t, n]) => {
    const i = h('i'); i.style.width = n / mayor * 100 + '%'; // por código: el panel no admite estilos escritos en el HTML
    return h('div', {class: 'barra', role: 'listitem'}, h('span', {}, t), h('span', {class: 'carril', 'aria-hidden': 'true'}, i), h('span', {class: 'valor'}, decirValor(n)));
  }));
}
const cuadro = (t, ...x) => h('section', {class: 'cuadro'}, h('h2', {}, t), ...x);

function dibujar(visitas) {
  const personas = new Map();
  for (const v of visitas) { // vienen de la más nueva a la más vieja: los datos de la persona son los de su última visita
    const p = personas.get(v.persona) || {...v, visitas: 0, total: 0, suma: {}};
    p.visitas++; p.total += v.segundos;
    for (const [l, s] of Object.entries(v.lugares)) p.suma[l] = (p.suma[l] || 0) + num(s);
    personas.set(v.persona, p);
  }
  const gente = [...personas.values()], total = visitas.reduce((t, v) => t + v.segundos, 0);
  // todas las secciones que hoy tienen pines aparecen, aunque nadie las haya mirado. Un lugar desconocido se descarta
  const nombres = new Map([['portada', 'Portada'], ['carrito', 'Carrito'], ...secciones().filter(([s]) => s.split('/')[0] !== 'adulto')]);
  const lugares = [...nombres].map(([s, t]) => [t, gente.reduce((n, p) => n + (p.suma[s] || 0), 0)]).sort((a, b) => b[1] - a[1]);
  const contar = (lista, k) => Object.entries(lista).map(([v, t]) => [t, gente.filter(p => p[k] === v).length]);
  const favorita = p => { const [s] = Object.entries(p.suma).filter(([l]) => nombres.has(l)).sort((a, b) => b[1] - a[1])[0] || []; return s && nombres.get(s); };
  $('v-datos').replaceChildren(
    h('div', {class: 'fichas'}, ficha(gente.length, gente.length === 1 ? 'persona' : 'personas'), ficha(visitas.length, visitas.length === 1 ? 'visita' : 'visitas'), ficha(tiempo(total / visitas.length), 'por visita, en promedio')),
    cuadro('Dónde estuvieron más y menos tiempo', h('p', {class: 'hint'}, 'De más a menos, sumando a todas las personas.'), barras(lugares, tiempo)),
    h('div', {class: 'pares'}, cuadro('Sexo', h('p', {class: 'hint'}, 'Cantidad de personas'), barras(contar(SEXOS, 'sexo'), String)), cuadro('Edad', h('p', {class: 'hint'}, 'Cantidad de personas'), barras(contar(EDADES, 'edad'), String))),
    cuadro('Quiénes entraron', gente.map(p => h('div', {class: 'linea persona'},
      h('div', {class: 'grow'}, h('b', {}, p.nombre), p.correo && h('span', {class: 'hint'}, p.correo),
        h('span', {class: 'hint'}, `${SEXOS[p.sexo]} · ${EDADES[p.edad]}`),
        h('span', {class: 'hint'}, `${p.visitas === 1 ? '1 visita' : p.visitas + ' visitas'} · ${tiempo(p.total)} en total · última: ${fecha.format(p.inicio)}`),
        favorita(p) && h('span', {class: 'hint'}, 'Lo que más miró: ' + favorita(p))),
      boton('g', 'Borrar', () => confirmar(`¿Borrar a ${p.nombre}?`, 'Se borran sus datos y todas sus visitas. No se puede deshacer.', 'Borrar', async () => {
        decir('Borrando…');
        try { await borrarTodas(filtro('persona', 'EQUAL', {stringValue: p.persona})); await abrir(); } catch (e) { decir(e.message, true); }
      }), {'aria-label': 'Borrar a ' + p.nombre})))));
}

let turno = 0;
async function abrir() {
  const mio = ++turno, ahora = Date.now();
  decir('Cargando las visitas…'); $('v-datos').replaceChildren();
  try {
    await borrarTodas(filtro('inicio', 'LESS_THAN', dia(ahora - GUARDAR_DIAS * DIA)));
    const docs = await consultar(filtro('inicio', 'GREATER_THAN_OR_EQUAL', dia(ahora - $('v-periodo').value * DIA)), MAXIMO, 'DESCENDING');
    if (mio !== turno) return; // se eligió otro período mientras cargaba
    decir(docs.length === MAXIMO ? `Se muestran las últimas ${MAXIMO} visitas.` : docs.length ? '' : 'Todavía no se registró nadie en este período.');
    if (docs.length) dibujar(docs.map(leer));
  } catch (e) { if (mio === turno) decir(e.status === 403 ? 'Firebase todavía no permite guardar ni ver visitas. Falta agregar la regla de visitas.' : e.message, true); }
}
$('v-periodo').addEventListener('change', abrir);
window.Panel.abrirVisitas = abrir;
})();
