// Vousy jako hladký objem s prameny v textuře. Prameny vyrostou stejně jako vlasy (strands.js), ale místo kreslení
// se obtisknou do textury: odstín, výška, náhodné číslo pramene a krytí. Objem dostane tvar podle jejich obálky
// a skutečnými pásky zůstane jen pár pramenů na okrajích, aby obrys nebyl hladký.
import * as THREE from 'three';

const { clamp, lerp } = THREE.MathUtils;
export const PAINTED = 9; // hodnota atributu shell, podle které materiál čte malované prameny
export const RELIEF = 0.012; // rozsah výšky v textuře v metrech, střed je povrch objemu
const SIZE = 1024; // strana textury
const CELLS = 48; // mapa obálky
const GOLDEN = 0.6180339887498949;
// Objem se rozvine do kruhu kolem osy od úst. MIDDLE: střed vůči středu hlavy, WIDE: největší úhel od osy.
const AXIS = [0, -0.35, 1];
const MIDDLE = [0, -0.085, -0.02];
const WIDE = 1.5;
const [COLS, ROWS, FRINGE] = [32, 14, 190]; // síť objemu a počet skutečných pramenů

// Cop a nakroucený knír vedou mimo tvář, objem je neobejme.
export const canPaint = (beard) => !beard.braid && beard.tip !== 'curled';

function blank(width, height) {
  const g = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });
  return g;
}

export class BeardPainting {
  constructor() {
    this.paint = blank(SIZE, SIZE);
    this.flow = blank(SIZE / 4, SIZE / 4); // směr pramenů pro lesk
    const map = (data, w, h) => Object.assign(new THREE.DataTexture(data, w, h), {
      magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8,
    });
    this.map = map(new Uint8Array(SIZE * SIZE * 4), SIZE, SIZE);
    this.flowMap = map(new Uint8Array(SIZE * SIZE / 4), SIZE / 4, SIZE / 4);
  }

  clear() {
    for (const g of [this.paint, this.flow]) g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  }

  // Přenese plátna do textur. Prázdná místa dostanou střední odstín, jinak by okraje pramenů lemovala čerň.
  upload() {
    for (const [g, map] of /** @type {[CanvasRenderingContext2D, any][]} */ ([[this.paint, this.map], [this.flow, this.flowMap]])) {
      const { width, height } = g.canvas;
      const data = g.getImageData(0, 0, width, height).data;
      for (let i = 0; i < data.length; i += 4) if (!data[i + 3]) data[i] = data[i + 1] = data[i + 2] = 110;
      map.image.data.set(data);
      map.needsUpdate = true;
    }
  }

  // Hotová barva pro export, kde není shader: odstín pramenů vynásobený barvou vousů.
  bake(tint) {
    const g = blank(SIZE, SIZE);
    const image = this.paint.getImageData(0, 0, SIZE, SIZE);
    const { data } = image;
    const color = new THREE.Color();
    const shades = Array.from({ length: 256 }, (_, tone) => color.copy(tint).multiplyScalar(tone / 128).getRGB(/** @type {any} */ ({}), THREE.SRGBColorSpace));
    for (let i = 0; i < data.length; i += 4) {
      const { r, g: green, b } = shades[data[i + 3] ? data[i] : 110];
      data[i] = Math.min(255, r * 255);
      data[i + 1] = Math.min(255, green * 255);
      data[i + 2] = Math.min(255, b * 255);
    }
    g.putImageData(image, 0, 0);
    return Object.assign(new THREE.CanvasTexture(g.canvas), { flipY: false, colorSpace: THREE.SRGBColorSpace });
  }

  // source: síť s prameny, target: síť, do které přijde objem a okrajové prameny, settle: přitiskne okraj objemu ke kůži, viz beardRoots.
  convert(h, source, target, settle) {
    const { surface } = h;
    const s = surface.scale;
    const strands = source.parts.filter((part) => part.cols === 2 && !part.base);
    if (!strands.length) return;
    const center = surface.center.clone().addScaledVector(new THREE.Vector3(...MIDDLE), s);
    const w = new THREE.Vector3(...AXIS).normalize();
    const right = new THREE.Vector3(1, 0, 0);
    const v = new THREE.Vector3().crossVectors(w, right).normalize();
    // Bod sítě → místo v kruhu (−1…1) a vzdálenost od středu.
    const { position, color } = source;
    const count = position.length / 3;
    const flat = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [position[i * 3] - center.x, position[i * 3 + 1] - center.y, position[i * 3 + 2] - center.z];
      const r = Math.hypot(x, y, z) || 1e-6;
      const [a, b, c] = [x, x * v.x + y * v.y + z * v.z, x * w.x + y * w.y + z * w.z];
      const k = Math.acos(clamp(c / r, -1, 1)) / WIDE / (Math.hypot(a, b) || 1e-6);
      flat.set([a * k, b * k, r], i * 3);
    }

