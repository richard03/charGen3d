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

// Bitmapa vlasů: jas a krytí se kreslí zvlášť do dvou pláten a spojí se až v datech textury. Plátno by jinak
// barvu průhledných míst ztratilo a na okrajích pramenů by po filtrování vznikl tmavý lem.
function hairBitmap(W, H, seed, paint) {
  const random = randomizer(seed);
  const [shade, cover] = [canvas(W, H), canvas(W, H)];
  const [gs, gc] = [shade.getContext('2d'), cover.getContext('2d')];
  gs.fillStyle = gray(118);
  gs.fillRect(0, 0, W, H);
  gc.fillStyle = '#000';
  gc.fillRect(0, 0, W, H);
  for (const g of [gs, gc]) g.lineCap = 'round';
  // Jeden vlas nebo pramen: od (x, from) dolů o length, ohne se o bend. Zužuje se a ke špičce řídne.
  // Na okrajích se kreslí znovu, aby textura dokola hlavy navazovala.
  const hair = (g, x, from, length, bend, width, tone, alpha, fade = 0.75) => {
    const steps = Math.max(4, Math.ceil(length / 24));
    for (const shift of [-W, 0, W]) {
      const at = x + shift;
      if (at < -width - Math.abs(bend) - 4 || at > W + width + Math.abs(bend) + 4) continue;
      for (let i = 0; i < steps; i++) {
        const [k0, k1] = [i / steps, (i + 1) / steps];
        const pos = (k) => [at + bend * k * k, from + length * k];
        g.strokeStyle = gray(tone, alpha * (1 - fade * k1 ** 1.6));
        g.lineWidth = Math.max(0.6, width * (1 - 0.85 * k1));
        g.beginPath();
        g.moveTo(...pos(k0));
        g.lineTo(...pos(k1));
        g.stroke();
      }
    }
  };
  paint({ random, hair, shade: gs, cover: gc, W, H });
  const [s, c] = [gs.getImageData(0, 0, W, H).data, gc.getImageData(0, 0, W, H).data];
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data.set([s[i * 4], s[i * 4 + 1], s[i * 4 + 2], c[i * 4]], i * 4);
  }
  const map = new THREE.DataTexture(data, W, H);
  Object.assign(map, {
    wrapS: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true,
  });
  return map;
}

// Hlavní textura účesu. Nad TIP je plná, pod ním se prameny rozpadají do průsvitných konečků s jednotlivými vlasy.
function drawStrands() {
  return hairBitmap(1024, 1024, 5, ({ random, hair, shade, cover, W, H }) => {
    const edge = TIP * H;
    cover.fillStyle = '#fff';
    cover.fillRect(0, 0, W, edge);
    // Krytí konečků: silné prameny, mezi nimi tenčí a nakonec jednotlivé vlasy, které přesahují nejdál.
    for (let i = 0; i < 70; i++) hair(cover, ((i + random()) / 70) * W, edge - 60, (H - edge) * (0.55 + 0.6 * random()) + 60, (random() - 0.5) * 30, 26 + 16 * random(), 255, 1, 0.55);
    for (let i = 0; i < 260; i++) hair(cover, random() * W, edge - 40, (H - edge) * (0.4 + 0.7 * random()) + 40, (random() - 0.5) * 40, 5 + 8 * random(), 255, 0.85, 0.7);
    for (let i = 0; i < 700; i++) hair(cover, random() * W, edge - 20 + random() * 60, (H - edge) * (0.3 + 0.8 * random()), (random() - 0.5) * 50, 1.2 + 1.3 * random(), 255, 0.55 + 0.4 * random(), 0.9);
    // Jas: široké stíny mezi prameny a pak tisíce jednotlivých vlasů, světlejších i tmavších.
    for (let i = 0; i < 80; i++) {
      const dark = random() < 0.5;
      hair(shade, random() * W, -100 - random() * 300, H * (0.8 + 0.7 * random()), (random() - 0.5) * 40, 18 + 34 * random(), dark ? 70 : 165, 0.22, 0.2);
    }
    for (let i = 0; i < 4200; i++) {
      const from = random() * H * 1.2 - 200;
      const tone = random() < 0.45 ? 45 + 40 * random() : 170 + 70 * random();
      hair(shade, random() * W, from, 220 + 600 * random(), (random() - 0.5) * 26, 1 + 1.6 * random(), tone, 0.12 + 0.25 * random(), 0.3);
    }
  });
}

// Kde vlasy vyrůstají z kůže: protáhlý šum, každý tah jeden vlas. Podle prahu z něj zbude víc nebo míň vlasů.
function drawRoots() {
  const W = 512;
  const random = randomizer(21);
  const c = canvas(W, W);
  const g = c.getContext('2d');
  g.fillStyle = gray(128);
  g.fillRect(0, 0, W, W);
  g.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = random() * W;
    const y = random() * W;
    const length = 30 + 120 * random();
    const bend = (random() - 0.5) * 6;
    g.strokeStyle = gray(random() * 255);
    g.lineWidth = 1 + 2 * random();
    // Kopie přes okraj, aby šum navazoval.
    for (const dx of x < 4 ? [0, W] : x > W - 4 ? [-W, 0] : [0]) for (const dy of y + length > W ? [-W, 0] : [0]) {
      g.beginPath();
      g.moveTo(x + dx, y + dy);
      g.lineTo(x + dx + bend, y + dy + length);
      g.stroke();
    }
  }
  return texture(c, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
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
export const hairTextures = () => (cached ??= { strands: drawStrands(), roots: drawRoots(), curls: drawCurls() });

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
