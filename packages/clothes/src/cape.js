import * as THREE from 'three';
import { FAR } from './trims.js';
import { Surface, thin, slot } from './drape.js';
import { bodyPart, cuttingMap, landmarks } from './shell.js';

const { smoothstep, lerp, clamp } = THREE.MathUtils;

// Plášť je látka střižená jako výseč kruhu. Drží jen v límci, který obepíná krk a spíná ho spona. Zbytek visí vlastní vahou
// přes ramena: paže ho nadzvedne a on po ní sklouzne, při běhu se opozdí za tělem.
// Tělo v pohybu zastupují kužely (Body.cores), na konci snímku látku srovná skutečný povrch kůže.
const SECTOR = 2.4;          // rad, úhel výseče
const COLUMNS = 80;
const ROW = 0.034;           // m, rozestup řad
const OPENING = 0.007;       // m, cípy límce končí tak daleko od středu spony
const THICK = 0.08;          // m, víc vrstvy pod pláštěm nezaberou, zmáčknou se
const COLLAR = 0.008;        // m, volnost límce, aby se pod něj vešel límec kabátu nebo košile
const FOLDS = 11;            // záhybů, do kterých se látka složí při oblečení
const PLANES = 48;           // směrů, ve kterých se měří obrys
const BEND = { linen: 0.0002, wool: 0.0001, leather: 0.00004 };
const CURL = 0.86;           // ob jeden sloupec látka drží blíž, než je rozložená: tím se skládá do svislých záhybů
const FRICTION = { linen: 0.35, wool: 0.5, leather: 0.5 };
const LAYER = 0.012;         // m, odstup od volné látky pod pláštěm
const GAP = 0.005;           // m, vůle nad oděvem
const STEP = 1 / 420;        // s
const ROUGH = 14;            // nejvíc kroků hrubšího výpočtu
const REACH = 0.02;          // m, nejdelší pohyb těla v jednom kroku
const PASSES = 3;
const DRAG = 2.6;            // 1/s, odpor vzduchu
const INERTIA = 0.35;        // jak velkou část pohybu postavy látka nestihne
const THROW = 0.3;           // jakou část rychlosti těla látka po dotyku převezme
const FASTEST = 8;           // m/s
const STUCK = 15;            // snímků, po kterých se plášť proražený paží srovná
const OPEN = 0.2;            // s, za jak dlouho se cíp odhrne za zvedanou paži
const BEHIND = 1.85;         // rad od směru vpřed, kam se okraj odhrnutého cípu dostane; rameno je v 1,57
const BACK = 2.9;            // rad, kde odhrnutí přechází do zadního dílu
const AHEAD = 0.18;          // s, o kolik dopředu se odhaduje poloha zápěstí
const LOWERED = 0.25;        // s, jak dlouho musí být paže dole, než se cíp vrátí
const FADE = 0.45;           // s, jak dlouho srovnání trvá

function bind(geometry, bone) {
  const n = geometry.attributes.position.count;
  const ids = new Uint16Array(n * 4);
  const weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    ids[4*i] = bone;
    weights[4*i] = 1;
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(ids, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  return geometry;
}

// Vypouklá spona s vystouplým okrajem a tmavým žlábkem.
function brooch(scale, bone) {
  const profile = [[0, 0.009], [0.015, 0.006], [0.017, 0.003], [0.020, 0.007], [0.023, 0.004], [0.022, -0.005]];
  const geometry = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 32);
  geometry.rotateX(Math.PI / 2).scale(scale, scale, scale);
  const colors = [];
  for (let i = 0; i < geometry.attributes.position.count; i++) {
    const shade = [1, 0.82, 0.28, 1, 0.84, 0.46][i % profile.length];
    colors.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return bind(geometry, bone);
}

// Celé tělo bez hlavy: povrch kůže a kužely, které ho v pohybu zastupují.
class Body extends Surface {
  near(share, i) { return share[4*i+3] < 0.6; }

  fit(shape) {
    const { rest, offset, bones, weights, ids, n } = this, { share } = cuttingMap(shape), scale = this.scale;
    const bind = this.mesh.bindMatrix, part = ids.map((i) => bodyPart(share, i));
    this.stations = []; this.cores = [];
    // Místo na těle se hýbe podle kůže kolem sebe.
    const station = (at, r, points) => {
      const sum = new Map();
      for (const k of points) for (let j = 4*k; j < 4*k+4; j++) if (weights[j]) sum.set(bones[j], (sum.get(bones[j]) ?? 0) + weights[j]);
      const best = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 5), total = best.reduce((s, [, w]) => s + w, 0);
      return this.stations.push({ rest: at.clone(), r, skin: best.map(([bone, w]) => [bone, w / total]) }) - 1;
    };
    const joint = (name) => { const b = shape.byName.get(name); return (b.next ?? b.pos).clone().applyMatrix4(bind); };
    const v = new THREE.Vector3();
    const arms = [];
    const limb = (kind, joints, stops) => {
      const P = joints.map(joint), side = Math.sign(P[0].x);
      let last = -1;
      for (const [s, t, least] of stops) {
        const axis = P[s+1].clone().sub(P[s]), at = P[s].clone().addScaledVector(axis, t);
        axis.normalize();
        const points = [], middle = new THREE.Vector3();
        for (let k = 0; k < n; k++) {
          if (part[k] !== kind || rest[3*k] * side <= 0) continue;
          v.fromArray(rest, 3*k).sub(at);
          if (Math.abs(v.dot(axis)) < 0.025 * scale && v.length() < 0.16 * scale) { points.push(k); middle.add(v); }
        }
        if (!points.length) continue;
        middle.divideScalar(points.length).addScaledVector(axis, -middle.dot(axis)).add(at);
        let r = 0;
        for (const k of points) r += (v.fromArray(rest, 3*k).sub(middle).projectOnPlane(axis).length() + offset[k]) / points.length;
        const next = station(middle, Math.max(least * scale, r), points);
        if (last >= 0) (kind === 'arm' ? arms : this.cores).push([last, next]);
        last = next;
      }
    };
    for (const s of ['_l', '_r']) {
      limb('arm', ['upperarm', 'lowerarm', 'hand', 'middle_01', 'middle_03'].map((b) => b + s), [[0, 0.12, 0.03], [0, 0.5, 0.03], [1, 0, 0.03], [1, 0.5, 0.03], [2, 0, 0.034], [3, 0, 0.05], [3, 1, 0.042]]);
      limb('leg', ['thigh', 'calf', 'foot', 'ball'].map((b) => b + s), [[0, 0.15], [0, 0.45], [0, 0.75], [1, 0], [1, 0.35], [1, 0.7], [2, 0], [2, 1]].map((stop) => [...stop, 0.035]));
    }
    // Trup po vodorovných řezech: příčný válec, tlustý jako tělo zepředu dozadu.
    const low = joint('thigh_l').y - 0.05 * scale, high = joint('neck_01').y - 0.01 * scale;
    for (let y = low; y < high; y += 0.045 * scale) {
      const points = [];
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let k = 0; k < n; k++) if (part[k] !== 'arm' && Math.abs(rest[3*k+1] - y) < 0.018 * scale) {
        const x = rest[3*k], z = rest[3*k+2], o = offset[k];
        points.push(k); x0 = Math.min(x0, x - o); x1 = Math.max(x1, x + o); z0 = Math.min(z0, z - o); z1 = Math.max(z1, z + o);
      }
      if (points.length < 6) continue;
      const r = Math.min(x1 - x0, z1 - z0) / 2, x = (x0 + x1) / 2, wide = Math.max(0.001, (x1 - x0) / 2 - r), z = (z0 + z1) / 2;
      this.cores.push([1, -1].map((s) => station(new THREE.Vector3(x + s * wide, y, z), r, points)));
    }
    // Paže se počítají poslední: látka sevřená mezi paží a trupem se zaboří spíš do trupu, než aby jí paže prošla.
    this.arms = this.cores.length;
    this.cores.push(...arms);
    this.at = new Float32Array(3 * this.stations.length);
    this.stations.forEach((c, i) => c.rest.toArray(this.at, 3*i));
  }

  // Zbroj a opasek vystupují nad kůži: odstup u jejich bodů naroste až k nim.
  cover(mesh) {
    const { p, normal, offset, around, scale } = this, { position } = mesh.geometry.attributes, v = new THREE.Vector3();
    const top = offset.slice();
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
      const k = this.nearest(v.x, v.y, v.z);
      if (k < 0) continue;
      const level = (v.x-p[3*k])*normal[3*k] + (v.y-p[3*k+1])*normal[3*k+1] + (v.z-p[3*k+2])*normal[3*k+2] + GAP * scale;
      top[k] = Math.max(top[k], level);
    }
    for (let k = 0; k < offset.length; k++) {
      let most = top[k];
      for (let c = k * around.length / offset.length, e = c + around.length / offset.length; c < e; c++) if (around[c] >= 0) most = Math.max(most, top[around[c]]);
      offset[k] = most;
    }
  }

  // Místa kuželů v póze.
  place(out) {
    const m = this.mesh.skeleton.boneMatrices;
    this.stations.forEach(({ rest: { x, y, z }, skin }, i) => {
      let a = 0, b = 0, c = 0;
      for (const [bone, w] of skin) {
        const o = 16 * bone;
        a += w * (m[o]*x + m[o+4]*y + m[o+8]*z + m[o+12]); b += w * (m[o+1]*x + m[o+5]*y + m[o+9]*z + m[o+13]); c += w * (m[o+2]*x + m[o+6]*y + m[o+10]*z + m[o+14]);
      }
      out[3*i] = a; out[3*i+1] = b; out[3*i+2] = c;
    });
    return out;
  }
}

