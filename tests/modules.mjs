// Hranice modulů: kdo smí na kom záviset, že moduly používají jen veřejná rozhraní a že postava funguje i sama.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const DEPENDS = { common: [], character: ['common'], clothes: ['character', 'common'], scene: ['character'], generators: ['character', 'clothes'] };
const homeOf = (name) => join(root, name === 'generators' ? name : `packages/${name}`);
const files = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js') && !f.includes('node_modules')).map((f) => join(dir, f));
const importsOf = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]);

for (const [name, allowed] of Object.entries(DEPENDS)) {
  const home = homeOf(name);
  const spec = JSON.parse(fs.readFileSync(join(home, 'package.json'), 'utf8'));
  const declared = { ...spec.dependencies, ...spec.peerDependencies };
  assert.deepEqual(Object.keys(declared).filter((d) => d.startsWith('@chargen/')), allowed.map((d) => `@chargen/${d}`), name);
  for (const file of files(home)) for (const target of importsOf(file)) {
    const where = `${relative(root, file)} → ${target}`;
    if (target.startsWith('.')) assert.ok(!relative(home, resolve(dirname(file), target)).startsWith('..'), where);
    else assert.ok(target.split('/').slice(0, target.startsWith('@') ? 2 : 1).join('/') in declared, where);
  }
}
for (const file of files(join(root, 'app'))) for (const target of importsOf(file)) assert.ok(!target.includes('packages/'), `${file} → ${target}`);

// Postava bez doplňků: popis, JSON i soubor, ve kterém je navíc oblečení a chování.
const { personWith } = await import('@chargen/character');
const bare = personWith([]);
const { sex, character } = bare.readDescription('Vysoká žena. Zelené oči, dlouhé vlasy.', 'male');
assert.equal(sex, 'female');
assert.deepEqual(Object.keys(character).sort(), ['colors', 'groom', 'shape']);
assert.deepEqual(bare.readDescription(bare.saveText(sex, character), 'male').character, character);
assert.deepEqual(Object.keys(JSON.parse(bare.saveConfig(sex, character))), ['version', 'sex', 'shape', 'groom', 'colors']);

const { person } = await import('../app/person.js');
const full = person.readDescription('Vysoká žena. Zelené oči, dlouhé vlasy. Modrá sukně. Ruce za zády.', 'male');
assert.ok(full.character.outfit.some((g) => g.item === 'skirt') && full.character.behavior.arms === 'behind');
assert.deepEqual(bare.loadConfig(person.saveConfig('female', full.character)).character, bare.loadConfig(bare.saveConfig(sex, character)).character);

// Jen s oblečením, bez chování.
const { outfitPart } = await import('@chargen/clothes');
const dressed = personWith([outfitPart]).loadText('Muž. Kalhoty.').character;
assert.ok(dressed.outfit.some((g) => g.item === 'trousers') && !('behavior' in dressed));

// Kresba obličeje pro styl 2D: přesně ji určuje JSON, starší soubor ji nemá a neznámý díl se odmítne.
const { DRAWING, drawingPart } = await import('@chargen/character');
const inkedOnly = personWith([drawingPart]);
const config = (drawing) => JSON.stringify({ ...JSON.parse(inkedOnly.saveConfig(sex, inkedOnly.newCharacter(sex))), drawing });
assert.deepEqual(inkedOnly.loadConfig(config({ eyes: 'p01', mouth: 'p02' })).character.drawing, { eyes: 'p01', mouth: 'p02' });
assert.deepEqual(inkedOnly.loadConfig(config(undefined)).character.drawing, {});
// Starší soubory jmenují díly slovem.
assert.ok(Object.values(inkedOnly.loadConfig(config({ eyes: 'gentle', nose: 'fine' })).character.drawing).every((id) => /^p\d\d$/.test(id)));
for (const wrong of [{ eyes: 'p00' }, { eyes: 'toString' }, { ears: 'p01' }, [], null, 'gentle']) assert.throws(() => inkedOnly.loadConfig(config(wrong)), /drawing/);
// Popisky říkají, jak kresba vypadá: žádné číslo ani věk předlohy, u jednoho dílu se neopakují a díl patří k části obličeje.
const { FACE } = await import('@chargen/character');
for (const { label, group, values } of Object.values(DRAWING)) {
  const labels = Object.values(values).map((v) => v.label);
  assert.equal(new Set(labels).size, 92, label);
  assert.ok(labels.every((text) => text && !/\d/.test(text)) && FACE.some((part) => part.title === group), label);
}
const { drawingCells } = await import('../packages/character/src/face/drawn.js');
assert.deepEqual([...drawingCells({})], [-1, -1, -1, -1, -1, -1]);
for (const [part, { values }] of Object.entries(DRAWING)) for (const id of Object.keys(values)) assert.equal(drawingCells({ [part]: id }).filter((cell) => cell >= 0).length, 1, id);

