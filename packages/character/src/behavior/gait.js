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

// Chůze podle měření 42 chodců: průměry z veřejných dat Fukuchi, Fukuchi a Duarte (2018), https://doi.org/10.6084/m9.figshare.5722711.
// Řádky: délka kroku vůči noze při pomalé, běžné a rychlé chůzi, sloupce: po 5 % cyklu od došlapu (stupně).
const STEPS = [0.643, 0.74, 0.839];
const WALK_KNEE = [
  [1, 4.6, 9.3, 8.8, 7.6, 6.4, 5.3, 4.5, 4, 4.4, 6.7, 11.6, 22.9, 40.5, 54.6, 57.7, 50.7, 36.6, 18.5, 3.2],
  [0.9, 6.8, 14.4, 15.3, 13, 10, 6.9, 4.6, 3.6, 4.1, 7.4, 14.5, 28.3, 46.7, 59.6, 61.9, 54.7, 40.1, 20.6, 3.3],
  [1.8, 8.7, 18, 19.8, 17, 12.5, 7.6, 4.1, 2.6, 3.4, 7.5, 15.7, 31, 49.9, 61.6, 62.9, 55.2, 40.4, 20.8, 3.8],
];
const WALK_FOOT = [ // náklon chodidla: + pata nahoru
  [-20, -7.6, -2.1, -1, -0.6, -0.3, 0.1, 0.7, 1.6, 3.4, 7.2, 15.2, 32.1, 53.3, 56.2, 44.6, 27.1, 9.1, -6.8, -18.2],
  [-22.9, -9.6, -2, -0.8, -0.4, 0, 0.5, 1.3, 2.7, 5.6, 11.3, 22.9, 45.1, 63.9, 61.8, 48.8, 30.8, 11.4, -6.7, -20.3],
  [-25.3, -11.4, -2, -0.6, -0.3, 0.2, 1, 2.3, 4.5, 8.4, 16.2, 31.3, 55.8, 70.1, 64.2, 49.4, 30.5, 10.6, -8.1, -22.2],
];
const WALK_LIST = [ // pánev je na straně nohy výš
  [0.3, 1.5, 3.4, 4, 3.9, 2.7, 1.2, 0.2, -0.2, -0.2, -0.3, -1.4, -3.3, -4, -3.8, -2.7, -1.2, -0.2, 0.1, 0.1],
  [0.6, 1.8, 3.9, 5.1, 4.6, 2.9, 1.3, 0.1, -0.3, -0.3, -0.5, -1.7, -3.8, -5.1, -4.7, -3, -1.3, -0.2, 0.3, 0.3],
  [0.8, 2.3, 4.7, 6.3, 5.7, 3.7, 1.8, 0.4, -0.2, -0.3, -0.7, -2.2, -4.6, -6.3, -5.7, -3.8, -1.9, -0.5, 0.2, 0.3],
];
const WALK_TURN = [ // pánev je na straně nohy vpředu
  [3.7, 4.3, 3.2, 3.2, 3.4, 2.6, 1.3, 0.1, -1.1, -2.5, -3.9, -4.5, -3.6, -3.5, -3.7, -2.8, -1.4, -0.1, 1.1, 2.5],
  [5.8, 6, 4.5, 3.7, 3.7, 2.8, 1.1, -0.7, -2.4, -4.2, -5.6, -5.9, -4.6, -3.7, -3.7, -2.9, -1.1, 0.8, 2.5, 4.3],
  [7.7, 7.7, 5.7, 4.3, 4.1, 3.3, 1.6, -0.6, -3, -5.6, -7.5, -7.6, -5.8, -4.4, -4.2, -3.4, -1.6, 0.7, 3.1, 5.6],
];
// Druhá půlka cyklu (od došlapu druhé nohy) po 5 % kroku: jak daleko už noha doletěla a jak vysoko je její nejnižší místo (díl délky nohy).
const SWING = [0, 0, 0, 0, 0, 0.006, 0.02, 0.05, 0.1, 0.165, 0.235, 0.312, 0.395, 0.483, 0.572, 0.661, 0.751, 0.836, 0.912, 0.97, 1];
const CLEAR = [0, 0, 0, 0, 0, 0.004, 0.018, 0.041, 0.06, 0.069, 0.069, 0.062, 0.051, 0.039, 0.026, 0.017, 0.012, 0.01, 0.008, 0.004, 0];

// step = délka kroku vůči noze. Pod nejkratším měřeným krokem se pohyb úměrně zmenšuje.
function byStep(rows, phase, step) {
  const at = clamp((step - STEPS[0]) / (STEPS[1] - STEPS[0]), 0, 2);
  const i = Math.min(1, Math.floor(at));
  return lerp(sample(rows[i], phase), sample(rows[i + 1], phase), at - i) * clamp(step / STEPS[0], 0, 1);
}

// Křivka s pevnými konci, u = 0 až 1.
function along(row, u) {
  const at = clamp(u, 0, 1) * (row.length - 1);
  const i = Math.min(row.length - 2, Math.floor(at));
  const t = at - i;
  const [a, b, c, d] = [-1, 0, 1, 2].map((k) => row[clamp(i + k, 0, row.length - 1)]);
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

export const walkKnee = (phase, step) => Math.max(0, byStep(WALK_KNEE, phase, step));
export const walkFoot = (phase, step) => byStep(WALK_FOOT, phase, step);
export const walkPelvis = (phase, step) => ({ side: byStep(WALK_LIST, phase, step), turn: byStep(WALK_TURN, phase, step) });
export const walkSwing = (u) => ({ go: along(SWING, u), up: Math.max(0, along(CLEAR, u)) });
