// Běh po dvojkliku: rychlejší než chůze, plynulý, s letovou fází, a zastaví v cíli, na příkaz i před překážkou.
// node tools/test_run.mjs [male|female] [postava] omezí kontrolu na jednu kostru a jednu sadu proporcí.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { Brain } from '../packages/character/src/behavior/brain.js';

const DT = 1 / 60;
const SHAPES = {
  původní: {}, obr: { height: 1, muscle: 1, shoulders: 1, chest: 1, legs: 1, arms: 1 },
  zavalitý: { height: -1, fat: 1, belly: 1, hips: 1, legs: -1, arms: -1 }, hubený: { height: 1, fat: -1, muscle: -1, belly: -1, legs: 1, hips: -1 },
};

function loadRig(sex) {
  const buf = fs.readFileSync(new URL(`../packages/character/src/body/models/body_${sex}_lod0.glb`, import.meta.url));
  const data = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)));
  const nodes = data.nodes.map((n) => {
    const o = new THREE.Bone();
    o.name = n.name;
    o.userData = n.extras ?? {};
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  data.nodes.forEach((n, i) => n.children?.forEach((c) => nodes[i].add(nodes[c])));
  const root = new THREE.Group();
  root.add(...data.scenes[0].nodes.map((i) => nodes[i]));
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  return new Rig(root, { geometry, skeleton: { bones: nodes }, matrixWorld: new THREE.Matrix4(), applyBoneTransform: (i, v) => v });
}
const [onlySex, onlyShape] = process.argv.slice(2);
for (const sex of ['male', 'female']) for (const [name, params] of Object.entries(SHAPES)) for (const behavior of [{}, { trouble: 'limp' }, { trouble: 'hobble' }, { trouble: 'stagger' }, { mood: 'tired' }]) {
  if ((onlySex && sex !== onlySex) || (onlyShape && name !== onlyShape)) continue;
  const make = (options) => {
    const rig = loadRig(sex);
    if (Object.keys(params).length) new BodyShape(rig, []).apply(params);
    const brain = new Brain({ behavior, ...options });
    brain.setRig(rig);
    for (let i = 0; i < 60; i++) brain.update(DT);
    return brain;
  };
  const label = `běh ${sex} ${name} ${Object.values(behavior)}`;
  const go = (brain, each = () => {}) => {
    const m = { t: 0, ankle: 0, air: 0, jump: 0, where: '', sink: 0, flight: 0, speed: 0, back: 0 };
    const { rig } = brain;
    const goals = {};
    for (const f of ['l', 'r']) {
      const solve = brain.legs[f].solve.bind(brain.legs[f]);
      brain.legs[f].solve = (p, q, target, pose) => { goals[f] = target; solve(p, q, target, pose); };
    }
    let prev = null;
    for (; m.t < 30 && (brain.busy || brain.move); m.t += DT) {
      each(m.t);
      const { x, z } = brain.body;
      brain.update(DT);
      const v = Math.hypot(brain.body.x - x, brain.body.z - z) / DT;
      m.speed = Math.max(m.speed, v);
      if ((brain.body.x - x) * Math.sin(brain.body.yaw) + (brain.body.z - z) * Math.cos(brain.body.yaw) < -0.002) m.back++;
      if (['l', 'r'].every((f) => brain.feet[f].y > 0.01)) m.flight++;
      for (const f of ['l', 'r']) {
        const at = new THREE.Vector3().setFromMatrixPosition(rig.joints.get(`foot_${f}`).bone.matrixWorld);
        const miss = at.distanceTo(goals[f].pos) * 1000;
        if (brain.feet[f].fly) m.air = Math.max(m.air, miss);
        else if (miss > m.ankle) m.ankle = miss;
      }
      const now = new Map([...rig.joints].flatMap(([n, j]) => j.dofs.map((d) => [`${n}.${d.key}`, rig.value(rig.appliedPose, n, d)])));
      if (prev) for (const [k, value] of now) {
        assert.ok(Number.isFinite(value), `${label}: ${k}`);
        const d = Math.abs(value - prev.get(k));
        if (d > m.jump) { m.jump = d; m.where = `${k}@${m.t.toFixed(2)}`; }
      }
      prev = now;
    }
    return m;
  };
  const walker = make();
  walker.walkTo(0, 7);
  const walk = go(walker);
  const runner = make();
  runner.walkTo(0, 7);
  const run = go(runner, (t) => { if (t > 0.2 && t < 0.2 + DT) runner.runTo(0, 7); });
  console.log(`${label} | chůze ${walk.t.toFixed(1)} s, běh ${run.t.toFixed(1)} s, ${run.speed.toFixed(1)} m/s | kotník ${run.ankle.toFixed(1)} mm | skok ${run.jump.toFixed(1)}° (${run.where}) | let ${run.flight} | couvá ${run.back}`);
  assert.ok(run.t < walk.t * 0.85, `${label}: běh je rychlejší než chůze`);
  assert.ok(Math.hypot(runner.body.x, runner.body.z - 7) < 0.02, `${label}: doběhl do cíle`);
  assert.ok(run.ankle < 12 && run.jump < 30 / Math.sqrt(runner.build.size) && !run.back, `${label}: plynulý běh`);
  if (!Object.keys(behavior).length) assert.ok(run.flight > 10, `${label}: letová fáze`);
  for (const [x, z] of [[0, -5], [0.4, 0.3], [0, 0.05], [2, 1]]) {
    const brain = make();
    brain.runTo(x, z);
    go(brain);
    if (Math.hypot(x, z) > 0.2) assert.ok(Math.hypot(brain.body.x - x, brain.body.z - z) < 0.02, `${label}: cíl ${x}, ${z}`);
  }
  // Příkaz „běž“: běží rovně, dokud ho něco nezastaví, z chůze se rozběhne plynule a daný počet kroků dodrží.
  const task = { type: 'walk', dir: 1, run: true };
  const free = make();
  free.command([{ type: 'walk', dir: 1 }]);
  let moving = null;
  const long = go(free, (t) => {
    if (t > 1.5 && t < 1.5 + DT) { moving = free.move; free.command([task]); }
    if (t > 4) assert.ok(free.move === moving && (free.move.stop || free.move.cur.run), `${label}: rozběhl se z chůze`);
    if (t > 5 && t < 5 + DT) free.stop();
  });
  assert.ok(long.t < 9 && long.jump < 30 / Math.sqrt(free.build.size) && Math.abs(free.body.x) < 0.05, `${label}: běh bez cíle a zastavení`);
  for (const count of [1, 2, 3, 8]) {
    const some = make();
    some.command([{ ...task, count }]);
    const { move } = (some.update(DT), some);
    go(some);
    assert.equal(move.count, count, `${label}: ${count} kroků během`);
  }
  const wall = make({ isBlocked: (_, z) => z > 3 });
  wall.runTo(0, 7);
  go(wall);
  assert.ok(wall.body.z > 1.5 && wall.body.z <= 3.01, `${label}: zastavil před překážkou ${wall.body.z}`);
  // Kliknutí za běhu změní směr, ale postava nezastaví ani nepřejde do chůze.
  for (const [x, z, slowest] of [[-4, 6, 0.3], [4, 2.5, 0.2], [0, -5, 0]]) {
    const turned = make();
    turned.runTo(0, 9);
    let moving = null;
    let lowest = Infinity;
    const m = go(turned, (t) => {
      if (t > 1.2 && t < 1.2 + DT) { turned.walkTo(x, z); moving = turned.move; }
      if (!moving || Math.hypot(turned.body.x - x, turned.body.z - z) < 2) return;
      assert.ok(turned.move === moving && turned.move.cur.run, `${label}: běží dál k ${x}, ${z}`);
      lowest = Math.min(lowest, turned.runSpeed.x);
    });
    assert.ok(Math.hypot(turned.body.x - x, turned.body.z - z) < 0.02, `${label}: změna cíle za běhu ${x}, ${z}`);
    console.log(`  zatáčka ${x}, ${z}: ${m.t.toFixed(1)} s, nejpomaleji ${lowest.toFixed(1)} m/s | kotník ${m.ankle.toFixed(1)} mm ve vzduchu ${m.air.toFixed(0)} mm | skok ${m.jump.toFixed(1)}° (${m.where})`);
    assert.ok(lowest > run.speed * slowest && m.ankle < 12 && m.jump < 30 / Math.sqrt(turned.build.size), `${label}: plynulá zatáčka`);
  }
}
