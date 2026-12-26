// Kontrola mozku bez prohlížeče: node tools/test_brain.mjs
// Přehraje každý pohyb na obou kostrách a změří, jestli chodidla drží, kde mají, a nic neposkakuje.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Brain } from '../src/brain/brain.js';
import { parseCommand } from '../src/brain/commands.js';
import { BodyShape, PARAMS } from '../src/shape/shape.js';
import { SHAPE_MENU } from '../src/shape/adjectives.js';
import { FACE, FACE_KEYS } from '../src/face/face.js';
import { COLOR_MENU } from '../src/color/colors.js';
import { GROOM_MENU, groomFor } from '../src/hair/styles.js';
import { describe, difference, hasTag, newCharacter, readDescription, toggleTag } from '../src/character/describe.js';
import { GROOM_ROWS } from '../src/character/numbers.js';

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

// Popis postavy. Slova znamenají konkrétní hodnoty, nikdy posun od současné.
const read = (text) => {
  const [{ character, unknown, unseen, guessed }, ...others] = readDescription(text);
  assert.deepEqual([unknown, unseen, guessed, others], [[], [], [], []], text);
  return character;
};
const shape = (text, expected) => assert.deepEqual(read(text).shape, expected, text);
shape('menší', { height: -0.3 });
shape('silné paže', { muscle: 0.7 });
shape('dlouhé nohy a ruce', { legs: 0.7, arms: 0.7 });
shape('vysoká a štíhlá', { height: 0.7, fat: -0.5, belly: -0.5, hips: -0.1 });
shape('trochu malá postava s velkým břichem', { height: -0.3, belly: 0.7 });
shape('nejmenší', { height: -1 });
shape('velké oči a uši', { eyeSize: 0.8, eyeOpen: 0.25, earSize: 0.9 });
shape('široké čelo', { foreheadWidth: 0.8 });
shape('vysoko posazené výrazné lícní kosti', { cheekHeight: 0.9, cheekbones: 0.9 });
shape('nízko posazené lícní kosti', { cheekHeight: -0.9 });
shape('oči blízko u sebe', { eyeSpacing: -0.9 });
shape('muž 190 cm', { height: 0.77 });
shape('není tlustý a nemá velký nos', {});
assert.equal(FACE_KEYS.length, new Set(FACE_KEYS).size);
const groom = (text, expected) => assert.partialDeepStrictEqual(read(text).groom, expected, text);
groom('cop, delší vlasy', { hair: { tie: 'braid', length: 0.65 } });
groom('husté srostlé obočí', { brow: { join: 1, density: 0.85 } });
groom('knír a kozí bradka', { beard: { mustache: 0.35, chin: 0.4, jaw: 0 } });
groom('řídítka a plnovous', { beard: { jaw: 0.34, tip: 'curled' } });
groom('zrzavé vlasy a černé vousy', { color: '#87451f' }); // společnou barvu určí vlasy
assert.equal(groomFor('female', read('plnovous').groom).beard.chin, 0);

// Volný text → ustálený popis.
const described = (text, expected) => assert.equal(describe(read(text)), expected, text);
for (const ordinary of ['', 'obyčejný člověk', 'průměrná postava, tělová kůže, přirozené rty, hnědé oči, krátké hnědé vlasy']) described(ordinary, '');
described('zavalitá, dlouhé nohy, orlí nos a velké uši, dlouhý zrzavý cop', 'Zavalitá postava, dlouhé nohy. Orlí nos, velké uši. Cop, dlouhé vlasy. Rezavé vlasy.');
described('štíhlá modrooká blond žena, mikádo, šířka nosu -20', 'Štíhlá postava. Šířka nosu −20. Mikádo. Modré oči, blond vlasy.');
described('kůže #123456, holá hlava, plnovous a řídítka', 'Holá hlava, plnovous, řídítka. Kůže #123456.');
described('nos velký a široký, malé uši', 'Velký široký nos, malé uši.');
described('žena s diamantovým obličejem a velkýma mandlovýma očima', 'Diamantový obličej, velké mandlové oči.');
described('dlouhé vlasy, ofina', 'Dlouhé vlasy, ofina.');
described('velká kulatá hlava', 'Velká hlava. Kulatý obličej.');
described('žena s modrýma očima a kouřovými očními stíny', 'Modré oči, kouřové oční stíny.');
const [makeup] = readDescription('Žena. Výrazné oční stíny.');
assert.deepEqual(makeup.unknown, []);
assert.deepEqual(makeup.character.shape, read('Žena').shape);
assert.equal(makeup.character.colors.shadowStrength, 95);
assert.ok(makeup.character.colors.shadow);
described('jemné oční stíny', 'Hnědé oční stíny, intenzita stínů 35 %.');
described('oční stíny #71482a, intenzita stínů 47 %', 'Oční stíny #71482a, intenzita stínů 47 %.');
described('hnědé oční stíny, bez očních stínů', '');
described('hnědé oční stíny, intenzita stínů 0 %', '');
described('oči a vlasy černé, rty červené', 'Černé oči, černé vlasy, červené rty.');
described('Vlasy má krátké, zrzavé a rozcuchané, nos dlouhý, rovný, oči šedé.', 'Dlouhý rovný nos. Rozcuchané vlasy. Šedé oči, rezavé vlasy.');
described('oci modre vlasy blond nos maly', 'Malý nos. Modré oči, blond vlasy.');
described('hubený jako lunt, oči černé jako uhel, dlouhý nos jako skoba, uši jako slon', 'Vychrtlá postava. Orlí dlouhý nos, velké uši. Černé oči.');
described('Není moc vysoký, nemá vousy ani vlasy.', 'Trochu nízká postava. Holá hlava.');
described('dlouhá bílá brada', 'Dlouhé vousy. Bílé vlasy.');
described('vlasy sahající do pasu, zapletené do copu, barva kaštanová', 'Cop, vlasy po pas. Kaštanové vlasy.');
described('zelený ork', 'Velmi svalnatá postava. Drsný obličej, plochý nos, široká čelist, špičaté uši. Holá hlava. Zelená kůže.');
described('Krásná černovlasá žena s modrýma očima jako nebe, tmavou pletí a smyslnými rty.', 'Trochu jemný obličej, plné rty, trochu výrazné lícní kosti. Tmavá kůže, modré oči, černé vlasy.');
described('Nízký, ale mohutný muž s býčí šíjí, zlomeným nosem a hustým černým strništěm', 'Statná nízká postava. Plochý nos, býčí krk. Strniště, husté vousy. Černé vlasy.');

