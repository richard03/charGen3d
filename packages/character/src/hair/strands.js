// Vlasy a vousy po pramenech. Každý pramen je úzký průsvitný pásek, který vyroste z kůže, jde ve směru česání
// a leží na vlasech, jež vyrůstají dál po směru. Pod vlasovou linií nebo čelistí visí dolů. Pod prameny
// zůstává tenký tmavý plášť (hair.js), aby v mezerách neprosvítala kůže.
import * as THREE from 'three';
import { beardLength, hairLength } from './styles.js';
import { curve } from './surface.js';
import { TIP, randomizer } from './textures.js';
import { BALD_EDGE, JAWLINE, LIPS, THIN, TONSURE, TOP_LINE, azimuth, beardAreas, beardDistance, bump, fadeAt, isFade, mouthGap, scalpLine, scalpMask, thinLine } from './areas.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const WHORL = [0.012, 0.118, -0.018]; // vír na temeni, ze kterého se vlasy rozbíhají (klidové souřadnice)
const DOWN = vec(0, -1, 0);
const ORIGIN = vec();

// Vede pramen z místa na kůži. flow(q, d, p) nastaví směr česání d v klidovém místě q (p je skutečná poloha), gap(k) vrátí odstup od kůže v metrech,
// falls(q) řekne, kde pramen opouští hlavu a visí, stop(q, u, s) ho ukončí. Vrací body { p, n, q, hang }.
const q0 = [0, 0, 0];
const r0 = [0];
/**
 * @param {any} h
 * @param {any} start
 * @param {any} options
 */
function lay(h, start, { flow, gap, length, step, falls, stop, side, guard = false }) {
  const { surface } = h;
  const s = surface.scale;
  const p = start.clone();
  const d = vec();
  const n = vec();
  const want = vec();
  const points = [];
  const steps = Math.max(2, Math.round(length / step));
  let hang = false;
  for (let i = 0; i <= steps; i++) {
    n.subVectors(p, surface.center);
    surface.sample(surface.rest, 3, n, q0);
    n.normalize();
    const u = (p.y - surface.eye.y) / s;
    const travelled = i * step;
    if (i > 1 && stop?.(q0, u, travelled, p)) break;
    const g = gap(i / steps, travelled);
    if (!hang && i && falls(q0)) hang = true;
    if (hang) {
      surface.collide(p, g * s, side);
      if (guard && u < 0.055 && u > -0.13 && p.z > surface.center.z) {
        // Obličej zůstává volný: prameny před ušima se drží na jeho okraji.
        const free = 0.071 * s * smoothstep(p.z - surface.center.z, 0, 0.03 * s) * (1 - 0.35 * smoothstep(-u, 0.04, 0.12));
        if (Math.abs(p.x - surface.center.x) < free) p.x = surface.center.x + Math.sign(start.x - surface.center.x || 1) * free;
      }
    } else {
      // Na hlavě se drží přesně v odstupu od kůže, takže se vrstvy nemohou zabořit.
      p.copy(surface.center).addScaledVector(n, surface.sample(surface.radius, 1, n, r0)[0] + g * s);
    }
    points.push({ p: p.clone(), n: n.clone(), u, hang, x: q0[0], y: q0[1], z: q0[2] });
    if (hang) {
      d.lerp(DOWN, 0.5).normalize();
    } else {
      want.set(0, 0, 0);
      flow(q0, want, p);
      want.addScaledVector(n, -want.dot(n));
      if (want.lengthSq() < 1e-8) want.copy(d);
      want.normalize();
      if (i) d.addScaledVector(n, -d.dot(n)).normalize().lerp(want, 0.55).normalize();
      else d.copy(want);
    }
    p.addScaledVector(d, step * s);
  }
  return points;
}

// Pásek podél bodů. Normály míří ven z hlavy a jsou napříč trochu vyklenuté, takže pramen vypadá oblý
// a celý účes se stínuje jako jeden objem, ne jako hromada plochých pásků.
function ribbon(h, points, { width, tone, spine, shell = 2, u, tilt = 0, swayOf = null, flat = false, blunt = 0, smooth = 0, coil = false, fuzz = false, hug = false }) {
  if (points.length < 3) return;
  const { builder } = h;
  const last = points.length - 1;
  const t = vec();
  const side = vec();
  const start = builder.count;
  points.forEach(({ p, n: out, light, grow }, i) => {
    // Pod čelistí a na zátylku míří kůže k zemi a prameny by zčernaly; visící vlasy ale mají líc ven.
    const n = out.y < 0 ? out.clone().setY(out.y * 0.25).normalize() : out;
    t.subVectors(points[Math.min(last, i + 1)].p, points[Math.max(0, i - 1)].p).normalize();
    side.crossVectors(t, n).normalize().multiplyScalar(Math.cos(tilt)).addScaledVector(n, Math.sin(tilt));
    const k = i / last;
    const half = width * (1 - lerp(0.8, 0.15, blunt) * k ** 2.5); // blunt: rovně zastřižený konec
    const shade = tone * lerp(0.72, 1, smoothstep(k, 0, 0.3)) * lerp(1, 1.07, k);
    for (const across of [-1, 1]) {
      const at = p.clone().addScaledVector(side, across * half);
      builder.vertex(at, u + across * half * 3, flat ? k * TIP : k * lerp(1, TIP, blunt), h.hairColor, shade, swayOf?.(points[i]) ? 0 : spine(at), swayOf?.(points[i]) ?? 0, 0, shell, 0, across, 0.35 + k * 5, side.clone().multiplyScalar(across * half).add(grow ?? ORIGIN));
      builder.normal.set(builder.count - 1, (light ?? n).clone().addScaledVector(side, across * (light ? 0.3 : lerp(0.55, 0.12, smooth))).normalize()); // light: kam je pramen přivrácený světlu, když stojí nebo je pootočený
    }
  });
  builder.grid({ from: start, rows: last + 1, cols: 2, coil, fuzz, hug }); // lícem ven, jinak by se normály otočily do hlavy
}

// Vlny a kudrny: pramen se vine kolem své dráhy, u kořínku ještě rovně.
function wind(points, curl, random, s) {
  if (curl < 0.05) return points;
  const size = lerp(0.002, 0.008, Math.min(1, curl)) * s * (0.7 + 0.6 * random());
  const turns = lerp(17, 34, curl) * 2 * Math.PI * (0.85 + 0.3 * random()) / s;
  const phase = random() * 6.28;
  const t = vec();
  const side = vec();
  let along = 0;
  const from = points.map(({ p }) => p.clone());
  return points.map((point, i) => {
    if (i) along += from[i].distanceTo(from[i - 1]);
    t.subVectors(from[Math.min(from.length - 1, i + 1)], from[Math.max(0, i - 1)]).normalize();
    side.crossVectors(t, point.n).normalize();
    const a = phase + along * turns * 0.5;
    const grow = size * smoothstep(along, 0, 0.03 * s);
    point.p.addScaledVector(side, Math.sin(a) * grow).addScaledVector(point.n, (Math.cos(a) * 0.5 + 0.5) * grow * curl);
    return point;
  });
}

const APART = 0.07; // m, o kolik se smí do stran rozcházet konce pramenů, které se slepí
// Přikloní pramen k nejbližšímu vůdčímu, nebo z něj vůdčí udělá. Kudrny má celá skupina společné.
function lead(leaders, points, { kind, radius, gather, curl, random, s }) {
  const root = points[0].p;
  const tip = points.at(-1).p;
  let leader = null;
  let least = radius;
  for (const other of leaders) {
    if (other.kind !== kind) continue;
    const d = other.root.distanceTo(root);
    // U pěšinky rostou těsně vedle sebe prameny, které padají na opačné strany. Přikloněný by prošel hlavou a krkem.
    const end = other.path.at(-1);
    if (d < least && Math.hypot(end.x - tip.x, end.z - tip.z) < APART * s) [leader, least] = [other, d];
  }
  if (!leader) {
    const path = points.map(({ p }) => p.clone());
    wind(points, curl, random, s);
    leaders.push({ kind, root: root.clone(), path, shift: points.map(({ p }, i) => p.clone().sub(path[i])) });
    return;
  }
  const last = points.length - 1;
  const end = leader.path.length - 1;
  points.forEach(({ p }, i) => {
    const k = i / last;
    const at = k * end;
    const j = Math.min(end - 1, Math.floor(at));
    p.lerp(vec().lerpVectors(leader.path[j], leader.path[j + 1], at - j), gather * k ** 1.3);
    p.add(vec().lerpVectors(leader.shift[j], leader.shift[j + 1], at - j));
  });
}

