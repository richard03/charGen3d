import { clothesIn } from '../clothes/outfit.js';
// Popis pojmenovává viditelné rysy. Přesná nastavení zůstávají v konfiguraci a při přepínání značek.
// Postava = { outfit, shape: {parametr: −1…1}, groom, colors: {skin, eyes, lips} }, bez závislosti na scéně.
import { COLOR_MENU, DEFAULT_COLORS, DEFAULT_HAIR, colorName, colorOf, nearestColorName } from '../color/colors.js';
import { FACE, FACE_KEYS } from '../face/face.js';
import { normalize } from '../grades.js';
import { GROOM_MENU, NO_BEARD, NO_HAIR, groomFor, groomNotes, groomSex, hasBeard, hasHair } from '../hair/styles.js';
import { SHAPE_MENU } from '../shape/adjectives.js';
import { AGES, AUTOMATIC } from '../shape/age.js';
import { PARAMS } from '../shape/shape.js';
import { NUMBERS } from './numbers.js';
import { applyOps, newCharacter, paintOps, readOps } from './read.js';
import { sexIn } from './sex.js';

export { newCharacter };

const SAME = 0.0051; // čísla se píšou zaokrouhlená na setiny
const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < SAME : a === b);
const build = (phrases) => applyOps(newCharacter(), phrases.flatMap((p) => p.ops));

// --- slova ---
// Co slova z nabídky udělají s postavou. Význam jim dává čtení textu, takže se popis a čtení nemůžou rozejít.
const GRADED = ['', 'trochu ', 'velmi ', 'dost ', 'extrémně ', 'nepatrně '];
function toPhrase(text, extra) {
  const { ops } = readOps(text);
  const set = Object.assign({}, ...ops.map((op) => op.set));
  const peak = Math.max(0, ...Object.values(set).map(Math.abs));
  // keys = parametry tvaru, které slovo nastaví, peaks = ty, o které mu jde nejvíc
  const shape = ops[0].set && { keys: Object.keys(set), peaks: Object.keys(set).filter((k) => peak && Math.abs(set[k]) === peak) };
  return { text, ops, rank: Math.max(...ops.map((op) => op.rank)), ...shape, ...extra };
}
// Přídavné jméno a podstatné jméno, aby šlo víc vlastností spojit: „trochu široký orlí nos“.
const split = (text) => {
  const [, adjective, noun] = /^(\S+[ýáéí]) (.+)$/.exec(text) ?? [];
  return adjective ? { adjective, noun } : {};
};

const GROOM_PARTS = Object.fromEntries(GROOM_MENU.map((menu) => [menu.key, menu]));
const groomWords = ({ noun, shapes, traits, details = [], more, moreTraits }) => [
  ...[...shapes, ...details, ...more].map((text) => toPhrase(text)),
  ...[...traits, ...moreTraits].map((word) => toPhrase(`${word} ${noun}`, { adjective: word, noun })),
];
const shapeWords = SHAPE_MENU.flatMap(({ noun, words, more }) => [...words, ...more].map((word) => (noun
  ? { text: `${word} ${noun}`, adjective: word, noun } : { text: word })));
const faceWords = FACE.flatMap(({ words, more = [] }, order) => [...words, ...more].map((text) => ({ text, order, ...split(text) })));
const grade = (list) => GRADED.flatMap((prefix) => list.map(({ text, adjective, ...rest }) => toPhrase(adjective || !/^(oči|koutky) /.test(text) ? prefix + text : text.replace(' ', ` ${prefix}`), {
  ...rest, ...(adjective && { adjective: prefix + adjective }),
})));

// Parametry, které popis nezmiňuje. Text je při čtení nezmění, aplikace jim nechá dosavadní hodnotu.
export const HIDDEN = ['asymmetry'];

