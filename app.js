(() => {
'use strict';
const {whatsapp, precios, productos, subcategorias = {}} = window.CATALOGO;
const MEDIDAS = {38: 'Chico', 55: 'Mediano', 75: 'Grande'};
const TAMS = Object.keys(MEDIDAS).map(Number).filter(m => productos.some(p => p.medidas.includes(m))); // solo las medidas que ya tienen pines
const CATS = {anime: 'Anime', mangas: 'Manga', comics: 'Comic', peliculas: 'Películas', series: 'Serie', famosos: 'Famosos', adulto: '+18'};
// dos diseños con el mismo nombre se numeran, para que el pedido los distinga
const veces = {}, vistos = {};
for (const p of productos) veces[p.nombre] = (veces[p.nombre] || 0) + 1;
for (const p of productos) { const n = p.nombre; if (veces[n] > 1) p.nombre = `${n} · diseño ${vistos[n] = (vistos[n] || 0) + 1}`; }
// cada pin se identifica por el nombre de su foto, que no se repite
const POR_FOTO = new Map(productos.map(p => [p.foto, p]));

/* ---------- utilidades ---------- */
const $ = id => document.getElementById(id);
const tipo = p => [CATS[p.categoria], p.subcategoria].filter(Boolean).join(' · ');
const seccion = p => p.categoria + (p.subcategoria ? '/' + p.subcategoria : ''); // la usa visitas.js
const plata = n => '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const pines = n => n + (n === 1 ? ' pin' : ' pines');
const simple = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const h = (tag, attrs, ...hijos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) e.setAttribute(k, v);
  }
  e.append(...hijos.flat().filter(x => x != null && x !== false));
  return e;
};
const quieto = matchMedia('(prefers-reduced-motion: reduce)');
const animar = (el, cuadros, ms, curva) => { if (!quieto.matches) el.animate(cuadros, {duration: ms, easing: curva || 'cubic-bezier(.22,.8,.24,1)'}); };

/* ---------- estado ---------- */
let medida = TAMS[0], categoria = 'todos', subcategoria = '';
let mayor = false, pedido = [], cliente = '', aclaraciones = '', acepta = false;
// el pedido sobrevive a una recarga, pero solo en esta pestaña: al cerrarla se borra. La casilla de aceptar no se guarda
const LLAVE = 'joaking-carrito';
const guardar = () => { try { sessionStorage.setItem(LLAVE, JSON.stringify({pedido, cliente, aclaraciones})); } catch (e) {} };
try {
  const g = JSON.parse(sessionStorage.getItem(LLAVE)) || {};
  // descarta lo que ya no está en el catálogo
  pedido = (Array.isArray(g.pedido) ? g.pedido : []).filter(i => POR_FOTO.get(i.foto)?.medidas.includes(i.medida) && Number.isInteger(i.cant) && i.cant > 0 && i.cant < 100);
  cliente = String(g.cliente || ''); aclaraciones = String(g.aclaraciones || '');
} catch (e) {}
// borra lo que versiones anteriores dejaron guardado en este navegador
try { for (const k of ['pedido', 'nombre', 'notas', 'mayor']) { localStorage.removeItem('joaking-' + k); sessionStorage.removeItem('joaking-' + k); } } catch (e) {}

const cantidad = (foto, m) => pedido.find(i => i.foto === foto && i.medida === m)?.cant || 0;
function ponerCantidad(foto, m, cant) {
  cant = Math.max(0, Math.min(99, cant));
  const item = pedido.find(i => i.foto === foto && i.medida === m);
  if (!cant) pedido = pedido.filter(i => i !== item);
  else if (item) item.cant = cant;
  else pedido.push({foto, medida: m, cant});
  guardar();
  dibujarCuenta();
  tarjetas.get(foto)?.actualizar();
}
const totales = () => pedido.reduce((t, i) => ({cant: t.cant + i.cant, plata: t.plata + i.cant * precios[i.medida].ahora}), {cant: 0, plata: 0});

