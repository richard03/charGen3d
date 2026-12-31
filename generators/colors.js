// Náhodné barvy: kůže, oči, vlasy a pihy. Rty a oční stíny losuje makeup.js.
import { COLOR_PARAMS, readDescription } from '@chargen/character';
import { makeupWords } from './makeup.js';
import { choose } from './random.js';
import { blendColors } from './recipe.js';

const NATURAL = {
  hair: ['blond', 'světlé', 'hnědé', 'tmavě hnědé', 'tmavé', 'kaštanové', 'rezavé', 'černé'],
  eyes: ['modré', 'světle modré', 'hnědé', 'tmavě hnědé', 'zelené', 'šedé', 'oříškové', 'jantarové'],
  skin: ['porcelánová', 'bledá', 'tělová', 'růžová', 'opálená', 'olivová', 'snědá', 'hnědá', 'tmavá'],
  lips: ['růžové', 'malinové', 'korálové', 'broskvové', 'hnědé', 'bledé'],
};
// Pleť postavy, o jejíž kůži popis mlčí.
const MILD_SKIN = ['bledá', 'tělová', 'tělová', 'tělová', 'růžová'];
export const FRECKLES = ['pihy', 'jemné pihy', 'výrazné pihy'];
export const SCARS = ['jizva přes levé oko', 'jizva přes pravé oko', 'jizva na levé tváři', 'jizva na pravé tváři', 'jizva přes ústa vlevo', 'jizva přes ústa vpravo'];
const KEYS = COLOR_PARAMS.map(([key]) => key);

export const hairColorWord = (random, bald = false) => `${choose(NATURAL.hair, random)} ${bald ? 'obočí' : 'vlasy'}`;
export const eyesWord = (random) => `${choose(NATURAL.eyes, random)} oči`;
export const skinWord = (random) => `${choose(NATURAL.skin, random)} kůže`;
export const mildSkinWord = (random) => `${choose(MILD_SKIN, random)} kůže`;
export const naturalLipsWord = (random) => `${choose(NATURAL.lips, random)} rty`;

export function colorWords(sex, random, bald) {
  const skin = random() < 0.85 ? skinWord(random) : '';
  return [
    hairColorWord(random, bald), eyesWord(random), skin, choose(['', '', ...FRECKLES], random),
    ...makeupWords(sex, readDescription(skin, sex).character.colors.skin, random),
  ].filter(Boolean);
}

// { colors: kůže, oči a líčení, hair: barva vlasů, shape: pihy }
export function randomColors(sex, random = Math.random) {
  if (random() < 0.5) return { ...blendColors(sex, random), shape: {} };
  const { colors, groom, shape } = readDescription(colorWords(sex, random).join('. '), sex).character;
  return { colors, hair: groom.color, shape: Object.fromEntries(Object.entries(shape).filter(([key]) => KEYS.includes(key))) };
}
