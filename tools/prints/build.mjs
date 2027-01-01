// Vzory látek a kůže: barevné fotky textur → packages/clothes/src/prints/*.jpg, šedé obrázky 512 × 512.
// node tools/prints/build.mjs <složka se staženými texturami>  (potřebuje ffmpeg)
// Zdroje mají licenci CC0. Z ambientCG je to soubor <název>_1K-JPG_Color.jpg, z Poly Haven mapa Diffuse 1K.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { SIZE, STRONGEST } from '../../packages/clothes/src/prints.js';

// gain = jak silný je vzor proti fotce; záporný prohodí světlé a tmavé. Prošívání je tak vidět i ve stylu 2D.
const SOURCES = {
  check: ['Fabric054', 0.8], // https://ambientcg.com/a/Fabric054
  stripes: ['Fabric071', 0.55], // https://ambientcg.com/a/Fabric071
  ornament: ['floral_jacquard', 1.2], // https://polyhaven.com/a/floral_jacquard
  quilted: ['Leather034C', -2.2], // https://ambientcg.com/a/Leather034C
  worn: ['Leather033A', 0.8], // https://ambientcg.com/a/Leather033A
};
const folder = process.argv[2];
if (!folder) throw new Error('Chybí složka se staženými texturami.');
const linear = (v) => (v / 255) ** 2.2;
for (const [name, [file, gain]] of Object.entries(SOURCES)) {
  const rgb = execFileSync('ffmpeg', ['-v', 'error', '-i', join(folder, `${file}.jpg`), '-vf', `scale=${SIZE}:${SIZE}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e8 });
  const light = Float64Array.from({ length: SIZE * SIZE }, (_, i) => 0.3 * linear(rgb[3 * i]) + 0.59 * linear(rgb[3 * i + 1]) + 0.11 * linear(rgb[3 * i + 2]) + 0.002);
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const middle = mean(light), ratio = light.map((v) => (v / middle) ** gain);
  const level = mean(ratio); // barvu kusu určuje postava, vzor ji v průměru nemění
  // Uložená je odmocnina poměru k barvě kusu, aby měly tmavé tóny dost stupňů.
  const out = Buffer.from(ratio.map((v) => 255 * Math.sqrt(Math.min(1, v / level / STRONGEST))));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-video_size', `${SIZE}x${SIZE}`, '-i', '-', '-update', '1', '-q:v', '4',
    new URL(`../../packages/clothes/src/prints/${name}.jpg`, import.meta.url).pathname], { input: out });
}
