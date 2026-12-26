import * as THREE from 'three';

const { lerp } = THREE.MathUtils;

// Textury vlasů kreslené jednou při startu. Jas 0,5 znamená barvu vlasů beze změny.
// Prameny běží ve směru v (0 = kořínky, 1 = konečky). Od TIP se rozpadají do průhledných špiček.
export const TIP = 0.8;

export function randomizer(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(width, height) {
  return Object.assign(document.createElement('canvas'), { width, height });
}

function texture(c, options) {
  return Object.assign(new THREE.CanvasTexture(c), { flipY: false, anisotropy: 8, ...options });
}

const gray = (v, a = 1) => `rgba(${Math.round(v)},${Math.round(v)},${Math.round(v)},${a})`;

function drawStrands() {
  const W = 512;
  const H = 512;
  const random = randomizer(5);
  const c = canvas(W, H);
  const g = c.getContext('2d');
  // Pramen jako zúžený klín s mírným ohybem; na okrajích se kreslí znovu, aby textura navazovala.
  const lock = (x, from, to, width, bend, style) => {
    for (const shift of [-W, 0, W]) {
      const at = x + shift;
      if (at < -width - Math.abs(bend) || at > W + width + Math.abs(bend)) continue;
      const mid = (from + to) / 2;
      g.fillStyle = style;
      g.beginPath();
      g.moveTo(at - width / 2, from);
      g.quadraticCurveTo(at - width / 2 + bend, mid, at + bend, to);
      g.quadraticCurveTo(at + width / 2 + bend, mid, at + width / 2, from);
      g.fill();
    }
  };
  const edge = TIP * H;
  g.fillStyle = gray(112);
  g.fillRect(0, 0, W, edge + 4);
  // Konečky: silné prameny, mezi nimi tenké.
  for (let i = 0; i < 46; i++) lock(((i + random()) / 46) * W, edge - 40, edge + (H - edge) * (0.45 + 0.5 * random()), 15 + 12 * random(), (random() - 0.5) * 16, gray(95 + 40 * random()));
  for (let i = 0; i < 110; i++) lock(random() * W, edge - 30, edge + (H - edge) * (0.3 + 0.69 * random()), 3 + 5 * random(), (random() - 0.5) * 24, gray(100 + 60 * random()));
  // Kresba pramenů jen tam, kde už vlasy jsou.
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 60; i++) {
    const dark = random() < 0.5;
    lock(random() * W, -60 - random() * 200, H * (0.5 + 0.6 * random()), 10 + 22 * random(), (random() - 0.5) * 30, gray(dark ? 62 : 158, 0.3));
  }
  for (let i = 0; i < 900; i++) {
    const from = random() * H * 1.1 - 120;
    const tone = random() < 0.45 ? 40 : 190 + 40 * random();
    lock(random() * W, from, from + 130 + 330 * random(), 1.2 + 2.6 * random(), (random() - 0.5) * 18, gray(tone, 0.14 + 0.22 * random()));
  }
  return texture(c, { wrapS: THREE.RepeatWrapping });
}

