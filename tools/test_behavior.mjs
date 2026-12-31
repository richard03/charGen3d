// Chování: čtení z textu, JSON a pohyb s každou vlastností. Meze pohybu jsou stejné jako v test_brain.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { ARM_POINTS, armContacts, capsuleOverlap, Obstacles, PALM } from '../packages/character/src/skeleton/contacts.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { Brain } from '../packages/character/src/behavior/brain.js';
import { parseCommand } from '../packages/character/src/behavior/commands.js';
import { solveArms } from '../packages/character/src/behavior/arms.js';
import { mannerOf } from '../packages/character/src/behavior/manners.js';
import { BEHAVIOR, DEFAULT_BEHAVIOR, behaviorIn, behaviorWords, loadBehavior } from '../packages/character/src/behavior/behavior.js';
import { randomBehavior } from '../generators/behavior.js';
import { loadConfig, readDescription, saveConfig, saveText } from '../app/person.js';

const DT = 1 / 60;
const { radToDeg } = THREE.MathUtils;

// --- text ---
const said = (text, expected) => {
  const { character, unknown, unseen } = readDescription(text, 'male');
  assert.deepEqual(character.behavior, { ...DEFAULT_BEHAVIOR, ...expected }, text);
  assert.deepEqual([unknown, unseen], [[], []], text);
};
said('Starý nervózní muž, kulhá na levou nohu.', { restlessness: 'nervous', trouble: 'limp', leg: 'left' });
said('Shrbená stařena, která se belhá na pravou nohu a rozhlíží se.', { posture: 'hunched', trouble: 'hobble', leg: 'right', activity: 'look' });
said('Voják s rukama za zády, vzpřímený postoj, rychlá chůze.', { arms: 'behind', posture: 'upright', pace: 'fast' });
said('Klidný muž, vrávorá a chodí pomalu.', { restlessness: 'calm', trouble: 'stagger', pace: 'slow' });
said('Žena se založenýma rukama. Toulá se.', { arms: 'crossed', activity: 'wander' });
said('Vysoký muž s dlouhýma rukama.', {});
said('Naštvaná žena, šourá se.', { mood: 'angry', style: 'shuffling' });
said('Veselý muž se smutnýma očima, rychlá vojenská chůze.', { mood: 'happy', style: 'military', pace: 'fast' });
said('Vystrašený kluk se plíží.', { mood: 'scared', style: 'sneaky' });
said('Muž s veselým výrazem.', {}); // výraz obličeje je vzhled, ne nálada
assert.equal(readDescription('Smutná, vysoká.', 'male').sex, 'female');
assert.equal(behaviorIn('Klidný výraz, dlouhé ruce').behavior, null);
assert.equal(loadBehavior({ activity: 'stretch' }, assert.fail).activity, 'stand'); // zrušená činnost
assert.equal(loadBehavior({ style: 'waddling' }, assert.fail).style, 'normal'); // zrušený styl chůze
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 300; i++) {
  const b = randomBehavior(random);
  assert.notEqual(b.style, 'sneaky', 'plížení se nelosuje');
  if (b.trouble !== 'limp' && b.trouble !== 'hobble') b.leg = 'left'; // jinde se noha nepopisuje
  assert.deepEqual({ ...DEFAULT_BEHAVIOR, ...behaviorIn(behaviorWords(b)).behavior }, b, behaviorWords(b));
}
for (const [key, { values }] of Object.entries(BEHAVIOR)) for (const value of Object.keys(values)) {
  if (key === 'leg') continue;
  const { character } = readDescription(saveText('male', { ...readDescription('Muž.', 'male').character, behavior: { ...DEFAULT_BEHAVIOR, [key]: value } }), 'male');
  assert.equal(character.behavior[key], value);
}

