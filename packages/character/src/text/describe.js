// Popis pojmenovává viditelné rysy. Přesná nastavení zůstávají v konfiguraci a při přepínání značek.
// Postava = { shape: {parametr: −1…1}, groom, colors: {skin, eyes, lips} }, bez závislosti na scéně. Doplňky z jiných
// modulů (oblečení, chování) nese postava pod vlastními klíči, viz person.js.
import { COLOR_MENU, DEFAULT_COLORS, DEFAULT_HAIR, colorName, colorOf, nearestColorName } from '../colors.js';
import { FACE } from '../face/face.js';
import { normalize } from '@chargen/common';
import { VERY, graded } from './grades.js';
import { GROOM_MENU, NO_BEARD, NO_HAIR, groomFor, groomNotes, groomSex, hasBeard, hasHair } from '../hair/styles.js';
import { SHAPE_MENU } from '../body/adjectives.js';
import { AGES, AUTOMATIC, appearance } from '../body/age.js';
import { PARAMS } from '../body/shape.js';
import { NUMBERS } from './numbers.js';
import { applyOps, clashes, newCharacter, opValues, paintOps, readOps } from './read.js';
import { inside, intersect } from './regions.js';
import { headlines } from './headline.js';
import { sexIn } from './sex.js';

export { newCharacter };

const SAME = 0.0051; // čísla se píšou zaokrouhlená na setiny
const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < SAME : a === b);
const build = (phrases) => applyOps(newCharacter(), phrases.flatMap((p) => p.ops));

// --- slova ---
// Co slova z nabídky udělají s postavou. Význam jim dává čtení textu, takže se popis a čtení nemůžou rozejít.
function toPhrase(text, extra) {
  const { ops } = readOps(text);
  const set = Object.assign({}, ...ops.map((op) => op.set));
  const peak = Math.max(0, ...Object.values(set).map(Math.abs));
  // Oblast, ve které slovo na postavu sedí (průnik oblastí jeho operací), jen u slov, která ji mají.
  const regions = ops.filter((op) => op.is).map((op) => op.is);
  const is = regions.length ? regions.reduce((a, b) => intersect(a, b) ?? a) : undefined;
  // keys = parametry tvaru, které slovo nastaví (i typické hodnoty), peaks = ty, o které mu jde nejvíc,
  // claims = ty, které slovo nastaví vždy (bez typických hodnot)
  const shape = ops[0].set && {
    keys: Object.keys(Object.assign({}, ...ops.map(opValues))),
    peaks: Object.keys(set).filter((k) => peak && Math.abs(set[k]) === peak),
    claims: Object.keys(set),
    sets: set,
  };
  return { text, ops, rank: Math.max(...ops.map((op) => op.rank)), add: ops.some((op) => op.add), ...shape, ...(is && { is }), ...extra };
}
// Přídavné jméno a podstatné jméno, aby šlo víc vlastností spojit: „trochu široký orlí nos“.
const split = (text) => {
  const [, adjective, noun] = /^(\S+[ýáéí]) (.+)$/.exec(text) ?? [];
  return adjective ? { adjective, noun } : {};
};

const GROOM_PARTS = Object.fromEntries(GROOM_MENU.map((menu) => [menu.key, menu]));
const groomWords = ({ noun, shapes, traits, details = [], more, moreTraits }) => [
  // „srostlé obočí“ se dá spojit s „hustým“: „srostlé a husté obočí“.
  ...[...shapes, ...details, ...more].map((text) => toPhrase(text, text.endsWith(` ${noun}`) && split(text).adjective ? { adjective: text.slice(0, -noun.length - 1), noun } : {})),
  ...[...traits, ...moreTraits].map((word) => toPhrase(`${word} ${noun}`, { adjective: word, noun })),
];
const shapeWords = SHAPE_MENU.flatMap(({ noun, words, more }) => [...words, ...more].map((word) => (noun
  ? { text: `${word} ${noun}`, order: 0, adjective: word, noun } : { text: word, order: 1, ...split(word) }))); // části těla až za postavou
