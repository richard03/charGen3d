// Šířka čela, výška lícních kostí a zkušební ženský obličej na obou sítích používaných v prohlížeči.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FACE_TRIAL } from '../packages/character/src/face/face.js';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { appearance } from '../packages/character/src/body/age.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { DRAWN } from '../packages/character/src/face/drawn.js';
import { LIMIT, noseShade } from '../tools/portraits/nose.mjs';
import { jawShade } from '../tools/portraits/jaw.mjs';
import { browDirt } from '../tools/portraits/brow.mjs';
import { keepDrawing, randomDrawing } from '../generators/index.js';
import { DRAWING } from '../packages/character/src/face/drawn.js';
import { ageOf } from '../packages/character/src/body/age.js';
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

// Po změně věku nezůstane kresba tváře z předlohy jiného věku, a co se hodí, to zůstane.
for (const sex of ['male', 'female']) {
  const at = (years) => randomDrawing(sex, ageOf(years), () => 0.5);
  const old = at(70);
  const young = keepDrawing(old, at(20), ageOf(70), ageOf(20));
  for (const [part, id] of Object.entries(young)) assert.ok(DRAWING[part].values[id].years <= 46, `${sex} ${part} ${id}`);
  assert.deepEqual(keepDrawing(old, at(20), ageOf(70), ageOf(69)), old);
  // Pro devadesátileté nemusí být blízká předloha, nejstarší dostupná se při dalším roce nemění.
  const oldest = at(89);
  assert.deepEqual(keepDrawing(oldest, randomDrawing(sex, ageOf(90), () => 0), ageOf(89), ageOf(90)), oldest);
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
  // Silný krk svalnaté postavy: vzadu vede z hlavy do zad bez boule, vpředu se hrdlo nevyklene nad jamku.
  if (sex === 'male') {
    body.apply({ neckWidth: 1, muscle: 0.83, fat: 0.42, chest: 0.83, neckLength: -0.35 });
    const size = body.metrics.size, rows = [];
    for (let u = -60; u >= -220; u -= 10) {
      const near = [];
      for (let i = 0; i < position.count; i++) if (position.getZ(i) < 0 && Math.abs(position.getX(i)) < 0.012 && Math.abs((position.getY(i) - body.skin.position.getY(landmark(0, 0, 135))) * 1000 / size - u) < 7) near.push(position.getZ(i) * 1000);
      if (near.length) rows.push([u, Math.min(...near)]);
    }
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i][1] < Math.min(...rows.slice(0, i).map(([, z]) => z)) + 2.5, `šíje se vyboulí: ${rows.map((r) => r.map(Math.round).join(':')).join(' ')}`);
    body.apply({});
  }
  // Vyklenuté čelo, ustupující profil a dlouhý obličej dohromady nesmí lebku zkosit: horní okraj čela zůstane skoro na místě.
  {
    const [brow, top] = [landmark(0, 50, 150), landmark(0, 105, 110)].map((i) => i * 3 + 2);
    const before = [position.array[brow], position.array[top]];
    body.apply({ foreheadSlope: 0.86, profile: 0.82, faceLength: 0.85, character: -0.6 });
    const [low, high] = [position.array[brow] - before[0], position.array[top] - before[1]].map((d) => d * 1000);
    assert.ok(low > 2 && low < 10 && high < 4, `${sex} ${lod}: čelo ${low} mm, nad čelem ${high} mm`);
    body.apply({});
  }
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
  // Pod nosem je obličej vykrojený dovnitř a horní ret z něj vystupuje, i když profil ustupuje.
  // Plný spodní ret je oblý: nejvíc vystupuje jeho střed, ne hrana u linky mezi rty.
  const depthAt = (u) => { // nejpřednější bod profilu v dané výšce vůči očím (mm)
    let best = -Infinity;
    for (let i = 0; i < position.count; i++) if (Math.abs(position0[3 * i]) < 0.004 && Math.abs((position0[3 * i + 1] - y) * 1000 - u) < 1.6) best = Math.max(best, position.getZ(i) * 1000);
    return best;
  };
  for (const shape of [{ brow: 0.1 }, { profile: 0.57, upperLip: -0.5, lips: -0.36 }]) {
    body.apply(shape);
    const lip = sex === 'male' ? -64 : -62;
    assert.ok(depthAt(lip) > depthAt(lip + 9) + 1, `${sex}: pod nosem ${depthAt(lip + 9)}, horní ret ${depthAt(lip)}`);
  }
  // Vystouplá ústa vezmou s sebou celou horní čelist, tedy i špičku nosu. Kořen nosu zůstane.
  for (const noseSize of [0, -1]) {
    body.apply({ noseSize });
    const [tipZ, rootZ] = [nose, root].map((i) => position.getZ(i));
    body.apply({ noseSize, mouthDepth: 1 });
    assert.ok(position.getZ(nose) > tipZ + 0.003, `${sex}: vystouplá ústa posunula nos o ${(1000 * (position.getZ(nose) - tipZ)).toFixed(1)} mm`);
    assert.ok(Math.abs(position.getZ(root) - rootZ) < 0.001);
  }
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

