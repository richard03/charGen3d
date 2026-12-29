import { cuttingMap, landmarks } from './shell.js';
import { thin } from './drape.js';
import { Matrix4, Vector3, MathUtils } from 'three';

const { clamp, lerp, smoothstep } = MathUtils;
const v = () => new Vector3();

// Relativní hmotnost na jednotku plochy a poddajnosti ve směrech sítě.
// Hodnoty slouží jako výtvarné předvolby, nikoli naměřené konstanty látek.
const fabrics = {
  linen:   { density:0.6, stretch:0.000035, shear:6, bend:18, damping:6, friction:0.18 },
  wool:    { density:1,   stretch:0.00008,  shear:4, bend:12, damping:8, friction:0.28 },
  steel:   { density:2.4, stretch:0.000009, shear:8, bend:30, damping:9, friction:0.22 },
  leather: { density:1.4, stretch:0.000009, shear:3, bend:7, damping:11, friction:0.36 },
};

// XPBD v prostoru scény. První prstenec sleduje přímo kostru, další mají
// postupně větší volnost. Levý a pravý kraj UV mapy sdílejí jeden bod.
export class Cloth {
  constructor(mesh, { M: segments, N, open, full }, shape, material) {
    this.mesh = mesh;
    // Šosy mají jeden uzel na dva sloupce. Sukně potřebuje u stehen všechny.
    // Mezi nimi se přenáší posun, drobné záhyby zůstanou v klidovém tvaru.
    const M = segments + (open ? 1 : 0);
    this.full = full;
    this.open = open;
    this.segments = segments;
    this.M = M;
    this.N = N;
    this.scale = shape.metrics.size;
    this.fabric = fabrics[material];
    const attr = mesh.geometry.attributes;
    const { centerZ, waist, hip, crotch } = landmarks(shape, true);
    this.points = Array.from({ length: M * N }, (_, i) => {
      const row = Math.floor(i / M);
      const index = row * (segments+1) + i%M;
      const rest = v().fromBufferAttribute(attr.position, index).applyMatrix4(mesh.bindMatrix);
      const bones = [];
      for (let j = 0; j < 4; j++) {
        const w = attr.skinWeight.getComponent(index, j);
        if (w) bones.push([attr.skinIndex.getComponent(index, j), w]);
      }
      const angle = Math.atan2(rest.x,rest.z - centerZ);
      const outward = new Vector3(Math.sin(angle), 0, Math.cos(angle));
      const fitted = full ? smoothstep(rest.y, crotch - 0.10 * this.scale, crotch + 0.02 * this.scale) : 0;
      const front = full && rest.y < crotch && outward.z > 0.4 ? v() : null;
      // Při ohnutí potřebuje látka nejvíc místa vpředu přes stehno a koleno.
      // Rezerva nabíhá pod kyčlemi, aby se v pase nezměnil střih.
      const clearance = full ? smoothstep(hip - rest.y, 0, hip - crotch) * (outward.z > 0.4 ? 0.016 : 0.008) : 0;
      return { panel:this, index, rest, bones, clearance, fitted, base: v(), outward, dir: v(), front, target: v(), prev: v(), p: v(), inverse: new Matrix4(),
        mass: smoothstep(row, 0, N * 0.3), down: row / (N - 1) };
    });
    // Opěrné roviny břicha nad kyčlemi. Při dřepu se k nim zvednou i nižší prstence.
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
    this.hidden = 0; // jaký podíl délky shora zakrývají jiné šosy (nic neodtlačuje)
    this.hipRadius = 0;
    for (const a of this.points) if (a.down < 0.28) this.hipRadius = Math.max(this.hipRadius, Math.abs(a.rest.x) / this.scale);
    // Předloktí potřebují prostor i pro látku odtlačenou zvednutým stehnem.
    if (full) this.hipRadius += 0.018;
    // Každý uzel nese čtvrtinu sousedních polí. Váhy normalizujeme
    // střední plochou kvůli měřítku a odlišným rozlišením panelů.
    const stride = full ? 1 : 2;
    const dx = v(), dy = v();
    let area = 0, count = 0;
    for (let row=0; row<N-1; row++) for (let j=0; j<segments; j+=stride) {
      const i = row*M+j, k = row*M+(j+stride)%M;
      const a = this.points[i].rest;
      const cell = dx.subVectors(this.points[k].rest,a).cross(dy.subVectors(this.points[i+M].rest,a)).length();
      for (const id of [i,k,i+M,k+M]) {
        const node = this.points[id];
        node.area = (node.area ?? 0) + cell * 0.25;
      }
      area += cell;
      count++;
    }
    const average = area / Math.max(1,count);
    for (const node of this.points) {
      const factor = average / Math.max(node.area ?? average,1e-8);
      node.inverseMass = node.mass * clamp(factor,0.9,1.1) / this.fabric.density;
    }
    this.links = [];
    this.samples = [];
    for (let i = 0; i < this.points.length; i++) {
      const a = this.points[i];
      const link = (b, flex) => this.links.push({ a, b, flex, length: a.rest.distanceTo(b.rest), lambda: 0 });
      if (!full && (i % M) % 2) {
        this.samples.push({a, left:this.points[i-1], right:this.points[i%M===M-1 ? i+1-M : i+1]});
        continue;
      }
      const next = i % M >= M - stride ? i + stride - M : i + stride;
      const joined = !open || i % M !== M - 1;
      if (joined) link(this.points[next], 1);
      if (i >= M) {
        link(this.points[i - M], 1);
        if (joined) link(this.points[next - M], this.fabric.shear);
      }
      if (i >= 2 * M) link(this.points[i - 2 * M], this.fabric.bend);
    }
    const size = this.scale * (1 + 0.30 * Math.max(0, shape.params.fat));
    this.capsules = [];
    for (const side of ['_l', '_r']) {
      const bone = name => shape.byName.get(name + side).bone;
      this.capsules.push(
        { thigh: true, start: bone('thigh'), end: bone('calf'), r1: 0.138 * size, r2: 0.088 * size },
        { start: bone('calf'), end: bone('foot'), r1: 0.087 * size, r2: 0.057 * size },
      );
    }
    for (const c of this.capsules) { c.a = v(); c.axis = v(); }
    this.pelvis = mesh.skeleton.bones.findIndex(b => b.name === 'pelvis');
    this.invBind = mesh.bindMatrix.clone().invert();

  }

