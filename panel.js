/* Panel para agregar, modificar y eliminar pines. Guarda directo en GitHub, todo junto en un solo cambio. */
(() => {
'use strict';
const REPO = 'JoakingDG/catalogo-pines', RAMA = 'main';
const CATS = {anime: 'Anime', mangas: 'Manga', comics: 'Comic', peliculas: 'Películas', series: 'Serie', famosos: 'Famosos', adulto: '+18'};
const MEDIDAS = {38: 'Chico', 55: 'Mediano', 75: 'Grande'};
const LADO = 1000, LADO_MINI = 480;

const $ = id => document.getElementById(id);
const h = (tag, attrs, ...hijos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...hijos.flat().filter(x => x != null && x !== false));
  return e;
};
const boton = (clase, texto, onclick, attrs) => h('button', {class: 'btn ' + clase, type: 'button', onclick, ...attrs}, texto);
const nombreMini = foto => foto.replace(/\.\w+$/, '.jpg');

/* ---------- clave ---------- */
const LLAVE = 'joaking-panel-clave';
let clave = '';
const almacen = tipo => { try { return window[tipo]; } catch (e) { return null; } };
const leerClave = () => almacen('localStorage')?.getItem(LLAVE) || almacen('sessionStorage')?.getItem(LLAVE) || '';
const borrarClave = () => { for (const t of ['localStorage', 'sessionStorage']) almacen(t)?.removeItem(LLAVE); clave = ''; };

/* ---------- GitHub ---------- */
async function api(ruta, {method = 'GET', body, texto} = {}) {
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${REPO}/${ruta}`, {
      method, cache: 'no-store', body: body && JSON.stringify(body),
      headers: {Authorization: 'Bearer ' + clave, Accept: texto ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'},
    });
  } catch (e) { throw new Error('No hay conexión con GitHub. Revisá internet y probá de nuevo.'); }
  if (r.ok) return texto ? r.text() : r.json();
  const limite = r.status === 429 || (r.status === 403 && (r.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(await r.text())));
  const error = new Error(
    r.status === 401 ? 'La clave no es válida o ya venció. Creá una nueva.'
    : limite ? 'GitHub pide esperar un rato. En unos minutos tocá Publicar de nuevo: sigue desde donde quedó.'
    : r.status === 403 || r.status === 404 ? 'La clave no tiene permiso para este catálogo. Revisá que tenga marcado catalogo-pines y Contents: Read and write.'
    : `GitHub respondió con un error (${r.status}). Probá de nuevo en unos minutos.`);
  error.status = r.status;
  throw error;
}

/* ---------- datos ---------- */
let base, datos, pines = [], fotosNuevas = new Map(), elegidos = new Set(), ocupado = false;
// elegidos: pines marcados con la casilla
// base: lo publicado · pines: lo que se ve en el panel · fotosNuevas: archivo → {grande, mini, url}

function leerCatalogo(texto) {
  const inicio = texto.indexOf('{', texto.indexOf('window.CATALOGO'));
  try {
    const d = JSON.parse(texto.slice(inicio, texto.lastIndexOf('}') + 1));
    if (Array.isArray(d.productos)) return d;
  } catch (e) {}
  throw new Error('No se pudo leer la lista de pines (productos.js).');
}
function escribirCatalogo(texto, d) {
  const comentario = texto.slice(0, texto.indexOf('window.CATALOGO'));
  const {productos, ...resto} = d;
  return comentario + 'window.CATALOGO = {\n' + Object.entries(resto).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)},\n`).join('')
    + '"productos": [\n' + productos.map(p => JSON.stringify(p)).join(',\n') + '\n]\n};\n';
}
async function cargar() {
  const commit = (await api('git/ref/heads/' + RAMA)).object.sha;
  const [texto, info] = await Promise.all([api('contents/productos.js?ref=' + commit, {texto: true}), api('git/commits/' + commit)]);
  const arbol = await api(`git/trees/${info.tree.sha}?recursive=1`);
  datos = leerCatalogo(texto);
  base = {commit, texto, arbol: info.tree.sha, rutas: new Set(arbol.tree.map(x => x.path)), productos: datos.productos};
  pines = datos.productos.map((p, i) => ({...p, origen: i}));
  elegidos.clear();
}

