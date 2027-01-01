// Čtení volného českého popisu bez umělé inteligence: slovníky a pravidla, která přídavné jméno přiřadí k podstatnému.
// Výsledkem jsou operace { rank, set | groom | paint }. Použijí se podle pořadí rank: nejdřív celkový dojem („elf“, „starý“),
// pak tvary, míry a nakonec přesná čísla. Na pořadí vět v textu proto téměř nezáleží.
import { COLOR_NOUNS, COLOR_WORDS, DEFAULT_COLORS, DEFAULT_HAIR, NATURAL_SHADOW, paintedColors, colorOf, impliedPart } from '../colors.js';
import { FACE_KEYS } from '../face/face.js';
import { FACE_TOPICS } from '../face/words.js';
import { normalize } from '@chargen/common';
import { LITTLE, VERY, graded, gradeOf, wordGrade, wordTable } from './grades.js';
import { emptyGroom } from '../hair/styles.js';
import { BARE_GROOM, GROOM_NOUNS, NO_GROOM, STYLE_WORDS, groomWord, paintGroom, takeStyles } from '../hair/words.js';
import { BODY_KEYS, MODIFIED, SHAPE_TOPICS } from '../body/adjectives.js';
import { ageOf, AUTOMATIC } from '../body/age.js';
import { takeNumbers } from './numbers.js';
import { inside } from './regions.js';
import { FILLER, MEANINGS, NEUTRAL, REWRITES, THINGS, TRAITS, anyOf } from './phrases.js';

/**
 * Postava, o které nikdo nic neřekl.
 * @param {import('../types.js').Sex} [sex] potřebují ho jen doplňky
 * @param {import('../types.js').Extra[]} [parts] viz personWith
 * @returns {import('../types.js').Character}
 */
export const newCharacter = (sex, parts = []) => ({
  shape: {}, groom: emptyGroom(), colors: { ...DEFAULT_COLORS }, ...Object.fromEntries(parts.map((part) => [part.key, part.empty(sex)])),
});

// Slovo s oblastí (like, is): pevné hodnoty set platí vždy, typické hodnoty like jen u parametrů, které jsou
// zatím výchozí, a co by slovo vylučovalo, se vrátí do jeho oblasti. „Malý orlí nos“ tak zůstane malý.
// Modifikátor (add) se přičte k hodnotě ze stavby těla. Drží ji base: ze dvou slov o tomtéž platí jen pozdější.
/**
 * @param {import('../types.js').Character} c
 * @param {import('../types.js').Op} op
 * @param {Map<string, number>} base
 * @returns {import('../types.js').Character}
 */
function applyOp(c, { set, like, is, groom, paint, unset, add }, base) {
  if (add) {
    const shape = { ...c.shape };
    for (const [k, v] of Object.entries(set)) {
      if (!base.has(k)) base.set(k, shape[k] ?? 0);
      shape[k] = Math.round(Math.min(1, Math.max(-1, base.get(k) + v)) * 1e4) / 1e4;
    }
    return { ...c, shape };
  }
  for (const k of Object.keys(set ?? {})) base.delete(k);
  // unset vrátí automatiku: „neutrální obličej“ je výchozí obličej svého pohlaví.
  if (unset) return { ...c, shape: Object.fromEntries(Object.entries(c.shape).filter(([k]) => !unset.includes(k))) };
  if (set && is) {
    const shape = { ...c.shape, ...set };
    for (const [k, v] of Object.entries(like ?? {})) if (!(k in set) && (shape[k] ?? 0) === 0) shape[k] = v;
    for (const [k, [lo, hi]] of Object.entries(is)) {
      const v = shape[k] ?? 0;
      if (v < lo || v > hi) shape[k] = Math.min(hi, Math.max(lo, like?.[k] ?? v));
    }
    return { ...c, shape };
  }
  if (set) return { ...c, shape: { ...c.shape, ...set } };
  if (groom) return { ...c, groom: groom(c.groom) };
  return { ...c, colors: paintedColors(c.colors, paint.part, paint.color) };
}
/**
 * Provede na postavě úpravy v pořadí podle rank. Původní postavu nezmění.
 * @param {import('../types.js').Character} character
 * @param {import('../types.js').Op[]} ops
 * @returns {import('../types.js').Character}
 */
export function applyOps(character, ops) {
  const base = new Map();
  return ops.toSorted((a, b) => a.rank - b.rank).reduce((c, op) => applyOp(c, op, base), character);
}

// --- slovníky ---
const TOPICS = { ...SHAPE_TOPICS, ...FACE_TOPICS };
const overTopics = (read) => Object.fromEntries(Object.entries(TOPICS).map(([topic, [nouns, rows]]) => [topic, read(rows, nouns)]));
const TABLES = overTopics((rows) => wordTable(rows));
const KEYS = { ...overTopics((rows) => [...new Set(rows.flatMap((r) => Object.keys({ ...r[2], ...r[3]?.like })))]), body: BODY_KEYS, head: FACE_KEYS.filter((key) => !AUTOMATIC.includes(key)) };
/** @type {[string, RegExp][]} */
const NOUNS = Object.entries({ ...overTopics((rows, nouns) => nouns), ...GROOM_NOUNS, ...COLOR_NOUNS }).map(([topic, nouns]) => [topic, new RegExp(`^(?:${nouns})$`)]);
const COLORED = { shadow: 'shadow', skin: 'skin', eyes: 'eyes', lips: 'lips', mouth: 'lips' };
const GROOMED = new Set(['hair', 'beard', 'eyebrow']);
const KIN = { mouth: ['lips'], lips: ['mouth'], cheeks: ['cheekbones'], cheekbones: ['cheeks'] }; // blízké části si slova půjčují
const ORDINARY = /^(normaln|prumern|puvodn|obycejn|bezn|vychoz|standardn|stredn|primeren)(y|a|e|i|ou|eho|iho|ych|ich|ym|im|ymi|imi|yma|ima)$/;

