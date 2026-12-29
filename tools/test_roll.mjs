// Kotoul na skutečné kůži: záda se odvalí po podlaze, chodidla i dlaně drží, kde mají, a nic neposkakuje.
// node tools/test_roll.mjs [male|female] omezí kontrolu na jednu kostru, --detail vypíše průběh.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { prepareCorrectives } from '../packages/character/src/body/correct.js';
import { Brain } from '../packages/character/src/behavior/brain.js';
import { ROLL_TIME } from '../packages/character/src/behavior/roll.js';
import { parseCommand } from '../packages/character/src/behavior/commands.js';

const DT = 1 / 60;
const detail = process.argv.includes('--detail');
const only = process.argv.slice(2).find((a) => !a.startsWith('--'));
const SHAPES = {
  původní: {}, obr: { height: 1, muscle: 1, shoulders: 1, chest: 1, legs: 1, arms: 1 },
  zavalitý: { height: -1, fat: 1, belly: 1, hips: 1, legs: -1, arms: -1 }, hubený: { height: 1, fat: -1, muscle: -1, belly: -1, legs: 1, hips: -1 },
};
const plannedTime = ({ plan, t }) => (plan.back ? ROLL_TIME - t : t); // čas na dráze kotoulu vpřed
const order = (brain, text) => brain.command(parseCommand(text).orders.flatMap((o) => o.tasks));

