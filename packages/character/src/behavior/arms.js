import * as THREE from 'three';
import { trunkCapsules } from '../skeleton/contacts.js';

const { clamp, degToRad } = THREE.MathUtils;
const q = new THREE.Quaternion();
const m = new THREE.Matrix4();
const v = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

// Kam patří zápěstí, kam míří prsty a dlaň (souřadnice postavy: x doleva, y nahoru, z dopředu; pro levou ruku,
// pravá je zrcadlově) a výchozí odhad úhlů, od kterého se hledá. k: rozměry těla v metrech.
const PLACES = {
  hips: {
    wrist: (k) => [k.hip + 0.035 * k.size, k.pelvis.y + 0.075 * k.size, k.pelvis.z - 0.015 * k.size],
    fingers: [-0.35, -0.5, 0.8], palm: [-0.9, 0, -0.4],
    guess: { flex: -18, abduct: 42, rotate: -25, elbow: 95, twist: -20, wrist: 10, deviate: 0 },
    curl: 22,
  },
  crossed: {
    // Levé předloktí leží nahoře a vpředu, pravé pod ním u těla.
    wrist: (k, left) => [left ? -0.03 * k.size : -0.05 * k.size, k.chest.y + (left ? -0.015 : -0.07) * k.size, k.chest.z + k.front + (left ? 0.055 : 0.005) * k.size],
    fingers: [-0.95, 0.1, -0.3], palm: [-0.2, 0, -1],
    guess: { flex: 38, abduct: 8, rotate: -40, elbow: 100, twist: -40, wrist: 10, deviate: 0 },
    curl: 24,
  },
  behind: {
    wrist: (k, left) => [0.045 * k.size, k.pelvis.y + (left ? 0.075 : 0.03) * k.size, k.pelvis.z - k.back - (left ? 0.03 : 0) * k.size],
    fingers: [-0.85, -0.5, 0], palm: [0, 0, -1],
    guess: { flex: -38, abduct: 14, rotate: -55, elbow: 55, twist: -40, wrist: 10, deviate: 0 },
    curl: 34,
  },
};
const VARS = [['upperarm', 'flex', 'flex'], ['upperarm', 'abduct', 'abduct'], ['upperarm', 'rotate', 'rotate'], ['lowerarm', 'flex', 'elbow'],
  ['hand', 'rotate', 'twist'], ['hand', 'flex', 'wrist'], ['hand', 'deviate', 'deviate']];

