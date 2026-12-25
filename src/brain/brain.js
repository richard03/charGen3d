import * as THREE from 'three';
import { ACTIONS, FIDGETS, RELAXED } from './actions.js';
import { Leg } from './leg.js';
import { solveArms } from './arms.js';
import { DEFAULT_BEHAVIOR, lame } from './behavior.js';
import { AFTER_ORDER, AFTER_STOP, PAUSES, mannerOf } from './manners.js';

const { clamp, lerp, degToRad, radToDeg } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
const GRAVITY = 9.81;
const LEG = 0.79; // délka nohy původní postavy, pro kterou jsou zadané délky kroků
const SIDES = ['l', 'r'];
const IDLE_STANCE = { width: 0.105, toe: 11 };
const WALK_STANCE = { width: 0.065, toe: 7 };
const PREP = 0.2; // příprava na první krok (s)
const CLICK_SPEED = { walk: 1.7, turn: 2.8 };
const HEEL_SPEED = 60; // nejrychlejší návrat automaticky zvednuté paty (°/s)
const COM_AHEAD = 0.045; // těžiště stojícího člověka je kousek před kotníky
const FASTEST = 2; // rychlejší kroky už nohy nestíhají plynule
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const smooth = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const rand = (a, b) => a + Math.random() * (b - a);
const other = (f) => (f === 'l' ? 'r' : 'l');
const sign = (f) => (f === 'l' ? 1 : -1);

// Kriticky tlumená pružina: hladce dojede k cíli i při jeho náhlé změně.
class Spring {
  constructor(x = 0) { this.x = x; this.v = 0; }
  to(target, speed, dt) {
    const d = this.x - target;
    const e = Math.exp(-speed * dt);
    const k = (this.v + speed * d) * dt;
    this.x = target + (d + k) * e;
    this.v = (this.v - speed * k) * e;
    return this.x;
  }
}

// Pomalý nepravidelný šum v rozsahu zhruba −1 až 1.
function makeNoise(rate) {
  const parts = [1, 1.73, 2.91].map((f, i) => [f * rate * rand(0.9, 1.1) * Math.PI * 2, rand(0, 7), 0.55 / (i + 1)]);
  return (t) => parts.reduce((s, [f, p, a]) => s + Math.sin(t * f + p) * a, 0);
}

// Podíly hmotnosti částí těla (Winter) a klouby, mezi kterými leží jejich těžiště.
const MASSES = [
  [0.142, 'pelvis', 'spine_01'], [0.139, 'spine_01', 'spine_03'], [0.216, 'spine_03', 'neck_01'], [0.081, 'head', 'head'],
  ...SIDES.flatMap((s) => [
    [0.028, `upperarm_${s}`, `lowerarm_${s}`], [0.022, `lowerarm_${s}`, `hand_${s}`],
    [0.1, `thigh_${s}`, `calf_${s}`], [0.0465, `calf_${s}`, `foot_${s}`], [0.0145, `foot_${s}`, `ball_${s}`],
  ]),
];

const speedOf = (channel) => (channel === 'root.drop' || channel === 'root.heel' ? 22
  : /^(look|head|neck)/.test(channel) ? 12 : /^(spine|pelvis)/.test(channel) ? 13 : 16);

// Mozek jedné postavy: fronta úkolů, kroky, rovnováha a klidové chování.
// Každý snímek z nich složí pózu (úhly kloubů) a polohu těla a předá je kostře.
export class Brain {
  // isBlocked(x, z, odkudX, odkudZ) → stojí v cestě něco jiného?
  constructor({ x = 0, z = 0, yaw = 0, isBlocked = () => false, behavior } = {}) {
    this.behavior = { ...DEFAULT_BEHAVIOR, ...behavior };
    this.manner = mannerOf(this.behavior);
    this.own = false; // právě dělá něco z vlastní vůle, ne na příkaz
    this.rest = rand(1.5, 3);
    this.holds = { l: new Spring(), r: new Spring() }; // 1 = ruka drží polohu z chování (v bok…)
    this.build = { size: 1, stance: 0, arms: 0 };
    this.stride = 1;
    this.home = { x, z, yaw };
    this.isBlocked = isBlocked;
    this.queue = [];
    this.gesture = null;
    this.move = null;
    this.body = { x, z, yaw };
    this.feet = Object.fromEntries(SIDES.map((f) => [f, { ...this.footAt(this.body, f, IDLE_STANCE), y: 0, pitch: 0, auto: 0 }]));
    this.stance = IDLE_STANCE;
    this.springs = new Map();
    this.load = new Spring();
    this.loadGain = new Spring(0.6);
    this.gait = new Spring();
    this.soft = new Spring(0); // 1 = právě přešlapuje, kolena zůstávají mírně pokrčená
    this.height = null;
    this.comOffset = null;
    this.pose = new Map();
    this.time = rand(0, 100);
    this.breath = rand(0, 1);
    this.effort = 0;
    this.noise = Object.fromEntries(['swayX', 'swayZ', 'head', 'arm_l', 'arm_r', 'hand_l', 'hand_r', 'trunk']
      .map((n) => [n, makeNoise(/sway|hand/.test(n) ? 0.16 : 0.09)]));
    this.hands = Object.fromEntries(SIDES.map((f) => [f, { fidget: null, last: null, t: 0, time: 1, next: rand(0.5, 5) }]));
    this.idle = { load: 0, turn: 0, tilt: 0, nextShift: rand(1, 4), nextLook: rand(1, 3), nextFoot: rand(12, 25), since: 0 };
  }

