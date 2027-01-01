// Náhodný obličej.
import { AUTOMATIC, FACE, FACE_KEYS, SHAPE_RANGES, readDescription, yearsOf } from '@chargen/character';
import { blendFace } from './blend.js';
import { choose, newSeed, seeded, shuffled, slightVariation } from './random.js';
import { ORDINARY, lean, meaning } from './words.js';

/** @typedef {import('./random.js').Random} Random */
/** @typedef {import('./random.js').Sex} Sex */

export const FACE_FEATURES = FACE.map(({ words }) => words.filter((word) => !ORDINARY.test(word)));
// Co se u každého trochu liší. U nosu a čela má už malá hodnota vlastní slovo („rovný nos“).
const VARIED = FACE_KEYS.filter((key) => SHAPE_RANGES.get(key).min === -1 && !AUTOMATIC.includes(key));
const NARROW = { noseHump: 0.08, foreheadSlope: 0.1 };

/**
 * Náhodný obličej. Častěji tvář smíchaná z kreslených předloh podobného věku, jinak jeden hlavní rys a nanejvýš
 * dva slabší z jiných oblastí. Uši mohou tvář jen doplnit, samy o sobě by ji příliš nezměnily.
 * @param {Sex} sex
 * @param {import('@chargen/character').Shape} [current] dosavadní tvar postavy; všechno mimo obličej z něj zůstane
 * @param {Random} [random]
 * @returns {import('@chargen/character').Shape} celý tvar postavy s novým obličejem
 */
export function randomFace(sex, current = {}, random = Math.random) {
  const shape = Object.fromEntries(Object.entries(current).filter(([key]) => !FACE_KEYS.includes(key)));
  if (random() < 0.65) return { ...shape, ...blendFace(sex, current.age === undefined ? 30 : yearsOf(current.age), random) };
  const taken = new Set();
  const count = 1 + Number(random() < 0.85) + Number(random() < 0.45);
  let chosen = 0;
  for (const { title, words } of shuffled(FACE, random)) {
    if (!chosen && title === 'Uši') continue;
    const pool = words.filter((word) => {
      if (ORDINARY.test(word) || random() >= lean(word, sex)) return false;
      const { keys, set, peak } = meaning(word);
      if (current.fat >= 0.25 && set.cheeks > 0) return false;
      return peak >= 0.6 && !keys.some((key) => taken.has(key));
    });
    if (!pool.length) continue;
    const word = choose(pool, random);
    const { keys, peak } = meaning(word);
    const values = readDescription(word, sex).character.shape;
    // Jedno slovo může měnit i osm parametrů. Omezíme součet jejich účinků.
    const length = Math.hypot(...Object.values(values));
    const strength = chosen ? 0.42 + random() * 0.25 : 0.72 + random() * 0.18;
    const scale = Math.min(strength / peak, (chosen ? 0.8 : 1.18) / length, 1);
    for (const [key, value] of Object.entries(values)) {
      if (FACE_KEYS.includes(key)) shape[key] = Math.round(value * scale * 100) / 100;
    }
    keys.forEach((key) => taken.add(key));
    if (++chosen === count) break;
  }
  return { ...slightVariation(VARIED.filter((key) => !taken.has(key)), newSeed(random)), ...shape };
}

/**
 * Doplní, co o obličeji neříká popis: tvář smíchanou z předloh a drobné odchylky.
 * Na věku předloha nezávisí, jinak by jeho změna v textu vyměnila celou tvář.
 * @param {Sex} sex
 * @param {import('@chargen/character').Shape} shape parametry tvaru z popisu
 * @param {import('./character.js').Described} described
 * @param {number} seed
 * @returns {import('@chargen/character').Shape}
 */
export function completeFace(sex, shape, { keys }, seed) {
  const face = { ...slightVariation(VARIED, seed, NARROW), ...blendFace(sex, undefined, seeded(seed, 'portrait'), 0.8) };
  return { ...Object.fromEntries(Object.entries(face).filter(([key]) => !keys.has(key))), ...shape };
}
