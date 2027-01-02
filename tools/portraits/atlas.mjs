// dr/*.raw → packages/character/src/face/drawn.png: tři předlohy na políčko, jedna na barevný kanál
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PORTRAITS } from '../../packages/character/src/face/portraits.js';
import { cleanBrow } from './brow.mjs';
import { cleanJaw } from './jaw.mjs';
import { evenNose } from './nose.mjs';

const w = 336, h = 492, C = 8, R = 4, SKIN = 232, S = 0.6;
const SEAM = 540; // tady v shaderu (face/drawn.js) končí nos a začínají ústa
// Čísla předloh od nuly. Šrafovaný stín se od strniště nepozná podle tvaru, hustý knír od stínu také ne.
const HATCHED = new Set([23, 30, 69]);
const DENSE = new Set([6, 9, 10, 14, 22, 27, 41, 49, 67, 77, 89]);
// Šrafovaný stín srostlý s obrysem chřípí: předloha → mnohoúhelník v bodech políčka, který se vymaže.
const ERASED = { 81: [[118, 276], [136, 276], [132, 288], [130.5, 296], [131, 305], [135, 311], [142, 314.5], [152, 314.5], [158, 317], [167, 318], [169, 324], [165, 345], [112, 345]],
  86: [[137, 279], [146, 262], [152, 249], [184, 249], [191, 262], [199, 279], [191, 284], [145, 284]], // obrys špičky vedený napříč hřbetem nosu
  88: [[157, 257], [181, 257], [181, 266], [157, 266]] };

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

// Tečky, zbytky strniště a šedé stíny od vlasů předlohy vypadají na jiné tváři jako špína. Zůstanou jen tahy, které něco kreslí.
// Souřadnice jsou v bodech mapy jako v shaderu: X od osy obličeje, Y od horní hrany políčka.
// tattooed: tetování na čele zůstane. Jizva ne, tu má postava vlastní (face/skin.js) a popis o ní ví.
// fringe: přes obočí předlohy padá ofina.
function clean(cell, tattooed, fringe) {
  const src = Float32Array.from(cell);
  const smooth = spread(spread(src, 5, 1), 5, -1); // plocha bez tenkých tahů
  const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // Jak dlouhý musí být samostatný tah, aby v dané části tváře zůstal. 0 = nemaže se (obočí, řasy, nos a linka rtů).
  const shortest = (X, Y) => {
    if (Y < 212) return 13;
    if (X < 225 && Y < 312) return X < 175 ? 0 : 9;
    if (X < 215 && Y < 385) return 0;
    if (Y < 540 && X < 94 && Y > 400) return 7;
    if (X < 112 && Y > 565 && Y < 640) return 0;
    if (X < 160 && Y > 480) return 13;
    return 20;
  };
  const seen = new Uint8Array(w * h), gone = new Float32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || src[start] > SKIN * 0.9) continue;
    const part = [start];
    seen[start] = 1;
    let [x0, x1, y0, y1, limit] = [w, 0, h, 0, Infinity];
    for (let i = 0; i < part.length; i++) {
      const x = part[i] % w, y = Math.floor(part[i] / w);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      limit = Math.min(limit, shortest(Math.abs(x + 0.5 - w / 2) / S, y / S));
      for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) {
        const k = b * w + a;
        if (!seen[k] && src[k] <= SKIN * 0.9) { seen[k] = 1; part.push(k); }
      }
    }
    // Na čele kreslí vrásky jen ležaté tahy a svislé nad kořenem nosu, zbytek jsou vlasy a šrafy.
    const high = (y0 + y1) / 2 / S, aside = Math.abs((x0 + x1) / 2 - w / 2) / S;
    const hair = !tattooed && high < (aside > 175 ? 205 : fringe ? 264 : 240) && y1 - y0 > 0.5 * (x1 - x0) && !(high > 150 && aside < 60);
    if (hair || Math.hypot(x1 - x0 + 1, y1 - y0 + 1) < limit) for (const k of part) gone[k] = 1;
  }
  // Šrafy a tečky na boku nosu a vedle chřípí vypadají ve stylu 2D jako šmouhy. Leží na šedém stínu, který je slévá,
  // proto se tahy hledají podle kontrastu proti němu. Hřbet, chřípí a dírky zůstanou.
  const inked = (k) => src[k] < smooth[k] * 0.85;
  seen.fill(0);
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !inked(start)) continue;
    const part = [start];
    seen[start] = 1;
    let [x0, x1, y0, y1] = [w, 0, h, 0];
    for (let i = 0; i < part.length; i++) {
      const x = part[i] % w, y = Math.floor(part[i] / w);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) {
        const k = b * w + a;
        if (!seen[k] && inked(k)) { seen[k] = 1; part.push(k); }
      }
    }
    const X = Math.abs((x0 + x1 + 1) / 2 - w / 2) / S, Y = (y0 + y1) / 2 / S;
    const flank = X > 16 && X < 92 && Y > 385 && Y < 452, beside = X > 58 && X < 112 && Y > 508 && Y < 575;
    if ((flank || beside) && Math.hypot(x1 - x0 + 1, y1 - y0 + 1) < 34 * S) for (const k of part) gone[k] = 1;
  }
  const wide = spread(gone, 2, 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, X = Math.abs(x + 0.5 - w / 2) / S, Y = y / S;
    let value = wide[k] ? Math.max(src[k], smooth[k]) : src[k];
    // Na čele a po stranách tváře zůstanou jen tenké tahy, plochy tam jsou stíny od vlasů a okraj hlavy předlohy.
    const flat = Math.max(1 - step(205, 235, Y), step(130, 190, X) * step(385, 430, Y), step(215, 245, X));
    // Šedý stín vržený vedle chřípí by se na jiné tváři utrhl od nosu. Černý zůstane, splývá s obrysem chřípí.
    const cast = step(56, 72, X) * (1 - step(110, 130, X)) * step(440, 470, Y) * step(0.35, 0.6, smooth[k] / SKIN);
    value += (Math.min(SKIN, value * SKIN / Math.max(1, smooth[k])) - value) * Math.max(flat, cast);
    cell[k] = value;
  }
}

// Vymaže mnohoúhelník, okraj zjemní na dva body.
function erase(cell, polygon) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let inside = false, near = Infinity;
    polygon.forEach(([ax, ay], i) => {
      const [bx, by] = polygon[(i + 1) % polygon.length];
      if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
      const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      near = Math.min(near, Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y));
    });
    if (inside) { const k = y * w + x; cell[k] += (Math.max(cell[k], SKIN) - cell[k]) * Math.min(1, near / 2 + 0.3); }
  }
}

const atlas = Buffer.alloc(w * C * h * R * 3, SKIN);
for (let n = 0; n < 92; n++) {
  const cell = fs.readFileSync(`dr/${n}.raw`), c = Math.floor(n / 3);
  if (!DENSE.has(n)) dropNoseShadow(cell, n);
  clean(cell, PORTRAITS[n][2].includes('t'), PORTRAITS[n][2].includes('f'));
  if (ERASED[n]) erase(cell, ERASED[n]);
  evenNose(cell, w);
  cleanBrow(cell, w, n);
  cleanJaw(cell, w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    atlas[((Math.floor(c / C) * h + y) * w * C + (c % C) * w + x) * 3 + n % 3] = Math.min(248, Math.round(cell[y * w + x] / 8) * 8);
  }
}
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-video_size', `${w * C}x${h * R}`, '-i', '-', '-update', '1', '-compression_level', '9', '-pred', 'mixed', decodeURIComponent(new URL('../../packages/character/src/face/drawn.png', import.meta.url).pathname)], { input: atlas });
