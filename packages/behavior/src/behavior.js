// Chování postavy: jak se pohybuje, když plní příkazy, a co dělá, když žádný nemá. Čistá data a práce s textem,
// samotný pohyb řídí brain.js. První hodnota každé vlastnosti je výchozí a v popisu se nezmiňuje.
import { normalize } from '@chargen/character';

// values: hodnota → [popisek v panelu, věta v popisu]
export const BEHAVIOR = {
  mood: { label: 'Nálada', group: 'Naladění', values: { neutral: ['neutrální'], happy: ['veselá', 'Veselá nálada.'], sad: ['smutná', 'Smutná nálada.'], tired: ['unavená', 'Unavená nálada.'],
    angry: ['naštvaná', 'Naštvaná nálada.'], scared: ['vystrašená', 'Vystrašená nálada.'] } },
  pace: { label: 'Tempo chůze', group: 'Pohyb', values: { normal: ['běžná'], slow: ['pomalá', 'Pomalá chůze.'], fast: ['rychlá', 'Rychlá chůze.'] } },
  style: { label: 'Styl chůze', group: 'Pohyb', values: { normal: ['běžný'], casual: ['ležérní', 'Ležérní krok.'], energetic: ['energický', 'Energický krok.'], military: ['vojenský', 'Vojenský krok.'],
    sneaky: ['kradmý', 'Kradmý krok.'], shuffling: ['šouravý', 'Šouravý krok.'], waddling: ['kolébavý', 'Kolébavý krok.'] } },
  trouble: { label: 'Potíže', group: 'Pohyb', values: { none: ['žádné'], limp: ['kulhá', 'Kulhá'], hobble: ['belhá se', 'Belhá se'], stagger: ['vrávorá', 'Vrávorá.'] } },
  leg: { label: 'Bolavá noha', group: 'Pohyb', values: { left: ['levá', 'na levou nohu.'], right: ['pravá', 'na pravou nohu.'] } },
  posture: { label: 'Držení těla', group: 'Pohyb', values: { relaxed: ['uvolněné'], upright: ['vzpřímené', 'Vzpřímené držení těla.'], hunched: ['shrbené', 'Shrbené držení těla.'] } },
  arms: { label: 'Ruce', group: 'Bez příkazu', values: { loose: ['podél těla'], hips: ['v bok', 'Ruce v bok.'], crossed: ['založené', 'Založené ruce.'], behind: ['za zády', 'Ruce za zády.'] } },
  restlessness: { label: 'Neklid', group: 'Bez příkazu', values: { normal: ['běžný'], calm: ['klidná povaha', 'Klidná povaha.'], nervous: ['nervózní povaha', 'Nervózní povaha.'] } },
  activity: { label: 'Činnost', group: 'Bez příkazu', values: { stand: ['stojí'], look: ['rozhlíží se', 'Rozhlíží se.'], pace: ['přechází', 'Přechází sem a tam.'],
    wander: ['toulá se', 'Toulá se.'], stretch: ['protahuje se', 'Protahuje se.'] } },
};
const KEYS = Object.keys(BEHAVIOR);
export const DEFAULT_BEHAVIOR = Object.freeze(Object.fromEntries(KEYS.map((k) => [k, Object.keys(BEHAVIOR[k].values)[0]])));
// Bolavá noha má smysl jen u kulhání a belhání.
export const lame = ({ trouble }) => trouble === 'limp' || trouble === 'hobble';

export function randomBehavior(random = Math.random) {
  // Výraznější rysy jsou vzácnější, aby každý druhý člověk nevrávoral.
  const odds = { mood: 0.6, style: 0.5, pace: 0.5, trouble: 0.2, leg: 0.5, posture: 0.5, arms: 0.6, restlessness: 0.6, activity: 0.7 };
  return Object.fromEntries(KEYS.map((k) => {
    const [first, ...rest] = Object.keys(BEHAVIOR[k].values);
    return [k, random() < odds[k] ? rest[Math.floor(random() * rest.length)] : first];
  }));
}

// Vrátí úplné chování; chybějící vlastnosti jsou výchozí. Neplatnou vlastnost ohlásí přes invalid(cesta).
export function loadBehavior(value, invalid) {
  if (value === undefined) return { ...DEFAULT_BEHAVIOR };
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('behavior');
  for (const [key, v] of Object.entries(value)) {
    if (!Object.hasOwn(BEHAVIOR, key) || typeof v !== 'string' || !Object.hasOwn(BEHAVIOR[key].values, v)) invalid(`behavior.${key}`);
  }
  return Object.fromEntries(KEYS.map((k) => [k, value[k] ?? DEFAULT_BEHAVIOR[k]]));
}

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
  ['style', 'waddling', `(?:kolebav|kachni)\\w*${WALK}|chodi (?:kolebave|jako kachna)|(?:se koleba|koleba se)`],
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
  ['activity', 'stretch', '(?:se protahuje|protahuje se)'],
].flatMap(([key, value, pattern]) => ({ key, value, re: new RegExp(`(?<![a-z])(?:(?:ma|s|se|stale|porad|casto|obcas) )*(?:${pattern})(?![a-z])`, 'g') }))
  // Založené ruce „za zády“ nejsou založené na prsou.
  .sort((a, b) => (b.value === 'behind') - (a.value === 'behind'));

// Vrátí text bez vět o chování a vlastnosti, které jmenoval (nebo null, když žádnou).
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

// Doplněk postavy pro personWith z @chargen/character: chování v popisu a v JSON.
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
