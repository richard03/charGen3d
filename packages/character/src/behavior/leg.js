import * as THREE from 'three';

const { clamp, degToRad, radToDeg } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
const q = new THREE.Quaternion();
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);

// Řešení soustavy A x = b Gaussovou eliminací (A je symetrická a pozitivně definitní).
function solveLinear(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c];
    b[i] /= A[i][i];
  }
  return b;
}

// Jedna noha: z polohy pánve a chodidla dopočítá úhly kyčle, kolena a kotníku v jejich rozsazích.
export class Leg {
  constructor(rig, side, pelvisRest) {
    const get = (n) => rig.joints.get(`${n}_${side}`);
    this.side = side;
    this.thigh = get('thigh');
    this.calf = get('calf');
    this.foot = get('foot');
    const ball = get('ball');

    // Klidová geometrie chodidla v souřadnicích postavy.
    const p = pelvisRest.pos.clone();
    const r = pelvisRest.quat.clone();
    for (const j of [this.thigh, this.calf, this.foot]) {
      p.add(j.bone.position.clone().applyQuaternion(r));
      r.multiply(j.rest);
    }
    this.ankleHeight = p.y;
    this.restQuat = r.clone();
    this.ballRel = ball.bone.position.clone().applyQuaternion(r).setY(-p.y);
    // Osa, kolem které se zvedá špička (kladná rotace = nahoru), a z ní směr chodidla.
    this.toeAxis = ball.dofs[0].axis.clone().applyQuaternion(r.clone().multiply(ball.rest)).setY(0).normalize();
    const forward = new THREE.Vector3().crossVectors(UP, this.toeAxis);
    this.restToe = Math.atan2(forward.x, forward.z);
    this.heelRel = forward.multiplyScalar(-0.055 * rig.build.size).setY(-p.y);

    // Druhá mocnina vzdálenosti kyčel–kotník podle ohnutí kolena: C + A cos φ + B sin φ.
    const shin = this.foot.bone.position;
    const k = this.calf.dofs[0].axis;
    const a = this.calf.bone.position.clone().applyQuaternion(this.calf.rest.clone().invert());
    const along = k.clone().multiplyScalar(k.dot(shin));
    const A = 2 * a.dot(shin.clone().sub(along));
    const B = 2 * a.dot(k.clone().cross(shin));
    this.C = a.lengthSq() + shin.lengthSq() + 2 * a.dot(along);
    this.amplitude = Math.hypot(A, B);
    this.straight = Math.atan2(B, A);
    this.reach = Math.sqrt(this.C + this.amplitude);

    this.x = [0, 0, 0, 0, 0]; // kyčel ×3, kotník ×2; řešení z minulého snímku je dobrý začátek
    this.over = 0; // kolik ° chybí kotníku do potřebného ohnutí
  }

  // Vzdálenost kyčel–kotník při koleni ohnutém o bend ° z natažení.
  span(bend) { return Math.sqrt(this.C + this.amplitude * Math.cos(degToRad(bend))); }

  // Cíl pro kotník: chodidlo na místě (x, y, z) otočené o yaw, s patou (+) nebo špičkou (−) zvednutou o pitch °.
  target({ x, y, z, yaw, pitch }) {
    const turn = new THREE.Quaternion().setFromAxisAngle(UP, yaw - this.restToe);
    const tilt = new THREE.Quaternion().setFromAxisAngle(this.toeAxis, -degToRad(pitch));
    const pivot = pitch > 0 ? this.ballRel : this.heelRel;
    const pos = pivot.clone().negate().applyQuaternion(tilt).add(pivot).applyQuaternion(turn);
    pos.add(new THREE.Vector3(x, y + this.ankleHeight, z));
    return { pos, quat: turn.multiply(tilt).multiply(this.restQuat) };
  }

  hip(pelvisPos, pelvisQuat) {
    return this.thigh.bone.position.clone().applyQuaternion(pelvisQuat).add(pelvisPos);
  }

  // Jak vysoko nad podlahou je při dané póze spodek paty a bříška chodidla (nižší z nich).
  clearance(pelvisPos, pelvisQuat, pose) {
    const p = pelvisPos.clone();
    const r = pelvisQuat.clone();
    for (const [name, joint] of [['thigh', this.thigh], ['calf', this.calf], ['foot', this.foot]]) {
      p.add(joint.bone.position.clone().applyQuaternion(r));
      r.multiply(joint.rest);
      for (const d of joint.dofs) r.multiply(q.setFromAxisAngle(d.axis, degToRad(clamp(pose.get(`${name}_${this.side}.${d.key}`) ?? d.rest, d.min, d.max) - d.rest)));
    }
    r.multiply(this.restQuat.clone().invert());
    return Math.min(...[this.ballRel, this.heelRel].map((v) => p.y + v.clone().applyQuaternion(r).y));
  }

