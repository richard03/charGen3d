// Časový rozpočet simulace vlasů a látky: kdo se kdy počítá, a že tvar mezi řidšími výpočty plynule navazuje.
// node tools/test_pace.mjs [sukně|kabát|plášť|vlasy] omezí kontrolu pohybu na jednu část.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { prepareCorrectives } from '../packages/character/src/body/correct.js';
import { Flesh } from '../packages/character/src/body/flesh.js';
import { Brain } from '../packages/character/src/behavior/brain.js';
import { Body } from '../packages/character/src/body/body.js';
import { Loose } from '../packages/character/src/body/loose.js';
import { Hair } from '../packages/character/src/hair/hair.js';
import { readDescription } from '../packages/character/src/text/describe.js';
import { Wardrobe } from '../packages/clothes/src/linen.js';
import { piece } from '../packages/clothes/src/outfit.js';
import { crossings } from './cloth_intersections.mjs';
import { pace } from '../packages/scene/src/pace.js';

// --- plán ---
const part = (rate, growth = 0) => Object.assign(new Loose({ meshes: () => [], compute() {}, growth }), { rate, age: 0 });
// Projede plán a vrátí nejdelší snímek (ms), průměr a nejdelší čekání každé části (snímky).
function drive(parts, frames = 300, dt = 1 / 60) {
  const waits = parts.map(() => 0);
  let worst = 0, sum = 0;
  for (let f = 0; f < frames; f++) {
    pace(parts, dt);
    let spent = 0;
    parts.forEach(({ part: p }, i) => {
      p.age++;
      if (f > 30) waits[i] = Math.max(waits[i], p.age);
      if (p.due) { spent += p.cost(p.age * dt * 60); p.age = 0; }
    });
    if (f > 30) { worst = Math.max(worst, spent); sum += spent / (frames - 31); }
  }
  return { waits, worst, mean: sum };
}
{
  const few = drive([{ part: part(3), weight: 0.1 }, { part: part(4), weight: 0.01 }]);
  assert.deepEqual(few.waits, [1, 1], 'Co se vejde do rozpočtu, počítá se v každém snímku');
  const crowd = drive([0.2, 0.15, 0.1, 0.07, 0.05, 0.05].map((weight) => ({ part: part(5), weight })));
  assert.ok(crowd.waits[0] <= 3 && crowd.waits[0] < crowd.waits[5], `Blízká postava má přednost (${crowd.waits})`);
  assert.ok(crowd.waits.every((w) => w <= 8), `Nikdo nečeká příliš dlouho (${crowd.waits})`);
  assert.ok(crowd.mean < 9 && crowd.worst <= 11, `Práce se rozloží do snímků (${crowd.mean.toFixed(1)}, nejvíc ${crowd.worst.toFixed(1)} ms)`);
  const flood = drive(Array.from({ length: 30 }, () => ({ part: part(6, 0.4), weight: 0.07 })));
  assert.ok(flood.waits.every((w) => w <= 13) && flood.worst < 1.6 * flood.mean, `Přetížená scéna se rozloží rovnoměrně (${Math.max(...flood.waits)}, ${flood.mean.toFixed(0)}, ${flood.worst.toFixed(0)} ms)`);
  const fresh = Object.assign(part(0), { age: Infinity });
  pace([{ part: fresh, weight: 0.01 }, { part: part(50), weight: 1 }], 1 / 60);
  assert.equal(fresh.due, 1, 'Nová část se spočítá hned');
}

// Postava volnou část spočítá, jen když je na řadě.
{
  let runs = 0;
  const loose = () => new Loose({ meshes: () => [{ geometry: new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)).setAttribute('normal', new THREE.BufferAttribute(new Float32Array(3), 3)) }], compute() { runs++; } });
  const source = (method) => ({ loose: loose(), [method](dt, all = true) { if (all) runs++; } });
  const body = { life: { update() {} }, rig: { upright: (run) => run() }, flesh: { update() {} }, hair: source('update'), attachments: [source('animate')] };
  const tick = (due) => { runs = 0; for (const { loose: l } of [body.hair, ...body.attachments]) l.due = due; Body.prototype.update.call(body, 1 / 60); return runs; };
  assert.deepEqual([tick(1), tick(0), tick(3)], [2, 0, 2], 'Volné části se počítají jen podle plánu, a jen jednou');
}