// Části popisu: co porovnávat (view) a jakými slovy a čísly se dá rozdíl popsat.
const WEIGHT = { tie: 10, crown: 10, dreads: 10, braid: 10, part: 3 }; // změní je jen celý střih nebo pěšinka, ty proto musí přijít první
const bare = { hair: (g) => !hasHair(g.hair), beard: (g) => !hasBeard(g.beard), brow: (g) => g.brow.thick < 0.005 };
const shapeView = (keys) => (c) => Object.fromEntries(keys.map((k) => [k, c.shape[k] ?? (AUTOMATIC.includes(k) ? -2 : 0)]));
const groomView = (part, empty) => (c) => (bare[part](c.groom) ? empty : c.groom[part]);
const SECTIONS = {
  body: { view: shapeView(PARAMS.map(([k]) => k)), words: grade(shapeWords), numbers: NUMBERS.body },
  // Nepravidelnost tváře je drobnost, která uživatele nezajímá: popis o ní mlčí.
  face: { view: shapeView(FACE_KEYS.filter((k) => !HIDDEN.includes(k))), words: grade(faceWords), numbers: NUMBERS.face },
  hair: { view: groomView('hair', NO_HAIR), words: groomWords(GROOM_PARTS.hair), numbers: NUMBERS.hair },
  beard: { view: groomView('beard', NO_BEARD), words: groomWords(GROOM_PARTS.beard), numbers: NUMBERS.beard },
  brow: { view: groomView('brow', { thick: 0 }), words: groomWords(GROOM_PARTS.brow), numbers: NUMBERS.brow },
};

// Interní operace drží přesné hodnoty i při odebrání jiné značky.
const exactValue = (number, character) => ({ order: number.order, rank: 3, ops: [number.op(number.get(character))] });

