// Uložení a načtení postavy jako text a jako JSON. Slovní popis postavu jednoznačně neurčuje, jednoznačný je až JSON.
import { describe, newCharacter, readDescription } from './describe.js';
import { groomNotes } from '../hair/styles.js';
import { ageOf, AUTOMATIC } from '../body/age.js';
import { SHAPE_RANGES as ranges } from '../body/shape.js';
import { EAR_POINT_SCALE } from '../face/face.js';
import { sexIn } from './sex.js';

/**
 * Uloží postavu jako slovní popis i s doplňky.
 * @param {import('../types.js').Sex} sex
 * @param {import('../types.js').Character} person
 * @param {import('../types.js').Extra[]} [parts] viz personWith
 * @returns {string}
 */
export function saveText(sex, person, parts = []) {
  return [describe(person, sex), ...parts.map((part) => part.words(person[part.key] ?? part.empty(sex), sex))].filter(Boolean).join(' ');
}

const allowed = {
  comb: ['side', 'forward', 'back', 'up'], part: ['none', 'left', 'right', 'center'],
  tie: ['none', 'ponytail', 'low', 'twintails', 'bun', 'braid', 'sidebraid', 'braids', 'half', 'topknot', 'crownbraid', 'cornrows', 'viking'],
  crown: ['full', 'receding', 'balding', 'tonsure', 'mohawk'], tip: ['none', 'curled', 'drooping', 'horseshoe', 'thin'],
};

/**
 * Uloží postavu jako JSON. Jsou v něm i nulové hodnoty, automatické vlastnosti jen tehdy, když je uživatel přepsal.
 * Klíče doplňků (outfit, behavior) se zapíšou tak, jak na postavě jsou.
 * @param {import('../types.js').Sex} sex
 * @param {import('../types.js').Character} character
 * @returns {string}
 */
export function saveConfig(sex, { shape, groom, colors, ...extras }) {
  const full = {};
  for (const key of ranges.keys()) {
    if (!AUTOMATIC.includes(key) || key in shape) full[key] = Math.min(shape[key] ?? 0, ranges.get(key).max);
  }
  return JSON.stringify({ version: 3, sex, shape: full, groom, colors, ...extras }, null, 2);
}

/**
 * Načte postavu z JSON, i staršího. Neplatný soubor vyhodí chybu.
 * Doplňky, které v parts nejsou, se přeskočí: samotný modul postavy přečte i soubor s oblečením.
 * @param {string} text
 * @param {import('../types.js').Extra[]} [parts] viz personWith
 * @returns {{ sex: import('../types.js').Sex, character: import('../types.js').Character }}
 */
export function loadConfig(text, parts = []) {
  const invalid = (where) => { throw new Error(`Neplatná konfigurace postavy${where ? `: ${where}` : ''}.`); };
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object') invalid();
  let { sex, shape, groom, colors, version } = data;
  if (!['male', 'female'].includes(sex)) invalid('sex');
  if (!shape || typeof shape !== 'object' || Array.isArray(shape)) invalid('shape');
  if (version != null && version !== 2 && version !== 3) invalid('version');
  const person = newCharacter(sex, parts);
  for (const part of parts) person[part.key] = part.load(data[part.key], sex, invalid);
  if (version == null && Number.isFinite(shape.age) && shape.age > 0 && shape.age <= 1) {
    shape.age = ageOf(Math.round(30 + 50 * shape.age));
  }
  // Starší konfigurace měly místo věku hloubku vrásek.
  if ('wrinkles' in shape && !('age' in shape)) {
    const { wrinkles, ...rest } = shape;
    shape = Number.isFinite(wrinkles) && wrinkles > 0 ? { ...rest, age: ageOf(35 + 55 * Math.min(1, wrinkles)) } : rest;
  }
  for (const [key, value] of Object.entries(shape)) {
    if (key === 'creases') continue; // vrásky dřív šly nastavit, teď je určuje věk
    if (!ranges.has(key) || !Number.isFinite(value) || value < ranges.get(key).min || value > ranges.get(key).max ||
        (key === 'earPoint' && version !== 3 && value < 0)) invalid(`shape.${key}`);
    // Ve staré stupnici odpovídalo +40 dnešnímu +100. Vyšší špičky už nevytváříme.
    person.shape[key] = key === 'earPoint' && version !== 3 ? Math.min(1, value / EAR_POINT_SCALE) : value;
  }
  const hex = (v) => typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v);
  for (const key of Object.keys(person.colors)) {
    // Dříve uložené postavy nemají oční stíny.
    if ((key === 'shadow' || key === 'shadowStrength') && colors?.[key] === undefined) continue;
    if (key === 'shadowStrength') {
      if (!Number.isInteger(colors?.[key]) || colors[key] < 1 || colors[key] > 100) invalid(`colors.${key}`);
    } else if (!hex(colors?.[key]) && !(person.colors[key] === null && colors?.[key] === null)) invalid(`colors.${key}`);
    person.colors[key] = colors[key];
  }
  if (!hex(groom?.color)) invalid('groom.color');
  person.groom.color = groom.color;
  for (const part of ['hair', 'beard', 'brow']) {
    for (const [key, base] of Object.entries(person.groom[part])) {
      // Starší soubory neznají vousy po čelisti, vlasy za ušima a volné pramínky.
      const value = groom[part]?.[key] ?? { strap: false, behind: 0, wisps: 0 }[key];
      if (typeof value !== typeof base) invalid(`groom.${part}.${key}`);
      if (typeof base === 'number' && !(value >= 0 && value <= 1)) invalid(`groom.${part}.${key}`);
      if (typeof base === 'string' && !allowed[key]?.includes(value)) invalid(`groom.${part}.${key}`);
      person.groom[part][key] = value;
    }
  }
  // Starší soubory rozlišovaly mroží knír jen délkou.
  const { beard } = person.groom;
  if (beard.tip === 'none' && beard.mustache === 0.6 && !beard.chin && !beard.jaw) beard.tip = 'drooping';
  if (groomNotes(sex, person.groom).length) invalid('groom');
  return { sex, character: person };
}

/**
 * Načte postavu ze souboru se slovním popisem. Nepodporovaný popis vyhodí chybu.
 * @param {string} text
 * @param {import('../types.js').Extra[]} [parts] viz personWith
 * @returns {import('../types.js').Description}
 */
export function loadText(text, parts = []) {
  // První věta musí říct, jestli jde o muže, nebo ženu: „Muž.“, „Statná žena s copem.“
  if (!sexIn(text.trim().split('.')[0]) || text.length > 8192) throw new Error('Soubor musí začínat větou o muži nebo ženě.');
  const result = readDescription(text.trim(), 'male', parts);
  if (result.unknown.length || result.unseen.length || result.dropped.length) throw new Error('Popis obsahuje nepodporované vlastnosti.');
  return result;
}
