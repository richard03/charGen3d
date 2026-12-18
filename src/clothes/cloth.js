import { cuttingMap, landmarks } from './shell.js';
import { Matrix4, Vector3, MathUtils } from 'three';

const { clamp, smoothstep } = MathUtils;
const v = () => new Vector3();

// XPBD v prostoru scény. První prstenec sleduje přímo kostru, další mají
// postupně větší volnost. Levý a pravý kraj UV mapy sdílejí jeden bod.
export class Cloth {
  constructor(mesh, { M, N }, shape, material) {
    this.mesh = mesh;
    this.M = M;
    this.scale = shape.metrics.size;
    this.compliance = { linen: 0.000035, wool: 0.00008, leather: 0.000009 }[material];
    const attr = mesh.geometry.attributes;
    this.points = Array.from({ length: M * N }, (_, i) => {
      const row = Math.floor(i / M);
      const index = i + row;
      const rest = v().fromBufferAttribute(attr.position, index).applyMatrix4(mesh.bindMatrix);
      const bones = [];
      for (let j = 0; j < 4; j++) {
        const w = attr.skinWeight.getComponent(index, j);
        if (w) bones.push([attr.skinIndex.getComponent(index, j), w]);
      }
      const angle = 2 * Math.PI * (i % M) / M;
      return { index, rest, bones, base: v(), outward: new Vector3(Math.sin(angle), 0, Math.cos(angle)), dir: v(), target: v(), prev: v(), p: v(), inverse: new Matrix4(),
        mass: smoothstep(row, 0, N * 0.3), down: row / (N - 1) };
    });
    // Opěrné roviny břicha nad kyčlemi. Při dřepu se k nim zvednou i nižší prstence.
    const { waist, hip } = landmarks(shape, true);
    const { share } = cuttingMap(shape);
    this.hipY = hip;
    this.support = new Float32Array(M);
    const skin = shape.skin.position;
    for (let i = 0; i < skin.count; i++) {
      if (share[4 * i] < 0.6 || skin.getY(i) < hip - 0.035 || skin.getY(i) > waist + 0.075) continue;
      for (let j = 0; j < M; j++) {
        const d = this.points[j].outward;
        this.support[j] = Math.max(this.support[j], d.x * skin.getX(i) + d.z * skin.getZ(i));
      }
    }
    for (let i = 0; i < this.points.length; i++) this.points[i].support = this.support[i % M];
    this.hipRadius = 0;
    for (const a of this.points) if (a.down < 0.28) this.hipRadius = Math.max(this.hipRadius, Math.abs(a.rest.x) / this.scale);
    this.links = [];
    for (let i = 0; i < this.points.length; i++) {
      const a = this.points[i];
      const link = (b, flex) => this.links.push({ a, b, flex, length: a.rest.distanceTo(b.rest), lambda: 0 });
      const next = i % M === M - 1 ? i + 1 - M : i + 1;
      link(this.points[next], 1);
      if (i >= M) {
        link(this.points[i - M], 1);
        link(this.points[next - M], 4);
      }
      if (i >= 2 * M) link(this.points[i - 2 * M], 12);
    }
    const size = this.scale * (1 + 0.30 * Math.max(0, shape.params.fat));
    this.capsules = [];
    for (const side of ['_l', '_r']) {
      const bone = name => shape.byName.get(name + side).bone;
      this.capsules.push(
        { start: bone('thigh'), end: bone('calf'), r1: 0.138 * size, r2: 0.088 * size },
        { start: bone('calf'), end: bone('foot'), r1: 0.087 * size, r2: 0.057 * size },
      );
    }
    for (const c of this.capsules) { c.a = v(); c.axis = v(); }
    this.pelvis = mesh.skeleton.bones.findIndex(b => b.name === 'pelvis');
    this.invBind = mesh.bindMatrix.clone().invert();
  }

