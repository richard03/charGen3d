import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SkinnedLines, createPosing } from './rig.js';
import { Brain } from './brain/brain.js';
import { parseCommand } from './brain/commands.js';
import { PARAMS } from './shape/shape.js';
import { SHAPE_MENU } from './shape/adjectives.js';
import { FACE, FACE_KEYS } from './face/face.js';
import { COLOR_MENU, DEFAULT_COLORS, DEFAULT_HAIR, NATURAL_SHADOW, paintedColors, naturalLips } from './color/colors.js';
import { describe, difference, hasTag, readDescription, tagColor, tagTest, toggleTag } from './character/describe.js';
import { GROOM_ROWS } from './character/numbers.js';
import { GROOM_MENU, emptyGroom, groomFor, hasBeard } from './hair/styles.js';

import { createBody, EYE_TRIS, paintBody } from './character/model.js';
import { characterFile } from './character/file.js';

const BASE = import.meta.env.BASE_URL;
// Trojúhelníky celé postavy včetně očí v úrovních exportovaných z Blenderu.
// Jemnější úrovně 2 a 3 leží v public/models, ale aplikace je nepotřebuje.
const LOD_TRIS = [23_336, 86_856];
const PRESETS = [5000, 7000, 15_000, 30_000]; // Základ, 1, 2, Plný
const MIN_TRIS = 500;
const DEFAULT_TRIS = PRESETS[3];
const MAX_TRIS = PRESETS[3];
const MIDDLE = 0.86;
const NAMES = { male: 'Muž', female: 'Žena' };
const $ = (s) => document.querySelector(s);
const canvas = $('#view');
const words = $('#words'); // vlevo slovní popis
const detail = $('#detail'); // vpravo táhla a podrobnosti
const statusEl = $('#status');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#3a3f44');
scene.fog = new THREE.Fog('#3a3f44', 8, 16);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.3;

const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 50);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.minDistance = 0.2;
controls.maxDistance = 8;
controls.maxPolarAngle = Math.PI * 0.52; // kamera zůstane nad podlahou
controls.autoRotateSpeed = 1.5;

const key = new THREE.DirectionalLight('#fff1e2', 3);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.5, far: 9 });
key.shadow.normalBias = 0.008;
key.target.position.y = MIDDLE;
const rim = new THREE.DirectionalLight('#a9c8e8', 1.6);
rim.target.position.y = MIDDLE;
// Světla a podlaha jdou s postavami, aby při chůzi nevyšly ze scény.
const follow = new THREE.Group();
follow.add(key, key.target, rim, rim.target);
scene.add(follow);

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(16, 64).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: '#42474c', roughness: 1 }),
);
floor.receiveShadow = true;
// Mřížka po metru, podle které je vidět, že se postava opravdu posouvá.
const grid = new THREE.GridHelper(32, 32, '#7b848c', '#7b848c');
grid.position.y = 0.001;
Object.assign(grid.material, { transparent: true, opacity: 0.6, depthWrite: false });
scene.add(floor, grid);

function checkerTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    g.fillStyle = `hsl(${(x >> 2) * 45} 45% ${(x + y) % 2 ? 72 - (y >> 2) * 3 : 42 - (y >> 2) * 2}%)`;
    g.fillRect(x * 32, y * 32, 32, 32);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; // UV jsou v UDIM dlaždicích, tedy i mimo 0–1
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

// Povrch odsuneme do hloubky, aby čáry sítě neproblikávaly.
const offset = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
const surfaces = {
  clay: new THREE.MeshStandardMaterial({ color: '#b98a70', roughness: 0.62, ...offset }),
  normal: new THREE.MeshNormalMaterial(offset),
  uv: new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.8, ...offset }),
};
const wireMaterial = new THREE.LineBasicMaterial({ color: '#14181b', transparent: true, opacity: 0.7 });

async function loadEdges(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return new Uint32Array(await res.arrayBuffer());
}

function makeWire(mesh, edges) {
  const geo = new THREE.BufferGeometry();
  for (const name of ['position', 'skinIndex', 'skinWeight']) geo.setAttribute(name, mesh.geometry.attributes[name]);
  geo.setIndex(new THREE.BufferAttribute(edges, 1));
  return new SkinnedLines(geo, wireMaterial, mesh);
}

async function loadBody(sex, lod) {
  const [body, edges] = await Promise.all([
    createBody(sex, lod, surfaces.clay),
    loadEdges(`${BASE}models/body_${sex}_lod${lod}.edges.bin`),
  ]);
  body.quadWire = body.wire = makeWire(body.skins[0], edges);
  body.skins[0].add(body.wire);
  return body;
}