// --- pohyb ---
const pen = new Proxy({}, { set: () => true, get: (_, key) => (/ImageData$/.test(key)
  ? (...a) => { const [width, height] = a.slice(-2); return { width, height, data: new Uint8ClampedArray(width * height * 4) }; } : () => pen) });
globalThis.document = { createElement: () => ({ getContext: () => pen }) };
let state = 1;
Math.random = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const bytes = fs.readFileSync(new URL('../packages/character/src/body/models/body_female_lod0.glb', import.meta.url));
const cases = {
  sukně: [piece('skirt')], 'kabát přes tuniku': [piece('coat', undefined, { length: 'calf', closure: 'open', collar: 'stand' }), piece('tunic', undefined, { length: 'knee' })],
  plášť: [piece('cape')], vlasy: null,
};
const only = process.argv[2];
for (const [name, outfit] of Object.entries(cases)) for (const gait of ['walkTo', 'runTo']) {
  if (only && !name.includes(only)) continue;
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000), rig = new Rig(scene, skin), correct = prepareCorrectives(skin), shape = new BodyShape(rig, meshes, 'female');
  const body = { sex: 'female', shape, skins: [skin], rig };
  body.flesh = new Flesh(body);
  shape.apply({}); correct(shape.params); body.shapeUsed = {};
  let source;
  if (outfit) { source = new Wardrobe(body); source.update(outfit); } else {
    source = new Hair(body, new THREE.MeshStandardMaterial(), null);
    source.build(readDescription('Žena. Dlouhé vlasy.', 'female').character.groom, shape.params);
  }
  const { loose } = source, results = {}, p = new THREE.Vector3();
  // Kreslená poloha ve scéně vůči postavě, každý sedmý vrchol.
  const drawn = ({ x, z }) => loose.meshes().flatMap((mesh) => {
    const out = [];
    for (let i = 0; i < mesh.geometry.attributes.position.count; i += 7) { mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld); out.push(p.x - x, p.y, p.z - z); }
    return out;
  });
  for (const frames of [1, 2, 6]) {
    state = 1;
    const brain = new Brain({ behavior: {} }), path = [];
    brain.setRig(rig);
    loose.age = Infinity;
    let jerk = 0, off = 0, legs = 0, checks = 0;
    const tick = () => {
      brain.update(1 / 60); scene.updateMatrixWorld(true); skin.skeleton.update();
      loose.due = loose.age + 1 >= frames ? frames : 0;
      loose.update(1 / 60);
    };
    for (let i = 0; i < 40; i++) tick();
    brain[gait](0, gait === 'runTo' ? 8 : 4);
    for (let f = 0; (brain.busy || brain.move) && f < 180; f++) {
      tick();
      path.push(drawn(brain.body));
      const [before, last, now] = path.slice(-3);
      assert.ok(path.at(-1).every(Number.isFinite), `${name}: neplatné souřadnice`);
      if (now) for (let i = 0; i < now.length; i++) jerk += 1700 * Math.abs(now[i] - 2 * last[i] + before[i]) / now.length;
      const same = results[1]?.path[f];
      if (same) for (let i = 0; i < same.length; i++) off += 1700 * Math.abs(path[f][i] - same[i]) / same.length;
      if (outfit && f % 7 === 0) { checks++; legs += crossings(skin, loose.meshes()[0]); }
    }
    const n = path.length, result = results[frames] = { path, jerk: jerk / n, off: off / n, legs: legs / (checks || 1) };
    const label = `${name} ${gait}, výpočet každý ${frames}. snímek`;
    console.log(`${label}: trhnutí ${result.jerk.toFixed(2)} mm, odchylka ${result.off.toFixed(1)} mm, průniků s kůží ${result.legs.toFixed(0)} hran`);
    const full = results[1];
    assert.ok(result.jerk < full.jerk + 3.5, `${label}: pohyb trhá`);
    assert.ok(result.off < (outfit ? 95 : 15), `${label}: tvar se rozešel s postavou`);
    assert.ok(result.legs < full.legs + (frames > 2 ? 350 : 80), `${label}: tělo prochází látkou`);
  }
}
console.log('Rozpočet simulace v pořádku');
