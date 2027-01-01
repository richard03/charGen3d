// Náhodný účes, vousy a obočí. Barvu vlasů losuje hair-colors.js.
import { DEFAULT_HAIR, HAIR_PARAMS, NO_BEARD, applyOps, emptyGroom, newCharacter, readDescription, readOps } from '@chargen/character';
import { blendGroom } from './blend.js';
import { choose, seeded, weighted } from './random.js';

/** @typedef {import('./random.js').Random} Random */
/** @typedef {import('./random.js').Sex} Sex */

// Váhy [muž, žena]. Účesy jen pro jedno pohlaví (dva culíky, kouty) mají u druhého nulu, protože by je čtení stejně odebralo.
/** @type {Record<string, import('./random.js').Weights>} */
const CUTS = {
  'sestřih': [8, 1], 'sestřih do ztracena': [5, 0.3], 'krátce dopředu': [3, 0.3], 'sčesané na stranu': [4, 0.5], 'ulízané dozadu': [2, 0.3], 'ježek': [6, 0.3], 'podhol': [5, 0.7], 'patka': [4, 1], 'kouty': [4, 0], 'holá hlava': [4, 0],
  'dlouhé vlasy': [2, 6], 'rozpuštěné vlasy': [1, 6], 'vlasy s ofinou': [1, 4], 'mikádo': [0.3, 4], 'pixie': [0.2, 2],
  'shag': [1, 2], 'mulet': [2, 0.3], 'dredy': [1, 1], 'afro': [1.5, 1.5], 'číro': [0.4, 0.1],
  'drdol na temeni': [1.5, 2], 'napůl stažené vlasy': [1, 4], 'vikingský účes': [0.8, 0.4], 'copánky u hlavy': [0.7, 0.7],
  'culík': [1.5, 5], 'nízký culík': [1.5, 2], 'dva culíky': [0, 1.5], 'cop': [0.5, 4], 'cop přes rameno': [0.2, 3], 'dva copy': [0.3, 3], 'drdol': [0.5, 4], 'vlasy za ušima': [1, 3], 'cop kolem hlavy': [0, 2],
};
/** @type {Record<string, import('./random.js').Weights>} */
const BEARDS = {
  'dvoudenní strniště': [5, 0], 'plnovous': [4, 0], 'kruhová bradka': [3, 0], 'kozí bradka': [2, 0], 'knír': [2, 0],
  'mroží knír': [1, 0], 'licousy': [1, 0], 'kotlety': [1, 0], 'řídítka': [0.5, 0], 'vousy do copu': [0.5, 0], 'vousy po čelisti': [1, 0], 'podkovovitý knír': [0.7, 0], 'tenký knírek': [0.7, 0],
};
/** @type {Record<string, import('./random.js').Weights>} */
const BROWS = { 'přirozené obočí': [3, 3], 'rovné obočí': [3, 1], 'obloukové obočí': [1, 4], 'zalomené obočí': [1.5, 1.5], 'srostlé obočí': [1, 0.2] };
/** @type {Record<string, import('./random.js').Weights>} */
const BROW_TRAITS = { 'husté': [3, 1], 'řídké': [1, 1], 'tlusté': [2, 0.5], 'tenké': [0.5, 3], 'klenuté': [1, 3] };
const TEXTURES = ['vlnité', 'kudrnaté', 'rovné', 'rozcuchané', 'husté', 'řídké'];
// Běžné účesy, když text střih nejmenuje (holá hlava, číro nebo dredy by si pod „muž“ nikdo nepředstavil).
const COMMON_CUTS = {
  male: ['sestřih', 'sestřih', 'sestřih', 'sestřih do ztracena', 'sčesané na stranu', 'ježek', 'podhol', 'patka'],
  female: ['dlouhé vlasy', 'dlouhé vlasy', 'rozpuštěné vlasy', 'vlasy s ofinou', 'mikádo', 'culík', 'cop', 'drdol', 'napůl stažené vlasy', 'pixie'],
};
const KEYS = HAIR_PARAMS.map(([key]) => key);

