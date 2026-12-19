import { clothesIn, loadOutfit, outfitWords, randomOutfit } from '../clothes/outfit.js';
import { describe, ladder, newCharacter, readDescription } from './describe.js';
import { GROOM_MENU, groomFor, groomNotes } from '../hair/styles.js';
import { ageOf, AUTOMATIC } from '../shape/age.js';
import { PARAMS } from '../shape/shape.js';
import { FACE, FACE_PARAMS } from '../face/face.js';
import { SHAPE_MENU } from '../shape/adjectives.js';
import { applyOps, readOps } from './read.js';

// Každý výběr používá stejná česká slova jako editor. Postava vzniká jen z textu,
// takže stejný popis dá vždy stejnou postavu.
const meanings = new Map();
// Parametry, které slovo nastaví, a nejsilnější z nich.
function meaning(text) {
  if (!meanings.has(text)) {
    const set = Object.assign({}, ...readOps(text).ops.map((op) => op.set ?? {}));
    meanings.set(text, { set, keys: Object.keys(set), peak: Math.max(0, ...Object.values(set).map(Math.abs)) });
  }
  return meanings.get(text);
}
// Tvar slova (viz ladder), jehož hodnota leží nejblíž náhodné hodnotě: hodnoty tak pokryjí rozsah
// slova rovnoměrně. Extrémní tvary jen ručně.
function degreed(text, random) {
  const steps = ladder(text).filter((s) => Number.isFinite(s.factor));
  const levels = steps.map((s) => meaning(s.text).peak);
  const target = levels[0] + random() * (levels.at(-1) - levels[0]);
  let best = 0;
  levels.forEach((v, i) => { if (Math.abs(v - target) < Math.abs(levels[best] - target)) best = i; });
  return steps[best].text;
}
const shuffled = (list, random) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
const ORDINARY = /^průměrn/;
const FEATURES = [SHAPE_MENU[1].words, ...FACE.map(({ words }) => words)].map((words) => words.filter((w) => !ORDINARY.test(w)));
const BUILDS = SHAPE_MENU[0].words.filter((w) => !ORDINARY.test(w));
const NATURAL = {
  hair: ['blond', 'světlé', 'hnědé', 'tmavě hnědé', 'tmavé', 'kaštanové', 'rezavé', 'černé'],
  eyes: ['modré', 'světle modré', 'hnědé', 'tmavě hnědé', 'zelené', 'šedé', 'oříškové', 'jantarové'],
  skin: ['porcelánová', 'bledá', 'tělová', 'růžová', 'opálená', 'olivová', 'snědá', 'hnědá', 'tmavá'],
  lips: ['růžové', 'malinové', 'korálové', 'broskvové', 'hnědé', 'bledé'],
};
const BEARDS = GROOM_MENU.find(({ key }) => key === 'beard').shapes.filter((w) => w !== 'bez vousů');
const BROWS = GROOM_MENU.find(({ key }) => key === 'brow').shapes.filter((w) => w !== 'bez obočí');

