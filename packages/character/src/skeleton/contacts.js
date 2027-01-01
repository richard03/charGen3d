import { Vector3 } from 'three';

const sides = ['l', 'r'];
const axis = new Vector3();
const offset = new Vector3();
const lateral = new Vector3();
const forward = new Vector3();
const behind = new Vector3();
const ARM = 0.038;
// Původní postava, když tvar nikdo nezměnil (rozměry viz BodyShape.posture).
const TRUNK = [
  { name: 'pelvis', half: 0.162, front: 0.156, back: 0.072 }, { name: 'spine_01', half: 0.153, front: 0.162, back: 0.036 },
  { name: 'spine_02', half: 0.147, front: 0.172, back: 0.04 }, { name: 'spine_03', half: 0.168, front: 0.18, back: 0.06 },
];
// Body předloktí od lokte k zápěstí a jejich poloměr: zápěstí je užší. Poslední je dlaň, ta je plochá.
export const ARM_POINTS = [[0, 1], [0.33, 0.95], [0.67, 0.82], [1, 0.66]];
export const PALM = { along: 0.07, radius: 0.5 };

// O kolik kulička s poloměrem r zasahuje do kapsle.
/**
 * @param {Vector3} point
 * @param {number} r
 * @param {any[]} capsule [začátek, konec, poloměr]
 */
export function capsuleOverlap(point, r, [a, b, radius]) {
  axis.subVectors(b, a);
  offset.subVectors(point, a);
  const t = Math.max(0, Math.min(1, offset.dot(axis) / (axis.lengthSq() || 1)));
  return r + radius - offset.addScaledVector(axis, -t).length();
}

// Trup a stehna, kterým se paže vyhýbají. matrix převádí ze světa do souřadnic, ve kterých se počítá.
export class Obstacles {
  // resting: 1 = ruce leží na těle (v bok, za zády) a sukni nad boky přimáčknou, 0 = visí volně.
  constructor(rig, matrix = null, resting = rig.armsResting ?? 0) {
    this.resting = resting;
    const { size, radii = {}, trunk = TRUNK } = rig.build;
    const at = (name) => {
      const p = new Vector3().setFromMatrixPosition(rig.joints.get(name).bone.matrixWorld);
      return matrix ? p.applyMatrix4(matrix) : p;
    };
    const pad = rig.outerPadding ?? 0;
    this.rings = trunk.map((r) => ({ at: at(r.name), half: (r.half + pad) * size, front: (r.front + pad) * size, back: (r.back + pad) * size }));
    // Hýždě a horní hrudník: obrys pokračuje kousek za krajní klouby.
    const [low, high] = [this.rings[0], this.rings.at(-1)];
    const step = (from, to, length) => new Vector3().subVectors(from, to).setLength(length * size).add(from);
    this.rings.unshift({ ...low, at: step(low.at, this.rings[1].at, 0.09) });
    this.rings.push({ ...high, at: high.at.clone().lerp(at('neck_01'), 0.35) });
    // Směr zprava doleva u pánve a u hrudníku, mezi nimi se trup může zkroutit.
    this.hips = at('thigh_l').sub(at('thigh_r')).normalize();
    this.chest = at('clavicle_l').sub(at('clavicle_r')).normalize();
    this.capsules = sides.map((s) => [at(`thigh_${s}`), at(`calf_${s}`), (radii.thigh ?? 0.077) * size]);
    // Sukně: kolem boků potřebuje místo do stran i dopředu (zvednuté stehno ji vytlačí), vzadu přiléhá ke kříži.
    if (rig.clothRadius) {
      const r = (rig.clothRadius + 0.026) * size;
      /** @type {{ capsule: any[], squash: number }} */
      this.skirt = { capsule: [at('pelvis'), at('thigh_l').lerp(at('thigh_r'), 0.5), r], squash: r / (low.back + 0.03 * size) - 1 };
      this.up = new Vector3().subVectors(high.at, low.at).normalize();
      this.ahead = new Vector3().crossVectors(this.hips, this.up).normalize();
    }
  }