async function person(sex, params) {
  const bytes = fs.readFileSync(new URL(`../packages/character/src/body/models/body_${sex}_lod0.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000);
  const rig = new Rig(scene, skin);
  const correct = prepareCorrectives(skin);
  const shape = new BodyShape(rig, meshes, sex);
  shape.apply(params);
  correct(shape.params);
  return { rig, skin, scene };
}

for (const sex of ['male', 'female']) for (const [name, params] of Object.entries(SHAPES)) {
  if (only && sex !== only) continue;
  const { rig, skin } = await person(sex, params);
  const { position, skinIndex, skinWeight } = skin.geometry.attributes;
  const parts = [];
  for (let i = 0; i < position.count; i += 3) {
    let k = 0;
    for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, k)) k = j;
    parts.push([i, skin.skeleton.bones[skinIndex.getComponent(i, k)].name.replace(/_[lr]$/, '').replace(/^(thumb|index|middle|ring|pinky).*/, 'finger')]);
  }
  const p = new THREE.Vector3();
  const lowest = () => {
    const low = {};
    skin.skeleton.update();
    for (const [i, part] of parts) low[part] = Math.min(low[part] ?? 9, skin.applyBoneTransform(i, p.fromBufferAttribute(position, i)).applyMatrix4(skin.matrixWorld).y);
    return low;
  };
  const bone = (n) => new THREE.Vector3().setFromMatrixPosition(rig.joints.get(n).bone.matrixWorld);
  for (const text of ['kotoul', 'kotoul vzad']) {
    const brain = new Brain({ yaw: 0.7 });
    brain.setRig(rig);
    for (let i = 0; i < 60; i++) brain.update(DT);
    order(brain, text);
    const label = `${sex} ${name}, ${text}`;
    const m = { deep: 0, part: '', float: 0, floatAt: 0, ankle: 0, ankleAt: 0, jump: 0, where: '', slide: 0, step: 0, shake: 0 };
    const goals = {};
    for (const f of ['l', 'r']) { const solve = brain.legs[f].solve.bind(brain.legs[f]); brain.legs[f].solve = (a, b, target, pose) => { goals[f] = target; solve(a, b, target, pose); }; }
    let prev = null, hand = null, last = null, before = null, planned = null;
    const start = { ...brain.body };
    let frame = 0;
    for (; frame < 900 && (brain.busy || brain.move); frame++) {
      brain.update(DT);
      const { roll } = brain;
      if (roll) planned = roll.plan;
      const t = roll?.t ?? -1;
      const pelvis = bone('pelvis');
      if (last) {
        m.step = Math.max(m.step, pelvis.distanceTo(last));
        if (before) m.shake = Math.max(m.shake, pelvis.clone().sub(last).sub(last.clone().sub(before)).length() / DT / DT);
      }
      before = last; last = pelvis;
      const now = new Map([...rig.joints].flatMap(([n, j]) => j.dofs.map((d) => [`${n}.${d.key}`, rig.value(rig.appliedPose, n, d)])));
      if (prev) for (const [k, v] of now) { assert.ok(Number.isFinite(v), `${label}: ${k}`); const d = Math.abs(v - prev.get(k)); if (d > m.jump) { m.jump = d; m.where = `${k}@${t.toFixed(2)}`; } }
      prev = now;
      if (!roll) continue;
      for (const f of ['l', 'r']) { const miss = bone(`foot_${f}`).distanceTo(goals[f].pos) * 1000; if (miss > m.ankle) { m.ankle = miss; m.ankleAt = t; } }
      const path = plannedTime(roll); if (path > 0.68 && path < 1) { const w = bone('hand_l'); hand ??= w; m.slide = Math.max(m.slide, w.distanceTo(hand) * 1000); }
      if (frame % 3 === 0) {
        const low = lowest();
        const [part, y] = Object.entries(low).reduce((a, b) => (b[1] < a[1] ? b : a));
        if (-y * 1000 > m.deep) { m.deep = -y * 1000; m.part = `${part}@${t.toFixed(2)}`; }
        if (y * 1000 > m.float) { m.float = y * 1000; m.floatAt = t; }
        if (detail) console.log(t.toFixed(2), `otočení ${roll.now.turn.toFixed(0)}`, `pánev ${pelvis.y.toFixed(2)} s ${roll.now.s.toFixed(2)}`, `drží ${roll.now.start.toFixed(1)} ${roll.now.end.toFixed(1)}`, `kyčel ${now.get('thigh_l.flex').toFixed(0)} koleno ${now.get('calf_l.flex').toFixed(0)} kotník ${now.get('foot_l.flex').toFixed(0)} chyba ${(bone('foot_l').distanceTo(goals.l.pos) * 1000).toFixed(0)}`, Object.entries(low).filter(([, v]) => v < 0.04).sort((a, b) => a[1] - b[1]).slice(0, 5).map(([n, v]) => `${n} ${(v * 1000).toFixed(0)}`).join(' '));
      }
    }
    const moved = (brain.body.x - start.x) * Math.sin(start.yaw) + (brain.body.z - start.z) * Math.cos(start.yaw);
    console.log(`${label} | ${(frame * DT).toFixed(1)} s, posun ${moved.toFixed(2)} m, dopad ${planned.landing.toFixed(2)}, odraz ${planned.leaving.toFixed(2)} | pod podlahou ${m.deep.toFixed(0)} mm (${m.part}), nad ní ${m.float.toFixed(0)} mm (${m.floatAt.toFixed(2)}) | kotník ${m.ankle.toFixed(0)} mm (${m.ankleAt.toFixed(2)}) | dlaň ${m.slide.toFixed(0)} mm | skok ${m.jump.toFixed(1)}° (${m.where}) | pánev ${(m.step * 60).toFixed(1)} m/s, ${m.shake.toFixed(0)} m/s²`);
    const size = Math.sqrt(rig.build.size);
    assert.ok(Math.abs(moved - planned.distance) < 0.02 && Math.abs(planned.distance) > 1.2, `${label}: dostal se, kam měl`);
    assert.ok(m.deep < 60 && !/head|neck|spine|pelvis|thigh/.test(m.part), `${label}: tělo prochází podlahou`);
    assert.ok(m.float < 40 * size, `${label}: tělo se vznáší`);
    assert.ok(m.ankle < 20 && m.slide < 80, `${label}: chodidla nebo dlaně nedrží`);
    assert.ok(m.jump < 32 && m.step * 60 < 4.2 && m.shake < 35, `${label}: pohyb je trhaný`);
    assert.equal(rig.tumble, null, `${label}: po kotoulu stojí`);
  }
  // Navazování, opakování, překážka a přerušení.
  const make = (options) => { const brain = new Brain(options); brain.setRig(rig); for (let i = 0; i < 30; i++) brain.update(DT); return brain; };
  const finish = (brain, each = () => {}) => { let t = 0; for (; t < 40 && (brain.busy || brain.move); t += DT) { each(t); brain.update(DT); } assert.ok(t < 40, `${sex} ${name}: příkaz neskončil`); return t; };
  const single = make();
  order(single, 'kotoul');
  finish(single);
  const twice = make();
  order(twice, 'dva kotouly');
  finish(twice);
  assert.ok(Math.abs(twice.body.z - 2 * single.body.z) < 0.1, `${sex} ${name}: dva kotouly`);
  const back = make();
  order(back, 'kotoul, kotoul vzad');
  finish(back);
  assert.ok(Math.abs(back.body.z) < 0.1, `${sex} ${name}: tam a zpátky`);
  const wall = make({ isBlocked: (_, z) => z > 0.8 });
  order(wall, '3 kotouly');
  finish(wall, () => assert.ok(!wall.roll, `${sex} ${name}: kotoul do zdi`));
  assert.ok(Math.abs(wall.body.z) < 0.01);
  const stopped = make({ behavior: { arms: 'hips', mood: 'sad' } });
  order(stopped, 'jdi, 3 kotouly');
  let rolls = 0;
  finish(stopped, () => { if (stopped.roll && !rolls++) stopped.stop(); });
  assert.ok(rolls > 60 && !stopped.queue.length, `${sex} ${name}: po „stůj“ kotoul dokončí a další nezačne`);
}
