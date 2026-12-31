import { ageOf, yearsOf, appearance } from '../packages/character/src/body/age.js';
import assert from 'node:assert/strict';
import { completeCharacter, randomCharacter, randomDescription, randomFace } from '@chargen/generators';
import { SCARS, randomBodyColors } from '../generators/body-colors.js';
import { takeBody, yearsWord } from '../generators/body.js';
import { FACE_FEATURES } from '../generators/face.js';
import { hairColorWord } from '../generators/hair-colors.js';
import { hairWords, isBald } from '../generators/hair.js';
import { choose, shuffled } from '../generators/random.js';
import { collector, degreed, lean, meaning } from '../generators/words.js';
import { loadConfig, loadText, readDescription, saveConfig, saveText } from '../app/person.js';
import { historyOf } from '../app/files.js';
import { HIDDEN, describe, difference, hasTag, ladder, toggleTag } from '../packages/character/src/text/describe.js';
import { PICK_MENU, pick, picked } from '../packages/character/src/text/menu.js';
import { readOps } from '../packages/character/src/text/read.js';
import { inside, sampleIn } from '../packages/character/src/text/regions.js';
import { detailWeight, shapeValue } from '../packages/character/src/body/shape.js';
import { FACE, FaceShape, FACE_PARAMS, FACE_KEYS } from '../packages/character/src/face/face.js';
import { SHAPE_MENU } from '../packages/character/src/body/adjectives.js';
import { Flesh } from '../packages/character/src/body/flesh.js';
import { FaceMotion } from '../packages/character/src/face/life.js';

// Detail zůstane u očí, rtů a nosu. Záda snesou větší zjednodušení než kloub.
const priority = (x, y) => detailWeight(x, y, 0.01, 0.031, 1, 0, 1);
assert.ok(priority(0.031, 0) > priority(0.056, 0.04));
assert.ok(priority(0, -0.069) > 1);
assert.ok(priority(0, -0.032) > 1);
assert.ok(detailWeight(0, -0.3, -0.15, 0.031, 0, 1, -1) < 1);
assert.ok(detailWeight(0.2, -0.3, 0, 0.031, 0, 0, -1, 1) > 1);

// Po zmírnění extrémů musí mít každý krok posuvníku stále účinek.
for (const [key,,,min = -1] of FACE_PARAMS) {
  assert.equal(shapeValue(key, 0), 0);
  for (let i = min * 100; i < 100; i++) {
    assert.ok(shapeValue(key, i / 100) < shapeValue(key, (i + 1) / 100), key);
  }
}
assert.ok(Math.abs(shapeValue('cheeks', 1) - 0.85) < 1e-8);
assert.equal(shapeValue('cheeks', -1), -1);
assert.ok(shapeValue('mouthWidth', 1) < 0.55);

const model = new FaceShape({ x: 0.031, z: 0.1 }, -0.034);
// Tvar očí mění oblouk, ale ne výšku uprostřed ani vzdálenost víčka od středu oka.
function lidHeight(eyeShape, dx, y) {
  model.set({ ...Object.fromEntries(FACE_PARAMS.map(([key]) => [key, 0])), eyeShape });
  const move = [];
  model.skin(0.031 + dx, y, 0.109, move);
  assert.ok(Math.abs(Math.hypot(y + move[1], 0.009 + move[2]) - Math.hypot(y, 0.009)) < 1e-9);
  return Math.abs(y + move[1]);
}
for (const y of [-0.004, 0.004]) {
  assert.equal(lidHeight(-1, 0, y), lidHeight(1, 0, y));
  assert.ok(lidHeight(-1, 0.008, y) < lidHeight(1, 0.008, y));
}
assert.ok(readDescription('Mandlové oči.', 'female').character.shape.eyeShape < 0);
assert.ok(readDescription('Kulaté oči.', 'male').character.shape.eyeShape > 0);

const offset = (params, x, y) => {
  model.set({ ...Object.fromEntries(FACE_PARAMS.map(([key]) => [key, 0])), ...params });
  const result = [];
  model.features(x, y, 0.12, result);
  assert.ok(result.every(Number.isFinite));
  return result[0];
};
assert.ok(offset({ eyeSpacing: 1 }, 0.027, -0.071) > offset({ eyeSpacing: -1 }, 0.027, -0.071));
// Koutek úst posouvá jen šířka úst; čelist, tváře ani stáří ústa nerozšíří.
for (const params of [{ jawWidth: 1 }, { cheeks: 1 }, { age: 1 }]) {
  assert.ok(Math.abs(offset(params, 0.0265, -0.071)) < 0.0005, `koutek se posunul: ${JSON.stringify(params)}`);
}
assert.ok(offset({ mouthWidth: 1 }, 0.0265, -0.071) > 0.005);
assert.ok(offset({ mouthWidth: -1 }, 0.0265, -0.071) > -0.0055, 'malá ústa zůstanou v mezích anatomie');
assert.ok(offset({ jawWidth: 1 }, 0.027, -0.071) > offset({ jawWidth: -1 }, 0.027, -0.071));
assert.ok(offset({ cheekbones: 1, cheeks: 1 }, 0.056, -0.023) < offset({ cheekbones: 1 }, 0.056, -0.023));
const tissue = Object.create(Flesh.prototype);
tissue.body = { sex: 'male' };
tissue.setShape({ muscle: 1 });
const firm = tissue.frequency;
tissue.setShape({ fat: 1, hips: 1 });
assert.ok(tissue.frequency < firm && tissue.damping > 1 && tissue.amount.glutes > 0.9);

