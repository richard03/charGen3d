import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AUTOMATIC, BEHAVIOR, COLOR_MENU, COLOR_PARAMS, DEFAULT_BEHAVIOR, DEFAULT_COLORS, DEFAULT_HAIR, DRAWING, FACE, FACE_KEYS, FACE_TRIAL, GROOM_MENU,
  GROOM_ROWS, HAIR_PARAMS, HIDDEN, KEY_LIGHT, NATURAL_SHADOW, PARAMS, PICK_MENU, PICK_TAGS, SCAR_PARAMS, Brain, inked, ageOf, appearance, behaviorIn,
  carryGroom, createBodyLoader, difference, emptyGroom, groomFor, hasBeard, lame,
  naturalLips, paintedColors, parseCommand, pick, pickLabel, picked, tagColor,
  tagSex, yearsOf,
} from '@chargen/character';
import {
  GARMENTS, WEARABLE, addWardrobe, clothesIn, colorWord, dressGroup, groupOf, hairCover, headCover, linen, piece,
  tuckShader, underwear,
} from '@chargen/clothes';
import {
  PORTRAITS_MENU, individualize, newSeed, portraitCharacter, randomBehavior, randomBody, randomColors, randomDescription, randomDrawing, randomFace, randomGroup, randomHair, randomOutfit, recolorOutfit,
} from '@chargen/generators';
import { countRegions, createSimplifier } from '@chargen/common';
import { download, historyOf } from './files.js';
import { loadConfig, loadText, newCharacter, openingPeople, person as format, readDescription, saveConfig, saveText } from './person.js';
import { createPosing } from './posing.js';
import { Toon } from './toon.js';
import { Comic } from './comic.js';
import { createComicPainter } from './stageComic.js';
import { Realistic, studioEnvironment } from './realistic.js';

// Nejvyšší počty trojúhelníků jednotlivých částí. Obličej je celá hlava i s očima. Infinity = bez zjednodušení.
const LEVELS = [
  { body: 3000, face: 2000, hair: 4000, clothes: 6000 }, // Základ
  { body: 4500, face: 2500, hair: 8000, clothes: 12_000 }, // 1
  { body: 9000, face: 6000, hair: 16_000, clothes: 25_000 }, // 2
  { body: 18_000, face: 12_000, hair: Infinity, clothes: Infinity }, // Plný
];
// Rozsah posuvníků. Vlasy a oděvy jsou na pravém konci v plném detailu.
const TRIS_RANGE = { body: [300, 18_000], face: [200, 12_000], hair: [300, 30_000], clothes: [300, 80_000] };
const DEFAULT_TRIS = { body: 1500, face: 1500, hair: 4000, clothes: 4000 };
const MIDDLE = 0.86;
const NAMES = { male: 'Muž', female: 'Žena' };
const WHOM = { male: 'muže', female: 'ženu' };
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

const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 50);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.minDistance = 0.2;
controls.maxDistance = 8;
controls.maxPolarAngle = Math.PI * 0.52; // kamera zůstane nad podlahou
controls.autoRotateSpeed = 1.5;

const key = new THREE.DirectionalLight('#fff3e8', 2.65);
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
// Měkké odražené světlo zachová kresbu na odvrácené straně obličeje.
const bounce = new THREE.HemisphereLight('#fff4ec', '#b69b8a', 0.34);
scene.add(bounce);
const realistic = new Realistic(renderer, key);
const comic = new Comic(renderer, realistic, { key, rim, bounce });
const toon = new Toon(renderer, comic); // kreslí první zapnutý styl: kreslený, 2D, jinak realistický
// Každý styl má svoje nasvícení. Kreslený dělí jasy do ploch a je vyladěný na tvrdší světlo.
const LIGHTING = {
  toon: { environment: new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture, ambient: 0.3, key: 2.65, rim: 1.6, bounce: 0.34 },
  real: { environment: studioEnvironment(renderer), ambient: 0.8, key: 2.1, rim: 1.1, bounce: 0 },
};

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

const simplify = createSimplifier();
// Kůže schovaná v látce se nekreslí, o to se stará tuckShader z modulu oblečení.
const bodies = createBodyLoader({ simplify, patchSkin: tuckShader, anisotropy: renderer.capabilities.getMaxAnisotropy() });
const { surfaces } = bodies;