// Povrch volné látky pod pláštěm jako body s normálami. Hledá se v něm stejně jako v kůži.
const WIDE = 2;              // řad a sloupců, ze kterých se bere sklon; jednotlivé záhyby by plášť přehazovaly
class Under {
  // Tabulka pro hledání, plní ji Surface.hash.
  /** @type {any} */ head;
  /** @type {any} */ next;
  /** @type {number} */ cell;

  constructor(panel, scale) {
    this.panel = panel; this.n = panel.points.length; this.scale = scale;
    this.p = new Float32Array(3 * this.n); this.normal = new Float32Array(3 * this.n); this.offset = new Float32Array(this.n).fill(LAYER * scale);
    this.table(scale);
  }
  table(scale) { Surface.prototype.table.call(this, scale); }
  hash() { Surface.prototype.hash.call(this); }
  nearest(x, y, z) { return Surface.prototype.nearest.call(this, x, y, z); }
  // Hladká plocha kolem místa: vážený průměr rovin okolních bodů. Jediný nejbližší bod mezi záhyby přeskakuje a plášť by se na nich chvěl.
  smooth(x, y, z, out) {
    const { head, next, p, normal, offset, cell } = this, reach = 2.25 * cell * cell;
    const i = Math.floor(x/cell), j = Math.floor(y/cell), k = Math.floor(z/cell);
    let sum = 0, nx = 0, ny = 0, nz = 0, level = 0;
    for (let a = i-1; a <= i+1; a++) for (let b = j-1; b <= j+1; b++) for (let c = k-1; c <= k+1; c++) {
      for (let q = head[slot(a, b, c)]; q >= 0; q = next[q]) {
        const u = x-p[3*q], v = y-p[3*q+1], w = z-p[3*q+2], e = u*u + v*v + w*w;
        if (e >= reach) continue;
        const s = (1 - e / reach) ** 3, X = normal[3*q], Y = normal[3*q+1], Z = normal[3*q+2];
        sum += s; nx += s*X; ny += s*Y; nz += s*Z; level += s * (u*X + v*Y + w*Z - offset[q]);
      }
    }
    const l = Math.sqrt(nx*nx + ny*ny + nz*nz);
    // Na kraji látky a mezi dvěma protilehlými stěnami není kam vytlačit.
    if (l < 0.5 * sum || !sum) return false;
    out[0] = nx/l; out[1] = ny/l; out[2] = nz/l; out[3] = level / sum;
    return true;
  }
  pose() {
    const { panel: { M, N, open, points, p: from }, p, normal } = this;
    if (from) p.set(from); else points.forEach((a, i) => a.p.toArray(p, 3*i));
    for (let k = 0; k < N; k++) for (let j = 0; j < M; j++) {
      const row = k * M, l = 3 * (row + (open ? Math.max(0, j - WIDE) : (j + M - WIDE) % M)), r = 3 * (row + (open ? Math.min(M - 1, j + WIDE) : (j + WIDE) % M));
      const t = 3 * (Math.max(0, k - WIDE) * M + j), b = 3 * (Math.min(N - 1, k + WIDE) * M + j), i = 3 * (row + j);
      const ux = p[r]-p[l], uy = p[r+1]-p[l+1], uz = p[r+2]-p[l+2], wx = p[b]-p[t], wy = p[b+1]-p[t+1], wz = p[b+2]-p[t+2];
      const nx = wy*uz - wz*uy, ny = wz*ux - wx*uz, nz = wx*uy - wy*ux, d = Math.sqrt(nx*nx + ny*ny + nz*nz) || 1;
      normal[i] = nx/d; normal[i+1] = ny/d; normal[i+2] = nz/d;
    }
    this.hash();
  }
}

export class Cape {
  /** @type {Float32Array} */ free;

