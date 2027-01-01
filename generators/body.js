// Náhodné tělo: věk, stavba a části těla.
import { AUTOMATIC, FACE_KEYS, PARAMS, SHAPE_MENU, SHAPE_RANGES, ageOf, readDescription } from '@chargen/character';
import { seeded, shuffled, slightVariation, weighted } from './random.js';
import { ORDINARY, collector, degreed, lean } from './words.js';

/** @typedef {import('./random.js').Random} Random */
/** @typedef {import('./random.js').Sex} Sex */

const ordinary = (words) => words.filter((word) => !ORDINARY.test(word));
export const BODY_FEATURES = ordinary(SHAPE_MENU[1].words);
// Váhy [muž, žena], ostatní stavby mají [1, 1].
const BUILD_LEAN = { 'svalnatá': [3, 0.7], 'statná': [2.5, 1], 'atletická': [2, 1.2], 'obrovská': [1.5, 0.3], 'podsaditá': [1.5, 0.8],
  'štíhlá': [0.7, 3], 'malá': [0.5, 1.5], 'vysoká': [1.5, 0.8], 'hubená': [1, 1.5], 'baculatá': [0.8, 1.3] };
const BUILDS = ordinary(SHAPE_MENU[0].words).map((word) => [word, BUILD_LEAN[word] ?? [1, 1]]);
const KEYS = PARAMS.map(([key]) => key);
// Co se u každého trochu liší: parametry s průměrem uprostřed. Obličej má vlastní, viz face.js.
const VARIED = [...SHAPE_RANGES.keys()].filter((key) => SHAPE_RANGES.get(key).min === -1 && key !== 'age' && !AUTOMATIC.includes(key) && !FACE_KEYS.includes(key));

export const buildWord = (sex, random) => degreed(`${weighted(BUILDS, sex, random)} postava`, random);
// Většina postav je v nejlepších letech, mladíci a staříci jen občas.
export const yearsWord = (random) => `${random() < 0.7 ? 30 + Math.floor(random() * 11) : 18 + Math.floor(random() * 68)} let`;

// Přidá do sbírky (viz collector) slova o těle.
export function takeBody(sex, random, { take }) {
  take(buildWord(sex, random));
  for (const text of shuffled(BODY_FEATURES, random)) if (random() < 0.3 * lean(text, sex)) take(degreed(text, random));
}

/**
 * Náhodné tělo s výraznými rysy.
 * @param {Sex} sex
 * @param {Random} [random]
 * @returns {import('@chargen/character').Shape} parametry těla: věk, výška, tloušťka…
 */
export function randomBody(sex, random = Math.random) {
  const found = collector();
  takeBody(sex, random, found);
  const { shape } = readDescription([...found.words, yearsWord(random)].join('. '), sex).character;
  return Object.fromEntries(Object.entries(shape).filter(([key]) => KEYS.includes(key)));
}

/**
 * Doplní, co o těle neříká popis: věk mezi 24 a 42 lety a drobné odchylky postavy.
 * @param {import('@chargen/character').Shape} shape parametry tvaru z popisu
 * @param {import('./character.js').Described} described
 * @param {number} seed
 * @returns {import('@chargen/character').Shape}
 */
export function completeBody(shape, { keys }, seed) {
  const age = ageOf(24 + Math.floor(seeded(seed, 'age')() * 19));
  const silent = Object.entries({ ...slightVariation(VARIED, seed), age }).filter(([key]) => !keys.has(key));
  return { ...Object.fromEntries(silent), ...shape };
}
