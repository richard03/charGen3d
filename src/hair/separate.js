import { Vector3 } from 'three';

// Široká fáze podle osy X. Každý pár zpracujeme jen jednou.
export function separate(chains, field) {
  const points = [];
  for (const chain of chains) {
    for (let i = chain.kind.pins; i < chain.pos.length; i++) {
      const p = chain.pos[i];
      const radius = chain.gaps[i] * 0.8;
      points.push({ chain, i, p, radius, left: p.x - radius, right: p.x + radius });
    }
  }
  points.sort((a, b) => a.left - b.left);
  const delta = new Vector3();
  const before = new Vector3();
  function move({ p, chain, i }, sign) {
    before.copy(p);
    p.addScaledVector(delta, sign);
    chain.prev[i].add(before.subVectors(p, before));
    chain.contact[i] = 1;
  }
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    for (let j = i + 1; j < points.length && points[j].left < a.right; j++) {
      const b = points[j];
      if (a.chain === b.chain) continue;
      const gap = a.radius + b.radius;
      delta.subVectors(a.p, b.p);
      if (delta.lengthSq() >= gap * gap) continue;
      const distance = delta.length();
      if (!distance) delta.set(1, 0, 0);
      delta.setLength(Math.min(0.003, (gap - distance) * 0.5));
      move(a, 1);
      move(b, -1);
    }
  }
  for (const { chain, i, p } of points) {
    if (!chain.contact[i]) continue;
    chain.contact[i] = 0;
    before.copy(p);
    const parent = chain.pos[i - 1];
    delta.subVectors(p, parent).clampLength(0, chain.lengths[i] * 1.03);
    p.copy(parent).add(delta);
    field.pushOut(p, chain.gaps[i]);
    chain.prev[i].add(before.subVectors(p, before));
  }
}