const cache = new Map();
function getBody(sex, lod) {
  const id = `${sex}${lod}`;
  if (!cache.has(id)) {
    const p = loadBody(sex, lod);
    p.catch(() => cache.delete(id)); // po chybě umožní nový pokus
    cache.set(id, p);
  }
  return cache.get(id);
}

const worker = new Worker(new URL('./simplify.worker.js', import.meta.url), { type: 'module' });
const jobs = new Map();
let jobId = 0;
worker.onmessage = ({ data }) => {
  const job = jobs.get(data.id);
  jobs.delete(data.id);
  if (data.error) job.reject(new Error(data.error));
  else job.resolve(data.result);
};
worker.onerror = (e) => {
  for (const job of jobs.values()) job.reject(new Error(e.message));
  jobs.clear();
};

// Vrátí nové indexy pro jednotlivé meshe, nebo null, pokud stačí původní geometrie.
function simplifyBody(body, tris, lod) {
  if (tris === LOD_TRIS[lod]) return null;
  const eye = Math.min(EYE_TRIS, Math.round((tris * EYE_TRIS) / LOD_TRIS[0]));
  const parts = body.meshes.map(({ mesh, full }) => ({
    index: new Uint32Array(full.index.array),
    ...body.shape.detailSource(mesh),
    uv: full.attributes.uv.array,
    triangles: body.skins.includes(mesh) ? tris - 2 * eye : eye,
  }));
  return new Promise((resolve, reject) => {
    const id = ++jobId;
    jobs.set(id, { resolve, reject });
    worker.postMessage({ id, parts }, parts.map((p) => p.index.buffer));
  });
}

function triangleEdges(index) {
  const seen = new Set();
  const out = [];
  for (let i = 0; i < index.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = index[i + k];
      const b = index[i + ((k + 1) % 3)];
      const id = Math.min(a, b) * 2 ** 26 + Math.max(a, b);
      if (!seen.has(id)) { seen.add(id); out.push(a, b); }
    }
  }
  return new Uint32Array(out);
}

// Zjednodušená síť sdílí vrcholy s původní, liší se jen indexy.
function withIndex(full, index) {
  const geo = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(full.attributes)) geo.setAttribute(name, attr);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.boundingSphere = full.boundingSphere;
  return geo;
}

function applyIndices(body, indices) {
  // dispose() uvolní i sdílené vrcholy; three.js je při dalším vykreslení nahraje znovu.
  if (body.reduced) for (const g of body.reduced) g.dispose();
  if (body.wire) {
    body.wire.removeFromParent();
    if (body.wire !== body.quadWire) body.wire.geometry.dispose();
  }
  body.reduced = indices && indices.map((index, i) => withIndex(body.meshes[i].full, index));
  body.wire = indices ? null : body.quadWire;
  body.meshes.forEach((m, i) => {
    m.mesh.geometry = body.reduced ? body.reduced[i] : m.full;
    if (body.reduced && body.skins.includes(m.mesh)) {
      body.wire = makeWire(m.mesh, triangleEdges(indices[i]));
      m.mesh.add(body.wire);
    }
  });
  if (body.wire === body.quadWire && body.wire) body.skins[0].add(body.wire);
}

// Tvar patří postavě, ne modelu, takže platí pro všechny úrovně detailu.
const shapes = { male: {}, female: {} };
const bySex = { male: null, female: null }; // právě zobrazené modely
function reshape(sex) {
  const body = bySex[sex];
  if (!body || body.shapeUsed === shapes[sex]) return;
  body.shape.apply(shapes[sex]);
  body.shapeUsed = shapes[sex];
  body.groomUsed = null; // vlasy vyrůstají z pokožky, po změně tvaru se postaví znovu
  brains.get(sex)?.setRig(body.rig);
}

// Účes a vousy patří postavě stejně jako tvar.
const grooms = { male: emptyGroom(), female: emptyGroom() };
const setGroom = (sex, groom) => { grooms[sex] = groomFor(sex, groom); };
function regroom(sex) {
  const body = bySex[sex];
  if (!body || body.groomUsed === grooms[sex]) return;
  body.hair.build(grooms[sex]);
  body.groomUsed = grooms[sex];
}

// Barvy kůže, očí a rtů. Barva vlasů je součást účesu, protože se podle ní vlasy staví.
const colors = { male: { ...DEFAULT_COLORS }, female: { ...DEFAULT_COLORS } };
function colorFor(sex, part) {
  if (part === 'hair') return grooms[sex].color;
  if (part === 'shadow') return colors[sex].shadow ?? NATURAL_SHADOW;
  return colors[sex][part] ?? naturalLips(colors[sex].skin);
}
// null vrátí původní barvu.
function setColor(sex, part, color) {
  if (part === 'hair') setGroom(sex, { ...grooms[sex], color: color ?? DEFAULT_HAIR });
  else colors[sex] = paintedColors(colors[sex], part, color);
}