  constructor(shape, { top, bottom, clasp }, under, material, supports) {
    const scale = this.scale = shape.metrics.size, L = landmarks(shape, true);
    this.rig = shape.rig;
    this.skin = shape.skin.mesh;
    this.friction = FRICTION[material];
    this.bone = this.skin.skeleton.bones.findIndex((b) => b.name === 'spine_03');
    this.hipRadius = 0;
    this.flowing = true; // nic pod sebou nedrží
    this.layers = new Map();
    this.stuck = 0; this.fade = 0;
    this.open = [0, 0]; this.openFrom = [0, 0]; this.lowered = [0, 0]; this.wrist = [null, null]; // odhrnutí cípu nad levou a pravou paží (0–1)
    this.body = new Body(shape, under.map((u) => Math.min(u, THICK)));
    for (const mesh of supports) if (!mesh.cloth && !mesh.envelope) this.body.cover(mesh);
    this.body.fit(shape);
    // Kam se zapíná: úhel spony od středu vpředu.
    this.fastening = L.side * (clasp === 'left' ? 0.83 : clasp === 'right' ? -0.83 : 0);
    this.center = new THREE.Vector3(0, top + 0.022 * scale, L.neckZ);
    this.cut(this.center.y - bottom, material);
    this.build();
    this.settle(supports.filter((m) => m.cloth?.points).map((m) => m.cloth));
  }

  // Obrys oblečeného těla ve vodorovných řezech po 1 cm od límce dolů a z něj plocha, po které látka splývá.
  outline(depth) {
    const { scale, center, body } = this, { rest, restNormal, offset, n } = body, step = 0.01 * scale, count = Math.ceil(depth / step) + 1;
    const rows = Array.from({ length: count }, () => new Float32Array(PLANES).fill(0.05 * scale));
    const dirs = Array.from({ length: PLANES }, (_, j) => [Math.sin(2 * Math.PI * j / PLANES), Math.cos(2 * Math.PI * j / PLANES)]);
    const add = (row, x, z) => dirs.forEach(([a, b], j) => { row[j] = Math.max(row[j], x*a + z*b); });
    // Límec vzadu leží výš než vpředu.
    const level = (z) => 0.35 * (center.z - z), collar = new Float32Array(PLANES).fill(0.055 * scale);
    for (let k = 0; k < n; k++) {
      const o = offset[k] + 0.004 * scale, x = rest[3*k] + restNormal[3*k]*o, y = rest[3*k+1] + restNormal[3*k+1]*o - center.y, z = rest[3*k+2] + restNormal[3*k+2]*o - center.z;
      if (Math.abs(y - level(z + center.z)) < 0.012 * scale && Math.hypot(x, z) < 0.16 * scale) add(collar, x + restNormal[3*k] * COLLAR * scale, z + restNormal[3*k+2] * COLLAR * scale);
      const r = Math.round(-y / step);
      for (let q = Math.max(0, r - 1); q <= Math.min(count - 1, r + 1); q++) add(rows[q], x, z);
    }
    // Přes rameno se látka napne, pod nejširším místem visí svisle.
    for (let k = count - 2; k >= 0; k--) for (let j = 0; j < PLANES; j++) rows[k][j] = Math.max(rows[k][j], rows[k+1][j] - 2.4 * step);
    for (let k = 1; k < count; k++) for (let j = 0; j < PLANES; j++) rows[k][j] = Math.max(rows[k][j], rows[k-1][j]);
    const at = (row, angle) => {
      const x = Math.sin(angle), z = Math.cos(angle);
      let r = Infinity;
      dirs.forEach(([a, b], j) => { const c = x*a + z*b; if (c > 0.2) r = Math.min(r, row[j] / c); });
      return r;
    };
    const ring = (angle) => at(collar, angle);
    return { ring, level, radius: (angle, drop) => at(rows[clamp(Math.round(drop / step), 0, count - 1)], angle) };
  }

  // Střih: cesta látky od límce k lemu v každém sloupci určí jeho délku, šířku dává výseč kruhu.
  cut(depth, material) {
    const { center, fastening, scale } = this, M = this.M = COLUMNS + 1, N = this.N = Math.max(8, Math.round((depth + 0.12 * scale) / (ROW * scale)) + 1);
    const { ring, level, radius } = this.outline(depth);
    const x = this.x = new Float32Array(3 * M * N), flat = new Float32Array(2 * M * N), step = 0.005 * scale;
    const tip = OPENING * scale / ring(fastening);
    const angle = (u, drop) => {
      const down = clamp(drop / depth, 0, 1), seam = fastening * (1 - 0.65 * down), open = lerp(tip, 0.4, smoothstep(down, 0.05, 1));
      return lerp(seam + open, seam + 2 * Math.PI - open, u);
    };
    const paths = Array.from({ length: M }, (_, j) => {
      const u = j / COLUMNS, a = angle(u, 0), r = ring(a), z = Math.cos(a) * r, y = level(z + center.z), path = [[0, r, y]];
      for (let length = 0, drop = Math.max(0, -y), last = [r, y]; drop < depth;) {
        drop += step;
        const now = [Math.max(radius(angle(u, drop), drop), last[0]), -drop];
        length += Math.hypot(now[0] - last[0], now[1] - last[1]); path.push([length, ...now]); last = now;
      }
      return path;
    });
    const spot = (j, k) => {
      const path = paths[j], length = path.at(-1)[0] * k / (N - 1);
      let q = 1;
      while (q < path.length - 1 && path[q][0] < length) q++;
      const [l0, r0, y0] = path[q-1], [l1, r1, y1] = path[q], t = clamp((length - l0) / (l1 - l0 || 1), 0, 1);
      return [lerp(r0, r1, t), lerp(y0, y1, t), length];
    };
    const put = (j, k, more = 0) => {
      const u = j / COLUMNS, [r, y, length] = spot(j, k), a = angle(u, -y), wave = 0.5 - 0.5 * Math.cos(2 * Math.PI * FOLDS * u + 0.8 * Math.sin(5 * u + 1));
      const R = r + more * wave * (0.8 + 0.2 * Math.sin(9 * u)), i = 3 * (k * M + j);
      x[i] = center.x + Math.sin(a) * R; x[i+1] = center.y + y; x[i+2] = center.z + Math.cos(a) * R;
      return length;
    };
    const arc = (k) => { let sum = 0; for (let j = 1; j < M; j++) { const i = 3 * (k*M+j); sum += Math.hypot(x[i]-x[i-3], x[i+1]-x[i-2], x[i+2]-x[i-1]); } return sum; };
    for (let j = 0; j < M; j++) put(j, 0);
    const around = arc(0);
    for (let k = 0; k < N; k++) {
      let wide = 0;
      for (let j = 0; j < M; j++) {
        const u = j / COLUMNS, d = around / SECTOR + put(j, k), a = (u - 0.5) * SECTOR, i = 2 * (k * M + j);
        flat[i] = Math.sin(a) * d; flat[i+1] = Math.cos(a) * d;
        if (j) wide += Math.hypot(flat[i] - flat[i-2], flat[i+1] - flat[i-1]);
      }
      // Přebytečná šířka se složí do záhybů.
      if (!k || arc(k) >= wide) continue;
      let lo = 0, hi = 0.25 * scale;
      for (let q = 0; q < 12; q++) { const mid = (lo + hi) / 2; for (let j = 0; j < M; j++) put(j, k, mid); if (arc(k) < wide) lo = mid; else hi = mid; }
    }
    // Vazby mezi body mají délku ze střihu.
    const a = [], b = [], length = [], give = [], far = (i, j) => Math.hypot(flat[2*i] - flat[2*j], flat[2*i+1] - flat[2*j+1]);
    const link = (i, j, soft = 0, part = 1) => { a.push(i); b.push(j); length.push(far(i, j) * part); give.push(soft); };
    const bend = BEND[material];
    for (let k = 1; k < N; k++) for (let j = 0; j < M; j++) {
      const i = k * M + j;
      link(i - M, i);
      if (j < M - 1) { link(i, i + 1); link(i - M, i + 1, 0.00003); link(i - M + 1, i, 0.00003); }
      if (j < M - 2) link(i, i + 2, bend, lerp(1, CURL, smoothstep(k / N, 0.15, 0.5)));
      if (k > 1) link(i - 2 * M, i, bend);
    }
    this.links = { a: Uint32Array.from(a), b: Uint32Array.from(b), length: Float32Array.from(length), give: Float32Array.from(give) };
    this.tether = Float32Array.from({ length: M * N }, (_, i) => far(i, i % M));
    this.flat = flat; this.around = around;
  }

