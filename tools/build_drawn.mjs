// node tools/build_drawn.mjs <složka s texturami hlav> — z kreslených textur hlavy (válcová mapa 2048 × 1344 v klidových
// souřadnicích, viz projekt Pustina) složí knihovnu dílů obličeje packages/character/src/face/drawn.png. Potřebuje ffmpeg.
// Každá předloha má v atlasu jedno políčko s polovinou tváře (druhá je zrcadlo). Místo barev je v něm jen poměr k pleti,
// proto kresba sedí na každou kůži: červený kanál oči, zelený nos, modrý tváře. Mimo díl je poměr 1.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { DRAWN } from '../packages/character/src/face/drawn.js';

const { SIZE, MARGIN, COLUMNS, ROWS, TOP, PEAK, SOURCES } = DRAWN;
const W = 2048, H = 1344, MIDDLE = W / 2, CELL = SIZE + MARGIN;
const folder = process.argv[2];
if (!folder) throw new Error('Chybí složka s texturami.');

// Obrysy dílů: [vzdálenost od osy tváře, výška], obojí v bodech políčka. Horní hrana očí vede pod obočím předlohy.
const OUTER = [[250, 150], [225, 180], [150, 192], [90, 170], [64, 135]];
const EYES = {
  adam: [[66, 104], [80, 74], [130, 62], [180, 68], [235, 95], ...OUTER],
  bela: [[70, 100], [88, 82], [110, 54], [180, 42], [240, 70], ...OUTER],
  boris: [[66, 112], [86, 94], [120, 72], [170, 62], [240, 92], ...OUTER],
  erik: [[64, 114], [82, 106], [102, 80], [140, 60], [190, 60], [240, 84], ...OUTER],
  eva: [[64, 100], [82, 62], [130, 52], [180, 50], [216, 74], [210, 104], [184, 116], [172, 150], [130, 165], [70, 140]],
  hana: [[64, 92], [90, 60], [130, 50], [190, 60], [225, 90], [215, 130], [180, 170], [120, 182], [66, 130]],
  jitka: [[68, 110], [86, 90], [110, 66], [150, 56], [200, 64], [240, 96], [225, 135], [185, 158], [130, 162], [70, 138]],
  marta: [[64, 92], [86, 70], [120, 54], [165, 50], [205, 78], [250, 115], ...OUTER.slice(1)],
  radek: [[66, 110], [86, 94], [120, 74], [170, 70], [215, 96], [250, 104], ...OUTER],
  samuel: [[66, 110], [84, 88], [120, 68], [175, 66], [230, 94], ...OUTER],
};
// Štěrbina oka: bělmo a duhovka jsou na modelu zvlášť, tady by se objevily na zavřeném víčku.
const SLIT = [123, 115, 49, 23];
// Čárky u kořene nosu patří k zamračení, proto díl začíná až pod nimi.
const NOSE = [[-60, 160], [40, 160], [54, 172], [58, 195], [82, 212], [84, 252], [72, 285], [40, 300], [-60, 306]];
const LOW_NOSE = [[-60, 200], [57, 200], ...NOSE.slice(4)]; // na hřbetu jsou jen osamocené čárky
const BRIDGE_NOSE = [[-60, 128], [38, 128], [54, 150], ...NOSE.slice(3)]; // souvislá linka hřbetu až ke kořeni
const CHEEKS = {
  bela: [[345, 215], [300, 215], [200, 262], [140, 330], [130, 400], [175, 400], [205, 330], [245, 312], [330, 262]],
  boris: [[380, 180], [345, 175], [240, 232], [165, 290], [150, 400], [185, 400], [200, 325], [262, 300], [365, 232]],
  erik: [[375, 185], [330, 180], [250, 205], [180, 260], [150, 340], [165, 385], [200, 340], [235, 312], [275, 308], [345, 262]],
  eva: [[232, 225], [205, 225], [150, 300], [125, 385], [190, 395], [225, 320]],
  hana: [[260, 270], [215, 262], [180, 320], [180, 400], [225, 400], [240, 340]],
  marta: [[365, 195], [330, 195], [225, 250], [150, 262], [145, 350], [170, 365], [215, 300], [280, 312], [355, 235]],
  radek: [[425, 195], [380, 192], [280, 240], [215, 290], [160, 385], [185, 400], [235, 320], [290, 285], [400, 240]],
  samuel: [[330, 215], [295, 212], [195, 280], [170, 325], [190, 345], [235, 325], [300, 275]],
};
const NOSES = SOURCES.filter((name) => !['jitka', 'radek'].includes(name)); // jeden má v textuře chyby, druhý špičku níž než model
const BLURRED = ['eva', 'hana']; // na jemné tváři jen stín, krátké tahy by vypadaly jako škrábance
const RIGHT = ['adam', 'nora', 'samuel']; // hřbet nosu má linku jen vlevo, zdvojila by se

