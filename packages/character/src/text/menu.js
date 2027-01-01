import { SHAPE_MENU } from '../body/adjectives.js';
import { FACE } from '../face/face.js';
import { BEARD_LABELS, GROOM_MENU, MUSTACHE_LABELS, NO_BEARD, beardLengthOf, beardSizes, beardStyle, changeBeard, changeMustache, composeBeard, hasBeard, mustacheStyle, resizeBeard } from '../hair/styles.js';
import { ageOf, yearsOf } from '../body/age.js';
import { COLOR_MENU, paintedColors, DEFAULT_HAIR } from '../colors.js';
import { readOps } from './read.js';
import { SCARS, AGE_WORDS, hasTag, ladder, saidTest, tagColor, tagTest, toggleTag } from './describe.js';

// Nabídka levého panelu: každá vlastnost je jeden výběr. Slova z jedné části nabídky se tu dělí podle toho,
// co spolu nejde („malá“ a „vysoká“ postava), od toho, co se kombinuje („vysoká“ a „hubená“).
// Řádek: [popisek, text výchozí volby, slova z nabídky]. Slovo bez podstatného jména dostane to z nabídky.
const SHAPE_ROWS = {
  Postava: [
    ['Stavba těla', 'průměrná', ['vychrtlá', 'hubená', 'drobná', 'štíhlá', 'atletická', 'svalnatá', 'statná', 'mohutná', 'podsaditá', 'zavalitá', 'baculatá', 'tlustá', 'obézní']],
    ['Výška', 'průměrná', ['malá', 'vysoká', 'obrovská'], ['height']],
  ],
  'Části těla': [
    ['Nohy', 'průměrné', ['dlouhé nohy', 'krátké nohy']],
    ['Paže', 'průměrné', ['dlouhé ruce', 'krátké ruce']],
    ['Ramena', 'průměrná', ['široká ramena', 'úzká ramena']],
    ['Hrudník', 'průměrný', ['mohutný hrudník', 'úzký hrudník']],
    ['Břicho', 'průměrné', ['velké břicho', 'ploché břicho']],
    ['Boky', 'průměrné', ['široké boky', 'úzké boky']],
    ['Hlava', 'průměrná', ['velká hlava', 'malá hlava']],
    ['Krk', 'průměrný', ['dlouhý krk', 'krátký krk', 'silný krk', 'tenký krk', 'labutí krk', 'býčí krk']],
  ],
};
const FACE_ROWS = {
  'Tvar hlavy': [
    ['Charakter rysů', 'podle pohlaví', ['výrazně femininní obličej', 'femininní obličej', 'androgynní obličej', 'maskulinní obličej', 'výrazně maskulinní obličej']],
    ['Obličej', 'průměrný', ['kulatý obličej', 'oválný obličej', 'protáhlý obličej', 'hranatý obličej', 'srdčitý obličej', 'diamantový obličej', 'hubený obličej', 'baculatý obličej', 'jemný obličej', 'drsný obličej', 'dětský obličej']],
  ],
  Čelo: [
    ['Výška', 'průměrná', ['vysoké čelo', 'nízké čelo']],
    ['Šířka', 'průměrná', ['široké čelo', 'úzké čelo']],
    ['Tvar', 'rovné', ['vyklenuté čelo', 'ustupující čelo']],
    ['Nadočnicové oblouky', 'průměrné', ['výrazné nadočnicové oblouky', 'jemné nadočnicové oblouky']],
  ],
  Oči: [
    ['Velikost', 'průměrná', ['velké oči', 'malé oči']],
    ['Tvar', 'obyčejný', ['mandlové oči', 'kulaté oči', 'šikmé oči', 'smutné oči', 'přivřené oči']],
    ['Hloubka', 'průměrná', ['zapadlé oči', 'vypouklé oči']],
    ['Rozestup', 'průměrný', ['oči blízko u sebe', 'oči daleko od sebe']],
  ],
  Nos: [
    ['Velikost', 'průměrná', ['velký nos', 'malý nos']],
    ['Délka', 'průměrná', ['dlouhý nos', 'krátký nos']],
    ['Šířka', 'průměrná', ['široký nos', 'úzký nos']],
    ['Tvar', 'rovný', ['orlí nos', 'zdvižený nos', 'bambulatý nos', 'špičatý nos']],
  ],
  Ústa: [
    ['Rty', 'průměrné', ['plné rty', 'úzké rty']],
    ['Horní ret', 'průměrný', ['plný horní ret', 'tenký horní ret']],
    ['Spodní ret', 'průměrný', ['plný spodní ret', 'tenký spodní ret']],
    ['Hloubka', 'průměrná', ['zapadlá ústa', 'vystouplá ústa']],
    ['Šířka úst', 'průměrná', ['široká ústa', 'malá ústa']],
    ['Koutky', 'rovně', ['koutky nahoru', 'koutky dolů']],
  ],
  Líce: [
    ['Lícní kosti', 'průměrné', ['výrazné lícní kosti', 'jemné lícní kosti']],
    ['Výška lícních kostí', 'průměrná', ['vysoké lícní kosti', 'nízké lícní kosti']],
    ['Tváře', 'průměrné', ['plné tváře', 'propadlé tváře']],
  ],
  'Čelist a brada': [
    ['Čelist', 'průměrná', ['široká čelist', 'úzká čelist']],
    ['Brada', 'průměrná', ['výrazná brada', 'malá brada', 'špičatá brada', 'hranatá brada', 'vystouplá brada', 'ustupující brada']],
  ],
  Uši: [
    ['Velikost', 'průměrná', ['velké uši', 'malé uši']],
    ['Tvar', 'obyčejné', ['odstávající uši', 'přilehlé uši', 'kulaté uši', 'špičaté uši']],
  ],
};
// U vlasů: shapes jsou celé výrazy, traits dostanou podstatné jméno, details jsou celé výrazy.
const GROOM_ROWS = {
  hair: [
    ['Účes', 'výchozí', 'shapes', null],
    ['Délka', 'výchozí', 'traits', ['krátké', 'polodlouhé', 'dlouhé']],
    ['Hustota', 'průměrná', 'traits', ['husté', 'řídké']],
    ['Řídnutí', 'podle věku', 'shapes', ['bez řídnutí vlasů', 'mírné řídnutí vlasů', 'řídnoucí vlasy', 'silné řídnutí vlasů']],
    ['Vlnitost', 'výchozí', 'traits', ['rovné', 'vlnité', 'kudrnaté']],
    ['Úprava', 'výchozí', 'traits', ['učesané', 'rozcuchané']],
    ['Pěšinka', 'výchozí', 'details', ['pěšinka vlevo', 'pěšinka uprostřed', 'pěšinka vpravo']],
    ['Ofina', 'podle účesu', 'details', ['ofina']],
  ],
  beard: [
    ['Knír', 'bez kníru', 'shapes', Object.values(MUSTACHE_LABELS), 'mustache'],
    ['Vousy', 'bez vousů', 'shapes', Object.entries(BEARD_LABELS).filter(([style]) => style !== 'none').map(([, label]) => label), 'style'],
    ['Délka', 'výchozí', 'traits', ['krátké', 'dlouhé'], 'length'],
    ['Hustota', 'průměrná', 'traits', ['husté', 'řídké'], 'density'],
    ['Vlnitost', 'výchozí', 'traits', ['rovné', 'vlnité', 'kudrnaté'], 'curl'],
  ],
  brow: [
    ['Tvar', 'výchozí', 'shapes', null],
    ['Hustota', 'průměrná', 'traits', ['husté', 'řídké']],
    ['Tloušťka', 'průměrná', 'traits', ['tlusté', 'tenké']],
    ['Délka', 'průměrná', 'traits', ['dlouhé', 'krátké']],
    ['Klenutí', 'výchozí', 'traits', ['klenuté']],
  ],
};