// Tvar, účes a barvy dohromady, tak jak je popisuje text v levém panelu.
const character = (sex) => ({ shape: shapes[sex], groom: grooms[sex], colors: colors[sex] });
function setCharacter(sex, { shape, groom, colors: painted }) {
  const changed = difference(character(sex), { shape, groom, colors: painted });
  if (changed.some((k) => !k.includes('.'))) shapes[sex] = shape; // tvar je nejdražší, přepočítá se jen při změně
  if (changed.some((k) => /^(hair|beard|brow)\.|^color\.hair/.test(k))) setGroom(sex, groom);
  colors[sex] = painted;
}

// Mozky patří postavám, ne modelům: změna počtu trojúhelníků je nechá pokračovat.
let brains = new Map();
let brainsFor = null;
function ensureBrains(model, sexes) {
  if (brainsFor === model) return;
  brainsFor = model;
  brains = new Map(sexes.map((sex, i) => [sex, new Brain({
    x: sexes.length > 1 ? (i ? 0.55 : -0.55) : 0,
    // Krok je zakázaný, jen když by postavu přiblížil k jiné na dosah.
    isBlocked: (x, z, fromX, fromZ) => [...brains].some(([s, b]) => s !== sex
      && Math.hypot(b.body.x - x, b.body.z - z) < Math.min(0.6, Math.hypot(b.body.x - fromX, b.body.z - fromZ))),
  })]));
  moveFollow(0, 0);
}

function moveFollow(x, z) {
  const d = new THREE.Vector3(x, 0, z).sub(follow.position);
  follow.position.set(x, 0, z);
  camera.position.add(d);
  controls.target.add(d);
  floor.position.set(x, 0, z);
  grid.position.set(Math.round(x), grid.position.y, Math.round(z));
}

const stage = new THREE.Group();
scene.add(stage);
let shown = [];
let request = 0;
let tris = DEFAULT_TRIS;

const SPAN = Math.log(MAX_TRIS / MIN_TRIS);
const toSlider = (n) => Math.log(n / MIN_TRIS) / SPAN;

function setTris(n) {
  tris = THREE.MathUtils.clamp(Math.round(n) || MIN_TRIS, MIN_TRIS, MAX_TRIS);
  $('#tris').value = tris;
  $('#trisRange').value = toSlider(tris);
  for (const b of detail.querySelectorAll('[data-lod]')) {
    b.setAttribute('aria-pressed', PRESETS[b.dataset.lod] === tris);
  }
}

// Logaritmický posuvník, který se přichytí k nabízeným počtům.
function fromSlider(v) {
  return PRESETS.find((n) => Math.abs(toSlider(n) - v) < 0.008) ?? MIN_TRIS * Math.exp(v * SPAN);
}

function state() {
  const f = new FormData(detail);
  return { model: f.get('model'), surface: f.get('surface'), tris };
}

function applyLook() {
  const { surface } = state();
  for (const b of shown) {
    for (const m of b.skins) m.material = surface === 'clay' ? b.hair.skinMaterial : surfaces[surface];
    if (b.wire) b.wire.visible = $('#wire').checked;
    paintBody(b, colors[b.sex]);
    b.hair.show(surface === 'normal' ? surfaces.normal : null);
  }
}

function showCount() {
  const count = (n) => n.toLocaleString('cs-CZ');
  const n = shown.reduce((sum, b) => sum + b.meshes.reduce((s, m) => s + m.mesh.geometry.index.count / 3, 0), 0);
  const hair = shown.reduce((sum, b) => sum + b.hair.triangles, 0);
  statusEl.textContent = `${count(n)} trojúhelníků ve scéně${hair ? ` + ${count(hair)} vlasy a vousy` : ''}`;
}

async function refresh() {
  const { model, tris: target } = state();
  const lod = LOD_TRIS.findIndex((n) => n >= target);
  const id = ++request;
  const sexes = model === 'both' ? ['male', 'female'] : [model];
  statusEl.textContent = 'Načítám model…';
  try {
    const bodies = await Promise.all(sexes.map((s) => getBody(s, lod)));
    if (id !== request) return; // mezitím byla zvolena jiná varianta
    const indices = await Promise.all(bodies.map((b) => simplifyBody(b, target, lod)));
    if (id !== request) return;
    bodies.forEach((b, i) => applyIndices(b, indices[i]));
    stage.clear();
    ensureBrains(model, sexes);
    bySex.male = bySex.female = null;
    bodies.forEach((b, i) => {
      const brain = brains.get(sexes[i]);
      b.root.position.set(brain.body.x, 0, brain.body.z);
      b.root.rotation.set(0, brain.body.yaw, 0);
      stage.add(b.root);
      bySex[sexes[i]] = b;
      if (b.sex !== 'female' && !b.shapeUsed && !Object.keys(shapes[sexes[i]]).length) b.shapeUsed = shapes[sexes[i]];
      reshape(sexes[i]);
      regroom(sexes[i]);
      brain.setRig(b.rig);
    });
    shown = bodies;
    posing.setRigs(bodies.map((b) => b.rig));
    syncPanels();
    applyLook();
    showCount();
  } catch (err) {
    console.error(err);
    if (id === request) statusEl.textContent = 'Model se nepodařilo načíst. Zkuste volbu přepnout znovu.';
  }
}

