import * as THREE from 'three';
import { SIZES, landmarks } from './shell.js';

// Plátová zbroj a kroužková kukla. Každý plát je mřížka na změřeném povrchu těla: změříme, jak daleko od osy
// (nebo středu kloubu) sahá tělo i s vrstvami pod zbrojí, obrys napneme do vypouklého tvaru a plát položíme nad něj.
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
    grid[k][b] = Math.max(grid[k][b], r + ctx.under[i] * ctx.s);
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
  add({ frame, reach, list = [], t0, t1, arc, gap = 0.003, relief = () => 0, tint = () => 1, rows = 8, cols = 28, bone, joint, limit, pole = false }) {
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
      return limit ? limit(p) : p;
    };
    const push = (p, u, v, shade) => {
      this.pos.push(p.x, p.y, p.z);
      this.uv.push(v, u);
      this.color.push(shade, shade, shade);
      this.ids.push(id);
      return this.pos.length / 3 - 1;
    };
    const grid = us.map((u) => Array.from({ length: n }, (_, m) => {
      const a = lerp(a0, a1, m / cols);
      const side = closed ? 1 : Math.min(m, cols - m);
      const rim = (u < 0.01 && !pole) || u > 0.99 || !side;
      return push(point(u, a, rim ? 0.0022 : 0), u, m / cols, (pole && u < 0.5 ? 1 : tint(u, a)) * (rim ? 1.18 : 1));
    }));
    const flip = this.flips(frame, a0, a1, value(t0, a0), value(t1, a0));
    const quad = (a, b, c, d) => (flip ? this.idx.push(a, c, b, b, c, d) : this.idx.push(a, b, c, b, d, c));
    for (let k = 0; k < us.length - 1; k++) for (let m = 0; m < cols; m++) {
      const w = (m + 1) % n;
      quad(grid[k][m], grid[k][w], grid[k + 1][m], grid[k + 1][w]);
    }
    // Hrana plechu: pásek od okraje dovnitř s vlastními vrcholy, aby zůstala ostrá.
    const strip = (cells) => {
      const pairs = cells.map(([u, m]) => {
        const a = lerp(a0, a1, m / cols);
        return [push(point(u, a, 0.0022), u, m / cols, 0.75), push(point(u, a, -PLATE), u, m / cols, 0.4)];
      });
      for (let i = 0; i < pairs.length - 1; i++) quad(pairs[i][0], pairs[i + 1][0], pairs[i][1], pairs[i + 1][1]);
    };
    const around = Array.from({ length: cols + 1 }, (_, m) => m);
    if (!pole) strip(around.map((m) => [0, m]));
    strip(around.map((m) => [1, m]));
    if (!closed) for (const m of [0, cols]) strip(us.map((u) => [u, m]));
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
      geometry, height: 0, thickness, solid: thickness, pattern: { covered: (i) => mask[i] > 0.02 },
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
  const frame = cylinder(vec(0, 0, (lo + hi) / 2), UP, FRONT, vec(1, 0, 0));
  const waist = L.waist - 0.004 * s;
  const shoulder = h.at('upperarm_l').y;
  const reach = measure(h, frame, chest, waist - 0.05 * s, L.neck, { bins: 48, taut: 14 });
  // Horní okraj: u krku a na ramenou vysoko, pod paží vykrojený průramek.
  const top = (centre, strap) => (a) => {
    const x = Math.abs(turn(a)) > Math.PI / 2 ? Math.PI - Math.abs(turn(a)) : Math.abs(turn(a));
    return lerp(lerp(L.neck - centre * s, L.neck - strap * s, smoothstep(x, 0.2, 0.7)), shoulder - 0.095 * s, smoothstep(x, 1.02, 1.45));
  };
  const belly = (u) => Math.sin(Math.PI * clamp(u * 1.02 + 0.08, 0, 1)) ** 0.8;
  // Zadní plát jde pod přední, na bocích se překrývají.
  h.add({ frame, reach, list: chest, t0: waist, t1: top(0.03, 0.03), arc: [Math.PI / 2 - 0.12, 1.5 * Math.PI + 0.12], gap: 0.004, rows: 12, cols: 30, bone: 'spine_03',
    relief: (t, a, u) => 0.004 * belly(u) - 0.003 * crease(a, Math.PI, 0.3) * belly(u), tint: lined });
  h.add({ frame, reach, list: chest, t0: waist, t1: top(0.055, 0.035), arc: [-Math.PI / 2 - 0.05, Math.PI / 2 + 0.05], gap: 0.0075, rows: 14, cols: 40, bone: 'spine_03',
    relief: (t, a, u) => {
      const front = Math.max(0, Math.cos(a));
      return belly(u) * (0.017 * front ** 1.5 + 0.009 * crease(a, 0, 0.55)) + 0.005 * smoothstep(0.06 - u, 0, 0.06);
    },
    tint: (u, a) => lined(u) * (Math.abs(Math.abs(a) - 0.62) < 0.03 && u > 0.12 && u < 0.88 ? 0.72 : 1) });

  // Šorc: obruče od pasu přes boky, každá nižší vyčnívá zpod vyšší.
  const hips = h.of('spine_01', 'spine_02', 'pelvis', 'thigh_l', 'thigh_r');
  const bottom = L.hip - 0.035 * s, high = waist + 0.02 * s;
  const loose = measure(h, frame, hips, bottom - 0.16 * s, high, { bins: 48, taut: 10, falling: true });
  const skirt = (t, a) => Math.max(loose(t, a), reach(waist, a)); // v pase obepíná i kyrys
  const count = 4, each = (high - bottom) / (count - 0.25 * (count - 1));
  for (let i = 0; i < count; i++) {
    const t1 = high - i * each * 0.75, t0 = t1 - each;
    // Poslední obruč vzadu kryje i hýždě.
    h.add({ frame, reach: skirt, list: hips, t0: (a) => t0 - (i === count - 1 ? 0.035 * s * Math.max(0, -Math.cos(a)) : 0), t1, gap: 0.0065 + 0.0012 * (count - i), rows: 3, cols: 48, bone: 'pelvis',
      relief: (t, a, u) => 0.007 * (1 - u) ** 1.5 + 0.004 * crease(a, 0, 0.3),
      joint: { other: 'spine_03', center: h.at('spine_01'), share: [0.8, 0.45, 0.2, 0.05][i] } });
  }
  // Dva pláty na stehnech visí ze šorcu a zvedají se s nohou.
  if (g.extent !== 'body') for (const side of ['l', 'r']) {
    const sign = Math.sign(h.at('thigh_' + side).x);
    const mid = sign * 0.62, half = 0.5;
    const edge = (a) => 1 - Math.min(1, Math.abs(turn(a - mid)) / half) ** 2.5;
    h.add({ frame, reach: skirt, t0: (a) => bottom - s * (0.085 + 0.055 * edge(a)), t1: bottom + 0.022 * s, arc: [mid - half, mid + half], gap: 0.0145, rows: 6, cols: 16, bone: 'pelvis',
      relief: (t, a) => 0.005 * crease(a, mid, 0.4), tint: lined, joint: { other: 'thigh_' + side, center: h.at('thigh_' + side), share: 0.85 } });
  }

  // Nákrčník: talíř přes klíční kosti a límec kolem krku.
  const base = vec(0, L.neck - 0.045 * s, L.neckZ + 0.012 * s);
  const around = h.of('spine_03', 'clavicle_l', 'clavicle_r', 'neck_01', 'upperarm_l', 'upperarm_r');
  const dome = sphere(base, UP, FRONT, vec(1, 0, 0));
  const disc = measure(h, dome, around, 0.4, 2, { bins: 36, taut: 4, far: 0.22 * s });
  h.add({ frame: dome, reach: disc, list: around, t0: (a) => 1.72 - 0.12 * Math.sin(a) ** 2, t1: 0.62, gap: 0.0025, rows: 6, cols: 40, bone: 'spine_03', tint: lined });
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
    const big = g.shoulders === 'large';
    const near = h.of('upperarm_' + side, 'clavicle_' + side, 'spine_03');
    const joint = (share) => ({ other: 'clavicle_' + side, center: S, share });
    const pole = out.clone().multiplyScalar(0.6).add(vec(0, 0.8, 0));
    const ball = sphere(S, pole, FRONT, out);
    const cap = measure(h, ball, near, 0, 1.7, { bins: 32, taut: 10, far: 0.13 * s });
    const grow = big ? 0.013 : 0.004;
    const limb = cylinder(S, down, out, FRONT);
    const sleeve = measure(h, limb, upperArm, 0, 0.2 * s, { bins: 28, taut: 10, far: 0.12 * s });
    // Obruče na paži, shora dolů. Horní misku nesou s sebou zčásti.
    const count = 4, first = 0.026, each = 0.036;
    for (let i = count - 1; i >= 0; i--) {
      h.add({ frame: limb, reach: sleeve, list: upperArm, t0: s * (first + i * each * 0.72), t1: s * (first + i * each * 0.72 + each), arc: [-2.2, 2.2], gap: 0.004 + grow * (1 - i * 0.16) + 0.0012 * (count - i),
        rows: 3, cols: 24, bone: names.upper, relief: (t, a, u) => 0.004 * u ** 2, joint: joint(0.24 - 0.07 * i) });
    }
    h.add({ frame: ball, reach: cap, list: near, t0: 0.001, pole: true, t1: (a) => 1.28 + 0.3 * Math.cos(a) ** 2 + (big ? 0.12 : 0) * Math.max(0, Math.cos(a)) - 0.3 * Math.max(0, -Math.sin(a)) + 0.1 * Math.max(0, Math.sin(a)),
      gap: 0.0075 + grow, rows: 10, cols: 36, bone: names.upper, joint: joint(0.32), tint: lined,
      relief: (t, a) => (big ? 0.007 : 0.004) * smoothstep(t, 0.9, 1.35) + 0.002 * Math.max(0, 1 - t / 0.7) });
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
  h.add({ frame: frameThigh, reach: measure(h, frameThigh, thigh, 0.05 * s, upper, { bins: 32, taut: 12 }), list: thigh,
    t0: (a) => s * (0.095 + 0.045 * inner(a) + 0.05 * behind(a)), t1: (a) => upper - s * (0.035 + 0.02 * behind(a)), gap: 0.0045, rows: 9, cols: 30, bone: names.thigh, limit,
    relief: (t, a) => 0.004 * crease(a, 0, 0.45), tint: lined });
  const pole = FRONT.clone();
  cop(h, { center: K, pole: pole.addScaledVector(down, -pole.dot(down) / down.lengthSq()), along: down.clone().negate(), lateral: out, list: [...thigh, ...calf], upper: names.thigh, lower: names.calf, wing: 0.014, size: 0.085, sides: [1.4, 1.05, 0.78], limit });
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
  for (const i of low) toe = Math.max(toe, frameFoot.to(p.fromBufferAttribute(h.skin, i))[0] + h.under[i] * s);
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

// part: 'body' trup a paže, 'legs' nohy. under: výška stlačených vrstev pod zbrojí v metrech.
export function plateArmor(shape, g, under, part) {
  const h = new Harness(shape, under);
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
