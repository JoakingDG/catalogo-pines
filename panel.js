/* Panel para agregar, modificar y eliminar pines. Guarda directo en Firebase, todo junto en un solo cambio. */
(() => {
'use strict';
const CATS = {anime: 'Anime', mangas: 'Manga', comics: 'Comic', peliculas: 'Películas', series: 'Serie', famosos: 'Famosos', adulto: '+18'};
const SUBS = {series: ['Helluva Boss'], mangas: ['Dragon Ball Super']};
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

/* ---------- acceso con Google ---------- */
const SDK = 'https://www.gstatic.com/firebasejs/12.14.0/';
let fb, auth; // se cargan al final
const errorDeAcceso = e => ({
  'auth/popup-closed-by-user': '', 'auth/cancelled-popup-request': '',
  'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permití las ventanas emergentes para esta página y probá de nuevo.',
  'auth/network-request-failed': 'No hay conexión con Google. Revisá internet y probá de nuevo.',
}[e.code] ?? `No se pudo entrar con Google (${e.code || e.message}).`);

/* ---------- Firebase ---------- */
async function api(ruta, {method = 'GET', body} = {}) {
  let r;
  try {
    const pase = await auth.currentUser.getIdToken();
    r = await fetch(Base.direccion(ruta), {method, cache: 'no-store', body: body && JSON.stringify(body), headers: {Authorization: 'Bearer ' + pase}});
  } catch (e) { throw new Error('No hay conexión con Firebase. Revisá internet y probá de nuevo.'); }
  if (r.ok) return r.json();
  const motivo = (await r.json().catch(() => ({}))).error?.status;
  const error = new Error(
    r.status === 401 || r.status === 403 ? 'Esta cuenta de Google no tiene permiso para modificar el catálogo. Entrá con la cuenta dueña.'
    : r.status === 429 ? 'Se alcanzó el límite gratis de Firebase por hoy. Probá de nuevo mañana.'
    : `Firebase respondió con un error (${r.status}). Probá de nuevo en unos minutos.`);
  error.status = r.status; error.motivo = motivo;
  throw error;
}
/* ---------- datos ---------- */
let base, datos, pines = [], fotosNuevas = new Map(), elegidos = new Set(), ocupado = false;
// elegidos: pines marcados con la casilla
// base: lo publicado · pines: lo que se ve en el panel · fotosNuevas: archivo → {grande, mini, url}

// la lista completa solo se la entrega Firebase a la cuenta dueña: otra cuenta recibe "sin permiso"
async function cargar() {
  const doc = (await api('/catalogo')).documents?.find(d => d.name.endsWith('/actual'));
  if (!doc) throw new Error('No se encontró la lista de pines en Firebase.');
  datos = JSON.parse(doc.fields.datos.stringValue);
  // subcategorías que tienen que poder elegirse aunque todavía no tengan pines. Quedan guardadas con el próximo Publicar
  datos.subcategorias ??= {};
  for (const [c, nombres] of Object.entries(SUBS)) datos.subcategorias[c] = [...new Set([...(datos.subcategorias[c] || []), ...nombres])];
  base = {version: doc.updateTime, productos: datos.productos};
  pines = datos.productos.map((p, i) => ({...p, origen: i}));
  elegidos.clear();
}
const simple = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const limpio = ({nombre, categoria, subcategoria, medidas, foto}) => ({nombre, categoria, subcategoria: subcategoria || undefined, medidas, foto});
const cambio = p => p.origen === undefined ? 'Nuevo' : JSON.stringify(limpio(p)) !== JSON.stringify(limpio(base.productos[p.origen])) ? 'Modificado' : '';
const cantidadDeCambios = () => pines.filter(cambio).length + base.productos.length - pines.filter(p => p.origen !== undefined).length;

/* ---------- fotos ---------- */
// encuadre: k = cuánto se acerca la foto (1 = el lado corto llena el pin) · x, y = corrimiento del centro, en anchos del pin
const CENTRADO = {x: 0, y: 0, k: 1};
const abrirFuente = f => f instanceof Blob ? createImageBitmap(f) : f; // un archivo elegido, o la foto ya publicada
function pintar(x, img, enc, lado, dx = 0, dy = 0) {
  const e = lado / Math.min(img.width, img.height) * enc.k, w = img.width * e, alto = img.height * e;
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, dx + (lado - w) / 2 + enc.x * lado, dy + (lado - alto) / 2 + enc.y * lado, w, alto);
}
async function prepararFoto(fuente, encuadre = CENTRADO) {
  let img;
  try { img = await abrirFuente(fuente); }
  catch (e) { throw new Error('No se pudo abrir esa foto. Usá una imagen JPG, PNG o WEBP.'); }
  // recorte cuadrado sobre fondo blanco, sin agrandar las fotos chicas
  const corte = Math.round(Math.min(img.width, img.height) / encuadre.k);
  const hacer = lado => new Promise((ok, mal) => {
    const c = h('canvas', {width: lado, height: lado}), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, lado, lado);
    pintar(x, img, encuadre, lado);
    c.toBlob(b => b ? ok(b) : mal(new Error('No se pudo preparar la foto. Probá con otra.')), 'image/jpeg', .87);
  });
  const [grande, mini] = [await hacer(Math.min(LADO, corte)), await hacer(LADO_MINI)];
  img.close?.();
  return {grande, mini, url: URL.createObjectURL(mini), chica: corte < 480, fuente, encuadre};
}
function fotoPublicada(foto) {
  const i = new Image();
  return Base.foto('pines', foto).then(u => { i.src = u; return i.decode(); }).then(() => i, () => { throw new Error('No se pudo abrir la foto publicada. Revisá internet y probá de nuevo.'); });
}

