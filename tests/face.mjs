// Šířka čela, výška lícních kostí a zkušební ženský obličej na obou sítích používaných v prohlížeči.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FACE_TRIAL } from '../packages/character/src/face/face.js';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { appearance } from '../packages/character/src/body/age.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { describe, readDescription } from '../packages/character/src/text/describe.js';

assert.equal(describe(readDescription('Diamantový obličej.', 'female').character), 'Diamantový obličej.');
// Charakter rysů stojí až u podstatného jména, slova se nepopírají a přídavné jméno před ním dál patří k obličeji.
assert.equal(describe(readDescription('Oválný obličej, androgynní obličej.', 'male').character), 'Oválný androgynní obličej.');
assert.equal(readDescription('Baculatý androgynní obličej.', 'male').character.shape.cheeks, 0.9);
{
  const { character } = readDescription('Obličej.', 'male');
  const text = describe({ ...character, shape: { ...character.shape, eyeOpen: -0.44, eyeDepth: 0.37, eyeSize: 0.35 } });
  assert.ok(!/vykulen|vesel/.test(text), text);
}

// Šikmé oči jsou užší než přivřené a v popisu zůstanou šikmé.
for (const sex of ['male', 'female']) {
  const [slanted, narrow] = ['Šikmé oči.', 'Přivřené oči.'].map((text) => readDescription(text, sex).character);
  assert.ok(slanted.shape.eyeOpen < narrow.shape.eyeOpen && slanted.shape.eyeTilt > 0.5);
  assert.match(describe(slanted), /šikmé oči/i);
}

for (const sex of ['male', 'female']) for (const lod of [0, 1]) {
  const data = await fs.readFile(new URL(`../packages/character/src/body/models/body_${sex}_lod${lod}.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000);
  const body = new BodyShape(new Rig(scene, skin), meshes, sex);
  // Hubená žena si na rozdíl od muže nechá větší část objemu: její základ je štíhlý sám o sobě.
  const calf = (params) => { body.apply(params); return body.byName.get('calf_l').plan.radius[1]; };
  const [starved, slim] = [calf({ fat: -1, muscle: -1 }), calf({ fat: -0.5 })];
  assert.ok(sex === 'female' ? starved > 0.7 && starved < 0.8 && slim > 0.93 : starved < 0.62, `${sex}: hubená postava ${starved}, štíhlá ${slim}`);
  assert.ok(starved < slim && slim < 1);
  body.apply({});
  const { position, position0 } = body.skin;
  const { y } = body.face.eye;
  // Nejbližší vrchol na původním povrchu, souřadnice v mm vůči výšce očí.
  const landmark = (x, u, z) => {
    let best = Infinity;
    let index;
    for (let i = 0; i < position0.length; i += 3) {
      const d = Math.hypot(position0[i] * 1000 - x, (position0[i + 1] - y) * 1000 - u, position0[i + 2] * 1000 - z);
      if (d < best) { best = d; index = i / 3; }
    }
    return index;
  };
  const cheek = landmark(52, -30, 112);
  const temple = landmark(55, 42, 100);
  const nose = landmark(0, -32, 167);
  const apply = (text) => {
    const { shape } = readDescription(text, sex).character;
    body.apply({ ...shape, ...appearance(shape, sex) });
    for (const mesh of body.meshes) assert.ok(mesh.position.array.every(Number.isFinite), text);
  };
  apply('');
  const base = position.array.slice();
  apply('vysoké lícní kosti');
  assert.ok(position.getY(cheek) > base[cheek * 3 + 1] + 0.002);
  assert.ok(position.getX(cheek) > base[cheek * 3] + 0.001, 'vysoké lícní kosti vystoupí, jinak nejsou vidět');
  // Orlí nos: hřbet se vyklene nad přímku od kořene ke špičce. Zapadlá ústa vezmou s sebou i horní ret.
  const ridge = [-8, -12, -16, -20, -24].map((u) => {
    let at = 0, best = -Infinity;
    for (let i = 0; i < position0.length; i += 3) {
      const off = Math.abs((position0[i + 1] - y) * 1000 - u);
      if (Math.abs(position0[i]) < 0.003 && off < 3 && position0[i + 2] * 1000 - off * 4 > best) { best = position0[i + 2] * 1000 - off * 4; at = i / 3; }
    }
    return at;
  });
  const root = landmark(0, 0, 135);
  const bulge = () => Math.max(...ridge.map((i) => {
    const k = (position.getY(i) - position.getY(root)) / (position.getY(nose) - position.getY(root));
    return position.getZ(i) - position.getZ(root) - k * (position.getZ(nose) - position.getZ(root));
  }));
  apply('rovný nos');
  const straight = bulge();
  apply('orlí nos');
  assert.ok(bulge() > straight + 0.006, `${sex}: hrb orlího nosu ${bulge()}, rovný ${straight}`);
  const upperLip = landmark(0, -64, 160);
  apply('zapadlá ústa');
  assert.ok(position.getZ(upperLip) < base[upperLip * 3 + 2] - (sex === 'male' ? 0.007 : 0.005), // ženská ústa jsou o něco hlouběji už v klidu
     `${sex}: horní ret zapadlých úst ${base[upperLip * 3 + 2] - position.getZ(upperLip)}`);
  apply('široké čelo');
  assert.ok(position.getX(temple) > base[temple * 3] + 0.002);
  assert.ok(Math.abs(position.getX(cheek) - base[cheek * 3]) < 1e-6);
  // Zkušební obličej mění jen ženu a po vypnutí nezanechá stopu.
  FACE_TRIAL.codex = true;
  apply('');
  assert.equal(position.array.some((v, i) => v !== base[i]), sex === 'female');
  if (sex === 'female') assert.ok(position.getZ(nose) < position0[nose * 3 + 2]);
  apply('velký nos, velké mandlové oči, plné rty');
  FACE_TRIAL.codex = false;
  apply('');
  assert.ok(position.array.every((v, i) => v === base[i]));
}
console.log('Obličej v pořádku');