export const cutWord = (sex, random) => weighted(CUTS, sex, random);
export const isBald = (cut) => cut === 'holá hlava';
export const textureWord = (random) => `${choose(TEXTURES, random)} vlasy`;
export const beardWord = (sex, random) => weighted(BEARDS, sex, random);
export const browWord = (sex, random) => weighted(BROWS, sex, random);
export const browTraitWord = (sex, random) => `${weighted(BROW_TRAITS, sex, random)} obočí`;

export function hairWords(sex, random) {
  const cut = cutWord(sex, random);
  const words = [cut];
  if (!isBald(cut) && random() < 0.4) words.push(textureWord(random));
  if (sex === 'male' && random() < 0.55) words.push(beardWord(sex, random));
  if (random() < 0.5) words.push(browWord(sex, random));
  if (random() < 0.4) words.push(browTraitWord(sex, random));
  return words;
}

/**
 * Náhodný účes, vousy a obočí: častěji podle kreslených předloh, jinak ze slov.
 * @param {Sex} sex
 * @param {Random} [random]
 * @returns {{ groom: import('@chargen/character').Groom, shape: import('@chargen/character').Shape }} groom: účes, vousy a obočí ve výchozí barvě; shape: řídnutí vlasů
 */
export function randomHair(sex, random = Math.random) {
  if (random() < 0.6) return { groom: { ...blendGroom(sex, undefined, random), color: DEFAULT_HAIR }, shape: {} };
  const { groom, shape } = readDescription(hairWords(sex, random).join('. '), sex).character;
  return { groom, shape: Object.fromEntries(Object.entries(shape).filter(([key]) => KEYS.includes(key))) };
}

// Mění úprava z popisu střih? Zkouší se na dvou různých účesech, aby neunikla ta, která se s jedním shoduje.
const STYLE = ['length', 'tie', 'crown', 'dreads', 'sides', 'fringe'];
const restyles = (op) => [emptyGroom(), applyOps(newCharacter(), readOps('dlouhé vlasy').ops).groom]
  .some((groom) => STYLE.some((key) => op.groom(groom).hair[key] !== groom.hair[key]));
// Mění vousy? Stejná zkouška na hladké a zarostlé tváři.
const shaves = (op) => [NO_BEARD, { ...NO_BEARD, mustache: 0.3, chin: 0.3, jaw: 0.3 }]
  .some((beard) => JSON.stringify(op.groom({ ...emptyGroom(), beard }).beard) !== JSON.stringify(beard));

/**
 * Doplní, co o účesu a vousech neříká popis. Barvu vlasů nechá.
 * @param {Sex} sex
 * @param {import('@chargen/character').Character} character postava přečtená z popisu
 * @param {import('./character.js').Described} described
 * @param {number} seed
 * @returns {import('@chargen/character').Groom}
 */
export function completeHair(sex, character, { groomOps }, seed) {
  const random = (key) => seeded(seed, key);
  let { groom } = character;
  // Bez určeného střihu nejdřív náhodný běžný a na něj, co popis o vlasech říká (barva, vlny…).
  if (!groomOps.some(restyles)) {
    const common = readOps(choose(COMMON_CUTS[sex], random('cut')), sex).ops.filter((op) => op.groom);
    const cut = applyOps({ ...character, groom: emptyGroom() }, common);
    if (!groomOps.length && random('portrait cut')() < 0.6) cut.groom = blendGroom(sex, undefined, random('portrait groom'));
    groom = applyOps(cut, groomOps).groom;
  }
  // Vousy nezávisle na účesu: mlčí-li o nich popis, má je zhruba polovina mužů.
  if (sex === 'male' && !groomOps.some(shaves)) {
    const beard = random('beard')() < 0.8 ? blendGroom(sex, undefined, random('portrait beard')).beard : { ...NO_BEARD };
    groom = { ...groom, beard };
  }
  return groom;
}
