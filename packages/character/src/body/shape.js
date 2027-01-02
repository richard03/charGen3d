import * as THREE from 'three';
import { FACE_PARAMS, measureFace } from '../face/face.js';

const { clamp, radToDeg, smoothstep } = THREE.MathUtils;
const FACE_DETAIL = 1.6; // o kolik je obličej při zjednodušování důležitější než zbytek těla
const LIPS = 0.006; // totéž pro profil úst: výkroj pod nosem, hrana horního rtu a zaoblení spodního mají jen pár milimetrů
const SKULL = 2; // totéž pro temeno a týl: na holé hlavě by z velkých trojúhelníků byly rovné useknuté plochy
const BRIDGE = 0.003; // o kolik se při zjednodušování vyklene hřbet nosu, aby na něm zůstaly body

// Souřadnice v metrech od roviny očí. Plynulé váhy nevytvoří na hranici oblasti šev.
export function detailWeight(x, y, z, eyeX, head, trunk, nz, joint = 0) {
  if (head > 0 && z > -0.035) {
    const eye = 1 - smoothstep(Math.hypot(x - eyeX, y * 1.4), 0.012, 0.032);
    const lips = 1 - smoothstep(Math.hypot(x, (y + 0.069) * 2), 0.02, 0.043);
    const nose = 1 - smoothstep(Math.hypot(x, (y + 0.032) * 0.68), 0.012, 0.03);
    const nostril = 1 - smoothstep(Math.hypot(x - 0.01, y + 0.042), 0.004, 0.013);
    const corner = 1 - smoothstep(Math.hypot(x - 0.027, y + 0.071), 0.004, 0.013);
    return 1 + head * smoothstep(z, -0.035, -0.005) * Math.max(eye * 0.85, lips * 0.65, nose * 0.5, nostril * 1.65, corner * 1.4);
  }
  if (head > 0 && x > 0.065) {
    const ear = 1 - smoothstep(Math.hypot(y + 0.02, z + 0.087), 0.022, 0.048);
    return 1 + 1.25 * head * ear * smoothstep(x, 0.065, 0.079);
  }
  // Ramena a přechody ke končetinám mají malý podíl vah páteře.
  return 1 + 0.18 * joint - smoothstep(trunk, 0.45, 1) * (0.5 + 0.18 * smoothstep(-nz, 0, 0.8));
}

/**
 * Parametry postavy, každý v rozsahu −1 až 1, 0 = původní model.
 * @type {import('../types.js').ParamRow[]}
 */
export const PARAMS = [
  ['age', 'Věk', '18 – 90 let'],
  ['height', 'Výška', 'Celková velikost'],
  ['fat', 'Tloušťka', 'Hubený – tlustý'],
  ['muscle', 'Svaly', 'Slabý – svalnatý'],
  ['belly', 'Břicho a pas', 'Úzký pas – velké břicho'],
  ['chest', 'Hrudník', 'Plochý – mohutný'],
  ['shoulders', 'Ramena', 'Úzká – široká'],
  ['hips', 'Boky', 'Úzké – široké'],
  ['legs', 'Délka nohou', 'Krátké – dlouhé'],
  ['arms', 'Délka paží', 'Krátké – dlouhé'],
  ['head', 'Velikost hlavy', 'Malá – velká'],
  ['neckLength', 'Délka krku', 'Krátký – dlouhý'],
  ['neckWidth', 'Šířka krku', 'Tenký – silný'],
];

/**
 * Barevné posuvníky. V JSON zůstávají v shape kvůli kompatibilitě se staršími postavami.
 * @type {import('../types.js').ParamRow[]}
 */
export const COLOR_PARAMS = [
  ['silver', 'Šedivění', 'Bez šedin – bílé', 0],
  ['flush', 'Ruměnec', 'Bez ruměnce – rudé tváře', 0],
  ['freckles', 'Hustota pih', 'Bez pih – výrazné', 0],
];
/**
 * Jizvy: velikost je výraznost, znaménko strana postavy (+ levá, − pravá).
 * @type {import('../types.js').ParamRow[]}
 */
export const SCAR_PARAMS = [
  ['scarEye', 'Jizva přes oko', 'Vpravo – vlevo'],
  ['scarCheek', 'Jizva na tváři', 'Vpravo – vlevo'],
  ['scarMouth', 'Jizva přes ústa', 'Vpravo – vlevo'],
];
/**
 * Posuvníky vlasů, které patří ke tvaru postavy.
 * @type {import('../types.js').ParamRow[]}
 */
export const HAIR_PARAMS = [
  ['thinning', 'Řídnutí vlasů', 'Žádné – silné', 0],
];
/**
 * Meze všech parametrů tvaru.
 * @type {Map<string, { min: number, max: number }>}
 */