/* ---------- piezas ---------- */
function foto(p, grande) {
  if (p.categoria === 'adulto' && !mayor) return h('div', {class: 'ph'}, '+18');
  const img = h('img', {decoding: 'async', alt: [p.nombre, p.subcategoria].filter(Boolean).join(', ')}), respaldo = grande ? 'img/pines/' + p.foto : 'img/mini/' + p.foto.replace(/\.\w+$/, '.jpg');
  const poner = src => { img.src = src; };
  img.addEventListener('error', () => img.replaceWith(h('div', {class: 'ph'}, 'Sin foto')), {once: true});
  const pedir = () => (window.Base ? Base.foto(grande ? 'pines' : 'minis', p.foto) : Promise.reject()).then(poner, () => poner(respaldo));
  if (grande) pedir(); else { porPedir.set(img, pedir); cercanas.observe(img); }
  return img;
}
// las fotos chicas se piden recién cuando están por aparecer en pantalla
const porPedir = new WeakMap();
const cercanas = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { cercanas.unobserve(e.target); porPedir.get(e.target)(); } }, {rootMargin: '400px'});
const precio = m => h('div', {class: 'pr'},
  precios[m].antes > precios[m].ahora && h('s', {'aria-label': 'Antes ' + plata(precios[m].antes)}, plata(precios[m].antes)), h('b', {}, plata(precios[m].ahora)));

// Botón "Añadir" que se convierte en − 1 + . Conserva el foco del teclado al cambiar.
function selector(p, m, alCambiar) {
  const caja = h('div', {style: 'display:contents'});
  const cambiar = d => { ponerCantidad(p.foto, m, cantidad(p.foto, m) + d); dibujar(true); alCambiar?.(); };
  const dibujar = tocado => {
    const n = cantidad(p.foto, m), salida = caja.querySelector('output');
    if (n && salida) { salida.textContent = n; return; }
    if (!n && caja.querySelector('.addbtn')) return;
    const nuevo = n
      ? h('div', {class: 'step'}, h('button', {type: 'button', 'aria-label': 'Quitar un ' + p.nombre, onclick: () => cambiar(-1)}, '−'), h('output', {}, n),
          h('button', {type: 'button', 'aria-label': 'Sumar un ' + p.nombre, onclick: () => cambiar(1)}, '+'))
      : h('button', {class: 'addbtn', type: 'button', 'aria-label': 'Añadir ' + p.nombre, onclick: () => cambiar(1)}, 'Añadir');
    caja.replaceChildren(nuevo);
    if (tocado) {
      (n ? nuevo.lastChild : nuevo).focus({preventScroll: true});
      animar(nuevo, [{opacity: 0, transform: 'scale(.7)'}, {opacity: 1, transform: 'none'}], 320, 'cubic-bezier(.34,1.56,.64,1)');
    }
  };
  dibujar();
  return {caja, dibujar};
}

function crearTarjeta(p) {
  const compra = h('div', {class: 'buy'}), imagen = foto(p);
  let m, sel;
  const el = h('article', {class: 'pcard', 'data-seccion': seccion(p)},
    h('button', {class: 'pic', type: 'button', 'aria-label': 'Ampliar ' + p.nombre, onclick: () => ampliar(p)}, imagen),
    h('h3', {}, p.nombre), h('p', {class: 'meta'}, tipo(p)), compra);
  if (imagen.tagName === 'IMG') window.Pin3D?.tarjeta(el.querySelector('.pic'), imagen);
  return {el, actualizar() {
    if (m !== medida) { m = medida; sel = selector(p, m); compra.replaceChildren(precio(m), sel.caja); }
    else sel.dibujar();
  }};
}

/* ---------- catálogo ---------- */
const tarjetas = new Map();
const grilla = $('grilla'), vacio = $('vacio');

