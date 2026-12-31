// Plášť v klidu a při skutečném pohybu, jak ho řídí mozek postavy: drží ve sponě, rozevírá se vpředu, při běhu vlaje dozadu,
// neposkakuje, po gestech nezůstane nabodnutý na paži a po zastavení se uklidní.
// node tools/test_cape.mjs [male|female] omezí kontrolu na jednu kostru.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { prepareCorrectives } from '../packages/character/src/body/correct.js';
import { Flesh } from '../packages/character/src/body/flesh.js';
import { Brain } from '../packages/character/src/behavior/brain.js';
import { Wardrobe } from '../packages/clothes/src/linen.js';
import { piece } from '../packages/clothes/src/outfit.js';
import { crossings } from './cloth_intersections.mjs';

let state = 0; // stejné semínko dá stejný pohyb
Math.random = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const cape = (options) => piece('cape', undefined, options);
const outfits = [
  ...['center', 'left', 'right'].map((clasp) => ({ name: `spona ${clasp}`, outfit: [cape({ clasp })], all: true })),
  { name: 'krátký přes sukni a opasek', outfit: [cape({ length: 'knee' }), piece('skirt', undefined, { width: 'wide' }), piece('belt', undefined, { pouch: 'yes' })] },
  { name: 'dlouhý přes tuniku', outfit: [cape({ length: 'ankle' }), piece('tunic', undefined, { length: 'knee' })] },
  { name: 'přes zbroj', outfit: [cape(), piece('gambeson', undefined, { length: 'waist' }), piece('armor')] },
];
// node tools/test_cape.mjs [male|female] [pořadí oděvu od 0] omezí kontrolu na jednu kostru a jeden oděv.
const [,, onlySex, onlyOutfit] = process.argv;
// Části pro souběžné spuštění, viz tools/test.mjs.
if (onlySex === '--parts') {
  console.log(JSON.stringify(['male', 'female'].flatMap((sex) => outfits.map((_, i) => [sex, String(i)]))));
  process.exit();
}
assert.ok((!onlySex || ['male', 'female'].includes(onlySex)) && (!onlyOutfit || outfits[onlyOutfit]), 'Neznámá kostra nebo oděv');
for (const sex of ['male', 'female']) {
  if (onlySex && sex !== onlySex) continue;
  for (const { name, outfit, all } of onlyOutfit ? [outfits[onlyOutfit]] : outfits) {
    const bytes = fs.readFileSync(new URL(`../packages/character/src/body/models/body_${sex}_lod0.glb`, import.meta.url));
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
    const meshes = [];
    scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
    const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000);
    const rig = new Rig(scene, skin), correct = prepareCorrectives(skin), shape = new BodyShape(rig, meshes, sex), scale = shape.metrics.size;
    const body = { sex, shape, skins: [skin] };
    body.flesh = new Flesh(body);
    shape.apply({}); correct(shape.params); body.shapeUsed = {};
    const wardrobe = new Wardrobe(body);
    wardrobe.update(outfit);
    const mesh = wardrobe.parts.get('cape:tube'), cloth = mesh.cloth, { M, N, x, pin } = cloth, { clasp } = outfit[0];
    mesh.geometry.setIndex(cloth.thin(mesh.cutIndex, 4000));
    const position = mesh.geometry.attributes.position, pierced = () => cloth.pierced(0) || cloth.pierced(1);
    // Klidový tvar.
    const at = (k, j) => [0, 1, 2].map((c) => cloth.rest[3 * (k * M + j) + c]);
    const label = `${sex} ${name}`;
    for (const j of [0, M - 1]) assert.ok(Math.hypot(...at(0, j).map((v, c) => v - pin.getComponent(c))) < 0.023 * scale, `${label}: spona drží oba cípy`);
    assert.ok(clasp === 'center' ? Math.abs(pin.x) < 0.03 : pin.x * (clasp === 'left' ? 1 : -1) * Math.sign(shape.byName.get('upperarm_l').pos.x) > 0.05, `${label}: spona je na své straně`);
    if (clasp === 'center') for (const k of [N >> 1, N - 1]) assert.ok(at(k, 0)[0] > 0 && at(k, M - 1)[0] < 0 && at(k, 0)[2] > pin.z - 0.2 * scale, `${label}: rozevírá se vpředu`);
    assert.ok(at(N - 1, M >> 1)[2] < pin.z - 0.1 * scale, `${label}: vzadu visí za zády`);
    for (const move of ['walkTo', 'runTo', 'squat', ...(all ? ['wave', 'waveLeft', 'stretch', 'armsUp', 'armsForward', 'armsOut', 'jump'] : [])]) {
      state = 1;
      const brain = new Brain({ behavior: {} }), go = /To$/.test(move);
      brain.setRig(rig);
      const tick = () => { brain.update(1 / 60); scene.updateMatrixWorld(true); wardrobe.animate(1 / 60); };
      for (let i = 0; i < 40; i++) tick();
      if (move === 'walkTo') { let n = 0; crossings(skin, mesh, (i) => { if (!/thumb|index|middle|ring|pinky/.test(skin.skeleton.bones[skin.geometry.attributes.skinIndex.getX(i)].name)) n++; }); assert.ok(n <= 6, `${label}: v klidu kůže kromě prstů neprochází (${n})`); }
      if (go) brain[move](0, move === 'runTo' ? 8 : 4);
      else brain.command([{ type: 'gesture', name: move === 'waveLeft' ? 'wave' : move, side: move === 'waveLeft' ? 1 : -1, count: 1 }]);
      const hem = 3 * ((N - 1) * M + (M >> 1)), neck = 3 * (M >> 1);
      let last = null, jump = 0, holes = 0, opened = 0, trail = 0, frames = 0, sides = 0;
      for (let f = 0; f < 600 && (brain.busy || brain.move); f++) {
        tick(); frames++;
        if (!f && move.startsWith('wave')) {
          assert.deepEqual(cloth.open.map(Boolean), [move === 'waveLeft', move === 'wave'], `${label} ${move}: od začátku se odhrne jen správný cíp`);
        }
        assert.ok(position.array.every(Number.isFinite));
        // Největší průměrný posun celé kreslené látky vůči tělu během jednoho snímku.
        if (last) { let sum = 0; for (let i = 0; i < position.array.length; i += 3) sum += Math.hypot(position.array[i] - last[i], position.array[i+1] - last[i+1], position.array[i+2] - last[i+2]); jump = Math.max(jump, sum / position.count); }
        last = position.array.slice();
        if (pierced()) holes++;
        if (cloth.open[0] || cloth.open[1]) opened++;
        trail += x[neck + 2] - x[hem + 2]; sides++;
      }
      // Po gestu si postava ještě přešlápne do základního postoje. Klid látky se měří, až když 1,5 s stojí.
      for (let i = 0, still = 0; i < 150 || (still < 90 && i < 600); i++) { tick(); still = brain.move ? 0 : still + 1; }
      const before = x.slice(); tick();
      const rest = x.slice(); tick();
      let settled = 0, shake = 0; // chvění: o kolik se rychlost změní mezi dvěma snímky
      for (let i = 0; i < x.length; i++) shake += Math.abs(x[i] - 2 * rest[i] + before[i]) * 60 / (M * N);
      for (let i = 0; i < x.length; i += 3) settled += Math.hypot(x[i] - rest[i], x[i+1] - rest[i+1], x[i+2] - rest[i+2]) * 60 / (M * N);
      console.log(`${label} ${move}: posun za snímek nejvýš ${(1000 * jump).toFixed(0)} mm, lem za límcem ${(trail / sides).toFixed(2)} m, paže skrz ${holes}/${frames}, po zastavení ${settled.toFixed(3)} m/s, chvění ${shake.toFixed(3)}${pierced() ? ', NABODNUTÝ' : ''}`);
      assert.ok(frames > 20, `${label} ${move}: pohyb proběhl`);
      assert.ok(jump < 0.1, `${label} ${move}: plášť přeskočil`);
      assert.ok(!pierced(), `${label} ${move}: paže zůstala v látce`);
      // Paže vyjde rozparkem bez jediného průniku. Běžný švih plášť neodhrnuje.
      if (go || move === 'squat') assert.equal(opened, 0, `${label} ${move}: plášť se odhrnul zbytečně`);
      else {
        assert.ok(opened > 20, `${label} ${move}: cíp se neodhrnul`);
        assert.equal(holes, 0, `${label} ${move}: ruka prochází látkou (${holes} snímků)`);
      }
      assert.deepEqual(cloth.open, [0, 0], `${label} ${move}: cíp se po spuštění paží vrátil`);
      if (go) assert.ok(holes < 0.05 * frames, `${label} ${move}: paže prochází látkou`);
      if (move === 'runTo') assert.ok(trail / sides > 0.12, `${label}: při běhu vlaje dozadu`);
      assert.ok(shake < 0.15, `${label} ${move}: látka se v klidu chvěje`);
      assert.ok(settled < 0.12, `${label} ${move}: po zastavení se neuklidnil`);
    }
  }
}
console.log('Plášť v pořádku');