export function generate(sex, random = Math.random) {
  const choose = (...list) => list[Math.floor(random() * list.length)];
  const chance = (p) => random() < p;
  const male = sex === 'male';
  const cuts = ['sestřih', 'dlouhé vlasy', 'rozpuštěné vlasy', 'dredy', 'afro', 'mikádo', 'podhol', 'patka', 'vlasy s ofinou', 'pixie', 'shag', 'mulet'];
  if (male) cuts.push('holá hlava', 'ježek', 'kouty');
  else cuts.push('culík', 'cop', 'dva copy', 'drdol');
  const hair = choose(...cuts);
  // Většina postav je v nejlepších letech, mladíci a staříci jen občas.
  const years = chance(0.7) ? 30 + Math.floor(random() * 11) : 18 + Math.floor(random() * 68);
  const bald = hair === 'holá hlava';

  // Rysy postavy a obličeje: z každé skupiny klidně několik, jen nesmí nastavit stejný parametr.
  const taken = new Set();
  const words = [];
  const take = (text) => {
    const chosen = degreed(text, random);
    const { keys } = meaning(chosen);
    if (!keys.length || keys.some((k) => taken.has(k))) return null;
    keys.forEach((k) => taken.add(k));
    words.push(chosen);
    return chosen;
  };
  const build = take(`${choose(...BUILDS)} postava`);
  // Tělesný tuk už rozšiřuje tváře i čelist při tvarování sítě.
  const fuller = (meaning(build).set.fat ?? 0) >= 0.25;
  for (const group of FEATURES) {
    for (const text of shuffled(group, random)) {
      if (fuller && (meaning(text).set.cheeks ?? 0) > 0) continue;
      if (chance(0.3)) take(text);
    }
  }

  const grooming = [hair];
  const hairColor = choose(...NATURAL.hair);
  if (!bald && chance(0.4)) grooming.push(`${choose('vlnité', 'kudrnaté', 'rovné', 'rozcuchané', 'husté', 'řídké')} vlasy`);
  if (male && chance(0.55)) grooming.push(choose(...BEARDS));
  if (chance(0.5)) grooming.push(choose(...BROWS));
  if (chance(0.4)) grooming.push(`${choose('husté', 'řídké', 'tlusté', 'tenké', 'klenuté')} obočí`);

  const traits = [
    male ? 'Muž' : 'Žena',
    ...words,
    male ? choose('', '', 'výrazně maskulinní obličej', 'neutrální obličej', 'maskulinní obličej')
      : choose('', '', 'výrazně femininní obličej', 'neutrální obličej', 'femininní obličej'),
    choose('', '', 'pihy', 'jemné pihy', 'výrazné pihy'),
    `${years} let`,
    ...grooming,
    `${hairColor} ${bald ? 'obočí' : 'vlasy'}`,
    `${choose(...NATURAL.eyes)} oči`,
    chance(0.85) ? `${choose(...NATURAL.skin)} kůže` : '',
    !male && chance(0.4) ? `${choose(...NATURAL.lips)} rty` : '',
    choose('', '', 'levá tvář výš', 'pravá tvář výš'),
  ];
  return readDescription(traits.filter(Boolean).join('. '), sex).character;
}

// Celá náhodná postava i s oblečením.
export function generateAll(sex, random = Math.random) {
  return { ...generate(sex, random), outfit: randomOutfit(sex, random) };
}

// Co text říká, zůstane; ostatní doplní náhoda. Napsané se použije na náhodnou postavu,
// takže má vždy přednost. Oblečení se losuje, jen když o něm text mlčí.
export function embellish(text, sex, random = Math.random) {
  const clothes = clothesIn(text);
  const kept = readDescription(text, sex);
  const { ops } = readOps(clothes.text, kept.sex);
  const character = applyOps(generate(kept.sex, random), ops);
  const dressed = clothes.text !== text.normalize('NFC');
  return {
    sex: kept.sex,
    character: { ...character, groom: groomFor(kept.sex, character.groom), outfit: dressed ? kept.character.outfit : randomOutfit(kept.sex, random) },
  };
}

export function saveText(sex, person) {
  return [sex === 'male' ? 'Muž.' : 'Žena.', describe(person), outfitWords(person.outfit, sex)].filter(Boolean).join(' ');
}

const ranges = new Map([...PARAMS, ...FACE_PARAMS].map(([key,,,min = -1]) => [key, min]));
const allowed = {
  comb: ['side', 'forward', 'back', 'up'], part: ['none', 'left', 'right', 'center'],
  tie: ['none', 'ponytail', 'low', 'twintails', 'bun', 'braid', 'braids'],
  crown: ['full', 'receding', 'balding', 'tonsure', 'mohawk'], tip: ['none', 'curled'],
};

