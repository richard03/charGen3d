// Sukně, tunika, kabát, košile, prošívanice a kroužková košile při skutečné chůzi, běhu a dřepu, jak je řídí mozek postavy: nohy neprojdou kreslenou sítí, látka netrhá, nehýbe se rychleji
// než nohy a po zastavení se uklidní do klidového tvaru.
// node tests/drape.mjs [male|female] [skirt|tunic|coat|shirt|gambeson|mail|layers|over|war] omezí kontrolu na jednu kostru a jednu skupinu.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { prepareCorrectives } from '../packages/character/src/body/correct.js';
import { Flesh } from '../packages/character/src/body/flesh.js';
import { Brain } from '../packages/character/src/behavior/brain.js';
import { Wardrobe } from '../packages/clothes/src/linen.js';
import { piece } from '../packages/clothes/src/outfit.js';
import { crossings } from './lib/cloth_intersections.mjs';
const [,, only, group, seed = 1] = process.argv;
// Mozek postavy používá náhodu. Se stejným semínkem (čtvrtý údaj) vyjde pohyb pokaždé stejně.
let state = 0;
Math.random = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const skirt = (width) => piece('skirt', undefined, { width }), tunic = (length) => piece('tunic', undefined, { length });
const coat = (length, closure = 'closed') => piece('coat', undefined, { length, closure, collar: 'stand' });
const shirt = piece('shirt', undefined, { length: 'above' }), gambeson = (length) => piece('gambeson', undefined, { length }), mail = (length) => piece('mail', undefined, { length });
// Každá sestava má jako první kus, který se měří. most = kolik hran se smí průměrně protnout se šosy přes něj nebo pod ním.
const cases = {
  skirt: ['narrow', 'normal', 'wide'].map((width) => ({ name: `${width} sukně`, outfit: [skirt(width)] })),
  tunic: ['thigh', 'knee', 'ankle'].map((length) => ({ name: `tunika ${length}`, outfit: [tunic(length)] })),
  coat: ['knee', 'calf'].flatMap((length) => ['closed', 'open'].map((closure) => ({ name: `kabát ${length} ${closure}`, outfit: [coat(length, closure)] }))),
  shirt: [{ name: 'košile nad kolena', outfit: [shirt] }, { name: 'košile s opaskem', outfit: [shirt, piece('belt')] }],
  gambeson: [...['hip', 'thigh', 'knee'].map((length) => ({ name: `prošívanice ${length}`, outfit: [gambeson(length)] })),
    { name: 'prošívanice s kalhotami a botami', outfit: [gambeson('knee'), piece('trousers'), piece('shoes')] }],
  mail: ['hip', 'thigh', 'knee'].map((length) => ({ name: `kroužková košile ${length}`, outfit: [mail(length)] })),
  war: [
    { name: 'kroužková košile přes delší prošívanici', outfit: [mail('hip'), gambeson('knee'), piece('trousers')], other: 'gambeson:tube', most: 100 },
    { name: 'prošívanice přes košili', outfit: [gambeson('thigh'), shirt], other: 'shirt:tube', most: 100 },
    { name: 'prošívanice pod plátovou zbrojí', outfit: [gambeson('knee'), piece('trousers'), piece('armor'), piece('belt')], other: 'trousers', most: 200 },
  ],
  over: [
    { name: 'kabát přes tuniku', outfit: [coat('knee'), tunic('calf')], other: 'tunic:tube', most: 120 },
    { name: 'rozepnutý kabát přes tuniku', outfit: [coat('calf', 'open'), tunic('knee')], other: 'tunic:tube', most: 100 },
    { name: 'kabát přes sukni', outfit: [coat('knee'), skirt('wide')], other: 'skirt:tube', most: 100 },
    { name: 'rozepnutý kabát přes sukni', outfit: [coat('calf', 'open'), skirt('normal')], other: 'skirt:tube', most: 100 },
    { name: 'kabát přes košili', outfit: [coat('knee'), piece('shirt', undefined, { length: 'above' })], other: 'shirt:tube' },
    { name: 'kabát s opaskem a kalhotami', outfit: [coat('calf'), piece('trousers'), piece('belt')], other: 'trousers' },
  ],
  layers: [
    { name: 'tunika přes sukni', outfit: [tunic('knee'), skirt('normal')], other: 'skirt:tube' },
    { name: 'tunika pod kabátem', outfit: [tunic('knee'), coat('calf', 'open')], other: 'coat:tube', most: 100 },
    { name: 'tunika pod prošívanicí', outfit: [tunic('knee'), piece('gambeson', undefined, { length: 'thigh' })], other: 'gambeson:tube', most: 100, touch: 6 },
    { name: 'tunika s opaskem a kalhotami', outfit: [tunic('thigh'), piece('trousers'), piece('belt')], other: 'trousers', most: 200 }, // živůtek v pase se překrývá, prostoupení šosů hlídá počet hran níž
    { name: 'tunika přes košili', outfit: [tunic('thigh'), piece('shirt', undefined, { length: 'above' })], other: 'shirt:tube' },
  ],
};
// Části pro souběžné spuštění, viz tests/run_all.mjs.
if (only === '--parts') {
  console.log(JSON.stringify(['male', 'female'].flatMap((sex) => Object.keys(cases).map((key) => [sex, key]))));
  process.exit();
}
assert.ok((!only || ['male', 'female'].includes(only)) && (!group || group in cases), 'Neznámá kostra nebo skupina');
for (const sex of ['male', 'female']) for (const { name, outfit, other, most = 60, touch = 4, gaits = ['walkTo', 'runTo', 'squat'] } of Object.entries(cases).flatMap(([key, list]) => (!group || key === group ? list : []))) for (const gait of gaits) {
  if (only && sex !== only) continue;
  state = +seed;
  const bytes = fs.readFileSync(new URL(`../packages/character/src/body/models/body_${sex}_lod0.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000);
  const rig = new Rig(scene, skin), correct = prepareCorrectives(skin), shape = new BodyShape(rig, meshes, sex);
  const body = { sex, shape, skins: [skin] };
  body.flesh = new Flesh(body);
  shape.apply({}); correct(shape.params); body.shapeUsed = {};
  const wardrobe = new Wardrobe(body);
  wardrobe.update(outfit);
  const mesh = wardrobe.parts.get(outfit[0].item + ':tube'), drape = mesh.cloth, label = `${name} ${sex} ${gait}`;
  // Kreslí se zředěná síť podle výchozího limitu 4 000 trojúhelníků, měří se tedy ona.
  mesh.geometry.setIndex(drape.thin(mesh.cutIndex ?? mesh.fullIndex, 4000));
  assert.ok(mesh.geometry.index.count / 3 <= 4000);
  const { skinIndex, skinWeight } = skin.geometry.attributes;
  const boneOf = (i) => { let b = 0; for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, b)) b = j; return skin.skeleton.bones[skinIndex.getComponent(i, b)].name; };
  // Ruce se sukně dotýkat smějí.
  const touching = () => { let legs = 0, feet = 0; crossings(skin, mesh, (i) => { const b = boneOf(i); if (/thigh|calf|pelvis|spine/.test(b)) legs++; if (/foot|ball/.test(b)) feet++; }); return { legs, feet }; };
  // Osa nohy smí látkou projít nejvýš v jednom snímku, chodidlo ji u lemu zachytí o něco častěji.
  const cores = drape.surface.cores, through = (foot) => { drape.surface.cores = cores.filter((c) => c[2] === foot); const hit = drape.pierced(); drape.surface.cores = cores; return hit; };
  const brain = new Brain({ behavior: {} });
  brain.setRig(rig);
  const tick = () => { brain.update(1 / 60); scene.updateMatrixWorld(true); wardrobe.animate(1 / 60); };
  // Lem a chodidla vůči postavě.
  const local = () => { const { x, z } = brain.body, hem = [], feet = [], a = drape.surface.at;
    for (let i = 3 * drape.M * (drape.N - 1); i < drape.p.length; i += 3) hem.push([drape.p[i] - x, drape.p[i + 1], drape.p[i + 2] - z]);
    for (const chain of drape.surface.chains) { const o = 3 * chain[6]; feet.push([a[o] - x, a[o + 1], a[o + 2] - z]); }
    return { hem, feet }; };
  const speed = (now, last) => now.reduce((sum, p, i) => sum + Math.hypot(...p.map((v, c) => v - last[i][c])) * 60, 0) / now.length;
  for (let i = 0; i < 60; i++) tick();
  const squat = gait === 'squat', points = drape.drawn().points;
  if (squat) brain.command([{ type: 'gesture', name: gait, count: 1 }]); else brain[gait](0, gait === 'runTo' ? 6 : 3);
  // Trhnutí: o kolik se bod kreslené sítě mezi snímky odchýlí od plynulého pohybu (m).
  const drop = (from) => { let sum = 0; const o = 3 * drape.M * (drape.N - 1); for (let j = 0; j < drape.M; j++) sum += from[3*j+1] - from[o+3*j+1]; return sum / drape.M; }, long = drop(drape.rest);
  let ridden = 0; // o jakou část délky je lem nejvýš vyhrnutý
  let before = null, previous = null, jerk = 0, jumps = 0;
  let hem = 0, feet = 0, frames = 0, edges = 0, toes = 0, checks = 0, worst = 0, pierced = 0, caught = 0, layer = 0, last = local();
  for (let f = 0; (brain.busy || brain.move) && f < 600; f++) {
    tick();
    if (before) for (const i of points) {
      const d = Math.hypot(...[0, 1, 2].map((c) => drape.p[3*i+c] - 2 * previous[3*i+c] + before[3*i+c]));
      jerk += d / points.length; if (d > 0.015) jumps += 1 / points.length;
    }
    before = previous; previous = drape.p.slice();
    ridden = Math.max(ridden, 1 - drop(drape.p) / long);
    const now = local();
    hem += speed(now.hem, last.hem); feet += speed(now.feet, last.feet); frames++; last = now;
    if (f % 7 === 0) { const n = touching(); checks++; edges += n.legs; toes += n.feet; worst = Math.max(worst, n.legs); if (through(false)) pierced++; if (through(true)) caught++;
      if (other) { const m = wardrobe.parts.get(other); layer += crossings(m, mesh) + crossings(mesh, m); } }
  }
  // Po dřepu postava ještě srovná nohy.
  for (let i = 0; i < (squat ? 420 : 180); i++) tick();
  const rest = local().hem;
  tick();
  const settled = speed(local().hem, rest);
  console.log(`${label}: lem ${(hem / frames).toFixed(2)} m/s, chodidla ${(feet / frames).toFixed(2)} m/s | průniků průměrně ${(edges / checks).toFixed(1)}, nejvíc ${worst} hran, skrz ${pierced}/${checks} | chodidla ${(toes / checks).toFixed(1)} hran, skrz ${caught}/${checks} | po zastavení ${settled.toFixed(3)} m/s | trhnutí ${(1000 * jerk / frames).toFixed(1)} mm, velká ${(100 * jumps / frames).toFixed(1)} %, vyhrnutí ${(100 * ridden).toFixed(0)} %${other ? ` | druhá vrstva ${(layer / checks).toFixed(0)} hran` : ''}`);
  // Ve dřepu chodidla stojí a látka se hýbe s boky.
  assert.ok(squat || hem < feet, `${label}: látka se hýbe rychleji než nohy`);
  assert.ok(squat || ridden < 0.38, `${label}: látka se vyhrnula nahoru`);
  assert.ok(edges / checks < touch, `${label}: noha prochází látkou`);
  assert.ok(pierced <= 1, `${label}: noha je mimo látku v ${pierced} z ${checks} snímků`);
  assert.ok(caught <= 4 && toes / checks < 8, `${label}: chodidlo prochází látkou (${caught} z ${checks})`);
  assert.ok(settled < 0.12, `${label}: látka se po zastavení neuklidnila`);
  assert.ok(!squat || (jerk / frames < 0.003 && jumps / frames < 0.05), `${label}: látka se třepe`);
  assert.ok(!other || layer / checks < (squat ? Math.max(most, 200) : most), `${label}: vrstvy se prostupují`);
  assert.ok(drape.p.every(Number.isFinite));
}
