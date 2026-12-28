import { SHAPE_MENU } from '../body/adjectives.js';
import { FACE } from '../face/face.js';
import { BEARD_LABELS, GROOM_MENU, MUSTACHE_LABELS, NO_BEARD, beardLengthOf, beardSizes, beardStyle, changeBeard, changeMustache, composeBeard, hasBeard, mustacheStyle, resizeBeard } from '../hair/styles.js';
import { ageOf } from '../body/age.js';
import { COLOR_MENU, paintedColors, DEFAULT_HAIR } from '../colors.js';
import { SCARS, AGE_WORDS, ALL_AGE_WORDS, hasTag, ladder, saidTest, tagColor, tagTest, toggleTag } from './describe.js';

// Nabídka levého panelu: každá vlastnost je jeden výběr. Slova z jedné části nabídky se tu dělí podle toho,
// co spolu nejde („malá“ a „vysoká“ postava), od toho, co se kombinuje („vysoká“ a „hubená“).
// Řádek: [popisek, text výchozí volby, slova z nabídky]. Slovo bez podstatného jména dostane to z nabídky.
const SHAPE_ROWS = {
  Postava: [
    ['Výška', 'průměrná', ['malá', 'vysoká', 'obrovská']],
    ['Stavba', 'průměrná', ['vychrtlá', 'hubená', 'drobná', 'štíhlá', 'atletická', 'svalnatá', 'statná', 'mohutná', 'podsaditá', 'zavalitá', 'baculatá', 'tlustá', 'obézní']],
  ],
  'Části těla': [
    ['Nohy', 'průměrné', ['dlouhé nohy', 'krátké nohy']],
    ['Paže', 'průměrné', ['dlouhé ruce', 'krátké ruce']],
    ['Ramena', 'průměrná', ['široká ramena', 'úzká ramena']],
    ['Hrudník', 'průměrný', ['mohutný hrudník', 'úzký hrudník']],
    ['Břicho', 'průměrné', ['velké břicho', 'ploché břicho']],
    ['Boky', 'průměrné', ['široké boky', 'úzké boky']],
    ['Hlava', 'průměrná', ['velká hlava', 'malá hlava']],
  ],
};
const FACE_ROWS = {
  'Tvar hlavy': [
    ['Charakter rysů', 'automaticky', ['výrazně femininní obličej', 'femininní obličej', 'androgynní obličej', 'maskulinní obličej', 'výrazně maskulinní obličej']],
    ['Vrásky', 'podle věku', ['hladká pleť', 'jemné vrásky', 'vrásky', 'hluboké vrásky']],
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
  Krk: [
    ['Délka', 'průměrná', ['dlouhý krk', 'krátký krk']],
    ['Síla', 'průměrná', ['silný krk', 'tenký krk', 'labutí krk', 'býčí krk']],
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

// Skupiny výběrů pro jednotlivé karty. Volba: { label, tag }, tag je výraz z popisu.
export const PICK_MENU = {
  // Karta Postava i karta Barvy mají jen jednu skupinu bez nadpisu.
  shape: [{
    title: '', rows: [{ label: 'Věk', none: '30 let', noneAt: 1, options: AGE_WORDS.map((tag) => ({ label: tag, tag })), also: ALL_AGE_WORDS }, ...SHAPE_MENU.flatMap(({ title, noun }) => SHAPE_ROWS[title].map(([label, none, list]) => ({
      label, none, options: list.map((word) => ({ label: noun ? word : strip(word, word.split(' ').at(-1)), tag: noun ? `${word} ${noun}` : word })),
    })))],
  }],
  // Tvar hlavy je hned pod výrazem tváře, bez vlastního nadpisu.
  face: FACE.map(({ title }) => ({
    title: title === 'Tvar hlavy' ? '' : title, rows: FACE_ROWS[title].map(([label, none, list]) => ({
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

// Všechny výrazy, které nabídka obsahuje (pro kontrolu úplnosti).
export const PICK_TAGS = Object.values(PICK_MENU).flatMap((groups) => groups.flatMap(({ rows }) => rows.flatMap(({ options }) => options.map((o) => o.tag))));

// Která volba řádku na postavě platí. Přednost má výraz, který je v popisu; potom první, který by na postavě
// nic nezměnil; jinak výchozí volba ('').
// Popis může slovo odstupňovat („nepatrně plné tváře“). Výběr pak ukáže právě tenhle stupeň.
const BODY_TAGS = new Set(SHAPE_MENU.flatMap(({ noun, words, more = [] }) => [...words, ...more].map((w) => (noun ? `${w} ${noun}` : w))));
const FACE_TAGS = new Set(FACE.flatMap(({ words, more = [] }) => [...words, ...more]));
// Odstupňované tvary volby („nepatrně plnější“, „lehce srdčitý“), bez základního.
const variants = (tag) => (FACE_TAGS.has(tag) || BODY_TAGS.has(tag) ? ladder(tag).filter((s) => s.factor !== 1).map((s) => s.text) : []);
export function picked(character, row) {
  const { beard } = character.groom;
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
  // Výraz, který výběr nenabízí, ale popis ho použil („37 let“).
  const other = row.also?.find((tag) => said(tag));
  if (other) return other;
  const test = tagTest(character);
  return row.options.find((o) => test(o.tag))?.tag ?? '';
}
// Popisek volby, i odstupňované: „nepatrně plné“. Druhá hodnota je volba, ke které stupeň patří.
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

// Vybere v řádku novou volbu. Předchozí se zruší, výchozí volba ('') jen zruší předchozí.
export function pick(character, row, tag) {
  const before = picked(character, row);
  if (before === tag) return character;
  // Barva se jen přebarví: slovo „vlasy“ by holé hlavě přidalo účes.
  if (row.color === 'hair') return { ...character, groom: { ...character.groom, color: tag ? tagColor(tag) : DEFAULT_HAIR } };
  if (row.color) return { ...character, colors: paintedColors(character.colors, row.color, tag ? tagColor(tag) : null) };
  if (row.also) { // věk
    const { age, ...shape } = character.shape;
    return { ...character, shape: tag ? { ...shape, age: ageOf(parseInt(tag, 10)) } : shape };
  }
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
