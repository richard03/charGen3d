import { Vector3 } from 'three';

const sides = ['l', 'r'];
const point = new Vector3();
const axis = new Vector3();
const offset = new Vector3();

// Vzdálenost vzorku předloktí od osy kapsle.
function distance(a, b) {
  axis.subVectors(b, a);
  offset.subVectors(point, a);
  const t = Math.max(0, Math.min(1, offset.dot(axis) / (axis.lengthSq() || 1)));
  return offset.addScaledVector(axis, -t).length();
}

// Kapsle trupu a stehen, kterým se předloktí vyhýbají: [začátek, konec, poloměr bez měřítka].
export function trunkCapsules(rig) {
  const { radii = {} } = rig.build;
  const at = (name) => new Vector3().setFromMatrixPosition(rig.joints.get(name).bone.matrixWorld);
  const pelvis = at('pelvis');
  const chest = at('spine_03');
  const padding = rig.outerPadding ?? 0;
  const capsules = [
    [pelvis, chest, (radii.waist ?? 0.118) + padding],
    [chest.clone(), at('neck_01'), (radii.chest ?? 0.12) + padding],
    ...sides.map((s) => [at('thigh_' + s), at('calf_' + s), radii.thigh ?? 0.077]),
  ];
  if (rig.clothRadius) {
    const low = at('thigh_l').lerp(at('thigh_r'), 0.5);
    capsules.push([pelvis.clone(), low, rig.clothRadius + 0.026]);
  }
  return capsules;
}

export function armContacts(rig) {
  const { size, radii = {} } = rig.build;
  const at = (name) => new Vector3().setFromMatrixPosition(rig.joints.get(name).bone.matrixWorld);
  const obstacles = trunkCapsules(rig);
  const arms = sides.map((s) => [at('lowerarm_' + s), at('hand_' + s), radii.arm ?? 0.038]);
  return arms.map(([elbow, wrist, radius], side) => {
    let angle = 0;
    const blocks = [...obstacles, arms[1 - side]];
    for (const t of [0, 0.33, 0.67, 1, 1.28]) {
      point.lerpVectors(elbow, wrist, t);
      for (const [a, b, r] of blocks) {
        const overlap = (radius + r) * size - distance(a, b);
        if (overlap > 0) angle = Math.max(angle, Math.atan2(overlap, (0.27 + t * 0.25) * size));
      }
    }
    return Math.min(22, angle * 180 / Math.PI);
  });
}
