// Z portrétu zůstal pod bradou a čelistí stín krku: plné černé plochy a kolem nich šedý rozmazaný okraj. Na jiné hlavě
// by z něj byly šmouhy na čelisti. Souřadnice: k od osy obličeje a y od horní hrany políčka, v bodech políčka.
const SKIN = 232, REACH = 4; // poloměr kruhu, který se do plochy musí vejít; tahy perem a vousy jsou tenčí
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Kde může být jen stín krku: pod bradou všude, výš jen dál od úst. Důlek pod spodním rtem tam nepatří.
const below = (k, y) => Math.max(step(440, 452, y), step(396, 412, y) * step(38, 52, k));

function solidOf(cell, w) {
  const h = cell.length / w, solid = new Uint8Array(w * h), circle = [];
  for (let j = -REACH; j <= REACH; j++) for (let i = -REACH; i <= REACH; i++) if (i * i + j * j <= REACH * REACH + 1) circle.push([i, j]);
  for (let y = 390; y < h; y++) for (let x = 0; x < w; x++) {
    if (!circle.every(([i, j]) => x + i < 0 || x + i >= w || y + j >= h || cell[(y + j) * w + x + i] < SKIN * 0.55)) continue;
    for (const [i, j] of circle) if (x + i >= 0 && x + i < w && y + j < h) solid[(y + j) * w + x + i] = 1;
  }
  return solid;
}

// Kolik bodů stínu v políčku je.
export function jawShade(cell, w) {
  let sum = 0;
  solidOf(cell, w).forEach((on, o) => { if (on && below(Math.abs(o % w + 0.5 - w / 2), Math.floor(o / w)) > 0.9) sum++; });
  return sum;
}

export function cleanJaw(cell, w) {
  const h = cell.length / w, far = Float32Array.from(solidOf(cell, w), (on) => (on ? 0 : 99));
  // Vzdálenost od nejbližší plochy: tam a zpět přes políčko.
  const reach = (o, from, d) => { if (far[from] + d < far[o]) far[o] = far[from] + d; };
  for (let y = 1; y < h; y++) for (let x = 1; x < w - 1; x++) { const o = y * w + x; reach(o, o - 1, 1); reach(o, o - w, 1); reach(o, o - w - 1, 1.4); reach(o, o - w + 1, 1.4); }
  for (let y = h - 2; y >= 0; y--) for (let x = w - 2; x > 0; x--) { const o = y * w + x; reach(o, o + 1, 1); reach(o, o + w, 1); reach(o, o + w + 1, 1.4); reach(o, o + w - 1, 1.4); }
  for (let y = 390; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * w + x, gone = below(Math.abs(x + 0.5 - w / 2), y) * (1 - step(9, 20, far[o]));
    cell[o] += (Math.max(cell[o], SKIN) - cell[o]) * gone;
  }
}