  setRig(rig) {
    if (this.rig === rig && this.build === rig.build) return;
    const first = !this.rig;
    const before = `${this.stride} ${this.build.stance}`;
    this.rig = rig;
    this.build = rig.build;
    const pelvis = rig.joints.get('pelvis');
    rig.root.updateMatrixWorld(true);
    const toBody = rig.root.matrixWorld.clone().invert().multiply(pelvis.bone.parent.matrixWorld);
    this.pelvisRest = {
      pos: pelvis.bone.position.clone().applyMatrix4(toBody),
      quat: new THREE.Quaternion().setFromRotationMatrix(toBody).multiply(pelvis.rest),
    };
    this.legs = Object.fromEntries(SIDES.map((s) => [s, new Leg(rig, s, this.pelvisRest)]));
    // Měřítko kroků: řídí se délkou nohou, ale dlouhé nohy krok nad poměr výšky nenatahují.
    this.stride = Math.min(rig.build.size, this.legs.l.reach / LEG);
    if (first) for (const f of SIDES) Object.assign(this.feet[f], this.footAt(this.body, f, IDLE_STANCE));
    else if (before !== `${this.stride} ${this.build.stance}`) this.stance = null; // s novými proporcemi si přešlápne
    this.setBase();
  }

  // Klidový postoj: uvolněné tělo, držení těla a poloha rukou.
  setBase() {
    this.base = {};
    const add = (pose) => { for (const [ch, v] of Object.entries(pose)) for (const c of this.channels(ch)) this.base[c] = (this.base[c] ?? 0) + v; };
    add(RELAXED);
    for (const pose of this.manner.poses) add(pose);
    this.armsFit = this.fit;
    this.arms = null;
    if (this.behavior.arms === 'loose') return;
    this.rig.setBones(new Map(Object.entries(this.base)));
    this.arms = solveArms(this.rig, this.behavior.arms).pose;
  }

  // Oblečení mění, jak daleko od těla ruce leží.
  get fit() { return `${this.rig.outerPadding ?? 0} ${this.rig.clothRadius ?? 0} ${!!this.rig.cuirass}`; }

  setBehavior(behavior) {
    const before = this.behavior;
    const next = { ...DEFAULT_BEHAVIOR, ...behavior };
    if (Object.keys(next).every((k) => next[k] === before[k])) return;
    this.behavior = next;
    this.manner = mannerOf(next);
    if (next.activity !== before.activity) {
      if (this.own) this.stop();
      this.rest = 1;
    }
    if (this.rig && ['posture', 'arms', 'mood'].some((k) => next[k] !== before[k])) this.setBase();
  }

  // Výraz tváře podle naladění.
  get face() { return this.manner.face; }
  // Bolavá noha, nebo null.
  get sore() { return lame(this.behavior) ? this.behavior.leg[0] : null; }

  // --- příkazy ---
  // Příkaz má přednost před vlastní činností: ta se přeruší a postava se k ní po splnění za chvíli vrátí.
  command(tasks) {
    if (tasks.length) this.takeOver();
    for (const task of tasks) {
      if (task.type === 'stop') {
        this.stop();
        this.rest = AFTER_STOP;
      } else this.queue.push(task);
    }
  }

  takeOver() {
    if (this.own) this.stop();
    this.own = false;
    this.post = null;
    this.rest = rand(...AFTER_ORDER);
  }

  walkTo(x, z) {
    this.takeOver();
    this.stop();
    this.queue.push({ type: 'destination', x, z });
  }

  stop() {
    this.queue = [];
    if (this.gesture?.def.finish) this.gesture.left = 1;
    else this.gesture = null;
    if (this.move) this.move.stop = true;
  }

  get busy() { return Boolean(this.gesture || this.move?.task || this.queue.length); }

  // Vlastní činnost bez příkazu. Místo, kde se postava zdržuje, je tam, kde skončil poslední příkaz.
  liveOwnLife(dt) {
    const { activity } = this.behavior;
    if (this.busy || this.move) return;
    this.own = false;
    if (activity === 'stand' || (this.rest -= dt) > 0) return;
    this.rest = rand(...PAUSES[activity]);
    this.post ??= { ...this.body, side: 1 };
    this.own = true;
    if (activity === 'look') this.queue.push({ type: 'gesture', name: 'lookAround' });
    else if (activity === 'stretch') this.queue.push({ type: 'gesture', name: 'stretch' });
    else if (activity === 'pace') {
      // Sem a tam napříč směrem, kterým stála.
      const { x, z, yaw, side } = this.post;
      this.post.side = -side;
      this.queue.push({ type: 'destination', x: x + Math.cos(yaw) * side * 1.1 * this.stride, z: z - Math.sin(yaw) * side * 1.1 * this.stride, own: true });
    } else {
      const angle = rand(0, Math.PI * 2);
      const far = rand(0.8, 2.6);
      this.queue.push({ type: 'destination', x: this.post.x + Math.sin(angle) * far, z: this.post.z + Math.cos(angle) * far, own: true });
    }
  }

