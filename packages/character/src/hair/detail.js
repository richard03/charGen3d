// Počet trojúhelníků vlasů. Účes má dvě části:
//  - základ: plášť, jádro a provazce, které samy tvoří celý tvar,
//  - nadstavbu: prameny, které na něj přidávají členitost.
// Každý pramen i provazec je mřížka vrcholů { from, rows, cols }. Hrubší podoba vynechá řádky a sloupce, vrcholy zůstávají.
// Pramenů se kreslí jen tolik, na kolik zbývá. Pořadí je pevné, takže nižší detail je vždy podmnožinou vyššího.
// base: patří k základu, cap: vrchol špičky, flip: opačné pořadí vrcholů, coil: kudrlinka, při větším kroku by se rozpadla,
// hug: pramen přitažený k hlavě, hrubší by se zařízl pod plášť,
// fuzz: chloupek na provazci; hranatému provazci by visel ve vzduchu, tam se nekreslí.

/** @type {[number, number][]} */
const ROPES = [[1, 1], [2, 1], [3, 1], [2, 2], [3, 2], [4, 2]]; // krok po délce a po obvodu
const STEPS = [1, 2, 4];
const GOLDEN = 0.6180339887498949;
// Nejvyšší podíl základu, když se nevejde vše. Provazce jsou samy hotový účes, pláty potřebují prameny.
const SHARE = { ropes: 0.95, sheets: 0.42 };

const stops = (n, step) => {
  const list = [];
  for (let i = 0; i < n - 1; i += step) list.push(i);
  return [...list, n - 1];
};
const strideOf = (part, step) => (part.coil || part.hug ? Math.min(step, 2) : step);
export const countFaces = ({ rows, cols, cap }, step = 1, around = 1) => (2 * Math.ceil((rows - 1) / step) + (cap === undefined ? 0 : 1)) * Math.ceil((cols - 1) / around);

export function addFaces(out, { from, rows, cols, cap, flip }, step = 1, around = 1) {
  const [down, side] = [stops(rows, step), stops(cols, around)];
  const push = (a, b, c) => (flip ? out.push(a, c, b) : out.push(a, b, c));
  for (let r = 0; r + 1 < down.length; r++) for (let c = 0; c + 1 < side.length; c++) {
    const [a, b] = [from + down[r] * cols + side[c], from + down[r] * cols + side[c + 1]];
    const [d, e] = [from + down[r + 1] * cols + side[c], from + down[r + 1] * cols + side[c + 1]];
    push(a, b, d);
    push(b, e, d);
  }
  if (cap !== undefined) for (let c = 0; c + 1 < side.length; c++) push(cap, from + (rows - 1) * cols + side[c], from + (rows - 1) * cols + side[c + 1]);
}

// Základ: solid je počet trojúhelníků plátů. Vrátí krok provazců a cíl pro zjednodušení (Infinity = není třeba);
// all: ani nejhrubší provazce se nevejdou, zjednoduší se s pláty dohromady.
export function planBase(parts, solid, budget) {
  const ropes = parts.filter((part) => part.base);
  const strands = parts.some((part) => !part.base && !part.fuzz);
  const room = budget * (strands ? SHARE.sheets : SHARE.ropes);
  const size = ([step, around]) => ropes.reduce((sum, part) => sum + countFaces(part, step, around), 0);
  const level = ROPES.find((l) => solid + size(l) <= room) ?? ROPES.at(-1);
  const left = room - size(level);
  if (left >= solid) return { level, target: Infinity, all: false };
  return left >= solid * 0.2 ? { level, target: Math.floor(left), all: false } : { level, target: Math.floor(room), all: true };
}

// Nadstavba do zbylého počtu. widen: kolikrát se zbylé prameny rozšíří, cover: jaký díl pramenů zůstal.
export function planStrands(parts, room, fuzz = true) {
  const strands = parts.filter((part) => !part.base && (fuzz || !part.fuzz));
  const size = (step) => strands.reduce((sum, part) => sum + countFaces(part, strideOf(part, step)), 0);
  if (!strands.length) return { picked: [], widen: 1, cover: 1 };
  const step = STEPS.find((k) => room >= size(k) * 0.75) ?? STEPS.at(-1);
  // Zlatý řez rozprostře výběr rovnoměrně po celém účesu.
  const order = strands.map((part, i) => ({ part, key: (i * GOLDEN) % 1 })).sort((a, b) => a.key - b.key);
  const picked = [];
  let left = room;
  for (const { part } of order) {
    const stride = strideOf(part, step);
    left -= countFaces(part, stride);
    if (left < 0) break;
    picked.push([part, stride]);
  }
  const kept = picked.length / strands.length;
  const widen = Math.min(2.4, Math.max(kept, 0.01) ** -0.5);
  return { picked, widen, cover: kept };
}
