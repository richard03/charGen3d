import * as THREE from 'three';
import { SIZES, landmarks } from './shell.js';

// Pláty se dimenzují podle postavy v klidu s pevnou vůlí na výstelku.
// Jen kroužková kukla přebírá místní tloušťku spodních vrstev.
// Pláty jsou tuhé. Díly u kloubů se otáčejí jako celek o podíl úhlu mezi dvěma kostmi (viz articulate v gear.js).
const { smoothstep, lerp, clamp } = THREE.MathUtils;
const TAU = 2 * Math.PI;
const LEATHER = [0.055, 0.024, 0.011]; // barva řemínků, nezávislá na barvě zbroje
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

// Výšková mapa kolem svislé osy: t = vodorovná vzdálenost od osy (m), a = azimut, r = výška nad počátkem.
function relievo(origin, front, lateral) {
  const q = vec(), dir = (a) => front.clone().multiplyScalar(Math.cos(a)).addScaledVector(lateral, Math.sin(a));
  return {
    step: 0.01, wrap: true, out: () => UP.clone(), reach: () => 1,
    to(p) { q.subVectors(p, origin); const x = q.dot(front), y = q.dot(lateral); return [Math.hypot(x, y), Math.atan2(y, x), q.y]; },
    from: (t, a, r) => origin.clone().addScaledVector(dir(a), t).addScaledVector(UP, r),
  };
}

