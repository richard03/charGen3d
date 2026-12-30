import * as THREE from 'three';
import { ARM_POINTS, PALM, Obstacles, capsuleOverlap } from '../skeleton/contacts.js';

const { clamp, degToRad } = THREE.MathUtils;
const q = new THREE.Quaternion();
const m = new THREE.Matrix4();
const v = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

// Kam patří zápěstí, kam míří prsty a dlaň (souřadnice postavy: x doleva, y nahoru, z dopředu; pro levou ruku,
// pravá je zrcadlově) a výchozí odhad úhlů, od kterého se hledá. k.skin(výška nad pánví): obrys trupu v té výšce.
// first: ruka, která leží u těla, druhá se jí pak vyhne. shoulder: ramena se s pažemi pohnou také.
// ease: jak moc má zápěstí zůstat rovné. tuck: jak moc se loket drží u těla.
const PLACES = {
  hips: {
    wrist: (k) => { const s = k.skin(0.075); return [s.half + 0.028 * k.size, s.y, s.z + 0.03 * k.size]; },
    fingers: [-0.45, -0.5, 0.75], palm: [-0.85, -0.3, -0.3], aim: 0.6,
    guess: { flex: -8, abduct: 46, rotate: -30, elbow: 95, twist: -10, wrist: -20, deviate: 0 },
    curl: 20,
  },
  crossed: {
    first: 'r',
    // Pravá dlaň leží pod levou paží na žebrech, levá nahoře na pravé paži.
    wrist: (k, left) => {
      const s = k.skin(left ? 0.25 : 0.225);
// Kolem širokého trupu a přes silné předloktí ruka tak daleko nedosáhne.
      const short = 1.6 * Math.max(0, s.half - 0.15 * k.size) + 1.5 * Math.max(0, k.arm - 0.038 * k.size);
      return [Math.min(0.02 * k.size, short - (left ? 0.09 : 0.075) * k.size), s.y, s.z + s.front * (left ? 0.88 : 0.86) + (left ? 1.5 : 0.7) * k.arm];
    },
    fingers: (left) => (left ? [-0.8, 0.25, -0.6] : [-0.85, 0.12, -0.5]), palm: (left) => (left ? [-0.3, -0.1, -0.95] : [-0.45, 0, -0.9]), aim: 1,
    shoulder: { protract: 8 },
    guess: { flex: 34, abduct: 6, rotate: -40, elbow: 105, twist: -30, wrist: 0, deviate: 0 },
    curl: 16,
  },
  behind: {
    first: 'r',
    // Lokty jsou u těla. Pravá ruka leží hřbetem na hýždích a drží levou za zápěstí, levá volně visí.
    wrist: (k, left) => {
      const held = { x: 0.035 * k.size, height: clamp(k.hang(0.035 * k.size), -0.09, 0.03) }, r = 0.66 * k.arm;
      // Pravá se kvůli objemnému tělu nemusí dostat až na své místo, levá jde za ní.
      if (left) {
        const { y, z } = k.behind(held.x, held.height, r);
        return [held.x + k.missed.x, y + k.missed.y, z - 0.042 * k.size + k.missed.z];
      }
      // Dlaň je pod zápěstím levé ruky, takže zápěstí pravé je o kus vedle a výš.
      const x = held.x - 0.062 * k.size, { y, z } = k.behind(x, held.height + 0.068, r);
      return [-x, y, z];
    },
    fingers: (left) => (left ? [-0.5, -0.86, 0] : [-0.85, -0.52, 0]), palm: [0, 0, -1], aim: 0.7, ease: 2, tuck: 0.5,
    shoulder: { protract: -3 },
    guess: { flex: -12, abduct: 4, rotate: -55, elbow: 45, twist: -30, wrist: 0, deviate: 0 },
    curl: (left) => (left ? 18 : 46),
  },
};
const VARS = [['upperarm', 'flex', 'flex'], ['upperarm', 'abduct', 'abduct'], ['upperarm', 'rotate', 'rotate'], ['lowerarm', 'flex', 'elbow'],
  ['hand', 'rotate', 'twist'], ['hand', 'flex', 'wrist'], ['hand', 'deviate', 'deviate']];

