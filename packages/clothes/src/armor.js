import * as THREE from 'three';
import { SIZES, landmarks } from './shell.js';

// Pláty se dimenzují podle postavy v klidu s pevnou vůlí na výstelku.
// Jen kroužková kukla přebírá místní tloušťku spodních vrstev.
// Pláty jsou tuhé. Díly u kloubů se otáčejí jako celek o podíl úhlu mezi dvěma kostmi (viz articulate v gear.js).
const { smoothstep, lerp, clamp } = THREE.MathUtils;
const TAU = 2 * Math.PI;
const PLATE = 0.0015; // tloušťka plechu (m)
const EDGE = 0.015;   // o kolik dál za okraj plátu se měkké vrstvy ještě stlačují (m)
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const turn = (a) => a - TAU * Math.round(a / TAU); // úhel v (-π, π]

// Válcová soustava: t = vzdálenost podél osy (m), a = úhel od směru front, r = vzdálenost od osy.
function cylinder(origin, axis, front, lateral) {
  const d = axis.clone().normalize();
  const f = front.clone().addScaledVector(d, -front.dot(d)).normalize();
  const e = vec().crossVectors(d, f);
  if (lateral && e.dot(lateral) < 0) e.negate(); // kladné úhly míří ven od těla
  const q = vec();
  return {
    step: 0.01, wrap: true,
    to(p) { q.subVectors(p, origin); const x = q.dot(f), y = q.dot(e); return [q.dot(d), Math.atan2(y, x), Math.hypot(x, y)]; },
    from: (t, a, r) => origin.clone().addScaledVector(d, t).addScaledVector(f, r * Math.cos(a)).addScaledVector(e, r * Math.sin(a)),
    out: (t, a) => f.clone().multiplyScalar(Math.cos(a)).addScaledVector(e, Math.sin(a)),
    reach: () => 1,
  };
}
// Kulová soustava: t = úhel od pólu, a = azimut od směru front, r = vzdálenost od středu.
function sphere(origin, pole, front, lateral) {
  const d = pole.clone().normalize();
  const f = front.clone().addScaledVector(d, -front.dot(d)).normalize();
  const e = vec().crossVectors(d, f);
  if (lateral && e.dot(lateral) < 0) e.negate();
  const q = vec();
  const out = (t, a) => d.clone().multiplyScalar(Math.cos(t)).addScaledVector(f, Math.sin(t) * Math.cos(a)).addScaledVector(e, Math.sin(t) * Math.sin(a));
  return {
    step: 0.1, wrap: true, out,
    to(p) { q.subVectors(p, origin); const r = q.length(); return [Math.acos(clamp(q.dot(d) / (r || 1), -1, 1)), Math.atan2(q.dot(e), q.dot(f)), r]; },
    from: (t, a, r) => origin.clone().addScaledVector(out(t, a), r),
    reach: (r) => r,
  };
}

// Dosah povrchu v mřížce (t, úhel). hull napne vodorovné obrysy, taut vyplní prohlubně podél osy (počet průchodů).
function measure(ctx, frame, list, t0, t1, { bins = 32, hull = true, taut = 6, step = frame.step, far = Infinity, falling = false } = {}) {
  const K = Math.max(2, Math.ceil((t1 - t0) / step) + 1);
  let grid = Array.from({ length: K }, () => new Float32Array(bins).fill(-1));
  const p = vec();
  for (const i of list) {
    p.fromBufferAttribute(ctx.skin, i);
    const [t, a, r] = frame.to(p);
    const k = Math.round((t - t0) / step);
    if (k < 0 || k >= K || r > far) continue;
    const b = ((Math.round(a / TAU * bins) % bins) + bins) % bins;
    grid[k][b] = Math.max(grid[k][b], r + (ctx.under?.[i] ?? 0.006) * ctx.s);
  }
  const known = [];
  grid.forEach((row, k) => {
    const full = [...row.keys()].filter((b) => row[b] >= 0);
    if (full.length < 3) return;
    known.push(k);
    for (let b = 0; b < bins; b++) if (row[b] < 0) {
      let l = 1, r = 1;
      while (!full.includes((b - l + bins) % bins)) l++;
      while (!full.includes((b + r) % bins)) r++;
      row[b] = (row[(b - l + bins) % bins] * r + row[(b + r) % bins] * l) / (l + r);
    }
  });
  if (!known.length) return null;
  grid = grid.map((row, k) => {
    if (known.includes(k)) return row;
    const lo = known.findLast((j) => j < k) ?? known[0], hi = known.find((j) => j > k) ?? known.at(-1);
    return row.map((_, b) => (lo === hi ? grid[lo][b] : lerp(grid[lo][b], grid[hi][b], (k - lo) / (hi - lo))));
  });
  if (hull) for (const row of grid) for (let pass = 0; pass < 24; pass++) for (let b = 0; b < bins; b++) {
    const l = row[(b + bins - 1) % bins], r = row[(b + 1) % bins];
    row[b] = Math.max(row[b], 2 * l * r * Math.cos(TAU / bins) / (l + r)); // tětiva mezi sousedy
  }
  if (falling) for (let k = K - 2; k >= 0; k--) for (let b = 0; b < bins; b++) grid[k][b] = Math.max(grid[k][b], grid[k + 1][b]);
  for (let pass = 0; pass < taut; pass++) for (let k = 1; k < K - 1; k++) for (let b = 0; b < bins; b++) {
    grid[k][b] = Math.max(grid[k][b], (grid[k - 1][b] + grid[k + 1][b]) / 2);
  }
  // Leštěný plech prozradí každou nerovnost, proto se dosah nakonec vyhladí, vždy jen směrem ven.
  for (let pass = 0; pass < 5; pass++) {
    const copy = grid.map((row) => row.slice());
    for (let k = 0; k < K; k++) for (let b = 0; b < bins; b++) {
      const up = copy[Math.max(0, k - 1)][b], down = copy[Math.min(K - 1, k + 1)][b];
      grid[k][b] = Math.max(copy[k][b], (up + down + copy[k][(b + 1) % bins] + copy[k][(b + bins - 1) % bins] + 2 * copy[k][b]) / 6);
    }
  }
  return (t, a) => {
    const q = clamp((t - t0) / step, 0, K - 1), k = Math.min(K - 2, Math.floor(q)), u = q - k;
    const w = ((a / TAU * bins) % bins + bins) % bins, b = Math.floor(w) % bins, v = w - Math.floor(w), c = (b + 1) % bins;
    return lerp(lerp(grid[k][b], grid[k][c], v), lerp(grid[k + 1][b], grid[k + 1][c], v), u);
  };
}

