import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SkinnedLines, Rig, createPosing } from './rig.js';
import { Brain } from './brain/brain.js';
import { parseCommand } from './brain/commands.js';
import { BodyShape, PARAMS } from './shape/shape.js';
import { applyOrder, keepFace, parseShape } from './shape/adjectives.js';
import { FACE, FACE_KEYS } from './face/face.js';
import { parseFace } from './face/words.js';
import { Hair } from './hair/hair.js';
import { beardSize, emptyGroom, groomFor, hasBeard, hasHair, resizeBeard, NO_BEARD, BEARD, NO_HAIR, HAIR, GROOM_MENU, TRAIT_NOUN, COLOR_WORDS } from './hair/styles.js';
import { parseGroom } from './hair/words.js';

const BASE = import.meta.env.BASE_URL;
const MAX_WIRE_LOD = 1; // hrany se exportují jen pro úrovně 0 a 1
const MAX_WIRE_TRIS = 100_000;
// Trojúhelníky celé postavy včetně očí v úrovních exportovaných z Blenderu.
const LOD_TRIS = [23_336, 86_856, 340_896, 1_357_056];
const MIN_TRIS = 500;
const DEFAULT_TRIS = 7000;
const MAX_TRIS = LOD_TRIS[3];
const EYE_TRIS = 1088;
const MIDDLE = 0.86;
const NAMES = { male: 'Muž', female: 'Žena' };
const $ = (s) => document.querySelector(s);
const canvas = $('#view');
const panel = $('#panel');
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
const eyeMaterial = new THREE.MeshStandardMaterial({ color: '#d8d2c8', roughness: 0.25 });
const wireMaterial = new THREE.LineBasicMaterial({ color: '#14181b', transparent: true, opacity: 0.7 });

const gltf = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(`${BASE}draco/`));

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
  const file = `${BASE}models/body_${sex}_lod${lod}`;
  const [{ scene: root }, edges] = await Promise.all([
    gltf.loadAsync(`${file}.glb`),
    lod <= MAX_WIRE_LOD ? loadEdges(`${file}.edges.bin`) : null,
  ]);
  const body = { root, meshes: [], skins: [], wire: null, quadWire: null, reduced: null, rig: null };
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false; // obálka platí jen pro klidovou pózu
    body.meshes.push({ mesh: o, full: o.geometry });
    // Názvy meshů se mezi postavami liší, oči spolehlivě poznáme podle velikosti.
    if (o.geometry.index.count / 3 === EYE_TRIS) o.material = eyeMaterial;
    else body.skins.push(o);
  });
  if (edges) {
    body.quadWire = body.wire = makeWire(body.skins[0], edges);
    body.skins[0].add(body.wire);
  }
  body.rig = new Rig(root, body.skins[0]);
  body.shape = new BodyShape(body.rig, body.meshes.map((m) => m.mesh));
  body.hair = new Hair(body, surfaces.clay);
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
    if (body.reduced && body.skins.includes(m.mesh) && indices[i].length / 3 <= MAX_WIRE_TRIS) {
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
  for (const b of panel.querySelectorAll('[data-lod]')) {
    b.setAttribute('aria-pressed', LOD_TRIS[b.dataset.lod] === tris);
  }
}

// Logaritmický posuvník, který se přichytí k původním úrovním modelu.
function fromSlider(v) {
  return LOD_TRIS.find((n) => Math.abs(toSlider(n) - v) < 0.008) ?? MIN_TRIS * Math.exp(v * SPAN);
}

function state() {
  const f = new FormData(panel);
  return { model: f.get('model'), surface: f.get('surface'), shapeWho: f.get('shapeWho') ?? 'all', faceWho: f.get('faceWho') ?? 'all', hairWho: f.get('hairWho') ?? 'all', tris };
}

function applyLook() {
  const { surface } = state();
  for (const b of shown) {
    for (const m of b.skins) m.material = surface === 'clay' ? b.hair.skinMaterial : surfaces[surface];
    if (b.wire) b.wire.visible = $('#wire').checked;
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
  $('#wire').disabled = target > MAX_WIRE_TRIS;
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
      if (!b.shapeUsed && !Object.keys(shapes[sexes[i]]).length) b.shapeUsed = shapes[sexes[i]];
      reshape(sexes[i]);
      regroom(sexes[i]);
      brain.setRig(b.rig);
    });
    shown = bodies;
    posing.setRigs(bodies.map((b) => b.rig));
    syncShape();
    syncHair();
    applyLook();
    showCount();
  } catch (err) {
    console.error(err);
    if (id === request) statusEl.textContent = 'Model se nepodařilo načíst. Zkuste volbu přepnout znovu.';
  }
}