assert.equal(loadText('Žena. Plné tváře.').character.shape.cheeks, 0.9);
// Stupně jen viditelně odlišné: samotné slovo, pak nanejvýš silnější tvar a doraz. Slabší stupně a druhý stupeň
// („trochu svalnatá“, „hranatější obličej“) popis nepoužívá; každý další stupeň se od předchozího liší aspoň o 0,2.
for (const words of [...SHAPE_MENU.map((m) => m.words.map((w) => (m.noun ? `${w} ${m.noun}` : w))), ...FACE.map((f) => f.words)]) {
  for (const text of words.filter((w) => !/^průměrn/.test(w))) {
    const steps = ladder(text);
    assert.equal(steps[0].text, text);
    const base = readDescription(`Žena. ${text}.`, 'female').character.shape;
    const key = Object.keys(base).reduce((a, b) => (Math.abs(base[b]) > Math.abs(base[a]) ? b : a));
    const values = steps.map((s) => readDescription(`Žena. ${s.text}.`, 'female').character.shape[key] * Math.sign(base[key]));
    for (let i = 1; i < values.length; i++) assert.ok(values[i] > values[i - 1] + 0.19 && values[0] > 0, `${text}: ${values}`);
    for (const { text: step } of steps.slice(1)) assert.match(step, /(^| )(velmi|výrazně|extrémně) /, step);
  }
}
// Výrazy o stejné části se spojí a stupně se neopakují.
const sample = readDescription('Muž. 33 let, vychrtlá postava, velmi úzká ramena, velmi úzké boky, velmi dlouhé ruce. Srdčitý obličej, '
  + 'vyklenuté vysoké čelo, přivřené zapadlé oči, oči daleko od sebe, dlouhý široký nos, koutky dolů, malá ústa, vystouplá brada, lehce býčí krk.', 'male').character;
