// dr/*.raw → packages/character/src/face/drawn.png: tři předlohy na políčko, jedna na barevný kanál
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const w = 336, h = 492, C = 8, R = 4, SKIN = 232, S = 0.6;
const SEAM = 540; // tady v shaderu (face/drawn.js) končí nos a začínají ústa
// Čísla předloh od nuly. Šrafovaný stín se od strniště nepozná podle tvaru, hustý knír od stínu také ne.
const HATCHED = new Set([23, 30, 69]);
const DENSE = new Set([6, 9, 10, 14, 22, 27, 41, 49, 67, 77, 89]);

// Největší (sign 1) nebo nejmenší (sign −1) hodnota v kruhovém okolí.
function spread(from, radius, sign) {
  const to = new Float32Array(from.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let best = -Infinity;
    for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) {
      if (i * i + j * j > radius * radius + 1) continue;
      const a = x + i, b = y + j;
      if (a >= 0 && b >= 0 && a < w && b < h) best = Math.max(best, sign * from[b * w + a]);
    }
    to[y * w + x] = sign * best;
  }
  return to;
}

// Vržený stín pod nosem přesahuje do dílu úst. S jiným nosem by z něj zůstala useknutá skvrna, proto se odtud smaže.
// Tenké tahy (žlábek, strniště, knír) zůstanou.
function dropNoseShadow(cell, n) {
  const from = Math.round((SEAM - 8) * S), to = Math.round(612 * S), side = Math.round(100 * S);
  const inside = (x, y) => y >= from && y < to && Math.abs(x + 0.5 - w / 2) < side;
  const src = Float32Array.from(cell);
  let solid;
  if (HATCHED.has(n)) solid = spread(spread(src, 3, -1), 3, 1); // slije šrafy do plochy
  else solid = spread(spread(src, 3, 1), 3, -1); // zahladí tenké tahy
  const mask = new Uint8Array(w * h), queue = [];
  const add = (x, y) => { const k = y * w + x; if (inside(x, y) && !mask[k] && solid[k] < SKIN * 0.965) { mask[k] = 1; queue.push([x, y]); } };
  for (let x = 0; x < w; x++) add(x, from + 3);
  while (queue.length) { const [x, y] = queue.pop(); add(x + 1, y); add(x - 1, y); add(x, y + 1); add(x, y - 1); }
  const wide = spread(Float32Array.from(mask), 3, 1);
  for (let y = from; y < to; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    if (!wide[k]) continue;
    const fade = Math.min(1, Math.max(0, (y / S - SEAM + 4) / 10));
    const clean = HATCHED.has(n) || solid[k] < SKIN * 0.6 ? SKIN : Math.min(SKIN, src[k] * SKIN / solid[k]);
    cell[k] = src[k] + (Math.max(src[k], clean) - src[k]) * fade;
  }
}

const atlas = Buffer.alloc(w * C * h * R * 3, SKIN);
for (let n = 0; n < 92; n++) {
  const cell = fs.readFileSync(`dr/${n}.raw`), c = Math.floor(n / 3);
  if (!DENSE.has(n)) dropNoseShadow(cell, n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    atlas[((Math.floor(c / C) * h + y) * w * C + (c % C) * w + x) * 3 + n % 3] = Math.min(248, Math.round(cell[y * w + x] / 8) * 8);
  }
}
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-video_size', `${w * C}x${h * R}`, '-i', '-', '-update', '1', '-compression_level', '9', '-pred', 'mixed', decodeURIComponent(new URL('../../packages/character/src/face/drawn.png', import.meta.url).pathname)], { input: atlas });
