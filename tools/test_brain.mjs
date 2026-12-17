// Kontrola mozku bez prohlížeče: node tools/test_brain.mjs
// Přehraje každý pohyb na obou kostrách a změří, jestli chodidla drží, kde mají, a nic neposkakuje.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Brain } from '../src/brain/brain.js';
import { parseCommand } from '../src/brain/commands.js';
import { BodyShape } from '../src/shape/shape.js';
import { applyOrder, parseShape } from '../src/shape/adjectives.js';
import { parseGroom } from '../src/hair/words.js';
import { parseFace } from '../src/face/words.js';
import { FACE, FACE_KEYS } from '../src/face/face.js';
import { COLOR_MENU, parseColors } from '../src/color/colors.js';
import { GROOM_MENU, TRAIT_NOUN, emptyGroom, groomFor } from '../src/hair/styles.js';

globalThis.document ??= { querySelector: () => null };
const { Rig } = await import('../src/rig.js');

function loadRig(sex) {
  const buf = fs.readFileSync(new URL(`../public/models/body_${sex}_lod0.glb`, import.meta.url));
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)));
  const nodes = json.nodes.map((n) => {
    const o = new THREE.Bone();
    o.name = n.name;
    o.userData = n.extras ?? {};
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  json.nodes.forEach((n, i) => n.children?.forEach((c) => nodes[i].add(nodes[c])));
  const root = new THREE.Group();
  root.add(...json.scenes[0].nodes.map((i) => nodes[i]));
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  return new Rig(root, { geometry, skeleton: { bones: nodes }, matrixWorld: new THREE.Matrix4(), applyBoneTransform: (i, v) => v });
}

const check = (text, expected) => assert.deepEqual(
  parseCommand(text).orders.flatMap((o) => o.tasks.map((t) => [o.who, t.name ?? t.type, t.count ?? t.angle ?? null, t.side ?? t.dir ?? 0])), expected, text);
check('dřep', [['all', 'squat', 1, 0]]);
check('Muž: 3 dřepy a pak zamávej; žena krok vlevo', [['male', 'squat', 3, 0], ['male', 'wave', 1, 0], ['female', 'sidestep', 1, 1]]);
check('boxuj 2x', [['all', 'box', 2, 0]]);
check('krok', [['all', 'walk', 1, 1]]);
check('dva kroky dozadu', [['all', 'walk', 2, -1]]);
check('jdi', [['all', 'walk', null, 1]]);
check('otoč se o 90 stupňů doprava', [['all', 'turn', -90, 0]]);
check('čelem vzad', [['all', 'turn', 180, 0]]);
check('ukloň se', [['all', 'bow', 1, 0]]);
check('úklon vpravo', [['all', 'sideBend', 1, -1]]);
check('běž doleva, stůj', [['all', 'turn', 90, 0], ['all', 'walk', null, 1], ['all', 'stop', null, 0]]);
assert.deepEqual(parseCommand('blabla').unknown, ['blabla']);

const shape = (text, expected) => {
  const { orders, unknown } = parseShape(text);
  assert.deepEqual(unknown, [], text);
  const out = {};
  for (const o of orders) out[o.who ?? '-'] = applyOrder(out[o.who ?? '-'] ?? {}, o);
  assert.deepEqual(out, expected, text);
};
shape('menší', { '-': { height: -0.35 } });
shape('méně svalnatý', { '-': Object.fromEntries(Object.entries({ muscle: 0.8, shoulders: 0.35, chest: 0.3, belly: -0.2 }).map(([k, v]) => [k, (v / 0.8) * -0.35])) });
shape('silné paže', { '-': { muscle: 0.7 } });
shape('dlouhé nohy a ruce', { '-': { legs: 0.7, arms: 0.7 } });
shape('vysoká a štíhlá žena', { female: { height: 0.7, fat: -0.5, belly: -0.5, hips: -0.1 } });
shape('malý muž s velkým břichem, žena větší', { male: { height: -0.6, belly: 0.7 }, female: { height: 0.35 } });
shape('obézní', { '-': { fat: 1, belly: 0.8 } });
shape('muž a žena nejmenší', { all: { height: -1 } });
assert.deepEqual(parseShape('modrý').unknown, ['modrý']);

// Obličej
const face = (text, expected) => {
  const { orders, unknown } = parseFace(text);
  assert.deepEqual(unknown, [], text);
  const out = {};
  for (const o of orders) out[o.who ?? '-'] = applyOrder(out[o.who ?? '-'] ?? {}, o);
  assert.partialDeepStrictEqual(out, expected, text);
};
face('velké oči a uši', { '-': { eyeSize: 0.8, earSize: 0.9 } });
face('široký, dlouhý nos', { '-': { noseWidth: 0.9, noseLength: 0.9 } });
face('nos velký a široký, malé uši', { '-': { noseSize: 0.8, noseWidth: 0.9, earSize: -0.9 } });
face('muž orlí nos a výrazná brada, žena plné rty', { male: { noseHump: 0.9, chinForward: 0.7 }, female: { lips: 0.9 } });
face('oči blízko u sebe', { '-': { eyeSpacing: -0.9 } });
face('velký nos má muž', { male: { noseSize: 0.8 } });
face('menší nos', { '-': { noseLength: -0.35 } });
face('orlí nos, normální nos', { '-': { noseHump: 0, noseTip: 0 } });
face('tvar nosu špičatý', { '-': { noseBulb: -1 } });
face('kulatý', { '-': { headWidth: 0.6 } });
const eyeColor = (text) => parseFace(text).orders.filter((o) => o.color?.part === 'eyes').map((o) => [o.who, o.color.change('#808080')]);
assert.deepEqual(eyeColor('muž velké zelené oči, žena hnědooká'), [['male', '#5c7548'], ['female', '#5d3a1d']]);
assert.deepEqual(eyeColor('oči modré a velké, malý nos'), [[null, '#56809f']]);
assert.notDeepEqual(eyeColor('tmavě modré oči'), eyeColor('modré oči'));
face('velké zelené oči', { '-': { eyeSize: 0.8 } });
assert.deepEqual(eyeColor('tmavější oči'), eyeColor('tmavší oči'));
assert.equal(parseFace('plné červené rty').orders.at(-1).color.change(''), '#a81c22');
assert.deepEqual(parseFace('modrý nos').unknown, ['modrý']);
assert.deepEqual(parseFace('hranaté uši').unknown, ['hranaté']);
for (const { title, words, params } of FACE) for (const word of words) {
  const { orders, unknown } = parseFace(word);
  assert.ok(orders.length && !unknown.length, word);
  // Nabízené slovo musí hýbat něčím ze své části.
  assert.ok(orders.some((o) => params.some(([k]) => o.set[k] || o.add[k])) || title === 'Tvar hlavy', word);
}
assert.equal(FACE_KEYS.length, new Set(FACE_KEYS).size);
assert.deepEqual(applyOrder({ height: 1, noseHump: 1 }, { reset: true, set: {}, add: {} }), { noseHump: 1 });

// Účes a vousy: u každé věty stačí zkontrolovat vlastnosti, o které v ní jde.
const groom = (text, expected) => {
  const { orders, unknown } = parseGroom(text);
  assert.deepEqual(unknown, [], text);
  const out = {};
  for (const o of orders) out[o.who ?? '-'] = o.change(out[o.who ?? '-'] ?? emptyGroom());
  for (const [who, { hair = {}, beard = {}, ...rest }] of Object.entries(expected)) {
    assert.ok(out[who], `${text}: ${who}`);
    assert.partialDeepStrictEqual(out[who], { hair, beard, ...rest }, text);
  }
};
groom('dlouhé rovné blond vlasy', { '-': { hair: { length: 0.8, curl: 0, sides: 1 }, color: '#bf9c68' } });
groom('vlasy a vousy černé', { '-': { color: '#120f0e', beard: { join: true } } });
groom('krátké vlasy a plnovous, rezavé', { '-': { color: '#87451f', hair: { length: 0.28 }, beard: { chin: 0.42 } } });
for (const { key, shapes: kinds, traits } of GROOM_MENU) for (const word of [...kinds, ...traits.map(([t]) => `${t} ${TRAIT_NOUN[key]}`)]) {
  const { orders, unknown } = parseGroom(word);
  assert.deepEqual(unknown, [], word);
  assert.equal(orders.length, 1, word);
  const before = emptyGroom();
  const after = orders[0].change(before);
  // Slovo mění jen svou část: obočí nesmí přidat vlasy a naopak.
  for (const other of ['hair', 'beard', 'brow']) if (other !== key) assert.deepEqual(after[other], before[other], `${word}: ${other}`);
}
// Přídavné jméno mění míru, tvar zůstane.
groom('cop, delší vlasy', { '-': { hair: { tie: 'braid', length: 0.89 } } });
groom('plnovous, dlouhé vousy', { '-': { beard: { join: true, chin: 0.8 } } });
groom('rovné vlasy s ofinou', { '-': { hair: { fringe: 0.85, curl: 0 } } });
groom('plnovous a řídítka', { '-': { beard: { jaw: 0.34, tip: 'curled' } } });
groom('husté srostlé obočí', { '-': { brow: { join: 1, density: 0.85 } } });
groom('obočí tenčí', { '-': { brow: { density: 0.6 } } });
assert.equal(parseGroom('šedivé vousy').orders[0].beard, true);
assert.equal(parseGroom('vlasy a vousy černé').orders.at(-1).beard, false);
assert.equal(groomFor('female', parseGroom('plnovous').orders[0].change(emptyGroom())).beard.chin, 0);
groom('muž plešatý s dlouhým šedivým plnovousem, žena dlouhý zrzavý cop', {
  male: { hair: { crown: 'balding' }, beard: { chin: 0.8 }, color: '#8d8a86' }, female: { hair: { tie: 'braid', length: 0.8 }, beard: { chin: 0 } },
});
groom('knír a kozí bradka', { '-': { beard: { mustache: 0.35, chin: 0.4, jaw: 0 } } });
groom('nakroucený knír', { '-': { beard: { tip: 'curled' } } });
groom('vysoký culík', { '-': { hair: { tie: 'ponytail' } } });
groom('dlouhé vlasy s pěšinkou vpravo', { '-': { hair: { part: 'right', length: 0.8 } } });
groom('plnovous, bez vousů', { '-': { beard: { chin: 0, mustache: 0 } } });
groom('na ježka', { '-': { hair: { length: 0.13 } } });
groom('modré číro', { '-': { hair: { crown: 'mohawk' }, color: '#2456a8' } });
assert.deepEqual(parseGroom('hnusný').unknown, ['hnusný']);

// Barvy: kdo, která část a jaká barva.
const colored = (text, expected, unknown = []) => {
  const parsed = parseColors(text);
  assert.deepEqual(parsed.unknown, unknown, text);
  assert.deepEqual(parsed.orders.map((o) => [o.who, o.part, o.change('#808080')]), expected, text);
};
for (const { part, noun, words } of COLOR_MENU) for (const word of words) {
  const { orders, unknown } = parseColors(`${word} ${noun}`);
  assert.deepEqual([unknown, orders.map((o) => o.part)], [[], [part]], `${word} ${noun}`);
  assert.match(orders[0].change('#808080') ?? '#000000', /^#[0-9a-f]{6}$/, word);
  if (part === 'hair' && word !== 'původní') assert.deepEqual(parseGroom(word).unknown, [], word);
}
colored('snědá kůže a zelené oči', [[null, 'skin', '#85573a'], [null, 'eyes', '#5c7548']]);
colored('oči a vlasy černé, rty červené', [[null, 'eyes', '#1e130d'], [null, 'hair', '#120f0e'], [null, 'lips', '#a81c22']]);
colored('hnědé oči a vlasy', [[null, 'eyes', '#5d3a1d'], [null, 'hair', '#4a3020']]);
colored('černé vlasy modré oči', [[null, 'hair', '#120f0e'], [null, 'eyes', '#56809f']]);
colored('muž modré oči, žena zelené', [['male', 'eyes', '#56809f'], ['female', 'eyes', '#5c7548']]);
colored('opálená modrooká žena', [['female', 'skin', '#a06a45'], ['female', 'eyes', '#56809f']]);
colored('tmavě modré vlasy, původní rty', [[null, 'hair', '#152f63'], [null, 'lips', null]]);
colored('trochu tmavší pleť', [[null, 'skin', '#727272']]);
colored('blond', [[null, 'hair', '#bf9c68']]);
colored('modré oči má muž', [['male', 'eyes', '#56809f']]);
colored('modré', [], ['modré (čeho?)']);
colored('kostkovaná kůže', [], ['kostkovaná']);

const SHAPES = {
  původní: {}, obr: { height: 1, muscle: 1, shoulders: 1, chest: 1, legs: 1, arms: 1 },
  zavalitý: { height: -1, fat: 1, belly: 1, hips: 1, legs: -1, arms: -1 }, hubený: { height: 1, fat: -1, muscle: -1, belly: -1, legs: 1, hips: -1 },
};

const DT = 1 / 60;
const COMMANDS = ['', 'dřep', '2 dřepy', 'vyskoč', 'box', 'krok', 'krok dozadu', 'krok vlevo', '2 kroky vpravo', 'jdi', 'jdi dozadu', 'otoč se',
  'otoč se doleva', 'mávni', 'pokloň se', 'předklon', 'úklon vlevo', 'kývni', 'zavrť hlavou', 'pokrč rameny', 'rozhlédni se',
  'protáhni se', 'vzpaž', 'rozpaž', 'předpaž', 'na špičky', '5 kroků, vrať se'];
let failed = 0;
for (const sex of ['male', 'female']) for (const [shapeName, params] of Object.entries(SHAPES)) {
  console.log(`\n${sex}, ${shapeName}: příkaz | čas s | chyba kotníku mm | natočení chodidla ° | zanoření mm | skok kloubu °/snímek (kde) | těžiště mimo oporu mm | auto pata ° | pánev m | posun m`);
  for (const text of COMMANDS) {
    const rig = loadRig(sex);
    if (Object.keys(params).length) new BodyShape(rig, []).apply(params);
    const ballHeight = Object.fromEntries(['l', 'r'].map((f) => [f, rig.joints.get(`ball_${f}`).bone.matrixWorld.elements[13]]));
    const brain = new Brain();
    brain.setRig(rig);
    for (let i = 0; i < 60; i++) brain.update(DT);
    const start = { ...brain.body };
    const m = { ankle: 0, tilt: 0, sink: 0, jump: 0, where: '', com: 0, auto: 0, low: 9, high: 0 };
    let prev = null;
    let t = 0;
    const goals = {};
    for (const f of ['l', 'r']) {
      const solve = brain.legs[f].solve.bind(brain.legs[f]);
      brain.legs[f].solve = (p, pq, target, pose) => { goals[f] = target; solve(p, pq, target, pose); };
    }
    brain.command(parseCommand(text).orders.flatMap((o) => o.tasks));
    const limit = text ? 30 : 120;
    for (; t < limit; t += DT) {
      if (text.startsWith('jdi') && t > 5 && brain.move?.endless) brain.stop();
      brain.update(DT);
      for (const f of ['l', 'r']) {
        const at = new THREE.Vector3().setFromMatrixPosition(rig.joints.get(`foot_${f}`).bone.matrixWorld);
        const quat = rig.joints.get(`foot_${f}`).bone.getWorldQuaternion(new THREE.Quaternion());
        m.ankle = Math.max(m.ankle, at.distanceTo(goals[f].pos) * 1000);
        m.tilt = Math.max(m.tilt, THREE.MathUtils.radToDeg(quat.angleTo(goals[f].quat)));
        const ball = new THREE.Vector3().setFromMatrixPosition(rig.joints.get(`ball_${f}`).bone.matrixWorld);
        m.sink = Math.max(m.sink, (ballHeight[f] - ball.y) * 1000);
        m.auto = Math.max(m.auto, brain.feet[f].auto);
      }
      const now = new Map([...rig.joints].flatMap(([n, j]) => j.dofs.map((d) => [`${n}.${d.key}`, rig.value(brain.pose, n, d)])));
      if (prev) for (const [k, v] of now) {
        assert.ok(Number.isFinite(v), `${text}: ${k} není číslo`);
        const d = Math.abs(v - prev.get(k));
        if (d > m.jump) { m.jump = d; m.where = `${k}@${t.toFixed(2)}`; }
      }
      prev = now;
      const c = brain.center();
      if (!brain.move) m.com = Math.max(m.com, Math.hypot(brain.com.x - c.x, brain.com.z - c.z) * 1000);
      const h = new THREE.Vector3().setFromMatrixPosition(rig.joints.get('pelvis').bone.matrixWorld).y;
      m.low = Math.min(m.low, h);
      m.high = Math.max(m.high, h);
      if (text && !brain.busy && !brain.move) break;
    }
    const f = (n) => n.toFixed(1);
    const bad = m.ankle > 8 || m.jump > 14 / Math.sqrt(rig.build.size) || t >= 29.9 && text;
    if (bad) failed++;
    console.log(`${bad ? '!!' : 'ok'} ${(text || 'klid 2 min').padEnd(16)} | ${t.toFixed(1)} | ${f(m.ankle)} | ${f(m.tilt)} | ${f(m.sink)} | ${f(m.jump)} (${m.where}) | ${f(m.com)} | ${f(m.auto)} | ${m.low.toFixed(2)}–${m.high.toFixed(2)} | ${(brain.body.x - start.x).toFixed(2)}, ${(brain.body.z - start.z).toFixed(2)}, ${Math.round(THREE.MathUtils.radToDeg(brain.body.yaw - start.yaw))}°`);
  }
}
console.log(failed ? `\n${failed} problémů` : '\nVše v pořádku');
process.exitCode = failed ? 1 : 0;