// --- JSON ---
const person = readDescription('Muž. Kulhá na pravou nohu.', 'male').character;
const json = JSON.parse(saveConfig('male', person));
assert.equal(json.behavior.trouble, 'limp');
assert.deepEqual(loadConfig(JSON.stringify(json)).character.behavior, person.behavior);
const { behavior, ...old } = json;
assert.deepEqual(loadConfig(JSON.stringify(old)).character.behavior, { ...DEFAULT_BEHAVIOR }, 'JSON bez chování');
assert.throws(() => loadConfig(JSON.stringify({ ...json, behavior: { pace: 'letí' } })), /behavior\.pace/);
assert.throws(() => loadConfig(JSON.stringify({ ...json, behavior: { mood: 'x' } })), /behavior\.mood/);
assert.deepEqual(loadBehavior({ arms: 'hips' }), { ...DEFAULT_BEHAVIOR, arms: 'hips' });

// Naladění posouvá jen to, co není nastavené výslovně.
{
  const of = (b) => mannerOf({ ...DEFAULT_BEHAVIOR, ...b });
  assert.ok(of({ mood: 'tired' }).speed < 0.8 && of({ mood: 'angry' }).speed > 1.1);
  assert.equal(of({ mood: 'tired', pace: 'fast' }).speed, of({ pace: 'fast' }).speed);
  assert.deepEqual(of({ mood: 'sad', posture: 'upright' }).poses, of({ posture: 'upright' }).poses);
  assert.deepEqual(of({ mood: 'scared', restlessness: 'calm' }).nerves, of({ restlessness: 'calm' }).nerves);
}

// --- pohyb ---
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
const SHAPES = { původní: {}, obr: { height: 1, muscle: 1, shoulders: 1, chest: 1, legs: 1, arms: 1 }, zavalitý: { height: -1, fat: 1, belly: 1, hips: 1, legs: -1, arms: -1 }, hubený: { height: 1, fat: -1, muscle: -1, belly: -1, legs: 1, hips: -1 } };
const make = (sex, behaviorOf, shape = {}, options = {}) => {
  const rig = loadRig(sex);
  if (Object.keys(shape).length) new BodyShape(rig, [], sex).apply(shape);
  const brain = new Brain({ behavior: behaviorOf, ...options });
  brain.setRig(rig);
  return brain;
};
const run = (brain, seconds) => { for (let t = 0; t < seconds; t += DT) brain.update(DT); };
const order = (brain, text) => brain.command(parseCommand(text).orders.flatMap((o) => o.tasks));
const timeOf = (brain) => { let t = 0; for (; t < 60 && (brain.busy || brain.move); t += DT) brain.update(DT); return t; };

// Ochablý postoj: pánev jde dopředu před kotníky, ne dozadu, hrudník za ni a hlava před ni. Kyčle mají v zanožení rezervu.
for (const sex of ['male', 'female']) {
  const stand = (b) => {
    const brain = make(sex, { restlessness: 'calm', ...b });
    run(brain, 1.5);
    const { yaw } = brain.body;
    const ahead = (name) => { const v = new THREE.Vector3().setFromMatrixPosition(brain.rig.joints.get(name).bone.matrixWorld); return v.x * Math.sin(yaw) + v.z * Math.cos(yaw); };
    const ankle = (ahead('foot_l') + ahead('foot_r')) / 2;
    return { hip: (ahead('thigh_l') + ahead('thigh_r')) / 2 - ankle, chest: ahead('spine_03') - ankle, head: ahead('head') - ankle, thigh: Math.min(...['l', 'r'].map((f) => brain.pose.get(`thigh_${f}.flex`))) };
  };
  for (const b of [{}, { posture: 'upright' }, { posture: 'hunched' }, { mood: 'sad' }, { mood: 'tired' }]) {
    const at = stand(b);
    const label = `${sex} ${JSON.stringify(b)} ${JSON.stringify(at)}`;
    if (process.argv.includes('--detail')) console.log(label);
    assert.ok(at.hip > 0.03, `Pánev vystrčená dozadu: ${label}`);
    assert.ok(at.chest < at.hip, `Hrudník před pánví: ${label}`);
    assert.ok(at.thigh > -17.9, `Kyčel na dorazu: ${label}`);
  }
}

