import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { simplify } from '../packages/common/src/mesh/simplify.js';
import { countRegions } from '../packages/common/src/mesh/triangles.js';
import { findCrossings } from '../packages/common/src/mesh/layers.js';
import { addFaces, countFaces, planBase, planStrands } from '../packages/character/src/hair/detail.js';
import { latest, reduceCover } from '../packages/common/src/mesh/reduceCover.js';

// Oba kraje UV švu musí mít přesně stejnou polohu, jinak je koule pro zjednodušení rozstřižená.
const sphere = (x = 0) => {
  const geometry = new THREE.SphereGeometry(1, 64, 48).translate(x, 0, 0);
  const { array } = geometry.attributes.position;
  array.forEach((v, i) => { array[i] = Math.round(v * 1e5) / 1e5 + 0; });
  return geometry;
};
const size = (geometry) => geometry.index.count / 3;

// Tělo a hlava dodrží každá svůj cíl a na hranici nevznikne mezera.
{
  const geometry = sphere();
  const { position, normal, uv } = geometry.attributes;
  const region = Uint8Array.from({ length: position.count }, (_, i) => (position.getY(i) > 0.3 ? 1 : 0));
  for (const targets of [[300, 900], [1200, 200], [300, 1e6], [1e6, 1e6]]) {
    const index = new Uint32Array(geometry.index.array);
    const full = countRegions(index, region);
    const [out] = await simplify([{ index, position: position.array, attributes: normal.array, weights: [0.3, 0.3, 0.3], uv: uv.array, region, targets }]);
    countRegions(out, region).forEach((n, part) => {
      const goal = Math.min(full[part], targets[part]);
      assert.ok(Math.abs(n - goal) <= Math.max(30, goal * 0.08), `oblast ${part}: ${n} místo ${goal}`);
    });
    const at = (i) => [0, 1, 2].map((k) => Math.round(position.array[i * 3 + k] * 1e5) + 0).join();
    const edges = new Map();
    for (let i = 0; i < out.length; i += 3) for (let k = 0; k < 3; k++) {
      const id = [at(out[i + k]), at(out[i + ((k + 1) % 3)])].sort().join('|');
      edges.set(id, (edges.get(id) ?? 0) + 1);
    }
    assert.ok([...edges.values()].every((n) => n % 2 === 0), 'Síť zůstala uzavřená');
  }
}

// Holá lebka zůstane kulatá i s málo trojúhelníky: temeno a týl se nesmí zploštit na velké rovné plochy.
{
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(fs.readFileSync(new URL('../packages/character/src/body/models/body_male_lod0.glb', import.meta.url))).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (/** @type {any} */ (m).isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000), shape = new BodyShape(new Rig(scene, skin), meshes, 'male');
  shape.apply({});
  const { position0, index, regions = shape.regions } = shape.skin, { y } = shape.face.eye, { uv } = skin.geometry.attributes;
  const { position, normal } = shape.detailSource(skin, 7000);
  const all = countRegions(index.array, regions);
  const [out] = await simplify([{ index: new Uint32Array(index.array), position, attributes: normal, weights: [0.3, 0.3, 0.3], uv: uv.array, region: regions, targets: [all[0], 1500] }]);
  // Jak hluboko pod původním povrchem leží středy stran a ploch.
  const center = new THREE.Vector3(0, y + 0.03, 0.045), ray = new THREE.Ray(center), hit = new THREE.Vector3();
  const top = [];
  for (let i = 0; i < position0.length; i += 3) if (regions[i / 3] && position0[i + 1] > y + 0.06) top.push(new THREE.Vector3().fromArray(position0, i));
  const faces = [];
  for (let i = 0; i < out.length; i += 3) if (regions[out[i]] && [0, 1, 2].some((k) => position0[out[i + k] * 3 + 1] > y + 0.03)) faces.push([0, 1, 2].map((k) => new THREE.Vector3().fromArray(position0, out[i + k] * 3)));
  let worst = 0;
  for (let i = 0; i < top.length; i += Math.ceil(top.length / 400)) {
    ray.direction.copy(top[i]).sub(center).normalize();
    let far = 0;
    for (const [a, b, c] of faces) if (ray.intersectTriangle(a, b, c, false, hit)) far = Math.max(far, hit.distanceTo(center));
    if (far) worst = Math.max(worst, top[i].distanceTo(center) - far);
  }
  assert.ok(worst > 0 && worst < 0.005, `lebka je zploštělá o ${(1000 * worst).toFixed(1)} mm`);
}