// Drobné kudrlinky, opakují se oběma směry. Jas zároveň říká, jak vysoko kudrlinka vyčnívá.
function drawCurls() {
  const W = 256;
  const random = randomizer(9);
  const c = canvas(W, W);
  const g = c.getContext('2d');
  g.fillStyle = gray(48);
  g.fillRect(0, 0, W, W);
  g.lineCap = 'round';
  const total = 620;
  for (let i = 0; i < total; i++) {
    const x = random() * W;
    const y = random() * W;
    const r = 5 + 8 * random();
    const start = random() * Math.PI * 2;
    const sweep = 2 + 3.2 * random();
    const tone = 60 + (120 * i) / total + 30 * random();
    for (const dx of [-W, 0, W]) for (const dy of [-W, 0, W]) {
      if (x + dx < -16 || x + dx > W + 16 || y + dy < -16 || y + dy > W + 16) continue;
      for (const [width, v] of [[5.5, tone * 0.45], [3, tone], [1.1, Math.min(255, tone * 1.35)]]) {
        g.strokeStyle = gray(v, 0.9);
        g.lineWidth = width;
        g.beginPath();
        g.arc(x + dx, y + dy, r, start, start + sweep);
        g.stroke();
      }
    }
  }
  return texture(c, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
}

let cached = null;
export const hairTextures = () => (cached ??= { strands: drawStrands(), curls: drawCurls() });

// --- obočí ---
// Kreslí se po chloupcích do čelního výřezu pravé půlky obličeje, levá je zrcadlová.
// Výřez v metrech: do strany od osy obličeje, nahoru nad očima.
export const BROW_AREA = { width: 0.066, low: 0.002, high: 0.04 };

export function drawBrow(brow, color, browLine) {
  const empty = brow.thick <= 0.01;
  const W = empty ? 1 : 384;
  const H = empty ? 1 : 224;
  const c = canvas(W, H);
  const map = texture(c, { colorSpace: THREE.SRGBColorSpace });
  if (empty) {
    browLine?.fill(20); // bez obočí použijeme běžnou výšku v mm
    return map;
  }
  const g = c.getContext('2d');
  const random = randomizer(31);
  const { width, low, high } = BROW_AREA;
  const X = (x) => (x / width) * W;
  const Y = (u) => ((u - low) / (high - low)) * H;
  const start = lerp(0.0125, 0.0005, brow.join);
  const end = lerp(0.04, 0.058, brow.length);
  const height = lerp(0.0022, 0.0135, brow.thick);
  // Osa obočí: zvedá se k vrcholu ve dvou třetinách a pak klesá. U zalomeného je vrchol ostrý.
  const peak = 0.64;
  const axis = (k) => {
    const round = k < peak ? Math.sin((k / peak) * Math.PI / 2) : Math.cos(((k - peak) / (1 - peak)) * Math.PI / 2);
    const sharp = k < peak ? k / peak : 1 - (k - peak) / (1 - peak);
    return 0.0165 + height * 0.15 + lerp(round, sharp, brow.angle) * lerp(0.0005, 0.0105, brow.arch) - k * lerp(0.001, 0.0035, brow.arch);
  };
  if (browLine) {
    for (let i = 0; i < browLine.length; i++) {
      const x = width * i / (browLine.length - 1);
      browLine[i] = 1000 * axis(Math.max(0, Math.min(1, (x - start) / (end - start))));
    }
  }
  const thickness = (k) => height * Math.min(1, 0.55 + k * 2.2) * (1 - 0.8 * Math.max(0, (k - 0.5) / 0.5) ** 1.3);
  g.lineCap = 'round';
  const hairs = Math.round(lerp(160, 900, brow.density) * (0.5 + brow.thick));
  for (let i = 0; i < hairs; i++) {
    const k = random() ** 0.9;
    const across = random() - 0.5;
    const x = lerp(start, end, k);
    const u = axis(k) + across * thickness(k);
    // U kořene nosu rostou chloupky vzhůru, dál se kladou do strany.
    const turn = lerp(1.25, -0.35, Math.min(1, k * 1.5)) - across * 0.9 + (random() - 0.5) * 0.4;
    const length = lerp(0.0035, 0.0062, random()) * lerp(0.8, 1.25, brow.thick) * (k > 0.85 ? 0.7 : 1);
    const [r, gr, b] = new THREE.Color(color).multiplyScalar(0.5 + 0.35 * random()).getStyle().match(/\d+/g);
    g.strokeStyle = `rgba(${r},${gr},${b},${lerp(0.35, 0.8, brow.density)})`;
    g.lineWidth = lerp(1.3, 2.6, random());
    g.beginPath();
    g.moveTo(X(x), Y(u));
    g.quadraticCurveTo(X(x + Math.cos(turn) * length * 0.6), Y(u + Math.sin(turn) * length * 0.6),
      X(x + Math.cos(turn - 0.35) * length), Y(u + Math.sin(turn - 0.35) * length));
    g.stroke();
  }
  return map;
}