const value = (f, ...args) => (typeof f === 'function' ? f(...args) : f);

class Harness {
  constructor(shape, under) {
    this.shape = shape;
    this.skin = shape.skin.position;
    this.under = under;
    this.s = shape.metrics.size;
    const { skinIndex, skinWeight } = shape.skin.mesh.geometry.attributes;
    this.bones = shape.skin.mesh.skeleton.bones;
    const names = this.bones.map((b) => b.name.replace(/_twist_\d+/, ''));
    this.groups = new Map();
    for (let i = 0; i < this.skin.count; i++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
      const name = names[skinIndex.getComponent(i, best)];
      if (!this.groups.has(name)) this.groups.set(name, []);
      this.groups.get(name).push(i);
    }
    this.pos = []; this.uv = []; this.ids = []; this.color = []; this.idx = [];
    this.parts = [];
    const n = this.skin.count;
    this.field = new Float32Array(n).fill(-1);
    this.inner = new Float32Array(n).fill(Infinity);
    this.mask = new Float32Array(n).fill(-1);
    this.thickness = new Float32Array(n);
  }
  at(name) { const b = this.shape.byName.get(name); return (b.next ?? b.pos).clone(); }
  of(...names) { return names.flatMap((name) => this.groups.get(name) ?? []); }
  bone(name) {
    const id = this.bones.findIndex((b) => b.name === name);
    if (id < 0) throw Error('Chybí kost ' + name);
    return id;
  }

  // Jeden plát. t0, t1: okraje podél osy (číslo nebo funkce úhlu), arc: rozsah úhlů (bez něj uzavřený prstenec),
  // gap: vůle nad změřeným povrchem, relief(t, a, u): vyklenutí navíc, tint(u, a): odstín.
  // pole: plát začíná v pólu kulové soustavy, tam žádný okraj nemá.
  // joint { other, center, share }: díl se otáčí o podíl natočení druhé kosti kolem středu kloubu.
  add({ frame, reach, list = [], t0, t1, arc, gap = 0.003, relief = () => 0, tint = () => 1, rows = 8, cols = 28, bone, joint, limit, rivets = [], fold = false, pole = false }) {
    if (!reach) return;
    const { s } = this;
    const start = this.pos.length / 3;
    const id = this.bone(bone);
    const closed = !arc;
    const [a0, a1] = arc ?? [0, TAU];
    // Řady u krajů jsou husté, aby lem tvořil vyhrnutý okraj.
    const us = [0, 0.035, 0.09, ...Array.from({ length: rows - 1 }, (_, i) => lerp(0.09, 0.91, (i + 1) / rows)), 0.91, 0.965, 1];
    const n = closed ? cols : cols + 1;
    const radius = (t, a, u) => reach(t, a) + s * (gap + relief(t, a, u));
    const point = (u, a, lift) => {
      const t = lerp(value(t0, a), value(t1, a), u);
      const p = frame.from(t, a, radius(t, a, u) + lift * s);
      return limit ? limit(p, u, a) : p;
    };
    const push = (p, u, v, shade) => {
      this.pos.push(p.x, p.y, p.z);
      this.uv.push(v, u);
      this.color.push(shade, shade, shade);
      this.ids.push(id);
      return this.pos.length / 3 - 1;
    };
    const apex = pole && t0 === 0 ? push(point(0, 0, 0), 0, 0.5, 1) : null;
    const grid = us.map((u) => Array.from({ length: n }, (_, m) => {
      if (apex !== null && !u) return apex;
      const a = lerp(a0, a1, m / cols);
      const side = closed ? 1 : Math.min(m, cols - m);
      const rim = (u < 0.01 && !pole) || u > 0.99 || !side;
      return push(point(u, a, rim ? 0.0022 : 0), u, m / cols, (pole && u < 0.5 ? 1 : tint(u, a)) * (rim ? 1.18 : 1));
    }));
    // Dvě normály na stejném hřebeni zachovají ostrý lom i v odlesku.
    const ridge = fold && grid.map((row, k) => {
      const m = cols / 2;
      return push(point(us[k], (a0 + a1) / 2, k === 0 || k === us.length - 1 ? 0.0022 : 0), us[k], 0.5, this.color[3 * row[m]]);
    });
    const flip = this.flips(frame, a0, a1, value(t0, a0), value(t1, a0));
    const quad = (a, b, c, d) => (flip ? this.idx.push(a, c, b, b, c, d) : this.idx.push(a, b, c, b, d, c));
    for (let k = 0; k < us.length - 1; k++) for (let m = 0; m < cols; m++) {
      const w = (m + 1) % n;
      if (apex !== null && !k) {
        const c = grid[1][m], d = grid[1][w];
        if (flip) this.idx.push(apex, c, d);
        else this.idx.push(apex, d, c);
        continue;
      }
      const split = fold && m === cols / 2;
      quad(split ? ridge[k] : grid[k][m], grid[k][w], split ? ridge[k + 1] : grid[k + 1][m], grid[k + 1][w]);
    }
    // Hrana plechu: pásek od okraje dovnitř s vlastními vrcholy, aby zůstala ostrá.
    const strip = (cells) => {
      const pairs = cells.map(([u, m]) => {
        const a = lerp(a0, a1, m / cols);
        return [push(point(u, a, 0.0022), u, m / cols, 0.32), push(point(u, a, -PLATE), u, m / cols, 0.08)];
      });
      for (let i = 0; i < pairs.length - 1; i++) quad(pairs[i][0], pairs[i + 1][0], pairs[i][1], pairs[i + 1][1]);
    };
    const around = Array.from({ length: cols + 1 }, (_, m) => m);
    if (!pole) strip(around.map((m) => [0, m]));
    strip(around.map((m) => [1, m]));
    if (!closed) for (const m of [0, cols]) strip(us.map((u) => [u, m]));
    // Nýt je součástí plátu, včetně stejné kosti a otáčení v kloubu.
    for (const [u, a] of rivets) {
      const p = point(u, a, 0);
      const x = point(u, a + 0.005, 0).sub(point(u, a - 0.005, 0)).normalize();
      const normal = x.clone().cross(point(u + 0.005, a, 0).sub(point(u - 0.005, a, 0))).normalize();
      if (flip) normal.negate();
      const y = normal.clone().cross(x);
      const tip = push(p.clone().addScaledVector(normal, 0.004 * s), u, 0, 1.65);
      for (let j = 0; j < 8; j++) {
        const dir = x.clone().multiplyScalar(Math.cos(j * TAU / 8)).addScaledVector(y, Math.sin(j * TAU / 8));
        push(p.clone().addScaledVector(dir, 0.0037 * s).addScaledVector(normal, 0.0016 * s), u, 0, 1.2);
        push(p.clone().addScaledVector(dir, 0.005 * s).addScaledVector(normal, -0.001 * s), u, 0, 0.15);
        const b = tip + 1 + j * 2, c = tip + 1 + ((j + 1) % 8) * 2;
        this.idx.push(tip, b, c, b, b + 1, c, c, b + 1, c + 1);
      }
    }
    if (joint) this.parts.push({ start, end: this.pos.length / 3, center: joint.center.clone(), bone: id, other: this.bone(joint.other), share: joint.share });
    this.cover({ frame, list, t0, t1, a0, a1, closed, radius, rigid: !joint });
  }
  flips(frame, a0, a1, t0, t1) {
    const a = (a0 + a1) / 2, t = (t0 + t1) / 2, o = frame.from(t, a, 1);
    const across = frame.from(t, a + 0.01, 1).sub(o), along = frame.from(t + (t1 > t0 ? 0.001 : -0.001), a, 1).sub(o);
    return across.cross(along).dot(frame.out(t, a)) < 0;
  }

