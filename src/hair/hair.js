import * as THREE from 'three';
import { HeadSurface, curve } from './surface.js';
import { beardLength, hairLength, hasBeard, hasHair } from './styles.js';

// Vlasy a vousy jako jednoduchý objem: plášť z několika stovek trojúhelníků, žádné jednotlivé prameny.
// Síť má UV (u dokola hlavy, v od kořínků ke konečkům), aby na ni šla později položit textura.

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const { COLS, ROWS, THETA } = HeadSurface;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const bump = (x, width) => Math.exp(-((x / width) ** 2));

// --- kde rostou vlasy a vousy ---
// Souřadnice jsou vztažené k očím: x do strany, u nad očima, z dopředu. Azimut 0 = obličej, π = týl.
const azimuth = (x, z) => Math.atan2(Math.abs(x), z - 0.045);
const HAIRLINE = [[0, 0.073], [0.45, 0.074], [0.78, 0.06], [1.0, 0.036], [1.12, 0.0], [1.3, -0.006], [1.44, 0.014], [1.85, 0.016], [2.05, -0.02], [2.35, -0.055], [Math.PI, -0.07]];
const RECEDING = [[0, 0.086], [0.25, 0.09], [0.55, 0.102], [0.85, 0.085], [1.02, 0.04], [1.12, 0.0], [1.3, -0.006], [1.44, 0.014], [1.85, 0.016], [2.05, -0.02], [2.35, -0.055], [Math.PI, -0.07]];
const BALD_EDGE = [[0, -0.02], [0.95, 0.0], [1.3, 0.05], [2, 0.062], [Math.PI, 0.05]]; // horní okraj věnce vlasů
const TOP_LINE = [[0, 0.06], [0.8, 0.056], [1.5, 0.055], [2.2, 0.05], [Math.PI, 0.035]]; // hranice vršku a stran
const TONSURE = 0.094;
const CHEEK = [[0.25, -0.062], [0.5, -0.055], [0.8, -0.043], [1.05, -0.026], [1.2, -0.004], [1.4, 0.002]];
const JAWLINE = [[0, -0.126], [0.8, -0.114], [1.15, -0.09], [1.42, -0.062]];
const PART = { left: 0.032, right: -0.032, center: 0 }; // kde se vlasy dělí
const FACE = 0.97; // azimut, od kterého dlouhé vlasy padají dolů; vpředu zůstává volný obličej
const edge = (v, soft = 0.006) => smoothstep(v, -soft, soft);
const hairlineOf = (hair) => (hair.crown === 'receding' ? RECEDING : HAIRLINE);

function scalpMask(hair, x, u, z) {
  const az = azimuth(x, z);
  let m = edge(u - curve(hairlineOf(hair), az));
  if (hair.crown === 'tonsure') m *= edge(TONSURE - u);
  if (hair.crown === 'balding') m *= edge(curve(BALD_EDGE, az) - u, 0.012);
  return m;
}

// Vousy v daném místě: délka 0–1.
function beardAt(beard, x, u, z) {
  const az = azimuth(x, z);
  if (az > 1.46 || u > 0.012 || z < 0.04) return 0;
  const ax = Math.abs(x);
  if (ax < 0.031 && u > -0.0875 + ax * 0.12 && u < -0.0655 - ax * 0.12) return 0; // rty
  let v = 0;
  if (beard.mustache && ax < 0.034 && u < -0.049 - ax * 0.12 && u > -0.072 - smoothstep(ax, 0.026, 0.034) * 0.004) v = Math.max(v, beard.mustache);
  if (beard.soul && ax < 0.009 && u < -0.085 && u > -0.1) v = Math.max(v, beard.soul);
  if (beard.join && ax > 0.026 && ax < 0.04 && u < -0.06 && u > -0.1) v = Math.max(v, Math.min(beard.mustache, beard.chin) * 0.8);
  if (beard.chin && ax < 0.031 && u < -0.0915 + ax * 0.1 && u > curve(JAWLINE, az)) v = Math.max(v, beard.chin);
  if (beard.jaw && az > 0.28 && u < curve(CHEEK, az) && u > curve(JAWLINE, az)) v = Math.max(v, beard.jaw);
  if (beard.burns && az > 1.02 && u > -0.045 && u < 0.006) v = Math.max(v, beard.burns);
  return v;
}