// Tempo mění dobu chůze, potíže ji zpomalují a kroky zkracují.
const walk = (b) => { const brain = make('male', b); run(brain, 1); order(brain, '6 kroků'); return { t: timeOf(brain), z: brain.body.z }; };
const [normal, slow, fast, limp, hobble] = [{}, { pace: 'slow' }, { pace: 'fast' }, { trouble: 'limp' }, { trouble: 'hobble' }].map(walk);
assert.ok(slow.t > normal.t * 1.25 && fast.t < normal.t * 0.85, `Tempo ${slow.t} ${normal.t} ${fast.t}`);
assert.ok(limp.z < normal.z && hobble.z < limp.z * 0.8, `Délka kroků ${normal.z} ${limp.z} ${hobble.z}`);

// Vlastní činnost: přechází kolem místa, příkaz má přednost a po něm se k činnosti vrátí.
{
  const brain = make('male', { activity: 'pace' });
  let far = 0;
  for (let t = 0; t < 40; t += DT) { brain.update(DT); far = Math.max(far, Math.abs(brain.body.x)); }
  assert.ok(far > 0.6 && far < 1.6 && Math.abs(brain.body.z) < 0.6, `Přecházení ${far}`);
  order(brain, 'mávni');
  assert.ok(!brain.own && brain.queue.length === 1, 'Příkaz přerušil vlastní činnost');
  let waved = false;
  for (let t = 0; t < 8 && !waved; t += DT) { brain.update(DT); waved = Boolean(brain.gesture); }
  assert.ok(waved, 'Příkaz se splnil');
  timeOf(brain);
  run(brain, 3);
  assert.ok(!brain.own, 'Po příkazu chvíli počká');
  let back = false;
  for (let t = 0; t < 10 && !back; t += DT) { brain.update(DT); back = brain.own; }
  assert.ok(back, 'Vrátil se ke své činnosti');
  order(brain, 'stůj');
  run(brain, 12);
  assert.ok(!brain.own && !brain.move?.task, 'Po „stůj“ zůstane déle stát');
  brain.setBehavior({ activity: 'stand' });
  run(brain, 30);
  assert.ok(!brain.own);
}
// Vrávorající i belhající se dojde, kam má.
for (const trouble of ['stagger', 'hobble', 'limp']) for (const pace of ['slow', 'fast']) {
  const brain = make('female', { trouble, pace });
  brain.walkTo(1.4, 2.1);
  timeOf(brain);
  assert.ok(Math.hypot(brain.body.x - 1.4, brain.body.z - 2.1) < 0.03, `${trouble} ${pace}: ${brain.body.x}, ${brain.body.z}`);
}

