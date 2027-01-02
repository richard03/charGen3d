// Obočí a oči z předloh bez toho, co k nim nepatří: u vnějšího konce obočí bývají vlasy na spánku, u kořene nosu splývá
// obočí se stínem očního důlku. S očima z jiné předlohy by z nich zůstaly useknuté černé skvrny.
// Souřadnice: k od osy obličeje a y od horní hrany políčka, v bodech políčka. Obě půlky se čistí stejně.
const SKIN = 232;
const SEAM = 184; // tady v shaderu (face/drawn.js) končí obočí a začínají oči, u kořene nosu o 8 bodů níž
const lash = (k) => 222 - 1.35 * Math.max(0, k - 36); // kam až sahá čerň u kořene nosu, níž je linka horních řas
const [MIDDLE, TAIL, END] = [75, 98, 134]; // sloupec uprostřed obočí, začátek vnějšího konce a místo, kde obočí nejpozději skončí
// Čísla předloh od nuly: kterou půlku kryjí vlasy nebo páska přes oko. Nahradí ji zrcadlený obraz druhé.
const HIDDEN = { eye: { 7: 'right', 19: 'left', 21: 'left', 33: 'left', 47: 'left', 72: 'left' }, brow: { 1: 'right', 13: 'right', 25: 'left', 54: 'left', 66: 'left', 81: 'left', 89: 'left' } };
const FRINGE = new Set([17, 54, 75]); // nad obočím jsou nakreslené vlasy ofiny

const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Plné plochy: čerň, do které se vejde kruh o daném poloměru. Tahy perem jsou tenčí.
function solidOf(half, w, h, radius) {
  const circle = [];
  for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) if (i * i + j * j <= radius * radius + 1) circle.push([i, j]);
  const solid = new Uint8Array(w * h);
  for (let y = 110; y < 260; y++) for (let k = 0; k < w; k++) {
    if (!circle.every(([i, j]) => (half[(y + j) * w + Math.abs(k + i)] ?? SKIN) < SKIN * 0.5)) continue;
    for (const [i, j] of circle) if (k + i >= 0 && k + i < w) solid[(y + j) * w + k + i] = 1;
  }
  return solid;
}

// Horní a dolní okraj obočí v každém sloupci, nebo null, když se obočí nenajde.
function browEdges(half, w) {
  // Šrafované obočí má mezi tahy světlá místa, proto se počítá i nejbližší okolí.
  const dark = (k, y) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (half[(y + j) * w + k + i] < SKIN * 0.6) return true; return false; };
  const runs = (k, from, to) => {
    const list = [];
    for (let y = from, start = -1; y <= to + 1; y++) {
      const on = y <= to && dark(k, y);
      if (on && start < 0) start = y;
      if (!on && start >= 0) { list.push([start, y - 1]); start = -1; }
    }
    return list;
  };
  const size = ([a, b]) => b - a;
  const first = runs(MIDDLE, 125, SEAM - 4).sort((a, b) => size(b) - size(a))[0];
  if (!first || size(first) < 5) return null;
  const edges = new Map([[MIDDLE, first]]);
  const follow = (k, last, up, down) => {
    const found = runs(k, Math.round(last[0] - up), Math.round(last[1] + down)).sort((a, b) => size(b) - size(a))[0];
    return found ?? last;
  };
  for (let k = MIDDLE + 1, last = first; k <= TAIL; k++) edges.set(k, last = follow(k, last, 1, 1));
  for (let k = MIDDLE - 1, last = first; k >= 12; k--) edges.set(k, last = follow(k, last, 1, 1));
  const thick = [];
  for (let k = 62; k <= TAIL - 4; k++) thick.push(size(edges.get(k)));
  const usual = thick.sort((a, b) => a - b)[thick.length >> 1];
  // Vnější konec se zužuje do špičky. Co je silnější, jsou vlasy; střed pak drží směr, kterým obočí mířilo.
  const middle = (k) => (edges.get(k)[0] + edges.get(k)[1]) / 2;
  let slope = clamp((middle(TAIL) - middle(TAIL - 14)) / 14, 0.12, 0.6);
  let center = middle(TAIL);
  for (let k = TAIL + 1; k <= END; k++) {
    const limit = usual * (1.15 - 0.95 * step(TAIL - 6, END, k));
    const found = follow(k, edges.get(k - 1), 0, 1);
    const at = (found[0] + found[1]) / 2;
    if (size(found) <= limit * 1.2 && Math.abs(at - center - slope) < 2) { slope = clamp(slope + 0.1 * (at - center - slope), 0.1, 0.7); center = at; } else center += slope;
    edges.set(k, [Math.max(found[0], center - limit / 2), Math.min(found[1], center + limit / 2)]);
  }
  return { edges, usual };
}

// Kolik bodů plné černi leží vně obočí u jeho konce a kolem kořene nosu.
export function browDirt(cell, w) {
  const h = cell.length / w, n = w / 2;
  return [-1, 1].map((side) => {
    const half = halfOf(cell, w, side), solid = solidOf(half, n, h, 3);
    let dirt = 0;
    for (let y = 120; y < SEAM; y++) for (let k = END + 3; k < n; k++) dirt += solid[y * n + k];
    for (let y = SEAM + 12; y < 204; y++) for (let k = 8; k < 46; k++) dirt += solid[y * n + k];
    return dirt;
  });
}
function halfOf(cell, w, side) {
  const h = cell.length / w, n = w / 2, half = new Float32Array(n * h);
  for (let y = 0; y < h; y++) for (let k = 0; k < n; k++) half[y * n + k] = cell[y * w + (side < 0 ? n - 1 - k : n + k)];
  return half;
}

