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
// curl: kolik se prsty nejvýš ohnou, když jim nic nestojí v cestě.
// ease: jak moc má zápěstí zůstat rovné. tuck: jak moc se loket drží u těla.
const PLACES = {
  hips: {
    wrist: (k) => { const s = k.skin(0.075); return [s.half + 0.028 * k.size, s.y, s.z + 0.03 * k.size]; },
    fingers: [-0.45, -0.5, 0.75], palm: [-0.85, -0.3, -0.3], aim: 0.6,
    guess: { flex: -8, abduct: 46, rotate: -30, elbow: 95, twist: -10, wrist: -20, deviate: 0 },
    curl: 45,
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
    curl: 45,
  },
  behind: {
    first: 'r',
    // Pravá ruka leží hřbetem na těle a levé předloktí má v dlani, levá ruka z ní volně visí.
    wrist: (k, left) => {
      if (left) return k.held;
      const x = 0.022 * k.size;
      const { y, z } = k.behind(x, k.gripHeight + 0.03, 0.66 * k.arm);
      return [-x, y, z];
    },
    fingers: (left) => (left ? [-0.55, -0.83, 0] : [-0.85, -0.52, 0]),
    palm: (left) => (left ? [0, 0, -1] : [0, -0.65, -0.76]),
    aim: 2, ease: 12, tuck: 2.4,
    shoulder: { protract: -5, elevate: 0 },
    guess: { flex: 0, abduct: 4, rotate: -105, elbow: 68, twist: -10, wrist: 0, deviate: 0 },
    curl: (left) => (left ? 22 : 90),
  },
};
const KNUCKLE = 0.012; // tloušťka ruky u kloubů a prstu
const FINGER = 0.008;
const VARS = [['upperarm', 'flex', 'flex'], ['upperarm', 'abduct', 'abduct'], ['upperarm', 'rotate', 'rotate'], ['lowerarm', 'flex', 'elbow'],
  ['hand', 'rotate', 'twist'], ['hand', 'flex', 'wrist'], ['hand', 'deviate', 'deviate']];

const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const TRUNK = /^(pelvis|spine_0[1-3]|clavicle_[lr]|thigh_[lr]|thigh_twist.*)$/;

