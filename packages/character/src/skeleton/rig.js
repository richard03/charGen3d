import { armContacts } from './contacts.js';
import * as THREE from 'three';

const { clamp, degToRad, radToDeg } = THREE.MathUtils;

// Čáry deformované stejnou kostrou jako mesh (three.js má skinning jen pro SkinnedMesh).
export class SkinnedLines extends THREE.LineSegments {
  constructor(geometry, material, mesh) {
    super(geometry, material);
    this.isSkinnedMesh = true;
    this.skeleton = mesh.skeleton;
    this.bindMatrix = mesh.bindMatrix;
    this.bindMatrixInverse = mesh.bindMatrixInverse;
    this.frustumCulled = false;
  }
}

// Úhel ve °, o který je třeba otočit směr from kolem osy, aby ukazoval jako to.
function angleAbout(axis, from, to) {
  const a = from.clone().projectOnPlane(axis);
  const b = to.clone().projectOnPlane(axis);
  return radToDeg(Math.atan2(axis.dot(a.clone().cross(b)), a.dot(b)));
}

const q = new THREE.Quaternion();
const v = new THREE.Vector3();

/** Kostra jedné postavy. Osy, rozsahy a klidové úhly kloubů pocházejí z modelu (extras kostí). */
export class Rig {
  /** Odtažení paží od těla [levá, pravá] (°). @type {number[]} */ clearance;
  /** Poloha při kotoulu, nastavuje ji mozek, viz upright. @type {any} */ tumble;
  // Oblečení, nastavuje ho šatník:
  /** Má plátovou zbroj, trup se ohýbá jen málo. @type {boolean} */ cuirass;
  /** O kolik je oblečení silnější než tělo (m). @type {number} */ outerPadding;
  /** Poloměr volné látky v bocích. @type {number} */ clothRadius;
  /** O kolik mají nohy stát dál od sebe. @type {number} */ legRoom;
  /** O kolik mají být paže dál od těla. @type {number} */ armRoom;
  /** Jak moc se paže za chůze kývají, 1 = běžně. @type {number} */ armSwing;
  /** 1 = ruce leží na těle (v bok, založené…). @type {number} */ armsResting;

  /**
   * @param {THREE.Object3D} root
   * @param {THREE.SkinnedMesh} skin síť, jejíž kostra se ovládá
   */
  constructor(root, skin) {
    this.root = root;
    this.skin = skin;
    this.joints = new Map();
    this.twists = [];
    for (const bone of skin.skeleton.bones) {
      const { dof, twist, length } = bone.userData;
      const rest = bone.quaternion.clone();
      if (dof) {
        const dofs = JSON.parse(dof).map((d) => ({ ...d, axis: new THREE.Vector3(...d.axis).normalize() }));
        this.joints.set(bone.name, { bone, rest, dofs, length });
      }
      if (twist) {
        const t = JSON.parse(twist);
        this.twists.push({ ...t, target: bone, rest, axis: new THREE.Vector3(...t.axis) });
      }
    }
    // Klidová poloha kostí v souřadnicích postavy, z ní vychází změny tvaru.
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert();
    this.restWorld = new Map(skin.skeleton.bones.map((bone) => {
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scale = new THREE.Vector3();
      inverse.clone().multiply(bone.matrixWorld).decompose(pos, quat, scale);
      return [bone, { pos, quat, scale }];
    }));
    this.build = { size: 1, stance: 0, arms: 0 }; // rozměry postavy pro mozek, mění je tvarování
    for (const side of ['l', 'r']) {
      this.calibrateArm(side);
      this.calibrateHand(side);
    }
    this.floor = this.lowest();
  }

