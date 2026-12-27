import { latest, reduceCover, patchSurface } from '@chargen/common';
import { skinFunctions, skinTone, skinWrinkles, lidShade, bloodTint } from '../face/skin.js';
import { skinLighting } from '../face/light.js';
import { naturalLids, naturalLips } from '../colors.js';
import { correctiveShader } from '../body/correct.js';
import { animateSkin } from '../face/life.js';
import * as THREE from 'three';
import { separate } from './separate.js';
import { BodyField } from './collide.js';
import { HeadSurface, curve } from './surface.js';
import { beardLength, hairLength, hasBeard, hasHair } from './styles.js';
import { BROW_AREA, TIP, drawBrow, hairTextures, randomizer } from './textures.js';

// Vlasy a vousy jako objem z několika stovek trojúhelníků. Jednotlivé prameny a roztřepené konce dodá
// poloprůhledná bitmapa: u jde dokola hlavy, v od kořínků ke konečkům (od TIP se prameny rozpadají).
// Kreslí se dvakrát: nejdřív neprůhledné jádro, které zapisuje hloubku, pak průsvitné konečky a odstávající
// vlasy ve vrstvách nad povrchem (shell), které se do toho, co je za nimi, prolnou.

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const { COLS, ROWS, THETA } = HeadSurface;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const bump = (x, width) => Math.exp(-((x / width) ** 2));

// --- kde rostou vlasy a vousy ---
// Souřadnice jsou vztažené k očím: x do strany, u nad očima, z dopředu. Azimut 0 = obličej, π = týl.
const azimuth = (x, z) => Math.atan2(Math.abs(x), z - 0.045);
// Za uchem linie hned klesá k ušnímu lalůčku a dál k týlu; jinak hlava nad ušima vypadá vyholená.
// Nad uchem vede linie těsně nad jeho horním okrajem (ten leží asi u výšky očí, u mužů o 6 mm výš).
const BEHIND_EAR = [[1.44, 0.009], [1.7, 0.008], [1.9, -0.028], [2.15, -0.05], [2.45, -0.062], [Math.PI, -0.07]];
// Na spáncích vlasy sahají dopředu a dolů skoro k výšce očí; holý spánek působil jako vyholené místo nad uchem.
const HAIRLINE = [[0, 0.073], [0.45, 0.074], [0.75, 0.062], [0.9, 0.042], [1.02, 0.014], [1.12, 0.0], [1.3, -0.006], ...BEHIND_EAR];
const RECEDING = [[0, 0.086], [0.25, 0.09], [0.55, 0.102], [0.85, 0.085], [1.02, 0.04], [1.12, 0.0], [1.3, -0.006], ...BEHIND_EAR];
const BALD_EDGE = [[0, -0.02], [0.95, 0.0], [1.3, 0.05], [2, 0.062], [Math.PI, 0.05]]; // horní okraj věnce vlasů
const TOP_LINE = [[0, 0.06], [0.8, 0.056], [1.5, 0.055], [2.2, 0.05], [Math.PI, 0.035]]; // hranice vršku a stran
const TONSURE = 0.094;
const CHEEK = [[0.25, -0.062], [0.5, -0.055], [0.8, -0.043], [1.05, -0.026], [1.2, -0.004], [1.4, 0.002]];
// Horní okraj plnovousu: od kníru pod nosem přes tváře ke spánku.
const FULL_LINE = [[0, -0.0475], [0.24, -0.049], [0.36, -0.054], [0.55, -0.053], [0.8, -0.043], [1.05, -0.026], [1.2, -0.004], [1.4, 0.004]];
const JAWLINE = [[0, -0.126], [0.8, -0.114], [1.15, -0.09], [1.42, -0.062]];
const PART = { left: 0.032, right: -0.032, center: 0 }; // kde se vlasy dělí
const TILE = 1.3; // opakování textury na radián kolem hlavy
const TILE_AROUND = 8 / (Math.PI * 2); // celý počet opakování, aby textura v týlu navázala
const FACE = 0.97; // azimut, od kterého dlouhé vlasy padají dolů; vpředu zůstává volný obličej
const edge = (v, soft = 0.006) => smoothstep(v, -soft, soft);
const hairlineOf = (hair) => (hair.crown === 'receding' ? RECEDING : HAIRLINE);

// Nepravidelná hranice sdílená pláštěm a malbou u kořínků.
function scalpLine(hair, phi) {
  const az = Math.abs(phi);
  const temple = 1 - smoothstep(az, 0.7, 1.35);
  const uneven = 0.0014 * Math.sin(9 * phi) + 0.0007 * Math.sin(24 * phi + 1);
  return curve(hairlineOf(hair), az) + temple * ((hair.thinning ?? 0) * (0.008 + 0.016 * bump(az - 0.66, 0.26)) + uneven - 0.0025 * bump(phi, 0.21));
}

function scalpMask(hair, x, u, z) {
  const az = azimuth(x, z);
  let m = edge(u - scalpLine(hair, Math.atan2(x, z - 0.045)), 0.008);
  if (hair.crown === 'tonsure') m *= edge(TONSURE - u);
  if (hair.crown === 'balding') m *= edge(curve(BALD_EDGE, az) - u, 0.012);
  return m;
}

// Tvar vousů jako vzdálenost od okraje v metrech: kladná uvnitř, záporná na holé kůži. Podle jednoho popisu se
// maluje kůže i staví objem, takže vousy tvoří jediný souvislý kus.
const mouthGap = (ax, u) => (Math.hypot(ax / 0.034, (u + 0.0765) / 0.0135) - 1) * 0.0135;
const oval = (ax, u, center, width, height) => (1 - Math.hypot(ax / width, (u - center) / height)) * height;
const jawArea = (line, ax, u, az) => Math.min(curve(line, az) - u, u - curve(JAWLINE, az) + 0.006, (1.44 - az) * 0.08);
const soulPatch = (ax, u) => Math.min(0.009 - ax, -0.0855 - u, u + 0.105);
const BEARD_AREAS = {
  full: (b, ax, u, az) => Math.min(jawArea(b.mustache ? FULL_LINE : CHEEK, ax, u, az), mouthGap(ax, u), b.mustache ? 1 : Math.max(ax - 0.038, -0.088 - u)),
  circle: (b, ax, u) => Math.min(oval(ax, u, -0.083, 0.043, 0.036), -0.0475 - u, mouthGap(ax, u)),
  goatee: (b, ax, u) => Math.max(Math.min(oval(ax, u, -0.113, 0.034, 0.027), -0.089 - u), b.soul ? soulPatch(ax, u) : -1),
  chops: (b, ax, u, az) => Math.min(jawArea(CHEEK, ax, u, az), ax - 0.034),
  burns: (b, ax, u, az) => Math.min((az - 1) * 0.08, (1.44 - az) * 0.08, u + 0.046, 0.008 - u),
  soul: (b, ax, u) => soulPatch(ax, u),
  mustache: (b, ax, u) => (b.tip === 'none' ? Math.min(0.027 - ax, -0.051 - ax * 0.38 - u, u + 0.065 + ax * 0.2) : Math.min(0.031 - ax, -0.049 - ax * 0.32 - u, u + 0.07 + ax * 0.15)),
};
// Které části vousů tvoří společný kus.
function beardAreas(b) {
  const areas = [];
  if (b.jaw && b.chin) areas.push('full');
  else if (b.join && b.mustache && b.chin) areas.push('circle');
  else {
    if (b.chin) areas.push('goatee');
    if (b.jaw) areas.push('chops');
    if (b.burns && !b.jaw) areas.push('burns');
    if (b.soul && !b.chin) areas.push('soul');
  }
  if (b.mustache && !areas.includes('full') && !areas.includes('circle')) areas.push('mustache');
  return areas;
}
function beardDistance(b, areas, x, u, z) {
  if (z < 0.035 || u > 0.02) return -1;
  const az = azimuth(x, z);
  return Math.max(...areas.map((a) => BEARD_AREAS[a](b, Math.abs(x), u, az)));
}

// --- skládání sítě ---
// Vyhlazení plátu: mezi každé dva sloupce a mezi každé dva body ve sloupci přibude bod na hladké křivce,
// která prochází i sousedy (čtyřbodové dělení). Hrubá síť tak nemá ostré lomy a obrys je oblý.
// Sloupec, který se kryje s prvním (účes dokola hlavy, válec ohonu), se napojí bez švu.
const between = (a, b, c, d) => a.clone().multiplyScalar(-1).addScaledVector(b, 9).addScaledVector(c, 9).sub(d).multiplyScalar(1 / 16);
function midpoint(a, b, c, d) {
  const avg = (k) => ((b[k] ?? 0) + (c[k] ?? 0)) / 2;
  return {
    ...b, p: between((a ?? b).p, b.p, c.p, (d ?? c).p), u: avg('u'), v: avg('v'), tone: ((b.tone ?? 1) + (c.tone ?? 1)) / 2,
    sway: avg('sway'), root: avg('root'), hide: b.hide && c.hide,
  };
}
function refine(list, closed) {
  const n = list.length;
  const at = (i) => (closed ? list[((i % (n - 1)) + (n - 1)) % (n - 1)] : list[i]);
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(list[i]);
    if (i + 1 < n) out.push(midpoint(at(i - 1), list[i], list[i + 1], at(i + 2)));
  }
  return out;
}
function smoothSheet(columns, uOf) {
  const withU = columns.map((column, c) => column && column.map((point) => ({ ...point, u: uOf(c) })));
  const rows = withU.map((column) => column && refine(column, false));
  const [first, last] = [rows[0], rows.at(-1)];
  const closed = rows.length > 2 && first && last && first.every((point, r) => point.p.distanceToSquared(last[r].p) < 1e-12);
  const out = [];
  rows.forEach((column, c) => {
    out.push(column);
    const next = rows[c + 1];
    if (next === undefined) return;
    if (!column || !next) { out.push(null); return; }
    const near = (i) => {
      const k = closed ? ((i % (rows.length - 1)) + (rows.length - 1)) % (rows.length - 1) : i;
      return rows[k] ?? null;
    };
    const [before, after] = [near(c - 1), near(c + 2)];
    out.push(column.map((point, r) => midpoint(before?.[r], point, next[r], after?.[r])));
  });
  return out;
}

class Builder {
  constructor() {
    Object.assign(this, { position: [], uv: [], color: [], spine: [], sway: [], fuzz: [], shell: [], root: [], card: [], index: [] });
    this.random = randomizer(29);
  }

  get count() { return this.position.length / 3; }

  vertex(p, u, v, color, tone, spine, sway, fuzz, shell, root, across = 0, fade = 1) {
    this.position.push(p.x, p.y, p.z);
    this.card.push(across, fade);
    this.uv.push(u, v);
    this.color.push(color.r * tone, color.g * tone, color.b * tone);
    this.spine.push(spine);
    this.sway.push(sway);
    this.fuzz.push(fuzz);
    this.shell.push(shell);
    this.root.push(root);
  }

  // Plát ze sloupců se stejným počtem bodů { p, tone, v, sway, root, hide }. root: 1 = vlasy tu vyrůstají z kůže a řídnou. Chybějící sloupec (null) nechá mezeru.
  // uOf: vodorovná souřadnice textury sloupce. fuzz: 0 = prameny, 1 a víc = kudrlinky v dané vrstvě nad povrchem.
  // cards: kolik vrstev pramenů (úzkých průsvitných pásů) leží nad plátem. Plát pod nimi pak jen tmavě vyplňuje
  // mezery, aby neprosvítala hlava, jako spodní vrstva účesů ve hrách.
  sheet(columns, color, spineOf, uOf = (c) => c / (columns.length - 1), fuzz = 0, cards = 0) {
    const fine = smoothSheet(columns, uOf);
    const layers = fuzz ? 0 : cards;
    const base = layers ? fine.map((column) => column && column.map((point) => ({ ...point, tone: (point.tone ?? 1) * 0.72 }))) : fine;
    this.layer(base, color, spineOf, fuzz, 0);
    for (let layer = 1; layer <= layers; layer++) this.cards(fine, color, spineOf, layer, layers);
  }