// Nadloktí visí podél žeber. O záda nebo boky se opírají hřbety rukou.
function checkBehind(rig, label, moving = false) {
  const { size, radii } = rig.build;
  const body = new Obstacles(rig);
  const at = (joint) => new THREE.Vector3().setFromMatrixPosition(rig.joints.get(joint).bone.matrixWorld);
  const ribs = body.rings[3]; // spine_02
  const arm = (radii?.arm ?? 0.038) * size;
  const up = body.rings[4].at.clone().sub(body.rings[1].at);
  const rear = up.cross(body.chest).normalize();
  const palms = {};
  for (const f of ['l', 'r']) {
    const elbow = at(`lowerarm_${f}`);
    const gap = -body.overlap(elbow, arm, 1) / size;
    assert.ok(gap < (f === 'l' ? 0.075 : 0.055), `${label}: loket ${f} je ${(gap * 100).toFixed(1)} cm od těla`);
    const side = elbow.clone().sub(ribs.at).dot(body.chest) * (f === 'l' ? 1 : -1);
    assert.ok(side > 0.9 * ribs.half, `${label}: loket ${f} je za zády místo vedle žeber`);
    const upper = elbow.clone().sub(at(`upperarm_${f}`));
    const fore = at(`hand_${f}`).sub(elbow);
    const tilt = radToDeg(upper.angleTo(new THREE.Vector3(0, -1, 0)));
    assert.ok(tilt < (moving ? 15 : 12) + (f === 'l' ? 7 : 0), `${label}: nadloktí ${f} se odklání od svislice o ${tilt.toFixed(1)}°`);
    const bend = radToDeg(upper.angleTo(fore));
    assert.ok(bend > (ribs.half < 0.12 * size ? 25 : 40) && bend < 95, `${label}: ohnutí lokte ${f} (${bend.toFixed(1)}°)`);

    const hand = rig.joints.get(`hand_${f}`);
    const along = new THREE.Vector3(0, 1, 0);
    const normal = new THREE.Vector3().crossVectors(hand.dofs.find((d) => d.key === 'flex').axis, along).transformDirection(hand.bone.matrixWorld);
    along.transformDirection(hand.bone.matrixWorld);
    assert.ok(normal.dot(rear) > 0.7, `${label}: dlaň ${f} nemíří ven`);
    assert.ok(Math.abs(along.dot(rear)) < (f === 'l' ? 0.45 : 0.3), `${label}: ruka ${f} odstává od zad`);
    palms[f] = at(`hand_${f}`).addScaledVector(along, PALM.along * size);
    const contact = body.overlap(palms[f], PALM.radius * arm, 1) / size;
    // Pravá leží hřbetem na těle, levá v její dlani, tedy o tloušťku ruky dál.
    assert.ok(contact < 0.02 && contact > (f === 'l' ? -0.1 : -0.02), `${label}: hřbet ${f} mimo povrch o ${(contact * 100).toFixed(1)} cm`);
  }
  // U delších paží sahá úchop od zápěstí výš po předloktí.
  const wrist = at('hand_l');
  const grip = capsuleOverlap(palms.r, PALM.radius * arm, [wrist, wrist.clone().lerp(at('lowerarm_l'), 0.65), 0.7 * arm]) / size;
  assert.ok(Math.abs(grip) < 0.045, `${label}: odchylka úchopu ${(grip * 100).toFixed(1)} cm`);
}

// Prsty nikde neprocházejí trupem ani druhou paží. Vrací nejhlubší průnik v metrech.
function fingersInside(rig) {
  const body = new Obstacles(rig);
  const { size, radii } = rig.build;
  const arm = (radii?.arm ?? 0.038) * size;
  const at = (joint) => new THREE.Vector3().setFromMatrixPosition(rig.joints.get(joint).bone.matrixWorld);
  let worst = -Infinity;
  for (const [f, other] of [['l', 'r'], ['r', 'l']]) {
    const [shoulder, elbow, wrist] = ['upperarm', 'lowerarm', 'hand'].map((name) => at(`${name}_${other}`));
    for (const finger of ['index', 'middle', 'ring', 'pinky']) for (const n of [2, 3]) {
      const point = at(`${finger}_0${n}_${f}`);
      worst = Math.max(worst, body.overlap(point, 0), capsuleOverlap(point, 0, [shoulder, elbow, arm]), capsuleOverlap(point, 0, [elbow, wrist, 0.7 * arm]));
    }
  }
  return worst / size;
}

// Předloktí ani dlaně založených rukou neprocházejí druhým předloktím, které je u lokte silnější. Vrací průnik v metrech.
function forearmsInside(rig) {
  const { size, radii } = rig.build;
  const arm = (radii?.arm ?? 0.038) * size;
  const at = (joint) => new THREE.Vector3().setFromMatrixPosition(rig.joints.get(joint).bone.matrixWorld);
  const [elbow, wrist] = [at('lowerarm_l'), at('hand_l')];
  const middle = elbow.clone().lerp(wrist, 0.5);
  let worst = -Infinity;
  for (const [t, r] of ARM_POINTS) {
    const point = at('lowerarm_r').lerp(at('hand_r'), t);
    worst = Math.max(worst, capsuleOverlap(point, r * arm, [elbow, middle, 0.95 * arm]), capsuleOverlap(point, r * arm, [middle, wrist, 0.75 * arm]));
  }
  return worst / size;
}