const remember = (read) => {
  const known = new Map();
  return (key) => {
    if (!known.has(key)) known.set(key, read(key));
    return known.get(key);
  };
};
const whole = (re, word) => { re.lastIndex = 0; return re.exec(word)?.[0] === word; };
const nounOf = remember((word) => NOUNS.find(([, re]) => re.test(word))?.[0]);
const meaningOf = remember((word) => MEANINGS.find(({ re }) => whole(re, word))?.text);

const rewritten = anyOf(REWRITES.map(([re]) => re));
const meant = anyOf(MEANINGS.map(({ re }) => re));

const paint = (part, color) => [{ rank: 2, paint: { part, color } }];
export const paintOps = (part, color) => (part === 'hair' ? paintGroom('eyebrow', color ?? DEFAULT_HAIR) : paint(part, color));

const MODIFIER = 1.5; // pořadí mezi stavbou těla (1) a tvary jeho částí (2)
// Operace slova. Odstupňuje se celá jeho podoba; záporná míra („méně orlí“) oblast slova opouští.
// Slovo bez stupňů (whole) platí vždy celé: „lehce býčí krk“ je prostě býčí krk.
function wordOp(rank, { value, region }, amount) {
  if (region?.whole && amount > 0) amount = 1;
  const keys = Object.keys(value);
  // Modifikátor platí až po slovech o celé stavbě, ať v textu stojí kdekoli.
  if (keys.length === 1 && MODIFIED.has(keys[0])) return { rank: Math.max(rank, MODIFIER), add: true, set: graded(value, amount), ...(region?.whole && { whole: true }) };
  if (!region?.is) return { rank, set: graded(value, amount), ...(region?.whole && { whole: true }) };
  const all = graded({ ...region.like, ...value }, amount);
  if (amount < 0) return { rank, set: all };
  const set = Object.fromEntries(Object.keys(value).map((k) => [k, all[k]]));
  const like = Object.fromEntries(Object.keys(region.like ?? {}).map((k) => [k, all[k]]));
  // Slabší stupeň („nepatrně užší“) sedí na mírnější tvar: mez definujícího parametru se zmenší stejnou mírou.
  const scale = Math.min(amount, 1);
  const is = Object.fromEntries(Object.entries(region.is).map(([k, [lo, hi]]) => [k,
    k in value ? [lo > 0 ? lo * scale : lo, hi < 0 ? hi * scale : hi] : [lo, hi]]));
  return { rank, set, like, is, ...(region.whole && { whole: true }) };
}
// Odstupňuje hotovou operaci (viz wordOp).
const gradeOp = (op, amount) => {
  if (!op.set) return op;
  if (!op.is) return { ...op, set: graded(op.set, amount) };
  const all = graded({ ...op.like, ...op.set }, amount);
  const part = (o) => Object.fromEntries(Object.keys(o).map((k) => [k, all[k]]));
  return { ...op, set: part(op.set), like: part(op.like) };
};
// Všechny hodnoty, které operace může nastavit, i typické.
export const opValues = (op) => ({ ...op.like, ...op.set });
// Odporuje výsledná postava některému slovu? Vrátí slova, která na ni nesedí: slova s oblastí, do které postava
// nepatří, i dřívější slova, jejichž hodnotu pozdější slovo s oblastí vrátilo do své oblasti („dlouhý býčí krk“).
export function clashes(ops, shape) {
  const order = ops.filter((op) => op.rank >= 1).toSorted((a, b) => a.rank - b.rank);
  const out = [];
  order.forEach((op, i) => {
    if (!op.is) return;
    if (op.said && !inside(shape, op.is)) out.push(op.said);
    for (const earlier of order.slice(0, i)) {
      const lost = Object.entries(earlier.set ?? {}).some(([k, v]) => op.is[k] && !(k in op.set) && !inside({ [k]: v }, { [k]: op.is[k] }));
      if (earlier.said && lost) out.push(earlier.said);
    }
  });
  return [...new Set(out)];
}

// Význam přídavného jména u dané části těla, null, když ho část nezná.
function lookup(topic, word, grade = 1) {
  if (GROOMED.has(topic)) {
    const known = groomWord(topic, word, grade);
    if (known) return known;
    const color = colorOf('hair', word);
    return color ? paintGroom(topic, color) : null;
  }
  const rank = topic === 'body' || topic === 'head' ? 1 : 2;
  if (TABLES[topic]) {
    for (const t of [topic, ...(KIN[topic] ?? [])]) {
      const found = TABLES[t](word);
      if (found) return [wordOp(rank, found, wordGrade(word, found.step, grade))];
    }
    if (ORDINARY.test(word)) return [{ rank, set: Object.fromEntries(KEYS[topic].map((k) => [k, 0])) }];
  }
  const part = COLORED[topic];
  if (part === 'shadow') {
    if (/^(jemn|nenapadn|decentn)/.test(word)) return paint('shadowStrength', 35);
    if (/^(vyrazn|siln|syt)/.test(word)) return paint('shadowStrength', 95);
  }
  if (part === 'lips' && /^prirozen/.test(word)) return paint(part, null);
  const color = part && colorOf(part, word);
  return color ? paint(part, color) : null;
}
const knows = (topic, adj) => topic === 'thing' || (!adj.fixed && Boolean(adj.word) && lookup(topic, adj.word) !== null);
const ANYWHERE = [...Object.keys(TOPICS), ...GROOMED, ...Object.keys(COLOR_NOUNS)];
const isAdjective = remember((word) => ORDINARY.test(word) || NEUTRAL.test(word) || ANYWHERE.some((topic) => lookup(topic, word)));
const isColor = (word) => ['skin', 'hair', 'eyes', 'lips', 'shadow'].some((part) => colorOf(part, word));

