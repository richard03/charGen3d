// Chování postavy převedené na čísla, podle kterých se hýbe mozek (brain.js) a tvář (face/life.js).
// speed: násobek rychlosti kroků, step: násobek jejich délky. Úhly jsou ve stupních.
export const PACES = { normal: { speed: 1, step: 1 }, slow: { speed: 0.68, step: 0.85 }, fast: { speed: 1.3, step: 1.02 } };

// uneven: o kolik je krok bolavé nohy delší než krok zdravé (ta jen dokročí), hurry: zkrácení stoje na bolavé noze,
// lean: úklon trupu nad bolavou nohu, dip: pokles pánve, drag: jak nízko se bolavá noha zvedá.
export const TROUBLES = {
  none: { speed: 1, step: 1 },
  limp: { speed: 0.88, step: 0.82, uneven: 0.2, hurry: 0.24, lean: 9, dip: 0.022, drag: 0.75, stoop: 2 },
  hobble: { speed: 0.68, step: 0.55, uneven: 0.75, hurry: 0.3, lean: 15, dip: 0.045, drag: 0.35, stoop: 9 },
  stagger: { speed: 0.82, step: 0.78 },
};

// Styl chůze platí jen za chůze. width, toe: rozkročení a vytočení špiček navíc, lift: zvedání chodidel,
// roll: odvíjení chodidla od paty ke špičce, swing: práce paží, sway: kolébání do stran, pose: držení těla navíc.
export const STYLES = {
  normal: { speed: 1, step: 1 },
  casual: { speed: 0.88, step: 0.96, toe: 5, swing: 0.8, sway: 3.5, pose: { 'spine_03.flex': 3, 'clavicle.elevate': -2 } },
  energetic: { speed: 1.12, step: 1.05, lift: 1.2, swing: 1.3, pose: { 'spine_03.flex': -4, 'lowerarm.flex': 22, 'head.flex': 2 } },
  military: { speed: 1.04, step: 1.03, lift: 1.9, toe: -4, swing: 1.45, pose: { 'spine_02.flex': -2, 'spine_03.flex': -6, 'clavicle.protract': -10, 'head.flex': 5, 'lowerarm.flex': -12 } },
  sneaky: { speed: 0.6, step: 0.72, lift: 2, roll: 0.5, swing: 0.3, width: -0.015, pose: { 'root.drop': 0.085, 'spine_01.flex': 9, 'spine_02.flex': 9, 'neck_01.flex': 4, 'head.flex': -16,
    'clavicle.elevate': 5, 'upperarm.flex': 24, 'lowerarm.flex': 48 } },
  shuffling: { speed: 0.76, step: 0.55, lift: 0.3, roll: 0.45, swing: 0.4, toe: 4, pose: { 'spine_02.flex': 5, 'spine_03.flex': 4, 'head.flex': -3, 'root.drop': 0.012 } },
};

// Člověk se nehrbí předklonem v pase. Povolí břicho a hýždě: pánev se podsadí (pelvis.flex −) a posune dopředu, bedra se narovnají,
// hrudník jde dozadu a kulatí se až horní záda, před která se vysune krk. Kam se pánev posune, dopočítá rovnováha (brain.js).
// upperarm.flex vyrovnává sklon hrudníku, aby paže visely svisle.
export const POSTURES = {
  relaxed: {},
  upright: { 'pelvis.flex': -2, 'spine_02.flex': 1, 'spine_03.flex': -3, 'clavicle.protract': -10, 'neck_01.flex': -3, 'head.flex': 4, 'upperarm.flex': -3 },
  hunched: { 'pelvis.flex': -11, 'spine_01.flex': 1, 'spine_02.flex': 10, 'spine_03.flex': 17, 'clavicle.protract': 13, 'clavicle.elevate': 2, 'neck_01.flex': 9, 'head.flex': -13,
    'upperarm.flex': 16, 'upperarm.rotate': -8, 'lowerarm.flex': 4 },
};

// rate: jak často se postava ošívá, přešlapuje a rozhlíží, size: jak výrazně, breath: rychlost dechu.
export const NERVES = { normal: { rate: 1, size: 1, breath: 1 }, calm: { rate: 0.35, size: 0.7, breath: 0.85 }, nervous: { rate: 3, size: 1.25, breath: 1.4 } };

