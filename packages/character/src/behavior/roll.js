// Kotoul: celá dráha se spočítá předem pro konkrétní postavu. Ze dřepu se tělo opře o ruce, odvalí se bez prokluzu
// po ramenou, zádech a hýždích a dopadne na chodidla. Kotoul vzad je tentýž pohyb pozpátku.
import * as THREE from 'three';

const { clamp, lerp, degToRad, radToDeg } = THREE.MathUtils;
const SIDES = ['l', 'r'];
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const RATE = 60; // vzorků za sekundu
const smooth = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const X = new THREE.Vector3(1, 0, 0);

// Čas (s) a úhly (°): turn = natočení pánve dopředu, spine = díl největšího ohnutí páteře, neck = krk s hlavou,
// ostatní jsou klouby obou stran. Nohy platí ve vzduchu a určují výšku pánve ve dřepu, na zemi se dopočítají.
const KEYS = [
  //  t    turn spine neck thigh knee foot  arm  elbow
  [0.00,   0, 0.00,  0,   0,   5,   0,   0,  14],
  [0.50,  44, 0.88, 10,  98, 106,  10,  95,  20],
  [0.78,  92, 1.00, 42,  92,  62, -20, 110,  45],
  [1.00, 158, 1.00, 45,  92,  58, -30, 105,  85],
  [1.22, 222, 1.00, 40, 112,  98, -20,  74,  88],
  [1.44, 280, 0.95, 34, 114, 122,   0,  62,  62],
  [1.62, 319, 0.95, 28, 106, 122,   4,  68,  40],
  [1.80, 340, 0.90, 14, 118, 128,  12,  84,  20],
  [1.98, 366, 0.66,  2, 112, 118,  12,  78,  20],
  [2.22, 378, 0.36,  0,  72,  72,   8,  45,  22],
  [2.70, 360, 0.00,  0,   0,   5,   0,   0,  14],
];
const T = Object.fromEntries(['turn', 'spine', 'neck', 'thigh', 'knee', 'foot', 'arm', 'elbow'].map((name, i) => [name, i + 1]));
export const ROLL_TIME = KEYS.at(-1)[0];
// Kotouly za sebou: kdy se dá první opustit (out) a kde v dráze začne další (from). V obou místech je tělo ve dřepu.
export const CHAIN = { ahead: { from: 0.36, out: 2.02 }, back: { from: 0.68, out: 2.32 }, join: 0.26 };
const HANDS = { from: 0.24, down: 0.56, hold: 0.96, off: 1.28 }; // kdy jdou ruce k zemi, kdy na ní leží a kdy ji pustí
const HEEL = 58; // zvednutí pat před odrazem (°)
const KNEE = 130; // nejvíc pokrčené koleno, když chodidlo stojí (°)
const HIP = 122; // kdy už kyčel nestíhá a chodidlo se musí odrazit (°)
const STRIDE = 0.07; // o kolik dál před tělo chodidla dopadnou, aby se na ně dalo zhoupnout (m)
const ON_BACK = 0.98; // od kdy tělo nesou záda
const SPINE = { spine_01: 25, spine_02: 22, spine_03: 18 };

// Hladká křivka klíčovými snímky, která mezi nimi nikde nepřekmitne.
function curve(index) {
  const n = KEYS.length;
  const at = (i) => KEYS[i][index];
  const step = (i) => KEYS[i + 1][0] - KEYS[i][0];
  const rise = (i) => (at(i + 1) - at(i)) / step(i);
  const slope = KEYS.map((_, i) => {
    if (!i || i === n - 1) return 0;
    const [a, b] = [rise(i - 1), rise(i)];
    if (a * b <= 0) return 0;
    const [u, v] = [2 * step(i) + step(i - 1), step(i) + 2 * step(i - 1)];
    return (u + v) / (u / a + v / b);
  });
  return (t) => {
    let i = 0;
    while (i < n - 2 && t > KEYS[i + 1][0]) i++;
    const h = step(i);
    const u = clamp((t - KEYS[i][0]) / h, 0, 1);
    return at(i) + h * u * slope[i] + u * u * (3 * (at(i + 1) - at(i)) - h * (2 * slope[i] + slope[i + 1])) + u ** 3 * (h * (slope[i] + slope[i + 1]) - 2 * (at(i + 1) - at(i)));
  };
}
const CURVES = Object.fromEntries(Object.entries(T).map(([name, i]) => [name, curve(i)]));