// Model postavy s oblečením.
async function loadBody(sex, lod, { wire = true, onCount = showCount } = {}) {
  return addWardrobe(await bodies.load(sex, lod, { wire, onCount }), onCount);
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

// Upravuje se vždy jen jedna postava, muž, nebo žena. Ta druhá si své nastavení pamatuje na později.
let sex = 'male';
let body = null; // zobrazený model; po přepnutí pohlaví chvíli ještě ten starý, než se nový načte

// Tvar patří postavě, ne modelu, takže platí pro všechny úrovně detailu.
const shapes = { male: {}, female: {} };
function reshape() {
  if (!body || body.shapeUsed === shapes[body.sex]) return;
  const position = body.shape.skin.position.array;
  const before = position.slice();
  const used = body.shapeUsed;
  body.applyShape(shapes[body.sex]);
  // Vlasy vyrůstají z pokožky a oděvy ji obalují. Znovu se postaví, jen když se kůže pohnula v jejich výšce:
  // nos nepřestaví kalhoty, boky nepřestaví krátké vlasy.
  let low = Infinity;
  let high = -Infinity;
  for (let i = 1; i < position.length; i += 3) {
    if (Math.abs(position[i] - before[i]) + Math.abs(position[i - 1] - before[i - 1]) + Math.abs(position[i + 1] - before[i + 1]) < 1e-6) continue;
    low = Math.min(low, position[i], before[i]);
    high = Math.max(high, position[i], before[i]);
  }
  const MARGIN = 0.05;
  if (high > body.hair.bottom - MARGIN) body.groomUsed = null;
  if (body.wardrobe.shape === used && low > body.wardrobe.top + MARGIN) body.wardrobe.shape = shapes[body.sex];
  brain?.setRig(body.rig);
}

// Účes a vousy patří postavě stejně jako tvar.
const outfits = { male: underwear('male'), female: underwear('female') };
// Chování: jak plní příkazy a co dělá bez nich (viz modul chování).
const behaviors = { male: { ...DEFAULT_BEHAVIOR }, female: { ...DEFAULT_BEHAVIOR } };
// Kresba obličeje ve stylu 2D: { eyes, nose, cheeks }.
const drawings = { male: {}, female: {} };
const grooms = { male: emptyGroom(), female: emptyGroom() };
const setGroom = (who, groom) => { grooms[who] = groomFor(who, groom); };
function regroom() {
  if (!body) return;
  const covered = headCover(outfits[body.sex]);
  const { silver, thinning } = body.shape.params;
  const age = body.hair.hairAge.value;
  if (body.groomUsed === grooms[body.sex] && body.coveredHead === covered && age.x === silver && age.y === thinning) return;
  body.coveredHead = covered;
  body.hair.build(grooms[body.sex], body.shape.params, hairCover(body.shape, covered));
  body.groomUsed = grooms[body.sex];
}

// Barvy kůže, očí a rtů. Barva vlasů je součást účesu, protože se podle ní vlasy staví.
const colors = { male: { ...DEFAULT_COLORS }, female: { ...DEFAULT_COLORS } };
function colorFor(who, part) {
  if (part === 'hair') return grooms[who].color;
  if (part === 'shadow') return colors[who].shadow ?? NATURAL_SHADOW;
  return colors[who][part] ?? naturalLips(colors[who].skin);
}
// null vrátí původní barvu.
function setColor(part, color) {
  if (part === 'hair') setGroom(sex, { ...grooms[sex], color: color ?? DEFAULT_HAIR });
  else colors[sex] = paintedColors(colors[sex], part, color);
}

// Tvar, účes a barvy dohromady, tak jak je popisuje text v levém panelu.
const character = () => ({ shape: shapes[sex], groom: grooms[sex], colors: colors[sex], drawing: drawings[sex], outfit: outfits[sex], behavior: behaviors[sex] });
function setCharacter({ shape, groom, colors: painted, drawing, outfit, behavior }) {
  const changed = difference(character(), { shape, groom, colors: painted, outfit });
  if (changed.some((k) => !k.includes('.'))) shapes[sex] = shape; // tvar je nejdražší, přepočítá se jen při změně
  if (changed.some((k) => /^(hair|beard|brow)\.|^color\.hair/.test(k))) setGroom(sex, groom);
  colors[sex] = painted;
  drawings[sex] = drawing;
  outfits[sex] = outfit;
  behaviors[sex] = behavior;
}

// Mozek patří postavě, ne modelu: změna počtu trojúhelníků ho nechá pokračovat. Nová postava začne uprostřed.
let brain = null;
let brainFor = null;
function ensureBrain(who) {
  if (brainFor === who) return;
  brainFor = who;
  brain = new Brain();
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
let request = 0;
const tris = { ...DEFAULT_TRIS };

// Posuvníky jsou logaritmické.
const trisRows = Object.keys(TRIS_RANGE).map((part) => ({
  part, range: $(`[data-tris=${part}][type=range]`), number: $(`[data-tris=${part}][type=number]`), shown: $(`[data-shown=${part}]`),
}));

function setTris(change) {
  for (const { part, range, number } of trisRows) {
    if (part in change) {
      const [low, high] = TRIS_RANGE[part];
      const n = THREE.MathUtils.clamp(Math.round(change[part]) || low, low, high);
      tris[part] = n === high && LEVELS.at(-1)[part] === Infinity ? Infinity : n;
      range.value = Math.log(n / low) / Math.log(high / low);
    }
    number.value = tris[part] === Infinity ? '' : tris[part]; // prázdné pole ukazuje „plný“
  }
  for (const b of detail.querySelectorAll('[data-lod]')) {
    b.setAttribute('aria-pressed', trisRows.every(({ part }) => LEVELS[b.dataset.lod][part] === tris[part]));
  }
}

function limitCover() {
  body.hair.budget = tris.hair;
  body.wardrobe.budget = tris.clothes;
}

// Vlasy a oděvy se zjednoduší na místě, tělo a hlava potřebují nový podklad.
let skinTris = '';
function useTris() {
  const skin = `${tris.body} ${tris.face}`;
  if (body) {
    limitCover();
    body.hair.reduce();
    body.wardrobe.reduceClothes();
  }
  if (skin !== skinTris) refresh();
}

function applyLook() {
  if (!body) return;
  brain?.setBehavior(behaviors[body.sex]);
  body.wardrobe.update(outfits[body.sex]);
  const surface = new FormData(detail).get('surface');
  for (const m of body.skins) m.material = surface === 'clay' ? body.hair.skinMaterial : surfaces[surface];
  if (body.wire) body.wire.visible = $('#wire').checked;
  body.eyes.realism.value = toon.enabled || comic.enabled ? 0 : 1;
  body.paint({ shape: shapes[body.sex], colors: colors[body.sex], drawing: drawings[body.sex] });
  body.hair.show(surface === 'normal' ? surfaces.normal : null);
}

function showCount() {
  if (!body) return;
  const count = (n) => n.toLocaleString('cs-CZ');
  const size = (geometry) => geometry.index.count / 3;
  const shown = { body: 0, face: 0, hair: body.hair.triangles, clothes: 0 };
  for (const { mesh } of body.meshes) {
    if (!body.skins.includes(mesh)) { shown.face += size(mesh.geometry); continue; }
    const [trunk, head] = countRegions(mesh.geometry.index.array, body.shape.regions);
    shown.body += trunk;
    shown.face += head;
  }
  for (const mesh of body.wardrobe.parts.values()) shown.clothes += size(mesh.geometry);
  // Průsvitné konečky a neprůhledné jádro sdílejí jednu geometrii.
  const total = count(Object.values(shown).reduce((a, b) => a + b));
  statusEl.textContent = `${total} trojúhelníků celkem`;
  for (const { part, shown: cell } of trisRows) cell.textContent = count(shown[part]);
  $('#triangleCounts').textContent = `Celkem ${total}`;
}

async function refresh() {
  const target = { ...tris };
  skinTris = `${target.body} ${target.face}`;
  const who = sex;
  // Jemnější zdroj má další prstence víček i při běžném rozpočtu.
  const lod = target.body + target.face >= 5000 ? 1 : 0;
  const id = ++request;
  statusEl.textContent = 'Načítám model…';
  try {
    const b = await getBody(who, lod);
    if (id !== request) return; // mezitím byla zvolena jiná varianta
    const indices = await b.reduce(target);
    if (id !== request) return;
    b.setIndices(indices);
    stage.clear();
    ensureBrain(who);
    b.root.position.set(brain.body.x, 0, brain.body.z);
    b.root.rotation.set(0, brain.body.yaw, 0);
    stage.add(b.root);
    body = b;
    limitCover();
    reshape();
    regroom();
    brain.setRig(b.rig);
    posing.setRigs([b.rig]);
    syncPanels();
    applyLook();
    showCount();
  } catch (err) {
    console.error(err);
    if (id === request) statusEl.textContent = 'Model se nepodařilo načíst. Zkuste volbu přepnout znovu.';
  }
}

function facePoint() {
  const { root, rig, shape } = body;
  root.updateMatrixWorld(true);
  const point = new THREE.Vector3().setFromMatrixPosition(rig.skin.skeleton.bones.find((b) => b.name === 'head').matrixWorld);
  point.y += 0.04 * shape.metrics.size;
  return point;
}

// Střed a vzdálenost kamery, při které je vidět celá scéna. Vysoké postavy potřebují větší záběr.
function bodyFrame() {
  const tall = Math.max(1, (body?.shape.metrics.height ?? 0) / 1.75);
  const distance = Math.max(2.35 * tall, 1.1 / camera.aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  return { point: new THREE.Vector3(0, MIDDLE * tall, 0).add(follow.position), distance };
}

// Při přibližování se střed pohledu plynule přesune na obličej, při oddalování zpátky na celou postavu.
// Na kartě Kostra ne, tam je potřeba zblízka vidět kterýkoli kloub.
const CLOSE = 0.8; // odtud blíž už kamera míří přesně na obličej
const pointer = new THREE.Vector2();
for (const type of ['pointermove', 'wheel']) canvas.addEventListener(type, (e) => pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), { passive: true });
let lastDistance = null; // null = pohled nastavila aplikace, ne uživatel
canvas.addEventListener('pointermove', () => body?.life.follow(pointer.x, pointer.y));

function aimZoom() {
  const distance = controls.getDistance();
  const from = lastDistance;
  lastDistance = distance;
  if (from === null || manual || !body || Math.abs(distance - from) < 1e-4) return;
  let goal;
  let part; // kolik ze zbývající cesty k cíli tenhle krok ujel
  if (distance < from) {
    if (from <= CLOSE) return;
    goal = facePoint();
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

// Přiblíží obličej postavy zepředu, ať stojí a kouká kamkoli.
function viewFace() {
  if (!body) { setView('head'); return; }
  const head = facePoint();
  const yaw = body.root.rotation.y + 0.45;
  const distance = 0.2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  controls.target.copy(head);
  camera.position.set(Math.sin(yaw), 0.05, Math.cos(yaw)).multiplyScalar(distance).add(head);
  controls.update();
  lastDistance = null;
}

function setView(name) {
  if (name === 'face') { viewFace(); return; }
  const head = name === 'head';
  const dir = { front: [0, 0, 1], side: [1, 0, 0], back: [0, 0, -1], head: [0.35, 0, 1] }[name];
  const { point, distance } = bodyFrame();
  let dist = distance;
  if (head) {
    dist = Math.max(0.5, 0.4 / camera.aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    point.setY(1.55 * (body?.shape.metrics.height / 1.68 || 1));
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
  key.target.position.set(0, MIDDLE, 0);
  realistic.toLight.copy(key.position).sub(key.target.position);
  const drawn = toon.enabled || comic.enabled;
  const light = LIGHTING[drawn ? 'toon' : 'real'];
  scene.environment = light.environment;
  scene.environmentIntensity = light.ambient;
  scene.environmentRotation.y = drawn ? 0 : a; // studio se otáčí s hlavním světlem
  key.intensity = light.key;
  rim.intensity = light.rim;
  bounce.intensity = light.bounce;
  if (drawn) {
    // Realistický styl stínovou mapu přizpůsobuje záběru.
    Object.assign(key.shadow, { normalBias: 0.008, radius: 1 });
    Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 });
    key.shadow.camera.updateProjectionMatrix();
  }
  KEY_LIGHT.value.copy(key.position).normalize();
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

// Muž, nebo žena: volba je v obou panelech a přepne i model ve scéně. Vrátí true, když se pohlaví změnilo.
// Ruční přepnutí pohlaví: nová postava převezme vše, co pro ni dává smysl (tvar, obličej, barvy, oblečení,
// účes). Co smí mít jen jedno pohlaví (vousy, culíky), si každá postava pamatuje a po návratu ho zase má.
function switchSex(value) {
  if (value === sex) return setSex(value);
  const from = sex;
  shapes[value] = { ...shapes[from] };
  colors[value] = { ...colors[from] };
  behaviors[value] = { ...behaviors[from] };
  const previous = outfits[value];
  outfits[value] = outfits[from].filter(g => g.item !== 'bandeau').map(g => ({ ...g }));
  if (value === 'female') {
    const bottom = outfits[value].find(g => g.item === 'braies');
    const band = previous.find(g => g.item === 'bandeau');
    if (arrived?.sex === from && arrived.bottom === outfits[from].find(g => g.item === 'braies')) {
      if (band) outfits[value].splice(bottom ? 1 : 0, 0, band);
    } else if (bottom) outfits[value].splice(1, 0, piece('bandeau', bottom.color));
  }
  // Vlasy nezměněné od posledního přepnutí (muž dostal náhradu za culík) vrátí ženě její původní účes.
  const untouched = arrived?.sex === from && arrived.hair === grooms[from].hair;
  const groom = untouched ? { ...grooms[from], hair: grooms[value].hair } : grooms[from];
  grooms[value] = carryGroom(value, groom, grooms[value]);
  arrived = { sex: value, bottom: outfits[value].find(g => g.item === 'braies'), hair: grooms[value].hair };
  return setSex(value);
}
let arrived = null;
function setSex(value) {
  for (const input of document.querySelectorAll('input[name=sex]')) input.checked = input.value === value;
  if (value === sex) return false;
  sex = value;
  setView('front');
  refresh();
  syncPanels(); // panely ukážou novou postavu hned, model se ještě načítá
  return true;
}
function syncRows() {
  syncSex();
  syncShape();
  syncHair();
  syncColor();
  syncDrawing();
  syncPortrait();
  syncClothes();
  syncBehavior();
  syncConfig();
}

// Pole s JSON jde upravovat. Rozepsaný (i neplatný) text v něm zůstane, dokud se postava nezmění jinak.
const config = $('#config');
let configShown = null; // konfigurace postavy, ke které patří text v poli
let configTimer = 0;
let configApplying = false; // během použití textu se pole nepřepisuje
function tellConfig(error) {
  config.setAttribute('aria-invalid', !!error);
  $('#configStatus').textContent = error;
  $('#configStatus').hidden = !error;
}
function syncConfig() {
  if (configApplying) return;
  const text = saveConfig(sex, character());
  if (text === configShown) return;
  clearTimeout(configTimer);
  config.value = configShown = text;
  tellConfig('');
}
// Vrátí true, když je text platná konfigurace. Stejnou postavu (jiné mezery) znovu nenastavuje, aby nepřepsala popis.
function applyConfig() {
  clearTimeout(configTimer);
  if (config.value === configShown) {
    tellConfig('');
    return true;
  }
  const canonical = (saved) => saveConfig(saved.sex, saved.character);
  try {
    const saved = loadConfig(config.value);
    if (canonical(saved) !== canonical(loadConfig(configShown))) {
      configApplying = true;
      replacePerson(saved.sex, saved.character);
      configShown = saveConfig(sex, character());
    }
    tellConfig('');
    return true;
  } catch (error) {
    tellConfig(error instanceof SyntaxError ? 'JSON má neplatnou syntaxi, postava se zatím nezměnila.' : error.message);
    return false;
  } finally { configApplying = false; }
}
config.addEventListener('input', () => {
  clearTimeout(configTimer);
  configTimer = setTimeout(applyConfig, 500);
});
// Po opuštění pole se platný text srovná do úplné podoby.
config.addEventListener('blur', () => { if (applyConfig()) config.value = configShown; });
$('#copyConfig').addEventListener('click', async () => {
  const button = $('#copyConfig');
  try {
    await navigator.clipboard.writeText(config.value);
    button.textContent = 'Zkopírováno';
  } catch {
    config.select(); // bez přístupu ke schránce aspoň označí text ke zkopírování
    button.textContent = 'Označeno, zkopírujte Ctrl+C';
  }
  setTimeout(() => { button.textContent = 'Kopírovat'; }, 1500);
});
function syncPanels() {
  syncRows();
  syncDescription();
}

for (const panel of [words, detail]) panel.addEventListener('change', (e) => {
  if (e.target.closest('#critiqueBox')) return; // kritika postavu nemění
  if (e.target.name === 'sex') switchSex(e.target.value);
  else if (!e.target.closest('#detailSettings')) syncPanels();
  else if (e.target.dataset.tris) {
    if (e.target.type === 'number') setTris({ [e.target.dataset.tris]: e.target.value ? Number(e.target.value) : Infinity });
    useTris();
  } else applyLook();
});
for (const panel of [words, detail, $('#views')]) panel.addEventListener('click', (e) => {
  if (e.target.dataset.view) setView(e.target.dataset.view);
  if (e.target.dataset.side) showSide(e.target.dataset.side);
  if (e.target.dataset.lod) {
    setTris(LEVELS[e.target.dataset.lod]);
    useTris();
  }
});
// Na úzké obrazovce je vidět jen jeden panel.
function showSide(side) {
  document.body.dataset.side = side;
  for (const b of document.querySelectorAll('[data-side][type=button]')) b.setAttribute('aria-pressed', b.dataset.side === side);
}
showSide('words');
for (const { part, range } of trisRows) range.addEventListener('input', () => {
  const [low, high] = TRIS_RANGE[part];
  setTris({ [part]: low * (high / low) ** range.value });
});
$('#light').addEventListener('input', setLight);
// Převod jasů scény na obrazovku. Program materiálů se přeloží sám.
for (const input of document.querySelectorAll('input[name=tone]')) {
  input.addEventListener('change', () => { renderer.toneMapping = THREE[`${input.value}ToneMapping`]; });
}
function syncRenderStyle() {
  const look = $('input[name=look]:checked').value;
  toon.enabled = look === 'toon';
  comic.enabled = look === 'comic';
  grid.visible = look === 'real';
  if (body) body.eyes.realism.value = look === 'real' ? 1 : 0;
  inked.value = look === 'comic' ? 1 : 0;
  setLight();
}
for (const input of document.querySelectorAll('input[name=look]')) {
  input.addEventListener('change', syncRenderStyle);
}
syncRenderStyle();
// Zkouška: ženský obličej z větve Codex, k porovnání se současným.
$('#codexFace').checked = false;
$('#codexFace').addEventListener('change', async (e) => {
  FACE_TRIAL.codex = e.target.checked;
  for (const b of await Promise.all(cache.values())) b.shapeUsed = undefined;
  queueShape();
});
addEventListener('resize', resize);

const posing = createPosing({ scene, camera, canvas });

// Na kartě Kostra se pózuje ručně, jinak postavu řídí mozek.
let manual = false;
// Oba panely mají stejné karty: Vzhled (Tělo, Obličej, Vlasy, Barvy) a Oblečení (skupiny a barvy) a drží
// stejné téma. Pravý panel má navíc Kostru pod Vzhledem a Nastavení, levý Chování; druhý panel pak ukazuje, co ukazoval naposledy.
const TOPICS = ['Shape', 'Face', 'Hair', 'Color'];
const BODY_TABS = [...TOPICS, 'Rig'];
const WEAR_TABS = ['Under', 'Over', 'Armor', 'Dye'];
const MAIN = ['Character', 'Outfit', 'Settings'];
let main = 'Character'; // karta pravého panelu
let leftMain = 'Character';
let topic = 'Shape'; // téma postavy v levém panelu
let bodyTab = 'Shape'; // totéž vpravo, kde může být i Kostra
let wearTab = 'Under';
function selectTab(list, pane, tab, name) {
  for (const t of list) {
    $(`#${pane}${t}`).hidden = t !== name;
    $(`#${tab}${t}`).setAttribute('aria-selected', t === name);
  }
}
// name: hlavní karta (Character, Outfit, Settings), téma postavy, Rig, nebo skupina oblečení.
function showTab(name) {
  if (TOPICS.includes(name)) [topic, bodyTab, main] = [name, name, 'Character'];
  else if (name === 'Rig') [bodyTab, main] = [name, 'Character'];
  else if (WEAR_TABS.includes(name)) [wearTab, main] = [name, 'Outfit'];
  else if (name === 'Behavior') bodyTab = topic; // chování řídí mozek, ruční póza proto skončí
  else main = name;
  if (name === 'Behavior') leftMain = name;
  else if (main !== 'Settings') leftMain = main;
  manual = main === 'Character' && bodyTab === 'Rig';
  selectTab(MAIN, 'detail', 'detailTab', main);
  selectTab(['Character', 'Outfit', 'Behavior'], 'pane', 'tab', leftMain);
  selectTab(BODY_TABS, 'detail', 'detailTab', bodyTab);
  selectTab(TOPICS, 'pane', 'tab', topic);
  for (const side of ['pane', 'detail']) selectTab(WEAR_TABS, side, side === 'pane' ? 'tab' : 'detailTab', wearTab);
  posing.setActive(manual);
}
$('#tabCharacter').addEventListener('click', () => showTab(topic));
$('#tabOutfit').addEventListener('click', () => showTab('Outfit'));
$('#tabBehavior').addEventListener('click', () => showTab('Behavior'));
for (const t of MAIN) $(`#detailTab${t}`).addEventListener('click', () => showTab(t));
for (const t of TOPICS) $(`#tab${t}`).addEventListener('click', () => showTab(t));
for (const t of BODY_TABS) $(`#detailTab${t}`).addEventListener('click', () => showTab(t));
for (const t of WEAR_TABS) for (const id of [`#tab${t}`, `#detailTab${t}`]) $(id).addEventListener('click', () => showTab(t));

// --- tvar postavy a obličeje ---
function shapeRow([key, label, hint, min = -1, max = 1], box) {
  const row = document.createElement('label');
  row.className = 'dof';
  const title = document.createElement('span');
  title.append(`${label} `, Object.assign(document.createElement('small'), { textContent: hint }));
  const output = document.createElement('output');
  const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step: 0.01, value: 0 });
  input.addEventListener('input', () => {
    const value = key === 'age' ? ageOf(Number(input.value)) : Math.abs(input.value) < 0.04 ? 0 : Number(input.value); // střed se přichytí
    shapes[sex] = { ...shapes[sex], [key]: value };
    queueShape(true);
  });
  if (key === 'age') Object.assign(input, { min: 18, max: 90, step: 1, value: 30 });
  if (AUTOMATIC.includes(key)) {
    const reset = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Auto', title: 'Obnovit automatické nastavení' });
    reset.addEventListener('click', (e) => { e.preventDefault(); resetShape([key]); commit(); });
    title.append(' ', reset);
  }
  row.append(title, output, input);
  box.append(row);
  return { key, input, output };
}

const shapeRows = PARAMS.map((param) => shapeRow(param, $('#shapeParams')));
// Části obličeje a vlasů v pravém panelu se rozbalují, aby byly posuvníky přehledné.
// Levý panel: každá vlastnost postavy je jeden výběr. Volba je výraz z popisu, výchozí volba žádný.
const PICKS = [];
function pickGroups(box, groups) {
  return groups.map((group) => {
    const set = Object.assign(document.createElement('fieldset'), { className: 'pickset' });
    if (group.title) set.append(Object.assign(document.createElement('legend'), { textContent: group.title }));
    for (const row of group.rows) {
      const label = Object.assign(document.createElement('label'), { className: 'pick' });
      const select = document.createElement('select');
      const options = row.options.map(({ label: text, tag }) => {
        const option = new Option(text, tag);
        const color = row.color && tagColor(tag);
        if (color) option.style.setProperty('--c', color);
        return option;
      });
      options.splice(row.noneAt ?? 0, 0, new Option(row.none, '')); // výchozí volba je obvykle první, u věku mezi ostatními
      select.append(...options);
      select.addEventListener('change', () => {
        setCharacter(pick(character(), row, select.value));
        syncDescription();
        queueShape();
      });
      const name = Object.assign(document.createElement('span'), { textContent: row.label });
      label.append(name, select);
      if (row.color) {
        const swatch = Object.assign(document.createElement('span'), { className: 'swatch', ariaHidden: 'true' });
        name.prepend(swatch);
        PICKS.push({ row, select, swatch });
      } else PICKS.push({ row, select });
      set.append(label);
    }
    box.append(set);
    return { group, set };
  });
}
pickGroups($('#paneShape'), PICK_MENU.shape);
pickGroups($('#paneFace'), PICK_MENU.face);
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
for (const { title, params } of FACE) {
  const inner = partOf($('#faceParams'), title, []);
  for (const param of params) shapeRows.push(shapeRow(param, inner));
}

// Posuvník hlásí změny rychleji, než se kreslí. Tvar stačí přepočítat jednou za snímek.
// Při tažení posuvníku tvaru se v každém snímku mění jen tělo; vlasy a oděvy se přestaví, až se posuvník zastaví.
let shapeQueued = false;
let dragging = false;
let dressTimer = 0;
let descriptionTimer = 0;
function queueShape(drag = false) {
  dragging = shapeQueued ? dragging && drag : drag;
  if (shapeQueued) return;
  shapeQueued = true;
  requestAnimationFrame(() => {
    shapeQueued = false;
    reshape();
    if (dragging) {
      clearTimeout(dressTimer);
      dressTimer = setTimeout(dress, 250);
    } else dress();
    if (manual) posing.setActive(true); // ruční póza se srovná s novou kostrou
    syncRows();
    // Skládat popis při každém snímku tažení by zdržovalo.
    descriptionTimer ||= setTimeout(syncDescription, 150);
  });
}

function dress() {
  clearTimeout(dressTimer);
  dressTimer = 0;
  regroom();
  applyLook();
  showCount();
}

function syncShape() {
  for (const { key, input, output } of shapeRows) {
    const auto = AUTOMATIC.includes(key) && shapes[sex][key] == null;
    const value = auto ? appearance(shapes[sex], sex)[key] : shapes[sex][key] ?? 0;
    input.value = key === 'age' ? yearsOf(value) : value;
    output.textContent = auto ? 'auto' : key === 'age' ? `${yearsOf(value)} let` : `${value > 0 ? '+' : ''}${Math.round(value * 100)}`;
  }
  $('#shapeSize').textContent = body?.sex === sex ? `${NAMES[sex]}, ${Math.round(body.shape.metrics.height * 100)} cm` : '';
}

const BODY_KEYS = PARAMS.map(([key]) => key);
const HAIR_KEYS = HAIR_PARAMS.map(([key]) => key);
const COLOR_KEYS = COLOR_PARAMS.map(([key]) => key);
const resetShape = (keys) => {
  shapes[sex] = Object.fromEntries(Object.entries(shapes[sex]).filter(([k]) => !keys.includes(k)));
  queueShape();
};
$('#shapeReset').addEventListener('click', () => resetShape(BODY_KEYS));
$('#faceReset').addEventListener('click', () => {
  drawings[sex] = {};
  resetShape(FACE_KEYS);
});
// Kresba obličeje: popis ji nejmenuje, proto má vlastní výběry mimo PICK_MENU.
const drawingSet = Object.assign(document.createElement('fieldset'), { className: 'pickset' });
drawingSet.append(Object.assign(document.createElement('legend'), { textContent: 'Kresba ve stylu 2D' }));
const drawingRows = Object.entries(DRAWING).map(([part, { label, values }]) => {
  const line = Object.assign(document.createElement('label'), { className: 'pick' });
  const select = document.createElement('select');
  select.append(new Option('bez kresby', ''), ...Object.entries(values).map(([id, { label: text }]) => new Option(text, id)));
  select.addEventListener('change', () => {
    const { [part]: _, ...rest } = drawings[sex];
    drawings[sex] = select.value ? { ...rest, [part]: select.value } : rest;
    queueShape();
  });
  line.append(Object.assign(document.createElement('span'), { textContent: label }), select);
  drawingSet.append(line);
  return { part, select };
});
$('#paneFace').append(drawingSet);
function syncDrawing() {
  for (const { part, select } of drawingRows) select.value = drawings[sex][part] ?? '';
}

// --- vlasy a vousy ---
// Části nabídky, které patří jen jednomu pohlaví: vousy muži. Jednotlivé střihy hlídají značky v syncDescription.
const ONLY = [];
for (const { group, set } of pickGroups($('#paneHair'), PICK_MENU.hair)) if (group.key === 'beard') ONLY.push({ sex: 'male', element: set });
const HAIR_ROWS = GROOM_MENU.flatMap(({ key, title }) => {
  const inner = partOf($('#hairParams'), title, []);
  if (key === 'beard') ONLY.push({ sex: 'male', element: inner.parentElement });
  const controls = GROOM_ROWS[key].map(([label, , get, set]) => {
    const row = Object.assign(document.createElement('label'), { className: 'dof' });
    const output = document.createElement('output');
    const input = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 1, step: 0.01 });
    input.addEventListener('input', () => {
      setGroom(sex, set(grooms[sex], Number(input.value)));
      queueShape();
    });
    row.append(Object.assign(document.createElement('span'), { textContent: label }), output, input);
    inner.append(row);
    return { get, input, output };
  });
  if (key === 'hair') for (const param of HAIR_PARAMS) shapeRows.push(shapeRow(param, inner));
  return controls;
});
function syncHair() {
  for (const { get, input, output } of HAIR_ROWS) {
    const value = get(grooms[sex]);
    input.value = value;
    output.textContent = Math.round(value * 100);
  }
}

$('#hairReset').addEventListener('click', () => {
  grooms[sex] = { ...emptyGroom(), color: grooms[sex].color };
  resetShape(HAIR_KEYS);
});

// --- barvy ---
pickGroups($('#paneColor'), PICK_MENU.color);
const COLOR_INPUTS = COLOR_MENU.map(({ part, title }) => {
  const own = Object.assign(document.createElement('label'), { className: 'row' });
  const label = document.createElement('span');
  const input = Object.assign(document.createElement('input'), { type: 'color' });
  input.addEventListener('input', () => {
    setColor(part, input.value);
    queueShape();
  });
  own.append(label, input);
  $('#colorParams').append(own);
  return { part, title, input, label };
});

for (const param of [...COLOR_PARAMS, ...SCAR_PARAMS]) shapeRows.push(shapeRow(param, $('#colorParams')));
const shadowRange = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 100, step: 1 });
const shadowLevel = document.createElement('output');
const shadowRow = Object.assign(document.createElement('label'), { className: 'dof' });
shadowRow.append('Intenzita očních stínů', shadowLevel, shadowRange);
COLOR_INPUTS.find(({ part }) => part === 'shadow').input.parentElement.after(shadowRow);
shadowRange.addEventListener('input', () => {
  const level = Number(shadowRange.value);
  setColor('shadowStrength', level);
  queueShape();
});

