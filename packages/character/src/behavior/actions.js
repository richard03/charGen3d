// Pohyby zadané klíčovými snímky: [čas v s, { kanál: hodnota }]. Kanál, který ve snímku chybí, patří
// klidovému chování. „kloub.osa“ bez _l/_r platí pro obě strany, úhly jsou anatomické stupně.
// Zvláštní kanály: root.drop (snížení pánve jako podíl délky nohy), root.heel (zvednutí pat ve °),
// root.load (přenesení váhy, 1 = levá noha), look.turn / look.tilt (pohled).
// Nohy se nezadávají, dopočítají se samy podle polohy pánve a chodidel.
import { POSES } from './poses.js';

const curl = (a, b, c, side = '') => Object.fromEntries(['index', 'middle', 'ring', 'pinky'].flatMap((f) => [
  [`${f}_01${side}.flex`, a], [`${f}_02${side}.flex`, b], [`${f}_03${side}.flex`, c],
]));
const spread = (index, ring, pinky, side = '') => ({
  [`index_01${side}.spread`]: index, [`ring_01${side}.spread`]: ring, [`pinky_01${side}.spread`]: pinky,
});
const thumb = (palmar, a, b, c, side = '') => ({
  [`thumb_01${side}.palmar`]: palmar, [`thumb_01${side}.flex`]: a, [`thumb_02${side}.flex`]: b, [`thumb_03${side}.flex`]: c,
});
const openHand = (side = '') => ({ ...curl(5, 7, 4, side), ...spread(3, 3, 7, side), ...thumb(-12, 5, 5, 0, side) });
const FIST = Object.fromEntries(Object.entries(POSES['Pěsti']).flatMap(([joint, dofs]) => Object.entries(dofs).map(([key, v]) => [`${joint}.${key}`, v])));
const calm = { 'look.turn': 0, 'look.tilt': 0, 'root.load': 0 };
const sideName = (side) => (side > 0 ? '_l' : '_r');

