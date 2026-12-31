/* PIN EN 3D. Un solo modelo, con las proporciones de las fotos del pin real, que se viste con la foto de cada producto.
   Un único dibujante (WebGL2) hace todos los pines y copia cada uno en su lugar; si el navegador no puede, queda la foto común.
   Medidas en radios del pin: el frente mira a +z. */
(() => {
'use strict';
const lienzo = document.createElement('canvas');
lienzo.width = lienzo.height = 512; // siempre cuadrado: crece si hace falta
const gl = lienzo.getContext('webgl2', {alpha: true, antialias: true, premultipliedAlpha: true});
if (!gl) return;

/* ---------- formas ---------- */
const VUELTAS = 128;
// gira un perfil [r, z] alrededor del eje. Cada tramo es suave por dentro y hace arista con el siguiente.
function torno(tramos, lado) {
  const v = [], idx = [];
  for (const t of tramos) {
    const base = v.length / 6;
    t.forEach(([r, z], i) => {
      const a = t[Math.max(0, i - 1)], b = t[Math.min(t.length - 1, i + 1)];
      let nr = -(b[1] - a[1]) * lado, nz = (b[0] - a[0]) * lado;
      const l = Math.hypot(nr, nz) || 1; nr /= l; nz /= l;
      for (let k = 0; k <= VUELTAS; k++) {
        const g = k / VUELTAS * Math.PI * 2, c = Math.cos(g), s = Math.sin(g);
        v.push(r * c, r * s, z, nr * c, nr * s, nz);
      }
      if (i) for (let k = 0; k < VUELTAS; k++) {
        const p = base + (i - 1) * (VUELTAS + 1) + k, q = p + VUELTAS + 1;
        idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    });
  }
  return {v, idx};
}
// alambre: un tubo que sigue una curva suave por los puntos
function alambre(pts, radio) {
  const c = [], N = 8, L = 10, v = [], idx = [];
  const cr = (a, b, d, e, t) => a.map((_, i) => .5 * (2 * b[i] + (d[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * d[i] - e[i]) * t * t + (3 * b[i] - a[i] - 3 * d[i] + e[i]) * t * t * t));
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < N; k++) c.push(cr(pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)], k / N));
  c.push(pts.at(-1));
  const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const uno = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
  let u = [0, 1, 0];
  c.forEach((p, i) => {
    const t = uno(c[Math.min(c.length - 1, i + 1)].map((x, j) => x - c[Math.max(0, i - 1)][j]));
    const w = uno(cruz(t, u)); u = uno(cruz(w, t)); // el marco se arrastra para que el tubo no se retuerza
    for (let k = 0; k <= L; k++) {
      const g = k / L * Math.PI * 2, n = u.map((x, j) => x * Math.cos(g) + w[j] * Math.sin(g));
      v.push(...p.map((x, j) => x + n[j] * radio), ...n);
    }
    if (i) for (let k = 0; k < L; k++) { const a = (i - 1) * (L + 1) + k, b = a + L + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  });
  return {v, idx};
}
const tapa = [];
for (let i = 0; i <= 12; i++) { const r = .86 * i / 12; tapa.push([r, .075 - .03 * (r / .86) ** 2]); }
for (let i = 1; i <= 12; i++) { const t = i / 12 * Math.PI / 2; tapa.push([.86 + .14 * Math.sin(t), -.035 + .08 * Math.cos(t)]); }
tapa.push([.998, -.05], [.99, -.068], [.976, -.082], [.958, -.088], [.945, -.084]);
const base = [
  [[.94, -.05], [.945, -.07], [.941, -.084], [.93, -.092], [.916, -.091], [.904, -.084]],
  [[.904, -.084], [.86, -.064], [.80, -.042], [.75, -.026], [.732, -.021]],
  [[.732, -.021], [.72, -.018], [.36, -.018], [0, -.018]]];
// alfiler visto desde atrás: x hacia la derecha del que mira, altura y, y cuánto sobresale de la base
const resorte = [];
for (let i = 0; i <= 16; i++) { const g = -Math.PI / 2 + i / 16 * Math.PI * 4; resorte.push([.445 - .042 * Math.sin(g), .272 + i / 16 * .035, .055 + .042 * Math.cos(g)]); }
const aguja = [[-.45, .262, .085], [-.2, .266, .085], [.1, .268, .085], [.38, .27, .085], ...resorte, [.36, .31, 0], [.1, .31, -.002], [-.2, .31, -.002], [-.35, .31, .0],
  [-.42, .325, .05], [-.468, .315, .09], [-.475, .26, .13], [-.45, .205, .165], [-.415, .182, .17], [-.375, .2, .16], [-.342, .255, .14], [-.332, .31, .115], [-.36, .338, .09], [-.4, .325, .07], [-.425, .295, .06]]
  .map(([x, y, d]) => [-x, y, -.018 - d]);

const FORMAS = {tapa: torno([tapa], 1), base: torno(base, 1), aguja: alambre(aguja, .0135)};
FORMAS.base.v.forEach((x, i, v) => { if (i % 6 > 2) v[i] = -x; }); // la base mira hacia atrás

/* ---------- dibujante ---------- */
const VS = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n;
uniform mat3 uR; uniform float uZ, uEsc, uPlano, uMet;
out vec3 vP, vN, vO;
void main(){
  vec3 o = p, m = n;
  // la tapa de metal queda apenas por dentro del diseño
  o = mix(o, o*vec3(.985,.985,.97) - vec3(0,0,.006), uMet);
  // al desarmarlo, el papel y la lámina quedan planos
  o = mix(o, vec3(o.xy, .02), uPlano); m = normalize(mix(m, vec3(0,0,1), uPlano));
  vO = o; vec3 w = uR*(o + vec3(0,0,uZ)); vP = w; vN = uR*m;
  float d = 5.2 - w.z;
  gl_Position = vec4(w.xy*uEsc*5.2, 1.5714*d - 5.1429, d);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vP, vN, vO; uniform mat3 uR; uniform int uParte; uniform float uPlano, uVer; uniform vec2 uRec; uniform sampler2D uFoto;
out vec4 color;
float azar(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float ruido(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(azar(i),azar(i+vec2(1,0)),f.x), mix(azar(i+vec2(0,1)),azar(i+vec2(1,1)),f.x), f.y); }
// el cuarto que se refleja: ventana a la izquierda, luz angosta a la derecha, piso oscuro
vec3 cuarto(vec3 d){
  vec3 c = mix(vec3(.13,.11,.15), vec3(.62,.60,.62), smoothstep(-.75,.85,d.y+.18*d.x));
  float v = smoothstep(.34,.62,-d.x)*smoothstep(-.72,-.35,d.y)*smoothstep(.97,.72,d.y);
  float a = smoothstep(.55,.68,d.x)*smoothstep(.93,.82,d.x)*smoothstep(-.6,-.3,d.y);
  c = mix(c, vec3(.16,.14,.19), smoothstep(.1,.5,d.x)*(1.-smoothstep(.5,.75,d.x))*.75);
  return c + v*vec3(2.9,3.,3.2)*(.55+.45*smoothstep(-.6,.6,d.y)) + a*vec3(1.5,1.35,1.1) + smoothstep(.75,.95,d.y)*vec3(1.2);
}
void main(){
  vec3 V = normalize(vec3(0,0,5.2) - vP), N = normalize(vN);
  bool dorso = dot(N,V) < 0.; if (dorso) N = -N;
  float r = length(vO.xy), ang = atan(vO.y, vO.x);
  if (uParte == 2) { // agujeros del alfiler
    vec2 q = vec2(abs(vO.x) - .385, vO.y - .325);
    if (length(q) < .095) discard;
    N = normalize(N - uR*vec3(q,0.)*smoothstep(.112,.097,length(q))*5.);
  }
  if (uParte == 0 || uParte == 4) {
    // arrugas de la lámina, solo en el canto
    float k = smoothstep(-.015,-.06,vO.z)*(1.-uPlano);
    N = normalize(N + uR*vec3(-sin(ang),cos(ang),0.)*k*.55*sin(ang*64. + 3.*sin(ang*7.) + 2.*sin(ang*17.)));
    float nv = max(dot(N,V),0.), F = .04 + .96*pow(1.-nv,5.);
    vec3 brillo = cuarto(reflect(-V,N))*F;
    if (uParte == 4) { float a = clamp(.07 + F*.8, 0., .7); vec3 c = min(vec3(.9,.95,1.)*a*.8 + brillo, 1.); color = vec4(c, max(a, max(c.r,max(c.g,c.b))))*uVer; return; }
    vec2 q = vO.xy/max(r,1e-4)*min(r,.985);
    vec4 t = texture(uFoto, .5 + .5*q*uRec);
    vec3 c = dorso ? vec3(.93) : mix(vec3(1), t.rgb, t.a);
    float luz = .80 + .26*clamp(dot(N, normalize(vec3(-.45,.5,.8))),0.,1.);
    c = c*luz*(dorso ? .85 : 1.) + (dorso ? vec3(0) : brillo);
    c *= 1. - .3*smoothstep(-.06,-.088,vO.z)*(1.-uPlano);
    color = vec4(min(c,1.), 1); return;
  }
  // metal cepillado
  float x = uParte == 3 ? 0. : 1., raya = ruido(vec2(vO.x*170., vO.y*5.)) - .5;
  N = normalize(N + uR*vec3(1,0,0)*raya*.07*x);
  vec3 R = reflect(-V,N);
  vec3 e = cuarto(R)*.6 + .2*(cuarto(normalize(R+vec3(.09,.05,0))) + cuarto(normalize(R-vec3(.09,.05,0))));
  e = min(e, .75 + e*.22);
  vec3 c = (1. - exp(-e*1.25))*vec3(.98,.96,.93)*(1. + raya*.10*x);
  if (uParte == 2) c *= 1. - .35*smoothstep(.012,0.,abs(r-.732)) - .3*smoothstep(.9,.91,r)*smoothstep(.925,.915,r);
  if (uParte == 1 && dorso) c *= .45;
  color = vec4(min(c,1.), 1);
}`;
const sombra = (tipo, src) => { const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); return s; };
const prog = gl.createProgram();
gl.attachShader(prog, sombra(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sombra(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('Pin 3D:', gl.getProgramInfoLog(prog), ...gl.getAttachedShaders(prog).map(s => gl.getShaderInfoLog(s))); return; }
gl.useProgram(prog);
const U = Object.fromEntries(['uR', 'uZ', 'uEsc', 'uPlano', 'uMet', 'uParte', 'uRec', 'uVer'].map(n => [n, gl.getUniformLocation(prog, n)]));
for (const f of Object.values(FORMAS)) {
  f.vao = gl.createVertexArray(); gl.bindVertexArray(f.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(f.v), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(f.idx), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  f.n = f.idx.length; delete f.v; delete f.idx;
}
gl.enable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

const texturas = new Map(); // las últimas 24 fotos usadas
function textura(img) {
  const k = img.currentSrc || img.src;
  let t = texturas.get(k);
  if (t) texturas.delete(k);
  else {
    t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (texturas.size >= 24) { const [viejo, tv] = texturas.entries().next().value; gl.deleteTexture(tv); texturas.delete(viejo); }
  }
  texturas.set(k, t);
  return t;
}

// cada pieza se mueve en su tramo del recorrido: sale la lámina, despus el diseño, la base y la tapa. Al armar es la misma película al revs
const curva = x => { x = Math.max(0, Math.min(1, x)); return x * x * x * (x * (6 * x - 15) + 10); };
const chica = document.createElement('canvas'), xc = chica.getContext('2d'); // la sombra se hace en chico y se agranda: es borrosa igual y mucho más liviana
// pose: giro (izquierda-derecha), alza (arriba-abajo), abre (0 armado, 1 desarmado), cierre (apretoncito al terminar de armar)
function dibujar(cv, img, {giro, alza, abre = 0, cierre = 0}) {
  const n = cv.width;
  if (!n || gl.isContextLost()) return;
  if (lienzo.width < n) lienzo.width = lienzo.height = n;
  gl.viewport(0, 0, n, n); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const c = Math.cos(giro), s = Math.sin(giro), C = Math.cos(alza), S = Math.sin(alza);
  gl.uniformMatrix3fv(U.uR, false, [c, S * s, -C * s, 0, C, S, s, -S * c, C * c]);
  gl.uniform1f(U.uEsc, (.82 - .27 * curva(abre / .85)) * (1 - .04 * Math.sin(Math.PI * cierre)));
  const lam = curva(abre / .6), dis = curva((abre - .14) / .6), bas = curva((abre - .26) / .6), tap = curva((abre - .4) / .6);
  gl.bindTexture(gl.TEXTURE_2D, textura(img));
  const w = img.naturalWidth, h = img.naturalHeight, m = Math.min(w, h);
  gl.uniform2f(U.uRec, m / w, m / h);
  const pieza = (parte, forma, z, plano = 0) => {
    gl.uniform1i(U.uParte, parte); gl.uniform1f(U.uZ, z); gl.uniform1f(U.uPlano, plano); gl.uniform1f(U.uMet, parte === 1 ? 1 : 0);
    gl.bindVertexArray(forma.vao); gl.drawElements(gl.TRIANGLES, forma.n, gl.UNSIGNED_SHORT, 0);
  };
  pieza(3, FORMAS.aguja, -.95 * bas); pieza(2, FORMAS.base, -.95 * bas); pieza(1, FORMAS.tapa, -.3 * tap); pieza(0, FORMAS.tapa, .35 * dis, dis);
  if (abre > 0) { gl.uniform1f(U.uVer, Math.min(1, lam * 6)); gl.enable(gl.BLEND); gl.depthMask(false); pieza(4, FORMAS.tapa, .002 + lam, lam); gl.depthMask(true); gl.disable(gl.BLEND); }
  const x = cv.getContext('2d');
  x.clearRect(0, 0, n, n);
  const m6 = Math.ceil(n / 6);
  if (chica.width !== m6) chica.width = chica.height = m6; else xc.clearRect(0, 0, m6, m6);
  xc.shadowColor = 'rgba(25,4,40,.55)'; xc.shadowBlur = m6 * .045; xc.shadowOffsetX = m6 * 2.012; xc.shadowOffsetY = m6 * .028;
  xc.drawImage(lienzo, 0, lienzo.height - n, n, n, -2 * m6, 0, m6, m6);
  x.drawImage(chica, 0, 0, n, n);
  x.drawImage(lienzo, 0, lienzo.height - n, n, n, 0, 0, n, n);
}

/* ---------- uso en la página ---------- */
const REPOSO = {giro: .30, alza: .12};
const quieto = matchMedia('(prefers-reduced-motion: reduce)');
const activos = new Set();
lienzo.addEventListener('webglcontextlost', () => { for (const a of activos) a.apagar(); activos.clear(); });

function montar(caja, img) {
  const cv = document.createElement('canvas'); cv.className = 'pin3d'; cv.setAttribute('aria-hidden', 'true');
  cv.width = cv.height = 0; caja.append(cv);
  const pose = {...REPOSO, abre: 0, cierre: 0}, meta = {...REPOSO};
  let cuadro = 0, antes = 0, viaje = null, destino = 0;
  const ya = () => { if (cv.width) dibujar(cv, img, pose); };
  const paso = t => {
    const dt = antes ? Math.min(50, t - antes) : 16; antes = t; cuadro = 0;
    let falta = false;
    if (pose.abre !== destino) {
      const d = destino - pose.abre, p = dt / 1900;
      pose.abre = Math.abs(d) <= p ? destino : pose.abre + Math.sign(d) * p;
      if (!pose.abre) pose.cierre = 1;
      falta = true;
    } else if (pose.cierre) { pose.cierre = Math.max(0, pose.cierre - dt / 280); falta = true; }
    if (viaje) {
      viaje.t += dt / viaje.ms;
      const e = curva(viaje.t);
      for (const k of ['giro', 'alza']) pose[k] = viaje.de[k] + (meta[k] - viaje.de[k]) * e;
      if (viaje.t >= 1) viaje = null;
      falta = true;
    } else for (const k of ['giro', 'alza']) { const d = meta[k] - pose[k]; if (Math.abs(d) > .0015) { pose[k] += d * (1 - Math.exp(-dt / 130)); falta = true; } else pose[k] = meta[k]; }
    ya();
    if (falta && cv.isConnected) cuadro = requestAnimationFrame(paso); else antes = 0;
  };
  const obj = {cv, pose, meta,
    mover(nueva, directo) { // directo: sin animación, para el arrastre o si la persona pidió menos movimiento
      Object.assign(meta, nueva); viaje = null;
      if (directo || quieto.matches) Object.assign(pose, nueva);
      if (!cuadro) cuadro = requestAnimationFrame(paso);
    },
    // lo que se pide con un botón siempre se ve en movimiento; solo la vuelta automática del comienzo respeta "menos movimiento"
    viajar(nueva, ms) { Object.assign(meta, nueva); viaje = {de: {...pose}, t: 0, ms}; if (!cuadro) cuadro = requestAnimationFrame(paso); },
    abrir(si) { destino = si ? 1 : 0; },
    prender() {
      if (!img.naturalWidth || gl.isContextLost()) return;
      const n = Math.min(1000, Math.round(cv.clientWidth * Math.min(2, devicePixelRatio || 1)));
      if (!n) return;
      if (cv.width !== n) cv.width = cv.height = n;
      ya(); caja.classList.add('en3d'); activos.add(obj);
    },
    apagar() { cv.width = cv.height = 0; caja.classList.remove('en3d'); activos.delete(obj); }};
  return obj;
}

// en la lista: solo se dibujan los que están cerca de la pantalla
const vistas = new WeakMap();
const cerca = new IntersectionObserver(es => { for (const e of es) { const v = vistas.get(e.target); v.visible = e.isIntersecting; if (v.visible) v.prender(); else v.apagar(); } }, {rootMargin: '250px'});
const tam = new ResizeObserver(es => { for (const e of es) { const v = vistas.get(e.target); if (v.visible) v.prender(); } });
function tarjeta(caja, img, zona) {
  const v = montar(caja, img);
  vistas.set(caja, v);
  img.addEventListener('load', () => { if (v.visible) v.prender(); });
  cerca.observe(caja); tam.observe(caja);
  zona.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const r = caja.getBoundingClientRect(), a = x => Math.max(-1, Math.min(1, x));
    v.mover({giro: .55 * a((e.clientX - r.left) / r.width * 2 - 1), alza: .45 * a((e.clientY - r.top) / r.height * 2 - 1)});
  });
  zona.addEventListener('pointerleave', () => v.mover(REPOSO));
}

// ampliado: se gira con el dedo, el mouse o las flechas del teclado
function visor(caja, img) {
  const v = montar(caja, img), {cv, pose, meta} = v;
  let toma = null, giroLibre = 0;
  const iniciar = () => {
    if (!cv.isConnected) return;
    if (!quieto.matches && !v.empezo) { Object.assign(pose, {giro: REPOSO.giro - 4.2, alza: .3}); v.empezo = true; }
    v.prender(); if (!v.listo) { v.listo = true; v.mover({}); }
  };
  img.addEventListener('load', iniciar);
  new ResizeObserver(iniciar).observe(caja);
  cv.addEventListener('pointerdown', e => { toma = {x: e.clientX, y: e.clientY, giro: pose.giro, alza: pose.alza}; giroLibre = 0; v.mover({giro: pose.giro, alza: pose.alza}, true); cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    if (!toma) return;
    giroLibre = e.movementX || 0;
    v.mover({giro: toma.giro + (e.clientX - toma.x) * .011, alza: Math.max(-1.2, Math.min(1.2, toma.alza + (e.clientY - toma.y) * .009))}, true);
  });
  const soltar = () => { if (!toma) return; toma = null; if (Math.abs(giroLibre) > 2) v.mover({giro: pose.giro + Math.max(-40, Math.min(40, giroLibre)) * .03}); };
  cv.addEventListener('pointerup', soltar); cv.addEventListener('pointercancel', soltar);
  caja.addEventListener('keydown', e => {
    const d = {ArrowLeft: [-.35, 0], ArrowRight: [.35, 0], ArrowUp: [0, -.25], ArrowDown: [0, .25]}[e.key];
    if (!d) return;
    e.preventDefault(); v.mover({giro: meta.giro + d[0], alza: Math.max(-1.2, Math.min(1.2, meta.alza + d[1]))});
  });
  return {
    vuelta() { // muestra el lado contrario al que se ve
      const media = Math.round((meta.giro - REPOSO.giro) / Math.PI) + 1;
      v.viajar({giro: media * Math.PI + REPOSO.giro, alza: REPOSO.alza}, 1000);
    },
    piezas(si) { const v0 = Math.round(meta.giro / (2 * Math.PI)) * 2 * Math.PI; v.abrir(si); v.viajar({giro: v0 + (si ? .92 : REPOSO.giro), alza: si ? .22 : REPOSO.alza}, 1700); }
  };
}
window.Pin3D = {tarjeta, visor};
})();
