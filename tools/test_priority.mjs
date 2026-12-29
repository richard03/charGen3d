// Přednost vrchní vrstvy: pořadí posunů v hloubce, zakryté části pod šosy a úklid po svlečení.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ShaderLib } from 'three';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { prepareCorrectives } from '../packages/character/src/body/correct.js';
import { Flesh } from '../packages/character/src/body/flesh.js';
import { Wardrobe } from '../packages/clothes/src/linen.js';
import { piece } from '../packages/clothes/src/outfit.js';
import { landmarks } from '../packages/clothes/src/shell.js';
import { priorityVertex } from '../packages/clothes/src/priority.js';

assert.match(priorityVertex(ShaderLib.standard.vertexShader), /gl_Position = projectionMatrix \* nearer/);
for (const sex of ['male', 'female']) {
  const bytes = fs.readFileSync(new URL(`../packages/character/src/body/models/body_${sex}_lod0.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000);
  const rig = new Rig(scene, skin), correct = prepareCorrectives(skin), shape = new BodyShape(rig, meshes);
  const body = { sex, shape, skins: [skin] };
  body.flesh = new Flesh(body);
  shape.apply({}); correct(shape.params); body.shapeUsed = {};
  const wardrobe = new Wardrobe(body), original = skin.geometry, { waist, knee, centerZ } = landmarks(shape, true);
  // Posun na přivrácené (x) a odvrácené (w) straně v pásu výšek, vpředu nebo vzadu. Bez rukou.
  const shifts = (geometry, low, high, back) => {
    const { lift, restPosition = geometry.attributes.position } = geometry.attributes, near = [], far = [];
    for (let i = 0; i < lift.count; i++) {
      const y = restPosition.getY(i), z = restPosition.getZ(i) - centerZ;
      if (lift.getW(i) === 1 || y < low || y > high || Math.abs(restPosition.getX(i)) > (back ? 0.05 : 0.15) || (back ? z > -0.06 : z < 0.06)) continue;
      near.push(lift.getX(i)); far.push(lift.getW(i));
    }
    assert.ok(near.length, 'v pásu nejsou žádné body');
    return { near: [Math.min(...near), Math.max(...near)], far: [Math.min(...far), Math.max(...far)] };
  };
  const tube = (item) => wardrobe.parts.get(`${item}:tube`).geometry;
  const thigh = [knee + 0.12, waist - 0.15];
  for (const closure of ['closed', 'open']) {
    wardrobe.update([piece('tunic', undefined, { length: 'ankle' }), piece('coat', undefined, { length: 'knee', closure })]);
    for (const back of [true, false]) {
      const coat = shifts(tube('coat'), ...thigh, back), tunic = shifts(tube('tunic'), ...thigh, back);
      assert.ok(coat.near[0] > tunic.near[1], `${sex} ${closure}: kabát má přednost před tunikou`);
      assert.ok(coat.far[1] < tunic.far[0], `${sex} ${closure}: rub kabátu je za tunikou`);
      // Pod rozepnutým kabátem ustoupí tunika jen vzadu.
      assert.equal(tunic.near[1] < -0.05, back || closure === 'closed', `${sex} ${closure} ${back ? 'vzadu' : 'vpředu'}: ústup tuniky`);
    }
    const legs = shifts(original, waist - 0.3, waist - 0.12, true), low = shifts(tube('tunic'), 0, knee - 0.2, true);
    assert.ok(legs.near[1] < shifts(tube('tunic'), ...thigh, true).near[0], `${sex} ${closure}: tělo je za tunikou`);
    assert.ok(low.near[0] > 0, `${sex} ${closure}: pod lemem kabátu tunika neustupuje`);
  }
  wardrobe.update([]);
  assert.ok(original.attributes.lift.array.every((v) => v === 0), `${sex}: po svlečení posun zmizí`);
}
console.log('Přednost vrchní vrstvy v pořádku');