// Přiblíží obličej postavy vybrané v panelu zepředu, ať stojí a kouká kamkoli. U dvojice jsou vidět obě hlavy.
function viewFace() {
  const chosen = $('#paneHair').hidden ? faceTargets() : hairTargets();
  if (chosen.length !== 1) { setView('head'); return; }
  const { root, rig, shape } = bySex[chosen[0]];
  root.updateMatrixWorld(true);
  const head = new THREE.Vector3().setFromMatrixPosition(rig.skin.skeleton.bones.find((b) => b.name === 'head').matrixWorld);
  head.y += 0.04 * shape.metrics.size;
  const yaw = root.rotation.y + 0.45;
  const distance = 0.2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  controls.target.copy(head);
  camera.position.set(Math.sin(yaw), 0.05, Math.cos(yaw)).multiplyScalar(distance).add(head);
  controls.update();
}

function setView(name) {
  if (name === 'face') { viewFace(); return; }
  const head = name === 'head';
  const both = state().model === 'both';
  const dir = { front: [0, 0, 1], side: [1, 0, 0], back: [0, 0, -1], head: [0.35, 0, 1] }[name];
  const w = head ? (both ? 1.4 : 0.4) : both ? 2.3 : 1.1;
  // Vysoké postavy potřebují větší záběr.
  const tall = Math.max(1, ...shown.map((b) => b.shape.metrics.height / 1.75));
  const h = head ? 0.5 : 2.35 * tall;
  const fit = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dist = Math.max(h, w / camera.aspect) / 2 / fit;
  controls.target.set(0, head ? 1.55 * (shown[0]?.shape.metrics.height / 1.68 || 1) : MIDDLE * tall, 0).add(follow.position);
  camera.position.fromArray(dir).normalize().multiplyScalar(dist).add(controls.target);
  controls.update();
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
  // Střed obrazu posuneme do plochy, kterou nezakrývá panel a příkazový řádek.
  if (w > 640) camera.setViewOffset(w, h, -150, 50, w, h);
  else camera.setViewOffset(w, h, 0, h * 0.2, w, h);
  camera.updateProjectionMatrix();
}

panel.addEventListener('change', (e) => {
  if (e.target.closest('#paneShape, #paneFace')) {
    syncShape();
    return;
  }
  if (e.target.closest('#paneHair')) {
    syncHair();
    return;
  }
  if (e.target.name === 'model') setView('front');
  if (e.target.id === 'tris') setTris(Number(e.target.value));
  if (e.target.name === 'model' || e.target.id === 'tris' || e.target.id === 'trisRange') refresh();
  else applyLook();
});
panel.addEventListener('click', (e) => {
  if (e.target.dataset.view) setView(e.target.dataset.view);
  if (e.target.dataset.lod) {
    setTris(LOD_TRIS[e.target.dataset.lod]);
    refresh();
  }
});
$('#trisRange').addEventListener('input', (e) => setTris(fromSlider(Number(e.target.value))));
$('#light').addEventListener('input', setLight);
$('#spin').addEventListener('change', (e) => { controls.autoRotate = e.target.checked; });
addEventListener('resize', resize);

const posing = createPosing({ scene, camera, canvas });

// Na kartě Kostra se pózuje ručně, jinak postavu řídí mozek.
let manual = false;
const TABS = ['Model', 'Shape', 'Face', 'Hair', 'Rig'];
function showTab(name) {
  manual = name === 'Rig';
  for (const t of TABS) {
    $(`#pane${t}`).hidden = t !== name;
    $(`#tab${t}`).setAttribute('aria-selected', t === name);
  }
  posing.setActive(manual);
}
for (const t of TABS) $(`#tab${t}`).addEventListener('click', () => showTab(t));

// --- tvar postavy a obličeje ---
function shapeRow([key, label, hint, min = -1], box, targets) {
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
  return { key, input, output, targets };
}

