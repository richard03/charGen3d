import * as THREE from 'three';

// Tělo pro kolize vlasů (a později šatů): skutečná kůže postavy v současné póze. Každý snímek se síť těla
// převede stejně jako na grafické kartě (každý vrchol podle svých kostí a vah), trojúhelníky se roztřídí do
// prostorové mřížky a bod se srazí s nejbližším z nich. Kolize tak kopíruje tělo i v ohybech kloubů.
const CELL = 0.04; // velikost buňky mřížky v metrech; větší než běžný trojúhelník těla
const BUCKETS = 1 << 14;

const hashOf = (x, y, z) => (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) & (BUCKETS - 1);

// Nejbližší bod trojúhelníku k bodu p (Ericson, Real-Time Collision Detection). a, b, c jsou indexy do pole P.
function closest(px, py, pz, P, a, b, c, out) {
  const ax = P[a]; const ay = P[a + 1]; const az = P[a + 2];
  const abx = P[b] - ax; const aby = P[b + 1] - ay; const abz = P[b + 2] - az;
  const acx = P[c] - ax; const acy = P[c + 1] - ay; const acz = P[c + 2] - az;
  const set = (s, t) => { out[0] = ax + abx * s + acx * t; out[1] = ay + aby * s + acy * t; out[2] = az + abz * s + acz * t; };
  const apx = px - ax; const apy = py - ay; const apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return set(0, 0);
  const bpx = px - P[b]; const bpy = py - P[b + 1]; const bpz = pz - P[b + 2];
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return set(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return set(d1 / (d1 - d3), 0);
  const cpx = px - P[c]; const cpy = py - P[c + 1]; const cpz = pz - P[c + 2];
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return set(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return set(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return set(1 - w, w);
  }
  const denom = 1 / (va + vb + vc);
  return set(vb * denom, vc * denom);
}

export class BodyField {
  // data: síť kůže (position v klidové póze se současným tvarem postavy, index, bones a weights po čtyřech).
  constructor(data, skeleton) {
    this.data = data;
    this.skeleton = skeleton;
    const triangles = data.index.count / 3;
    this.world = new Float32Array(data.position.count * 3);
    this.worldNormal = new Float32Array(data.position.count * 3);
    this.normal = new Float32Array(triangles * 3);
    this.box = new Float32Array(triangles * 6); // obálky trojúhelníků: nejmenší a největší x, y, z
    this.start = new Int32Array(BUCKETS);
    this.next = new Int32Array(triangles * 3);
    this.list = new Uint32Array(triangles * 3);
    this.seen = new Uint32Array(triangles);
    this.query = 0;
    this.matrices = new Float32Array(skeleton.bones.length * 16);
    this.near = [0, 0, 0];
  }

  // Kůže v současné póze ve scéně a mřížka jejích trojúhelníků; volat jednou za snímek.
  pose(mesh) {
    const { data, skeleton, world, matrices } = this;
    const m = new THREE.Matrix4();
    const outer = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
    // Při ručním pózování se vlasy ještě hýbou, kostra už může stát.
    let changed = this.positionVersion !== data.position.version || !this.ready;
    skeleton.bones.forEach((bone, i) => {
      m.multiplyMatrices(outer, bone.matrixWorld).multiply(skeleton.boneInverses[i]).multiply(mesh.bindMatrix);
      if (!changed) for (let k = 0; k < 16; k++) {
        if (matrices[i * 16 + k] !== Math.fround(m.elements[k])) { changed = true; break; }
      }
      matrices.set(m.elements, i * 16);
    });
    if (!changed) return;
    this.ready = true;
    this.positionVersion = data.position.version;
    const P = data.position.array;
    const N = data.normal.array;
    const { bones, weights } = data;
    const { worldNormal } = this;
    for (let v = 0; v < data.position.count; v++) {
      const x = P[v * 3]; const y = P[v * 3 + 1]; const z = P[v * 3 + 2];
      const a = N[v * 3]; const b = N[v * 3 + 1]; const c = N[v * 3 + 2];
      let ox = 0; let oy = 0; let oz = 0;
      let nx = 0; let ny = 0; let nz = 0;
      for (let k = 0; k < 4; k++) {
        const w = weights[v * 4 + k];
        if (!w) continue;
        const e = bones[v * 4 + k] * 16;
        ox += w * (matrices[e] * x + matrices[e + 4] * y + matrices[e + 8] * z + matrices[e + 12]);
        oy += w * (matrices[e + 1] * x + matrices[e + 5] * y + matrices[e + 9] * z + matrices[e + 13]);
        oz += w * (matrices[e + 2] * x + matrices[e + 6] * y + matrices[e + 10] * z + matrices[e + 14]);
        nx += w * (matrices[e] * a + matrices[e + 4] * b + matrices[e + 8] * c);
        ny += w * (matrices[e + 1] * a + matrices[e + 5] * b + matrices[e + 9] * c);
        nz += w * (matrices[e + 2] * a + matrices[e + 6] * b + matrices[e + 10] * c);
      }
      world[v * 3] = ox; world[v * 3 + 1] = oy; world[v * 3 + 2] = oz;
      worldNormal[v * 3] = nx; worldNormal[v * 3 + 1] = ny; worldNormal[v * 3 + 2] = nz;
    }
    // Vložit do všech buněk obálky: u ramene může být těžiště daleko od hrany.
    const idx = data.index.array;
    const { normal, start, box } = this;
    start.fill(-1);
    let used = 0;
    for (let t = 0; t < idx.length / 3; t++) {
      const a = idx[t * 3] * 3; const b = idx[t * 3 + 1] * 3; const c = idx[t * 3 + 2] * 3;
      for (let k = 0; k < 3; k++) {
        box[t * 6 + k] = Math.min(world[a + k], world[b + k], world[c + k]);
        box[t * 6 + 3 + k] = Math.max(world[a + k], world[b + k], world[c + k]);
      }
      const lo = (k) => Math.floor(box[t * 6 + k] / CELL);
      const hi = (k) => Math.floor(box[t * 6 + 3 + k] / CELL);
      const x0 = lo(0), y0 = lo(1), z0 = lo(2), x1 = hi(0), y1 = hi(1), z1 = hi(2);
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        if (used === this.list.length) {
          const capacity = Math.max(16, used * 2);
          const list = new Uint32Array(capacity);
          const next = new Int32Array(capacity);
          list.set(this.list);
          next.set(this.next);
          this.list = list;
          this.next = next;
        }
        const bucket = hashOf(x, y, z);
        this.list[used] = t;
        this.next[used] = start[bucket];
        start[bucket] = used++;
      }
      // Kde je venku, říkají normály kůže ve vrcholech; na pořadí vrcholů trojúhelníku nezáleží.
      const nx = worldNormal[a] + worldNormal[b] + worldNormal[c];
      const ny = worldNormal[a + 1] + worldNormal[b + 1] + worldNormal[c + 1];
      const nz = worldNormal[a + 2] + worldNormal[b + 2] + worldNormal[c + 2];
      const length = Math.hypot(nx, ny, nz) || 1;
      normal[t * 3] = nx / length; normal[t * 3 + 1] = ny / length; normal[t * 3 + 2] = nz / length;
    }
  }

  // Vystrčí bod ve scéně ven z těla tak, aby byl alespoň gap nad kůží; za jedno volání nejvýš o limit, aby ho
  // chybné rozhodnutí (bod mezi dvěma částmi těla) nepřehodilo jinam. Kde je venku, řekne normála kůže.
  pushOut(point, gap, limit = 0.02) {
    const { world, normal, start, list, near, next, seen, box } = this;
    const { x, y, z } = point;
    const idx = this.data.index.array;
    const cx = Math.floor(point.x / CELL); const cy = Math.floor(point.y / CELL); const cz = Math.floor(point.z / CELL);
    // Shoda hashe sama o sobě neznamená blízkost. Omez i hloubku hledání uvnitř těla.
    const reach = Math.max(gap, 0.03);
    let best = reach * reach;
    let hit = -1;
    let bx = 0; let by = 0; let bz = 0;
    if (++this.query > 0xffffffff) {
      seen.fill(0);
      this.query = 1;
    }
    const r = Math.ceil(reach / CELL);
    // Vzdálenost od intervalu. Buňky a trojúhelníky, které nemohou být blíž než dosud nejbližší, se přeskočí.
    const off = (v, lo, hi) => (v < lo ? lo - v : v > hi ? v - hi : 0);
    for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const ex = off(x, (cx + dx) * CELL, (cx + dx + 1) * CELL);
      const ey = off(y, (cy + dy) * CELL, (cy + dy + 1) * CELL);
      const ez = off(z, (cz + dz) * CELL, (cz + dz + 1) * CELL);
      if (ex * ex + ey * ey + ez * ez > best + 1e-9) continue;
      const bucket = hashOf(cx + dx, cy + dy, cz + dz);
      for (let i = start[bucket]; i !== -1; i = next[i]) {
        const t = list[i];
        if (seen[t] === this.query) continue;
        seen[t] = this.query;
        const fx = off(x, box[t * 6], box[t * 6 + 3]);
        const fy = off(y, box[t * 6 + 1], box[t * 6 + 4]);
        const fz = off(z, box[t * 6 + 2], box[t * 6 + 5]);
        if (fx * fx + fy * fy + fz * fz > best + 1e-9) continue;
        closest(point.x, point.y, point.z, world, idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3, near);
        const d = (point.x - near[0]) ** 2 + (point.y - near[1]) ** 2 + (point.z - near[2]) ** 2;
        if (d < best) { best = d; hit = t; bx = near[0]; by = near[1]; bz = near[2]; }
      }
    }
    if (hit < 0) return false;
    const nx = normal[hit * 3]; const ny = normal[hit * 3 + 1]; const nz = normal[hit * 3 + 2];
    const above = (point.x - bx) * nx + (point.y - by) * ny + (point.z - bz) * nz; // záporné = uvnitř těla
    if (above >= gap - 1e-6) return false;
    // Na okraji sítě může být bod vedle trojúhelníku a přitom v jeho rovině.
    if (above >= 0 && best >= gap * gap) return false;
    const push = Math.min(gap - above, limit);
    point.set(point.x + nx * push, point.y + ny * push, point.z + nz * push);
    return true;
  }

  // Dlouhý článek může protnout oblouk ramene i s oběma konci nad kůží.
  // Předchozí bod už je vyřešený, proto posuň jen volný konec.
  pushSegment(start, end, gap, middle) {
    middle.lerpVectors(start, end, 0.5);
    if (!this.pushOut(middle, gap, 0.004)) return false;
    end.copy(middle).multiplyScalar(2).sub(start);
    return true;
  }
}