// Ruce dojdou na místo a tělo je odtud neodtlačuje.
for (const sex of ['male', 'female']) for (const [name, shape] of Object.entries(SHAPES)) for (const arms of ['hips', 'crossed', 'behind']) {
  const brain = make(sex, { arms }, shape);
  const t0 = performance.now();
  brain.rig.setBones(new Map(Object.entries(brain.base)));
  const { pose, error } = solveArms(brain.rig, arms);
  const ms = performance.now() - t0;
  run(brain, 3);
  brain.rig.setBones(brain.pose, arms === 'behind');
  const push = Math.max(...armContacts(brain.rig));
  console.log(`${sex} ${name} ${arms}: odchylka ${(error * 100).toFixed(1)} cm, odtlačení ${push.toFixed(1)}°, ${ms.toFixed(0)} ms`);
  // Založené ruce ustoupí druhé paži, cíl zápěstí proto minou víc.
  assert.ok(error < (arms === 'crossed' ? 0.08 : 0.06) && push < 14, `${sex} ${name} ${arms}`);
  {
    const still = make(sex, { arms }, shape).rig;
    still.setBones(new Map(Object.entries({ ...brain.base, ...pose })), Number(arms === 'behind'));
    const deep = fingersInside(still);
    if (process.argv.includes('--detail')) console.log(`  prsty ${(deep * 100).toFixed(1)} cm`);
    if (arms === 'crossed') {
      const through = forearmsInside(still);
      if (process.argv.includes('--detail')) console.log(`  předloktí ${(through * 100).toFixed(1)} cm`);
      assert.ok(through < 0.012, `${sex} ${name}: předloktí se prolínají o ${(through * 100).toFixed(1)} cm`);
    }
    assert.ok(deep < 0.012, `${sex} ${name} ${arms}: prsty jsou ${(deep * 100).toFixed(1)} cm uvnitř`);
  }
  // Ruce za zády: lokty jsou u těla, pravá ruka drží levé předloktí a nic není zalomené.
  if (arms === 'behind') for (const f of ['l', 'r']) {
    const [wrist, bend] = [pose[`hand_${f}.flex`], pose[`hand_${f}.deviate`]];
    assert.ok(Math.abs(wrist) <= 18 && Math.abs(bend) <= 12, `${sex} ${name}: zalomené zápěstí ${f} (${wrist}, ${bend})`);
  }
  if (arms === 'behind') {
    // Měří se vypočtená póza v klidu, živá postava náhodně dýchá a přešlapuje.
    const rotate = brain.rig.joints.get('upperarm_r').dofs.find((d) => d.key === 'rotate');
    const extreme = new Map([['upperarm_r.rotate', -140]]);
    brain.rig.setBones(extreme, 1);
    assert.equal(brain.rig.value(extreme, 'upperarm_r', rotate), -110);
    brain.rig.setBones(extreme);
    assert.equal(brain.rig.value(extreme, 'upperarm_r', rotate), rotate.min);
    brain.rig.setBones(new Map(Object.entries({ ...brain.base, ...pose })), 1);
    const { size } = brain.rig.build, at = (joint) => new THREE.Vector3().setFromMatrixPosition(brain.rig.joints.get(joint).bone.matrixWorld);
    for (const f of ['l', 'r']) {
      const out = (Math.abs(at(`lowerarm_${f}`).x) - Math.abs(at(`upperarm_${f}`).x)) / size;
      assert.ok(out < 0.05, `${sex} ${name}: loket trčí do strany o ${(out * 100).toFixed(1)} cm`);
    }
    checkBehind(brain.rig, `${sex} ${name}`);
  }
}