const strip = (word, noun) => (noun && word.endsWith(` ${noun}`) ? word.slice(0, -noun.length - 1) : word);

/**
 * Skupiny výběrů pro jednotlivé karty. Volba: { label, tag }, tag je výraz z popisu.
 * @type {Record<string, { title: string, key?: string, rows: import('../types.js').MenuRow[] }[]>}
 */
export const PICK_MENU = {
  // Karta Postava i karta Barvy mají jen jednu skupinu bez nadpisu.
  shape: [{
    title: '', rows: [{ label: 'Věk', age: true, options: AGE_WORDS.map((tag) => ({ label: tag, tag })) }, ...SHAPE_MENU.flatMap(({ title, noun }) => SHAPE_ROWS[title].map(([label, none, list, only]) => ({
      label, none, body: true, only, options: list.map((word) => ({ label: noun ? word : strip(word, word.split(' ').at(-1)), tag: noun ? `${word} ${noun}` : word })),
    })))],
  }],
  // Tvar hlavy je první, bez vlastního nadpisu.
  face: FACE.map(({ title }) => ({
    title: title === 'Tvar hlavy' ? '' : title, key: title, rows: FACE_ROWS[title].map(([label, none, list]) => ({
      label, none, options: list.map((word) => ({ label: shortLabel(word), tag: word })),
    })),
  })),
  hair: GROOM_MENU.map((part) => ({
    title: part.title, key: part.key, rows: GROOM_ROWS[part.key].map(([label, none, kind, list, beard]) => ({
      label, none, beard, options: (list ?? part[kind]).map((word) => ({
        label: kind === 'shapes' ? word : shortLabel(word),
        tag: kind === 'traits' ? `${word} ${part.noun}` : word,
      })),
    })),
  })),
  color: [{
    title: '', rows: [
      ...COLOR_MENU.map(({ part, title, noun, words }) => ({
        label: title, none: 'výchozí', color: part, options: words.map((word) => ({ label: word, tag: `${word} ${noun}` })),
      })),
      { label: 'Šedivění', none: 'podle věku', options: ['bez šedin', 'první šediny', 'šediny', 'úplné zešedivění'].map((tag) => ({ label: tag, tag })) },
      { label: 'Ruměnec', none: 'bez ruměnce', options: ['růžové tváře', 'rudé tváře'].map((tag) => ({ label: shortLabel(tag), tag })) },
      { label: 'Pihy', none: 'bez pih', options: [['jemné', 'jemné pihy'], ['pihy', 'pihy'], ['výrazné', 'výrazné pihy']].map(([label, tag]) => ({ label, tag })) },
      { label: 'Jizva', none: 'bez jizvy', options: SCARS.map((tag) => ({ label: tag.slice(6), tag })) },
    ],
  }],
};