    // Obálka: v každém políčku výška, nad kterou zbývá jen pětina pramenů. Prázdná políčka doplní sousedé.
    const lists = Array.from({ length: CELLS * CELLS }, () => []);
    const cellOf = (x) => clamp(Math.floor((x * 0.5 + 0.5) * CELLS), 0, CELLS - 1);
    for (const { from, rows: n } of strands) for (let i = from; i < from + n * 2 - 2; i++) for (const t of [0, 0.5]) {
      const [a, b] = [i * 3, i * 3 + 6];
      lists[cellOf(lerp(flat[a + 1], flat[b + 1], t)) * CELLS + cellOf(lerp(flat[a], flat[b], t))].push(lerp(flat[a + 2], flat[b + 2], t));
    }
    let top = Float32Array.from(lists, (list) => (list.length ? list.sort((a, b) => a - b)[Math.floor((list.length - 1) * 0.8)] : 0));
    for (let pass = 0; pass < 14; pass++) {
      const next = top.slice();
      for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) {
        const o = y * CELLS + x;
        if (top[o] && pass > 1) continue; // první dva průchody vyhladí i plná políčka
        let [sum, n] = [0, 0];
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const k = clamp(y + j, 0, CELLS - 1) * CELLS + clamp(x + i, 0, CELLS - 1);
          if (top[k]) { const weight = i || j ? 1 : 3; sum += top[k] * weight; n += weight; }
        }
        if (n) next[o] = sum / n;
      }
      top = next;
    }
    const radius = (x, y) => {
      const [fx, fy] = [x, y].map((c) => clamp((c * 0.5 + 0.5) * CELLS - 0.5, 0, CELLS - 1.001));
      const [i, j] = [Math.floor(fx), Math.floor(fy)];
      const o = j * CELLS + i;
      return lerp(lerp(top[o], top[o + 1], fx - i), lerp(top[o + CELLS], top[o + CELLS + 1], fx - i), fy - j);
    };

    this.draw(strands, flat, color, h.hairColor, radius, s);

    // Objem: paprsky od osy k poslednímu místu, kam sahají prameny. Místa bez pramenů (ústa) se vynechají.
    const pixels = this.paint.getImageData(0, 0, SIZE, SIZE).data;
    const covered = (x, y) => pixels[(clamp(Math.round((y * 0.49 + 0.5) * SIZE), 0, SIZE - 1) * SIZE + clamp(Math.round((x * 0.49 + 0.5) * SIZE), 0, SIZE - 1)) * 4 + 3] > 40;
    const starts = target.count;
    const spine = h.spineWeight(0.6);
    const spots = [];
    const ends = Array.from({ length: COLS }, (_, c) => {
      const phi = (c / COLS) * Math.PI * 2;
      let end = 0;
      for (let d = -0.5; d <= 0.5; d += 0.25) for (let r = 1; r > end; r -= 0.004) {
        const at = phi + (d / COLS) * Math.PI * 2;
        if (covered(Math.cos(at) * r, Math.sin(at) * r)) { end = r; break; }
      }
      return Math.min(1, end + 0.012);
    });
    for (let c = 0; c <= COLS; c++) for (let r = 0; r <= ROWS; r++) {
      const phi = ((c % COLS) / COLS) * Math.PI * 2;
      const at = ends[c % COLS] * (r / ROWS);
      const [x, y] = [Math.cos(phi) * at, Math.sin(phi) * at];
      const angle = at * WIDE;
      const d = w.clone().multiplyScalar(Math.cos(angle)).addScaledVector(right, Math.cos(phi) * Math.sin(angle)).addScaledVector(v, Math.sin(phi) * Math.sin(angle));
      const { p, grown } = settle(center.clone().addScaledVector(d, radius(x, y) + 0.0004 * s));
      spots.push([x, y]);
      target.vertex(p, x * 0.49 + 0.5, y * 0.49 + 0.5, h.hairColor, 1, spine(p), 0, 0, PAINTED, 0, 0, grown);
    }
    const used = (corners) => {
      for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
        const [a, b, c2, d] = corners.map((k) => spots[k - starts]);
        const at = (k) => lerp(lerp(a[k], b[k], i / 4), lerp(c2[k], d[k], i / 4), j / 4);
        if (covered(at(0), at(1))) return true;
      }
      return false;
    };
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
      const a = starts + c * (ROWS + 1) + r;
      const b = a + ROWS + 1;
      if (!used([a, a + 1, b, b + 1])) continue;
      target.triangle(a, a + 1, b);
      target.triangle(b, a + 1, b + 1);
    }

    // Okraj: prameny, jejichž konec leží u kraje účesu nebo nejvíc vyčnívá nad objem.
    const loose = strands.map((part, i) => {
      const o = (part.from + part.rows * 2 - 1) * 3;
      const [x, y] = [flat[o], flat[o + 1]];
      const c = Math.round(((Math.atan2(y, x) / (Math.PI * 2) + 1) % 1) * COLS) % COLS;
      return { part, edge: Math.hypot(x, y) - ends[c], high: flat[o + 2] - radius(x, y), dice: (i * GOLDEN) % 1 };
    }).filter(({ part }) => source.shell[part.from] < 3.5);
    // Třetina drží kraj vousů, zbytek vyčnívá rovnoměrně po celé ploše a rozbije hladký obrys.
    const pickFrom = (list, n) => list.sort((a, b) => a.dice - b.dice).slice(0, n);
    const rim = pickFrom(loose.filter(({ edge }) => edge > -0.07), Math.round(FRINGE / 3));
    const tall = loose.filter((one) => !rim.includes(one)).sort((a, b) => b.high - a.high).slice(0, Math.round(loose.length * 0.3));
    [...rim, ...pickFrom(tall, FRINGE - rim.length)].forEach(({ part }) => {
      const from = target.count;
      const keep = [0, 1, 2, 3].map((k) => Math.round((k * (part.rows - 1)) / 3)).filter((k, i, all) => k !== all[i - 1]);
      for (const row of keep) for (const col of [0, 1]) {
        const i = part.from + row * 2 + col;
        const read = (list, n) => list.slice(i * n, i * n + n);
        for (const [name, n] of [['position', 3], ['wide', 3], ['card', 2], ['uv', 2], ['color', 3], ['spine', 1], ['sway', 1], ['fuzz', 1], ['shell', 1], ['root', 1]]) target[name].push(...read(source[name], n));
        target.normal.set(target.count - 1, source.normal.get(i));
      }
      target.grid({ from, rows: keep.length, cols: 2 });
    });
  }

  // Obtiskne prameny od spodních k vrchním. Pod nimi je tmavý podklad, který vyplní mezery.
  draw(strands, flat, color, base, radius, s) {
    const g = this.paint;
    const flow = this.flow;
    const channel = ['r', 'g', 'b'].reduce((a, b) => (base[b] > base[a] ? b : a));
    const offset = 'rgb'.indexOf(channel);
    const X = (i) => (0.5 + flat[i * 3] * 0.49) * SIZE;
    const Y = (i) => (0.5 + flat[i * 3 + 1] * 0.49) * SIZE;
    const list = strands.map(({ from, rows }, i) => {
      let height = 0;
      let tone = 0;
      for (let r = 0; r < rows; r++) {
        const k = from + r * 2;
        height += (flat[k * 3 + 2] + flat[k * 3 + 5]) / 2 - radius(flat[k * 3], flat[k * 3 + 1]);
        tone += color[k * 3 + offset];
      }
      return { from, rows, height: height / rows / s, tone: tone / rows / (base[channel] || 1), seed: Math.floor(((i * GOLDEN) % 1) * 255) };
    }).sort((a, b) => a.height - b.height);
    // Obrys pramene zúžený nebo rozšířený kolem osy.
    const outline = ({ from, rows }, wide, shift = 0) => {
      g.beginPath();
      for (let k = 0; k < rows * 2; k++) {
        const back = k >= rows;
        const row = from + (back ? rows * 2 - 1 - k : k) * 2;
        const thin = wide * (k === 0 || k === rows * 2 - 1 ? 0.1 : 1); // začátek je špičatý
        const f = 0.5 + shift + (back ? thin : -thin) / 2;
        const [x, y] = [lerp(X(row), X(row + 1), f), lerp(Y(row), Y(row + 1), f)];
        if (k) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.closePath();
    };
    const fill = (tone, height, seed) => { g.fillStyle = `rgb(${clamp(Math.round(tone * 128), 0, 255)},${clamp(Math.round((height / RELIEF + 0.5) * 255), 0, 255)},${seed})`; g.fill(); };
    for (const strand of list) { outline(strand, 1.15); fill(0.68, strand.height - 0.0016, strand.seed); }
    flow.lineCap = 'round';
    flow.lineWidth = 3;
    for (const strand of list) {
      const { height, tone, seed, from, rows } = strand;
      outline(strand, 1);
      fill(tone * 0.76, height - 0.0006, seed); // stín pod pramenem
      outline(strand, 0.78);
      fill(tone, height, seed);
      // Jednotlivé vlasy v prameni, střídavě světlejší a tmavší.
      for (let k = 0; k < 4; k++) {
        const dice = (seed * 0.37 + k * GOLDEN) % 1;
        outline(strand, 0.09 + 0.06 * dice, -0.3 + 0.2 * k + 0.1 * (dice - 0.5));
        fill(tone * (k % 2 ? 0.84 : 1.14) + 0.06 * (dice - 0.5), height + (k % 2 ? -0.0003 : 0.0003), Math.floor(dice * 255));
      }
      const last = from + rows * 2 - 2;
      const [dx, dy] = [X(last) - X(from), Y(last) - Y(from)];
      const size = Math.hypot(dx, dy) || 1;
      flow.strokeStyle = `rgb(${Math.round(128 + (dx / size) * 127)},${Math.round(128 + (dy / size) * 127)},0)`;
      flow.beginPath();
      flow.moveTo(X(from) / 4, Y(from) / 4);
      flow.lineTo(X(last) / 4, Y(last) / 4);
      flow.stroke();
    }
  }
}
