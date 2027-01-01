// Tkané lemy → packages/clothes/src/prints/trim-*.png. node tools/prints/trims.mjs (potřebuje ffmpeg)
// Motivy jsou překreslené podle středověkých pásů z Cleveland Museum of Art (CC0): propletenec a úponky podle pásu
// z dalmatiky sv. Valera (1928.650), kosočtverce podle hispánských hedvábných pásů. Kanál R = vzorová nit, G = světlost vazby.
import { execFileSync } from 'node:child_process';
import { TRIMS } from '../../packages/clothes/src/trims.js';

const THREADS = 40, DOT = 4; // nití na šířku lemu, bodů na nit
const near = (x, period) => x - period * Math.round(x / period); // vzdálenost od nejbližšího opakování
// x podél lemu v násobcích šířky, y od −0,5 (kraj látky) do 0,5
const MOTIFS = {
  braid(x, y) {
    x /= 0.8;
    const wave = (shift) => 0.3 * Math.sin(Math.PI * (x + shift)), slope = Math.hypot(1, 1.18 * Math.cos(Math.PI * x));
    const a = Math.abs(y - wave(0)) / slope, b = Math.abs(y - wave(1)) / slope, over = Math.round(x) % 2 === 0;
    const [up, down] = over ? [a, b] : [b, a];
    if (up < 0.1) return up > 0.02;
    if (up < 0.14) return false;
    return (down < 0.1 && down > 0.02) || Math.hypot(near(x - 0.5, 1) * 0.8, y) < 0.085;
  },
  diamonds(x, y) {
    const d = Math.abs(near(x, 0.8)) + Math.abs(y) * 1.05, e = Math.abs(near(x - 0.4, 0.8)) + Math.abs(Math.abs(y) - 0.36);
    return d < 0.07 || (d > 0.14 && d < 0.22) || (d > 0.3 && d < 0.36) || e < 0.1;
  },
  vine(x, y) {
    const stem = Math.abs(y - 0.33 * Math.sin(Math.PI * x)) / Math.hypot(1, 1.04 * Math.cos(Math.PI * x));
    if (stem < 0.045) return true;
    const turn = Math.round(x - 0.5), side = turn % 2 === 0 ? 1 : -1, u = x - 0.5 - turn, v = y * side; // oblouk, v němž list visí dovnitř
    const leaf = (cx, cy, angle, long, wide) => {
      const c = Math.cos(angle), s = Math.sin(angle), p = (u - cx) * c + (v - cy) * s, q = (v - cy) * c - (u - cx) * s;
      return (p / long) ** 2 + (Math.abs(q) / wide) ** 1.5 < 1;
    };
    return leaf(0, -0.1, Math.PI / 2, 0.33, 0.1) || leaf(-0.17, -0.16, 2.3, 0.19, 0.085) || leaf(0.17, -0.16, 0.84, 0.19, 0.085);
  },
};
for (const [name, { length }] of Object.entries(TRIMS)) {
  const columns = Math.round(THREADS * length), w = columns * DOT, h = THREADS * DOT, out = Buffer.alloc(w * h * 3);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const column = Math.floor(i / DOT), row = Math.floor(j / DOT), y = (row + 0.5) / THREADS - 0.5, edge = 0.5 - Math.abs(y);
    const on = edge > 0.1 ? MOTIFS[name]((column + 0.5) / columns * length, y / 0.8) : edge > 0.035 && edge < 0.08;
    const across = Math.abs(j % DOT - 1.5) / 1.5, along = ((i + (row % 2) * DOT) % (2 * DOT)) / (2 * DOT);
    const shade = 1 - 0.3 * across - 0.22 * Math.abs(along * 2 - 1);
    out.set([on ? 255 : 0, Math.round(255 * shade), 0], 3 * (j * w + i));
  }
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-video_size', `${w}x${h}`, '-i', '-', '-update', '1', '-compression_level', '9',
    new URL(`../../packages/clothes/src/prints/trim-${name}.png`, import.meta.url).pathname], { input: out });
}
