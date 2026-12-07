// Interactive per-Gaussian identity viewer (three.js points). Data: static/pcd/scenes.json + <scene>.bin
// (built by project_page_build/build_pcd.py). One point = one Gaussian.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

THREE.ColorManagement.enabled = false;            // colors are already sRGB; draw them as-is

const root = document.getElementById('viewer3d');
const stage = document.getElementById('v-stage');
const load = document.getElementById('v-load');
const prog = document.getElementById('v-prog');
const info = document.getElementById('v-info');
const legend = document.getElementById('v-legend');
const sceneBar = document.getElementById('v-scenes');
const modeBar = document.getElementById('v-modes');
const btn = Object.fromEntries([...root.querySelectorAll('[data-act]')].map(b => [b.dataset.act, b]));

const BG = new THREE.Vector3(11 / 255, 11 / 255, 14 / 255);
const PAL_W = 256;
const state = { scenes: [], cur: null, mode: 1, sel: -1, iso: false, removed: new Set() };
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const cache = new Map();
let renderer, camera, controls, points, material, palData, palTex, initView, running = false, visible = false, anim = null;

// ---------------------------------------------------------------- palette (same as the paper's figures)
function hls2rgb(h, l, s) {
  const m2 = l <= 0.5 ? l * (1 + s) : l + s - l * s, m1 = 2 * l - m2;
  const v = hue => {
    hue = ((hue % 1) + 1) % 1;
    if (hue < 1 / 6) return m1 + (m2 - m1) * hue * 6;
    if (hue < 0.5) return m2;
    if (hue < 2 / 3) return m1 + (m2 - m1) * (2 / 3 - hue) * 6;
    return m1;
  };
  return [v(h + 1 / 3), v(h), v(h - 1 / 3)];
}
function idColor(i) {
  if (i <= 0) return [178, 178, 178];
  const h = (i * 1.6180339887) % 1, s = 0.5 + (i % 2) * 0.5;
  return hls2rgb(h, 0.5, s).map(c => { const v = Math.trunc(c * 255); return Math.round(v + (255 - v) * 0.15); });
}
const css = c => `rgb(${c[0]},${c[1]},${c[2]})`;

// ---------------------------------------------------------------- shaders
const vertexShader = /* glsl */`
  attribute vec3 rgb;
  attribute float idF;
  attribute float idS;
  attribute float psize;
  uniform sampler2D uPal;
  uniform int uMode;
  uniform float uSel;
  uniform float uIso;
  uniform float uScale;
  uniform float uMaxPx;
  uniform vec3 uBg;
  varying vec3 vCol;
  vec4 pal(float id) { int i = int(id + 0.5); return texelFetch(uPal, ivec2(i % ${PAL_W}, i / ${PAL_W}), 0); }
  void main() {
    vec4 pf = pal(idF);
    bool sel = uSel >= 0.0 && abs(idF - uSel) < 0.5;
    if (pf.a < 0.5 || (uIso > 0.5 && !sel)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
    vec3 c;
    if (uMode == 0) c = rgb;
    else if (uMode == 1) c = pf.rgb;
    else c = idS < 0.5 ? vec3(0.698) : pal(idS).rgb;
    if (uSel >= 0.0) {
      if (sel) { if (uMode == 0) c = mix(c, pf.rgb, 0.5); }
      else if (uIso < 0.5) c = mix(c, uBg, 0.8);
    }
    vCol = c;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(psize * uScale / -mv.z, 1.0, uMaxPx);
  }`;
const fragmentShader = /* glsl */`
  varying vec3 vCol;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r2 = dot(d, d);
    if (r2 > 0.25) discard;
    gl_FragColor = vec4(vCol * (1.0 - 0.6 * r2), 1.0);
  }`;

// ---------------------------------------------------------------- setup
function fail(msg) {
  load.classList.remove('hide');
  load.innerHTML = `<div class="viewer-error">${msg}</div>`;
}

function init() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
  if (!gl) { fail('The 3D viewer needs WebGL 2, which this browser does not provide.'); return false; }
  renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x0b0b0e, 1);
  stage.prepend(canvas);
  camera = new THREE.PerspectiveCamera(50, 1, 0.01, 100);
  controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.7, zoomSpeed: 0.9, panSpeed: 0.8,
                            minDistance: 0.25, maxDistance: 9, screenSpacePanning: true, autoRotate: !calm, autoRotateSpeed: 0.55 });
  controls.addEventListener('start', () => { controls.autoRotate = false; anim = null; });
  material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: { uPal: { value: null }, uMode: { value: state.mode }, uSel: { value: -1 }, uIso: { value: 0 },
                uScale: { value: 1 }, uMaxPx: { value: 16 }, uBg: { value: BG } }
  });
  new ResizeObserver(resize).observe(stage);
  resize();

  let down = null;
  canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', e => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
    down = null;
    if (moved < 6 && dt < 600) pick(e);
  });
  // entries can arrive batched (e.g. a jump scroll while data is parsing): the last one is the current state
  new IntersectionObserver(es => { visible = es[es.length - 1].isIntersecting; if (visible) loop(); }).observe(stage);
  return true;
}