  // Co plát zakrývá: jak hluboko od okraje (m) a jak daleko od kůže má vnitřní stěnu.
  cover({ frame, list, t0, t1, a0, a1, closed, radius, rigid }) {
    const { s } = this, p = vec();
    for (const i of list) {
      p.fromBufferAttribute(this.skin, i);
      const [t, angle, r] = frame.to(p);
      const a = closed ? angle : (a0 + a1) / 2 + turn(angle - (a0 + a1) / 2);
      const from = value(t0, a), to = value(t1, a);
      const lo = Math.min(from, to), hi = Math.max(from, to);
      let depth = Math.min(t - lo, hi - t) * frame.reach(r);
      if (!closed) depth = Math.min(depth, Math.min(a - a0, a1 - a) * r);
      depth /= s;
      if (depth < -2 * EDGE) continue;
      const at = clamp(t, lo, hi), side = closed ? a : clamp(a, a0, a1);
      const wall = (radius(at, side, clamp((at - from) / ((to - from) || 1), 0, 1)) - r) / s;
      if (wall < 0) continue;
      this.field[i] = Math.max(this.field[i], depth + EDGE);
      this.inner[i] = Math.min(this.inner[i], wall - PLATE + Math.max(0, -depth) * 0.4);
      if (rigid) this.mask[i] = Math.max(this.mask[i], depth);
      this.thickness[i] = Math.max(this.thickness[i], (wall + 0.004) * smoothstep(depth, -2 * EDGE, 0));
    }
  }