  solve(pelvisPos, pelvisQuat, target, pose) {
    const inv = pelvisQuat.clone().invert();
    const goal = target.pos.clone().sub(this.hip(pelvisPos, pelvisQuat)).applyQuaternion(inv);
    const goalQuat = inv.multiply(target.quat);

    // Koleno vychází přímo ze vzdálenosti kyčle a kotníku.
    const knee = this.calf.dofs[0];
    const bend = Math.acos(clamp((goal.lengthSq() - this.C) / this.amplitude, -1, 1));
    const flex = clamp(radToDeg(this.straight + bend) + knee.rest, knee.min, knee.max);
    const calfQuat = this.calf.rest.clone().multiply(q.setFromAxisAngle(knee.axis, degToRad(flex - knee.rest)));
    const ankle = this.foot.bone.position.clone().applyQuaternion(calfQuat).add(this.calf.bone.position);

    // Kyčel a kotník: Gaussova–Newtonova metoda s omezením na rozsahy kloubů.
    const dofs = [...this.thigh.dofs, ...this.foot.dofs];
    const WEIGHT = 10; // poloha chodidla má přednost před jeho natočením
    let best = Infinity; // na dorazech může krok polohu i zhoršit, platí proto nejlepší nalezená
    let kept = this.x;
    const before = [...this.x];
    for (let iter = 0; iter < 7; iter++) {
      const r = this.thigh.rest.clone();
      const axes = [];
      const turnBy = (i) => {
        axes.push(dofs[i].axis.clone().applyQuaternion(r));
        r.multiply(q.setFromAxisAngle(dofs[i].axis, degToRad(this.x[i] - dofs[i].rest)));
      };
      for (let i = 0; i < 3; i++) turnBy(i);
      const at = ankle.clone().applyQuaternion(r);
      r.multiply(calfQuat).multiply(this.foot.rest);
      for (let i = 3; i < 5; i++) turnBy(i);

      const dq = goalQuat.clone().multiply(r.invert());
      const s = dq.w < 0 ? -2 : 2;
      const e = goal.clone().sub(at).multiplyScalar(WEIGHT);
      const error = [e.x, e.y, e.z, dq.x * s, dq.y * s, dq.z * s];
      // Na dorazu kotníku bývají dvě skoro stejně dobrá řešení. Noha mezi nimi nesmí přeskočit.
      const flip = Math.max(...this.x.map((v, i) => Math.abs(v - before[i])));
      const off = Math.hypot(...error) + 0.3 * Math.max(0, degToRad(flip - 15));
      if (off < best) { best = off; kept = [...this.x]; }
      if (iter === 6) break;
      const J = axes.map((a, i) => {
        const move = i < 3 ? a.clone().cross(at).multiplyScalar(WEIGHT) : new THREE.Vector3();
        return [move.x, move.y, move.z, a.x, a.y, a.z];
      });
      const step = (free) => solveLinear(
        J.map((a, i) => J.map((b, j) => (free[i] && free[j] ? dot(a, b) : 0) + (i === j ? (free[i] ? 1e-3 : 1) : 0))),
        J.map((a, i) => (free[i] ? dot(a, error) : 0)),
      ).map(radToDeg);

      let dx = step([true, true, true, true, true]);
      this.over = this.x[3] + dx[3] - dofs[3].max;
      // Osy, které narazily na doraz, zastavíme a zbytek chyby rozdělíme mezi ostatní.
      const free = dx.map((d, i) => this.x[i] + d <= dofs[i].max && this.x[i] + d >= dofs[i].min);
      if (free.includes(false)) {
        free.forEach((ok, i) => { if (!ok) this.x[i] = clamp(this.x[i] + dx[i], dofs[i].min, dofs[i].max); });
        dx = step(free);
      }
      free.forEach((ok, i) => {
        if (ok) this.x[i] = clamp(this.x[i] + clamp(dx[i], -25, 25), dofs[i].min, dofs[i].max);
      });
    }
    this.x = kept;
    dofs.forEach((d, i) => pose.set(`${i < 3 ? 'thigh' : 'foot'}_${this.side}.${d.key}`, this.x[i]));
    pose.set(`calf_${this.side}.flex`, flex);
  }
}