// Ventana para mover y acercar la foto dentro del pin. Devuelve el encuadre elegido, o null si se cancela.
async function acomodar(fuente, inicial) {
  const img = await abrirFuente(fuente), LIENZO = 720, PIN = 600, M = (LIENZO - PIN) / 2;
  const corto = Math.min(img.width, img.height), enc = {...inicial};
  const cv = h('canvas', {width: LIENZO, height: LIENZO, class: 'mesa', tabindex: 0, role: 'group', 'aria-label': 'Foto dentro del pin. Movela con las flechas del teclado'});
  const x = cv.getContext('2d');
  const zoom = h('input', {type: 'range', min: -1, max: 2, step: .01, id: 'zoom', oninput: () => acercar(2 ** zoom.value)});
  const aviso = h('p', {class: 'hint aviso-foto', role: 'status'});
  const medio = eje => (img[eje] / corto * enc.k - 1) / 2; // lo que la foto sobra a cada lado del pin
  const dibujarMesa = () => {
    x.clearRect(0, 0, LIENZO, LIENZO);
    x.globalAlpha = .3; pintar(x, img, enc, PIN, M, M); x.globalAlpha = 1;
    x.save(); x.beginPath(); x.arc(LIENZO / 2, LIENZO / 2, PIN / 2, 0, 7); x.clip();
    x.fillStyle = '#fff'; x.fillRect(0, 0, LIENZO, LIENZO); pintar(x, img, enc, PIN, M, M); x.restore();
    x.lineWidth = 5; x.strokeStyle = '#ffe98f'; x.beginPath(); x.arc(LIENZO / 2, LIENZO / 2, PIN / 2 + 2, 0, 7); x.stroke();
    zoom.value = Math.log2(enc.k);
    const falta = Math.abs(enc.x) > medio('width') + 1e-6 || Math.abs(enc.y) > medio('height') + 1e-6;
    aviso.textContent = falta ? 'Donde no llega la foto, el pin queda blanco. Acercala para cubrirlo.' : 'Arrastrá la foto para moverla.';
  };
  // el centro de la foto no sale del pin; si el borde queda casi justo, se acomoda solo para no dejar un hilo blanco
  const ajustar = (v, eje) => { const m = medio(eje); v = Math.max(-Math.max(.5, m), Math.min(Math.max(.5, m), v)); return m >= 0 && Math.abs(v) > m && Math.abs(v) < m + .035 ? Math.sign(v) * m : v; };
  const poner = (nx, ny) => { enc.x = ajustar(nx, 'width'); enc.y = ajustar(ny, 'height'); dibujarMesa(); };
  const acercar = k => { k = Math.max(.5, Math.min(4, k)); const r = k / enc.k; enc.k = k; poner(enc.x * r, enc.y * r); };

  // un dedo o el mouse mueve; dos dedos acercan y mueven a la vez
  const dedos = new Map();
  let toma = null;
  const estado = () => { const p = [...dedos.values()], n = p.length; return {x: p.reduce((s, q) => s + q.x, 0) / n, y: p.reduce((s, q) => s + q.y, 0) / n, d: n > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0}; };
  const agarrar = () => { toma = dedos.size ? {...estado(), enc: {...enc}} : null; };
  cv.addEventListener('pointerdown', e => { if (e.button) return; cv.setPointerCapture(e.pointerId); dedos.set(e.pointerId, {x: e.clientX, y: e.clientY}); agarrar(); });
  cv.addEventListener('pointermove', e => {
    if (!dedos.has(e.pointerId)) return;
    dedos.set(e.pointerId, {x: e.clientX, y: e.clientY});
    const a = estado(), ancho = cv.getBoundingClientRect().width * PIN / LIENZO;
    enc.k = Math.max(.5, Math.min(4, toma.enc.k * (toma.d && a.d ? a.d / toma.d : 1)));
    const r = enc.k / toma.enc.k;
    poner(toma.enc.x * r + (a.x - toma.x) / ancho, toma.enc.y * r + (a.y - toma.y) / ancho);
  });
  for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, e => { dedos.delete(e.pointerId); agarrar(); });
  cv.addEventListener('wheel', e => { e.preventDefault(); acercar(enc.k * Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * .0015)); }, {passive: false});
  cv.addEventListener('keydown', e => {
    const d = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[e.key];
    if (d) { e.preventDefault(); poner(enc.x + d[0] * .04, enc.y + d[1] * .04); }
  });

  return new Promise(ok => {
    let elegido = null;
    const v = h('dialog', {class: 'dlg encuadre', 'aria-labelledby': 'encuadre-titulo', onclose: () => { v.remove(); img.close?.(); ok(elegido); }},
      h('h2', {id: 'encuadre-titulo'}, 'Acomodar la foto'), cv, aviso,
      h('div', {class: 'field'}, h('label', {for: 'zoom'}, 'Alejar o acercar'), zoom),
      h('div', {class: 'acts'}, boton('g', 'Cancelar', () => v.close()), boton('g', 'Centrar', () => { Object.assign(enc, CENTRADO); dibujarMesa(); }), boton('c', 'Listo', () => { elegido = enc; v.close(); })));
    document.body.append(v);
    dibujarMesa(); v.showModal(); cv.focus();
  });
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
const urlFoto = foto => fotosNuevas.get(foto)?.url || Base.foto('minis', foto); // dirección, o promesa si todavía se está bajando
function imagen(src, alt) {
  const i = h('img', {alt, decoding: 'async'}), sinFoto = () => i.replaceWith(h('div', {class: 'ph'}, 'Sin foto'));
  i.addEventListener('error', sinFoto, {once: true});
  if (typeof src === 'string') i.src = src; else src.then(u => { i.src = u; }, sinFoto);
  return i;
}