const inside = (shape, x, y) => {
  let result = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [[ax, ay], [bx, by]] = [shape[i], shape[j]];
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) result = !result;
  }
  return result;
};
const smooth = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
// Krytí 0–1: uvnitř obrysu, k hraně se na šířku soft vytrácí.
function cover(shape, x, y, soft) {
  if (!shape || !inside(shape, x, y)) return 0;
  let near = Infinity;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [[ax, ay], [bx, by]] = [shape[i], shape[j]];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    near = Math.min(near, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return smooth(near / soft);
}

const atlas = Buffer.alloc(CELL * COLUMNS * SIZE * ROWS * 3, Math.round(255 / PEAK));
SOURCES.forEach((name, cell) => {
  const px = execFileSync('ffmpeg', ['-v', 'error', '-i', join(folder, name + '.webp'), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: W * H * 3 + 1 });
  if (px.length !== W * H * 3) throw new Error(`${name}: čekám mapu ${W} × ${H}`);
  const luma = (x, y) => { const o = (y * W + x) * 3; return 0.3 * px[o] + 0.59 * px[o + 1] + 0.11 * px[o + 2]; };
  const average = (x, y, r) => {
    let sum = 0, n = 0;
    for (let j = -r; j <= r; j += 2) for (let i = -r; i <= r; i += 2) if (i * i + j * j <= r * r) { sum += luma(x + i, y + j); n++; }
    return sum / n;
  };
  // Základní odstín pleti: horní polovina jasů tváře, tahy a stíny do něj nemluví.
  const tones = [];
  for (let y = TOP; y < TOP + SIZE; y += 5) for (let x = MIDDLE - 300; x < MIDDLE + 300; x += 5) tones.push(luma(x, y));
  const tone = tones.sort((a, b) => a - b)[Math.floor(tones.length * 0.6)];
  for (let y = 0; y < SIZE; y++) for (let x = -MARGIN; x < SIZE; x++) {
    const d = Math.abs(x);
    const ratio = (right) => Math.min(PEAK, luma(right ? MIDDLE + d : MIDDLE - 1 - d, TOP + y) / tone);
    const [ex, ey, rx, ry] = SLIT;
    const open = smooth((Math.hypot((d - ex) / rx, (y - ey) / ry) - 0.94) / 0.1);
    // Světlá místa se vytrácejí pozvolna, jinak by byl vidět okraj dílu.
    const nose = ['bela', 'boris'].includes(name) ? LOW_NOSE : ['erik', 'viktor'].includes(name) ? BRIDGE_NOSE : NOSE;
    const soft = (right) => (ratio(right) > 1 ? 34 : 9);
    // Tečkovaný oblouk na hřbetu Evina nosu by vypadal jako steh.
    const stitch = name === 'eva' && d < 44 && y < 232 ? 0 : 1;
    const parts = [
      cover(EYES[name], d, y, soft(false)) * open,
      NOSES.includes(name) ? cover(nose, d, y, soft(RIGHT.includes(name))) * stitch : 0,
      cover(CHEEKS[name], d, y, 16) * smooth((SIZE - 8 - y) / 50) * smooth((SIZE - 4 - d) / 20),
    ];
    const at = ((Math.floor(cell / COLUMNS) * SIZE + y) * CELL * COLUMNS + (cell % COLUMNS) * CELL + MARGIN + x) * 3;
    const shade = parts[2] && BLURRED.includes(name) ? average(MIDDLE - 1 - d, TOP + y, 12) / tone : null;
    parts.forEach((a, k) => { atlas[at + k] = Math.round(255 / PEAK * (1 + a * ((k === 2 && shade ? Math.min(PEAK, shade) : ratio(k === 1 && RIGHT.includes(name))) - 1))); });
  }
});
const out = fileURLToPath(new URL('../packages/character/src/face/drawn.png', import.meta.url));
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-video_size', `${CELL * COLUMNS}x${SIZE * ROWS}`, '-i', '-',
  '-update', '1', '-compression_level', '9', '-pred', 'mixed', out], { input: atlas });
console.log(out);