const told = describe(sample);
assert.match(told, /hodně /, told); // „velmi … , hodně … , velmi …“
assert.match(told, /(?<!lehce |trochu |výrazně )býčí krk/); // býčí šíje nemá stupně
// Jemné rozdíly popis zaokrouhlí na slovo, kterému jsou nejblíž, nebo je vynechá.
const fine = describe(readDescription('Muž. Trochu svalnatá postava, nepatrně dlouhé ruce. Hranatější obličej, trochu přivřené oči, trochu ustupující brada.', 'male').character);
assert.doesNotMatch(fine, /nepatrně|lehce|trochu|mírně|delší|hranatější/, fine);
assert.match(fine, /přivřené oči/, fine);
for (const text of ['lehce býčí krk', 'trochu býčí šíje', 'výrazně býčí krk', 'býčí šíje']) {
  assert.deepEqual(readDescription(`Muž. ${text}.`, 'male').character.shape, { neckWidth: 1, neckLength: -0.35 }, text);
}
assert.deepEqual(ladder('býčí krk').map((s) => s.text), ['býčí krk']);
// Přirovnání ke zvířeti, věci nebo bytosti platí vždy celá, stupeň je nezmění.
for (const text of ['labutí krk', 'koňský obličej', 'kočičí oči', 'soví oči', 'psí oči', 'žabí oči', 'supí nos', 'bramborový nos', 'boxerský nos',
  'sloní uši', 'elfí uši', 'žabí ústa', 'pivní břicho', 'vosí pas', 'medvědí ramena', 'sudovitý hrudník', 'andělský obličej', 'mandlové oči']) {
  const plain = readDescription(`Muž. ${text}.`, 'male').character.shape;
  assert.ok(Object.keys(plain).length, text);
  for (const degree of ['lehce', 'trochu', 'velmi']) assert.deepEqual(readDescription(`Muž. ${degree} ${text}.`, 'male').character.shape, plain, `${degree} ${text}`);
}
assert.deepEqual(ladder('labutí krk').map((s) => s.text), ['labutí krk']);
assert.deepEqual(readDescription('Muž. Tlustý labutí krk.', 'male').clash, ['Tlustý krk']);
assert.equal(describe(readDescription('Muž. Býčí šíje.', 'male').character), 'Býčí krk.');
assert.doesNotMatch(describe(readDescription('Muž. Šířka krku 60.', 'male').character), /býčí/);
assert.deepEqual(readDescription('Muž. Dlouhý býčí krk.', 'male').clash, ['Dlouhý krk']);
assert.deepEqual(readDescription('Muž. Býčí krk, dlouhý krk.', 'male').clash, ['Býčí krk']);
assert.match(told, /přivřené a zapadlé oči daleko od sebe|zapadlé a přivřené oči daleko od sebe/, told);
assert.equal(told.match(/ oči/g).length, 1, told);
assert.deepEqual(difference(readDescription(`Muž. ${told}`, 'male').character, sample).filter((k) => !HIDDEN.includes(k) && k !== 'clothes.outfit'), [], told);
let seed = 59;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
// Postava s mnoha výraznými rysy poskládaná ze slov, aby popis musel zvládnout co nejvíc kombinací.
function worded(sex) {
  const found = collector();
  takeBody(sex, random, found);
  const fuller = found.words.some((text) => (meaning(text).set.fat ?? 0) >= 0.25); // tuk už rozšiřuje tváře sám
  for (const group of FACE_FEATURES) for (const text of shuffled(group, random)) {
    if (fuller && (meaning(text).set.cheeks ?? 0) > 0) continue;
    if (random() < 0.3 * lean(text, sex)) found.take(degreed(text, random));
  }
  const face = [['', '', '', sex === 'male' ? 'výrazně maskulinní obličej' : 'výrazně femininní obličej'], ['', '', 'levá tvář výš', 'pravá tvář výš'], ['', '', '', '', ...SCARS]].map((list) => choose(list, random));
  const hair = hairWords(sex, random);
  const words = [sex === 'male' ? 'Muž' : 'Žena', ...found.words, ...face, yearsWord(random), ...hair, hairColorWord(random, isBald(hair[0]))];
  const { character } = readDescription(words.filter(Boolean).join('. '), sex);
  const { colors, shape } = randomBodyColors(sex, () => 0.5 + random() / 2); // horní polovina náhody = barvy ze slov
  return { ...character, colors, shape: { ...character.shape, ...shape } };
}
for (const sex of ['male', 'female']) {
  // Postava z předloh má libovolné hodnoty: JSON ji uloží přesně, popis jen přibližně, ale vždy čitelně.
  for (let i = 0; i < 80; i++) {
    const made = randomCharacter(sex, random).character;
    assert.deepEqual(difference(loadConfig(saveConfig(sex, made)).character, made), []);
    assert.equal(loadText(saveText(sex, made)).sex, sex);
  }
  for (let i = 0; i < 80; i++) {
    const start = seed;
    const original = worded(sex);
    const after = seed;
    seed = start;
    assert.deepEqual(worded(sex), original); // stejná náhoda, stejný popis, stejná postava
    seed = after;
    const { cheeks = 0, fat = 0 } = original.shape;
    if (fat >= 0.25) assert.ok(cheeks <= 0.3);
    const saved = saveText(sex, original);
    assert.doesNotMatch(saved, /extrémně/); // krajní tvary jen ručně
    assert.doesNotMatch(saved.replace(/\b\d+ let\b/, ''), /[0-9#+−]/); // čísla jen u věku
    const result = loadText(saved);
    assert.equal(result.sex, sex);
    assert.doesNotMatch(saved, /tvář výš/); // nepravidelnost tváře popis nezmiňuje
    assert.doesNotMatch(saved.split('. ')[0], /trochu|mírně|lehce|nepatrně|[0-9]/, saved); // úvodní věta jen o tom výrazném
    assert.deepEqual(difference(result.character, original).filter((k) => !HIDDEN.includes(k)), [], saved);
  }
}
assert.throws(() => loadText('bez hlavičky'));
assert.throws(() => loadText('Žena. qqqqq.'));
const person = readDescription('Žena s pihami, 65 let, shag', 'male').character;
assert.equal(person.shape.freckles, 0.65);
assert.equal(yearsOf(person.shape.age), 65); // 65 let
assert.match(describe(person), /Shag/);
assert.equal(readDescription('Muž bez pih', 'female').character.shape.freckles ?? 0, 0);

// Novější střihy a vousy: jiná slova pro totéž, a starší soubor bez vousů po čelisti.
for (const [text, part, expected] of [
  ['samurajský drdol', 'hair', { tie: 'topknot' }], ['napůl stažené vlasy', 'hair', { tie: 'half' }], ['copánky u hlavy', 'hair', { tie: 'cornrows' }],
  ['dva copánky', 'hair', { tie: 'braids' }], ['vlasy ulízané dozadu', 'hair', { comb: 'back', tie: 'none' }], ['sestřih do ztracena', 'hair', { sides: 0.1 }],
  ['tenký knírek', 'beard', { tip: 'thin' }], ['knírek', 'beard', { tip: 'none' }], ['vousy podél čelisti', 'beard', { strap: true }],
]) {
  const groom = readDescription(`${text}.`, part === 'beard' ? 'male' : 'female').character.groom[part];
  for (const [key, value] of Object.entries(expected)) assert.equal(groom[key], value, `${text}: ${key}`);
}
{
  const old = JSON.parse(saveConfig('male', readDescription('Muž. Plnovous.', 'male').character));
  delete old.groom.beard.strap;
  assert.equal(loadConfig(JSON.stringify(old)).character.groom.beard.strap, false);
}

// Knír a vousy se v levém panelu kombinují a délka nemění typ ani ostatní vlastnosti vousů.
{
  const [mustache, style, length, density, curl] = PICK_MENU.hair.find((group) => group.key === 'beard').rows;
  const bare = readDescription('Muž.', 'male').character;
  assert.equal(pick(bare, length, 'krátké vousy'), bare);
  for (const beardTag of ['', ...style.options.map((o) => o.tag)]) for (const mustacheTag of ['', ...mustache.options.map((o) => o.tag)]) {
    if (!beardTag && !mustacheTag) continue;
    const both = `${beardTag} + ${mustacheTag}`;
    const original = pick(pick(bare, style, beardTag), mustache, mustacheTag);
    // Bez kníru se z kruhové bradky stane kozí.
    const shown = beardTag === 'kruhová bradka' && !mustacheTag ? 'kozí bradka' : beardTag;
    assert.deepEqual([picked(original, style), picked(original, mustache)], [shown, mustacheTag], both);
    if (mustacheTag) {
      // Na pořadí výběru nezáleží a změna vousů vybraný knír nechá.
      const other = pick(pick(bare, mustache, mustacheTag), style, beardTag);
      assert.deepEqual(difference(original, other), [], both);
    }
    // Popis kombinaci pojmenuje a čtení z něj sestaví stejný druh vousů i kníru.
    const again = readDescription(describe(original, 'male'), 'male').character;
    assert.deepEqual([picked(again, style), picked(again, mustache)], [shown, mustacheTag], `${both}: ${describe(original, 'male')}`);
    const long = pick(original, length, 'dlouhé vousy');
    for (const row of [density, curl]) {
      const changed = pick(long, row, row.options.at(-1).tag);
      assert.deepEqual(difference(long, pick(changed, row, '')), [], both);
    }
    let person = { ...original, groom: { ...original.groom, beard: { ...original.groom.beard, density: 0.63, curl: 0.35 } } };
    const start = person;
    for (const size of ['krátké vousy', 'dlouhé vousy', '', 'krátké vousy', '']) {
      person = pick(person, length, size);
      assert.deepEqual([picked(person, style), picked(person, mustache), picked(person, length)], [shown, mustacheTag, size], both);
      assert.deepEqual([person.groom.beard.density, person.groom.beard.curl], [0.63, 0.35]);
      if (!size) assert.deepEqual(difference(start, person), [], both);
    }
  }
  // Knír, který patří k plnovousu, odejde s ním; vybraná řídítka zůstanou.
  const full = pick(bare, style, 'plnovous');
  assert.equal(picked(pick(full, style, 'kozí bradka'), mustache), '');
  assert.equal(picked(pick(pick(full, mustache, 'řídítka'), style, 'kozí bradka'), mustache), 'řídítka');
}

// Tělo: věk nabízí jen tři hodnoty, stavba je druhá a ostatní výběry se k ní přičítají.
{
  const { rows } = PICK_MENU.shape[0];
  const row = (label) => rows.find((r) => r.label === label);
  const [age, build] = rows;
  assert.deepEqual([age.label, build.label, age.options.map((o) => o.label)], ['Věk', 'Stavba těla', ['20 let', '40 let', '60 let']]);
  const plain = readDescription('Muž.', 'male').character;
  assert.equal(picked(plain, age), '30 let');
  assert.equal(yearsOf(pick(plain, age, '60 let').shape.age), 60);
  const parts = rows.slice(2);
  // Každá dvojice stavba + modifikátor se ukáže tak, jak se vybrala, na pořadí nezáleží a zrušený modifikátor vrátí stavbu.
  for (const { tag } of build.options) for (const part of parts) for (const option of part.options) {
    const alone = pick(plain, build, tag);
    const one = pick(alone, part, option.tag), other = pick(pick(plain, part, option.tag), build, tag);
    assert.deepEqual(one.shape, other.shape, `${tag}, ${option.tag}`);
    assert.deepEqual([picked(one, build), picked(one, part)], [tag, option.tag]);
    assert.notDeepEqual(one.shape, alone.shape, `${tag}, ${option.tag}`);
    assert.deepEqual(pick(one, part, '').shape, alone.shape, `${tag} bez ${option.tag}`);
  }
  // Slovo o části těla v textu dělá totéž, ať stojí kdekoli, a neopakuje se dvakrát.
  const wide = pick(pick(plain, build, 'svalnatá postava'), row('Ramena'), 'široká ramena').shape;
  for (const text of ['Svalnatý muž, široká ramena.', 'Muž, široká ramena, svalnatá postava.', 'Svalnatý muž, široká ramena, široká ramena.']) assert.deepEqual(readDescription(text, 'male').character.shape, wide, text);
  assert.ok(wide.shoulders > readDescription('Muž. Široká ramena.', 'male').character.shape.shoulders);
  // Doladění posuvníkem změna jiného výběru nesmaže.
  const tuned = { ...plain, shape: { ...wide, arms: 0.12 } };
  assert.equal(pick(tuned, row('Boky'), 'široké boky').shape.arms, 0.12);
}

// Automatika a explicitní nula se liší i po uložení a opětovném načtení.
for (let years = 18; years <= 90; years++) {
  const t = readDescription('Žena. ' + years + ' let.', 'female').character;
  assert.equal(yearsOf(t.shape.age), years);
  assert.equal(yearsOf(loadText(saveText('female', t)).character.shape.age), years);
}
for (const [words, years] of [['šedesát let', 60], ['sedmdesát pět let', 75], ['devadesát let', 90]]) {
  assert.equal(yearsOf(readDescription(words, 'male').character.shape.age), years);
}
const makeup = readDescription('Žena. Výrazné oční stíny.');
assert.deepEqual([makeup.unknown, makeup.unseen, makeup.clash], [[], [], []]);
assert.deepEqual(makeup.character.shape, readDescription('Žena').character.shape);
assert.equal(makeup.character.colors.shadowStrength, 95);
assert.ok(makeup.character.colors.shadow);
const painted = saveConfig('female', makeup.character);
assert.deepEqual(loadConfig(painted).character.colors, makeup.character.colors);
assert.deepEqual(loadText(saveText('female', makeup.character)).character.colors, makeup.character.colors);
const plainConfig = JSON.parse(painted);
delete plainConfig.colors.shadow;
delete plainConfig.colors.shadowStrength;
assert.equal(loadConfig(JSON.stringify(plainConfig)).character.colors.shadow, null);
// Jizvy: strana, více jizev, zrušení a cesta textem i JSON tam a zpět.
for (const [text, shape] of [
  ['Muž. Jizva přes levé oko.', { scarEye: 1 }], ['Žena s jizvou na pravé tváři.', { scarCheek: -1 }],
  ['Muž. Jizva na rtu.', { scarMouth: 1 }], ['Muž. Jizva přes ústa vpravo.', { scarMouth: -1 }], ['Žena. Dlouhá jizva.', { scarCheek: 1 }],
  ['Zjizvený muž.', { scarEye: 1, scarCheek: -1, scarMouth: 1 }], ['Muž. Jizvy na obličeji.', { scarEye: 1, scarCheek: -1, scarMouth: 1 }],
]) {
  const read = readDescription(text, 'male');
  assert.deepEqual([read.unknown, read.unseen], [[], []], text);
  assert.deepEqual(Object.fromEntries(Object.entries(read.character.shape).filter(([key]) => key.startsWith('scar'))), shape, text);
  for (const back of [loadText(saveText(read.sex ?? 'male', read.character)), loadConfig(saveConfig(read.sex ?? 'male', read.character))]) {
    for (const key of ['scarEye', 'scarCheek', 'scarMouth']) assert.equal(back.character.shape[key] ?? 0, shape[key] ?? 0, text);
  }
}
assert.equal(readDescription('Muž bez jizev', 'male').character.shape.scarEye ?? 0, 0);
// Volby patří do stejné sekce jako posuvníky a každá je v nabídce právě jednou.
for (const [tab, key, tag] of [
  ['color', 'silver', 'úplné zešedivění'], ['color', 'flush', 'rudé tváře'],
  ['color', 'freckles', 'výrazné pihy'], ['color', 'scarEye', 'jizva přes levé oko'], ['hair', 'thinning', 'silné řídnutí vlasů'],
]) {
  const matches = Object.entries(PICK_MENU).flatMap(([name, groups]) => groups.flatMap(({ rows }) =>
    rows.filter((row) => row.options.some((o) => o.tag === tag)).map((row) => ({ name, row }))));
  assert.deepEqual(matches.map(({ name }) => name), [tab]);
  const { row } = matches[0];
  const changed = pick(readDescription('Muž.', 'male').character, row, tag);
  assert.equal(changed.shape[key], 1);
  assert.equal(picked(changed, row), tag);
  assert.equal(pick(changed, row, '').shape[key], undefined);
}
for (const text of ['Špičaté uši', 'Extrémně špičaté uši', 'Elfí uši']) {
  assert.equal(readDescription(text, 'male').character.shape.earPoint, 1, text);
}
assert.equal(readDescription('Kulaté uši', 'male').character.shape.earPoint, -1);
for (const point of [-1, -0.5, 0, 0.25, 1]) {
  const who = readDescription('Špičatost uší ' + Math.round(100 * point), 'male').character;
  assert.equal(who.shape.earPoint, point);
  assert.equal(loadConfig(saveConfig('male', who)).character.shape.earPoint, point);
}
for (const [before, after] of [[0, 0], [0.2, 0.5], [0.4, 1], [1, 1]]) {
  const old = { ...plainConfig, version: 2, shape: { ...plainConfig.shape, earPoint: before } };
  assert.equal(loadConfig(JSON.stringify(old)).character.shape.earPoint, after);
}
// Stejný bod horního okraje ucha. Původní +40 zvedalo vršek o 8,8 mm.
const tip = (earPoint) => {
  model.set({ ...Object.fromEntries(FACE_PARAMS.map(([key]) => [key, 0])), earPoint });
  const result = [];
  model.features(0.09, 0.005, 0.03, result);
  return result[1];
};
assert.ok(tip(-1) < tip(0) && Math.abs(tip(1) - tip(0) - 0.0088) < 1e-8);

const keep = { age: 0.4, fat: 0.5, freckles: 0.6, flush: 0.2, silver: 0.1, thinning: 0.3 };
for (const sex of ['male', 'female']) {
  let total = 0, calm = 0;
  for (let i = 0; i < 250; i++) {
    const shape = randomFace(sex, { ...keep, eyeSize: 1, noseLength: 1 }, random);
    assert.deepEqual(Object.fromEntries(Object.entries(shape).filter(([k]) => !FACE_KEYS.includes(k))), keep);
    for (const k of FACE_KEYS) assert.ok(!(k in shape) || Math.abs(shape[k]) <= 1);
    const strong = FACE_KEYS.filter((k) => Math.abs(shape[k] ?? 0) >= 0.5).length;
    // Obličej ze slov má jeden až tři výrazné rysy, z kreslených předloh jich může mít přes deset.
    assert.ok(strong >= 1 && strong <= 26, JSON.stringify(shape));
    if (strong <= 6) calm++;
    total += strong;
  }
  assert.ok(calm > 60 && total / 250 < 14, `${calm} ${total / 250}`);
}

const older = readDescription('Žena. 75 let. Androgynní obličej. Bez šedin. Bez řídnutí vlasů.', 'female').character;
assert.deepEqual(older.shape, { age: ageOf(75), character: 0, silver: 0, thinning: 0 });
assert.deepEqual(loadText(saveText('female', older)).character.shape, older.shape);
const auto = { ...older, shape: { age: ageOf(75) } };
assert.equal(difference(older, auto).length, 3);
for (const c of [older, auto]) {
  const restored = loadConfig(saveConfig('female', c)).character;
  assert.deepEqual(appearance(restored.shape, 'female'), appearance(c.shape, 'female'));
}
assert.equal(yearsOf(loadConfig(JSON.stringify({ ...auto, sex: 'female', shape: { age: 0.9 } })).character.shape.age), 75);
// Vrásky určuje jen věk: slova o nich ani hodnota ze staršího souboru nic nezmění, ale načtení nezabrání.
for (const text of ['Stařenka bez vrásek', 'Žena. 75 let. Hluboké vrásky.']) {
  const read = readDescription(text, 'male');
  assert.ok(!('creases' in read.character.shape) && read.remarks.length === 1 && !read.unknown.length && !read.unseen.length, text);
  loadText(text);
}
assert.ok(!('creases' in loadConfig(JSON.stringify({ ...JSON.parse(saveConfig('female', auto)), shape: { creases: 0.6 } })).character.shape));
assert.ok(appearance(auto.shape, 'male').silver > 0.75);
assert.ok(appearance({}, 'male').character > appearance({}, 'female').character);
assert.ok(offset({ character: 1 }, 0.05, -0.08) > offset({ character: -1 }, 0.05, -0.08));
assert.ok(offset({ age: ageOf(90) }, 0.043, -0.094) > offset({ age: ageOf(75) }, 0.043, -0.094));
const back = {}, forward = {};
let state = { n: 1 };
const record = historyOf(state, (value) => { state = value; }, back, forward);
record({ n: 2 });
back.onclick();
assert.equal(state.n, 1);
forward.onclick();
assert.equal(state.n, 2);
back.onclick();
record({ n: 3 });
assert.equal(forward.disabled, true);

const face = new FaceMotion();
const brain = { breath: 0.5, effort: 1 };
face.follow(1, 0);
face.blinkIn = 0;
for (let i = 0; i < 5; i++) face.update(1 / 60, brain, false, 1);
assert.ok(face.motion.value.x > 0.99);
assert.ok(face.gaze.value.x > 0.2);
face.update(1 / 60, brain, true, 0);
assert.deepEqual(face.motion.value.toArray(), [0, 0, 0, 0]);

const longHair = readDescription('Muž. Délka vlasů 80, délka po stranách 100. Fialové vlasy.', 'male').character;
assert.equal(longHair.groom.hair.length, 0.8);
assert.equal(longHair.groom.hair.sides, 1);
assert.doesNotMatch(saveText('male', longHair), /Holá hlava/i);
const custom = readDescription('Žena. Délka vlasů 78, oči #0000ff.', 'female').character;
assert.equal(saveText('female', custom), 'Žena. Dlouhé vlasy. Modré oči. Ve spodním prádle.');
const json = JSON.stringify({ sex: 'female', ...custom });
assert.deepEqual(loadConfig(json).character, custom);
assert.throws(() => loadConfig(json.replace('#0000ff', 'chybí')));
assert.throws(() => loadConfig(json.replace('0.78', '9')));
for (const [value, words] of [[14, 'Ježek.'], [60, 'Polodlouhé vlasy.'], [80, 'Dlouhé vlasy.']]) {
  const { character } = loadText('Muž. Délka vlasů ' + value);
  assert.equal(describe(character), words);
}
assert.equal(describe(readDescription('žena s pihami a výraznými vráskami', 'male').character), 'Pihy.');
assert.equal(describe(readDescription('Muž, 37 let', 'female').character), '37 let.');
assert.equal(loadConfig(JSON.stringify({ ...JSON.parse(json), shape: { wrinkles: 1 } })).character.shape.age, 1); // starý formát: plné vrásky = 90 let
assert.ok(detailWeight(0.083, -0.02, -0.085, 0.031, 1, 0, 0) > 1);

// Slova s oblastí (zatím nos): slovo popisuje celou oblast tvarů, ne jeden bod.
{
  const nose = FACE.find((f) => f.title === 'Nos');
  const shapeOf = (text) => readDescription(`Muž. ${text}.`, 'male');
  for (const word of [...nose.words, ...nose.more]) {
    for (const step of ladder(word).filter((s) => Number.isFinite(s.factor))) {
      const { ops } = readOps(step.text);
      const { character, clash } = shapeOf(step.text);
      assert.deepEqual(clash, [], step.text);
      for (const op of ops.filter((o) => o.is)) assert.ok(inside(character.shape, op.is), `${step.text} leží mimo svou oblast`);
    }
  }
  // Typická podoba ustoupí tomu, co text říká výslovně, v jakémkoli pořadí.
  for (const text of ['malý orlí nos', 'orlí malý nos', 'orlí nos, malý nos']) {
    const { shape } = shapeOf(text).character;
    assert.ok(shape.noseSize < -0.3 && shape.noseHump > 0.5, text);
  }
  assert.deepEqual(shapeOf('orlí zdvižený nos').clash, ['orlí nos']);
  // Rozepsané „rovné vlasy“ nebo „zdvižené obočí“ orlí nos nenarovná, „rovný“ už k nosu patří.
  for (const [nose, rest] of [['orlí nos', 'rovné vlasy'], ['s orlím nosem', 'dlouhé rovné vlasy'], ['orlí nos', 'zdvižené obočí']]) {
    for (let i = 0; i <= rest.length; i++) {
      const text = `${nose}, ${rest.slice(0, i)}`;
      assert.ok(shapeOf(text).character.shape.noseHump > 0.5, text);
    }
  }
  assert.ok(shapeOf('orlí nos, rovný').character.shape.noseHump < 0.3);
  assert.deepEqual(shapeOf('špičatý široký nos').clash, ['špičatý nos']);
  // Popis nikdy nepoužije slovo, které na nos nesedí, a přečtený popis se popíše stejně.
  const keys = nose.params.map(([key]) => key);
  let s = 7;
  const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  const plain = readDescription('Muž.', 'male').character;
  for (let i = 0; i < 300; i++) {
    const shape = sampleIn({}, keys, rnd, 1);
    const person = { ...plain, shape };
    const text = describe(person);
    for (const op of readOps(text).ops.filter((o) => o.is)) assert.ok(inside(shape, op.is), `${JSON.stringify(shape)}: ${text}`);
    const again = readDescription(`Muž. ${text}`, 'male');
    assert.deepEqual(again.clash, [], text);
    // Přečtený popis dá postavu, na kterou sedí i všechna slova, a její popis zase sedí na ni.
    const retold = describe(again.character);
    for (const op of readOps(retold).ops.filter((o) => o.is)) assert.ok(inside(again.character.shape, op.is), `${text} → ${retold}`);
  }
  // Nos odpovídá slovům v panelu i bez nich v popisu, a nové slovo nezruší to, co s ním jde dohromady.
  assert.ok(hasTag({ ...plain, shape: { noseHump: 0.7, noseTip: -0.1 } }, 'orlí nos'));
  assert.ok(!hasTag({ ...plain, shape: { noseHump: 0.7, noseTip: 0.5 } }, 'orlí nos'));
  const small = toggleTag(shapeOf('malý nos').character, 'orlí nos');
  assert.ok(hasTag(small, 'malý nos') && hasTag(small, 'orlí nos'), describe(small));
  const up = toggleTag(shapeOf('orlí nos').character, 'zdvižený nos');
  assert.ok(!hasTag(up, 'orlí nos') && hasTag(up, 'zdvižený nos'), describe(up));
  assert.ok(!hasTag(toggleTag({ ...plain, shape: { noseHump: 0.7 } }, 'orlí nos'), 'orlí nos'));
}
// Úvodní věta: stavba, muž nebo žena a nejnápadnější rysy; zbytek v podrobnostech.
const said = (text, sex = 'male') => { const r = readDescription(text, sex); return saveText(r.sex, r.character); };
assert.equal(said('Mohutný muž s holou hlavou a plnovousem.'), 'Mohutný muž s holou hlavou a plnovousem. Ve spodním prádle.');
assert.equal(said('Hubený vysoký muž, býčí krk.'), 'Vysoký hubený muž s býčím krkem. Ve spodním prádle.');
assert.equal(said('Muž, dlouhé zrzavé vlasy, velmi velká hlava.'), 'Muž s velmi velkou hlavou a dlouhými rezavými vlasy. Ve spodním prádle.');
assert.equal(said('Žena, ploché břicho.', 'female'), 'Žena. Ploché břicho. Ve spodním prádle.');
assert.equal(said('Muž.'), 'Muž. Ve spodním prádle.');
assert.equal(loadText('Statná žena s copem. Modré oči.').sex, 'female');
// Obraty ze starších a knižních popisů (skupina 1 průzkumu): každý něco viditelně udělá.
{
  const read = (text) => readDescription(text).character;
  assert.ok(read('Muž. Suchá postava.').shape.fat < -0.5, 'suchá postava je hubená');
  assert.ok(read('Muž nadprůměrné výšky.').shape.height > 0.5, 'nadprůměrná výška');
  assert.equal(read('Muž. Sežloutlá kůže.').colors.skin, read('Muž. Olivová kůže.').colors.skin);
  assert.notEqual(read('Muž. Světlohnědé vousy.').groom.color, read('Muž. Hnědé vousy.').groom.color);
  assert.equal(read('Žena. Vodově modré oči.').colors.eyes, read('Žena. Světle modré oči.').colors.eyes);
  assert.equal(read('Žena. Snivě modré oči.').colors.eyes, read('Žena. Modré oči.').colors.eyes);
  assert.ok(read('Muž. Chmýří nad ústy.').groom.beard.mustache > 0, 'chmýří je knírek');
  assert.equal(read('Žena. Šedivé vlasy v cůpku.').groom.hair.tie, 'braid');
  assert.equal(read('Muž. Plnovous. Holá tvář.').groom.beard.chin, 0);
  assert.ok(read('Muž. Rudé tváře.').shape.flush > 0.9 && read('Muž. Krevnatý obličej.').shape.flush > 0.9, 'ruměnec');
  assert.deepEqual(read('Muž. Tlustý horní ret.').shape, { upperLip: 0.9 });
  assert.deepEqual(read('Muž. Tenký spodní ret.').shape, { lowerLip: -0.9 });
  assert.ok(read('Bezzubý stařec.').shape.mouthDepth < -0.5, 'bezzubá ústa zapadnou');
  for (const text of ['Muž. Plný horní ret.', 'Muž. Zapadlá ústa.', 'Žena. Růžové tváře.']) {
    const { character, sex } = readDescription(text);
    assert.equal(describe(character, sex), text, `popis „${text}“ se vrátí`);
  }
  // Horní ret mění jen horní ret, zapadlá ústa jdou dozadu. Výsledek: [do strany, nahoru, dopředu].
  const move = (params, u) => {
    model.set({ ...Object.fromEntries(FACE_PARAMS.map(([key]) => [key, 0])), ...params });
    const result = [];
    model.features(0.004, u, 0.12, result);
    return result;
  };
  const lip = -0.071, above = lip + 0.008, below = lip - 0.008;
  assert.ok(move({ upperLip: 1 }, above)[2] > move({}, above)[2] + 0.002, 'plný horní ret vystoupí');
  assert.ok(Math.abs(move({ upperLip: 1 }, below)[2] - move({}, below)[2]) < 0.0005, 'spodní ret zůstane');
  assert.ok(move({ lowerLip: 1 }, below)[2] > move({}, below)[2] + 0.002, 'plný spodní ret vystoupí');
  assert.ok(move({ mouthDepth: -1 }, lip)[2] < move({}, lip)[2] - 0.005, 'zapadlá ústa jdou dozadu');
}
// Věty z kritik: běžná slova nesmějí nic přepsat ani se opravit na jiné slovo.
{
  const read = (text) => readDescription(text, 'female');
  const plump = read('Je to muž středního vzrůstu s lehkou nadváhou.');
  assert.equal(plump.sex, 'male');
  assert.ok(plump.character.shape.fat > 0.3 && plump.character.shape.fat < 0.6, 'lehká nadváha = baculatý');
  assert.ok(!('height' in plump.character.shape), 'střední vzrůst je výchozí výška');
  assert.ok(read('Muž s nadváhou.').character.shape.fat > 0.6);
  assert.ok(read('Muž s velkou nadváhou.').character.shape.fat > read('Muž s nadváhou.').character.shape.fat);
  assert.equal(read('Žena s vlasy sepnutými do ležérního uzlu.').character.groom.hair.tie, 'bun');
  assert.equal(read('Žena s uzlem.').character.groom.hair.tie, 'bun');
  const tee = read('Muž v tričku. Nejraději nosí pohodlné kalhoty.');
  assert.equal(tee.character.shape.belly ?? 0, 0, 'tričko není teřich');
  assert.equal(tee.character.shape.flush ?? 0, 0, 'nejraději není rudý');
  assert.match(saveText('male', tee.character), /krátkými rukávy/);
  assert.match(saveText('male', tee.character), /široké kalhoty/i);
  assert.equal(read('Žena s polodlouhými vlasy.').character.groom.hair.length, 0.7);
  // Tmavá kůže je mezi snědou a hnědou, velmi tmavá je tmavě hnědá.
  const light = (hex) => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0);
  const skin = (text) => read(text).character.colors.skin;
  assert.ok(light(skin('Muž. Snědá kůže.')) > light(skin('Muž. Tmavá kůže.')));
  assert.ok(light(skin('Muž. Tmavá kůže.')) > light(skin('Muž. Hnědá kůže.')));
  assert.equal(skin('Muž s velmi tmavou kůží.'), skin('Muž. Tmavě hnědá kůže.'));
  // Obličej svého pohlaví se nepopisuje, „neutrální“ jen vrátí výchozí, popis říká „androgynní“.
  assert.doesNotMatch(describe(read('Muž. Maskulinní obličej.').character, 'male'), /obličej/);
  assert.deepEqual(read('Muž. Neutrální obličej.').character.shape, {});
  assert.match(describe(read('Muž. Androgynní obličej.').character, 'male'), /Androgynní obličej/);
  assert.match(describe(read('Muž, protáhlý obličej, hranatý obličej.').character, 'male'), /Protáhlý a hranatý obličej/);
  assert.match(describe(read('Muž, baculatý obličej, hranatý obličej.').character, 'male'), /Hranatý obličej, plné tváře/);
  for (const sex of ['male', 'female']) for (let i = 0; i < 100; i++) assert.doesNotMatch(describe(randomCharacter(sex).character, sex), /neutrální/i);
}
console.log('Popis, historie a mimika v pořádku');

// Náhodný popis: pohlaví a 1–4 další základní charakteristiky, 0–5 zvláštních rysů; vše srozumitelné.
{
  let seedValue = 1;
  const random = () => ((seedValue = (seedValue * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 200; i++) {
    const sex = i % 2 ? 'female' : 'male';
    const text = randomDescription(sex, random);
    const sentences = text.split('. ');
    // „Stařena.“ řekne pohlaví i věk jedním slovem, jinak má popis aspoň dvě věty.
    assert.ok(sentences.length <= 10 && (sentences.length >= 2 || !/^(Muž|Žena)\.$/.test(text)), text);
    const { sex: found, unknown, unseen, dropped } = readDescription(text, sex === 'male' ? 'female' : 'male');
    assert.equal(found, sex, text);
    assert.deepEqual([unknown, unseen, dropped], [[], [], []], text);
  }
}
// Co text neurčí, doplní seed: stále stejně se stejným seedem a nezávisle na dalších slovech.
{
  const make = (text, seed) => { const r = readDescription(text, 'female'); return completeCharacter(r.character, r.sex, r.ops, seed); };
  // Ženu bez zmínky o líčení nalíčí seed, výslovné přání platí a muž zůstane bez líčení.
  const made = make('Žena.', 5).colors;
  assert.ok(made.lips && made.shadow && made.shadowStrength >= 50);
  for (const text of ['Žena bez líčení.', 'Nenalíčená žena.', 'Žena. Přirozené rty. Žádné oční stíny.']) {
    const { lips, shadow } = make(text, 5).colors;
    assert.deepEqual([lips, shadow], [null, null], text);
  }
  assert.equal(make('Žena. Modré oční stíny.', 5).colors.shadow, '#304878');
  assert.deepEqual([make('Muž.', 5).colors.lips, make('Muž.', 5).colors.shadow], [null, null]);
  const plain = make('Žena.', 7);
  assert.deepEqual(make('Žena.', 7), plain);
  assert.notDeepEqual(make('Žena.', 8).shape, plain.shape);
  const nose = make('Žena. Velký nos.', 7);
  assert.equal(nose.shape.noseSize, readDescription('Žena. Velký nos.', 'female').character.shape.noseSize);
  assert.equal(nose.shape.eyeSize, plain.shape.eyeSize); // přidané slovo jiné rysy nemění
  assert.equal(nose.colors.eyes, plain.colors.eyes);
  assert.equal(make('Žena. Zelené oči.', 7).colors.eyes, readDescription('Žena. Zelené oči.', 'female').character.colors.eyes);
  assert.equal(make('Žena. Blond vlasy.', 7).groom.color, readDescription('Žena. Blond vlasy.', 'female').character.groom.color);
  for (let seed = 0; seed < 50; seed++) {
    const { shape } = make('Žena.', seed);
    for (const [key, value] of Object.entries(shape)) if (key !== 'age') assert.ok(Math.abs(value) <= (FACE_KEYS.includes(key) ? 1 : 0.15), key);
    // Obličej dostane po kreslených předlohách. Odchylky těla jsou pod prahem slov: popis je stejný jako bez nich
    // (jen věk se liší), barvy a líčení určuje text.
    const bare = 'Žena. Bez líčení. Holá hlava. Tělová kůže. Hnědé oči. Hnědé obočí.';
    const varied = make(bare, seed);
    assert.equal(describe({ ...varied, shape: { ...Object.fromEntries(Object.entries(varied.shape).filter(([key]) => !FACE_KEYS.includes(key))), age: 0 } }, 'female'), describe(readDescription(bare, 'female').character, 'female'), String(seed));
  }
}

// Obyčejné prádlo pod oblečením se v popisu nezmiňuje, a přesto při čtení zůstane.
{
  const { character } = readDescription('Žena. Zelená sukně. Bílá košile.', 'female');
  const text = saveText('female', character);
  assert.ok(!/prádl/.test(text), text);
  assert.deepEqual(readDescription(text, 'female').character.outfit, character.outfit);
}