$('medidas').append(...TAMS.map(m => h('button', {class: 'sz-b', type: 'button', 'data-v': m, onclick: () => { medida = m; dibujar(); }},
  h('span', {class: 'n'}, MEDIDAS[m]), h('span', {class: 'mm'}, m + ' milímetros'))));
const visibles = Object.keys(CATS).filter(c => productos.some(p => p.categoria === c));

/* menú de categorías: se desliza desde el costado y se cierra solo al elegir */
const menu = $('menu');
// solo aparecen las subcategorías que ya tienen pines, en el orden de la lista de productos.js
function subsDe(c) {
  const usadas = new Set(productos.filter(p => p.categoria === c && p.subcategoria).map(p => p.subcategoria));
  return [...new Set([...(subcategorias[c] || []), ...usadas])].filter(s => usadas.has(s));
}
const opcion = (c, s, texto) => h('button', {class: s ? 'op sub' : 'op', type: 'button', 'data-c': c, 'data-s': s, onclick: () => { menu.close(); elegir(c, s); }}, texto);
$('opciones').append(opcion('todos', '', 'Todos los pines'), ...visibles.map(c => {
  const nombre = c === 'adulto' ? 'Solo mayores de 18' : CATS[c];
  return h('div', {class: 'op-grupo', role: 'group', 'aria-label': nombre}, opcion(c, '', nombre), subsDe(c).map(s => opcion(c, s, s)));
}));
$('abrir-menu').addEventListener('click', () => { menu.showModal(); menu.querySelector('.on')?.scrollIntoView({block: 'nearest'}); });
$('cerrar-menu').addEventListener('click', () => menu.close());
menu.addEventListener('click', e => { if (e.target === menu) menu.close(); }); // tocar afuera cierra

// los +18 nunca aparecen en "Todos" ni en sus búsquedas: solo dentro de su sección
const delFiltro = () => productos.filter(p => categoria === 'todos' ? p.categoria !== 'adulto' : p.categoria === categoria && (!subcategoria || p.subcategoria === subcategoria));
function elegir(c, s = '') {
  if (c === 'adulto' && !mayor) { pedirEdad(s); return; }
  categoria = c; subcategoria = s;
  // si no hay pines en la medida elegida, pasa a la primera medida que sí tiene
  const hay = delFiltro();
  if (!hay.some(p => p.medidas.includes(medida))) medida = TAMS.find(m => hay.some(p => p.medidas.includes(m))) || medida;
  dibujar();
  // si la página estaba más abajo, vuelve al primer pin de lo elegido
  const tope = parseFloat(getComputedStyle(grilla).scrollMarginTop), y = grilla.getBoundingClientRect().top;
  if (y < tope || y > innerHeight * .6) grilla.scrollIntoView({behavior: 'instant', block: 'start'});
}
const verTodo = () => elegir('todos');

function dibujar() {
  for (const b of $('medidas').children) marcar(b, Number(b.dataset.v) === medida);
  for (const b of $('opciones').querySelectorAll('.op')) marcar(b, b.dataset.c === categoria && b.dataset.s === subcategoria);
  $('elegida').textContent = subcategoria || CATS[categoria] || 'Todos';
  const enCategoria = delFiltro();
  const lista = enCategoria.filter(p => p.medidas.includes(medida));

  const antes = new Map([...grilla.children].map(e => [e, e.getBoundingClientRect()]));
  const nuevos = lista.map(p => {
    if (!tarjetas.has(p.foto)) tarjetas.set(p.foto, crearTarjeta(p));
    const t = tarjetas.get(p.foto); t.actualizar(); return t.el;
  });
  grilla.replaceChildren(...nuevos);
  nuevos.forEach((el, i) => {
    const a = antes.get(el);
    if (!a) { animar(el, [{opacity: 0, transform: 'translateY(24px) scale(.96)'}, {opacity: 1, transform: 'none'}], 500 + Math.min(i, 12) * 40); return; }
    const d = el.getBoundingClientRect(), x = a.left - d.left, y = a.top - d.top;
    if (Math.abs(x) > 1 || Math.abs(y) > 1) animar(el, [{transform: `translate(${x}px,${y}px)`}, {transform: 'none'}], 560);
  });

  $('resultado').textContent = lista.length ? `${pines(lista.length)} en medida ${MEDIDAS[medida]}` : 'Sin resultados';
  vacio.hidden = !!lista.length;
  if (!lista.length) {
    const [titulo, texto] = !enCategoria.length ? ['Sin pines', 'No hay pines en esta sección.']
      : ['No hay modelos en esta medida todavía', 'Probá con otra medida o categoría.'];
    vacio.replaceChildren(h('strong', {}, titulo), texto, h('br'), h('button', {class: 'btn y', type: 'button', onclick: verTodo}, 'Ver todos los pines'));
  }
}
function marcar(b, si) { b.classList.toggle('on', si); b.setAttribute('aria-pressed', si); }