function poseAt(t) {
  const k = Object.fromEntries(Object.entries(CURVES).map(([name, f]) => [name, f(t)]));
  const pose = new Map();
  const both = (name, v) => SIDES.forEach((s) => pose.set(name.replace('.', `_${s}.`), v));
  for (const key of ['flex', 'side', 'turn']) for (const name of ['pelvis', ...Object.keys(SPINE), 'neck_01', 'head']) pose.set(`${name}.${key}`, 0);
  for (const [name, most] of Object.entries(SPINE)) pose.set(`${name}.flex`, most * k.spine);
  pose.set('neck_01.flex', k.neck * 0.45);
  pose.set('head.flex', k.neck * 0.55);
  both('clavicle.elevate', 0); both('clavicle.protract', 8 * smooth(t / 0.5) * smooth((ROLL_TIME - t) / 0.5));
  both('upperarm.flex', k.arm); both('upperarm.abduct', 10); both('upperarm.rotate', -6);
  both('lowerarm.flex', k.elbow);
  both('hand.rotate', -4); both('hand.flex', 4); both('hand.deviate', 2);
  both('thigh.flex', k.thigh); both('thigh.abduct', 7); both('thigh.rotate', 0);
  both('calf.flex', k.knee); both('foot.flex', k.foot); both('foot.invert', 0);
  return { pose, turn: k.turn };
}

// Plná trojice bodů na dlani určí její polohu i natočení.
const PALM = ['index_01', 'pinky_01'];

export class Roll {
  /** @type {import('../skeleton/rig.js').Rig} */ rig;
  /** @type {any} */ legs;
  /** @type {any} */ rest;
  /** @type {boolean} */ back;

  // legs: nohy z mozku, rest: poloha pánve v klidu, masses: podíly hmotnosti částí těla, ahead: o kolik je těžiště před kotníky.
  constructor(rig, { legs, rest, masses, ahead, back = false }) {
    Object.assign(this, { rig, legs, rest, back });
    const size = this.size = rig.build.size;
    this.inverse = rig.root.matrixWorld.clone();
    const samples = Array.from({ length: Math.round(ROLL_TIME * RATE) + 1 }, (_, i) => this.sample(i / RATE, masses));
    this.path(samples, ahead * size);
    this.plantHands(samples);
    this.samples = samples;
  }

  // Poloha kloubu vůči pánvi po natočení těla: x do strany, y nahoru, z dopředu.
  at(name, turn) {
    const p = new THREE.Vector3().setFromMatrixPosition(this.rig.joints.get(name).bone.matrixWorld).applyMatrix4(this.inverse);
    return p.sub(this.rest.pos).applyAxisAngle(X, turn);
  }

  sample(t, masses) {
    const { rig, size } = this;
    const { pose, turn: degrees } = poseAt(t);
    const turn = degToRad(degrees);
    rig.setBones(pose);
    this.inverse.copy(rig.root.matrixWorld).invert();
    const at = (name) => this.at(name, turn);
    const com = masses.reduce((sum, [m, a, b]) => sum + (m * (at(a).z + at(b).z)) / 2, 0);
    const value = (name, key) => rig.value(pose, name, rig.joints.get(name).dofs.find((d) => d.key === key));
    // Chodidla v ohnuté noze a jejich náklon (+ pata nahoru).
    const pitch = degrees - value('thigh_l', 'flex') + value('calf_l', 'flex') - value('foot_l', 'flex');
    const feet = Object.fromEntries(SIDES.map((f) => [f, { ankle: at(`foot_${f}`), pitch }]));
    return { t, pose, turn, com, feet, hips: at('thigh_l'), shoulder: at('upperarm_l'), balls: this.balls(at), size };
  }

