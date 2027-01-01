// Náhodné chování: nálada, chůze, držení těla a zvyky.
import { BEHAVIOR } from '@chargen/character';

// Váhy hodnot, zhruba v procentech. Většina lidí stojí uvolněně s rukama podél těla. Procházení, shrbená záda
// a ruce za zády jsou zvláštnosti, potíže s chůzí má jen jeden člověk z 25.
const WEIGHTS = {
  mood: { neutral: 50, happy: 32, tired: 7, angry: 6, sad: 3, scared: 2 },
  pace: { normal: 60, slow: 20, fast: 20 },
  style: { normal: 58, casual: 18, energetic: 12, military: 6, shuffling: 6 }, // bezdůvodně se nikdo neplíží, to jde nastavit jen ručně nebo popisem
  trouble: { none: 96, limp: 2, hobble: 1, stagger: 1 },
  leg: { left: 50, right: 50 },
  posture: { relaxed: 74, upright: 20, hunched: 6 },
  arms: { loose: 78, hips: 9, crossed: 9, behind: 4 },
  restlessness: { normal: 60, calm: 22, nervous: 18 },
  activity: { stand: 62, look: 31, pace: 3, wander: 4 },
};
const weighted = (weights, random) => {
  let left = random() * Object.values(weights).reduce((a, b) => a + b);
  return Object.keys(weights).find((key) => (left -= weights[key]) < 0);
};

/**
 * Náhodné chování: ke každému rysu z nabídky BEHAVIOR jedna hodnota.
 * @param {import('./random.js').Random} [random]
 * @returns {import('@chargen/character').Behavior}
 */
export const randomBehavior = (random = Math.random) => Object.fromEntries(Object.keys(BEHAVIOR).map((key) => [key, weighted(WEIGHTS[key], random)]));
