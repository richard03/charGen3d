import { separate } from '../src/hair/separate.js';
import assert from 'node:assert/strict';
import { BufferAttribute, Matrix4, Vector3 } from 'three';
import { BodyField } from '../src/hair/collide.js';

const attribute = (values) => new BufferAttribute(new Float32Array(values), 3);
const identity = new Matrix4();
const bone = { matrixWorld: new Matrix4() };
const mesh = { matrixWorld: identity, bindMatrix: identity, bindMatrixInverse: identity };
// Velký trojúhelník přes několik buněk, normály směrem k +Z.
const field = new BodyField({
  position: attribute([0, 0, 0, 0.3, 0, 0, 0, 0.3, 0]),
  normal: attribute([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  bones: new Uint16Array(12),
  weights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  index: new BufferAttribute(new Uint16Array([0, 1, 2]), 1),
}, { bones: [bone], boneInverses: [identity] });

for (const x of [0, -0.75, 0.4]) {
  bone.matrixWorld.makeTranslation(x, 0, 0);
  field.pose(mesh);
  const p = new Vector3(x + 0.005, 0.005, -0.012);
  assert.equal(field.pushOut(p, 0.015), true);
  assert.ok(Math.abs(p.z - 0.008) < 1e-6);
  assert.equal(field.pushOut(p, 0.015), true);
  assert.ok(Math.abs(p.z - 0.015) < 1e-6);
  assert.equal(field.pushOut(p, 0.015), false);
  assert.equal(field.pushOut(new Vector3(x - 0.022, 0.01, 0), 0.01), false);
  assert.equal(field.pushOut(new Vector3(x + 0.1, 0.1, -0.039), 0.01), false);
  if (x) assert.equal(field.pushOut(new Vector3(0.01, 0.01, 0), 0.01), false);
}

const strand = () => {
  const pos = [new Vector3(0, 1, 1), new Vector3(0, 0.98, 1)];
  return { pos, prev: pos.map((v) => v.clone()), kind: { pins: 1 }, gaps: [0, 0.01], lengths: [0, 0.02], contact: [0, 0] };
};
const a = strand();
const b = strand();
separate([a, b], field);
assert.ok(a.pos[1].distanceTo(b.pos[1]) > 0.005);
assert.ok(a.pos[1].equals(a.prev[1]));
assert.ok(a.pos[0].equals(b.pos[0]));
console.log('Kolize vlasů v pořádku');