function facePoint(sex) {
  const { root, rig, shape } = bySex[sex];
  root.updateMatrixWorld(true);
  const point = new THREE.Vector3().setFromMatrixPosition(rig.skin.skeleton.bones.find((b) => b.name === 'head').matrixWorld);
  point.y += 0.04 * shape.metrics.size;
  return point;
}

// Střed a vzdálenost kamery, při které je vidět celá scéna. Vysoké postavy potřebují větší záběr.
function bodyFrame() {
  const tall = Math.max(1, ...shown.map((b) => b.shape.metrics.height / 1.75));
  const width = state().model === 'both' ? 2.3 : 1.1;
  const distance = Math.max(2.35 * tall, width / camera.aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  return { point: new THREE.Vector3(0, MIDDLE * tall, 0).add(follow.position), distance };
}

// Při přibližování se střed pohledu plynule přesune na obličej, při oddalování zpátky na celou postavu.
// Na kartě Kostra ne, tam je potřeba zblízka vidět kterýkoli kloub.
const CLOSE = 0.8; // odtud blíž už kamera míří přesně na obličej
const pointer = new THREE.Vector2();
for (const type of ['pointermove', 'wheel']) canvas.addEventListener(type, (e) => pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), { passive: true });
let lastDistance = null; // null = pohled nastavila aplikace, ne uživatel
function aimZoom() {
  const distance = controls.getDistance();
  const from = lastDistance;
  lastDistance = distance;
  if (from === null || manual || !shown.length || Math.abs(distance - from) < 1e-4) return;
  let goal;
  let part; // kolik ze zbývající cesty k cíli tenhle krok ujel
  if (distance < from) {
    if (from <= CLOSE) return;
    // U dvojice rozhodne ukazatel myši, ke komu má blíž.
    const faces = targets().map(facePoint);
    const away = (p) => Math.abs(p.clone().project(camera).x - pointer.x);
    goal = faces.reduce((a, b) => (away(b) < away(a) ? b : a));
    part = (from - distance) / (from - CLOSE);
  } else {
    const body = bodyFrame();
    if (from >= body.distance) return;
    goal = body.point;
    part = (distance - from) / (body.distance - from);
  }
  const move = goal.sub(controls.target).multiplyScalar(Math.min(1, part));
  controls.target.add(move);
  camera.position.add(move);
}

// Přiblíží obličej postavy vybrané v panelu zepředu, ať stojí a kouká kamkoli. U dvojice jsou vidět obě hlavy.
function viewFace() {
  const chosen = targets();
  if (chosen.length !== 1) { setView('head'); return; }
  const head = facePoint(chosen[0]);
  const yaw = bySex[chosen[0]].root.rotation.y + 0.45;
  const distance = 0.2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  controls.target.copy(head);
  camera.position.set(Math.sin(yaw), 0.05, Math.cos(yaw)).multiplyScalar(distance).add(head);
  controls.update();
  lastDistance = null;
}

