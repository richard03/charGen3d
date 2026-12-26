// Hranice modulů: kdo smí na kom záviset, že moduly používají jen veřejná rozhraní a že postava funguje i sama.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const DEPENDS = { character: [], clothes: ['character'], behavior: ['character'], scene: ['behavior'] };
const files = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js') && !f.includes('node_modules')).map((f) => join(dir, f));
const importsOf = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]);

for (const [name, allowed] of Object.entries(DEPENDS)) {
  const home = join(root, 'packages', name);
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

// Postava bez dalších modulů: popis, JSON i soubor, ve kterém je navíc oblečení a chování.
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
console.log('Moduly v pořádku');
