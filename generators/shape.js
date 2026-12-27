// Mírné odchylky tvaru těla a obličeje, které popis nemusí jmenovat.
import { AUTOMATIC, SHAPE_RANGES as ranges } from '@chargen/character';
import { seeded } from './random.js';

export const VARIED = [...ranges.keys()].filter((key) => ranges.get(key).min === -1 && !AUTOMATIC.includes(key) && key !== 'age');
const SPREAD = 0.15; // největší odchylka parametru
const NARROW = { noseHump: 0.08, foreheadSlope: 0.1 }; // u nich už malá hodnota má vlastní slovo („rovný nos“)

// Každý parametr má vlastní náhodu ze seedu, takže nezávisí na tom, které jiné parametry už jsou dané (touched).
export function varyShape(shape, keys, touched, seed) {
  for (const key of keys) {
    if (touched.has(key) || key in shape) continue;
    const random = seeded(seed, key);
    shape[key] = Math.round((random() - random()) * (NARROW[key] ?? SPREAD) * 100) / 100;
  }
}
