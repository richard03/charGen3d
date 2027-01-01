// Chování postavy: jak se pohybuje, když plní příkazy, a co dělá, když žádný nemá. Čistá data a práce s textem,
// samotný pohyb řídí brain.js. První hodnota každé vlastnosti je výchozí a v popisu se nezmiňuje.
import { normalize } from '@chargen/common';

/**
 * Vlastnosti chování. values: hodnota → [popisek v panelu, věta v popisu], první hodnota je výchozí.
 * @type {Record<string, { label: string, group: string, values: Record<string, string[]> }>}
 */
export const BEHAVIOR = {
  mood: { label: 'Nálada', group: 'Naladění', values: { neutral: ['neutrální'], happy: ['veselá', 'Veselá nálada.'], sad: ['smutná', 'Smutná nálada.'], tired: ['unavená', 'Unavená nálada.'],
    angry: ['naštvaná', 'Naštvaná nálada.'], scared: ['vystrašená', 'Vystrašená nálada.'] } },
  pace: { label: 'Tempo chůze', group: 'Pohyb', values: { normal: ['běžná'], slow: ['pomalá', 'Pomalá chůze.'], fast: ['rychlá', 'Rychlá chůze.'] } },
  style: { label: 'Styl chůze', group: 'Pohyb', values: { normal: ['běžný'], casual: ['ležérní', 'Ležérní krok.'], energetic: ['energický', 'Energický krok.'], military: ['vojenský', 'Vojenský krok.'],
    sneaky: ['kradmý', 'Kradmý krok.'], shuffling: ['šouravý', 'Šouravý krok.'] } },
  trouble: { label: 'Potíže', group: 'Pohyb', values: { none: ['žádné'], limp: ['kulhá', 'Kulhá'], hobble: ['belhá se', 'Belhá se'], stagger: ['vrávorá', 'Vrávorá.'] } },
  leg: { label: 'Bolavá noha', group: 'Pohyb', values: { left: ['levá', 'na levou nohu.'], right: ['pravá', 'na pravou nohu.'] } },
  posture: { label: 'Držení těla', group: 'Pohyb', values: { relaxed: ['uvolněné'], upright: ['vzpřímené', 'Vzpřímené držení těla.'], hunched: ['shrbené', 'Shrbené držení těla.'] } },
  arms: { label: 'Ruce', group: 'Bez příkazu', values: { loose: ['podél těla'], hips: ['v bok', 'Ruce v bok.'], crossed: ['založené', 'Založené ruce.'], behind: ['za zády', 'Ruce za zády.'] } },
  restlessness: { label: 'Neklid', group: 'Bez příkazu', values: { normal: ['běžný'], calm: ['klidná povaha', 'Klidná povaha.'], nervous: ['nervózní povaha', 'Nervózní povaha.'] } },
  activity: { label: 'Činnost', group: 'Bez příkazu', values: { stand: ['stojí'], look: ['rozhlíží se', 'Rozhlíží se.'], pace: ['přechází', 'Přechází sem a tam.'],
    wander: ['toulá se', 'Toulá se.'] } },
};
const KEYS = Object.keys(BEHAVIOR);
/**
 * Výchozí chování: první hodnota každé vlastnosti.
 * @type {Readonly<import('../types.js').Behavior>}
 */
export const DEFAULT_BEHAVIOR = Object.freeze(Object.fromEntries(KEYS.map((k) => [k, Object.keys(BEHAVIOR[k].values)[0]])));
/**
 * Kulhá nebo se belhá? Jen pak má smysl bolavá noha.
 * @param {import('../types.js').Behavior} behavior
 * @returns {boolean}
 */
export const lame = ({ trouble }) => trouble === 'limp' || trouble === 'hobble';

/**
 * Ověří chování z JSON.
 * @param {any} value chybějící vlastnosti jsou výchozí
 * @param {import('../types.js').Invalid} invalid
 * @returns {import('../types.js').Behavior} úplné chování
 */
