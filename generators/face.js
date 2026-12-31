// Náhodný obličej.
import { FACE, FACE_KEYS, readDescription, yearsOf } from '@chargen/character';
import { choose, shuffled } from './random.js';
import { blendFace } from './recipe.js';
import { VARIED, varyShape } from './shape.js';
import { ORDINARY, degreed, lean, meaning } from './words.js';

export const FACE_FEATURES = FACE.map(({ words }) => words.filter((word) => !ORDINARY.test(word)));
const VARIATION = VARIED.filter((key) => FACE_KEYS.includes(key));

// Častěji tvář smíchaná z kreslených předloh podobného věku, jinak jeden hlavní rys obličeje a nanejvýš dva slabší z jiných oblastí. Z current zůstane všechno mimo obličej.
// Uši a krk mohou doplnit tvář, samy o sobě by ji příliš nezměnily.
export function randomFace(sex, current = {}, random = Math.random) {
  const shape = Object.fromEntries(Object.entries(current).filter(([key]) => !FACE_KEYS.includes(key)));
  if (random() < 0.65) return { ...shape, ...blendFace(sex, current.age === undefined ? 30 : yearsOf(current.age), random) };
  const taken = new Set();
  const count = 1 + Number(random() < 0.85) + Number(random() < 0.45);
  let chosen = 0;
  for (const { title, words } of shuffled(FACE, random)) {
    if (!chosen && (title === 'Uši' || title === 'Krk')) continue;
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
  varyShape(shape, VARIATION, taken, Math.floor(random() * 2 ** 31));
  return shape;
}

// Výraznější obličej pro úplně náhodnou postavu: z každé skupiny klidně několik slov. Přidá je do sbírky a vrátí
// celkový ráz tváře. fuller: tělesný tuk už rozšiřuje tváře i čelist při tvarování sítě.
export function takeFace(sex, random, { take }, fuller) {
  for (const group of FACE_FEATURES) {
    for (const text of shuffled(group, random)) {
      if (fuller && (meaning(text).set.cheeks ?? 0) > 0) continue;
      if (random() < 0.3 * lean(text, sex)) take(degreed(text, random));
    }
  }
  return [
    choose(['', '', '', sex === 'male' ? 'výrazně maskulinní obličej' : 'výrazně femininní obličej'], random),
    choose(['', '', 'levá tvář výš', 'pravá tvář výš'], random),
  ];
}