const faceWords = FACE.flatMap(({ words, more = [] }, order) => [...words, ...more].map((text) => ({ text, order, ...split(text) })));

// Stupně slova: samotné slovo, silnější tvar a doraz. Slabší stupně („trochu svalnatá“, „hranatější obličej“)
// popis ani náhoda nepoužívají: rozdíl proti obyčejné postavě nebo proti samotnému slovu není vidět. Čtení jim dál
// rozumí. Silnější tvar zůstane, jen když se od předchozího viditelně liší (MIN_STEP), takže „výrazně orlí nos“
// u slova, které už samo sahá skoro k dorazu, nebude. Rozměry zesiluje „velmi“ („velmi vysoká postava“),
// ostatní „výrazně“. Slova, která stupně nemají („býčí krk“), zůstanou celá. Míry viz grades.js.
const DIMENSIONS = /^(dlouh|krátk|velk|mal|širok|úzk|vysok|nízk|tenk|tlust|lehk|těžk|slab|pln|siln|huben|jemn|drsn|výrazn|kulat|hranat|štíhl|drobn|ploch|ostr)[ýáéí] |^oči (blízko|daleko) /;
const MIN_STEP = 0.2;
const SYNONYMS = { velmi: ['hodně'], výrazně: ['hodně'], extrémně: [] };
const DEGREE_WORDS = Object.keys(SYNONYMS);
const EXTREMES = /^(obrovsk|obézn|vychrtl)/;
const NOUN_FIRST = /^(oči|koutky) /;
// Stupeň vložený do výrazu: „velmi velký nos“, „oči velmi blízko u sebe“.
const withDegree = (degree, text) => (!degree ? text : NOUN_FIRST.test(text) ? text.replace(' ', ` ${degree} `) : `${degree} ${text}`);
const setOf = (text) => Object.assign({}, ...readOps(text).ops.map(opValues));
const gap = (a, b) => Math.max(0, ...Object.keys({ ...a, ...b }).map((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0))));
const sameSet = (a, b) => gap(a, b) < 1e-3;
const ladders = new Map();
/**
 * Stupně slova („orlí nos“, „výrazně orlí nos“), seřazené od samotného slova.
 * Každý tvar se ověří čtením; nesedí-li, zůstane obecná předpona.
 * @param {string} text
 * @returns {{ text: string, factor: number, degree?: string, synonyms?: string[] }[]} factor: kolikrát je silnější než samotné slovo
 */
export function ladder(text) {
  if (ladders.has(text)) return ladders.get(text);
  // Slovo, které samo je krajností, silnější stupně nemá: „velmi obrovská postava“ nedává smysl.
  if (EXTREMES.test(text) || readOps(text).ops.some((op) => op.whole)) {
    ladders.set(text, [{ text, factor: 1 }]);
    return ladders.get(text);
  }
  const base = setOf(text);
  const strong = DIMENSIONS.test(`${text} `) ? 'velmi' : 'výrazně';
  const plan = [[withDegree(strong, text), VERY, strong], [withDegree('extrémně', text), Infinity, 'extrémně']];
  const out = [{ text, factor: 1 }];
  let last = base;
  for (let [variant, factor, degree] of plan) {
    const goal = graded(base, factor);
    if (!sameSet(setOf(variant), goal)) variant = withDegree(degree = factor === VERY ? 'velmi' : 'extrémně', text);
    if (gap(goal, last) < MIN_STEP - 1e-9) continue;
    // Stejně silná synonyma, aby se v popisu neopakovalo „velmi … a velmi“.
    const synonyms = [degree, ...SYNONYMS[degree].filter((word) => sameSet(setOf(variant.replace(degree, word)), setOf(variant)))];
    out.push({ text: variant, factor, degree, synonyms });
    last = goal;
  }
  ladders.set(text, out);
  return out;
}
// Základní tvar první: při stejně dobré shodě vyhraje slovo bez stupně.
const grade = (list) => list.flatMap(({ text, adjective, noun, ...rest }) => {
  const steps = ladder(text);
  return [steps.find((s) => s.factor === 1), ...steps.filter((s) => s.factor !== 1)].map(({ text: variant, degree, synonyms, factor }) => {
    const ending = noun && variant.endsWith(` ${noun}`) ? variant.slice(0, -noun.length - 1) : null;
    const tail = NOUN_FIRST.test(variant) ? { noun: variant.split(' ')[0], tail: variant.slice(variant.indexOf(' ') + 1) } : {};
    return toPhrase(variant, { ...rest, word: text, factor, ...(noun && { noun }), ...(ending && { adjective: ending }), ...tail, ...(degree && { degree, synonyms }), ...(factor === Infinity && { extreme: true }) });
  });
});

