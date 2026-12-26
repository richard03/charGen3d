// Běhový cyklus podle měření skutečných běžců: průměr sagitálních úhlů z veřejných dat Fukuchi, Fukuchi a Duarte (2017),
// https://doi.org/10.6084/m9.figshare.4543435. Řádky: rychlost v m/s, sloupce: po 5 % cyklu od došlapu (stupně).
const SPEEDS = [2.5, 3.5, 4.5];
const HIP = [
  [33, 32, 32, 29, 23, 15, 7, 0, -3, -2, 1, 5, 11, 21, 31, 39, 43, 43, 40, 36],
  [38, 36, 36, 32, 23, 12, 1, -5, -7, -5, -1, 4, 13, 26, 39, 48, 53, 52, 48, 42],
  [43, 39, 39, 33, 22, 9, -3, -9, -9, -7, -3, 2, 14, 30, 45, 55, 59, 60, 56, 49],
];
const KNEE = [
  [11, 21, 36, 42, 41, 34, 25, 17, 15, 24, 40, 59, 77, 89, 93, 87, 73, 53, 30, 14],
  [12, 22, 38, 44, 40, 31, 20, 13, 17, 33, 54, 75, 94, 106, 108, 98, 81, 59, 34, 15],
  [14, 23, 38, 44, 40, 30, 17, 12, 22, 41, 63, 85, 104, 116, 116, 105, 87, 64, 39, 19],
];
const ANKLE = [
  [3, 2, 11, 19, 23, 21, 11, -3, -15, -19, -18, -15, -12, -6, -2, 1, 2, 3, 3, 3],
  [2, 1, 10, 19, 23, 18, 2, -15, -23, -20, -19, -17, -13, -8, -4, -1, 0, 1, 3, 4],
  [2, 0, 8, 19, 23, 15, -5, -22, -24, -22, -22, -19, -14, -9, -5, -3, -1, 1, 4, 4],
];
const TOE_OFF = [0.39, 0.355, 0.325]; // kdy noha opustí zem
const PELVIS_TILT = 7; // kyčel se měří od pánve skloněné dopředu
const EASY = { thigh: 9, knee: 20, ankle: 11 }; // k čemu se pohyb zmenšuje pod nejpomalejší měřenou rychlostí

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Uzavřená hladká křivka procházející naměřenými body.
function sample(row, phase) {
  const n = row.length;
  const at = (((phase % 1) + 1) % 1) * n;
  const i = Math.floor(at);
  const t = at - i;
  const [a, b, c, d] = [-1, 0, 1, 2].map((k) => row[(i + k + n) % n]);
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

function bySpeed(speed, of) {
  const at = clamp(speed - SPEEDS[0], 0, SPEEDS.length - 1);
  const i = Math.min(SPEEDS.length - 2, Math.floor(at));
  return lerp(of(i), of(i + 1), at - i);
}

export const toeOff = (speed) => bySpeed(speed, (i) => TOE_OFF[i]);

// Úhly nohy ve fázi cyklu (0 = došlap): stehno od svislice (+ dopředu), koleno a náklon chodidla (+ pata nahoru).
export function runLeg(phase, speed) {
  const size = clamp(speed / SPEEDS[0], 0, 1);
  const thigh = lerp(EASY.thigh, bySpeed(speed, (i) => sample(HIP[i], phase)) - PELVIS_TILT, size);
  const knee = lerp(EASY.knee, bySpeed(speed, (i) => sample(KNEE[i], phase)), size);
  const ankle = lerp(EASY.ankle, bySpeed(speed, (i) => sample(ANKLE[i], phase)), size);
  return { thigh, knee, pitch: knee - thigh - ankle };
}

// Práce paže: −1 vzadu až 1 vpředu, proti noze na stejné straně.
export const runArm = (phase, speed) => -(bySpeed(speed, (i) => sample(HIP[i], phase)) - 21) / 32 * clamp(speed / SPEEDS[0], 0, 1);
