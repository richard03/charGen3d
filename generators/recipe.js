// Postavy podle kreslených portrétů: přesná předloha, nebo nová postava složená z několika podobných.
import { BROWS, DRAWING, FACE, FACE_KEYS, NO_BEARD, NO_HAIR, groomFor, yearsOf } from '@chargen/character';
import { PORTRAIT_PEOPLE } from './portraits.js';
import { choose } from './random.js';

const PARTS = Object.keys(DRAWING);
const idOf = (i) => `p${String(i + 1).padStart(2, '0')}`;
const round = (v) => Math.round(v * 100) / 100;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const people = PORTRAIT_PEOPLE.map((p, i) => ({ ...p, id: idOf(i), years: yearsOf(p.shape.age ?? 0) }));
const groomOf = ({ hair, beard, brow, colors }) => ({
  hair: { ...NO_HAIR, ...hair }, beard: { ...NO_BEARD, ...beard }, brow: { ...BROWS.natural, ...brow }, color: colors.hair,
});
const paint = ({ skin, eyes }) => ({ skin, eyes, lips: null, shadow: null, shadowStrength: 65 });

// Nabídka předloh: { id, sex, years }.
export const PORTRAITS_MENU = people.map(({ id, sex, years }) => ({ id, sex, years }));
// Přesná předloha jako část postavy { shape, groom, colors, drawing }.
export function portraitCharacter(id) {
  const person = people.find((p) => p.id === id);
  if (!person) return null;
  return { shape: { ...person.shape }, groom: groomOf(person), colors: paint(person.colors), drawing: Object.fromEntries(PARTS.map((part) => [part, id])) };
}

// Předlohy stejného pohlaví a podobného věku. Bez věku všechny.
export function similar(sex, years) {
  if (years === undefined) return people.filter((p) => p.sex === sex);
  for (const spread of [8, 14, 24, 90]) {
    const list = people.filter((p) => p.sex === sex && Math.abs(p.years - years) <= spread);
    if (list.length >= 6) return list;
  }
  return people.filter((p) => p.sex === sex);
}

// Obličej: hlavní předloha dá ráz, po částech (čelo, oči, nos…) se přimíchá druhá. strength zeslabí odchylky od průměrné tváře.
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

// Účes a vousy mohou být každý z jiné předlohy, barvu vlasů mají společnou.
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

// Barvy jedné předlohy: pleť a oči k sobě patří.
export const blendColors = (sex, random) => {
  const { colors } = choose(people.filter((p) => p.sex === sex), random);
  return { colors: paint(colors), hair: colors.hair };
};

// Celá nová postava. Stavbu, věk a pleť drží hlavní předloha, zbytek se míchá.
export function blendCharacter(sex, random) {
  const base = choose(people.filter((p) => p.sex === sex), random);
  const face = blendFace(sex, base.years, random);
  const body = Object.fromEntries(Object.entries(base.shape).filter(([key]) => !FACE_KEYS.includes(key)));
  for (const key of ['fat', 'muscle']) body[key] = round(clamp((body[key] ?? 0) + (random() - random()) * 0.2, -1, 1));
  // Krk a podbradek patří ke stavbě těla, ne k obličeji.
  for (const key of ['neckWidth', 'neckLength', 'doubleChin']) {
    delete face[key];
    if (base.shape[key]) face[key] = base.shape[key];
  }
  return { shape: { ...body, ...face }, groom: blendGroom(sex, base.years, random), colors: paint(base.colors) };
}