function syncColor() {
  shadowRange.value = colors[sex].shadow ? colors[sex].shadowStrength ?? DEFAULT_COLORS.shadowStrength : 0;
  shadowLevel.textContent = shadowRange.value + ' %';
  for (const { part, title, input, label } of COLOR_INPUTS) {
    input.value = colorFor(sex, part);
    label.textContent = title;
  }
}

$('#colorReset').addEventListener('click', () => {
  for (const { part } of COLOR_MENU) setColor(part, null);
  resetShape([...COLOR_KEYS, ...SCAR_PARAMS.map(([key]) => key)]);
});

// --- popis a značky ---
const description = $('#description');
const descriptionReply = $('#descriptionReply');
let written = null; // popis, který do pole napsala aplikace
let read = null; // text, který už je použitý
// Popis postavu jednoznačně neurčuje: o tom, co neříká, rozhoduje seed (viz individualize). Dokud se nezmění,
// úprava textu mění jen to, co text nově řekne. Jednoznačná je až konfigurace v JSON.
let seed = newSeed();
let textDressed = false; // naposledy použitý text mluvil o oblečení
let textBehaved = false; // totéž o chování
let readSeed = seed; // seed, se kterým se naposledy četl text
// Slova nabízejí pojmenované odstíny, detailní panel libovolnou barvu.
const clothesControls = [];
const wearChange = (item, update, together = false) => {
  const current = new Map(outfits[sex].map(g => [g.item, g]));
  const before = current.get(item);
  const next = update(before);
  if (together && item === 'braies' && sex === 'female') {
    if (!next) current.delete('bandeau');
    else if (!current.has('bandeau') || !before || before.color !== next.color) {
      current.set('bandeau', piece('bandeau', next.color));
    }
  }
  if (next && GARMENTS[item].head) for (const k of current.keys()) if (GARMENTS[k].head) current.delete(k);
  if (next) current.set(item, next);
  else current.delete(item);
  outfits[sex] = Object.keys(GARMENTS).filter(k => current.has(k)).map(k => current.get(k));
  syncPanels();
  queueShape();
};
for (const item of WEARABLE) {
  const spec = GARMENTS[item];
  // Druh oblečení: nadpis se zaškrtávátkem „nosí“, pod ním vlastnosti (barva, délka, šířka…).
  const group = document.createElement('fieldset');
  group.className = 'pickset garmentset';
  const legend = document.createElement('legend');
  legend.innerHTML = `<label><input type="checkbox"> ${item === 'braies' ? 'Spodní prádlo' : spec.label}</label>`;
  const wear = legend.querySelector('input');
  group.append(legend);
  const selects = {};
  const row = (key, label, options, box = group) => {
    const line = document.createElement('label');
    line.className = 'pick';
    const select = document.createElement('select');
    select.append(...options);
    line.append(Object.assign(document.createElement('span'), { textContent: label }), select);
    box.append(line);
    selects[key] = select;
    select.addEventListener('change', () => wearChange(item, (g) => g && select.value !== 'custom' ? { ...g, [key]: select.value } : g, true));
    return line;
  };
  // Barvy všech kusů jsou pohromadě na kartě Barvy, u každého kusu ostatní vlastnosti.
  const custom = new Option('vlastní odstín', 'custom');
  custom.disabled = true;
  const shade = row('color', item === 'braies' ? 'Spodní prádlo' : spec.label, [...linen.map((entry) => {
    const option = new Option(colorWord(item, entry), entry[0]);
    option.style.setProperty('--c', entry[0]);
    return option;
  }), custom], $('#paneDye'));
  for (const [key, option] of Object.entries(spec.options)) {
    row(key, option.label, Object.entries(option.values).map(([value, [words, , , label]]) => new Option(label ?? words, value)));
  }
  wear.addEventListener('change', () => wearChange(item, (g) => wear.checked ? g ?? piece(item) : null, true));
  const tab = { under: 'Under', over: 'Over', armor: 'Armor' }[groupOf(item)];
  if (item !== 'bandeau') $(`#pane${tab}`).append(group);

  // Vpravo: kus se obléká na kartě své skupiny, libovolná barva je na kartě Barvy.
  const detail = Object.assign(document.createElement('div'), { className: 'garment' });
  detail.innerHTML = `<label><input type="checkbox"> ${spec.label}</label>`;
  const toggle = detail.querySelector('input');
  $(`#detail${tab}`).append(detail);
  const tint = Object.assign(document.createElement('label'), { className: 'garment' });
  tint.innerHTML = `<span>${spec.label}</span><input type="color" aria-label="Barva – ${spec.label}">`;
  const dye = tint.querySelector('input');
  $('#detailDye').append(tint);
  toggle.addEventListener('change', () => wearChange(item, (g) => toggle.checked ? { ...(g ?? piece(item)), color: dye.value } : null));
  dye.addEventListener('input', () => wearChange(item, (g) => g && { ...g, color: dye.value }));
  clothesControls.push({ item, group, wear, selects, toggle, dye, tint, shade });
}
const wearOutfit = (outfit) => {
  arrived = null;
  outfits[sex] = outfit;
  syncPanels();
  queueShape();
  commit();
  report('');
};
// Každá skupina oblečení (kromě barev) jde vylosovat znovu (jen v levém panelu), nebo svléknout; ostatní skupiny zůstanou.
for (const pane of document.querySelectorAll('[data-group]')) {
  const left = !!pane.closest('#words');
  const group = pane.dataset.group;
  const actions = Object.assign(document.createElement('div'), { className: 'seg' });
  const button = (label, title, onclick) => actions.append(Object.assign(document.createElement('button'), { type: 'button', textContent: label, title, onclick }));
  if (left) button('Náhodně generovat', 'Nové kusy této skupiny; ostatní oblečení zůstane', () => wearOutfit(dressGroup(outfits[sex], group, randomGroup(sex, group, Math.random, outfits[sex]))));
  button('Odstranit', 'Svléknout tuto skupinu', () => wearOutfit(dressGroup(outfits[sex], group, [])));
  pane.prepend(actions);
}
for (const button of document.querySelectorAll('[data-dress]')) {
  button.onclick = () => wearOutfit(button.dataset.dress === 'none' ? [] : underwear(sex));
}
function syncClothes() {
  for (const { item, group, wear, selects, toggle, dye, tint, shade } of clothesControls) {
    const garment = outfits[sex].find(g => g.item === item);
    shade.hidden = !garment || item === 'bandeau';
    tint.hidden = !garment;
    const band = item === 'braies' && outfits[sex].find(g => g.item === 'bandeau');
    const shown = garment ?? piece(item);
    toggle.checked = !!garment;
    wear.checked = !!garment || !!band;
    wear.indeterminate = item === 'braies' && sex === 'female' && !!band !== !!garment;
    toggle.closest('.garment').hidden = item === 'bandeau' && sex !== 'female' && !garment;
    group.classList.toggle('off', !garment);
    for (const [key, select] of Object.entries(selects)) {
      select.disabled = !garment;
      select.value = key === 'color' ? shown.color.toLowerCase() : shown[key];
      if (select.selectedIndex < 0) select.value = 'custom';
    }
    dye.disabled = !garment;
    dye.value = shown.color;
  }
  for (const note of document.querySelectorAll('[data-dye-empty]')) note.hidden = outfits[sex].length > 0;
}