const simple = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const limpio = ({nombre, categoria, subcategoria, medidas, foto}) => ({nombre, categoria, subcategoria: subcategoria || undefined, medidas, foto});
const cambio = p => p.origen === undefined ? 'Nuevo' : JSON.stringify(limpio(p)) !== JSON.stringify(limpio(base.productos[p.origen])) ? 'Modificado' : '';
const cantidadDeCambios = () => pines.filter(cambio).length + base.productos.length - pines.filter(p => p.origen !== undefined).length;

/* ---------- fotos ---------- */
async function prepararFoto(archivo) {
  let img;
  try { img = await createImageBitmap(archivo); }
  catch (e) { throw new Error('No se pudo abrir esa foto. Usá una imagen JPG, PNG o WEBP.'); }
  // recorte cuadrado centrado sobre fondo blanco, sin agrandar las fotos chicas
  const corte = Math.min(img.width, img.height);
  const hacer = lado => new Promise((ok, mal) => {
    const c = h('canvas', {width: lado, height: lado}), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, lado, lado);
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, (img.width - corte) / 2, (img.height - corte) / 2, corte, corte, 0, 0, lado, lado);
    c.toBlob(b => b ? ok(b) : mal(new Error('No se pudo preparar la foto. Probá con otra.')), 'image/jpeg', .87);
  });
  const [grande, mini] = [await hacer(Math.min(LADO, corte)), await hacer(LADO_MINI)];
  img.close();
  return {grande, mini, url: URL.createObjectURL(mini), chica: corte < 480};
}
const base64 = blob => new Promise((ok, mal) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => mal(new Error('No se pudo leer la foto.'));
  r.readAsDataURL(blob);
});
let numero = 0;
function nombreArchivo(nombre) {
  const s = simple(nombre).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'pin';
  // cada foto lleva un nombre único, así nadie sigue viendo la anterior guardada en su navegador
  return `${s}-${Date.now().toString(36)}${(numero++).toString(36)}.jpg`;
}
// "Son Goku.jpg" sirve como nombre del pin; "descarga (3).jpg" o "IMG_2031.jpg" no
function nombreSugerido(archivo) {
  const n = archivo.replace(/\.\w+$/, '').replace(/[_\s]+/g, ' ').trim();
  return /^[\p{L}][\p{L}\s.'-]{1,39}( \d{1,2})?$/u.test(n) && !/^(descarga|download|images?|imagen|img|foto|photo|captura|screenshot|whatsapp|unnamed|sin t[ií]tulo)/i.test(n) ? n : '';
}
const urlFoto = foto => fotosNuevas.get(foto)?.url || `https://raw.githubusercontent.com/${REPO}/${base.commit}/img/mini/${encodeURIComponent(nombreMini(foto))}`;
function imagen(src, alt) {
  const i = h('img', {src, alt, decoding: 'async'});
  i.addEventListener('error', () => i.replaceWith(h('div', {class: 'ph'}, 'Sin foto')), {once: true});
  return i;
}

/* ---------- pantalla ---------- */
function decir(texto, mal) { $('estado').textContent = texto; $('estado').classList.toggle('mal', !!mal); }
const visibles = () => { const b = simple($('filtro').value); return pines.filter(p => simple(`${p.nombre} ${CATS[p.categoria]} ${p.subcategoria || ''}`).includes(b)); };
function dibujar() {
  const lista = visibles();
  $('lista').replaceChildren(...lista.map(p => {
    const marca = h('input', {type: 'checkbox', 'aria-label': 'Seleccionar ' + p.nombre, disabled: ocupado, onchange: () => { marca.checked ? elegidos.add(p) : elegidos.delete(p); dibujarSeleccion(); }});
    marca.checked = elegidos.has(p);
    return h('div', {class: 'linea fila'}, h('label', {class: 'marca'}, marca),
      h('div', {class: 'thumb foto'}, imagen(urlFoto(p.foto), '')),
      h('div', {class: 'grow'}, h('b', {}, p.nombre), h('span', {class: 'hint'}, `${[CATS[p.categoria] || p.categoria, p.subcategoria].filter(Boolean).join(' · ')} · ${p.medidas.join(', ')} mm`),
        cambio(p) && h('div', {}, h('span', {class: 'nota'}, cambio(p) + ', sin publicar'))),
      h('div', {class: 'botones'},
        boton('y', 'Modificar', () => editar([p]), {'aria-label': 'Modificar ' + p.nombre, disabled: ocupado}),
        boton('g', 'Eliminar', () => eliminar([p]), {'aria-label': 'Eliminar ' + p.nombre, disabled: ocupado})));
  }));
  if (!lista.length) $('lista').append(h('p', {class: 'estado'}, pines.length ? 'Ningún pin coincide con la búsqueda.' : 'No hay pines en el catálogo.'));
  const n = cantidadDeCambios();
  $('pendientes').hidden = !n;
  $('cuantos').textContent = n === 1 ? '1 cambio sin publicar' : n + ' cambios sin publicar';
  for (const id of ['agregar', 'salir', 'descartar', 'publicar', 'todos', 'modificar-varios', 'eliminar-varios']) $(id).disabled = ocupado;
  dibujarSeleccion();
}
function dibujarSeleccion() {
  const lista = visibles(), n = elegidos.size, marcados = lista.filter(p => elegidos.has(p)).length;
  $('todos').checked = !!lista.length && marcados === lista.length;
  $('todos').indeterminate = marcados > 0 && marcados < lista.length;
  $('elegidos').textContent = n ? (n === 1 ? '1 seleccionado' : n + ' seleccionados') : 'Seleccionar todos';
  $('acciones').hidden = !n;
}

const ventana = $('ventana');
function abrir(...contenido) { ventana.replaceChildren(...contenido); if (!ventana.open) ventana.showModal(); ventana.scrollTop = 0; }
const cerrar = () => ventana.close();
const titulo = t => h('h2', {id: 'ventana-titulo'}, t);
function confirmar(pregunta, texto, accion, hacer) {
  abrir(titulo(pregunta), h('p', {}, texto), h('div', {class: 'acts'}, boton('g', 'Cancelar', cerrar), boton('c', accion, () => { cerrar(); hacer(); })));
}

const MAX_FOTOS = 60;
async function agregar(archivos) {
  if (!archivos.length) return;
  const items = [], fallidas = [];
  ocupado = true; dibujar();
  for (const [i, a] of archivos.slice(0, MAX_FOTOS).entries()) {
    decir(`Preparando foto ${i + 1} de ${Math.min(archivos.length, MAX_FOTOS)}…`);
    try { items.push({nombre: nombreSugerido(a.name), categoria: 'anime', medidas: [38, 55, 75], nueva: await prepararFoto(a)}); }
    catch (e) { fallidas.push(a.name); }
  }
  ocupado = false; dibujar();
  const avisos = [
    fallidas.length && `No se pudieron abrir: ${fallidas.join(', ')}. Usá JPG, PNG o WEBP.`,
    archivos.length > MAX_FOTOS && `Se cargaron las primeras ${MAX_FOTOS} fotos. Publicá estas y después seguí con las demás.`,
  ].filter(Boolean).join(' ');
  decir(avisos, !!avisos);
  if (items.length) editar(items, true);
}

// si todos los pines comparten el valor lo devuelve; si no, undefined
const comun = (items, f) => items.every(p => f(p) === f(items[0])) ? f(items[0]) : undefined;
const subsDe = c => [...new Set([...(datos.subcategorias?.[c] || []), ...pines.filter(p => p.categoria === c && p.subcategoria).map(p => p.subcategoria)])].sort((a, b) => a.localeCompare(b, 'es'));

// Una sola ventana para agregar o modificar uno o varios pines: cada uno con su foto y nombre, y abajo lo que comparten.
function editar(items, sonNuevos) {
  const uno = items.length === 1;
  let filas = [], cargando = 0;
  const error = h('p', {class: 'error', role: 'alert'});
  const guardar = h('button', {class: 'btn c', type: 'submit'}, 'Listo');
  const encabezado = titulo('');
  const contar = () => { encabezado.textContent = `${sonNuevos ? 'Agregar' : 'Modificar'} ${filas.length === 1 ? (sonNuevos ? 'un pin' : 'pin') : filas.length + ' pines'}`; };

  const crearFila = p => {
    const f = {p, nueva: p.nueva || null};
    f.nombre = h('input', {type: 'text', maxlength: 60, autocomplete: 'off', placeholder: 'Nombre del pin', 'aria-label': 'Nombre del pin'});
    f.nombre.value = p.nombre;
    const vista = h('div', {class: 'thumb'}, imagen(f.nueva?.url || urlFoto(p.foto), ''));
    const chica = h('span', {class: 'hint'}, f.nueva?.chica ? 'Foto chica: puede verse borrosa.' : '');
    const archivo = h('input', {type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
      if (!archivo.files[0]) return;
      error.textContent = ''; cargando++; guardar.disabled = true; cambiar.disabled = true;
      try {
        f.nueva = await prepararFoto(archivo.files[0]);
        vista.replaceChildren(imagen(f.nueva.url, ''));
        chica.textContent = f.nueva.chica ? 'Foto chica: puede verse borrosa.' : '';
      } catch (e) { error.textContent = e.message; }
      finally { archivo.value = ''; cambiar.disabled = false; guardar.disabled = --cargando > 0; }
    }});
    const cambiar = h('button', {class: 'mini-btn', type: 'button', onclick: () => archivo.click()}, 'Cambiar foto');
    const quitar = sonNuevos && !uno && h('button', {class: 'mini-btn', type: 'button', onclick: () => {
      filas = filas.filter(x => x !== f); f.el.remove(); contar(); if (!filas.length) cerrar();
    }}, 'Quitar');
    f.el = h('div', {class: 'linea pin' + (uno ? ' solo' : '')}, vista, h('div', {class: 'grow'}, f.nombre, h('div', {class: 'tildes'}, cambiar, quitar), chica, archivo));
    return f;
  };
  filas = items.map(crearFila);

  const catComun = comun(items, p => p.categoria), subComun = comun(items, p => p.subcategoria || '');
  const opcion = (v, t) => h('option', {value: v}, t);
  const categoria = h('select', {id: 'p-categoria'}, catComun === undefined && opcion('', 'Varias (no cambiar)'), Object.entries(CATS).map(([k, v]) => opcion(k, v)));
  categoria.value = catComun ?? '';
  const sub = h('select', {id: 'p-sub'}), subNueva = h('input', {type: 'text', maxlength: 40, autocomplete: 'off', placeholder: 'Nombre de la subcategoría', 'aria-label': 'Nombre de la subcategoría nueva'});
  const campoSub = h('div', {class: 'field'}, h('label', {for: 'p-sub'}, 'Subcategoría'), sub, h('div', {class: 'nueva-sub'}, subNueva));
  const verNueva = () => { subNueva.parentNode.hidden = sub.value !== '+'; };
  const armarSub = () => {
    const c = categoria.value;
    campoSub.hidden = !c || !datos.subcategorias?.[c];
    const mezcla = c === catComun && subComun === undefined;
    sub.replaceChildren(...(mezcla ? [opcion('=', 'Varias (no cambiar)')] : []), opcion('', 'Sin subcategoría'), ...(c ? subsDe(c).map(s => opcion('s:' + s, s)) : []), opcion('+', 'Crear una nueva…'));
    sub.value = mezcla ? '=' : c === catComun && subComun ? 's:' + subComun : '';
    verNueva();
  };
  categoria.addEventListener('change', armarSub);
  sub.addEventListener('change', () => { verNueva(); if (sub.value === '+') subNueva.focus(); });
  armarSub();

  const medidas = Object.entries(MEDIDAS).map(([m, t]) => {
    const c = h('input', {type: 'checkbox', value: m}), tiene = comun(items, p => p.medidas.includes(Number(m)));
    c.checked = !!tiene; c.indeterminate = tiene === undefined;
    return {m: Number(m), c, el: h('label', {class: 'tilde'}, c, `${t} (${m} mm)`)};
  });
  const mezclaMedidas = medidas.some(x => x.c.indeterminate);

  const form = h('form', {novalidate: true, onsubmit: e => {
    e.preventDefault();
    const nombres = filas.map(f => f.nombre.value.trim().replace(/\s+/g, ' ')), falta = nombres.indexOf('');
    if (falta >= 0) { error.textContent = 'Falta escribir un nombre.'; filas[falta].nombre.focus(); return; }
    const nuevasMedidas = filas.map(f => medidas.filter(x => x.c.indeterminate ? f.p.medidas.includes(x.m) : x.c.checked).map(x => x.m));
    if (nuevasMedidas.some(x => !x.length)) { error.textContent = uno ? 'Marcá al menos una medida.' : 'Cada pin tiene que quedar con al menos una medida.'; return; }
    let s = campoSub.hidden ? '' : sub.value.replace(/^s:/, '');
    if (!campoSub.hidden && sub.value === '+') {
      const escrita = subNueva.value.trim().replace(/\s+/g, ' ');
      if (!escrita) { error.textContent = 'Escribí el nombre de la subcategoría.'; subNueva.focus(); return; }
      s = subsDe(categoria.value).find(x => simple(x) === simple(escrita)); // si ya existe, usa esa
      if (!s) { s = escrita; datos.subcategorias[categoria.value].push(s); }
    }
    filas.forEach(({p, nueva}, i) => {
      const conservarSub = !categoria.value || (!campoSub.hidden && sub.value === '=');
      const cambios = {nombre: nombres[i], categoria: categoria.value || p.categoria, subcategoria: conservarSub ? p.subcategoria : s, medidas: nuevasMedidas[i]};
      if (nueva) { cambios.foto = nombreArchivo(nombres[i]); fotosNuevas.set(cambios.foto, nueva); }
      if (sonNuevos) pines.push(cambios); else Object.assign(p, cambios);
    });
    elegidos.clear(); $('filtro').value = '';
    cerrar(); decir(''); dibujar();
  }}, h('div', {}, filas.map(f => f.el)),
    !uno && h('p', {class: 'hint'}, 'Lo que elijas acá abajo se aplica a todos los pines de la lista.'),
    h('div', {class: 'field'}, h('label', {for: 'p-categoria'}, 'Categoría'), categoria), campoSub,
    h('fieldset', {class: 'field'}, h('legend', {class: 'rotulo'}, 'Medidas disponibles'), h('div', {class: 'tildes'}, medidas.map(x => x.el)),
      mezclaMedidas && h('p', {class: 'hint'}, 'El guion indica que solo algunos pines tienen esa medida. Si no lo tocás, queda como está.')),
    error, h('div', {class: 'acts fijo'}, boton('g', 'Cancelar', cerrar), guardar));
  contar();
  abrir(encabezado, form);
}
function eliminar(lista) {
  confirmar(lista.length === 1 ? `¿Eliminar ${lista[0].nombre}?` : `¿Eliminar ${lista.length} pines?`,
    (lista.length > 1 ? lista.map(p => p.nombre).join(', ') + '. ' : '') + 'Se quitan del catálogo cuando publiques los cambios. Hasta entonces podés recuperarlos con Descartar.', 'Eliminar',
    () => { pines = pines.filter(x => !lista.includes(x)); lista.forEach(p => elegidos.delete(p)); decir(''); dibujar(); });
}