/** Parametry, které popis nezmiňuje. Text je při čtení nezmění, aplikace jim nechá dosavadní hodnotu. */
export const HIDDEN = ['asymmetry'];

// Části popisu: co porovnávat (view) a jakými slovy a čísly se dá rozdíl popsat.
const WEIGHT = { tie: 10, crown: 10, dreads: 10, braid: 10, part: 3 }; // změní je jen celý střih nebo pěšinka, ty proto musí přijít první
const bare = { hair: (g) => !hasHair(g.hair), beard: (g) => !hasBeard(g.beard), brow: (g) => g.brow.thick < 0.005 };
const shapeView = (keys) => (c) => Object.fromEntries(keys.map((k) => [k, c.shape[k] ?? (AUTOMATIC.includes(k) ? -2 : 0)]));
const groomView = (part, empty) => (c) => (bare[part](c.groom) ? empty : c.groom[part]);
const SECTIONS = {
  body: { view: shapeView(PARAMS.map(([k]) => k)), words: grade(shapeWords), numbers: NUMBERS.body },
  // Nepravidelnost tváře je drobnost, která uživatele nezajímá: popis o ní mlčí.
  face: { view: shapeView(NUMBERS.face.map((n) => n.key).filter((k) => !HIDDEN.includes(k))), words: grade(faceWords), numbers: NUMBERS.face },
  hair: { view: groomView('hair', NO_HAIR), words: groomWords(GROOM_PARTS.hair), numbers: NUMBERS.hair },
  beard: { view: groomView('beard', NO_BEARD), words: groomWords(GROOM_PARTS.beard), numbers: NUMBERS.beard },
  brow: { view: groomView('brow', { thick: 0 }), words: groomWords(GROOM_PARTS.brow), numbers: NUMBERS.brow },
};

// Interní operace drží přesné hodnoty i při odebrání jiné značky.
const exactValue = (number, character) => ({ order: number.order, rank: 3, ops: [number.op(number.get(character))] });

export const SCARS = ['přes levé oko', 'přes pravé oko', 'na levé tváři', 'na pravé tváři', 'přes ústa vlevo', 'přes ústa vpravo'].map((where) => `jizva ${where}`);
const detailWords = [
  'femininní obličej', 'výrazně femininní obličej', 'androgynní obličej', 'maskulinní obličej', 'výrazně maskulinní obličej',
  'bez šedin', 'první šediny', 'šediny', 'úplné zešedivění',
  'bez řídnutí vlasů', 'mírné řídnutí vlasů', 'řídnoucí vlasy', 'silné řídnutí vlasů',
  'pihy', 'jemné pihy', 'výrazné pihy',
  ...SCARS,
  'levá tvář výš', 'pravá tvář výš'].map((text) => toPhrase(text, { order: 0, character: text.endsWith(' obličej'), ...(text.endsWith(' obličej') && { adjective: text.slice(0, -8), noun: 'obličej' }) }));
