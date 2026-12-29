import * as THREE from 'three';
import { ACTIONS, FIDGETS, RELAXED } from './actions.js';
import { Leg } from './leg.js';
import { solveArms } from './arms.js';
import { runArm, runLeg, toeOff } from './gait.js';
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
const CLICK_SPEED = 1.7;
// Otáčení: jeden krok, při kterém se stojná noha protočí na špičce. step = nejmenší úhel, od kterého se při vykročení otáčí (°),
// first = kolik nejvýš natočí první krok, když se postava otáčí při vykročení (zbytek druhý), heel = zvednutí paty při protočení.
const TURN = { step: 20, first: 115, most: 180, heel: 11 };
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
// Běh: length = krok v plné rychlosti (m) při délce nohy LEG, time = doba nejkratšího a plného kroku (s),
// turn = největší změna směru na jeden krok (°) v plné rychlosti a při pomalém kroku, strike = díl měřeného došlapu na patu.
// Pohyb nohou je v gait.js.
const RUN = { length: 1.4, time: [0.35, 0.325], turn: [18, 42], strike: 0.5 };
const RUN_POSE = { 'pelvis.flex': 6, 'spine_03.flex': -2, 'neck_01.flex': -2, 'head.flex': -5, 'lowerarm.flex': 84, 'upperarm.flex': -16, 'upperarm.abduct': 5, 'upperarm.rotate': -8,
  ...Object.fromEntries(FINGERS.flatMap((f) => [[`${f}_01.flex`, 34], [`${f}_02.flex`, 40], [`${f}_03.flex`, 22]])) };