// Popisek volby bez podstatného jména, které je už v názvu řádku: „velké oči“ → „velké“.
function shortLabel(word) {
  const special = { 'oči blízko u sebe': 'blízko u sebe', 'oči daleko od sebe': 'daleko od sebe' };
  if (special[word]) return special[word];
  if (/^(pěšinka|koutky) /.test(word)) return word.replace(/^\S+ /, '');
  if (word === 'ofina') return 'ofina';
  const parts = word.split(' ');
  return parts.length > 1 ? parts.slice(0, -1).join(' ').replace(/ nadočnicové$/, '').replace(/ lícní$/, '') : word;
}

/** Všechny výrazy, které nabídka obsahuje (pro kontrolu úplnosti). */
export const PICK_TAGS = Object.values(PICK_MENU).flatMap((groups) => groups.flatMap(({ rows }) => rows.flatMap(({ options }) => options.map((o) => o.tag))));

// Která volba řádku na postavě platí. Přednost má výraz, který je v popisu; potom první, který by na postavě
// nic nezměnil; jinak výchozí volba ('').
// Popis může slovo odstupňovat („nepatrně plné tváře“). Výběr pak ukáže právě tenhle stupeň.
const BODY_TAGS = new Set(SHAPE_MENU.flatMap(({ noun, words, more = [] }) => [...words, ...more].map((w) => (noun ? `${w} ${noun}` : w))));
const FACE_TAGS = new Set(FACE.flatMap(({ words, more = [] }) => [...words, ...more]));
// Odstupňované tvary volby („nepatrně plnější“, „lehce srdčitý“), bez základního.
const variants = (tag) => (FACE_TAGS.has(tag) || BODY_TAGS.has(tag) ? ladder(tag).filter((s) => s.factor !== 1).map((s) => s.text) : []);
/**
 * Která volba řádku na postavě platí, i odstupňovaná („nepatrně plné tváře“).
 * @param {import('../types.js').Character} character
 * @param {import('../types.js').MenuRow} row
 * @returns {string} výraz z popisu, '' = výchozí volba
 */
