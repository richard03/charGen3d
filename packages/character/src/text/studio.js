import { describe, ladder, newCharacter, readDescription } from './describe.js';
import { GROOM_MENU, emptyGroom, groomFor, groomNotes } from '../hair/styles.js';
import { ageOf, AUTOMATIC } from '../body/age.js';
import { SHAPE_RANGES as ranges } from '../body/shape.js';
import { FACE, FACE_KEYS, EAR_POINT_SCALE } from '../face/face.js';
import { SHAPE_MENU } from '../body/adjectives.js';
import { applyOps, readOps } from './read.js';
import { sexIn } from './sex.js';

// Každý výběr používá stejná česká slova jako editor. Slovní popis postavu jednoznačně neurčuje: určí, co jmenuje,
// a o zbytku rozhodne náhoda (viz individualize). Jednoznačný je až JSON (saveConfig).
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
const WOMANLY = /^(úzká ramena|široké boky|úzký hrudník|srdčitý obličej|oválný obličej|jemný obličej|dětský obličej|jemné nadočnicové|plné rty|malý nos|zdvižený nos|velké oči|mandlové oči|výrazné lícní kosti|vysoké lícní kosti|úzká čelist|špičatá brada|malá brada|labutí krk|dlouhý krk|tenký krk|malá ústa|malá hlava|koutky nahoru)/;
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

  const skin = chance(0.85) ? choose(...NATURAL.skin) : '';
  const makeup = /^(hnědá|tmavá)$/.test(skin) ? DARK_MAKEUP : MAKEUP;
  const traits = [
    male ? 'Muž' : 'Žena',
    ...words,
    male ? choose('', '', '', 'výrazně maskulinní obličej') : choose('', '', '', 'výrazně femininní obličej'),
    choose('', '', 'pihy', 'jemné pihy', 'výrazné pihy'),
    `${years} let`,
    ...grooming,
    `${hairColor} ${bald ? 'obočí' : 'vlasy'}`,
    `${choose(...NATURAL.eyes)} oči`,
    skin ? `${skin} kůže` : '',
    !male && chance(0.85) ? `${choose(...makeup.lips)} rty` : '',
    !male && chance(0.85) ? `${choose(...makeup.shadow)} oční stíny` : '',
    choose('', '', 'levá tvář výš', 'pravá tvář výš'),
  ];
  return readDescription(traits.filter(Boolean).join('. '), sex).character;
}