// upper: jde dělat i za chůze. finish: nejde přerušit uprostřed. effort: jak moc postavu zadýchá.
// stance: potřebný postoj, width = půlka rozkročení (m), toe = vytočení špiček (°), ahead = o kolik je levá noha vpředu (m).
// speed: rychlost, s jakou tělo sleduje snímky (výchozí kolem 14, vyšší = prudší pohyb).
export const ACTIONS = {
  squat: {
    effort: 0.14,
    stance: { width: 0.16, toe: 22 },
    keys: () => {
      const down = { ...calm, 'root.drop': 0.47, 'pelvis.flex': 34, 'spine_01.flex': 4, 'spine_02.flex': 2, 'spine_03.flex': -2,
        'neck_01.flex': -10, 'head.flex': -12, 'upperarm.flex': 88, 'upperarm.abduct': 6, 'upperarm.rotate': 0,
        'lowerarm.flex': 12, ...curl(8, 10, 6) };
      return [[0, calm], [0.95, down], [1.2, { ...down, 'root.drop': 0.48 }], [2.05, calm], [2.3, {}]];
    },
  },
  jump: {
    effort: 0.12,
    finish: true,
    air: { start: 0.82, height: 0.26 },
    keys: () => {
      const crouch = { ...calm, 'root.drop': 0.2, 'pelvis.flex': 30, 'spine_02.flex': 8, 'head.flex': -14, 'upperarm.flex': -42, 'lowerarm.flex': 22 };
      const fly = { ...calm, 'root.drop': 0, 'root.heel': 42, 'pelvis.flex': 2, 'upperarm.flex': 105, 'upperarm.abduct': 14, 'lowerarm.flex': 35 };
      const land = { ...calm, 'root.drop': 0.17, 'root.heel': 0, 'pelvis.flex': 24, 'spine_02.flex': 8, 'head.flex': -8,
        'upperarm.flex': 28, 'upperarm.abduct': 18, 'lowerarm.flex': 40 };
      return [[0, {}], [0.5, crouch], [0.74, fly], [1.16, { ...fly, 'root.heel': 26 }], [1.42, land], [2.05, calm], [2.3, {}]];
    },
  },
  box: {
    effort: 0.2,
    speed: 30,
    stance: { width: 0.13, toe: 20, ahead: 0.16 },
    keys: () => {
      // Kryt: pěsti u brady, lokty u těla, brada dolů.
      const guard = { ...calm, ...FIST, 'root.drop': 0.06, 'pelvis.turn': -14, 'pelvis.flex': 6, 'spine_02.turn': -4, 'spine_03.turn': -6, 'spine_03.flex': 10,
        'neck_01.turn': 12, 'head.turn': 12, 'head.flex': 6, 'clavicle.elevate': 6, 'clavicle.protract': 8,
        'upperarm.flex': 46, 'upperarm.abduct': 10, 'upperarm.rotate': -20, 'upperarm_l.rotate': -6, 'lowerarm.flex': 126,
        'hand.rotate': 35, 'hand.flex': 0, 'hand.deviate': 0 };
      const low = { ...guard, 'root.drop': 0.085 };
      const punch = (s) => ({ [`clavicle${s}.protract`]: 20, [`clavicle${s}.elevate`]: 10, [`upperarm${s}.flex`]: 98, [`upperarm${s}.abduct`]: 44, // trup se vytáčí, paže míří rovně před sebe
       
        [`upperarm${s}.rotate`]: -20, [`lowerarm${s}.flex`]: 8, [`hand${s}.rotate`]: -75 });
      const jab = { ...guard, ...punch('_l'), 'root.load': 0.5, 'pelvis.turn': -20, 'spine_02.turn': -8, 'spine_03.turn': -14, 'neck_01.turn': 20, 'head.turn': 22 };
      const cross = { ...guard, ...punch('_r'), 'root.load': 0.8, 'pelvis.turn': 26, 'spine_02.turn': 8, 'spine_03.turn': 17, 'neck_01.turn': -22, 'head.turn': -28 };
      return [[0, {}], [0.45, guard], [0.8, low], [1, jab], [1.06, jab], [1.28, guard], [1.5, low], [1.7, jab], [1.75, jab],
        [1.97, cross], [2.04, cross], [2.35, guard], [2.65, low], [2.85, jab], [2.9, jab], [3.12, cross], [3.2, cross], [3.5, guard], [3.9, guard], [4.5, {}]];
    },
  },
  wave: {
    upper: true,
    keys: ({ side }) => {
      const s = sideName(side || -1);
      const up = (swing) => ({ [`clavicle${s}.elevate`]: 10, [`upperarm${s}.flex`]: -4, [`upperarm${s}.abduct`]: 82, [`upperarm${s}.rotate`]: 78,
        [`lowerarm${s}.flex`]: 98 + swing, [`hand${s}.rotate`]: 0, [`hand${s}.flex`]: 0, [`hand${s}.deviate`]: -swing * 0.5,
        ...openHand(s), 'look.turn': 0, 'look.tilt': -3, 'spine_02.side': side > 0 ? 3 : -3 });
      return [[0, {}], [0.55, up(0)], [0.8, up(20)], [1.05, up(-16)], [1.3, up(20)], [1.55, up(-16)], [1.8, up(18)], [2.05, up(-6)], [2.7, {}]];
    },
  },
  bow: {
    keys: () => {
      const down = { ...calm, 'pelvis.flex': 32, 'spine_01.flex': 12, 'spine_02.flex': 10, 'spine_03.flex': 8, 'neck_01.flex': 8, 'head.flex': 10,
        'upperarm.flex': 26, 'upperarm.abduct': 8, 'lowerarm.flex': 14 };
      return [[0, calm], [0.95, down], [1.6, down], [2.6, calm], [2.8, {}]];
    },
  },
  forwardBend: {
    effort: 0.05,
    keys: () => {
      const down = { ...calm, 'pelvis.flex': 66, 'spine_01.flex': 22, 'spine_02.flex': 20, 'spine_03.flex': 16, 'neck_01.flex': 12, 'head.flex': 12,
        'upperarm.flex': 112, 'upperarm.abduct': 5, 'lowerarm.flex': 6, 'root.drop': 0.015, ...curl(8, 10, 8) };
      return [[0, calm], [1.5, down], [2.6, down], [4.2, calm], [4.5, {}]];
    },
  },
  sideBend: {
    keys: ({ side }) => {
      const near = sideName(side);
      const far = sideName(-side);
      const k = -side; // kladný úklon míří doprava
      const bend = { ...calm, 'pelvis.side': 3 * k, 'spine_01.side': 9 * k, 'spine_02.side': 9 * k, 'spine_03.side': 9 * k,
        'neck_01.side': 6 * k, 'head.side': 5 * k, [`clavicle${far}.elevate`]: 24, [`upperarm${far}.abduct`]: 128,
        [`upperarm${far}.rotate`]: 40, [`lowerarm${far}.flex`]: 30, [`upperarm${near}.abduct`]: 14 };
      return [[0, calm], [1.1, bend], [2, bend], [3, calm], [3.2, {}]];
    },
  },
  nod: {
    upper: true,
    keys: () => {
      const n = (a) => ({ 'look.turn': 0, 'head.flex': a, 'neck_01.flex': a * 0.35 });
      return [[0, {}], [0.26, n(17)], [0.5, n(-4)], [0.76, n(14)], [1, n(-2)], [1.3, {}]];
    },
  },
  shakeHead: {
    upper: true,
    keys: () => {
      const n = (a) => ({ 'look.turn': a, 'look.tilt': 4 });
      return [[0, {}], [0.28, n(34)], [0.62, n(-34)], [0.96, n(30)], [1.3, n(-22)], [1.7, {}]];
    },
  },
  shrug: {
    upper: true,
    keys: () => {
      const up = { 'clavicle.elevate': 27, 'upperarm.abduct': 16, 'upperarm.flex': 14, 'upperarm.rotate': 38, 'lowerarm.flex': 62,
        'hand.rotate': 62, 'hand.flex': -22, 'head.side': 9, 'look.turn': 0, ...openHand() };
      return [[0, {}], [0.45, up], [1.15, up], [1.75, {}]];
    },
  },
  lookAround: {
    upper: true,
    keys: () => {
      const at = (turn, tilt) => ({ 'look.turn': turn, 'look.tilt': tilt, 'spine_02.turn': turn * 0.08 });
      return [[0, {}], [0.7, at(72, 0)], [1.5, at(66, 6)], [2.5, at(-72, 0)], [3.4, at(-64, -6)], [4.2, {}]];
    },
  },
  stretch: {
    keys: () => {
      const up = { ...calm, 'root.heel': 22, 'clavicle.elevate': 28, 'upperarm.flex': -8, 'upperarm.abduct': 125, 'upperarm.rotate': 30,
        'lowerarm.flex': 22, 'hand.flex': -25, 'spine_01.flex': -5, 'spine_02.flex': -6, 'spine_03.flex': -8, 'look.tilt': -26, ...openHand() };
      return [[0, calm], [1.3, up], [2.5, up], [3.6, calm], [3.9, {}]];
    },
  },
  armsUp: {
    upper: true,
    keys: () => {
      const up = { 'clavicle.elevate': 26, 'upperarm.flex': -6, 'upperarm.abduct': 126, 'upperarm.rotate': 30, 'lowerarm.flex': 14, ...openHand() };
      return [[0, {}], [0.8, up], [2.2, up], [3.1, {}]];
    },
  },
  armsOut: {
    upper: true,
    keys: () => {
      const out = { 'clavicle.elevate': 6, 'upperarm.flex': 0, 'upperarm.abduct': 88, 'upperarm.rotate': 0, 'lowerarm.flex': 4, 'hand.flex': 0, ...curl(4, 5, 3) };
      return [[0, {}], [0.75, out], [2, out], [2.8, {}]];
    },
  },
  armsForward: {
    upper: true,
    keys: () => {
      const out = { 'upperarm.flex': 88, 'upperarm.abduct': 4, 'upperarm.rotate': 0, 'lowerarm.flex': 4, 'hand.flex': 0, ...curl(4, 5, 3) };
      return [[0, {}], [0.75, out], [2, out], [2.8, {}]];
    },
  },
  tiptoe: {
    keys: () => {
      const up = { ...calm, 'root.heel': 34, 'upperarm.abduct': 22, 'lowerarm.flex': 10 };
      return [[0, calm], [0.7, up], [2.2, up], [3, calm], [3.2, {}]];
    },
  },
};

