import assert from 'node:assert/strict';
import * as THREE from 'three';
import { simplify } from '../packages/common/src/mesh/simplify.js';
import { countRegions } from '../packages/common/src/mesh/triangles.js';
import { findCrossings } from '../packages/common/src/mesh/layers.js';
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
