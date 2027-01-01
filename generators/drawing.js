// Náhodná kresba obličeje pro styl 2D: díly se hodí k pohlaví a věku, každý může být z jiné předlohy.
import { DRAWING, yearsOf } from '@chargen/character';
import { choose } from './random.js';

// Zvláštní znamení jsou vzácnější, jinak by měla jizvu každá druhá postava.
const RARE = { s: 0.35, t: 0.12 };

// Předlohy dílu vhodné pro postavu: stejné pohlaví, podobný věk a obočí, které se samo nemračí.
export function fittingPortraits(part, sex, years) {
  const near = (spread) => Object.entries(DRAWING[part].values).filter(([, p]) => !p.blocked && !p.stern && p.sex === sex && Math.abs(p.years - years) <= spread).map(([id]) => id);
  for (const spread of [9, 16, 26, 80]) {
    const list = near(spread);
    if (list.length >= 4) return list;
  }
  return near(80);
}

/**
 * Náhodná kresba. Oči s obočím a líce s ústy drží často pohromadě, aby tvář měla jednotný ráz.
 * @param {import('./random.js').Sex} sex
 * @param {number} [age] hodnota shape.age; bez ní se počítá se třicetiletým
 * @param {import('./random.js').Random} [random]
 * @returns {import('@chargen/character').Drawing} díl → předloha (p01–p92)
 */
export function randomDrawing(sex, age, random = Math.random) {
  const years = age === undefined ? 30 : yearsOf(age);
  const pick = (part) => {
    const list = fittingPortraits(part, sex, years);
    const calm = list.filter((id) => [...DRAWING[part].values[id].notes].every((note) => !(note in RARE) || random() < RARE[note]));
    return choose(calm.length ? calm : list, random);
  };
  const main = pick('eyes'), lower = pick('cheeks');
  const from = (part, id, chance) => (random() < chance && !DRAWING[part].values[id].blocked && !DRAWING[part].values[id].stern ? id : pick(part));
  return { brows: from('brows', main, 0.6), eyes: main, nose: from('nose', main, 0.3), cheeks: lower, forehead: from('forehead', main, 0.4), mouth: from('mouth', lower, 0.6) };
}

/**
 * Kresba po změně věku (textem, výběrem i posuvníkem): vybraná zůstane, dokud se nezmění věk. Pak se vymění jen díly z předloh jiného věku,
 * jinak by dvacetiletému zůstaly vrásky šedesátníka.
 * @param {import('@chargen/character').Drawing} kept dosavadní kresba
 * @param {import('@chargen/character').Drawing} fresh nově vylosovaná kresba
 * @param {number} before dosavadní shape.age
 * @param {number} age nová hodnota shape.age
 * @returns {import('@chargen/character').Drawing}
 */
export function keepDrawing(kept, fresh, before, age) {
  const years = yearsOf(age);
  if (yearsOf(before) === years) return kept;
  return Object.fromEntries(Object.entries(kept).map(([part, id]) => {
    const { years: drawn, sex } = DRAWING[part].values[id];
    // Krajní věk blízkou předlohu mít nemusí. Nejbližší dostupná pak zůstane, při tažení posuvníku by se jinak střídaly.
    const fits = Math.abs(drawn - years) <= 16 || fittingPortraits(part, sex, years).includes(id);
    return [part, fits ? id : fresh[part] ?? id];
  }));
}