  // Opasek šosy stáhne: v jeho výšce drží látka u těla stejně jako řemen a pod ním se volnost vrací postupně.
  cinch(belt) {
    const { skinIndex, skinWeight } = this.mesh.geometry.attributes;
    this.sewn ??= { skinIndex: skinIndex.array.slice(), skinWeight: skinWeight.array.slice(), bones: this.points.map((a) => a.bones), mass: this.points.map((a) => a.mass) };
    skinIndex.array.set(this.sewn.skinIndex); skinWeight.array.set(this.sewn.skinWeight);
    const strap = belt?.geometry.attributes, level = belt?.geometry.userData.center, q = v();
    this.points.forEach((a, i) => {
      a.bones = this.sewn.bones[i]; a.mass = this.sewn.mass[i]; a.held = 0;
      if (!strap) return;
      a.held = 1 - smoothstep(level - 0.018 * this.scale - a.rest.y, 0, 0.09 * this.scale);
      if (!a.held) return;
      // Místo na řemeni ve stejném směru od středu těla.
      let best = 0, most = Infinity;
      for (let j = 0; j < strap.position.count; j++) {
        q.fromBufferAttribute(strap.position, j).applyMatrix4(belt.bindMatrix);
        if (Math.abs(q.y - level) > 0.019 * this.scale) continue;
        const d = (q.x - a.rest.x) ** 2 + (q.z - a.rest.z) ** 2;
        if (d < most) { most = d; best = j; }
      }
      const sum = new Map(), add = (id, w) => w && sum.set(id, (sum.get(id) ?? 0) + w);
      for (const [id, w] of a.bones) add(id, w * (1 - a.held));
      for (let c = 0; c < 4; c++) add(strap.skinIndex.getComponent(best, c), strap.skinWeight.getComponent(best, c) * a.held);
      const top = [...sum].sort((l, r) => r[1] - l[1]).slice(0, 4), total = top.reduce((s, [, w]) => s + w, 0);
      a.bones = top.map(([id, w]) => [id, w / total]);
      if (a.held > 0.98) a.mass = 0;
      for (const id of i % this.M === 0 && !this.open ? [a.index, a.index + this.segments] : [a.index]) for (let c = 0; c < 4; c++) {
        skinIndex.setComponent(id, c, a.bones[c]?.[0] ?? 0); skinWeight.setComponent(id, c, a.bones[c]?.[1] ?? 0);
      }
    });
    skinIndex.needsUpdate = skinWeight.needsUpdate = true;
    this.ready = false;
  }