// Najde úhly obou paží pro danou polohu rukou. Kostra musí stát v klidovém postoji: hledá se v jejích rozměrech
// a ve vzdálenosti od těla, se kterou počítají i dotyky paží (contacts.js), takže je pak nic neodtlačuje.
export function solveArms(rig, place) {
  const spec = PLACES[place];
  const inverse = rig.root.matrixWorld.clone().invert();
  const at = (name) => new THREE.Vector3().setFromMatrixPosition(rig.joints.get(name).bone.matrixWorld).applyMatrix4(inverse);
  const { size, radii = {} } = rig.build;
  const pad = (rig.outerPadding ?? 0) * size;
  const arm = (radii.arm ?? 0.038) * size;
  const waist = (radii.waist ?? 0.118) * size + pad + arm;
  const chest = (radii.chest ?? 0.12) * size + pad + arm;
  const k = {
    size, pelvis: at('pelvis'), chest: at('spine_03'), front: Math.max(waist, chest) + 0.012 * size, back: waist + 0.012 * size,
    hip: Math.abs(at('thigh_l').x) + (radii.thigh ?? 0.077) * size + pad,
  };
  const capsules = trunkCapsules(rig).map(([a, b, r]) => [a.applyMatrix4(inverse), b.applyMatrix4(inverse), r * size + arm]);
  const out = {};
  for (const side of ['l', 'r']) {
    const left = side === 'l';
    const mirror = ([x, y, z]) => new THREE.Vector3(left ? x : -x, y, z);
    const target = mirror(spec.wrist(k, left));
    const fingers = mirror(spec.fingers).normalize();
    const palm = mirror(spec.palm).normalize();
    // Řetěz kostí od hrudníku k ruce.
    const chain = [];
    for (let bone = rig.joints.get(`hand_${side}`).bone; bone.name !== `clavicle_${side}`; bone = bone.parent) chain.unshift(bone);
    const base = inverse.clone().multiply(rig.joints.get(`clavicle_${side}`).bone.matrixWorld);
    const index = new Map(VARS.map(([joint, key], i) => [`${joint}_${side}.${key}`, i]));
    const parts = chain.map((bone) => {
      const joint = rig.joints.get(bone.name);
      return { bone, rest: joint?.rest ?? bone.quaternion.clone(), dofs: (joint?.dofs ?? []).map((d) => ({ d, i: index.get(`${bone.name}.${d.key}`) })) };
    });
    const range = VARS.map(([joint, key]) => rig.joints.get(`${joint}_${side}`).dofs.find((d) => d.key === key));
    const handFlex = range[5].axis;
    const palmAxis = new THREE.Vector3().crossVectors(handFlex, Y).normalize();
    const guess = VARS.map(([, , name], i) => clamp(spec.guess[name], range[i].min, range[i].max));
    const world = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const [elbow, wrist, dir] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const cost = (x) => {
      world.copy(base);
      for (const { bone, rest, dofs } of parts) {
        turn.copy(rest);
        for (const { d, i } of dofs) if (i !== undefined) turn.multiply(q.setFromAxisAngle(d.axis, degToRad(x[i] - d.rest)));
        world.multiply(m.compose(bone.position, turn, bone.scale));
        if (bone.name === `lowerarm_${side}`) elbow.setFromMatrixPosition(world);
      }
      wrist.setFromMatrixPosition(world);
      let sum = wrist.distanceToSquared(target) / (0.01 * size) ** 2;
      sum += 9 * (1 - dir.copy(Y).transformDirection(world).dot(fingers));
      sum += 7 * (1 - dir.copy(palmAxis).transformDirection(world).dot(palm));
      for (const t of [0, 0.33, 0.67, 1, 1.28]) {
        for (const [a, b, r] of capsules) {
          v.lerpVectors(elbow, wrist, t);
          dir.subVectors(b, a);
          const u = clamp(v.sub(a).dot(dir) / (dir.lengthSq() || 1), 0, 1);
          const overlap = r - v.addScaledVector(dir, -u).length();
          if (overlap > 0) sum += (overlap / (0.006 * size)) ** 2;
        }
      }
      for (let i = 0; i < x.length; i++) sum += 0.25 * ((x[i] - guess[i]) / 30) ** 2;
      return sum;
    };
    // Postupné zkoušení jednotlivých kloubů se zmenšujícím se krokem.
    const x = [...guess];
    let best = cost(x);
    for (let step = 16; step > 0.4; step /= 2) {
      for (let round = 0, better = true; better && round < 12; round++) {
        better = false;
        for (let i = 0; i < x.length; i++) for (const s of [step, -step]) {
          const old = x[i];
          x[i] = clamp(old + s, range[i].min, range[i].max);
          const c = cost(x);
          if (c < best - 1e-6) { best = c; better = true; } else x[i] = old;
        }
      }
    }
    cost(x);
    out[`error_${side}`] = wrist.distanceTo(target);
    VARS.forEach(([joint, key], i) => { out[`${joint}_${side}.${key}`] = x[i]; });
    for (const f of ['index', 'middle', 'ring', 'pinky']) for (const n of [1, 2, 3]) out[`${f}_0${n}_${side}.flex`] = spec.curl * (n === 3 ? 0.6 : 1);
  }
  const { error_l, error_r, ...pose } = out;
  return { pose, error: Math.max(error_l, error_r) };
}
