import assert from 'node:assert/strict';
import { sceneFormat, WALK_LIMIT } from '../packages/scene/src/format.js';
import { completeCharacter, randomCharacter } from '@chargen/generators';
import { openingPeople, person } from '../app/person.js';
import { underwear } from '../packages/clothes/src/outfit.js';
import { Brain } from '../packages/character/src/behavior/brain.js';

const { compareScenes, loadScene, saveScene } = sceneFormat(person);
const look = (sex) => ({ sex, character: { ...randomCharacter(sex).character, outfit: underwear(sex) } });
const people = [
  { name: 'Jan', x: 1.234, z: -2, yaw: Math.PI / 2, look: look('male') },
  { name: 'Eva', x: -0.001, z: 3, yaw: -Math.PI * 3.5, look: look('female') },
];
const text = saveScene(people);
const raw = JSON.parse(text);
assert.deepEqual(raw.characters.map((c) => [c.name, c.position, c.rotation]), [['Jan', { x: 1.23, z: -2 }, 90], ['Eva', { x: 0, z: 3 }, 90]]);
assert.ok(raw.characters.every((c) => c.config.shape && c.config.groom && c.config.colors && Array.isArray(c.config.outfit)));
assert.equal(saveScene(loadScene(text)), text, 'Scéna se přečte beze ztráty');
assert.deepEqual(loadScene('{"characters":[]}'), []);

const edited = (change) => { const s = structuredClone(raw); change(s.characters, s); return JSON.stringify(s); };
for (const [change, message] of [
  [(c) => { c[1].name = 'Jan'; }, /dvakrát/],
  [(c) => { c[0].name = ' '; }, /characters\[0\]\.name/],
  [(c) => { c[1].position.x = WALK_LIMIT + 1; }, /characters\[1\]\.position\.x/],
  [(c) => { c[1].rotation = 'vlevo'; }, /rotation/],
  [(c) => { delete c[0].config; }, /config/],
  [(c) => { c[1].config.shape.height = 9; }, /Eva: .*shape\.height/],
  [(c, s) => { delete s.characters; }, /characters/],
]) assert.throws(() => loadScene(edited(change)), message);

const before = loadScene(text);
const diff = (change) => compareScenes(before, loadScene(edited(change))).map(({ from, moved, changed }) => [from, moved, changed]);
assert.deepEqual(diff(() => {}), [[0, false, false], [1, false, false]]);
assert.deepEqual(diff((c) => { c[0].position.x = 2; c[1].config.colors.eyes = '#123456'; }), [[0, true, false], [1, false, true]]);
assert.deepEqual(diff((c) => { c[0].name = 'Petr'; }), [[0, false, false], [1, false, false]]);
assert.deepEqual(diff((c) => c.shift()), [[1, false, false]]);
assert.deepEqual(diff((c) => c.push({ ...c[0], name: 'Petr' })).at(-1), [-1, true, true]);
const free = loadScene(edited((c) => { delete c[0].position; }));
assert.equal(free[0].x, null);

// Úvodní scéna.
const opening = openingPeople();
assert.deepEqual(opening.map(({ name, look: { sex } }) => `${name} ${sex}`), ['Adam male', 'Barbora female', 'Cyril male', 'David male', 'Eva female']);
// Editor u nich ukáže krátký popis, ze kterého vznikly, a ze stejného popisu a seedu vyjde stejná postava.
for (const { name, look: { sex, character, text: told, seed } } of opening) {
  assert.ok(told.split('. ').length <= 10, `${name}: ${told}`);
  const read = person.readDescription(told, sex);
  const again = completeCharacter(read.character, sex, read.ops, seed);
  for (const key of ['shape', 'groom', 'colors', 'drawing']) assert.deepEqual(again[key], character[key], `${name}: ${key}`);
}
assert.equal(loadScene(saveScene(opening.map((p, x) => ({ ...p, x, z: 0, yaw: 0 })))).length, 5);

const brain = new Brain({ x: 1, z: 2, yaw: 1.5 });
assert.deepEqual([brain.body, brain.home], [{ x: 1, z: 2, yaw: 1.5 }, { x: 1, z: 2, yaw: 1.5 }]);
console.log('Scéna v pořádku');