  // Největší překryv kuličky s překážkami, záporný = volné místo.
  overlap(point, r, backward = 0) {
    let most = -Infinity;
    for (const c of this.capsules) most = Math.max(most, capsuleOverlap(point, r, c));
    if (this.skirt) {
      const { capsule, squash } = this.skirt;
      const z = offset.subVectors(point, capsule[0]).dot(this.ahead);
      const above = Math.max(0, offset.dot(this.up));
      behind.copy(point).addScaledVector(this.ahead, Math.min(0, z) * squash);
      // Při ústupu dozadu převeď vzdálenost ze zploštěné sukně zpět do měřítka postavy.
      const overlap = capsuleOverlap(behind, r, capsule) - 0.9 * above * this.resting;
      most = Math.max(most, overlap / (1 + (z < 0 ? squash * backward : 0)));
    }
    const last = this.rings.length - 2;
    for (let i = 0; i <= last; i++) {
      const [a, b] = [this.rings[i], this.rings[i + 1]];
      axis.subVectors(b.at, a.at);
      const length = axis.length();
      axis.divideScalar(length || 1);
      offset.subVectors(point, a.at);
      const along = offset.dot(axis);
      if ((along < 0 && i > 0) || (along > length && i < last)) continue;
      const t = Math.max(0, Math.min(1, along / (length || 1)));
      const beyond = Math.abs(along - t * length);
      offset.addScaledVector(axis, -along);
      lateral.lerpVectors(this.hips, this.chest, (i + t) / (last + 1)).addScaledVector(axis, -lateral.dot(axis)).normalize();
      forward.crossVectors(lateral, axis);
      const mix = (key) => a[key] + (b[key] - a[key]) * t;
      // Obrys je elipsa posunutá od páteře dopředu.
      const [front, back] = [mix('front'), mix('back')];
      const x = offset.dot(lateral);
      const z = offset.dot(forward) - (front - back) / 2;
      const d = Math.hypot(x, z);
      const k = Math.hypot(x / (mix('half') + r), z / ((front + back) / 2 + r));
      const inside = k > 1e-4 ? d / k - d : (front + back) / 2 + r;
      most = Math.max(most, inside - beyond);
    }
    return most;
  }
}

export function armContacts(rig, backward = 0) {
  const { size, radii = {} } = rig.build;
  const obstacles = new Obstacles(rig);
  const radius = (radii.arm ?? ARM) * size;
  const arms = sides.map((s) => {
    const { matrixWorld } = rig.joints.get(`hand_${s}`).bone;
    const elbow = new Vector3().setFromMatrixPosition(rig.joints.get(`lowerarm_${s}`).bone.matrixWorld);
    const wrist = new Vector3().setFromMatrixPosition(matrixWorld);
    const palm = new Vector3().setFromMatrixColumn(matrixWorld, 1).setLength(PALM.along * size).add(wrist);
    return { elbow, wrist, points: [...ARM_POINTS.map(([t, r]) => [elbow.clone().lerp(wrist, t), r * radius, t]), [palm, PALM.radius * radius, 1.28]] };
  });
  const angles = arms.map(({ points }, side) => {
    const other = arms[1 - side];
    let angle = 0;
    for (const [point, r, t] of /** @type {[Vector3, number, number][]} */ (points)) {
      const overlap = Math.max(obstacles.overlap(point, r, backward), capsuleOverlap(point, r, [other.elbow, other.wrist, radius * 0.75]));
      if (overlap > 0) angle = Math.max(angle, Math.atan2(overlap, (0.27 + t * 0.25) * size));
    }
    const clear = Math.min(22, angle * 180 / Math.PI);
    if (!backward) return clear;
    // Úchop už počítá s dotykem druhé paže. Při chůzi sleduj vzdálenost
    // hřbetu od těla, jinak by se ruce při každém kroku odtlačily navzájem.
    const [palm, r] = points.at(-1);
    const contact = Math.atan2(obstacles.overlap(palm, r, 1), 0.38 * size) * 180 / Math.PI;
    return clear + (Math.max(-5, Math.min(12, contact)) - clear) * backward;
  });
  // Levá ruka leží v pravé dlani, ne na těle: jde s pravou, vlastní dotyk by ji protáhl skrz ni.
  if (backward) angles[0] += (angles[1] - angles[0]) * backward;
  return angles;
}
