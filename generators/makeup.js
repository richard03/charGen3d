// Náhodné líčení žen: oční stíny a barva rtů. Muži zůstávají nenalíčení.
import { readDescription } from '@chargen/character';
import { choose } from './random.js';

const MAKEUP = {
  shadow: ['hnědé', 'hnědé', 'bronzové', 'bronzové', 'růžové', 'švestkové', 'kouřové'],
  lips: ['malinové', 'malinové', 'korálové', 'růžové', 'červené', 'vínové'],
};
// Na tmavé pleti by hnědé stíny nebyly vidět a světlé rty by působily nepatřičně.
const DARK_MAKEUP = { shadow: ['zlaté', 'bronzové', 'bronzové', 'fialové'], lips: ['malinové', 'vínové', 'vínové', 'červené'] };
const isDark = (skin) => [1, 3, 5].reduce((sum, i) => sum + parseInt(skin.slice(i, i + 2), 16), 0) < 270;

// Odstíny pro barvu kůže (#rrggbb).
export const makeupFor = (skin) => (isDark(skin) ? DARK_MAKEUP : MAKEUP);
export const lipsWord = (skin, random) => `${choose(makeupFor(skin).lips, random)} rty`;
export const shadowWord = (skin, random) => `${choose(makeupFor(skin).shadow, random)} oční stíny`;
export const shadowLevel = (random) => 50 + 5 * Math.floor(random() * 6); // intenzita v %

export function makeupWords(sex, skin, random) {
  if (sex !== 'female') return [];
  return [random() < 0.85 ? lipsWord(skin, random) : '', random() < 0.85 ? shadowWord(skin, random) : ''].filter(Boolean);
}

// { lips, shadow, shadowStrength }; null = bez líčení
export function randomMakeup(sex, skin, random = Math.random) {
  const { lips, shadow, shadowStrength } = readDescription(makeupWords(sex, skin, random).join('. '), sex).character.colors;
  return { lips, shadow, shadowStrength };
}