  finish() {
    const geometry = new THREE.BufferGeometry();
    const n = this.ids.length;
    const ids = new Uint16Array(4 * n), weights = new Float32Array(4 * n);
    this.ids.forEach((id, i) => { ids[4 * i] = id; weights[4 * i] = 1; });
    for (const [key, list, size] of [['position', this.pos, 3], ['uv', this.uv, 2], ['color', this.color, 3]]) geometry.setAttribute(key, new THREE.Float32BufferAttribute(list, size));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(ids, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    geometry.setIndex(this.idx);
    geometry.computeVertexNormals();
    const { field, inner, mask, thickness } = this;
    return {
      geometry, skirtFit: this.skirtFit, height: 0, thickness, solid: thickness, pattern: { covered: (i) => mask[i] > 0.02 },
      envelope: { owner: [], nearest: [], field, inner, mask, hem: 0.001, outer: thickness, padding: 0 },
      articulation: this.parts.length ? { parts: this.parts, rest: geometry.attributes.position.array.slice(),
        normals: geometry.attributes.normal.array.slice() } : null,
    };
  }
}

const OUT = (h, side) => vec(Math.sign(h.at('upperarm_' + side).x), 0, 0);
const FRONT = vec(0, 0, 1), UP = vec(0, 1, 0);
const crease = (a, at, width) => Math.max(0, 1 - Math.abs(turn(a - at)) / width);
// Tmavá rýha podél okraje, jako u lemovaného plechu.
const lined = (u) => (Math.abs(u - 0.09) < 0.01 || Math.abs(u - 0.91) < 0.01 ? 0.62 : 1);

function torso(h, L, g) {
  const { s } = h;
  const chest = h.of('spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neck_01', 'pelvis');
  let lo = Infinity, hi = -Infinity;
  for (const i of h.of('spine_02', 'spine_03')) if (Math.abs(h.skin.getX(i)) < 0.05 * s) { const z = h.skin.getZ(i); lo = Math.min(lo, z); hi = Math.max(hi, z); }
  const centerZ = (lo + hi) / 2;
  const frame = cylinder(vec(0, 0, centerZ), UP, FRONT, vec(1, 0, 0));
  const waist = L.waist - 0.004 * s;
  const shoulder = h.at('upperarm_l').y;
  // Průřezy kyrysu v pase, přes hrudník a u klíčních kostí. Mezi nimi je
  // plynulá klenba, nezávislá na lokálních prohlubních těla.
  const bust = lerp(waist, shoulder, 0.64);
  const body = measure(h, frame, chest, waist - 0.04 * s, L.neck, { bins: 48, taut: 14 });
  const section = (surface, y, a) => {
    const x = Math.abs(turn(a));
    const sample = (b) => (surface(y, b) + surface(y, -b)) / 2;
    return (sample(x - 0.26) + 2 * sample(x - 0.13) + 3 * sample(x) + 2 * sample(x + 0.13) + sample(x + 0.26)) / 9;
  };
  const reach = (t, a) => {
    const middle = section(body, bust, a);
    const fit = smoothstep(t, waist, bust);
    return t < bust ? lerp(section(body, waist, a) - 0.007 * s * Math.sin(a) ** 2, middle, fit)
      : lerp(middle, section(body, shoulder, a), clamp((t - bust) / (shoulder - bust), 0, 1) ** 2);
  };
  const top = (centre) => (a) => {
    const x = Math.acos(Math.abs(Math.cos(a)));
    return lerp(L.neck - s * (centre - 0.044 * Math.min(1, x / 0.79)), shoulder - 0.11 * s, smoothstep(x, 0.61, 1.47));
  };
  const waistEdge = (a) => waist - 0.022 * s * Math.max(0, Math.cos(a)) ** 4;
  h.add({ frame, reach, list: chest, t0: waistEdge, t1: top(0.04), arc: [Math.PI / 2 - 0.12, 1.5 * Math.PI + 0.12], gap: 0.009, rows: 14, cols: 32, bone: 'spine_03', tint: lined });
  const neckline = top(0.089);
  const keel = (t, a) => {
    const arch = Math.max(0, 1 - ((t - bust) / (0.24 * s)) ** 2);
    return (0.012 + 0.034 * arch) * crease(a, 0, 1.36) + 0.012 * arch * Math.max(0, Math.cos(a))
      + 0.015 * Math.sin(a) ** 2 * smoothstep(t, waist, bust);
  };
  h.add({ frame, reach, list: chest, t0: waistEdge, t1: neckline, arc: [-1.63, 1.63], gap: 0.011, rows: 22, cols: 48, bone: 'spine_03', fold: true,
    rivets: [-1, 1].flatMap(d => [[0.94, d * 0.58], [0.87, d * 0.81], [0.83, d * 1.12], [0.13, d * 1.24]]),
    relief: (t, a, u) => keel(t, a) + 0.008 * smoothstep(u, 0.9, 0.97), tint: lined });

  // Zesílený okraj výstřihu přechází do krátkého hrotu na hřebeni.
  h.add({ frame, reach, t1: neckline, t0: (a) => neckline(a) - s * (0.012 + 0.036 * crease(a, 0, 0.15)),
    arc: [-1.22, 1.22], bone: 'spine_03', fold: true, cols: 40, rows: 4, gap: 0.022, relief: keel, tint: lined });

  // Lamely šorcu se rozšiřují od pasu, uprostřed vybíhají do špice.
  const hips = h.of('spine_01', 'spine_02', 'pelvis', 'thigh_l', 'thigh_r');
  const bottom = L.hip + 0.028 * s, high = waist + 0.018 * s;
  const hip = measure(h, frame, hips, bottom - 0.14 * s, high, { bins: 48, falling: true });
  const skirt = (t, a) => {
    const flare = clamp((high - t) / (high - bottom), 0, 1.55);
    const base = section(body, waist, a);
    return lerp(base, Math.max(base, section(hip, bottom, a)), smoothstep(flare, 0, 1)) + s * (0.021 * flare + 0.013 * crease(a, 0, 1.1));
  };
  const sweep = (a) => s * (0.011 * crease(a, 0, 1.4) + 0.033 * Math.max(0, -Math.cos(a)) ** 2);
  // Průřezy vnitřku šorcu pro volně simulované šosy. Nepotřebují
  // uchovávat měřicí mřížku těla ani přepočítávat výztuhy každý snímek.
  const bins = 56;
  const rings = Array.from({ length: 9 }, (_, i) => Array.from({ length: bins }, (_, j) =>
    skirt(lerp(high, bottom, i / 8), j * TAU / bins)));
  h.skirtFit = (p) => {
    const blend = smoothstep(p.y, bottom - 0.275 * s, bottom - 0.135 * s);
    if (!blend) return;
    const z = p.z - centerZ, r = Math.hypot(p.x, z);
    const v = clamp((high - p.y) / (high - bottom), 0, 1) * 8, k = Math.min(7, Math.floor(v));
    const u = (Math.atan2(p.x, z) / TAU + 1) * bins, j = Math.floor(u);
    const at = (row) => lerp(row[j % bins], row[(j + 1) % bins], u - j);
    const max = lerp(at(rings[k]), at(rings[k + 1]), v - k) - 0.006 * s;
    if (r > max) {
      const ratio = lerp(1, max / r, blend);
      p.x *= ratio;
      p.z = centerZ + z * ratio;
    }
  };
  const count = 2, each = (high - bottom) / 1.75;
  for (let i = 0; i < count; i++) {
    const y = high - i * each * 0.75;
    h.add({ frame, reach: skirt, list: hips, t0: (a) => y - each - sweep(a), t1: (a) => y - sweep(a),
      rivets: [[0.36, -0.74], [0.36, 0.74]], gap: 0.012 + 0.002 * (count - i), rows: 3, cols: 56, bone: 'pelvis', tint: lined,
      relief: (t, a, u) => 0.007 * (1 - u) ** 2,
      joint: { other: 'spine_03', center: h.at('spine_01'), share: [0.72, 0.28][i] } });
  }
  if (g.extent !== 'body') for (const side of ['l', 'r']) {
    const sign = Math.sign(h.at('thigh_' + side).x);
    const hinge = h.at('thigh_' + side).addScaledVector(vec(0, 0.055, 0.075), s);
    // Odstupňované boční lamely nechávají kroužkovou košili vpředu volnou.
    for (let i = 0; i < 4; i++) {
      const y = bottom + (0.021 - 0.051 * i) * s;
      const start = 0.31 + 0.081 * i, end = 2.24 - 0.05 * i;
      const hem = (a) => y + s * (0.031 * Math.sin(Math.abs(a)) - 0.025);
      const slope = (p, u, a) => {
        const angle = sign * 0.11 * (1 - u) * (1 - smoothstep(Math.abs(a), start, start + 0.55));
        const z = p.z - centerZ, x = p.x;
        return p.set(x * Math.cos(angle) + z * Math.sin(angle), p.y, centerZ + z * Math.cos(angle) - x * Math.sin(angle));
      };
      h.add({ frame, reach: skirt, t0: (a) => hem(a) - 0.072 * s, t1: hem,
        arc: sign > 0 ? [start, end] : [-end, -start], limit: slope, gap: 0.008, rows: 4, cols: 28, bone: 'pelvis',
        rivets: [[0.53, sign * (start + 0.067)], [0.53, sign * (end - 0.067)]],
        relief: (t, a, u) => 0.009 * (1 - u) ** 2 + 0.002 * i, tint: lined,
        joint: { other: 'thigh_' + side, center: hinge, share: 0.72 + i * 0.09 } });
    }
  }

  // Nákrčník: talíř přes klíční kosti a límec kolem krku.
  const base = vec(0, L.neck - 0.045 * s, L.neckZ + 0.012 * s);
  const around = h.of('spine_03', 'clavicle_l', 'clavicle_r', 'neck_01', 'upperarm_l', 'upperarm_r');
  const dome = sphere(base, UP, FRONT, vec(1, 0, 0));
  const disc = measure(h, dome, around, 0.4, 2, { bins: 36, taut: 4, far: 0.22 * s });
  h.add({ frame: dome, reach: disc, list: around, t0: (a) => 1.72 - 0.12 * Math.sin(a) ** 2 + 0.29 * crease(a, 0, 1.02), t1: 0.62, gap: 0.008, rows: 8, cols: 40, bone: 'spine_03', tint: lined });
  const axis = h.at('head').sub(h.at('neck_01'));
  const neck = cylinder(h.at('neck_01'), axis, FRONT, vec(1, 0, 0));
  const throat = h.of('neck_01', 'spine_03', 'clavicle_l', 'clavicle_r');
  const collar = measure(h, neck, throat, 0.012 * s, 0.075 * s, { bins: 32, far: 0.11 * s });
  h.add({ frame: neck, reach: collar, list: throat, t0: -0.012 * s, t1: (a) => s * (0.045 - 0.014 * Math.max(0, Math.cos(a))), gap: 0.011, rows: 4, cols: 32, bone: 'spine_03',
    relief: (t, a, u) => 0.004 * (1 - u) + 0.003 * u ** 3, tint: lined, joint: { other: 'neck_01', center: h.at('neck_01'), share: 0.5 } });
}

// Kloub krytý vypouklou miskou. Pod ní jsou dvě další, které se při ohnutí vysunou k oběma dílům končetiny.
function cop(h, { center, pole, along, lateral, list, upper, lower, wing, size, sides, limit }) {
  const { s } = h;
  const frame = sphere(center, pole, along, lateral);
  const reach = measure(h, frame, list, 0, 2.1, { bins: 24, taut: 8, far: size * 1.7 * s });
  const rim = (a) => lerp(Math.sin(a) > 0 ? sides[0] : sides[1], sides[2], Math.cos(a) ** 2);
  const joint = (share) => ({ other: lower, center, share });
  for (const [share, dir] of [[0.24, 0], [0.76, Math.PI]]) {
    h.add({ frame, reach, list, t0: 0.12, limit, t1: (a) => rim(a) + 0.06 * Math.max(0, Math.cos(a - dir)), arc: [dir - 1.35, dir + 1.35], gap: 0.0025, rows: 4, cols: 14, bone: upper, joint: joint(share) });
  }
  h.add({ frame, reach, list, t0: 0.001, t1: rim, pole: true, limit, gap: 0.0055, rows: 8, cols: 28, bone: upper, joint: joint(0.5), tint: lined,
    relief: (t, a) => 0.008 * Math.max(0, 1 - t / 0.55) + 0.003 * crease(a, 0, 0.35) + 0.003 * crease(a, Math.PI, 0.35)
      + wing * Math.max(0, Math.sin(a)) ** 3 * smoothstep(t, 0.75, 1.42) * (1 - smoothstep(t, 1.5, 1.85)) });
}

function pauldron(h, L, g, side) {
  const { s } = h;
  const S = h.at('upperarm_' + side), E = h.at('lowerarm_' + side);
  const out = OUT(h, side), down = E.clone().sub(S).normalize();
  const upperArm = h.of('upperarm_' + side), names = { upper: 'upperarm_' + side };
  {
    const extra = g.shoulders === 'large' ? 0.016 : 0.005;
    const near = h.of('upperarm_' + side, 'clavicle_' + side, 'spine_03');
    const joint = (share) => ({ other: 'clavicle_' + side, center: S, share });
    const ball = sphere(S, out.clone().multiplyScalar(0.28).add(UP), FRONT, out);
    const grow = extra + 0.022 * Math.max(0, h.shape.params.fat);
    // Hladký elipsoid přes ramenní kloub, protažený před a za paži.
    const cap = (t, a) => s / Math.hypot(Math.cos(t) / 0.078, Math.sin(t) * Math.cos(a) / 0.111, Math.sin(t) * Math.sin(a) / 0.092);
    const limb = cylinder(S, down, out, FRONT);
    const sleeve = measure(h, limb, upperArm, 0, 0.2 * s, { bins: 28, taut: 10, far: 0.12 * s });
    // Tři široké lamely vybíhají na vnější straně paže do vějíře.
    for (let i = 2; i >= 0; i--) {
      const hem = (a) => s * (0.062 + 0.051 * i - (0.018 + 0.011 * i) * Math.sin(a) ** 2);
      h.add({ frame: limb, reach: sleeve, list: upperArm, t0: (a) => hem(a) - 0.064 * s, t1: hem,
        arc: [-1.62, 1.62], gap: 0.015 + extra + 0.003 * (2 - i), rows: 5, cols: 32, bone: names.upper,
        rivets: [[0.68, 1.49], [0.68, -1.49]], tint: lined,
        relief: (t, a, u) => 0.011 * u ** 3 + (0.009 + i * 0.003) * Math.cos(a) ** 2
          - (i === 0 ? 0.019 * smoothstep(Math.abs(a), 1.05, 1.62) : 0),
        joint: joint(0.24 - 0.095 * i) });
    }
    h.add({ frame: ball, reach: cap, list: near, t0: 0, pole: true,
      t1: (a) => 1.43 + 0.66 * Math.cos(a) ** 2 - 0.27 * Math.max(0, -Math.sin(a)) ** 2 + 0.31 * crease(a, -0.46, 0.55),
      gap: 0.012 + grow, rows: 14, cols: 48, bone: names.upper, joint: joint(0.32), tint: lined,
      rivets: [[0.83, -0.5], [0.78, -0.07], [0.84, 1.32], [0.84, 2.71]],
      relief: (t, a, u) => 0.009 * u ** 4 + 0.011 * Math.max(0, Math.sin(a)) ** 2 * Math.sin(t) ** 2 });
    // Vztyčený okraj u krku zachytí úder klouzající po rameni.
    h.add({ frame: ball, reach: cap, t0: 1.2, t1: (a) => 1.19 - 0.42 * Math.cos(a + Math.PI / 2) ** 2,
      arc: [-2.84, -0.3], gap: 0.011 + grow, rows: 6, cols: 24, bone: names.upper, joint: joint(0.32),
      relief: (t, a, u) => 0.048 * u * Math.cos(a + Math.PI / 2) ** 2, tint: lined });
  }
}

function arm(h, L, side) {
  const { s } = h;
  const S = h.at('upperarm_' + side), E = h.at('lowerarm_' + side), W = h.at('hand_' + side);
  const out = OUT(h, side);
  const down = E.clone().sub(S).normalize(), fore = W.clone().sub(E).normalize();
  const upperArm = h.of('upperarm_' + side), lowerArm = h.of('lowerarm_' + side);
  const names = { upper: 'upperarm_' + side, lower: 'lowerarm_' + side, hand: 'hand_' + side };

  const reachUpper = measure(h, cylinder(S, down, out, FRONT), upperArm, 0.06 * s, L.upper * s, { bins: 28, taut: 10 });
  const tip = down.clone().sub(fore).add(vec(0, 0, -1));
  const frameUpper = cylinder(S, down, out, FRONT);
  h.add({ frame: frameUpper, reach: reachUpper, list: upperArm, t0: 0.115 * s, t1: (a) => L.upper - s * (0.034 + 0.02 * Math.max(0, Math.sin(a))), gap: 0.004, rows: 5, cols: 26, bone: names.upper, tint: lined });
  cop(h, { center: E, pole: tip.addScaledVector(down, -tip.dot(down)), along: down.clone().negate(), lateral: out, list: [...upperArm, ...lowerArm], upper: names.upper, lower: names.lower, wing: 0.012, size: 0.06, sides: [1.85, 1.75, 1] });

  const frameLower = cylinder(E, fore, FRONT, out);
  const reachLower = measure(h, frameLower, [...lowerArm, ...h.of(names.hand)], 0, L.lower + 0.03 * s, { bins: 26, taut: 10, far: 0.075 * s });
  // V ohbí lokte je okraj níž, aby se pláty při ohnutí neopřely o sebe.
  h.add({ frame: frameLower, reach: reachLower, list: lowerArm, t0: (a) => s * (0.036 + 0.022 * Math.max(0, Math.cos(a))), t1: L.lower - 0.024 * s, gap: 0.004, rows: 6, cols: 26, bone: names.lower, tint: lined });
  h.add({ frame: frameLower, reach: reachLower, list: lowerArm, t0: L.lower - 0.085 * s, t1: L.lower + 0.004 * s, gap: 0.0075, rows: 5, cols: 26, bone: names.hand, tint: lined,
    relief: (t, a, u) => 0.009 * (1 - u) ** 1.6, joint: { other: names.lower, center: W, share: 0.5 } });

  // Rukavice: hřbet ruky a články prstů. Dlaň zůstává volná, aby se ruka mohla sevřít.
  const palm = h.of(names.hand);
  const knuckle = (f, i) => h.at(`${f}_0${i}_${side}`);
  const ahead = knuckle('middle', 1).sub(W);
  const back = vec().crossVectors(knuckle('index', 1).sub(W), knuckle('pinky', 1).sub(W)).normalize();
  if (back.dot(out) < 0) back.negate();
  const frameHand = cylinder(W, ahead, back, FRONT);
  const long = ahead.length();
  const mass = [...palm, ...h.of(...['index', 'middle', 'ring', 'pinky'].map((f) => `${f}_01_${side}`))];
  const reachHand = measure(h, frameHand, mass, -0.01 * s, long + 0.02 * s, { bins: 28, taut: 6 });
  h.add({ frame: frameHand, reach: reachHand, list: palm, t0: -0.004 * s, t1: long + 0.004 * s, arc: [-1.35, 1.35], gap: 0.003, rows: 5, cols: 18, bone: names.hand, tint: lined });
  for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) for (let i = f === 'thumb' ? 2 : 1; i <= 3; i++) {
    const from = knuckle(f, i), dir = i < 3 ? knuckle(f, i + 1).sub(from) : from.clone().sub(knuckle(f, 2));
    const list = h.of(`${f}_0${i}_${side}`);
    const nail = f === 'thumb' ? back.clone().multiplyScalar(0.6).add(knuckle('thumb', 2).sub(knuckle('middle', 1)).normalize()) : back;
    const frame = cylinder(from, dir, nail, FRONT);
    const length = i < 3 ? dir.length() : 0.019 * s;
    const reach = measure(h, frame, list, 0, length, { bins: 12, taut: 2, step: 0.004 * s, far: 0.02 * s });
    h.add({ frame, reach, list, t0: -0.003 * s, t1: length + 0.001 * s, arc: [-1.25, 1.25], gap: 0.0012 + 0.0004 * (3 - i), rows: 2, cols: 8, bone: `${f}_0${i}_${side}` });
  }
}

