// Volné vlasy, culíky a copy při skutečné chůzi a běhu: konečky se líně houpou, netřepou se a pohyb nezávisí na snímkové frekvenci.
// node tools/test_hair_motion.mjs [účes] omezí kontrolu na účesy, jejichž popis text obsahuje.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { Brain } from '../packages/character/src/behavior/brain.js';
import { Hair } from '../packages/character/src/hair/hair.js';
import { readDescription } from '../packages/character/src/text/describe.js';

// Textury pohyb neovlivní, v Node je nahradí prázdné plátno.
const pen = new Proxy({}, { set: () => true, get: (_, key) => (/ImageData$/.test(key)
  ? (...a) => { const [width, height] = a.slice(-2); return { width, height, data: new Uint8ClampedArray(width * height * 4) }; } : () => pen) });
globalThis.document = { createElement: () => ({ getContext: () => pen }) };
let state = 1;
Math.random = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// Displej s 60 Hz a rychlý displej, na kterém snímky chodí nepravidelně.
const CLOCKS = { '60 Hz': () => 1 / 60, '120 Hz nepravidelně': (f) => (f % 7 === 3 ? 1 / 60 : 1 / 120) * (0.8 + 0.4 * Math.random()) };
const TEXTS = ['Dlouhé vlasy.', 'Dlouhé vlasy. Cop.', 'Dlouhé vlasy. Culík.', 'Dva copy.', 'Dlouhé dredy.'].filter((t) => t.includes(process.argv[2] ?? ''));
const bytes = fs.readFileSync(new URL('../packages/character/src/body/models/body_female_lod0.glb', import.meta.url));

for (const text of TEXTS) for (const gait of ['walkTo', 'runTo']) for (const [clock, step] of Object.entries(CLOCKS)) {
  state = 1;
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000), rig = new Rig(scene, skin), shape = new BodyShape(rig, meshes, 'female');
  shape.apply({});
  const hair = new Hair({ sex: 'female', skins: [skin], rig, shape }, new THREE.MeshStandardMaterial(), null);
  hair.build(readDescription(`Žena. ${text}`, 'female').character.groom, shape.params);
  assert.ok(hair.chains.length, `${text}: vlasy nemají řetízky`);
  const brain = new Brain({ behavior: {} });
  brain.setRig(rig);
  let frame = 0;
  const tick = () => { const dt = step(frame++); brain.update(dt); scene.updateMatrixWorld(true); hair.update(dt); return dt; };
  const bone = skin.skeleton.bones[hair.headBone], head = new THREE.Vector3();
  const tips = () => { head.setFromMatrixPosition(bone.matrixWorld); return hair.chains.map((c) => c.pos.at(-1).clone().sub(head)); };
  for (let i = 0; i < 90; i++) tick();
  brain[gait](0, gait === 'runTo' ? 9 : 4);
  let speed = 0, shake = 0, time = 0, n = 0, bent = 0, last = tips(), before = null;
  while ((brain.busy || brain.move) && time < 4) {
    const dt = tick(), now = tips(), v = now.map((p, i) => p.clone().sub(last[i]).divideScalar(dt));
    time += dt;
    if (time > 0.7) {
      n += v.length;
      v.forEach((u, i) => { speed += u.length(); shake += u.distanceTo(before[i]) / dt; });
      for (const { pos, kind, lengths } of hair.chains) if (kind.tail) for (let i = 2; i < pos.length; i++) {
        bent = Math.max(bent, pos[i].clone().sub(pos[i - 1]).angleTo(pos[i - 1].clone().sub(pos[i - 2])));
        assert.ok(pos[i].distanceTo(pos[i - 1]) < lengths[i] * 1.05, `${text} ${gait}: cop se natahuje`);
      }
    }
    last = now; before = v;
  }
  const label = `${text} ${gait} ${clock}`;
  console.log(`${label}: konečky vůči hlavě ${(speed / n).toFixed(2)} m/s, zrychlení ${(shake / n).toFixed(1)} m/s², největší ohyb ${(bent * 180 / Math.PI).toFixed(0)}°`);
  assert.ok(speed / n < 0.8, `${label}: vlasy se hýbou příliš rychle`);
  assert.ok(speed / n > 0.1, `${label}: vlasy jsou ztuhlé`);
  assert.ok(shake / n < 50, `${label}: vlasy se třepou`);
}

// Vysoké kouty: pramínky u linie končí na temeni a nečtou mimo mapu hlavy.
{
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(fs.readFileSync(new URL('../packages/character/src/body/models/body_male_lod0.glb', import.meta.url))).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000), rig = new Rig(scene, skin), shape = new BodyShape(rig, meshes, 'male');
  shape.apply({});
  const hair = new Hair({ sex: 'male', skins: [skin], rig, shape }, new THREE.MeshStandardMaterial(), null);
  const { groom } = readDescription('Muž. Kouty.', 'male').character;
  for (const thinning of [0, 0.3, 0.5, 0.75, 1]) {
    hair.build(groom, { thinning });
    assert.ok(hair.mesh.geometry.attributes.position.array.every(Number.isFinite), `Kouty, řídnutí ${thinning}: neplatné souřadnice`);
  }
}