// Drobné pohyby jedné ruky v klidu. Hodnoty se přičítají k uvolněnému postoji, u je průběh 0–1,
// k náběh a doznění 0–1. Jména kloubů jsou bez strany.
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const bump = (u, from, to) => (u <= from || u >= to ? 0 : Math.sin((Math.PI * (u - from)) / (to - from)) ** 2);
const eachFinger = (fn) => Object.assign({}, ...FINGERS.map((f, i) => {
  const a = fn(i);
  return { [`${f}_01.flex`]: a * 0.8, [`${f}_02.flex`]: a, [`${f}_03.flex`]: a * 0.5 };
}));
export const FIDGETS = [
  // volné sevření ruky a povolení
  { time: [1.6, 2.8], pose: (u, k) => ({ ...eachFinger((i) => k * (36 + i * 5)), 'thumb_01.flex': 8 * k, 'thumb_02.flex': 18 * k, 'thumb_03.flex': 14 * k }) },
  // prsty se postupně pokrčí jeden po druhém
  { time: [1.2, 2], pose: (u) => ({ ...eachFinger((i) => 30 * bump(u, 0.6 - i * 0.2, 1 - i * 0.2)), 'hand.flex': 3 * bump(u, 0, 1) }) },
  // palec přejíždí po ukazováku
  { time: [1.8, 3], pose: (u, k) => ({ 'index_01.flex': 12 * k, 'index_02.flex': 16 * k, 'thumb_01.flex': (8 + 8 * Math.sin(u * 19)) * k,
    'thumb_02.flex': (14 + 12 * Math.sin(u * 19)) * k, 'thumb_03.flex': 10 * k }) },
  // protočení zápěstí
  { time: [1.8, 2.8], pose: (u, k) => ({ 'hand.flex': 16 * Math.sin(u * 12.6) * k, 'hand.deviate': 9 * Math.cos(u * 12.6) * k, 'hand.rotate': -14 * k,
    'lowerarm.flex': 9 * k, ...eachFinger(() => 10 * k) }) },
  // natažení prstů
  { time: [1.4, 2.2], pose: (u, k) => ({ ...eachFinger(() => -17 * k), 'index_01.spread': 10 * k, 'ring_01.spread': 8 * k, 'pinky_01.spread': 15 * k,
    'thumb_01.palmar': 12 * k, 'hand.flex': -10 * k }) },
  // ruka se trochu přizvedne a zase klesne, rameno si sedne
  { time: [2.2, 4], pose: (u, k) => ({ 'lowerarm.flex': 20 * k, 'upperarm.flex': -5 * k, 'upperarm.abduct': 3 * k, 'clavicle.elevate': 3 * k,
    'hand.rotate': -12 * k, 'hand.flex': 8 * k, ...eachFinger((i) => (8 + i * 3) * k) }) },
];

// Základní uvolněný postoj.
export const RELAXED = {
  'upperarm.flex': -2, 'upperarm.abduct': 6, 'upperarm.rotate': -6, 'lowerarm.flex': 14,
  'hand.rotate': -4, 'hand.flex': 4, 'hand.deviate': 2,
  ...curl(22, 26, 14), ...spread(-9, -7, -11), ...thumb(-28, 10, 15, 12),
  // Model má v klidu pánev sklopenou dopředu a prohnutá bedra, uvolněný člověk ji má podsazenější.
  'pelvis.flex': -3, 'spine_01.flex': 3, 'spine_02.flex': 2, 'spine_03.flex': 1,
};