function setView(name) {
  if (name === 'face') { viewFace(); return; }
  const head = name === 'head';
  const both = state().model === 'both';
  const dir = { front: [0, 0, 1], side: [1, 0, 0], back: [0, 0, -1], head: [0.35, 0, 1] }[name];
  const { point, distance } = bodyFrame();
  let dist = distance;
  if (head) {
    dist = Math.max(0.5, (both ? 1.4 : 0.4) / camera.aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    point.setY(1.55 * (shown[0]?.shape.metrics.height / 1.68 || 1));
  }
  controls.target.copy(point);
  camera.position.fromArray(dir).normalize().multiplyScalar(dist).add(controls.target);
  controls.update();
  lastDistance = null;
}

function setLight() {
  const a = THREE.MathUtils.degToRad(Number($('#light').value));
  key.position.set(Math.sin(a) * 3, 3, Math.cos(a) * 3);
  rim.position.set(-Math.sin(a) * 3, 2.2, -Math.cos(a) * 3);
}

function resize() {
  const { innerWidth: w, innerHeight: h } = window;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Střed obrazu posuneme do plochy, kterou nezakrývají panely a příkazový řádek.
  if (w > 1100) camera.setViewOffset(w, h, 0, 50, w, h);
  else if (w > 640) camera.setViewOffset(w, h, -150, 50, w, h);
  else camera.setViewOffset(w, h, 0, h * 0.2, w, h);
  camera.updateProjectionMatrix();
}

// Komu změny patří, je společné pro oba panely.
let who = 'all';
function setWho(value) {
  who = value;
  for (const input of document.querySelectorAll('.who input')) input.checked = input.value === value;
}
const targetsOf = (group) => ['male', 'female'].filter((sex) => bySex[sex] && (group === 'all' || group === sex));
const targets = () => targetsOf(who);
function syncWho() {
  for (const input of document.querySelectorAll('.who input')) input.disabled = input.value !== 'all' && !bySex[input.value];
  if (!targets().length) setWho('all');
}
function syncRows() {
  syncWho();
  syncShape();
  syncHair();
  syncColor();
}
function syncPanels() {
  syncRows();
  syncDescription();
  $('#characterExport').hidden = !shown.length;
  for (const button of document.querySelectorAll('[data-export]')) button.hidden = !bySex[button.dataset.export];
}

words.addEventListener('change', (e) => {
  if (e.target.closest('.who')) setWho(e.target.value);
  syncPanels();
});
detail.addEventListener('change', (e) => {
  if (e.target.closest('.who')) setWho(e.target.value);
  if (!e.target.closest('#detailModel')) {
    syncPanels();
    return;
  }
  if (e.target.name === 'model') setView('front');
  if (e.target.id === 'tris') setTris(Number(e.target.value));
  if (e.target.name === 'model' || e.target.id === 'tris' || e.target.id === 'trisRange') refresh();
  else applyLook();
});
for (const panel of [words, detail]) panel.addEventListener('click', (e) => {
  if (e.target.dataset.view) setView(e.target.dataset.view);
  if (e.target.dataset.side) showSide(e.target.dataset.side);
  if (e.target.dataset.lod) {
    setTris(PRESETS[e.target.dataset.lod]);
    refresh();
  }
});
// Na úzké obrazovce je vidět jen jeden panel.
function showSide(side) {
  document.body.dataset.side = side;
  for (const b of document.querySelectorAll('[data-side][type=button]')) b.setAttribute('aria-pressed', b.dataset.side === side);
}
showSide('words');
$('#trisRange').addEventListener('input', (e) => setTris(fromSlider(Number(e.target.value))));
$('#light').addEventListener('input', setLight);
$('#spin').addEventListener('change', (e) => { controls.autoRotate = e.target.checked; });
addEventListener('resize', resize);

const posing = createPosing({ scene, camera, canvas });

// Na kartě Kostra se pózuje ručně, jinak postavu řídí mozek.
let manual = false;
// Panely drží stejné téma; Model a Kostra slovní popis nemají.
const TOPICS = ['Shape', 'Face', 'Hair', 'Color'];
const TABS = ['Model', ...TOPICS, 'Rig'];
function showTab(name) {
  manual = name === 'Rig';
  const pairs = [[TABS, 'detail', 'detailTab']];
  if (TOPICS.includes(name)) pairs.push([TOPICS, 'pane', 'tab']);
  for (const [list, pane, tab] of pairs) for (const t of list) {
    $(`#${pane}${t}`).hidden = t !== name;
    $(`#${tab}${t}`).setAttribute('aria-selected', t === name);
  }
  detail.querySelector('.who').hidden = !TOPICS.includes(name);
  posing.setActive(manual);
}
for (const t of TOPICS) $(`#tab${t}`).addEventListener('click', () => showTab(t));
for (const t of TABS) $(`#detailTab${t}`).addEventListener('click', () => showTab(t));
detail.querySelector('.who').hidden = true;

// --- tvar postavy a obličeje ---
function shapeRow([key, label, hint, min = -1], box) {
  const row = document.createElement('label');
  row.className = 'dof';
  const title = document.createElement('span');
  title.append(`${label} `, Object.assign(document.createElement('small'), { textContent: hint }));
  const output = document.createElement('output');
  const input = Object.assign(document.createElement('input'), { type: 'range', min, max: 1, step: 0.01, value: 0 });
  input.addEventListener('input', () => {
    const value = Math.abs(input.value) < 0.04 ? 0 : Number(input.value); // střed se přichytí
    for (const sex of targets()) shapes[sex] = { ...shapes[sex], [key]: value };
    queueShape();
  });
  row.append(title, output, input);
  box.append(row);
  return { key, input, output };
}

const shapeRows = PARAMS.map((param) => shapeRow(param, $('#shapeParams')));
// Části obličeje se rozbalují, aby byly nabídka slov a posuvníky přehledné.
const hint = (textContent) => Object.assign(document.createElement('p'), { className: 'hint', textContent });
// Nabídka značek: každá je výraz z popisu, který na postavě buď platí, nebo ne.
function tagChips(tags) {
  const chips = Object.assign(document.createElement('div'), { className: 'chips' });
  chips.append(...tags.map(([label, tag = label]) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    button.dataset.tag = tag;
    return button;
  }));
  return chips;
}
function partOf(box, title, content) {
  const part = document.createElement('details');
  part.name = `${box.id}Part`; // otevřená je vždy jen jedna
  part.open = !box.children.length;
  const inner = document.createElement('div');
  inner.append(...content);
  part.append(Object.assign(document.createElement('summary'), { textContent: title }), inner);
  box.append(part);
  return inner;
}
for (const { title, noun, words: list } of SHAPE_MENU) partOf($('#paneShape'), title, [tagChips(list.map((word) => [word, noun && `${word} ${noun}`]))]);
for (const { title, words: list, params } of FACE) {
  partOf($('#paneFace'), title, [tagChips(list.map((word) => [word]))]);
  const inner = partOf($('#faceParams'), title, []);
  for (const param of params) shapeRows.push(shapeRow(param, inner));
}

