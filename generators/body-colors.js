// Barvy těla: kůže, oči, pihy a líčení (rty a oční stíny). Líčené jsou jen ženy. Vlasy barví hair-colors.js.
import { COLOR_PARAMS, applyOps, readDescription, readOps } from '@chargen/character';
import { portraitBodyColors } from './blend.js';
import { choose, seeded } from './random.js';

/** @typedef {import('./random.js').Random} Random */
/** @typedef {import('./random.js').Sex} Sex */

const NATURAL = {
  eyes: ['modré', 'světle modré', 'hnědé', 'tmavě hnědé', 'zelené', 'šedé', 'oříškové', 'jantarové'],
  skin: ['porcelánová', 'bledá', 'tělová', 'růžová', 'opálená', 'olivová', 'snědá', 'hnědá', 'tmavá'],
  lips: ['růžové', 'malinové', 'korálové', 'broskvové', 'hnědé', 'bledé'],
};
// Pleť postavy, o jejíž kůži popis mlčí.
const MILD_SKIN = ['bledá', 'tělová', 'tělová', 'tělová', 'růžová'];
export const FRECKLES = ['pihy', 'jemné pihy', 'výrazné pihy'];
export const SCARS = ['jizva přes levé oko', 'jizva přes pravé oko', 'jizva na levé tváři', 'jizva na pravé tváři', 'jizva přes ústa vlevo', 'jizva přes ústa vpravo'];
const MAKEUP = {
  shadow: ['hnědé', 'hnědé', 'bronzové', 'bronzové', 'růžové', 'švestkové', 'kouřové'],
  lips: ['malinové', 'malinové', 'korálové', 'růžové', 'červené', 'vínové'],
};
// Na tmavé pleti by hnědé stíny nebyly vidět a světlé rty by působily nepatřičně.
const DARK_MAKEUP = { shadow: ['zlaté', 'bronzové', 'bronzové', 'fialové'], lips: ['malinové', 'vínové', 'vínové', 'červené'] };
const KEYS = COLOR_PARAMS.map(([key]) => key);

const isDark = (skin) => [1, 3, 5].reduce((sum, i) => sum + parseInt(skin.slice(i, i + 2), 16), 0) < 270;
const makeupFor = (skin) => (isDark(skin) ? DARK_MAKEUP : MAKEUP);

// Slova do popisu. skin je barva kůže #rrggbb.
export const eyesWord = (random) => `${choose(NATURAL.eyes, random)} oči`;
export const skinWord = (random) => `${choose(NATURAL.skin, random)} kůže`;
export const naturalLipsWord = (random) => `${choose(NATURAL.lips, random)} rty`;
const lipsWord = (skin, random) => `${choose(makeupFor(skin).lips, random)} rty`;
const shadowWord = (skin, random) => `${choose(makeupFor(skin).shadow, random)} oční stíny`;

function makeupWords(sex, skin, random) {
  if (sex !== 'female') return [];
  return [random() < 0.85 ? lipsWord(skin, random) : '', random() < 0.85 ? shadowWord(skin, random) : ''].filter(Boolean);
}

/**
 * Náhodné barvy těla: napůl podle kreslené předlohy (pleť a oči k sobě patří), napůl poskládané ze slov.
 * @param {Sex} sex
 * @param {Random} [random]
 * @returns {{ colors: import('@chargen/character').Colors, shape: import('@chargen/character').Shape }} colors: kůže, oči a líčení; shape: pihy a ruměnec
 */
export function randomBodyColors(sex, random = Math.random) {
  if (random() < 0.5) return { colors: portraitBodyColors(sex, random), shape: {} };
  const skin = random() < 0.85 ? skinWord(random) : '';
  const words = [
    eyesWord(random), skin, choose(['', '', ...FRECKLES], random),
    ...makeupWords(sex, readDescription(skin, sex).character.colors.skin, random),
  ].filter(Boolean);
  const { colors, shape } = readDescription(words.join('. '), sex).character;
  return { colors, shape: Object.fromEntries(Object.entries(shape).filter(([key]) => KEYS.includes(key))) };
}

/**
 * Náhodné líčení, které jde k pleti.
 * @param {Sex} sex
 * @param {string} skin barva kůže #rrggbb
 * @param {Random} [random]
 * @returns {{ lips: ?string, shadow: ?string, shadowStrength: number }} null = bez líčení (muži vždy)
 */
export function randomMakeup(sex, skin, random = Math.random) {
  const { lips, shadow, shadowStrength } = readDescription(makeupWords(sex, skin, random).join('. '), sex).character.colors;
  return { lips, shadow, shadowStrength };
}

/**
 * Doplní barvy, které popis nejmenuje: přirozené oči a pleť, ženě i líčení.
 * @param {Sex} sex
 * @param {import('@chargen/character').Character} character postava přečtená z popisu
 * @param {import('./character.js').Described} described
 * @param {number} seed
 * @returns {import('@chargen/character').Colors}
 */
export function completeBodyColors(sex, character, { painted }, seed) {
  const random = (key) => seeded(seed, key);
  const words = [];
  let { colors } = character;
  if (!painted.has('eyes')) words.push(eyesWord(random('eyes')));
  if (!painted.has('skin')) {
    if (random('complexion')() < 0.5) colors = { ...colors, skin: portraitBodyColors(sex, random('complexion skin')).skin };
    else words.push(`${choose(MILD_SKIN, random('skin'))} kůže`);
  }
  if (sex === 'female') {
    if (!painted.has('lips')) words.push(lipsWord(colors.skin, random('lips')));
    if (!painted.has('shadow') && !painted.has('shadowStrength')) {
      words.push(shadowWord(colors.skin, random('shadow')));
      colors = { ...colors, shadowStrength: 50 + 5 * Math.floor(random('shadowStrength')() * 6) }; // intenzita v %
    }
  }
  const paint = words.flatMap((text) => readOps(text, sex).ops).filter((op) => op.paint);
  return applyOps({ ...character, colors }, paint).colors;
}