export const SHAPE_RANGES = new Map([...PARAMS, ...FACE_PARAMS, ...COLOR_PARAMS, ...SCAR_PARAMS, ...HAIR_PARAMS]
  .map(([key,,, min = -1, max = 1]) => [key, { min, max }]));

// Rozsah ovladačů i uložených popisů zůstává stejný. Extrémy převádíme
// na menší anatomické posuny až při tvorbě sítě, před výpočtem očí i kostry.
const upper = {
  cheeks: 0.85, cheekbones: 0.64, jawWidth: 0.68, chinWidth: 0.72, chinLength: 0.8,
  mouthWidth: 0.54, lips: 0.74, mouthCorners: 0.7,
  eyeSize: 0.75, eyeOpen: 0.95, eyeDepth: 0.7, brow: 0.82,
  noseSize: 0.78, noseBulb: 0.8, noseWidth: 0.85, noseTip: 0.85,
  earOut: 0.72, earSize: 0.8, neckWidth: 0.78,
};
const lower = { mouthCorners: 0.72, jawWidth: 0.82 };

export function shapeValue(key, value) {
  const max = (value < 0 ? lower : upper)[key] ?? 1;
  const x = Math.abs(value);
  // Plynulá křivka s jednotkovým sklonem na začátku a kladným sklonem až do konce.
  const start = max - 0.24;
  if (max === 1 || x <= start) return value;
  const d = x - start;
  return Math.sign(value) * (start + d / (1 + d * (1 / (max - start) - 1 / (1 - start))));
}

// Váha kladné a záporné půlky parametru: hubnout jde míň než tloustnout.
const pick = (v, plus, minus) => (v > 0 ? v * plus : v * minus);

// Žena je štíhlá už v základu, stejný úbytek jako u muže by ji vysušil na kost. Slabší hubnutí hned, plnější až na dorazu.
const lean = (v, share) => (v < 0 ? v * (share + 0.3 * -v) : v);

// Trup: měřítko do šířky (x) a do hloubky (z). Končetiny: tloušťka na začátku, uprostřed a na konci kosti.
function bonePlan(name, p, sex) {
  const { belly, chest, shoulders, hips } = p;
  const [fat, muscle] = sex === 'female' ? [lean(p.fat, 0.36), lean(p.muscle, 0.36)] : [p.fat, p.muscle];
  const base = name.replace(/_[lr]$/, '').replace(/_twist_\d+$/, '');
  const waist = Math.min(0, belly);
  // Ženský základ má končetiny a krk tenčí, se stejným přírůstkem jako u muže by tlusté ženě zůstaly hubené.
  const full = (male, female) => (sex === 'female' ? female : male);
  const limb = (f, fMinus, m, length = 1) => ({
    // Nejširší část předloktí a lýtka leží blíž lokti a kolenu.
    peak: base === 'calf' || base === 'lowerarm' ? 0.34 : base === 'thigh' ? 0.41 : 0.5,
    length, radius: [0, 1, 2].map((i) => Math.max(0.5, 1 + pick(fat, f[i], fMinus[i]) + pick(muscle, m[i], m[i] * 0.5))),
  });
  const trunk = (x, z) => ({ trunk: [Math.max(0.6, x), Math.max(0.6, z)] });
  const legLength = 1 + p.legs * 0.14;
  const armLength = 1 + p.arms * 0.14;
  switch (base) {
    case 'pelvis': return trunk(1 + pick(fat, 0.24, 0.12) + pick(muscle, 0.04, 0) + hips * 0.16, 1 + pick(fat, 0.3, 0.15) + pick(muscle, 0.05, 0) + hips * 0.08);
    case 'spine_01': return trunk(1 + pick(fat, 0.38, 0.17) + pick(muscle, 0.07, 0) + hips * 0.06 + waist * 0.12, 1 + pick(fat, 0.42, 0.18) + pick(muscle, 0.07, 0) + waist * 0.1);
    case 'spine_02': return trunk(1 + pick(fat, 0.38, 0.17) + waist * 0.13 + pick(muscle, 0.1, 0.03), 1 + pick(fat, 0.4, 0.18) + waist * 0.1 + pick(muscle, 0.1, 0.03));
    case 'spine_03': return trunk(1 + pick(fat, 0.2, 0.13) + pick(muscle, 0.17, 0.07) + chest * 0.1 + shoulders * 0.09,
      1 + pick(fat, 0.26, 0.15) + pick(muscle, 0.2, 0.08) + chest * 0.2);
    case 'neck_01': {
      // Delší krk než o pětinu už nevypadá lidsky (dřívějších +60 je teď doraz).
      const plan = limb(full([0.3, 0.32, 0.22], [0.48, 0.5, 0.3]), [0.14, 0.18, 0.12], [0.32, 0.32, 0.18], 1 + pick(p.neckLength, 0.21, 0.25));
      for (const i of [0, 1, 2]) plan.radius[i] += pick(p.neckWidth, [0.3, 0.42, 0.3][i], [0.1, 0.26, 0.2][i]);
      return plan;
    }
    // Rozměry hlavy dospělých (délka, šířka, výška) mají směrodatnou odchylku jen asi 3,5 %;
    // ±8 % pokrývá zhruba 1. až 99. percentil, tedy skutečně malou i velkou hlavu.
    case 'head': return { uniform: 1 + p.head * 0.08 };
    case 'clavicle': return limb([0.22, 0.28, 0.32], [0.11, 0.15, 0.2], [0.2, 0.3, 0.34], 1 + shoulders * 0.2 + pick(muscle, 0.06, 0.03));
    case 'upperarm': return limb(full([0.36, 0.46, 0.24], [0.6, 0.9, 0.52]), [0.25, 0.31, 0.14], [0.34, 0.5, 0.18], armLength);
    case 'lowerarm': return limb(full([0.24, 0.28, 0.08], [0.5, 0.5, 0.14]), [0.14, 0.23, 0.1], [0.2, 0.36, 0.1], armLength);
    case 'thigh': {
      const plan = limb(full([0.36, 0.4, 0.2], [0.36, 0.46, 0.46]), [0.2, 0.28, 0.13], [0.24, 0.33, 0.14], legLength);
      plan.radius[0] += hips * 0.12;
      plan.radius[1] += hips * 0.06;
      return plan;
    }
    case 'calf': return limb(full([0.2, 0.28, 0.1], [0.44, 0.54, 0.22]), [0.12, 0.23, 0.09], [0.13, 0.32, 0.08], legLength);
    case 'foot': case 'ball': return { uniform: 1 + p.legs * 0.04 };
    case 'root': return { uniform: 1 };
    default: return { uniform: 1 + pick(fat, 0.07, 0.04) + pick(muscle, 0.09, 0.02) }; // ruka a prsty
  }
}

