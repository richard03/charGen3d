import { clothesIn, loadOutfit, outfitWords, randomOutfit } from '../clothes/outfit.js';
import { describe, ladder, newCharacter, readDescription } from './describe.js';
import { GROOM_MENU, groomFor, groomNotes } from '../hair/styles.js';
import { ageOf, AUTOMATIC } from '../shape/age.js';
import { PARAMS } from '../shape/shape.js';
import { FACE, FACE_PARAMS } from '../face/face.js';
import { SHAPE_MENU } from '../shape/adjectives.js';
import { applyOps, readOps } from './read.js';
import { sexIn } from './sex.js';

// Každý výběr používá stejná česká slova jako editor. Postava vzniká jen z textu,
// takže stejný popis dá vždy stejnou postavu.
const meanings = new Map();
// Parametry, které slovo nastaví, a nejsilnější z nich.
function meaning(text) {
  if (!meanings.has(text)) {
    const { ops } = readOps(text);
    const set = Object.assign({}, ...ops.map((op) => op.set ?? {}));
    // Klíče i s typickými hodnotami a mezemi oblasti, aby se náhodná slova nevyvracela („orlí“ a „zdvižený“).
    const keys = [...new Set(ops.flatMap((op) => [...Object.keys(op.set ?? {}), ...Object.keys(op.like ?? {}), ...Object.keys(op.is ?? {})]))];
    meanings.set(text, { set, keys, peak: Math.max(0, ...Object.values(set).map(Math.abs)) });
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
// Preference podle pohlaví: váhy [muž, žena]. Účesy jen pro jedno pohlaví (culíky, kouty) mají u druhého nulu,
// protože by je čtení stejně odebralo.
const CUTS = {
  'sestřih': [10, 1], 'ježek': [6, 0.3], 'podhol': [5, 0.7], 'patka': [4, 1], 'kouty': [4, 0], 'holá hlava': [4, 0],
  'dlouhé vlasy': [2, 6], 'rozpuštěné vlasy': [1, 6], 'vlasy s ofinou': [1, 4], 'mikádo': [0.3, 4], 'pixie': [0.2, 2],
  'shag': [1, 2], 'mulet': [2, 0.3], 'dredy': [1, 1], 'afro': [1.5, 1.5], 'číro': [0.4, 0.1],
  'culík': [0, 5], 'dva culíky': [0, 1.5], 'cop': [0, 4], 'dva copy': [0, 3], 'drdol': [0, 4],
};
const BEARDS = {
  'dvoudenní strniště': [5, 0], 'plnovous': [4, 0], 'kruhová bradka': [3, 0], 'kozí bradka': [2, 0], 'knír': [2, 0],
  'mroží knír': [1, 0], 'licousy': [1, 0], 'kotlety': [1, 0], 'řídítka': [0.5, 0], 'vousy do copu': [0.5, 0],
};
const BROWS = { 'přirozené obočí': [3, 3], 'rovné obočí': [3, 1], 'obloukové obočí': [1, 4], 'zalomené obočí': [1.5, 1.5], 'srostlé obočí': [1, 0.2] };
const BROW_TRAITS = { 'husté': [3, 1], 'řídké': [1, 1], 'tlusté': [2, 0.5], 'tenké': [0.5, 3], 'klenuté': [1, 3] };
const BUILD_LEAN = { 'svalnatá': [3, 0.7], 'statná': [2.5, 1], 'atletická': [2, 1.2], 'obrovská': [1.5, 0.3], 'podsaditá': [1.5, 0.8],
  'štíhlá': [0.7, 3], 'malá': [0.5, 1.5], 'vysoká': [1.5, 0.8], 'hubená': [1, 1.5], 'baculatá': [0.8, 1.3] };
// Rysy, které u jednoho pohlaví bývají častější: ten druhý je dostane jen zřídka.
const MANLY = /^(široká ramena|mohutný hrudník|hranatý obličej|drsný obličej|výrazné nadočnicové|široká čelist|hranatá brada|výrazná brada|silný krk|býčí krk|orlí nos|velký nos|široký nos|úzké rty|krátký krk|velká hlava|propadlé tváře)/;
const WOMANLY = /^(úzká ramena|široké boky|úzký hrudník|srdčitý obličej|oválný obličej|jemný obličej|dětský obličej|jemné nadočnicové|plné rty|malý nos|zdvižený nos|velké oči|mandlové oči|výrazné lícní kosti|úzká čelist|špičatá brada|malá brada|labutí krk|dlouhý krk|tenký krk|malá ústa|malá hlava|koutky nahoru)/;
const lean = (text, at) => (MANLY.test(text) ? [1.6, 0.25] : WOMANLY.test(text) ? [0.25, 1.6] : [1, 1])[at];

export function generate(sex, random = Math.random) {
  const choose = (...list) => list[Math.floor(random() * list.length)];
  const chance = (p) => random() < p;
  const male = sex === 'male';
  const at = male ? 0 : 1;
  // Výběr podle vah [muž, žena].
  const weighted = (table) => {
    const entries = Object.entries(table).filter(([, w]) => w[at] > 0);
    let left = random() * entries.reduce((sum, [, w]) => sum + w[at], 0);
    return (entries.find(([, w]) => (left -= w[at]) < 0) ?? entries.at(-1))[0];
  };
  const hair = weighted(CUTS);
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
  const build = take(`${weighted(Object.fromEntries(BUILDS.map((w) => [w, BUILD_LEAN[w] ?? [1, 1]])))} postava`);
  // Tělesný tuk už rozšiřuje tváře i čelist při tvarování sítě.
  const fuller = (meaning(build).set.fat ?? 0) >= 0.25;
  for (const group of FEATURES) {
    for (const text of shuffled(group, random)) {
      if (fuller && (meaning(text).set.cheeks ?? 0) > 0) continue;
      if (chance(0.3 * lean(text, at))) take(text);
    }
  }

  const grooming = [hair];
  const hairColor = choose(...NATURAL.hair);
  if (!bald && chance(0.4)) grooming.push(`${choose('vlnité', 'kudrnaté', 'rovné', 'rozcuchané', 'husté', 'řídké')} vlasy`);
  if (male && chance(0.55)) grooming.push(weighted(BEARDS));
  if (chance(0.5)) grooming.push(weighted(BROWS));
  if (chance(0.4)) grooming.push(`${weighted(BROW_TRAITS)} obočí`);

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
  return [describe(person, sex), outfitWords(person.outfit, sex)].filter(Boolean).join(' ');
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
  // První věta musí říct, jestli jde o muže, nebo ženu: „Muž.“, „Statná žena s copem.“
  if (!sexIn(text.trim().split('.')[0]) || text.length > 8192) throw new Error('Soubor musí začínat větou o muži nebo ženě.');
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