// Za chůze se pánev natáčí pod spojenýma rukama. Sukně nesmí odtlačit každou jinam.
{
  const brain = make('female', { arms: 'behind', pace: 'slow', style: 'energetic', restlessness: 'calm' }, {
    age: 0.5, height: 0.03, fat: 0.75, muscle: 0.07, belly: 0.4, chest: 0.08, shoulders: -0.08, hips: 0.1, legs: -0.09, arms: -0.04,
  });
  brain.rig.clothRadius = 0.256; // úzká sukně až na zem
  run(brain, 2);
  checkBehind(brain.rig, 'sukně ve stoji');
  brain.walkTo(0, 4);
  for (let t = 0; t < 3; t += DT) {
    brain.update(DT);
    checkBehind(brain.rig, `sukně v chůzi ${t.toFixed(2)} s`, true);
  }
  assert.ok(brain.body.z > 1);
}

// Plynulost: každá hodnota chování projde chůzí, gestem i klidem bez trhnutí a s chodidly na zemi.
let failed = 0;
const only = process.argv[2]; // male nebo female: jen polovina, aby šly obě pustit najednou
const filter = process.argv[3]; // jen chování, v jejichž JSON je tento text (třeba stagger)
const cases = Object.entries(BEHAVIOR).flatMap(([key, { values }]) => Object.keys(values).slice(1).map((value) => ({ [key]: value })));
cases.push({ trouble: 'hobble', leg: 'right', posture: 'hunched', arms: 'behind', pace: 'fast' }, { trouble: 'stagger', arms: 'crossed', restlessness: 'nervous', activity: 'wander' }, { trouble: 'limp', pace: 'fast', arms: 'hips', activity: 'pace' });
for (const sex of ['male', 'female']) for (const [name, shape] of Object.entries(SHAPES)) for (const b of cases) {
  if ((only && only !== sex) || (filter && !JSON.stringify(b).includes(filter))) continue;
  const brain = make(sex, b, shape);
  const { rig } = brain;
  const goals = {};
  for (const f of ['l', 'r']) {
    const solve = brain.legs[f].solve.bind(brain.legs[f]);
    brain.legs[f].solve = (p, pq, target, pose) => { goals[f] = target; solve(p, pq, target, pose); };
  }
  run(brain, 1);
  order(brain, '4 kroky, otoč se, mávni, dřep, krok vlevo');
  const m = { jump: 0, where: '', tilt: 0, ankle: 0, com: 0 };
  let prev = null;
  for (let t = 0; t < 28; t += DT) {
    brain.update(DT);
    for (const f of ['l', 'r']) {
      const { bone } = rig.joints.get(`foot_${f}`);
      m.ankle = Math.max(m.ankle, new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).distanceTo(goals[f].pos) * 1000);
      m.tilt = Math.max(m.tilt, radToDeg(bone.getWorldQuaternion(new THREE.Quaternion()).angleTo(goals[f].quat)));
    }
    const now = new Map([...rig.joints].flatMap(([n, j]) => j.dofs.map((d) => [`${n}.${d.key}`, rig.value(rig.appliedPose, n, d)])));
    if (prev) for (const [k, v] of now) {
      assert.ok(Number.isFinite(v), k);
      const d = Math.abs(v - prev.get(k));
      if (d > m.jump) { m.jump = d; m.where = `${k}@${t.toFixed(2)}`; }
    }
    prev = now;
    const c = brain.center();
    if (!brain.move) m.com = Math.max(m.com, Math.hypot(brain.com.x - c.x, brain.com.z - c.z) * 1000);
  }
  const bad = m.tilt > 4 || m.ankle > 8 || m.com > 160 || m.jump > 14 / Math.sqrt(rig.build.size);
  if (bad) failed++;
  if (bad) console.log(`!! ${sex}, ${name}, ${JSON.stringify(b)}: kotník ${m.ankle.toFixed(1)} mm, chodidlo ${m.tilt.toFixed(1)}°, těžiště ${m.com.toFixed(0)} mm, skok ${m.jump.toFixed(1)}° (${m.where})`);
}
console.log(failed ? `${failed} problémů` : 'Chování v pořádku');
process.exitCode = failed ? 1 : 0;
