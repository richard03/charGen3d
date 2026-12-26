// Ruční pózování na kartě Kostra: posuvníky kloubů a tažení kloubů ve scéně.
import * as THREE from 'three';
import { JOINT_GROUPS, POSES } from '@chargen/character';

const { clamp, degToRad, radToDeg } = THREE.MathUtils;
const $ = (s) => document.querySelector(s);
const isFinger = (name) => /^(thumb|index|middle|ring|pinky)_/.test(name);
const otherSide = (name) => name.replace(/_[lr]$/, (s) => (s === '_l' ? '_r' : '_l'));
const q = new THREE.Quaternion();
const v = new THREE.Vector3();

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