  // Postavy mají v klidu různě vytočené paže, export to ale nezná. Nulu proto změříme podle loktu:
  // paže 0 = loket se ohýbá přímo dopředu, předloktí 0 = palec míří ve směru ohnutí.
  calibrateArm(side) {
    this.root.updateMatrixWorld(true);
    const find = (name, key) => {
      const { bone, dofs } = this.joints.get(`${name}_${side}`);
      const dof = dofs.find((d) => d.key === key);
      return { dof, axis: dof.axis.clone().applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion())) };
    };
    const arm = find('upperarm', 'rotate');
    const elbow = find('lowerarm', 'flex').axis;
    const forearm = find('hand', 'rotate');
    const wrist = find('hand', 'flex').axis;
    // Při lokti u žeber míří předloktí po otočení o 90° napříč tělem.
    // Pro úchop za zády se musí stočit ještě dál. Běžný rozsah pro ovládání zůstává stejný.
    arm.dof.minBehind = -110;
    arm.dof.rest = angleAbout(arm.axis, new THREE.Vector3(-1, 0, 0), elbow);
    forearm.dof.rest = angleAbout(forearm.axis, elbow, wrist) + 90;
  }

  // Model má v klidu prsty roztažené a palec odtažený, export ale tuto polohu označuje za nulu.
  // Roztažení proto změříme proti prostředníku (0 = prsty u sebe) a palci dovolíme dojít k ukazováku.
  calibrateHand(side) {
    const along = (j) => new THREE.Vector3(0, 1, 0).applyQuaternion(j.rest);
    const middle = along(this.joints.get(`middle_01_${side}`));
    for (const finger of ['index', 'ring', 'pinky']) {
      const joint = this.joints.get(`${finger}_01_${side}`);
      const dof = joint.dofs.find((d) => d.key === 'spread');
      const axis = dof.axis.clone().applyQuaternion(joint.rest);
      dof.rest = angleAbout(axis, middle, along(joint));
      dof.min = -16;
      dof.max = Math.max(dof.max, Math.ceil(dof.rest));
    }
    const [flex, palmar] = ['flex', 'palmar'].map((key) => this.joints.get(`thumb_01_${side}`).dofs.find((d) => d.key === key));
    flex.max = Math.max(flex.max, 50);
    palmar.min = Math.min(palmar.min, -40);
    // Dlaň modelu se neohýbá, pěst se proto zavře jen s o něco větším ohnutím kloubů.
    const widen = (name, max) => { const d = this.joints.get(`${name}_${side}`).dofs[0]; d.max = Math.max(d.max, max); };
    widen('thumb_02', 60);
    for (const f of ['index', 'middle', 'ring', 'pinky']) {
      widen(`${f}_01`, 108);
      widen(`${f}_02`, 112);
    }
  }

  value(pose, name, dof) {
    const angle = pose.get(`${name}.${dof.key}`) ?? dof.rest;
    if (this.cuirass && /^spine_0[23]$/.test(name)) {
      const travel = dof.key === 'flex' ? 6 : 8;
      return clamp(angle, Math.max(dof.min,dof.rest-travel), Math.min(dof.max,dof.rest+travel));
    }
    const behind = this.appliedBehind && pose === this.appliedPose;
    return clamp(angle, behind && dof.minBehind !== undefined ? dof.minBehind : dof.min, dof.max);
  }

  /**
   * Nastaví pózu a odtáhne paže od těla.
   * @param {import('../types.js').Pose} pose
   * @param {?number} [dt] čas od minulého snímku (s), null = bez plynulého přechodu
   * @param {number} [behind] 1 = ruce jsou za zády
   * @param {?number[]} [raisingArms] plán gesta [levá, pravá], při ručním pózování není
   */
  apply(pose, dt = null, behind = 0, raisingArms = null) {
    this.raisingArms = raisingArms; // plán gesta [levá, pravá], při ručním pózování není
    this.setBones(pose, behind);
    const corrections = armContacts(this, behind);
    this.clearance ??= [0, 0];
    let adjusted;
    const rate = dt === null ? 1 : 1 - Math.exp(-22 * dt);
    for (const [i, side] of ['l', 'r'].entries()) {
      this.clearance[i] += (corrections[i] - this.clearance[i]) * rate;
      // Volná paže uhýbá do strany, za zády sleduje povrch trupu dopředu i dozadu.
      const name = 'upperarm_' + side;
      for (const dof of this.joints.get(name).dofs) {
        let delta = 0;
        if (dof.key === 'abduct') delta = (1 - behind) * Math.max(0, this.clearance[i]);
        if (dof.key === 'flex') delta = -behind * this.clearance[i];
        if (Math.abs(delta) < 0.05) continue;
        adjusted ??= new Map(pose);
        adjusted.set(name + '.' + dof.key, this.value(pose, name, dof) + delta);
      }
    }
    if (adjusted) this.setBones(adjusted, behind);
  }

  /**
   * Nastaví kostem úhly přesně podle pózy, jen v rozsahu kloubů.
   * @param {import('../types.js').Pose} pose
   * @param {number} [behind]
   */
  setBones(pose, behind = 0) {
    this.appliedPose = pose;
    this.appliedBehind = behind;
    for (const [name, { bone, rest, dofs }] of this.joints) {
      bone.quaternion.copy(rest);
      for (const d of dofs) {
        bone.quaternion.multiply(q.setFromAxisAngle(d.axis, degToRad(this.value(pose, name, d) - d.rest)));
      }
    }
    for (const t of this.twists) {
      const d = this.joints.get(t.bone).dofs.find((x) => x.key === t.key);
      const angle = degToRad(this.value(pose, t.bone, d) - d.rest) * t.factor;
      t.target.quaternion.copy(t.rest).multiply(q.setFromAxisAngle(t.axis, angle));
    }
    this.root.updateMatrixWorld(true);
  }

  /**
   * Vlasy a látky se během kotoulu počítají, jako by postava stála zpříma: odstředivá síla je drží u těla stejně jako jindy tíže
   * a výsledek se s tělem převalí. tumble nastavuje mozek: { yaw, pivot: pánev v klidu, lift: o kolik postavu zvednout }.
   * @param {() => void} run
   */
  upright(run) {
    const { root, tumble } = this;
    if (!tumble) { run(); return; }
    const place = root.position.clone();
    const turn = root.quaternion.clone();
    root.position.add(v.copy(tumble.pivot).applyQuaternion(turn));
    root.quaternion.setFromAxisAngle(v.set(0, 1, 0), tumble.yaw);
    root.position.sub(v.copy(tumble.pivot).applyQuaternion(root.quaternion)).y += tumble.lift;
    root.updateMatrixWorld(true);
    this.skin.skeleton.update();
    run();
    root.position.copy(place);
    root.quaternion.copy(turn);
    root.updateMatrixWorld(true);
    this.skin.skeleton.update();
  }

  /**
   * Matice kostí v jiné póze, v souřadnicích sítě. Zobrazená póza zůstane, jak byla.
   * @param {import('../types.js').Pose} pose
   * @returns {Float32Array} matice za sebou, každá 16 čísel
   */
  matricesIn(pose) {
    const { skeleton, bindMatrix, matrixWorld } = this.skin;
    const { appliedPose, appliedBehind } = this;
    const kept = skeleton.bones.map((bone) => bone.quaternion.clone());
    this.setBones(pose);
    const back = matrixWorld.clone().invert();
    const out = new Float32Array(skeleton.bones.length * 16);
    skeleton.bones.forEach((bone, i) => back.clone().multiply(bone.matrixWorld).multiply(skeleton.boneInverses[i]).multiply(bindMatrix).toArray(out, i * 16));
    skeleton.bones.forEach((bone, i) => bone.quaternion.copy(kept[i]));
    this.appliedPose = appliedPose;
    this.appliedBehind = appliedBehind;
    this.root.updateMatrixWorld(true);
    return out;
  }

  /**
   * Nejnižší bod povrchu vůči počátku postavy, odhad z rovnoměrného vzorku vrcholů.
   * @returns {number}
   */
  lowest() {
    this.root.updateMatrixWorld(true);
    const { position } = this.skin.geometry.attributes;
    const step = Math.max(1, Math.floor(position.count / 4000));
    let min = Infinity;
    for (let i = 0; i < position.count; i += step) {
      this.skin.applyBoneTransform(i, v.fromBufferAttribute(position, i));
      min = Math.min(min, v.applyMatrix4(this.skin.matrixWorld).y);
    }
    return min - this.root.position.y;
  }

  /** Postaví postavu na podlahu. */
  ground() {
    this.root.position.y = this.floor - this.lowest();
    this.root.updateMatrixWorld(true);
  }
}