/* ---------- buscador y carrito: dos botones de la barra que se abren hacia abajo ---------- */
const CAJAS = [$('buscador'), $('carrito')];
function mover(c, si) {
  if (c.classList.contains('abierta') === si) return;
  if (si) { CAJAS.forEach(o => o !== c && mover(o, false)); if (c.id === 'carrito') dibujarCarrito(); else buscar(); }
  c.classList.toggle('abierta', si);
  c.querySelector('.cuerpo').inert = !si;
  if (c.id === 'carrito') $('abrir-carrito').setAttribute('aria-expanded', si);
  else if (!si) { $('buscar').value = ''; $('buscar').blur(); }
}
$('abrir-carrito').addEventListener('click', () => mover($('carrito'), !$('carrito').classList.contains('abierta')));
$('buscar').addEventListener('focus', () => mover($('buscador'), true));
$('buscar').addEventListener('input', () => { mover($('buscador'), true); buscar(); });
$('buscador').querySelector('.ico').addEventListener('click', () => $('buscador').classList.contains('abierta') ? mover($('buscador'), false) : $('buscar').focus());
document.addEventListener('pointerdown', e => { for (const c of CAJAS) if (!e.composedPath().includes(c)) mover(c, false); });
document.addEventListener('keydown', e => {
  const c = e.key === 'Escape' && CAJAS.find(x => x.classList.contains('abierta'));
  if (!c) return;
  e.preventDefault(); mover(c, false);
  if (c.id === 'carrito') $('abrir-carrito').focus();
});
for (const c of CAJAS) c.addEventListener('focusout', e => { if (e.relatedTarget && !c.contains(e.relatedTarget)) mover(c, false); });

// busca en todas las medidas; los +18 solo aparecen buscando desde su sección
function buscar() {
  const q = simple($('buscar').value);
  const lista = !q ? [] : productos.filter(p => (p.categoria === 'adulto') === (categoria === 'adulto') && simple([p.nombre, tipo(p)].join(' ')).includes(q)).slice(0, 40);
  $('hallados').replaceChildren(...(lista.length ? lista.map(p => h('button', {class: 'linea hallado', type: 'button', onclick: () => ampliar(p)},
    h('span', {class: 'thumb'}, foto(p)), h('span', {class: 'grow'}, h('b', {}, p.nombre), h('span', {class: 'hint'}, tipo(p))),
    h('b', {class: 'sub'}, plata(Math.min(...p.medidas.map(m => precios[m].ahora))))))
    : [h('p', {class: 'hint nada', role: 'status'}, q ? 'No encontramos ese pin. Probá con otro nombre.' : 'Escribí el nombre del pin o del anime.')]));
}

function dibujarCuenta() {
  const n = totales().cant, e = $('cuenta');
  if (n && e.textContent !== String(n)) e.animate([{scale: 1}, {scale: 1.45}, {scale: 1}], {duration: 380, easing: 'ease-out'});
  e.hidden = !n; e.textContent = n || '';
  $('abrir-carrito').setAttribute('aria-label', n ? 'Carrito, ' + pines(n) : 'Carrito vacío');
}