// Oděvy sdílejí jeden rozpočet, žádný kus nezmizí a plný počet se dá vrátit.
{
  const pieces = [sphere(), sphere(3)].map((geometry) => {
    const full = geometry.index;
    return { geometry, full, position: geometry.attributes.position.array, current: () => full };
  });
  const sum = () => pieces.reduce((n, { geometry }) => n + size(geometry), 0);
  const all = sum();
  for (const budget of [4000, 800]) {
    await reduceCover(simplify, pieces, budget);
    assert.ok(sum() <= budget && sum() > budget * 0.9, `oděvy: ${sum()} z ${budget}`);
    assert.ok(pieces.every(({ geometry }) => size(geometry) > budget * 0.3));
  }
  // Kus vyměněný během výpočtu se nesmí přepsat starým výsledkem.
  const job = reduceCover(simplify, pieces, 1000);
  pieces[0].current = () => null;
  const before = pieces[0].geometry.index;
  await job;
  assert.equal(pieces[0].geometry.index, before);
  await reduceCover(simplify, pieces, Infinity);
  assert.equal(sum(), all);
}

// Dvě těsné vrstvy: bez kontroly se po zjednodušení protnou, s kontrolou ne a cíl zůstane dodržený.
{
  const layers = [1, 1.004].map((r) => sphere().scale(r, r, r));
  const own = layers[0].attributes.position.count;
  const join = (name) => Float32Array.from(layers.flatMap((g) => [...g.attributes[name].array]));
  const position = join('position');
  const full = Uint32Array.from([...layers[0].index.array, ...layers[1].index.array.map((i) => i)].map((i, k) => (k < layers[0].index.count ? i : i + own)));
  const layer = Int8Array.from({ length: own * 2 }, (_, i) => (i < own ? 0 : 1));
  const part = { cover: true, position, uv: join('uv'), attributes: join('normal'), weights: [0.3, 0.3, 0.3], triangles: 6000 };
  const [loose] = await simplify([{ ...part, index: full.slice() }]);
  const [apart] = await simplify([{ ...part, index: full.slice(), guard: { poses: [position], layer, obstacles: null } }]);
  const count = (index) => findCrossings(position, index, layer).length;
  assert.equal(count(full), 0);
  assert.ok(count(loose) > 0, 'Zkouška musí mít co opravovat');
  assert.ok(count(apart) < count(loose) / 2, `průniky ${count(loose)} → ${count(apart)}`);
  assert.ok(apart.length / 3 <= 6000 * 1.03);
}

// Rychlé požadavky se slijí: jeden běží, další už jen jednou.
{
  let runs = 0;
  const run = latest(async () => { runs++; await new Promise((r) => setTimeout(r, 5)); });
  await Promise.all([run(), run(), run(), run()]);
  assert.equal(runs, 2);
}
console.log('Počty trojúhelníků v pořádku');

// Vlasy: základ a prameny se vejdou do počtu, menší výběr je podmnožinou většího a krok jen vynechává vrcholy.
{
  const parts = [];
  let from = 0;
  const add = (part) => { parts.push({ from, ...part }); from += part.rows * part.cols; };
  for (let i = 0; i < 20; i++) add({ rows: 17, cols: 9, base: true });
  for (let i = 0; i < 1000; i++) add({ rows: 7, cols: 2, coil: i % 2 === 0 });
  for (const part of [parts[0], parts[20], { from: 0, rows: 6, cols: 3, cap: 18 }]) for (const step of [1, 2, 3, 4]) for (const around of [1, 2]) {
    const out = [];
    addFaces(out, part, step, around);
    assert.equal(out.length / 3, countFaces(part, step, around));
    assert.ok(out.every((v) => v === part.cap || (v >= part.from && v < part.from + part.rows * part.cols)));
  }
  const chosen = [];
  for (const budget of [12000, 6000, 3000]) {
    const { level, target } = planBase(parts, 800, budget);
    const base = Math.min(800, target) + parts.filter((part) => part.base).reduce((sum, part) => sum + countFaces(part, ...level), 0);
    assert.ok(base <= budget);
    const { picked, widen, cover } = planStrands(parts, budget - base);
    assert.ok(base + picked.reduce((sum, [part, step]) => sum + countFaces(part, step), 0) <= budget);
    assert.ok(picked.length && widen >= 1 && cover <= 1);
    chosen.push(new Set(picked.map(([part]) => part)));
  }
  assert.ok([...chosen[2]].every((part) => chosen[0].has(part)), 'nižší detail vlasů je podmnožinou vyššího');
}
