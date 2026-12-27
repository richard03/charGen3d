// Náhodné tělo: věk, stavba a části těla.
import { PARAMS, SHAPE_MENU, readDescription } from '@chargen/character';
import { shuffled, weighted } from './random.js';
import { ORDINARY, collector, degreed, lean } from './words.js';

const ordinary = (words) => words.filter((word) => !ORDINARY.test(word));
export const BODY_FEATURES = ordinary(SHAPE_MENU[1].words);
// Váhy [muž, žena], ostatní stavby mají [1, 1].
const BUILD_LEAN = { 'svalnatá': [3, 0.7], 'statná': [2.5, 1], 'atletická': [2, 1.2], 'obrovská': [1.5, 0.3], 'podsaditá': [1.5, 0.8],
  'štíhlá': [0.7, 3], 'malá': [0.5, 1.5], 'vysoká': [1.5, 0.8], 'hubená': [1, 1.5], 'baculatá': [0.8, 1.3] };
const BUILDS = ordinary(SHAPE_MENU[0].words).map((word) => [word, BUILD_LEAN[word] ?? [1, 1]]);
const KEYS = PARAMS.map(([key]) => key);

export const buildWord = (sex, random) => degreed(`${weighted(BUILDS, sex, random)} postava`, random);
// Většina postav je v nejlepších letech, mladíci a staříci jen občas.
export const yearsWord = (random) => `${random() < 0.7 ? 30 + Math.floor(random() * 11) : 18 + Math.floor(random() * 68)} let`;

// Přidá do sbírky slova o těle a vrátí stavbu.
export function takeBody(sex, random, { take }) {
  const build = take(buildWord(sex, random));
  for (const text of shuffled(BODY_FEATURES, random)) if (random() < 0.3 * lean(text, sex)) take(degreed(text, random));
  return build;
}

// Parametry těla { věk, výška, tloušťka… }.
export function randomBody(sex, random = Math.random) {
  const found = collector();
  takeBody(sex, random, found);
  const { shape } = readDescription([...found.words, yearsWord(random)].join('. '), sex).character;
  return Object.fromEntries(Object.entries(shape).filter(([key]) => KEYS.includes(key)));
}