  // Prameny podél plátu: každý začíná jinde mezi temenem a polovinou délky, vede po plátu až ke konečkům
  // a je trochu zvednutý, natočený a prohnutý. Vnější vrstvy jsou řidší a světlejší.
  cards(columns, color, spineOf, layer, layers) {
    const { random } = this;
    const lift = 0.0018 * layer;
    const normalAt = (left, right, r) => {
      const along = (left[Math.min(r + 1, left.length - 1)].p.clone().sub(left[Math.max(r - 1, 0)].p));
      const across = right[r].p.clone().sub(left[r].p);
      const n = along.cross(across);
      return n.lengthSq() > 1e-14 ? n.normalize() : null;
    };
    for (let c = 0; c + 1 < columns.length; c++) {
      const [left, right] = [columns[c], columns[c + 1]];
      if (!left || !right) continue;
      const count = layer === layers && layers > 1 ? (random() < 0.6 ? 1 : 0) : 1;
      for (let k = 0; k < count; k++) {
        const f = 0.15 + random() * 0.7;
        const rows = left.length;
        let first = Math.floor(random() * rows * (layer === 1 ? 0.25 : 0.45));
        while (first < rows - 2 && (left[first].hide || right[first].hide)) first++;
        let last = first;
        while (last + 1 < rows && !left[last + 1].hide && !right[last + 1].hide) last++;
        if (last - first < 2) continue;
        // Pramen, který nekončí konečky (ale u vlasové linie), před ní vyzní; linii dělá spodní vrstva u kůže.
        const ends = Math.max(left[last].v ?? 0, right[last].v ?? 0) > TIP * 0.99;
        const tilt = (random() - 0.5) * 0.8;
        const outer = layer / layers;
        const widen = (0.65 + random() * 0.35) * (1 - 0.45 * outer);
        const shade = 0.89 + random() * 0.21 + 0.045 * layer;
        const shift = random();
        let n0 = null;
        const strip = [];
        for (let r = first; r <= last; r++) {
          const [a, b] = [left[r], right[r]];
          const n = normalAt(left, right, r) ?? n0;
          if (!n) break;
          // Plášť má líc ven; podle prvního řádku se drží jedné strany.
          if (n0 && n.dot(n0) < 0) n.negate();
          n0 = n;
          const k = (r - first) / Math.max(1, last - first);
          // Vnější prameny jsou tenčí, odklánějí se do stran a u konců se vracejí k plášti.
          const arch = Math.sin(k * Math.PI);
          const drift = outer * arch * Math.sin(shift * 6.28 + k * 5) * 0.26;
          const part = clamp(f + drift, 0, 1);
          const center = a.p.clone().lerp(b.p, part);
          const span = b.p.clone().sub(a.p);
          const half = Math.min(0.011, Math.max(0.003, span.length() * widen));
          const side = span.normalize().multiplyScalar(Math.cos(tilt)).addScaledVector(n, Math.sin(tilt)).normalize();
          const lerpOf = (key, d) => (a[key] ?? d) + ((b[key] ?? d) - (a[key] ?? d)) * part;
          strip.push({
            center: center.addScaledVector(n, lift * (0.25 + arch * (0.55 + shift * 0.65)) * (1 - lerpOf('root', 0))), side, n,
            half: half * (1 - 0.65 * k * k) * (1 - 0.8 * lerpOf('root', 0)),
            u: lerpOf('u', 0) * 1.7 + shift, v: lerpOf('v', 0), tone: lerpOf('tone', 1) * shade, sway: lerpOf('sway', 0), root: lerpOf('root', 0),
            fade: Math.min(clamp((r - first) / 1.5, 0, 1), ends ? 1 : clamp((last - r) / 2.5, 0, 1)),
          });
        }
        if (strip.length < 3) continue;
        const start = this.count;
        for (const { center, side, n, half, u, v, tone, sway, root, fade } of strip) {
          for (const across of [-1, 0, 1]) {
            // Pramen je napříč mírně vypouklý, ať má i z boku objem.
            const p = center.clone().addScaledVector(side, across * half).addScaledVector(n, (1 - across * across) * half * 0.25);
            this.vertex(p, u + across * 0.03, v, color, tone, spineOf(p), sway, 0, layer, root, across, fade);
          }
        }
        for (let i = 0; i + 1 < strip.length; i++) for (let j = 0; j < 2; j++) {
          const a = start + i * 3 + j;
          this.triangle(a, a + 3, a + 1);
          this.triangle(a + 1, a + 3, a + 4);
        }
      }
    }
  }

  layer(columns, color, spineOf, fuzz, shell) {
    const starts = columns.map((column) => {
      const start = this.count;
      column?.forEach(({ p, u, tone = 1, v = 0, sway = 0, root = 0 }) => this.vertex(p, u, v, color, tone, spineOf(p), sway, fuzz, shell, root));
      return start;
    });
    for (let c = 0; c + 1 < columns.length; c++) {
      const [left, right] = [columns[c], columns[c + 1]];
      if (!left || !right) continue;
      for (let r = 0; r + 1 < left.length; r++) {
        if (left[r].hide && left[r + 1].hide && right[r].hide && right[r + 1].hide) continue; // celé pod kůží
        const a = starts[c] + r;
        const b = starts[c + 1] + r;
        this.triangle(a, a + 1, b);
        this.triangle(b, a + 1, b + 1);
      }
    }
  }

  // Trojúhelníky s nulovou plochou (kratší sloupce mají konce složené do jednoho bodu) se vynechají.
  triangle(a, b, c) {
    const at = (i) => vec().fromArray(this.position, i * 3);
    const p = at(a);
    if (at(b).sub(p).cross(at(c).sub(p)).lengthSq() > 1e-13) this.index.push(a, b, c);
  }

  geometry(headBone, spineBone) {
    const n = this.count;
    const geo = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['uv', 2], ['color', 3]]) geo.setAttribute(name, new THREE.Float32BufferAttribute(this[name], size));
    geo.setAttribute('swayWeight', new THREE.Float32BufferAttribute(this.sway, 1));
    geo.setAttribute('fuzz', new THREE.Float32BufferAttribute(this.fuzz, 1));
    geo.setAttribute('shell', new THREE.Float32BufferAttribute(this.shell, 1));
    geo.setAttribute('root', new THREE.Float32BufferAttribute(this.root, 1));
    geo.setAttribute('card', new THREE.Float32BufferAttribute(this.card, 2));
    const bones = new Uint16Array(n * 4);
    const weights = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      bones[i * 4] = headBone;
      bones[i * 4 + 1] = spineBone;
      weights[i * 4] = 1 - this.spine[i];
      weights[i * 4 + 1] = this.spine[i];
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.normals(), 3));
    geo.setIndex(this.index);
    return geo;
  }

  // Hladké normály, společné i pro vrcholy zdvojené ve švu.
  normals() {
    const sums = new Map();
    const key = (i) => [0, 1, 2].map((k) => Math.round(this.position[i * 3 + k] * 1e5)).join();
    const keys = Array.from({ length: this.count }, (_, i) => key(i));
    for (const k of keys) if (!sums.has(k)) sums.set(k, vec());
    const at = (i) => vec().fromArray(this.position, i * 3);
    for (let i = 0; i < this.index.length; i += 3) {
      const [a, b, c] = this.index.slice(i, i + 3);
      const p = at(a);
      const n = at(b).sub(p).cross(at(c).sub(p));
      for (const v of [a, b, c]) sums.get(keys[v]).add(n);
    }
    for (const n of sums.values()) n.normalize();
    return new Float32Array(keys.flatMap((k) => sums.get(k).toArray()));
  }
}

// Vlasy a vousy jedné postavy. Síť drží kostra: vršek hlava, dlouhé konce leží na ramenou.
// Rty v klidovém tvaru: výška linky mezi rty vůči očím, polovina šířky, výška horního a dolního rtu.
const LIPS = { male: [-0.0712, 0.029, 0.0077, 0.0095], female: [-0.0673, 0.0265, 0.0093, 0.0098] };

// Síla malovaných řas.
const LASHES = { male: 0.5, female: 1.15 };

const CUT = 0.6; // od jakého krytí bitmapy kreslí vlasy neprůhledné jádro
const MIN_LINKS = 10; // minimum článků v culíku nebo copu
const CHAIN_STEP = 1 / 120; // krok simulace v sekundách
// Chování řetízků. pins: kolik článků od kořene drží tělo; damping: kolik rychlosti článek za krok podrží
// (zbytek sebere vzduch a tření vlasů); stiff: jak silně ho táhne cíl u kořene a na konci; hang: jak moc cíl
// na konci visí dolů místo toho, aby se otáčel s hlavou; gravity: tíže navíc, aby se vlasy při švihu prověsily.
// tail: ohon (zužuje se, nepřeloží se), apart: odtlačuje se od ostatních ohonů.
const TAIL = { tail: true, apart: true, pins: 2, damping: 0.86, stiff: [0.02, 0.006], hang: 0.9, gravity: 0.3, spine: false };
// Dredů je hodně a už u kořínků se dotýkají. Rozrážení by je na ramenou rozkmitalo, chlupaté se klidně překryjí.
const DREAD = { ...TAIL, apart: false };
const LOOSE = { pins: 2, damping: 0.86, stiff: [0.05, 0.012], hang: 0.5, gravity: 0.3, spine: true };
const GRAVITY = 9.81;

export class Hair {
  constructor(body, skinMaterial, simplify, onCount) {
    this.skin = body.skins[0];
    this.rig = body.rig;
    this.patchSkin = body.patchSkin; // úprava shaderu kůže zvenku (třeba kůže schovaná v látce)
    this.surface = new HeadSurface(body.shape, this.skin);
    const { bones } = this.skin.skeleton;
    this.headBone = bones.findIndex((b) => b.name === 'head');
    this.spineBone = bones.findIndex((b) => b.name === 'spine_03');
    this.mesh = null;
    this.triangles = 0;
    this.budget = Infinity; // nejvyšší počet trojúhelníků vlasů a vousů
    this.reduce = latest(async () => {
      const { mesh } = this;
      if (!mesh) return;
      const { geometry } = mesh;
      await reduceCover(simplify, [{ geometry, full: this.full.index, position: this.full.position,
        current: () => (this.mesh === mesh ? this.full.index : null) }], this.budget, { prune: true });
      if (this.mesh !== mesh) return;
      this.triangles = geometry.index.count / 3;
      onCount?.();
    });
    this.swayUniform = { value: vec() };
    this.hairAge = { value: new THREE.Vector2() };
    this.solid = this.hairMaterial('solid');
    this.soft = this.hairMaterial('soft');
    this.browLine = { value: new Float32Array(17).fill(20) };
    this.eyeShadow = { value: new THREE.Vector4(0, 0, 0, 0) };
    this.female = body.sex === 'female';
    this.lashes = LASHES[body.sex];
    this.eyeRim = { value: body.sex === 'male' ? new THREE.Vector2(3.6, -6.3) : new THREE.Vector2(5.35, -5.1) };
    this.lips = { color: { value: new THREE.Color() }, strength: { value: 0.6 }, shape: { value: new THREE.Vector4(...LIPS[body.sex]) } };
    this.detail = { value: new THREE.Vector4() };
    this.flush = { value: 0 }; // ruměnec tváří 0–1
    this.paintSkin(skinMaterial, body.life);
    this.spring = { pos: vec(), vel: vec(), last: null, lastVel: vec() };
  }