// Povrch trupu a stehen v dané póze: body sítě a normály v souřadnicích postavy. Kostra bez sítě (testy) vrátí null.
function trunkSurface(rig, inverse) {
  const { skeleton, bindMatrix, geometry } = rig.skin;
  const { position, normal, skinIndex, skinWeight } = geometry.attributes;
  if (!normal || !skinIndex) return null;
  const { bones, boneInverses } = skeleton;
  const trunk = bones.map((bone) => TRUNK.test(bone.name));
  const matrices = bones.map((bone, i) => inverse.clone().multiply(bone.matrixWorld).multiply(boneInverses[i]).multiply(bindMatrix));
  const out = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    let share = 0;
    for (let k = 0; k < 4; k++) if (trunk[skinIndex.getComponent(i, k)]) share += skinWeight.getComponent(i, k);
    if (share < 0.6) continue;
    const at = new THREE.Vector3();
    const up = new THREE.Vector3();
    p.fromBufferAttribute(position, i);
    n.fromBufferAttribute(normal, i);
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k);
      if (!w) continue;
      const matrix = matrices[skinIndex.getComponent(i, k)];
      at.addScaledVector(v.copy(p).applyMatrix4(matrix), w);
      up.addScaledVector(v.copy(n).transformDirection(matrix), w);
    }
    out.push([at, up.normalize()]);
  }
  return out;
}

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
  const surface = trunkSurface(rig, inverse);
  const padding = ((rig.outerPadding ?? 0) + 0.003) * size;
  // O kolik je kulička pod povrchem těla nebo oblečení. Mezi body sítě se povrch prokládá rovinami nejbližších tří.
  const sunk = (point, r) => {
    if (!surface) return obstacles.overlap(point, r);
    /** @type {any[][]} */
    const near = [[Infinity], [Infinity], [Infinity]];
    for (const entry of surface) {
      const d = entry[0].distanceToSquared(point);
      if (d >= near[2][0]) continue;
      near[2] = [d, entry];
      near.sort((a, b) => a[0] - b[0]);
    }
    let sum = 0;
    let weight = 0;
    for (const [d, [at, up]] of near) {
      const w = 1 / (d + 1e-6);
      sum += w * up.dot(v.subVectors(point, at));
      weight += w;
    }
    return r + padding - sum / weight;
  };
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
  let laid = []; // paže, která už leží na místě
  const found = {}; // úhly obou paží
  const out = { ...shoulders };
  const hands = {}; // strana → matice ruky a kapsle paže, prsty se pokládají až nakonec
  // U založených rukou se první paže nakonec dorovná podle druhé, o které při prvním hledání nevěděla.
  for (const side of place === 'crossed' ? ['r', 'l', 'r'] : spec.first === 'r' ? ['r', 'l'] : ['l', 'r']) {
    const left = side === 'l';
    if (found[side]) {
      // Dorovnat, jen když druhá paže prochází prsty, jinak by ruku zbytečně vytlačila do těla.
      const [from, to] = [0.09, 0.17].map((length) => new THREE.Vector3(0, length * size, 0).applyMatrix4(hands[side].world));
      if (hands[left ? 'r' : 'l'].arm.every((c) => Math.max(capsuleOverlap(from, 0, c), capsuleOverlap(to, 0, c)) < 0.01 * size)) break;
    }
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
      // Držené předloktí může dlaní proklouznout výš, když je paže dlouhá.
      let sum = (behind && left ? 0.03 : 1) * wrist.distanceToSquared(target) / (0.01 * size) ** 2;
      if (behind) {
        if (left) {
          // Levé předloktí prochází kousek nad zápěstím pravou dlaní.
          const gap = capsuleOverlap(k.hold, 0, [wrist, v.lerpVectors(wrist, elbow, 0.5), 0]);
          sum += (gap / (0.004 * size)) ** 2;
        } else {
          sum += (Math.max(0, wrist.x - k.wristLimit) / (0.004 * size)) ** 2;
        }
        // Loket zůstává pod ramenem, mírně do strany podle šířky trupu.
        const tilt = Math.hypot(elbow.x - shoulder.x, elbow.z - shoulder.z);
        sum += (Math.max(0, tilt - (left ? 0.3 : 0.13) * shoulder.distanceTo(elbow)) / (0.004 * size)) ** 2;
        const s = k.skin((elbow.y - rings[1].at.y) / size);
        const lateral = Math.max(s.half + 0.5 * arm, Math.abs(shoulder.x));
        sum += ((Math.abs(elbow.x) - lateral) ** 2 + (elbow.z - shoulder.z + (left ? 0.075 : 0.028) * size) ** 2) / (0.01 * size) ** 2;
      }
      along.copy(Y).transformDirection(world);
      sum += 9 * spec.aim * (1 - along.dot(fingers));
      sum += 7 * spec.aim * (1 - dir.copy(palmAxis).transformDirection(world).dot(palm));
      for (const [t, r] of ARM_POINTS) { v.lerpVectors(elbow, wrist, t); sum += touch(r * arm, t === 0 ? spec.tuck : 0); }
      v.copy(wrist).addScaledVector(along, PALM.along * size);
      sum += touch(PALM.radius * arm, Number(behind && !left)); // levá leží v pravé dlani, ne na těle
      // Založené paže se kříží šikmo, mezi čtyřmi body předloktí by křížení propadlo. Druhá paže se proto kontroluje hustěji.
      if (!behind && laid.length) {
        let most = 0;
        for (let t = 0; t <= 1; t += 0.125) {
          v.lerpVectors(elbow, wrist, t);
          for (const c of laid) most = Math.max(most, capsuleOverlap(v, (1 - 0.34 * t) * arm, c));
        }
        sum += (most / (0.006 * size)) ** 2;
      }
      if (behind) sum += (along.z / (left ? 0.25 : 0.12)) ** 2;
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
    let { x } = found[side] ? search(found[side]) : starts.map((shift) => search(guess.map((g, i) => g + (shift[i] ?? 0)))).reduce((a, b) => (b.best < a.best ? b : a));
    cost(x);
    // Klouby prstů a dlaň nesmějí zůstat pod povrchem: ruka se kousek oddálí a hledá se znovu.
    if (!behind) for (let round = 0; round < 3; round++) {
      let deep = 0;
      for (const f of FINGERS) {
        const knuckle = rig.joints.get(`${f}_01_${side}`).bone.position.clone().applyMatrix4(world);
        deep = Math.max(deep, sunk(knuckle, KNUCKLE * size));
        const beyond = knuckle.clone().addScaledVector(along, 0.05 * size); // prsty
        if (place === 'crossed') deep = Math.max(deep, sunk(beyond, 0));
        for (const at of [knuckle, beyond]) for (const c of laid) deep = Math.max(deep, capsuleOverlap(at, KNUCKLE * size, c));
      }
      if (deep < 0.002 * size) break;
      target.addScaledVector(palm, -Math.min(deep, 0.03 * size));
      ({ x } = search(x));
      cost(x);
    }
    const middle = elbow.clone().lerp(wrist, 0.5); // předloktí je u lokte silnější než u zápěstí
    hands[side] = { world: world.clone(), arm: [[shoulder.clone(), elbow.clone(), arm * 1.1 + padding], [elbow.clone(), middle, arm], [middle, wrist.clone(), arm * 0.8]] };
    found[side] = x;
    laid = [[shoulder.clone(), elbow.clone(), arm * 1.1], [elbow.clone(), middle, arm * 0.95], [middle, wrist.clone(), arm * 0.75], [wrist.clone(), along.clone().multiplyScalar((behind ? 0.08 : 0.16) * size).add(wrist), arm * 0.5]]; // i s prsty, za zády jsou sevřené
    // Držená ruka je na místě, když její předloktí prochází dlaní té druhé.
    out[`error_${side}`] = behind && left ? Math.abs(capsuleOverlap(k.hold, 0, [wrist, v.lerpVectors(wrist, elbow, 0.5), 0])) : wrist.distanceTo(target);
    if (behind && !left) {
      k.hold = wrist.clone().addScaledVector(along, PALM.along * size).addScaledVector(dir, (PALM.radius + 0.8) * arm);
      const hang = new THREE.Vector3(...spec.fingers(true)).normalize();
      k.held = k.hold.clone().addScaledVector(hang, 0.05 * size).toArray();
    }
    VARS.forEach(([joint, key], i) => { out[`${joint}_${side}.${key}`] = x[i]; });
  }
  // Prsty se ohýbají od kořene ke špičce, dokud se nedotknou těla nebo druhé paže.
  const tip = new THREE.Vector3();
  const root = new THREE.Vector3();
  for (const side of ['l', 'r']) {
    const others = hands[side === 'l' ? 'r' : 'l'].arm;
    const most = pick(spec.curl, side === 'l');
    for (const f of FINGERS) {
      const joints = [1, 2, 3].map((n) => rig.joints.get(`${f}_0${n}_${side}`));
      const limits = joints.map(({ dofs }) => dofs.find((d) => d.key === 'flex'));
      const deep = (angles) => {
        const at = hands[side].world.clone();
        let worst = -Infinity;
        joints.forEach(({ bone, rest, dofs, length }, n) => {
          const turn = rest.clone();
          for (const d of dofs) turn.multiply(q.setFromAxisAngle(d.axis, degToRad((d.key === 'flex' ? angles[n] : rig.value(rig.appliedPose ?? new Map(), bone.name, d)) - d.rest)));
          at.multiply(m.compose(bone.position, turn, bone.scale));
          root.setFromMatrixPosition(at);
          tip.set(0, length, 0).applyMatrix4(at);
          for (const t of [0.5, 1]) {
            const point = new THREE.Vector3().lerpVectors(root, tip, t);
            worst = Math.max(worst, sunk(point, FINGER * size));
            for (const c of others) worst = Math.max(worst, capsuleOverlap(point, FINGER * size, c));
          }
        });
        return worst;
      };
      const straight = -12;
      const angles = limits.map((d, n) => Math.max(d.min, n ? 0 : straight));
      const limit = Math.max(0.001 * size, deep(angles));
      for (let first = 0; first < 3; first++) for (;;) {
        const next = angles.map((angle, n) => (n < first ? angle : Math.min(angle + 4, most * (n === 2 ? 0.6 : 1), limits[n].max)));
        if (next.every((angle, n) => angle <= angles[n]) || deep(next) > limit) break;
        next.forEach((angle, n) => { angles[n] = angle; });
      }
      angles.forEach((angle, n) => { out[`${f}_0${n + 1}_${side}.flex`] = angle; });
    }
  }
  const { error_l, error_r, ...pose } = out;
  return { pose, error: Math.max(error_l, error_r) };
}
