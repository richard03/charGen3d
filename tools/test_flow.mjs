// Návaznost pohybů: na nový příkaz postava zareaguje hned a přejde do něj plynule, bez zastavení.
// node tools/test_flow.mjs [male|female] [postava] omezí kontrolu na jednu kostru a jednu sadu proporcí, --detail vypíše všechny přechody.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { Brain } from '../packages/character/src/behavior/brain.js';
import { parseCommand } from '../packages/character/src/behavior/commands.js';

const DT = 1 / 60;
const detail = process.argv.includes('--detail');
const [only, onlyShape] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const SHAPES = {
  původní: {}, obr: { height: 1, muscle: 1, shoulders: 1, chest: 1, legs: 1, arms: 1 },
  zavalitý: { height: -1, fat: 1, belly: 1, hips: 1, legs: -1, arms: -1 }, hubený: { height: 1, fat: -1, muscle: -1, belly: -1, legs: 1, hips: -1 },
};
const order = (brain, text) => brain.command(parseCommand(text).orders.flatMap((o) => o.tasks));
const runs = (b) => b.move?.cur?.run && !b.move.stop;
const walks = (b) => b.move?.cur && !b.move.cur.run && !b.move.stop;
const turned = (side) => (b) => Math.sign(b.body.yaw) === side && Math.abs(b.body.yaw) > 0.4;
// Co postava dělá, co dostane za příkaz, podle čeho se pozná, že ho plní, do kdy to musí být (s) a jak nejvíc smí mezitím zpomalit (m/s).
const CASES = [
  ['běž', 'kotoul', (b) => b.roll, 0.45, 0.9], ['jdi', 'kotoul', (b) => b.roll, 0.65, 0.35], ['klik', 'kotoul', (b) => b.roll, 0.45, 0.5], ['dvojklik', 'kotoul', (b) => b.roll, 0.45, 0.9],
  ['běž', 'jdi', walks, 1.4, 0.5], ['jdi', 'běž', runs, 0.95, 0.5], ['klik', 'běž', runs, 0.7, 0.5], ['jdi', 'běž doleva', turned(1), 1.3, 0.4], ['běž', 'běž doprava', turned(-1), 1.1, 1],
  ['jdi', 'jdi doleva', turned(1), 1.6, 0.3], ['běž', 'kotoul doleva', (b) => b.roll && turned(1)(b), 2, 0.5], ['běž', 'jdi doleva', turned(1), 1.2, 0.4],
  ['kotoul', 'kotoul', (b, old) => b.roll && b.roll !== old, 1.8], ['kotoul', 'běž', runs, 1.9], ['kotoul', 'jdi', walks, 1.9], ['kotoul', 'kotoul vzad', (b, old) => b.roll && b.roll !== old, 1.8],
  ['kotoul vzad', 'kotoul', (b, old) => b.roll && b.roll !== old, 2.1], ['kotoul', 'dřep', (b) => b.gesture, 2.7], ['kotoul vzad', 'běž', runs, 2.3], ['běž', 'kotoul, běž', (b) => b.roll, 0.45, 0.9],
  ['běž', 'dva kotouly', (b) => b.roll, 0.45, 0.9], ['5 kroků', 'kotoul', (b) => b.roll, 3.2], ['běž 5 kroků', 'kotoul', (b) => b.roll, 2.2],
  ['běž', 'skoč', (b) => b.gesture, 1.8], ['běž', 'dřep', (b) => b.gesture, 2.2], ['jdi', 'dřep', (b) => b.gesture, 1.9], ['běž', 'stůj', (b) => !b.move, 2.2], ['jdi', 'stůj', (b) => !b.move, 1.7],
  ['běž', 'mávni', (b) => b.gesture && runs(b), 0.05, 1], ['klik', 'mávni', (b) => b.gesture && walks(b), 0.05, 0.5], ['mávni', 'dřep', (b) => b.gesture?.def.stance, 3],
  ['běž', 'kotoul vzad', (b) => b.roll, 2.1], ['klik', 'klik vlevo', turned(1), 1.2, 0.5],
];

