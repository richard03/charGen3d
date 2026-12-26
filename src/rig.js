import { armContacts } from './contacts.js';
import * as THREE from 'three';
import { JOINT_GROUPS, POSES } from './poses.js';

const { clamp, degToRad, radToDeg } = THREE.MathUtils;
const $ = (s) => document.querySelector(s);
const isFinger = (name) => /^(thumb|index|middle|ring|pinky)_/.test(name);
const otherSide = (name) => name.replace(/_[lr]$/, (s) => (s === '_l' ? '_r' : '_l'));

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

// Kostra jedné postavy. Osy, rozsahy a klidové úhly kloubů pocházejí z modelu (extras kostí).
export class Rig {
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
    return clamp(angle, dof.min, dof.max);
  }

  apply(pose, dt = null) {
    this.setBones(pose);
    const corrections = armContacts(this);
    this.clearance ??= [0, 0];
    let adjusted;
    for (const [i, side] of ['l', 'r'].entries()) {
      const rate = dt === null ? 1 : 1 - Math.exp(-22 * dt);
      this.clearance[i] += (corrections[i] - this.clearance[i]) * rate;
      if (this.clearance[i] < 0.05) continue;
      const name = 'upperarm_' + side;
      const dof = this.joints.get(name).dofs.find((d) => d.key === 'abduct');
      adjusted ??= new Map(pose);
      adjusted.set(name + '.abduct', this.value(pose, name, dof) + this.clearance[i]);
    }
    if (adjusted) this.setBones(adjusted);
  }

  setBones(pose) {
    this.appliedPose = pose;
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

  // Matice kostí v jiné póze, v souřadnicích sítě. Zobrazená póza zůstane, jak byla.
  matricesIn(pose) {
    const { skeleton, bindMatrix, matrixWorld } = this.skin;
    const shown = this.appliedPose;
    const kept = skeleton.bones.map((bone) => bone.quaternion.clone());
    this.setBones(pose);
    const back = matrixWorld.clone().invert();
    const out = new Float32Array(skeleton.bones.length * 16);
    skeleton.bones.forEach((bone, i) => back.clone().multiply(bone.matrixWorld).multiply(skeleton.boneInverses[i]).multiply(bindMatrix).toArray(out, i * 16));
    skeleton.bones.forEach((bone, i) => bone.quaternion.copy(kept[i]));
    this.appliedPose = shown;
    this.root.updateMatrixWorld(true);
    return out;
  }

  // Nejnižší bod povrchu vůči počátku postavy, odhad z rovnoměrného vzorku vrcholů.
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

  ground() {
    this.root.position.y = this.floor - this.lowest();
    this.root.updateMatrixWorld(true);
  }
}

// Klouby, které se pohnou při tažení daného kloubu.
function dragChain(name) {
  const side = name.slice(-2);
  const base = name.replace(/_[lr]$/, '');
  if (base === 'hand') return [`lowerarm${side}`, `upperarm${side}`];
  if (base === 'foot') return [`calf${side}`, `thigh${side}`];
  if (base === 'neck_01') return ['spine_03', 'spine_02', 'spine_01'];
  const finger = base.match(/^(\w+)_0([123])$/);
  if (finger && isFinger(name)) return finger[2] === '1' ? [`hand${side}`] : [`${finger[1]}_0${finger[2] - 1}${side}`];
  const parent = { head: 'neck_01', clavicle: 'spine_03', upperarm: `clavicle${side}`, lowerarm: `upperarm${side}`,
    calf: `thigh${side}`, ball: `foot${side}`, spine_03: 'spine_02', spine_02: 'spine_01' }[base];
  return parent ? [parent] : [];
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.arc(32, 32, 26, 0, Math.PI * 2);
  g.fillStyle = '#fff';
  g.fill();
  g.lineWidth = 8;
  g.strokeStyle = '#20262b';
  g.stroke();
  return new THREE.CanvasTexture(c);
}