// Stejná část se rozbalí vlevo i vpravo.
for (const [a, b] of [['#paneFace', '#faceParams'], ['#paneHair', '#hairParams']]) for (const [from, to] of [[a, b], [b, a]]) {
  $(from).addEventListener('toggle', (e) => {
    const other = $(to).children[[...$(from).children].indexOf(e.target)];
    if (other) other.open = e.target.open;
  }, true);
}

// Posuvník hlásí změny rychleji, než se kreslí. Tvar stačí přepočítat jednou za snímek.
let shapeQueued = false;
let descriptionTimer = 0;
function queueShape() {
  if (shapeQueued) return;
  shapeQueued = true;
  requestAnimationFrame(() => {
    shapeQueued = false;
    for (const sex of ['male', 'female']) {
      reshape(sex);
      regroom(sex);
    }
    applyLook();
    showCount();
    if (manual) posing.setActive(true); // ruční póza se srovná s novou kostrou
    syncRows();
    // Skládat popis při každém snímku tažení by zdržovalo.
    descriptionTimer ||= setTimeout(syncDescription, 150);
  });
}

function syncShape() {
  for (const { key, input, output } of shapeRows) {
    const values = targets().map((sex) => shapes[sex][key] ?? 0);
    input.value = values.reduce((a, b) => a + b, 0) / values.length;
    output.textContent = [...new Set(values.map((v) => Math.round(v * 100)))].map((v) => `${v > 0 ? '+' : ''}${v}`).join(' / ');
  }
  $('#shapeSize').textContent = targets().map((sex) => `${NAMES[sex]} ${Math.round(bySex[sex].shape.metrics.height * 100)} cm`).join(' · ');
}

const resetShape = (keys) => {
  for (const sex of targets()) shapes[sex] = Object.fromEntries(Object.entries(shapes[sex]).filter(([k]) => !keys.includes(k)));
  queueShape();
};
$('#shapeReset').addEventListener('click', () => resetShape(PARAMS.map(([key]) => key)));
$('#faceReset').addEventListener('click', () => resetShape(FACE_KEYS));

// --- vlasy a vousy ---
const beardTargets = () => targets().filter((sex) => sex === 'male');
const HAIR_ROWS = GROOM_MENU.flatMap(({ key, title, noun, shapes: kinds, traits, details = [] }) => {
  const beard = key === 'beard';
  const chips = partOf($('#paneHair'), title, [
    hint('Tvar'), tagChips(kinds.map((word) => [word])),
    hint('Vlastnosti'), tagChips([...traits.map((word) => [word, `${word} ${noun}`]), ...details.map((word) => [word])]),
  ]);
  if (beard) chips.id = 'beardWords';
  const inner = partOf($('#hairParams'), title, []);
  return GROOM_ROWS[key].map(([label, , get, set]) => {
    const row = Object.assign(document.createElement('label'), { className: 'dof' });
    const output = document.createElement('output');
    const input = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 1, step: 0.01 });
    input.addEventListener('input', () => {
      for (const sex of beard ? beardTargets() : targets()) setGroom(sex, set(grooms[sex], Number(input.value)));
      queueShape();
    });
    row.append(Object.assign(document.createElement('span'), { textContent: label }), output, input);
    inner.append(row);
    return { get, input, output, beard };
  });
});
function syncHair() {
  const bearded = beardTargets();
  for (const button of $('#beardWords').querySelectorAll('button')) button.disabled = !bearded.length;
  for (const { get, input, output, beard } of HAIR_ROWS) {
    input.disabled = beard && !bearded.length;
    const values = (beard && bearded.length ? bearded : targets()).map((sex) => get(grooms[sex]));
    input.value = values.reduce((a, b) => a + b, 0) / values.length;
    output.textContent = [...new Set(values.map((v) => Math.round(v * 100)))].join(' / ');
  }
}