// V JSON jsou i nulové hodnoty. Automatické vlastnosti vynecháme, dokud je uživatel nepřepíše.
export function saveConfig(sex, { shape, ...rest }) {
  const full = {};
  for (const key of ranges.keys()) {
    if (!AUTOMATIC.includes(key) || key in shape) full[key] = shape[key] ?? 0;
  }
  return JSON.stringify({ version: 2, sex, shape: full, ...rest }, null, 2);
}

export function loadConfig(text) {
  const invalid = () => { throw new Error('Neplatná konfigurace postavy.'); };
  let { sex, shape, groom, colors, outfit, version } = JSON.parse(text);
  if (!['male', 'female'].includes(sex) || !shape || typeof shape !== 'object' || Array.isArray(shape)) invalid();
  if (version != null && version !== 2) invalid();
  const person = newCharacter(sex);
  person.outfit = loadOutfit(outfit, sex);
  if (version == null && Number.isFinite(shape.age) && shape.age > 0 && shape.age <= 1) {
    shape.age = ageOf(Math.round(30 + 50 * shape.age));
  }
  // Starší konfigurace měly místo věku hloubku vrásek.
  if ('wrinkles' in shape && !('age' in shape)) {
    const { wrinkles, ...rest } = shape;
    shape = Number.isFinite(wrinkles) && wrinkles > 0 ? { ...rest, age: ageOf(35 + 55 * Math.min(1, wrinkles)) } : rest;
  }
  for (const [key, value] of Object.entries(shape)) {
    if (!ranges.has(key) || !Number.isFinite(value) || value < ranges.get(key) || value > 1) invalid();
    person.shape[key] = value;
  }
  const hex = (v) => typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v);
  for (const key of Object.keys(person.colors)) {
    if (!hex(colors?.[key]) && !(key === 'lips' && colors?.lips === null)) invalid();
    person.colors[key] = colors[key];
  }
  if (!hex(groom?.color)) invalid();
  person.groom.color = groom.color;
  for (const part of ['hair', 'beard', 'brow']) {
    for (const [key, base] of Object.entries(person.groom[part])) {
      const value = groom[part]?.[key];
      if (typeof value !== typeof base) invalid();
      if (typeof base === 'number' && !(value >= 0 && value <= 1)) invalid();
      if (typeof base === 'string' && !allowed[key]?.includes(value)) invalid();
      person.groom[part][key] = value;
    }
  }
  if (groomNotes(sex, person.groom).length) invalid();
  return { sex, character: person };
}

export function loadText(text) {
  if (!/^(Muž|Žena)\./i.test(text.trim()) || text.length > 8192) throw new Error('Soubor musí začínat slovem Muž. nebo Žena.');
  const result = readDescription(text.trim(), 'male');
  if (result.unknown.length || result.unseen.length || result.dropped.length) throw new Error('Popis obsahuje nepodporované vlastnosti.');
  return result;
}

export function download(data, name, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function historyOf(initial, restore, back, forward) {
  const entries = [structuredClone(initial)];
  let cursor = 0;
  const sync = () => {
    if (back) back.disabled = cursor === 0;
    if (forward) forward.disabled = cursor === entries.length - 1;
  };
  const go = (step) => {
    if (!entries[cursor + step]) return;
    cursor += step;
    restore(structuredClone(entries[cursor]));
    sync();
  };
  if (back) back.onclick = () => go(-1);
  if (forward) forward.onclick = () => go(1);
  sync();
  // Tlačítka nejsou povinná: krok zpět a vpřed nabízí i vrácená funkce (back, forward).
  return Object.assign((state) => {
    if (JSON.stringify(entries[cursor]) === JSON.stringify(state)) return;
    entries.splice(cursor + 1, Infinity, structuredClone(state));
    if (entries.length > 80) entries.shift();
    cursor = entries.length - 1;
    sync();
  }, { back: () => go(-1), forward: () => go(1) });
}