function resize() {
  if (!renderer) return;
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  if (state.cur) {                                              // portrait screens: widen the view to keep the scene in frame
    const base = THREE.MathUtils.degToRad(state.cur.camera.fov) / 2, a = Math.min(camera.aspect / 1.6, 1);
    camera.fov = Math.min(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(base) / a)), 85);
  }
  camera.updateProjectionMatrix();
  const dpr = renderer.getPixelRatio();
  material.uniforms.uScale.value = (h * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  material.uniforms.uMaxPx.value = 9 * dpr;                     // same cap as the video's point renders
}

function loop() {
  if (running) return;
  running = true;
  const tick = () => {
    if (!visible) { running = false; return; }
    if (anim) {
      const u = Math.min((performance.now() - anim.t0) / 700, 1), s = u * u * (3 - 2 * u);
      camera.position.lerpVectors(anim.p0, anim.p1, s);
      controls.target.lerpVectors(anim.q0, anim.q1, s);
      if (u >= 1) anim = null;
    }
    controls.update();
    renderer.render(scene3, camera);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
const scene3 = new THREE.Scene();

// ---------------------------------------------------------------- data
async function fetchBin(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const total = +res.headers.get('Content-Length') || 0;
  if (!res.body || !total) return res.arrayBuffer();
  const reader = res.body.getReader(), chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onProgress(Math.min(got / total, 1));
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

async function getScene(m) {
  if (cache.has(m.name)) return cache.get(m.name);
  const buf = await fetchBin(`static/pcd/${m.name}.bin`, f => { prog.style.width = `${(f * 100).toFixed(0)}%`; });
  const n = m.n;
  const q = new Uint16Array(buf, 0, 3 * n), idF = new Uint16Array(buf, 6 * n, n), idS = new Uint16Array(buf, 8 * n, n);
  const rgb = new Uint8Array(buf, 10 * n, 3 * n), sz = new Uint8Array(buf, 13 * n, n);
  const pos = new Float32Array(3 * n), psize = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) pos[3 * i + k] = m.lo[k] + (q[3 * i + k] / 65535) * (m.hi[k] - m.lo[k]);
    psize[i] = Math.exp(m.size_log[0] + (sz[i] / 255) * (m.size_log[1] - m.size_log[0]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('rgb', new THREE.BufferAttribute(rgb, 3, true));
  g.setAttribute('idF', new THREE.BufferAttribute(idF, 1));
  g.setAttribute('idS', new THREE.BufferAttribute(idS, 1));
  g.setAttribute('psize', new THREE.BufferAttribute(psize, 1));
  g.computeBoundingSphere();
  const count = new Map(), unl = new Map();
  for (let i = 0; i < n; i++) {
    count.set(idF[i], (count.get(idF[i]) || 0) + 1);
    if (idS[i] === 0) unl.set(idF[i], (unl.get(idF[i]) || 0) + 1);
  }
  const d = { g, idF, count, unl };
  cache.set(m.name, d);
  return d;
}

function makePalette(maxId) {
  const rows = Math.ceil((maxId + 1) / PAL_W);
  palData = new Uint8Array(PAL_W * rows * 4);
  for (let i = 0; i < PAL_W * rows; i++) {
    const c = idColor(i);
    palData.set([c[0], c[1], c[2], 255], 4 * i);
  }
  if (palTex) palTex.dispose();
  palTex = new THREE.DataTexture(palData, PAL_W, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  palTex.needsUpdate = true;
  material.uniforms.uPal.value = palTex;
}

async function showScene(i) {
  const m = state.scenes[i];
  state.cur = m;
  [...sceneBar.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
  load.classList.remove('hide');
  prog.style.width = '0%';
  let d;
  try { d = await getScene(m); } catch (err) { fail(`Could not load the scene (${err.message}).`); return; }
  if (state.cur !== m) return;                                  // another scene was picked meanwhile
  if (points) scene3.remove(points);
  makePalette(m.max_id);
  points = new THREE.Points(d.g, material);
  points.frustumCulled = false;
  scene3.add(points);
  state.data = d;
  state.removed.clear();
  setSel(-1);
  const c = m.camera;
  camera.fov = c.fov;
  camera.position.fromArray(c.position);
  controls.target.fromArray(c.target);
  initView = { p: camera.position.clone(), q: controls.target.clone() };
  controls.autoRotate = !calm;
  resize();
  controls.update();
  load.classList.add('hide');
  loop();
}

// ---------------------------------------------------------------- interaction
const raycaster = new THREE.Raycaster();
function pick(e) {
  if (!points) return;
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  raycaster.params.Points.threshold = camera.position.distanceTo(controls.target) * 0.006;
  const hits = raycaster.intersectObject(points, false);
  const idF = state.data.idF;
  for (const h of hits) {
    const id = idF[h.index];
    if (id === 0 || state.removed.has(id) || (state.iso && id !== state.sel)) continue;
    setSel(id === state.sel ? -1 : id);
    return;
  }
  setSel(-1);
}

function setSel(id) {
  state.sel = id;
  if (id < 0) state.iso = false;
  material.uniforms.uSel.value = id;
  material.uniforms.uIso.value = state.iso ? 1 : 0;
  btn.remove.disabled = btn.isolate.disabled = btn.clear.disabled = id < 0;
  btn.isolate.textContent = state.iso ? 'Show all' : 'Isolate';
  btn.restore.disabled = state.removed.size === 0;
  if (id < 0) {
    info.innerHTML = state.removed.size
      ? `${state.removed.size} object${state.removed.size > 1 ? 's' : ''} removed. Click another object, or restore all.`
      : 'Click an object to select it.';
    return;
  }
  const n = state.data.count.get(id) || 0, u = state.data.unl.get(id) || 0;
  const extra = state.mode === 2 ? ` · <b>${Math.round((100 * u) / Math.max(n, 1))}%</b> unlabeled without completion` : '';
  info.innerHTML = `<span class="sw" style="background:${css(idColor(id))}"></span>` +
    `<span>Instance <b>${id}</b> · ${n.toLocaleString('en-US')} Gaussians${extra}</span>`;
}

function setLegend() {
  const dots = [3, 8, 13, 21].map(i => `<i style="background:${css(idColor(i))};margin-right:-4px;border:1px solid #fff"></i>`).join('');
  legend.innerHTML = [
    '<div class="row">Gaussians as RGB points</div>',
    `<div class="row"><span>${dots}</span>&nbsp; one color per instance</div>`,
    `<div class="row"><span>${dots}</span>&nbsp; labeled &nbsp;<i style="background:#b2b2b2"></i> no identity</div>`
  ][state.mode];
}

modeBar.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  state.mode = +b.dataset.mode;
  [...modeBar.children].forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  material.uniforms.uMode.value = state.mode;
  setLegend();
  setSel(state.sel);
});

btn.remove.addEventListener('click', () => {
  if (state.sel < 0) return;
  state.removed.add(state.sel);
  palData[4 * state.sel + 3] = 0;
  palTex.needsUpdate = true;
  state.iso = false;
  setSel(-1);
});
btn.isolate.addEventListener('click', () => { state.iso = !state.iso; setSel(state.sel); });
btn.clear.addEventListener('click', () => setSel(-1));
btn.restore.addEventListener('click', () => {
  state.removed.forEach(id => { palData[4 * id + 3] = 255; });
  palTex.needsUpdate = true;
  state.removed.clear();
  setSel(-1);
});
btn.reset.addEventListener('click', () => {
  if (!initView) return;
  anim = { t0: performance.now(), p0: camera.position.clone(), p1: initView.p, q0: controls.target.clone(), q1: initView.q };
  loop();
});

// ---------------------------------------------------------------- boot when the viewer comes into view
async function boot() {
  if (!init()) return;
  try {
    state.scenes = (await (await fetch('static/pcd/scenes.json')).json()).scenes;
  } catch (err) { fail('Could not load the scene list.'); return; }
  sceneBar.innerHTML = state.scenes.map((s, i) =>
    `<button type="button" aria-pressed="${i === 0}" title="${s.dataset} · ${s.label}">${s.label[0].toUpperCase() + s.label.slice(1)}</button>`).join('');
  sceneBar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) showScene([...sceneBar.children].indexOf(b));
  });
  setLegend();
  showScene(0);
}
const bootObs = new IntersectionObserver(es => {
  if (es.some(e => e.isIntersecting)) { bootObs.disconnect(); boot(); }
}, { rootMargin: '400px 0px' });
bootObs.observe(root);
