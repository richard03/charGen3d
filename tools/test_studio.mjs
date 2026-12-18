import assert from 'node:assert/strict';
import { generate, historyOf, loadConfig, loadText, saveText } from '../src/character/studio.js';
import { HIDDEN, describe, difference, readDescription } from '../src/character/describe.js';
import { detailWeight, shapeValue } from '../src/shape/shape.js';
import { FaceShape, FACE_PARAMS } from '../src/face/face.js';
import { Flesh } from '../src/shape/flesh.js';
import { FaceMotion } from '../src/face/life.js';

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
const offset = (params, x, y) => {
  model.set({ ...Object.fromEntries(FACE_PARAMS.map(([key]) => [key, 0])), ...params });
  const result = [];
  model.features(x, y, 0.12, result);
  assert.ok(result.every(Number.isFinite));
  return result[0];
};
assert.ok(offset({ eyeSpacing: 1 }, 0.027, -0.071) > offset({ eyeSpacing: -1 }, 0.027, -0.071));
assert.ok(offset({ jawWidth: 1 }, 0.027, -0.071) > offset({ jawWidth: -1 }, 0.027, -0.071));
assert.ok(offset({ cheekbones: 1, cheeks: 1 }, 0.056, -0.023) < offset({ cheekbones: 1 }, 0.056, -0.023));
const tissue = Object.create(Flesh.prototype);
tissue.body = { sex: 'male' };
tissue.setShape({ muscle: 1 });
const firm = tissue.frequency;
tissue.setShape({ fat: 1, hips: 1 });
assert.ok(tissue.frequency < firm && tissue.damping > 1 && tissue.amount.glutes > 0.9);

assert.equal(loadText('Žena. Plné tváře.').character.shape.cheeks, 0.9);
let seed = 59;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
for (const sex of ['male', 'female']) {
  for (let i = 0; i < 80; i++) {
    const original = generate(sex, random);
    const { mouthWidth = 0, cheekbones = 0, cheeks = 0, fat = 0 } = original.shape;
    assert.ok(mouthWidth >= -0.45 && mouthWidth <= 0.225);
    assert.ok(cheekbones <= 0.45);
    assert.ok(cheeks <= 0.65);
    if (fat >= 0.25) assert.ok(cheeks <= 0.3);
    const saved = saveText(sex, original);
    assert.doesNotMatch(saved.replace(/\b\d+ let\b/, ''), /[0-9#+−]/); // čísla jen u věku
    const result = loadText(saved);
    assert.equal(result.sex, sex);
    assert.doesNotMatch(saved, /tvář výš/); // nepravidelnost tváře popis nezmiňuje
    assert.deepEqual(difference(result.character, original).filter((k) => !HIDDEN.includes(k)), [], saved);
  }
}
assert.throws(() => loadText('bez hlavičky'));
assert.throws(() => loadText('Žena. qqqqq.'));
const person = readDescription('Žena s pihami, 65 let, shag', 'male').character;
assert.equal(person.shape.freckles, 0.65);
assert.equal(person.shape.age, 0.7); // 65 let
assert.match(describe(person), /Shag/);
assert.equal(readDescription('Muž bez pih', 'female').character.shape.freckles ?? 0, 0);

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
assert.equal(saveText('female', custom), 'Žena. Dlouhé vlasy. Modré oči. V lněném spodním prádle.');
const json = JSON.stringify({ sex: 'female', ...custom });
assert.deepEqual(loadConfig(json).character, custom);
assert.throws(() => loadConfig(json.replace('#0000ff', 'chybí')));
assert.throws(() => loadConfig(json.replace('0.78', '9')));
for (const [value, words] of [[14, 'Ježek.'], [60, 'Polodlouhé vlasy.'], [80, 'Dlouhé vlasy.']]) {
  const { character } = loadText('Muž. Délka vlasů ' + value);
  assert.equal(describe(character), words);
}
assert.equal(describe(readDescription('žena s pihami a výraznými vráskami', 'male').character), '75 let. Pihy.');
assert.equal(describe(readDescription('Muž, 37 let', 'female').character), '37 let.');
assert.equal(loadConfig(JSON.stringify({ ...JSON.parse(json), shape: { wrinkles: 1 } })).character.shape.age, 1); // starý formát: plné vrásky = 90 let
assert.ok(detailWeight(0.083, -0.02, -0.085, 0.031, 1, 0, 0) > 1);
console.log('Popis, historie a mimika v pořádku');