const targetsOf = (who) => ['male', 'female'].filter((sex) => bySex[sex] && (who === 'all' || who === sex));
const shapeTargets = () => targetsOf(state().shapeWho);
const faceTargets = () => targetsOf(state().faceWho);
const shapeRows = PARAMS.map((param) => shapeRow(param, $('#shapeParams'), shapeTargets));
// Části obličeje se rozbalují, aby byly nabídka slov a posuvníky přehledné.
function wordChips(words) {
  const chips = Object.assign(document.createElement('div'), { className: 'chips' });
  chips.append(...words.map(([text, word = text]) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: text });
    button.dataset.word = word;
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
for (const { title, words, params } of FACE) {
  const inner = partOf($('#faceWords'), title, [wordChips(words.map((word) => [word]))]);
  for (const param of params) shapeRows.push(shapeRow(param, inner, faceTargets));
}

// Posuvník hlásí změny rychleji, než se kreslí. Tvar stačí přepočítat jednou za snímek.
let shapeQueued = false;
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
    syncShape();
    syncHair();
  });
}

function syncShape() {
  for (const [box, list] of [['#shapeWho', shapeTargets], ['#faceWho', faceTargets]]) {
    for (const sex of ['male', 'female']) $(`${box} [value=${sex}]`).disabled = !bySex[sex];
    if (!list().length) $(`${box} [value=all]`).checked = true;
  }
  const targets = shapeTargets();
  for (const { key, input, output, targets: list } of shapeRows) {
    const values = list().map((sex) => shapes[sex][key] ?? 0);
    input.value = values.reduce((a, b) => a + b, 0) / values.length;
    output.textContent = [...new Set(values.map((v) => Math.round(v * 100)))].map((v) => `${v > 0 ? '+' : ''}${v}`).join(' / ');
  }
  $('#shapeSize').textContent = targets.map((sex) => `${NAMES[sex]} ${Math.round(bySex[sex].shape.metrics.height * 100)} cm`).join(' · ');
}

// Použije popis na oslovené postavy. Vrátí true, když textu porozumí celému.
function describe({ orders, unknown }, targets, change, replyEl) {
  const changed = new Set();
  const missing = new Set();
  const refused = new Set(); // postavy, kterých se příkaz netýká
  for (const order of orders) {
    // Bez oslovení platí slova pro postavu vybranou v panelu.
    const list = order.who ? (order.who === 'all' ? ['male', 'female'].filter((s) => bySex[s]) : [order.who]) : targets();
    for (const sex of list) {
      if (!bySex[sex]) { missing.add(NAMES[sex]); continue; }
      if (change(sex, order) === false) refused.add(sex);
      else changed.add(NAMES[sex]);
    }
  }
  queueShape();
  const parts = [];
  if (changed.size) parts.push(`Upraveno: ${[...changed].join(' a ')}.`);
  if (missing.size) parts.push(`${[...missing].join(' a ')} teď není ve scéně.`);
  if (refused.size && !changed.size) parts.push('Vousy má jen muž.');
  if (unknown.length) parts.push(`Neznám „${unknown.join('“, „')}“.`);
  replyEl.textContent = parts.join(' ');
  return unknown.length === 0;
}

// Textové pole, tlačítko a nabídka slov na jedné kartě.
function wireWords(name, run) {
  const input = $(`#${name}Text`);
  const submit = () => {
    if (!input.value.trim()) return;
    if (run(input.value)) input.value = '';
    else input.select();
  };
  $(`#${name}Submit`).addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    submit();
  });
  $(`#${name}Words`).addEventListener('click', (e) => {
    if (e.target.dataset.word) run(e.target.dataset.word);
  });
}
wireWords('shape', (text) => describe(parseShape(text), shapeTargets, (sex, order) => {
  shapes[sex] = applyOrder(shapes[sex], order);
}, $('#shapeReply')));
$('#shapeReset').addEventListener('click', () => {
  for (const sex of shapeTargets()) shapes[sex] = keepFace(shapes[sex]);
  $('#shapeReply').textContent = '';
  queueShape();
});
wireWords('face', (text) => describe(parseFace(text), faceTargets, (sex, order) => {
  shapes[sex] = applyOrder(shapes[sex], order);
}, $('#faceReply')));
$('#faceReset').addEventListener('click', () => {
  for (const sex of faceTargets()) shapes[sex] = Object.fromEntries(Object.entries(shapes[sex]).filter(([k]) => !FACE_KEYS.includes(k)));
  $('#faceReply').textContent = '';
  queueShape();
});