$('#hairReset').addEventListener('click', () => {
  for (const sex of targets()) grooms[sex] = { ...emptyGroom(), color: grooms[sex].color };
  queueShape();
});

// --- barvy ---
const COLOR_INPUTS = COLOR_MENU.map(({ part, title, noun, words: list }) => {
  const chips = tagChips(list.map((word) => [word, `${word} ${noun}`]));
  // Vzorník: kolečko ukazuje barvu, kterou slovo nastaví.
  for (const button of chips.children) {
    const color = tagColor(button.dataset.tag);
    if (color) button.style.setProperty('--c', color);
  }
  const own = Object.assign(document.createElement('label'), { className: 'row' });
  const label = document.createElement('span');
  const input = Object.assign(document.createElement('input'), { type: 'color' });
  input.addEventListener('input', () => {
    for (const sex of targets()) setColor(sex, part, input.value);
    queueShape();
  });
  own.append(label, input);
  partOf($('#paneColor'), title, [chips]);
  $('#colorParams').append(own);
  return { part, title, input, label };
});

const shadowRange = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 100, step: 1 });
const shadowLevel = document.createElement('output');
const shadowRow = Object.assign(document.createElement('label'), { className: 'dof' });
shadowRow.append('Intenzita očních stínů', shadowLevel, shadowRange);
COLOR_INPUTS.find(({ part }) => part === 'shadow').input.parentElement.after(shadowRow);
shadowRange.addEventListener('input', () => {
  const level = Number(shadowRange.value);
  for (const sex of targets()) setColor(sex, 'shadowStrength', level);
  queueShape();
});

function syncColor() {
  const levels = targets().map((sex) => colors[sex].shadow ? colors[sex].shadowStrength : 0);
  shadowRange.value = levels[0];
  shadowLevel.textContent = [...new Set(levels)].join(' / ') + ' %';
  for (const { part, title, input, label } of COLOR_INPUTS) {
    const used = targets().map((sex) => colorFor(sex, part));
    input.value = used[0];
    // Vzorek ukáže jen jednu barvu, na rozdíl mezi postavami upozorní popisek.
    label.replaceChildren(title, ...(new Set(used).size > 1 ? [Object.assign(document.createElement('small'), { textContent: 'Muž a žena se teď liší, ukazuje muže.' })] : []));
  }
}

$('#colorReset').addEventListener('click', () => {
  for (const sex of targets()) for (const { part } of COLOR_MENU) setColor(sex, part, null);
  queueShape();
});

// --- popis a značky ---
const description = $('#description');
const descriptionReply = $('#descriptionReply');
const HELP = 'Text můžete přepsat vlastními slovy. Co v něm není, to je obyčejné.';
let written = null; // popis, který do pole napsala aplikace
let read = null; // text, který už je použitý
function compose() {
  const texts = targets().map((sex) => [NAMES[sex], describe(character(sex))]);
  // Dvě obyčejné postavy nepotřebují ani jmenovky.
  if (who !== 'all' || texts.length < 2 || texts.every(([, text]) => !text)) return texts.map(([, text]) => text).join('');
  return texts.map(([name, text]) => `${name}: ${text}`.trim()).join('\n\n');
}

function syncDescription() {
  clearTimeout(descriptionTimer);
  descriptionTimer = 0;
  const text = compose();
  if (text !== written) {
    description.value = written = read = text;
    descriptionReply.textContent = HELP;
  }
  const tests = new Map(targets().map((sex) => [sex, tagTest(character(sex))]));
  for (const button of words.querySelectorAll('[data-tag]')) {
    const list = button.closest('#beardWords') ? beardTargets() : targets();
    button.setAttribute('aria-pressed', list.length > 0 && list.every((sex) => tests.get(sex)(button.dataset.tag)));
  }
}