// Volné pramínky u spánků: několik tenkých chomáčků, které vypadly z účesu a visí podél tváře.
export function growWisps(h, hair, length) {
  const { surface } = h;
  const s = surface.scale;
  const random = randomizer(29);
  const spine = h.spineWeight();
  const locks = Math.round(2 + 7 * hair.wisps);
  for (let i = 0; i < locks; i++) {
    const sign = i % 2 ? 1 : -1;
    const phi = sign * lerp(0.62, 1.12, random());
    const long = Math.min(length * 0.8, lerp(0.07, 0.17, random()));
    const curl = Math.max(hair.curl, 0.15 + 0.3 * random());
    const out = (random() - 0.2) * 0.012;
    const lean = random() * 0.5;
    const phase = random() * 6.28;
    const count = i < 2 ? 9 : 4;
    for (let j = 0; j < count; j++) {
      const a = phi + (random() - 0.5) * 0.12;
      const { p } = h.spot(a, h.rowAt(a, scalpLine(hair, a) + 0.004 + 0.012 * random()));
      const points = lay(h, p, {
        length: long * (0.85 + 0.2 * random()), step: 0.012, side: 1, guard: true,
        flow: (c, d) => d.set(sign * 0.6, -1, 0.3 - lean),
        gap: (k) => 0.004 + 0.012 * Math.sin(Math.min(1, k * 1.6) * 1.6),
        falls: (c) => c[1] < scalpLine(hair, a) - 0.004,
      });
      if (points.length < 4) continue;
      const top = points[0].u;
      points.forEach((point, k) => {
        const t = k / (points.length - 1);
        const wave = Math.sin(phase + t * long * lerp(45, 90, curl)) * 0.006 * curl * 2 * t;
        point.p.x += (wave + sign * out * t + (random() - 0.5) * 0.0015) * s;
        point.p.z += wave * 0.6 * s;
      });
      ribbon(h, points, {
        width: 0.0021 * (0.6 + 0.6 * random()) * s, tone: 0.8 + 0.25 * random(), spine, u: random(), tilt: (random() - 0.5) * 0.7, shell: 3,
        swayOf: ({ hang, u }) => (hang ? clamp((top - u) * 1.6, 0.001, 0.6) : 0),
      });
    }
  }
}

// Konce pramenů trčící z rozcuchaného drdolu.
export function looseEnds(h, p, n, radius, messy) {
  const random = randomizer(83);
  const x = vec(1, 0, 0).addScaledVector(n, -n.x).normalize();
  const y = vec().crossVectors(n, x);
  for (let i = 0, count = Math.round(10 + 26 * messy); i < count; i++) {
    const a = random() * 6.28;
    const out = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a)).addScaledVector(n, 0.5 * random()).normalize();
    const side = vec().crossVectors(out, n).normalize().multiplyScalar(random() - 0.5);
    const long = radius * lerp(0.5, 1.1, random()) * (0.6 + messy);
    const points = Array.from({ length: 6 }, (_, k) => {
      const t = k / 5;
      return { p: p.clone().addScaledVector(out, radius * 0.8 + long * t).addScaledVector(side, long * t * t).addScaledVector(DOWN, long * 0.35 * t * t), n: n.clone() };
    });
    ribbon(h, points, { width: radius * 0.05 * (0.6 + random()), tone: 0.8 + 0.3 * random(), spine: () => 0, u: random(), tilt: random() * 3, shell: 2 });
  }
}

// Vyhladí visící část: kde se pramen svezl po čelisti nebo rameni, by zůstal zlom.
function soften(points) {
  for (let pass = 0; pass < 12; pass++) for (let i = 1; i + 1 < points.length; i++) {
    if (!points[i].hang) continue;
    for (const axis of ['x', 'z']) points[i].p[axis] = 0.5 * points[i].p[axis] + 0.25 * (points[i - 1].p[axis] + points[i + 1].p[axis]);
  }
}

// Vlasy střižené nad rameny se u konečků stáčejí ke krku, jinak by visely jako závěs.
export const tucked = (length) => 0.3 * (1 - smoothstep(length, 0.21, 0.31));
function tuck(h, points, level, length) {
  const amount = tucked(length);
  const edge = points.find((point) => point.hang)?.u;
  if (!amount || edge === undefined) return;
  const { center, scale } = h.surface;
  for (const point of points) {
    if (!point.hang) continue;
    // Přední prameny visí před čelistí: stočené dovnitř by jí prošly.
    const aside = 1 - smoothstep((point.p.z - center.z) / scale, -0.01, 0.03);
    const k = amount * aside * clamp((edge - point.u) / Math.max(0.04, edge - level), 0, 1) ** 2;
    const away = Math.hypot(point.p.x - center.x, point.p.z - center.z);
    const shrink = Math.max(0.062 * scale, away * (1 - k)) / Math.max(away, 0.062 * scale);
    point.p.x = center.x + (point.p.x - center.x) * shrink;
    if (point.p.z < center.z + 0.02 * scale) point.p.z = center.z + (point.p.z - center.z) * shrink;
  }
}

// Zastřihne pramen přesně ve výšce level. Bez toho by každý končil o kus jinde, podle toho, kam mu vyšel krok.
function cutAt(points, level, surface) {
  const i = points.findIndex(({ u }, k) => k > 0 && u < level);
  if (i < 0) return;
  const [a, b] = [points[i - 1], points[i]];
  b.p.lerpVectors(a.p, b.p, clamp((a.u - level) / (a.u - b.u || 1), 0.02, 1));
  b.u = (b.p.y - surface.eye.y) / surface.scale;
  points.length = i + 1;
}

// Zmenší počet bodů pramene, začátek a konec zůstanou.
function thin(points, count) {
  if (points.length <= count + 1) return points;
  return Array.from({ length: count + 1 }, (_, i) => points[Math.round((i * (points.length - 1)) / count)]);
}

// Směr česání v klidovém místě q.
function combing(hair, part) {
  const parted = part !== undefined;
  const long = hair.length > 0.45;
  const behind = smoothstep(hair.behind ?? 0, 0, 0.4);
  return (q, d) => {
    const [x, y, z] = q;
    const top = smoothstep(y, 0.062, 0.1);
    // Přirozený růst: od víru na všechny strany, tedy vpředu dopředu, po stranách a vzadu dolů.
    d.set(x - WHORL[0], y - WHORL[1], z - WHORL[2]).normalize();
    if (hair.comb === 'back') {
      const nape = smoothstep(-z, 0.02, 0.08);
      d.set(x * 3 * (1 - top), -0.75 * (1 - top) - nape * 0.9, -1 + 0.8 * nape);
    } else if (hair.comb === 'side' && !hair.fringe) {
      const front = smoothstep(z, -0.03, 0.05);
      if (parted) d.lerp(vec(Math.sign(x - part || 1), -0.35 * (1 - top), hair.length > 0.45 ? -0.55 : -0.18).normalize(), Math.max(0.25, top) * lerp(0.35, 0.95, front));
      else d.lerp(vec(0.85, 0, 0.5), top * front * 0.75); // obyčejný sestřih je sčesaný trochu na bok
      if (hair.length > 0.45) d.z -= 0.35 * (1 - top) * smoothstep(z, 0, 0.06); // delší vlasy jdou za uši
    } else if (parted && hair.fringe && z < 0.05) d.x += Math.sign(x - part || 1) * 0.6 * top;
    if (y < 0.05) d.y -= 0.6;
    if (long) {
      // Dlouhé vlasy jdou podél čela ke spánku a teprve tam padají, obličej zůstává volný.
      const phi = Math.atan2(x, z - 0.045);
      const brow = (1 - smoothstep(y - scalpLine(hair, phi), 0.004, 0.04)) * (1 - smoothstep(Math.abs(phi), 0.9, 1.05));
      d.lerp(vec(Math.sign(x - (part ?? 0) || 1), 0.12, -0.75).normalize(), brow);
      // Za uši: od spánku jdou vlasy nad uchem dozadu a padají až za ním.
      if (behind) {
        const az = Math.abs(phi);
        const over = behind * smoothstep(az, 0.45, 0.8) * (1 - smoothstep(az, 1.8, 2)) * (1 - smoothstep(y, 0.06, 0.11));
        d.lerp(vec(0, y < scalpLine(hair, phi) + 0.014 ? 0.25 : -0.35, -1).normalize(), over);
      }
    }
  };
}