  think() {
    const next = this.queue[0];
    if (this.gesture || !next) return;
    const def = next.type === 'gesture' && ACTIONS[next.name];
    // Gesta horní poloviny těla jdou dělat i za chůze, ostatní úkoly nekonečnou chůzi ukončí.
    if (this.move && !(def?.upper && this.move.endless)) {
      if (this.move.endless && this.move.count >= 4) this.move.stop = true;
      return;
    }
    if (def?.stance && this.stance !== def.stance) {
      this.startMove(this.restance(def.stance), { task: true, stance: def.stance });
      return;
    }
    this.queue.shift();
    if (def) this.gesture = { def, t: 0, left: next.count, tracks: this.compile(def.keys(next)) };
    else if (next.type === 'walk') this.startMove(this.walkSteps(next), { task: true, endless: !next.count, speed: next.speed });
    else if (next.type === 'sidestep') this.startMove(this.sideSteps(next), { task: true });
    else if (next.type === 'turn') this.startMove(this.turnSteps(next), { task: true, speed: next.speed });
    else if (next.type === 'destination') {
      // Trasu počítáme až po dokončení kroků z předchozího příkazu.
      const tasks = this.wayTo({ ...next, arrive: true }, this.center());
      this.queue.unshift(...tasks.filter(t => t.type !== 'turn' || Math.abs(t.angle) > 0.1));
    } else if (next.type === 'home') this.queue.unshift(...this.wayHome());
  }