// --- vlasy a vousy ---
const hairTargets = () => targetsOf(state().hairWho);
const beardTargets = () => hairTargets().filter((sex) => sex === 'male');
const withHair = (g) => (hasHair(g.hair) ? g.hair : { ...NO_HAIR, ...HAIR.short });
const withBeard = (g) => (hasBeard(g.beard) ? g.beard : { ...NO_BEARD, ...BEARD.short });
const inHair = (key) => [(g) => g.hair[key], (g, v) => ({ ...g, hair: { ...g.hair, [key]: v } })];
const inBrow = (key) => [(g) => g.brow[key], (g, v) => ({ ...g, brow: { ...g.brow, [key]: v } })];
const GROOM_ROWS = {
  hair: [
    ['Délka', (g) => g.hair.length, (g, v) => ({ ...g, hair: v < 0.03 ? { ...NO_HAIR } : { ...withHair(g), length: v } })],
    ['Objem', ...inHair('volume')], ['Vlny a kudrny', ...inHair('curl')], ['Rozcuchání', ...inHair('messy')],
  ],
  beard: [
    ['Délka', (g) => beardSize(g.beard), (g, v) => ({ ...g, beard: v < 0.03 ? { ...NO_BEARD } : resizeBeard(withBeard(g), v) })],
    ['Hustota', (g) => g.beard.density, (g, v) => ({ ...g, beard: { ...g.beard, density: v } })],
  ],
  brow: [['Tloušťka', ...inBrow('thick')], ['Hustota', ...inBrow('density')], ['Délka', ...inBrow('length')], ['Klenutí', ...inBrow('arch')]],
};
const hint = (textContent) => Object.assign(document.createElement('p'), { className: 'hint', textContent });
const HAIR_ROWS = GROOM_MENU.flatMap(({ key, title, shapes: kinds, traits }) => {
  const beard = key === 'beard';
  const inner = partOf($('#hairWords'), title, [
    hint('Tvar'), wordChips(kinds.map((word) => [word])),
    hint('Vlastnosti'), wordChips(traits.map(([word]) => [word, `${word} ${TRAIT_NOUN[key]}`])),
  ]);
  if (beard) inner.id = 'beardWords';
  return GROOM_ROWS[key].map(([label, get, set]) => {
    const row = Object.assign(document.createElement('label'), { className: 'dof' });
    const output = document.createElement('output');
    const input = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 1, step: 0.01 });
    input.addEventListener('input', () => {
      for (const sex of beard ? beardTargets() : hairTargets()) setGroom(sex, set(grooms[sex], Number(input.value)));
      queueShape();
    });
    row.append(Object.assign(document.createElement('span'), { textContent: label }), output, input);
    inner.append(row);
    return { get, input, output, beard };
  });
});
const ownColor = Object.assign(document.createElement('label'), { className: 'row', textContent: 'Vlastní barva ' });
ownColor.append(Object.assign(document.createElement('input'), { type: 'color', id: 'hairColor' }));
partOf($('#hairWords'), 'Barva', [wordChips(COLOR_WORDS.map((word) => [word])), ownColor]);
$('#hairColor').addEventListener('input', (e) => {
  for (const sex of hairTargets()) setGroom(sex, { ...grooms[sex], color: e.target.value });
  queueShape();
});

function syncHair() {
  for (const sex of ['male', 'female']) $(`#hairWho [value=${sex}]`).disabled = !bySex[sex];
  if (!hairTargets().length) $('#hairWho [value=all]').checked = true;
  const targets = hairTargets();
  const bearded = beardTargets();
  for (const button of $('#beardWords').querySelectorAll('button')) button.disabled = !bearded.length;
  for (const { get, input, output, beard } of HAIR_ROWS) {
    input.disabled = beard && !bearded.length;
    const values = (beard && bearded.length ? bearded : targets).map((sex) => get(grooms[sex]));
    input.value = values.reduce((a, b) => a + b, 0) / values.length;
    output.textContent = [...new Set(values.map((v) => Math.round(v * 100)))].join(' / ');
  }
  $('#hairColor').value = grooms[targets[0]].color;
}

wireWords('hair', (text) => describe(parseGroom(text), hairTargets, (sex, order) => {
  if (order.beard && sex === 'female') return false;
  setGroom(sex, order.change(grooms[sex]));
  return true;
}, $('#hairReply')));
$('#hairReset').addEventListener('click', () => {
  for (const sex of hairTargets()) grooms[sex] = emptyGroom();
  $('#hairReply').textContent = '';
  queueShape();
});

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
  if (!manual && shown.length) {
    const active = [...brains.values()].filter((b) => b.rig);
    for (const b of active) b.update(timer.getDelta());
    for (const b of shown) b.hair.update(timer.getDelta());
    const mean = (k) => active.reduce((sum, b) => sum + b.body[k], 0) / active.length;
    if (active.length) moveFollow(mean('x'), mean('z'));
  }
  controls.update();
  posing.update();
  renderer.render(scene, camera);
});