// „elf“, „nosatý“, „krásná“: význam je napsaný zase jako popis. Přesnější slova ho můžou přebít, proto má nižší rank.
const meaningOps = (text, grade) => readOps(text).ops.map((op) => ({ ...gradeOp(op, Math.min(grade, 1)), rank: op.rank / 10 }));

// „modrooký“, „dlouhovlasá“, „širokoramenný“
const TAILS = {
  ok: 'eyes', vlas: 'hair', vous: 'beard', fous: 'beard', brad: 'beard', nos: 'nose', noh: 'legs', ruk: 'arms', ramen: 'shoulders', plec: 'shoulders', bok: 'hips', krk: 'neck', sij: 'neck', hlav: 'head',
  uch: 'ears', us: 'ears', rt: 'lips', ret: 'lips', ust: 'mouth', lic: 'cheeks', tvar: 'head', prs: 'chest', brich: 'belly', kuz: 'skin', koz: 'skin', plet: 'skin', cel: 'forehead', oboc: 'eyebrow',
};
const COMPOUND = new RegExp(`^(.{2,})o(${Object.keys(TAILS).join('|')})n?(?:y|a|e|ej|i|ou|eho|iho|emu|em|ym|im|ych|ich|ymi|imi|yma|ec|ce|cem|ek|ka|ku|kou|ky)$`);
function compound(word, grade) {
  const [, stem, tail] = COMPOUND.exec(word) ?? [];
  if (!stem) return null;
  const topic = TAILS[tail];
  const adjective = `${{ bel: 'bil', kudrn: 'kudrnat', vln: 'vlnit' }[stem] ?? stem}e`;
  return lookup(topic, adjective, grade) ?? (topic === 'cheeks' ? lookup('skin', adjective) : null);
}

// --- míry s jednotkou ---
const TENS = { deset: 10, dvacet: 20, tricet: 30, ctyricet: 40, padesat: 50, sedesat: 60, sedmdesat: 70, osmdesat: 80, devadesat: 90 };
const UNITS = { jedna: 1, dva: 2, tri: 3, ctyri: 4, pet: 5, sest: 6, sedm: 7, osm: 8, devet: 9 };
const [TEN, UNIT] = [TENS, UNITS].map((o) => Object.keys(o).join('|'));
const AVERAGE = { male: 169, female: 165 }; // výška nezměněných postav v cm
const round = (v) => Math.round(Math.min(1, Math.max(-1, v)) * 100) / 100;
function takeUnits(input, sex, put) {
  const average = AVERAGE[sex] ?? 168;
  let tall = average;
  const height = (cm) => {
    tall = Math.min(210, Math.max(130, cm));
    const change = cm / average - 1;
    return put([{ rank: 2, set: { height: round(change / (change > 0 ? 0.17 : 0.16)) } }]); // podle shape.js
  };
  // Váha k výšce: kolem 22 kg/m² je obyčejná postava. Slova o postavě mají přednost.
  const weight = (kg) => {
    const fat = round((kg / (tall / 100) ** 2 - 22.5) / 14);
    return put([{ rank: 0.5, set: { fat, belly: round(fat * (fat > 0 ? 0.6 : 0.3)) } }]);
  };
  // Věk určuje vrásky a stárnutí obličeje. Dětem se navíc změní proporce celé postavy.
  const age = (years) => {
    const word = years < 4 ? 'batole' : years < 14 ? 'dite' : null;
    const ops = word ? meaningOps(meaningOf(word), 1) : [];
    ops.push({ rank: 0.5, set: { age: ageOf(years) } });
    return put(ops);
  };
  return input
    .replace(/(?<![\d.,])([12])[.,](\d{1,2})\s*(?:m|metr\w*)(?![a-z])/g, (_, m, cm) => height(Number(m) * 100 + Number(cm.padEnd(2, '0'))))
    .replace(/(?<!\d)([12]\d\d)\s*(?:cm|centimetr\w*|centak\w*)(?![a-z])/g, (_, cm) => height(Number(cm)))
    .replace(/(?<![a-z])mer(?:i|ici) ([12]\d\d)(?!\d)/g, (_, cm) => height(Number(cm)))
    .replace(new RegExp(`(?<![a-z])(?:(dva|2) )?metr(?:y|u)? (${TEN})(?: ?(${UNIT}))?(?![a-z])`, 'g'), (_, two, ten, unit) => height((two ? 200 : 100) + TENS[ten] + (UNITS[unit] ?? 0)))
    .replace(/(?<![a-z\d])(?:dva|2|dvou) ?metr\w*/g, () => height(200))
    .replace(/(?<!\d)(\d{2,3})\s*(?:kg|kil(?:o|a|ogram\w*)?)(?![a-z])/g, (_, kg) => weight(Number(kg)))
    .replace(/(?<![a-z])metrak\w*/g, () => weight(105))
    .replace(/(?<!\d)(\d{1,3}) ?(?:-?ti ?|-?i )?(?:let\w*|rok\w*)/g, (_, years) => age(Number(years)))
    .replace(new RegExp(`(?<![a-z])(${TEN})(?:i|ti)?(?: ?(${UNIT}))?(?:i|ti)?(?: let|let\\w*)(?![a-z])`, 'g'), (_, ten, unit) => age(TENS[ten] + (UNITS[unit] ?? 0)))
    .replace(/(?<![a-z])(tri|ctyri|pade|sede|sedmde|osmde|devade)(?:cat|sat)ni[kc]\w*/g, (_, ten) => age({ tri: 30, ctyri: 40, pade: 50, sede: 60, sedmde: 70, osmde: 80, devade: 90 }[ten]));
}