// Temeno volných vlasů: u víru prameny teprve začínají a leží u kůže, dál se vrší. Bez podložení by hlava
// za ofinou byla seříznutá. crownFill (0–1) říká, kde na hlavě (klidové souřadnice) objem přibude, crownLift kolik ho tam je.
export const crownFill = (/** @type {number[]} */ [, y, z]) => smoothstep(y, 0.035, 0.085) * (1 - smoothstep(z, 0.0, 0.05));
export const crownLift = (hair, loose, body) => (loose && hair.tie === 'none' && !['balding', 'tonsure'].includes(hair.crown) ? 0.75 * body : 0);

// Rovné učesané vlasy: prameny leží vedle sebe a končí ve stejné výšce, 0 = vlnité nebo rozcuchané. Jen pro volné vlasy.
export const sleekness = (hair, loose) => (loose ? (1 - smoothstep(hair.curl, 0, 0.2)) * (1 - smoothstep(hair.messy, 0.15, 0.55)) : 0);

// Vlasy na hlavě. options: length (m), part, loose, bottom (výška střihu), body (tloušťka účesu), knots (místa uzlů), nape (výška vlasů na zátylku).
export function growStrands(h, hair, { length, part, loose, bottom, body, knots, nape = null }) {
  const { surface } = h;
  const s = surface.scale;
  const random = randomizer(41);
  const tie = hair.tie;
  const tied = tie !== 'none';
  const half = tie === 'half';
  const comb = combing(half ? { ...hair, comb: 'side' } : hair, part);
  const top = (q) => smoothstep(q.y, curve(TOP_LINE, azimuth(q.x, q.z)) - 0.04, curve(TOP_LINE, azimuth(q.x, q.z)) + 0.03);
  const shaved = hair.sides <= 0.02;
  const spine = h.spineWeight();
  const hanging = loose || nape !== null;
  const curls = hair.curl > 0.2;
  const count = Math.round((tied && !half ? 1500 : hanging ? 1500 : 3000) * lerp(0.8, 1.15, hair.volume) * (1 - 0.35 * (hair.thinning ?? 0)));
  // Rozpuštěné vlasy mají na temeni navíc krátké prameny. Dlouhým při menším počtu článků zbudou na hlavě rovné úseky,
  // které se zaříznou pod plášť, a temeno by bylo hladké.
  const filled = crownLift(hair, loose, body);
  const sleek = sleekness(hair, loose);
  const crown = loose && !tied ? Math.round(count * 0.4) : 0;
  // Rozcuchané a vlnité vlasy se slepují do pramenů: každý vlas se ke konci přikloní k vůdčímu ve svém okolí.
  const gather = 0.92 * smoothstep(hair.messy + hair.curl, 0.2, 0.55);
  const leaders = [];
  const fallsFrom = lerp(0.75, 1.82, smoothstep(hair.behind ?? 0, 0, 0.4));
  for (let i = 0; i < count + crown; i++) {
    const phi = (random() * 2 - 1) * Math.PI;
    const az = Math.abs(phi);
    const line = scalpLine(hair, phi);
    const short = i >= count;
    // Rovnoměrně po kůži, na temeni hustěji: odtud se vlasy jen rozbíhají a nic by ho nepřekrylo.
    const row = h.rowAt(phi, short ? Math.max(line, 0.03) : line) * (i % 7 ? Math.sqrt(random()) : 0.35 * random());
    const { p: root, q } = h.spot(phi, row);
    const seed = random();
    const rank = random();
    if (scalpMask(hair, q.x, q.y, q.z) < 0.15 + 0.7 * seed) continue;
    const high = isFade(hair) ? smoothstep(q.y, curve(TOP_LINE, az) - 0.02, curve(TOP_LINE, az) + 0.045) : top(q);
    if (shaved && q.y < curve(TOP_LINE, az) + 0.004 * (seed - 0.5)) continue;
    const left = fadeAt(hair, phi, q.y);
    if (left < 0.95 && random() > smoothstep(left, 0.55, 0.95)) continue; // níž zbývá jen strniště namalované na kůži
    if (random() < (hair.thinning ?? 0) * 0.6 * high) continue;

    const knot = tied && (!half || q.y > 0.045)
      ? knots.reduce((best, k) => (!best || k.p.distanceToSquared(root) < best.p.distanceToSquared(root) ? k : best), null) : null;
    const ring = tie === 'crownbraid';
    // Přitažené vlasy tvoří krátké prameny, které se překrývají po celé hlavě. Pramen vedený od čela až k uzlu by se
    // při menším počtu článků zařízl pod plášť a vidět by byl jen konec. Těsně u uzlu by se začátky vršily.
    if (knot && random() > smoothstep(knot.p.distanceTo(root) / s, 0.012, 0.06)) continue;
    let near = 1; // 0 = u uzlu, kde se prameny sbíhají a přitisknou
    const free = !short && !knot && !ring && (loose || (nape !== null && az > 1.75 && q.y < 0.05));
    const fringe = hair.fringe > 0 && az < 0.72 && q.z > 0.035 && !knot && !ring && !short;
    // Boky se k vlasové linii zkracují plynule, vršek má plnou délku.
    const fade = lerp(hair.sides * lerp(0.35, 1.1, smoothstep(q.y - line, 0, 0.09)), 1, high);
    const jitter = 1 + (random() - 0.5) * (0.25 + 0.6 * hair.messy);
    let reach = knot || ring || short ? lerp(0.05, 0.09, random()) : free ? 1.3 : Math.max(0.005 + 0.004 * left, length * fade * jitter * lerp(0.3, 1, left));
    if (fringe) reach = Math.max(reach, 0.12);
    const level = fringe ? lerp(0.058, 0.026, hair.fringe) + (random() - 0.5) * (0.008 + 0.02 * hair.messy) * (1 - 0.9 * sleek) + 0.012 * smoothstep(az, 0.45, 0.72) * (1 - sleek)
      : (loose ? bottom : nape ?? 0) + (random() - 0.35) * (0.02 + 0.08 * hair.messy) * (1 - 0.85 * sleek) + (hair.fringe && loose ? 0.16 * hair.messy * high * random() : 0);
    if (free && !fringe && (q.y < level + 0.012 || (az > 1.7 && q.y < 0.005))) continue; // pod hranou střihu, nebo schované pod padajícími vlasy
    // Kolik smí krátké vlasy přesáhnout přes vlasovou linii.
    const over = 0.002 + (az > 0.8 ? 0.006 + 0.45 * Math.max(0, reach - 0.02) : 0.25 * Math.max(0, reach - 0.035)) * (hair.crown === 'full' ? 1 : 0.5);
    const lift = knot || ring || short ? 0.0022 + body * 0.2 : free ? 0.005 + body * 0.8 : (hair.crown === 'receding' ? lerp(0.35, 1, smoothstep(q.y - line, 0, 0.025)) : 1) * Math.min(reach * 0.42, body * lerp(Math.max(0.3, hair.sides), 1, high));
    // Vyčesané čelo: prameny u linie nejdřív stoupají, pak se kladou dozadu.
    const rim = hair.crown === 'balding' ? curve(BALD_EDGE, az) - q.y : hair.crown === 'tonsure' ? TONSURE - q.y : 1; // u lysiny vlasy přiléhají
    const raise = hair.comb === 'back' && !knot && !ring && !short ? Math.min(length, 0.075) * 0.26 * hair.volume * smoothstep(q.z, 0.03, 0.1) * high : 0;
    const wild = hair.messy * 0.8 * (1 - 0.9 * sleek);
    const turn = vec(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(short ? wild * 0.4 : wild);
    const depth = lerp(0.22 + 0.88 * rank, 0.42 + 0.3 * rank, sleek);
    const points = lay(h, root, {
      length: reach,
      step: knot || ring || short ? reach / 6 : free || fringe ? 0.014 : Math.max(0.003, reach / 7),
      side: az < 1.8 && !(hair.behind > 0.2) ? 1 : -1, // za ušima padají vlasy na záda
      guard: free,
      flow: knot ? (c, d, p) => {
        d.subVectors(knot.p, p);
        near = smoothstep(d.length() / s, 0.02, 0.07);
        if (tie === 'sidebraid' && c[2] > -0.02) d.set(c[0] * 0.5, -0.3, -1); // cop přes rameno: vlasy jdou nejdřív od čela dozadu
      }
        : ring ? (c, d) => d.set(0, Math.sign(0.078 - c[1]), 0)
          : (c, d) => { if (fringe) d.set((c[0] - (part ?? 0) * 0.5) * 3, -1, 0.6); else comb(c, d); d.add(turn); },
      gap: (k, far) => 0.0006 + lerp(0.25, 1, smoothstep(rim + far * 0.6, 0, 0.035)) * (knot || ring || short ? (short ? body * lerp(0.5, 0.64, smoothstep(az, 0.7, 1.4)) + filled * crownFill(q0) + 0.0022 * depth : body * 0.42 + lift * depth) * smoothstep(far, 0, 0.014) * lerp(0.6, 1, near) * (1 - 0.35 * smoothstep(k, 0.6, 1)) // nad pláštěm po celé délce
        : (lift * depth + (free ? filled * crownFill(q0) : 0) + raise * (0.5 + 0.5 * depth)) * smoothstep(far, 0, free ? 0.05 : reach * 0.35) * (free ? 1 : 1 - 0.35 * smoothstep(k, 0.6, 1))
          + wild * 0.004 * seed * k)
        + (free && far > 0.02 ? 0.01 * bump(Math.atan2(Math.abs(q0[0]), q0[2] - 0.045) - 1.6, 0.3) * bump(q0[1] + 0.012, 0.035) : 0), // přes ucho
      falls: (c) => free && c[1] < Math.max(0.014, scalpLine(hair, Math.atan2(c[0], c[2] - 0.045)) + 0.012) && Math.atan2(Math.abs(c[0]), c[2] - 0.045) > fallsFrom,
      stop: (c, u, far, p) => {
        if (knot) return p.distanceTo(knot.p) < 0.016 * s;
        if (ring) return Math.abs(c[1] - 0.078) < 0.012;
        if (free || fringe) return u < level - (fringe && sleek > 0.5 ? 0.015 : 0);
        return c[1] < scalpLine(hair, Math.atan2(c[0], c[2] - 0.045)) - over;
      },
    });
    if (fringe && sleek > 0.5) cutAt(points, level, surface);
    if (points.length < 3) continue;
    if (free) { soften(points); tuck(h, points, level, length); }
    const moving = free && points.some((point) => point.hang);
    const edgeOf = moving ? points.find((point) => point.hang).u : 0;
    if (gather && !knot && !ring && !short) lead(leaders, points, { kind: Number(Boolean(free)) + 2 * Number(Boolean(fringe)), radius: (free ? 0.02 : 0.013) * s, gather, curl: hair.curl, random, s });
    else wind(points, hair.curl, random, s);
    ribbon(h, thin(points, moving ? (curls ? 18 : 11) : knot || short ? 6 : fringe || curls ? 8 : 5), {
      width: (knot || ring || short ? 0.0042 : lerp(0.0028, 0.0062, smoothstep(reach, 0.01, 0.12))) * lerp(0.3, 1, left ** 1.5) * (0.7 + 0.6 * random()) * s,
      tone: lerp(0.72, 1.06, rank) * (0.86 + 0.28 * random()),
      spine, u: random(), tilt: (random() - 0.5) * (0.5 + hair.messy) * (1 - 0.8 * sleek), blunt: free || fringe ? sleek : 0, smooth: sleek, shell: 1 + Math.floor(rank * 2.99), flat: Boolean(knot || ring || short), hug: Boolean(knot || ring || short || sleek > 0.5), coil: curls && !knot && !ring,
      swayOf: moving ? ({ hang, u }) => (hang ? clamp((edgeOf - u) * 1.8, 0.001, 0.8) : 0) : null,
    });
  }
}

// Copánky těsně u hlavy: řady od čela do týla, dál volně visí.
export function growCornrows(h, hair, length) {
  const { surface } = h;
  const s = surface.scale;
  const size = 0.0062 * s;
  for (const x of [-0.066, -0.05, -0.033, -0.0165, 0, 0.0165, 0.033, 0.05, 0.066]) {
    const phi = Math.atan2(x, 0.075);
    const row = h.rowAt(phi, scalpLine(hair, phi) + 0.004);
    const { p } = h.spot(phi, row);
    const points = lay(h, p, {
      length: 0.4, step: 0.01, side: -1,
      flow: ([cx, cy, cz], d) => { const nape = smoothstep(-cz, 0.03, 0.085); d.set((x * 0.75 - cx) * 6, -nape * 1.3 - 0.4 * (cy < 0.05 ? 1 : 0), -1 + nape); },
      gap: () => 0.0035, falls: () => false,
      stop: (c) => c[1] < -0.045 && c[2] < 0.02,
    }).map((point) => point.p);
    if (points.length < 4) continue;
    h.braid(points, size, h.hairColor, { turns: 24, loose: false, plain: true });
    const end = points.at(-1);
    const out = end.clone().sub(points.at(-3)).normalize().multiplyScalar(0.4).add(vec(0, -1, 0));
    const path = h.fall(end, out, Math.max(0.06, length * 0.7) * s, size * 1.2, -1);
    h.chain(path, () => h.braid(path, size, h.hairColor, { turns: 24, plain: true }), size * 1.2);
  }
}

// Číro: hřeben tisíců stojících pramenů, které se nahoře slepují do špiček. Uvnitř je nižší tmavé jádro.
export function growMohawk(h, hair) {
  const { surface, builder } = h;
  const s = surface.scale;
  const random = randomizer(3);
  const height = 0.105 * Math.tanh((hairLength(hair.length) * lerp(0.9, 1.4, hair.volume)) / 0.105);
  const width = lerp(0.013, 0.02, hair.volume);
  const front = h.rowAt(0, 0.07);
  const back = h.rowAt(Math.PI, -0.067);
  // Místo na hřebeni: k = 0 čelo, 1 týl.
  const ridge = (k) => {
    const row = lerp(-front, back, clamp(k, 0, 1));
    return h.spot(row < 0 ? 0 : Math.PI, Math.abs(row));
  };
  const tall = (k) => height * smoothstep(k, -0.12, 0.2) * lerp(1, 0.3, smoothstep(k, 0.55, 1.02));
  const half = (k) => width * lerp(0.55, 1, smoothstep(k, 0, 0.18)) * lerp(1, 0.6, smoothstep(k, 0.7, 1));
  const across = vec(1, 0, 0);
  const onSkin = (p, x) => {
    const d = p.clone().addScaledVector(across, x * s).sub(surface.center);
    const r = surface.sample(surface.radius, 1, d, [0])[0];
    return d.normalize().multiplyScalar(r).add(surface.center);
  };

  const steps = 20;
  const core = Array.from({ length: steps + 1 }, (_, i) => {
    const k = i / steps;
    const { p, n } = ridge(k);
    return [[-0.85, -0.03, 0], [-0.6, 0.3, 0.3], [0, 0.55, 0.5], [0.6, 0.3, 0.3], [0.85, -0.03, 0]].map(([x, up, v]) => ({
      p: onSkin(p, x * half(k)).addScaledVector(n, up * tall(k) * s), v, tone: 0.32,
    }));
  });
  builder.sheet(core.reverse(), h.hairColor, () => 0, (c) => (c / steps) * 4);
  h.under = new Uint8Array(builder.count).fill(1);
  h.lighten.push({ from: 0, to: builder.count, by: 3.2 });

  // Špičky: prameny z jednoho úseku se sbíhají ke společnému konci.
  const tufts = Array.from({ length: Math.round(lerp(30, 17, hair.messy)) }).map((_, i, all) => ({
    k: (i + 0.5 + (random() - 0.5) * 0.6) / all.length, x: (random() - 0.5) * 0.9, long: 1 + (random() - 0.5) * (0.12 + 0.4 * hair.messy), lean: (random() - 0.5) * 0.3,
  }));
  const count = Math.round(2700 * lerp(0.85, 1.15, hair.volume));
  for (let i = 0; i < count; i++) {
    const k = random();
    const side = random() * 2 - 1;
    const tuft = tufts.reduce((best, t) => (Math.abs(t.k - k) < Math.abs(best.k - k) ? t : best));
    const { p, n } = ridge(k);
    const root = onSkin(p, side * half(k));
    const along = ridge(k + 0.02).p.sub(ridge(k - 0.02).p).normalize();
    const gather = ridge(tuft.k).p.sub(p).dot(along);
    const off = Math.min(1, Math.abs(tuft.k - k) * tufts.length);
    const reach = tall(k) * tuft.long * (1 - 0.22 * off) * (0.62 + 0.4 * Math.sqrt(random())) * (1 - 0.18 * side * side) * s;
    const face = (random() - 0.5) * 2.4 + (side < 0 ? Math.PI : 0);
    const bend = (random() - 0.5) * 0.006 * s;
    const points = Array.from({ length: 6 }, (_, j) => {
      const f = j / 5;
      const spread = side * (1 - 0.8 * f ** 1.2) + tuft.x * 0.35 * f * f;
      return {
        p: root.clone().addScaledVector(across, (spread - side) * half(k) * s).addScaledVector(n, (f * 1.02 - 0.02) * reach)
          .addScaledVector(along, gather * 0.75 * f ** 2.3 + (0.1 + tuft.lean) * reach * f * f + bend * Math.sin(f * 3)),
        n: across.clone().multiplyScalar(Math.cos(face)).addScaledVector(along, Math.sin(face)),
        light: across.clone().multiplyScalar(spread * 0.95).addScaledVector(n, 0.35 + 0.5 * f).addScaledVector(along, (random() - 0.5) * 0.25).normalize(),
      };
    });
    wind(points, hair.curl, random, s);
    ribbon(h, points, {
      width: lerp(0.0017, 0.0034, random()) * s, tone: lerp(0.72, 1.12, random()) * lerp(0.85, 1.05, Math.abs(side)),
      spine: () => 0, u: random(), shell: 1 + Math.floor(random() * 2.99),
    });
  }
}

// Jeden dred: nerovný zplstnatělý provazec se zaobleným koncem a odstávajícími chloupky.
function dread(h, points, radius, random, spine, swayOf) {
  const { builder } = h;
  const sides = 8;
  const last = points.length - 1;
  const t = vec();
  const a = vec(random() - 0.5, 0.1, random() - 0.5);
  const b = vec();
  const start = builder.count;
  const phase = random() * 6.28;
  const seed = random();
  const shade = 0.78 + 0.34 * random();
  let far = 0;
  const thick = points.map((_, i) => {
    const k = i / last;
    return radius * (i ? lerp(0.92, 1, smoothstep(i, 0, 3)) : 0.3) * lerp(1, 0.85, k) * (1 + 0.13 * Math.sin(i * 2.3 + phase) + 0.1 * (random() - 0.5)) * (i === last ? 0.45 : 1);
  });
  points.forEach((point, i) => {
    t.subVectors(points[Math.min(last, i + 1)].p, points[Math.max(0, i - 1)].p).normalize();
    a.addScaledVector(t, -a.dot(t)).normalize();
    b.crossVectors(t, a);
    if (i) far += point.p.distanceTo(points[i - 1].p);
    const notch = 0.9 + 0.16 * Math.sin(i * 2.3 + phase);
    for (let j = 0; j <= sides; j++) {
      const angle = ((j % sides) / sides) * Math.PI * 2 + i * 0.45; // provazec je zkroucený
      const n = a.clone().multiplyScalar(Math.cos(angle)).addScaledVector(b, Math.sin(angle));
      const p = point.p.clone().addScaledVector(n, thick[i] * (1 + 0.1 * Math.sin(j * 2.6 + i * 1.7)));
      const sway = swayOf(point);
      builder.vertex(p, seed + (j / sides) * 0.26, (i / last) * 0.72, h.hairColor, shade * notch * lerp(0.62, 1, smoothstep(i, 0, 3)), sway ? 0 : spine(p), sway, 0, 0, 0, 0, 1, n.clone().multiplyScalar(thick[i]));
      builder.normal.set(builder.count - 1, n);
    }
  });
  // Zaoblený konec.
  const tip = points[last];
  t.subVectors(tip.p, points[last - 1].p).normalize();
  builder.vertex(tip.p.clone().addScaledVector(t, radius * 0.35), seed, 0.72, h.hairColor, shade, swayOf(tip) ? 0 : spine(tip.p), swayOf(tip), 0, 0, 0);
  builder.normal.set(builder.count - 1, t.clone());
  builder.grid({ from: start, rows: last + 1, cols: sides + 1, cap: builder.count - 1, base: true });
  // Chloupky podél provazce rozbijí hladký obrys.
  const hairs = Math.round(far / radius * 1.1);
  for (let i = 0; i < hairs; i++) {
    const at = 1 + Math.floor(random() * (last - 2));
    const angle = random() * 6.28;
    const from = points[at];
    const to = points[at + 1];
    t.subVectors(to.p, from.p).normalize();
    a.addScaledVector(t, -a.dot(t)).normalize();
    b.crossVectors(t, a);
    const curl = (random() - 0.5) * 2.4;
    ribbon(h, [0, 0.33, 0.67, 1].map((f) => {
      const n = a.clone().multiplyScalar(Math.cos(angle + curl * f)).addScaledVector(b, Math.sin(angle + curl * f));
      return { ...from, p: from.p.clone().lerp(to.p, f * 1.1).addScaledVector(n, thick[at] * (0.96 + 0.42 * Math.sin(f * 2.6))), n };
    }), { width: radius * (0.06 + 0.08 * random()), tone: shade * (0.95 + 0.3 * random()), spine, u: random(), shell: 2, swayOf, fuzz: true });
  }
}

// Dredy: provazce vyrůstají po celé hlavě, jdou ve směru česání, leží přes sebe a za hlavou visí. Svázané vedou k uzlu.
export function growDreads(h, hair, { length, part, bottom, knots }) {
  const { surface } = h;
  const s = surface.scale;
  const random = randomizer(17);
  const radius = lerp(0.0085, 0.0138, hair.volume) * lerp(0.6, 1, smoothstep(length, 0.05, 0.2)); // krátké dredy jsou tenčí
  const comb = combing({ ...hair, length: Math.max(hair.length, 0.5) }, part);
  const spine = h.spineWeight();
  const tied = knots.length > 0;
  const long = length > 0.11;
  const roots = [];
  // Kořínky jsou blíž než tloušťka dredu, u hlavy se proto překrývají a není mezi nimi mezera.
  const spots = [];
  // Nejdřív jedna řada přímo na pěšince, od čela přes temeno dozadu. Dredy z ní jdou střídavě na obě strany a každý
  // začíná kousek za osou na opačné straně, takže do sebe zapadnou jako prsty.
  const middle = (part ?? 0) * s;
  const front = h.rowAt(0, scalpLine(hair, 0) + 0.004);
  const back = h.rowAt(Math.PI, 0.085);
  for (let row = -front, sign = 1; row < back; row += 0.1) {
    const { p } = h.spot(row < 0 ? 0 : Math.PI, Math.abs(row));
    p.x += middle - sign * radius * 0.45 * s;
    if (roots.length && roots.at(-1).p.distanceTo(p) < radius * 1.05 * s) continue;
    const q = surface.sample(surface.rest, 3, vec().subVectors(p, surface.center), [0, 0, 0]);
    roots.push({ p, q: vec(...q), az: azimuth(q[0], q[2]), aim: sign });
    sign = -sign;
  }
  for (let i = 0; i < 4000; i++) {
    const phi = (random() * 2 - 1) * Math.PI;
    spots.push([phi, h.rowAt(phi, scalpLine(hair, phi) + 0.003) * Math.sqrt(random())]);
  }
  for (const [phi, row] of spots) {
    const { p, q } = h.spot(phi, row);
    if (scalpMask(hair, q.x, q.y, q.z) < 0.6 || (hair.sides <= 0.02 && q.y < curve(TOP_LINE, Math.abs(phi)))) continue;
    if (roots.every((other) => other.p.distanceTo(p) > radius * 1.3 * s)) roots.push({ p, q, az: Math.abs(phi) });
  }
  roots.sort((a, b) => a.q.y - b.q.y); // spodní leží u hlavy, vrchní přes ně
  // Tenká tmavá vrstva u kůže, aby mezi provazci neprosvítala lesklá hlava.
  const full = hair.crown === 'full' && hair.sides > 0.02;
  if (full) {
    const n = 24;
    const rows = [0, 0.2, 0.4, 0.6, 0.8, 0.94, 1];
    h.builder.sheet(Array.from({ length: n + 1 }, (_, i) => {
      const phi = -Math.PI + (i / n) * Math.PI * 2;
      const end = h.rowAt(phi, scalpLine(hair, phi) + 0.004);
      return rows.map((k) => {
        const { p, n: out } = h.spot(phi, end * k);
        return { p: p.addScaledVector(out, (k === 1 ? -0.002 : 0.0018) * s), v: k * 0.5, tone: 0.45, root: smoothstep(k, 0.8, 1) };
      });
    }), h.hairColor, () => 0, (c) => (c / n) * 8);
    h.under = new Uint8Array(h.builder.count).fill(1);
  }
  const from = h.builder.count;
  const paths = [];
  for (const { p, q, az, aim } of roots) {
    const knot = tied ? knots.reduce((best, k) => (!best || k.p.distanceToSquared(p) < best.p.distanceToSquared(p) ? k : best), null) : null;
    const level = bottom + (random() - 0.4) * (0.03 + 0.05 * hair.messy);
    const over = smoothstep(q.y, -0.03, 0.12);
    const thick = radius * (0.85 + 0.35 * random());
    const turn = vec(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.25 + 0.7 * hair.messy);
    const points = lay(h, p, {
      length: knot ? 0.32 : long ? 1.2 : Math.max(0.03, length * (0.85 + 0.3 * random()) * lerp(0.4, 1, over)), step: 0.008, side: az < 1.35 && !(hair.behind > 0.2) ? 1 : -1, guard: !knot,
      flow: knot ? (_, d, at) => d.subVectors(knot.p, at) : (c, d) => {
        if (aim && (c[0] - (part ?? 0)) * aim < radius) d.set(aim, 0, 0); // nejdřív přes pěšinku na svou stranu
        else comb(c, d);
        d.add(turn);
      },
      gap: (k, far) => thick * (0.55 + (0.5 + (knot ? 0.6 : 1.25) * over) * smoothstep(far, 0, 0.05)),
      falls: (c) => !knot && azimuth(c[0], c[2]) > lerp(0.75, 1.82, smoothstep(hair.behind ?? 0, 0, 0.4)) && c[1] < Math.max(0.02, scalpLine(hair, Math.atan2(c[0], c[2] - 0.045)) + 0.014),
      stop: (c, u, far, at) => (knot ? at.distanceTo(knot.p) < 0.014 * s : long && u < level),
    });
    // Krátký dred končí nad rameny; odraz od zad by ho natáhl.
    if (!knot && !long) {
      const jump = points.findIndex((point, i) => i && point.p.distanceTo(points[i - 1].p) > 0.016 * s);
      if (jump > 0) points.length = jump;
    }
    if (points.length < 5) continue;
    soften(points);
    for (let pass = 0; pass < 8; pass++) for (let i = 1; i + 1 < points.length; i++) points[i].p.lerp(points[i - 1].p.clone().lerp(points[i + 1].p, 0.5), 0.5);
    const edge = points.find((point) => point.hang)?.u;
    const swayOf = ({ hang, u }) => (hang ? clamp((edge - u) * 1.8, 0.001, 0.8) : 0);
    dread(h, thin(points, clamp(Math.round(points.length * 0.65), 5, 24)), thick * s, random, spine, swayOf);
    const hanging = points.filter((point) => point.hang);
    if (hanging.length > 5) paths.push({ angle: Math.atan2(hanging[0].x, hanging[0].z - 0.045), path: thin(hanging, 7).map(({ p: at }) => at.clone()) });
  }
  const to = h.builder.count;
  // Svazek dredů za uzlem se hýbe jako jeden ohon. Drdol je stočený stejně jako z obyčejných vlasů.
  for (const knot of knots) {
    if (hair.tie === 'bun' || hair.tie === 'topknot') { h.tail(hair, knot, length); continue; }
    const front = ['twintails', 'braids', 'sidebraid'].includes(hair.tie);
    const count = front ? 5 : 8;
    const wide = radius * Math.sqrt(count) * 0.95 * s;
    const path = h.fall(knot.p, vec(knot.n.x, 0.3, knot.n.z), Math.max(0.07, length * 0.95) * s, wide, front ? 1 : -1);
    // Přes rameno přechází obloukem, ne zlomem.
    for (let pass = 0; pass < 14; pass++) for (let i = 1; i + 1 < path.length; i++) path[i].lerp(path[i - 1].clone().lerp(path[i + 1], 0.5), 0.5);
    h.chain(path, () => {
      const t = vec();
      const a = vec(1, 0, 0.2);
      const frames = path.map((_, i) => {
        t.subVectors(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]).normalize();
        a.addScaledVector(t, -a.dot(t)).normalize();
        return [a.clone(), vec().crossVectors(a, t)];
      });
      for (let i = 0; i < count; i++) {
        const angle = i * 2.4;
        const off = Math.sqrt((i + 0.5) / count) * wide;
        const last = Math.round((path.length - 1) * (0.8 + 0.2 * random()));
        const wave = random() * 6.28;
        dread(h, path.slice(0, last + 1).map((p, k) => {
          const turn = angle + 0.35 * Math.sin(k * 0.45 + wave);
          const n = frames[k][0].clone().multiplyScalar(Math.cos(turn)).addScaledVector(frames[k][1], Math.sin(turn));
          return { p: p.clone().addScaledVector(n, off * lerp(0.45, 1, smoothstep(k, 0, 4))), n };
        }), radius * s, random, () => 0, () => 0);
      }
    }, wide);
  }
  // Pohyb vedou jen některé dredy, ostatní se svezou s nejbližším.
  paths.sort((a, b) => a.angle - b.angle);
  const every = Math.max(1, Math.round(paths.length / 22));
  const guides = paths.filter((_, i) => i % every === 0).map(({ path }) => h.guide(path, radius * 1.2 * s));
  const { sway } = h.builder;
  if (guides.length) h.bindings.push({ from, to, chains: guides, moving: (v) => sway[v] > 0 });
}

