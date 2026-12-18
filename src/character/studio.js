import { loadOutfit, outfitWords } from '../clothes/outfit.js';
import { describe, newCharacter, readDescription } from './describe.js';
import { groomNotes } from '../hair/styles.js';
import { ageOf, AUTOMATIC } from '../shape/age.js';
import { PARAMS } from '../shape/shape.js';
import { FACE_PARAMS } from '../face/face.js';

// Každý výběr používá stejná česká slova jako editor.
export function generate(sex, random = Math.random) {
  const choose = (...list) => list[Math.floor(random() * list.length)];
  const cuts = ['sestřih', 'dlouhé vlasy', 'dredy', 'afro', 'mikádo', 'podhol', 'patka', 'vlasy s ofinou', 'pixie', 'shag'];
  if (sex === 'female') cuts.push('culík', 'cop', 'dva copy', 'drdol');
  else cuts.push('holá hlava', 'ježek', 'kouty');
  const hair = choose(...cuts);
  const age = choose('', '', '20 let', '45 let', '60 let', '75 let', '85 let');
  const color = choose('černé', 'rezavé', 'blond', 'tmavě hnědé', 'kaštanové');
  const build = choose('štíhlá postava', 'atletická postava', 'statná postava', 'vysoká postava', 'drobná postava', 'baculatá postava');
  // Tělesný tuk už rozšiřuje tváře i čelist při tvarování sítě.
  const fuller = build === 'statná postava' || build === 'baculatá postava';
  const traits = [
    sex === 'male' ? 'Muž' : 'Žena', build,
    sex === 'male' ? choose('', '', 'výrazně maskulinní obličej', 'neutrální obličej', 'maskulinní obličej')
      : choose('', '', 'výrazně femininní obličej', 'neutrální obličej', 'femininní obličej'),
    sex === 'male' ? choose('', '', 'trochu široká čelist', 'trochu výrazná brada')
      : choose('', '', 'trochu úzká čelist', 'trochu malá brada'),
    choose('dlouhé nohy', 'široká ramena', 'úzké boky', 'krátké nohy', ''),
    // Dvě míry vystouplosti lící, výrazné krajní tvary zůstávají pro ruční zadání.
    choose('oválný obličej', 'oválný obličej', 'trochu kulatý obličej', fuller ? 'nepatrně kulatý obličej' : 'kulatý obličej',
      'nepatrně výrazné lícní kosti', 'trochu výrazné lícní kosti',
      'hranatý obličej', 'hranatý obličej', 'nepatrně plné tváře', fuller ? '' : 'trochu plné tváře'),
    choose('široký nos', 'orlí nos', 'malý nos', 'dlouhý nos', 'zdvižený nos'),
    choose('plné rty', 'plné rty', 'trochu malá ústa', 'nepatrně malá ústa',
      'nepatrně široká ústa', '', 'úzké rty', 'úzké rty', '', ''),
    choose('', '', 'pihy', 'jemné pihy'), age, hair,
    color + (hair === 'holá hlava' ? ' obočí' : ' vlasy'),
    choose('modré oči', 'zelené oči', 'šedé oči', 'oříškové oči', 'tmavě hnědé oči'),
    choose('bledá kůže', 'opálená kůže', 'olivová kůže', 'snědá kůže', 'hnědá kůže', ''),
    choose('', '', 'levá tvář výš', 'pravá tvář výš'),
  ];
  return readDescription(traits.filter(Boolean).join('. '), sex).character;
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