// --- chování ---
const behaviorRows = [];
for (const group of new Set(Object.values(BEHAVIOR).map((row) => row.group))) {
  const set = Object.assign(document.createElement('fieldset'), { className: 'pickset' });
  set.append(Object.assign(document.createElement('legend'), { textContent: group }));
  for (const [key, row] of Object.entries(BEHAVIOR)) {
    if (row.group !== group) continue;
    const line = Object.assign(document.createElement('label'), { className: 'pick' });
    const select = document.createElement('select');
    select.append(...Object.entries(row.values).map(([value, [text]]) => new Option(text, value)));
    select.addEventListener('change', () => {
      behaviors[sex] = { ...behaviors[sex], [key]: select.value };
      queueShape();
    });
    line.append(Object.assign(document.createElement('span'), { textContent: row.label }), select);
    set.append(line);
    behaviorRows.push({ key, line, select });
  }
  $('#paneBehavior').append(set);
}
function syncBehavior() {
  for (const { key, line, select } of behaviorRows) {
    select.value = behaviors[sex][key];
    if (key === 'leg') line.hidden = !lame(behaviors[sex]);
  }
}

const compose = () => saveText(sex, character());

// Pohlaví, kterému volba patří, nebo null. Volby druhého pohlaví („culík“ u muže) se skryjí.
const TAG_SEX = new Map(PICK_TAGS.map((tag) => [tag, tagSex(tag)]));
function syncSex() {
  for (const input of document.querySelectorAll('input[name=sex]')) input.checked = input.value === sex;
  for (const { select } of PICKS) {
    for (const option of select.options) option.hidden = option.disabled = !!option.value && (TAG_SEX.get(option.value) ?? sex) !== sex;
  }
  for (const { sex: only, element } of ONLY) element.hidden = only !== sex;
}