async function publicar() {
  ocupado = true; dibujar(); decir('Publicando… No cierres esta página.');
  try {
    const productos = pines.map(limpio), usadas = new Set(productos.map(p => p.foto));
    const texto = escribirCatalogo(base.texto, {...datos, productos});
    const arbol = [{path: 'productos.js', mode: '100644', type: 'blob', content: texto}];
    const rutas = foto => ['img/pines/' + foto, 'img/mini/' + nombreMini(foto)];
    const porSubir = [...usadas].filter(f => fotosNuevas.has(f) && !base.rutas.has('img/pines/' + f));
    const pausa = porSubir.length > 20 ? 1000 : 0; // con muchas fotos, GitHub pide no mandar más de un archivo por segundo
    for (const foto of usadas) {
      const f = fotosNuevas.get(foto);
      if (!f || base.rutas.has('img/pines/' + foto)) continue;
      const [grande, mini] = rutas(foto);
      decir(`Subiendo foto ${porSubir.indexOf(foto) + 1} de ${porSubir.length}… No cierres esta página.`);
      f.subidas ??= {}; // si algo falla a mitad de camino, lo ya subido no se repite
      for (const [path, blob] of [[grande, f.grande], [mini, f.mini]]) {
        if (!f.subidas[path]) {
          f.subidas[path] = (await api('git/blobs', {method: 'POST', body: {content: await base64(blob), encoding: 'base64'}})).sha;
          if (pausa) await new Promise(r => setTimeout(r, pausa));
        }
        arbol.push({path, mode: '100644', type: 'blob', sha: f.subidas[path]});
      }
    }
    const enUso = new Set([...usadas].flatMap(rutas));
    for (const path of new Set(base.productos.flatMap(p => rutas(p.foto)))) {
      if (!enUso.has(path) && base.rutas.has(path)) arbol.push({path, mode: '100644', type: 'blob', sha: null});
    }
    const {sha: tree} = await api('git/trees', {method: 'POST', body: {base_tree: base.arbol, tree: arbol}});
    const {sha: commit} = await api('git/commits', {method: 'POST', body: {message: 'Actualizar pines desde el panel', tree, parents: [base.commit]}});
    try { await api('git/refs/heads/' + RAMA, {method: 'PATCH', body: {sha: commit, force: false}}); }
    catch (e) { throw e.status === 409 || e.status === 422 ? new Error('El catálogo se modificó desde otro lugar mientras editabas. Tocá Descartar para traer la versión nueva y repetí tus cambios.') : e; }

    const nuevas = new Set(base.rutas);
    for (const x of arbol) x.sha === null ? nuevas.delete(x.path) : nuevas.add(x.path);
    base = {commit, texto, arbol: tree, rutas: nuevas, productos};
    datos = {...datos, productos};
    pines = productos.map((p, i) => ({...p, origen: i}));
    elegidos.clear();
    decir('¡Publicado! El catálogo se actualiza en unos minutos.');
  } catch (e) { decir(e.message + ' Los cambios todavía no se publicaron.', true); }
  finally { ocupado = false; dibujar(); }
}