export function loadBehavior(value, invalid) {
  if (value === undefined) return { ...DEFAULT_BEHAVIOR };
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('behavior');
  // Zrušená činnost a styl chůze ze starších souborů.
  if (value.activity === 'stretch') value = { ...value, activity: 'stand' };
  if (value.style === 'waddling') value = { ...value, style: 'normal' };
  for (const [key, v] of Object.entries(value)) {
    if (!Object.hasOwn(BEHAVIOR, key) || typeof v !== 'string' || !Object.hasOwn(BEHAVIOR[key].values, v)) invalid(`behavior.${key}`);
  }
  return Object.fromEntries(KEYS.map((k) => [k, value[k] ?? DEFAULT_BEHAVIOR[k]]));
}

/**
 * Chování jako věty do popisu. Výchozí hodnoty nezmiňuje.
 * @param {import('../types.js').Behavior} behavior
 * @returns {string}
 */
export function behaviorWords(behavior) {
  const words = (key) => BEHAVIOR[key].values[behavior[key]][1];
  return KEYS.filter((k) => k !== 'leg' && words(k)).map((k) => (k === 'trouble' && lame(behavior) ? `${words(k)} ${words('leg')}` : words(k))).join(' ');
}

// --- čtení z textu ---
// Text je bez diakritiky a malými písmeny. Skupina side říká, na kterou nohu postava kulhá.
const SIDE = '(?: (?:trochu |silne |lehce )?na (?<side>lev|prav)\\w*(?: noh\\w*)?)?';
const ARMS = '(?:ruc(?:e|ich)|ruk(?:y|ama)|paz(?:e|emi|ema))';
// Za přídavným jménem následuje chůze nebo krok, klidně až za dalším slovem („rychlá vojenská chůze“).
const STEPS = '(?:chuz(?:e|i)|krok(?:y|em)?|chodi)';
const WALK = `(?=(?: +[a-z]+){0,2} +${STEPS}(?![a-z]))`;
const NOT_FACE = '(?! +(?:[a-z]+ +)?(?:vyraz|oblicej|tvar|oci|ocima|pohled|usmev|ust|pus[ay]|rty|koutk|mimik|grimas|oboc|cel[oe]))';
const RULES = [
  ['trouble', 'limp', `(?:(?:trochu|silne|lehce) )?kulha\\w*${SIDE}`],
  ['trouble', 'hobble', `(?:se belha\\w*|belha\\w*(?: se)?)${SIDE}`],
  ['trouble', 'stagger', 'vravora\\w*|(?:se potac\\w*|potac\\w* se)|vravorav\\w* (?:chuz\\w*|krok\\w*)'],
  ['style', 'casual', `(?:lezern|nenucen)\\w*${WALK}|chodi (?:lezerne|nenucene)`],
  ['style', 'energetic', `(?:energick|razn)\\w*${WALK}|chodi (?:energicky|razne)`],
  ['style', 'military', `(?:vojensk|pochodov)\\w*${WALK}|chodi (?:vojensky|jako vojak)|pochoduj\\w*`],
  ['style', 'sneaky', `(?:kradm|plizi)\\w*${WALK}|chodi kradmo|(?:se (?:plizi|krade)|(?:plizi|krade) se)`],
  ['style', 'shuffling', `sourav\\w*${WALK}|chodi souravo|(?:se soura|soura (?:se|nohama|nohy))`],
  ['pace', 'slow', `(?:pomal|loudav)\\w*${WALK}|chodi pomalu|louda se|se louda`],
  ['pace', 'fast', `(?:rychl|svizn)\\w*${WALK}|chodi (?:rychle|svizne)`],
  // Přídavné jméno u části obličeje („smutné oči“, „veselý výraz“) popisuje vzhled, u člověka jeho naladění.
  ...[['happy', 'vesel|stastn|radostn|rozjaren'], ['sad', 'smutn|zarmoucen|nestastn|sklicen'], ['tired', 'unaven|vycerpan|ospal|znaven'],
    ['angry', 'nastvan|rozzloben|vztekl|rozcilen|rozhnevan'], ['scared', 'vystrasen|vydesen|ustrasen|vyplasen']]
    .map(([value, stems]) => ['mood', value, `(?:${stems})(?:(?:y|a|eho|emu|ou|ym) +nalad\\w*|(?<ending>y|a|eho|emu|ou|ym)(?![a-z])${NOT_FACE})`]),
  ['posture', 'hunched', '(?:(?:s|na)hrben\\w*|(?:pri)?shrben\\w*|prihrben\\w*)(?: (?:drzeni\\w*(?: tela)?|postoj\\w*|zad\\w*))?|(?:se hrbi|hrbi se)'],
  ['posture', 'upright', '(?:vzprimen\\w*|narovnan\\w*)(?: (?:drzeni\\w*(?: tela)?|postoj\\w*|zad\\w*))?|rovn(?:a|ymi|e) zad\\w*'],
  ['arms', 'hips', `${ARMS} v bok`],
  ['arms', 'crossed', `(?:zalozen|zkrizen|prekrizen)\\w* ${ARMS}|${ARMS} (?:zalozen|zkrizen|prekrizen)\\w*(?: na (?:prsou|hrudi))?`],
  ['arms', 'behind', `${ARMS} (?:slozen\\w* |zalozen\\w* )?za zad\\w*`],
  ['restlessness', 'nervous', '(?:nervozn|neklidn|roztekan)\\w*(?: povah\\w*)?'],
  // „klidný výraz“ je o tváři, ne o povaze.
  ['restlessness', 'calm', 'klidn(?:y|a|e|ou|ym)(?: povah\\w*)?(?! (?:vyraz|oblicej|tvar|oci|pohled|usmev))'],
  ['activity', 'look', '(?:se rozhlizi|rozhlizi se)(?: (?:kolem|okolo)(?: sebe)?)?'],
  ['activity', 'pace', 'prechazi(?: (?:sem (?:a )?tam|tam a zpet))?'],
  ['activity', 'wander', '(?:se (?:toula|potuluje)|(?:toula|potuluje) se)(?: (?:kolem|okolo))?'],
].flatMap(([key, value, pattern]) => ({ key, value, re: new RegExp(`(?<![a-z])(?:(?:ma|s|se|stale|porad|casto|obcas) )*(?:${pattern})(?![a-z])`, 'g') }))
  // Založené ruce „za zády“ nejsou založené na prsou.
  .sort((a, b) => Number(b.value === 'behind') - Number(a.value === 'behind'));