export function cleanBrow(cell, w, number) {
  const h = cell.length / w, n = w / 2;
  for (const side of [-1, 1]) {
    const half = halfOf(cell, w, side), found = browEdges(half, n);
    const solid = solidOf(half, n, h, 3), gone = new Float32Array(n * h);
    // Spodní okraj vnitřní části: obočí je všude skoro stejně silné a končí dřív, než začne díl očí.
    const edge = (k) => found.edges.get(clamp(k, 12, END));
    const under = (k) => { const [top, low] = edge(k); return k < 66 ? Math.min(low, top + found.usual * 1.2, SEAM + 6 - 0.3 * Math.abs(k - 34)) : low; };
    const smoothUnder = (k) => { let sum = 0; for (let i = -4; i <= 4; i++) sum += under(clamp(k + i, 12, END)); return sum / 9; };
    const inner = Array.from({ length: n }, (_, k) => (found ? (k < 66 ? Math.max(smoothUnder(k), Math.min(under(k), SEAM - 12)) : under(k)) : SEAM - 2));
    // Čerň, která navazuje na obočí a sahá pod něj. Řasy a tahy, které s ní nesouvisí, zůstanou.
    const shade = new Uint8Array(n * h), queue = [];
    const reach = (k, y) => { const o = y * n + k; if (k >= 0 && k < 66 && y > inner[k] && y < lash(k) && solid[o] && !shade[o]) { shade[o] = 1; queue.push([k, y]); } };
    for (let k = 0; k < 60; k++) for (let y = 170; y < SEAM + 10; y++) reach(k, y);
    for (const [k, y] of queue) { reach(k + 1, y); reach(k - 1, y); reach(k, y + 1); reach(k, y - 1); }
    for (let y = 120; y < 224; y++) for (let k = 0; k < n; k++) {
      const o = y * n + k;
      if (k < 72) {
        // Stín pod vnitřním koncem obočí až k řasám. Nejbližší okolí plochy zmizí s ní.
        if (y <= inner[k] || y > lash(k)) continue;
        let near = shade[o];
        for (let j = -2; !near && j <= 2; j++) for (let i = -2; !near && i <= 2; i++) near = shade[(y + j) * n + Math.abs(k + i)];
        if (near) gone[o] = Math.min(1, (y - inner[k]) / 2, (lash(k) - y + 0.5) / (k < 40 ? 8 : 2), 1 - step(60, 68, k));
      } else if (found && k > TAIL - 4) {
        // U konce obočí zmizí všechno kromě něj, níž jen plochy: vějířky u oka zůstanou.
        const [top, low] = edge(k), outside = k > END ? 1 : Math.max(step(0, 2, top - y), step(0, 2, y - low));
        gone[o] = y < 176 ? outside * step(TAIL - 4, TAIL + 4, k) : y < 196 && solid[o] && k > TAIL + 10 ? outside * (1 - step(190, 196, y)) : 0;
      }
      if (found && FRINGE.has(number) && k < END && y < edge(k)[0] - 1) gone[o] = 1;
    }
    for (let o = 0; o < gone.length; o++) half[o] += (Math.max(half[o], SKIN) - half[o]) * gone[o];
    // Drobky, které po stínu zbyly.
    const seen = new Uint8Array(n * h);
    for (let y = 176; y < 218; y++) for (let k = 2; k < 60; k++) {
      if (seen[y * n + k] || half[y * n + k] > SKIN * 0.7 || (found && y < inner[k] + 2)) continue;
      const part = [[k, y]];
      let [x0, x1, y0, y1, touches] = [k, k, y, y, false];
      seen[y * n + k] = 1;
      for (const [a, b] of part) {
        x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const o = (b + j) * n + Math.max(0, a + i);
          if (gone[o] > 0.5) touches = true;
          if (!seen[o] && half[o] <= SKIN * 0.7) { seen[o] = 1; part.push([Math.max(0, a + i), b + j]); }
        }
      }
      if (touches && Math.hypot(x1 - x0, y1 - y0) < 12) for (const [a, b] of part) half[b * n + a] = SKIN;
    }
    for (let y = 0; y < h; y++) for (let k = 0; k < n; k++) cell[y * w + (side < 0 ? n - 1 - k : n + k)] = half[y * n + k];
  }
  const [hidden, low] = HIDDEN.eye[number] ? [HIDDEN.eye[number], 262] : [HIDDEN.brow[number], SEAM + 12];
  if (!hidden) return;
  for (let y = 122; y < low; y++) for (let k = 0; k < 150; k++) {
    const share = step(6, 14, k) * (1 - step(140, 150, k)) * step(122, 128, y) * (1 - step(low - 8, low, y));
    const [a, b] = [y * w + n - 1 - k, y * w + n + k], [to, from] = hidden === 'left' ? [a, b] : [b, a];
    cell[to] += (cell[from] - cell[to]) * share;
  }
}