  // Obrys zad: koule podél páteře od hýždí k zátylku, které se dotýkají povrchu.
  balls(at) {
    const { rig, size } = this;
    const pad = rig.outerPadding ?? 0;
    const rings = (rig.build.trunk ?? []).map(({ name, back }) => ({ p: at(name), r: (back + pad) * size }));
    if (!rings.length) for (const [name, back] of /** @type {[string, number][]} */ ([['pelvis', 0.072], ['spine_01', 0.036], ['spine_02', 0.04], ['spine_03', 0.06]])) rings.push({ p: at(name), r: (back + pad) * size });
    const neck = at('neck_01');
    const [low, next] = rings;
    const seat = low.p.clone().sub(next.p).setLength(0.04 * size).add(low.p);
    low.r -= 0.02 * size; // u křížové kosti jsou záda plochá, dotýkají se až hýždě
    const chain = [{ p: seat, r: low.r * 1.05 }, ...rings, { p: neck, r: 0.055 * size }];
    const head = at('head');
    chain.push({ p: head.clone().add(head.clone().sub(neck).setLength(0.075 * size)), r: 0.1 * size });
    return chain.slice(1).flatMap((b, i) => [0, 1, 2, 3].map((k) => ({ p: chain[i].p.clone().lerp(b.p, k / 4), r: lerp(chain[i].r, b.r, k / 4) }))).concat(chain.at(-1));
  }