// --- překlepy ---
const isStyle = (word) => takeStyles(word, () => '@').includes('@');
// Volné konce slov tu zkracujeme, aby překlep nenašel smysl ve slově, které se známým jen stejně začíná.
const SPELLED = new RegExp(`^(?:${[...Object.values(TOPICS).map(([nouns]) => nouns), ...Object.values(GROOM_NOUNS), ...Object.values(COLOR_NOUNS), ...COLOR_WORDS, ...STYLE_WORDS, ...MEANINGS.map(({ re }) => re.source)]
  .join('|').replaceAll('\\w*', '[a-z]{0,3}')})$`);
const isKnown = (word) => SPELLED.test(word) || Object.values(TABLES).some((table) => table(word)) || Boolean(groomWord('hair', word, 1));
// Jedno přehozené, chybějící, přebývající nebo zaměněné písmeno. První písmeno bereme za správné.
const corrected = remember((word) => {
  const tries = [];
  for (let i = 1; i < word.length; i++) tries.push(word.slice(0, i) + word.slice(i + 1), word.slice(0, i) + (word[i + 1] ?? '') + word[i] + word.slice(i + 2));
  for (let i = 1; i <= word.length; i++) for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
    tries.push(word.slice(0, i) + letter + word.slice(i));
    if (word.length > 5) tries.push(word.slice(0, i) + letter + word.slice(i + 1)); // u krátkých slov by záměna trefila leccos
  }
  return [...new Set(tries)].find((t) => t !== word && isKnown(t));
});

// --- věty ---
const NEGATIVE = /^(ne|neni|nejsou|nebyl\w?|nema|nemaji|nemel\w?|bez|beze|zadn\w*|nikoliv?|postrad\w*|chybi|chybej\w*)$/;
const SOFTLY = /^(neprilis|nijak|nemoc)$/; // „nepříliš vysoký“ je spíš malý
const AND = /^(a|i|ale|ani|nebo|pak|avsak|pricemz|zato|plus)$/;
const WITH = /^(s|se|ktery|ktera|ktere|jehoz|jejiz)$/;
const HAS = /^(ma|maji|mel|mela|nosi|drzi|majici|nosici|vlastni)$/;
const IS = /^(je|jsou|byl|byla)$/;
const PALE = /^(svetl|bled|jemn|jasn)(e|a|y|ou)$/;
const DEEP = /^(tmav|temn|hlubok|hluboc|syt)(e|a|y|ou|o)$/;
const VIVID = /^(uhlov|ohniv|zariv|jedovat|krvav|psenicn|slamov|snehov|prirozen|cist|kridov|havran|platinov|popelav|medov|zlatav)(e|y|o)?$/; // „uhlově černé“