// Přetvaruje jednu postavu: posune klouby kostry a podle stejných vah i povrch.
// Rotace kostí v klidu se nemění, takže všechny pózy a pohyby platí dál.
export class BodyShape {
  constructor(rig, meshes, sex) {
    this.rig = rig;
    this.sex = sex;
    /** Tvar po převodu na anatomické meze, i s vráskami (creases). @type {import('../types.js').Shape} */
    this.params = { ...Object.fromEntries(Array.from(SHAPE_RANGES.keys(), (k) => [k, 0])), creases: 0 };
    const { bones } = rig.skin.skeleton;
    this.index = new Map(bones.map((b, i) => [b, i]));
    this.bones = bones.map((bone) => {
      const { pos, quat, scale } = rig.restWorld.get(bone);
      return { bone, name: bone.name, pos, quat, scale, length: bone.userData.length, parent: this.index.get(bone.parent) ?? -1 };
    });
    // Od kořene ke konečkům; pořadí v souboru to nezaručuje.
    const depth = (b) => (b.parent < 0 ? 0 : 1 + depth(this.bones[b.parent]));
    this.ordered = [...this.bones].sort((a, b) => depth(a) - depth(b));
    this.byName = new Map(this.bones.map((b) => [b.name, b]));
    // Pomocné kosti sledují tloušťku celé paže, proto se měří podél své hlavní kosti.
    for (const b of this.bones) {
      const main = this.byName.get(b.name.replace(/_twist_\d+/, ''));
      b.main = main;
      const next = { clavicle: 'upperarm', upperarm: 'lowerarm', lowerarm: 'hand', thigh: 'calf', calf: 'foot', neck_01: 'head' }[main.name.replace(/_[lr]$/, '')];
      const end = next && this.byName.get(`${next}${main.name.match(/_[lr]$/)?.[0] ?? ''}`);
      b.axis = end ? end.pos.clone().sub(main.pos) : new THREE.Vector3(0, 1, 0).applyQuaternion(main.quat).multiplyScalar(main.length ?? 0.1);
      b.span = b.axis.length();
      b.axis.divideScalar(b.span);
    }
    this.ankle = this.byName.get('foot_l').pos.y;
    this.meshes = meshes.map((mesh) => this.prepare(mesh));
    this.skin = this.meshes.find((m) => m.mesh === rig.skin);
    this.face = this.skin ? measureFace(this.skin, this.meshes.filter((m) => m !== this.skin), sex) : null; // testy jsou bez sítě
    if (this.skin) {
      this.face.sculpt(this.skin.position0);
      this.skin.weld = weldMap(this.skin.position0);
      smoothLids(this.skin, this.face.eye);
      this.skin.position.array.set(this.skin.position0);
      this.updateNormals(this.skin);
      this.skin.normal0.set(this.skin.normal.array);
    }
    this.top = Math.max(...this.meshes.map((m) => m.top));
    this.metrics = { height: this.top, size: 1, stance: 0, arms: 0 };
  }