function randomizer(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- skládání sítě ---
class Builder {
  constructor() {
    Object.assign(this, { position: [], uv: [], color: [], spine: [], sway: [], index: [] });
  }

  get count() { return this.position.length / 3; }

  vertex(p, u, v, color, tone, spine, sway) {
    this.position.push(p.x, p.y, p.z);
    this.uv.push(u, v);
    this.color.push(color.r * tone, color.g * tone, color.b * tone);
    this.spine.push(spine);
    this.sway.push(sway);
  }

  // Plát ze sloupců se stejným počtem bodů { p, tone, v, sway }. Chybějící sloupec (null) nechá mezeru.
  sheet(columns, color, spineOf) {
    const starts = columns.map((column, c) => {
      const start = this.count;
      column?.forEach(({ p, tone = 1, v = 0, sway = 0 }) => this.vertex(p, c / (columns.length - 1), v, color, tone, spineOf(p), sway));
      return start;
    });
    for (let c = 0; c + 1 < columns.length; c++) {
      if (!columns[c] || !columns[c + 1]) continue;
      for (let r = 0; r + 1 < columns[c].length; r++) {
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
export class Hair {
  constructor(body, skinMaterial) {
    this.skin = body.skins[0];
    this.surface = new HeadSurface(body.shape, this.skin);
    const { bones } = this.skin.skeleton;
    this.headBone = bones.findIndex((b) => b.name === 'head');
    this.spineBone = bones.findIndex((b) => b.name === 'spine_03');
    this.mesh = null;
    this.triangles = 0;
    this.swayUniform = { value: vec() };
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 });
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.sway = this.swayUniform;
      shader.vertexShader = `attribute float swayWeight;\nuniform vec3 sway;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += sway * swayWeight;');
    };
    this.paintSkin(skinMaterial);
    this.spring = { pos: vec(), vel: vec(), last: null, lastVel: vec() };
  }

  // Strniště a pokožka pod vlasy se malují přímo do povrchu hlavy, nestojí žádné trojúhelníky.
  paintSkin(base) {
    const { data, center0 } = this.surface;
    data.mesh.geometry.setAttribute('restPosition', new THREE.BufferAttribute(data.position0, 3));
    this.paint = { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) };
    this.paint.value.needsUpdate = true;
    this.skinMaterial = base.clone();
    this.skinMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.hairPaint = this.paint;
      shader.uniforms.headCenter = { value: center0 };
      shader.vertexShader = `attribute vec3 restPosition;\nuniform vec3 headCenter;\nvarying vec3 vHead;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHead = restPosition - headCenter;');
      shader.fragmentShader = `uniform sampler2D hairPaint;\nvarying vec3 vHead;\n${shader.fragmentShader}`
        .replace('#include <color_fragment>', `#include <color_fragment>
        if (vHead.y > -0.165) {
          float row = acos(vHead.y / length(vHead)) / ${THETA.toFixed(5)};
          if (row < 1.0) {
            vec4 paint = texture2D(hairPaint, vec2(atan(vHead.x, vHead.z) / 6.2831853, row));
            diffuseColor.rgb = mix(diffuseColor.rgb, paint.rgb, paint.a);
          }
        }`);
    };
  }

  // Postaví účes a vousy znovu podle parametrů a současného tvaru postavy.
  build(groom) {
    if (this.mesh) {
      this.mesh.removeFromParent();
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    this.triangles = 0;
    this.drawPaint(groom);
    const { hair, beard } = groom;
    if (!hasHair(hair) && !hasBeard(beard)) return;
    this.surface.update();
    this.builder = new Builder();
    this.hairColor = new THREE.Color(groom.color);
    if (hairLength(hair.length) > 0.006) this.growHair(hair);
    if (hasBeard(beard)) this.growBeard(beard);
    if (this.builder.index.length) {
      const geo = this.builder.geometry(this.headBone, this.spineBone);
      this.mesh = new THREE.SkinnedMesh(geo, this.material);
      this.mesh.bind(this.skin.skeleton, this.skin.bindMatrix);
      this.mesh.frustumCulled = false;
      this.mesh.castShadow = this.mesh.receiveShadow = true;
      this.skin.add(this.mesh);
      this.triangles = geo.index.count / 3;
    }
    this.builder = null;
  }

  // Náhradní materiál pro zobrazení normál, null = skutečné vlasy.
  show(material) {
    if (this.mesh) this.mesh.material = material ?? this.material;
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
    const { surface } = this;
    const s = surface.scale;
    const random = randomizer(11);
    const length = hairLength(hair.length);
    const tied = hair.tie !== 'none';
    const loose = !tied && length > 0.11; // vlasy, které visí pod hlavou
    const afro = hair.comb === 'up' && hair.curl > 0.5;
    const part = hair.comb === 'side' ? PART[hair.part] : undefined;
    const bottom = 0.105 - length;
    // Hrany účesu: kde se vlasy dělí a kde začíná obličej, musí mít vlastní sloupce.
    const angles = [0, 0.18, 0.38, 0.6, 0.8, FACE - 0.05, FACE, 1.12, 1.3, 1.5, 1.72, 1.95, 2.2, 2.45, 2.7, 2.92];
    const phis = [-Math.PI, ...angles.slice(1).map((a) => -a).reverse(), ...angles, Math.PI];
    const ridge = phis.map(() => random() * 2 - 1);
    const cut = phis.map(() => random() - 0.5);
    ridge[phis.length - 1] = ridge[0];
    cut[phis.length - 1] = cut[0];
    const bodyOf = tied ? 0.005 + 0.007 * hair.volume
      : loose ? 0.009 + 0.02 * hair.volume
        : afro ? length * 0.7 : Math.min(length * 0.75, 0.006 + 0.02 * hair.volume);

    // Tloušťka účesu v místě q.
    const thickness = (q, c, along) => {
      const az = azimuth(q.x, q.z);
      const top = smoothstep(q.y, curve(TOP_LINE, az) - 0.02, curve(TOP_LINE, az) + 0.025);
      let t = bodyOf * (loose ? 1 : lerp(hair.sides, 1, top));
      if (!tied && !afro) t *= lerp(0.85, 1.2, top);
      if (hair.comb === 'back' && !tied) t += length * 0.45 * hair.volume * smoothstep(q.z, 0.04, 0.12) * top; // vyčesané čelo
      if (part !== undefined && q.z > -0.01) t *= 1 - 0.7 * bump(q.x - part, 0.011) * top;
      // Hrubé vlny a chomáče místo jednotlivých pramenů.
      const clump = (hair.dreads ? 0.5 : afro ? 0.06 : 0.14 + 0.32 * hair.messy) * ridge[c];
      t *= 1 + clump * smoothstep(along, 0.15, 0.7);
      if (!tied && !afro) t *= 1 + hair.messy * 0.55 * Math.sin(c * 5.3 + along * 17) * smoothstep(along, 0, 0.2);
      return t * (1 + hair.curl * (afro ? 0.08 : 0.3) * Math.sin(q.y * 190 + c * 2.4) * Math.cos(q.x * 130 + q.z * 110));
    };

    // Sloupec pláště vede od temene k vlasové linii a u dlouhých vlasů dál dolů.
    const HEAD = [0, 0.16, 0.34, 0.52, 0.7, 0.85, 0.95, 1];
    const drops = loose ? clamp(Math.ceil((length - 0.1) / (hair.curl > 0.2 ? 0.024 : 0.065)) + 1, 2, 14) : 0;
    const napeLength = hair.nape ? hairLength(hair.nape) : 0;
    const tailDrops = napeLength ? 4 : 0;
    const extra = Math.max(drops, tailDrops, hair.fringe ? 2 : 0);

    const plans = phis.map((phi) => {
      const az = Math.abs(phi);
      const hairline = curve(hairlineOf(hair), az);
      let from = Infinity;
      if (hair.crown === 'balding') from = curve(BALD_EDGE, az);
      if (hair.crown === 'tonsure') from = TONSURE;
      const shaved = hair.sides <= 0.02;
      const to = shaved ? Math.max(hairline, curve(TOP_LINE, az)) : hairline;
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
        const { p, q, n } = this.spot(phi, lerp(start, end, k));
        let t = thickness(q, c, k) * rim;
        if (!plan.falls && !plan.fringe) t *= Math.sqrt(clamp((1 - k) / (plan.blunt || afro ? 0.06 : 0.2), 0, 1));
        if (plan.from !== Infinity) t *= Math.sqrt(clamp(k / 0.2, 0, 1));
        if (afro && k < 1) {
          // Koule kolem hlavy, která přesahuje i pod vlasovou linii.
          const theta = Math.acos(clamp(n.y, -1, 1)) + lerp(0, 0.25, smoothstep(az, 0.5, 1.4)) * k;
          n.set(Math.sin(theta) * Math.sin(phi), Math.cos(theta), Math.sin(theta) * Math.cos(phi));
          p.copy(surface.center).addScaledVector(n, 0.092 * s);
        }
        const groove = part !== undefined && q.z > 0 ? bump(q.x - part, 0.009) * smoothstep(q.y, 0.06, 0.08) : 0;
        p.addScaledVector(n, (t - (t < 0.001 ? 0.002 : 0)) * s);
        column.push({ p, tone: (0.94 + 0.12 * ridge[c]) * (1 - 0.4 * groove), v: k * 0.2 });
      }
      const last = column.at(-1);
      if (plan.falls) {
        const level = plan.nape && !loose ? 0.105 - napeLength : bottom;
        this.drape(column, plan, { level: level + cut[c] * (0.012 + 0.05 * hair.messy + (hair.dreads ? 0.03 : 0)), extra, body: bodyOf, hair, ridge: ridge[c], c });
      } else if (plan.fringe) {
        // Ofina: plášť pokračuje přes čelo až nad oči.
        const low = lerp(0.056, 0.026, hair.fringe) + cut[c] * 0.012 + (az > 0.55 ? 0.012 : 0);
        for (let i = 1; i <= extra; i++) {
          const k = Math.min(1, i / 2);
          const { p, n } = this.spot(phi, this.rowAt(phi, lerp(plan.to, low, k)));
          column.push({ p: p.addScaledVector(n, lerp(bodyOf, 0.005, k) * s), tone: last.tone * lerp(1, 1.08, k), v: 0.2 + 0.2 * k });
        }
        const { p } = this.spot(phi, this.rowAt(phi, low));
        column.push({ p: p.clone(), tone: 0.5, v: 0.4 }, { p, tone: 0.5, v: 0.4 });
      } else for (let i = 0; i < extra + 2; i++) column.push({ ...last, p: last.p.clone() });
      return column;
    });
    this.builder.sheet(columns, this.hairColor, this.spineWeight());
    if (tied) for (const knot of this.knots(hair.tie)) this.tail(hair, knot, length);
  }

  // Volně visící část: padá od uší, klouže po krku a ramenou a dole se uzavře dovnitř.
  drape(column, { az }, { level, extra, body, hair, ridge, c }) {
    const { surface } = this;
    const s = surface.scale;
    const side = az < 1.5 ? 1 : -1; // přes hrudník, nebo na záda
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
      const wave = Math.sin(u * lerp(60, 100, hair.curl) + c * 1.9) * hair.curl * 0.017 + ridge * 0.004 * (hair.dreads ? 2 : 1) * k;
      q.addScaledVector(out, wave * s);
      surface.collide(q, (body * lerp(0.9, 0.45, k) + 0.004) * s, side);
      column.push({ p: q, tone: (0.94 + 0.14 * ridge) * lerp(1, 1.08, k), v: lerp(0.2, 1, k), sway: clamp((top - u) * 1.8, 0, 0.8) * k });
    }
    const end = column.at(-1);
    const inner = end.p.clone().addScaledVector(out, -(0.008 + body * 0.5) * s);
    const root = first.p.clone().addScaledVector(out, -(body + 0.012) * s);
    column.push({ p: inner, tone: 0.45, v: 1, sway: end.sway }, { p: root, tone: 0.35, v: 0.2 });
  }

  // Číro: hřeben od čela přes temeno k týlu.
  growMohawk(hair) {
    const { surface } = this;
    const s = surface.scale;
    const height = hairLength(hair.length) * lerp(0.9, 1.4, hair.volume);
    const front = this.rowAt(0, 0.07);
    const back = this.rowAt(Math.PI, -0.03);
    const n = 18;
    const columns = [[], [], [], [], []];
    const centers = [];
    for (let i = 0; i <= n; i++) {
      const row = lerp(-front, back, i / n);
      centers.push(this.spot(row < 0 ? 0 : Math.PI, Math.abs(row)));
    }
    centers.forEach(({ p, n: out }, i) => {
      const k = i / n;
      const h = height * Math.sin(Math.PI * clamp(k * 0.86 + 0.1, 0, 1)) ** 0.5 * (i % 2 ? 0.8 : 1.08) * (i === 0 || i === n ? 0.35 : 1);
      [[-0.019, -0.003, 0.6], [-0.012, 0.5 * h, 0.9], [0, h, 1.15], [0.012, 0.5 * h, 0.9], [0.019, -0.003, 0.6]].forEach(([x, y, tone], c) => {
        columns[c].push({ p: p.clone().addScaledVector(out, y * s).add(vec(x * s, 0, 0)), tone, v: k });
      });
    });
    this.builder.sheet(columns.map((column) => column.reverse()).reverse(), this.hairColor, () => 0);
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
    const sway = clamp((reach / s) * 2, 0, 1);
    if (braid) this.braid(path, thick, this.hairColor, sway * 0.4);
    else {
      const points = resample(path, 8);
      this.tube(points, [0.35, 0.8, 1, 1, 0.94, 0.84, 0.68, 0.42, 0].map((k) => k * thick), 8, this.hairColor, { spine: this.spineWeight(0.75), sway, curl: hair.curl });
    }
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

  // Oblý objem kolem dráhy s daným poloměrem v každém bodě.
  tube(points, radii, sides, color, { spine, sway = 0, curl = 0, twist = 0, shift }) {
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
        const point = p.clone().addScaledVector(a, Math.cos(angle) * radii[i] * lump + (shift?.(i) ?? 0)).addScaledVector(b, Math.sin(angle) * radii[i] * lump);
        return { p: point, tone: j % 2 ? 0.86 : 1.06, v: k, sway: sway * k * k };
      });
    });
    const columns = Array.from({ length: sides + 1 }, (_, j) => rings.map((ring) => ring[j]));
    this.builder.sheet(columns, color, spine);
  }

  // Cop: řada střídavě posunutých článků.
  braid(path, size, color, sway) {
    const total = path.reduce((sum, p, i) => sum + (i ? p.distanceTo(path[i - 1]) : 0), 0);
    const links = clamp(Math.round(total / (size * 1.7)), 3, 16);
    const n = links * 2;
    const points = resample(path, n + 1);
    const radii = points.map((_, i) => (i > n ? 0 : size * (1 - 0.45 * (i / n)) * (i % 2 ? 1.08 : 0.68)));
    this.tube(points, radii, 6, color, { spine: this.spineWeight(0.75), sway, shift: (i) => (i % 2 ? ((i >> 1) % 2 ? 1 : -1) * size * 0.17 : 0) });
  }

  // --- vousy ---
  growBeard(beard) {
    const grown = (k) => (beard[k] > 0.1 ? beard[k] : 0);
    const full = grown('jaw') && grown('chin');
    const jaw = [0.36, 0.5, 0.68, 0.88, 1.06, 1.24, 1.42];
    const chin = [-0.31, -0.2, -0.08, 0.08, 0.2, 0.31];
    if (full) this.patch(beard, [...jaw.map((a) => -a).reverse(), ...chin, ...jaw]);
    else {
      if (grown('chin')) this.patch(beard, chin, true);
      if (grown('jaw')) for (const sign of [-1, 1]) this.patch(beard, (sign > 0 ? jaw : jaw.map((a) => -a).reverse()));
    }
    if (grown('burns') && !grown('jaw')) for (const sign of [-1, 1]) this.patch(beard, (sign > 0 ? [1.02, 1.16, 1.3, 1.42] : [-1.42, -1.3, -1.16, -1.02]), false, true);
    if (grown('soul') && !grown('chin')) this.patch(beard, [-0.09, 0, 0.09], false, false, true);
    if (grown('mustache')) this.mustache(beard);
    if (beard.braid && grown('chin')) {
      const { surface } = this;
      const s = surface.scale;
      const { p } = this.spot(0, this.rowAt(0, -0.115));
      p.y -= 0.018 * s;
      const path = this.fall(p, vec(0, -1, 0.2), beardLength(beard.chin) * s, 0.016 * s, 1);
      this.braid(path, 0.016 * s, this.hairColor, 0.2);
    }
  }

  // Kus vousů: plášť od horního okraje k čelisti, který podle délky visí pod bradu.
  patch(beard, phis, goatee = false, burns = false, soul = false) {
    const { surface } = this;
    const s = surface.scale;
    const random = randomizer(23);
    const spine = this.spineWeight(0.6);
    const density = lerp(0.6, 1.15, beard.density);
    const columns = phis.map((phi, c) => {
      const az = Math.abs(phi);
      const front = az < 0.33;
      const value = burns ? beard.burns : soul ? beard.soul : front ? beard.chin : lerp(beard.chin || beard.jaw, beard.jaw, smoothstep(az, 0.33, 0.8));
      const length = beardLength(beard.braid ? Math.min(value, 0.42) : value);
      const top = burns ? 0.004 : front ? -0.0915 : curve(CHEEK, az);
      const bottom = burns ? -0.045 : soul ? -0.1 : curve(JAWLINE, az);
      // Vousy visí od špičky brady, ne až zpod ní.
      const brim = burns || soul ? bottom : bottom + 0.018 * (1 - smoothstep(az, 0.8, 1.4));
      const border = c === 0 || c === phis.length - 1;
      const thick = Math.min(0.004 + length * 0.4, 0.024) * density * lerp(1, 0.6, smoothstep(az, 0.6, 1.4)) * (border ? 0 : 1);
      const jag = random() - 0.5;
      const tone = 0.95 + 0.25 * jag;
      const column = [0, 0.14, 0.45, 0.78, 1].map((k) => {
        const { p, n } = this.spot(phi, lerp(this.rowAt(phi, top), this.rowAt(phi, brim), k));
        const t = thick * Math.min(1, Math.sqrt(k / 0.45)) * (burns || soul ? Math.sqrt(1 - k) : 1);
        return { p: p.addScaledVector(n, (t || -0.002) * s), tone: tone * lerp(0.85, 1.05, k), v: k * 0.4 };
      });
      const skin = this.spot(phi, this.rowAt(phi, bottom)).p;
      const jaw = column.at(-1).p;
      const drop = burns || soul ? 0 : Math.max(0, length - 0.008) * lerp(1, 0.15, smoothstep(az, 0.3, 1.25)) * (border && !goatee ? 0 : border ? 0.5 : 1) * (1 + jag * 0.35);
      for (let i = 1; i <= 3; i++) {
        const k = i / 3;
        const q = jaw.clone();
        if (drop) {
          q.y -= drop * k * s;
          q.x = lerp(jaw.x, jaw.x * (length > 0.08 ? 0.45 : 0.8), k ** 1.3);
          q.z += (0.006 + length * 0.06) * Math.sin(Math.PI * k * 0.7) * s;
          surface.collide(q, 0.012 * s, 1);
        }
        column.push({ p: q, tone: tone * lerp(1.05, 1.15, k), v: lerp(0.4, 1, k), sway: clamp((drop - 0.04) * 2.5, 0, 0.4) * k });
      }
      column.push({ p: skin, tone: 0.45, v: 0.4 });
      return column;
    });
    this.builder.sheet(columns, this.hairColor, spine);
  }

  // Knír jako jeden tvarovaný váleček přes horní ret; nakroucený pokračuje do stran a nahoru.
  mustache(beard) {
    const { surface } = this;
    const s = surface.scale;
    const size = beard.mustache;
    const curled = beard.tip === 'curled';
    const reach = curled ? lerp(0.85, 1.25, size) : lerp(0.8, 1.2, size);
    // [do strany, výška, půlka výšky průřezu, vystouplost]
    const shape = curled
      ? [[0, -0.056, 0.0035, 0.005], [0.01, -0.058, 0.0065, 0.009], [0.022, -0.064, 0.006, 0.01], [0.036, -0.071, 0.0045, 0.009], [0.05, -0.07, 0.003, 0.009], [0.059, -0.061, 0.0022, 0.009], [0.06, -0.05, 0.0014, 0.009], [0.055, -0.045, 0.0006, 0.009]]
      : [[0, -0.056, 0.005, 0.006], [0.01, -0.058, 0.0075, 0.0095], [0.02, -0.062, 0.008, 0.0095], [0.03, -0.069, 0.0065, 0.008], [0.038, -0.078 - size * 0.014, 0.0035, 0.006], [0.042, -0.086 - size * 0.03, 0.0008, 0.004]];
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
      const depth = out * bulk;
      const far = curled && Math.abs(x) > 0.04;
      const back = far ? Math.max(0, depth - h * 2) : -0.003;
      const tone = i % 2 ? 1.05 : 0.92;
      return [
        { p: at(h, back), tone: 0.7 * tone, v: 0 }, { p: at(h * 0.45, depth), tone: 1.08 * tone, v: 0.3 },
        { p: at(-h * 0.6, depth * 0.95), tone, v: 0.7 }, { p: at(-h, back), tone: 0.6 * tone, v: 1 }, { p: at(h, back), tone: 0.6 * tone, v: 0 },
      ];
    });
    this.builder.sheet(sections, this.hairColor, () => 0);
  }

  // --- malování na kůži ---
  drawPaint({ hair, beard, color }) {
    const key = JSON.stringify([hair, beard, color]);
    if (key === this.painted) return; // tvar postavy na malbě nic nemění
    this.painted = key;
    const { surface } = this;
    const W = 320;
    const H = 208;
    const empty = !hasHair(hair) && !hasBeard(beard);
    const data = new Uint8Array(empty ? 4 : W * H * 4);
    const length = hasHair(hair) ? hairLength(hair.length) : 0;
    const c = new THREE.Color(color);
    const p = [0, 0, 0];
    if (!empty) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      surface.sampleAt(surface.rest, 3, (x / W) * COLS, (y / (H - 1)) * (ROWS - 1), p);
      const grain = speckle(p);
      let alpha = 0;
      let light = 0.6 + 0.2 * grain;
      if (length && p[1] > -0.08) {
        alpha = scalpMask(hair, ...p) * 0.95;
        const shaved = length < 0.02 || (hair.crown === 'mohawk' ? Math.abs(p[0]) > 0.02 : hair.sides <= 0.02 && p[1] < curve(TOP_LINE, azimuth(p[0], p[2])));
        if (shaved) alpha *= (length < 0.008 || length > 0.02 ? 0.5 : 0.85) * (0.7 + 0.5 * grain);
      }
      if (alpha < 0.05 && p[2] > 0.035 && p[1] < 0.02 && hasBeard(beard)) {
        // Okraj vousů změkčíme průměrem několika vzorků.
        let sum = 0;
        for (const [dx, du] of SOFT) sum += beardAt(beard, p[0] + dx, p[1] + du, p[2]) > 0 ? 0.2 : 0;
        const v = sum ? beardAt(beard, ...p) || 0.08 : 0;
        alpha = sum * clamp(0.3 + v * 1.7, 0, 0.88) * (0.5 + 0.7 * grain) * lerp(0.6, 1.08, beard.density);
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

const SOFT = [[0, 0], [0.003, 0], [-0.003, 0], [0, 0.003], [0, -0.003]];
// Náhodné zrno vázané na místo na kůži, aby se u temene neroztáhlo do šmouh.
function speckle(p) {
  const [a, b, c] = p.map((v) => Math.floor(v * 700));
  const h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177);
  return (Math.imul(h ^ (h >>> 13), 1103515245) >>> 8 & 1023) / 1023;
}
const toByte = (v) => clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1) * 255;