/* ---------- ventanas (el navegador maneja Escape y el foco) ---------- */
const ventana = $('ventana');
function abrir(clase, ...contenido) {
  CAJAS.forEach(c => mover(c, false));
  ventana.className = 'dlg ' + clase;
  delete ventana.dataset.seccion;
  ventana.replaceChildren(...contenido);
  if (!ventana.open) ventana.showModal();
  ventana.scrollTop = 0;
}
const cerrar = () => ventana.close();
ventana.addEventListener('click', e => { // tocar afuera cierra
  if (e.target !== ventana) return;
  const r = ventana.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cerrar();
});
const titulo = t => h('h2', {id: 'ventana-titulo'}, t);
const boton = (clase, texto, onclick) => h('button', {class: 'btn ' + clase, type: 'button', onclick}, texto);

function pedirEdad(s) {
  abrir('chica edad', h('div', {class: 'n18', 'aria-hidden': 'true'}, '+18'), titulo('¿Sos mayor de 18 años?'),
    h('p', {class: 'hint'}, 'Esta sección tiene diseños solo para personas adultas. Para entrar, confirmá tu edad.'),
    h('div', {class: 'acts'},
      boton('g', 'No, volver', cerrar),
      boton('c', 'Sí, tengo 18 o más', () => { mayor = true; cerrar(); elegir('adulto', s); })));
}

// el pin grande: se gira arrastrando. Sin 3D en el navegador queda la foto, como antes
function pinGrande(p) {
  const imagen = foto(p, true), caja = h('div', {class: 'big'}, imagen);
  if (!window.Pin3D || imagen.tagName !== 'IMG') return [caja];
  Object.entries({tabindex: 0, role: 'group', 'aria-label': 'Pin en 3D. Giralo con las flechas del teclado'}).forEach(([k, v]) => caja.setAttribute(k, v));
  const v = Pin3D.visor(caja, imagen);
  const ayuda = h('p', {class: 'hint centro', role: 'status'}, 'Arrastrá el pin para girarlo');
  let abierto = false;
  const piezas = boton('g', 'Ver piezas', () => {
    abierto = !abierto; v.piezas(abierto);
    piezas.textContent = abierto ? 'Armar el pin' : 'Ver piezas';
    ayuda.textContent = abierto ? 'Lámina protectora, diseño impreso, tapa de metal y base con alfiler' : 'Arrastrá el pin para girarlo';
  });
  return [caja, ayuda, h('div', {class: 'acts giros'}, boton('g', 'Girar el pin', v.vuelta), piezas)];
}

function ampliar(p) {
  abrir('chica', ...pinGrande(p), titulo(p.nombre), h('p', {class: 'hint'}, tipo(p)),
    ...p.medidas.map(m => h('div', {class: 'linea'}, h('div', {class: 'grow'}, h('b', {class: 'medida'}, MEDIDAS[m]), h('span', {class: 'hint'}, m + ' mm')), precio(m), selector(p, m).caja)),
    h('p', {class: 'hint', style: 'margin-top:12px'}, 'Atención: el pin tiene un alfiler con punta. Mantenelo lejos de chicos pequeños.'),
    h('div', {class: 'acts'}, boton('g', 'Seguir eligiendo', cerrar), boton('c', 'Ver carrito', () => { cerrar(); mover($('carrito'), true); })));
  ventana.dataset.seccion = seccion(p);
}

function textoPedido(nombre, notas) {
  const t = totales();
  return ['*NUEVO PEDIDO*', 'Cliente: ' + nombre, '--------',
    ...pedido.map(i => { const u = precios[i.medida].ahora; return `${i.cant} x ${POR_FOTO.get(i.foto).nombre} | ${i.medida}mm | ${plata(u)} c/u | ${plata(u * i.cant)}`; }),
    '--------', `Total: ${plata(t.plata)} (${pines(t.cant)})`, ...(notas ? ['Notas: ' + notas] : [])].join('\n');
}