SECTIONS.face.words.push(...detailWords);
// Věk se popisuje v letech; vrásky a stárnutí obličeje z něj plynou.
// Panel nabízí jen několik věků, popis zvládne každý rok od 18 do 90.
export const AGE_WORDS = AGES.map((years) => `${years} let`);
export const ALL_AGE_WORDS = Array.from({ length: 73 }, (_, i) => `${18 + i} let`).filter((text) => text !== '30 let');
SECTIONS.body.words.unshift(...ALL_AGE_WORDS.map((text) => toPhrase(text, { order: -1 }))); // věk jde v popisu první

// Najde slova, která z obyčejné postavy udělají danou: pokaždé vezme to, které srovná nejvíc hodnot.
function solve({ view, words, numbers }, character, verbal) {
  const goal = view(character);
  const wrong = (c) => {
    const now = view(c);
    return new Map(Object.keys(goal).filter((k) => !same(now[k], goal[k])).map((k) => {
      const error = verbal && typeof goal[k] === 'number' ? (goal[k] - (now[k] ?? 0)) ** 2 : 1;
      return [k, error * (WEIGHT[k] ?? 1)];
    }));
  };
  const total = (map) => [...map.values()].reduce((a, b) => a + b, 0);
  let out = [];
  let current = newCharacter();
  let left = wrong(current);
  while (left.size) {
    let best = null;
    const top = Math.max(0, ...out.map((p) => p.rank));
    const consider = (phrase, handicap) => {
      if (phrase.keys && !phrase.keys.some((k) => left.has(k))) return;
      // Slovo s oblastí smí popsat jen postavu, na kterou opravdu sedí: „orlí“ nikdy nos se zdviženou špičkou.
      if (phrase.is && !inside(goal, phrase.is)) return;
      if (phrase.word && out.some((p) => p.word === phrase.word)) return; // „lehce orlí orlí nos“
      // Slovní popis nedoskládává přesnou hodnotu druhým slovem o téže vlastnosti: „svalnatá postava, velmi velké svaly“.
      // Modifikátor (add) ke stavbě těla patří: „svalnatá postava, úzká ramena“.
      if (verbal && phrase.peaks?.length && out.some((p) => p.add === phrase.add && p.peaks?.some((k) => phrase.peaks.includes(k)))) return;
      // Slova se při čtení použijí podle pořadí rank, ne podle toho, kdy jsme je našli.
      rate([...out, phrase], phrase.rank >= top && !phrase.add ? applyOps(current, phrase.ops) : build([...out, phrase]), handicap);
      // „velké šikmé oči“: někdy slovo sedne, jen když stojí před ostatními.
      if (phrase.keys && phrase.keys.length > 1 && out.length) rate([phrase, ...out], build([phrase, ...out]), handicap + 0.5);
    };
    const rate = (list, next, handicap) => {
      // Holá hlava také nastaví plné boky účesu, ale další změna délky
      // by nechala narůst výchozí sestřih a znovu je zkrátila.
      if (view === SECTIONS.hair.view && hasHair(goal) && !hasHair(next.groom.hair)) return;
      // Slova se nesmějí vyvracet: co z nich čtení sestaví, musí ležet v oblasti každého z nich.
      if (list.some((p) => p.is && !inside(next.shape, p.is))) return;
      // Ani to hlavní, co slovo říká, nesmí jiné slovo popřít: „vykulené veselé oči“ vykulené nejsou.
      if (verbal && list.some((p) => !p.add && p.peaks?.some((k) => next.shape[k] * p.sets[k] <= 0 || Math.abs(next.shape[k] ?? 0) < 0.6 * Math.abs(p.sets[k])))) return;
      const rest = wrong(next);
      const gain = total(left) - total(rest);
      const score = gain * 10 - [...rest.keys()].filter((k) => !left.has(k)).length - handicap;
      if (gain > (verbal ? 0.0001 : 0) && (!best || score > best.score)) best = { list, next, rest, score };
    };
    // Krajní stupeň jen tam, kde se bez něj popis neobejde: „extrémně úzká postava“ místo „úzkých boků“ zní divně.
    for (const phrase of words) consider(phrase, phrase.extreme ? 5 : 0);
    if (!verbal) for (const number of numbers) consider(exactValue(number, character), 1);
    if (!best) break;
    out = best.list;
    current = best.next;
    left = best.rest;
  }
  const works = (list) => total(wrong(build(list))) <= total(left) + 1e-8;
  // Slovo, které pozdější slova celé překryla, je zbytečné.
  for (let i = 0; i < out.length;) {
    const shorter = out.toSpliced(i, 1);
    if (works(shorter)) out.splice(i, 1);
    else i++;
  }
  // Rysy obličeje seřadíme shora dolů, pokud tím pozdější slovo nepřepíše dřívější.
  // Výraz za podstatným jménem („oči dál od sebe“) jde za přídavnými jmény, aby šly spojit.
  // Slova o celém obličeji jdou k sobě a charakter rysů až těsně k podstatnému jménu: „oválný androgynní obličej“.
  const place = (p) => (p.noun !== 'obličej' ? 2 : p.character ? 1 : 0);
  const sorted = out.toSorted((a, b) => (a.order ?? 0) - (b.order ?? 0) || place(a) - place(b) || Number(Boolean(a.tail)) - Number(Boolean(b.tail)));
  return works(sorted) ? sorted : out;
}

