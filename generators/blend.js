// Předlohy z portraits.js (postavy podle kreslených portrétů): přesná předloha, nebo části smíchané z několika podobných.
import { BROWS, DRAWING, FACE, FACE_KEYS, NO_BEARD, NO_HAIR, groomFor, yearsOf } from '@chargen/character';
import { PORTRAIT_PEOPLE } from './portraits.js';
import { choose } from './random.js';

const PARTS = Object.keys(DRAWING);
const idOf = (i) => `p${String(i + 1).padStart(2, '0')}`;
const round = (v) => Math.round(v * 100) / 100;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
/** @type {any[]} */
const people = PORTRAIT_PEOPLE.map((p, i) => ({ ...p, id: idOf(i), years: yearsOf(p.shape.age ?? 0) }));
const groomOf = ({ hair, beard, brow, colors }) => ({
  hair: { ...NO_HAIR, ...hair }, beard: { ...NO_BEARD, ...beard }, brow: { ...BROWS.natural, ...brow }, color: colors.hair,
});
const paint = ({ skin, eyes }) => ({ skin, eyes, lips: null, shadow: null, shadowStrength: 65 });

/**
 * Nabídka předloh.
 * @type {{ id: string, sex: import('./random.js').Sex, years: number }[]}
 */
export const PORTRAITS_MENU = people.map(({ id, sex, years }) => ({ id, sex, years }));
/**
 * Přesná předloha. Oblečení a chování nemá.
 * @param {string} id p01–p92
 * @returns {?import('@chargen/character').Character} null = taková předloha není
 */
export function portraitCharacter(id) {
  const person = people.find((p) => p.id === id);
  if (!person) return null;
  return { shape: { ...person.shape }, groom: groomOf(person), colors: paint(person.colors), drawing: Object.fromEntries(PARTS.map((part) => [part, id])) };
}

/**
 * Předlohy stejného pohlaví a podobného věku.
 * @param {import('./random.js').Sex} sex
 * @param {number} [years] bez věku všechny
 * @returns {any[]}
 */
export function similar(sex, years) {
  if (years === undefined) return people.filter((p) => p.sex === sex);
  for (const spread of [8, 14, 24, 90]) {
    const list = people.filter((p) => p.sex === sex && Math.abs(p.years - years) <= spread);
    if (list.length >= 6) return list;
  }
  return people.filter((p) => p.sex === sex);
}

/**
 * Obličej: hlavní předloha dá ráz, po částech (čelo, oči, nos…) se přimíchá druhá.
 * @param {import('./random.js').Sex} sex
 * @param {number | undefined} years
 * @param {import('./random.js').Random} random
 * @param {number} [strength] zeslabí odchylky od průměrné tváře
 * @returns {import('@chargen/character').Shape}
 */
export function blendFace(sex, years, random, strength = 1) {
  const list = similar(sex, years);
  const main = choose(list, random);
  const shape = {};
  for (const { params } of FACE) {
    const other = choose(list, random);
    const mix = random() < 0.45 ? random() : 0;
    for (const [key, , , min = -1, max = 1] of params) {
      const value = (main.shape[key] ?? 0) * (1 - mix) + (other.shape[key] ?? 0) * mix;
      const drift = value ? (random() - random()) * 0.18 : 0;
      const v = round(clamp((value + drift) * strength, min, max));
      if (v) shape[key] = v;
    }
  }
  return shape;
}

/**
 * Účes a vousy mohou být každý z jiné předlohy, barvu vlasů mají společnou.
 * @param {import('./random.js').Sex} sex
 * @param {number | undefined} years
 * @param {import('./random.js').Random} random
 * @returns {import('@chargen/character').Groom}
 */
export function blendGroom(sex, years, random) {
  const list = similar(sex, years);
  const cut = choose(list, random), whiskers = choose(list, random), tone = choose(list, random);
  const vary = (v, by) => round(clamp(v + (random() - random()) * by, 0, 1));
  const groom = groomOf({ ...cut, beard: whiskers.beard, brow: choose(list, random).brow, colors: tone.colors });
  if (groom.hair.length > 0.1) {
    groom.hair.length = vary(groom.hair.length, 0.05);
    groom.hair.volume = vary(groom.hair.volume, 0.12);
    groom.hair.messy = vary(groom.hair.messy, 0.12);
  }
  return groomFor(sex, groom);
}

const ofSex = (sex) => people.filter((p) => p.sex === sex);

/**
 * Barvy těla jedné předlohy: pleť a oči k sobě patří. Předlohy nejsou nalíčené.
 * @param {import('./random.js').Sex} sex
 * @param {import('./random.js').Random} random
 * @returns {import('@chargen/character').Colors}
 */
export const portraitBodyColors = (sex, random) => paint(choose(ofSex(sex), random).colors);

/**
 * Barva vlasů jedné z osmi předloh, které mají nejpodobnější pleť.
 * @param {import('./random.js').Sex} sex
 * @param {string} skin barva kůže #rrggbb
 * @param {import('./random.js').Random} random
 * @returns {string} #rrggbb
 */
export function portraitHairColor(sex, skin, random) {
  const rgb = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const wanted = rgb(skin);
  const far = ({ colors }) => Math.hypot(...rgb(colors.skin).map((v, i) => v - wanted[i]));
  return choose(ofSex(sex).toSorted((a, b) => far(a) - far(b)).slice(0, 8), random).colors.hair;
}