export function picked(character, row) {
  const { beard } = character.groom;
  if (row.age) return `${yearsOf(character.shape.age)} let`; // i věk, který výběr nenabízí
  if (row.body) return planOf(character.shape).get(row)?.tag ?? '';
  if (row.beard === 'mustache') return MUSTACHE_LABELS[mustacheStyle(beard)] ?? '';
  if (row.beard === 'style') return beardStyle(beard) === 'none' ? '' : BEARD_LABELS[beardStyle(beard)];
  if (row.beard === 'length') return row.options[beardSizes(beard).indexOf(beardLengthOf(beard))]?.tag ?? '';
  const said = saidTest(character);
  // Bez vlasů popis jmenuje barvu u vousů nebo obočí („černé obočí“); výběr ji ukáže stejně.
  if (row.color === 'hair') {
    const nouns = ['vlasy', 'vousy', 'obočí'];
    const found = row.options.find((o) => nouns.some((noun) => said(o.tag.replace(/ vlasy$/, ` ${noun}`))));
    if (found) return found.tag;
  }
  const exact = row.options.find((o) => said(o.tag));
  if (exact) return exact.tag;
  for (const o of row.options) for (const variant of variants(o.tag)) if (said(variant)) return variant;
  const test = tagTest(character);
  return row.options.find((o) => test(o.tag))?.tag ?? '';
}
/**
 * Popisek volby, i odstupňované: „nepatrně plné“.
 * @param {import('../types.js').MenuRow} row
 * @param {string} tag
 * @returns {[string, ?import('../types.js').MenuRow['options'][number]]} popisek a volba, ke které stupeň patří
 */
export function pickLabel(row, tag) {
  for (const o of row.options) {
    if (o.tag === tag) return [o.label, o];
    if (variants(o.tag).includes(tag)) {
      // Popisek bez podstatného jména, které volba v popisku vynechává („nos“, „oči“).
      const noun = o.tag.split(' ').filter((word) => !o.label.split(' ').includes(word));
      return [tag.split(' ').filter((word) => !noun.includes(word)).join(' '), o];
    }
  }
  return [tag, null];
}

// --- stavba těla a její modifikátory ---
// Stavba dá tělu všechny rozměry, ostatní výběry karty Tělo se k nim přičtou: dlouhé ruce jsou u každé stavby jinak
// dlouhé a po změně stavby zůstanou. V JSON jsou jen výsledné rozměry, výběry se poznají z nich (planOf).
const BODY_ROWS = PICK_MENU.shape[0].rows.filter((row) => row.body);
const [BUILD, ...MODIFIERS] = BODY_ROWS;
const effect = (row, tag) => Object.fromEntries(Object.entries(Object.assign({}, ...readOps(tag).ops.map((op) => ({ ...op.like, ...op.set }))))
  .filter(([key]) => !row.only || row.only.includes(key)));
for (const row of BODY_ROWS) for (const option of row.options) option.effect = effect(row, option.tag);
const keysOf = (row) => [...new Set(row.options.flatMap((o) => Object.keys(o.effect)))];
const MODIFIED_BY = new Map(MODIFIERS.map((row) => [row, keysOf(row)]));
const PLAN_KEYS = [...new Set(BODY_ROWS.flatMap(keysOf))];
const FIXED = PLAN_KEYS.filter((key) => ![...MODIFIED_BY.values()].some((keys) => keys.includes(key))); // určuje je jen stavba
const added = (a = 0, b = 0) => Math.round(Math.min(1, Math.max(-1, a + b)) * 100) / 100;
const CHOICE = 0.01; // při stejné shodě vyhraje plán s méně výběry

// Výběry, které postavu vystihují nejlépe: Map řádek → volba (nebo undefined).
const plans = new WeakMap();
function planOf(shape) {
  if (plans.has(shape)) return plans.get(shape);
  let best = null;
  for (const build of [undefined, ...BUILD.options]) {
    const base = build?.effect ?? {};
    const miss = (keys, extra = {}) => keys.reduce((sum, key) => sum + ((shape[key] ?? 0) - added(base[key], extra[key])) ** 2, 0);
    const plan = new Map([[BUILD, build]]);
    let cost = miss(FIXED) + (build ? CHOICE : 0);
    for (const [row, keys] of MODIFIED_BY) {
      let [chosen, least] = [undefined, miss(keys)];
      for (const option of row.options) {
        const c = miss(keys, option.effect) + CHOICE;
        if (c < least) [chosen, least] = [option, c];
      }
      plan.set(row, chosen);
      cost += least;
    }
    if (!best || cost < best.cost) best = { cost, plan };
  }
  plans.set(shape, best.plan);
  return best.plan;
}
const sizes = (plan) => Object.fromEntries(PLAN_KEYS.map((key) => [key,
  added(plan.get(BUILD)?.effect[key], MODIFIERS.reduce((sum, row) => sum + (plan.get(row)?.effect[key] ?? 0), 0))]));