function dibujarCarrito() {
  const lista = h('div'), total = h('div', {class: 'total'}), aviso = h('p', {class: 'hint', role: 'status', style: 'margin-top:12px'});
  const nombre = h('input', {id: 'c-nombre', type: 'text', autocomplete: 'off', placeholder: 'Tu nombre'});
  const notas = h('textarea', {id: 'c-notas', autocomplete: 'off', placeholder: 'Aclaraciones del pedido (opcional)'});
  cliente ||= window.Visitas?.nombre() || ''; // si se registró, no lo escribe dos veces
  nombre.value = cliente;
  notas.value = aclaraciones;
  const casilla = h('input', {id: 'c-acepto', type: 'checkbox'});
  casilla.checked = acepta;
  const enlace = (href, texto) => h('a', {href, target: '_blank', rel: 'noopener'}, texto);
  const enviar = h('a', {class: 'btn c', target: '_blank', rel: 'noopener'}, 'Enviar pedido por WhatsApp');
  const texto = () => textoPedido(nombre.value.trim().replace(/\s+/g, ' '), notas.value.trim().replace(/\s*\n\s*/g, ' '));
  const revisar = () => {
    const ok = !!nombre.value.trim() && casilla.checked;
    enviar.setAttribute('aria-disabled', !ok);
    enviar.href = ok ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(texto())}` : '#';
    aviso.textContent = ok ? 'Se abre WhatsApp con tu pedido listo. Solo tocá enviar.' : !nombre.value.trim() ? 'Escribí tu nombre para poder enviar el pedido.' : 'Marcá la casilla para poder enviar el pedido.';
  };
  const dibujarPedido = () => {
    if (!pedido.length) { $('desglose').replaceChildren(h('p', {class: 'hint nada'}, 'Todavía no elegiste ningún pin. Tocá Añadir en los que te gusten.')); return; }
    lista.replaceChildren(...pedido.map(i => {
      const p = POR_FOTO.get(i.foto), u = precios[i.medida].ahora;
      const sub = h('b', {class: 'sub'}, plata(u * i.cant));
      const sel = selector(p, i.medida, () => { const n = cantidad(p.foto, i.medida); sub.textContent = plata(u * n); if (n) sumar(); else dibujarPedido(); });
      return h('div', {class: 'linea'}, h('div', {class: 'thumb'}, foto(p)),
        h('div', {class: 'grow'}, h('b', {}, p.nombre), h('span', {class: 'hint'}, `${i.medida}mm · ${plata(u)} c/u`)), sel.caja, sub);
    }));
    sumar();
  };
  const sumar = () => { total.replaceChildren(h('span', {}, 'Total'), h('span', {}, plata(totales().plata))); revisar(); };
  nombre.addEventListener('input', () => { cliente = nombre.value; guardar(); revisar(); });
  notas.addEventListener('input', () => { aclaraciones = notas.value; guardar(); revisar(); });
  enviar.addEventListener('click', e => { if (!nombre.value.trim()) { e.preventDefault(); nombre.focus(); } else if (!casilla.checked) { e.preventDefault(); casilla.focus(); } });
  casilla.addEventListener('change', () => { acepta = casilla.checked; revisar(); });
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto()); aviso.textContent = 'Pedido copiado.'; }
    catch (e) { aviso.textContent = 'No se pudo copiar. Probá enviarlo por WhatsApp.'; }
  };
  $('desglose').replaceChildren(lista, total,
    h('div', {class: 'field'}, h('label', {for: 'c-nombre'}, 'Nombre'), nombre),
    h('div', {class: 'field'}, h('label', {for: 'c-notas'}, 'Notas'), notas,
      h('p', {class: 'hint', style: 'margin-top:6px'}, 'No escribas datos delicados, como documentos, tarjetas o temas de salud.')),
    h('label', {class: 'acepto'}, casilla, h('span', {}, 'Leí y acepto los ', enlace('terminos.html', 'términos y condiciones'), ' y la ', enlace('privacidad.html', 'política de privacidad'), '. Mi nombre y mis notas se usan solo para este pedido.')),
    h('p', {class: 'hint', style: 'margin-top:12px'}, 'Tenés 10 días corridos desde que recibís el pin para ', enlace('devoluciones.html', 'arrepentirte de la compra'), ', sin costo.'), aviso,
    h('div', {class: 'acts'}, enviar, boton('g', 'Copiar pedido', copiar)));
  dibujarPedido();
}

/* ---------- portada ---------- */
// 7 líneas paralelas separadas por "u", medidas sobre el diseño original y recalculadas para cada pantalla
const GROSOR = [8, 8, 8, 6, 4, 3, 2];
let tamPortada = '';
function dibujarPortada() {
  const W = $('portada').clientWidth, H = $('portada').clientHeight;
  if (!W || tamPortada === W + 'x' + H) return;
  tamPortada = W + 'x' + H;
  const u = Math.max(8, Math.min(W / 64, H / 36)), s = 1.165 * u;
  // el título va siempre en el centro; si no entra al lado de la curva (celular), la curva baja y el título queda arriba de ella
  const curva = 12 * u + 2 * s + 16, anchoPC = Math.min(.483 * W, 1500), angosta = (W - anchoPC) / 2 < curva;
  const ancho = angosta ? Math.min(.7 * W, W - 2 * (6 * u + 16)) : anchoPC;
  const oy = Math.max(0, (H - 36 * u) * (angosta ? .85 : .5));
  const y1 = oy + 11 * u, cx = 6 * u + s, yB = y1 + 2 * s + 6 * u, y0 = yB + 3 * s + 6 * u, rho = s + 6 * u;
  document.documentElement.style.setProperty('--u', u + 'px'); // el catálogo usa la misma separación: así las líneas continúan
  $('lineas').setAttribute('viewBox', `0 0 ${W} ${H}`);
  $('lineas').innerHTML = GROSOR.map((g, k) => {
    const r = s + k * u, R = s + (6 - k) * u, yh = y0 + k * u, rk = rho - k * u;
    const d = `M${(6 - k) * u} -40V${y1}A${r} ${r} 0 0 0 ${cx} ${y1 + r}A${R} ${R} 0 0 1 ${cx} ${yB + R}A${r} ${r} 0 0 0 ${cx} ${yh}H${W - rho}A${rk} ${rk} 0 0 1 ${W - k * u} ${y0 + rho}V${H + 40}`;
    return `<path pathLength="1" style="--k:${k}" d="${d}" stroke-width="${g * Math.max(.25, u / 125)}"/>`;
  }).join('');
  // el botón (44 px, a 26 px del título) nunca pisa las líneas
  const alto = ancho * 385 / 1700, top = Math.min(.5 * H, (angosta ? y1 + s : y0) - 16 - 44 - 26 - alto / 2);
  Object.assign($('titulo').style, {width: ancho + 'px', left: (W - ancho) / 2 + 'px', top: top + 'px'});
}
$('portada').addEventListener('click', () => $('catalogo').scrollIntoView({behavior: quieto.matches ? 'auto' : 'smooth'}));
new ResizeObserver(dibujarPortada).observe($('portada'));
// las líneas del costado empiezan a caer cuando el catálogo entra en pantalla
new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { $('catalogo').classList.add('go'); o.disconnect(); } }, {rootMargin: '0px 0px -20% 0px'}).observe($('catalogo'));

for (const a of document.querySelectorAll('.wsp')) a.href = 'https://wa.me/' + whatsapp;
dibujarPortada();
dibujar();
dibujarCuenta();
})();