  // Dráha pánve: s = dopředu od místa, kde postava začala, y = výška.
  path(samples, ahead) {
    const { size } = this;
    const [leg] = [this.legs.l];
    const over = (pitch) => leg.target({ x: 0, y: 0, z: 0, yaw: 0, pitch }).pos;
    const index = (t) => Math.round(t * RATE);
    // Výška, ve které se nejnižší místo zad dotýká podlahy, a kde to místo je. Blízké dotyky se prolnou.
    for (const sample of samples) {
      const lows = sample.balls.map(({ p, r }) => r - p.y);
      const y = Math.max(...lows);
      const w = lows.map((low) => Math.exp((low - y) / (0.006 * size)));
      const sum = w.reduce((a, b) => a + b, 0);
      sample.lying = y;
      sample.contact = w.map((a) => a / sum);
      const foot = sample.feet.l;
      sample.standing = over(foot.pitch > 180 ? foot.pitch - 360 : foot.pitch).y - foot.ankle.y;
      sample.heel = HEEL * smooth((sample.t - 0.12) / 0.45);
      sample.balance = ahead - sample.com + (sample.t < 1 ? 0.1 * size * Math.sin(degToRad(sample.heel)) : 0);
    }
    // Ruce leží kousek před rameny, za nimi se země dotknou ramena.
    const reach = samples[index(HANDS.down)];
    this.hand = { s: reach.balance + reach.shoulder.z + 0.06 * size, x: Math.abs(reach.shoulder.x) + 0.03 * size };
    const first = index(ON_BACK);
    const nape = samples[first];
    let s = this.hand.s + 0.03 * size - nape.contact.reduce((sum, w, i) => sum + w * nape.balls[i].p.z, 0);
    for (let i = first; i < samples.length; i++) {
      const now = samples[i];
      if (i > first) {
        // Bod na zemi stojí, tělo se přes něj odvalí.
        const last = samples[i - 1];
        s += last.contact.reduce((sum, w, k) => sum + w * (last.balls[k].p.z - now.balls[k].p.z + now.balls[k].r * (now.turn - last.turn)), 0);
      }
      now.rolled = s;
    }
    // Mezi dřepem a dotykem ramen nese tělo váhu ruce: hladký oblouk se stejnou rychlostí na obou koncích.
    const from = index(0.46);
    const speed = (i, key) => (samples[i + 1][key] - samples[i - 1][key]) * RATE / 2;
    const bridge = (key, a, b) => {
      const time = (first - from) / RATE;
      const [p, q, v] = [samples[from][a], samples[first][b], (samples[first + 1][b] - samples[first][b]) * RATE];
      const u0 = speed(from, a);
      for (let i = from; i <= first; i++) {
        const u = (i - from) / (first - from);
        samples[i][key] = p + time * u * u0 + u * u * (3 * (q - p) - time * (2 * u0 + v)) + u ** 3 * (time * (u0 + v) - 2 * (q - p));
      }
    };
    for (let i = 0; i < from; i++) Object.assign(samples[i], { s: samples[i].balance, y: samples[i].standing });
    bridge('s', 'balance', 'rolled');
    bridge('y', 'standing', 'lying');
    // Boky se při odrazu zvednou nad ruce.
    for (let i = from; i <= first; i++) samples[i].y = Math.max(samples[i].y + 0.09 * size * Math.sin(Math.PI * ((i - from) / (first - from)) ** 1.4) ** 2, samples[i].lying);
    // Dopad: chodidlo ohnuté nohy se poprvé dotkne podlahy.
    // Se špičkou nahoru se jako první opře pata: o kolik musí být bříško chodidla nad zemí.
    const sole = leg.ballRel.clone().setY(0).distanceTo(leg.heelRel.clone().setY(0));
    const heelRoom = (pitch) => (pitch > 180 ? sole * Math.max(0, Math.sin(degToRad(360 - pitch))) : 0);
    const under = (sample, foot, y, pitch) => { const a = over(pitch); return { s: foot.ankle.z - a.z, y: y + foot.ankle.y - a.y }; };
    let landing = index(1.4);
    while (landing < index(1.85) && under(samples[landing], samples[landing].feet.l, samples[landing].lying, samples[landing].feet.l.pitch).y > heelRoom(samples[landing].feet.l.pitch) + 0.004) landing++;
    const land = samples[landing];
    this.landing = landing / RATE;
    this.length = land.rolled + under(land, land.feet.l, land.lying, land.feet.l.pitch).s + STRIDE * size;
    for (let i = first; i < samples.length; i++) {
      const now = samples[i];
      const up = smooth((now.t - this.landing) / 0.4); // chodidla přebírají váhu
      now.s = lerp(now.rolled, this.length + now.balance, up);
      now.y = Math.max(now.lying, lerp(now.lying, now.standing, up));
    }
    // Pokrčená noha má svou nejkratší délku, blíž k chodidlu pánev neklesne.
    const [upper, lower] = [leg.calf.bone.position.length(), leg.foot.bone.position.length()];
    const least = Math.sqrt(upper ** 2 + lower ** 2 + 2 * upper * lower * Math.cos(degToRad(KNEE)));
    for (const now of samples) {
      if (now.t > 0.7 && now.t < this.landing) continue;
      const ankle = over(now.t < 1 ? now.heel : 0);
      const away = now.s + now.hips.z - ankle.z - (now.t < 1 ? 0 : this.length);
      if (Math.abs(away) < least) now.y = Math.max(now.y, ankle.y + Math.sqrt(least ** 2 - away ** 2) - now.hips.y);
    }
    // Vyhlazení, aby se pánev při střídání dotyků netrhla.
    for (const key of ['s', 'y']) for (let pass = 0; pass < 16; pass++) {
      const old = samples.map((a) => a[key]);
      for (let i = 1; i < old.length - 1; i++) samples[i][key] = old[i] / 2 + (old[i - 1] + old[i + 1]) / 4;
    }
    // Odraz: chodidlo stojí, dokud na něj noha dosáhne.
    const far = (sample) => { const a = over(sample.heel); return Math.hypot(sample.s + sample.hips.z - a.z, sample.y + sample.hips.y - a.y); };
    // Kolik by se přitom musela ohnout kyčel.
    const bent = (sample) => {
      const a = over(sample.heel);
      const [z, y] = [a.z - sample.s - sample.hips.z, a.y - sample.y - sample.hips.y];
      const d = Math.hypot(z, y);
      return radToDeg(sample.turn + Math.atan2(z, -y) + Math.acos(clamp((upper ** 2 + d ** 2 - lower ** 2) / (2 * upper * d), -1, 1)));
    };
    let off = index(0.7);
    while (off < first && far(samples[off]) < leg.reach * 0.93 && bent(samples[off]) < HIP) off++;
    this.leaving = off / RATE;
    for (const now of samples) {
      const start = 1 - smooth((now.t - this.leaving + 0.04) / 0.2);
      const end = smooth((now.t - this.landing + 0.12) / 0.12);
      now.held = { start, end };
      // Pokrčená noha dopadne špičkou rovně dopředu, vytočí ji až při vstávání.
      now.toe = start + smooth((now.t - 1.95) / 0.55);
      for (const foot of Object.values(now.feet)) {
        const pitch = foot.pitch * (1 - start) * (1 - end) + now.heel * start + 360 * end;
        const free = under(now, foot, now.y, pitch);
        Object.assign(foot, { pitch, s: now.s + free.s, x: Math.abs(now.hips.x) * Math.sign(foot.ankle.x), y: heelRoom(pitch) + Math.max(0, free.y - heelRoom(pitch)) * (1 - start) * (1 - end) + 0.016 * size * start * now.heel / HEEL });
      }
    }
  }

