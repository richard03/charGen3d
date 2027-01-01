// Nula je výchozích 30 let, krajní hodnoty jsou 18 a 90 let. AGES nabízí levý panel.
export const AGES = [20, 40, 60];
const unit = (v) => Math.min(1, Math.max(0, v));
/**
 * Věk v letech.
 * @param {number} [age] hodnota shape.age: −1 = 18 let, 0 = 30 let, 1 = 90 let
 * @returns {number}
 */
export const yearsOf = (age = 0) => Math.round(30 + age * (age < 0 ? 12 : 60));
/**
 * Opak yearsOf: hodnota shape.age pro věk v letech.
 * @param {number} years
 * @returns {number} −1 až 1
 */
export const ageOf = (years) => Math.round(Math.max(-1, Math.min(1, (years - 30) / (years < 30 ? 12 : 60))) * 100) / 100;
const curve = (years, start, end) => {
  const x = unit((years - start) / (end - start));
  return x * x * (3 - 2 * x);
};
export const oldness = (age) => curve(yearsOf(age), 31, 94);
export const youth = (age) => 1 - curve(yearsOf(age), 17, 30);
export const wrinkleDepth = (age) => curve(yearsOf(age), 26, 91);
/** Parametry, které bez ruční hodnoty určuje věk a pohlaví, viz appearance. */
export const AUTOMATIC = ['character', 'silver', 'thinning'];

/**
 * Hodnoty, které určuje věk a pohlaví.
 * Chybějící klíč znamená automatiku. Nula je platné ruční nastavení. Vrásky určuje vždy jen věk.
 * @param {import('../types.js').Shape} p
 * @param {import('../types.js').Sex} [sex]
 * @returns {{ character: number, creases: number, silver: number, thinning: number }} ráz tváře, vrásky, šediny, řídnutí vlasů
 */
export function appearance(p, sex) {
  const years = yearsOf(p.age);
  const character = p.character ?? (sex === 'male' ? 0.55 : sex === 'female' ? -0.55 : 0);
  const variation = 4 * (p.asymmetry ?? 0) + 2 * (p.noseLength ?? 0);
  return {
    character,
    creases: wrinkleDepth(ageOf(years + variation)),
    silver: p.silver ?? curve(years - variation, 34, 86),
    thinning: p.thinning ?? curve(years + variation, 32, 90) * (0.46 + character * 0.25),
  };
}
