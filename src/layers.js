// Průniky vrstev oblečení a kůže. Běží ve workeru, proto jen čistá pole bez three.js.

const CELL = 0.025; // m
const cellOf = (x) => Math.floor(x / CELL) + 512;
const keyOf = (x, y, z) => (x * 1024 + y) * 1024 + z;

// Kde hrany jedné vrstvy protínají trojúhelníky jiné. layer: vrstva každého vrcholu, −1 se nekontroluje.
// Od vrcholu `fixed` dál jsou neměnné překážky, ty se navzájem nezajímají. keep omezí hledání na dané buňky.
// Vrátí [{ x, y, z, a, b }], a a b jsou vrstvy.
export function findCrossings(position, index, layer, fixed = Infinity, keep = null) {
  const P = position;
  const triangles = [];
  const cells = [new Map(), new Map()]; // vlastní trojúhelníky a překážky
  const range = [0, 0, 0, 0, 0, 0];
  const bounds = (...ids) => {
    for (let k = 0; k < 3; k++) {
      let low = Infinity, high = -Infinity;
      for (const i of ids) { low = Math.min(low, P[3 * i + k]); high = Math.max(high, P[3 * i + k]); }
      range[k] = cellOf(low);
      range[k + 3] = cellOf(high);
    }
  };
  const HALF = CELL * 0.8661; // polovina úhlopříčky buňky
  const centre = (c) => (c - 511.5) * CELL;
  // Buňky, kterými trojúhelník prochází. Velké trojúhelníky mají v obálce většinu buněk daleko od své roviny.
  const cover = (t, visit) => {
    const a = 3 * index[t], b = 3 * index[t + 1], c = 3 * index[t + 2];
    bounds(index[t], index[t + 1], index[t + 2]);
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const limit = HALF * Math.hypot(nx, ny, nz);
    for (let x = range[0]; x <= range[3]; x++) for (let y = range[1]; y <= range[4]; y++) for (let z = range[2]; z <= range[5]; z++) {
      const d = (centre(x) - P[a]) * nx + (centre(y) - P[a + 1]) * ny + (centre(z) - P[a + 2]) * nz;
      if (Math.abs(d) <= limit && visit(keyOf(x, y, z))) return true;
    }
    return false;
  };
  // Vlastní trojúhelníky jsou v poli index před překážkami; z překážek stačí ty, které s nimi sdílejí buňku.
  for (let t = 0; t < index.length; t += 3) {
    if (layer[index[t]] < 0) continue;
    const solid = index[t] >= fixed;
    if (keep && !cover(t, (key) => keep.has(key))) continue;
    if (solid && !cover(t, (key) => cells[0].has(key))) continue;
    triangles.push(t);
    const grid = cells[solid ? 1 : 0];
    cover(t, (key) => {
      const list = grid.get(key);
      if (list) list.push(t);
      else grid.set(key, [t]);
    });
  }
  const hits = [];
  const seen = new Set();
  const n = position.length / 3;
  for (const t of triangles) for (let e = 0; e < 3; e++) {
    const i = index[t + e], j = index[t + ((e + 1) % 3)];
    const id = Math.min(i, j) * n + Math.max(i, j);
    if (seen.has(id)) continue;
    seen.add(id);
    const own = layer[i];
    const ox = P[3 * i], oy = P[3 * i + 1], oz = P[3 * i + 2];
    const dx = P[3 * j] - ox, dy = P[3 * j + 1] - oy, dz = P[3 * j + 2] - oz;
    const test = (list) => {
      for (const s of list) {
        const a = 3 * index[s], b = 3 * index[s + 1], c = 3 * index[s + 2];
        const other = layer[index[s]];
        if (other === own) continue;
        // Möller–Trumbore, parametr t podél hrany
        const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
        const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
        const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx;
        const det = ux * px + uy * py + uz * pz;
        if (Math.abs(det) < 1e-14) continue;
        const sx = ox - P[a], sy = oy - P[a + 1], sz = oz - P[a + 2];
        const u = (sx * px + sy * py + sz * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
        const v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const at = (vx * qx + vy * qy + vz * qz) / det;
        if (at < 1e-4 || at > 1 - 1e-4) continue;
        hits.push({ x: ox + at * dx, y: oy + at * dy, z: oz + at * dz, a: own, b: other });
        return true;
      }
      return false;
    };
    bounds(i, j);
    const square = dx * dx + dy * dy + dz * dz || 1;
    search: for (let x = range[0]; x <= range[3]; x++) for (let y = range[1]; y <= range[4]; y++) for (let z = range[2]; z <= range[5]; z++) {
      // Buňky daleko od úsečky vynecháme.
      const cx = centre(x) - ox, cy = centre(y) - oy, cz = centre(z) - oz;
      const k = (cx * dx + cy * dy + cz * dz) / square;
      if ((cx - k * dx) ** 2 + (cy - k * dy) ** 2 + (cz - k * dz) ** 2 > HALF * HALF) continue;
      const key = keyOf(x, y, z);
      for (const grid of i >= fixed ? [cells[0]] : cells) {
        const list = grid.get(key);
        if (list && test(list)) break search;
      }
    }
  }
  return hits;
}

const near = (p, q, reach) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2 < reach * reach;
const samePair = (p, q) => (p.a === q.a && p.b === q.b) || (p.a === q.b && p.b === q.a);

function around(hits) {
  const keep = new Set();
  for (const { x, y, z } of hits) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    keep.add(keyOf(cellOf(x) + i, cellOf(y) + j, cellOf(z) + k));
  }
  return keep;
}