/* ---------- pantalla ---------- */
function decir(texto, mal) { $('estado').textContent = texto; $('estado').classList.toggle('mal', !!mal); }
const alfabetico = (a, b) => a.localeCompare(b, 'es', {sensitivity: 'base', numeric: true});
// una sección es una categoría, o una categoría con su subcategoría: "anime" · "anime/Blue Lock"
const seccion = p => p.categoria + (p.subcategoria ? '/' + p.subcategoria : '');
const nombreSeccion = p => [CATS[p.categoria] || p.categoria, p.subcategoria].filter(Boolean).join(' · ');
const plegadas = new Map(); // secciones que se abrieron (true) o cerraron (false) a mano
const hayFiltro = () => !!($('filtro').value.trim() || $('ver-seccion').value || $('ver-medida').value);
function quitarFiltros() { $('filtro').value = $('ver-seccion').value = $('ver-medida').value = ''; plegadas.clear(); }

// los pines que pasan la búsqueda y los filtros, en el orden elegido
function visibles() {
  const b = simple($('filtro').value), s = $('ver-seccion').value, m = Number($('ver-medida').value);
  const lista = pines.filter(p => simple(`${p.nombre} ${CATS[p.categoria]} ${p.subcategoria || ''}`).includes(b)
    && (!s || p.categoria === s || seccion(p) === s) && (!m || p.medidas.includes(m)));
  const orden = $('orden').value;
  return orden === 'nombre' ? lista.sort((x, y) => alfabetico(x.nombre, y.nombre)) : orden === 'nuevos' ? lista.reverse() : lista;
}
// secciones con sus pines: las categorías en su orden y las subcategorías de la A a la Z
function porSecciones(lista) {
  const grupos = new Map();
  for (const p of lista) { const s = seccion(p); grupos.has(s) ? grupos.get(s).push(p) : grupos.set(s, [p]); }
  const cats = Object.keys(CATS);
  return [...grupos].sort(([, [a]], [, [b]]) => cats.indexOf(a.categoria) - cats.indexOf(b.categoria) || alfabetico(a.subcategoria || '', b.subcategoria || ''));
}
// las listas para filtrar muestran solo lo que tiene pines, con su cantidad
function dibujarFiltros() {
  const poner = (id, opciones) => { const v = $(id).value; $(id).replaceChildren(...opciones); $(id).value = v; if ($(id).selectedIndex < 0) $(id).value = ''; };
  const opcion = (v, t, n) => h('option', {value: v}, `${t} (${n})`);
  const grupos = porSecciones(pines);
  poner('ver-seccion', [opcion('', 'Todas', pines.length), ...[...new Set(grupos.map(([, [p]]) => p.categoria))].map(c => {
    const nombre = CATS[c] || c, total = opcion(c, nombre, pines.filter(p => p.categoria === c).length);
    const subs = grupos.filter(([s]) => s.startsWith(c + '/'));
    return subs.length ? h('optgroup', {label: nombre}, total, subs.map(([s, ps]) => opcion(s, ps[0].subcategoria, ps.length))) : total;
  })]);
  poner('ver-medida', [h('option', {value: ''}, 'Todas'), ...Object.entries(MEDIDAS).map(([m, t]) => opcion(m, `${t}, ${m} mm`, pines.filter(p => p.medidas.includes(Number(m))).length))]);
}
function dibujar() {
  dibujarFiltros();
  const lista = visibles();
  const fila = p => {
    const marca = h('input', {type: 'checkbox', 'aria-label': 'Seleccionar ' + p.nombre, disabled: ocupado, onchange: () => { marca.checked ? elegidos.add(p) : elegidos.delete(p); dibujarSeleccion(); }});
    marca.checked = elegidos.has(p);
    return h('div', {class: 'linea fila'}, h('label', {class: 'marca'}, marca),
      h('div', {class: 'thumb foto'}, imagen(urlFoto(p.foto), '')),
      h('div', {class: 'grow'}, h('b', {}, p.nombre), h('span', {class: 'hint'}, `${nombreSeccion(p)} · ${p.medidas.join(', ')} mm`),
        cambio(p) && h('div', {}, h('span', {class: 'nota'}, cambio(p) + ', sin publicar'))),
      h('div', {class: 'botones'},
        boton('y', 'Modificar', () => editar([p]), {'aria-label': 'Modificar ' + p.nombre, disabled: ocupado}),
        boton('g', 'Eliminar', () => eliminar([p]), {'aria-label': 'Eliminar ' + p.nombre, disabled: ocupado})));
  };
  if ($('orden').value === 'secciones') {
    const grupos = porSecciones(lista);
    $('lista').replaceChildren(...grupos.map(([s, ps]) => {
      const cambiados = ps.filter(cambio).length, caja = h('div');
      const llenar = () => { if (!caja.firstChild) caja.append(...ps.map(fila)); }; // las fotos se piden recién al abrir la sección
      // empiezan cerradas, salvo que se esté buscando, haya una sola o tenga cambios sin publicar
      const abierta = plegadas.get(s) ?? (hayFiltro() || grupos.length === 1 || cambiados > 0);
      if (abierta) llenar();
      const grupo = h('details', {class: 'grupo', open: abierta}, h('summary', {onclick: () => { plegadas.set(s, !grupo.open); llenar(); }},
        h('h2', {}, nombreSeccion(ps[0])), h('span', {class: 'hint'}, ps.length === 1 ? '1 pin' : ps.length + ' pines'),
        cambiados > 0 && h('span', {class: 'nota'}, cambiados + ' sin publicar')), caja);
      return grupo;
    }));
  } else $('lista').replaceChildren(...lista.map(fila));
  $('resumen').textContent = hayFiltro() ? `${lista.length} de ${pines.length} pines` : pines.length === 1 ? '1 pin en total' : pines.length + ' pines en total';
  $('ver-todos').hidden = !hayFiltro();
  if (!lista.length) $('lista').append(h('p', {class: 'estado'}, pines.length ? 'Ningún pin coincide con lo que elegiste.' : 'No hay pines en el catálogo.'));
  const n = cantidadDeCambios();
  $('pendientes').hidden = !n || $('editor').hidden;
  $('cuantos').textContent = n === 1 ? '1 cambio sin publicar' : n + ' cambios sin publicar';
  for (const id of ['agregar', 'salir', 'descartar', 'publicar', 'todos', 'modificar-varios', 'eliminar-varios']) $(id).disabled = ocupado;
  dibujarSeleccion();
}
function dibujarSeleccion() {
  const lista = visibles(), n = elegidos.size, marcados = lista.filter(p => elegidos.has(p)).length;
  $('todos').checked = !!lista.length && marcados === lista.length;
  $('todos').indeterminate = marcados > 0 && marcados < lista.length;
  $('elegidos').textContent = n ? (n === 1 ? '1 seleccionado' : n + ' seleccionados') + (n > marcados ? ` (${n - marcados} fuera de esta vista)` : '') : 'Seleccionar todos';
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
    const AVISO = 'Foto chica: puede verse borrosa.';
    // prepara la foto nueva (otra, o la misma acomodada) y la muestra; mientras tanto no deja guardar
    const cargarFoto = async preparar => {
      error.textContent = ''; cargando++; guardar.disabled = vista.disabled = mover.disabled = cambiar.disabled = true;
      try {
        const lista = await preparar();
        if (!lista) return;
        f.nueva = lista;
        vista.replaceChildren(imagen(lista.url, ''));
        chica.textContent = lista.chica ? AVISO : '';
      } catch (e) { error.textContent = e.message; }
      finally { vista.disabled = mover.disabled = cambiar.disabled = false; guardar.disabled = --cargando > 0; }
    };
    const abrirMesa = () => cargarFoto(async () => {
      const actual = f.nueva || fotosNuevas.get(p.foto), fuente = actual?.fuente || await fotoPublicada(p.foto), antes = actual?.encuadre || CENTRADO;
      const enc = await acomodar(fuente, antes);
      return enc && ['x', 'y', 'k'].some(k => Math.abs(enc[k] - antes[k]) > 1e-6) ? prepararFoto(fuente, enc) : null;
    });
    const vista = h('button', {class: 'thumb', type: 'button', 'aria-label': 'Acomodar la foto', onclick: abrirMesa}, imagen(f.nueva?.url || urlFoto(p.foto), ''));
    const mover = h('button', {class: 'mini-btn', type: 'button', onclick: abrirMesa}, 'Acomodar foto');
    const chica = h('span', {class: 'hint'}, f.nueva?.chica ? AVISO : '');
    const archivo = h('input', {type: 'file', accept: 'image/*', hidden: true, onchange: () => {
      const elegida = archivo.files[0]; archivo.value = '';
      if (elegida) cargarFoto(() => prepararFoto(elegida));
    }});
    const cambiar = h('button', {class: 'mini-btn', type: 'button', onclick: () => archivo.click()}, 'Cambiar foto');
    const quitar = sonNuevos && !uno && h('button', {class: 'mini-btn', type: 'button', onclick: () => {
      filas = filas.filter(x => x !== f); f.el.remove(); contar(); if (!filas.length) cerrar();
    }}, 'Quitar');
    f.el = h('div', {class: 'linea pin' + (uno ? ' solo' : '')}, vista, h('div', {class: 'grow'}, f.nombre, h('div', {class: 'tildes'}, mover, cambiar, quitar), chica, archivo));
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
    // lo que se acaba de guardar tiene que quedar a la vista
    const guardados = sonNuevos ? pines.slice(-filas.length) : items;
    dibujarFiltros();
    const aLaVista = visibles();
    if (!guardados.every(p => aLaVista.includes(p))) quitarFiltros();
    guardados.forEach(p => plegadas.delete(seccion(p)));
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
    const productos = pines.map(limpio), usadas = new Set(productos.map(p => p.foto)), antes = new Set(base.productos.map(p => p.foto));
    const porSubir = [...usadas].filter(f => fotosNuevas.has(f) && !antes.has(f));
    for (const [i, foto] of porSubir.entries()) {
      decir(`Subiendo foto ${i + 1} de ${porSubir.length}… No cierres esta página.`);
      const f = fotosNuevas.get(foto);
      if (f.subida) continue; // si algo falla a mitad de camino, lo ya subido no se repite
      await Promise.all([['pines', f.grande], ['minis', f.mini]].map(async ([tipo, blob]) =>
        api(`/${tipo}/${encodeURIComponent(foto)}`, {method: 'PATCH', body: {fields: {foto: {bytesValue: await base64(blob)}}}})));
      f.subida = true;
    }
    // la lista nueva y las fotos que ya no se usan, todo junto: o se aplica entero o no se aplica nada
    const quitar = [...antes].filter(f => !usadas.has(f)).flatMap(f => [{delete: Base.nombre('pines', f)}, {delete: Base.nombre('minis', f)}]);
    const lista = {update: {name: Base.nombre('catalogo', 'actual'), fields: {datos: {stringValue: JSON.stringify({...datos, productos})}}}, currentDocument: {updateTime: base.version}};
    let r;
    try { r = await api(':commit', {method: 'POST', body: {writes: [lista, ...quitar]}}); }
    catch (e) { throw e.status === 409 || e.motivo === 'FAILED_PRECONDITION' ? new Error('El catálogo se modificó desde otro lugar mientras editabas. Tocá Descartar para traer la versión nueva y repetí tus cambios.') : e; }

    base = {version: r.writeResults[0].updateTime || r.commitTime, productos};
    datos = {...datos, productos};
    pines = productos.map((p, i) => ({...p, origen: i}));
    elegidos.clear();
    decir('¡Publicado! Tus clientes ya ven los cambios al entrar.');
  } catch (e) { decir(e.message + ' Los cambios todavía no se publicaron.', true); }
  finally { ocupado = false; dibujar(); }
}
/* ---------- pestañas: los pines o las visitas (panel-visitas.js) ---------- */
function verVista(v) {
  for (const x of ['pines', 'visitas']) { $('ver-' + x).classList.toggle('on', x === v); $('ver-' + x).setAttribute('aria-pressed', x === v); }
  $('editor').hidden = v !== 'pines'; $('visitas').hidden = v !== 'visitas';
  $('pendientes').hidden = v !== 'pines' || !cantidadDeCambios();
}
$('ver-pines').addEventListener('click', () => verVista('pines'));
$('ver-visitas').addEventListener('click', () => { decir(''); verVista('visitas'); window.Panel.abrirVisitas(); });
window.Panel = {api, h, boton, confirmar, secciones: () => porSecciones(pines).map(([s, [p]]) => [s, nombreSeccion(p)])};