// --- Náhodný popis ---
// Náhodná postava vzniká z krátkého popisu: pohlaví a 1–4 další základní charakteristiky (stavba, věk, kůže,
// vlasy) a 0–5 zvláštních rysů (oči, rty, nos, vousy, pihy…). Co popis nezmíní, doplní individualize.
const AGES = { male: ['mladík', 'mladý muž', 'starší muž', 'stařec', '20 let', '45 let', '60 let'], female: ['dívka', 'mladá žena', 'starší žena', 'stařena', '20 let', '45 let', '60 let'] };
export function randomDescription(sex, random = Math.random) {
  const choose = (list) => list[Math.floor(random() * list.length)];
  const male = sex === 'male';
  const at = male ? 0 : 1;
  const weighted = (table) => {
    const entries = Object.entries(table).filter(([, w]) => w[at] > 0);
    let left = random() * entries.reduce((sum, [, w]) => sum + w[at], 0);
    return (entries.find(([, w]) => (left -= w[at]) < 0) ?? entries.at(-1))[0];
  };
  const cut = weighted(CUTS);
  const bald = cut === 'holá hlava';
  // Základní charakteristiky: pohlaví vždy, k němu 1–4 z ostatních.
  const basics = {
    build: () => `${degreed(`${weighted(Object.fromEntries(BUILDS.map((w) => [w, BUILD_LEAN[w] ?? [1, 1]])))} postava`, random)}`,
    age: () => choose(AGES[sex]),
    skin: () => `${choose(NATURAL.skin)} kůže`,
    hairColor: () => `${choose(NATURAL.hair)} ${bald ? 'obočí' : 'vlasy'}`,
    cut: () => cut,
  };
  const chosen = shuffled(Object.keys(basics), random).slice(0, 1 + Math.floor(random() * 4));
  // Zvláštní rysy: 0–5, každý jiný parametr.
  const taken = new Set();
  const specifics = [];
  const take = (text) => {
    const { keys } = meaning(text);
    if (keys.some((k) => taken.has(k))) return;
    keys.forEach((k) => taken.add(k));
    specifics.push(text);
  };
  const extras = [
    () => `${choose(NATURAL.eyes)} oči`,
    () => `${choose(NATURAL.lips)} rty`,
    () => choose(['pihy', 'jemné pihy', 'výrazné pihy']),
    () => `${weighted(BROW_TRAITS)} obočí`,
    () => weighted(BROWS),
    ...(male ? [() => weighted(BEARDS)] : []),
    ...(!bald ? [() => `${choose(['vlnité', 'kudrnaté', 'rovné', 'rozcuchané', 'husté', 'řídké'])} vlasy`] : []),
    ...FEATURES.map((group) => () => {
      const pool = group.filter((text) => random() < lean(text, at));
      return pool.length ? degreed(choose(pool), random) : null;
    }),
  ];
  const count = Math.floor(random() * 6);
  for (const make of shuffled(extras, random)) {
    if (specifics.length >= count) break;
    const text = make();
    if (text) take(text);
  }
  const words = [...chosen.map((key) => basics[key]()), ...specifics];
  const sentence = (text) => text[0].toUpperCase() + text.slice(1);
  // „Stařec“ už pohlaví říká sám, „Muž. Stařec.“ by bylo dvakrát.
  const who = words.findIndex((word) => AGES[sex].includes(word) && sexIn(word));
  const first = who >= 0 ? words.splice(who, 1)[0] : male ? 'Muž' : 'Žena';
  return [first, ...words].map(sentence).join('. ') + '.';
}

// --- Co popis neurčí ---
// Stejný popis dává pokaždé trochu jinou postavu: parametry, o kterých text mlčí, se mírně odchýlí od výchozích
// hodnot, barva vlasů a očí je některá přirozená, pleť se mírně liší a věk leží mezi 24 a 42 lety. Odchylky jsou
// tak malé, aby je popis nemusel jmenovat a postava odpovídala tomu, co si člověk pod textem představí.
// Rozhoduje seed: dokud se nezmění, úprava textu změní jen to, co text nově řekne. Každý parametr má vlastní
// náhodu ze seedu, takže nezávisí na tom, které jiné parametry text určil.
const VARIED = [...ranges.keys()].filter((key) => ranges.get(key).min === -1 && !AUTOMATIC.includes(key) && key !== 'age');
const SPREAD = 0.15; // největší odchylka parametru
const NARROW = { noseHump: 0.08, foreheadSlope: 0.1 }; // u nich už malá hodnota má vlastní slovo („rovný nos“)
const MILD_SKIN = ['bledá', 'tělová', 'tělová', 'tělová', 'růžová'];
// Líčení žen, když se o něm text nezmíní. Odstíny blízké pleti jsou častější než výrazné.
const MAKEUP = {
  shadow: ['hnědé', 'hnědé', 'bronzové', 'bronzové', 'růžové', 'švestkové', 'kouřové'],
  lips: ['malinové', 'malinové', 'korálové', 'růžové', 'červené', 'vínové'],
};
// Na tmavé pleti by hnědé stíny nebyly vidět a světlé rty by působily nepatřičně.
const DARK_MAKEUP = { shadow: ['zlaté', 'bronzové', 'bronzové', 'fialové'], lips: ['malinové', 'vínové', 'vínové', 'červené'] };
const isDark = (skin) => [1, 3, 5].reduce((sum, i) => sum + parseInt(skin.slice(i, i + 2), 16), 0) < 270;
// Běžné účesy, když text střih nejmenuje (holá hlava, číro nebo dredy by si pod „muž“ nikdo nepředstavil).
const COMMON_CUTS = {
  male: ['sestřih', 'sestřih', 'sestřih', 'ježek', 'podhol', 'patka'],
  female: ['dlouhé vlasy', 'dlouhé vlasy', 'rozpuštěné vlasy', 'vlasy s ofinou', 'mikádo', 'culík', 'cop', 'drdol', 'pixie'],
};
const STYLE = ['length', 'tie', 'crown', 'dreads', 'sides', 'fringe'];
const restyles = (op) => op.groom && [emptyGroom(), applyOps(newCharacter(), readOps('dlouhé vlasy').ops).groom]
  .some((groom) => STYLE.some((key) => op.groom(groom).hair[key] !== groom.hair[key]));