function syncDescription() {
  clearTimeout(descriptionTimer);
  descriptionTimer = 0;
  const text = compose();
  if (text !== written && !applying) {
    description.value = written = read = text;
    tell([]);
  }
  const person = character();
  for (const { row, select, swatch } of PICKS) {
    if (row.beard === 'length') select.disabled = !hasBeard(person.groom.beard);
    const tag = picked(person, row);
    // Odstupňované slovo z popisu dostane vlastní dočasnou volbu hned za základní („nepatrně plné“ za „plné“).
    select.querySelector('.graded')?.remove();
    if (tag && ![...select.options].some((o) => o.value === tag)) {
      const [text, base] = pickLabel(row, tag);
      const option = Object.assign(new Option(text, tag), { className: 'graded' });
      const after = [...select.options].find((o) => o.value === base?.tag);
      select.add(option, after?.nextSibling ?? null);
    }
    select.value = tag;
    if (swatch) swatch.style.background = colorFor(sex, row.color);
  }
}

function tell(notes) {
  descriptionReply.textContent = notes.join(' ');
  descriptionReply.hidden = !notes.length;
}

// Postava se podle textu sestaví od začátku, takže smazané slovo svou vlastnost zruší. Co text nejmenuje,
// doplní engine podle seedu. Oblečení, o kterém text mlčí, zůstane, jak bylo (třeba náhodné).
// Z textu se pozná i pohlaví. Když popisuje druhé, aplikace na ně přepne.
// Popis se použije sám chvíli po psaní. Napsaný text aplikace nepřepisuje: nový popis složí, až když se postava
// změní jinak než textem (panel, posuvníky, náhodná postava, krok zpět).
let applying = false; // během použití textu se pole s popisem nepřepisuje
function applyDescription() {
  clearTimeout(typingTimer);
  const text = description.value;
  if (text !== read) {
    const { sex: found, character: described, ops, unknown, unseen, ignored, guessed, clash, dropped } = readDescription(text, sex);
    let person = described;
    const notes = [];
    if (found !== sex) notes.push(`Podle popisu jde o ${WHOM[found]}.`);
    notes.push(...dropped);
    // Skryté drobnosti (nepravidelnost tváře) text nepopisuje, proto zůstanou, jak byly.
    // S novým seedem (jiná podoba, náhodná postava) se losují znovu.
    if (seed === readSeed) for (const key of HIDDEN) if (person.shape[key] === undefined && shapes[found][key] !== undefined) {
      person.shape = { ...person.shape, [key]: shapes[found][key] };
    }
    person = individualize(person, found, ops, seed);
    // Kresbu tváře text také nejmenuje. Vybraná zůstane, dokud se nelosuje nová podoba.
    if (seed === readSeed && Object.keys(drawings[found]).length) person.drawing = drawings[found];
    readSeed = seed;
    const dressed = clothesIn(text).text !== text.normalize('NFC');
    if (!dressed && !textDressed) person.outfit = outfits[found];
    textDressed = dressed;
    const behaved = Boolean(behaviorIn(text).behavior);
    if (!behaved && !textBehaved) person.behavior = behaviors[found];
    textBehaved = behaved;
    applying = true;
    arrived = null;
    setSex(found);
    setCharacter(person);
    applying = false;
    written = compose();
    read = text;
    const list = (words) => `„${[...new Set(words)].join('“, „')}“`;
    if (unknown.length) notes.push(`Nerozumím: ${list(unknown)}.`);
    if (unseen.length) notes.push(`Zatím neumím zobrazit: ${list(unseen)}.`);
    if (ignored.length) notes.push(`Materiál oblečení teď nejde zvolit: ${list(ignored)}.`);
    if (guessed.length) notes.push(`Překlep? Vyložil jsem si po svém: ${list(guessed.map(([typed]) => typed))}.`);
    if (clash.length) notes.push(`Odporuje si s ostatním popisem, proto neplatí: ${list(clash)}.`);
    tell(notes);
    queueShape(); // panely srovná až přepočet: výběry v panelu stojí celý popis, stačí je spočítat jednou
  }
}
let typingTimer = 0;
description.addEventListener('input', () => {
  clearTimeout(typingTimer);
  typingTimer = setTimeout(applyDescription, 500);
});
description.addEventListener('change', () => applyDescription());
description.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey) return;
  e.preventDefault();
  applyDescription();
});