// Tělo po změně jednoho výběru. Co je na postavě doladěné posuvníky, zůstane, pokud pak výběry dál platí.
function reshaped(shape, row, tag) {
  const before = planOf(shape);
  const plan = new Map(before).set(row, row.options.find((o) => o.tag === tag));
  const [from, to] = [sizes(before), sizes(plan)];
  const build = (value) => {
    const next = { ...shape };
    for (const key of PLAN_KEYS) {
      next[key] = value(key);
      if (!next[key]) delete next[key];
    }
    return next;
  };
  const tuned = build((key) => (from[key] === to[key] ? shape[key] : added(shape[key], to[key] - from[key])));
  const kept = planOf(tuned);
  const next = BODY_ROWS.every((r) => kept.get(r) === plan.get(r)) ? tuned : build((key) => to[key]);
  plans.set(next, plan); // na dorazu vyjdou dvě volby stejně („vysoká“ i „obrovská“ statná postava), platí ta vybraná
  return next;
}

/**
 * Vybere v řádku novou volbu. Předchozí se zruší, výchozí volba ('') jen zruší předchozí.
 * @param {import('../types.js').Character} character
 * @param {import('../types.js').MenuRow} row
 * @param {string} tag
 * @returns {import('../types.js').Character} nová postava, původní nezmění
 */
export function pick(character, row, tag) {
  const before = picked(character, row);
  if (before === tag) return character;
  // Barva se jen přebarví: slovo „vlasy“ by holé hlavě přidalo účes.
  if (row.color === 'hair') return { ...character, groom: { ...character.groom, color: tag ? tagColor(tag) : DEFAULT_HAIR } };
  if (row.color) return { ...character, colors: paintedColors(character.colors, row.color, tag ? tagColor(tag) : null) };
  if (row.age) return { ...character, shape: { ...character.shape, age: ageOf(parseInt(tag, 10)) } };
  if (row.body) return { ...character, shape: reshaped(character.shape, row, tag) };
  // Samotné „dlouhé vousy“ v popisu už nemusí obsahovat slovo „plnovous“.
  // Obnovení délky proto musí vycházet z typu vousů přímo na postavě.
  if (row.beard === 'style' || row.beard === 'mustache') {
    const [labels, change] = row.beard === 'style' ? [BEARD_LABELS, changeBeard] : [MUSTACHE_LABELS, changeMustache];
    const style = Object.keys(labels).find((key) => labels[key] === tag) ?? 'none';
    return { ...character, groom: { ...character.groom, beard: change(character.groom.beard, style) } };
  }
  if (row.beard === 'length') {
    const { groom } = character;
    if (!hasBeard(groom.beard)) return character;
    if (tag) return { ...character, groom: { ...groom, beard: resizeBeard(groom.beard, beardSizes(groom.beard)[row.options.findIndex((o) => o.tag === tag)]) } };
    const { mustache, chin, jaw, burns, soul } = composeBeard(beardStyle(groom.beard), mustacheStyle(groom.beard));
    // Oholený knír zůstane oholený i u plnovousu, ke kterému jinak patří.
    return { ...character, groom: { ...groom, beard: { ...groom.beard, mustache: groom.beard.mustache && mustache, chin, jaw, burns, soul } } };
  }
  if (row.beard === 'density' || row.beard === 'curl') {
    if (tag) return toggleTag(character, tag);
    const { groom } = character;
    const beard = { ...groom.beard, [row.beard]: NO_BEARD[row.beard] };
    return { ...character, groom: { ...groom, beard } };
  }
  let next = before ? toggleTag(character, before) : character;
  if (tag && !hasTag(next, tag)) next = toggleTag(next, tag);
  return next;
}
