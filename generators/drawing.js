// Náhodná kresba obličeje pro styl 2D: díly se hodí k pohlaví a věku, každý může být z jiné předlohy.
import { DRAWING, yearsOf } from '@chargen/character';
import { weighted } from './random.js';

// age je hodnota z shape.age, bez ní se počítá se třicetiletým.
export function randomDrawing(sex, age, random = Math.random) {
  const years = age === undefined ? 30 : yearsOf(age);
  return Object.fromEntries(Object.entries(DRAWING).map(([part, { values }]) => {
    const fitting = Object.entries(values).filter(([, [,,, [from, to]]]) => years >= from && years <= to);
    return [part, weighted(fitting.map(([id, [,, weights]]) => [id, weights]), sex, random)];
  }));
}