  // Dlaně drží na jednom místě podlahy, paže se k nim dopočítají.
  plantHands(samples) {
    const { rig, size } = this;
    for (const side of SIDES) {
      const sign = side === 'l' ? 1 : -1;
      const hand = rig.joints.get(`hand_${side}`).bone;
      const chain = ['upperarm', 'lowerarm', 'hand'].map((n) => ({ name: `${n}_${side}`, ...rig.joints.get(`${n}_${side}`) }));
      const dofs = chain.flatMap(({ name, dofs: list }) => list.map((d) => ({ d, ch: `${name}.${d.key}` })));
      const marks = PALM.map((n) => rig.joints.get(`${n}_${side}`).bone.position);
      const along = marks[0].clone().add(marks[1]).multiplyScalar(0.5).length();
      const wide = marks[0].distanceTo(marks[1]) / 2;
      let last = null;
      for (const now of samples) {
        const w = smooth((now.t - HANDS.from) / (HANDS.down - HANDS.from)) * (1 - smooth((now.t - HANDS.hold - 0.08) / (HANDS.off - HANDS.hold - 0.08)));
        now.hands = w;
        if (!w) { last = null; continue; }
        rig.setBones(now.pose);
        const inverse = rig.root.matrixWorld.clone().invert();
        const parent = inverse.multiply(chain[0].bone.parent.matrixWorld);
        const back = new THREE.Vector3(0, now.y, now.s);
        const toBody = (v) => v.sub(back).applyAxisAngle(X, -now.turn).add(this.rest.pos);
        const { s, x } = this.hand;
        const lift = 0.24 * size * smooth((now.t - HANDS.hold) / (HANDS.off - HANDS.hold)); // pouští se nahoru, ne skrz podlahu
        // Zápěstí, kloub ukazováku a malíku. Špičky prstů míří trochu dovnitř.
        const floor = [[0, 0.062 * size, 0], [-wide, 0.026 * size, along], [wide, 0.026 * size, along]]
          .map(([a, y, z]) => toBody(new THREE.Vector3((x + a - z * 0.15) * sign, y + lift, s + z)));
        const angles = dofs.map(({ d, ch }) => last?.get(ch) ?? rig.value(now.pose, ch.split('.')[0], d));
        const solve = () => {
          const m = parent.clone();
          const axes = [];
          const local = new THREE.Matrix4();
          let k = 0;
          for (const { bone, rest, dofs: list } of chain) {
            m.multiply(local.makeTranslation(bone.position));
            const q = new THREE.Quaternion().setFromRotationMatrix(m).multiply(rest);
            const p = new THREE.Vector3().setFromMatrixPosition(m);
            for (const d of list) {
              axes.push({ axis: d.axis.clone().applyQuaternion(q), p });
              q.multiply(new THREE.Quaternion().setFromAxisAngle(d.axis, degToRad(angles[k++] - d.rest)));
            }
            m.compose(p, q, new THREE.Vector3(1, 1, 1));
          }
          return { axes, points: [new THREE.Vector3().setFromMatrixPosition(m), ...marks.map((v) => v.clone().applyMatrix4(m))] };
        };
        for (let round = 0; round < 40; round++) {
          const { axes, points } = solve();
          for (let j = dofs.length - 1; j >= 0; j--) {
            // Jeden kloub po druhém se natočí tak, aby dlaň seděla co nejlépe.
            const { axis, p } = axes[j];
            let up = 0;
            let down = 1e-5;
            points.forEach((point, i) => {
              const push = axis.clone().cross(point.clone().sub(p));
              const weight = i ? 0.5 : 1;
              up += weight * push.dot(floor[i].clone().sub(point));
              down += weight * push.lengthSq();
            });
            const { d } = dofs[j];
            const before = angles[j];
            angles[j] = clamp(before + clamp(radToDeg(up / down), -12, 12) * 0.9, d.min, d.max);
            const turn = degToRad(angles[j] - before);
            for (const point of points) point.sub(p).applyAxisAngle(axis, turn).add(p);
          }
        }
        last = new Map(dofs.map(({ ch }, i) => [ch, angles[i]]));
        dofs.forEach(({ d, ch }, i) => now.pose.set(ch, lerp(rig.value(now.pose, ch.split('.')[0], d), angles[i], w)));
      }
      for (const now of samples) for (const f of FINGERS) for (const [k, free, flat] of [[1, 24, -4], [2, 28, 6], [3, 16, 4]]) now.pose.set(`${f}_0${k}_${side}.flex`, lerp(free, flat, now.hands));
    }
  }