// Postava se nikdy nemění na místě: každá změna vytvoří nové části (shape, groom, colors). Výsledek pro tytéž části
// proto stačí spočítat jednou, i když se na něj panel ptá pro každý výběr zvlášť.
function remembered(compute, size = 8) {
  const recent = [];
  return (character, ...args) => {
    const key = [character.shape, character.groom, character.colors, ...args];
    const hit = recent.find((entry) => entry.key.length === key.length && entry.key.every((part, i) => part === key[i]));
    if (hit) return hit.value;
    const value = compute(character, ...args);
    recent.unshift({ key, value });
    recent.length = Math.min(recent.length, size);
    return value;
  };
}

// Vrátí výrazy popisu po větách. Co je na postavě obyčejné, v nich chybí. Výsledek je sdílený, nesmí se měnit.
const phrases = (character, verbal = false) => rememberedPhrases(character, verbal);
const rememberedPhrases = remembered(findPhrases);
function findPhrases(character, verbal) {
  const { groom, colors } = character;
  /** @returns {{ text: string, ops: any[] }[]} */
  const color = (part, noun, value, usual) => {
    if (value === usual) return [];
    const name = colorName(part, value) ?? (verbal ? nearestColorName(part, value) : null);
    return [{ text: name && `${name} ${noun}`, ops: paintOps(part, value) }];
  };
  const section = (part) => {
    const exact = solve(SECTIONS[part], character, false);
    if (!verbal) return exact;
    // Délka má při slovním popisu přednost před implicitní pěšinkou a délkou po stranách.
    if (part === 'hair') {
      const h = groom.hair;
      const plain = h.tie === 'none' && h.crown === 'full' && !h.dreads && !h.nape && !h.fringe && h.comb === 'side';
      if (plain && h.length >= 0.45 && h.part === 'none') {
        const hair = { ...h, sides: 1, part: 'center' };
        return solve(SECTIONS.hair, { ...character, groom: { ...groom, hair } }, true);
      }
    }
    if (exact.every((p) => p.text)) return exact;
    const words = solve(SECTIONS[part], character, true);
    if (part === 'hair' && hasHair(groom.hair) && groom.hair.length < 0.2 && !words.length) {
      return [toPhrase(groom.hair.length < 0.08 ? 'vyholená hlava' : 'ježek')];
    }
    return words;
  };
  const shadow = color('shadow', 'oční stíny', colors.shadow ?? null, null);
  const strength = colors.shadowStrength ?? DEFAULT_COLORS.shadowStrength;
  if (shadow.length && strength !== DEFAULT_COLORS.shadowStrength) {
    const degree = strength < 50 ? 'decentní' : strength > 80 ? 'výrazné' : '';
    if (degree && shadow[0].text) shadow[0].text = degree + ' ' + shadow[0].text;
    shadow[0].ops.push(...paintOps('shadowStrength', strength));
  }
  const hairNoun = hasHair(groom.hair) ? 'vlasy' : hasBeard(groom.beard) ? 'vousy' : 'obočí';
  return [
    section('body'),
    section('face'),
    ['hair', 'beard', 'brow'].flatMap(section),
    [
      ...color('skin', 'kůže', colors.skin, DEFAULT_COLORS.skin), ...color('eyes', 'oči', colors.eyes, DEFAULT_COLORS.eyes),
      ...shadow,
      ...color('hair', hairNoun, groom.color, DEFAULT_HAIR), ...color('lips', 'rty', colors.lips, DEFAULT_COLORS.lips),
    ],
  ];
}

