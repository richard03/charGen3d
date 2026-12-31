// Kontrola mozku bez prohlížeče: node tools/test_brain.mjs
// Přehraje každý pohyb na obou kostrách a změří, jestli chodidla drží, kde mají, a nic neposkakuje.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadConfig, newCharacter, readDescription, saveConfig } from '../app/person.js';
import { armContacts } from '../packages/character/src/skeleton/contacts.js';
import { Brain } from '../packages/character/src/behavior/brain.js';
import { parseCommand } from '../packages/character/src/behavior/commands.js';
import { BodyShape, SHAPE_RANGES } from '../packages/character/src/body/shape.js';
import { SHAPE_MENU } from '../packages/character/src/body/adjectives.js';
import { appearance } from '../packages/character/src/body/age.js';
import { FACE, FACE_KEYS } from '../packages/character/src/face/face.js';
import { COLOR_MENU } from '../packages/character/src/colors.js';
import { GROOM_MENU, groomFor, groomSex } from '../packages/character/src/hair/styles.js';
import { describe, difference, hasTag, tagSex, toggleTag } from '../packages/character/src/text/describe.js';
import { GROOM_ROWS } from '../packages/character/src/text/numbers.js';

const { Rig } = await import('../packages/character/src/skeleton/rig.js');

function loadRig(sex) {
  const buf = fs.readFileSync(new URL(`../packages/character/src/body/models/body_${sex}_lod0.glb`, import.meta.url));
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
check('jdi doleva, stůj', [['all', 'turn', 90, 0], ['all', 'walk', null, 1], ['all', 'stop', null, 0]]);
for (const text of ['běž', 'běh', 'utíkej', 'rozběhni se', 'sprintuj']) assert.deepEqual(parseCommand(text).orders[0].tasks, [{ type: 'walk', dir: 1, count: undefined, run: true }], text);
check('běž doprava 5 kroků', [['all', 'turn', -90, 0], ['all', 'walk', 5, 1]]);
check('kotoul', [['all', 'roll', 1, 0]]);
check('dva kotouly vzad a skoč', [['all', 'roll', 2, 0], ['all', 'jump', 1, 0]]);
assert.equal(parseCommand('kotoul dozadu').orders[0].tasks[0].back, true);
assert.deepEqual(parseCommand('blabla').unknown, ['blabla']);

// Popis postavy. Slova znamenají konkrétní hodnoty, nikdy posun od současné.
const read = (text) => {
  const { character, unknown, unseen, guessed, dropped } = readDescription(text, 'male');
  assert.deepEqual([unknown, unseen, guessed, dropped], [[], [], [], []], text);
  return character;
};
const shape = (text, expected) => assert.deepEqual(read(text).shape, expected, text);
shape('menší', { height: -0.4 });
shape('silné paže', { muscle: 0.7 });
shape('dlouhé nohy a ruce', { legs: 0.7, arms: 0.7 });
shape('vysoká a štíhlá', { height: 0.7, fat: -0.5, belly: -0.5, hips: -0.1 });
shape('trochu malá postava s velkým břichem', { height: -0.4, belly: 0.7 });
shape('nejmenší', { height: -1 });
shape('velké oči a uši', { eyeSize: 0.8, earSize: 0.9 });
shape('široké čelo', { foreheadWidth: 0.8 });
shape('vysoko posazené výrazné lícní kosti', { cheekHeight: 0.9, cheekbones: 0.9 });
shape('nízko posazené lícní kosti', { cheekHeight: -0.9 });
shape('oči blízko u sebe', { eyeSpacing: -0.9 });
shape('muž 190 cm', { height: 0.73 }); // vůči průměrnému muži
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
described('štíhlá modrooká blond žena, mikádo, šířka nosu -20', 'Štíhlá postava. Mikádo. Modré oči, blond vlasy.');
described('kůže #123456, holá hlava, plnovous a řídítka', 'Holá hlava, plnovous, řídítka. Tmavě modrá kůže.');
described('nos velký a široký, malé uši', 'Velký a široký nos, malé uši.');
described('velká kulatá hlava', 'Velká hlava. Kulatý obličej.');
described('oči a vlasy černé, rty červené', 'Černé oči, černé vlasy, červené rty.');
described('Vlasy má krátké, zrzavé a rozcuchané, nos dlouhý, rovný, oči šedé.', 'Dlouhý a rovný nos. Rozcuchané vlasy. Šedé oči, rezavé vlasy.');
described('oci modre vlasy blond nos maly', 'Malý nos. Modré oči, blond vlasy.');
described('hubený jako lunt, oči černé jako uhel, dlouhý nos jako skoba, uši jako slon', 'Vychrtlá postava. Dlouhý orlí nos, velké uši. Černé oči.');
described('Není moc vysoký, nemá vousy ani vlasy.', 'Malá postava. Holá hlava.');
described('dlouhá bílá brada', 'Dlouhé vousy. Bílé vlasy.');
described('vlasy sahající do pasu, zapletené do copu, barva kaštanová', 'Cop, vlasy po pas. Kaštanové vlasy.');
described('zelený ork', 'Svalnatá postava. Drsný obličej, plochý nos, široká čelist, špičaté uši. Holá hlava. Zelená kůže.');
described('Krásná černovlasá žena s modrýma očima jako nebe, tmavou pletí a smyslnými rty.', 'Jemný obličej, plné rty, výrazné lícní kosti. Tmavá kůže, modré oči, černé vlasy.');
described('Nízký, ale mohutný muž s býčí šíjí, zlomeným nosem a hustým černým strništěm', 'Mohutná a nízká postava, býčí krk. Plochý nos. Dvoudenní strniště, husté vousy. Černé vlasy.');

// Co popis nepobral, to ohlásí a k ničemu jinému nepřiřadí.
const rest = (text) => { const { character, unknown, unseen, guessed } = readDescription(text, 'male'); return [describe(character), unknown, unseen, guessed.map(([typed]) => typed)]; };
assert.deepEqual(rest('kostkovaný nos'), ['', ['kostkovaný'], [], []]);
assert.deepEqual(rest('modré'), ['', ['modré (čeho?)'], [], []]);
assert.deepEqual(rest('hranaté uši'), ['', [], ['hranaté uši'], []]);
const cloaked = 'vysoký, nosí černý plášť a velký meč, tetování';
assert.deepEqual(rest(cloaked), ['Vysoká postava.', [], ['velký meč', 'tetování'], []]);
assert.equal(readDescription(cloaked, 'male').character.outfit.find(g => g.item === 'cape')?.color, '#292728');
assert.deepEqual(rest('kudrnté vlasy'), ['Kudrnaté vlasy.', [], [], ['kudrnté']]);

// Muž, nebo žena: slova, rod přídavných jmen, účes. Když text nic neprozradí, zůstane dosavadní pohlaví.
const sexOf = (text, before = 'male') => readDescription(text, before).sex;
for (const [text, sex] of [
  ['vysoký muž', 'male'], ['stařenka s holí', 'female'], ['Žena. Štíhlá postava.', 'female'], ['žena, která vypadá jako muž', 'female'],
  ['rytíř', 'male'], ['elfka', 'female'], ['Měla dlouhé vlasy.', 'female'], ['vysoká, hubená', 'female'], ['není moc vysoký', 'male'],
  ['modrooká', 'female'], ['dva culíky', 'female'], ['knír', 'male'], ['kouty', 'male'], ['Muž.', 'male'],
]) assert.equal(sexOf(text, sex === 'male' ? 'female' : 'male'), sex, text);
assert.equal(sexOf('dlouhý nos', 'female'), 'female'); // „dlouhý“ patří nosu, ne postavě
assert.equal(sexOf('velká brada', 'male'), 'male');
// Co patří druhému pohlaví, se odebere a ohlásí.
const woman = readDescription('žena s plnovousem a culíkem', 'male');
assert.deepEqual([woman.sex, woman.character.groom.beard.chin, woman.character.groom.hair.tie, woman.dropped], ['female', 0, 'ponytail', ['Vousy má jen muž.']]);
assert.equal(readDescription('muž s copem', 'male').character.groom.hair.tie, 'braid'); // cop, culík i drdol může mít i muž
const man = readDescription('muž s dvěma culíky a knírem', 'female');
assert.deepEqual([man.sex, man.character.groom.hair.tie, man.character.groom.beard.mustache, man.dropped], ['male', 'none', 0.35, ['Dva culíky a cop kolem hlavy má jen žena.']]);
assert.deepEqual(readDescription('žena s kouty', 'female').dropped, ['Kouty, pleš a tonzuru má jen muž.']);
assert.equal(describe(readDescription('muž s dvěma culíky', 'male').character), 'Rozpuštěné vlasy.');
assert.equal(readDescription('stařenka 165 cm', 'male').character.shape.height ?? 0, 0); // průměrná výška ženy

// Každá značka jde zapnout, popis ji zná a druhé kliknutí ji zruší.
const TAGS = [
  ...SHAPE_MENU.flatMap(({ noun, words }) => words.map((w) => (noun ? `${w} ${noun}` : w))), ...FACE.flatMap(({ words }) => words),
  ...GROOM_MENU.flatMap(({ noun, shapes: kinds, traits, details = [] }) => [...kinds, ...details, ...traits.map((w) => `${w} ${noun}`)]),
  ...COLOR_MENU.flatMap(({ noun, words }) => words.map((w) => `${w} ${noun}`)),
];
assert.equal(TAGS.length, new Set(TAGS).size);
for (const tag of TAGS) {
  const base = toggleTag(newCharacter(tagSex(tag)), tag);
  assert.ok(hasTag(base, tag), tag);
  assert.deepEqual(difference(read(describe(base)), base), [], tag);
  if (difference(base, newCharacter()).length) assert.ok(!hasTag(toggleTag(base, tag), tag), `${tag} vypnout`);
}
// Náhodné postavy ze značek i posuvníků: slovní popis je čitelný a JSON uchová každý parametr.
let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const choose = (list) => list[Math.floor(random() * list.length)];
const sliders = [...SHAPE_RANGES];
for (let i = 0; i < 1000; i++) {
  let c = newCharacter();
  for (let k = random() * 10; k > 0; k--) {
    const kind = random();
    const value = Math.round(random() * 100) / 100;
    if (kind < 0.75) c = toggleTag(c, choose(TAGS));
    else if (kind < 0.87) {
      const [key, { min, max }] = choose(sliders);
      c = { ...c, shape: { ...c.shape, [key]: Math.round((min + value * (max - min)) * 100) / 100 } };
    } else c = { ...c, groom: choose(Object.values(GROOM_ROWS).flat())[3](c.groom, value) };
  }
  const sex = groomSex(c.groom) ?? choose(['male', 'female']);
  c = { ...c, groom: groomFor(sex, c.groom) };
  const words = describe(c);
  assert.doesNotMatch(words.replace(/\b\d+ let\b/, ''), /[0-9#+−]/); // čísla jen u věku
  const named = readDescription(`${sex === 'male' ? 'Muž' : 'Žena'}. ${words}`, sex === 'male' ? 'female' : 'male');
  assert.equal(named.sex, sex, words);
  assert.deepEqual(named.unknown, [], words);
  const restored = loadConfig(saveConfig(sex, c)).character;
  assert.deepEqual(restored, { ...c, shape: { ...Object.fromEntries(Object.keys(restored.shape).map(k => [k, 0])), ...c.shape } }, words);
}

// Vrásky nemají posuvník, z věku se ale musí dostat až k barvení kůže (bez hodnoty by zčernala).
for (const age of [undefined, 1]) {
  const shape = new BodyShape(loadRig('male'), []);
  const wrinkles = appearance({ age }, 'male').creases;
  assert.equal(shape.params.creases, 0);
  shape.apply({ age, ...appearance({ age }, 'male') });
  assert.ok(Number.isFinite(wrinkles) && shape.params.creases === wrinkles);
}

// Obě předloktí u objemnější postavy. Korekce nesmí přepsat zadanou pózu.
for (const sex of ['male', 'female']) {
  const rig = loadRig(sex);
  new BodyShape(rig, []).apply({ hips: 1, fat: 1 });
  const pose = new Map([['upperarm_l.abduct', 0], ['upperarm_r.abduct', 0]]);
  rig.setBones(pose);
  const before = armContacts(rig);
  rig.apply(pose);
  armContacts(rig).forEach((angle, i) => {
    assert.ok(before[i] > 5 && angle < before[i] * 0.2, sex);
  });
  assert.deepEqual([...pose.values()], [0, 0]);
}

const SHAPES = {
  původní: {}, obr: { height: 1, muscle: 1, shoulders: 1, chest: 1, legs: 1, arms: 1 },
  zavalitý: { height: -1, fat: 1, belly: 1, hips: 1, legs: -1, arms: -1 }, hubený: { height: 1, fat: -1, muscle: -1, belly: -1, legs: 1, hips: -1 },
};

const DT = 1 / 60;

{
  const settle = (brain) => {
    for (let i = 0; i < 1800 && (brain.busy || brain.move); i++) brain.update(DT);
    assert.ok(!brain.busy && !brain.move, 'Chůze k cíli skončila');
  };
  const brain = new Brain({ x: 1, z: -2 });
  brain.setRig(loadRig('female'));
  brain.walkTo(-1.3, -3.1);
  settle(brain);
  assert.ok(Math.hypot(brain.body.x + 1.3, brain.body.z + 3.1) < 0.02, 'Postava došla k prvnímu cíli');

  brain.walkTo(-1.3, 3.1);
  for (let i = 0; i < 150; i++) brain.update(DT);
  brain.walkTo(0.7, -2.4);
  settle(brain);
  assert.ok(Math.hypot(brain.body.x - 0.7, brain.body.z + 2.4) < 0.02, 'Nové kliknutí přesměrovalo chůzi');

  const blocked = new Brain({ isBlocked: (_, z) => z > 1 });
  blocked.setRig(loadRig('male'));
  blocked.walkTo(0, 3);
  settle(blocked);
  assert.ok(blocked.body.z > 0.3 && blocked.body.z <= 1, 'Postava zastavila před překážkou');

  const brisk = new Brain();
  brisk.setRig(loadRig('male'));
  brisk.walkTo(0, -4);
  let time = 0;
  for (; time < 10 && (brisk.busy || brisk.move); time += DT) brisk.update(DT);
  assert.ok(time < 4 && Math.hypot(brisk.body.x, brisk.body.z + 4) < 0.02, `Svižná chůze skončila v cíli ${time}`);
}

// Jeden krok je svižný a chůze odpovídá měření chodců: noha dopadá skoro natažená, v opoře se narovná a ve švihu ohne.
for (const sex of ['male', 'female']) {
  const make = (tasks) => { const b = new Brain(); b.setRig(loadRig(sex)); for (let i = 0; i < 60; i++) b.update(DT); b.command(tasks); return b; };
  const one = make([{ type: 'walk', dir: 1, count: 1 }]);
  let time = 0;
  for (; time < 5 && (one.busy || one.move); time += DT) one.update(DT);
  assert.ok(time > 0.7 && time < 1.1 && one.body.z > 0.4, `${sex}: krok dopředu ${time.toFixed(2)} s, ${one.body.z.toFixed(2)} m`);
  const walker = make([{ type: 'walk', dir: 1 }]);
  for (let i = 0; i < 150; i++) walker.update(DT);
  const knee = { land: 0, stand: 0, swing: 0 }, from = walker.body.z;
  for (let i = 0; i < 180; i++) {
    walker.update(DT);
    const { cur, t } = walker.move, u = t / cur.time, stand = walker.pose.get(`calf_${cur.f === 'l' ? 'r' : 'l'}.flex`), swing = walker.pose.get(`calf_${cur.f}.flex`);
    if (u > 0.95) knee.land = Math.max(knee.land, swing);
    if (u > 0.55 && u < 0.75) knee.stand = Math.max(knee.stand, stand);
    knee.swing = Math.max(knee.swing, swing);
  }
  const speed = (walker.body.z - from) / 3;
  assert.ok(knee.land < 18 && knee.stand < 14 && knee.swing > 48 && speed > 1.05 && speed < 1.35, `${sex}: chůze ${JSON.stringify(knee)} ${speed.toFixed(2)} m/s`);
}

// Při vykročení s otočením jde noha skoro přímo a stojnou jen těsně mine, neopisuje kolem ní široký oblouk.
for (const angle of [45, 90, 120, 135, 150, -150, 179, -179]) {
  const brain = new Brain();
  brain.setRig(loadRig('male'));
  for (let i = 0; i < 60; i++) brain.update(DT);
  brain.walkTo(4 * Math.sin(angle * Math.PI / 180), 4 * Math.cos(angle * Math.PI / 180));
  let step = null, from = null, count = 0;
  for (let t = 0; t < 10 && count < 4; t += DT) {
    const before = { l: { ...brain.feet.l }, r: { ...brain.feet.r } };
    brain.update(DT);
    if (!brain.move) continue;
    const { cur } = brain.move;
    if (cur !== step) { step = cur; from = before[cur.f]; count++; }
    const foot = brain.feet[cur.f], stand = brain.feet[cur.f === 'l' ? 'r' : 'l'], length = Math.hypot(cur.x - from.x, cur.z - from.z);
    const aside = Math.abs((foot.x - from.x) * (cur.z - from.z) - (foot.z - from.z) * (cur.x - from.x)) / length;
    assert.ok(aside < 0.2, `otočení ${angle}°, krok ${count}: noha zanáší ${(100 * aside).toFixed(0)} cm do strany`);
    assert.ok(Math.hypot(foot.x - stand.x, foot.z - stand.z) > 0.1, `otočení ${angle}°, krok ${count}: noha naráží do stojné`);
  }
  assert.equal(count, 4, `otočení ${angle}°: postava nevykročila`);
}
// Otočení na místě zvládne jedním krokem, před chůzí se otočí při vykročení. Špička stojné nohy přitom neklouže.
for (const sex of ['male', 'female']) for (const params of Object.values(SHAPES)) for (const angle of [30, -90, 135, 180, -180]) {
  for (const way of ['turn', 'walk', 'near', 'home']) {
    const rig = loadRig(sex);
    if (Object.keys(params).length) new BodyShape(rig, []).apply(params);
    const brain = new Brain();
    brain.setRig(rig);
    for (let i = 0; i < 60; i++) brain.update(DT);
    const label = `${way} ${angle}° ${sex} ${JSON.stringify(params)}`;
    const a = angle * Math.PI / 180;
    const far = way === 'near' ? 0.35 : 3;
    const goal = { x: Math.sin(a) * far, z: Math.cos(a) * far };
    if (way === 'turn') brain.command([{ type: 'turn', angle }]);
    else if (way === 'home') { Object.assign(brain.home, { ...goal, yaw: 1 }); brain.command([{ type: 'home' }]); } else brain.walkTo(goal.x, goal.z);
    const falls = new Set();
    const toes = {};
    let slip = 0, facing = null, before = brain.body.yaw, over = 0;
    for (let t = 0; t < 15 && (brain.busy || brain.move); t += DT) {
      brain.update(DT);
      if (brain.move) falls.add(brain.move.cur);
      if (Math.abs(brain.body.yaw - a) < 0.09) facing ??= falls.size;
      over = Math.max(over, Math.abs(brain.body.yaw - before));
      before = brain.body.yaw;
      for (const f of ['l', 'r']) {
        const planted = brain.feet[f].y === 0 && brain.feet[f].pitch > -1 && brain.move?.cur?.f !== f; // po došlapu na patu je špička ještě ve vzduchu
        const at = new THREE.Vector3().setFromMatrixPosition(rig.joints.get(`ball_${f}`).bone.matrixWorld);
        if (planted && toes[f]) slip = Math.max(slip, Math.hypot(at.x - toes[f].x, at.z - toes[f].z) * 1000);
        toes[f] = planted ? toes[f] ?? at : null;
      }
    }
    assert.ok(!brain.busy && !brain.move, `${label}: dokončeno`);
    assert.ok(slip < 15, `${label}: špička klouže ${slip.toFixed(1)} mm`);
    assert.ok(over < 0.16, `${label}: moc rychlé otočení ${over}`);
    if (way === 'turn') {
      assert.equal(falls.size, 1, label);
      assert.ok(Math.abs(brain.body.yaw - a) < 1e-6 && Math.hypot(brain.body.x, brain.body.z) < 0.5, label);
    } else {
      assert.ok(Math.hypot(brain.body.x - goal.x, brain.body.z - goal.z) < 0.05, `${label}: cíl ${brain.body.x}, ${brain.body.z}`);
      if (way === 'walk') assert.ok(facing <= 3, `${label}: otočil se až ${facing}. krokem`);
    }
  }
}

const COMMANDS = ['', 'dřep', '2 dřepy', 'vyskoč', 'box', 'krok', 'krok dozadu', 'krok vlevo', '2 kroky vpravo', 'jdi', 'jdi dozadu', 'otoč se',
  'otoč se doleva', 'otoč se dokola', 'jdi doleva', 'mávni', 'pokloň se', 'předklon', 'úklon vlevo', 'kývni', 'zavrť hlavou', 'pokrč rameny', 'rozhlédni se',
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
      const now = new Map([...rig.joints].flatMap(([n, j]) => j.dofs.map((d) => [`${n}.${d.key}`, rig.value(rig.appliedPose, n, d)])));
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
    const bad = m.sink > 12 || m.tilt > 4 || m.com > 160 || m.ankle > 8 || m.jump > 14 / Math.sqrt(rig.build.size) || t >= 29.9 && text;
    if (bad) failed++;
    console.log(`${bad ? '!!' : 'ok'} ${(text || 'klid 2 min').padEnd(16)} | ${t.toFixed(1)} | ${f(m.ankle)} | ${f(m.tilt)} | ${f(m.sink)} | ${f(m.jump)} (${m.where}) | ${f(m.com)} | ${f(m.auto)} | ${m.low.toFixed(2)}–${m.high.toFixed(2)} | ${(brain.body.x - start.x).toFixed(2)}, ${(brain.body.z - start.z).toFixed(2)}, ${Math.round(THREE.MathUtils.radToDeg(brain.body.yaw - start.yaw))}°`);
  }
}
console.log(failed ? `\n${failed} problémů` : '\nVše v pořádku');
process.exitCode = failed ? 1 : 0;