const detailWords = [
  'femininní obličej', 'výrazně femininní obličej', 'neutrální obličej', 'maskulinní obličej', 'výrazně maskulinní obličej',
  'hladká pleť', 'jemné vrásky', 'vrásky', 'hluboké vrásky',
  'bez šedin', 'první šediny', 'šediny', 'úplné zešedivění',
  'bez řídnutí vlasů', 'mírné řídnutí vlasů', 'řídnoucí vlasy', 'silné řídnutí vlasů',
  'pihy', 'jemné pihy', 'výrazné pihy',
  'levá tvář výš', 'pravá tvář výš'].map((text) => toPhrase(text, { order: 0 }));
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
      // Slova se při čtení použijí podle pořadí rank, ne podle toho, kdy jsme je našli.
      rate([...out, phrase], phrase.rank >= top ? applyOps(current, phrase.ops) : build([...out, phrase]), handicap);
      // „velké šikmé oči“: někdy slovo sedne, jen když stojí před ostatními.
      if (phrase.keys && phrase.keys.length > 1 && out.length) rate([phrase, ...out], build([phrase, ...out]), handicap + 0.5);
    };
    const rate = (list, next, handicap) => {
      // Holá hlava také nastaví plné boky účesu, ale další změna délky
      // by nechala narůst výchozí sestřih a znovu je zkrátila.
      if (view === SECTIONS.hair.view && hasHair(goal) && !hasHair(next.groom.hair)) return;
      const rest = wrong(next);
      const gain = total(left) - total(rest);
      const score = gain * 10 - [...rest.keys()].filter((k) => !left.has(k)).length - handicap;
      if (gain > (verbal ? 0.0001 : 0) && (!best || score > best.score)) best = { list, next, rest, score };
    };
    for (const phrase of words) consider(phrase, 0);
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
  const sorted = out.toSorted((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return works(sorted) ? sorted : out;
}

// Vrátí výrazy popisu po větách. Co je na postavě obyčejné, v nich chybí.
function phrases(character, verbal = false) {
  const { groom, colors } = character;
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
  const hairNoun = hasHair(groom.hair) ? 'vlasy' : hasBeard(groom.beard) ? 'vousy' : 'obočí';
  return [
    section('body'),
    section('face'),
    ['hair', 'beard', 'brow'].flatMap(section),
    [
      ...color('skin', 'kůže', colors.skin, DEFAULT_COLORS.skin), ...color('eyes', 'oči', colors.eyes, DEFAULT_COLORS.eyes),
      ...color('hair', hairNoun, groom.color, DEFAULT_HAIR), ...color('lips', 'rty', colors.lips, DEFAULT_COLORS.lips),
    ],
  ];
}

const JOINABLE = new Set(['postava', ...GROOM_MENU.map((m) => m.noun)]);
const joins = (a, b) => a.adjective && b.adjective && a.noun === b.noun && (JOINABLE.has(a.noun) || a.order !== undefined);
export const describe = (character) => phrases(character, true).filter((list) => list.length).map((list) => {
  const parts = list.map((phrase, i) => (joins(phrase, list[i + 1] ?? {}) ? `${phrase.adjective} ` : `${phrase.text}${i < list.length - 1 ? ', ' : '.'}`)).join('');
  return parts[0].toUpperCase() + parts.slice(1);
}).join(' ');

// --- čtení ---
// Vrátí { sex, character, unknown, unseen, guessed, dropped }, viz readOps. Pohlaví určí text: nejdřív slova jako „žena“
// nebo „rytíř“, pak rod přídavných jmen („vysoká“), pak vousy a culíky. Když text nic neprozradí, platí sex.
// dropped jsou věty o tom, co postava jiného pohlaví mít nemůže, a proto se nepoužilo.
export function readDescription(text, sex) {
  const clothes = clothesIn(text);
  text = clothes.text;
  const read = (as) => {
    const { ops, ...report } = readOps(text, as);
    return { ...report, character: applyOps(newCharacter(), ops) };
  };
  const said = sexIn(text);
  let report = read(said ?? sex);
  const { male, female } = report;
  const found = said ?? (male !== female ? (male > female ? 'male' : 'female') : groomSex(report.character.groom)) ?? sex;
  if (found !== (said ?? sex)) report = read(found); // výška v centimetrech se počítá podle pohlaví
  const { character } = report;
  return {
    sex: found, unknown: report.unknown, unseen: [...report.unseen, ...clothes.unsupported], guessed: report.guessed,
    character: { ...character, outfit: clothes.outfit(found), groom: groomFor(found, character.groom) }, dropped: groomNotes(found, character.groom),
  };
}

// --- značky v panelu ---
// Značka je výraz z popisu: buď na postavě platí, nebo ne. Nikdy nic neposouvá.
const TAGS = new Map([
  ...Object.values(SECTIONS).flatMap(({ words }) => words.map((p) => [p.text, p])),
  ...COLOR_MENU.flatMap(({ part, noun, words }) => words.map((word) => [`${word} ${noun}`, { text: `${word} ${noun}`, color: part, ops: readOps(`${word} ${noun}`).ops }])),
]);
export const tagColor = (text) => colorOf(TAGS.get(text).color, normalize(text).replace(/ \S+$/, ''));
// Kliknutí na tvar vousů ten předchozí nahradí, v textu se sčítají.
const press = (tag, character) => applyOps(character, tag.ops.map((op) => (op.alone ? { ...op, groom: op.alone } : op)));
// Pohlaví, kterému značka patří („culík“ ženě, „knír“ muži), nebo null.
export const tagSex = (text) => groomSex(press(TAGS.get(text), newCharacter()).groom);

// Klíče, ve kterých se dvě postavy liší. Barvy a hodnoty holé hlavy nebo tváře se porovnávají jen tak, jak jsou vidět.
export function difference(a, b) {
  const flat = ({ shape, groom, colors, outfit }) => ({
    'clothes.outfit': JSON.stringify(outfit),
    ...shape, 'color.skin': colors.skin, 'color.eyes': colors.eyes, 'color.lips': colors.lips ?? 0, 'color.hair': groom.color,
    ...Object.fromEntries(['hair', 'beard', 'brow'].flatMap((part) => Object.entries(SECTIONS[part].view({ groom })).map(([k, v]) => [`${part}.${k}`, v]))),
  });
  const [x, y] = [flat(a), flat(b)];
  return Object.keys({ ...x, ...y }).filter((k) => AUTOMATIC.includes(k) ? !same(x[k], y[k]) : !same(x[k] ?? 0, y[k] ?? 0));
}

// Vrátí test, jestli značka na postavě platí: buď je v popisu, nebo by na postavě nic nezměnila.
export function tagTest(character) {
  const said = new Set(phrases(character).flat().map((p) => p.text));
  return (text) => said.has(text) || !difference(press(TAGS.get(text), character), character).length;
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
  const rebuild = (list) => ({ ...build(list), outfit: character.outfit });
  const list = phrases(character).flat();
  if (hasTag(character, text)) {
    if (tag.color) return applyOps(character, paintOps(tag.color, null));
    return list.some((p) => p.text === text) ? rebuild(list.filter((p) => p.text !== text)) : character;
  }
  if (!tag.keys) return press(tag, character);
  // Dřívější slovo, kterému nové přepíše to hlavní, už neplatí: po „kulatém“ obličeji zbude jen „hranatý“.
  const kept = list.filter((p) => !p.peaks?.some((k) => tag.keys.includes(k)));
  return applyOps(kept.length < list.length ? rebuild(kept) : character, tag.ops);
}