// Jedna položka historie pro celé tažení posuvníku nebo potvrzený popis.
// Napsaný popis patří k historii, dokud postavu popisuje: složený popis (written) pak odpovídá postavě.
const ownText = () => (description.value !== written && written === compose() ? description.value : null);
const snapshot = () => ({ sex, shapes, grooms, colors, drawings, outfits, behaviors, arrived, seed, textDressed, textBehaved, text: ownText() });
function restore(state) {
  Object.assign(shapes, state.shapes);
  Object.assign(grooms, state.grooms);
  Object.assign(colors, state.colors);
  Object.assign(drawings, state.drawings);
  Object.assign(outfits, state.outfits);
  Object.assign(behaviors, state.behaviors);
  arrived = state.arrived;
  seed = readSeed = state.seed;
  textDressed = state.textDressed;
  textBehaved = state.textBehaved;
  setSex(state.sex);
  written = null;
  syncPanels();
  if (state.text != null) keepText(state.text);
  queueShape();
}
// Ponechá v poli napsaný text místo složeného popisu.
function keepText(text) {
  description.value = read = text;
  written = compose();
}
let remember = historyOf(snapshot(), restore);
const commit = () => remember(snapshot());
for (const panel of [words, detail]) {
  panel.addEventListener('change', (e) => { if (!e.target.closest('#critiqueBox')) commit(); });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('button[id$="Reset"]')) commit();
  });
}
description.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) commit();
});
document.addEventListener('keydown', (e) => {
  if (generator.hidden || !(e.metaKey || e.ctrlKey) || e.target.matches('textarea,input,select')) return;
  if (e.key.toLowerCase() !== 'z') return;
  e.preventDefault();
  if (e.shiftKey) remember.forward();
  else remember.back();
});

