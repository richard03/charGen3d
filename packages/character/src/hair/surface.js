import * as THREE from 'three';

const { clamp, smoothstep } = THREE.MathUtils;

// Mapa hlavy: pro každý směr ze středu hlavy bod na povrchu. Řádky jdou od temene dolů, sloupce dokola.
const COLS = 96;
const ROWS = 97;
const THETA = Math.PI * 0.86;
// Mapa krku a ramen: přední a zadní obrys těla pro každé (x, y).
const CELL = 0.01;
const HALF = 0.26;
const DEPTH = 0.62;

// Lomená čára [x, y] s plynulými přechody.
export function curve(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x < x1) {
      const [x0, y0] = points[i - 1];
      return y0 + (y1 - y0) * smoothstep(x, x0, x1);
    }
  }
  return points.at(-1)[1];
}

// Povrch hlavy a ramen jedné postavy. Klidové souřadnice (rest) jsou vztažené k očím a nemění se s tvarem postavy,
// takže podle nich lze určovat vlasovou linii. Skutečné polohy (point) tvar postavy respektují.
export class HeadSurface {
  constructor(shape, skin) {
    this.shape = shape;
    this.skin = skin;
    this.data = shape.meshes.find((m) => m.mesh === skin);
    this.head = shape.byName.get('head');
    const eyes = shape.meshes.filter((m) => m !== this.data);
    this.eyeY = eyes.reduce((sum, m) => sum + average(m.position0, 1), 0) / eyes.length;
    this.center0 = new THREE.Vector3(0, this.eyeY + 0.03, 0.045);
    this.eye0 = new THREE.Box3().setFromArray(eyes[0].position0).getCenter(new THREE.Vector3()); // střed oka v klidu
    this.eye0.x = Math.abs(this.eye0.x);
    this.cells = new Int32Array(COLS * ROWS).fill(-1);
    this.bary = new Float32Array(COLS * ROWS * 2);
    this.rest = new Float32Array(COLS * ROWS * 3);
    this.point = new Float32Array(COLS * ROWS * 3);
    this.normal = new Float32Array(COLS * ROWS * 3);
    this.radius = new Float32Array(COLS * ROWS);
    this.shift = new Float32Array(COLS * ROWS * 2);
    this.project();
  }

  direction(col, row, out) {
    const phi = (col / COLS) * Math.PI * 2;
    const theta = (row / (ROWS - 1)) * THETA;
    return out.set(Math.sin(theta) * Math.sin(phi), Math.cos(theta), Math.sin(theta) * Math.cos(phi));
  }