// Text je úplný popis: postava se podle něj sestaví od začátku, takže smazané slovo svou vlastnost zruší.
function applyDescription() {
  if (description.value === read) return;
  const [unknown, unseen, guessed] = [new Set(), new Set(), new Set()];
  const notes = new Set();
  for (const person of readDescription(description.value, targets().length === 1 ? targets()[0] : null)) {
    for (const word of person.unknown) unknown.add(word);
    for (const word of person.unseen) unseen.add(word);
    for (const [typed] of person.guessed) guessed.add(typed);
    for (const sex of person.who ? (person.who === 'all' ? targetsOf('all') : [person.who]) : targets()) {
      if (!bySex[sex]) { notes.add(`${NAMES[sex]} teď není ve scéně.`); continue; }
      if (sex === 'female' && hasBeard(person.character.groom.beard) && (person.who === 'female' || targets().length === 1)) notes.add('Vousy má jen muž.');
      setCharacter(sex, person.character);
    }
  }
  // Srozumitelný text se přepíše do ustálené podoby, v nesrozumitelném zůstane, co je potřeba opravit.
  written = compose();
  if (!unknown.size) description.value = written;
  read = description.value;
  const list = (words) => `„${[...words].join('“, „')}“`;
  if (unknown.size) notes.add(`Nerozumím: ${list(unknown)}.`);
  if (unseen.size) notes.add(`Zatím neumím zobrazit: ${list(unseen)}.`);
  if (guessed.size) notes.add(`Překlep? Vyložil jsem si po svém: ${list(guessed)}.`);
  descriptionReply.textContent = [...notes].join(' ') || HELP;
  queueShape();
}
description.addEventListener('change', applyDescription);
description.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey) return;
  e.preventDefault();
  applyDescription();
});
$('#descriptionSubmit').addEventListener('click', applyDescription);

words.addEventListener('click', (e) => {
  const { tag } = e.target.dataset;
  if (!tag) return;
  const list = e.target.closest('#beardWords') ? beardTargets() : targets();
  // Když značka platí jen na jedné z dvojice, dostane ji i druhá postava.
  const missing = list.filter((sex) => !hasTag(character(sex), tag));
  for (const sex of missing.length ? missing : list) setCharacter(sex, toggleTag(character(sex), tag));
  syncDescription();
  queueShape();
});

for (const button of document.querySelectorAll('[data-export]')) {
  button.addEventListener('click', () => {
    applyDescription();
    const sex = button.dataset.export;
    const url = URL.createObjectURL(new Blob([characterFile(sex, character(sex))], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: `postava-${sex}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

const generator = $('#generator');
const stageView = $('#stageView');
let openStage;
for (const button of document.querySelectorAll('[data-section]')) {
  button.addEventListener('click', async () => {
    const onStage = button.dataset.section === 'stage';
    generator.hidden = onStage;
    stageView.hidden = !onStage;
    for (const tab of document.querySelectorAll('[data-section]')) {
      tab.setAttribute('aria-pressed', tab === button);
    }
    if (!onStage) return;
    const status = $('#stageStatus');
    if (!openStage) {
      status.textContent = 'Načítám plochu…';
      openStage = import('./stage.js').then(({ createStage }) => createStage(stageView));
      try {
        await openStage;
        status.textContent = '';
      } catch (error) {
        console.error(error);
        openStage = null;
        status.textContent = '3D plochu se nepodařilo otevřít.';
      }
    }
  });
}

const reply = $('#reply');
function sendCommand(text) {
  const { orders, unknown } = parseCommand(text);
  const told = new Set();
  const missing = new Set();
  for (const { who, tasks } of orders) {
    const list = who === 'all' ? [...brains.keys()] : [who];
    for (const sex of list) {
      if (!brains.has(sex)) { missing.add(NAMES[sex]); continue; }
      brains.get(sex).command(tasks);
      told.add(NAMES[sex]);
    }
  }
  if (told.size && manual) showTab('Model');
  const parts = [];
  if (told.size) parts.push(`${[...told].join(' a ')}: rozumím.`);
  if (missing.size) parts.push(`${[...missing].join(' a ')} teď není ve scéně.`);
  if (unknown.length) parts.push(`Neznám příkaz „${unknown.join('“, „')}“.`);
  reply.textContent = parts.join(' ');
  return unknown.length === 0;
}
$('#command').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#commandText');
  if (!input.value.trim()) return;
  if (sendCommand(input.value)) input.value = '';
  else input.select();
});
$('#command').addEventListener('click', (e) => {
  if (e.target.dataset.say) sendCommand(e.target.dataset.say);
});

resize();
setLight();
setView('front');
setTris(tris);
refresh();
const timer = new THREE.Timer();
timer.connect(document); // po návratu na kartu prohlížeče čas neposkočí
renderer.setAnimationLoop((now) => {
  timer.update(now);
  if (generator.hidden) return;
  if (!manual && shown.length) {
    const active = [...brains.values()].filter((b) => b.rig);
    for (const b of active) b.update(timer.getDelta());
    for (const b of shown) b.hair.update(timer.getDelta());
    const mean = (k) => active.reduce((sum, b) => sum + b.body[k], 0) / active.length;
    if (active.length) moveFollow(mean('x'), mean('z'));
  }
  controls.update();
  aimZoom();
  posing.update();
  renderer.render(scene, camera);
});