  prepare(mesh) {
    const { position, normal, skinIndex, skinWeight } = mesh.geometry.attributes;
    const n = position.count;
    const weights = new Float32Array(n * 4);
    const bones = new Uint16Array(n * 4);
    const headWeight = new Float32Array(n); // jak moc vrchol patří k hlavě, a tedy i k obličeji
    const head = this.bones.findIndex((b) => b.name === 'head');
    let top = 0;
    // Kosti meshe můžou mít jiné pořadí než hlavní kostra.
    const map = mesh.skeleton.bones.map((b) => this.index.get(b));
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += weights[i * 4 + k] = skinWeight.getComponent(i, k);
      for (let k = 0; k < 4; k++) {
        weights[i * 4 + k] /= sum || 1;
        bones[i * 4 + k] = map[skinIndex.getComponent(i, k)];
        if (bones[i * 4 + k] === head) headWeight[i] += weights[i * 4 + k];
      }
      top = Math.max(top, position.getY(i));
    }
    return { mesh, position, normal, index: mesh.geometry.index, bones, weights, headWeight, top, position0: position.array.slice(), normal0: normal.array.slice(), weld: null };
  }

  // Oblast každého vrcholu kůže: 0 tělo, 1 hlava s obličejem. Každá má vlastní počet trojúhelníků.
  get regions() {
    return this.skin.regions ??= Uint8Array.from(this.skin.headWeight, (w) => (w > 0.5 ? 1 : 0));
  }

  // Podklad pro zjednodušení sítě: původní tvar se zvětšeným obličejem, aby na něj zbylo víc trojúhelníků.
  detailSource(mesh, budget = 7000) {
    const { position0, normal0, headWeight } = this.meshes.find((m) => m.mesh === mesh);
    const position = position0.slice();
    const normal = normal0.slice();
    if (mesh === this.skin.mesh) {
      const { x, y, z } = this.face.eye;
      const { bones, weights } = this.skin;
      const spine = this.bones.map((b) => b.name.startsWith('spine_'));
      const limbs = this.bones.map((b) => /^(upperarm|lowerarm|thigh|calf)_/.test(b.name));
      const strength = smoothstep(budget, 800, 5000);
      for (let i = 0; i < position.length; i += 3) {
        const v = i / 3;
        let trunk = 0;
        let limb = 0;
        let dominant = 0;
        for (let j = 4 * v; j < 4 * v + 4; j++) {
          if (spine[bones[j]]) trunk += weights[j];
          if (limbs[bones[j]]) limb += weights[j];
          dominant = Math.max(dominant, weights[j]);
        }
        // V místech ohybu se na jednom vrcholu podílí víc kostí.
        const joint = limb * (1 - smoothstep(dominant, 0.55, 1));
        const importance = detailWeight(Math.abs(position[i]), position[i + 1] - y, position[i + 2] - z,
          x, headWeight[v], trunk, normal0[i + 2], joint);
        // Pouze pro metriku meshoptimizeru, skutečné normály při vykreslení se nemění.
        // Při mrknutí tvoří obrys i vnitřní hrana víčka.
        const radius = Math.hypot(Math.abs(position[i]) - x, position[i + 1] - y, position[i + 2] - z);
        const lid = (1 - smoothstep(radius, 0.014, 0.021)) * smoothstep(position[i + 2] - z, -0.003, 0.005);
        const factor = 1 + strength * (importance - 1 + 6 * lid);
        for (let axis = 0; axis < 3; axis++) normal[i + axis] *= factor;
        // Hřbet nosu je v klidu rovný a zjednodušení by ho nechalo bez bodů. Orlí nos by pak neměl z čeho vystoupit.
        const below = this.face.shift - (position[i + 1] - y);
        if (Math.abs(position[i]) < 0.016 && position[i + 2] > z) position[i + 2] += BRIDGE * Math.exp(-(((below - 0.016) / 0.01) ** 2)) * (1 - smoothstep(Math.abs(position[i]), 0.003, 0.015));
        if (position[i + 2] > z) {
          const at = (center, width) => Math.exp(-(((below - center) / width) ** 2));
          position[i + 2] += LIPS * (at(0.0645, 0.004) - at(0.0555, 0.005) + at(0.079, 0.005) - at(0.0715, 0.0025)) * (1 - smoothstep(Math.abs(position[i]), 0.008, 0.024)) * headWeight[i / 3];
        }
        const grow = headWeight[i / 3] * Math.max(FACE_DETAIL * smoothstep(position[i + 2] - z, -0.075, 0), SKULL * smoothstep(position[i + 1] - y, -0.01, 0.045));
        if (!grow) continue;
        position[i] *= 1 + grow;
        position[i + 1] += (position[i + 1] - y + 0.03) * grow;
        position[i + 2] += (position[i + 2] - z + 0.08) * grow;
      }
    } else {
      // Zadní polokoule zůstává schovaná i při pohledu ze strany.
      for (let i = 0; i < normal.length; i += 3) {
        const weight = 0.08 + smoothstep(normal[i + 2], -0.25, 0.4);
        for (let k = 0; k < 3; k++) normal[i + k] *= weight;
      }
    }
    return { position, normal };
  }

  // Nové klidové polohy kloubů (v souřadnicích postavy, chodidla na zemi).
  layout(p) {
    const size = 1 + pick(p.height, 0.17, 0.16);
    for (const b of this.ordered) {
      b.plan = bonePlan(b.name, p, this.sex);
      b.next = b.pos.clone();
      const parent = this.bones[b.parent];
      if (!parent) continue;
      const d = b.pos.clone().sub(parent.pos);
      if (/^thigh/.test(b.name)) d.x *= 1 + p.hips * 0.12 + pick(p.fat, 0.1, 0.02);
      else if (parent.plan.length !== undefined) d.addScaledVector(parent.axis, d.dot(parent.axis) * (parent.plan.length - 1));
      else if (parent.plan.uniform) d.multiplyScalar(parent.plan.uniform);
      b.next = parent.next.clone().add(d);
    }
    const foot = this.byName.get('foot_l');
    const lift = this.ankle * foot.plan.uniform - foot.next.y;
    for (const b of this.bones) {
      if (b.parent >= 0 && b.name !== 'root') b.next.y += lift;
      b.next.multiplyScalar(size);
    }
    return size;
  }

  apply(params) {
    const p = this.params = Object.fromEntries(Array.from(SHAPE_RANGES, ([k, { min, max }]) => [k, shapeValue(k, clamp(params[k] ?? 0, min, max))]));
    p.creases = params.creases ?? 0; // vrásky nemají posuvník, spočítá je z věku appearance()
    p.neckWidth += 0.17 * p.character * (1 - Math.abs(p.neckWidth));
    this.face?.set(p);
    const neutral = Object.values(p).every((v) => v === 0);
    const size = this.layout(p);

    // Kostra: posuny kostí a výchozí matice, vůči kterým se povrch ohýbá.
    const rest = this.bones.map((b) => new THREE.Matrix4().compose(b.next, b.quat, b.scale));
    this.bones.forEach((b) => {
      const parent = rest[b.parent];
      if (parent) b.bone.position.copy(b.next).applyMatrix4(parent.clone().invert());
      const joint = this.rig.joints.get(b.name);
      if (joint && b.length) joint.length = b.length * size * (b.plan.length ?? b.plan.uniform ?? 1);
    });
    for (const { mesh } of this.meshes) {
      mesh.skeleton.bones.forEach((bone, i) => mesh.skeleton.boneInverses[i].copy(rest[this.index.get(bone)]).invert());
    }

    let top = 0;
    for (const m of this.meshes) {
      if (neutral) {
        m.position.array.set(m.position0);
        m.normal.array.set(m.normal0);
      } else {
        this.deform(m, p, size);
        this.updateNormals(m);
      }
      m.position.needsUpdate = m.normal.needsUpdate = true;
      for (let i = 1; i < m.position.array.length; i += 3) top = Math.max(top, m.position.array[i]);
    }

    const pace = clamp(1 + 0.055 * p.muscle - 0.07 * Math.max(0, p.fat) - 0.05 * p.legs, 0.9, 1.08);
    this.metrics = { height: top, size, pace, ...this.posture(size) };
    this.rig.build = this.metrics;
    this.rig.root.updateMatrixWorld(true);
  }

  // O kolik se musí rozkročit nohy a odtáhnout paže, aby objemnější tělo mělo místo.
  posture(size) {
    const get = (n) => this.byName.get(n);
    const thigh = get('thigh_l');
    const hipShift = thigh.next.x / size - thigh.pos.x;
    const thighGrowth = 0.08 * (thigh.plan.radius[0] + thigh.plan.radius[1] - 2) / 2;
    const widths = /** @type {[string, number][]} */ ([['pelvis', 0.17], ['spine_01', 0.15]]).map(([n, half]) => half * (get(n).plan.trunk[0] - 1));
    const hip = Math.max(...widths, hipShift + thighGrowth);
    const shoulder = get('upperarm_l').next.x / size - get('upperarm_l').pos.x;
    const arm = 0.028 * (get('lowerarm_l').plan.radius[1] - 1) + 0.04 * (get('upperarm_l').plan.radius[1] - 1);
    // Obrys trupu v úrovni kloubů, změřený na povrchu původních postav: poloviční šířka a vzdálenost osy k břichu
    // a k zádům. Páteř leží těsně pod zády, proto je dopředu mnohem dál.
    const { fat, belly } = this.params;
    const bulge = Math.max(0, belly) * (0.082 - 0.026 * Math.max(0, fat)) + Math.max(0, fat) * 0.038;
    const ring = (name, half, front, back, out) => {
      const [x, z] = get(name).plan.trunk;
      return { name, half: half * x, front: front * z + bulge * out, back: back * z };
    };
    return {
      trunk: this.sex === 'female' ? [
        ring('pelvis', 0.16, 0.148, 0.072, 0.7), ring('spine_01', 0.142, 0.145, 0.044, 1),
        ring('spine_02', 0.116, 0.122, 0.036, 0.8), ring('spine_03', 0.135, 0.165, 0.06, 0.1),
      ] : [
        ring('pelvis', 0.162, 0.156, 0.072, 0.7), ring('spine_01', 0.153, 0.162, 0.036, 1),
        ring('spine_02', 0.147, 0.172, 0.04, 0.8), ring('spine_03', 0.168, 0.18, 0.06, 0.1),
      ],
      radii: {
        thigh: 0.077 * thigh.plan.radius[1],
        arm: 0.038 * get('lowerarm_l').plan.radius[1],
      },
      stance: Math.max(-0.015, hipShift * 0.6 + thighGrowth * 0.8) * size,
      arms: clamp(radToDeg(Math.atan((hip + arm - shoulder) / 0.42)), -3, 24),
    };
  }

  deform(m, p, size) {
    const { position, position0, bones, weights, headWeight } = m;
    const out = position.array;
    const { face: features } = this;
    const { y: eyeY } = features.eye;
    const move = [0, 0, 0];
    // Břicho: vyklenutí dopředu kolem pupku.
    const navel = this.byName.get('spine_01').pos;
    const fat = Math.max(0, p.fat);
    const belly = Math.max(0, p.belly);
    const bulge = belly * (0.082 - 0.026 * fat) + fat * 0.038;
    const joint = this.byName.get('head').pos;
    // Tuk na zádech ženy: bedra se vyplní a hýždě porostou dozadu méně než do stran, jinak by záda vypadala prohnutá.
    const plump = this.sex === 'female' ? fat : 0;
    const pelvis = this.byName.get('pelvis').pos;
    // Šíje: silný krk je vzadu osvalený (trapézový sval), prohlubeň mezi zády a týlem se vyplní,
    // takže záda přecházejí do hlavy skoro rovně. Nejvíc v nejhlubším místě šíje, kousek nad krční kostí.
    const neck = this.byName.get('neck_01').pos;
    const nape = 0.05 * Math.min(1, Math.max(0, p.neckWidth) + 0.7 * Math.max(0, p.muscle - 0.3));
    const napeY = neck.y + 0.062;
    const cheeks = pick(p.fat, 0.010 * (1 - 0.55 * Math.max(0, p.cheeks)), 0.006);
    const lift = this.bones.map((b) => b.next.clone().divideScalar(size));
    const plans = this.bones.map((b) => b.plan);

    for (let i = 0; i < position0.length; i += 3) {
      let x = position0[i];
      let y = position0[i + 1];
      let z = position0[i + 2];
      const onHead = headWeight[i / 3];
      if (features.active && onHead) {
        if (m === this.skin) features.skin(Math.abs(x), y - eyeY, z, move);
        else features.eyeball(Math.abs(x), y - eyeY, z, move);
        // Stejný posun oka i jeho okolí, s plynulým přechodem k lebce.
        const side = clamp(x / 0.03, -1, 1);
        const mask = (1 - smoothstep(Math.abs(y - eyeY + 0.028), 0.04, 0.11)) * smoothstep(z - features.eye.z, -0.035, 0);
        const bias = p.asymmetry * mask * onHead;
        const u = y - eyeY - features.shift;
        y += bias * 0.0014 * side;
        if (m === this.skin && bias) {
          const brow = smoothstep(u, 0.008, 0.02) * (1 - smoothstep(u, 0.025, 0.045));
          const corner = 1 - smoothstep(Math.hypot(Math.abs(x) - 0.027, u + 0.071), 0.004, 0.022);
          y += bias * side * (0.0011 * brow - 0.0021 * corner);
          x += bias * 0.0018 * (1 - smoothstep(Math.hypot(x, u + 0.034), 0.005, 0.028));
        }
        x += Math.sign(x) * move[0] * onHead;
        y += move[1] * onHead;
        z += move[2] * onHead;
      }
      // Krk zasahuje za váhy hlavy, proto se tvaruje ještě před transformací kostí.
      const down = eyeY - y;
      if (m === this.skin && down > 0.09 && down < 0.26 && z > 0 && Math.abs(x) < 0.065) {
        const mid = Math.exp(-((x / 0.033) ** 2)) * smoothstep(z, 0, 0.048);
        const throat = mid * Math.exp(-(((down - 0.168) / 0.034) ** 2));
        const loose = features.old * mid * Math.exp(-(((down - 0.126) / 0.024) ** 2)) * (1 - smoothstep(z, 0.088, 0.13));
        y -= loose * (0.007 + fat * 0.004);
        z += loose * 0.005 + throat * (features.old * 0.0028 * Math.cos(x * 270)
          + Math.max(0, p.character) * 0.006 * Math.exp(-((x / 0.013) ** 2)));
      }
      let nx = 0;
      let ny = 0;
      let nz = 0;
      let trunk = 0;
      let head = 0;
      for (let k = 0; k < 4; k++) {
        const o = (i / 3) * 4 + k;
        const w = weights[o];
        if (!w) continue;
        const id = bones[o];
        const b = this.bones[id];
        const plan = plans[id];
        let dx = x - b.pos.x;
        let dy = y - b.pos.y;
        let dz = z - b.pos.z;
        if (plan.trunk) {
          dx *= plan.trunk[0];
          dz *= plan.trunk[1];
          trunk += w;
        } else if (plan.uniform) {
          dx *= plan.uniform;
          dy *= plan.uniform;
          dz *= plan.uniform;
          if (b.name === 'head') head = w;
        } else {
          const { axis, main, span } = b;
          // Poloha podél hlavní kosti určuje tloušťku; mezi třemi hodnotami se plynule přechází.
          const t = clamp(((x - main.pos.x) * axis.x + (y - main.pos.y) * axis.y + (z - main.pos.z) * axis.z) / span, 0, 1);
          const [r0, r1, r2] = plan.radius;
          const phase = t < plan.peak ? t / plan.peak : (1 - t) / (1 - plan.peak);
          const bell = Math.sin(Math.PI * 0.5 * phase) ** 2;
          const r = (r0 * (1 - t) + r2 * t) * (1 - bell) + r1 * bell;
          const along = dx * axis.x + dy * axis.y + dz * axis.z;
          const stretch = along * (plan.length - r);
          // Silný krk je hlavně široký. Do hloubky roste méně, jinak by se hrdlo i šíje vyboulily.
          const deep = b.name === 'neck_01' && r > 1 ? 1 + (r - 1) * 0.35 : r;
          dx = dx * r + axis.x * stretch;
          dy = dy * r + axis.y * stretch;
          dz = dz * deep + axis.z * stretch;
        }
        nx += w * (lift[id].x + dx);
        ny += w * (lift[id].y + dy);
        nz += w * (lift[id].z + dz);
      }
      if (bulge && trunk) {
        // Širší, zaoblený profil přechází do boků. U pupku se nesmí
        // výška výdutě násobit místními nerovnostmi povrchu kůže.
        const front = smoothstep(z - navel.z, -0.035, 0.055);
        const u = (y - navel.y - 0.035) / 0.155;
        const side = x / (0.185 + 0.025 * fat);
        const g = bulge * smoothstep(trunk, 0, 0.9) * front * Math.exp(-u * u - side * side);
        nz += g;
        ny -= g * 0.07;
        nx += g * side * 0.48;
      }
      if (plump && trunk) {
        const behind = 1 - smoothstep(z - navel.z, -0.02, 0.05);
        const loin = (y - navel.y - 0.03) / 0.085;
        const seat = (y - pelvis.y + 0.05) / 0.085;
        nz += plump * behind * (0.02 * Math.exp(-seat * seat) - 0.03 * trunk * Math.exp(-loin * loin - (x / 0.15) ** 2));
      }
      if (nape) {
        // Dolů k ramenům se sval rozšiřuje a slábne pomaleji, nahoru pod týlem končí rychle.
        const u = y - napeY;
        const behind = 1 - smoothstep(z, neck.z, neck.z + 0.05);
        const tall = Math.exp(-((u / (u < 0 ? 0.075 : 0.06)) ** 2));
        const wide = Math.exp(-((x / (0.055 + Math.max(0, -u) * 0.8)) ** 2));
        const g = nape * tall * wide * behind;
        nz -= g;
        nx += g * clamp(x / 0.06, -1, 1) * 0.25;
        // Trapéz zvedá přechod krku do ramen: svah od krku k ramenům je vyšší a vypouklý.
        const side = Math.abs(x);
        const slope = nape * Math.exp(-(((y - neck.y + 0.01) / 0.05) ** 2)) * smoothstep(side, 0.03, 0.075)
          * (1 - smoothstep(side, 0.13, 0.19)) * (1 - smoothstep(z, neck.z + 0.04, neck.z + 0.09));
        ny += slope * 0.5;
      }
      if (head && cheeks) {
        // Tváře a čelist, oči a čelo zůstávají.
        const low = clamp((joint.y + 0.075 - y) / 0.05, 0, 1);
        const wide = clamp((Math.abs(x) - 0.012) / 0.04, 0, 1);
        nx += Math.sign(x) * cheeks * low * wide * head * (1 - features.mouthGuard(Math.abs(x), y - eyeY));
      }
      out[i] = nx * size;
      out[i + 1] = ny * size;
      out[i + 2] = nz * size;
    }
  }

  // Normály z trojúhelníků. Vrcholy rozdělené švem UV mapy se počítají společně, aby šev nebyl vidět.
  updateNormals(m) {
    m.weld ??= weldMap(m.position0);
    const { weld, index, position, normal } = m;
    const pos = position.array;
    const idx = index.array;
    const sum = m.normalSum ??= new Float32Array(pos.length);
    sum.fill(0);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3;
      const b = idx[i + 1] * 3;
      const c = idx[i + 2] * 3;
      const ux = pos[b] - pos[a];
      const uy = pos[b + 1] - pos[a + 1];
      const uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a];
      const vy = pos[c + 1] - pos[a + 1];
      const vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      for (const v of [a, b, c]) {
        const o = weld[v / 3] * 3;
        sum[o] += nx;
        sum[o + 1] += ny;
        sum[o + 2] += nz;
      }
    }
    for (let i = 0; i < weld.length; i++) {
      const o = weld[i] * 3;
      const l = Math.hypot(sum[o], sum[o + 1], sum[o + 2]) || 1;
      normal.setXYZ(i, sum[o] / l, sum[o + 1] / l, sum[o + 2] / l);
    }
  }
}