// text = napsaný popis, který má v poli zůstat (načtený textový soubor).
function replacePerson(who, person, text = null) {
  arrived = null;
  shapes[who] = person.shape;
  outfits[who] = person.outfit;
  colors[who] = person.colors;
  drawings[who] = person.drawing;
  behaviors[who] = person.behavior;
  setGroom(who, person.groom);
  setSex(who);
  written = null;
  syncPanels();
  if (text != null) keepText(text);
  queueShape();
  commit();
}
const report = (text) => {
  $('#fileStatus').hidden = !text;
  $('#fileStatus').textContent = text;
};
// Napíše do pole text a postavu z něj vygeneruje.
function generateFrom(text) {
  description.value = text;
  read = null;
  applyDescription();
  commit();
  report('');
}
// Nová postava z krátkého náhodného popisu (pohlaví, pár základních charakteristik a zvláštních rysů)
// a s náhodným chováním, které popis nejmenuje.
// Pohlaví se losuje také; dílčí náhody níž ho nechávají. Oblečení zůstane (má vlastní náhodu), popis ho také nejmenuje.
const RANDOM = {};
function handOverOutfit(who) {
  if (who === sex) return;
  // Prsní ovin patří jen ženě; spodky ho dostanou ve stejné barvě.
  const outfit = outfits[sex].filter((g) => g.item !== 'bandeau').map((g) => ({ ...g }));
  const bottom = outfit.find((g) => g.item === 'braies');
  if (who === 'female' && bottom) outfit.splice(1, 0, piece('bandeau', bottom.color));
  outfits[who] = outfit;
}
RANDOM.character = () => {
  const who = Math.random() < 0.5 ? 'male' : 'female';
  seed = newSeed();
  handOverOutfit(who);
  behaviors[who] = randomBehavior();
  textDressed = textBehaved = false;
  generateFrom(randomDescription(who));
};
// Předlohy: postavy vymodelované podle kreslených portrétů. Výběr platí, dokud se postava nezmění.
const portraitSelect = $('#portrait');
let portraitShape = null;
portraitSelect.append(new Option('vybrat…', ''), ...[['female', 'Ženy'], ['male', 'Muži']].map(([who, label]) => {
  const group = Object.assign(document.createElement('optgroup'), { label });
  group.append(...PORTRAITS_MENU.filter((p) => p.sex === who).map(({ id, years }) => new Option(`${id.slice(1)} – ${years} let`, id)));
  return group;
}));
portraitSelect.addEventListener('change', () => {
  const { id, sex: who } = PORTRAITS_MENU.find((p) => p.id === portraitSelect.value) ?? {};
  if (!id) return;
  handOverOutfit(who);
  const person = portraitCharacter(id);
  portraitShape = person.shape;
  textDressed = textBehaved = false;
  replacePerson(who, { ...person, outfit: outfits[who], behavior: behaviors[sex] });
  report('');
});
function syncPortrait() {
  if (shapes[sex] !== portraitShape) portraitSelect.value = '';
}
// Náhodná jen jedna část postavy, ostatní zůstane: tělo, obličej, účes (bez barvy vlasů), nebo barvy.
function randomPart(change) {
  replacePerson(sex, { ...character(), ...change });
  report('');
}
function replaceShapeKeys(fresh, keys) {
  const shape = { ...shapes[sex] };
  for (const key of keys) {
    if (key in fresh) shape[key] = fresh[key];
    else delete shape[key];
  }
  return shape;
}
RANDOM.Shape = () => randomPart({ shape: replaceShapeKeys(randomBody(sex), BODY_KEYS) });
RANDOM.Face = () => randomPart({ shape: randomFace(sex, shapes[sex]), drawing: randomDrawing(sex, shapes[sex].age) });
RANDOM.Hair = () => {
  const { groom, shape } = randomHair(sex);
  randomPart({ shape: replaceShapeKeys(shape, HAIR_KEYS), groom: { ...groom, color: grooms[sex].color } });
};
RANDOM.Color = () => {
  const { colors: fresh, hair, shape } = randomColors(sex);
  randomPart({ shape: replaceShapeKeys(shape, COLOR_KEYS), colors: fresh, groom: { ...grooms[sex], color: hair } });
};
RANDOM.outfit = () => wearOutfit(randomOutfit(sex));
RANDOM.behavior = () => {
  behaviors[sex] = randomBehavior();
  syncPanels();
  queueShape();
  commit();
  report('');
};
RANDOM.Dye = () => wearOutfit(recolorOutfit(outfits[sex]));
for (const button of document.querySelectorAll('[data-random]')) button.onclick = RANDOM[button.dataset.random];
$('#loadPerson').onclick = () => $('#personFile').click();
$('#savePerson').onclick = () => download(saveConfig(sex, character()), 'postava.json', 'application/json');
$('#personFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 32768) throw new Error('Zvolte textový popis do 32 kB.');
    const contents = await file.text();
    const json = contents.trimStart().startsWith('{');
    const saved = json ? loadConfig(contents) : loadText(contents);
    // JSON je přesná postava, text jen popis: co neříká, doplní engine.
    if (!json) {
      seed = newSeed();
      textDressed = textBehaved = true; // oblečení a chování určuje načtený text, i když jsou jen výchozí
      saved.character = individualize(saved.character, saved.sex, saved.ops, seed);
    }
    replacePerson(saved.sex, saved.character, json ? null : contents.trim()); // text zůstane, jak byl napsaný
    report('Postava načtena.');
  } catch (error) { report(error.message); }
};
$('#exportGlb').onclick = async () => {
  const button = $('#exportGlb');
  button.disabled = true;
  try {
    const { exportBody } = await import('@chargen/character/export');
    if (!body || body.sex !== sex || shapeQueued) throw new Error('Počkejte na načtení postavy.');
    const glb = await exportBody(body, colors[sex]);
    download(glb, 'postava.glb', 'model/gltf-binary');
    report('GLB obsahuje kostru, aktuální pózu a zjednodušené materiály.');
  } catch (error) { report(error.message); }
  finally { button.disabled = false; }
};