for (const sex of ['male', 'female']) for (const [name, params] of Object.entries(SHAPES)) {
  if ((only && sex !== only) || (onlyShape && name !== onlyShape)) continue;
  const bytes = fs.readFileSync(new URL(`../packages/character/src/body/models/body_${sex}_lod0.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000);
  const rig = new Rig(scene, skin);
  new BodyShape(rig, meshes, sex).apply(params);
  const size = Math.sqrt(rig.build.size);
  const { position, skinIndex, skinWeight } = skin.geometry.attributes;
  const parts = [];
  for (let i = 0; i < position.count; i += 7) {
    let k = 0;
    for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, k)) k = j;
    parts.push([i, skin.skeleton.bones[skinIndex.getComponent(i, k)].name]);
  }
  const p = new THREE.Vector3();
  const worst = {};
  // Srovnání: jak se pánev a klouby hýbou při obyčejném běhu a chůzi.
  const usual = { jump: 0, shake: 0 };
  for (const what of ['běž', 'jdi', 'klik', 'dvojklik']) for (let late = 0; late < 5; late++) {
    const brain = new Brain();
    brain.setRig(rig);
    for (let i = 0; i < late; i++) brain.update(DT / 3);
    if (what === 'klik') brain.walkTo(0, 30); else if (what === 'dvojklik') brain.runTo(0, 30); else order(brain, what);
    let last = null, speed = null, prev = null;
    for (let i = 0; i < 420; i++) {
      if (i === 300 + 6 * late) brain.stop();
      brain.update(DT);
      const at = brain.pelvis.pos.clone();
      const v = last && at.clone().sub(last).divideScalar(DT);
      if (speed) usual.shake = Math.max(usual.shake, v.clone().sub(speed).length() / DT);
      const now = new Map(brain.pelvis.legs);
      if (prev) for (const [k, a] of now) usual.jump = Math.max(usual.jump, Math.abs(a - prev.get(k)));
      last = at; speed = v; prev = now;
    }
  }
  for (const [before, text, done, limit, slowest = 0] of CASES) for (const wait of before.startsWith('kotoul') ? [0.5, 1.5] : before === 'mávni' || before.startsWith('5') ? [0.3] : [1.6, 1.73, 1.86, 1.99]) {
    const brain = new Brain();
    brain.setRig(rig);
    const start = (what) => (what === 'klik' ? brain.walkTo(0, 30) : what === 'klik vlevo' ? brain.walkTo(20, 12) : what === 'dvojklik' ? brain.runTo(0, 30) : order(brain, what));
    for (let i = 0; i < 40; i++) brain.update(DT);
    start(before);
    const label = `${sex} ${name}: ${before} → ${text} (${wait})`;
    const goals = {};
    for (const f of ['l', 'r']) { const solve = brain.legs[f].solve.bind(brain.legs[f]); brain.legs[f].solve = (a, b, target, pose) => { goals[f] = target; solve(a, b, target, pose); }; }
    const m = { reply: null, jump: 0, where: '', shake: 0, shakeAt: 0, deep: 0, part: '', ankle: 0, ankleAt: 0, slow: 9, rolling: 0 };
    let prev = null, last = null, speed = null, old = null, since = -wait;
    const path = [];
    for (let frame = 0; since < 14; frame++, since += DT) {
      if (since >= 0 && old === null) { old = brain.roll ?? false; start(text); }
      if (old !== null && m.reply !== null && since > m.reply + 3.4 && brain.move?.endless) brain.stop();
      if (old !== null && m.reply !== null && (since > m.reply + 4 || (!brain.busy && !brain.move))) break;
      brain.update(DT);
      const at = brain.pelvis.pos.clone();
      const v = last && at.clone().sub(last).divideScalar(DT);
      const now = new Map([...rig.joints].flatMap(([n, j]) => j.dofs.map((d) => [`${n}.${d.key}`, rig.value(rig.appliedPose, n, d)])));
      if (speed && prev) {
        const shake = v.clone().sub(speed).length() / DT;
        let jump = 0, where = '';
        for (const [k, a] of now) { assert.ok(Number.isFinite(a), `${label}: ${k}`); const d = Math.abs(a - prev.get(k)); if (d > jump) { jump = d; where = k; } }
        if (old !== null) {
          if (shake > m.shake) { m.shake = shake; m.shakeAt = since; }
          if (jump > m.jump) { m.jump = jump; m.where = `${where}@${since.toFixed(2)}`; }
          if (brain.roll && !brain.roll.out) m.rolling = Math.max(m.rolling, shake);
          // Rychlost za čtvrt sekundy, pánev se uvnitř jednoho kroku přirozeně zpožďuje.
          const from = path.at(-15);
          if (from && m.reply === null) m.slow = Math.min(m.slow, Math.hypot(at.x - from.x, at.z - from.z) / 15 / DT);
        }
      }
      path.push(at);
      last = at; speed = v; prev = now;
      if (old === null) continue;
      if (m.reply === null && done(brain, old)) m.reply = since;
      for (const f of ['l', 'r']) {
        const miss = new THREE.Vector3().setFromMatrixPosition(rig.joints.get(`foot_${f}`).bone.matrixWorld).distanceTo(goals[f].pos) * 1000;
        const free = brain.feet[f].fly || (brain.roll?.feet[f].loose && brain.roll.t < 1.3);
        if (!free && miss > m.ankle) { m.ankle = miss; m.ankleAt = since; }
      }
      if (frame % 4 === 0 && brain.roll) {
        skin.skeleton.update();
        for (const [i, part] of parts) { const y = -skin.applyBoneTransform(i, p.fromBufferAttribute(position, i)).applyMatrix4(skin.matrixWorld).y * 1000; if (y > m.deep) { m.deep = y; m.part = `${part}@${since.toFixed(2)}/${brain.roll.t.toFixed(2)}`; } }
      }
    }
    assert.ok(m.reply !== null, `${label}: příkaz neproběhl`);
    const bad = [m.reply > limit * Math.max(1, size) + 0.02 && 'odezva', m.slow < slowest * 0.95 && 'zpomalil', m.jump > Math.max(32 / Math.min(1, size), usual.jump * 1.1) && 'skok', m.shake > Math.max(usual.shake * 1.15, 175) && 'trhnutí', m.rolling > 60 && 'trhnutí v kotoulu', m.deep > 75 && 'podlaha', m.ankle > 25 && 'kotník'].filter(Boolean);
    const row = `${label} | odezva ${m.reply.toFixed(2)} s, nejpomaleji ${m.slow.toFixed(1)} m/s | skok ${m.jump.toFixed(1)}° (${m.where}) | trhnutí ${m.shake.toFixed(0)}@${m.shakeAt.toFixed(2)} (jindy ${usual.shake.toFixed(0)}, v kotoulu ${m.rolling.toFixed(0)}) | pod podlahou ${m.deep.toFixed(0)} mm (${m.part}) | kotník ${m.ankle.toFixed(0)} mm@${m.ankleAt.toFixed(2)}`;
    if (detail || bad.length) console.log(`${bad.length ? `!! ${bad}` : 'ok'} ${row}`);
    if (bad.length) worst[label] = bad;
  }
  // Daný počet se vždycky dokončí a další příkaz na něj naváže bez pauzy.
  for (const [before, times, text, done, limit] of [
    ['4 dřepy', 4, 'kotoul', (b) => b.roll, 0.3], ['3 dřepy', 3, 'běž', runs, 0.3], ['3 dřepy', 3, 'jdi', walks, 0.3], ['2 dřepy', 2, 'skoč', (b) => b.gesture?.def.air, 0.3], ['2x vyskoč', 2, 'dřep', (b) => b.gesture?.def.stance, 1],
    ['5 kroků', 5, 'běž', runs, 0.8], ['5 kroků', 5, 'kotoul', (b) => b.roll, 0.8], ['5 kroků', 5, 'běž doleva', turned(1), 1], ['5 kroků', 5, '3 kroky vlevo', (b) => b.queue.length === 0 && b.move && !b.move.cur.at && !b.move.next?.at, 1], ['běž 6 kroků', 6, 'kotoul', (b) => b.roll, 0.6], ['běž 6 kroků', 6, 'jdi', walks, 1.6], ['běž 6 kroků', 6, 'dřep', (b) => b.gesture, 1.2],
  ]) {
    const brain = new Brain();
    brain.setRig(rig);
    for (let i = 0; i < 40; i++) brain.update(DT);
    order(brain, before);
    const label = `${sex} ${name}: ${before} → ${text}`;
    const steps = /krok/.test(before);
    let made = 0, last = null, end = null, reply = null, moving = true, t = 0, prev = null, jump = 0;
    for (let frame = 0; t < 40 && reply === null; frame++, t += DT) {
      if (frame === 20) order(brain, text);
      const gesture = brain.gesture, time = gesture?.t;
      brain.update(DT);
      if (steps) { // počítají se došlapy
        const cur = brain.move?.cur;
        if (cur !== last) { if (last?.at) made++; last = cur; if (made === times) end ??= t; }
      } else if (gesture && (brain.gesture !== gesture || brain.gesture.t < time)) { made++; if (made === times) end ??= t; }
      const now = new Map([...rig.joints].flatMap(([n, j]) => j.dofs.map((d) => [`${n}.${d.key}`, rig.value(rig.appliedPose, n, d)])));
      if (prev) for (const [k, a] of now) jump = Math.max(jump, Math.abs(a - prev.get(k)));
      prev = now;
      if (end !== null && done(brain)) reply = t;
      else if (made < times && !(steps && made === times - 1)) moving &&= !(t > 0.35 && brain.roll);
    }
    const bad = [(end === null || !moving) && 'nedokončil počet', (reply === null || reply - end > limit * Math.max(1, size)) && 'pauza', jump > Math.max(32 / Math.min(1, size), usual.jump * 1.1) && 'skok'].filter(Boolean);
    if (detail || bad.length) console.log(`${bad.length ? `!! ${bad}` : 'ok'} ${label} | hotovo ${made}× za ${end?.toFixed(2)} s, další pohyb za ${(reply - end).toFixed(2)} s | skok ${jump.toFixed(1)}°`);
    if (bad.length) worst[label] = bad;
  }
  console.log(`${sex} ${name}: ${Object.keys(worst).length ? `${Object.keys(worst).length} problémů` : 'přechody v pořádku'}`);
  if (Object.keys(worst).length) process.exitCode = 1;
}