const append = (a, b) => { const out = new a.constructor(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
const REACH = [0.008, 0.014, 0.022]; // jak velké okolí průniku si ponechá původní síť, v dalších kolech větší

// run(lock) zjednoduší síť full; zamčené vrcholy (lock = 1) nechá. Kde se výsledek protne s jinou vrstvou a původní
// síť ne, zůstane okolí v plném detailu, tam mají obě vrstvy stejné trojúhelníky. Při malém cíli by zamčená místa
// ubrala síť jinde, proto vyhrává pokus s nejmenším počtem průniků, který cíl nepřekročí.
// guard: { poses: [vrcholy v každé póze], layer, obstacles: { index, layer, poses } | null }
export function keepApart(run, full, { poses, layer, obstacles }) {
  const own = layer.length;
  const all = obstacles ? append(layer, obstacles.layer) : layer;
  const others = obstacles ? obstacles.index.map((i) => i + own) : new Uint32Array(0);
  const worlds = poses.map((p, i) => (obstacles ? append(p, obstacles.poses[i]) : p));
  // Nové průniky v každé póze. Co se protíná už v plném detailu, zjednodušení nezpůsobilo.
  const caused = (index) => worlds.map((world) => {
    const hits = findCrossings(world, append(index, others), all, own);
    if (!hits.length) return hits;
    const before = findCrossings(world, append(full, others), all, own, around(hits));
    return hits.filter((h) => !before.some((b) => samePair(h, b) && near(h, b, 0.02)));
  });
  const lock = new Uint8Array(own);
  let best = run(null);
  let least = Infinity;
  let result = best;
  const limit = best.length * 1.03;
  for (let round = 0; ; round++) {
    const hits = caused(result);
    const count = hits.reduce((n, list) => n + list.length, 0);
    if (count < least) { best = result; least = count; }
    if (!count || round === REACH.length) return best;
    hits.forEach((list, pose) => pin(list, worlds[pose], layer, REACH[round], lock));
    result = run(lock);
    if (result.length > limit) return best;
  }
}

// Zamkne vrcholy obou vrstev v okolí průniků.
function pin(hits, world, layer, reach, lock) {
  if (!hits.length) return;
  const spots = new Map();
  for (const h of hits) {
    const key = keyOf(cellOf(h.x), cellOf(h.y), cellOf(h.z));
    if (!spots.has(key)) spots.set(key, []);
    spots.get(key).push(h);
  }
  const touches = (v) => {
    const p = { x: world[3 * v], y: world[3 * v + 1], z: world[3 * v + 2] };
    const [x, y, z] = [cellOf(p.x), cellOf(p.y), cellOf(p.z)];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const list = spots.get(keyOf(x + i, y + j, z + k));
      if (list?.some((h) => (h.a === layer[v] || h.b === layer[v]) && near(p, h, reach))) return true;
    }
    return false;
  };
  for (let v = 0; v < layer.length; v++) if (!lock[v] && layer[v] >= 0 && touches(v)) lock[v] = 1;
}