// Afro: koule drobných kudrlinek. Tmavé jádro dává tvar, na něm sedí tisíce krátkých zakroucených pramínků.
export function growAfro(h, hair) {
  const { surface, builder } = h;
  const s = surface.scale;
  const random = randomizer(13);
  // Stočené vlasy přidávají s délkou stále méně na poloměru.
  const size = (0.004 + hair.length * (0.108 - 0.026 * hair.length)) * lerp(0.64, 1.08, hair.volume);
  const curl = Math.min(size * 0.5, 0.013);
  const lump = (a, b) => 1 + (0.02 + 0.06 * hair.messy) * (Math.sin(a * 3 + b * 5) + Math.sin(a * 7 - b * 6 + 1) * 0.6) * smoothstep(b, 0, 0.5);
  // Povrch: phi kolem hlavy, k od temene (0) k vlasové linii (1). K linii se koule oble zavírá, na zátylku je nižší.
  const at = (phi, k) => {
    const end = h.rowAt(phi, scalpLine(hair, phi));
    const { p, n, q } = h.spot(phi, end * k);
    const round = Math.max(0, 1 - k ** 5) ** 0.5;
    const nape = lerp(0.3, 1, smoothstep(q.y, -0.075, 0.03));
    return p.addScaledVector(n, (size - curl * 0.75) * round * nape * lump(phi, k * 2) * s);
  };
  const n = 30;
  const rows = [0, 0.12, 0.25, 0.38, 0.5, 0.61, 0.71, 0.8, 0.87, 0.93, 0.97, 0.99, 1];
  builder.sheet(Array.from({ length: n + 1 }, (_, i) => {
    const phi = -Math.PI + (i / n) * Math.PI * 2;
    return rows.map((k) => ({ p: at(phi, k), v: 0.3, tone: k === 1 ? 0.35 : 0.5 }));
  }), h.hairColor, () => 0, (c) => (c / n) * 8, 1); // kudrlinky má i samo jádro, v textuře
  h.under = new Uint8Array(builder.count).fill(1);
  h.lighten.push({ from: 0, to: builder.count, by: 1.7 });

  const count = Math.round(lerp(2300, 3900, clamp(size / 0.05, 0, 1)) * (1 - 0.4 * (hair.thinning ?? 0)));
  const dx = vec();
  const dy = vec();
  for (let i = 0; i < count; i++) {
    const phi = (random() * 2 - 1) * Math.PI;
    const k = Math.sqrt(random());
    const p = at(phi, k);
    const e = 0.03;
    dx.subVectors(at(phi + e, Math.max(0.05, k)), at(phi - e, Math.max(0.05, k)));
    dy.subVectors(at(phi, Math.min(1, k + e)), at(phi, Math.max(0, k - e)));
    const out = vec().crossVectors(dy, dx).normalize();
    if (out.dot(vec().subVectors(p, surface.center)) < 0) out.negate();
    // Trs: kudrlinka je spirála, která trčí ven a trochu do strany.
    const lean = vec(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(1.5);
    const axis = out.clone().add(lean).normalize();
    const a = vec(random() - 0.5, random() - 0.5, random() - 0.5).cross(axis).normalize();
    const b = vec().crossVectors(axis, a);
    const reach = curl * (0.75 + 0.7 * random()) * lerp(1, 0.6, smoothstep(k, 0.85, 1)) * s;
    const wide = Math.min(0.0042, curl * 0.4) * (0.6 + 0.6 * random()) * s;
    const turns = (1.2 + 0.9 * random()) * 6.28 * (random() < 0.5 ? 1 : -1);
    const phase = random() * 6.28;
    const steps = 8;
    const points = Array.from({ length: steps + 1 }, (_, j) => {
      const f = j / steps;
      const angle = phase + turns * f;
      const ring = a.clone().multiplyScalar(Math.cos(angle)).addScaledVector(b, Math.sin(angle));
      return {
        p: p.clone().addScaledVector(axis, (f - 0.12) * reach).addScaledVector(ring, wide * (0.6 + 0.4 * f)), n: ring,
        grow: ring.clone().multiplyScalar(wide * (0.6 + 0.4 * f)).addScaledVector(axis, f * reach * 0.3), // v nižším detailu je kudrlinek méně, ale jsou větší
        light: out.clone().addScaledVector(ring, 0.55).addScaledVector(lean, 0.3).normalize(),
      };
    });
    ribbon(h, points, {
      width: lerp(0.0009, 0.0017, random()) * s, tone: lerp(0.75, 1.25, random()) * lerp(0.8, 1.05, smoothstep(out.y, -0.5, 0.6)),
      spine: () => 0, u: random(), shell: 1 + Math.floor(random() * 2.99), flat: true, coil: true,
    });
  }
}

// --- vousy ---
// Základ vousů: tmavý plát v oblasti růstu, pod čelistí protažený dolů podle délky. Okraje se noří do kůže.
function beardBase(h, beard, areas, lengths, only, spine) {
  if (beard.density < 0.3) return; // řídkými vousy má být vidět kůže
  const { builder } = h;
  const s = h.surface.scale;
  const from = builder.count;
  const n = 32;
  const rows = 20;
  const columns = Array.from({ length: n + 1 }, (_, c) => {
    const phi = lerp(-1.45, 1.45, c / n);
    const side = smoothstep(Math.abs(phi), 0.4, 1);
    const base = only ? lengths[only] : lerp(lengths.chin || lengths.soul || lengths.burns, lengths.jaw || lengths.burns || lengths.chin, side);
    return Array.from({ length: rows + 1 }, (_, r) => {
      const { p, q, n: out } = h.spot(phi, h.rowAt(phi, lerp(0.012, -0.128, r / rows)));
      const inside = beardDistance(beard, areas, q.x, q.y, q.z);
      const deep = smoothstep(inside, 0.001, 0.014);
      const thick = Math.min(0.0015 + base * 0.32, 0.02) * lerp(0.2, 0.3, side) * deep * lerp(1, 0.3, smoothstep(Math.abs(phi), 1, 1.35));
      const low = 1 - smoothstep(q.y, -0.122, -0.099); // až pod bradou, výš by se plát zanořil do kůže
      // Visící část je kratší a blíž ke krku než prameny, aby před ně nevyčnívala.
      const drop = Math.max(0, base - 0.012) * 0.5 * deep * low;
      p.addScaledVector(out, (thick * (1 - 0.7 * low) - 0.0016 * (1 - smoothstep(inside, 0, 0.004))) * s).addScaledVector(DOWN, drop * s);
      p.z -= Math.min(0.012, drop * 0.45) * s;
      // Pod kůží je plát vidět v nosních dírkách a v koutcích úst. Kolem nich proto chybí, knír má vlastní podklad.
      const opening = Math.abs(q.x) < 0.044 && q.y > -0.092 && (inside < 0.003 || (q.y > -0.066 && Math.abs(q.x) < 0.034));
      return { p, v: lerp(0.1, 0.7, r / rows), tone: 0.55, hide: inside < -0.004, opening };
    });
  });
  builder.sheet(columns, h.hairColor, spine, (c) => (c / n) * 5);
  h.lighten.push({ from, to: builder.count, by: 1.6 });
}

export function growBeardStrands(h, beard) {
  const areas = beardAreas(beard).filter((area) => area !== 'mustache');
  if (!areas.length) return;
  const { surface } = h;
  const s = surface.scale;
  const random = randomizer(57);
  const spine = h.spineWeight(0.6);
  const lengths = { chin: beardLength(beard.braid ? Math.min(beard.chin, 0.5) : beard.chin), jaw: beardLength(beard.jaw), burns: beardLength(beard.burns), soul: beardLength(beard.soul), mustache: beardLength(beard.mustache) };
  const only = areas.length === 1 && { burns: 'burns', soul: 'soul', chops: 'jaw' }[areas[0]];
  const narrow = areas.every((area) => ['strap', 'burns', 'soul'].includes(area)) ? 1.6 : 1;
  const tries = Math.round((beard.density < 0.3 ? 6400 : 4400) * narrow * lerp(0.55, 1.15, beard.density));
  const round = smoothstep(beard.jaw, 0.15, 0.4); // plné vousy jsou dole zakulacené, bradka se zužuje do špičky
  beardBase(h, beard, areas, lengths, only, spine);
  // Vedle koutků už vousy rostou dolů a spojí knír s bradou.
  const lip = (x, u) => beard.mustache > 0 && u > -0.0735 && Math.abs(x) < 0.029 && areas.some((a) => a === 'full' || a === 'circle');
  const bare = !beard.mustache && areas.includes('full'); // bez kníru zůstanou holé i koutky
  for (let i = 0; i < tries; i++) {
    const phi = (random() * 2 - 1) * 1.47;
    const az = Math.abs(phi);
    const { p: root, q } = h.spot(phi, h.rowAt(phi, lerp(-0.13, 0.012, random())));
    const inside = beardDistance(beard, areas, q.x, q.y, q.z);
    const seed = random();
    if (inside < -0.002 + 0.006 * seed) continue; // řídký okraj místo ostré hrany
    if (bare && q.y > -0.088 && Math.abs(q.x) < 0.043) continue;
    const over = lip(q.x, q.y);
    if (over && beard.mustache > 0.1 && random() < 0.65) continue; // tvar kníru dokreslí growMustache
    const side = smoothstep(az, 0.4, 1);
    const base = only ? lengths[only] : over ? lengths.mustache : lerp(lengths.chin || lengths.soul || lengths.burns, lengths.jaw || lengths.burns || lengths.chin, side);
    // Od okraje dovnitř vousy sílí, kotlety navazují na vlasy krátkými chloupky.
    // Plnovous je od středu do stran kratší do oblouku a konce jsou skoro zarovnané.
    const bow = 1 - 0.45 * round * smoothstep(az, 0.15, 0.95) * smoothstep(q.y, -0.13, -0.09);
    const reach = Math.max(0.006, bow * Math.min(over ? 0.021 : 1, base) * lerp(0.45, 1, smoothstep(inside, 0, 0.014)) * lerp(1, 0.55, smoothstep(q.y, -0.045, 0.0)) * (lerp(0.75, 0.86, round) + lerp(0.5, 0.24, round) * random()));
    const rank = random();
    const bulk = Math.min(0.0015 + reach * 0.32, 0.02) * lerp(0.75, 1.15, beard.density) * lerp(1, 0.25, smoothstep(az, 1.0, 1.35)); // před uchem vousy přiléhají
    const sway = 0.35 + 0.9 * beard.curl;
    const turn = vec(random() - 0.5, (random() - 0.5) * 0.5, random() - 0.5).multiplyScalar(sway * 0.7);
    const points = lay(h, root, {
      length: reach, step: Math.max(0.0022, reach / (reach > 0.05 ? 12 : 6)), side: 1,
      flow: (c, d) => {
        if (over && c[1] > -0.078) d.set(Math.sign(q.x || seed - 0.5), -0.5 - 6 * Math.abs(c[0]), 0);
        else d.set(-c[0] * lerp(2.5, 0.7, round), -1, 0.25 * side); // tváře dolů a dopředu, brada se sbíhá
        d.add(turn);
      },
      gap: (k) => 0.0005 + bulk * (0.15 + 0.95 * rank) * smoothstep(k, 0, 0.45) + (over ? 0.0022 * k : 0),
      falls: (c) => reach > 0.012 && azimuth(c[0], c[2]) < 1.05 && c[1] < curve(JAWLINE, azimuth(c[0], c[2])) + 0.016,
      // Ústa zůstávají volná.
      stop: (c) => c[2] > 0.05 && (mouthGap(Math.abs(c[0]), c[1]) < -0.0012 || (bare && c[1] > -0.086 && Math.abs(c[0]) < 0.036)),
    });
    const long = reach > 0.06;
    if (long) for (const [k, point] of points.entries()) point.p.x = lerp(point.p.x, surface.center.x, lerp(0.3, 0.1, round) * (k / points.length) ** 2 * (point.hang ? 1 : 0));
    wind(points, beard.curl * 0.8, random, s * 0.7);
    ribbon(h, thin(points, long ? 9 : reach > 0.02 ? 5 : 3), {
      width: lerp(0.0015, 0.0042, smoothstep(reach, 0.006, 0.08)) * (0.7 + 0.6 * random()) * s,
      tone: lerp(0.7, 1.08, rank) * (0.85 + 0.3 * random()),
      spine, u: random(), tilt: (random() - 0.5) * 0.8, shell: 1 + Math.floor(rank * 2.99),
      swayOf: null,
    });
  }
}

// Osa kníru od středu do strany: [do strany, výška vůči očím, polovina výšky, vystouplost].
const MUSTACHES = {
  // Zastřižený knír je užší, kopíruje oblouk rtu a u koutků se zužuje do špičky; delší zhoustne.
  none: (k) => {
    const trim = 1 - smoothstep(k, 0.14, 0.34);
    return [[-0.0015, -0.0555, 0.0038, 0.004], [0.01, -0.057, 0.0052, 0.0058], [0.02, -0.0605, 0.0052, 0.0058], [0.029, -0.0655, 0.004, 0.005], [0.036, -0.071 - k * 0.012, 0.0022, 0.004]]
      .map((row, i) => row.map((v, j) => lerp(v, [[-0.0015, -0.0585, 0.0022, 0.0016], [0.011, -0.0588, 0.004, 0.0024], [0.022, -0.0632, 0.0038, 0.0024], [0.033, -0.0715, 0.0026, 0.002], [0.04, -0.082, 0.0008, 0.001]][i][j], trim)));
  },
  thin: () => [0.0012, 0.0045, 0.008, 0.012, 0.016, 0.02, 0.0235, THIN.end].map((x, i, all) => [x, thinLine(LIPS.male, x), THIN.half * (i < 5 ? 1 : i === all.length - 1 ? 0.35 : 0.75), 0.0014]),
  drooping: (k) => [[-0.0015, -0.0575, 0.007, 0.008], [0.01, -0.0605, 0.0095, 0.0105], [0.021, -0.066, 0.01, 0.0105], [0.032, -0.0755, 0.0095, 0.0095], [0.039, -0.088 - k * 0.014, 0.006, 0.0075], [0.042, -0.1 - k * 0.03, 0.002, 0.005]],
  // Malý nakroucený knír má jen zvednuté špičky, velký se stáčí do kroužku.
  curled: (k) => [[-0.0015, -0.0565, 0.0036, 0.0045], [0.01, -0.0585, 0.0058, 0.0075], [0.022, -0.064, 0.0054, 0.0085], [0.036, -0.071, 0.0036, 0.0085], [0.049, -0.0705, 0.0022, 0.009], [0.058, -0.063, 0.0015, 0.009], [0.06, -0.053, 0.001, 0.009], [0.055, -0.047, 0.0006, 0.009]]
    .map(([x, u, ...rest], i) => [x, u - Math.max(0, [0, 0, 0, 0.004, 0.0085, 0.013, 0.018, 0.019][i]) * (1 - smoothstep(k, 0.25, 0.4)), ...rest]),
  horseshoe: (k) => [[-0.0015, -0.056, 0.0036, 0.004], [0.012, -0.058, 0.005, 0.0058], [0.024, -0.0625, 0.0052, 0.006], [0.034, -0.072, 0.0056, 0.006], [0.0375, -0.088, 0.0058, 0.006], [0.037, -0.106, 0.0055, 0.006], [0.036, -0.122 - k * 0.02, 0.003, 0.005]],
};
export function growMustache(h, beard) {
  const { surface } = h;
  const s = surface.scale;
  const random = randomizer(71);
  const size = beard.mustache;
  const { tip } = beard;
  const line = MUSTACHES[tip](size);
  const wide = tip === 'curled' ? Math.min(lerp(0.85, 1.2, size), lerp(0.62, 1, smoothstep(size, 0.1, 0.4))) : tip === 'none' ? lerp(0.75, 1.08, size) : 1;
  const bulk = tip === 'thin' ? 1 : lerp(0.75, 1.35, size) * lerp(0.75, 1.1, beard.density);
  // Bod na ose: poloha t v dílcích čáry, napříč −1…1.
  const spot = (t, sign, across, rank) => {
    const i = Math.min(line.length - 2, Math.floor(t));
    const f = t - i;
    const [x, u, half, out] = line[i].map((v, k) => lerp(v, line[i + 1][k], f));
    const [dx, du] = [line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]];
    const size2 = Math.hypot(dx, du) || 1;
    const [ax, au] = [(x - (du / size2) * across * half * bulk) * wide, u + (dx / size2) * across * half * bulk];
    const dir = vec(ax * sign, au - 0.03, Math.sqrt(Math.max(0, 0.107 ** 2 - (ax * 0.75) ** 2)));
    // Směr je jen odhad. Tenký knírek musí ležet přesně nad rtem, tam se doladí, aby kůže měla žádané místo.
    if (tip === 'thin') for (let k = 0; k < 5; k++) {
      const [x0, u0] = surface.sampleRest(surface.rest, 3, dir, [0, 0, 0]);
      dir.x += ax * sign - x0;
      dir.y += au - u0;
    }
    const skin = vec().fromArray(surface.sampleRest(surface.point, 3, dir, [0, 0, 0]));
    const n = dir.normalize();
    const over = beard.jaw && beard.jaw > 0.1 ? 0.0025 : 0; // nad plnovousem musí knír vystoupit
    return { p: skin.addScaledVector(n, (0.0006 + over + out * bulk * rank * Math.sqrt(Math.max(0.05, 1 - across * across * 0.8))) * s), n: n.clone() };
  };
  const end = line.length - 1.001;
  const spanOf = { none: 1.5, thin: 2, drooping: 2.1, curled: 3.2, horseshoe: 1.7 }[tip];
  // Základ kníru: tmavý plát pod prameny, okraje se noří do kůže.
  if (beard.density >= 0.3) {
    const from = h.builder.count;
    const half = Array.from({ length: 9 }, (_, i) => (i / 8) * end);
    const columns = [...half.toReversed().map((t) => [t, -1]), ...half.slice(1).map((t) => [t, 1])].map(([t, sign]) => [1, 0.5, 0, -0.5, -1].map((across, r) => {
      const { p, n } = spot(t, sign, across * 0.85, 0.5);
      return { p: p.addScaledVector(n, (Math.abs(across) === 1 || t === half.at(-1) ? -0.003 : 0) * s), v: 0.1 + r * 0.14, tone: 0.55 };
    }));
    h.builder.sheet(columns, h.hairColor, h.spineWeight(0.6), (c) => c * 0.12);
    h.lighten.push({ from, to: h.builder.count, by: 1.6 });
  }
  const count = Math.round((tip === 'thin' ? 170 : 430) * lerp(0.6, 1.1, beard.density));
  for (const sign of [-1, 1]) for (let i = 0; i < count; i++) {
    const from = random() ** (tip === 'curled' ? 1.5 : 1.1) * (end - 0.35);
    const to = Math.min(end, from + spanOf * (0.6 + 0.6 * random()));
    const a = (random() * 2 - 1);
    const rank = 0.25 + 0.75 * random();
    // Prameny obyčejného kníru míří šikmo dolů přes ret, nakroucené drží podél osy.
    const slant = tip === 'curled' || tip === 'thin' ? 0 : 0.55;
    const points = Array.from({ length: 6 }, (_, k) => spot(lerp(from, to, k / 5), sign, clamp(a * (tip === 'curled' ? 1 - 0.5 * k / 5 : 1) - slant * k / 5, -1.25, 1), rank * lerp(0.25, 1, smoothstep(k / 5, 0, 0.4))));
    ribbon(h, points, {
      width: (tip === 'thin' ? 0.0007 : 0.0014 + 0.0008 * size) * (0.7 + 0.6 * random()) * s, tone: lerp(0.72, 1.08, rank) * (0.85 + 0.3 * random()),
      spine: () => 0, u: random(), tilt: (random() - 0.5) * 0.6, shell: 1 + Math.floor(rank * 2.9),
    });
  }
}