export function createPosing({ scene, camera, canvas }) {
  const pose = new Map();
  let rigs = [];
  let active = false;
  let selected = 'upperarm_l';
  let drag = null;

  // --- zobrazení kostry ---
  const overlay = new THREE.Group();
  overlay.visible = false;
  scene.add(overlay);
  const dot = dotTexture();
  const onTop = { depthTest: false, depthWrite: false, transparent: true, fog: false };
  const points = (color, size) => {
    const p = new THREE.Points(new THREE.BufferGeometry(),
      new THREE.PointsMaterial({ color, size: size * devicePixelRatio, sizeAttenuation: false, map: dot, ...onTop }));
    p.frustumCulled = false;
    p.renderOrder = 11;
    overlay.add(p);
    return p;
  };
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: '#dfe8ee', opacity: 0.8, ...onTop }));
  lines.frustumCulled = false;
  lines.renderOrder = 10;
  overlay.add(lines);
  const big = points('#dfe8ee', 12);
  const small = points('#dfe8ee', 7);
  const current = points('#ff9a4d', 17);

  const setPositions = (obj, coords) => {
    const attr = obj.geometry.attributes.position;
    if (attr?.array.length === coords.length) {
      attr.array.set(coords);
      attr.needsUpdate = true;
    } else {
      obj.geometry.dispose();
      obj.geometry = new THREE.BufferGeometry();
      obj.geometry.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
    }
  };

  function update() {
    overlay.visible = active && $('#bones').checked && rigs.length > 0;
    if (!overlay.visible) return;
    const seg = [];
    const coords = { big: [], small: [], current: [] };
    for (const rig of rigs) {
      for (const [name, { bone, length }] of rig.joints) {
        const p = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
        const kind = name === selected ? 'current' : isFinger(name) ? 'small' : 'big';
        coords[kind].push(...p);
        const parent = rig.joints.get(bone.parent.name);
        if (parent) seg.push(...v.setFromMatrixPosition(parent.bone.matrixWorld), ...p);
        if (!bone.children.some((c) => rig.joints.has(c.name))) seg.push(...p, ...v.set(0, length, 0).applyMatrix4(bone.matrixWorld));
      }
    }
    setPositions(lines, seg);
    setPositions(big, coords.big);
    setPositions(small, coords.small);
    setPositions(current, coords.current);
  }

  // --- póza ---
  function setValue(name, dof, value) {
    const val = clamp(value, dof.min, dof.max);
    pose.set(`${name}.${dof.key}`, val);
    if ($('#mirror').checked && /_[lr]$/.test(name)) pose.set(`${otherSide(name)}.${dof.key}`, val);
  }

  function applyPose({ ground = true } = {}) {
    for (const rig of rigs) {
      rig.apply(pose);
      if (ground) rig.ground();
    }
    syncSliders();
  }

  function loadPose(name) {
    pose.clear();
    for (const [key, values] of Object.entries(POSES[name])) {
      const names = rigs[0].joints.has(key) ? [key] : [`${key}_l`, `${key}_r`];
      for (const n of names) for (const [k, val] of Object.entries(values)) pose.set(`${n}.${k}`, val);
    }
    applyPose();
  }

  // --- panel ---
  for (const name of Object.keys(POSES)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.addEventListener('click', () => loadPose(name));
    $('#poses').append(b);
  }
  for (const [label, joints] of JOINT_GROUPS) {
    const g = document.createElement('optgroup');
    g.label = label;
    g.append(...joints.map(([value, text]) => new Option(text, value)));
    $('#joint').append(g);
  }

  const deg = (n) => `${Math.round(n)}°`;
  let sliders = [];

  function buildSliders() {
    $('#joint').value = selected;
    const joint = rigs[0]?.joints.get(selected);
    sliders = (joint?.dofs ?? []).map((dof) => {
      const row = document.createElement('label');
      row.className = 'dof';
      const title = document.createElement('span');
      title.append(`${dof.name} `);
      const range = document.createElement('small');
      range.textContent = `${deg(dof.min)} až ${deg(dof.max)}`;
      title.append(range);
      const output = document.createElement('output');
      const input = Object.assign(document.createElement('input'), { type: 'range', min: dof.min, max: dof.max, step: 1 });
      input.addEventListener('input', () => {
        setValue(selected, dof, Number(input.value));
        applyPose();
      });
      row.append(title, output, input);
      return { row, dof, input, output };
    });
    $('#dofs').replaceChildren(...sliders.map((s) => s.row));
    syncSliders();
  }

  function syncSliders() {
    for (const { dof, input, output } of sliders) {
      const val = rigs[0].value(pose, selected, dof);
      input.value = val;
      output.textContent = deg(val);
    }
  }

  function select(name) {
    selected = name;
    buildSliders();
  }

  $('#joint').addEventListener('change', (e) => select(e.target.value));
  $('#resetAll').addEventListener('click', () => loadPose('Klid'));
  $('#resetJoint').addEventListener('click', () => {
    const names = $('#mirror').checked ? [selected, otherSide(selected)] : [selected];
    for (const n of names) for (const { dof } of sliders) pose.delete(`${n}.${dof.key}`);
    applyPose();
  });

  // --- tažení kloubů ve scéně ---
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const jointPos = (rig, name) => new THREE.Vector3().setFromMatrixPosition(rig.joints.get(name).bone.matrixWorld);

  function pick(e) {
    const r = canvas.getBoundingClientRect();
    let best = null;
    for (const rig of rigs) {
      for (const name of rig.joints.keys()) {
        const p = jointPos(rig, name);
        const s = p.clone().project(camera);
        const d = Math.hypot((s.x + 1) / 2 * r.width + r.left - e.clientX, (1 - s.y) / 2 * r.height + r.top - e.clientY);
        if (d < (e.pointerType === 'touch' ? 26 : 18) && (!best || d < best.d)) best = { d, rig, name, p };
      }
    }
    return best;
  }

  function pointerRay(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(ndc, camera);
    return ray.ray;
  }

  // Inverzní kinematika: tlumené kroky po jednotlivých osách, každá zůstává ve svém rozsahu.
  function solve(rig, name, chain, target) {
    const axis = new THREE.Vector3();
    const arm = new THREE.Vector3();
    const error = new THREE.Vector3();
    const world = new THREE.Quaternion();
    for (let iter = 0; iter < 12; iter++) {
      for (const link of chain) {
        const { bone, dofs } = rig.joints.get(link);
        dofs.forEach((dof, i) => {
          const end = jointPos(rig, name);
          error.subVectors(target, end);
          if (error.lengthSq() < 1e-8) return;
          // Osa i je v bázi po předchozích rotacích, tedy před rotacemi následujícími.
          bone.getWorldQuaternion(world);
          for (let k = dofs.length - 1; k >= i; k--) {
            world.multiply(q.setFromAxisAngle(dofs[k].axis, -degToRad(rig.value(pose, link, dofs[k]) - dofs[k].rest)));
          }
          axis.copy(dof.axis).applyQuaternion(world);
          arm.subVectors(end, jointPos(rig, link)).cross(axis).negate(); // axis × rameno
          const step = arm.dot(error) / (arm.lengthSq() + 1e-3);
          setValue(link, dof, rig.value(pose, link, dof) + clamp(radToDeg(step), -10, 10));
          rig.apply(pose);
        });
      }
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!overlay.visible || e.button !== 0) return;
    const hit = pick(e);
    if (!hit) return;
    e.stopImmediatePropagation(); // kamera se při tažení kloubu neotáčí
    select(hit.name);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), hit.p);
    const grab = pointerRay(e).intersectPlane(plane, new THREE.Vector3());
    drag = { ...hit, plane, offset: hit.p.clone().sub(grab), chain: dragChain(hit.name), id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
  }, true);

  canvas.addEventListener('pointermove', (e) => {
    if (drag?.id === e.pointerId) {
      const target = pointerRay(e).intersectPlane(drag.plane, new THREE.Vector3());
      if (target && drag.chain.length) {
        solve(drag.rig, drag.name, drag.chain, target.add(drag.offset));
        applyPose({ ground: false });
      }
    } else if (!e.buttons) {
      canvas.style.cursor = overlay.visible && pick(e) ? 'pointer' : '';
    }
  });

  const endDrag = (e) => {
    if (drag?.id !== e.pointerId) return;
    drag = null;
    applyPose();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  return {
    update,
    setActive(on) {
      active = on;
      if (on && rigs.length) applyPose();
    },
    setRigs(next) {
      rigs = next;
      applyPose();
      buildSliders();
    },
  };
}