function seeded(seed, key) {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 0x85ebca6b) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = Math.imul(h ^ (h >>> 15), h | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const newSeed = () => Math.floor(Math.random() * 2 ** 31);
function varyShape(shape, keys, touched, seed) {
  for (const key of keys) {
    if (touched.has(key) || key in shape) continue;
    const random = seeded(seed, key);
    shape[key] = Math.round((random() - random()) * (NARROW[key] ?? SPREAD) * 100) / 100;
  }
}

// Jeden hlavní rys obličeje a nanejvýš dva slabší z jiných oblastí.
// Uši a krk mohou doplnit tvář, samy o sobě by ji příliš nezměnily.
const FACE_VARIATION = VARIED.filter((key) => FACE_KEYS.includes(key));
export function randomFace(sex, current, random = Math.random) {
  const shape = Object.fromEntries(Object.entries(current).filter(([key]) => !FACE_KEYS.includes(key)));
  const taken = new Set();
  const count = 1 + Number(random() < 0.85) + Number(random() < 0.45);
  let chosen = 0;
  for (const { title, words } of shuffled(FACE, random)) {
    if (!chosen && (title === 'Uši' || title === 'Krk')) continue;
    const pool = words.filter((word) => {
      if (ORDINARY.test(word) || random() >= lean(word, sex === 'male' ? 0 : 1)) return false;
      const { keys, set, peak } = meaning(word);
      if (current.fat >= 0.25 && set.cheeks > 0) return false;
      return peak >= 0.6 && !keys.some((key) => taken.has(key));
    });
    if (!pool.length) continue;
    const word = pool[Math.floor(random() * pool.length)];
    const { keys, peak } = meaning(word);
    const values = readDescription(word, sex).character.shape;
    // Jedno slovo může měnit i osm parametrů. Omezíme součet jejich účinků.
    const length = Math.hypot(...Object.values(values));
    const strength = chosen ? 0.42 + random() * 0.25 : 0.72 + random() * 0.18;
    const scale = Math.min(strength / peak, (chosen ? 0.8 : 1.18) / length, 1);
    for (const [key, value] of Object.entries(values)) {
      if (FACE_KEYS.includes(key)) shape[key] = Math.round(value * scale * 100) / 100;
    }
    keys.forEach((key) => taken.add(key));
    if (++chosen === count) break;
  }
  varyShape(shape, FACE_VARIATION, taken, Math.floor(random() * 2 ** 31));
  return shape;
}

// ops: operace přečtené z textu (readDescription), podle nich se pozná, co text určil.
export function individualize(character, sex, ops, seed) {
  const touched = new Set(ops.flatMap((op) => [...Object.keys(op.set ?? {}), ...Object.keys(op.like ?? {}), ...Object.keys(op.is ?? {}), ...(op.unset ?? [])]));
  const shape = { ...character.shape };
  varyShape(shape, VARIED, touched, seed);
  if (!touched.has('age') && !('age' in shape)) shape.age = ageOf(24 + Math.floor(seeded(seed, 'age')() * 19));
  // Barvy: co text nepojmenuje, vybere se z přirozených odstínů.
  const painted = new Set(ops.map((op) => op.paint?.part).filter(Boolean));
  const recolors = (op) => op.groom && ['#010203', '#fefdfc'].some((color) => op.groom({ ...emptyGroom(), color }).color !== color);
  const extra = [];
  const pick = (key, list) => list[Math.floor(seeded(seed, key)() * list.length)];
  if (!painted.has('eyes')) extra.push(`${pick('eyes', NATURAL.eyes)} oči`);
  if (!painted.has('skin')) extra.push(`${pick('skin', MILD_SKIN)} kůže`);
  let { colors } = character;
  if (sex === 'female') {
    const makeup = painted.has('skin') && isDark(colors.skin) ? DARK_MAKEUP : MAKEUP;
    if (!painted.has('lips')) extra.push(`${pick('lips', makeup.lips)} rty`);
    if (!painted.has('shadow') && !painted.has('shadowStrength')) {
      extra.push(`${pick('shadow', makeup.shadow)} oční stíny`);
      colors = { ...colors, shadowStrength: 50 + 5 * Math.floor(seeded(seed, 'shadowStrength')() * 6) };
    }
  }
  // Střih: když ho text neurčí, nejdřív náhodný běžný a na něj, co text o vlasech říká (barva, vlny…).
  let { groom } = character;
  if (!ops.some(restyles)) {
    const cut = applyOps({ ...character, groom: emptyGroom() }, readOps(pick('cut', COMMON_CUTS[sex]), sex).ops.filter((op) => op.groom));
    groom = applyOps(cut, ops.filter((op) => op.groom)).groom;
  }
  // Barva vlasů jen jako barva: slovo „vlasy“ by holé hlavě vrátilo vlasy.
  if (!ops.some(recolors)) groom = { ...groom, color: applyOps(newCharacter(), readOps(`${pick('hair', NATURAL.hair)} vlasy`).ops).groom.color };
  const colored = applyOps({ ...character, shape, groom, colors }, extra.flatMap((text) => readOps(text, sex).ops).filter((op) => op.paint));
  return { ...colored, groom: groomFor(sex, colored.groom) };
}

// parts u následujících funkcí jsou doplňky postavy z jiných modulů, viz person.js.
export function saveText(sex, person, parts = []) {
  return [describe(person, sex), ...parts.map((part) => part.words(person[part.key] ?? part.empty(sex), sex))].filter(Boolean).join(' ');
}

const allowed = {
  comb: ['side', 'forward', 'back', 'up'], part: ['none', 'left', 'right', 'center'],
  tie: ['none', 'ponytail', 'low', 'twintails', 'bun', 'braid', 'braids'],
  crown: ['full', 'receding', 'balding', 'tonsure', 'mohawk'], tip: ['none', 'curled', 'drooping'],
};

// V JSON jsou i nulové hodnoty. Automatické vlastnosti vynecháme, dokud je uživatel nepřepíše.
// Klíče doplňků (outfit, behavior) se zapíšou tak, jak na postavě jsou.
export function saveConfig(sex, { shape, groom, colors, ...extras }) {
  const full = {};
  for (const key of ranges.keys()) {
    if (!AUTOMATIC.includes(key) || key in shape) full[key] = Math.min(shape[key] ?? 0, ranges.get(key).max);
  }
  return JSON.stringify({ version: 3, sex, shape: full, groom, colors, ...extras }, null, 2);
}

// Doplňky, které v parts nejsou, se přeskočí: samotný modul postavy přečte i soubor s oblečením.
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
      const value = groom[part]?.[key];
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

export function loadText(text, parts = []) {
  // První věta musí říct, jestli jde o muže, nebo ženu: „Muž.“, „Statná žena s copem.“
  if (!sexIn(text.trim().split('.')[0]) || text.length > 8192) throw new Error('Soubor musí začínat větou o muži nebo ženě.');
  const result = readDescription(text.trim(), 'male', parts);
  if (result.unknown.length || result.unseen.length || result.dropped.length) throw new Error('Popis obsahuje nepodporované vlastnosti.');
  return result;
}
