import * as THREE from 'three';

// Houpání měkkých tkání. Skinning je tuhý: prsa, břicho a hýždě se s kostmi pohybují jako dřevo. Každá oblast
// tu má jednu tlumenou pružinu. Když kost, na které oblast visí, zrychlí (krok, doskok, úder), hmota se
// opozdí a dohoupe. Posun se k povrchu přičte po skinningu, vahou podle masky oblasti (stejná technika jako
// „jiggle“ oblasti v Unity Flesh Dynamics, jen bez simulace jednotlivých vrcholů).
const REGIONS = [
  // name, kost, frekvence (Hz), útlum (poměr ke kritickému), největší posun (m)
  { name: 'chest', bone: 'spine_03', hz: 3.2, zeta: 0.22, max: 0.018 },
  { name: 'belly', bone: 'spine_01', hz: 2.8, zeta: 0.3, max: 0.014 },
  { name: 'glutes', bone: 'pelvis', hz: 3.8, zeta: 0.3, max: 0.01 },
];
const STEP = 1 / 240;

const smooth = THREE.MathUtils.smoothstep;

export class Flesh {
  constructor(body) {
    this.body = body;
    this.skin = body.skins[0];
    const { bones } = this.skin.skeleton;
    this.regions = REGIONS.map((r) => ({
      ...r,
      bone: bones.find((b) => b.name === r.bone),
      offset: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      last: null,
      lastVel: new THREE.Vector3(),
      uniform: { value: new THREE.Vector3() },
    }));
    for (const skin of body.skins) this.masks(skin);
    this.setShape({});
  }

  // Maska oblastí podle klidového tvaru: vrchol, kolem kterého se tkáň houpe, a jeho okolí.
  masks(mesh) {
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    const { bones } = mesh.skeleton;
    const weightOf = (i, names) => {
      let w = 0;
      for (let k = 0; k < 4; k++) if (names.includes(bones[skinIndex.getComponent(i, k)].name)) w += skinWeight.getComponent(i, k);
      return w;
    };
    const n = position.count;
    const p = new THREE.Vector3();
    // Nejvýraznější body: nejvíc vpředu na hrudníku a břiše, nejvíc vzadu na hýždích, zvlášť pro každou stranu.
    const apex = { chest: [null, null], belly: [null, null], glutes: [null, null] };
    const pick = (key, side, score, point) => {
      const best = apex[key][side];
      if (!best || score > best.score) apex[key][side] = { score, point: point.clone() };
    };
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(position, i);
      const side = p.x > 0 ? 0 : 1;
      if (weightOf(i, ['spine_03']) > 0.6 && Math.abs(p.x) > 0.04) pick('chest', side, p.z, p);
      if (weightOf(i, ['spine_01', 'spine_02']) > 0.6 && Math.abs(p.x) < 0.03) pick('belly', 0, p.z, p);
      if (weightOf(i, ['pelvis', 'thigh_l', 'thigh_r']) > 0.8 && Math.abs(p.x) > 0.04 && Math.abs(p.x) < 0.14) pick('glutes', side, -p.z, p);
    }
    apex.belly[1] = apex.belly[0];
    const reach = { chest: 0.1, belly: 0.14, glutes: 0.12 }; // dosah oblasti v metrech
    const mask = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(position, i);
      REGIONS.forEach(({ name }, r) => {
        const [a, b] = apex[name];
        if (!a) return;
        const d = Math.min(p.distanceTo(a.point), b ? p.distanceTo(b.point) : Infinity);
        // Jen přední, nebo zadní strana; páteř a boky se nehýbou.
        const facing = name === 'glutes' ? smooth(-p.z, -0.02, 0.04) : smooth(p.z, -0.01, 0.05);
        mask[i * 3 + r] = (1 - smooth(d, 0, reach[name])) * facing;
      });
    }
    mesh.geometry.setAttribute('flesh', new THREE.BufferAttribute(mask, 3));
  }

  // Vloží posun do vertex shaderu kůže.
  patch(shader) {
    this.regions.forEach((r) => { shader.uniforms[`flesh_${r.name}`] = r.uniform; });
    shader.vertexShader = `attribute vec3 flesh;\nuniform vec3 ${this.regions.map((r) => `flesh_${r.name}`).join(', ')};\n${shader.vertexShader}`
      .replace('#include <displacementmap_vertex>', `#include <displacementmap_vertex>
        transformed += ${this.regions.map((r, i) => `flesh.${'xyz'[i]} * flesh_${r.name}`).join(' + ')};`);
  }

  setShape(params) {
    const fat = Math.max(0, params.fat ?? 0);
    const muscle = params.muscle ?? 0;
    this.frequency = 1 + 0.13 * muscle - 0.09 * fat;
    this.damping = 1 + 0.16 * muscle + 0.12 * fat;
    const female = this.body.sex === 'female';
    this.amount = {
      chest: (female ? 0.8 : 0.15) + fat * 0.5 + Math.max(0, params.chest ?? 0) * 0.3,
      belly: 0.15 + fat * 0.7 + Math.max(0, params.belly ?? 0) * 0.6,
      glutes: (female ? 0.6 : 0.35) + fat * 0.5 + 0.12 * (params.hips ?? 0),
    };
  }

  update(dt) {
    if (!dt || dt > 0.1) { for (const r of this.regions) r.last = null; return; }
    const world = new THREE.Vector3();
    const toMesh = new THREE.Matrix3().setFromMatrix4(this.skin.matrixWorld).invert();
    for (const r of this.regions) {
      r.bone.getWorldPosition(world);
      if (!r.last) { r.last = world.clone(); r.lastVel.set(0, 0, 0); r.offset.set(0, 0, 0); r.velocity.set(0, 0, 0); continue; }
      // Rychlost se vyhlazuje, jinak by nerovnoměrné snímky vypadaly jako nárazy.
      const vel = world.clone().sub(r.last).divideScalar(dt).lerp(r.lastVel, Math.exp(-dt / 0.035));
      const acc = vel.clone().sub(r.lastVel).divideScalar(dt).clampLength(0, 40); // skok v animaci není náraz
      r.last.copy(world);
      r.lastVel.copy(vel);
      // Kmitání hmoty na pružině v soustavě kosti: zrychlení kosti působí jako setrvačná síla opačným směrem.
      const w = 2 * Math.PI * r.hz * this.frequency;
      for (let t = 0; t < dt; t += STEP) {
        const h = Math.min(STEP, dt - t);
        const a = r.offset.clone().multiplyScalar(-w * w).addScaledVector(r.velocity, -2 * r.zeta * this.damping * w).sub(acc);
        r.velocity.addScaledVector(a, h);
        r.offset.addScaledVector(r.velocity, h);
      }
      if (r.offset.length() > r.max) {
        r.offset.setLength(r.max);
        r.velocity.multiplyScalar(0.5);
      }
      r.uniform.value.copy(r.offset).multiplyScalar(this.amount[r.name]).applyMatrix3(toMesh);
    }
  }
}
