import * as THREE from 'three';
import { landmarks } from './shell.js';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const TAU = Math.PI * 2;
const SECTOR = 0.75 * TAU;
const COLUMNS = 96;
const PLANES = 24;
const directions = Array.from({ length: PLANES }, (_, i) => {
  const angle = TAU * i / PLANES;
  return { x: Math.sin(angle), z: Math.cos(angle) };
});

function bind(geometry, bone) {
  const n = geometry.attributes.position.count;
  const ids = new Uint16Array(n * 4);
  const weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    ids[4*i] = bone;
    weights[4*i] = 1;
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(ids, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  return geometry;
}

// Vypouklá spona s vystouplým okrajem a tmavým žlábkem.
function brooch(scale, bone) {
  const profile = [[0, 0.009], [0.015, 0.006], [0.017, 0.003], [0.020, 0.007], [0.023, 0.004], [0.022, -0.005]];
  const geometry = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 32);
  geometry.rotateX(Math.PI / 2).scale(scale, scale, scale);
  const colors = [];
  for (let i = 0; i < geometry.attributes.position.count; i++) {
    const shade = [1, 0.82, 0.28, 1, 0.84, 0.46][i % profile.length];
    colors.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return bind(geometry, bone);
}

export class Cape {
  constructor(shape, { top, bottom }, under, material, armor, belt) {
    this.belt = belt;
    this.scale = shape.metrics.size;
    top += 0.042 * this.scale;
    this.length = top - bottom;
    this.rows = Math.ceil(this.length / (0.03 * this.scale));
    this.hipRadius = 0;
    this.skin = shape.skin.mesh;
    this.bone = this.skin.skeleton.bones.findIndex(b => b.name === 'spine_03');
    this.neck = new THREE.Vector3(0, top, landmarks(shape, true).neckZ);
    this.frame = new THREE.Matrix4();
    this.inverse = new THREE.Matrix4();
    this.local = new THREE.Matrix4();
    this.profiles = Array.from({ length: this.rows + 1 }, () => new Float32Array(PLANES));
    this.ease = { linen: 0.032, wool: 0.039, leather: 0.024 }[material];
    this.samples = [];
    const { position } = shape.skin;

    const stride = Math.max(1, Math.floor(position.count / 11000));
    for (let i = 0; i < position.count; i += stride) {
      if (position.getY(i) > top + 0.13 * this.scale) continue;
      const plate = armor && position.getY(i) > shape.byName.get('pelvis').next.y ? 0.045 : 0;
      this.samples.push({ i, padding: this.scale * (0.024 + Math.max(plate, Math.min(under[i], armor ? 0.08 : 0.055))) });
    }
    const n = (this.rows + 1) * (COLUMNS + 1);
    const geometry = new THREE.BufferGeometry();
    for (const [name, size] of Object.entries({ position:3, uv:2, joint:4, jointAxis:3, flesh:3 })) {
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * size), size));
    }
    const indices = [];
    for (let row = 0; row < this.rows; row++) for (let col = 0; col < COLUMNS; col++) {
      const i = row * (COLUMNS + 1) + col, j = i + COLUMNS + 1;
      indices.push(i, j, i+1, i+1, j, j+1);
    }
    geometry.setIndex(indices);
    this.geometry = bind(geometry, this.bone);
    this.clasp = brooch(this.scale, this.bone);
    this.pin = this.clasp.attributes.position.clone();
    this.previous = null;
    shape.rig.root.updateMatrixWorld(true);
    this.skin.skeleton.update();
    this.step(0);
    geometry.setAttribute('restPosition', geometry.attributes.position.clone());
  }

  // Vodorovné řezy v soustavě krku. Každá tečna podpírá látku jen na své straně těla.
  measure(layers) {
    const p = new THREE.Vector3();
    const step = this.length / this.rows;
    const profiles = this.profiles;
    for (const profile of profiles) profile.fill(0.074 * this.scale);
    const include = (point, padding) => {
      const row = Math.round(-point.y / step);
      if (row < -1 || row > this.rows + 1) return;
      const section = profiles[clamp(row, 0, this.rows)];
      for (let j = 0; j < PLANES; j++) {
        const d = directions[j];
        section[j] = Math.max(section[j], point.x*d.x + point.z*d.z + padding);
      }
    };
    for (const { i, padding } of this.samples) {
      this.skin.getVertexPosition(i, p).applyMatrix4(this.local);
      include(p, padding);
    }
    // Přezka i měšec se pohybují s pánví a přesahují obrys oděvů v pase.
    if (this.belt) {
      const belt = this.belt;
      const toFrame = new THREE.Matrix4().multiplyMatrices(this.inverse, belt.matrixWorld);
      for (let i = 0; i < belt.geometry.attributes.position.count; i++) {
        include(belt.getVertexPosition(i, p).applyMatrix4(toFrame), 0.013 * this.scale);
      }
    }
    for (const layer of layers) for (const node of layer.points) {
      include(p.copy(node.p).applyMatrix4(this.inverse), 0.013 * this.scale);
    }
    // Přes rameno a loket se látka napne, pod nimi pokračuje téměř svisle.
    for (let row = this.rows - 1; row >= 0; row--) {
      const slope = row < 5 ? 1.65 : 0.68;
      for (let j = 0; j < PLANES; j++) {
        profiles[row][j] = Math.max(profiles[row][j], profiles[row+1][j] - step * slope);
      }
    }
    for (let row = 1; row <= this.rows; row++) {
      for (let j = 0; j < PLANES; j++) {
        profiles[row][j] = Math.max(profiles[row][j], profiles[row-1][j] - step * 0.05);
      }
    }
    for (let pass = 0; pass < 4; pass++) for (let row = 1; row < this.rows; row++) {
      for (let j = 0; j < PLANES; j++) {
        const adjacent = (profiles[row-1][j] + profiles[row+1][j]) / 2;
        profiles[row][j] = Math.max(profiles[row][j], adjacent);
      }
    }
  }

  step(dt, layers = []) {
    const { geometry, scale, skin, frame, inverse, local } = this;
    const bone = new THREE.Matrix4().fromArray(skin.skeleton.boneMatrices, this.bone * 16).multiply(skin.bindMatrix);
    const origin = this.neck.clone().applyMatrix4(bone);
    const forward = new THREE.Vector3(0, 0, 1).transformDirection(bone);
    frame.makeRotationY(Math.atan2(forward.x, forward.z)).setPosition(origin);
    inverse.copy(frame).invert();
    local.multiplyMatrices(inverse, skin.matrixWorld);
    this.measure(layers);
    const toMesh = bone.invert().multiply(frame);
    const { position, uv } = geometry.attributes;
    const p = new THREE.Vector3();
    const pin = new THREE.Vector3();
    const pinAxis = new THREE.Vector3(1, 0, 0);
    let tilt = 0;
    const old = new THREE.Vector3();
    const length = Math.min(this.length, Math.max(0.2, origin.y - 0.035 * scale));
    const collar = 0.115 * scale;
    const previous = this.previous;
    this.previous ??= new Float32Array(position.count * 3);
    for (let row = 0; row <= this.rows; row++) {
      const down = row / this.rows;
      const drop = down * length;
      // Cípy se stáhnou ke sponě. Řasení postupně mizí směrem k ramenům a dolů.
      const gather = (3 * length / this.rows) * (1 - down) ** 6;
      const opening = 0.025 + 0.59 * smoothstep(down, 0.12, 1);
      const follow = Math.exp(-dt * lerp(35, 7, down)) * smoothstep(drop / scale, 0.12, 0.55);
      for (let col = 0; col <= COLUMNS; col++) {
        const i = row * (COLUMNS + 1) + col;
        const u = col / COLUMNS;
        const angle = opening + u * (TAU - 2*opening);
        const depth = drop + gather * (1 - smoothstep(Math.min(u, 1-u), 0, 0.23));
        const level = depth / this.length * this.rows;
        const lower = Math.min(Math.floor(level), this.rows - 1);
        const a = this.profiles[lower], b = this.profiles[lower + 1];
        const x = Math.sin(angle), z = Math.cos(angle);
        let radius = Infinity;
        for (let j = 0; j < PLANES; j++) {
          const d = directions[j];
          const dot = x*d.x + z*d.z;
          if (dot > 0) radius = Math.min(radius, lerp(a[j], b[j], level - lower) / dot);
        }
        // Rozvinutý střih je 270° mezikruží. Přebytek délky oblouku se skládá do podélných záhybů.
        const arc = (collar + drop) * SECTOR;
        const excess = Math.max(0, arc - radius * (TAU - 2*opening));
        const phase = TAU * 14 * u + 0.65 * Math.sin(5 * angle + down);
        const pleat = (1 - Math.cos(phase)) * 0.5;
        const amplitude = Math.min(this.ease * scale, excess / 28);
        let r = radius + amplitude * pleat * (1 + 0.22 * Math.cos(7*angle));
        if (previous && follow) {
          old.fromArray(previous, 3*i).applyMatrix4(inverse);
          const drift = clamp(old.x*x + old.z*z - r, -0.045*scale, 0.07*scale);
          r = Math.max(radius, r + drift * follow);
        }
        p.set(x*r, -depth + 0.008*scale*down**3*pleat, z*r);
        if (col === 0) {
          if (row === 0) pin.set(0, p.y, p.z);
          if (row === 1) tilt = Math.atan2(pin.z - p.z, pin.y - p.y);
        }
        old.copy(p).applyMatrix4(frame).toArray(this.previous, 3*i);
        p.applyMatrix4(toMesh);
        position.setXYZ(i, p.x, p.y, p.z);
        const edge = Math.min(u * arc, (1-u) * arc, this.length * (1-down), drop);
        uv.setXY(i, u * arc, edge);
      }
    }
    const clasp = this.clasp.attributes.position;
    pin.z += 0.002 * scale;
    for (let i = 0; i < clasp.count; i++) {
      p.fromBufferAttribute(this.pin, i).applyAxisAngle(pinAxis, tilt).add(pin).applyMatrix4(toMesh);
      clasp.setXYZ(i, p.x, p.y, p.z);
    }
    clasp.needsUpdate = position.needsUpdate = uv.needsUpdate = true;
    geometry.computeVertexNormals();
    this.clasp.computeVertexNormals();
  }
}