function leg(h, L, side) {
  const { s } = h;
  const H = h.at('thigh_' + side), K = h.at('calf_' + side), A = h.at('foot_' + side), B = h.at('ball_' + side);
  const out = vec(Math.sign(H.x), 0, 0), sign = out.x;
  const names = { thigh: 'thigh_' + side, calf: 'calf_' + side, foot: 'foot_' + side, ball: 'ball_' + side };
  const thigh = h.of(names.thigh), calf = h.of(names.calf), foot = h.of(names.foot, names.ball);
  // Pláty levé a pravé nohy se uprostřed nesmějí prostoupit.
  const limit = (p) => { p.x = sign * Math.max(0.0015 * s, sign * p.x); return p; };
  const down = K.clone().sub(H), shin = A.clone().sub(K);
  const upper = down.length(), lower = shin.length();
  const inner = (a) => Math.max(0, -Math.sin(a)), behind = (a) => Math.max(0, -Math.cos(a));
  const frameThigh = cylinder(H, down, FRONT, out);
  const thighReach = measure(h, frameThigh, thigh, 0.05 * s, upper, { bins: 32, taut: 12 });
  h.add({ frame: frameThigh, reach: thighReach, list: thigh,
    t0: (a) => s * (0.095 + 0.045 * inner(a) + 0.05 * behind(a)), t1: (a) => upper - s * (0.035 + 0.02 * behind(a)), gap: 0.0045, rows: 9, cols: 30, bone: names.thigh, limit,
    relief: (t, a) => 0.004 * crease(a, 0, 0.45), tint: lined });
  // Nákolenka s vnějším křídlem a dvěma zasunutými lamelami.
  const knee = cylinder(K, down.clone().normalize().add(shin.clone().normalize()), FRONT, out);
  const around = [...thigh, ...calf];
  const measured = measure(h, knee, around, -0.15 * s, 0.15 * s, { far: 0.135 * s });
  const width = Math.max(0.068 * s, measured(0, Math.PI / 2), measured(0, -Math.PI / 2));
  const depth = Math.max(0.08 * s, measured(0, 0));
  const cup = (t, a) => 1 / Math.hypot(Math.sin(a) / width, Math.cos(a) / depth);
  const joint = (share) => ({ other: names.calf, center: K, share });
  // Lomené lamely se vysouvají na stehno i na holeň.
  for (const dir of [-1, 1]) for (let i = 0; i < 3; i++) {
    const hem = (a) => dir * s * (0.058 + 0.028 * i + 0.027 * crease(a, 0, 1.4));
    const end = (a) => (dir < 0 ? upper : 0) + hem(a);
    h.add({ frame: dir < 0 ? frameThigh : knee, reach: dir < 0 ? thighReach : measured, list: around,
      t0: (a) => end(a) - dir * 0.047 * s, t1: end,
      arc: [-1.48, 1.48], rows: 4, cols: 28, gap: 0.016 - 0.003 * i, bone: names.thigh, limit,
      joint: joint(0.5 + dir * (0.19 + i * 0.14)), tint: lined, rivets: [[0.68, -1.35], [0.68, 1.35]] });
  }
  const span = (a) => s * (0.038 + 0.039 * crease(a, 0, 0.79) + 0.027 * smoothstep(Math.abs(a), 0.82, 1.62));
  h.add({ frame: knee, reach: cup, list: around, t0: (a) => -span(a), t1: span, arc: [-1.68, 1.68], rows: 12, cols: 36, fold: true,
    gap: 0.019, bone: names.thigh, limit, joint: joint(0.5), tint: lined,
    rivets: [-1, 1].flatMap(d => [[0.16, d * 1.49], [0.84, d * 1.49], [0.5, d * 1.24]]),
    relief: (t, a, u) => 0.023 * Math.sin(Math.PI * u) * Math.max(0, Math.cos(a)) + 0.013 * crease(a, 0, 1.26)
      + 0.013 * smoothstep(a, 1, 1.68) * (2 * u - 1) ** 2 });
  const frameShin = cylinder(K, shin, FRONT, out);
  h.add({ frame: frameShin, reach: measure(h, frameShin, calf, 0.02 * s, lower, { bins: 32, taut: 5 }), list: calf,
    t0: (a) => s * (0.04 + 0.025 * behind(a)), t1: (a) => lower - s * (0.02 + 0.012 * Math.max(0, Math.cos(a))), gap: 0.0045, rows: 10, cols: 30, bone: names.calf, limit,
    relief: (t, a, u) => 0.005 * crease(a, 0, 0.5) + 0.004 * smoothstep(u, 0.9, 1), tint: lined });

  // Střevíc: obruče přes nárt, poslední uzavírá špičku. Podrážka zůstává na botě.
  const ahead = B.clone().sub(A).setY(0).normalize();
  const origin = vec(A.x, 0.012 * s, A.z);
  const frameFoot = cylinder(origin, ahead, UP, out);
  const p = vec();
  const low = foot.filter((i) => h.skin.getY(i) < L.ankle + 0.03 * s);
  let toe = 0;
  for (const i of low) toe = Math.max(toe, frameFoot.to(p.fromBufferAttribute(h.skin, i))[0] + 0.012 * s);
  const reach = measure(h, frameFoot, low, 0.02 * s, toe - 0.012 * s, { bins: 32, taut: 8 });
  const bend = B.clone().sub(origin).dot(ahead);
  const start = 0.034 * s, count = 4, each = (bend + 0.012 * s - start) / count;
  for (let i = 0; i < count; i++) {
    h.add({ frame: frameFoot, reach, list: low, t0: start + i * each - 0.004 * s, t1: start + (i + 1) * each + 0.006 * s, arc: [-1.62, 1.62], gap: 0.003 + 0.0011 * (count - i), rows: 2, cols: 22, bone: names.foot,
      relief: (t, a) => 0.003 * crease(a, 0, 0.4), limit });
  }
  const from = bend - 0.002 * s, end = toe + 0.006 * s;
  h.add({ frame: frameFoot, list: low, t0: from, t1: end, arc: [-1.62, 1.62], gap: 0.003, rows: 8, cols: 22, bone: names.ball, limit,
    reach: reach && ((t, a) => reach(t, a) * Math.sqrt(Math.max(0.02, 1 - clamp((t - (toe - 0.045 * s)) / (end - toe + 0.045 * s), 0, 1) ** 2.4))),
    relief: (t, a) => 0.003 * crease(a, 0, 0.4) });
}

