import { separate } from '../packages/character/src/hair/separate.js';
import { crownFill, sleekness } from '../packages/character/src/hair/strands.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BufferAttribute, Matrix4, MeshStandardMaterial, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { Hair } from '../packages/character/src/hair/hair.js';
import { hairCover } from '../packages/clothes/src/gear.js';
import { LIPS, beardDistance, thinLine } from '../packages/character/src/hair/areas.js';
import { PAINTED } from '../packages/character/src/hair/painted.js';
import { readDescription } from '../packages/character/src/text/describe.js';
import { GROOM_ROWS } from '../packages/character/src/text/numbers.js';
import { BodyField } from '../packages/character/src/hair/collide.js';

const attribute = (values) => new BufferAttribute(new Float32Array(values), 3);
const identity = new Matrix4();
const bone = { matrixWorld: new Matrix4() };
const mesh = { matrixWorld: identity, bindMatrix: identity, bindMatrixInverse: identity };
// Velký trojúhelník přes několik buněk, normály směrem k +Z.
const field = new BodyField({
  position: attribute([0, 0, 0, 0.3, 0, 0, 0, 0.3, 0]),
  normal: attribute([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  bones: new Uint16Array(12),
  weights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  index: new BufferAttribute(new Uint16Array([0, 1, 2]), 1),
}, { bones: [bone], boneInverses: [identity] });

for (const x of [0, -0.75, 0.4]) {
  bone.matrixWorld.makeTranslation(x, 0, 0);
  field.pose(mesh);
  // Konce leží mimo trojúhelník, jeho vnitřkem ale prochází článek.
  const start = new Vector3(x - 0.03, 0.055, 0);
  const end = new Vector3(x + 0.055, -0.03, 0);
  assert.equal(field.pushOut(start, 0.003), false);
  assert.equal(field.pushOut(end, 0.003), false);
  assert.ok(field.pushSegment(start, end, 0.003, new Vector3()));
  assert.ok(Math.abs(end.z * 0.5 - 0.003) < 1e-6);
  const p = new Vector3(x + 0.005, 0.005, -0.012);
  assert.equal(field.pushOut(p, 0.015), true);
  assert.ok(Math.abs(p.z - 0.008) < 1e-6);
  assert.equal(field.pushOut(p, 0.015), true);
  assert.ok(Math.abs(p.z - 0.015) < 1e-6);
  assert.equal(field.pushOut(p, 0.015), false);
  assert.equal(field.pushOut(new Vector3(x - 0.022, 0.01, 0), 0.01), false);
  assert.equal(field.pushOut(new Vector3(x + 0.1, 0.1, -0.039), 0.01), false);
  if (x) assert.equal(field.pushOut(new Vector3(0.01, 0.01, 0), 0.01), false);
}

const strand = () => {
  const pos = [new Vector3(0, 1, 1), new Vector3(0, 0.98, 1)];
  return { pos, prev: pos.map((v) => v.clone()), kind: { pins: 1 }, gaps: [0, 0.01], lengths: [0, 0.02], contact: [0, 0] };
};
const a = strand();
const b = strand();
separate([a, b], field);
assert.ok(a.pos[1].distanceTo(b.pos[1]) > 0.005);
assert.ok(a.pos[1].equals(a.prev[1]));
assert.ok(a.pos[0].equals(b.pos[0]));
// Volné vlasy mají objem i za temenem, aby hlava za ofinou nebyla seříznutá. Ofina a boky nic navíc nedostanou.
assert.ok(crownFill([0, 0.1, -0.05]) > 0.9 && crownFill([0, 0.07, -0.08]) > 0.6);
assert.ok(crownFill([0, 0.09, 0.07]) < 0.01 && crownFill([0.08, 0.02, 0]) < 0.01);
// Rovné vlasy leží hladce a mají rovnou hranu, vlnité, rozcuchané a krátké ne.
assert.ok(sleekness({ curl: 0, messy: 0.2 }, true) > 0.9);
for (const [hair, loose] of [[{ curl: 0.35, messy: 0.2 }, true], [{ curl: 0, messy: 0.9 }, true], [{ curl: 0, messy: 0.2 }, false]]) assert.equal(sleekness(hair, loose), 0);

// Účes a vousy na skutečné hlavě. Kresbu pramenů nahradí plné plátno, objem vousů se tak postaví celý.
const pen = new Proxy({}, { set: () => true, get: (_, key) => (/ImageData$/.test(key)
  ? (...args) => { const [width, height] = args.slice(-2); return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) }; } : () => pen) });