// Model postavy pro scénu.
async function createStageCharacter({ sex, character: { shape, groom, colors, drawing, outfit } }) {
  const model = await loadBody(sex, 0, { wire: false, onCount: () => {} });
  model.setLook({ shape, groom, colors, drawing }, hairCover(model.shape, headCover(outfit)));
  model.wardrobe.update(outfit);
  return model;
}

// --- záložky Scéna a Postava ---
// Na záložce Postava se upravuje vybraná postava ze scény. Její rozdělaný stav (napsaný popis, historie kroků)
// si aplikace pamatuje, dokud postavu nezmění JSON scény.
const generator = $('#generator');
const stageView = $('#stageView');
const sectionTabs = [...document.querySelectorAll('[data-section]')];
const sessions = new WeakMap(); // postava → { look, state, remember }
let stage3d = null;
let edited = null;

const newLook = () => ({ sex: 'male', character: newCharacter('male') });

function editPerson(person) {
  edited = person;
  configShown = null; // rozepsaný JSON patřil předchozí postavě
  const session = sessions.get(person);
  if (session?.look === person.look) {
    restore(structuredClone(session.state));
    remember = session.remember;
  } else {
    const { sex: who, character: { shape, groom, colors: painted, drawing, outfit, behavior } } = structuredClone(person.look);
    const both = (make) => ({ male: make('male'), female: make('female') });
    restore({
      sex: who,
      shapes: { ...both(() => ({})), [who]: shape },
      grooms: { ...both(emptyGroom), [who]: groomFor(who, groom) },
      colors: { ...both(() => ({ ...DEFAULT_COLORS })), [who]: painted },
      drawings: { ...both(() => ({})), [who]: drawing },
      outfits: { ...both(underwear), [who]: outfit },
      behaviors: { ...both(() => ({ ...DEFAULT_BEHAVIOR })), [who]: behavior },
      arrived: null,
      seed: newSeed(),
      textDressed: false,
      textBehaved: false,
      text: null,
    });
    remember = historyOf(snapshot(), restore);
  }
  report('');
  setView('front');
}
function finishEditing() {
  if (!edited) return;
  applyDescription(); // text napsaný těsně před přepnutím
  applyConfig();
  commit();
  const state = structuredClone(snapshot());
  const look = { sex, character: structuredClone(character()) };
  stage3d.update(edited, look);
  sessions.set(edited, { look: edited.look, state, remember });
  edited = null;
}
function showSection(name) {
  const onStage = name === 'stage';
  if (onStage !== generator.hidden) {
    if (onStage) finishEditing();
    else if (!stage3d?.selected) return;
    else editPerson(stage3d.selected);
  }
  generator.hidden = onStage;
  stageView.hidden = !onStage;
  $('#editedName').textContent = edited?.name ?? '';
  $('#editedName').hidden = !edited;
  for (const tab of sectionTabs) tab.setAttribute('aria-pressed', tab.dataset.section === name);
}
for (const tab of sectionTabs) tab.addEventListener('click', () => showSection(tab.dataset.section));

async function openStage() {
  const status = $('#stageStatus');
  status.textContent = 'Načítám scénu…';
  try {
    const { createStage } = await import('./stage.js');
    stage3d = createStage(stageView, {
      format,
      createCharacter: createStageCharacter,
      createPainter: createComicPainter(() => comic.enabled), // stejný styl jako v editoru
      newLook,
      people: openingPeople(),
      onSelect(person) {
        const tab = sectionTabs.find((t) => t.dataset.section === 'generator');
        tab.disabled = !person;
        tab.title = person ? `Upravit postavu ${person.name}` : 'Nejdřív na scéně vyberte nebo přidejte postavu';
      },
      onAdd: () => showSection('generator'),
    });
    status.textContent = '';
  } catch (error) {
    console.error(error);
    status.textContent = '3D scénu se nepodařilo otevřít.';
  }
}

const reply = $('#reply');
function sendCommand(text) {
  const { orders, unknown } = parseCommand(text);
  let told = false;
  const missing = new Set();
  for (const { who, tasks } of orders) {
    // Oslovení „muž“ nebo „žena“ platí, jen když je postava toho pohlaví ve scéně.
    if (!brain || (who !== 'all' && who !== brainFor)) { missing.add(NAMES[who] ?? NAMES[sex]); continue; }
    brain.command(tasks);
    told = true;
  }
  if (told && manual) showTab(topic);
  const parts = [];
  if (told) parts.push('Rozumím.');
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
openStage();
// Debug mód (?debug): kritika postavy se uloží i s popisem, konfigurací a snímkem do feedback/ (jen při npm run dev).
if (new URLSearchParams(location.search).has('debug')) {
  const box = $('#critiqueBox');
  const critique = $('#critique');
  const send = $('#sendCritique');
  const said = $('#critiqueStatus');
  const say = (text) => { said.textContent = text; said.hidden = !text; };
  box.hidden = false;
  send.addEventListener('click', async () => {
    if (!critique.value.trim()) return say('Napište nejdřív, co na postavě nesedí.');
    toon.render(scene, camera); // snímek musí vzniknout hned po vykreslení, jinak je plátno prázdné
    const entry = {
      critique: critique.value.trim(),
      description: description.value,
      generated: compose(),
      notes: descriptionReply.hidden ? '' : descriptionReply.textContent,
      sex,
      config: JSON.parse(saveConfig(sex, character())),
      shot: canvas.toDataURL('image/png'),
    };
    send.disabled = true;
    try {
      const res = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
      const { id } = await res.json();
      critique.value = '';
      say(`Uloženo (${id}).`);
    } catch (e) {
      say(`Neuloženo: ${e.message} Kritiky se ukládají jen při npm run dev.`);
    } finally {
      send.disabled = false;
    }
  });
}

const timer = new THREE.Timer();
timer.connect(document); // po návratu na kartu prohlížeče čas neposkočí
renderer.setAnimationLoop((now) => {
  timer.update(now);
  if (generator.hidden) return;
  if (!manual && body && brain?.rig) {
    brain.update(timer.getDelta());
    moveFollow(brain.body.x, brain.body.z);
  }
  // I při ručním pózování musí vlasy reagovat na novou polohu kostí.
  const expression = $('#expression').value;
  body?.update(timer.getDelta(), { mind: brain, still: manual, face: expression === 'mood' ? brain?.face ?? 0 : Number(expression) });
  controls.update();
  aimZoom();
  posing.update();
  toon.render(scene, camera);
});