// Jemné vyhlazení v klidu před výpočtem normál a redukcí sítě.
// Sousedé přes UV šev patří ke stejnému bodu, jinak by se kůže roztrhla.
function smoothLids({ position0: p, index, weld }, eye) {
  const ring = new Map();
  for (let i = 0; i < p.length; i += 3) {
    const dz = p[i + 2] - eye.z;
    if (dz <= 0) continue;
    const r = Math.hypot(Math.abs(p[i]) - eye.x, p[i + 1] - eye.y, dz);
    if (r >= 0.023) continue;
    const v = weld[i / 3];
    if (!ring.has(v)) ring.set(v, { neighbors: new Set(), copies: [], weight: 0.45 * (1 - smoothstep(r, 0.015, 0.023)) });
    ring.get(v).copies.push(i);
  }
  for (let i = 0; i < index.count; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = weld[index.array[i + j]], b = weld[index.array[i + (j + 1) % 3]];
      ring.get(a)?.neighbors.add(b * 3);
      ring.get(b)?.neighbors.add(a * 3);
    }
  }
  const prev = new Float32Array(p.length);
  for (let pass = 0; pass < 3; pass++) {
    prev.set(p);
    for (const [v, { neighbors, copies, weight }] of ring) {
      if (!neighbors.size) continue;
      for (let k = 0; k < 3; k++) {
        let sum = 0;
        for (const j of neighbors) sum += prev[j + k];
        const value = THREE.MathUtils.lerp(prev[v * 3 + k], sum / neighbors.size, weight);
        for (const i of copies) p[i + k] = value;
      }
    }
  }
}

// Pro každý vrchol index prvního vrcholu na stejném místě.
function weldMap(pos) {
  const n = pos.length / 3;
  const bits = new Int32Array(pos.buffer, pos.byteOffset, pos.length);
  const size = 2 ** Math.ceil(Math.log2(n * 2));
  const table = new Int32Array(size).fill(-1);
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [bits[i * 3], bits[i * 3 + 1], bits[i * 3 + 2]];
    let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) >>> 0;
    h = (h ^ (h >>> 15)) & (size - 1);
    for (;;) {
      const j = table[h];
      if (j < 0) { table[h] = i; out[i] = i; break; }
      if (bits[j * 3] === a && bits[j * 3 + 1] === b && bits[j * 3 + 2] === c) { out[i] = j; break; }
      h = (h + 1) & (size - 1);
    }
  }
  return out;
}
