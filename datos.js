/* Conexión con Firebase (Firestore): de acá salen la lista de pines y las fotos.
   La clave de abajo es pública, como en toda página con Firebase: quién puede modificar lo deciden las reglas del proyecto.
   Documentos: catalogo/actual (la lista, en JSON) · minis/FOTO y pines/FOTO (la foto chica y la grande) */
(() => {
'use strict';
const PROYECTO = 'catalogo-pines-fec77', CLAVE = 'AIzaSyCpyzf3JTCWBjVLd-dfNFELJnKrGM47zJQ';
const BASE = `projects/${PROYECTO}/databases/(default)/documents`, API = 'https://firestore.googleapis.com/v1/';
const direccion = (ruta = '') => `${API}${BASE}${ruta}?key=${CLAVE}`;
const nombre = (tipo, foto) => `${BASE}/${tipo}/${foto}`;

async function leer(ruta) {
  const r = await fetch(direccion(ruta), {cache: 'no-store'});
  if (!r.ok) throw Object.assign(new Error('Firestore ' + r.status), {status: r.status});
  return r.json();
}
const catalogo = async () => JSON.parse((await leer('/catalogo/actual')).fields.datos.stringValue);

// Cada foto tiene un nombre único y nunca cambia: una vez bajada queda guardada en el navegador y no se vuelve a pedir.
const ALMACEN = 'fotos-v1', listas = new Map();
async function bajar(tipo, foto) {
  const llave = `https://fotos.local/${tipo}/${encodeURIComponent(foto)}`;
  const almacen = await window.caches?.open(ALMACEN).catch(() => null);
  const guardada = await almacen?.match(llave).catch(() => null);
  if (guardada) return guardada.blob();
  const campo = (await leer(`/${tipo}/${encodeURIComponent(foto)}`)).fields.foto.bytesValue;
  const blob = new Blob([Uint8Array.from(atob(campo), c => c.charCodeAt(0))], {type: tipo === 'pines' && foto.endsWith('.webp') ? 'image/webp' : 'image/jpeg'});
  almacen?.put(llave, new Response(blob)).catch(() => {});
  return blob;
}
// tipo: 'minis' o 'pines'. Devuelve una dirección para usar en <img>
function foto(tipo, archivo) {
  const k = tipo + '/' + archivo;
  if (!listas.has(k)) {
    const p = bajar(tipo, archivo).then(b => URL.createObjectURL(b));
    listas.set(k, p);
    p.catch(() => listas.delete(k));
  }
  return listas.get(k);
}
const config = {apiKey: CLAVE, authDomain: PROYECTO + '.firebaseapp.com', projectId: PROYECTO, appId: '1:80268359870:web:6d7a60184cd208ef1886ef'};
window.Base = {catalogo, foto, direccion, nombre, config};
})();
