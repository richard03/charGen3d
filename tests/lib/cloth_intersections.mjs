import { Box3, Vector3, Ray } from 'three';

// Hrany první sítě proti trojúhelníkům druhé po aplikaci kostry.
// Mřížka po 5 cm omezuje počet testů. Dotek samotného koncového bodu se nepočítá.
// onHit(i, j, t) dostane vrcholy protnuté hrany a polohu průsečíku na ní (0 u i, 1 u j).
export function crossings(a, b, onHit = null) {
  const vertices = m => Array.from({ length: m.geometry.attributes.position.count },
    (_, i) => m.getVertexPosition(i, new Vector3()).applyMatrix4(m.matrixWorld));
  const u = vertices(a), v = vertices(b);
  const ix = a.geometry.index.array, jx = b.geometry.index.array;
  const ray = new Ray(), pos = new Vector3(), box = new Box3(), cells = new Map(), edges = new Set();
  function visit(points, callback) {
    box.setFromPoints(points);
    const min = box.min.multiplyScalar(20).floor(), max = box.max.multiplyScalar(20).floor();
    for (let x = min.x; x <= max.x; x++) for (let y = min.y; y <= max.y; y++) {
      for (let z = min.z; z <= max.z; z++) callback((x * 100 + y) * 100 + z);
    }
  }
  for (let j = 0; j < jx.length; j += 3) {
    const tri = [v[jx[j]], v[jx[j + 1]], v[jx[j + 2]]];
    visit(tri, key => {
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(tri);
    });
  }
  let n = 0;
  for (let i = 0; i < ix.length; i += 3) for (let t = 0; t < 3; t++) {
    const ia = ix[i + t], ib = ix[i + (t + 1) % 3];
    const edge = Math.min(ia, ib) * u.length + Math.max(ia, ib);
    if (edges.has(edge)) continue;
    edges.add(edge);
    const start = u[ia], end = u[ib], len = start.distanceTo(end);
    let hit = false;
    ray.origin.copy(start);
    ray.direction.subVectors(end, start).normalize();
    visit([start, end], key => {
      if (hit) return;
      for (const tri of cells.get(key) ?? []) {
        if (!ray.intersectTriangle(...tri, false, pos)) continue;
        const d = start.distanceTo(pos);
        if (d > 1e-6 && d < len - 1e-6) { hit = true; break; }
      }
    });
    if (hit) {
      n++;
      onHit?.(ia, ib, start.distanceTo(pos) / len);
    }
  }
  return n;
}