const SAME_GOAL = 0.3; // druhé kliknutí dvojkliku nemusí být přesně tam, kde první (m)
const HEEL_SPEED = 60; // nejrychlejší návrat automaticky zvednuté paty (°/s)
const COM_AHEAD = 0.045; // těžiště stojícího člověka je kousek před kotníky
const FASTEST = 2; // rychlejší kroky už nohy nestíhají plynule
const smooth = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const rand = (a, b) => a + Math.random() * (b - a);
const other = (f) => (f === 'l' ? 'r' : 'l');
const sign = (f) => (f === 'l' ? 1 : -1);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // úhel v rozsahu −π až π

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
    this.running = new Spring(); // 1 = běží
    this.runSpeed = new Spring(); // rychlost běhu vůči délce nohou (m/s)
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
  get fit() { return `${this.rig.outerPadding ?? 0} ${this.rig.clothRadius ?? 0} ${!!this.rig.cuirass} ${this.rig.legRoom ?? 0}`; }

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

  // Kdo běží, za běhu jen změní směr.
  walkTo(x, z) {
    this.takeOver();
    if (this.move?.run && !this.move.stop) {
      this.queue = [];
      this.move.goal = { x, z };
      return;
    }
    this.stop();
    this.queue.push({ type: 'destination', x, z, goal: { x, z } });
  }

  // Kdo už na stejné místo jde, plynule přejde do běhu.
  runTo(x, z) {
    const near = (task) => task?.goal && !task.stop && Math.hypot(task.goal.x - x, task.goal.z - z) < SAME_GOAL;
    const task = this.own ? null : [this.move, ...this.queue].find(near);
    if (task) { task.run = true; return; }
    this.walkTo(x, z);
    if (this.queue[0]) this.queue[0].run = true;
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
    // Otočení před chůzí je součástí prvního kroku.
    if (next.type === 'turn' && this.queue[0]?.type === 'walk' && this.queue[0].dir > 0 && Math.abs(next.angle) <= TURN.most) {
      this.queue[0] = { ...this.queue[0], turn: next.angle };
      return;
    }
    if (def) this.gesture = { def, t: 0, left: next.count, tracks: this.compile(def.keys(next)) };
    else if (next.type === 'walk') this.startMove(this.walkSteps(next), { task: true, endless: !next.count && !next.to, speed: next.speed, goal: next.goal, run: next.run });
    else if (next.type === 'sidestep') this.startMove(this.sideSteps(next), { task: true });
    else if (next.type === 'turn') this.startMove(this.turnSteps(next), { task: true });
    else if (next.type === 'face') {
      const angle = radToDeg(wrap(next.yaw - this.center().yaw));
      if (Math.abs(angle) > 3) this.queue.unshift({ type: 'turn', angle });
    } else if (next.type === 'destination') {
      // Trasu počítáme až po dokončení kroků z předchozího příkazu.
      this.queue.unshift(...this.wayTo({ ...next, arrive: true }, this.center()));
    } else if (next.type === 'home') this.queue.unshift(...this.wayHome());
  }

  wayTo({ x, z, arrive = false, own = false, goal, run }, from) {
    if (Math.hypot(x - from.x, z - from.z) <= 0.12) return [];
    const quick = arrive && !own; // na kliknutí jde svižně, sama od sebe běžně
    const turn = radToDeg(wrap(Math.atan2(x - from.x, z - from.z) - from.yaw));
    return [{ type: 'walk', dir: 1, to: { x, z }, turn, arrive, speed: quick ? CLICK_SPEED : 1, goal, run }];
  }

  wayHome() {
    const { x, z, yaw } = this.home;
    const from = this.center();
    // Otočením na místě se postava posune kolem stojné nohy, dojde proto o kousek vedle.
    const aim = { x, z };
    for (let i = 0; i < 4; i++) {
      const came = Math.atan2(aim.x - from.x, aim.z - from.z);
      const angle = wrap(yaw - came);
      const end = this.swung({ ...aim, yaw: came }, angle > 0 ? 'l' : 'r', angle);
      aim.x += x - end.x;
      aim.z += z - end.z;
    }
    return [...this.wayTo({ ...aim, arrive: true, own: true }, from), { type: 'face', yaw }];
  }

  // --- kroky ---
  footAt({ x, z, yaw }, f, { width, toe, ahead = 0 }) {
    const s = sign(f);
    width = (width + (this.rig?.legRoom ?? 0)) * this.stride + this.build.stance;
    ahead *= this.stride;
    return { x: x + (Math.cos(yaw) * width + Math.sin(yaw) * ahead) * s, z: z + (Math.cos(yaw) * ahead - Math.sin(yaw) * width) * s, yaw, toe };
  }

  center(feet = this.feet) {
    return { x: (feet.l.x + feet.r.x) / 2, z: (feet.l.z + feet.r.z) / 2, yaw: (feet.l.yaw + feet.r.yaw) / 2 };
  }

  // Kde bude chodidlo, když se protočí na špičce do směru yaw.
  pivoted(foot, f, yaw, toe = foot.toe) {
    const { ballRel, restToe } = this.legs[f];
    const ball = (a, t) => ballRel.clone().applyAxisAngle(UP, a + sign(f) * degToRad(t) - restToe);
    const [from, to] = [ball(foot.yaw, foot.toe), ball(yaw, toe)];
    return { x: foot.x + from.x - to.x, z: foot.z + from.z - to.z, yaw, toe };
  }

  // Kam se dostane stojící tělo, když se otočí o angle (rad) na špičce nohy f.
  swung(at, f, angle, foot = this.footAt(at, f, IDLE_STANCE)) {
    const yaw = at.yaw + angle;
    const { x, z } = this.pivoted(foot, f, yaw, IDLE_STANCE.toe);
    const side = this.footAt({ x: 0, z: 0, yaw }, f, IDLE_STANCE);
    return { x: x - side.x, z: z - side.z, yaw };
  }

  // Generátory vydávají jednotlivé došlapy. Čtou se o krok napřed, aby tělo znalo směr dalšího pohybu.
  // pivot = směr, do kterého se během kroku protočí stojná noha, heading = kam se postava celkem otáčí (hlava a trup jdou napřed).
  // push/strike/pre = náklon chodidla ve ° při odrazu, při došlapu a před odrazem, gain = míra přenesení váhy.
  *walkSteps({ dir, count, to, arrive, turn = 0 }) {
    const c = this.center();
    const { yaw } = c;
    let f = this.load.x >= 0 ? 'r' : 'l'; // vykročí odlehčená noha
    const turning = Math.abs(turn) >= TURN.step;
    c.yaw += degToRad(turn);
    if (turning) {
      // Do zatáčky vykročí vnitřní noha a tělo se otočí kolem vnější.
      f = turn > 0 ? 'l' : 'r';
      const far = to ? smooth((Math.hypot(to.x - c.x, to.z - c.z) - 0.4) / 0.6) : 1;
      const start = { x: c.x, z: c.z, yaw };
      for (let i = 0; i < 4; i++) {
        const end = this.swung(start, other(f), c.yaw - yaw, this.feet[other(f)]);
        c.x = lerp(start.x, end.x, far);
        c.z = lerp(start.z, end.z, far);
        if (to) c.yaw += wrap(Math.atan2(to.x - c.x, to.z - c.z) - c.yaw);
      }
    }
    const angle = c.yaw - yaw;
    const part = Math.min(1, degToRad(TURN.first) / Math.abs(angle)); // díl otočení v prvním kroku
    const short = turning ? 1 - 0.4 * Math.min(1, Math.abs(angle) / 2) : 1; // první krok s otočením je kratší
    const dist = to && Math.hypot(to.x - c.x, to.z - c.z);
    if (to) count = Math.max(1, Math.ceil(dist / (0.58 * this.stride * this.manner.step) + (dist > 0.5 ? 1 - short : 0)));
    const single = count === 1;
    const step = to ? dist / count : (dir < 0 ? 0.45 : single ? 0.62 : 0.74) * LEG * this.stride * this.manner.step;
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
    // Nestejné kroky se upraví, aby daný počet ušel stejnou vzdálenost.
    const planned = count ? Array.from({ length: count }, (_, i) => ahead(i % 2 ? other(f) : f) * (i ? 1 : short)).reduce((a, b) => a + b, 0) : 0;
    const fix = count ? (count * step) / planned : 1;
    const walkStance = { width: WALK_STANCE.width + (style.width ?? 0), toe: WALK_STANCE.toe + (style.toe ?? 0) };
    const at = { ...c, yaw };
    const line = { x: c.x, z: c.z };
    let advance = step;
    let made = 0;
    while (made < (count ?? Infinity) && !this.move.stop) {
      if (this.move.run) {
        yield* this.runSteps({ ...line, yaw: made ? at.yaw : c.yaw }, f, made > 0 ? advance : 0);
        return;
      }
      advance = ahead(f) * fix * (made ? 1 : short);
      line.x += Math.sin(c.yaw) * advance * dir;
      line.z += Math.cos(c.yaw) * advance * dir;
      // Vrávorání vybočuje z přímky, ale nakonec dojde, kam mělo.
      const last = made + 1 === count;
      const sway = drunk && !last ? rand(-0.085, 0.085) * this.stride : 0;
      const x = line.x + Math.cos(c.yaw) * sway;
      const z = line.z - Math.sin(c.yaw) * sway;
      if (this.isBlocked(x, z, at.x, at.z)) {
        if (!made && turning) yield* this.turnSteps({ angle: radToDeg(angle) }); // dál to nejde, aspoň se tam otočí
        break;
      }
      // Otočení dokončí první, při velkém úhlu až druhý krok.
      const spin = turning && (made === 0 || (made === 1 && part < 1)) ? angle * (made ? 1 - part : part) : 0;
      const facing = turning && !made ? yaw + spin : c.yaw;
      Object.assign(at, { x, z, yaw: facing + (drunk && !last ? degToRad(rand(-5, 5)) : 0) });
      this.move.count = ++made;
      const stance = arrive && last ? IDLE_STANCE : drunk ? { width: rand(0.075, 0.115), toe: 11 } : walkStance;
      const shape = gaitOf(f, advance);
      if (spin) Object.assign(shape, { pivot: facing, spin, heading: c.yaw, time: Math.max(shape.time, 0.6 + 0.26 * Math.abs(spin)), strike: shape.strike * 0.4 });
      yield { f, ...this.footAt(at, f, stance), ...shape };
      f = other(f);
    }
    if (made) yield { f, ...this.footAt(at, f, IDLE_STANCE), ...gaitOf(f, advance), strike: 0, time: time * 1.1 };
  }

  // Kde je kotník proti kyčli (dopředu a nahoru) ve fázi běhového cyklu.
  runAnkle(phase, speed) {
    const { thigh, knee, pitch } = runLeg(phase, speed);
    const { calf, foot } = this.legs.l;
    const [upper, lower] = [calf.bone.position.length(), foot.bone.position.length()];
    const [a, b] = [degToRad(thigh), degToRad(thigh - knee)];
    return { ahead: upper * Math.sin(a) + lower * Math.sin(b), up: -upper * Math.cos(a) - lower * Math.cos(b), pitch };
  }

  // Kde je kotník proti místu došlapu, když je chodidlo nakloněné.
  ankleOver(pitch) {
    const { pos } = this.legs.l.target({ x: 0, y: 0, z: 0, yaw: 0, pitch });
    return { ahead: pos.z, up: pos.y };
  }

  // Běh k cíli this.move.goal. Cíl se může za běhu změnit: postava k němu zatočí a jen v ostré zatáčce zpomalí.
  // Tempo a styl chůze se běhu netýkají, potíže s chůzí a nálada ano.
  *runSteps(from, f, last) {
    const { trouble, mood } = this.manner;
    const { sore } = this;
    const full = RUN.length * this.stride * trouble.step;
    const pace = (this.build.pace ?? 1) * trouble.speed * mood.speed;
    const line = { ...from };
    let first = !last;
    last ||= 0.3 * full;
    const make = (length, stance = { width: 0.035, toe: 5 }) => {
      const power = clamp(length / (RUN.length * this.stride), 0, 1);
      const time = lerp(...RUN.time, power) * (sore ? (f === sore ? 1.1 : 0.9) : 1) / pace;
      const speed = (length / this.stride) / time;
      const strike = Math.min(0, runLeg(0, speed).pitch * RUN.strike);
      const push = Math.max(8, runLeg(toeOff(speed), speed).pitch);
      // Noha dopadne kousek před tělo a odrazí se, když je za ním. Zbytek kroku tělo letí.
      const land = this.runAnkle(0, speed).ahead - this.ankleOver(strike).ahead;
      const leave = this.runAnkle(toeOff(speed), speed).ahead - this.ankleOver(push).ahead;
      const flight = clamp(1 - (land - leave) / Math.max(length, 0.01), 0, 0.6);
      const step = { f, ...this.footAt(line, f, stance), run: true, first, flight, power, speed, time, push, strike, pre: push * 0.5, swing: 1, gain: 0.25,
        body: { x: line.x - Math.sin(line.yaw) * land, z: line.z - Math.cos(line.yaw) * land, yaw: line.yaw } };
      first = false;
      return step;
    };
    // Jak daleko je před postavou volno, nejvýš do vzdálenosti far.
    const clear = (far) => {
      for (let done = 0; done < far;) {
        const d = Math.min(done + 0.2, far);
        if (this.isBlocked(line.x + Math.sin(line.yaw) * d, line.z + Math.cos(line.yaw) * d, line.x, line.z)) return done;
        done = d;
      }
      return far;
    };
    let brake = null; // zbývající brzdné kroky
    for (let count = 0; count < 400; count++) {
      const { goal } = this.move;
      const dx = goal.x - line.x;
      const dz = goal.z - line.z;
      const left = Math.hypot(dx, dz);
      let length;
      if (!brake) {
        if (left < 0.02) break;
        const wanted = Math.atan2(dx, dz) - line.yaw;
        const off = Math.atan2(Math.sin(wanted), Math.cos(wanted));
        const most = degToRad(lerp(RUN.turn[1], RUN.turn[0], clamp((last / full - 0.4) / 0.6, 0, 1)));
        line.yaw += clamp(off, -most, most);
        const rest = Math.abs(off) - most; // co na tento krok nedotočí
        // Rozběh, plná rychlost a brzdění před cílem.
        const open = rest > 0.02 ? left : clear(Math.min(left, 3 * full));
        if (open < Math.min(left, 0.15)) break;
        const r = open / full;
        length = Math.min(full, last + 0.28 * full, r <= 0.5 ? open : open * lerp(0.7, 0.48, clamp((r - 0.5) / 1.6, 0, 1)));
        if (rest > 0.02) {
          length = Math.min(length, full * lerp(0.8, 0.38, clamp(rest / 1.2, 0, 1)));
          length = Math.max(Math.min(length, left * 0.5), last - 0.4 * full, 0);
          if (clear(length * 1.5) < length * 1.5) length = 0; // u kraje se otočí na místě
        }
        if (this.move.stop) brake = [0.6, 0.3].map((k) => k * last);
      }
      if (brake) {
        length = brake.shift();
        if (!length || clear(length) < length) break;
      }
      line.x += Math.sin(line.yaw) * length;
      line.z += Math.cos(line.yaw) * length;
      last = length;
      this.move.count++;
      this.effort = Math.min(1, this.effort + 0.035);
      yield make(length);
      f = other(f);
    }
    if (first) return;
    for (let i = 0; i < 2; i++, f = other(f)) yield { ...make(0, IDLE_STANCE), body: { ...line }, flight: 0, strike: 0, push: 14, time: 0.34 / pace };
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

  // Otočení na místě: vnitřní noha se protočí na špičce, vnější tělo jedním krokem obejde.
  *turnSteps({ angle }) {
    const parts = Math.max(1, Math.ceil(Math.abs(angle) / TURN.most - 0.01));
    const spin = degToRad(angle / parts);
    let c = this.center();
    let f = angle > 0 ? 'r' : 'l';
    let foot = this.feet[other(f)];
    const end = this.swung(c, other(f), spin, foot);
    if (this.isBlocked(end.x, end.z, c.x, c.z)) { // na té straně není místo
      f = other(f);
      foot = this.feet[other(f)];
    }
    for (let i = 0; i < parts && !this.move.stop; i++) {
      c = this.swung(c, other(f), spin, foot);
      foot = this.footAt(c, other(f), IDLE_STANCE);
      yield { f, ...this.footAt(c, f, IDLE_STANCE), pivot: c.yaw, around: true, spin, heading: c.yaw, time: 0.5 + 0.16 * Math.abs(spin), push: 16, strike: 0, gain: 0.8 };
    }
  }

  *restance(stance) {
    const c = this.center();
    for (const f of SIDES) yield { f, ...this.footAt(c, f, stance), time: 0.4, push: 10, strike: 0, gain: 0.6 };
  }

  // Menší postava dělá kratší, ale rychlejší kroky.
  nextStep(steps) {
    const step = steps.next().value;
    return step && { ...step, time: step.time * Math.sqrt(this.build.size) / (step.run ? 1 : this.move.speed) };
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
    m.start = m.takeoff ?? { ...this.feet[m.cur.f], fly: null }; // při běhu už noha letí od minulého kroku
    m.airborne = m.takeoff ? m.flown : 0;
    m.takeoff = null;
    m.lifted = null;
    const { x, z, yaw } = m.start;
    m.lift = (m.cur.lift ?? 1) * this.stride * (0.018 + 0.03 * Math.min(1, (Math.hypot(m.cur.x - x, m.cur.z - z) + Math.abs(m.cur.yaw - yaw) * 0.2) / 0.5));
    m.settle = this.feet[other(m.cur.f)].pitch; // noha, která právě došlápla
    const stand = other(m.cur.f);
    m.planted = { ...this.feet[stand] };
    const after = { ...this.feet, [m.cur.f]: m.cur };
    if (m.cur.pivot !== undefined) after[stand] = this.pivoted(m.planted, stand, m.cur.pivot, IDLE_STANCE.toe);
    m.to = m.cur.body ?? this.center(after);
    m.endSlope = { x: 0, z: 0, yaw: 0 };
    if (m.next) {
      const beyond = m.next.body ?? this.center({ ...after, [m.next.f]: m.next,
        ...(m.next.pivot !== undefined && { [other(m.next.f)]: this.pivoted(after[other(m.next.f)], other(m.next.f), m.next.pivot, IDLE_STANCE.toe) }) });
      const flow = m.next.f === m.cur.f ? 0.3 : 1; // když jde znovu tatáž noha, musí se mezitím odrazit ze země
      for (const k of ['x', 'z', 'yaw']) m.endSlope[k] = flow * (beyond[k] - m.from[k]) / (m.cur.time + m.next.time);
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
    if (s.run) this.runFeet(m, u);
    else this.walkFeet(m, u);

    // Tělo jede plynule mezi středy došlapů (Hermitova křivka).
    for (const key of ['x', 'z', 'yaw']) {
      this.body[key] = lerp(m.from[key], m.to[key], smooth(u))
        + T * (m.slope[key] * u * (1 - u) ** 2 - m.endSlope[key] * u * u * (1 - u));
    }
    if (s.around && u < 1) this.bodyAround(m, u);
    if (u < 1) return;
    m.from = m.to;
    m.slope = m.endSlope;
    m.t -= T;
    m.cur = m.next;
    if (m.cur) {
      m.next = this.nextStep(m.steps);
      this.beginStep();
      if (m.cur.run) this.updateMove(0); // zbytek času z minulého kroku: v běhu by bylo zaváhání vidět
    } else {
      this.move = null;
      this.stance = m.stance ?? IDLE_STANCE;
    }
  }

  walkFeet(m, u) {
    const s = m.cur;
    const swing = clamp((u - 0.2) / 0.8, 0, 1);
    const foot = this.feet[s.f];
    const stand = this.feet[other(s.f)];
    for (const key of ['x', 'z', 'yaw', 'toe']) foot[key] = lerp(m.start[key], s[key], smooth(swing));
    if (s.pivot !== undefined) this.pivotFeet(m, u, swing);
    foot.y = m.lift * Math.sin(Math.PI * swing) ** 2;
    foot.pitch = u < 0.2 ? lerp(m.start.pitch, s.push, smooth(u / 0.2))
      : s.push * (1 - smooth(swing * 1.5)) + s.strike * smooth((swing - 0.45) / 0.55);
    const lift = m.next?.f === other(s.f) ? (m.next.pre ?? 0) : 0;
    stand.pitch = u < 0.25 ? m.settle * (1 - smooth(u / 0.25)) : lift * smooth((u - 0.6) / 0.4);
    if (s.pivot !== undefined) stand.pitch = Math.max(stand.pitch, TURN.heel * Math.min(1, Math.abs(s.spin)) * smooth(u / 0.2) * smooth((1 - u) / 0.25));
  }

  // Otočení na místě: tělo obíhá kolem stojné nohy.
  bodyAround(m, u) {
    const { body } = this;
    const seen = (foot, at) => {
      const [dx, dz] = [foot.x - at.x, foot.z - at.z];
      return { side: dx * Math.cos(at.yaw) - dz * Math.sin(at.yaw), ahead: dx * Math.sin(at.yaw) + dz * Math.cos(at.yaw) };
    };
    const f = other(m.cur.f);
    const a = seen(m.planted, m.from);
    const b = seen(this.pivoted(m.planted, f, m.cur.pivot, IDLE_STANCE.toe), m.to);
    const side = lerp(a.side, b.side, smooth(u));
    const ahead = lerp(a.ahead, b.ahead, smooth(u));
    body.x = this.feet[f].x - Math.cos(body.yaw) * side - Math.sin(body.yaw) * ahead;
    body.z = this.feet[f].z + Math.sin(body.yaw) * side - Math.cos(body.yaw) * ahead;
  }

  // Stojná noha se točí na špičce s tělem, druhá ji obejde obloukem.
  pivotFeet(m, u, swing) {
    const s = m.cur;
    const f = other(s.f);
    const stand = this.feet[f];
    const foot = this.feet[s.f];
    const k = smooth((u - 0.08) / 0.87);
    Object.assign(stand, this.pivoted(m.planted, f, lerp(m.planted.yaw, s.pivot, k), lerp(m.planted.toe, IDLE_STANCE.toe, k)));
    const ball = this.legs[f].ballRel.clone().applyAxisAngle(UP, stand.yaw + sign(f) * degToRad(stand.toe) - this.legs[f].restToe);
    const [x, z] = [stand.x + ball.x, stand.z + ball.z];
    const polar = (at) => [Math.atan2(at.x - x, at.z - z), Math.hypot(at.x - x, at.z - z)];
    const [a, near] = polar(m.start);
    const [b, far] = polar(s);
    let sweep = wrap(b - a);
    if (sweep * s.spin < 0 && Math.abs(s.spin) + Math.abs(sweep) > Math.PI) sweep += 2 * Math.PI * Math.sign(s.spin);
    const go = smooth(swing);
    const at = a + sweep * go;
    foot.x = x + Math.sin(at) * lerp(near, far, go);
    foot.z = z + Math.cos(at) * lerp(near, far, go);
    foot.yaw = lerp(m.start.yaw, s.yaw, smooth((u - 0.15) / 0.75));
  }

  // Při běhu se stojná noha odrazí dřív, než druhá dopadne, a letí přes konec kroku až k dalšímu došlapu.
  runFeet(m, u) {
    const s = m.cur;
    const t = u * s.time;
    const foot = this.feet[s.f];
    const stand = this.feet[other(s.f)];
    // Dráhu letící nohy dopočítá place(), až bude známá poloha kyčle.
    const fly = (target, start, to, p) => { target.fly = { p: clamp(p, 0, 1), start, to, from: target.fly?.start === start ? target.fly.from : null }; };
    if (m.airborne) fly(foot, m.start, s, (m.airborne + t) / (m.airborne + s.time));
    else if (u < 0.2) foot.pitch = lerp(m.start.pitch, s.push, smooth(u / 0.2));
    else fly(foot, (m.lifted ??= { ...m.start, pitch: s.push }), s, (u - 0.2) / 0.8);
    if (u === 1) Object.assign(foot, { x: s.x, z: s.z, yaw: s.yaw, toe: s.toe, y: 0, pitch: s.strike, fly: null });

    const ground = 1 - (m.next ? s.flight : 0);
    if (u <= ground || !s.flight) {
      stand.pitch = u < 0.25 * ground ? m.settle * (1 - smooth(u / (0.25 * ground)))
        : m.next ? (s.flight ? m.next.push : m.next.pre) * smooth((u / ground - 0.4) / 0.6) : 0;
    } else {
      m.takeoff ??= { ...stand, y: 0, pitch: m.next.push, fly: null };
      m.flown = s.time * s.flight;
      fly(stand, m.takeoff, m.next, ((u - ground) * s.time) / (m.flown + m.next.time));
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
      add(`upperarm_${f}.flex`, -ahead * 62 * walk * (1 - this.running.x) * this.manner.swing);
      add(`lowerarm_${f}.flex`, (4 + clamp(-ahead * 32, -7, 13)) * walk * (1 - this.running.x));
      add('pelvis.turn', -ahead * 12 * sign(f) * walk);
      add('spine_03.turn', ahead * 18 * sign(f) * walk);
    }
    this.runArms(add);
    this.limpAndSway(add, t, load, walk);
    this.walkInStyle(add, load, walk);
    // Do otočky jde první hlava, za ní ramena a pak pánev s nohama.
    const { heading } = this.move?.cur ?? {};
    const ahead = heading === undefined ? null : radToDeg(heading - this.body.yaw);
    if (ahead !== null) for (const [ch, part] of [['spine_02', 6], ['spine_03', 9]]) add(`${ch}.turn`, clamp(ahead / 45, -1, 1) * part);
    out['look.turn'] = (ahead !== null ? clamp(ahead, -55, 55) : idle.turn * (1 - 0.6 * walk)) + noise.head(t + 9) * 2;
    out['look.tilt'] = idle.tilt + this.manner.look + noise.head(t + 70) * 1.5;
    out['root.load'] = idle.load;
    return out;
  }

  // Paže při běhu: ohnutý loket a práce v rameni proti nohám. Pružiny kloubů pohyb zpožďují, proto o kus napřed.
  runArms(add) {
    const { cur } = this.move ?? {};
    if (!cur?.run) return;
    for (const f of SIDES) {
      const swing = runArm(this.runPhase(f) + 0.16, this.runSpeed.x) * this.running.x * (0.6 + 0.4 * this.manner.swing);
      add(`upperarm_${f}.flex`, swing * 46);
      add(`lowerarm_${f}.flex`, swing * 14);
    }
  }

  // Fáze běhového cyklu nohy: 0 došlap, pak opora, odraz a let.
  runPhase(f) {
    const { cur, t } = this.move;
    const { fly } = this.feet[f];
    const leave = toeOff(this.runSpeed.x);
    if (fly) return lerp(leave, 1, fly.p);
    if (f === cur.f) return leave;
    const stance = clamp(t / (cur.time * (1 - cur.flight)), 0, 1);
    return leave * (cur.first ? lerp(0.45, 1, stance) : stance); // z místa se noha odráží rovnou zpod těla
  }

  walkInStyle(add, load, walk) {
    const { sway = 0, pose } = this.manner.style;
    if (walk < 0.001) return;
    const run = this.running.x;
    for (const [name, v] of Object.entries(RUN_POSE)) for (const ch of this.channels(name)) add(ch, v * run);
    walk *= 1 - run;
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
    this.rig.armsResting = this.arms ? Math.min(...SIDES.map((f) => this.holds[f].x)) : 0;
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
    // V plátech na nohou nebo po jejich svlečení si postava přešlápne do jiné šířky.
    const room = this.rig?.legRoom ?? 0;
    if (this.legRoom !== room) { if (this.legRoom !== undefined && !this.move) this.stance = null; this.legRoom = room; }
    this.liveOwnLife(dt);
    this.think();
    this.updateMove(dt);
    this.updateIdle(dt);
    this.updateHands(dt);
    const step = this.move?.cur;
    this.gait.to(step?.swing ?? 0, 6, dt);
    this.running.to(step?.run ? Math.min(1, step.power * 1.4) : 0, 9, dt);
    this.runSpeed.to(step?.run ? step.speed : 0, 10, dt);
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
      add(`upperarm_${f}.abduct`, (this.build.arms + (this.rig?.armRoom ?? 0)) * (1 - smooth(raised)) * (1 - this.holds[f].x));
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
    let half = Math.abs((this.feet.l.x - this.feet.r.x) * cos - (this.feet.l.z - this.feet.r.z) * sin) / 2;
    const { pivot, f: swinging } = this.move?.cur ?? {};
    if (pivot !== undefined) { // při otáčení tělo přejede nad stojnou nohu samo, víc se naklánět nemá
      const stand = this.feet[other(swinging)];
      half = clamp(((stand.x - body.x) * cos - (stand.z - body.z) * sin) * sign(other(swinging)), -half, half);
    }
    const still = 1 - this.gait.x;
    const side = this.load.x * this.loadGain.x * half + this.noise.swayX(this.time) * 0.005 * still;
    const ahead = COM_AHEAD * this.build.size + this.noise.swayZ(this.time) * 0.008 * still + Math.sin(degToRad(heel)) * 0.1 * this.build.size;
    const run = clamp(this.running.x * 1.6, 0, 1); // běžec není v rovnováze nad chodidly: tělo jen veze

    const rootQuat = new THREE.Quaternion().setFromAxisAngle(UP, body.yaw);
    const pelvisQuat = rootQuat.clone().multiply(this.pelvisRest.quat);
    for (const d of rig.joints.get('pelvis').dofs) {
      pelvisQuat.multiply(new THREE.Quaternion().setFromAxisAngle(d.axis, degToRad(rig.value(pose, 'pelvis', d) - d.rest)));
    }
    const pos = new THREE.Vector3(
      body.x + cos * side + (sin * ahead - (this.comOffset?.x.x ?? 0)) * (1 - run), 0,
      body.z - sin * side + (cos * ahead - (this.comOffset?.z.x ?? 0)) * (1 - run),
    );

    // Výška pánve: co nejvýš, kam nohy dosáhnou, minus podřep.
    let limit = Infinity;
    for (const f of SIDES) {
      if (this.feet[f].fly) continue;
      const leg = this.legs[f];
      const goal = this.footTarget(f, heel, 0);
      const hip = leg.hip(pos, pelvisQuat);
      const reach = leg.reach * 0.996;
      const rise = Math.sqrt(Math.max(0.01, reach ** 2 - (hip.x - goal.pos.x) ** 2 - (hip.z - goal.pos.z) ** 2));
      limit = Math.min(limit, goal.pos.y + rise - hip.y);
    }
    const planned = this.move?.cur.run ? this.runHeight() - this.legs.l.hip(new THREE.Vector3(), pelvisQuat).y - (drop + 0.012) * this.legs.l.reach : null;
    if (limit === Infinity) limit = planned;
    const want = limit - (drop + 0.014 * this.soft.x) * this.legs.l.reach;
    this.height ??= new Spring(want);
    pos.y = Math.min(limit, this.height.to(planned === null ? want : lerp(want, planned, run), 55, dt)) + air;
    for (const f of SIDES) if (this.feet[f].fly) this.flyFoot(f, pos, pelvisQuat);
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
      const lifted = foot.fly ? smooth(foot.fly.p / 0.3) * 1.5 : clamp((foot.y + air) / 0.05, 0, 1);
      pose.set(`ball_${f}.flex`, Math.max(0, this.footPitch(f, heel)) * (1 - 0.6 * lifted));
    }
    rig.root.quaternion.copy(rootQuat);
    rig.root.position.copy(this.pelvisRest.pos).applyQuaternion(rootQuat).negate().add(pos);
  }

  // Výška kyčlí při běhu: v opoře podle ohnutí stojné nohy, za letu po parabole mezi odrazem a došlapem.
  runHeight() {
    const { cur, t } = this.move;
    const speed = this.runSpeed.x;
    const hip = (phase, pitch) => this.ankleOver(pitch).up - this.runAnkle(phase, speed).up;
    const ground = cur.time * (1 - cur.flight);
    const stand = other(cur.f);
    if (t <= ground) return hip(this.runPhase(stand), this.feet[stand].pitch);
    const fall = cur.time - ground;
    const at = clamp(t - ground, 0, fall);
    return lerp(hip(toeOff(speed), this.move.next?.push ?? 0), hip(0, cur.strike), at / fall) + (GRAVITY / 2) * at * (fall - at);
  }

  // Letící noha se vůči kyčli hýbe podle měřeného cyklu. Na začátku navazuje na odraz, na konci na místo došlapu.
  flyFoot(f, pos, pelvisQuat) {
    const foot = this.feet[f];
    const { p, start, to } = foot.fly;
    const m = this.move;
    const speed = this.runSpeed.x;
    const hip = this.legs[f].hip(pos, pelvisQuat);
    const sin = Math.sin(this.body.yaw);
    const cos = Math.cos(this.body.yaw);
    // Poloha kotníku nad daným místem došlapu vůči kyčli: dopředu, do strany, nahoru.
    const seen = (at, pitch, h) => {
      const over = this.ankleOver(pitch);
      const [dx, dz] = [at.x - h.x, at.z - h.z];
      return { ahead: dx * sin + dz * cos + over.ahead, side: dx * cos - dz * sin, up: (at.y ?? 0) + over.up - h.y, pitch };
    };
    const curve = this.runAnkle(lerp(toeOff(speed), 1, p), speed);
    foot.fly.from ??= (() => {
      const s = seen(start, start.pitch, hip);
      return { side: s.side, ahead: s.ahead - curve.ahead, up: s.up - curve.up, pitch: s.pitch - curve.pitch };
    })();
    const { from } = foot.fly;
    const out = 1 - smooth(p / 0.45);
    const lane = -sign(f) * 0.045 * this.stride; // za letu jde noha skoro pod kyčlí, i když se tělo mezitím otočí
    const goal = { ahead: curve.ahead + from.ahead * out, side: lerp(lane, from.side, out), up: curve.up + from.up * out, pitch: curve.pitch + from.pitch * out };
    if (m.cur.f === f) {
      // Kde bude kyčel při došlapu.
      const rise = this.runHeight();
      const landing = { x: hip.x + m.to.x - this.body.x, z: hip.z + m.to.z - this.body.z, y: hip.y + this.ankleOver(to.strike).up - this.runAnkle(0, speed).up - rise };
      const s = seen(to, to.strike, landing);
      const end = this.runAnkle(1, speed);
      const near = smooth((p - 0.35) / 0.65);
      for (const key of ['ahead', 'up', 'pitch']) goal[key] += (s[key] - end[key]) * near;
      goal.side = lerp(goal.side, s.side, near);
    }
    // Kotník nesmí dál, než noha dosáhne: natažená noha se místo toho zvedne.
    const reach = this.legs[f].reach * 0.985;
    const flat = Math.min(Math.hypot(goal.ahead, goal.side), reach * 0.9);
    goal.up = Math.max(goal.up, -Math.sqrt(reach ** 2 - flat ** 2));
    const over = this.ankleOver(goal.pitch);
    const ahead = goal.ahead - over.ahead;
    foot.x = hip.x + sin * ahead + cos * goal.side;
    foot.z = hip.z + cos * ahead - sin * goal.side;
    foot.y = Math.max(0, hip.y + goal.up - over.up);
    foot.pitch = goal.pitch;
    for (const key of ['yaw', 'toe']) foot[key] = lerp(start[key], to[key], smooth(p));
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