  // solid: neprůhledné jádro, zapisuje hloubku a vrhá stín. soft: co z bitmapy zbylo, tedy průsvitné konečky
  // a odstávající vlasy, se prolne do scény. Lesk se táhne napříč prameny jako na skutečných vlasech.
  hairMaterial(kind) {
    const { strands, curls, roots } = hairTextures();
    const soft = kind === 'soft';
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.85, envMapIntensity: 0.3, map: strands, side: THREE.DoubleSide, alphaTest: soft ? 0.004 : CUT, transparent: soft, depthWrite: !soft,
    });
    material.customProgramCacheKey = () => `hair-${kind}`;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.hairAge = this.hairAge;
      shader.uniforms.sway = this.swayUniform;
      shader.uniforms.curls = { value: curls };
      shader.uniforms.roots = { value: roots };
      const shared = 'varying vec3 vRest;\nvarying vec3 vSide;\nvarying float vFuzz;\nvarying float vShell;\nvarying float vRoot;\nvarying vec2 vCard;\n';
      shader.vertexShader = `attribute float swayWeight;\nattribute float fuzz;\nattribute float shell;\nattribute float root;\nattribute vec2 card;\nuniform vec3 sway;\n${shared}${shader.vertexShader}`
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = position;\nvSide = normal;\nvFuzz = fuzz;\nvShell = shell;\nvRoot = root;\nvCard = card;
        transformed += sway * swayWeight;`);
      shader.fragmentShader = `uniform vec2 hairAge; uniform sampler2D curls;\nuniform sampler2D roots;\n${shared}${shader.fragmentShader}`
        // Původní barva vrcholu musí být známá před přimícháním stříbrných vlasů.
        .replace('#include <color_fragment>', '')
        .replace('#include <map_fragment>', `
        #include <color_fragment>
        vec4 strand = texture2D(map, vMapUv);
        if (vShell > 4.5) {
          // Chomáček ježka: plný uprostřed, na okrajích a ke špičce se rozpadá na jednotlivé vlasy.
          strand.a *= 1.0 - smoothstep(0.35, 1.0, abs(vCard.x) + 0.35 * vMapUv.y);
        } else if (vShell > 3.5) {
          // Jemné vlasy u čela zůstávají průsvitné i uprostřed pásku.
          strand.a = vCard.y * 0.51 * (1.0 - smoothstep(0.1, 1.0, abs(vCard.x)));
        } else if (vShell > 0.5) {
          // Pramen: okraje roztřepené vlas po vlasu, začátek se pozvolna vynoří z vrstvy pod ním.
          float ragged = texture2D(roots, vec2(vMapUv.x * 5.0, vMapUv.y * 0.6)).r - 0.5;
          strand.a *= 1.0 - smoothstep(0.45, 1.0, abs(vCard.x) + ragged * 0.6);
          strand.a *= smoothstep(0.0, 1.0, vCard.y * 1.3 + ragged * 0.5);
        } else if (vFuzz > 0.5) {
          // Kudrlinky nemají směr, promítají se ze tří stran podle natočení povrchu.
          vec3 w = pow(abs(normalize(vSide)), vec3(4.0));
          vec3 q = vRest * 11.0;
          float curl = (texture2D(curls, q.zy).r * w.x + texture2D(curls, q.xz).r * w.y + texture2D(curls, q.xy).r * w.z) / (w.x + w.y + w.z);
          // Vnější vrstvy tvoří jen nejvyšší kudrlinky, obrys je proto načechraný.
          strand = vec4(vec3(0.16 + curl * 0.85), vFuzz < 1.5 ? 1.0 : smoothstep(0.0, 0.16, curl - 0.2 - 0.11 * (vFuzz - 1.0)));
        }
        // U kůže vlasy řídnou: vlas po vlasu mizí, až zbude jen malba na kůži jako u vyholené hlavy.
        if (vRoot > 0.001) {
          float n = texture2D(roots, vec2(vMapUv.x * 3.0, vMapUv.y * 1.5)).r;
          float threshold = mix(0.27, 0.86, n);
          strand.a *= 1.0 - smoothstep(threshold - 0.14, threshold + 0.14, vRoot);
        }
        ${soft ? `if (strand.a >= ${CUT.toFixed(2)}) discard; // to už nakreslilo jádro` : ''}
        // Tmavší kořínky a mírně světlejší konce, plynule po délce pramene.
        float lift = mix(0.83, 1.06, smoothstep(0.0, 0.88, vMapUv.y)) * (1.0 - 0.22 * vRoot);
        // Stejný odstín po celé délce pramene. Při oddálení splyne do průměru.
        float strandId = vMapUv.x * 164.0;
        float seedHair = fract(sin(floor(strandId) * 17.371 + vShell * 9.43) * 1254.51);
        float grey = mix(1.0 - step(hairAge.x, seedHair), hairAge.x, 0.44 + 0.56 * smoothstep(0.35, 1.5, fwidth(strandId)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.64, 0.63, 0.60) * (0.22 + 0.78 * hairAge.x * hairAge.x), grey);
        strand.a *= 1.0 - hairAge.y * (0.18 + 0.36 * step(0.5, vShell));
        diffuseColor.rgb *= strand.r * 2.0 * mix(lift, 1.0, step(0.5, vFuzz));
        diffuseColor.a *= strand.a;`)
        // Rub pláště je vidět hlavně v záhybech, kde se plášť přeloží. Svítí se proto jako líc, jinak by záhyby
        // byly tmavé zuby. Vnitřek účesu tmavý zůstane, ten ztmavuje barva vrcholů.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Lesk vlasů (Kajiya–Kay): vlas je tenký válec, odlesk tvoří pruh napříč prameny. Bílý pruh odráží povrch vlasu,
        // druhý, posunutý ke konečkům, prošel vlasem a má jeho barvu. Směr vlasu je směr, kterým roste v.
        #if NUM_DIR_LIGHTS > 0
        if (vFuzz < 0.5) {
          vec3 dpx = dFdx(-vViewPosition);
          vec3 dpy = dFdy(-vViewPosition);
          vec2 dux = dFdx(vMapUv);
          vec2 duy = dFdy(vMapUv);
          vec3 along = cross(dpy, normal) * dux.y + cross(normal, dpx) * duy.y;
          if (dot(along, along) > 1e-20) {
            along = normalize(along);
            float grain = strand.r * 2.0; // jednotlivé vlasy lesknou každý trochu jinak
            for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
              vec3 L = directionalLights[i].direction;
              vec3 H = normalize(L + geometryViewDir);
              float facing = smoothstep(-0.1, 0.35, dot(normal, L));
              // Posun pruhu se mění vlas od vlasu, takže lesk nesleduje hrany sítě.
              // Na šikmém pohledu rozšiř pruh podle velikosti pixelu.
              float shift = (grain - 1.0) * 0.35;
              float t1 = dot(normalize(along + normal * (0.1 + shift)), H);
              float t2 = dot(normalize(along - normal * (0.2 - shift)), H);
              float blur = clamp(length(vec2(dux.x, duy.x)) * 30.0, 0.0, 1.0);
              float first = pow(max(0.0, 1.0 - t1 * t1), mix(48.0, 19.0, blur)) * (1.0 - 0.36 * blur);
              float second = pow(max(0.0, 1.0 - t2 * t2), 12.0);
              reflectedLight.directSpecular += directionalLights[i].color * facing * grain
                * (mix(vec3(0.01), diffuseColor.rgb * 0.04, 0.5) * first + diffuseColor.rgb * 0.1 * second);
            }
          }
        }
        #endif`);
    };
    return material;
  }

  // Strniště a pokožka pod vlasy se malují přímo do povrchu hlavy, nestojí žádné trojúhelníky.
  paintSkin(base, life) {
    const { data, center0 } = this.surface;
    data.mesh.geometry.setAttribute('restPosition', new THREE.BufferAttribute(data.position0, 3));
    this.paint = { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) };
    this.paint.value.needsUpdate = true;
    this.browPaint = { value: drawBrow({ thick: 0 }) };
    this.skinMaterial = base.clone();
    this.skinMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.motion = life.motion;
      shader.uniforms.mood = life.mood;
      shader.uniforms.skinDetail = this.detail;
      shader.uniforms.skinFlush = this.flush;
      shader.uniforms.hairPaint = this.paint;
      shader.uniforms.browPaint = this.browPaint;
      const eye = this.surface.eye0.clone().sub(center0);
      shader.uniforms.browLine = this.browLine;
      shader.uniforms.eyeRim = this.eyeRim;
      shader.uniforms.eyeShadow = this.eyeShadow;
      shader.uniforms.lidCenters = life.lidCenters;
      shader.uniforms.lidScale = life.lidScale;
      shader.uniforms.eyeAt = { value: new THREE.Vector4(eye.x, eye.y, eye.z, this.lashes) };
      shader.uniforms.lipColor = this.lips.color;
      shader.uniforms.lipStrength = this.lips.strength;
      shader.uniforms.lipShape = this.lips.shape;
      shader.uniforms.headCenter = { value: center0 };
      shader.vertexShader = `uniform vec3 lidCenters[2]; uniform vec2 lidScale;\nattribute vec3 restPosition;\nattribute float blood;\nuniform vec4 mood, motion, eyeAt, lipShape; uniform vec3 headCenter;\nvarying float lidTravel; varying vec3 vHead; varying float vBlood;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHead = restPosition - headCenter;\nvBlood = blood;' + animateSkin);
      shader.vertexShader = correctiveShader(shader.vertexShader);
      this.patchSkin?.(shader);
      shader.fragmentShader = `uniform vec4 motion; uniform vec4 skinDetail; uniform float skinFlush; uniform sampler2D hairPaint;\nuniform sampler2D browPaint;\nuniform vec3 lipColor;\nuniform float lipStrength;\nuniform vec4 lipShape;\nuniform vec4 eyeAt;\nuniform vec4 eyeShadow; uniform vec2 eyeRim;\nuniform float browLine[17];\nvarying float lidTravel; varying vec3 vHead; varying float vBlood;\n${skinFunctions}\n${shader.fragmentShader}`
        .replace('#include <color_fragment>', `#include <color_fragment>
        // Řasy a stín kolem oka. Víčko leží na kouli, stačí tedy vzdálenost od jejího středu (v mm).
        vec3 eye = (vec3(abs(vHead.x), vHead.yz) - eyeAt.xyz) * 1000.0;
        ${skinTone}
        float lid = length(eye);
        if (vHead.z > 0.0 && eye.y > -50.0 && eye.y < 65.0) {
          vec2 uv = vec2(vHead.x * 1000.0, eye.y);
          vec2 cell = floor(uv / 3.2);
          float seed = fract(sin(dot(cell, vec2(41.123, 17.73))) * 43758.54);
          vec2 spot = fract(uv / 3.2) - 0.25 - 0.5 * fract(vec2(seed * 19.0, seed * 31.0));
          float mask = exp(-abs(eye.y + 17.0) * 0.085) * (1.0 - smoothstep(40.0, 62.0, abs(uv.x)));
          float freckles = (1.0 - smoothstep(0.06, 0.22, length(spot))) * step(seed, skinDetail.x);
          diffuseColor.rgb *= 1.0 - vec3(0.32, 0.48, 0.55) * mask * freckles;
        }
        ${skinWrinkles}
        // Líčení v klidových souřadnicích sleduje víčka i při změně sklonu a velikosti očí.
        if (eyeShadow.a > 0.0 && lid < 42.0) {
          float x = eye.x / 15.0;
          float y = eye.y - 1.8 * x;
          float outerLid = smoothstep(-1.0, 0.8, x);
          float arch = 5.2 * max(0.0, 1.0 - x * x);
          // Stín slábne od záhybu víčka až k obočí. Výšku čteme ze stejné křivky jako chloupky.
          float sampleX = clamp(abs(vHead.x) * (16.0 / ${BROW_AREA.width}), 0.0, 16.0);
          int i = min(int(sampleX), 15);
          float browY = mix(browLine[i], browLine[i + 1], sampleX - float(i)) - 3.0 * skinDetail.w;
          float rise = smoothstep(arch, browY + 2.0, eye.y);
          float browFade = 1.0 - smoothstep(browY - 11.0, browY + 3.0, eye.y);
          // Za koutkem se stín lehce zvedá ke spánku a rozplývá se i podél spodního okraje.
          float wing = smoothstep(0.55, 1.9, x);
          float upperLid = smoothstep(-4.5, 2.5 + 6.0 * wing, y)
                         * (1.0 - 0.62 * rise) * browFade;
          float lowerLid = 0.28 * (1.0 - smoothstep(0.0, 7.0, abs(y + 0.8 * arch)));
          float edge = smoothstep(-1.5, -0.5, x) * (1.0 - smoothstep(0.65, 2.1, x));
          float mask = mix(lowerLid, 1.0, upperLid) * edge * smoothstep(-15.0, 5.0, eye.z);
          float alpha = eyeShadow.a * mask * mix(0.5, 1.0, outerLid);
          vec3 pigment = sqrt(eyeShadow.rgb) * mix(1.0, 0.72, outerLid);
          vec3 tinted = mix(sqrt(diffuseColor.rgb), pigment, alpha);
          diffuseColor.rgb = tinted * tinted;
        }
        eye.y += lidTravel * 1000.0;
        ${lidShade}
        // Přirozené zastínění nosních dírek, koutků a vnitřku boltce.
        float nostril = patchAt(faceXY, vec2(9.5, -42.0), vec2(4.0, 2.7)) * smoothstep(0.08,0.094,vHead.z);
        float cornerShade = patchAt(faceXY, vec2(lipShape.y*1000.0, lipShape.x*1000.0-2.0), vec2(3.2,2.1));
        float ear = smoothstep(71.0,80.0,faceXY.x) * patchAt(vec2(vHead.z*1000.0,eye.y),vec2(-7,-20),vec2(9,12));
        diffuseColor.rgb *= 1.0 - vec3(0.52,0.6,0.61) * nostril - 0.29 * cornerShade * faceMask - vec3(0.18,0.35,0.32)*ear;
        // Boltce proti světlu prosvítají, prsty přidá osvětlení podle zakřivení.
        skinThin = smoothstep(0.066, 0.077, abs(vHead.x)) * patchAt(vec2(vHead.z*1000.0, eye.y), vec2(-9.0, -18.0), vec2(17.0, 26.0));
        float ala = patchAt(faceXY, vec2(12.0,-38.0), vec2(6.0,6.0));
        skinThin = max(skinThin, 0.46 * ala * smoothstep(0.08,0.11,vHead.z));
        float bloodAmount = vBlood + 0.4 * skinThin; // uši jsou prokrvené
        ${bloodTint}
        // Pigment a póry i mimo obličej, pod barvou rtů a vousů.
        diffuseColor.rgb *= 1.0 + texelDetail.r * vec3(0.10, 0.16, 0.18);
        float skinPores = texelDetail.b * 0.000055 + grain * 0.00002 + wrinkle * 0.001;
        // Rty: obrys se srdíčkem nahoře a obloukem dole, koutky klesají.
        float lipMask = 0.0;
        if (vHead.z > 0.0) {
          float across = min(abs(vHead.x) / lipShape.y, 1.0);
          float curve = 1.0 - across * across;
          float v = vHead.y + ${(center0.y - this.surface.eyeY).toFixed(5)} - lipShape.x + 0.002 * across * across;
          float bow = 1.0 - 0.22 * exp(-vHead.x*vHead.x / 0.00001225);
          float inside = v > 0.0 ? lipShape.z * pow(curve, 0.8) * bow - v : lipShape.w * pow(curve, 0.7) + v;
          lipMask = smoothstep(-0.0014, 0.0015, inside) * smoothstep(0.0, 0.06, curve);
          // Barva je poloprůhledná, kůže pod ní prosvítá. Míchá se v odmocnině, tedy zhruba tak, jak světlost vnímá oko.
          vec3 tint = mix(sqrt(diffuseColor.rgb), sqrt(lipColor), lipStrength - skinDetail.z * 0.18);
          float lines = skinNoise(vec2(vHead.x * (970.0 - v*8500.0), v*160.0));
          tint *= 1.0 + 0.07 * lines * (1.0 - smoothstep(0.5, 1.6, pixel)) - 0.055 * smoothstep(0.0,0.004,v);
          diffuseColor.rgb = mix(diffuseColor.rgb, tint * tint * (1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.0015, abs(v)))), lipMask);
        }
        if (vHead.y > -0.165) {
          float row = acos(vHead.y / length(vHead)) / ${THETA.toFixed(5)};
          if (row < 1.0) {
            vec4 paint = texture2D(hairPaint, vec2(atan(vHead.x, vHead.z) / 6.2831853, row));
            diffuseColor.rgb = mix(diffuseColor.rgb, paint.rgb, paint.a);
          }
          // Obočí se promítá zepředu, na obě strany stejně.
          vec2 browUv = vec2(abs(vHead.x) / ${BROW_AREA.width}, (vHead.y + 0.003 * skinDetail.w + ${(center0.y - this.surface.eyeY - BROW_AREA.low).toFixed(5)}) / ${(BROW_AREA.high - BROW_AREA.low).toFixed(5)});
          vec4 brow = texture2D(browPaint, browUv); // mimo podmínku, jinak na hraně výřezu vzniká linka
          if (vHead.z > 0.0 && browUv.x < 1.0 && browUv.y > 0.0 && browUv.y < 1.0) {
            diffuseColor.rgb = mix(diffuseColor.rgb, brow.rgb, brow.a);
          }
        }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(mix(roughnessFactor - sheen, 0.44, lipMask) + grain * 0.11 + texelDetail.b * 0.16, 0.32, 0.86);');
      patchSurface(shader, 'vHead * 12.0');
      shader.fragmentShader = skinLighting(shader.fragmentShader)
        .replace('normal = skinBump(', 'skinThin = max(skinThin, smoothstep(70.0, 160.0, skinCurve) * step(0.17, length(vHead)));\n      normal = skinBump(');
    };
  }

  // Postaví účes a vousy znovu podle parametrů a současného tvaru postavy.
  // cover = pokrývka hlavy: { hidden: vlasy nejsou vůbec vidět, press(p): stlačí bod vlasů pod pokrývku }, nebo null.
  build(source, { silver = 0, thinning = 0, character = 0 } = {}, cover = null) {
    this.hat = cover?.press ?? null;
    this.hairAge.value.set(silver, thinning);
    const { hair: cut, brow } = source;
    const groom = {
      ...source,
      hair: { ...cut, thinning, volume: cut.volume * (1 - 0.65 * thinning) },
      brow: { ...brow, arch: clamp(brow.arch - 0.22 * character, 0, 1),
        thick: Math.min(1, brow.thick * (1 + 0.32 * character)),
        density: Math.min(1, brow.density * (1 + 0.18 * character) * (1 - 0.3 * thinning)) },
    };
    if (this.mesh) {
      this.mesh.removeFromParent();
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    this.halo?.removeFromParent();
    this.halo = null;
    this.triangles = 0;
    this.bottom = -Infinity; // nejnižší bod vlasů a vousů v klidové póze; bez nich na každé změně tvaru záleží
    this.chains = [];
    this.bindings = [];
    this.bound = null;
    this.field = null;
    this.drawPaint(groom);
    const browColor = new THREE.Color(source.color).lerp(new THREE.Color('#cecac2'), 0.65 * silver ** 2);
    this.paintBrow({ ...groom, color: '#' + browColor.getHexString() });
    const { hair, beard } = groom;
    if (!hasHair(hair) && !hasBeard(beard)) return;
    this.surface.update();
    this.builder = new Builder();
    this.hairColor = new THREE.Color(groom.color);
    // Pod kuklou nejsou vlasy vidět, vousy vyčnívají otvorem pro obličej.
    if (hairLength(hair.length) > 0.006 && !cover?.hidden) this.growHair(hair);
    if (hasBeard(beard)) this.growBeard(beard);
    if (this.builder.index.length) {
      const geo = this.builder.geometry(this.headBone, this.spineBone);
      if (this.hat) {
        const pos = geo.attributes.position, p = vec();
        for (let i=0; i<pos.count; i++) {
          this.hat(p.fromBufferAttribute(pos,i));
          pos.setXYZ(i,p.x,p.y,p.z);
        }
        geo.computeVertexNormals();
      }
      // Jádro a průsvitný průchod sdílejí síť i kostru, liší se jen materiálem.
      const [solid, halo] = [this.solid, this.soft].map((material) => {
        const mesh = new THREE.SkinnedMesh(geo, material);
        mesh.bind(this.skin.skeleton, this.skin.bindMatrix);
        mesh.frustumCulled = false;
        this.skin.add(mesh);
        return mesh;
      });
      solid.castShadow = solid.receiveShadow = halo.receiveShadow = true;
      halo.renderOrder = 1; // až po všem neprůhledném, jinak by se neměl s čím prolnout
      this.mesh = solid;
      this.halo = halo;
      this.triangles = geo.index.count / 3;
      geo.computeBoundingBox();
      this.bottom = geo.boundingBox.min.y;
      // Řetízky pak vrcholy posouvají, zjednodušuje se klidový účes.
      this.full = { index: geo.index, position: geo.attributes.position.array.slice() };
      this.bindChains(geo);
      this.reduce();
    }
    this.builder = null;
  }

  // Každý pohyblivý vrchol se naváže na nejbližší místo jednoho nebo dvou nejbližších řetízků (podle vzdálenosti),
  // takže se síť mezi sousedními řetízky neroztrhne. Takové vrcholy nese jen hlava; kam je dát, určí řetízky.
  bindChains(geo) {
    const position = geo.attributes.position;
    const weights = geo.attributes.skinWeight;
    const point = vec();
    const closest = vec();
    const nearest = (chain) => {
      const { path } = this.chains[chain];
      let best = { d: Infinity };
      for (let k = 0; k + 1 < path.length; k++) {
        const a = path[k];
        const ab = path[k + 1].clone().sub(a);
        const t = clamp(point.clone().sub(a).dot(ab) / (ab.lengthSq() || 1), 0, 1);
        closest.copy(a).addScaledVector(ab, t);
        const d = closest.distanceTo(point);
        if (d < best.d) best = { d, chain, k, t, offset: point.clone().sub(closest) };
      }
      return best;
    };
    const list = [];
    for (const { from, to, chains, moving } of this.bindings) {
      for (let v = from; v < to; v++) {
        if (!moving(v)) continue;
        point.fromBufferAttribute(position, v);
        const [a, b] = chains.map(nearest).sort((x, y) => x.d - y.d);
        const w = b ? b.d / (a.d + b.d + 1e-9) : 1;
        list.push({ v, a, b: b ?? a, w });
        // Pohyb už spočítala simulace včetně kontaktu. Shader by přidal druhý posun.
        geo.attributes.swayWeight.setX(v, 0);
        weights.setXYZW(v, 1, 0, 0, 0);
      }
    }
    weights.needsUpdate = true;
    const n = list.length;
    const ints = new Uint32Array(n * 5);
    const floats = new Float32Array(n * 12);
    list.forEach(({ v, a, b, w }, i) => {
      ints.set([v, a.chain, a.k, b.chain, b.k], i * 5);
      floats.set([a.t, ...a.offset.toArray(), b.t, ...b.offset.toArray(), w, ...[0, 1, 2].map((k) => geo.attributes.normal.getComponent(v, k))], i * 12);
    });
    this.bound = { n, ints, floats };
    this.chainTime = 0;
    // Tělo, kterým vlasy neprojdou, z polygonů postavy.
    this.field = this.chains.length ? new BodyField(this.surface.data, this.skin.skeleton) : null;
  }


  // Barva kůže a rtů; vlasy a obočí mají barvu v popisu účesu.
  // Nenalíčené oči a rty mají přirozený odstín podle kůže, u žen výraznější.
  setColors({ skin, lips, shadow, shadowStrength = 65 }) {
    const tint = new THREE.Color(shadow ?? naturalLids(skin));
    const bare = this.female ? 0.34 : 0.26;
    this.eyeShadow.value.set(tint.r, tint.g, tint.b, shadow ? Math.max(bare, shadowStrength / 100) : bare);
    this.lips.strength.value = lips ? 0.8 : this.female ? 0.72 : 0.6;
    this.skinMaterial.color.set(skin);
    this.lips.color.value.set(lips ?? naturalLips(skin));
  }

  // Náhradní materiál pro zobrazení normál, null = skutečné vlasy.
  show(material) {
    if (this.mesh) this.mesh.material = material ?? this.solid;
    if (this.halo) this.halo.visible = !material;
  }

  // --- čtení povrchu hlavy ---
  // Řádek mapy, ve kterém sloupec s azimutem phi klesne na výšku u.
  rowAt(phi, u) {
    const col = ((phi / (Math.PI * 2) + 1) % 1) * COLS;
    const p = [0, 0, 0];
    let last = Infinity;
    for (let r = 0; r < ROWS; r++) {
      this.surface.sampleAt(this.surface.rest, 3, col, r, p);
      if (p[1] <= u) return r ? r - clamp((u - p[1]) / (last - p[1] || 1), 0, 1) : 0;
      last = p[1];
    }
    return ROWS - 1;
  }

  // Bod povrchu: poloha p, klidové souřadnice q a směr ven n.
  spot(phi, row) {
    const { surface } = this;
    const col = ((phi / (Math.PI * 2) + 1) % 1) * COLS;
    const read = (array) => vec().fromArray(surface.sampleAt(array, 3, col, row, [0, 0, 0]));
    const dir = surface.direction(col, row, vec());
    const radius = surface.sampleAt(surface.radius, 1, col, row, [0])[0];
    // Skutečný bod kůže; u uší zkrácený, aby je plášť neobtahoval.
    const p = read(surface.point).sub(surface.center);
    p.multiplyScalar(Math.min(1, radius / p.length())).add(surface.center);
    return { p, q: read(surface.rest), n: dir };
  }

  spineWeight(limit = 0.92) {
    const { eye, scale } = this.surface;
    return (p) => limit * smoothstep(-(p.y - eye.y) / scale, 0.1, 0.24);
  }

  // --- vlasy ---
  growHair(hair) {
    if (hair.crown === 'mohawk') { this.growMohawk(hair); return; }
    if (hair.comb === 'up' && hair.curl > 0.5 && hair.tie === 'none') { this.growAfro(hair); return; }
    const { surface } = this;
    const s = surface.scale;
    const random = randomizer(11);
    const length = hairLength(hair.length);
    const tied = hair.tie !== 'none';
    const loose = !tied && !hair.dreads && length > 0.11; // vlasy, které visí pod hlavou
    // Ježek: krátké vlasy vyčesané nahoru netvoří plášť z pramenů, ale husté stojící chomáčky nad tenkou podkladní vrstvou.
    const spiky = hair.comb === 'up' && !tied && !hair.dreads && hair.curl < 0.5 && length < 0.03;
    const part = hair.comb === 'side' ? PART[hair.part] : undefined;
    const bottom = 0.105 - length;
    // Hrany účesu: kde se vlasy dělí a kde začíná obličej, musí mít vlastní sloupce.
    const angles = [0, 0.10, 0.20, 0.32, 0.45, 0.57, 0.68, 0.8, FACE - 0.05, FACE, 1.12, 1.3, 1.5, 1.72, 1.95, 2.2, 2.45, 2.7, 2.92];
    const phis = [-Math.PI, ...angles.slice(1).map((a) => -a).reverse(), ...angles, Math.PI];
    const ridge = phis.map(() => random() * 2 - 1);
    const cut = phis.map(() => random() - 0.5);
    ridge[phis.length - 1] = ridge[0];
    cut[phis.length - 1] = cut[0];
    const bodyOf = spiky ? 0.0025 : tied || hair.dreads ? 0.005 + 0.007 * hair.volume
      : loose ? 0.009 + 0.02 * hair.volume
        : Math.min(length * 0.75, 0.006 + 0.02 * hair.volume);

    // Tloušťka účesu v místě q.
    const thickness = (q, c, along) => {
      const az = azimuth(q.x, q.z);
      const top = THREE.MathUtils.smootherstep(q.y, curve(TOP_LINE, az) - 0.045, curve(TOP_LINE, az) + 0.035); // bez schodu mezi temenem a boky
      let t = bodyOf * (loose ? 1 : lerp(hair.sides, 1, top));
      if (!tied) t *= lerp(0.85, 1.2, top);
      if (hair.comb === 'back' && !tied) t += Math.min(length, 0.09) * 0.45 * hair.volume * smoothstep(q.z, 0.04, 0.12) * top; // vyčesané čelo
      if (part !== undefined && q.z > -0.01) t *= 1 - 0.7 * bump(q.x - part, 0.011) * top;
      // Hrubé vlny a chomáče místo jednotlivých pramenů.
      const clump = (0.12 + 0.23 * hair.messy) * ridge[c];
      t *= 1 + clump * smoothstep(along, 0.15, 0.7);
      if (!tied) t *= 1 + hair.messy * 0.32 * Math.sin(c * 5.3 + along * 17) * smoothstep(along, 0, 0.2);
      return t * (1 + hair.curl * 0.3 * Math.sin(q.y * 190 + c * 2.4) * Math.cos(q.x * 130 + q.z * 110));
    };

    // Sloupec pláště vede od temene k vlasové linii a u dlouhých vlasů dál dolů.
    const HEAD = [0, 0.16, 0.34, 0.52, 0.7, 0.85, 0.95, 1];
    const drops = loose ? clamp(Math.ceil((length - 0.1) / (hair.curl > 0.2 ? 0.024 : 0.065)) + 1, 2, 14) : 0;
    const napeLength = hair.nape ? hairLength(hair.nape) : 0;
    const tailDrops = napeLength ? 4 : 0;
    const extra = Math.max(drops, tailDrops, hair.fringe ? 2 : 0);

    const plans = phis.map((phi) => {
      const az = Math.abs(phi);
      const hairline = scalpLine(hair, phi);
      let from = Infinity;
      if (hair.crown === 'balding') from = curve(BALD_EDGE, az);
      if (hair.crown === 'tonsure') from = TONSURE;
      const shaved = hair.sides <= 0.02;
      // Delší vlasy (od sestřihu výš) nad uchem nekončí u kořínků, ale přepadají přes jeho horní okraj.
      // Svázané vlasy jsou přitažené, uchem se jen dotknou.
      const overEar = hair.crown === 'mohawk' ? 0 : (tied ? 0.006 : 0.011) * smoothstep(length, 0.02, 0.045) * smoothstep(az, 0.95, 1.2) * (1 - smoothstep(az, 1.85, 2.1));
      const to = shaved ? Math.max(hairline, curve(TOP_LINE, az)) : hairline - overEar;
      const nape = napeLength && az > 1.9;
      const falls = (loose && az >= FACE && bottom < hairline - 0.004) || nape;
      const fringe = hair.fringe > 0 && az < 0.75;
      return { phi, az, from, to, falls, fringe, nape, blunt: shaved, empty: from < to + 0.006 };
    });

    const columns = plans.map((plan, i) => {
      if (plan.empty) return null;
      const c = i % (plans.length - 1); // první a poslední sloupec se v týlu potkají
      const { phi, az } = plan;
      const rim = plans[i - 1]?.empty || plans[i + 1]?.empty ? 0 : 1; // okraj pláště dosedne na kůži
      const start = plan.from === Infinity ? 0 : this.rowAt(phi, plan.from);
      const end = this.rowAt(phi, plan.falls ? Math.max(plan.to, 0.012) : plan.to);
      const column = [];
      for (const k of HEAD) {
        // U pěšinky se prameny stáčejí ke spánkům, u kůže drží původní vlasovou linii.
        const sweep = part === undefined || plan.fringe ? 0 : Math.tanh((phi - part * 12) * 4)
          * (1 - smoothstep(az, 0.65, 1.2)) * Math.sin(k * Math.PI) * 0.24;
        const { p, q, n } = this.spot(phi + sweep, lerp(start, end, k));
        let t = thickness(q, c, k) * rim;
        // K okraji účesu se plášť sklání ke kůži pozvolna, aby nevypadal jako nasazená čepice.
        const edge = !plan.falls && !plan.fringe;
        // U čela okraj řídne pozvolna; na bocích a vzadu drží vlasy tloušťku až skoro k linii, jinak kolem uší
        // zůstane pruh holé kůže, jako by byly vyholené. Přitažené vlasy drží tloušťku nejdéle.
        const taper = plan.blunt ? 0.36 : tied ? 0.16 : lerp(0.44, 0.08, smoothstep(az, 0.6, 1.0));
        if (edge) t *= smoothstep(1 - k, 0, taper);
        if (plan.from !== Infinity) t *= clamp(k / 0.35, 0, 1) ** 0.8;
        // Jak moc tu vlasy řídnou a nechávají prosvítat kůži.
        const root = rim ? Math.max(edge ? smoothstep(k, plan.blunt ? 0.76 : lerp(0.85, 0.93, smoothstep(az, 0.6, 1.0)), 1) : 0, plan.from !== Infinity ? 1 - smoothstep(k, 0, 0.35) : 0) : 1;
        const groove = part !== undefined && q.z > 0 ? bump(q.x - part, 0.009) * smoothstep(q.y, 0.06, 0.08) : 0;
        p.addScaledVector(n, (t - (t < 0.001 ? 0.002 : 0)) * s);
        column.push({ p, tone: (0.94 + 0.12 * ridge[c]) * (1 - 0.4 * groove), v: plan.falls || plan.fringe ? k * 0.4 : k * TIP * 0.98, root });
      }
      const last = column.at(-1);
      if (plan.falls) {
        const level = plan.nape && !loose ? 0.105 - napeLength : bottom;
        this.drape(column, plan, { level: level + cut[c] * (0.012 + 0.05 * hair.messy), extra, body: bodyOf, hair, ridge: ridge[c], c });
      } else if (plan.fringe) {
        // Ofina: plášť pokračuje přes čelo až nad oči.
        const low = lerp(0.056, 0.026, hair.fringe) + cut[c] * 0.006 + (az > 0.55 ? 0.012 : 0);
        for (let i = 1; i <= extra; i++) {
          const k = Math.min(1, i / 2);
          const { p, n } = this.spot(phi, this.rowAt(phi, lerp(plan.to, low, k)));
          column.push({ p: p.addScaledVector(n, lerp(bodyOf, 0.005, k) * s), tone: last.tone * lerp(1, 1.08, k), v: lerp(0.4, TIP, k) });
        }
        // Roztřepené konečky přesahují přes hranu střihu.
        const { p, n } = this.spot(phi, this.rowAt(phi, low - 0.011));
        p.addScaledVector(n, 0.004 * s);
        for (let i = 0; i < 3; i++) column.push({ p: p.clone(), tone: 1.05, v: 1 });
      } else for (let i = 0; i < extra + 3; i++) column.push({ ...last, p: last.p.clone() });
      return column;
    });
    const from = this.builder.count;
    this.builder.sheet(columns, this.hairColor, this.spineWeight(), (c) => phis[c] * TILE_AROUND, hair.curl > 0.6 ? 1 : 0, spiky ? 0 : 3);
    if (spiky) this.growSpikes(hair, length);
    // Padající vlasy vedou vodicí řetízky, jeden na sloupec: od spánku nebo týla až po konečky.
    const guides = [];
    columns.forEach((column, i) => {
      if (!column || !plans[i].falls) return;
      const path = column.slice(HEAD.length - 3, HEAD.length + extra + 1).map(({ p }) => p.clone());
      guides.push(this.addChain(path, LOOSE, (0.004 + bodyOf * 0.45) * s));
    });
    const { sway } = this.builder;
    if (guides.length) this.bindings.push({ from, to: this.builder.count, chains: guides, moving: (v) => sway[v] > 0 });
    if (length > 0.018 && hair.crown !== 'balding' && hair.sides > 0.02) this.hairlineStrands(hair, part);
    if (hair.dreads) this.growDreads(hair, length);
    if (tied) for (const knot of this.knots(hair.tie)) this.tail(hair, knot, length);
  }

  // Ježek: husté chomáčky stojí z kůže, mírně skloněné nahoru a dozadu. Každý chomáček tvoří dva překřížené
  // zužující se pásky, aby byl vidět z každé strany. U vlasové linie a na bocích (podle hair.sides) jsou kratší.
  growSpikes(hair, length) {
    const random = randomizer(77);
    const s = this.surface.scale;
    const builder = this.builder;
    const tall = clamp(length * 0.8, 0.006, 0.02);
    const count = 4200;
    const up = vec(0, 1, 0);
    for (let i = 0; i < count; i++) {
      // Rovnoměrně po kulovém vrchlíku: azimut náhodně, výška podle plochy.
      const phi = (random() * 2 - 1) * Math.PI;
      const az = Math.abs(phi);
      const line = scalpLine(hair, phi);
      const end = this.rowAt(phi, line);
      const row = end * Math.sqrt(random());
      const { p, q, n } = this.spot(phi, row);
      const above = q.y - line; // vzdálenost nad vlasovou linií
      const top = smoothstep(q.y, curve(TOP_LINE, az) - 0.04, curve(TOP_LINE, az) + 0.03);
      const h = tall * lerp(hair.sides, 1, top) * smoothstep(above, -0.002, 0.02) * (0.8 + 0.4 * random()) * (1 + hair.messy * (random() - 0.5));
      if (h < 0.002) continue;
      // Směr: od kůže, skloněný nahoru a od čela dozadu, s trochou neklidu.
      const dir = n.clone().multiplyScalar(1.2).addScaledVector(up, 0.45 + 0.3 * smoothstep(az, 0.3, 1.2)).addScaledVector(vec(0, 0, -1), 0.25 * smoothstep(q.z, 0, 0.08))
        .add(vec(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.3 + hair.messy)).normalize();
      const side = vec().crossVectors(dir, n).normalize();
      if (side.lengthSq() < 0.5) side.set(Math.cos(phi), 0, -Math.sin(phi));
      const width = (0.002 + random() * 0.0014) * s;
      const tone = 0.78 + 0.34 * random();
      const u = random();
      const root = p.clone().addScaledVector(n, -0.0008 * s);
      for (const across of [side, vec().crossVectors(dir, side).normalize()]) {
        for (let j = 0; j <= 2; j++) {
          const t = j / 2;
          // Chomáček se ke špičce zužuje a trochu ohýbá nahoru.
          const at = root.clone().addScaledVector(dir, h * t * s).addScaledVector(up, 0.15 * h * t * t * s);
          const w = width * (1 - 0.85 * t);
          const v = builder.count;
          for (const sign of [-1, 1]) {
            builder.vertex(at.clone().addScaledVector(across, w * sign), u + sign * 0.004, t * TIP,
              this.hairColor, tone * (0.8 + 0.3 * t), 0, 0, 0, 5, 0, sign, 1);
          }
          if (j) builder.index.push(v - 2, v, v - 1, v - 1, v, v + 1);
        }
      }
    }
  }

  // Krátké jemné vlasy vyrůstají přímo z povrchu hlavy. Zrno se mezi pózami nemění.
  hairlineStrands(hair, part) {
    const random = randomizer(123);
    const scale = this.surface.scale;
    const builder = this.builder;
    const count = 195;
    for (let i = 0; i < count; i++) {
      const phi = ((i + random()) / count - 0.5) * 2.26;
      if (hair.fringe && Math.abs(phi) < 0.72) continue;
      const side = Math.sign(phi - (part ?? 0) * 12);
      const start = this.rowAt(phi, scalpLine(hair, phi) - random() ** 2 * 0.0045);
      const sweep = side * (0.015 + random() * 0.115);
      const fine = random() < 0.32;
      const depth = fine ? 0.8 + random() * 1.8 : 2.8 + random() * 3.5;
      const height = 0.001 + random() * (0.003 + hair.messy * 0.002);
      const width = (0.00034 + random() * 0.00035) * scale;
      const u = random();
      const tone = 0.65 + 0.6 * random();
      for (let j = 0; j <= 4; j++) {
        const t = j / 4;
        const a = phi + sweep * t * t * (fine ? 0.58 : 1);
        const { p, n } = this.spot(a, start - depth * t);
        p.addScaledVector(n, scale * (height * Math.sin(t * Math.PI * 0.8) - 0.0003 + 0.003 * t * t));
        const across = vec(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(width * (fine ? 0.55 - 0.48 * t : 0.4 + t));
        const v = builder.count;
        for (const sign of [-1, 1]) {
          builder.vertex(p.clone().addScaledVector(across, sign), u + sign * 0.0008, t * 0.3,
            this.hairColor, tone, 0, 0, 0, 4, 0, sign, 0.12 + 0.82 * t);
        }
        if (j) builder.index.push(v - 2, v, v - 1, v - 1, v, v + 1);
      }
    }
  }

  // Volně visící část: padá od uší, klouže po krku a ramenou a dole se uzavře dovnitř.
  drape(column, { az }, { level, extra, body, hair, ridge, c }) {
    const { surface } = this;
    const s = surface.scale;
    const side = az < 1.8 ? 1 : -1; // přes hrudník, nebo na záda
    const first = column.at(-1);
    const top = (first.p.y - surface.eye.y) / s;
    const p = first.p.clone();
    const out = vec(p.x - surface.center.x, 0, p.z - surface.center.z).normalize();
    for (let i = 1; i <= extra; i++) {
      const k = i / extra;
      const u = lerp(top, Math.min(level, top - 0.01), k);
      const q = p.clone();
      q.y = surface.eye.y + u * s;
      // Pod ušima se plášť stáhne ke krku.
      q.x -= out.x * smoothstep(-u, 0.0, 0.14) * 0.016 * s;
      q.z -= out.z * smoothstep(-u, 0.0, 0.14) * 0.016 * s;
      const wave = Math.sin(u * lerp(60, 100, hair.curl) + c * 1.9) * hair.curl * 0.012 + ridge * 0.004 * k;
      q.addScaledVector(out, wave * s);
      surface.collide(q, (body * lerp(0.9, 0.45, k) + 0.004) * s, side);
      column.push({ p: q, tone: (0.94 + 0.14 * ridge) * lerp(1, 1.08, k), v: lerp(0.4, TIP, k), sway: clamp((top - u) * 1.8, 0, 0.8) * k });
    }
    const end = column.at(-1);
    const tip = end.p.clone();
    tip.y -= (0.03 + 0.035 * hair.messy) * s;
    surface.collide(tip, (body * 0.35 + 0.003) * s, side);
    const inner = end.p.clone().addScaledVector(out, -(0.008 + body * 0.5) * s);
    const root = first.p.clone().addScaledVector(out, -(body + 0.012) * s);
    // Vnitřní stěna se uzavírá ke krku. U konečků je průsvitná jako ony, jinak by pod nimi byl vidět tmavý lem.
    column.push({ p: tip, tone: end.tone, v: 1, sway: end.sway }, { p: inner, tone: 0.6, v: 0.93, sway: end.sway }, { p: root, tone: 0.4, v: 0.2 });
  }

  // Afro: koule kolem hlavy. Vpředu se oble vrací k vlasové linii, po stranách přesahuje přes uši.
  growAfro(hair) {
    const { surface } = this;
    const s = surface.scale;
    // Stočené vlasy přidávají s délkou stále méně na poloměru.
    const size = (0.004 + hair.length * (0.117 - 0.026 * hair.length)) * lerp(0.64, 1.08, hair.volume);
    const n = 32;
    const rows = 14;
    const R = 0.1; // zhruba poloměr hlavy
    const phis = Array.from({ length: n + 1 }, (_, i) => -Math.PI + (i / n) * Math.PI * 2);
    const lump = (a, b) => 1 + (0.023 + 0.045 * hair.messy) * (Math.sin(a * 3 + b * 5) + Math.sin(a * 5 - b * 4 + 1) * 0.7) * smoothstep(b, 0, 0.5);
    // Jádro a dvě průhledné vrstvy kudrlinek nad ním.
    for (const [layer, lift] of [[1, 0], [2, 0.0035], [3, 0.007]]) {
      const columns = phis.map((phi) => {
        const az = Math.abs(phi);
        // Objem končí nad zátylkem. Ke skutečné vlasové hranici se
        // vrací už jen tenká vrstva, takže se pod ušima netvoří cíp.
        const line = scalpLine(hair, phi);
        const angleAt = (height) => this.rowAt(phi, height) * THETA / (ROWS - 1);
        const end = angleAt(line);
        const rim = angleAt(Math.max(line, 0.012 - 0.038 * smoothstep(az, 1.7, 2.8)));
        const turn = Math.min(size / R, rim * 0.48);
        const center = rim - turn * (1 - 0.52 * smoothstep(az, 0.5, 1.6));
        return Array.from({ length: rows + 1 }, (_, i) => {
          const k = i / rows;
          let theta = (center * k) / 0.55;
          let h = size;
          if (k > 0.55) {
            const a = ((k - 0.55) / 0.45) * (Math.PI / 2);
            theta = center + (rim - center) * Math.sin(a) + (end - rim) * smoothstep(k, 0.82, 1);
            h = size * Math.cos(a);
          }
          const { p, n: out } = this.spot(phi, (theta / THETA) * (ROWS - 1));
          // Oblouk nad uchem volně přesahuje dolů a vrací se ke kořínkům.
          const drop = smoothstep(az, 0.72, 1.5) * (1 - smoothstep(az, 1.9, 2.85));
          p.y -= s * size * 0.46 * drop * smoothstep(k, 0.38, 0.78) * (1 - smoothstep(k, 0.78, 1));
          const tall = i === rows ? -0.002 : h * lump(phi, theta) + lift * Math.min(1, h / 0.025);
          return { p: p.addScaledVector(out, tall * s), tone: 0.9 + 0.35 * smoothstep(out.y, -0.2, 0.9) - 0.35 * smoothstep(k, 0.8, 1) };
        });
      });
      this.builder.sheet(columns, this.hairColor, () => 0, undefined, layer);
    }
  }

  // Dredy: jednotlivé provazce ve třech řadách kolem hlavy.
  growDreads(hair, length) {
    const s = this.surface.scale;
    const random = randomizer(17);
    const thick = lerp(0.007, 0.0115, hair.volume) * s;
    for (const [count, height, from] of [[9, 0.092, 0.9], [13, 0.066, 0.8], [13, 0.03, 1.02]]) {
      for (let i = 0; i < count; i++) {
        const turn = lerp(from, Math.PI * 2 - from, (i + 0.5) / count) + (random() - 0.5) * 0.08;
        const phi = turn > Math.PI ? turn - Math.PI * 2 : turn;
        const az = Math.abs(phi);
        const { p, n } = this.spot(phi, this.rowAt(phi, Math.max(height, curve(HAIRLINE, az) + 0.006)));
        const reach = Math.max(0.05, length - (0.1 - height)) * (0.88 + 0.2 * random()) * s;
        const points = resample(this.fall(p, vec(n.x * 0.6, -0.3, n.z * 0.6), reach, thick * 1.1, az < 1.5 ? 1 : -1), 5);
        const radii = points.map((_, k) => thick * (k === 5 ? 0.35 : 1 - 0.05 * k));
        this.chain(points, () => {
          this.tube(points, radii, 4, this.hairColor, { spine: () => 0, fuzz: 1, tone: 0.85 + 0.3 * random() });
        }, thick, DREAD);
      }
    }
  }

  // Číro: hladký hřeben od čela k týlu, nahoře se prameny rozpadají do špiček.
  growMohawk(hair) {
    const s = this.surface.scale;
    const height = 0.112 * Math.tanh(hairLength(hair.length) * lerp(0.9, 1.4, hair.volume) / 0.112);
    const front = this.rowAt(0, 0.068);
    const back = this.rowAt(Math.PI, -0.035);
    const n = 16;
    const random = randomizer(3);
    const ridge = Array.from({ length: n + 1 }, (_, i) => {
      const row = lerp(-front, back, i / n);
      const k = i / n;
      const arc = Math.sin(Math.PI * clamp(k * 0.9 + 0.07, 0, 1)) ** 0.6;
      return { ...this.spot(row < 0 ? 0 : Math.PI, Math.abs(row)), k, h: height * arc * (1 + (random() - 0.5) * 0.3 * hair.messy) };
    });
    const width = lerp(0.015, 0.024, hair.volume);
    // Dva boční listy drží objem, prostřední přečnívá.
    for (const [side, lean, reach] of [[1, 0.5, 0.95], [-1, 0.5, 0.95], [0, 0, 1.12]]) {
      const columns = ridge.map(({ p, n: out, h, k }) => {
        const half = width * Math.sin(Math.PI * clamp(k * 0.94 + 0.05, 0, 1)) ** 0.4;
        return [[-0.003, 1, 0.55, 0], [h * 0.35, 0.95, 0.85, 0.35], [h * 0.72 * reach, 0.7, 1.05, TIP], [h * 1.12 * reach, lean, 1.2, 1]]
          .map(([up, x, tone, v]) => ({ p: p.clone().addScaledVector(out, up * s).add(vec(side * half * x * s, 0, 0)), tone, v }));
      });
      if (side > 0) columns.reverse();
      this.builder.sheet(columns, this.hairColor, () => 0, (c) => (c / n) * 4 + side * 0.37, hair.curl > 0.6 ? 1 : 0, 1);
    }
  }

  // Místa, kde jsou vlasy stažené.
  knots(tie) {
    const places = {
      ponytail: [[0, 0.35, -1]], low: [[0, -0.32, -1]], bun: [[0, 0.62, -1]], braid: [[0, -0.22, -1]], twintails: [[1, 0.12, -0.45], [-1, 0.12, -0.45]], braids: [[0.85, -0.42, -0.55], [-0.85, -0.42, -0.55]],
    }[tie];
    const { surface } = this;
    return places.map((a) => {
      const d = vec(...a).normalize();
      const r = surface.sample(surface.radius, 1, d, [0])[0] + 0.004 * surface.scale;
      return { p: d.clone().multiplyScalar(r).add(surface.center), n: d };
    });
  }

  // Drdol, ohon nebo cop jako jeden oblý objem.
  tail(hair, { p, n }, length) {
    const { surface } = this;
    const s = surface.scale;
    const fat = lerp(0.8, 1.35, hair.volume);
    if (hair.tie === 'bun') {
      const radius = 0.034 * fat * s * lerp(0.85, 1.15, smoothstep(hair.length, 0.4, 0.9));
      const path = [-0.4, -0.1, 0.35, 0.8, 1.2, 1.5, 1.6].map((k) => p.clone().addScaledVector(n, k * radius));
      this.tube(path, [0.75, 0.92, 1.02, 0.95, 0.68, 0.3, 0].map((k) => k * radius), 9, this.hairColor, { spine: () => 0, twist: 0.16 });
      return;
    }
    const braid = hair.tie === 'braid' || hair.tie === 'braids';
    const front = hair.tie === 'braids' || hair.tie === 'twintails';
    const reach = Math.max(0.07, length * (hair.tie === 'ponytail' ? 0.95 : 0.8)) * s;
    const thick = (braid ? 0.02 : 0.029) * fat * (front ? 0.8 : 1) * s;
    const path = this.fall(p, vec(n.x, braid ? -0.4 : 0.3, n.z), reach, thick, front ? 1 : -1);
    this.chain(path, () => {
      if (braid) this.braid(path, thick, this.hairColor);
      else {
        const points = resample(path, 8);
        this.tube(points, [0.35, 0.8, 1, 1, 0.96, 0.9, 0.8, 0.66, 0.4].map((k) => k * thick), 8, this.hairColor, { spine: () => 0, curl: hair.curl, fuzz: hair.curl > 0.6 ? 1 : 0, loose: true, cards: 2 });
      }
    }, thick);
  }

  // Volně visící ohon nebo cop: co grow postaví, rozpohybuje řetízek podél dráhy path (viz moveChains).
  chain(path, grow, radius = 0.017 * this.surface.scale, kind = TAIL) {
    const from = this.builder.count;
    grow();
    // U dlouhých copů držet kontaktní body nejvýše 25 mm od sebe.
    let length = 0;
    for (let i = 1; i < path.length; i++) length += path[i].distanceTo(path[i - 1]);
    const links = Math.max(MIN_LINKS, Math.ceil(length / 0.025));
    const index = this.addChain(resample(path, links), kind, radius);
    this.bindings.push({ from, to: this.builder.count, chains: [index], moving: () => true });
  }

  // Vodicí řetízek: body v klidu, váha páteře v každém z nich a chování (viz TAIL a LOOSE).
  addChain(path, kind, radius) {
    const spine = kind.spine ? path.map(this.spineWeight()) : path.map(() => 0);
    // Průřez ohonu se směrem ke konečkům zužuje.
    const gaps = path.map((_, i) => radius * (kind.tail ? 1 - 0.6 * smoothstep(i / (path.length - 1), 0.6, 1) : 1));
    const lengths = path.map((p, i) => i ? p.distanceTo(path[i - 1]) : 0);
    this.chains.push({ path, spine, kind, gaps, lengths, side: Math.sign(path.at(-1).z - this.surface.center.z), contact: new Uint8Array(path.length) });
    return this.chains.length - 1;
  }

  // Dráha ohonu: vyjde daným směrem, spadne a opře se o záda nebo hrudník.
  fall(from, out, length, gap, side) {
    const p = from.clone();
    const d = out.clone().normalize();
    const path = [p.clone()];
    const steps = 18;
    for (let i = 0; i < steps; i++) {
      d.lerp(vec(0, -1, 0), clamp((length / steps / this.surface.scale) * 22, 0.1, 0.8)).normalize();
      p.addScaledVector(d, length / steps);
      if (i > 2) this.surface.collide(p, gap * 0.9, side);
      path.push(p.clone());
    }
    return path;
  }

  // Oblý objem kolem dráhy s daným poloměrem v každém bodě. loose: konec se rozpadá do špiček.
  tube(points, radii, sides, color, { spine, sway = 0, curl = 0, twist = 0, fuzz = 0, loose = false, tone = 1, cards = 0 }) {
    const n = points.length;
    const t = vec();
    const a = vec(1, 0, 0.2);
    const rings = points.map((p, i) => {
      t.subVectors(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
      a.addScaledVector(t, -a.dot(t)).normalize();
      const b = vec().crossVectors(a, t);
      const k = i / (n - 1);
      return Array.from({ length: sides + 1 }, (_, j) => {
        const angle = ((j % sides) / sides) * Math.PI * 2 + twist * i;
        const lump = 1 + (j % 2 ? -0.07 : 0.07) + curl * 0.25 * Math.sin(i * 2.1 + (j % sides) * 1.7);
        const point = p.clone().addScaledVector(a, Math.cos(angle) * radii[i] * lump).addScaledVector(b, Math.sin(angle) * radii[i] * lump);
        return { p: point, tone: tone * (j % 2 ? 0.92 : 1.04), v: loose ? (k < 0.85 ? (k / 0.85) * TIP : lerp(TIP, 1, (k - 0.85) / 0.15)) : k * TIP * 0.9, sway: sway * k * k };
      });
    });
    const columns = Array.from({ length: sides + 1 }, (_, j) => rings.map((ring) => ring[j]));
    this.builder.sheet(columns, color, spine, (j) => (j / sides) * 2, fuzz, cards);
  }

  // Cop: tři prameny, které se kolem sebe proplétají, dole volný konec.
  braid(path, size, color) {
    const total = path.reduce((sum, p, i) => sum + (i ? p.distanceTo(path[i - 1]) : 0), 0);
    const turns = clamp(total / (size * 4.4), 1, 6);
    const n = Math.round(turns * 7);
    const points = resample(path, n);
    const t = vec();
    const a = vec(1, 0, 0.2);
    const frame = points.map((p, i) => {
      t.subVectors(points[Math.min(n, i + 1)], points[Math.max(0, i - 1)]).normalize();
      a.addScaledVector(t, -a.dot(t)).normalize();
      return { p, x: a.clone(), z: vec().crossVectors(a, t) };
    });
    const taper = (i) => (1 - 0.35 * (i / n)) * Math.min(1, 0.6 + (i / n) * 4) * (i === n ? 0.5 : 1);
    const spine = () => 0; // cop drží hlava, zbytek dělá řetízek
    for (let strand = 0; strand < 3; strand++) {
      const line = frame.map(({ p, x, z }, i) => {
        const angle = (i / n) * turns * Math.PI * 2 + (strand * Math.PI * 2) / 3;
        const w = size * taper(i);
        return p.clone().addScaledVector(x, Math.sin(angle) * w * 0.62).addScaledVector(z, Math.sin(angle * 2) * w * 0.3);
      });
      this.tube(line, line.map((_, i) => size * 0.5 * taper(i)), 5, color, { spine });
    }
    const end = points.at(-1);
    const down = end.clone().sub(points.at(-2)).normalize();
    const tail = [0, 0.7, 1.5, 2.6].map((k) => end.clone().addScaledVector(down, k * size));
    this.tube(tail, [0.3, 0.5, 0.55, 0.3].map((k) => k * size), 5, color, { spine, loose: true });
  }

  // --- vousy ---
  growBeard(beard) {
    const grown = { ...beard };
    for (const k of ['mustache', 'chin', 'jaw', 'burns', 'soul']) if (beard[k] <= 0.1) grown[k] = 0; // strniště je jen na kůži
    const areas = beardAreas(grown);
    for (const area of areas) if (area !== 'mustache') this.growArea(grown, area);
    if (grown.mustache && (areas.includes('mustache') || grown.tip !== 'none')) this.mustache(grown);
  }

  // Jeden souvislý kus vousů. Povrch kopíruje obličej, na okrajích se zanoří pod kůži a od brady dolů visí.
  growArea(beard, area) {
    const { surface } = this;
    const s = surface.scale;
    const random = randomizer(23);
    const circle = area === 'circle';
    const rounded = area === 'full' && !beard.braid;
    const small = area === 'soul' || area === 'burns';
    const centre = area === 'goatee' || circle || area === 'soul';
    const front = [0.05, 0.11, 0.17, 0.23, 0.29, 0.35, 0.42];
    const back = [0.52, 0.66, 0.82, 0.98, 1.12, 1.26, 1.38, 1.46];
    const half = centre ? [...front, 0.5] : area === 'full' ? [...front, ...back]
      : area === 'burns' ? [0.96, 1.06, 1.16, 1.26, 1.36, 1.46] : [0.24, 0.32, 0.4, ...back];
    const mirrored = half.map((v) => -v).reverse();
    const strips = centre || area === 'full' ? [[...mirrored, ...half]] : [mirrored, half];
    const density = lerp(0.7, 1.15, beard.density);
    // Kruhová bradka i při větší délce zůstává blízko brady.
    const lengthOf = circle ? (size) => size * 0.058 : beardLength;
    const chinLength = lengthOf(beard.braid ? Math.min(beard.chin, 0.5) : beard.chin);
    const lengthAt = (az, u) => {
      if (small) return beardLength(beard[area]);
      const jaw = beardLength(beard.jaw);
      if (area === 'chops') return jaw;
      const low = centre ? chinLength : lerp(chinLength, jaw, smoothstep(az, 0.4, 1));
      return lerp(low, lengthOf(beard.mustache || beard.chin), smoothstep(u, -0.085, -0.066) * (1 - smoothstep(az, 0.3, 0.5)));
    };
    const jagged = half.map(() => random() - 0.5);

    const columnAt = (phi) => {
      const az = Math.abs(phi);
      const jag = jagged[half.indexOf(az)];
      const line = { goatee: -0.08, soul: -0.08, circle: -0.044, burns: 0.012 }[area] ?? curve(beard.mustache && area === 'full' ? FULL_LINE : CHEEK, az) + 0.006;
      const bottom = { burns: -0.05, soul: -0.108 }[area] ?? curve(JAWLINE, az);
      const brim = small ? bottom : lerp(-0.096, bottom + 0.014, smoothstep(az, 0.35, 1.1));
      const point = (row) => {
        const { p, q, n } = this.spot(phi, row);
        const d = beardDistance(beard, [area], q.x, q.y, q.z);
        const length = lengthAt(az, q.y);
        const full = Math.min(0.0035 + length * 0.36, 0.021) * density;
        // Uvnitř oblý okraj, venku plynule pod kůži: hrana vousů tak vychází hladká i na hrubé síti.
        let t = d > 0 ? full * Math.sqrt(1 - (1 - clamp(d / Math.min(0.014, full * 1.6), 0, 1)) ** 2) : Math.max(-0.004, d * 0.7);
        // Knír v plnovousu je výraznější než okolí a přepadá přes ret.
        if (d > 0 && beard.mustache && !small) t += 0.004 * bump(q.y + 0.058 + Math.abs(q.x) * 0.15, 0.007) * smoothstep(0.04 - Math.abs(q.x), 0, 0.012);
        return { p: p.addScaledVector(n, (t - 0.0005) * s), q, d, length };
      };
      const top = this.rowAt(phi, line);
      const brimRow = this.rowAt(phi, brim);
      const rows = small ? 6 : 10;
      const tone = 0.97 + 0.12 * jag;
      const column = Array.from({ length: rows + 1 }, (_, i) => {
        const k = i / rows;
        const { p, d, q } = point(lerp(top, brimRow, k));
        // Stín pod knírem oddělí ret.
        const shade = beard.mustache && !small ? 1 - 0.25 * bump(q.y + 0.0655, 0.004) * smoothstep(0.034 - Math.abs(q.x), 0, 0.01) : 1;
        return { p, tone: tone * lerp(0.9, 1.05, k) * shade, v: k * (small ? 1 : 0.45), hide: d < -0.001 };
      });
      if (small) return column;

      // U plnovousu se spodní okraj řídí čelistí. Vzdálenost od rtů by ho uprostřed vykrojila.
      const base = point(brimRow);
      const hold = clamp(base.d / 0.012, 0, 1);
      if (circle) {
        // Jediný oblouk od brady zpět do kůže, po stranách se plynule zkracuje.
        const width = Math.max(0, 1 - (az / 0.46) ** 2);
        const depth = (0.014 + Math.max(0, chinLength - 0.015) * 0.72) * width * smoothstep(base.d, 0, 0.004);
        const skin = this.spot(phi, this.rowAt(phi, bottom));
        const end = skin.p.addScaledVector(skin.n, -0.004 * s);
        for (let i = 1; i <= 8; i++) {
          const k = i / 8;
          const arc = Math.sin(Math.PI * k);
          const p = base.p.clone().lerp(end, smoothstep(k, 0, 1));
          p.y -= arc * depth * s;
          p.z += arc * 0.003 * s * hold;
          column.push({ p, tone: tone * (1.05 - 0.55 * k ** 3), v: 0.45 + (TIP - 0.45) * arc, hide: i === 8 || base.d < -0.001 });
        }
        return column;
      }
      const drop = rounded
        ? Math.max(0, base.length - 0.015) * 0.72 * (1 - smoothstep(az, 0.23, 1.4)) * smoothstep(base.d, 0, 0.004)
        : Math.max(0, base.length - 0.012) * lerp(1, 0.12, smoothstep(az, 0.25, 1.2)) * hold * (1 + jag * 0.12);
      const low = this.rowAt(phi, lerp(-0.117, bottom + 0.002, smoothstep(az, 0.35, 1.1)));
      const slim = rounded ? 0.94 : beard.braid ? 0.4 : base.length > 0.08 ? 0.5 : 0.78;
      const hang = (k) => {
        const { p, d } = point(lerp(brimRow, low, k));
        if (drop > 0) {
          p.y -= drop * k * s;
          p.x *= lerp(1, slim, k ** 1.4 * smoothstep(drop, 0, 0.03));
          p.z += (0.004 + drop * 0.1) * Math.sin(Math.PI * k * 0.75) * s;
          surface.collide(p, 0.011 * s, 1);
        }
        return { p, hide: d < -0.001 };
      };
      const sway = (k) => clamp((drop - 0.04) * 2.5, 0, 0.4) * k;
      for (const k of [0.25, 0.5, 0.75, 1]) column.push({ ...hang(k), tone: tone * lerp(1.05, 1.12, k), v: lerp(0.45, TIP, k), sway: sway(k) });
      const last = column.at(-1);
      const skin = this.spot(phi, this.rowAt(phi, bottom));
      // Spodek se oble uzavře pod vousy i v místě, kde začíná cop.
      const under = last.p.clone().lerp(skin.p, 0.35);
      under.y = last.p.y + 0.002 * s;
      column.push(
        { p: under, tone, v: TIP * 0.95, sway: last.sway, hide: last.hide },
        { p: skin.p.addScaledVector(skin.n, -0.002 * s), tone: 0.5, v: 0.3, hide: true },
      );
      return column;
    };
    for (const phis of strips) this.builder.sheet(phis.map(columnAt), this.hairColor, this.spineWeight(0.6), (c) => phis[c] * TILE, beard.curl > 0.6 ? 1 : 0, circle ? 0 : 1);

    if (beard.braid && !small && beard.chin) {
      const { p } = this.spot(0, this.rowAt(0, -0.114));
      p.y -= Math.max(0, chinLength - 0.035) * s;
      p.z += 0.004 * s;
      const path = this.fall(p, vec(0, -1, 0.15), beardLength(beard.chin) * 0.8 * s, 0.015 * s, 1);
      this.chain(path, () => this.braid(path, 0.017 * s, this.hairColor));
    }
  }

  // Knír jako jeden tvarovaný váleček přes horní ret; nakroucený pokračuje do stran a nahoru.
  mustache(beard) {
    const { surface } = this;
    const s = surface.scale;
    const size = beard.mustache;
    const curled = beard.tip === 'curled';
    const walrus = beard.tip === 'drooping';
    const reach = curled ? lerp(0.85, 1.25, size) : walrus ? lerp(0.9, 1.2, size) : lerp(0.72, 1.1, size);
    // [do strany, výška, půlka výšky průřezu, vystouplost]
    const shape = curled
      ? [[0, -0.056, 0.0035, 0.005], [0.01, -0.058, 0.0065, 0.009], [0.022, -0.064, 0.006, 0.01], [0.036, -0.071, 0.0045, 0.009], [0.05, -0.07, 0.003, 0.009], [0.059, -0.061, 0.0022, 0.009], [0.06, -0.05, 0.0014, 0.009], [0.055, -0.045, 0.0006, 0.009]]
      : walrus // překrývá horní ret, konce visí podél úst
        ? [[0, -0.058, 0.0085, 0.01], [0.01, -0.0605, 0.0105, 0.0135], [0.021, -0.066, 0.011, 0.0135], [0.032, -0.075, 0.0105, 0.012], [0.039, -0.087 - size * 0.014, 0.0075, 0.0095], [0.042, -0.099 - size * 0.03, 0.001, 0.005]]
        : [[0, -0.056, 0.0035, 0.0045], [0.01, -0.0575, 0.0052, 0.0065], [0.02, -0.0605, 0.0054, 0.0065], [0.029, -0.0655, 0.0042, 0.0055], [0.036, -0.071 - size * 0.012, 0.0024, 0.004], [0.04, -0.075 - size * 0.024, 0.0006, 0.003]];
    const bulk = lerp(0.8, 1.35, size) * lerp(0.75, 1.1, beard.density);
    const stations = [...shape.slice(1).reverse().map(([x, ...rest]) => [-x, ...rest]), ...shape];
    const sections = stations.map(([x, u, half, out], i) => {
      const at = (du, gap) => {
        const dir = vec(x * reach, u + du - 0.03, Math.sqrt(Math.max(0, 0.107 ** 2 - (x * 0.75) ** 2)));
        // Bod na kůži se hledá v klidovém tvaru, takže knír zůstane nad rty i po změně obličeje.
        const skin = vec().fromArray(surface.sample(surface.point, 3, dir, [0, 0, 0]));
        return skin.addScaledVector(dir.normalize(), gap * s);
      };
      const h = half * bulk;
      const depth = out * bulk + (beard.jaw ? 0.007 + Math.abs(x) * 0.22 : 0); // nad plnovousem musí knír vystoupit
      const far = curled && Math.abs(x) > 0.04;
      const back = far ? Math.max(0, depth - h * 2) : -0.003;
      const tone = i % 2 ? 1.02 : 0.97;
      // Nakroucený knír má prameny podél, obyčejný odshora dolů.
      const along = curled ? (Math.abs(x) / 0.06) * TIP * 0.95 : null;
      return [
        { p: at(h, back), tone: 0.8 * tone, v: along ?? 0 }, { p: at(h * 0.45, depth), tone: 1.08 * tone, v: along ?? 0.3 },
        { p: at(-h * 0.6, depth * 0.95), tone, v: along ?? TIP }, { p: at(-h * 1.15, back + depth * 0.3), tone: 0.95 * tone, v: along ?? 1 },
        { p: at(0, back), tone: 0.6 * tone, v: along ?? 0.1 },
      ];
    });
    this.builder.sheet(sections, this.hairColor, () => 0, (c) => stations[c][0] * 12, beard.curl > 0.6 ? 1 : 0, 1);
  }

  // --- malování na kůži ---
  paintBrow({ brow, color }) {
    const key = JSON.stringify([brow, color]);
    if (key === this.browPainted) return;
    this.browPainted = key;
    this.browPaint.value.dispose();
    this.browPaint.value = drawBrow(brow, color, this.browLine.value);
  }

  drawPaint({ hair, beard, color }) {
    const key = JSON.stringify([hair, beard, color, this.hairAge.value.x]);
    if (key === this.painted) return; // tvar postavy na malbě nic nemění
    this.painted = key;
    const { surface } = this;
    const W = 512;
    const H = 320;
    const empty = !hasHair(hair) && !hasBeard(beard);
    const data = new Uint8Array(empty ? 4 : W * H * 4);
    const length = hasHair(hair) ? hairLength(hair.length) : 0;
    const c = new THREE.Color(color).lerp(new THREE.Color('#cac6bf'), this.hairAge.value.x ** 1.6);
    const p = [0, 0, 0];
    const areas = beardAreas(beard);
    // Knír nad strništěm nesmí ztmavit celé tváře.
    const bushy = Math.max(beard.chin, beard.jaw, beard.burns, beard.soul) || beard.mustache;
    if (!empty) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      surface.sampleAt(surface.rest, 3, (x / W) * COLS, (y / (H - 1)) * (ROWS - 1), p);
      const grain = speckle(p);
      let alpha = 0;
      let light = 0.6 + 0.2 * grain;
      if (length && p[1] > -0.08) {
        // Na bocích a vzadu (a u svázaných vlasů všude) kryje kůži skoro celou až k vlasové linii a slabě i kousek pod ní,
        // jinak by kolem uší a na spáncích prosvítala jako vyholená. U čela zůstává okraj průsvitný.
        const cover = hair.tie !== 'none' ? 1 : smoothstep(azimuth(p[0], p[2]), 0.8, 1.2);
        alpha = scalpMask(hair, p[0], p[1] + 0.007 * cover, p[2]) * 0.95 * (1 - 0.7 * hair.thinning);
        const shaved = length < 0.02 || (hair.crown === 'mohawk' ? Math.abs(p[0]) > 0.02 : hair.sides <= 0.02 && p[1] < curve(TOP_LINE, azimuth(p[0], p[2])));
        // Pod vlasy je kůže pokrytá jako u vyholené hlavy: na kraji účesu prosvítá a vlasy z ní plynule vyrůstají.
        if (shaved) alpha *= (length < 0.008 || length > 0.02 ? 0.5 : 0.85) * (0.7 + 0.5 * grain);
        else alpha *= lerp(0.6 * (0.7 + 0.5 * grain), 0.85 + 0.15 * grain, cover);
      }
      if (alpha < 0.05 && p[2] > 0.035 && p[1] < 0.02 && hasBeard(beard)) {
        const d = beardDistance(beard, areas, ...p);
        alpha = smoothstep(d, -0.005, 0.004) * clamp(0.3 + bushy * 2.2, 0, 0.92) * (0.5 + 0.7 * grain) * lerp(0.6, 1.08, beard.density);
        light = 0.75 + 0.3 * grain;
      }
      if (!alpha) continue;
      const o = (y * W + x) * 4;
      data[o] = toByte(c.r * light);
      data[o + 1] = toByte(c.g * light);
      data[o + 2] = toByte(c.b * light);
      data[o + 3] = clamp(alpha, 0, 1) * 255;
    }
    const map = new THREE.DataTexture(data, empty ? 1 : W, empty ? 1 : H);
    Object.assign(map, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
    map.needsUpdate = true;
    this.paint.value.dispose();
    this.paint.value = map;
  }

  // Setrvačnost dlouhých vlasů: zpožďují se za pohybem hlavy.
  update(dt) {
    if (!this.mesh) return;
    const bone = this.skin.skeleton.bones[this.headBone];
    const now = vec().setFromMatrixPosition(bone.matrixWorld);
    const { spring } = this;
    dt = clamp(dt, 0.001, 0.05);
    if (!spring.last || now.distanceTo(spring.last) > 0.5) {
      spring.last = now;
      for (const v of [spring.lastVel, spring.pos, spring.vel]) v.set(0, 0, 0);
      this.swayUniform.value.set(0, 0, 0);
      this.moveChains(dt);
      return;
    }
    const velocity = now.clone().sub(spring.last).divideScalar(dt);
    const push = velocity.clone().sub(spring.lastVel).divideScalar(dt).clampLength(0, 14);
    spring.last = now;
    spring.lastVel.copy(velocity);
    spring.vel.addScaledVector(push, -dt * 0.55).addScaledVector(spring.pos, -95 * dt).multiplyScalar(Math.exp(-7 * dt));
    spring.pos.addScaledVector(spring.vel, dt).clampLength(0, 0.07);
    // Do souřadnic postavy: model se otáčí kolem svislé osy.
    const turn = new THREE.Quaternion().setFromRotationMatrix(this.skin.matrixWorld).invert();
    this.swayUniform.value.copy(spring.pos).applyQuaternion(turn);
    this.moveChains(dt);
  }

  // Volné vlasy jako řetízky. Začátek nese hlava (a u dlouhých vlasů páteř), zbytek se pohybuje setrvačností,
  // silně ho brzdí vzduch a jen slabě ho táhne cíl: tvar nesený tělem smíchaný s tvarem, jaký mají vlasy ve
  // vzpřímeném postoji. Vlasy tak hlavně visí, při pohybu se jen líně zhoupnou a tělem neprojdou.
  moveChains(dt) {
    if (!this.chains?.length || !this.bound) return;
    const { mesh } = this;
    const { skeleton } = this.skin;
    mesh.updateMatrixWorld();
    const carry = (index) => {
      const bone = skeleton.bones[index];
      bone.updateWorldMatrix(true, false);
      return new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse)
        .multiply(bone.matrixWorld).multiply(skeleton.boneInverses[index]).multiply(mesh.bindMatrix);
    };
    const head = carry(this.headBone);
    const spine = carry(this.spineBone);
    const back = head.clone().invert();
    const turnOf = (m) => { const q = new THREE.Quaternion(); m.decompose(vec(), q, vec()); return q; };
    const turns = [turnOf(head), turnOf(spine)];
    const forward = vec(0, 0, 1).applyQuaternion(turns[1]);
    const unturn = turns[0].clone().invert();
    const upright = new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld); // klidová síť ve scéně, bez ohnutí kostí
    this.field.pose(mesh);
    this.chainTime = Math.min(this.chainTime + dt, 0.1);
    const steps = Math.floor(this.chainTime / CHAIN_STEP);
    this.chainTime -= steps * CHAIN_STEP;
    const a = vec();
    const b = vec();
    const axis = vec();
    const middle = vec();
    for (const chain of this.chains) {
      const { path, kind } = chain;
      const n = path.length;
      const carried = path.map((p, i) => a.copy(p).applyMatrix4(head).lerp(b.copy(p).applyMatrix4(spine), chain.spine[i]).clone());
      const goal = carried.map((p, i) => {
        const hang = path[i].clone().sub(path[0]).applyMatrix3(upright).add(carried[0]);
        // Při předklonu svislá dráha ze zátylku míří skrz záda.
        // Omezíme ji podle posunu do těla v souřadnicích hrudníku.
        const weight = smoothstep(i / (n - 1), 0.05, 0.7) * kind.hang;
        if (!kind.spine) return p.clone().lerp(hang, weight);
        const inward = a.subVectors(hang, p).dot(forward) * chain.side;
        return p.clone().lerp(hang, inward < -0.015 ? Math.min(weight, 0.015 / -inward) : weight);
      });
      if (!chain.pos || chain.pos[0].distanceTo(goal[0]) > 0.3) {
        const start = kind.spine ? carried : goal;
        chain.pos = start.map((p) => p.clone());
        chain.prev = start.map((p) => p.clone());
      }
      const { pos, prev } = chain;
      const pins = kind.pins;
      for (let i = 0; i < pins; i++) pos[i].copy(goal[i]);
      for (let step = 0; step < steps; step++) {
        for (let i = pins; i < n; i++) {
          const k = (i - pins) / Math.max(1, n - 1 - pins);
          const velocity = a.subVectors(pos[i], prev[i]).multiplyScalar(kind.damping);
          prev[i].copy(pos[i]);
          pos[i].add(velocity).y -= GRAVITY * kind.gravity * CHAIN_STEP * CHAIN_STEP;
          pos[i].lerp(goal[i], lerp(kind.stiff[0], kind.stiff[1], k));
        }
        for (let i = pins; i < n; i++) {
          const length = chain.lengths[i];
          const d = a.subVectors(pos[i], pos[i - 1]);
          // Cop ani dred se nesmí přeložit zpět na předchozí článek.
          if (kind.tail) {
            axis.subVectors(pos[i - 1], pos[i - 2]).normalize();
            const along = d.dot(axis);
            const minAlong = 0.6 * Math.sqrt(Math.max(0, d.lengthSq() - along * along));
            if (along < minAlong) d.addScaledVector(axis, Math.max(minAlong, 1e-6) - along);
          }
          pos[i].copy(pos[i - 1]).addScaledVector(d, length / (d.length() || 1));
        }
      }
      // Po omezení délky znovu ověř kontakt. Poslední slovo má povrch kůže.
      for (let i = pins; i < n; i++) {
        const length = chain.lengths[i];
        b.copy(pos[i]);
        const extra = (this.rig?.outerPadding ?? 0) * smoothstep(this.surface.center.y - chain.path[i].y,0.12,0.25);
        for (let pass = 0; pass < 3; pass++) {
          const d = a.subVectors(pos[i], pos[i - 1]);
          if (d.length() > length * 1.02) pos[i].copy(pos[i - 1]).addScaledVector(d, length / d.length());
          const contact = pass === 0 && length > 0.018 && i > pins &&
            this.field.pushSegment(pos[i-1], pos[i], (chain.gaps[i-1] + chain.gaps[i]) * 0.5 + extra, middle);
          if (!this.field.pushOut(pos[i], chain.gaps[i]+extra) && !contact) break;
        }
        // Korekce nesmí přidat rychlost.
        prev[i].add(b.subVectors(pos[i], b));
      }
      chain.carried = carried;
    }
    const strands = this.chains.filter((c) => c.kind.apart);
    if (strands.length > 1) separate(strands, this.field);
    for (const chain of this.chains) {
      const { carried, pos } = chain;
      const n = pos.length;
      // Natočení v každém článku: nejdřív jak ho nese tělo, pak jak se řetízek proti tomu ohnul.
      const tangent = (list, i) => list[Math.min(n - 1, i + 1)].clone().sub(list[Math.max(0, i - 1)]).normalize();
      chain.turn = carried.map((_, i) => new THREE.Quaternion().setFromUnitVectors(tangent(carried, i), tangent(pos, i))
        .multiply(turns[0].clone().slerp(turns[1], chain.spine[i])));
    }
    const position = mesh.geometry.attributes.position;
    const normals = mesh.geometry.attributes.normal;
    const { n, ints, floats } = this.bound;
    const q = new THREE.Quaternion();
    const p = vec();
    const o = vec();
    const at = (chainIndex, k, t, offset, out) => {
      const { pos, turn } = this.chains[chainIndex];
      q.slerpQuaternions(turn[k], turn[k + 1], t);
      return out.lerpVectors(pos[k], pos[k + 1], t).add(o.copy(offset).applyQuaternion(q));
    };
    const offA = vec();
    const offB = vec();
    for (let i = 0; i < n; i++) {
      const [v, ca, ka, cb, kb] = ints.subarray(i * 5, i * 5 + 5);
      const f = i * 12;
      offA.set(floats[f + 1], floats[f + 2], floats[f + 3]);
      offB.set(floats[f + 5], floats[f + 6], floats[f + 7]);
      const w = floats[f + 8];
      at(ca, ka, floats[f], offA, p);
      if (w < 0.999) p.multiplyScalar(w).add(at(cb, kb, floats[f + 4], offB, a).multiplyScalar(1 - w));
      p.applyMatrix4(back);
      if (this.hat) this.hat(p);
      position.setXYZ(v, p.x, p.y, p.z);
      const { turn } = this.chains[ca];
      q.slerpQuaternions(turn[ka], turn[ka + 1], floats[f]);
      o.set(floats[f + 9], floats[f + 10], floats[f + 11]).applyQuaternion(q).applyQuaternion(unturn);
      normals.setXYZ(v, o.x, o.y, o.z);
    }
    position.needsUpdate = true;
    normals.needsUpdate = true;
  }

}

// Rozdělí dráhu na daný počet stejně dlouhých úseků.
function resample(path, segments) {
  const at = [0];
  for (let i = 1; i < path.length; i++) at.push(at[i - 1] + path[i].distanceTo(path[i - 1]));
  let i = 1;
  return Array.from({ length: segments + 1 }, (_, s) => {
    const d = (at.at(-1) * s) / segments;
    while (i < path.length - 1 && at[i] < d) i++;
    return path[i - 1].clone().lerp(path[i], clamp((d - at[i - 1]) / (at[i] - at[i - 1] || 1), 0, 1));
  });
}

// Náhodné zrno vázané na místo na kůži, aby se u temene neroztáhlo do šmouh.
function speckle(p) {
  const [a, b, c] = p.map((v) => Math.floor(v * 700));
  const h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177);
  return (Math.imul(h ^ (h >>> 13), 1103515245) >>> 8 & 1023) / 1023;
}
const toByte = (v) => clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1) * 255;