// Najde úhly obou paží pro danou polohu rukou. Kostra musí stát v klidovém postoji: hledá se v jejích rozměrech
// a ve vzdálenosti od těla, se kterou počítají i dotyky paží (contacts.js), takže je pak nic neodtlačuje.
export function solveArms(rig, place) {
  const spec = PLACES[place];
  const inverse = rig.root.matrixWorld.clone().invert();
  // Ramena jdou s pažemi, zbytek se hledá už od nich.
  const shoulders = Object.fromEntries(Object.entries(spec.shoulder ?? {}).flatMap(([key, angle]) => ['l', 'r'].map((side) => {
    const name = `clavicle_${side}.${key}`;
    return [name, (rig.appliedPose?.get(name) ?? 0) + angle];
  })));
  rig.setBones(new Map([...rig.appliedPose ?? [], ...Object.entries(shoulders)]));
  const { size, radii = {} } = rig.build;
  const arm = (radii.arm ?? 0.038) * size;
  const obstacles = new Obstacles(rig, inverse, 1);
  const { rings } = obstacles;
  const k = {
    size, arm,
    skin(height) {
      const y = rings[1].at.y + height * size;
      const i = clamp(rings.findIndex((r) => r.at.y > y) - 1, 0, rings.length - 2);
      const [a, b] = [rings[i], rings[i + 1]];
      const t = clamp((y - a.at.y) / (b.at.y - a.at.y), 0, 1);
      const mix = (key) => a[key] + (b[key] - a[key]) * t;
      return { y, z: a.at.z + (b.at.z - a.at.z) * t, half: mix('half'), front: mix('front'), back: mix('back') };
    },
    // Výška nad pánví, kam dosáhne zápěstí x od středu zad, když paže visí s loktem u boku.
    hang(x) {
      const [shoulder, elbow, wrist] = ['upperarm_l', 'lowerarm_l', 'hand_l'].map((name) => new THREE.Vector3().setFromMatrixPosition(rig.joints.get(name).bone.matrixWorld).applyMatrix4(inverse));
      const y = shoulder.y - 0.96 * shoulder.distanceTo(elbow), side = this.skin((y - rings[1].at.y) / size).half + arm - x;
      const fore = elbow.distanceTo(wrist), drop = Math.sqrt(Math.max((0.35 * fore) ** 2, fore ** 2 - side ** 2 - (0.07 * size) ** 2));
      return (y - drop - rings[1].at.y) / size;
    },
    // Místo za zády (x do strany), kde se kulička s poloměrem r právě dotkne těla nebo sukně.
    behind(x, height, r) {
      const { y, z } = k.skin(height);
      let [near, far] = [z, z - 0.5 * size];
      for (let i = 0; i < 12; i++) {
        const middle = (near + far) / 2;
        if (obstacles.overlap(v.set(x, y, middle), r) > 0) near = middle; else far = middle;
      }
      return { y, z: far };
    },
  };
  const pick = (value, left) => (typeof value === 'function' ? value(left) : value);
  const laid = []; // paže, která už leží na místě
  const out = { ...shoulders };
  for (const side of spec.first === 'r' ? ['r', 'l'] : ['l', 'r']) {
    const left = side === 'l';
    const mirror = ([x, y, z]) => new THREE.Vector3(left ? x : -x, y, z);
    const target = mirror(spec.wrist(k, left));
    const fingers = mirror(pick(spec.fingers, left)).normalize();
    const palm = mirror(pick(spec.palm, left)).normalize();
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
    const [shoulder, elbow, wrist, along, dir] = Array.from({ length: 5 }, () => new THREE.Vector3());
    const touch = (r) => {
      let most = obstacles.overlap(v, r);
      for (const c of laid) most = Math.max(most, capsuleOverlap(v, r, c));
      return most > 0 ? (most / (0.006 * size)) ** 2 : 0;
    };
    const cost = (x) => {
      world.copy(base);
      for (const { bone, rest, dofs } of parts) {
        turn.copy(rest);
        for (const { d, i } of dofs) if (i !== undefined) turn.multiply(q.setFromAxisAngle(d.axis, degToRad(x[i] - d.rest)));
        world.multiply(m.compose(bone.position, turn, bone.scale));
        if (bone.name === `upperarm_${side}`) shoulder.setFromMatrixPosition(world);
        if (bone.name === `lowerarm_${side}`) elbow.setFromMatrixPosition(world);
      }
      wrist.setFromMatrixPosition(world);
      let sum = wrist.distanceToSquared(target) / (0.01 * size) ** 2;
      along.copy(Y).transformDirection(world);
      sum += 9 * spec.aim * (1 - along.dot(fingers));
      sum += 7 * spec.aim * (1 - dir.copy(palmAxis).transformDirection(world).dot(palm));
      for (const [t, r] of ARM_POINTS) { v.lerpVectors(elbow, wrist, t); sum += touch(r * arm); }
      // Loket se opírá o bok.
      if (spec.tuck) sum += spec.tuck * ((Math.abs(elbow.x) - k.skin((elbow.y - rings[1].at.y) / size).half - 0.7 * arm) / (0.015 * size)) ** 2;
      v.copy(wrist).addScaledVector(along, PALM.along * size);
      sum += touch(PALM.radius * arm);
      for (let i = 0; i < x.length; i++) sum += 0.25 * (i > 4 ? spec.ease ?? 1 : 1) * ((x[i] - guess[i]) / 30) ** 2;
      return sum;
    };
    // Postupné zkoušení jednotlivých kloubů se zmenšujícím se krokem, z několika začátků: jeden by mohl uváznout za překážkou.
    const search = (start) => {
      const x = start.map((value, i) => clamp(value, range[i].min, range[i].max));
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
      return { x, best };
    };
    const starts = [[0, 0, 0], [16, 0, 0], [-16, 0, 0], [0, 16, 0], [0, 0, 24], [0, 0, -24]];
    const { x } = starts.map((shift) => search(guess.map((g, i) => g + (shift[i] ?? 0)))).reduce((a, b) => (b.best < a.best ? b : a));
    cost(x);
    laid.push([shoulder.clone(), elbow.clone(), arm * 1.1], [elbow.clone(), wrist.clone(), arm * 0.75], [wrist.clone(), along.clone().multiplyScalar(0.08 * size).add(wrist), arm * 0.5]);
    out[`error_${side}`] = wrist.distanceTo(target);
    k.missed = wrist.clone().sub(target); // o kolik první ruka minula své místo
    VARS.forEach(([joint, key], i) => { out[`${joint}_${side}.${key}`] = x[i]; });
    for (const f of ['index', 'middle', 'ring', 'pinky']) for (const n of [1, 2, 3]) out[`${f}_0${n}_${side}.flex`] = pick(spec.curl, left) * (n === 3 ? 0.6 : 1);
  }
  const { error_l, error_r, ...pose } = out;
  return { pose, error: Math.max(error_l, error_r) };
}