/* ---------- entrada ---------- */
function mostrarEntrada() { $('editor').hidden = $('pendientes').hidden = true; $('entrada').hidden = false; }
async function entrar() {
  decir('Cargando el catálogo…');
  $('entrada').querySelector('[type=submit]').disabled = true;
  try {
    await cargar();
    $('entrada').hidden = true; $('editor').hidden = false; $('clave').value = '';
    decir(''); dibujar();
    return true;
  } catch (e) {
    if (e.status === 401) borrarClave();
    mostrarEntrada(); decir(e.message, true);
    return false;
  } finally { $('entrada').querySelector('[type=submit]').disabled = false; }
}
$('entrada').addEventListener('submit', async e => {
  e.preventDefault();
  borrarClave();
  const escrita = clave = $('clave').value.trim();
  if (await entrar()) { try { almacen($('recordar').checked ? 'localStorage' : 'sessionStorage')?.setItem(LLAVE, escrita); } catch (err) {} }
});
$('agregar').addEventListener('click', () => $('archivos').click());
$('archivos').addEventListener('change', () => { const fs = [...$('archivos').files]; $('archivos').value = ''; agregar(fs); });
$('filtro').addEventListener('input', dibujar);
$('todos').addEventListener('change', () => { for (const p of visibles()) $('todos').checked ? elegidos.add(p) : elegidos.delete(p); dibujar(); });
$('modificar-varios').addEventListener('click', () => editar(pines.filter(p => elegidos.has(p))));
$('eliminar-varios').addEventListener('click', () => eliminar(pines.filter(p => elegidos.has(p))));
$('publicar').addEventListener('click', () => {
  const quitados = base.productos.filter((_, i) => !pines.some(p => p.origen === i)).map(p => p.nombre);
  confirmar('¿Publicar los cambios?', quitados.length ? 'Se van a eliminar del catálogo: ' + quitados.join(', ') + '.' : 'Tus clientes van a verlos en unos minutos.', 'Publicar', publicar);
});
async function descartarTodo() {
  ocupado = true; dibujar(); decir('Cargando el catálogo…');
  try { await cargar(); fotosNuevas = new Map(); decir('Cambios descartados.'); }
  catch (e) { decir(e.message, true); }
  finally { ocupado = false; dibujar(); }
}
$('descartar').addEventListener('click', () => confirmar('¿Descartar los cambios?', 'Se pierde todo lo que no publicaste.', 'Descartar', descartarTodo));
$('salir').addEventListener('click', () => {
  const irse = () => { borrarClave(); base = null; pines = []; fotosNuevas = new Map(); mostrarEntrada(); decir('Saliste del panel.'); };
  if (cantidadDeCambios()) confirmar('¿Salir sin publicar?', 'Se pierde todo lo que no publicaste.', 'Salir', irse); else irse();
});
addEventListener('beforeunload', e => { if (base && (ocupado || cantidadDeCambios())) e.preventDefault(); });

clave = leerClave();
if (clave) entrar(); else mostrarEntrada();
})();