  step(dt) {
    const { mesh, points, capsules, scale, M } = this;
    const h = clamp(dt || 1 / 60, 1 / 120, 1 / 30);
    const delta = v(), temp = v();
    for (const c of capsules) {
      c.a.setFromMatrixPosition(c.start.matrixWorld);
      c.axis.setFromMatrixPosition(c.end.matrixWorld).sub(c.a);
      c.bend = smoothstep(Math.hypot(c.axis.x, c.axis.z), 0.06 * scale, 0.3 * scale);
      c.lengthSq = Math.max(1e-8, c.axis.lengthSq());
    }
    // Stejná lineární kombinace matic jako v shaderu, bez akumulace deformace.
    const bend = Math.max(capsules[0].bend, capsules[2].bend);
    const matrices = mesh.skeleton.boneMatrices;
    const matrix = new Matrix4();
    const pelvis = new Matrix4().fromArray(matrices, this.pelvis * 16);
    const origin = v().setFromMatrixPosition(pelvis);
    const up = new Vector3(0, 1, 0).transformDirection(pelvis);
    for (const a of points) {
      a.base.copy(a.rest).applyMatrix4(pelvis);
      a.dir.copy(a.outward).transformDirection(pelvis);
      const e = matrix.elements;
      e.fill(0);
      for (const [id, w] of a.bones) for (let j = 0; j < 16; j++) e[j] += w * matrices[16 * id + j];
      a.target.copy(a.rest).applyMatrix4(matrix);
      a.fixed = !a.mass || Math.abs(matrix.determinant()) < 0.02;
      if (!a.fixed) a.inverse.copy(matrix).invert();
      if (!this.ready || a.fixed || a.p.distanceToSquared(a.target) > 0.25 * scale * scale) {
        a.prev.copy(a.target);
        a.p.copy(a.target);
      } else {
        delta.subVectors(a.p, a.prev).multiplyScalar(Math.exp(-8 * h) * h / this.lastStep);
        a.prev.copy(a.p);
        a.p.add(delta);
        a.p.y -= 9.81 * h * h;
        a.p.lerp(a.target, 1 - Math.exp(-h * (35 - 26 * a.mass)));
      }
    }
    this.ready = true;
    this.lastStep = h;
    const alpha = this.compliance / (h * h);
    for (const link of this.links) link.lambda = 0;
    for (let pass = 0; pass < 4; pass++) {
      for (const link of this.links) {
        const { a, b, flex, length } = link;
        const wa = a.fixed ? 0 : a.mass, wb = b.fixed ? 0 : b.mass;
        if (!wa && !wb) continue;
        const d = delta.subVectors(a.p, b.p).length();
        if (d < 1e-7) continue;
        const dl = (length - d - alpha * flex * link.lambda) / (wa + wb + alpha * flex);
        link.lambda += dl;
        a.p.addScaledVector(delta, dl * wa / d);
        b.p.addScaledVector(delta, -dl * wb / d);
      }
      for (const a of points) {
        if (a.fixed) continue;
        // Stabilizace při skokové změně pózy. Korekce kontaktu má poslední slovo.
        delta.subVectors(a.p, a.target).clampLength(0, 0.115 * scale * a.mass);
        a.p.copy(a.target).add(delta);
        for (const c of capsules) {
          const t = clamp(delta.subVectors(a.p, c.a).dot(c.axis) / c.lengthSq, 0, 1);
          const d = delta.addScaledVector(c.axis, -t).length();
          const radius = c.r1 + t * (c.r2 - c.r1) + scale * (0.035 * c.bend - 0.021 * (1 - bend)) * (1 - t);
          if (d < radius && d > 1e-7) a.p.addScaledVector(delta, (radius - d) / d);
        }
        // Kolem pasu nesmí kontakt s přednoženou nohou vtlačit sukni do břicha.
        const inward = Math.min(delta.subVectors(a.p, a.target).dot(a.dir),
          delta.subVectors(a.p, a.base).dot(a.dir) * (1 - smoothstep(a.down, 0.22, 0.4)));
        if (inward < 0) a.p.addScaledVector(a.dir, -inward * (1 - smoothstep(a.down, 0.1, 0.48)));
        const local = delta.subVectors(a.p, origin);
        const overlap = a.support + scale * (0.003 + bend * 0.029) - local.dot(a.dir);
        if (overlap > 0) a.p.addScaledVector(a.dir, overlap * bend * smoothstep(local.dot(up) - this.hipY, -0.155 * scale, -0.055 * scale));
        a.p.y = Math.max(0.006 * scale, a.p.y);
      }
    }
    // Převod zpět před skinning zachová kostru i při exportu do GLB.
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      if (a.fixed) temp.copy(a.rest);
      else temp.copy(a.p).applyMatrix4(a.inverse);
      temp.applyMatrix4(this.invBind);
      pos.setXYZ(a.index, temp.x, temp.y, temp.z);
      if (i % M === 0) pos.setXYZ(a.index + M, temp.x, temp.y, temp.z);
    }
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    const normals = mesh.geometry.attributes.normal;
    for (let i = 0; i < points.length; i += M) {
      const j = points[i].index;
      temp.fromBufferAttribute(normals, j).add(delta.fromBufferAttribute(normals, j + M)).normalize();
      normals.setXYZ(j, temp.x, temp.y, temp.z);
      normals.setXYZ(j + M, temp.x, temp.y, temp.z);
    }
  }
}