/**
 * Najde v textu věty o chování.
 * @param {string} text
 * @returns {{ text: string, endings: { male: number, female: number }, behavior: ?Partial<import('../types.js').Behavior> }} text: zbytek textu,
 *   endings: kolik přídavných jmen má který rod, behavior: jmenované vlastnosti, nebo null
 */
export function behaviorIn(text) {
  const chars = text.normalize('NFC').split('');
  const found = {};
  const endings = { male: 0, female: 0 }; // rod přídavných jmen prozradí pohlaví: „smutná“
  for (const { key, value, re } of RULES) {
    for (const match of normalize(chars.join('')).matchAll(re)) {
      found[key] = value;
      if (match.groups?.ending) endings[/^(a|ou)$/.test(match.groups.ending) ? 'female' : 'male']++;
      if (match.groups?.side) found.leg = match.groups.side === 'lev' ? 'left' : 'right';
      chars.fill(' ', match.index, match.index + match[0].length);
    }
  }
  if (found.pace || found.style) for (const { index, 0: word } of normalize(chars.join('')).matchAll(new RegExp(`(?<![a-z])${STEPS}(?![a-z])`, 'g'))) {
    chars.fill(' ', index, index + word.length);
  }
  return { text: chars.join(''), endings, behavior: Object.keys(found).length ? found : null };
}

/**
 * Doplněk postavy pro personWith z balíčku character: chování v popisu a v JSON.
 * @type {import('../types.js').Extra}
 */
export const behaviorPart = {
  key: 'behavior',
  empty: () => ({ ...DEFAULT_BEHAVIOR }),
  read(text) {
    const { text: rest, endings, behavior } = behaviorIn(text);
    return { text: rest, endings, value: () => ({ ...DEFAULT_BEHAVIOR, ...behavior }) };
  },
  words: behaviorWords,
  load: (value, sex, invalid) => loadBehavior(value, invalid),
};