  step(dt, layers = []) {
    const steps = Math.min(4, Math.max(1, Math.ceil(dt * 60)));
    for (let i=0; i<steps; i++) this.integrate(dt / steps);
    this.separate(layers.filter((layer) => !layer.flowing)); // splývavá látka se vejde pod šosy sama (drape.js)
    this.deform();
  }

  thin(cut, target) { return thin(this.segments, this.N, cut, target); }

  integrate(dt) {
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
    const flex = Math.min(1, bend * 2);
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
      a.front?.copy(a.outward).transformDirection(matrix);
      a.fixed = !a.mass || Math.abs(matrix.determinant()) < 0.02;
      if (!a.fixed) a.inverse.copy(matrix).invert();
      if (!this.ready || a.fixed || a.p.distanceToSquared(a.target) > 0.25 * scale * scale) {
        a.prev.copy(a.target);
        a.p.copy(a.target);
      } else {
        delta.subVectors(a.p, a.prev).multiplyScalar(Math.exp(-this.fabric.damping * h) * h / this.lastStep);
        a.prev.copy(a.p);
        a.p.add(delta);
        a.p.y -= 9.81 * h * h;
        a.p.lerp(a.target, 1 - Math.exp(-h * (35 - 26 * a.mass)));
      }
    }
    this.ready = true;
    this.lastStep = h;
    const alpha = this.fabric.stretch / (h * h);
    for (const link of this.links) link.lambda = 0;
    for (let pass = 0; pass < 4; pass++) {
      for (const link of this.links) {
        const { a, b, flex, length } = link;
        const wa = a.fixed ? 0 : a.inverseMass, wb = b.fixed ? 0 : b.inverseMass;
        if (!wa && !wb) continue;
        const d = delta.subVectors(a.p, b.p).length();
        if (d < 1e-7) continue;
        const dl = (length - d - alpha * flex * link.lambda) / (wa + wb + alpha * flex);
        link.lambda += dl;
        a.p.addScaledVector(delta, dl * wa / d);
        b.p.addScaledVector(delta, -dl * wb / d);
      }
      // Mezi uzly přenášíme posun ve světových souřadnicích. I mezilehlé
      // vzorky ošetříme proti kolizím, zejména na hranici vah obou stehen.
      for (const {a, left, right} of this.samples) {
        if (a.fixed) continue;
        a.p.copy(a.target).addScaledVector(delta.subVectors(left.p,left.target),0.5)
          .addScaledVector(delta.subVectors(right.p,right.target),0.5);
      }
      for (const a of points) {
        if (a.fixed) continue;
        // Stabilizace při skokové změně pózy. Korekce kontaktu má poslední slovo.
        delta.subVectors(a.p, a.target).clampLength(0, 0.115 * scale * a.mass);
        a.p.copy(a.target).add(delta);
        const padding = a.clearance * flex;
        for (const c of capsules) {
          const t = clamp(delta.subVectors(a.p, c.a).dot(c.axis) / c.lengthSq, 0, 1);
          const d = delta.addScaledVector(c.axis, -t).length();
          const radius = scale * padding + c.r1 + t * (c.r2 - c.r1) + scale * ((0.035 + (this.full ? 0 : 0.006)) * c.bend - 0.021 * (1 - bend)) * (1 - t);
          if (d >= radius) continue;
          // Při rychlém pokrčení může přední díl přeskočit osu stehna.
          // V takovém případě ho vraťme ven ve směru, který určuje kostra.
          if (a.front && c.thigh && c.bend > 0 && t > 0.25 && delta.dot(a.front) < 0) {
            a.p.addScaledVector(a.front, radius - delta.dot(a.front));
          } else if (d > 1e-7) a.p.addScaledVector(delta, (radius - d) / d);
        }
        // Kolem pasu nesmí kontakt s přednoženou nohou vtlačit sukni do břicha.
        const inward = Math.min(delta.subVectors(a.p, a.target).dot(a.dir),
          delta.subVectors(a.p, a.base).dot(a.dir) * (1 - smoothstep(a.down, 0.22, 0.4)));
        if (inward < 0) a.p.addScaledVector(a.dir, -inward * (1 - smoothstep(a.down, 0.1, 0.48)));
        const local = delta.subVectors(a.p, origin);
        const overlap = a.support + scale * (0.003 + bend * (this.full && a.outward.z > 0.65 ? 0.032 : 0.029)) - local.dot(a.dir);
        if (overlap > 0) a.p.addScaledVector(a.dir, overlap * bend * smoothstep(local.dot(up) - this.hipY, -0.155 * scale, -0.055 * scale));
        // V klidu je přesnější střih podle povrchu těla než hrubé kapsle stehen.
        // Při zvednutí nohy postupně převezme tvarování kontakt s nohou.
        if (a.fitted) a.p.lerp(a.target, a.fitted * (1 - flex));
        if (a.held) {
          const out = delta.subVectors(a.p, a.target).dot(a.dir), most = scale * lerp(0.05, 0.001, a.held);
          if (out > most) a.p.addScaledVector(a.dir, most - out);
        }
        a.p.y = Math.max(0.006 * scale, a.p.y);
      }
    }
  }

  // Lokální kontakt záhybů a sousedních panelů. Starší vrstvy jsou
  // jednostranné překážky. Vlastní přímí sousedé se odpuzovat nesmějí.
  separate(layers) {
    const gap = 0.006 * this.scale, cell = 2*gap;
    const cells = new Map(), diff = v();
    const key = (x,y,z) => (x*2048+y)*2048+z;
    const add = a => {
      const p = a.p;
      const id = key(Math.floor(p.x/cell),Math.floor(p.y/cell),Math.floor(p.z/cell));
      const list = cells.get(id);
      if (list) list.push(a);
      else cells.set(id,[a]);
    };
    for (const layer of layers) for (const a of layer.points) if (!(a.down < layer.hidden)) add(a);
    for (const a of this.points) {
      const p = a.p;
      if (!a.fixed) {
        const x = Math.floor(p.x/cell), y = Math.floor(p.y/cell), z = Math.floor(p.z/cell);
        for (let i=x-1;i<=x+1;i++) for (let j=y-1;j<=y+1;j++) for (let k=z-1;k<=z+1;k++) {
          const list = cells.get(key(i,j,k));
          if (!list) continue;
          for (const b of list) {
            if (a.rest.distanceToSquared(b.rest)<gap*gap && a.panel===b.panel) continue;
            const d = diff.subVectors(p,b.p).length();
            if (d>=gap) continue;
            const axis = a.panel===b.panel && d>1e-6 ? diff.divideScalar(d) : a.dir;
            const push = gap-d;
            p.addScaledVector(axis,push);
            a.prev.addScaledVector(axis,push).lerp(p,this.fabric.friction);
          }
        }
      }
      add(a);
    }
  }

  deform() {
    const { mesh, points, M, open, segments } = this;
    const temp = v(), delta = v();
    // Převod zpět před skinning zachová kostru i při exportu do GLB.
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      if (a.fixed) temp.copy(a.rest);
      else temp.copy(a.p).applyMatrix4(a.inverse);
      temp.applyMatrix4(this.invBind);
      this.skirtFit?.(temp);
      pos.setXYZ(a.index, temp.x, temp.y, temp.z);
      if (!open && i % M === 0) pos.setXYZ(a.index + segments, temp.x, temp.y, temp.z);
    }
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    if (open) return;
    const normals = mesh.geometry.attributes.normal;
    for (let i = 0; i < points.length; i += M) {
      const j = points[i].index;
      temp.fromBufferAttribute(normals, j).add(delta.fromBufferAttribute(normals, j + segments)).normalize();
      normals.setXYZ(j, temp.x, temp.y, temp.z);
      normals.setXYZ(j + segments, temp.x, temp.y, temp.z);
    }
  }
}