/* ---------- entrada ---------- */
const botonEntrar = $('entrada').querySelector('[type=submit]');
function mostrarEntrada() { $('editor').hidden = $('pendientes').hidden = $('vistas').hidden = $('visitas').hidden = true; $('entrada').hidden = false; }
async function entrar() {
  decir('Cargando el catálogo…');
  botonEntrar.disabled = true;
  try {
    await cargar();
    $('entrada').hidden = true; $('vistas').hidden = false; verVista('pines');
    decir(''); dibujar();
  } catch (e) {
    if (e.status === 401 || e.status === 403) await fb.signOut(auth);
    mostrarEntrada(); decir(e.message, true);
  } finally { botonEntrar.disabled = false; }
}
const guardarSesion = () => fb.setPersistence(auth, $('recordar').checked ? fb.browserLocalPersistence : fb.browserSessionPersistence);
$('recordar').addEventListener('change', () => auth && guardarSesion());
$('entrada').addEventListener('submit', async e => {
  e.preventDefault();
  const google = new fb.GoogleAuthProvider();
  google.setCustomParameters({prompt: 'select_account'});
  decir('Elegí tu cuenta en la ventana de Google…');
  try { await fb.signInWithPopup(auth, google); } catch (err) { decir(errorDeAcceso(err), true); return; }
  entrar();
});$('agregar').addEventListener('click', () => $('archivos').click());
$('archivos').addEventListener('change', () => { const fs = [...$('archivos').files]; $('archivos').value = ''; agregar(fs); });
// arrastrar fotos desde la computadora y soltarlas en cualquier parte del panel
let arrastreInterno = false; // las fotos de la propia página también se pueden arrastrar: esas no cuentan
const cartel = si => { $('soltar').hidden = !si; };
addEventListener('dragstart', () => { arrastreInterno = true; });
addEventListener('dragend', () => { arrastreInterno = false; });
const traeAlgo = e => !arrastreInterno && ['Files', 'text/uri-list'].some(t => e.dataTransfer.types.includes(t));
const puedeSoltar = () => !$('editor').hidden && !ocupado && !document.querySelector('dialog[open]');
for (const t of ['dragenter', 'dragover']) addEventListener(t, e => {
  if (!traeAlgo(e)) return;
  e.preventDefault(); // sin esto el navegador abre la foto y se pierde lo que no se publicó
  const si = puedeSoltar();
  e.dataTransfer.dropEffect = si ? 'copy' : 'none';
  cartel(si);
});
addEventListener('dragleave', e => { if (!e.relatedTarget) cartel(false); });
addEventListener('drop', e => {
  cartel(false);
  if (!traeAlgo(e)) return;
  e.preventDefault();
  if (!puedeSoltar()) return;
  const fotos = [...e.dataTransfer.files];
  if (fotos.length) agregar(fotos);
  else decir('Esa imagen viene de otra página. Guardala primero en la computadora y después arrastrala.', true);
});
for (const id of ['filtro', 'ver-seccion', 'ver-medida', 'orden']) $(id).addEventListener('input', () => { plegadas.clear(); dibujar(); });
$('ver-todos').addEventListener('click', () => { quitarFiltros(); dibujar(); $('filtro').focus(); });
$('todos').addEventListener('change', () => { for (const p of visibles()) $('todos').checked ? elegidos.add(p) : elegidos.delete(p); dibujar(); });
$('modificar-varios').addEventListener('click', () => editar(pines.filter(p => elegidos.has(p))));
$('eliminar-varios').addEventListener('click', () => eliminar(pines.filter(p => elegidos.has(p))));
$('publicar').addEventListener('click', () => {
  const quitados = base.productos.filter((_, i) => !pines.some(p => p.origen === i)).map(p => p.nombre);
  confirmar('¿Publicar los cambios?', quitados.length ? 'Se van a eliminar del catálogo: ' + quitados.join(', ') + '.' : 'Tus clientes van a verlos enseguida.', 'Publicar', publicar);
});
async function descartarTodo() {
  ocupado = true; dibujar(); decir('Cargando el catálogo…');
  try { await cargar(); fotosNuevas = new Map(); decir('Cambios descartados.'); }
  catch (e) { decir(e.message, true); }
  finally { ocupado = false; dibujar(); }
}
$('descartar').addEventListener('click', () => confirmar('¿Descartar los cambios?', 'Se pierde todo lo que no publicaste.', 'Descartar', descartarTodo));
$('salir').addEventListener('click', () => {
  const irse = () => { fb.signOut(auth).then(guardarSesion); base = null; pines = []; fotosNuevas = new Map(); $('v-datos').replaceChildren(); mostrarEntrada(); decir('Saliste del panel.'); };
  if (cantidadDeCambios()) confirmar('¿Salir sin publicar?', 'Se pierde todo lo que no publicaste.', 'Salir', irse); else irse();
});
addEventListener('beforeunload', e => { if (base && (ocupado || cantidadDeCambios())) e.preventDefault(); });

(async () => {
  decir('Conectando con Google…');
  try {
    const [app, modulo] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js')]);
    fb = modulo;
    auth = fb.getAuth(app.initializeApp(Base.config));
    auth.languageCode = 'es';
    await auth.authStateReady();
  } catch (e) { mostrarEntrada(); decir('No se pudo conectar con Google. Revisá internet y recargá la página.', true); return; }
  if (auth.currentUser) { entrar(); return; }
  await guardarSesion();
  mostrarEntrada(); decir(''); botonEntrar.disabled = false;
})();
})();