globalThis.document = /** @type {any} */ ({ createElement: () => ({ getContext: () => pen }) });
async function hairOf(sex, text, params = {}, covered = false) {
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(fs.readFileSync(new URL(`../packages/character/src/body/models/body_${sex}_lod0.glb`, import.meta.url))).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000), rig = new Rig(scene, skin), shape = new BodyShape(rig, meshes, sex);
  shape.apply(params);
  const hair = new Hair({ sex, skins: [skin], rig, shape }, new MeshStandardMaterial(), null);
  hair.build(readDescription(text, sex).character.groom, shape.params, covered ? hairCover(shape, 'hat') : null);
  return Object.assign(hair, { shapeOf: shape });
}
// Prameny od pěšinky padají na svou stranu. Přes střed krku žádný neprojde.
for (const text of ['Žena. Dlouhé vlnité vlasy s pěšinkou uprostřed.', 'Žena. Dlouhé rozcuchané vlasy.']) {
  const { full: { parts, position }, mesh: { geometry: { attributes: { shell } } }, surface: { center } } = await hairOf('female', text);
  let seen = 0;
  for (const { from, rows, cols, base } of parts) {
    if (cols !== 2 || base || shell.getX(from) < 0.5 || shell.getX(from) > 3.5) continue;
    const end = (from + rows * 2 - 1) * 3;
    if (position[end + 1] > center.y - 0.2) continue;
    seen++;
    let side = 0; // strana, na které pramen míjí tvář a krk
    for (let r = 0; r < rows; r++) {
      const i = (from + r * 2) * 3;
      if (position[i + 1] > center.y - 0.03 || position[i + 2] < center.z || Math.abs(position[i] - center.x) < 0.02) continue;
      const now = Math.sign(position[i] - center.x);
      assert.ok(!side || now === side, `${text} Pramen přešel krkem na druhou stranu.`);
      side = now;
    }
  }
  assert.ok(seen > 50, `${text} Jen ${seen} dlouhých pramenů.`);
}
// Pod pokrývkou hlavy není uzel nad její obrubou: žádný vlas nad ní netrčí dozadu.
for (const text of ['Žena. Napůl stažené vlasy.', 'Žena. Vysoký culík.', 'Žena. Drdol.']) {
  const hair = await hairOf('female', text, {}, true), { surface, mesh } = hair, { position } = mesh.geometry.attributes, { press } = hairCover(hair.shapeOf, 'hat'), v = new Vector3();
  let out = 0;
  for (let i = 0; i < position.count; i++) if (position.getY(i) > surface.center.y + 0.07 * surface.scale) { v.fromBufferAttribute(position, i); press(v); out = Math.max(out, v.distanceTo(new Vector3().fromBufferAttribute(position, i)), Math.abs(position.getZ(i) - surface.center.z) - 0.13 * surface.scale); }
  assert.ok(out < 0.02, `${text} Vlasy trčí z přilby o ${(1000 * out).toFixed(0)} mm.`);
}
// Vousy vyrůstají z brady: horní okraj objemu leží na kůži, i když brada ustupuje.
for (const params of [{}, { profile: 0.48, chinForward: 0.44, lowerLip: -0.26 }]) {
  const hair = await hairOf('male', 'Muž. Kozí bradka.', params);
  const { surface, mesh: { geometry: { attributes: { position, shell } } } } = hair, d = new Vector3();
  let rim = 0;
  for (let i = 0; i < position.count; i++) {
    if (shell.getX(i) !== PAINTED) continue;
    d.fromBufferAttribute(position, i).sub(surface.center);
    const [x, u, z] = surface.sample(surface.rest, 3, d, [0, 0, 0]);
    if (u < -0.108 || beardDistance({ soul: 0.25 }, ['goatee'], x, u, z) > 0.001) continue;
    const gap = d.length() - surface.sample(surface.radius, 1, d, [0])[0];
    rim++;
    assert.ok(gap < 0.0015 * surface.scale, `okraj vousů odstává ${(1000 * gap).toFixed(1)} mm`);
  }
  assert.ok(rim > 5, `okraj vousů má jen ${rim} bodů`);
}
// Mapa hlavy najde správné místo i na upravené hlavě. Jinak by vousy na protáhlé bradě vyrůstaly o centimetr níž a brada by z nich trčela.
{
  const { surface } = await hairOf('male', 'Muž. Plnovous.', { faceLength: 0.66, profile: 0.79, mouthDepth: 0.45, chinLength: 0.31, headWidth: 0.58 }), d = new Vector3();
  let worst = 0;
  for (let o = 0; o < surface.radius.length; o++) {
    const [x, u, z] = surface.rest.slice(o * 3, o * 3 + 3);
    if (Math.abs(x) > 0.02 || u < -0.11 || u > -0.088 || z < 0.1) continue;
    const found = surface.sample(surface.rest, 3, d.fromArray(surface.point, o * 3).sub(surface.center), [0, 0, 0]);
    worst = Math.max(worst, Math.abs(found[1] - u));
  }
  assert.ok(worst > 0 && worst < 0.004, `místo na bradě se najde o ${(1000 * worst).toFixed(1)} mm vedle`);
}
// Tenký knírek sleduje horní ret: ke koutkům klesá a drží od něj stejný odstup, i na upraveném obličeji.
for (const params of [{}, { profile: 0.45, mouthWidth: -0.43, upperLip: -0.3, noseSize: -0.84, headWidth: 0.54 }]) {
  const { surface, full: { parts, position } } = await hairOf('male', 'Muž. Tenký knírek.', params), d = new Vector3(), gaps = [], at = { in: [], out: [] };
  for (const { from, rows, cols, base } of parts) {
    if (cols !== 2 || base) continue;
    for (let i = from; i < from + rows * 2; i++) {
      const [x, u, z] = surface.sample(surface.rest, 3, d.fromArray(position, 3 * i).sub(surface.center), [0, 0, 0]), ax = Math.abs(x);
      if (z < 0.1 || u > -0.05 || u < -0.075) continue;
      gaps.push(Math.abs(u - thinLine(LIPS.male, ax)));
      if (ax > 0.005 && ax < 0.01) at.in.push(u); else if (ax > 0.014) at.out.push(u);
    }
  }
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  assert.ok(gaps.length > 100 && mean(gaps) < 0.002, `knírek je od rtu v průměru o ${(1000 * mean(gaps)).toFixed(1)} mm vedle`);
  assert.ok(mean(at.out) < mean(at.in) - 0.0012, `knírek ke koutkům neklesá: ${mean(at.in)} → ${mean(at.out)}, ${at.in.length} a ${at.out.length} bodů`);
}
// Hladká ofina je zastřižená vodorovně, i po stranách.
{
  const { full: { parts, position }, mesh: { geometry: { attributes: { shell } } }, surface } = await hairOf('female', 'Žena. Dlouhé rovné vlasy s ofinou.'), ends = [];
  for (const { from, rows, cols, base } of parts) {
    if (cols !== 2 || base || shell.getX(from) < 0.5 || shell.getX(from) > 3.5) continue;
    const i = (from + rows * 2 - 1) * 3, u = (position[i + 1] - surface.eye.y) / surface.scale;
    if (u > 0 && u < 0.07 && position[i + 2] > surface.center.z + 0.06 && Math.abs(position[i]) < 0.05) ends.push(u);
  }
  ends.sort((a, b) => a - b);
  const [low, high] = [0.05, 0.95].map((k) => ends[Math.floor(ends.length * k)]);
  assert.ok(ends.length > 20 && high - low < 0.006, `konce ofiny (${ends.length}) jsou od ${(1000 * low).toFixed(0)} do ${(1000 * high).toFixed(0)} mm nad očima`);
}
console.log('Vlasy a vousy v pořádku');

// Posuvníky, které na účesu nemají co měnit, panel vypne.
const working = (text) => {
  const { groom } = readDescription(`Žena. ${text}`, 'female').character;
  return GROOM_ROWS.hair.filter(([, , , , works]) => works(groom)).map(([label]) => label);
};
assert.deepEqual(working('Holá hlava.'), ['Délka']);
assert.deepEqual(working('Copánky u hlavy.'), ['Délka']);
assert.ok(working('Dlouhé rozpuštěné vlasy.').length === GROOM_ROWS.hair.length);
assert.ok(!working('Ježek.').includes('Objem'));
assert.ok(!working('Drdol.').includes('Za ušima'));
