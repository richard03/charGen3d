// Barva vlasů, vousů a obočí (mají ji společnou).
import { applyOps, newCharacter, readDescription, readOps } from '@chargen/character';
import { portraitHairColor } from './blend.js';
import { choose, seeded } from './random.js';

const NATURAL = ['blond', 'světlé', 'hnědé', 'tmavě hnědé', 'tmavé', 'kaštanové', 'rezavé', 'černé'];

/**
 * Přirozená barva jako slova do popisu. Kdo je holý, má aspoň obočí.
 * @param {import('./random.js').Random} random
 * @param {boolean} [bald]
 * @returns {string} třeba „hnědé vlasy“
 */
export const hairColorWord = (random, bald = false) => `${choose(NATURAL, random)} ${bald ? 'obočí' : 'vlasy'}`;

/**
 * Náhodná barva vlasů: napůl přirozený odstín, napůl barva předlohy s podobnou pletí.
 * @param {import('./random.js').Sex} sex
 * @param {string} skin barva kůže #rrggbb
 * @param {import('./random.js').Random} [random]
 * @returns {string} #rrggbb
 */
export function randomHairColor(sex, skin, random = Math.random) {
  if (random() < 0.5) return portraitHairColor(sex, skin, random);
  return readDescription(hairColorWord(random), sex).character.groom.color;
}

/**
 * Doplní přirozenou barvu vlasů, pokud ji popis nejmenuje.
 * @param {import('@chargen/character').Groom} groom účes z popisu
 * @param {import('./character.js').Described} described
 * @param {number} seed
 * @returns {import('@chargen/character').Groom}
 */
export function completeHairColor(groom, { groomOps }, seed) {
  // Popis barvu určil, když po jeho slovech vyjde stejná barva bez ohledu na výchozí.
  const named = groomOps.some((op) => ['#010203', '#fefdfc'].some((color) => op.groom({ ...groom, color }).color !== color));
  if (named) return groom;
  // Bere se jen barva: slovo „vlasy“ by holé hlavě vrátilo vlasy.
  const { color } = applyOps(newCharacter(), readOps(hairColorWord(seeded(seed, 'hair'))).ops).groom;
  return { ...groom, color };
}