const fist = (bend) => Object.fromEntries(['index', 'middle', 'ring', 'pinky'].flatMap((f) => [[`${f}_01.flex`, bend], [`${f}_02.flex`, bend * 1.1], [`${f}_03.flex`, bend * 0.7]]));
// Naladění posune jen to, co není nastavené výslovně: tempo u běžné chůze, pose u uvolněného držení, nerves u běžného neklidu.
// look: sklon pohledu (+ dolů), hands: prsty. face: smile −1…1, brow: zvednutí obočí, inner: zvednutí jeho vnitřních konců
// (− = zamračení), pinch: stažení obočí k sobě, droop: přivření víček, wide: vytřeštění, dart: těkání očí.
export const MOODS = {
  neutral: { speed: 1, step: 1 },
  happy: { speed: 1.08, step: 1.03, swing: 1.15, look: -2, nerves: { rate: 1.2, size: 1.1, breath: 1.05 }, pose: { 'spine_03.flex': -4, 'clavicle.protract': -4, 'head.flex': 1 },
    face: { smile: 1, droop: 0.04 } },
  sad: { speed: 0.82, step: 0.9, swing: 0.6, look: 9, nerves: { rate: 0.5, size: 0.7, breath: 0.9 },
    pose: { 'pelvis.flex': -9, 'spine_01.flex': 0, 'spine_02.flex': 6, 'spine_03.flex': 11, 'clavicle.protract': 9, 'clavicle.elevate': -2, 'neck_01.flex': 7, 'head.flex': 4, 'upperarm.flex': 8 },
    face: { smile: -0.9, inner: 1, pinch: 0.4, droop: 0.14 } },
  tired: { speed: 0.74, step: 0.88, swing: 0.7, lift: 0.7, look: 6, nerves: { rate: 0.6, size: 0.8, breath: 1.1 },
    pose: { 'pelvis.flex': -11, 'spine_01.flex': 0, 'spine_02.flex': 8, 'spine_03.flex': 12, 'clavicle.protract': 10, 'clavicle.elevate': -5, 'neck_01.flex': 7, 'head.flex': 0, 'upperarm.flex': 9, 'lowerarm.flex': -4, 'root.drop': 0.006 },
    face: { smile: -0.25, inner: 0.25, droop: 0.36 } },
  angry: { speed: 1.16, step: 1.02, swing: 1.1, look: 2, nerves: { rate: 1.6, size: 1.1, breath: 1.5 }, hands: fist(48),
    pose: { 'spine_02.flex': 4, 'clavicle.elevate': 5, 'clavicle.protract': 5, 'neck_01.flex': 4, 'head.flex': 3, 'upperarm.abduct': 5, 'lowerarm.flex': 14 },
    face: { smile: -0.6, brow: -0.6, inner: -1, pinch: 1, droop: 0.1 } },
  scared: { speed: 1.1, step: 0.82, swing: 0.6, nerves: { rate: 2.4, size: 1.1, breath: 1.8 }, hands: fist(18),
    pose: { 'pelvis.flex': -4, 'spine_01.flex': 3, 'spine_02.flex': 6, 'spine_03.flex': 4, 'clavicle.elevate': 12, 'clavicle.protract': 10, 'neck_01.flex': 3, 'head.flex': -10, 'upperarm.flex': 12, 'lowerarm.flex': 34 },
    face: { smile: -0.4, brow: 0.8, inner: 0.7, pinch: 0.4, wide: 1, dart: 1 } },
};

// Vlastní činnost: pauza mezi opakováními (s).
export const PAUSES = { look: [2.5, 7], pace: [0.4, 1.6], wander: [2, 7] };
export const AFTER_ORDER = [4, 7]; // jak dlouho po splněném příkazu postava počká, než se vrátí ke své činnosti
export const AFTER_STOP = 15; // „stůj“ platí déle

const mix = (key, ...parts) => parts.reduce((product, part) => product * (part[key] ?? 1), 1);

/**
 * Složí všechny vlastnosti do jednoho nastavení pro mozek.
 * @param {import('../types.js').Behavior} behavior úplné chování
 */
export function mannerOf({ pace, trouble, style, posture, restlessness, mood }) {
  const [p, t, s, m] = [PACES[pace], TROUBLES[trouble], STYLES[style], MOODS[mood]];
  const tempo = pace === 'normal' ? m : {}; // výslovné tempo má přednost před naladěním
  return {
    trouble: t,
    style: s,
    mood: m,
    speed: mix('speed', p, t, s, tempo),
    step: Math.max(0.4, mix('step', p, t, s, tempo)),
    lift: mix('lift', s, m),
    roll: s.roll ?? 1,
    swing: mix('swing', s, m),
    nerves: restlessness === 'normal' ? m.nerves ?? NERVES.normal : NERVES[restlessness],
    poses: [posture === 'relaxed' ? m.pose : POSTURES[posture], m.hands].filter(Boolean),
    look: posture === 'upright' ? 0 : m.look ?? 0,
    face: m.face ?? {},
  };
}
