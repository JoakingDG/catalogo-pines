/* Registro de visitas. Es opcional: si la persona no se registra, no se guarda ni se manda nada.
   Cada visita es un documento visitas/ID en Firebase. El ID es al azar y solo lo conoce este navegador;
   la lista completa solo la puede leer la cuenta dueña, desde panel.html (lo deciden las reglas de Firebase). */
(() => {
'use strict';
const SEXOS = {mujer: 'Mujer', hombre: 'Hombre', otro: 'Otro', nd: 'Prefiero no decirlo'};
// los menores de 13 no se registran; de 13 a 17 no se guarda el correo
const EDADES = {'-13': 'Menos de 13', '13-17': '13 a 17', '18-24': '18 a 24', '25-34': '25 a 34', '35-44': '35 a 44', '45-54': '45 a 54', '55+': '55 o más', nd: 'Prefiero no decirlo'};
const PERSONA = 'joaking-visitante', VISITA = 'joaking-visita'; // la persona queda en este navegador; la visita, solo en esta pestaña
const QUIETO = 60, CADA = 60; // segundos sin tocar nada para dejar de contar · cada cuánto se guarda

const $ = id => document.getElementById(id);
const leer = (donde, k) => { try { return JSON.parse(window[donde].getItem(k)); } catch (e) { return null; } };
const poner = (donde, k, v) => { try { v == null ? window[donde].removeItem(k) : window[donde].setItem(k, JSON.stringify(v)); } catch (e) {} };
const azar = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

let persona = leer('localStorage', PERSONA);   // {id, nombre, correo, sexo, edad, visitas: [ID]}
let visita = leer('sessionStorage', VISITA);   // {id, creada, segundos, lugares}, o 'no' si eligió entrar sin registrarse
if (!persona && visita !== 'no') visita = null;

/* ---------- guardar en Firebase ---------- */
// keepalive: el último guardado llega aunque se esté cerrando la página
const mandar = writes => fetch(Base.direccion(':commit'), {method: 'POST', keepalive: true, body: JSON.stringify({writes})});
const texto = stringValue => ({stringValue});
let guardado = -1, enCamino = false;
async function guardar() {
  if (!persona || !visita?.id || enCamino || visita.segundos === guardado) return;
  const v = visita, segundos = v.segundos, name = Base.nombre('visitas', v.id);
  const lugares = Object.fromEntries(Object.entries(v.lugares).map(([k, s]) => [k, Math.round(s)]).filter(([, s]) => s));
  const fields = {segundos: {integerValue: String(segundos)}, lugares: texto(JSON.stringify(lugares))};
  enCamino = true;
  try {
    const r = await mandar([v.creada
      ? {update: {name, fields}, updateMask: {fieldPaths: ['segundos', 'lugares']}, currentDocument: {exists: true}}
      : {update: {name, fields: {...fields, persona: texto(persona.id), nombre: texto(persona.nombre), correo: texto(persona.correo), sexo: texto(persona.sexo), edad: texto(persona.edad)}},
          updateTransforms: [{fieldPath: 'inicio', setToServerValue: 'REQUEST_TIME'}], currentDocument: {exists: false}}]);
    if (v !== visita) return; // se borró el registro mientras tanto
    if (r.ok) { v.creada = true; guardado = segundos; }
    else if (r.status === 409 && !v.creada) v.creada = true; // ya había llegado
    else if (r.status === 404 && v.creada) v.id = null; // la borraron desde el panel: esta visita no se registra más
    poner('sessionStorage', VISITA, v);
  } catch (e) { /* sin internet: se reintenta en el próximo guardado */ }
  finally { enCamino = false; }
}
function empezar() {
  visita = {id: azar(), creada: false, segundos: 0, lugares: {}};
  persona.visitas = [...(persona.visitas || []), visita.id].slice(-400);
  poner('localStorage', PERSONA, persona); poner('sessionStorage', VISITA, visita);
  guardado = -1; guardar();
}
async function borrar() {
  const ids = persona.visitas || [];
  if (ids.length && !(await mandar(ids.map(id => ({delete: Base.nombre('visitas', id)})))).ok) throw new Error();
  persona = null; visita = 'no';
  poner('localStorage', PERSONA, null); poner('sessionStorage', VISITA, 'no');
}

/* ---------- contar el tiempo ---------- */
let ultimoToque = Date.now();
for (const t of ['pointerdown', 'pointermove', 'keydown', 'scroll', 'wheel']) addEventListener(t, () => { ultimoToque = Date.now(); }, {passive: true, capture: true});
// dónde está mirando: el carrito, el pin abierto, o las secciones de los pines que se ven en pantalla
function mirando() {
  if ($('carrito').classList.contains('abierta')) return ['carrito'];
  if ($('ventana').open) return $('ventana').dataset.seccion ? [$('ventana').dataset.seccion] : [];
  const alto = innerHeight, vistas = [];
  for (const t of $('grilla').children) { const r = t.getBoundingClientRect(), y = (r.top + r.bottom) / 2; if (y > 0 && y < alto) vistas.push(t.dataset.seccion); }
  return vistas.length ? vistas : $('portada').getBoundingClientRect().bottom > alto / 2 ? ['portada'] : [];
}
setInterval(() => {
  if (!persona || !visita?.id || document.hidden || document.querySelector('#registro[open]') || Date.now() - ultimoToque > QUIETO * 1000) return;
  visita.segundos++;
  const lugares = mirando();
  // si se ven pines de varias secciones, el segundo se reparte. La sección +18 no se registra nunca
  for (const l of lugares) if (l !== 'adulto' && !l.startsWith('adulto/')) visita.lugares[l] = (visita.lugares[l] || 0) + 1 / lugares.length;
  poner('sessionStorage', VISITA, visita);
  if (visita.segundos % CADA === 0) guardar();
}, 1000);
document.addEventListener('visibilitychange', () => { if (document.hidden) guardar(); });

/* ---------- ventana ---------- */
const ventana = $('registro'), form = $('registro-form'), aviso = $('r-aviso');
const opciones = (id, lista) => $(id).append(new Option('Elegí', ''), ...Object.entries(lista).map(([v, t]) => new Option(t, v)));
opciones('r-sexo', SEXOS); opciones('r-edad', EDADES);
const sinRegistro = () => { if (!persona) { visita = 'no'; poner('sessionStorage', VISITA, 'no'); } };
const alCambiarEdad = () => {
  const e = $('r-edad').value, chico = e === '-13', menor = chico || e === '13-17';
  $('r-campo-correo').hidden = menor;
  if (menor) $('r-correo').value = '';
  $('r-registrar').disabled = chico;
  aviso.textContent = chico ? 'Si tenés menos de 13 años no guardamos tus datos. Podés ver el catálogo sin registrarte.' : '';
};
$('r-edad').addEventListener('change', alCambiarEdad);
$('r-saltar').addEventListener('click', () => ventana.close());
ventana.addEventListener('close', sinRegistro); // también con Escape
form.addEventListener('submit', e => {
  e.preventDefault();
  const falla = (id, t) => { aviso.textContent = t; $(id).focus(); };
  const nombre = $('r-nombre').value.trim().replace(/\s+/g, ' '), correo = $('r-correo').value.trim();
  if (!nombre) return falla('r-nombre', 'Escribí tu nombre.');
  if (!$('r-correo').checkValidity()) return falla('r-correo', 'Revisá el correo, o dejalo vacío.');
  if (!$('r-sexo').value) return falla('r-sexo', 'Elegí una opción en Sexo.');
  if (!$('r-edad').value) return falla('r-edad', 'Elegí una opción en Edad.');
  if (!$('r-acepto').checked) return falla('r-acepto', 'Marcá la casilla para registrarte, o entrá sin registrarte.');
  persona = {id: azar(), nombre, correo, sexo: $('r-sexo').value, edad: $('r-edad').value, visitas: []};
  empezar(); ventana.close();
});

/* el enlace «Mi registro» del pie: registrarse, o ver y borrar lo guardado */
const mio = $('mi-registro');
$('abrir-registro').addEventListener('click', () => {
  if (!persona) { abrirRegistro(); return; }
  const p = persona;
  $('mr-datos').textContent = [p.nombre, p.correo, 'Sexo: ' + SEXOS[p.sexo], 'Edad: ' + EDADES[p.edad]].filter(Boolean).join(' · ');
  $('mr-aviso').textContent = ''; $('mr-borrar').hidden = false;
  mio.showModal();
});
$('mr-cerrar').addEventListener('click', () => mio.close());
$('mr-borrar').addEventListener('click', async () => {
  $('mr-borrar').disabled = true; $('mr-aviso').textContent = 'Borrando…';
  try { await borrar(); $('mr-datos').textContent = ''; $('mr-aviso').textContent = 'Listo. Borramos tus datos y ya no registramos tus visitas.'; $('mr-borrar').hidden = true; }
  catch (e) { $('mr-aviso').textContent = 'No se pudo borrar. Revisá internet y probá de nuevo.'; }
  $('mr-borrar').disabled = false;
});
function abrirRegistro() { form.reset(); alCambiarEdad(); ventana.showModal(); }

/* ---------- arranque ---------- */
if (persona && visita !== 'no') { if (!visita?.id) empezar(); }
else if (!persona && visita !== 'no') {
  // aparece una sola vez, al llegar al catálogo
  new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { o.disconnect(); if (!document.querySelector('dialog[open]')) abrirRegistro(); } }, {rootMargin: '0px 0px -50% 0px'}).observe($('catalogo'));
}
window.Visitas = {nombre: () => persona?.nombre || ''};
})();