// part: 'body' trup a paže, 'legs' nohy.
export function plateArmor(shape, g, part) {
  const h = new Harness(shape);
  const L = landmarks(shape, true);
  if (part === 'legs') for (const side of ['l', 'r']) leg(h, L, side);
  else {
    torso(h, L, g);
    for (const side of ['l', 'r']) {
      if (g.shoulders !== 'none') pauldron(h, L, g, side);
      if (g.extent !== 'body') arm(h, L, side);
    }
  }
  return h.finish();
}

// Kroužková kukla: obepne hlavu a krk, na ramenou končí krátkým pláštíkem a nechává volný obličej.
// Povrch se měří ze středu hlavy, dolů po krku podél osy a dál ze středu krku; v rovinách mezi nimi na sebe navazuje.
export function mailCoif(shape, under, armored) {
  const h = new Harness(shape, under), L = landmarks(shape, true), { s } = h;
  const p = vec(), box = new THREE.Box3();
  for (const i of h.of('head')) box.expandByPoint(p.fromBufferAttribute(h.skin, i));
  const eyes = new THREE.Box3().setFromBufferAttribute(shape.meshes.find((m) => m !== shape.skin).position).getCenter(vec()).y;
  const C = vec(0, eyes + 0.012 * s, (box.min.z + box.max.z) / 2 - 0.004 * s);
  const N = vec(0, L.neck + 0.02 * s, L.neckZ + 0.02 * s);
  const axis = C.clone().sub(N), length = axis.length();
  const head = h.of('head', 'neck_01'), below = h.of('neck_01', 'spine_03', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r');
  const right = vec(1, 0, 0), M = 56;
  const crown = sphere(C, axis, FRONT, right), throat = cylinder(N, axis, FRONT, right), mantle = sphere(N, axis, FRONT, right);
  const segments = [
    [crown, measure(h, crown, head, 0, 1.7, { bins: 36, taut: 4 }), 0.02, Math.PI / 2, 30],
    [throat, measure(h, throat, [...head, ...below], -0.01 * s, length, { bins: 36, taut: 16, far: 0.15 * s }), length, 0, 24],
    [mantle, measure(h, mantle, below, 1.4, 2.8, { bins: 36, taut: 6, far: 0.24 * s }), Math.PI / 2, 2.7, 14],
  ];
  const rows = segments.flatMap(([frame, reach, from, to, n], k) => Array.from({ length: n }, (_, i) => ({ frame, reach, t: lerp(from, to, (i + (k ? 1 : 0)) / (k ? n : n - 1)) })));
  // Lem pláštíku je vodorovný a nesahá za ramena. Přes plechový nákrčník je kratší.
  const [hem, wide] = armored ? [L.neck - 0.035 * s, 0.1 * s] : [L.neck - 0.1 * s, 0.17 * s];
  const [, spread] = segments[2];
  const reachEnd = (a) => {
    let t = Math.PI / 2;
    for (; t < 2.7; t += 0.02) {
      const q = mantle.from(t, a, spread(t, a));
      if (q.y < hem || Math.hypot(q.x, q.z - N.z) > wide) break;
    }
    return t;
  };
  const ends = Array.from({ length: M + 1 }, (_, m) => reachEnd(m / M * TAU));
  for (let pass = 0; pass < 8; pass++) for (let m = 0; m <= M; m++) ends[m] = (ends[(m + M - 1) % M] + 2 * ends[m] + ends[(m + 1) % M]) / 4;
  const top = eyes + 0.045 * s, chin = eyes - 0.122 * s;
  for (const row of rows) {
    const { y } = row.frame.from(row.t, 0, row.reach(row.t, 0));
    const q = (y - (top + chin) / 2) / ((top - chin) / 2);
    row.open = row.frame === mantle || Math.abs(q) >= 1 ? 0 : 1.02 * Math.sqrt(1 - q * q);
    row.angle = (m) => row.open + m / M * (TAU - 2 * row.open);
    // U pláštíku má každý sloupec vlastní délku.
    row.at = (m) => (row.frame === mantle ? lerp(Math.PI / 2, ends[m], (row.t - Math.PI / 2) / (2.7 - Math.PI / 2)) : row.t);
    row.r = Array.from({ length: M + 1 }, (_, m) => row.reach(row.at(m), row.angle(m)) + s * (row.frame === mantle ? 0.011 : 0.006));
  }
  for (let pass = 0; pass < 6; pass++) for (let k = 1; k < rows.length - 1; k++) for (let m = 0; m <= M; m++) {
    if (rows[k].open && (m < 2 || m > M - 2)) continue;
    rows[k].r[m] = Math.max(rows[k].r[m], (rows[k - 1].r[m] + rows[k + 1].r[m]) / 2);
  }
  // Látka se hýbe s nejbližším místem kůže.
  const { skinIndex, skinWeight, flesh } = shape.skin.mesh.geometry.attributes;
  const cells = new Map(), size = 0.03 * s;
  const key = (x, y, z) => `${x},${y},${z}`, cell = (v) => Math.floor(v / size);
  for (const i of new Set([...head, ...below])) {
    const k = key(cell(h.skin.getX(i)), cell(h.skin.getY(i)), cell(h.skin.getZ(i)));
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(i);
  }
  const nearest = (q) => {
    let best = head[0], d = Infinity;
    for (let ring = 1; ring <= 4 && d === Infinity; ring++) {
      for (let x = -ring; x <= ring; x++) for (let y = -ring; y <= ring; y++) for (let z = -ring; z <= ring; z++) {
        for (const i of cells.get(key(cell(q.x) + x, cell(q.y) + y, cell(q.z) + z)) ?? []) {
          const e = p.fromBufferAttribute(h.skin, i).distanceToSquared(q);
          if (e < d) { d = e; best = i; }
        }
      }
    }
    return best;
  };
  const data = Object.fromEntries(Object.keys(SIZES).map((k) => [k, []])), index = [];
  const rest = shape.skin.position0;
  rows.forEach((row, k) => {
    for (let m = 0; m <= M; m++) {
      const a = row.angle(m), q = row.frame.from(row.at(m), a, row.r[m]), i = nearest(q);
      data.position.push(...q.toArray());
      data.restPosition.push(...[0, 1, 2].map((c) => rest[3 * i + c] + (q.getComponent(c) - h.skin.getComponent(i, c)) / s));
      const hem = (rows.length - 1 - k) * 0.008, side = row.open ? Math.min(m, M - m) * 0.012 : 1;
      data.uv.push(a * row.r[m], Math.min(hem, side));
      for (let c = 0; c < 4; c++) { data.skinIndex.push(skinIndex.getComponent(i, c)); data.skinWeight.push(skinWeight.getComponent(i, c)); }
      data.joint.push(0, 0, 0, 0);
      data.jointAxis.push(0, 1, 0);
      data.flesh.push(...[0, 1, 2].map((c) => flesh.getComponent(i, c)));
      if (k < rows.length - 1 && m < M) {
        const v = k * (M + 1) + m, w = v + M + 1;
        index.push(v, w, v + 1, v + 1, w, w + 1);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  for (const [name, list] of Object.entries(data)) geometry.setAttribute(name, name === 'skinIndex' ? new THREE.Uint16BufferAttribute(list, 4) : new THREE.Float32BufferAttribute(list, SIZES[name]));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Vepředu pod bradou a nad čelem se kraje setkávají ve švu.
  const normal = geometry.attributes.normal, n = vec();
  rows.forEach((row, k) => {
    if (row.open) return;
    const a = k * (M + 1), b = a + M;
    n.fromBufferAttribute(normal, a).add(p.fromBufferAttribute(normal, b)).normalize();
    normal.setXYZ(a, ...n.toArray());
    normal.setXYZ(b, ...n.toArray());
  });
  return { geometry, height: 1000, pattern: { covered: () => false } };
}