  // Snímek v čase t (s) od začátku. Kotoul vzad jde po téže dráze opačně.
  read(t) {
    const at = clamp(this.back ? ROLL_TIME - t : t, 0, ROLL_TIME) * RATE;
    const i = Math.min(Math.floor(at), this.samples.length - 2);
    const u = at - i;
    const [a, b] = [this.samples[i], this.samples[i + 1]];
    const mix = (x, y) => lerp(x, y, u);
    const s = this.back ? -this.length : 0;
    const feet = {};
    for (const f of SIDES) feet[f] = Object.fromEntries(['s', 'x', 'y', 'pitch'].map((k) => [k, mix(a.feet[f][k], b.feet[f][k]) + (k === 's' ? s : 0)]));
    const held = [mix(a.held.start, b.held.start), mix(a.held.end, b.held.end)];
    if (this.back) held.reverse();
    return { pose: new Map([...a.pose].map(([ch, v]) => [ch, mix(v, b.pose.get(ch))])), turn: radToDeg(mix(a.turn, b.turn)), s: mix(a.s, b.s) + s, y: mix(a.y, b.y), feet, start: held[0], end: held[1], hands: mix(a.hands, b.hands), toe: mix(a.toe, b.toe) };
  }

  // O kolik se postava posune (záporné = dozadu).
  get distance() { return this.back ? -this.length : this.length; }
}