// Text → úseky oddělené čárkami a spojkami: { sep, has, is, tokens }
function tokenize(text, sex, report) {
  // Původní tvar každého výskytu zvlášť: „výrazné“ a „výrazně“ se bez diakritiky shodují, ale jen příslovce je míra.
  const raws = new Map();
  for (const raw of text.split(/[^\p{L}\p{M}\d#]+/u)) {
    const key = normalize(raw);
    if (!raws.has(key)) raws.set(key, []);
    raws.get(key).push(raw);
  }
  const seen = new Map();
  const take = (word) => {
    const list = raws.get(word), at = seen.get(word) ?? 0;
    seen.set(word, at + 1);
    return list?.[Math.min(at, list.length - 1)] ?? word;
  };
  // Výskyt, který nahrazení z textu odebralo, z pořadí vypadne, aby se ostatní nesčítaly posunutě.
  const drop = (word, before) => raws.get(word)?.splice((before.match(new RegExp(`\\b${word}\\b`, 'g')) ?? []).length, 1);
  const stored = [];
  const put = (token) => ` @${stored.push(token) - 1} `;
  const exact = (ops) => put({ kind: 'noun', topic: 'exact', ops });
  let plain = normalize(text).replace(/@/g, ' ').replace(/−/g, '-').replace(/[„“”"'()*_]/g, ' ').replace(/[ \t]+/g, ' ');
  plain = plain.replace(/\bocni\w* (?=stin(?:y|u|um|ech|ama|em)?\b)/g, '');
  plain = plain.replace(/\bintenzita stinu (0|100|[1-9]\d?)\b%?/g, (_, n) => exact(paint('shadowStrength', Number(n))));
  plain = takeNumbers(plain, (op) => exact([op]));
  plain = plain.replace(/\bpredcasne (?=sediv)/g, '');
  // Vrásky určuje jen věk. Slovo o nich nic nezmění, ale starší soubor jím nesmí přestat jít načíst.
  const wrinkles = () => { report.remarks.push('Vrásky se řídí věkem postavy.'); return exact([]); };
  const trait = (key, value) => exact([{ rank: 1, set: { [key]: value } }]);
  // „Baculatý androgynní obličej“ je „androgynní obličej, baculatý obličej“: přídavná jména před charakterem patří k obličeji dál.
  plain = plain.replace(/\b((?:[a-z]+(?:y|i|ym|im)(?:,| a)? )*[a-z]+(?:y|i|ym|im) )((?:femininn|maskulinn|neutraln|androgynn)\w* )(oblicej\w*)/g, '$2$3, $1$3');
  plain = plain
    .replace(/\b(vyrazne |velmi )?(femininn\w*|maskulinn\w*|neutraln\w*|androgynn\w*) (?:oblicej\w*|rys\w*|tvar\w*)\b/g, (_, strong, kind, at, whole) => {
      if (strong) drop(strong.trim(), whole.slice(0, at));
      // Neutrální je obličej, jaký má postava svého pohlaví sama od sebe; androgynní není ani mužský, ani ženský.
      if (kind[0] === 'n') return exact([{ rank: 1, unset: ['character'] }]);
      return trait('character', (kind[0] === 'f' ? -1 : kind[0] === 'm' ? 1 : 0) * (strong ? 1 : 0.55));
    })
    .replace(/\b(?:hladk\w* plet\w*|bez vrasek)\b/g, () => wrinkles())
    .replace(/\b(bez sedin|prvni sedin\w*|sedin\w*|uplne zesediveni)\b/g, (s) =>
      trait('silver', s.startsWith('bez') ? 0 : s.startsWith('prvni') ? 0.2 : s.startsWith('uplne') ? 1 : 0.6))
    .replace(/\b(bez ridnuti vlasu|mirne ridnuti vlasu|ridnouci vlas\w*|silne ridnuti vlasu)\b/g, (s) =>
      trait('thinning', s.startsWith('bez') ? 0 : s.startsWith('mirne') ? 0.25 : s.startsWith('silne') ? 1 : 0.6));
  plain = plain.replace(/\b(?:(bez|jemn(?:e|ymi)|vyrazn(?:e|ymi)|hlubok(?:e|ymi)) )?(pih(?:y|a|u|ami|ou|ama|ovat\w*)?|vrask\w*)\b/g, (_, grade, word, at, whole) => {
    if (grade) drop(grade, whole.slice(0, at));
    if (word.startsWith('pih')) return exact([{ rank: 1, set: { freckles: grade === 'bez' ? 0 : !grade ? 0.65 : grade.startsWith('jemn') ? 0.3 : 1 } }]);
    return wrinkles();
  });
  // „Jizva přes levé oko“, „zjizvený obličej“. Bez strany je jizva vlevo, samotné „jizvy“ jsou po celém obličeji.
  const ALL_SCARS = { scarEye: 1, scarCheek: -1, scarMouth: 1 };
  plain = plain
    .replace(/\bzjizven\w*(?: (?:oblicej|tvar)\w*)?/g, () => exact([{ rank: 1, set: ALL_SCARS }]))
    .replace(/\b(bez )?(?:(dlouh\w*|velk\w*|hlubok\w*|star\w*|osklive?\w*) )?jiz(v\w*|ev)\b(?: (?:pres|na|pod|u|nad|v|ve) (?:(lev|prav)\w* )?(ok\w*|oboc\w*|tvar\w*|lic\w*|ust\w*|rt\w*|ret|oblicej\w*)(?: (vlevo|vpravo))?)?/g,
      /** @type {(...groups: any[]) => string} */ ((_, without, adjective, ending, side, place = '', after, at, whole) => {
        if (adjective) drop(adjective, whole.slice(0, at));
        if (without) return exact([{ rank: 1, set: { scarEye: 0, scarCheek: 0, scarMouth: 0 } }]);
        if ((!place && /^(y|ev|ami|ach)$/.test(ending)) || place.startsWith('oblicej')) return exact([{ rank: 1, set: ALL_SCARS }]);
        const key = /^o/.test(place) ? 'scarEye' : /^(ust|r)/.test(place) ? 'scarMouth' : 'scarCheek';
        return trait(key, side === 'prav' || after === 'vpravo' ? -1 : 1);
      }));
  plain = plain.replace(/\b(leva|prava) tvar vys\b/g, (_, side) =>
    exact([{ rank: 1, set: { asymmetry: side === 'leva' ? 0.6 : -0.6 } }]));
  plain = plain.replace(/([a-z]+) (#[0-9a-f]{6})(?![0-9a-z])/g, (all, noun, hex) => {
    const topic = nounOf(noun);
    return GROOMED.has(topic) ? exact(paintGroom(topic, hex)) : COLORED[topic] ? exact(paint(COLORED[topic], hex)) : all;
  });
  plain = takeUnits(plain, sex, exact).replace(/ [-–—] /g, ', ');
  if (rewritten(plain)) for (const [re, to] of REWRITES) plain = plain.replace(re, to);
  plain = takeStyles(plain.replace(/ +/g, ' '), (topic, ops, without) => put({ kind: 'noun', topic, ops, without }));
  // Samostatná slova počkají: „smutné oči“ jsou něco jiného než „smutná žena“.
  if (meant(plain)) for (const { re, text: meaning } of MEANINGS) {
    plain = plain.replace(re, (found) => (found.includes(' ') ? put({ kind: 'adj', meaning, simile: /^jako (\w+)$/.exec(found)?.[1] }) : found));
  }

  const words = plain.match(/@\d+|[a-z]+|#?\d\w*|[,;:.!?\n/]/g) ?? [];
  const segments = [];
  let current;
  let negative = 0; // 1 = „není“, 2 = „nepříliš“
  let grade = 1;
  const start = (sep) => {
    // Dva oddělovače za sebou: „, a“ zůstane čárkou, „, který“ předložkou.
    if (current && !current.tokens.length) {
      if (sep === 'stop' || (current.sep !== 'stop' && (current.sep !== 'comma' || sep === 'with'))) current.sep = sep;
    } else segments.push(current = { sep, tokens: [], has: false, is: false, fresh: false });
  };
  const add = (token, raw) => {
    current.tokens.push({ raw, negative, grade, ...token });
    if (token.kind !== 'noun' || token.ops) grade = 1; // „koutky trochu nahoru“ i „trochu koutky nahoru“
  };
  start('stop');
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const raw = take(word);
    const next = words[i + 1] ?? '';
    if (word[0] === '@') {
      const token = stored[Number(word.slice(1))];
      const before = current.tokens.at(-1);
      // „uši jako slon“ neříkají nic o postavě, „hubený jako lunt“ je víc než hubený.
      if (token.simile && before?.kind === 'noun' && before.topic !== 'body') add({ kind: 'adj', word: token.simile }, token.simile);
      else {
        if (token.simile && before?.word && lookup('body', before.word)) current.tokens.pop();
        add(token, '');
      }
      continue;
    }
    if (/[,;:/]/.test(word)) { negative = 0; start('comma'); continue; }
    if (/[.!?\n]/.test(word)) { negative = 0; start('stop'); continue; }
    if (AND.test(word)) { start('and'); continue; }
    if (WITH.test(word)) {
      negative = 0;
      start('with');
      current.has = /^se?$/.test(word);
      continue;
    }
    if (/^beze?$/.test(word)) start('with');
    if (NEGATIVE.test(word)) { negative = 1; current.has ||= /^(nema|bez|zadn)/.test(word); continue; }
    if (SOFTLY.test(word)) { negative = 2; continue; }
    if (HAS.test(word)) {
      negative = 0;
      current.fresh = !current.tokens.length; // „malý, má velký nos“: tady začíná nová věta
      current.has = true;
      continue;
    }
    if (IS.test(word)) { negative = 0; current.is = true; continue; }
    if (word === 'jako') {
      // „černé jako uhel“ jen zesiluje, „nos jako skoba“ říká, jaký je.
      const before = current.tokens.at(-1);
      if (before?.kind !== 'adj') continue;
      if (before.grade === 1 && before.meaning === undefined && !isColor(before.word ?? '')) before.grade = VERY;
      const after = words[i + 2] ?? '';
      if (/^[a-z]/.test(next)) i += isAdjective(next) && /^[a-z]{4}/.test(after) && !nounOf(after) ? 2 : 1;
      continue;
    }
    const amount = gradeOf(word, raw);
    if (amount !== undefined) {
      grade = amount;
      if (negative && amount > 1) negative = 2;
      continue;
    }

    const read = (candidate) => {
      const topic = nounOf(candidate);
      if (topic) {
        // „tvar nosu“: obecné slovo ustoupí konkrétnímu.
        const generic = /^tvaru?$/.test(candidate) && !/ř/i.test(raw) && nounOf(next);
        if (!generic) add({ kind: 'noun', topic, meaning: meaningOf(candidate) }, raw);
        return true;
      }
      if ((PALE.test(candidate) || DEEP.test(candidate) || VIVID.test(candidate)) && isColor(next) && !/^(svetl|tmav)/.test(next)) {
        i++;
        add({ kind: 'adj', word: `${PALE.test(candidate) ? 'svetle ' : DEEP.test(candidate) ? 'tmave ' : ''}${next}` }, `${raw} ${take(next)}`);
        return true;
      }
      if (whole(THINGS, candidate)) { add({ kind: 'noun', topic: 'thing' }, raw); return true; }
      const fixed = TABLES.body(candidate) ? null : compound(candidate, grade);
      if (fixed) { add({ kind: 'adj', word: candidate, fixed }, raw); return true; }
      const meaning = meaningOf(candidate);
      if (meaning !== undefined || isAdjective(candidate)) { add({ kind: 'adj', word: candidate, meaning }, raw); return true; }
      return false;
    };
    if (read(word) || whole(FILLER, word)) continue;
    if (whole(TRAITS, word)) { report.unseen.push(raw); continue; }
    if (/^ne[a-z]{4}/.test(word) && isAdjective(word.slice(2))) { // „nevysoký“
      add({ kind: 'adj', word: word.slice(2), negative: 2 }, raw);
      continue;
    }
    const fix = word.length > 4 ? corrected(word) : undefined;
    if (fix) {
      report.guessed.push([raw, fix]);
      if (isStyle(fix)) takeStyles(fix, (topic, ops, without) => { add({ kind: 'noun', topic, ops, without }, raw); return ''; });
      else read(fix);
      continue;
    }
    current.tokens.push({ kind: 'unknown', raw });
  }
  return segments;
}

// Shoda přídavných jmen podle koncovky. Měkká („orlí“) se shodují s každým.
const ENDINGS = [/ymi$|yma$/, /ych$/, /eho$/, /emu$/, /ym$/, /em$/, /ou$/, /y$/, /a$/, /e$/];
const [INSTRUMENTAL, MASCULINE, FEMININE] = [4, 7, 8]; // „vysokým“, „vysoký“ a „vysoká“ v seznamu ENDINGS
/** @returns {any} 'any' u měkké koncovky, jinak pořadí v ENDINGS */
const ending = (word = '') => (/(i|iho|imu|im|ich|imi|ima)$/.test(word) ? 'any' : ENDINGS.findIndex((re) => re.test(word)));
const agree = (a, b) => {
  const [x, y] = [ending(a?.word), ending(b?.word)];
  return x === 'any' || y === 'any' || (x === y && x >= 0);
};
// Měkké „orlí“ rod neprozradí, ten pak určí podstatné jméno: k „nos“ patří „rovný“ a k „nosem“ „rovným“, ale „rovné“ ne
// (začátek slov „rovné vlasy“). Ženská slova na souhlásku („čelist“) a ostatní tvary nic neomezují.
function agreeNoun(adj, { noun, adjs: [first] }) {
  if (!agree(adj, first)) return false;
  if (ending(first?.word) !== 'any' || ending(adj.word) === 'any') return true;
  const word = (noun.raw ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (/em$/.test(word)) return ending(adj.word) === INSTRUMENTAL;
  return !/[^aeiouy]$/.test(word) || /(st|et|ud|m|ch)$/.test(word) || ending(adj.word) === MASCULINE;
}

// Úsek → skupiny { noun, adjs, post, sep }: přídavná jména před podstatným, nebo za ním, když před ním žádné není.
function group({ sep, has, is, fresh, tokens }, report, before) {
  const things = !tokens.some((t) => t.kind === 'noun') && (has || (before?.has && sep === 'and'));
  const list = [];
  for (const token of tokens) {
    if (token.kind !== 'unknown') list.push(token);
    else if (things) list.push({ ...token, kind: 'noun', topic: 'thing', strange: true }); // „s velkým kladivem“
    else report.unknown.push(token.raw);
  }
  const groups = [];
  let waiting = [];
  let current = null;
  list.forEach((token, i) => {
    if (token.kind === 'adj') {
      const next = list.slice(i + 1).find((t) => t.kind === 'noun');
      // Mezi dvěma podstatnými jmény: „nos dlouhý oči modré“ patří k prvnímu, „žena má krátké vlasy“ ke druhému.
      const here = current?.post && !waiting.length && !(next && knows(next.topic, token) && (current.noun.topic === 'body' || !knows(current.noun.topic, token)));
      if (current && (here || !next)) current.adjs.push(token);
      else waiting.push(token);
      return;
    }
    // „koutky úst“, „špička nosu“: druhé podstatné jméno první jen upřesňuje.
    const last = list[i - 1];
    if (last?.kind === 'noun' && !token.ops && token.topic !== 'thing' && (last.ops ? last.topic === token.topic : last.topic !== 'body')) return;
    groups.push(current = { noun: token, adjs: waiting, post: !waiting.length, sep: groups.length ? 'same' : sep, is, fresh });
    waiting = [];
  });
  if (waiting.length) groups.push({ noun: null, adjs: waiting, post: false, sep, is });
  return groups;
}

// Přídavná jména bez podstatného a podstatná bez přídavného si najdou protějšek v sousedních úsecích.
function attach(groups) {
  groups.forEach((g, i) => {
    if (g.noun) return;
    const back = groups.slice(0, i).findLast((x) => x.noun);
    const next = groups.slice(i + 1).find((x) => x.noun);
    g.adjs = g.adjs.filter((adj) => {
      const behind = back && back.noun.topic !== 'body' && !g.is && g.sep !== 'with' && knows(back.noun.topic, adj) && (back.noun.topic !== 'thing' || g.sep === 'and');
      const ahead = next && !next.post && !next.fresh && (next.noun.topic !== 'thing' || next.sep === 'and') && knows(next.noun.topic, adj) && agree(adj, next.adjs.at(-1));
      const to = behind && back.post ? back : ahead && next.sep === 'and' ? next : behind && agreeNoun(adj, back) ? back : ahead && next.sep === 'comma' ? next : null;
      to?.adjs.push(adj);
      return !to;
    });
  });
  groups.forEach((g, i) => {
    if (!g.noun || g.adjs.length || g.noun.ops || g.noun.negative || ['body', 'thing'].includes(g.noun.topic)) return;
    // „velké oči a uši“, „oči a vlasy černé“
    const [prev, next] = [groups[i - 1], groups[i + 1]];
    const from = g.sep === 'and' && prev?.noun && prev.adjs.length ? prev : next?.sep === 'and' && next.noun && next.post ? next : null;
    if (from) g.adjs = from.adjs.filter((adj) => knows(g.noun.topic, adj));
  });
}

// Co znamená samotné podstatné jméno a co jeho zápor („bez břicha“).
const BARE = { shadow: paint('shadow', NATURAL_SHADOW), ...BARE_GROOM, muscle: 'velke', belly: 'velke' };
const NONE = { shadow: paint('shadow', null), ...NO_GROOM, muscle: 'slabe', belly: 'ploche', neck: 'kratke', chin: 'ustupujici', chest: 'ploche', hips: 'uzke', forehead: 'nizke', cheeks: 'propadle', lips: 'uzke' };

function emit({ noun, adjs }, report) {
  const { ops } = report;
  let topic = noun?.topic ?? null;
  if (topic === 'thing') {
    report[noun.strange ? 'unknown' : 'unseen'].push([...adjs, noun].map((t) => t.raw).filter(Boolean).join(' '));
    return;
  }
  // „dlouhá šedivá brada“ jsou vousy.
  if (topic === 'chin' && adjs.some((a) => !knows('chin', a) && knows('beard', a))) topic = 'beard';
  if (noun?.ops) ops.push(...(noun.negative && !adjs.length ? noun.without ?? [] : noun.ops));
  else if (noun && !adjs.length) {
    const bare = noun.negative ? NONE[topic] : BARE[topic];
    // „s úsměvem“: podstatné jméno, které říká něco i samo.
    ops.push(...(typeof bare === 'string' ? lookup(topic, bare) : bare ?? (noun.meaning && !noun.negative ? meaningOps(noun.meaning, noun.grade) : [])));
  }
  for (const adj of adjs) {
    const found = resolve(noun, topic, adj, adj.negative === 2 ? -LITTLE : adj.grade, adjs);
    // Známé slovo na místě, kde nic neumí („červený nos“), je něco jiného než neznámé.
    if (!found) {
      if (noun && topic !== 'body') report.unseen.push([adj.raw, noun.raw].filter(Boolean).join(' '));
      else report.unknown.push(`${adj.raw} (čeho?)`);
    }
    // „není tlustý“ neříká, jaký je. Slovo si pamatuje, jak zaznělo, aby šlo ohlásit rozpor.
    else if (adj.negative !== 1) ops.push(...found.map((op) => (op.set ? { ...op, said: [adj.raw, noun?.raw].filter(Boolean).join(' ') } : op)));
  }
}

// „nepříliš velký“ je trochu malý. Kde opak chybí, obrátí se hodnoty.
/** @type {[RegExp, string][]} */
const OPPOSITES = [['velk', 'maly'], ['mal', 'velky'], ['vysok', 'nizky'], ['nizk', 'vysoky'], ['dlouh', 'kratky'], ['kratk', 'dlouhy'], ['sirok', 'uzky'], ['uzk', 'siroky'], ['tlust', 'tenky'], ['huben|tenk', 'tlusty'], ['hust', 'ridky'], ['ridk', 'husty'], ['siln|svalnat', 'slaby'], ['slab', 'silny'], ['pln', 'uzky']]
  .map(([stems, word]) => [new RegExp(`^(?:${stems})(?:y|a|e|ou|eho|ym|ych|ymi|yma)?$`), word]);

// Význam přídavného jména: nejdřív u části těla, u které stojí, pak podle toho, co slovo prozradí samo.
function resolve(noun, topic, adj, grade, adjs) {
  if (adj.fixed) return adj.fixed;
  const impression = () => (adj.meaning === undefined ? null : meaningOps(adj.meaning, grade));
  const { word } = adj;
  if (!word) return impression();
  const look = (...topics) => {
    const opposite = grade < 0 && OPPOSITES.find(([re]) => re.test(word))?.[1];
    for (const t of topics) {
      const instead = opposite && lookup(t, opposite, GROOMED.has(t) ? 1 : LITTLE);
      if (instead) return instead;
      const found = lookup(t, word, grade);
      if (found) return found;
    }
    return null;
  };
  const skin = colorOf('skin', word);
  const part = impliedPart(word);
  const implied = part === 'hair' ? paintGroom('hair', colorOf('hair', word)) : part ? paint(part, colorOf(part, word)) : null;
  const nothing = NEUTRAL.test(word) ? [] : null;
  const anyPart = () => {
    const person = topic === 'body' || adjs.some((a) => a !== adj && (a.meaning || a.fixed || knows('body', a)));
    return look('body') ?? impression() ?? implied ?? look('head') ?? (person && skin ? paint('skin', skin) : null) ?? (isColor(word) ? null : look('hair')) ?? nothing;
  };
  if (!topic || topic === 'body' || topic === 'exact') return anyPart();
  if (noun?.ops && adj.meaning !== undefined && !knows(topic, adj)) return impression();
  const own = look(topic);
  if (own) return own;
  if (topic === 'head') return impression() ?? implied ?? (skin ? paint('skin', skin) : null) ?? look('hair') ?? nothing;
  if (nothing) return nothing;
  if (topic === 'cheeks' && /^(ruzov|cerven|rumen)/.test(word)) return paint('skin', colorOf('skin', 'ruzova'));
  // „štíhlá modré oči“: co se s podstatným jménem neshoduje, patří postavě.
  const stranger = adjs.some((a) => a !== adj && knows(topic, a) && !agree(a, adj)) || ending(word) === -1;
  return implied ?? (stranger ? anyPart() : null);
}

/**
 * Přečte text jako úpravy postavy. Postavu z nich složí applyOps.
 * @param {string} text
 * @param {?import('../types.js').Sex} [sex] podle něj se počítá výška v centimetrech
 * @returns {{ ops: import('../types.js').Op[], remarks: string[], unknown: string[], unseen: string[], guessed: [string, string][], male: number, female: number }}
 *   male a female: kolik přídavných jmen má který rod, ostatní viz Description
 */
export function readOps(text, sex = null) {
  const report = { ops: [], remarks: [], unknown: [], unseen: [], guessed: [], male: 0, female: 0 };
  const segments = tokenize(text, sex, report);
  const sentences = [];
  segments.forEach((segment, i) => {
    if (segment.sep === 'stop' || !sentences.length) sentences.push([]);
    sentences.at(-1).push(...group(segment, report, segments[i - 1]));
  });
  for (const groups of sentences) {
    attach(groups);
    for (const g of groups) emit(g, report);
    // Přídavné jméno bez podstatného popisuje postavu a prozradí její rod: „vysoký“, „vysoká“. „Orlí“ nic neřekne.
    for (const { word } of groups.filter((g) => !g.noun).flatMap((g) => g.adjs)) {
      const kind = ending(word);
      if (kind === MASCULINE) report.male++;
      if (kind === FEMININE) report.female++;
    }
  }
  // „urostlý voják“: co text říká o postavě výslovně, nahradí celý dojem, ne jen část jeho hodnot.
  const said = new Set(report.ops.flatMap(({ rank, set }) => ((rank === 1 || rank === MODIFIER) && set ? Object.keys(set) : [])));
  report.ops = report.ops.filter(({ rank, set }) => {
    if (rank >= 0.5 || !set) return true;
    const peak = Math.max(...Object.values(set).map(Math.abs));
    return !peak || Object.keys(set).some((k) => Math.abs(set[k]) === peak && !said.has(k));
  });
  return report;
}