// Tlustá žena: končetiny a krk zesílí víc než u muže, bedra se vyplní a hýždě z nich příliš nevystupují.
{
  const load = async (sex) => {
    const data = await fs.readFile(new URL(`../packages/character/src/body/models/body_${sex}_lod0.glb`, import.meta.url));
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, '');
    const meshes = [];
    scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
    return new BodyShape(new Rig(scene, meshes.find((m) => m.geometry.attributes.position.count > 1000)), meshes, sex);
  };
  const [man, woman] = [await load('male'), await load('female')];
  const radius = (body, name) => body.byName.get(name).plan.radius[1];
  man.apply({ fat: 1 }); woman.apply({ fat: 1 });
  for (const name of ['upperarm_l', 'lowerarm_l', 'thigh_l', 'calf_l', 'neck_01']) assert.ok(radius(woman, name) > radius(man, name) + 0.05, `tlustá žena má tenké ${name}`);
  // Hloubka prohnutí: o kolik jsou hýždě dál vzadu než nejhlubší místo beder.
  const hollow = (fat) => {
    woman.apply({ fat });
    const { position } = woman.skin, pelvis = woman.byName.get('pelvis').next.y;
    const back = (low, high) => { const rows = []; for (let y = low; y < high; y += 0.02) { let z = Infinity; for (let i = 0; i < position.count; i++) if (Math.abs(position.getY(i) - pelvis - y) < 0.015 && Math.abs(position.getX(i)) < 0.1) z = Math.min(z, position.getZ(i)); if (z < Infinity) rows.push(z); } return rows; };
    return Math.max(...back(0.05, 0.25)) - Math.min(...back(-0.15, 0.05));
  };
  const [slim, fat] = [hollow(0), hollow(1)];
  console.log(`prohnutí zad: štíhlá ${(1000 * slim).toFixed(0)} mm, tlustá ${(1000 * fat).toFixed(0)} mm`);
  assert.ok(fat < slim + 0.005, `tlustá žena má prohnutá záda (${fat} proti ${slim})`);
}

// Kresba nosu nemá jednu půlku v plné černi, na jiné tváři by vypadala jako šmouha.
{
  const file = await fs.readFile(new URL('../packages/character/src/face/drawn.png', import.meta.url));
  const [W, H] = [file.readUInt32BE(16), file.readUInt32BE(20)];
  assert.deepEqual([...file.subarray(24, 29)], [8, 2, 0, 0, 0], 'atlas je osmibitové RGB bez prokládání');
  const parts = [];
  for (let at = 8; at < file.length;) { const size = file.readUInt32BE(at); if (file.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(file.subarray(at + 8, at + 8 + size)); at += size + 12; }
  const raw = inflateSync(Buffer.concat(parts)), line = W * 3, pixels = new Uint8Array(line * H);
  for (let y = 0; y < H; y++) for (let x = 0, type = raw[y * (line + 1)]; x < line; x++) {
    const o = y * line + x, a = x > 2 ? pixels[o - 3] : 0, b = y ? pixels[o - line] : 0, c = x > 2 && y ? pixels[o - line - 3] : 0;
    const p = a + b - c, [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
    pixels[o] = raw[y * (line + 1) + 1 + x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type];
  }
  const { WIDTH: w, HEIGHT: h, COLUMNS } = DRAWN;
  for (let n = 0; n < 92; n++) {
    const c = Math.floor(n / 3), cell = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cell[y * w + x] = pixels[((Math.floor(c / COLUMNS) * h + y) * W + (c % COLUMNS) * w + x) * 3 + n % 3];
    // U konce obočí a kořene nosu nezbyly kusy vlasů ani plný stín z předlohy. Několik bodů je stín v koutku.
    assert.ok(Math.max(...browDirt(cell, w)) <= 45, `obočí p${n + 1} má vedle sebe černé skvrny (${browDirt(cell, w)} bodů)`);
    // Pod čelistí nezbyl stín krku z předlohy, přes hřbet nosu nevede žádná čára.
    assert.equal(jawShade(cell, w), 0, `p${n + 1} má pod čelistí černou šmouhu`);
    for (let y = 236; y < 290; y++) {
      let across = 0;
      for (let x = w / 2 - 10; x < w / 2 + 10; x++) if ([-1, 0, 1].some((j) => cell[(y + j) * w + x] < 150)) across++;
      assert.ok(across < 12, `p${n + 1} má čáru přes nos`);
    }
    const [left, right] = noseShade(cell, w);
    assert.ok(Math.abs(left - right) <= LIMIT, `nos p${n + 1} má šmouhu na jedné straně (${left} a ${right} bodů)`);
  }
}
console.log('Obličej v pořádku');