// Co popis nepobral, to ohlásí a k ničemu jinému nepřiřadí.
const rest = (text) => { const [{ character, unknown, unseen, guessed }] = readDescription(text); return [describe(character), unknown, unseen, guessed.map(([typed]) => typed)]; };
assert.deepEqual(rest('kostkovaný nos'), ['', ['kostkovaný'], [], []]);
assert.deepEqual(rest('modré'), ['', ['modré (čeho?)'], [], []]);
assert.deepEqual(rest('hranaté uši'), ['', [], ['hranaté uši'], []]);
assert.deepEqual(rest('vysoký, nosí černý plášť a velký meč, jizva'), ['Vysoká postava.', [], ['černý plášť', 'velký meč', 'jizva'], []]);
assert.deepEqual(rest('kudrnté vlasy'), ['Kudrnaté vlasy.', [], [], ['kudrnté']]);
assert.deepEqual(readDescription('Muž: vysoký. Žena: malá, kostkovaný nos').map((p) => [p.who, p.character.shape, p.unknown]), [['male', { height: 0.7 }, []], ['female', { height: -0.6 }, ['kostkovaný']]]);

// Každá značka jde zapnout, popis ji zná a druhé kliknutí ji zruší.
const TAGS = [
  ...SHAPE_MENU.flatMap(({ noun, words }) => words.map((w) => (noun ? `${w} ${noun}` : w))), ...FACE.flatMap(({ words }) => words),
  ...GROOM_MENU.flatMap(({ noun, shapes: kinds, traits, details = [] }) => [...kinds, ...details, ...traits.map((w) => `${w} ${noun}`)]),
  ...COLOR_MENU.flatMap(({ noun, words }) => words.map((w) => `${w} ${noun}`)),
];
assert.equal(TAGS.length, new Set(TAGS).size);
for (const tag of TAGS) {
  const base = toggleTag(newCharacter(), tag);
  assert.ok(hasTag(base, tag), tag);
  assert.deepEqual(difference(read(describe(base)), base), [], tag);
  if (difference(base, newCharacter()).length) assert.ok(!hasTag(toggleTag(base, tag), tag), `${tag} vypnout`);
}
// Náhodné postavy ze značek i posuvníků: popis se musí přečíst zpátky na tutéž postavu.
let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const choose = (list) => list[Math.floor(random() * list.length)];
for (let i = 0; i < 1000; i++) {
  let c = newCharacter();
  for (let k = random() * 10; k > 0; k--) {
    const kind = random();
    const value = Math.round(random() * 100) / 100;
    if (kind < 0.75) c = toggleTag(c, choose(TAGS));
    else if (kind < 0.87) c = { ...c, shape: { ...c.shape, [choose([...PARAMS, ...FACE.flatMap((f) => f.params)])[0]]: value } };
    else c = { ...c, groom: choose(Object.values(GROOM_ROWS).flat())[3](c.groom, value) };
  }
  assert.deepEqual(difference(read(describe(c)), c), [], describe(c));
}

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