// Generátory: každý jde použít sám, stejná náhoda dá stejný výsledek a vrátí jen svou část postavy.
const g = await import('@chargen/generators');
const { ageOf, BEHAVIOR, COLOR_PARAMS, FACE_KEYS, HAIR_PARAMS, PARAMS, hasBeard } = await import('@chargen/character');
const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// Skupiny oblečení: každý kus patří právě do jedné a náhoda nové skupiny nesahá na ostatní.
const { CLOTHES_GROUPS, WEARABLE, dressGroup, groupOf } = await import('@chargen/clothes');
assert.deepEqual(Object.values(CLOTHES_GROUPS).flat().toSorted(), [...WEARABLE].toSorted());
assert.deepEqual([...CLOTHES_GROUPS.extra].toSorted(), ['belt', 'cape', 'gloves', 'hat', 'shoes']);
for (const who of ['male', 'female']) for (const group of Object.keys(CLOTHES_GROUPS)) for (let i = 1; i <= 40; i++) {
  const worn = g.randomOutfit(who, rng(i)), fresh = g.randomGroup(who, group, rng(i + 100), worn);
  assert.ok(fresh.length && fresh.every((item) => groupOf(item.item) === group), `${who}, ${group}`);
  const others = (outfit) => outfit.filter((item) => groupOf(item.item) !== group);
  assert.deepEqual(others(dressGroup(worn, group, fresh)), others(worn));
}
const only = (shape, keys) => assert.ok(Object.keys(shape).every((key) => keys.includes(key)), Object.keys(shape).join());
const names = (params) => params.map(([key]) => key);
// Většina náhodných lidí stojí uvolněně. Procházení, shrbená záda a ruce za zády jsou výjimky.
{
  const random = rng(5);
  const people = Array.from({ length: 4000 }, () => g.randomBehavior(random));
  const share = (test) => people.filter(test).length / people.length;
  for (const [name, test, max] of [
    ['procházení', (b) => ['pace', 'wander'].includes(b.activity), 0.1], ['shrbení', (b) => b.posture === 'hunched', 0.09], ['ruce za zády', (b) => b.arms === 'behind', 0.07],
  ]) { const at = share(test); assert.ok(at > 0.01 && at < max, `${name}: ${at}`); }
  for (const [key, { values }] of Object.entries(BEHAVIOR)) assert.ok(people.every((b) => b[key] in values), key);
}
// Vousy: o čem text mlčí, doplní seed i tehdy, když text zmíní účes. Co text o vousech řekne, platí.
{
  const bearded = (text, sex = 'male') => {
    const { character, ops } = person.readDescription(text, sex);
    return Array.from({ length: 300 }, (_, i) => g.completeCharacter(character, sex, ops, i * 7919 + 1)).filter((c) => hasBeard(c.groom.beard)).length / 300;
  };
  for (const text of ['Muž.', 'Muž. Sestřih.', 'Muž. Holá hlava. Rezavé vlasy.']) { const share = bearded(text); assert.ok(share > 0.4 && share < 0.65, `${text} ${share}`); }
  assert.equal(bearded('Muž. Hladce oholený.'), 0);
  assert.equal(bearded('Muž. Plnovous.'), 1);
  assert.equal(bearded('Žena. Sestřih.', 'female'), 0);
}
// Změna věku v textu vymění kresbu z předlohy jiného věku: dvacetiletý nesmí mít vrásky šedesátníka. Jinak kresba zůstane.
{
  const old = { eyes: 'p49', nose: 'p20', forehead: 'p52' }, fresh = { eyes: 'p35', nose: 'p35', forehead: 'p76' };
  assert.deepEqual(g.keepDrawing(old, fresh, ageOf(20), ageOf(20)), old);
  assert.deepEqual(g.keepDrawing(old, fresh, ageOf(60), ageOf(20)), { eyes: 'p35', nose: 'p20', forehead: 'p76' });
}
for (const who of ['male', 'female']) {
  const made = { hair: new Set(), eyes: new Set(), painted: 0, body: new Set() };
  for (let i = 1; i <= 60; i++) {
    const twice = (make) => { const result = make(rng(i * 7919)); assert.deepEqual(make(rng(i * 7919)), result); return result; };
    const shape = twice((random) => g.randomBody(who, random));
    only(shape, names(PARAMS));
    const hair = twice((random) => g.randomHair(who, random));
    only(hair.shape, names(HAIR_PARAMS));
    const colors = twice((random) => g.randomBodyColors(who, random));
    const hairColor = twice((random) => g.randomHairColor(who, colors.colors.skin, random));
    assert.match(hairColor, /^#[0-9a-f]{6}$/i);
    only(colors.shape, names(COLOR_PARAMS));
    only(twice((random) => g.randomFace(who, {}, random)), FACE_KEYS);
    for (const years of [18, 30, 47, 60, 90]) {
      const drawing = twice((random) => g.randomDrawing(who, ageOf(years), random));
      assert.deepEqual(Object.keys(drawing), Object.keys(DRAWING));
      for (const [part, id] of Object.entries(drawing)) {
        const from = DRAWING[part].values[id];
        assert.ok(from.sex === who && !from.blocked && !from.stern && Math.abs(from.years - years) <= 45, `${who} ${years}: ${part} ${id}`);
      }
    }
    assert.deepEqual(Object.keys(twice((random) => g.randomBehavior(random))), Object.keys(BEHAVIOR));
    const makeup = twice((random) => g.randomMakeup(who, colors.colors.skin, random));
    if (who === 'male') assert.ok(!makeup.lips && !makeup.shadow && !colors.colors.lips && !colors.colors.shadow);
    // Složená z jednotlivých částí je to platná postava.
    const whole = { ...person.newCharacter(who), shape: { ...shape, ...hair.shape, ...colors.shape }, groom: { ...hair.groom, color: hairColor }, colors: colors.colors };
    assert.deepEqual(person.loadConfig(person.saveConfig(who, whole)).character.groom, whole.groom);
    made.hair.add(JSON.stringify(hair.groom)); made.eyes.add(colors.colors.eyes); made.body.add(JSON.stringify(shape));
    made.painted += makeup.shadow ? 1 : 0;
  }
  // Celá postava má všechny části a stejná náhoda dá stejnou.
  for (let i = 1; i <= 20; i++) {
    const make = () => g.randomCharacter(who, rng(i * 7919));
    const { text, seed, character: whole } = make();
    assert.deepEqual(make(), { text, seed, character: whole });
    assert.deepEqual(Object.keys(whole).sort(), ['behavior', 'colors', 'drawing', 'groom', 'outfit', 'shape']);
    assert.deepEqual(person.loadConfig(person.saveConfig(who, whole)).character.outfit, whole.outfit);
  }
  assert.ok(made.hair.size > 20 && made.eyes.size > 5 && made.body.size > 50, JSON.stringify([made.hair.size, made.eyes.size, made.body.size]));
  if (who === 'female') assert.ok(made.painted > 35);
}
console.log('Moduly v pořádku');
