// Geometrie obličeje na obou sítích používaných v prohlížeči.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BodyShape } from '../src/shape/shape.js';
import { readDescription } from '../src/character/describe.js';

globalThis.document ??= { querySelector: () => null };
const { Rig } = await import('../src/rig.js');

for (const lod of [0, 1]) {
  const data = await fs.readFile(new URL(`../public/models/body_female_lod${lod}.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000);
  const body = new BodyShape(new Rig(scene, skin), meshes, 'female');
  const { position, position0 } = body.skin;
  const { y } = body.face.eye;
  // Nejbližší vrchol na původním povrchu, souřadnice v mm vůči výšce očí.
  function landmark(x, u, z) {
    let best = Infinity;
    let index;
    for (let i = 0; i < position0.length; i += 3) {
      const d = Math.hypot(position0[i] * 1000 - x, (position0[i + 1] - y) * 1000 - u, position0[i + 2] * 1000 - z);
      if (d < best) { best = d; index = i / 3; }
    }
    return index;
  }
  const cheek = landmark(52, -30, 112);
  const nose = landmark(0, -32, 167);
  const temple = landmark(55, 42, 100);
  const apply = (text) => body.apply(readDescription(text, 'female')[0].character.shape);
  apply('');
  const base = position.array.slice();
  assert.ok(base[nose * 3 + 2] < position0[nose * 3 + 2]);
  apply('vysoké lícní kosti');
  assert.ok(position.getY(cheek) > base[cheek * 3 + 1] + 0.002);
  assert.equal(position.getX(cheek), base[cheek * 3]);
  apply('široké čelo');
  assert.ok(position.getX(temple) > base[temple * 3] + 0.002);
  assert.equal(position.getX(cheek), base[cheek * 3]);
  apply('velký nos, velké mandlové oči, plné rty');
  assert.ok(position.getZ(nose) > base[nose * 3 + 2]);
  for (const mesh of body.meshes) assert.ok(mesh.position.array.every(Number.isFinite));
  apply('');
  assert.ok(position.array.every((v, i) => v === base[i]));
}