  wayTo({ x, z, arrive = false, own = false }, from) {
    const dx = x - from.x;
    const dz = z - from.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.12) return [];
    const turn = Math.atan2(dx, dz) - from.yaw;
    const angle = radToDeg(Math.atan2(Math.sin(turn), Math.cos(turn)));
    const count = Math.ceil(dist / (0.58 * this.stride * this.manner.step));
    const quick = arrive && !own; // na kliknutí jde svižně, sama od sebe běžně
    return [
      { type: 'turn', angle, speed: quick ? CLICK_SPEED.turn : 1 },
      { type: 'walk', dir: 1, count, length: dist / count, arrive, speed: quick ? CLICK_SPEED.walk : 1 },
    ];
  }

  wayHome() {
    const tasks = this.wayTo(this.home, this.body);
    const turn = this.home.yaw - this.body.yaw - degToRad(tasks[0]?.angle ?? 0);
    tasks.push({ type: 'turn', angle: radToDeg(Math.atan2(Math.sin(turn), Math.cos(turn))) });
    return tasks.filter((t) => t.type !== 'turn' || Math.abs(t.angle) > 3);
  }

  // --- kroky ---
  footAt({ x, z, yaw }, f, { width, toe, ahead = 0 }) {
    const s = sign(f);
    width = width * this.stride + this.build.stance;
    ahead *= this.stride;
    return { x: x + (Math.cos(yaw) * width + Math.sin(yaw) * ahead) * s, z: z + (Math.cos(yaw) * ahead - Math.sin(yaw) * width) * s, yaw, toe };
  }

  center(feet = this.feet) {
    return { x: (feet.l.x + feet.r.x) / 2, z: (feet.l.z + feet.r.z) / 2, yaw: (feet.l.yaw + feet.r.yaw) / 2 };
  }

  // Generátory vydávají jednotlivé došlapy. Čtou se o krok napřed, aby tělo znalo směr dalšího pohybu.
  // push/strike/pre = náklon chodidla ve ° při odrazu, při došlapu a před odrazem, gain = míra přenesení váhy.
  *walkSteps({ dir, count, length, arrive }) {
    const c = this.center();
    const single = count === 1;
    const step = length ?? (dir < 0 ? 0.45 : single ? 0.62 : 0.74) * LEG * this.stride * this.manner.step;
    const time = (dir < 0 ? 0.66 : single ? 0.72 : 0.56) / (this.build.pace ?? 1);
    const { uneven = 0, hurry = 0, drag = 1 } = this.manner.trouble;
    const { style, roll } = this.manner;
    const { sore } = this;
    const drunk = this.behavior.trouble === 'stagger';
    const ahead = (f) => (sore ? step * (f === sore ? 1 + uneven : 1 - uneven) : step);
    const gaitOf = (f, advance) => {
      const reach = advance / (0.58 * this.stride); // náklon chodidla roste s délkou kroku vůči noze
      const shape = dir < 0 ? { push: 12, strike: 16, pre: 0, swing: 0.6, gain: 0.6 }
        : { push: 42 * reach * roll, strike: -17.5 * reach * roll, pre: 20 * reach * roll, swing: 1, gain: single ? 0.75 : 0.5 };
      // Zdravá noha dokračuje rychle, aby na bolavé postava stála co nejkratší dobu.
      const t = sore ? time * (f === sore ? 1 + hurry / 2 : 1 - hurry) : drunk ? time * rand(1, 1.35) : time;
      return { ...shape, time: t, lift: this.manner.lift * (f === sore ? drag : 1) };
    };
    let f = this.load.x >= 0 ? 'r' : 'l'; // vykročí odlehčená noha
    // Nestejné kroky se upraví, aby daný počet ušel stejnou vzdálenost.
    const planned = count ? Array.from({ length: count }, (_, i) => ahead(i % 2 ? other(f) : f)).reduce((a, b) => a + b, 0) : 0;
    const fix = count ? (count * step) / planned : 1;
    const walkStance = { width: WALK_STANCE.width + (style.width ?? 0), toe: WALK_STANCE.toe + (style.toe ?? 0) };
    const at = { ...c };
    const line = { x: c.x, z: c.z };
    let advance = step;
    let made = 0;
    while (made < (count ?? Infinity) && !this.move.stop) {
      advance = ahead(f) * fix;
      line.x += Math.sin(c.yaw) * advance * dir;
      line.z += Math.cos(c.yaw) * advance * dir;
      // Vrávorání vybočuje z přímky, ale nakonec dojde, kam mělo.
      const last = made + 1 === count;
      const sway = drunk && !last ? rand(-0.085, 0.085) * this.stride : 0;
      const x = line.x + Math.cos(c.yaw) * sway;
      const z = line.z - Math.sin(c.yaw) * sway;
      if (this.isBlocked(x, z, at.x, at.z)) break;
      Object.assign(at, { x, z, yaw: c.yaw + (drunk && !last ? degToRad(rand(-5, 5)) : 0) });
      this.move.count = ++made;
      const stance = arrive && last ? IDLE_STANCE : drunk ? { width: rand(0.075, 0.115), toe: 11 } : walkStance;
      yield { f, ...this.footAt(at, f, stance), ...gaitOf(f, advance) };
      f = other(f);
    }
    if (made) yield { f, ...this.footAt(at, f, IDLE_STANCE), ...gaitOf(f, advance), strike: 0, time: time * 1.1 };
  }

  *sideSteps({ side, count }) {
    const c = this.center();
    const lead = side > 0 ? 'l' : 'r';
    for (let i = 0; i < count && !this.move.stop; i++) {
      const x = c.x + Math.cos(c.yaw) * 0.27 * this.stride * side;
      const z = c.z - Math.sin(c.yaw) * 0.27 * this.stride * side;
      if (this.isBlocked(x, z, c.x, c.z)) return;
      Object.assign(c, { x, z });
      yield { f: lead, ...this.footAt(c, lead, IDLE_STANCE), time: 0.56, push: 12, strike: 6, gain: 0.7 };
      yield { f: other(lead), ...this.footAt(c, other(lead), IDLE_STANCE), time: 0.56, push: 14, strike: 4, gain: 0.7 };
    }
  }

  *turnSteps({ angle, speed = 1 }) {
    const c = this.center();
    const quick = speed > 1;
    const parts = Math.max(1, Math.ceil(Math.abs(angle) / (quick ? 75 : 50)));
    // Rychlejší přešlápnutí potřebuje menší odraz paty.
    const push = quick ? 4 : 16;
    const lead = angle > 0 ? 'l' : 'r';
    for (let i = 0; i < parts && !this.move.stop; i++) {
      c.yaw += degToRad(angle / parts);
      for (const f of [lead, other(lead)]) {
        yield { f, ...this.footAt(c, f, IDLE_STANCE), time: 0.46, push, strike: 0, gain: 0.6, look: Math.sign(angle) * 30 };
      }
    }
  }

  *restance(stance) {
    const c = this.center();
    for (const f of SIDES) yield { f, ...this.footAt(c, f, stance), time: 0.4, push: 10, strike: 0, gain: 0.6 };
  }

  // Menší postava dělá kratší, ale rychlejší kroky.
  nextStep(steps) {
    const step = steps.next().value;
    return step && { ...step, time: step.time * Math.sqrt(this.build.size) / this.move.speed };
  }

  startMove(steps, { speed = 1, ...opts } = {}) {
    this.move = { steps, speed: opts.task ? Math.min(Math.max(FASTEST, speed), speed * this.manner.speed) : speed, count: 0, ...opts, from: this.center(), slope: { x: 0, z: 0, yaw: 0 }, t: 0, prep: PREP };
    this.move.cur = this.nextStep(steps);
    if (!this.move.cur) { this.move = null; return; } // cesta je hned zablokovaná
    this.move.next = this.nextStep(steps);
    this.beginStep();
  }

  beginStep() {
    const m = this.move;
    const { x, z, yaw, toe, pitch } = this.feet[m.cur.f];
    m.start = { x, z, yaw, toe, pitch };
    m.lift = (m.cur.lift ?? 1) * this.stride * (0.018 + 0.03 * Math.min(1, (Math.hypot(m.cur.x - x, m.cur.z - z) + Math.abs(m.cur.yaw - yaw) * 0.2) / 0.5));
    m.settle = this.feet[other(m.cur.f)].pitch; // noha, která právě došlápla
    const after = { ...this.feet, [m.cur.f]: m.cur };
    m.to = this.center(after);
    m.endSlope = { x: 0, z: 0, yaw: 0 };
    if (m.next) {
      const beyond = this.center({ ...after, [m.next.f]: m.next });
      for (const k of ['x', 'z', 'yaw']) m.endSlope[k] = (beyond[k] - m.from[k]) / (m.cur.time + m.next.time);
    }
  }

  updateMove(dt) {
    const m = this.move;
    if (!m) return;
    if (m.prep > 0) {
      // Nejdřív se přenese váha a odlehčená pata se začne zvedat.
      m.prep -= dt * m.speed;
      this.feet[m.cur.f].pitch = lerp(m.start.pitch, m.cur.push * 0.45, smooth(1 - m.prep / PREP));
      if (m.prep <= 0) m.start.pitch = this.feet[m.cur.f].pitch;
      return;
    }
    m.t += dt;
    const s = m.cur;
    const T = s.time;
    const u = clamp(m.t / T, 0, 1);
    const swing = clamp((u - 0.2) / 0.8, 0, 1);
    const foot = this.feet[s.f];
    const stand = this.feet[other(s.f)];
    for (const key of ['x', 'z', 'yaw', 'toe']) foot[key] = lerp(m.start[key], s[key], smooth(swing));
    foot.y = m.lift * Math.sin(Math.PI * swing) ** 2;
    foot.pitch = u < 0.2 ? lerp(m.start.pitch, s.push, smooth(u / 0.2))
      : s.push * (1 - smooth(swing * 1.5)) + s.strike * smooth((swing - 0.45) / 0.55);
    const lift = m.next?.f === other(s.f) ? (m.next.pre ?? 0) : 0;
    stand.pitch = u < 0.25 ? m.settle * (1 - smooth(u / 0.25)) : lift * smooth((u - 0.6) / 0.4);

    // Tělo jede plynule mezi středy došlapů (Hermitova křivka).
    for (const key of ['x', 'z', 'yaw']) {
      this.body[key] = lerp(m.from[key], m.to[key], smooth(u))
        + T * (m.slope[key] * u * (1 - u) ** 2 - m.endSlope[key] * u * u * (1 - u));
    }
    if (u < 1) return;
    m.from = m.to;
    m.slope = m.endSlope;
    m.t -= T;
    m.cur = m.next;
    if (m.cur) {
      m.next = this.nextStep(m.steps);
      this.beginStep();
    } else {
      this.move = null;
      this.stance = m.stance ?? IDLE_STANCE;
    }
  }

  // --- klidové chování ---
  updateIdle(dt) {
    const i = this.idle;
    const { rate } = this.manner.nerves;
    i.since = this.busy ? 0 : i.since + dt;
    if ((i.nextLook -= dt * rate) < 0) {
      // Pohled občas zabloudí stranou a pak se vrací dopředu.
      const away = Math.random() < 0.55;
      i.turn = away ? rand(12, 42) * (Math.random() < 0.5 ? -1 : 1) : rand(-5, 5);
      i.tilt = away ? rand(-5, 11) : rand(-2, 4);
      i.nextLook = away ? rand(1.2, 3.5) : rand(2, 6);
    }
    if (this.busy) return;
    if ((i.nextShift -= dt * rate) < 0) {
      const side = i.load ? -Math.sign(i.load) : Math.random() < 0.5 ? -1 : 1;
      i.load = Math.random() < 0.2 ? 0 : side * rand(0.6, 1);
      if (this.sore) i.load = -sign(this.sore) * rand(0.5, 1); // bolavou nohu šetří
      i.nextShift = rand(5, 13);
    }
    if (this.move || i.since < 1.2) return;
    if (this.stance !== IDLE_STANCE) {
      this.startMove(this.restance(IDLE_STANCE));
    } else if ((i.nextFoot -= dt * rate) < 0) {
      // Odlehčená noha si občas přešlápne. Místo se měří od stojné nohy.
      const f = this.load.x > 0 ? 'r' : 'l';
      const stand = this.feet[other(f)];
      const at = this.footAt(this.footAt(stand, f, IDLE_STANCE), f, { width: IDLE_STANCE.width + rand(-0.015, 0.025), toe: rand(8, 20) });
      const ahead = rand(-0.03, 0.06);
      at.x += Math.sin(at.yaw) * ahead;
      at.z += Math.cos(at.yaw) * ahead;
      this.startMove([{ f, ...at, time: 0.5, push: 12, strike: 0, gain: 0.6 }].values());
      i.nextFoot = rand(14, 32);
    }
  }

  // Ruce se každá zvlášť občas ošijí. Když má postava úkol, pohyb jen dozní.
  updateHands(dt) {
    const { rate, size } = this.manner.nerves;
    for (const hand of Object.values(this.hands)) {
      if (hand.fidget) {
        if ((hand.t += dt) >= hand.time) hand.fidget = null;
      } else if (!this.busy && (hand.next -= dt * rate) < 0) {
        const choices = FIDGETS.filter((f) => f !== hand.last);
        hand.fidget = hand.last = choices[Math.floor(Math.random() * choices.length)];
        hand.t = 0;
        hand.time = rand(...hand.fidget.time);
        hand.size = rand(0.6, 1.1) * size;
        hand.next = rand(2, 8);
      }
    }
  }

  idleTargets(t) {
    const { noise, idle } = this;
    const load = this.load.x;
    const walk = this.gait.x; // 0 stojí, 1 jde
    // Nádech je kratší než výdech, po námaze se dýchá hlouběji.
    const phase = this.breath % 1;
    const air = (phase < 0.4 ? smooth(phase / 0.4) : 1 - smooth((phase - 0.4) / 0.5)) * (1 + this.effort * 1.8);
    const out = { ...this.base };
    const add = (ch, v) => { out[ch] = (out[ch] ?? 0) + v; };
    add('spine_03.flex', -1.5 * air);
    add('spine_02.flex', 0.4 * air + noise.trunk(t) * 0.8);
    add('neck_01.flex', 0.9 * air);
    add('spine_02.turn', noise.trunk(t + 40) * 1.2);
    // Pánev se sklápí k odlehčené noze a páteř to vyrovnává.
    add('pelvis.side', -3.6 * load);
    add('spine_01.side', 2 * load);
    add('spine_02.side', 2.2 * load);
    add('spine_03.side', 0.8 * load);
    add('pelvis.turn', -2.5 * load * (1 - walk));
    add('pelvis.flex', 4 * walk);
    add('head.side', noise.head(t) * 1.6 - load * 0.6);
    for (const f of SIDES) {
      const arm = noise[`arm_${f}`];
      const wrist = noise[`hand_${f}`];
      const still = 1 - 0.6 * walk;
      add(`clavicle_${f}.elevate`, 1.7 * air - 1.4 * sign(f) * load * (1 - walk));
      add(`upperarm_${f}.abduct`, 0.7 * air + arm(t) * 1.2);
      add(`upperarm_${f}.flex`, arm(t) * 2.5);
      add(`upperarm_${f}.rotate`, arm(t + 60) * 4);
      add(`lowerarm_${f}.flex`, arm(t + 30) * 5);
      add(`hand_${f}.flex`, wrist(t + 10) * 7 * still);
      add(`hand_${f}.deviate`, wrist(t + 25) * 4 * still);
      add(`hand_${f}.rotate`, wrist(t + 50) * 8 * still);
      // Prsty jdou zhruba spolu, ale každý se trochu opožďuje a má i vlastní pohyb.
      FINGERS.forEach((name, k) => {
        const bend = (wrist(t - k * 0.35) * 8 + wrist(t * 1.3 + 100 + k * 37) * 5) * still;
        add(`${name}_01_${f}.flex`, bend * 0.8 + k * 2);
        add(`${name}_02_${f}.flex`, bend);
        add(`${name}_03_${f}.flex`, bend * 0.5);
      });
      add(`thumb_01_${f}.flex`, wrist(t + 80) * 5 * still);
      add(`thumb_02_${f}.flex`, wrist(t + 90) * 6 * still);
      const { fidget, t: time, time: length, size } = this.hands[f];
      if (fidget) {
        const u = time / length;
        const envelope = smooth(u / 0.3) * smooth((1 - u) / 0.35);
        for (const [ch, v] of Object.entries(fidget.pose(u, envelope))) add(ch.replace('.', `_${f}.`), v * size * still);
      }
      // Za chůze jde ruka proti noze na stejné straně a ramena proti pánvi.
      const foot = this.feet[f];
      const ahead = (foot.x - this.body.x) * Math.sin(this.body.yaw) + (foot.z - this.body.z) * Math.cos(this.body.yaw);
      add(`upperarm_${f}.flex`, -ahead * 62 * walk * this.manner.swing);
      add(`lowerarm_${f}.flex`, (4 + clamp(-ahead * 32, -7, 13)) * walk);
      add('pelvis.turn', -ahead * 12 * sign(f) * walk);
      add('spine_03.turn', ahead * 18 * sign(f) * walk);
    }
    this.limpAndSway(add, t, load, walk);
    this.walkInStyle(add, load, walk);
    out['look.turn'] = (this.move?.cur.look ?? idle.turn * (1 - 0.6 * walk)) + noise.head(t + 9) * 2;
    out['look.tilt'] = idle.tilt + this.manner.look + noise.head(t + 70) * 1.5;
    out['root.load'] = idle.load;
    return out;
  }

  walkInStyle(add, load, walk) {
    const { sway = 0, pose } = this.manner.style;
    if (walk < 0.001) return;
    for (const ch of ['spine_01.side', 'spine_02.side']) add(ch, -load * sway * 0.5 * walk);
    add('head.side', load * sway * 0.4 * walk);
    for (const [name, v] of Object.entries(pose ?? {})) for (const ch of this.channels(name)) add(ch, v * walk);
  }

  // Kulhání a belhání: nad bolavou nohou se tělo nakloní a poklesne. Vrávorání: trup se kymácí i ve stoji.
  limpAndSway(add, t, load, walk) {
    const { lean = 0, dip = 0, stoop = 0 } = this.manner.trouble;
    if (this.sore) {
      const s = sign(this.sore);
      const on = Math.max(0, load * s) * walk;
      for (const [ch, part] of [['spine_01', 0.4], ['spine_02', 0.35], ['spine_03', 0.25]]) add(`${ch}.side`, -s * lean * on * part);
      add('head.side', s * lean * on * 0.35);
      add('spine_02.flex', stoop * 0.6 * walk);
      add('spine_03.flex', stoop * 0.4 * walk);
      add('head.flex', -stoop * 0.5 * walk);
      add('root.drop', dip * on + dip * 0.3 * walk);
      add(`upperarm_${other(this.sore)}.abduct`, lean * 0.8 * on);
    } else if (this.behavior.trouble === 'stagger') {
      const { trunk, head } = this.noise;
      // Při úkroku a otáčení by úklon trupu táhl pánev proti noze.
      const side = 5 * (1 - 0.75 * this.soft.x * (1 - walk));
      add('spine_01.side', trunk(t * 2.2) * side);
      add('spine_02.side', trunk(t * 2.2 - 0.4) * side);
      add('spine_02.flex', 3 + trunk(t * 1.8 + 20) * 5);
      add('head.side', head(t * 1.7 + 30) * 8);
      add('head.flex', 4 + head(t * 1.5 + 50) * 6);
      for (const f of SIDES) add(`upperarm_${f}.abduct`, 5 + 9 * walk + trunk(t * 2 + sign(f) * 10) * 6);
    }
  }

  // Ruce v bok, založené nebo za zády. Když ruku potřebuje gesto, pustí se a pak se vrátí.
  holdArms(out, dt) {
    const names = this.gesture?.tracks.names;
    const used = Object.fromEntries(SIDES.map((f) => [f, Boolean(names?.has(`upperarm_${f}.flex`) || names?.has(`upperarm_${f}.abduct`))]));
    const { arms } = this.behavior;
    if (arms === 'crossed' || arms === 'behind') used.l = used.r = used.l || used.r;
    const swinging = arms === 'hips' && this.move?.task; // za chůze ruce v bok nedrží
    for (const f of SIDES) {
      const k = this.holds[f].to(this.arms && !used[f] && !swinging ? 1 : 0, 5, dt);
      if (!this.arms || k < 0.001) continue;
      for (const [ch, v] of Object.entries(this.arms)) {
        if (!ch.includes(`_${f}.`)) continue;
        const wiggle = /^(upperarm|lowerarm|hand)/.test(ch) ? 0.06 : 0.35; // z klidových pohybů zůstanou hlavně prsty
        out[ch] = lerp(out[ch] ?? 0, v + ((out[ch] ?? 0) - (this.base[ch] ?? 0)) * wiggle, k);
      }
      out[`upperarm_${f}.abduct`] += 60 * k * (1 - k); // cestou ruka obejde bok
    }
  }

  // --- gesta ---
  channels(name) {
    const [joint, key] = name.split('.');
    if (joint === 'root' || joint === 'look' || this.rig.joints.has(joint)) return [name];
    return SIDES.map((s) => `${joint}_${s}.${key}`);
  }

  compile(keys) {
    const frames = keys.map(([t, values]) => [t, Object.fromEntries(
      Object.entries(values).flatMap(([ch, v]) => this.channels(ch).map((c) => [c, v])),
    )]);
    return { frames, names: new Set(frames.flatMap(([, v]) => Object.keys(v))), duration: frames.at(-1)[0] };
  }

  // Přepíše kanály, které gesto ovládá, a vrátí výšku letu.
  applyGesture(out, dt) {
    const g = this.gesture;
    if (!g) return 0;
    if (g.t === 0) this.effort = Math.min(1, this.effort + (g.def.effort ?? 0));
    g.t += dt;
    const { frames, names, duration } = g.tracks;
    let i = 0;
    while (i < frames.length - 2 && g.t >= frames[i + 1][0]) i++;
    const [t0, a] = frames[i];
    const [t1, b] = frames[i + 1];
    const k = smooth((g.t - t0) / (t1 - t0));
    for (const ch of names) {
      const idle = out[ch] ?? 0;
      out[ch] = lerp(a[ch] ?? idle, b[ch] ?? idle, k);
    }
    let air = 0;
    if (g.def.air && g.t > g.def.air.start) {
      const t = g.t - g.def.air.start;
      air = Math.max(0, Math.sqrt(2 * GRAVITY * g.def.air.height) * t - (GRAVITY * t * t) / 2);
    }
    if (g.t >= duration) {
      if (--g.left > 0) g.t = 0;
      else this.gesture = null;
    }
    return air;
  }

  // --- složení snímku ---
  update(dt) {
    dt = clamp(dt, 0.0001, 0.05);
    this.time += dt;
    this.effort *= Math.exp(-dt / 14);
    this.breath += dt * (0.23 + 0.3 * this.effort) * this.manner.nerves.breath;
    if (this.armsFit !== this.fit) this.setBase();
    this.liveOwnLife(dt);
    this.think();
    this.updateMove(dt);
    this.updateIdle(dt);
    this.updateHands(dt);
    const step = this.move?.cur;
    this.gait.to(step?.swing ?? 0, 6, dt);
    this.soft.to(step ? 1 : 0, 10, dt);

    const targets = this.idleTargets(this.time);
    this.holdArms(targets, dt);
    const air = this.applyGesture(targets, dt);
    for (const ch of this.springs.keys()) targets[ch] ??= 0;
    for (const [ch, target] of Object.entries(targets)) {
      if (!this.springs.has(ch)) this.springs.set(ch, new Spring(ch in this.base ? target : 0));
      this.springs.get(ch).to(target, Math.max(speedOf(ch), this.gesture?.def.speed ?? 0), dt);
    }
    this.load.to(step ? -sign(step.f) : targets['root.load'], step ? 11 : 3.2, dt);
    this.loadGain.to(step?.gain ?? 0.6, 8, dt);

    const { pose } = this;
    const value = (ch) => this.springs.get(ch)?.x ?? 0;
    pose.clear();
    for (const [ch, s] of this.springs) pose.set(ch, s.x);
    const add = (ch, v) => pose.set(ch, (pose.get(ch) ?? 0) + v);
    for (const [ch, part] of [['head', 0.5], ['neck_01', 0.32], ['spine_03', 0.18]]) add(`${ch}.turn`, value('look.turn') * part);
    for (const [ch, part] of [['head', 0.6], ['neck_01', 0.4]]) add(`${ch}.flex`, value('look.tilt') * part);

    // Objemnější tělo potřebuje svěšené paže dál od boků. Zvednutých paží se to netýká.
    for (const f of SIDES) {
      const raised = Math.max(Math.abs(pose.get(`upperarm_${f}.flex`)) / 70, pose.get(`upperarm_${f}.abduct`) / 80);
      add(`upperarm_${f}.abduct`, this.build.arms * (1 - smooth(raised)) * (1 - this.holds[f].x));
    }

    this.place(dt, value('root.drop'), Math.max(0, value('root.heel')), air);
    this.rig.apply(pose, dt);
    this.measureBalance(dt);
  }

  // Umístí pánev tak, aby těžiště leželo nad oporou, a dopočítá nohy.
  place(dt, drop, heel, air) {
    const { body, pose, rig } = this;
    const sin = Math.sin(body.yaw);
    const cos = Math.cos(body.yaw);
    const half = Math.abs((this.feet.l.x - this.feet.r.x) * cos - (this.feet.l.z - this.feet.r.z) * sin) / 2;
    const still = 1 - this.gait.x;
    const side = this.load.x * this.loadGain.x * half + this.noise.swayX(this.time) * 0.005 * still;
    const ahead = COM_AHEAD * this.build.size + this.noise.swayZ(this.time) * 0.008 * still + Math.sin(degToRad(heel)) * 0.1 * this.build.size;

    const rootQuat = new THREE.Quaternion().setFromAxisAngle(UP, body.yaw);
    const pelvisQuat = rootQuat.clone().multiply(this.pelvisRest.quat);
    for (const d of rig.joints.get('pelvis').dofs) {
      pelvisQuat.multiply(new THREE.Quaternion().setFromAxisAngle(d.axis, degToRad(rig.value(pose, 'pelvis', d) - d.rest)));
    }
    const pos = new THREE.Vector3(
      body.x + cos * side + sin * ahead - (this.comOffset?.x.x ?? 0), 0,
      body.z - sin * side + cos * ahead - (this.comOffset?.z.x ?? 0),
    );

    // Výška pánve: co nejvýš, kam nohy dosáhnou, minus podřep.
    let limit = Infinity;
    for (const f of SIDES) {
      const leg = this.legs[f];
      const goal = this.footTarget(f, heel, 0);
      const hip = leg.hip(pos, pelvisQuat);
      const reach = leg.reach * 0.996;
      const rise = Math.sqrt(Math.max(0.01, reach ** 2 - (hip.x - goal.pos.x) ** 2 - (hip.z - goal.pos.z) ** 2));
      limit = Math.min(limit, goal.pos.y + rise - hip.y);
    }
    const want = limit - (drop + 0.014 * this.soft.x) * this.legs.l.reach;
    this.height ??= new Spring(want);
    pos.y = Math.min(limit, this.height.to(want, 55, dt)) + air;
    for (const f of SIDES) {
      const foot = this.feet[f];
      const leg = this.legs[f];
      // Když ohnutí kotníku na plné chodidlo nestačí, zvedne se pata, aby se špička nebořila do země.
      // Zpátky klesá jen postupně: výška pánve už je spočítaná a noha by se jinak skokem propnula.
      const lowest = Math.max(0, foot.auto - HEEL_SPEED * dt);
      for (let i = 0; i < 4; i++) {
        leg.solve(pos, pelvisQuat, this.footTarget(f, heel, air), pose);
        if (i && leg.over < 0.1) break;
        foot.auto = clamp(foot.auto + leg.over, lowest, 40);
      }
      // Na zemi drží prsty naplocho, ve vzduchu se uvolní.
      const lifted = clamp((foot.y + air) / 0.05, 0, 1);
      pose.set(`ball_${f}.flex`, Math.max(0, this.footPitch(f, heel)) * (1 - 0.6 * lifted));
    }
    rig.root.quaternion.copy(rootQuat);
    rig.root.position.copy(this.pelvisRest.pos).applyQuaternion(rootQuat).negate().add(pos);
  }

  footPitch(f, heel) {
    const { pitch, auto } = this.feet[f];
    return pitch + auto + (pitch >= 0 ? heel : 0);
  }

  footTarget(f, heel, air) {
    const { x, y, z, yaw, toe } = this.feet[f];
    return this.legs[f].target({ x, y: y + air, z, yaw: yaw + sign(f) * degToRad(toe), pitch: this.footPitch(f, heel) });
  }

  // Změří těžiště výsledné pózy. Příští snímek podle něj posune pánev.
  measureBalance(dt) {
    const at = (n) => this.rig.joints.get(n).bone.matrixWorld.elements;
    const com = { x: 0, z: 0 };
    for (const [mass, a, b] of MASSES) {
      com.x += (mass * (at(a)[12] + at(b)[12])) / 2;
      com.z += (mass * (at(a)[14] + at(b)[14])) / 2;
    }
    const x = com.x - at('pelvis')[12];
    const z = com.z - at('pelvis')[14];
    this.com = com;
    this.comOffset ??= { x: new Spring(x), z: new Spring(z) };
    this.comOffset.x.to(x, 16, dt);
    this.comOffset.z.to(z, 16, dt);
  }
}
