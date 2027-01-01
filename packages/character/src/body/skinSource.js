import { BENT, bent } from '@chargen/common';

// Zkušební pózy: ruce před tělem v předklonu a běh s rozpažením. V kloubech se kůže i to, co na ní leží, musí ohnout stejně.
const POSES = [
  { 'upperarm_l.flex': 100, 'upperarm_r.flex': 100, 'lowerarm_l.flex': 60, 'lowerarm_r.flex': 60, 'spine_01.flex': 15 },
  { 'thigh_l.flex': 60, 'thigh_r.flex': -14, 'calf_l.flex': 25, 'calf_r.flex': 70, 'upperarm_l.abduct': 80, 'upperarm_r.abduct': 80 },
];

/** Podklady pro zjednodušení sítě jedné postavy. */
export class SkinSource {
  /** @param {import('./body.js').Body} body */
  constructor(body) {
    this.body = body;
  }

  /**
   * Matice kostí ve zkušebních pózách. Závisí jen na tvaru postavy.
   * @returns {Float32Array[]}
   */
  bends() {
    const { shape, shapeUsed } = this.body;
    if (!this.bending || this.bending.shape !== shapeUsed) {
      this.bending = { shape: shapeUsed, matrices: POSES.map((pose) => shape.rig.matricesIn(new Map(Object.entries(pose)))) };
    }
    return this.bending.matrices;
  }

  /**
   * Podklad kůže a očí pro zjednodušení: tvar, normály a u kůže i poloha v ohnutých pózách.
   * @param {any} mesh
   * @param {number} budget
   * @returns {{ position: Float32Array, attributes: Float32Array, weights: number[] }}
   */
  of(mesh, budget) {
    const { shape } = this.body;
    const { position, normal } = shape.detailSource(mesh, budget);
    const weights = [0.3, 0.3, 0.3];
    if (mesh !== shape.skin.mesh) return { position, attributes: normal, weights };
    const poses = this.bends().map((m) => bent(mesh.geometry.attributes, shape.skin.position.array, m));
    weights.push(...Array(poses.length * 3).fill(BENT));
    const attributes = new Float32Array(position.length / 3 * weights.length);
    [normal, ...poses].forEach((list, p) => {
      for (let v = 0; v < position.length / 3; v++) for (let k = 0; k < 3; k++) attributes[v * weights.length + 3 * p + k] = list[3 * v + k];
    });
    return { position, attributes, weights };
  }
}
