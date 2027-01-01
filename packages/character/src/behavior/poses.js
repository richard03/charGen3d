// Pózy v anatomických stupních. Klíč bez _l/_r platí pro obě strany, co chybí, zůstává v klidu.
const fingers = (a, b, c) => Object.fromEntries(['index', 'middle', 'ring', 'pinky'].flatMap((f) => [
  [`${f}_01`, { flex: a }], [`${f}_02`, { flex: b }], [`${f}_03`, { flex: c }],
]));

/**
 * Hotové pózy: jméno → kost → pohyb → úhel ve stupních. Kost bez _l a _r platí pro obě strany.
 * @type {Record<string, Record<string, Record<string, number>>>}
 */
export const POSES = {
  'Klid': {},
  'T': { upperarm: { abduct: 90 }, lowerarm: { flex: 0 }, hand: { flex: 0, deviate: 0 } },
  'Chůze': {
    thigh_l: { flex: 28 }, calf_l: { flex: 8 }, foot_l: { flex: 6 },
    thigh_r: { flex: -14 }, calf_r: { flex: 24 }, foot_r: { flex: -10 }, ball_r: { flex: 28 },
    upperarm_l: { flex: -24, abduct: 10 }, upperarm_r: { flex: 24, abduct: 10 },
    lowerarm_l: { flex: 28 }, lowerarm_r: { flex: 45 }, spine_03: { turn: 8 }, head: { turn: -6 },
  },
  'Sed': {
    thigh: { flex: 88, abduct: 8 }, calf: { flex: 88 },
    upperarm: { flex: 22, abduct: 8 }, lowerarm: { flex: 60 }, hand: { rotate: -60 },
  },
  'Dřep': {
    pelvis: { flex: 28 }, thigh: { flex: 126, abduct: 18, rotate: 10 }, calf: { flex: 112 }, foot: { flex: 14 },
    spine_01: { flex: 8 }, spine_02: { flex: 8 }, neck_01: { flex: -15 }, head: { flex: -10 },
    upperarm: { flex: 105, abduct: 10 }, lowerarm: { flex: 15 },
  },
  'Pěsti': {
    ...fingers(106, 112, 70),
    index_01: { flex: 106, spread: -16 }, ring_01: { flex: 106, spread: -3 }, pinky_01: { flex: 106, spread: -6 },
    thumb_01: { flex: 5, palmar: -30 }, thumb_02: { flex: 60 }, thumb_03: { flex: 60 },
  },
};

const FINGERS = { thumb: 'Palec', index: 'Ukazovák', middle: 'Prostředník', ring: 'Prsteník', pinky: 'Malík' };
/**
 * Klouby po skupinách pro ruční pózování: [skupina, [kost, popisek][]].
 * @type {[string, string[][]][]}
 */
export const JOINT_GROUPS = [
  ['Trup', [['pelvis', 'Celé tělo (pánev)'], ['spine_01', 'Bedra'], ['spine_02', 'Pas'], ['spine_03', 'Hrudník'], ['neck_01', 'Krk'], ['head', 'Hlava']]],
  ...[['l', 'Levá'], ['r', 'Pravá']].flatMap(([s, side]) => /** @type {[string, string[][]][]} */ ([
    [`${side} paže`, [['clavicle', 'Klíček'], ['upperarm', 'Rameno'], ['lowerarm', 'Loket'], ['hand', 'Zápěstí a předloktí']].map(([b, n]) => [`${b}_${s}`, `${n} (${side[0]})`])],
    [`${side} noha`, [['thigh', 'Kyčel'], ['calf', 'Koleno'], ['foot', 'Kotník'], ['ball', 'Prsty u nohy']].map(([b, n]) => [`${b}_${s}`, `${n} (${side[0]})`])],
    [`${side} ruka – prsty`, Object.entries(FINGERS).flatMap(([f, n]) => [1, 2, 3].map((k) => [`${f}_0${k}_${s}`, `${n}, ${k}. kloub (${side[0]})`]))],
  ])),
];