  // Pro každý směr najde nejvzdálenější trojúhelník hlavy. Stačí jednou, síť se mění jen posunem vrcholů.
  project() {
    const { position0: pos, index, bones, weights } = this.data;
    const near = new Set(['head', 'neck_01'].map((n) => this.shape.bones.indexOf(this.shape.byName.get(n))));
    const belongs = (i) => {
      let w = 0;
      for (let k = 0; k < 4; k++) if (near.has(bones[i * 4 + k])) w += weights[i * 4 + k];
      return w > 0.5 && pos[i * 3 + 1] > this.eyeY - 0.16;
    };
    const best = new Float32Array(COLS * ROWS);
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const dir = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    const t = new THREE.Vector3();
    const idx = index.array;
    for (let i = 0; i < idx.length; i += 3) {
      if (!belongs(idx[i]) || !belongs(idx[i + 1]) || !belongs(idx[i + 2])) continue;
      const cols = [];
      let r0 = ROWS;
      let r1 = 0;
      for (let k = 0; k < 3; k++) {
        v[k].fromArray(pos, idx[i + k] * 3).sub(this.center0);
        const row = (Math.acos(clamp(v[k].y / v[k].length(), -1, 1)) / THETA) * (ROWS - 1);
        r0 = Math.min(r0, row);
        r1 = Math.max(r1, row);
        cols.push(((Math.atan2(v[k].x, v[k].z) / (Math.PI * 2) + 1) % 1) * COLS);
      }
      if (Math.max(...cols) - Math.min(...cols) > COLS / 2) cols.forEach((c, k) => { if (c < COLS / 2) cols[k] += COLS; });
      let c0 = Math.floor(Math.min(...cols));
      let c1 = Math.ceil(Math.max(...cols));
      if (r0 < 6) { r0 = 0; c0 = 0; c1 = COLS - 1; } // kolem temene se sloupce sbíhají
      e1.subVectors(v[1], v[0]);
      e2.subVectors(v[2], v[0]);
      for (let r = Math.max(0, Math.floor(r0)); r <= Math.min(ROWS - 1, Math.ceil(r1)); r++) {
        for (let c = c0; c <= c1; c++) {
          this.direction(c, r, dir);
          p.crossVectors(dir, e2);
          const det = e1.dot(p);
          if (Math.abs(det) < 1e-12) continue;
          t.copy(v[0]).negate();
          const a = t.dot(p) / det;
          q.crossVectors(t, e1);
          const b = dir.dot(q) / det;
          const d = e2.dot(q) / det;
          const o = r * COLS + (c % COLS);
          if (a < -1e-4 || b < -1e-4 || a + b > 1.0001 || d <= best[o]) continue;
          best[o] = d;
          this.cells[o] = i;
          this.bary[o * 2] = a;
          this.bary[o * 2 + 1] = b;
        }
      }
    }
    // Díry (spodek krku) převezmou bod z řádku nad sebou.
    for (let o = COLS; o < this.cells.length; o++) {
      if (this.cells[o] >= 0) continue;
      this.cells[o] = this.cells[o - COLS];
      this.bary.copyWithin(o * 2, (o - COLS) * 2, (o - COLS) * 2 + 2);
    }
    this.interpolate(pos, this.rest);
    for (let o = 0; o < this.rest.length; o += 3) this.rest[o + 1] -= this.eyeY;
  }

  interpolate(source, out) {
    const idx = this.data.index.array;
    for (let o = 0; o < this.cells.length; o++) {
      const i = this.cells[o];
      const a = this.bary[o * 2];
      const b = this.bary[o * 2 + 1];
      for (let k = 0; k < 3; k++) {
        out[o * 3 + k] = source[idx[i] * 3 + k] * (1 - a - b) + source[idx[i + 1] * 3 + k] * a + source[idx[i + 2] * 3 + k] * b;
      }
    }
  }

  // Převezme současný tvar postavy.
  update() {
    const { head, shape, data } = this;
    if (this.metrics === shape.metrics) return;
    this.metrics = shape.metrics; // po každé změně tvaru je to nový objekt
    this.scale = head.next ? shape.metrics.size * head.plan.uniform : 1;
    const to = (v) => v.clone().sub(head.pos).multiplyScalar(this.scale).add(head.next ?? head.pos);
    this.center = to(this.center0);
    this.eye = to(new THREE.Vector3(0, this.eyeY, 0));
    this.interpolate(data.position.array, this.point);
    this.interpolate(data.normal.array, this.normal);
    for (let o = 0; o < this.radius.length; o++) {
      const x = this.rest[o * 3];
      const ear = Math.min(1, 0.079 / Math.max(1e-6, Math.abs(x))); // uši vlasy neodtlačí, jen jimi vykukují
      this.radius[o] = Math.hypot(this.point[o * 3] - this.center.x, this.point[o * 3 + 1] - this.center.y, this.point[o * 3 + 2] - this.center.z) * ear;
    }
    this.measureShift();
    this.measureTorso();
  }

  // Sloupec a řádek mapy, na které ukazuje směr d.
  cellOf(d) {
    const row = (Math.acos(clamp(d.y / (Math.hypot(d.x, d.y, d.z) || 1), -1, 1)) / THETA) * (ROWS - 1);
    return [(Math.atan2(d.x, d.z) / (Math.PI * 2)) * COLS, row];
  }