  build() {
    const { M, N, scale, tether, center, fastening, x, bone } = this, n = M * N, geometry = this.geometry = new THREE.BufferGeometry();
    for (const [name, size] of Object.entries({ position: 3, uv: 2, joint: 4, jointAxis: 3, flesh: 3 })) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * size), size));
    const indices = [], { uv } = geometry.attributes;
    for (let k = 0; k < N; k++) for (let j = 0; j < M; j++) {
      const i = k * M + j, arc = (this.around / SECTOR + tether[i]) * SECTOR, u = j / COLUMNS;
      uv.setXY(i, u * arc, Math.min(u * arc, (1 - u) * arc, tether[(N - 1) * M + j] - tether[i], tether[i]));
      if (k < N - 1 && j < M - 1) indices.push(i, i + M, i + 1, i + 1, i + M, i + M + 1);
    }
    geometry.setIndex(indices);
    // Lem vede po přednicích a dole. Dolní okraj není uzavřený: kruh má na otvor malou mezeru.
    const edge = new Float32Array(4 * n), ring = new Float32Array(4 * n), loop = new Float32Array(2 * n), around = (this.around / SECTOR + tether[(N - 1) * M + (M >> 1)]) * SECTOR;
    for (let i = 0; i < n; i++) {
      const j = i % M, u = j / COLUMNS, angle = (u - 0.5) * 2 * Math.PI * 0.98;
      edge.set([tether[(N - 1) * M + j] - tether[i], Math.min(u, 1 - u) * (this.around / SECTOR + tether[i]) * SECTOR, tether[i], FAR], 4 * i);
      ring.set([Math.cos(angle), Math.sin(angle), 1, 0], 4 * i);
      loop.set([around / 0.98, 1], 2 * i);
    }
    geometry.setAttribute('trimEdge', new THREE.BufferAttribute(edge, 4));
    geometry.setAttribute('trimRing', new THREE.BufferAttribute(ring, 4));
    geometry.setAttribute('trimLoop', new THREE.BufferAttribute(loop, 2));
    bind(geometry, bone);
    // Spona sedí na límci a s látkou pod sebou se nehýbe.
    const pin = new THREE.Vector3().fromArray(x, 0).add(new THREE.Vector3().fromArray(x, 3 * (M - 1))).divideScalar(2);
    const out = new THREE.Vector3(Math.sin(fastening), 0, Math.cos(fastening));
    pin.addScaledVector(out, 0.004 * scale);
    this.clasp = brooch(scale, bone);
    this.clasp.applyMatrix4(new THREE.Matrix4().makeRotationX(-0.25).premultiply(new THREE.Matrix4().makeRotationY(fastening)).setPosition(pin).premultiply(this.skin.bindMatrix.clone().invert()));
    this.toRest = this.skin.bindMatrix.clone().invert();
    this.pins = x.slice(0, 3 * M);
    this.v = new Float32Array(3 * n); this.old = new Float32Array(3 * n);
    this.pinsFrom = this.pins.slice(); this.pinsTo = this.pins.slice();
    this.from = this.body.at.slice(); this.to = this.body.at.slice(); this.move = new Float32Array(this.from.length);
    this.pin = pin;
    // Směr, kterým se plášť rozevírá, a osa mezi cípy.
    this.aim = { x: out.x, z: out.z, px: pin.x, pz: pin.z };
  }

  // Ušitý plášť spadne na stojící postavu. Výsledek je klidový tvar.
  settle(panels) {
    for (let k = 0; k < 24; k++) { this.run(1 / 12, 14, k < 16 ? 9 : 14); this.clear(this.under(panels)); }
    this.v.fill(0);
    this.rest = this.x.slice();
    this.restBody = this.body.at.slice();
    // Cíp nad každou paží: sloupce od předního okraje k zádům, jejich úhel v klidu a úhel po odhrnutí. Úhel roste od směru vpřed přes rameno dozadu.
    const { M, N, center, scale, tether, body: { cores, arms, stations } } = this, half = (cores.length - arms) / 2;
    this.flaps = [0, 1].map((side) => {
      const sign = Math.sign(stations[cores[arms + side * half][0]].rest.x), node = [], from = [], to = [], lift = [];
      const angle = (i) => { const a = Math.atan2((this.rest[3*i] - center.x) * sign, this.rest[3*i+2] - center.z); return a < -2.1 ? a + 2 * Math.PI : a; };
      const column = (q) => (sign > 0 ? q : M - 1 - q);
      let count = 0;
      while (count < M - 1 && angle(column(count)) < Math.PI - 0.05) count++;
      for (let k = 1; k < N; k++) for (let q = 0; q < count; q++) {
        const i = k * M + column(q), a = angle(i), goal = lerp(BEHIND, BACK, q / count), free = smoothstep(tether[i], 0.04 * scale, 0.16 * scale);
        if (goal <= a || !free) continue;
        node.push(3 * i); from.push(a); to.push(lerp(a, goal, free));
        lift.push(smoothstep(tether[i], 0.1 * scale, 0.22 * scale)); // u spony není vůle na oblouk přes rameno
      }
      return { sign, node: Uint32Array.from(node), from: Float32Array.from(from), to: Float32Array.from(to), lift: Float32Array.from(lift) };
    });
    this.write(this.toRest);
    this.geometry.setAttribute('restPosition', this.geometry.attributes.position.clone());
    this.origin = null;
  }

  // Volná látka pod pláštěm v současné póze.
  under(panels) {
    return panels.map((panel) => {
      if (!this.layers.has(panel)) this.layers.set(panel, new Under(panel, this.scale));
      const layer = this.layers.get(panel);
      layer.pose();
      return layer;
    });
  }

  thin(cut, target) { return thin(COLUMNS, this.N, cut, target); }

  // rough: daleká postava, stačí hrubší výpočet.
  step(dt, panels = [], rough = false) {
    const { skin, body, bone, M, N, x, v, scale, pins, pinsFrom, pinsTo, from, to } = this;
    const time = clamp(dt || 1 / 60, 1 / 240, 1 / 20), m = new THREE.Matrix4().fromArray(skin.skeleton.boneMatrices, 16 * bone), p = new THREE.Vector3();
    body.pose();
    body.place(to);
    const at = this.center.clone().applyMatrix4(m), forward = p.set(0, 0, 1).transformDirection(m), yaw = Math.atan2(forward.x, forward.z);
    for (let j = 0; j < M; j++) p.fromArray(pins, 3*j).applyMatrix4(m).toArray(pinsTo, 3*j);
    const { fastening } = this, pin = this.pin.clone().applyMatrix4(m);
    this.aim = { x: Math.sin(yaw + fastening), z: Math.cos(yaw + fastening), px: pin.x, pz: pin.z, cx: at.x, cz: at.z, sin: Math.sin(yaw), cos: Math.cos(yaw) };
    const jump = this.origin ? at.distanceTo(this.origin) : Infinity;
    // Látka začne na stojící postavě, tělo se do pózy teprve přesune.
    const dress = (steps) => {
      const cos = Math.cos(yaw), sin = Math.sin(yaw), { center } = this;
      const lay = (a, out) => { for (let i = 0; i < a.length; i += 3) { const u = a[i]-center.x, w = a[i+2]-center.z; out[i] = at.x + u*cos + w*sin; out[i+1] = at.y + a[i+1]-center.y; out[i+2] = at.z - u*sin + w*cos; } };
      lay(this.rest, x); lay(this.restBody, from); lay(pins, pinsFrom); v.fill(0);
      this.openFrom = this.open.slice();
      this.run(steps / 170, steps, DRAG * 2, null, 0.5);
    };
    const inverse = m.clone().multiply(skin.bindMatrix).invert();
    if (jump > Math.max(0.4, 8 * dt || 0) * scale) { // dál je to přemístění, ne chůze
      this.fade = this.stuck = 0; this.wrist = [null, null];
      this.raise(Math.max(time, dt || 0), yaw);
      this.open = this.open.map(Math.round);
      dress(100);
    } else {
      let far = 0;
      for (let i = 0; i < to.length; i++) far = Math.max(far, Math.abs(to[i] - from[i]));
      let turn = yaw - this.yaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      // Po delší pauze se počítá jen její konec, předtím se látka vezla s postavou.
      const ride = 1 - INERTIA * time / Math.max(time, dt || 0);
      const carry = { x: (at.x - this.origin.x) * ride, y: (at.y - this.origin.y) * ride, z: (at.z - this.origin.z) * ride, turn: turn * ride, at: this.origin };
      this.openFrom = this.open.slice();
      this.raise(Math.max(time, dt || 0), yaw);
      this.run(time, clamp(Math.ceil(Math.max(time / STEP, far / (REACH * scale))), 1, rough ? ROUGH : 40), DRAG, carry);
    }
    from.set(to); pinsFrom.set(pinsTo);
    this.origin = at; this.yaw = yaw;
    const layers = this.under(panels);
    this.fade = Math.max(0, this.fade - time / FADE);
    const closing = this.lowered.some((t, side) => this.open[side] && t > LOWERED);
    if (closing || this.tangled()) {
      // Zamotaný nebo po spuštění paže odhrnutý plášť se oblékne znovu a kreslený tvar do něj plynule přejde ze starého (ghost, v soustavě hrudníku).
      this.open = this.open.map((o, side) => (this.lowered[side] > LOWERED ? 0 : o));
      this.ghost = this.geometry.attributes.position.array.slice();
      dress(70);
      from.set(to); pinsFrom.set(pinsTo);
      this.fade = 1; this.stuck = 0;
    }
    this.clear(layers);
    this.write(inverse);
  }

  // moving: v jaké části času se tělo přesune do nové pózy, zbytek zůstane na usazení.
  run(time, steps, drag, carry = null, moving = 1) {
    const { x, v, old, M, N, links: { a, b, length, give }, tether, pinsFrom, pinsTo, from, to, move, body, scale } = this;
    const h = time / steps, slow = Math.exp(-drag * h), fall = 9.81 * h, soft = 1 / (h * h), n = M * N, most = FASTEST * scale;
    // Látka se veze s postavou (carry), tření proto počítá jen s pohybem těla navíc.
    const { at } = body, near = this.reachable(), ride = carry ? [carry.x / steps, carry.y / steps, carry.z / steps] : [0, 0, 0];
    for (let k = 1; k <= steps; k++) {
      const t = Math.min(1, k / steps / moving);
      for (let i = 0; i < at.length; i++) { const now = from[i] + (to[i] - from[i]) * t; move[i] = now - (k === 1 ? from[i] : at[i]) - ride[i % 3]; at[i] = now; }
      if (carry) {
        const { x: cx, y: cy, z: cz, turn, at: o } = carry, cos = Math.cos(turn / steps), sin = Math.sin(turn / steps), ox = o.x + cx * (k-1) / steps, oz = o.z + cz * (k-1) / steps;
        for (let i = 3 * M; i < x.length; i += 3) {
          const u = x[i] - ox, w = x[i+2] - oz, vx = v[i], vz = v[i+2];
          x[i] = ox + u*cos + w*sin + cx / steps; x[i+1] += cy / steps; x[i+2] = oz - u*sin + w*cos + cz / steps;
          v[i] = vx*cos + vz*sin; v[i+2] = vz*cos - vx*sin;
        }
      }
      for (let i = 0; i < 3 * M; i++) x[i] = pinsFrom[i] + (pinsTo[i] - pinsFrom[i]) * t;
      old.set(x);
      for (let i = 3 * M; i < x.length; i += 3) {
        v[i+1] -= fall;
        x[i] += h * (v[i] *= slow); x[i+1] += h * (v[i+1] *= slow); x[i+2] += h * (v[i+2] *= slow);
      }
      for (let pass = 0; pass < PASSES; pass++) {
        for (let q = 0; q < a.length; q++) {
          const i = 3*a[q], j = 3*b[q], wi = a[q] < M ? 0 : 1;
          const u = x[i]-x[j], y = x[i+1]-x[j+1], w = x[i+2]-x[j+2], d = Math.sqrt(u*u + y*y + w*w);
          if (d < 1e-7) continue;
          const s = (length[q] - d) / d / (wi + 1 + give[q] * soft);
          if (wi) { x[i] += u*s; x[i+1] += y*s; x[i+2] += w*s; }
          x[j] -= u*s; x[j+1] -= y*s; x[j+2] -= w*s;
        }
        // Od límce látka nedosáhne dál než v rozloženém střihu.
        for (let i = M; i < n; i++) {
          const q = 3*i, c = 3*(i % M), u = x[q]-x[c], y = x[q+1]-x[c+1], w = x[q+2]-x[c+2], d = Math.sqrt(u*u + y*y + w*w), max = tether[i] * 1.01;
          if (d > max) { const s = max / d; x[q] = x[c] + u*s; x[q+1] = x[c+1] + y*s; x[q+2] = x[c+2] + w*s; }
        }
        this.part();
        this.sweep(t);
        this.collide(near, pass === PASSES - 1);
      }
      for (let i = 3 * M; i < x.length; i += 3) {
        v[i] = (x[i] - old[i]) / h; v[i+1] = (x[i+1] - old[i+1]) / h; v[i+2] = (x[i+2] - old[i+2]) / h;
        const fast = Math.sqrt(v[i]*v[i] + v[i+1]*v[i+1] + v[i+2]*v[i+2]);
        if (fast > most) { const s = most / fast; v[i] *= s; v[i+1] *= s; v[i+2] *= s; }
      }
    }
  }

  // Zvedá se paže? Do strany nebo nad rameno ano, švih při chůzi a běhu ne. Poloha se bere s malým předstihem, aby se cíp stihl odhrnout.
  raise(time, yaw) {
    const { to, body: { cores, arms }, scale } = this, half = (cores.length - arms) / 2, sin = Math.sin(yaw), cos = Math.cos(yaw);
    for (const side of [0, 1]) {
      const o = 3 * cores[arms + side * half][0], h = 3 * cores[arms + side * half + 3][1], { sign } = this.flaps[side];
      const dx = to[h]-to[o], dz = to[h+2]-to[o+2], now = [(dx*cos - dz*sin) * sign / scale, (to[h+1]-to[o+1]) / scale, (dx*sin + dz*cos) / scale], last = this.wrist[side] ?? now;
      const soon = (c, t) => now[c] + clamp((now[c] - last[c]) / time, -3, 3) * t, out = soon(0, AHEAD), up = soon(1, AHEAD / 3), ahead = now[2];
      this.wrist[side] = now;
      // Plán otevře cíp dřív, než se zápěstí rozběhne. Při návratu a ruční póze rozhoduje skutečná poloha.
      const raised = this.rig.raisingArms?.[side] || out > 0.24 || up > -0.1 || (ahead > 0.36 && up > -0.24);
      if (raised) this.lowered[side] = 0; else if (now[0] < 0.2 && now[1] < -0.25) this.lowered[side] += time;
      if (raised && !this.open[side]) {
        // Odhrnuje se z místa, kde látka právě je.
        const { node, from, to: goal } = this.flaps[side];
        for (let q = 0; q < node.length; q++) from[q] = Math.min(goal[q], this.angle(node[q], sign));
      }
      if (raised || (this.open[side] && this.open[side] < 1)) this.open[side] = Math.min(1, this.open[side] + time / OPEN);
    }
  }

  // Úhel bodu látky kolem krku od směru vpřed přes rameno na straně sign dozadu.
  angle(i, sign, x = this.x) {
    const { cx, cz, sin, cos } = this.aim, u = x[i]-cx, w = x[i+2]-cz, a = Math.atan2((u*cos - w*sin) * sign, u*sin + w*cos);
    return a < -2.1 ? a + 2 * Math.PI : a;
  }

  // Cíp nad zvednutou paží se drží za ní, jako když se odhrne závěs.
  sweep(t) {
    const { x, old, aim, scale, body: { cores, arms, at, stations } } = this;
    for (const side of [0, 1]) {
      const open = smoothstep(lerp(this.openFrom[side], this.open[side], t), 0, 1);
      if (!open) continue;
      const { sign, node, from, to, lift } = this.flaps[side], { cx, cz } = aim;
      const half = (cores.length - arms) / 2, first = arms + side * half, shoulder = cores[first][0], o = 3 * shoulder;
      const reach = Math.hypot(at[o] - cx, at[o+2] - cz) + stations[shoulder].r + 0.02 * scale;
      const shoulderAngle = this.angle(o, sign, at);
      // Při nápřahu jde ruka až za rameno. Necháme jí místo po celé délce paže.
      let behind = BEHIND;
      for (let c = first; c < first + half; c++) behind = Math.max(behind, this.angle(3 * cores[c][1], sign, at) + 0.32);
      const extra = (Math.min(behind, BACK - 0.1) - BEHIND) / (BACK - BEHIND);
      for (let q = 0; q < node.length; q++) {
        const i = node[q], u = x[i]-cx, w = x[i+2]-cz, a = this.angle(i, sign);
        const limit = lerp(from[q], lerp(to[q], BACK, extra * lift[q]), open);
        if (a >= limit) continue;
        // Cíp obchází rameno zvenku. Pouhé otočení kolem krku by ho protáhlo podpažím.
        const d = (limit - a) * sign, S = Math.sin(d), C = Math.cos(d);
        const arc = 1 - smoothstep(Math.abs(limit - shoulderAngle), 0.18, 0.85);
        const radius = Math.max(0.001, Math.hypot(u, w));
        const grow = Math.max(1, reach * arc * lift[q] / radius);
        const nx = (u*C + w*S)*grow - u, nz = (w*C - u*S)*grow - w;
        x[i] += nx; x[i+2] += nz; old[i] += nx; old[i+2] += nz;
      }
    }
  }

  // Cípy se před tělem nepřekříží: každý zůstane na své straně od spony.
  part() {
    const { x, M, N, aim, scale } = this, wide = Math.round(M * 0.16), least = 0.006 * scale;
    for (let k = 1; k < N; k++) for (let e = 0; e < 2 * wide; e++) {
      const right = e >= wide, i = 3 * (k * M + (right ? M - 1 - (e - wide) : e)), u = x[i] - aim.px, w = x[i+2] - aim.pz;
      if (u*aim.x + w*aim.z < -0.12 * scale) continue;
      const side = (u*aim.z - w*aim.x) * (right ? -1 : 1);
      if (side < least) { const d = (least - side) * (right ? -1 : 1); x[i] += aim.z * d; x[i+2] -= aim.x * d; }
    }
  }

  // Které body se během snímku mohou dotknout kterého kužele.
  reachable() {
    const { x, M, N, from, to, body: { cores, stations }, scale } = this, out = [];
    const box = new Float64Array(6);
    for (const [a, b] of cores) {
      const R = Math.max(stations[a].r, stations[b].r) + 0.12 * scale, list = [];
      for (let c = 0; c < 3; c++) { const s = [from[3*a+c], from[3*b+c], to[3*a+c], to[3*b+c]]; box[c] = Math.min(...s) - R; box[c+3] = Math.max(...s) + R; }
      for (let i = 3 * M; i < 3 * M * N; i += 3) if (x[i] > box[0] && x[i] < box[3] && x[i+1] > box[1] && x[i+1] < box[4] && x[i+2] > box[2] && x[i+2] < box[5]) list.push(i);
      out.push(Uint32Array.from(list));
    }
    return out;
  }

  collide(near, rub) {
    const { x, old, body: { cores, stations, at }, move, friction, M, scale } = this, floor = 0.008 * scale;
    for (let c = 0; c < cores.length; c++) {
      const [s0, s1] = cores[c], A = 3*s0, B = 3*s1, r0 = stations[s0].r, r1 = stations[s1].r, R1 = Math.max(r0, r1);
      const ox = at[A], oy = at[A+1], oz = at[A+2], ax = at[B]-ox, ay = at[B+1]-oy, az = at[B+2]-oz, aa = 1 / (ax*ax + ay*ay + az*az || 1), list = near[c];
      for (let q = 0; q < list.length; q++) {
        const i = list[q], dx = x[i]-ox, dy = x[i+1]-oy, dz = x[i+2]-oz;
        let t = (dx*ax + dy*ay + dz*az) * aa;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const u = dx-ax*t, y = dy-ay*t, w = dz-az*t, e = u*u + y*y + w*w;
        if (e >= R1*R1 || e < 1e-10) continue;
        const R = r0 + (r1 - r0) * t, d = Math.sqrt(e);
        if (d >= R) continue;
        const nx = u/d, ny = y/d, nz = w/d, push = R - d;
        x[i] += nx*push; x[i+1] += ny*push; x[i+2] += nz*push;
        // Vytlačení samo látku nevymrští a po těle ji brzdí tření.
        const keep = push * (1 - THROW);
        old[i] += nx*keep; old[i+1] += ny*keep; old[i+2] += nz*keep;
        if (!rub) continue;
        const mx = move[A] + (move[B]-move[A])*t, my = move[A+1] + (move[B+1]-move[A+1])*t, mz = move[A+2] + (move[B+2]-move[A+2])*t;
        const vx = x[i]-old[i]-mx, vy = x[i+1]-old[i+1]-my, vz = x[i+2]-old[i+2]-mz, out = vx*nx + vy*ny + vz*nz;
        const fx = (vx-out*nx)*friction, fy = (vy-out*ny)*friction, fz = (vz-out*nz)*friction;
        x[i] -= fx; x[i+1] -= fy; x[i+2] -= fz;
      }
    }
    for (let i = 3 * M + 1; i < x.length; i += 3) if (x[i] < floor) x[i] = floor;
  }

  // Kreslené body a prostředky kreslených hran leží nad kůží, oděvem i volnou látkou pod pláštěm (layers).
  clear(layers) {
    const { x, v, M, body, scale } = this, { points, edges } = this.drawn(), side = (0.03 * scale) ** 2, d = [0, 0, 0], plane = [0, 0, 0, 0];
    const free = this.free ??= new Float32Array(x.length / 3);
    let room = 0;
    const out = (a, b, c, near) => {
      let hit = false;
      room = 0.045 * scale; d[0] = d[1] = d[2] = 0;
      for (const layer of layers) {
        if (!layer.smooth(a + d[0], b + d[1], c + d[2], plane)) continue;
        const deep = -plane[3] - (1 - near) * LAYER * scale;
        room = Math.min(room, Math.max(0, -deep));
        if (deep <= 0) continue;
        d[0] += plane[0]*deep; d[1] += plane[1]*deep; d[2] += plane[2]*deep; hit = true;
      }
      {
        const layer = body;
        const { p: s, normal, offset } = layer, A = a + d[0], B = b + d[1], C = c + d[2], k = layer.nearest(A, B, C);
        if (k < 0) return hit;
        const nx = normal[3*k], ny = normal[3*k+1], nz = normal[3*k+2], u = A-s[3*k], y = B-s[3*k+1], w = C-s[3*k+2], level = u*nx + y*ny + w*nz, deep = offset[k] * near - level;
        room = Math.min(room, Math.max(0, -deep));
        if (deep <= 0 || u*u + y*y + w*w - level*level > side) return hit;
        d[0] += nx*deep; d[1] += ny*deep; d[2] += nz*deep; hit = true;
      }
      return hit;
    };
    const shift = (i) => {
      if (i < M) return;
      const l = d[0]*d[0] + d[1]*d[1] + d[2]*d[2], into = Math.min(0, (v[3*i]*d[0] + v[3*i+1]*d[1] + v[3*i+2]*d[2]) / (l || 1));
      for (let c = 0; c < 3; c++) { x[3*i+c] += d[c]; v[3*i+c] = (v[3*i+c] - into * d[c]) * (1 - this.friction); }
    };
    for (let pass = 0; pass < 2; pass++) {
      for (const i of points) if (!pass || free[i] < 0.03 * scale) { if (out(x[3*i], x[3*i+1], x[3*i+2], 1)) shift(i); free[i] = room; }
      for (let e = 0; e < edges.length; e += 2) {
        const i = edges[e], j = edges[e+1], a = 3*i, b = 3*j, gap = free[i] + free[j];
        if (gap * gap > (x[a]-x[b])**2 + (x[a+1]-x[b+1])**2 + (x[a+2]-x[b+2])**2) continue;
        if (out((x[a]+x[b])/2, (x[a+1]+x[b+1])/2, (x[a+2]+x[b+2])/2, 0.85)) { shift(i); shift(j); free[i] = free[j] = 0; }
      }
    }
  }

  // Při prudkém zvednutí může paže látkou projít a po spuštění by v ní zůstala viset.
  tangled() {
    const { body: { cores, arms, at } } = this, half = (cores.length - arms) / 2;
    const { elements: e } = new THREE.Matrix4().fromArray(this.skin.skeleton.boneMatrices, 16 * this.bone);
    // V předklonu by se plášť oblékal nadarmo, srovná se až po narovnání.
    const down = e[5] > 0.85 && [0, 1].every((side) => { const [a, b] = cores[arms + side * half].map((i) => 3 * i); return at[b+1] - at[a+1] < -0.35 * Math.hypot(at[b]-at[a], at[b+1]-at[a+1], at[b+2]-at[a+2]); });
    // Zachycená látka kolem paže poskakuje a chvílemi ji neprotíná, proto počítadlo klesá pomaleji, než roste.
    this.stuck = Math.min(2 * STUCK, Math.max(0, this.stuck + (this.pierced(0) || this.pierced(1) ? 1 : down && (this.pinched(0) || this.pinched(1)) ? 0.2 : -0.25)));
    return down && !this.fade && !this.open[0] && !this.open[1] && this.stuck > STUCK;
  }

  // Je látka skřípnutá mezi svěšenou paží a trupem? Patří přes paži, ne pod ni.
  pinched(side) {
    const { x, M, body: { cores, arms, at, stations }, scale } = this, half = (cores.length - arms) / 2, first = arms + side * half;
    const mid = 3 * cores[0][0], end = 3 * cores[0][1], cx = (at[mid]+at[end])/2, cz = (at[mid+2]+at[end+2])/2;
    let n = 0;
    for (let c = first; c < first + half - 2; c++) {
      const [s0, s1] = cores[c], A = 3*s0, B = 3*s1, ax = at[B]-at[A], ay = at[B+1]-at[A+1], az = at[B+2]-at[A+2], aa = ax*ax + ay*ay + az*az || 1, R = Math.max(stations[s0].r, stations[s1].r) + 0.015 * scale;
      for (let i = 3 * M; i < x.length; i += 3) {
        const dx = x[i]-at[A], dy = x[i+1]-at[A+1], dz = x[i+2]-at[A+2], t = (dx*ax + dy*ay + dz*az) / aa;
        if (t < 0 || t > 1) continue;
        const u = dx-ax*t, v = dy-ay*t, w = dz-az*t, d = u*u + v*v + w*w;
        if (d > R*R) continue;
        const ix = cx - at[A] - ax*t, iz = cz - at[A+2] - az*t;
        if (u*ix + w*iz > 0.7 * Math.sqrt(d * (ix*ix + iz*iz)) && ++n > 5) return true;
      }
    }
    return false;
  }

  // Prochází paže (side 0 levá, 1 pravá) látkou? Prsty se nepočítají.
  pierced(side) {
    const { x, M, N, body: { cores, arms, at } } = this, half = (cores.length - arms) / 2, box = [0, 0, 0, 0, 0, 0];
    for (let c = arms + side * half; c < arms + (side + 1) * half - 1; c++) {
      const o = 3 * cores[c][0], e = 3 * cores[c][1], dx = at[e]-at[o], dy = at[e+1]-at[o+1], dz = at[e+2]-at[o+2];
      for (let k = 0; k < 3; k++) { box[k] = Math.min(at[o+k], at[e+k]) - 0.08 * this.scale; box[k+3] = Math.max(at[o+k], at[e+k]) + 0.08 * this.scale; }
      const hit = (a, b, d) => { // Möller–Trumbore pro úsečku
        const ux = x[b]-x[a], uy = x[b+1]-x[a+1], uz = x[b+2]-x[a+2], vx = x[d]-x[a], vy = x[d+1]-x[a+1], vz = x[d+2]-x[a+2];
        const px = dy*vz - dz*vy, py = dz*vx - dx*vz, pz = dx*vy - dy*vx, det = ux*px + uy*py + uz*pz;
        if (Math.abs(det) < 1e-12) return false;
        const p = at[o]-x[a], q = at[o+1]-x[a+1], r = at[o+2]-x[a+2], u = (p*px + q*py + r*pz) / det;
        if (u < 0 || u > 1) return false;
        const qx = q*uz - r*uy, qy = r*ux - p*uz, qz = p*uy - q*ux, w = (dx*qx + dy*qy + dz*qz) / det, t = (vx*qx + vy*qy + vz*qz) / det;
        return w >= 0 && u + w <= 1 && t >= 0 && t <= 1;
      };
      for (let k = 0; k < N - 1; k++) for (let j = 0; j < M - 1; j++) {
        const i = 3 * (k*M+j);
        if (x[i] < box[0] || x[i] > box[3] || x[i+1] < box[1] || x[i+1] > box[4] || x[i+2] < box[2] || x[i+2] > box[5]) continue;
        const b = i + 3 * M;
        if (hit(i, b, i + 3) || hit(i + 3, b, b + 3)) return true;
      }
    }
    return false;
  }

  // Body a hrany sítě, která se opravdu kreslí.
  drawn() {
    const { index } = this.geometry;
    if (this.seen?.index === index) return this.seen;
    const points = new Set(), edges = new Set(), total = this.M * this.N;
    for (let t = 0; t < index.count; t += 3) for (let e = 0; e < 3; e++) {
      const a = index.getX(t + e), b = index.getX(t + (e+1) % 3);
      points.add(a); edges.add(Math.min(a, b) * total + Math.max(a, b));
    }
    return this.seen = { index, points: Uint32Array.from(points), edges: Uint32Array.from([...edges].flatMap((e) => [Math.floor(e / total), e % total])) };
  }

  // Síť drží na jedné kosti, zapisuje se v její soustavě. Tak přejde i do GLB.
  write(m) {
    const { position } = this.geometry.attributes, p = new THREE.Vector3(), g = new THREE.Vector3(), { ghost, center, scale } = this, old = smoothstep(this.fade, 0, 1);
    const { bindMatrix } = this.skin;
    for (let i = 0; i < position.count; i++) {
      p.fromArray(this.x, 3*i).applyMatrix4(m);
      if (old) {
        // Přechod jde kolem těla po oblouku a kousek od něj, přímo by látka prošla paží a ramenem.
        p.applyMatrix4(bindMatrix).sub(center); g.fromArray(ghost, 3*i).applyMatrix4(bindMatrix).sub(center);
        const a = Math.atan2(p.x, p.z), d = Math.atan2(g.x, g.z) - a, turn = Math.atan2(Math.sin(d), Math.cos(d));
        const wide = Math.sin(Math.PI * old) * Math.min(1, Math.abs(turn)) * 0.18 * scale, R = lerp(Math.hypot(p.x, p.z), Math.hypot(g.x, g.z), old) + wide, b = a + turn * old;
        p.set(Math.sin(b) * R, lerp(p.y, g.y, old), Math.cos(b) * R).add(center).applyMatrix4(this.toRest);
      }
      position.setXYZ(i, p.x, p.y, p.z);
    }
    position.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}
