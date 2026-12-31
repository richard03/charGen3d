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
    // Hřbety leží na těle. Pravá dlaň se stáčí dolů kolem levého předloktí.
    wrist: (k, left) => {
      const x = left ? 0 : -0.022 * k.size;
      const { y, z } = k.behind(left ? x : -x, k.gripHeight + (left ? -0.03 : 0.03), 0.66 * k.arm);
      return [x, y, z];
    },
    fingers: (left) => (left ? [-0.55, -0.83, 0] : [-0.85, -0.52, 0]),
    palm: (left) => (left ? [0, 0, -1] : [0, -0.65, -0.76]),
    aim: 2, ease: 12, tuck: 2.4,
    shoulder: { protract: -5, elevate: 0 },
    guess: { flex: 0, abduct: 4, rotate: -105, elbow: 68, twist: -10, wrist: 0, deviate: 0 },
    curl: (left) => (left ? 20 : 65),
  },
};
const VARS = [['upperarm', 'flex', 'flex'], ['upperarm', 'abduct', 'abduct'], ['upperarm', 'rotate', 'rotate'], ['lowerarm', 'flex', 'elbow'],
  ['hand', 'rotate', 'twist'], ['hand', 'flex', 'wrist'], ['hand', 'deviate', 'deviate']];

// Najde úhly obou paží pro danou polohu rukou. Kostra musí stát v klidovém postoji: hledá se v jejích rozměrech
// a ve vzdálenosti od těla, se kterou počítají i dotyky paží (contacts.js), takže je pak nic neodtlačuje.
export function solveArms(rig, place) {
  const spec = PLACES[place];
  const behind = place === 'behind';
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
  if (behind) {
    // Od lokte volně spuštěné paže k ose zad. Delší předloktí na úzkém trupu
    // potřebuje větší spád, jinak by ruka přesáhla až na druhý bok.
    const [shoulder, elbow, wrist] = ['upperarm_r', 'lowerarm_r', 'hand_r'].map((name) =>
      new THREE.Vector3().setFromMatrixPosition(rig.joints.get(name).bone.matrixWorld).applyMatrix4(inverse));
    const height = (shoulder.y - shoulder.distanceTo(elbow) - rings[1].at.y) / size;
    const half = k.skin(height).half;
    const fore = elbow.distanceTo(wrist);
    const excess = Math.max(0, fore - half - 0.08 * size);
    k.gripHeight = height - (0.34 * fore + 0.6 * excess + Math.max(0, 0.13 * size - half)) / size;
    k.minBend = Math.min(50, THREE.MathUtils.radToDeg(Math.asin(Math.min(1, (half + arm) / fore))));
    k.wristLimit = k.skin(0.15).half - PALM.along * size;
  }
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
    const range = VARS.map(([joint, key]) => {
      const d = rig.joints.get(`${joint}_${side}`).dofs.find((d) => d.key === key);
      if (!behind) return d;
      if (d.minBehind !== undefined) return { ...d, min: d.minBehind };
      if (joint === 'lowerarm') return { ...d, min: Math.max(d.min, k.minBend) };
      // Při úchopu nemá zápěstí vyrovnávat chybějící dosah paže.
      if (joint === 'hand' && key !== 'rotate') {
        const limit = key === 'flex' ? 18 : 12;
        return { ...d, min: Math.max(d.min, -limit), max: Math.min(d.max, limit) };
      }
      return d;
    });
    const handFlex = range[5].axis;
    const palmAxis = new THREE.Vector3().crossVectors(handFlex, Y).normalize();
    const guess = VARS.map(([, , name], i) => clamp(spec.guess[name], range[i].min, range[i].max));
    const world = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const [shoulder, elbow, wrist, along, dir] = Array.from({ length: 5 }, () => new THREE.Vector3());
    const touch = (r, tuck = 0) => {
      let most = obstacles.overlap(v, r, Number(behind));
      // Mezeru u lokte a hřbetu ruky měříme k povrchu těla ze všech směrů, ještě před započtením druhé paže.
      const gap = tuck * Math.min(0, most) ** 2;
      for (const c of laid) most = Math.max(most, capsuleOverlap(v, r, c));
      return (gap + Math.max(0, most) ** 2) / (0.006 * size) ** 2;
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
      if (behind) {
        if (left) {
          // Levé předloktí se v dolní polovině opře do pravé dlaně.
          const depth = capsuleOverlap(k.rightPalm, PALM.radius * arm, [wrist, elbow, 0.7 * arm]);
          sum += (depth / (0.004 * size)) ** 2;
          const gap = capsuleOverlap(k.hold, 0, [wrist, v.lerpVectors(wrist, elbow, 0.5), 0]);
          sum += (gap / (0.008 * size)) ** 2;
        } else {
          sum += (Math.max(0, wrist.x - k.wristLimit) / (0.004 * size)) ** 2;
        }
        // Loket zůstává pod ramenem, mírně do strany podle šířky trupu.
        const tilt = Math.hypot(elbow.x - shoulder.x, elbow.z - shoulder.z);
        sum += (Math.max(0, tilt - 0.13 * shoulder.distanceTo(elbow)) / (0.004 * size)) ** 2;
        const s = k.skin((elbow.y - rings[1].at.y) / size);
        const lateral = Math.max(s.half + 0.5 * arm, Math.abs(shoulder.x));
        sum += ((Math.abs(elbow.x) - lateral) ** 2 + (elbow.z - shoulder.z + 0.028 * size) ** 2) / (0.01 * size) ** 2;
      }
      along.copy(Y).transformDirection(world);
      sum += 9 * spec.aim * (1 - along.dot(fingers));
      sum += 7 * spec.aim * (1 - dir.copy(palmAxis).transformDirection(world).dot(palm));
      for (const [t, r] of ARM_POINTS) { v.lerpVectors(elbow, wrist, t); sum += touch(r * arm, t === 0 ? spec.tuck : 0); }
      v.copy(wrist).addScaledVector(along, PALM.along * size);
      sum += touch(PALM.radius * arm, Number(behind));
      if (behind) sum += (along.z / 0.12) ** 2;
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
    if (behind && !left) {
      k.rightPalm = wrist.clone().addScaledVector(along, PALM.along * size);
      k.hold = wrist.clone().addScaledVector(along, 0.05 * size).addScaledVector(dir, 1.15 * arm);
    }
    VARS.forEach(([joint, key], i) => { out[`${joint}_${side}.${key}`] = x[i]; });
    for (const f of ['index', 'middle', 'ring', 'pinky']) for (const n of [1, 2, 3]) out[`${f}_0${n}_${side}.flex`] = pick(spec.curl, left) * (n === 3 ? 0.6 : 1);
  }
  const { error_l, error_r, ...pose } = out;
  return { pose, error: Math.max(error_l, error_r) };
}