const JOINABLE = new Set(['postava', ...GROOM_MENU.map((m) => m.noun)]);
const joins = (a, b) => a.noun && a.noun === b.noun && !a.tail && (b.adjective || b.tail) && (a.adjective || a.tail)
  && (JOINABLE.has(a.noun) || a.order !== undefined);
const listed = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} a ${words.at(-1)}`);
// Výrazy o stejné části se spojí: „trochu přivřené a zapadlé oči dál od sebe“.
const joined = (run, and = true) => {
  const adjectives = run.filter((p) => !p.tail && !p.character).map((p) => p.adjective);
  return [and ? listed(adjectives) : adjectives.join(' '), ...run.filter((p) => p.character).map((p) => p.adjective), run[0].noun, ...run.filter((p) => p.tail).map((p) => p.tail)].filter(Boolean).join(' ');
};
// Spojená slova čtení použije v jiném pořadí, a kde dvě nastavují totéž, by vyšlo něco jiného: spojí se jen to, co sedí.
const fits = (run, text) => !difference(applyOps(newCharacter(), readOps(text).ops), build(run)).length;
function sentence(list) {
  const out = [];
  for (let i = 0; i < list.length;) {
    let j = i + 1;
    while (j < list.length && joins(list[j - 1], list[j])) j++;
    // S „a“ zní věta lépe, bez něj čtení bere slova ve stejném pořadí jako oddělená.
    let text = null;
    for (; j - i > 1 && !text; j--) text = [true, false].map((and) => joined(list.slice(i, j), and)).find((t) => fits(list.slice(i, j), t));
    if (text) j++;
    out.push(text ?? list[i].text);
    i = j;
  }
  // Celá věta musí znamenat totéž co oddělené výrazy, jinak zůstanou oddělené.
  const text = `${(fits(list, out.join(', ')) ? out : list.map((p) => p.text)).join(', ')}.`;
  return text[0].toUpperCase() + text.slice(1);
}
// Opakovaný stupeň se nahradí stejně silným synonymem: „trochu zapadlé a mírně přivřené oči“.
function vary(lists) {
  const used = new Map();
  const count = (word) => used.get(word) ?? 0;
  return lists.map((list) => list.map((phrase) => {
    if (!phrase.degree) return phrase;
    const word = phrase.synonyms.reduce((a, b) => (count(b) < count(a) ? b : a));
    used.set(word, count(word) + 1);
    if (word === phrase.degree) return phrase;
    const swap = (text) => text?.replace(new RegExp(`(^| )${phrase.degree} `), `$1${word} `);
    return { ...phrase, text: swap(phrase.text), adjective: swap(phrase.adjective), tail: swap(phrase.tail) };
  }));
}
/**
 * Popíše postavu slovy.
 * Bez pohlaví jen podrobnosti. S pohlavím začíná popis úvodní větou o tom nejnápadnějším („Statný muž s holou hlavou.“),
 * která se použije, jen když čtení z celého textu sestaví stejnou postavu jako „Muž.“ a podrobnosti.
 * @type {(character: import('../types.js').Character, sex?: import('../types.js').Sex) => string}
 */
export const describe = remembered(describeAnew);
function describeAnew(character, sex) {
  // Obličej, jaký má postava svého pohlaví sama od sebe („maskulinní“ u muže), se nepopisuje.
  if (sex && character.shape.character === appearance({}, sex).character) {
    const { character: _, ...shape } = character.shape;
    character = { ...character, shape };
  }
  const lists = vary(phrases(character, true));
  const plain = lists.filter((list) => list.length).map(sentence).join(' ');
  if (!sex) return plain;
  const fallback = [sex === 'male' ? 'Muž.' : 'Žena.', plain].filter(Boolean).join(' ');
  const goal = readDescription(fallback, sex).character;
  for (const { text, used } of headlines(lists, sex)) {
    const rest = lists.map((list) => list.filter((p) => !used.has(p))).filter((list) => list.length).map(sentence);
    const full = [text, ...rest].join(' ');
    if (!difference(readDescription(full, sex).character, goal).length) return full;
  }
  return fallback;
}

// --- čtení ---
/**
 * Přečte slovní popis.
 * Pohlaví určí text: nejdřív slova jako „žena“ nebo „rytíř“, pak rod přídavných jmen („vysoká“), pak vousy a culíky.
 * Doplňky si z textu nejdřív vyberou svoje věty, poslední doplněk začíná.
 * @param {string} text
 * @param {import('../types.js').Sex} sex platí, když text pohlaví neprozradí
 * @param {import('../types.js').Extra[]} [parts] viz personWith
 * @returns {import('../types.js').Description}
 */
export function readDescription(text, sex, parts = []) {
  text = text.normalize('NFC');
  const extras = new Map();
  for (const part of parts.toReversed()) {
    const extra = part.read(text);
    extras.set(part.key, extra);
    text = extra.text;
  }
  const endings = (kind) => [...extras.values()].reduce((sum, extra) => sum + (extra.endings?.[kind] ?? 0), 0);
  const read = (/** @type {import('../types.js').Sex} */ as) => {
    const { ops, ...report } = readOps(text, as);
    const character = applyOps(newCharacter(), ops);
    return { ...report, ops, character, clash: clashes(ops, character.shape) };
  };
  const said = sexIn(text);
  let report = read(said ?? sex);
  const male = report.male + endings('male');
  const female = report.female + endings('female');
  /** @type {import('../types.js').Sex} */
  const found = said ?? (male !== female ? (male > female ? 'male' : 'female') : groomSex(report.character.groom)) ?? sex;
  if (found !== (said ?? sex)) report = read(found); // výška v centimetrech se počítá podle pohlaví
  const { character } = report;
  return {
    sex: found, ops: report.ops, remarks: [...new Set(report.remarks)], unknown: report.unknown, unseen: [...report.unseen, ...[...extras.values()].flatMap((extra) => extra.unseen ?? [])], ignored: [...extras.values()].flatMap((extra) => extra.ignored ?? []), guessed: report.guessed, clash: report.clash,
    character: { ...character, groom: groomFor(found, character.groom), ...Object.fromEntries(parts.map(({ key }) => [key, extras.get(key).value(found)])) }, dropped: groomNotes(found, character.groom),
  };
}

// --- značky v panelu ---
// Značka je výraz z popisu: buď na postavě platí, nebo ne. Nikdy nic neposouvá.
const TAGS = new Map([
  ...Object.values(SECTIONS).flatMap(({ words }) => words.map((p) => [p.text, p])),
  ...COLOR_MENU.flatMap(({ part, noun, words }) => words.map((word) => [`${word} ${noun}`, { text: `${word} ${noun}`, color: part, ops: readOps(`${word} ${noun}`).ops }])),
]);
/**
 * Barva, kterou značka nastaví.
 * @param {string} text třeba „hnědé oči“
 * @returns {string} #rrggbb
 */
export const tagColor = (text) => colorOf(TAGS.get(text).color, normalize(text).replace(/ (?:ocni )?\S+$/, ''));
// Kliknutí na tvar vousů ten předchozí nahradí, v textu se sčítají.
const press = (tag, character) => applyOps(character, tag.ops.map((op) => (op.alone ? { ...op, groom: op.alone } : op)));
/**
 * Pohlaví, kterému značka patří („culík“ ženě, „knír“ muži), nebo null.
 * @param {string} text
 * @returns {?import('../types.js').Sex}
 */
export const tagSex = (text) => groomSex(press(TAGS.get(text), newCharacter()).groom);

/**
 * Klíče, ve kterých se dvě postavy liší. Barvy a hodnoty holé hlavy nebo tváře se porovnávají jen tak, jak jsou vidět.
 * @param {import('../types.js').Character} a
 * @param {import('../types.js').Character} b
 * @returns {string[]}
 */
export function difference(a, b) {
  const flat = ({ shape, groom, colors }) => ({
    ...shape, 'color.skin': colors.skin, 'color.eyes': colors.eyes, 'color.lips': colors.lips ?? 0, 'color.hair': groom.color,
    'color.shadow': colors.shadow ?? 0, 'color.shadowStrength': colors.shadow ? colors.shadowStrength ?? DEFAULT_COLORS.shadowStrength : 0,
    ...Object.fromEntries(['hair', 'beard', 'brow'].flatMap((part) => Object.entries(SECTIONS[part].view({ groom })).map(([k, v]) => [`${part}.${k}`, v]))),
  });
  const [x, y] = [flat(a), flat(b)];
  return Object.keys({ ...x, ...y }).filter((k) => AUTOMATIC.includes(k) ? !same(x[k], y[k]) : !same(x[k] ?? 0, y[k] ?? 0));
}

// Vrátí test, jestli značka na postavě platí: buď je v popisu, nebo by na postavě nic nezměnila.
// Slovo s oblastí platí, kdykoli postava leží v jeho oblasti, i když popis zvolil jiná slova.
export function tagTest(character) {
  const said = new Set(phrases(character).flat().map((p) => p.text));
  return (text) => {
    const tag = TAGS.get(text);
    return said.has(text) || (tag.is ? inside(character.shape, tag.is) : !difference(press(tag, character), character).length);
  };
}
export const hasTag = (character, text) => tagTest(character)(text);
// Jen výrazy, které v popisu opravdu jsou (bez těch, které by jen nic nezměnily).
export function saidTest(character) {
  const said = new Set(phrases(character).flat().map((p) => p.text));
  return (text) => said.has(text);
}

// Zapne značku, zapnutou vypne.
export function toggleTag(character, text) {
  const tag = TAGS.get(text);
  const rebuild = (list) => ({ ...character, ...build(list) }); // doplňky postavy zůstanou
  const list = phrases(character).flat();
  if (hasTag(character, text)) {
    if (tag.color) return applyOps(character, paintOps(tag.color, null));
    if (list.some((p) => p.text === text)) return rebuild(list.filter((p) => p.text !== text));
    // Platí jen díky oblasti: vypnutí vrátí jeho pevné hodnoty do výchozího tvaru.
    if (tag.is) return applyOps(character, [{ rank: 2, set: Object.fromEntries(Object.keys(tag.ops.reduce((a, op) => ({ ...a, ...op.set }), {})).map((k) => [k, 0])) }]);
    return character;
  }
  if (!tag.keys) return press(tag, character);
  // Dřívější slovo, kterému nové přepíše to hlavní, už neplatí: po „kulatém“ obličeji zbude jen „hranatý“.
  // Slovo s oblastí zůstane, dokud na postavu i s novou značkou sedí („malý“ a „orlí“ nos spolu jdou).
  const after = applyOps(character, tag.ops).shape;
  const kept = list.filter((p) => !(p.add === tag.add && p.peaks?.some((k) => tag.claims.includes(k))) && !(p.is && !inside(after, p.is)));
  return applyOps(kept.length < list.length ? rebuild(kept) : character, tag.ops);
}