  // Mapa je uspořádaná podle směrů na klidové hlavě. Tvar postavy ale místa posouvá i do stran: brada protáhlého obličeje
  // leží o centimetr níž. shift říká pro směr na skutečné hlavě, o kolik sloupců a řádků vedle je jeho místo v mapě.
  measureShift() {
    const moved = new Float32Array(this.shift.length);
    const d = new THREE.Vector3();
    for (let o = 0; o < this.radius.length; o++) {
      const [col, row] = this.cellOf(d.fromArray(this.point, o * 3).sub(this.center));
      const [col0, row0] = this.cellOf(d.fromArray(this.rest, o * 3).setY(this.rest[o * 3 + 1] + this.eyeY).sub(this.center0));
      const turn = col - col0;
      const around = smoothstep(Math.min(row, row0), 4, 12); // u temene se sloupce sbíhají
      moved[o * 2] = clamp(turn - Math.round(turn / COLS) * COLS, -6, 6) * around;
      moved[o * 2 + 1] = clamp(row - row0, -14, 14);
    }
    // Vyhlazení srovná záhyby uší a nozder, kde by se místa předbíhala.
    for (let pass = 0; pass < 3; pass++) {
      const from = moved.slice();
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) for (let k = 0; k < 2; k++) {
        const at = (dr, dc) => from[(clamp(r + dr, 0, ROWS - 1) * COLS + ((c + dc + COLS) % COLS)) * 2 + k];
        moved[(r * COLS + c) * 2 + k] = (at(0, 0) * 2 + at(-1, 0) + at(1, 0) + at(0, -1) + at(0, 1)) / 6;
      }
    }
    // Hledá se místo, které po posunu padne do daného směru.
    const out = [0, 0];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      let [x, y] = [0, 0];
      for (let i = 0; i < 8; i++) {
        this.sampleAt(moved, 2, (c - x + COLS) % COLS, clamp(r - y, 0, ROWS - 1.001), out);
        x = (x + out[0]) / 2;
        y = (y + out[1]) / 2;
      }
      this.shift.set([x, y], (r * COLS + c) * 2);
    }
  }

  // Krk, ramena, hrudník a záda zepředu a zezadu.
  measureTorso() {
    const pos = this.data.position.array;
    const idx = this.data.index.array;
    const cols = this.torsoCols = Math.round((HALF * 2) / CELL);
    const rows = this.torsoRows = Math.round(DEPTH / CELL);
    this.torsoTop = this.eye.y - 0.07 * this.scale;
    let front = new Float32Array(cols * rows).fill(-Infinity);
    let back = new Float32Array(cols * rows).fill(Infinity);
    const bottom = this.torsoTop - DEPTH;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
      if (pos[a + 1] < bottom || pos[a + 1] > this.torsoTop + 0.02 || Math.abs(pos[a]) > HALF) continue;
      const size = Math.max(Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1]), Math.hypot(pos[a] - pos[c], pos[a + 1] - pos[c + 1]), Math.hypot(pos[b] - pos[c], pos[b + 1] - pos[c + 1]));
      const n = Math.ceil(size / (CELL * 0.6));
      for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
        const s = u / n;
        const t = w / n;
        const at = (k) => pos[a + k] * (1 - s - t) + pos[b + k] * s + pos[c + k] * t;
        const col = Math.floor((at(0) + HALF) / CELL);
        const row = Math.floor((this.torsoTop - at(1)) / CELL);
        if (col < 0 || col >= cols || row < 0 || row >= rows) continue;
        const z = at(2);
        front[row * cols + col] = Math.max(front[row * cols + col], z);
        back[row * cols + col] = Math.min(back[row * cols + col], z);
      }
    }
    // Ramena se ohlásí o kousek výš, aby po nich vlasy sklouzly a nezlomily se.
    const mid = this.center.z * 0.6;
    for (let pass = 0; pass < 5; pass++) {
      const nf = front.slice();
      const nb = back.slice();
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const o = r * cols + c;
        let f = 0;
        let b = 0;
        let n = 0;
        for (const [dr, dc] of [[0, 0], [1, 0], [0, 1], [0, -1], [-1, 0]]) {
          const rr = clamp(r + dr, 0, rows - 1);
          const cc = clamp(c + dc, 0, cols - 1);
          const k = rr * cols + cc;
          const solid = front[k] > back[k] || Number.isFinite(front[k]);
          f += solid ? front[k] : mid;
          b += solid ? back[k] : mid;
          n += solid ? 1 : 0;
        }
        if (!n) continue;
        nf[o] = Number.isFinite(front[o]) ? Math.max(front[o], f / 5) : f / 5;
        nb[o] = Number.isFinite(back[o]) ? Math.min(back[o], b / 5) : b / 5;
      }
      front = nf;
      back = nb;
    }
    this.front = front;
    this.back = back;
  }

  // Bilineární čtení z mapy hlavy podle směru na skutečné hlavě.
  sample(array, size, d, out) {
    const [x, y] = this.cellOf(d);
    const col = (x + COLS) % COLS;
    const row = clamp(y, 0, ROWS - 1.001);
    this.sampleAt(this.shift, 2, col, row, two);
    return this.sampleAt(array, size, (col - two[0] + COLS) % COLS, clamp(row - two[1], 0, ROWS - 1.001), out);
  }

  // Totéž podle směru na klidové hlavě.
  sampleRest(array, size, d, out) {
    const [x, y] = this.cellOf(d);
    return this.sampleAt(array, size, (x + COLS) % COLS, clamp(y, 0, ROWS - 1.001), out);
  }

  sampleAt(array, size, col, row, out) {
    const r = Math.min(ROWS - 2, Math.floor(row));
    const c = Math.floor(col) % COLS;
    const c1 = (c + 1) % COLS;
    const fr = row - r;
    const fc = col - Math.floor(col);
    const a = (r * COLS + c) * size;
    const b = (r * COLS + c1) * size;
    const below = COLS * size;
    for (let k = 0; k < size; k++) {
      out[k] = (array[a + k] * (1 - fc) + array[b + k] * fc) * (1 - fr) + (array[a + below + k] * (1 - fc) + array[b + below + k] * fc) * fr;
    }
    return out;
  }

  // Vytlačí bod z hlavy a z těla aspoň na danou vzdálenost. side: 1 = vlasy jdou přes hrudník, −1 = přes záda.
  collide(p, gap, side) {
    const d = scratch.subVectors(p, this.center);
    const u = (p.y - this.eye.y) / this.scale;
    if (u > -0.115) {
      const r = d.length();
      const need = this.sample(this.radius, 1, d, one)[0] + gap;
      if (r < need) p.addScaledVector(d, need / r - 1);
    }
    const fx = (p.x + HALF) / CELL - 0.5;
    const fy = (this.torsoTop - p.y) / CELL - 0.5;
    const c = Math.floor(fx);
    const r = Math.floor(fy);
    if (r < 0 || c < 0 || c >= this.torsoCols - 1 || r >= this.torsoRows - 1) return p;
    const map = side > 0 ? this.front : this.back;
    let z = 0;
    for (const [k, w] of [[0, (1 - fx + c) * (1 - fy + r)], [1, (fx - c) * (1 - fy + r)], [this.torsoCols, (1 - fx + c) * (fy - r)], [this.torsoCols + 1, (fx - c) * (fy - r)]]) {
      const value = map[r * this.torsoCols + c + k];
      if (!Number.isFinite(value)) return p;
      z += value * w;
    }
    p.z = side > 0 ? Math.max(p.z, z + gap) : Math.min(p.z, z - gap);
    return p;
  }

  static COLS = COLS;

  static ROWS = ROWS;

  static THETA = THETA;
}

const scratch = new THREE.Vector3();
const one = [0];
const two = [0, 0];

function average(array, k) {
  let sum = 0;
  for (let i = k; i < array.length; i += 3) sum += array[i];
  return sum / (array.length / 3);
}