// Dosah povrchu v mřížce (t, úhel). hull napne vodorovné obrysy, taut vyplní prohlubně podél osy (počet průchodů).
function measure(ctx, frame, list, t0, t1, { bins = 32, hull = true, taut = 6, step = frame.step, far = Infinity, falling = false } = {}) {
  const K = Math.max(2, Math.ceil((t1 - t0) / step) + 1);
  let grid = Array.from({ length: K }, () => new Float32Array(bins).fill(-1));
  const p = vec();
  // Měří se celé plošky těla, ne jen vrcholy: políčko bez vrcholu by se jinak dopočítalo ze sousedů a plát by odstával.
  ctx.sample(list, p, (under) => {
    const [t, a, r] = frame.to(p);
    const k = Math.round((t - t0) / step);
    if (k < 0 || k >= K || r > far) return;
    const b = ((Math.round(a / TAU * bins) % bins) + bins) % bins;
    grid[k][b] = Math.max(grid[k][b], r + under * ctx.s);
  }, step);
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

const ARM = /^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_/;
const value = (f, ...args) => (typeof f === 'function' ? f(...args) : f);

class Harness {
  /** @type {Uint8Array} */ mark;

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
    this.pos = []; this.uv = []; this.ids = []; this.color = []; this.strap = []; this.idx = [];
    this.parts = [];
    this.plates = []; // mřížky plátů pro ředění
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

  // Body na povrchu těla z vrcholů list i z plošek mezi nimi, nejvýš size od sebe.
  sample(list, p, visit, size) {
    const { skin, under } = this, mark = this.mark ??= new Uint8Array(skin.count), idx = this.shape.skin.index.array;
    const near = Math.max(0.004, Math.min(size, 0.008)) * this.s, thick = (i) => under?.[i] ?? 0.006, [a, b, c] = [vec(), vec(), vec()];
    for (const i of list) { mark[i] = 1; p.fromBufferAttribute(skin, i); visit(thick(i)); }
    for (let k = 0; k < idx.length; k += 3) {
      const i = idx[k], j = idx[k + 1], l = idx[k + 2];
      if (!mark[i] || !mark[j] || !mark[l]) continue;
      a.fromBufferAttribute(skin, i); b.fromBufferAttribute(skin, j); c.fromBufferAttribute(skin, l);
      const n = Math.min(8, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / near));
      for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
        if (u === n || v === n || u + v === 0) continue; // vrcholy už jsou
        const x = u / n, y = v / n, z = 1 - x - y;
        p.set(a.x * z + b.x * x + c.x * y, a.y * z + b.y * x + c.y * y, a.z * z + b.z * x + c.z * y);
        visit(thick(i) * z + thick(j) * x + thick(l) * y);
      }
    }
    for (const i of list) mark[i] = 0;
  }

  // Jeden plát. t0, t1: okraje podél osy (číslo nebo funkce úhlu), arc: rozsah úhlů (bez něj uzavřený prstenec),
  // gap: vůle nad změřeným povrchem, relief(t, a, u): vyklenutí navíc, tint(u, a): odstín.
  // bend(t, a, u): skutečný úhel místo a, tvaruje svislé okraje.
  // tuck: o kolik dál (m) za okraj plát ještě stahuje látku pod sebou.
  // leather: kožený řemínek místo plechu, nýty na něm zůstávají ocelové.
  // fine: kolikrát přesněji se má plát při ředění držet tvaru (velké hladké plochy).
  // pole: plát začíná v pólu kulové soustavy, tam žádný okraj nemá.
  // joint { other, center, share }: díl se otáčí o podíl natočení druhé kosti kolem středu kloubu.
  add({ frame, reach, list = [], t0, t1, arc, gap = 0.003, relief = /** @type {(t: number, a: number, u: number) => number} */ (() => 0), tint = /** @type {(u: number, a: number) => number} */ (() => 1), rows = 8, cols = 28, bone, joint, limit, bend, tuck = 0, leather = false, rivets = [], fine = 1, fold = false, pole = false }) {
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
      const b = bend ? bend(t, a, u) : a;
      const p = frame.from(t, b, radius(t, b, u) + lift * s);
      return limit ? limit(p, u, a) : p;
    };
    let hide = leather;
    const push = (p, u, v, shade) => {
      this.pos.push(p.x, p.y, p.z);
      this.uv.push(v, u);
      this.color.push(...(hide ? LEATHER.map((c) => c * shade) : [shade, shade, shade]));
      this.strap.push(hide ? 1 : 0);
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
    const plate = { grid, ridge, cols, n, flip, fine, apex: apex !== null, strips: [], start: this.idx.length };
    this.plates.push(plate);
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
    const strip = (cells, down = false) => {
      const pairs = cells.map(([u, m]) => {
        const a = lerp(a0, a1, m / cols);
        return [push(point(u, a, 0.0022), u, m / cols, 0.32), push(point(u, a, -PLATE), u, m / cols, 0.08)];
      });
      plate.strips.push({ pairs, down });
      for (let i = 0; i < pairs.length - 1; i++) quad(pairs[i][0], pairs[i + 1][0], pairs[i][1], pairs[i + 1][1]);
    };
    const around = Array.from({ length: cols + 1 }, (_, m) => m);
    if (!pole) strip(around.map((m) => [0, m]));
    strip(around.map((m) => [1, m]));
    if (!closed) for (const m of [0, cols]) strip(us.map((u) => [u, m]), true);
    plate.end = this.idx.length;
    // Nýt je součástí plátu, včetně stejné kosti a otáčení v kloubu.
    hide = false;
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
    if (joint) this.parts.push({ start, end: this.pos.length / 3, center: joint.center.clone(), bone: id, other: this.bone(joint.other), share: joint.share, belt: joint.belt, axis: joint.axis });
    const mid = (a) => (bend ? bend((value(t0, a) + value(t1, a)) / 2, a, 0.5) : a);
    this.cover({ frame, list, t0, t1, a0: closed ? a0 : mid(a0), a1: closed ? a1 : mid(a1), closed, radius, rigid: !joint && !leather, pole, tuck });
  }
  flips(frame, a0, a1, t0, t1) {
    const a = (a0 + a1) / 2, t = (t0 + t1) / 2, o = frame.from(t, a, 1);
    const across = frame.from(t, a + 0.01, 1).sub(o), along = frame.from(t + (t1 > t0 ? 0.001 : -0.001), a, 1).sub(o);
    return across.cross(along).dot(frame.out(t, a)) < 0;
  }

  // Co plát zakrývá: jak hluboko od okraje (m) a jak daleko od kůže má vnitřní stěnu.
  cover({ frame, list, t0, t1, a0, a1, closed, radius, rigid, pole, tuck }) {
    const { s } = this, p = vec();
    for (const i of list) {
      p.fromBufferAttribute(this.skin, i);
      const [t, angle, r] = frame.to(p);
      const a = closed ? angle : (a0 + a1) / 2 + turn(angle - (a0 + a1) / 2);
      const from = value(t0, a), to = value(t1, a);
      const lo = Math.min(from, to), hi = Math.max(from, to);
      let depth = (pole ? hi - t : Math.min(t - lo, hi - t)) * frame.reach(r); // v pólu žádný okraj není
      if (!closed) depth = Math.min(depth, Math.min(a - a0, a1 - a) * r);
      depth /= s;
      const edge = EDGE + (closed || Math.min(a - a0, a1 - a) * r > 0.012 * s ? tuck : 0); // jen za horním a dolním okrajem
      if (depth < -2 * edge) continue;
      const at = clamp(t, lo, hi), side = closed ? a : clamp(a, a0, a1);
      const span = (t) => radius(t, side, clamp((t - from) / ((to - from) || 1), 0, 1));
      let wall = (span(at) - r) / s;
      // Šikmý plát měřený svisle je k tělu blíž, než kolik ukazuje výška.
      if (frame.wrap && wall > 0) wall /= Math.hypot(1, (span(Math.min(hi, at + 0.004)) - span(Math.max(lo, at - 0.004))) / Math.max(1e-4, Math.min(hi, at + 0.004) - Math.max(lo, at - 0.004)));
      if (wall < 0) continue;
      this.field[i] = Math.max(this.field[i], depth + edge);
      this.inner[i] = Math.min(this.inner[i], wall - PLATE + Math.max(0, -depth) * (tuck ? 0.1 : 0.4));
      // Kůže daleko pod plátem může být ze strany vidět, proto zůstává.
      if (rigid && wall < 0.03) this.mask[i] = Math.max(this.mask[i], depth);
      this.thickness[i] = Math.max(this.thickness[i], (wall + 0.004) * smoothstep(depth, -2 * edge, 0));
    }
  }

  // Pláty jsou pravidelné mřížky. Ředí se po celých řadách a sloupcích, aby okraje zůstaly čisté: každý plát dostane
  // nejhrubší mřížku, která se od plné liší nejvýš o danou odchylku. Odchylka se hledá podle počtu trojúhelníků.
  thin() {
    const at = (i) => vec(this.pos[3 * i], this.pos[3 * i + 1], this.pos[3 * i + 2]);
    const pick = (list, count) => [...new Set(Array.from({ length: count + 1 }, (_, k) => list[Math.round(k * (list.length - 1) / count)]))];
    // Největší vzdálenost vynechaných bodů od spojnice těch, které zbyly.
    const error = (kept, lines) => Math.max(...lines.map((line) => {
      let most = 0;
      for (let k = 0; k < kept.length - 1; k++) for (let j = kept[k] + 1; j < kept[k + 1]; j++) {
        const a = line[kept[k]], b = line[kept[k + 1]], ab = b.clone().sub(a), l = ab.lengthSq() || 1;
        const q = line[j].clone().sub(a);
        most = Math.max(most, q.addScaledVector(ab, -clamp(q.dot(ab) / l, 0, 1)).length());
      }
      return most;
    }));
    const options = this.plates.map((plate) => {
      const { grid, cols, n, ridge, apex, fine } = plate, rows = grid.map((row) => Array.from({ length: cols + 1 }, (_, m) => at(row[m % n])));
      const columns = Array.from({ length: cols + 1 }, (_, m) => rows.map((row) => row[m]));
      const all = Array.from({ length: cols + 1 }, (_, m) => m), last = grid.length - 1, middle = Array.from({ length: last - 5 }, (_, k) => k + 3);
      const across = [];
      for (let c = fine >= 4 ? 12 : n === cols ? 5 : 2; c < cols; c++) if (!ridge || c % 2 === 0) { const kept = pick(all, c); across.push([kept, fine * error(kept, rows)]); }
      across.push([all, 0]);
      const along = [];
      for (let c = apex ? 2 : 0; c <= middle.length; c++) { const kept = [0, ...(c > 1 ? pick(middle, c - 1) : c ? [middle[middle.length >> 1]] : []), last]; along.push([kept, fine * error(kept, columns)]); }
      along.push([grid.map((_, k) => k), 0]);
      return { across, along };
    });
    const build = (limit, strips) => {
      const out = [];
      this.plates.forEach(({ grid, ridge, cols, n, flip, apex, strips: edges }, p) => {
        const cs = options[p].across.find(([, e]) => e <= limit)[0], rs = options[p].along.find(([, e]) => e <= limit)[0];
        const quad = (a, b, c, d) => (flip ? out.push(a, c, b, b, c, d) : out.push(a, b, c, b, d, c));
        for (let k = 0; k < rs.length - 1; k++) for (let m = 0; m < cs.length - 1; m++) {
          const a = grid[rs[k]], b = grid[rs[k + 1]], l = cs[m] % n, w = cs[m + 1] % n, split = ridge && cs[m] === cols / 2;
          if (apex && !k) { if (flip) out.push(a[0], b[l], b[w]); else out.push(a[0], b[w], b[l]); continue; }
          quad(split ? ridge[rs[k]] : a[l], a[w], split ? ridge[rs[k + 1]] : b[l], b[w]);
        }
        if (strips) for (const { pairs, down } of edges) {
          const kept = down ? rs : cs;
          for (let i = 0; i < kept.length - 1; i++) { const a = pairs[kept[i]], b = pairs[kept[i + 1]]; quad(a[0], b[0], a[1], b[1]); }
        }
      });
      return out;
    };
    return (cut, target) => {
      let best = null;
      // Hrany plechu se vynechají, až když by kvůli nim pláty zhrubly.
      for (const strips of [true, false]) {
        let lo = 0, hi = (strips ? 0.004 : 0.05) * this.s;
        let made = build(hi, strips);
        if (made.length / 3 > target && strips) continue;
        best = made;
        for (let pass = 0; pass < 12; pass++) {
          const mid = (lo + hi) / 2;
          made = build(mid, strips);
          if (made.length / 3 <= target) { hi = mid; best = made; } else lo = mid;
        }
        break;
      }
      return new THREE.BufferAttribute(new Uint32Array(best), 1);
    };
  }

  finish() {
    const geometry = new THREE.BufferGeometry();
    const n = this.ids.length;
    const ids = new Uint16Array(4 * n), weights = new Float32Array(4 * n);
    this.ids.forEach((id, i) => { ids[4 * i] = id; weights[4 * i] = 1; });
    for (const [key, list, size] of /** @type {[string, number[], number][]} */ ([['position', this.pos, 3], ['uv', this.uv, 2], ['color', this.color, 3], ['strap', this.strap, 1]])) geometry.setAttribute(key, new THREE.Float32BufferAttribute(list, size));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(ids, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    geometry.setIndex(this.idx);
    geometry.computeVertexNormals();
    // Opasek měří obvod pasu bez paží, jinak by obepnul i rukavice visící u boků.
    geometry.userData.part = this.ids.map((id) => (ARM.test(this.bones[id].name) ? 'arm' : 'trunk'));
    const { field, inner, mask, thickness } = this;
    return {
      geometry, thin: this.thin(), height: 0, thickness, solid: thickness, pattern: { covered: (i) => mask[i] > 0.02 },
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
  const female = h.shape.sex === 'female';
  const { s } = h;
  const chest = h.of('spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neck_01', 'pelvis');
  let lo = Infinity, hi = -Infinity;
  for (const i of h.of('spine_02', 'spine_03')) if (Math.abs(h.skin.getX(i)) < 0.05 * s) { const z = h.skin.getZ(i); lo = Math.min(lo, z); hi = Math.max(hi, z); }
  const centerZ = (lo + hi) / 2;
  const frame = cylinder(vec(0, 0, centerZ), UP, FRONT, vec(1, 0, 0));
  const waist = L.waist - 0.004 * s;
  const shoulder = h.at('upperarm_l').y;
  const bust = lerp(waist, shoulder, 0.64);
  const body = measure(h, frame, chest, waist - 0.04 * s, L.neck, { bins: 48, taut: 14 });
  const section = (surface, y, a) => {
    const x = Math.abs(turn(a));
    const sample = (b) => (surface(y, b) + surface(y, -b)) / 2;
    return (sample(x - 0.26) + 2 * sample(x - 0.13) + 3 * sample(x) + 2 * sample(x + 0.13) + sample(x + 0.26)) / 9;
  };
  // Vodorovný řez kyrysem: zaoblený obdélník daný šířkou a hloubkou. Čím vyšší mocnina, tím plošší. Do těla se nikdy nezaboří.
  // Hrudník se do stran rozšiřuje, pas zůstává úzký, takže má kyrys zpředu tvar V.
  const chestWide = (t) => s * (0.02 * smoothstep(t, waist + 0.03 * s, bust) * (1 - smoothstep(t, bust, shoulder)));
  const plate = (t, a, depth, power) => {
    const wide = section(body, t, Math.PI / 2) + chestWide(t), own = section(body, t, a);
    const r = ((Math.abs(Math.sin(a)) / wide) ** power + (Math.abs(Math.cos(a)) / depth) ** power) ** (-1 / power);
    const k = 0.012 * s, d = clamp(0.5 + (r - own) / (2 * k), 0, 1); // plynulý přechod mezi plátem a místem, kde by překáželo tělo
    return lerp(own, r, d) + k * d * (1 - d);
  };
  const brim = L.neck - 0.058 * s;
  const chestDepth = Math.max(...[0.5, 0.58, 0.64, 0.7].map((v) => section(body, lerp(waist, shoulder, v), 0)));
  // Husí prsa: nejvíc vpředu je plát těsně nad pasem, odtud se jedním hladkým obloukem zvedá ke krku a tam leží na těle.
  const goose = lerp(waist, shoulder, 0.2);
  const most = chestDepth + 0.03 * s, low = Math.max(section(body, waist, 0) + 0.006 * s, most - 0.018 * s), high0 = section(body, brim, 0) + 0.003 * s;
  const front = (t) => (t < goose ? lerp(most, low, clamp((goose - t) / (goose - waist), 0, 1) ** 2) : lerp(most, high0, clamp((t - goose) / (brim - goose), 0, 1) ** 1.4));
  // Ženský kyrys má největší hloubku v úrovni prsou. Pod nimi se plynule zužuje a v pase leží u těla.
  const apex = [...Array(25).keys()].map((i) => lerp(waist, shoulder, 0.35 + 0.02 * i)).reduce((a, b) => (section(body, b, 0) > section(body, a, 0) ? b : a));
  const full = section(body, apex, 0) + 0.004 * s, slim = section(body, waist, 0) + 0.004 * s;
  const fitted = (t) => (t < apex ? lerp(full, slim, smoothstep(apex - t, 0, (apex - waist) * 1.08)) : lerp(full, high0, clamp((t - apex) / (brim - apex), 0, 1) ** 1.6));
  const depth = female ? fitted : front;
  const breast = (t, a) => lerp(plate(t, a, depth(t), 2.05), section(body, t, a), smoothstep(t, lerp(bust, brim, 0.45), brim));
  // Zádový plát je rovný: od lopatek k pasu se jen mírně prohne, napříč plochý, zaoblí se až u boků.
  const blades = Math.max(...[0.6, 0.7, 0.8].map((v) => section(body, lerp(waist, shoulder, v), Math.PI)));
  const nape = section(body, L.neck - 0.028 * s, Math.PI), flank = lerp(waist, shoulder, 0.7);
  const hollow = lerp(section(body, waist, Math.PI), blades, 0.5);
  const spine = (t) => (t < flank ? lerp(hollow, blades, clamp((t - waist) / (flank - waist), 0, 1)) : lerp(blades, nape, clamp((t - flank) / (L.neck - 0.028 * s - flank), 0, 1) ** 1.5));
  const back = (t, a) => plate(t, a, spine(t), 5);
  // Vpředu je průramek vybraný hluboko do hrudi, aby šla paže dopředu. Odkryté místo kryje nárameník.
  const top = (centre, cut = (x) => smoothstep(x, 0.86, 1.5)) => (a) => {
    const x = Math.acos(Math.abs(Math.cos(a)));
    return lerp(L.neck - s * (centre - 0.012 * Math.min(1, x / 0.79) ** 2), shoulder - 0.105 * s, cut(x));
  };
  const waistEdge = (a) => waist - s * (0.042 * crease(a, 0, 1.1) + 0.012 * Math.max(0, -Math.cos(a)));
  h.add({ frame, reach: back, list: chest, t0: waistEdge, t1: top(0.022), arc: [Math.PI / 2 - 0.12, 1.5 * Math.PI + 0.12], gap: 0.006, rows: 14, cols: 32, bone: 'spine_03', fine: 2, tint: lined });
  const neckline = top(0.058, (x) => { const q = smoothstep(x, 0.52, 1.42); return 1 - (1 - q) ** 1.9; });
  // Hřeben uprostřed je oblý, nejvýraznější dole a ke krku mizí.
  const keel = (t, a) => (female ? 0.6 : 1) * (0.005 + 0.009 * (1 - smoothstep(t, goose, brim))) * smoothstep(t, waist - 0.05 * s, goose) * Math.exp(-((a / 0.4) ** 2));
  h.add({ frame, reach: breast, list: chest, t0: waistEdge, t1: neckline, arc: [-1.63, 1.63], gap: 0.009, rows: 22, cols: 48, bone: 'spine_03', fine: 2,
    rivets: [-1, 1].flatMap(d => [[0.94, d * 0.58], [0.87, d * 0.81], [0.83, d * 1.12], [0.13, d * 1.24]]),
    relief: keel, tint: lined });

  // Zesílený okraj výstřihu a průramků.
  h.add({ frame, reach: breast, t1: neckline, t0: (a) => neckline(a) - 0.013 * s,
    arc: [-1.5, 1.5], bone: 'spine_03', fine: 2, cols: 40, rows: 4, gap: 0.0125, relief: keel, tint: lined });

  // Vnější povrch kyrysu, na kterém leží nákrčník.
  const shell = (t, a) => (Math.cos(a) > 0 ? breast(t, a) + s * (0.0125 + keel(t, a)) : back(t, a) + 0.006 * s);
  const edge = (a) => (Math.cos(a) > 0 ? neckline(a) : top(0.022)(a));
  gorget(h, L, centerZ, shell, edge);
  // Leží bod uvnitř kyrysu?
  const inside = (p) => { const b = Math.atan2(p.x, p.z - centerZ); return p.y < edge(b) + 0.004 * s && Math.hypot(p.x, p.z - centerZ) < shell(Math.max(p.y, waist), b); };
  if (g.extent === 'body') return inside; // samotný kyrys šorc nemá

  // Lamely šorcu se rozšiřují od pasu, uprostřed vybíhají do špice.
  const hips = h.of('spine_01', 'spine_02', 'pelvis', 'thigh_l', 'thigh_r');
  const bottom = L.hip + 0.028 * s, high = waist + 0.018 * s;
  const hip = measure(h, frame, hips, bottom - 0.14 * s, high, { bins: 48, falling: true });
  const skirt = (t, a) => {
    const flare = clamp((high - t) / (high - bottom), 0, 1.55);
    const base = Math.cos(a) < 0 ? back(waist, a) : breast(waist, a);
    return lerp(base, Math.max(base, section(hip, bottom, a)), smoothstep(flare, 0, 1)) + s * (0.021 * flare * (1 - 0.7 * Math.max(0, -Math.cos(a))) + 0.013 * crease(a, 0, 1.1));
  };
  const sweep = (a) => s * (0.011 * crease(a, 0, 1.4) + 0.012 * Math.max(0, -Math.cos(a)) ** 2);
  const count = 2, each = (high - bottom) / 1.75;
  for (let i = 0; i < count; i++) {
    const y = high - i * each * 0.75;
    h.add({ frame, reach: skirt, list: hips, t0: (a) => y - each - sweep(a), t1: (a) => y - sweep(a),
      rivets: [[0.36, -0.74], [0.36, 0.74]], gap: 0.012 + 0.002 * (count - i), rows: 3, cols: 56, bone: 'pelvis', tint: lined,
      relief: (t, a, u) => 0.007 * (1 - u) ** 2,
      joint: { other: 'spine_03', center: h.at('spine_01'), share: [0.72, 0.28][i], belt: !i } });
  }
  for (const side of ['l', 'r']) {
    const sign = Math.sign(h.at('thigh_' + side).x);
    const hinge = h.at('thigh_' + side).addScaledVector(vec(0, 0.055, 0.075), s);
    // Tři široké lamely se vpředu nahoře skoro potkají a dolů se rozevírají obloukem. Zvenku sahají níž, spodní roh je oblý.
    const start = 0.05, end = 2.1, high0 = bottom + 0.022 * s;
    const opening = (t) => {
      const d = (high0 - t) / s;
      return start + 0.2 * smoothstep(d, -0.01, 0.07) + 0.16 * smoothstep(d, 0.04, 0.16) + 0.4 * smoothstep(d, 0.13, 0.215) ** 2;
    };
    const bend = (t, a) => Math.sign(a) * lerp(end, opening(t), (end - Math.abs(a)) / (end - start));
    const edge = (i) => (a) => high0 - s * (0.062 * i + [0, 0.006, 0.02, 0.04][i] * smoothstep(Math.abs(a), 0.2, 1.3));
    for (let i = 0; i < 3; i++) {
      h.add({ frame, reach: skirt, t0: (a) => edge(i + 1)(a) - 0.012 * s, t1: edge(i), bend,
        arc: sign > 0 ? [start, end] : [-end, -start], gap: 0.008 + 0.0015 * i, rows: 6, cols: 28, bone: 'pelvis', fine: 2,
        rivets: [[0.5, sign * (start + 0.12)], [0.5, sign * (end - 0.1)]],
        relief: (t, a, u) => 0.005 * (1 - u) ** 2, tint: lined,
        joint: { other: 'thigh_' + side, center: hinge, share: 0.72 + i * 0.12 } });
    }
  }
  return inside;
}

// Nákrčník: oválný límec, který krk nikde nesvírá, a pod ním talíř přes klíční kosti. Vpředu i vzadu leží na kyrysu.
function gorget(h, L, centerZ, shell, edge) {
  const { s } = h;
  // Ovál se měří jen na samotném krku nad ramenními svaly a má střed v ose krku.
  const spineTop = h.at('neck_01'), axis = h.at('head').sub(spineTop), probe = cylinder(spineTop, axis, FRONT, vec(1, 0, 0));
  const q = vec(), box = { x: 0, lo: Infinity, hi: -Infinity };
  for (const i of h.of('neck_01', 'head')) {
    const [t, a, r] = probe.to(q.fromBufferAttribute(h.skin, i));
    if (t < 0.45 * axis.length() || t > 0.75 * axis.length()) continue;
    box.x = Math.max(box.x, Math.abs(r * Math.sin(a)));
    if (Math.abs(Math.sin(a)) > 0.8) continue;
    box.lo = Math.min(box.lo, r * Math.cos(a)); box.hi = Math.max(box.hi, r * Math.cos(a));
  }
  const heart = probe.from(0, 0, (box.lo + box.hi) / 2), neck = cylinder(heart, axis, FRONT, vec(1, 0, 0));
  const wide = box.x + 0.016 * s, deep = (box.hi - box.lo) / 2 + 0.016 * s;
  const oval = (a) => 1 / Math.hypot(Math.sin(a) / wide, Math.cos(a) / deep);
  // Talíř leží na ramenou shora: měří se výška těla kolem krku, ne vzdálenost od jeho středu.
  const around = h.of('spine_03', 'clavicle_l', 'clavicle_r', 'neck_01', 'upperarm_l', 'upperarm_r');
  const plateau = relievo(vec(0, heart.y - 0.3 * s, heart.z), FRONT, vec(1, 0, 0));
  const heights = measure(h, plateau, around, 0.03 * s, 0.17 * s, { bins: 36, hull: false, taut: 0 });
  const lying = (t, a) => { let sum = 0; for (let k = -1; k <= 1; k++) sum += (2 - Math.abs(k)) * (heights(t, a + 0.1 * k) + heights(t, -a + 0.1 * k)) / 2; return sum / 4; };
  const N = 48, M = 20, wrapped = (list, m) => list[(m + N) % N];
  const smooth = (list, passes) => { for (let i = 0; i < passes; i++) list = list.map((v, m) => (wrapped(list, m - 1) + 2 * v + wrapped(list, m + 1)) / 4); return list; };
  const around1 = (list, a) => { const w = ((a / TAU * N) % N + N) % N, b = Math.floor(w); return lerp(list[b % N], list[(b + 1) % N], w - b); };
  const low = heart.y - 0.3 * s, p = vec();
  // Límec stojí na talíři: šikmý válec sahá dolů právě k němu a talíř začíná těsně uvnitř límce.
  const down = (a, y) => { const r = oval(a), y0 = neck.from(0, a, r).y; return (y - y0) / (neck.from(1, a, r).y - y0); };
  const slope = (f) => (t, a) => Math.min(lying(t, a), lying(f + 0.03 * s, a) + 0.2 * Math.max(0, f + 0.03 * s - t));
  const start = Array.from({ length: N }, (_, m) => {
    const a = m / N * TAU;
    let f = oval(a);
    for (let i = 0; i < 6; i++) { p.copy(neck.from(clamp(down(a, low + slope(f)(f, a)), -0.09 * s, 0.03 * s), a, oval(a) + 0.004 * s)).sub(heart); f = (f + Math.hypot(p.x, p.z) - 0.004 * s) / 2; }
    return f;
  });
  const feet = smooth(start, 2), foot = (a) => around1(feet, a);
  // Okraj talíře vpředu a vzadu přesahuje horní hranu kyrysu a dotýká se ho, po stranách končí na rameni.
  const away = vec();
  const inside = (t, a, y) => {
    const p = plateau.from(t, a, 0), b = Math.atan2(p.x, p.z - centerZ);
    away.set(p.x, 0, p.z - centerZ);
    return y < edge(b) + 0.003 * s && away.length() < shell(y, b) + 0.005 * s;
  };
  const columns = Array.from({ length: N }, (_, m) => {
    const a = m / N * TAU, c = Math.cos(a), front = c > 0;
    const y = L.neck - s * (front ? 0.08 : 0.046);
    let t = foot(a);
    while (t < foot(a) + 0.12 * s && inside(t, a, y)) t += 0.001 * s;
    const on = smoothstep(Math.abs(c), front ? 0.3 : 0.35, front ? 0.65 : 0.75);
    return { a, y, end: lerp(foot(a) + 0.046 * s, Math.max(t, foot(a) + 0.03 * s), on) };
  });
  const ends = smooth(columns.map((c) => c.end), 3);
  // Průřez je napnutý přes rameno i hranu kyrysu jako tětiva: nikde neodstává a nikde se nezaboří.
  let rows = columns.map(({ a, y }, m) => {
    const list = Array.from({ length: M + 1 }, (_, k) => {
      const t = lerp(foot(a), ends[m], k / M);
      let height = slope(foot(a))(t, a) + 0.004 * s;
      for (let q = L.neck; q > y - 0.03 * s; q -= 0.001 * s) if (inside(t, a, q)) { height = Math.max(height, q - low); break; }
      return height;
    });
    for (let pass = 0; pass < 200; pass++) for (let k = 1; k < M; k++) list[k] = Math.max(list[k], (list[k - 1] + list[k + 1]) / 2);
    return list;
  });
  rows = rows[0].map((_, k) => { let list = rows.map((row) => row[k]); for (let pass = 0; pass < 6; pass++) list = smooth(list, 1).map((v, m) => Math.max(v, list[m])); return list; });
  const lie = (t, a) => {
    const q = clamp((t - foot(a)) / (around1(ends, a) - foot(a)), 0, 1) * M, k = Math.min(M - 1, Math.floor(q));
    return lerp(around1(rows[k], a), around1(rows[k + 1], a), q - k);
  };
  h.add({ frame: plateau, reach: lie, list: around, t0: (a) => around1(ends, a), t1: foot, gap: 0.002, rows: 8, cols: 48, bone: 'spine_03', fine: 2.5, tint: lined });
  // Límec se dole mírně rozevírá a vzadu je vyšší.
  h.add({ frame: neck, reach: (t, a) => oval(a), list: h.of('neck_01'), t0: (a) => down(a, low + lie(foot(a), a) - 0.003 * s), t1: (a) => s * (0.071 - 0.012 * Math.cos(a)), gap: 0.002, rows: 8, cols: 48, bone: 'spine_03', fine: 3,
    relief: (t, a, u) => 0.006 * (1 - u) ** 4 + 0.003 * u ** 4, tint: lined, joint: { other: 'neck_01', center: h.at('neck_01'), share: 0.5 } });
}

// Kloub krytý vypouklou miskou. Pod ní jsou dvě další, které se při ohnutí vysunou k oběma dílům končetiny.
/**
 * @param {any} h
 * @param {any} options
 */
function cop(h, { center, pole, along, lateral, list, upper, lower, wing, size, sides, limit }) {
  const { s } = h;
  const frame = sphere(center, pole, along, lateral);
  const reach = measure(h, frame, list, 0, 2.6, { bins: 24, taut: 8, far: size * 1.7 * s });
  const rim = (a) => lerp(Math.sin(a) > 0 ? sides[0] : sides[1], sides[2], Math.cos(a) ** 2);
  const joint = (share) => ({ other: lower, center, share });
  for (const [share, dir] of [[0.24, 0], [0.76, Math.PI]]) {
    h.add({ frame, reach, list, t0: 0.12, limit, t1: (a) => rim(a) + 0.06 * Math.max(0, Math.cos(a - dir)), arc: [dir - 1.35, dir + 1.35], gap: 0.0025, rows: 4, cols: 14, bone: upper, joint: joint(share) });
  }
  h.add({ frame, reach, list, t0: 0.001, t1: rim, pole: true, limit, gap: 0.011, rows: 10, cols: 28, bone: upper, joint: joint(0.5), tint: lined,
    relief: (t, a) => 0.008 * Math.max(0, 1 - t / 0.55) + 0.003 * crease(a, 0, 0.35) + 0.003 * crease(a, Math.PI, 0.35)
      + wing * Math.max(0, Math.sin(a)) ** 2 * smoothstep(t, 0.9, 1.7) });
}

// Mohutný nárameník. inside(p) = leží bod uvnitř kyrysu?
function pauldron(h, side, inside) {
  const { s } = h;
  const S = h.at('upperarm_' + side), E = h.at('lowerarm_' + side);
  const out = OUT(h, side), down = E.clone().sub(S).normalize();
  const upperArm = h.of('upperarm_' + side), names = { upper: 'upperarm_' + side };
  {
    const extra = 0.016;
    const near = h.of('upperarm_' + side, 'clavicle_' + side, 'spine_03');
    const joint = (share) => ({ other: 'clavicle_' + side, center: S, share, axis: down });
    const ball = sphere(S, out.clone().multiplyScalar(0.4).add(UP), FRONT, out);
    const grow = extra + 0.022 * Math.max(0, h.shape.params.fat);
    // Nízká miska přes ramenní kloub: od krku klesá rovně ven a leží těsně na rameni, vpředu a vzadu kryje podpaží.
    const flat = (t, a) => s / (((Math.cos(t) / 0.046) ** 2 + (Math.sin(t) * Math.cos(a) / 0.09) ** 2 + (Math.sin(t) * Math.sin(a) / (a > 0 ? 0.066 : 0.085)) ** 2) ** 0.5);
    const muscle = measure(h, ball, near, 0, 2, { bins: 32, taut: 10, far: 0.13 * s });
    const tip = Math.max(flat(0, 0), ...Array.from({ length: 32 }, (_, i) => muscle(0.2, i * TAU / 32)));
    const bare = (t, a) => lerp(tip, Math.max(flat(t, a), muscle(t, a)), smoothstep(t, 0.1, 0.5));
    // Kde miska přesahuje přes hranu kyrysu, leží na něm zvenku.
    const T = 28, A = 48, last = 2.3;
    let over = Array.from({ length: T + 1 }, (_, k) => Array.from({ length: A }, (_, m) => {
      const t = k / T * last, a = m / A * TAU, r0 = bare(t, a);
      if (t < 0.5) return r0;
      let r = 0.24 * s;
      while (r > r0 && !inside(ball.from(t, a, r))) r -= 0.002 * s;
      return Math.max(r > r0 ? r - (grow - 0.002) * s : 0, r0 + (r > r0 ? 1e-6 : 0)); // vůle nad kyrysem asi centimetr
    }));
    const hit = over.map((row, k) => row.map((v, m) => (v > bare(k / T * last, m / A * TAU) ? 1 : 0)));
    for (let pass = 0; pass < 10; pass++) over = over.map((row, k) => row.map((v, m) => (k < 6 ? v : Math.max(v, (over[k - 1][m] + over[Math.min(T, k + 1)][m] + row[(m + 1) % A] + row[(m + A - 1) % A]) / 4))));
    const read = (grid, t, a) => {
      const u = clamp(t / last, 0, 1) * T, k = Math.min(T - 1, Math.floor(u)), w = ((a / TAU * A) % A + A) % A, m = Math.floor(w) % A, n = (m + 1) % A, v = w - Math.floor(w);
      return lerp(lerp(grid[k][m], grid[k][n], v), lerp(grid[k + 1][m], grid[k + 1][n], v), u - k);
    };
    const cap = (t, a) => Math.max(bare(t, a), read(over, t, a));
    const limb = cylinder(S, down, out, FRONT);
    const sleeve = measure(h, limb, upperArm, 0, 0.2 * s, { bins: 28, taut: 10, far: 0.12 * s });
    // Čtyři lamely leží na vnější straně paže jako tašky, každá zasunutá pod tu nad ní.
    for (let i = 3; i >= 0; i--) {
      const hem = (a) => s * (0.066 + 0.032 * i - 0.016 * Math.sin(a) ** 2 + 0.006 * crease(a, 0, 0.9));
      h.add({ frame: limb, reach: sleeve, list: upperArm, t0: (a) => hem(a) - (i ? 0.052 : 0.036) * s, t1: hem,
        arc: [-1.62 + 0.1 * i, 1.62 - 0.1 * i], gap: 0.007 + extra + 0.0035 * (3 - i), rows: 5, cols: 32, bone: names.upper,
        rivets: [[0.68, 1.49 - 0.1 * i], [0.68, -1.49 + 0.1 * i]], tint: lined,
        relief: (t, a, u) => 0.003 * u ** 3 - 0.01 * (1 - u) ** 2, joint: joint(0.24 - 0.07 * i) });
    }
    // U krku je miska seříznutá svislou rovinou, takže její hrana je rovná.
    // Vpředu sahá níž a dál k hrudi, dokud nepřekryje hranu průramku o pár centimetrů.
    let ends = Array.from({ length: A }, (_, m) => {
      const a = m / A * TAU, wing = Math.max(0, Math.cos(a + 0.3)) ** 1.5, q = vec();
      const full = 1.42 + 0.5 * Math.cos(a) ** 2 + 0.35 * wing - 0.2 * Math.max(0, -Math.sin(a)) ** 2;
      let t = 0.3;
      for (let lap = 0; t < full && lap < 0.024 * s; t += 0.01) {
        const r = cap(t, a) + (0.009 + grow) * s;
        q.subVectors(ball.from(t, a, r), S);
        if (q.x * Math.sign(S.x) < -(0.062 + 0.06 * wing * smoothstep(-q.y, 0, 0.07 * s)) * s) break;
        if (-q.y > 0.1 * s) break;
        if (wing > 0.05 && read(hit, t, a) > 0.5) lap += 0.01 * r;
      }
      return Math.min(t, full);
    });
    for (let pass = 0; pass < 4; pass++) ends = ends.map((v, m) => (ends[(m + A - 1) % A] + 2 * v + ends[(m + 1) % A]) / 4);
    const rim = (a) => { const w = ((a / TAU * A) % A + A) % A, m = Math.floor(w) % A; return lerp(ends[m], ends[(m + 1) % A], w - Math.floor(w)); };
    h.add({ frame: ball, reach: (t, a) => cap(t, a), list: near, t0: 0, pole: true,
      t1: rim,
      gap: 0.009 + grow, rows: 14, cols: 48, bone: names.upper, joint: joint(0.32), fine: 1.5, tint: lined,
      rivets: [[0.83, -0.5], [0.78, -0.07], [0.84, 1.32], [0.84, 2.71]],
      // Zvenku miska překrývá horní lamelu paže.
      relief: (t, a, u) => 0.003 * u ** 4 + 0.013 * smoothstep(u, 0.4, 0.85) * smoothstep(Math.sin(a), -0.3, 0.2) });
    // Nízký svislý lem na vnitřní hraně misky, rovný a jen u konců snížený, zastaví úder klouzající ke krku.
    const height = s * 0.03, side0 = -Math.PI / 2;
    h.add({ frame: ball, reach: cap, t0: rim, t1: (a) => rim(a) - 0.002, arc: [side0 - 0.85, side0 + 0.85], gap: 0.009 + grow, rows: 3, cols: 24, bone: names.upper, joint: joint(0.32), fine: 3, tint: lined,
      limit: (p, u, a) => p.addScaledVector(UP, u * height * (1 - smoothstep(Math.abs(turn(a - side0)), 0.5, 0.85))) });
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
  cop(h, { center: E, pole: tip.addScaledVector(down, -tip.dot(down)), along: down.clone().negate(), lateral: out, list: [...upperArm, ...lowerArm], upper: names.upper, lower: names.lower, wing: 0.004, size: 0.06, sides: [1.8, 1.75, 1] });
  // Křídlo lokte je klín: zvenku vysoký a vzadu protažený dolů, dopředu se zužuje a přes loketní jamku končí špicí.
  const wrap = cylinder(E, down, out, FRONT), joined = [...upperArm, ...lowerArm];
  const girth = measure(h, wrap, joined, -0.08 * s, 0.1 * s, { bins: 28, taut: 12, far: 0.1 * s });
  const taper = (a) => 1 - smoothstep(a, -0.4, 2.5);
  h.add({ frame: wrap, reach: girth, list: joined, arc: [-1.25, 2.6], rows: 7, cols: 40, gap: 0.018, bone: names.upper, fine: 2.5, tint: lined,
    t0: (a) => -s * (0.007 + 0.036 * taper(a)), t1: (a) => s * (0.007 + 0.07 * taper(a) ** 1.3 * (1 - 0.45 * smoothstep(-a, 0.5, 1.25))),
    relief: (t, a, u) => 0.007 * taper(a) * (2 * u - 1) ** 2, joint: { other: names.lower, center: E, share: 0.5 } });

  const frameLower = cylinder(E, fore, FRONT, out);
  const reachLower = measure(h, frameLower, [...lowerArm, ...h.of(names.hand)], 0, L.lower + 0.03 * s, { bins: 26, taut: 10, far: 0.075 * s });
  // V ohbí lokte je okraj níž, aby se pláty při ohnutí neopřely o sebe.
  h.add({ frame: frameLower, reach: reachLower, list: lowerArm, t0: (a) => s * (0.036 + 0.022 * Math.max(0, Math.cos(a))), t1: L.lower - 0.024 * s, gap: 0.0075, rows: 6, cols: 26, bone: names.lower, tint: lined });
  h.add({ frame: frameLower, reach: reachLower, list: lowerArm, t0: L.lower - 0.085 * s, t1: L.lower + 0.004 * s, gap: 0.011, rows: 5, cols: 26, bone: names.hand, tint: lined,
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
    t0: (a) => s * (0.095 + 0.045 * inner(a) + 0.05 * behind(a)), t1: (a) => upper - s * (0.035 + 0.02 * behind(a)), gap: 0.0065, rows: 9, cols: 30, arc: [-1.95, 1.95], bone: names.thigh, limit,
    relief: (t, a) => 0.01 * crease(a, 0, 0.6), tint: lined });
  // Nákolenka s vnějším křídlem a dvěma zasunutými lamelami.
  const knee = cylinder(K, down.clone().normalize().add(shin.clone().normalize()), FRONT, out);
  const around = [...thigh, ...calf];
  const measured = measure(h, knee, around, -0.15 * s, 0.15 * s, { far: 0.135 * s });
  const width = Math.max(0.056 * s, measured(0, Math.PI / 2), measured(0, -Math.PI / 2));
  const depth = Math.max(0.058 * s, measured(0, 0));
  const cup = (t, a) => 1 / Math.hypot(Math.sin(a) / width, Math.cos(a) / depth);
  const joint = (share) => ({ other: names.calf, center: K, share });
  // Lamela nad miskou a pod ní se vysouvá na stehno i na holeň.
  for (const dir of [-1, 1]) for (let i = 0; i < 1; i++) {
    const hem = (a) => dir * s * (0.072 + 0.01 * crease(a, 0, 1.4));
    const end = (a) => (dir < 0 ? upper : 0) + hem(a);
    h.add({ frame: dir < 0 ? frameThigh : knee, reach: dir < 0 ? thighReach : measured, list: around,
      t0: (a) => end(a) - dir * 0.047 * s, t1: end,
      arc: [-1.3, 1.3], rows: 4, cols: 28, gap: 0.013, bone: names.thigh, limit,
      joint: joint(0.5 + dir * (0.2 + i * 0.2)), tint: lined, rivets: [[0.68, -1.17], [0.68, 1.17]] });
  }
  const span = (a) => s * (0.054 + 0.006 * crease(a, 0, 0.9));
  h.add({ frame: knee, reach: cup, list: around, t0: (a) => -span(a), t1: span, arc: [-1.25, 1.25], rows: 12, cols: 36, fine: 2,
    // V půli výšky je miska užší.
    bend: (t, a, u) => a * (1 - 0.14 * Math.sin(Math.PI * u)),
    gap: 0.015, bone: names.thigh, limit, joint: joint(0.5), tint: lined,
    rivets: [-1, 1].flatMap(d => [[0.14, d * 1.05], [0.86, d * 1.05]]),
    // Uprostřed je kulatá vypouklina, k okrajům přechází do plochého límce.
    relief: (t, a, u) => 0.018 * Math.max(0, 1 - ((2 * u - 1) / 0.9) ** 2 - (a / 1.1) ** 2) ** 0.8 });
  // Vějířovité křídlo na vnější straně: vpředu úzké, dozadu se rozevírá, cípy odstávají a zadní okraj je prohnutý.
  const opened = (a) => smoothstep(a, 0.95, 2);
  h.add({ frame: knee, reach: (t, a) => Math.max(cup(t, a), measured(t, a)), list: around, arc: [0.95, 2.35], rows: 9, cols: 24, fine: 2.5, bone: names.thigh, joint: joint(0.5), tint: lined, limit,
    t0: (a) => -s * (0.013 + 0.062 * opened(a)), t1: (a) => s * (0.013 + 0.045 * opened(a)), gap: 0.02,
    bend: (t, a, u) => a - 0.3 * Math.sin(Math.PI * u) * smoothstep(a, 1.6, 2.35),
    rivets: [[0.5, 1.1]], relief: (t, a, u) => 0.02 * opened(a) * (2 * u - 1) ** 2 });
  const frameShin = cylinder(K, shin, FRONT, out);
  // Holenní plát je vpředu rovný: přední linii tvoří přímka od kolena ke kotníku, vzadu sleduje lýtko.
  const heel = foot.filter((i) => h.skin.getY(i) > 0.03 * s);
  const calfReach = measure(h, frameShin, [...calf, ...heel], 0.02 * s, lower + 0.045 * s, { bins: 32, taut: 10, far: 0.1 * s }), lines = new Map();
  const straight = (t, a) => {
    const w = smoothstep(Math.cos(a), 0, 0.75);
    if (!w) return calfReach(t, a);
    const key = a.toFixed(4), t0 = 0.06 * s, t1 = lower - 0.03 * s;
    if (!lines.has(key)) {
      const r0 = calfReach(t0, a), k = (calfReach(t1, a) - r0) / (t1 - t0);
      let lift = 0;
      for (let i = 0; i <= 12; i++) { const q = lerp(t0, t1, i / 12); lift = Math.max(lift, calfReach(q, a) - r0 - k * (q - t0)); }
      lines.set(key, [r0 + lift - k * t0, k]);
    }
    const [r0, k] = lines.get(key);
    return lerp(calfReach(t, a), r0 + k * t, w);
  };
  // Cípy u kotníků přiléhají k noze, nerozšiřují se s chodidlem.
  const snug = measure(h, frameShin, [...calf, ...heel], 0.02 * s, lower + 0.045 * s, { bins: 32, taut: 1, far: 0.1 * s }), slim = lower - 0.03 * s;
  const shinReach = (t, a) => {
    const w = smoothstep(t, lower - 0.11 * s, slim) * smoothstep(Math.abs(a), 0.5, 1.1);
    return lerp(straight(t, a), Math.min(straight(t, a), snug(Math.min(t, slim), a) + 0.003 * s), w);
  };
  h.add({ frame: frameShin, reach: shinReach, list: calf,
    // Nahoře je okraj klenutý pod koleno, dole tvoří oblouk přes nárt a po stranách špice ke kotníkům. Vzadu zůstává plát otevřený.
    t0: (a) => s * (0.034 + 0.03 * smoothstep(Math.abs(a), 0.2, 1.6)), t1: (a) => lower + s * (-0.066 + (0.095 - 0.055 * inner(a)) * smoothstep(Math.abs(a), 0.05, 1.45) - 0.02 * smoothstep(Math.abs(a), 1.7, 2.1)),
    arc: [-2.3, 2.3], bend: (t, a, u) => a * lerp(0.95, 1.12, u), fine: 2, tuck: 0.06, gap: 0.0075, rows: 12, cols: 36, bone: names.calf, limit,
    relief: (t, a, u) => 0.01 * crease(a, 0, 0.6) + 0.002 * smoothstep(u, 0.88, 1), tint: lined });

  // Vodorovné řemínky vzadu drží otevřené pláty: dva stehenní a dva holenní. Konce jsou přinýtované na plátu, zvenku je přezka.
  const strap = (frame, reach, list, bone, t, edge) => {
    const a0 = edge - 0.2, half = 0.01 * s, buckle = edge + 0.35;
    // Na plátu leží řemínek nad plechem, za jeho hranou klesne na nohu.
    const over = (t, a) => 0.0035 * (1 - smoothstep(Math.min(a, TAU - a), edge, edge + 0.25));
    const common = { frame, reach, list, bone, limit };
    h.add({ ...common, t0: t - half, t1: t + half, arc: [a0, TAU - a0], gap: 0.0075, relief: over, rows: 2, cols: 28, fine: 4, leather: true,
      rivets: [[0.5, a0 + 0.09], [0.5, TAU - a0 - 0.09]] });
    h.add({ ...common, t0: t - 1.5 * half, t1: t + 1.5 * half, arc: [buckle - 0.013 * s / reach(t, buckle), buckle + 0.013 * s / reach(t, buckle)], gap: 0.0145, relief: over, rows: 2, cols: 4 });
  };
  for (const t of [0.4, 0.75]) strap(frameThigh, thighReach, thigh, names.thigh, t * upper, 1.95);
  for (const t of [0.3, 0.72]) strap(frameShin, shinReach, calf, names.calf, t * lower, 2.3 * lerp(0.95, 1.12, t));

  // Střevíc: obruče přes nárt, poslední uzavírá špičku. Podrážka zůstává na botě.
  const ahead = B.clone().sub(A).setY(0).normalize();
  const origin = vec(A.x, 0.012 * s, A.z);
  const frameFoot = cylinder(origin, ahead, UP, out);
  const p = vec();
  const low = foot.filter((i) => h.skin.getY(i) < L.ankle + 0.03 * s);
  let toe = 0;
  for (const i of low) toe = Math.max(toe, frameFoot.to(p.fromBufferAttribute(h.skin, i))[0] + 0.02 * s);
  const reach = measure(h, frameFoot, low, -0.05 * s, toe - 0.012 * s, { bins: 32, taut: 8 });
  // Pláty sahají až k zemi, první se po stranách táhne k patě. Do stran drží šířku chodidla, nikde se neroztahují.
  const aside = vec().crossVectors(UP, ahead);
  if (aside.dot(out) < 0) aside.negate();
  const slots = 32, first = -0.07 * s, pitch = (toe - first) / (slots - 1), sides = Array.from({ length: slots }, () => [0, 0]), d = vec();
  h.sample(foot, p, () => {
    if (p.y > 0.05 * s) return;
    d.subVectors(p, origin);
    const slot = sides[clamp(Math.round((d.dot(ahead) - first) / pitch), 0, slots - 1)], x = d.dot(aside);
    slot[0] = Math.min(slot[0], x); slot[1] = Math.max(slot[1], x);
  }, 0.008);
  const breadth = (t, k) => { let sum = 0; for (let j = -2; j <= 2; j++) sum += sides[clamp(Math.round((t - first) / pitch) + j, 0, slots - 1)][k]; return sum / 5; };
  const ground = (p) => {
    d.subVectors(p, origin);
    const t = d.dot(ahead), x = d.dot(aside);
    p.addScaledVector(aside, clamp(x, breadth(t, 0) - 0.014 * s, breadth(t, 1) + 0.014 * s) - x);
    p.y = Math.max(0.003 * s, p.y);
    return limit(p);
  };
  const bend = B.clone().sub(origin).dot(ahead);
  const start = 0.034 * s, count = 4, each = (bend + 0.012 * s - start) / count;
  for (let i = 0; i < count; i++) {
    h.add({ frame: frameFoot, reach, list: low, t0: (a) => start + i * each - 0.004 * s - (i ? 0 : 0.075 * s * smoothstep(Math.abs(a), 0.7, 1.5)), t1: start + (i + 1) * each + 0.006 * s, arc: [-1.8, 1.8], gap: 0.01 + 0.0011 * (count - i), rows: 2, cols: 22, bone: names.foot,
      relief: (t, a) => 0.003 * crease(a, 0, 0.4), limit: ground });
  }
  const from = bend - 0.002 * s, end = toe + 0.006 * s;
  h.add({ frame: frameFoot, list: low, t0: from, t1: end, arc: [-1.8, 1.8], gap: 0.01, rows: 8, cols: 22, bone: names.ball, limit: ground, fine: 2,
    reach: reach && ((t, a) => reach(t, a) * Math.sqrt(Math.max(0.0002, 1 - clamp((t - (toe - 0.045 * s)) / (end - toe + 0.045 * s), 0, 1) ** 2.4))),
    relief: (t, a, u) => 0.003 * crease(a, 0, 0.4) * (1 - u) - 0.0112 * smoothstep(u, 0.6, 1) });
}

// Má zbroj šorc? Samotný kyrys končí v pase.
export const hasFaulds = (mesh) => Boolean(mesh?.articulation?.parts.some((p) => p.belt));

// part: 'body' trup a podle rozsahu i paže, 'legs' nohy.
export function plateArmor(shape, g, part) {
  const h = new Harness(shape);
  const L = landmarks(shape, true);
  if (part === 'legs') for (const side of ['l', 'r']) leg(h, L, side);
  else {
    const inside = torso(h, L, g);
    if (g.extent !== 'body') for (const side of ['l', 'r']) {
      pauldron(h, side, inside);
      arm(h, L, side);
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
  /** @type {any[][]} */
  const segments = [
    [crown, measure(h, crown, head, 0, 1.7, { bins: 36, taut: 4 }), 0.02, Math.PI / 2, 30],
    [throat, measure(h, throat, [...head, ...below], -0.01 * s, length, { bins: 36, taut: 16, far: 0.15 * s }), length, 0, 24],
    [mantle, measure(h, mantle, below, 1.4, 2.8, { bins: 36, taut: 6, far: 0.24 * s }), Math.PI / 2, 2.7, 14],
  ];
  /** @type {any[]} */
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
