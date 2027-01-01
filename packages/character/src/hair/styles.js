import { DEFAULT_HAIR } from '../colors.js';

// Účesy a vousy popsané parametry. Nový střih = nový řádek v HAIR nebo BEARD a slovo ve words.js.

/**
 * Holá hlava a výchozí hodnoty účesu. Hodnoty popisuje typ HairStyle.
 * @type {import('../types.js').HairStyle}
 */
export const NO_HAIR = {
  length: 0, sides: 1, nape: 0, volume: 0.35, curl: 0, messy: 0.2, fringe: 0, comb: 'side', part: 'none', tie: 'none', crown: 'full', dreads: false, behind: 0, wisps: 0,
};

/**
 * Střihy: čím se liší od NO_HAIR.
 * @type {Record<string, Partial<import('../types.js').HairStyle>>}
 */
export const HAIR = {
  bald: {},
  shaved: { length: 0.04 },
  fade: { length: 0.32, sides: 0.1, volume: 0.45, messy: 0.25 },
  crop: { length: 0.24, sides: 0.22, comb: 'forward', fringe: 0.12, volume: 0.3, messy: 0.3 },
  sidepart: { length: 0.4, sides: 0.35, part: 'left', volume: 0.35, messy: 0.05 },
  half: { length: 0.74, tie: 'half', part: 'none', comb: 'back', messy: 0.15 },
  topknot: { length: 0.55, tie: 'topknot', comb: 'back', messy: 0.15 },
  crownbraid: { length: 0.6, tie: 'crownbraid', part: 'center', messy: 0.05 },
  cornrows: { length: 0.55, tie: 'cornrows', comb: 'back', messy: 0 },
  viking: { length: 0.72, tie: 'viking', sides: 0, comb: 'back', messy: 0.1 },
  buzz: { length: 0.13, comb: 'up', messy: 0.1, volume: 0.1 },
  short: { length: 0.28, sides: 0.45 }, // obyčejné vlasy postavy, o které nikdo nic neřekl
  medium: { length: 0.5, part: 'left', messy: 0.3 },
  long: { length: 0.78, part: 'center' },
  pixie: { length: 0.34, sides: 0.2, fringe: 0.44, volume: 0.48, part: 'right', messy: 0.42 },
  shag: { length: 0.69, fringe: 0.65, volume: 0.62, curl: 0.32, messy: 0.68, part: 'center' },
  bob: { length: 0.64, part: 'left', messy: 0.05, volume: 0.5 },
  afro: { length: 0.5, comb: 'up', curl: 1, volume: 0.6, messy: 0.3 },
  ponytail: { length: 0.68, tie: 'ponytail', comb: 'back', messy: 0.1 },
  lowtail: { length: 0.62, tie: 'low', comb: 'back', messy: 0.1 },
  twintails: { length: 0.62, tie: 'twintails', part: 'center', messy: 0.1 },
  bun: { length: 0.6, tie: 'bun', comb: 'back', messy: 0.1 },
  braid: { length: 0.75, tie: 'braid', comb: 'back', messy: 0.1 },
  sidebraid: { length: 0.8, tie: 'sidebraid', comb: 'back', messy: 0.1 },
  braids: { length: 0.68, tie: 'braids', part: 'center', messy: 0.1 },
  mohawk: { length: 0.42, comb: 'up', crown: 'mohawk', volume: 0.6 },
  undercut: { length: 0.42, sides: 0, comb: 'back', volume: 0.5 },
  slick: { length: 0.42, comb: 'back', volume: 0.05, messy: 0 },
  quiff: { length: 0.38, sides: 0.3, comb: 'back', volume: 1, messy: 0.1 },
  dreads: { length: 0.68, dreads: true, part: 'center', messy: 0.4, volume: 0.5 },
  mullet: { length: 0.32, sides: 0.4, nape: 0.64, fringe: 0.4, comb: 'forward' },
  tonsure: { length: 0.28, crown: 'tonsure', comb: 'forward', fringe: 0.3 },
  balding: { length: 0.22, crown: 'balding' },
  receding: { length: 0.26, sides: 0.5, crown: 'receding', comb: 'back' },
  fringe: { length: 0.66, fringe: 0.85, comb: 'forward', messy: 0.05 },
  loose: { length: 0.74, part: 'center' },
};

/**
 * Hladká tvář a výchozí hodnoty vousů. Hodnoty popisuje typ BeardStyle.
 * @type {import('../types.js').BeardStyle}
 */
export const NO_BEARD = { mustache: 0, chin: 0, jaw: 0, burns: 0, soul: 0, curl: 0.15, density: 0.8, tip: 'none', braid: false, join: false, strap: false };

/**
 * Vousy: čím se liší od NO_BEARD.
 * @type {Record<string, Partial<import('../types.js').BeardStyle>>}
 */
export const BEARD = {
  none: {},
  stubble: { mustache: 0.08, chin: 0.08, jaw: 0.08, burns: 0.08, soul: 0.08 },
  short: { mustache: 0.25, chin: 0.24, jaw: 0.2, burns: 0.18, soul: 0.2, join: true },
  full: { mustache: 0.35, chin: 0.42, jaw: 0.34, burns: 0.2, soul: 0.3, join: true },
  long: { mustache: 0.45, chin: 0.8, jaw: 0.55, burns: 0.25, soul: 0.5, join: true },
  mustache: { mustache: 0.35, tip: 'none' },
  walrus: { mustache: 0.6, tip: 'drooping' },
  handlebar: { mustache: 0.4, tip: 'curled' },
  horseshoe: { mustache: 0.38, tip: 'horseshoe' },
  thin: { mustache: 0.15, tip: 'thin' },
  strap: { chin: 0.2, jaw: 0.2, burns: 0.18, strap: true },
  goatee: { chin: 0.4, soul: 0.25 },
  circle: { mustache: 0.28, chin: 0.32, soul: 0.25, join: true },
  chops: { burns: 0.32, jaw: 0.28 },
  burns: { burns: 0.25 },
  soul: { soul: 0.25 },
  braided: { mustache: 0.45, chin: 0.75, jaw: 0.34, burns: 0.22, soul: 0.4, join: true, braid: true },
};

// Obočí: length délka, thick výška, density hustota, arch klenutí, angle 0 oblé – 1 zalomené, join srostlé nad nosem.
const BROW = { length: 0.6, thick: 0.4, density: 0.6, arch: 0.45, angle: 0.2, join: 0 };
/**
 * Tvary obočí.
 * @type {Record<string, import('../types.js').BrowStyle>}
 */
export const BROWS = {
  natural: BROW,
  straight: { ...BROW, arch: 0.05, angle: 0 },
  arched: { ...BROW, arch: 0.95, angle: 0 },
  angled: { ...BROW, arch: 0.9, angle: 1 },
  joined: { ...BROW, join: 1, thick: 0.55, arch: 0.3 },
  none: { ...BROW, thick: 0 },
};


// Délka v metrech: první půlka rozsahu jsou krátké střihy, druhá sahá až k pasu.
export const hairLength = (v) => 0.1 * v + 0.55 * v ** 3.2;
export const beardLength = (v) => 0.05 * v + 0.27 * v ** 3;

/**
 * Obyčejné vlasy, o kterých nikdo nic neřekl: krátký sestřih bez vousů.
 * @returns {import('../types.js').Groom}
 */
export const emptyGroom = () => ({ hair: { ...NO_HAIR, ...HAIR.short }, beard: { ...NO_BEARD }, brow: { ...BROWS.natural }, color: DEFAULT_HAIR }); // vlasy a vousy mají společnou barvu

export const hasHair = (hair) => hair.length > 0.005;
const BEARD_PARTS = ['mustache', 'chin', 'jaw', 'burns', 'soul'];
/**
 * Roste na tváři něco, třeba jen strniště?
 * @param {import('../types.js').BeardStyle} beard
 * @returns {boolean}
 */
export const hasBeard = (beard) => BEARD_PARTS.some((k) => beard[k] > 0);

// Co smí mít jen jedno pohlaví: muž vousy a pleš, žena dva culíky a cop kolem hlavy. Druhé postavě se to vždy odebere,
// místo cizího účesu dostane obyčejný: krátký sestřih, nebo rozpuštěné vlasy. Culík, cop i drdol mohou mít oba.
const MALE_CROWNS = new Set(['receding', 'balding', 'tonsure']);
const FEMALE_TIES = new Set(['twintails', 'crownbraid']);
/** @type {{ sex: import('../types.js').Sex, has: (g: any) => boolean, strip: (g: any) => any, note: string }[]} */
const ONLY = [
  { sex: 'male', has: (g) => hasBeard(g.beard), strip: (g) => ({ ...g, beard: { ...NO_BEARD } }), note: 'Vousy má jen muž.' },
  { sex: 'male', has: (g) => MALE_CROWNS.has(g.hair.crown), strip: (g) => ({ ...g, hair: { ...NO_HAIR, ...HAIR.short, curl: g.hair.curl } }), note: 'Kouty, pleš a tonzuru má jen muž.' },
  { sex: 'female', has: (g) => FEMALE_TIES.has(g.hair.tie), strip: (g) => ({ ...g, hair: { ...NO_HAIR, ...HAIR.loose, curl: g.hair.curl } }), note: 'Dva culíky a cop kolem hlavy má jen žena.' },
];
const foreign = (sex, groom) => ONLY.filter((o) => o.sex !== sex && o.has(groom));
/**
 * Odebere účes a vousy, které dané pohlaví mít nesmí, a dá místo nich obyčejné.
 * @param {import('../types.js').Sex} sex
 * @param {import('../types.js').Groom} groom
 * @returns {import('../types.js').Groom}
 */
export const groomFor = (sex, groom) => foreign(sex, groom).reduce((g, o) => o.strip(g), groom);
/**
 * Účes po přepnutí pohlaví: co dává smysl pro obě, se převezme; co druhé pohlaví mít nesmí, nahradí to, co
 * si cílová postava pamatuje. Vousy zdrojová žena mít nemohla, takže se muži vrátí jeho původní.
 * @param {import('../types.js').Sex} to nové pohlaví
 * @param {import('../types.js').Groom} groom dosavadní účes
 * @param {import('../types.js').Groom} kept účes, který si cílová postava pamatuje
 * @returns {import('../types.js').Groom}
 */
export function carryGroom(to, groom, kept) {
  const g = { ...groom };
  if (to === 'male' && !hasBeard(g.beard)) g.beard = kept.beard;
  for (const o of foreign(to, g)) {
    if (o.strip(g).beard !== g.beard) g.beard = kept.beard;
    else g.hair = foreign(to, kept).length ? o.strip(g).hair : kept.hair;
  }
  return groomFor(to, g);
}
// Proč groomFor něco odebere, jako věty pro uživatele.
export const groomNotes = (sex, groom) => foreign(sex, groom).map((o) => o.note);
// Pohlaví, které účes nebo vousy prozrazují, jinak null.
export const groomSex = (groom) => ONLY.find((o) => o.has(groom))?.sex ?? null;

// Vousy bez kníru. Knír je samostatná vlastnost, délku vousů proto určuje, jen když nic jiného neroste.
const chinSize = ({ chin, jaw, burns, soul }) => Math.max(chin, jaw, burns, soul);
export const beardLengthOf = (beard) => chinSize(beard) || beard.mustache;

// Prodlouží nebo zkrátí všechny narostlé části vousů ve stejném poměru. Ke strništi se knír nezkracuje a tenký knírek má jen jednu míru.
export function resizeBeard(beard, size) {
  const now = beardLengthOf(beard);
  if (!now) return beard;
  const apart = (chinSize(beard) && chinSize(beard) <= 0.1 && beard.mustache > 0.1) || (beard.tip === 'thin' && beard.mustache < now);
  return { ...beard, ...Object.fromEntries(BEARD_PARTS.map((k) => [k, k === 'mustache' && apart ? beard[k] : beard[k] === now ? size : Math.min(1, (beard[k] * size) / now)])) };
}

export const MUSTACHE_LABELS = { mustache: 'knír', walrus: 'mroží knír', handlebar: 'řídítka', horseshoe: 'podkovovitý knír', thin: 'tenký knírek' };
export const BEARD_LABELS = {
  none: 'bez vousů', stubble: 'dvoudenní strniště', full: 'plnovous', goatee: 'kozí bradka', circle: 'kruhová bradka',
  chops: 'licousy', burns: 'kotlety', soul: 'vousy pod rtem', strap: 'vousy po čelisti', braided: 'vousy do copu',
};

// Druh kníru, nebo none. Strniště pod nosem knír není.
export function mustacheStyle(beard) {
  if (beard.mustache <= 0.1) return 'none';
  return { curled: 'handlebar', drooping: 'walrus', horseshoe: 'horseshoe', thin: 'thin' }[beard.tip] ?? 'mustache';
}
// Druh vousů bez ohledu na knír: určuje ho místo růstu a spojení vousů.
export function beardStyle(beard) {
  if (beard.jaw && beard.chin) {
    if (beard.strap) return 'strap';
    if (beard.braid) return 'braided';
    return beard.join || chinSize(beard) > 0.1 ? 'full' : 'stubble';
  }
  if (beard.chin) return beard.join && beard.mustache ? 'circle' : 'goatee';
  if (beard.jaw) return 'chops';
  if (beard.burns) return 'burns';
  if (beard.soul) return 'soul';
  return 'none';
}
// Výchozí tvar vousů s daným knírem. Vousy, ke kterým knír patří (join), mají svůj obyčejný; mroží knír a řídítka ho smějí jen zvětšit.
export function composeBeard(style, mustache) {
  const beard = { ...NO_BEARD, ...BEARD[style] };
  if (mustache === 'none' || (beard.join && mustache === 'mustache')) return beard;
  const { mustache: size, tip } = BEARD[mustache];
  return { ...beard, mustache: Math.max(beard.mustache, size), tip };
}
// Vymění vousy a knír nechá. Obyčejný knír, který je součástí plnovousu, ale odejde s ním.
export function changeBeard(beard, style) {
  const mustache = mustacheStyle(beard);
  return composeBeard(style, beard.join && mustache === 'mustache' ? 'none' : mustache);
}
// Vymění knír a vousy nechá. Bez kníru se z kruhové bradky stane kozí.
export function changeMustache(beard, mustache) {
  if (mustache === 'none') {
    const chin = beardStyle(beard) === 'circle' && beard.chin === BEARD.circle.chin ? BEARD.goatee.chin : beard.chin;
    return { ...beard, chin, mustache: 0, tip: 'none', join: beard.join && beard.jaw > 0 };
  }
  const style = beardStyle(beard);
  const { mustache: size, tip } = composeBeard(style, mustache);
  return { ...beard, mustache: size, tip };
}

const BEARD_SIZES = {
  full: [0.28, 0.55], stubble: [0.04, 0.1], walrus: [0.46, 0.9], burns: [0.15, 0.45], strap: [0.14, 0.4], thin: [0.12, 0.2], horseshoe: [0.28, 0.6], braided: [0.5, 0.95],
};
// Krátká a dlouhá podoba těchto vousů. Samotný knír má svoje míry.
export const beardSizes = (beard) => {
  const style = beardStyle(beard);
  return BEARD_SIZES[style === 'none' ? mustacheStyle(beard) : style] ?? [0.28, 0.8];
};

/**
 * Nabídka v panelu. Podstatné jméno určuje tvar, přídavné jméno míru některé vlastnosti.
 * more = další tvary, které umí použít popis postavy.
 */
export const GROOM_MENU = [
  { key: 'hair', title: 'Účes', noun: 'vlasy',
    shapes: ['holá hlava', 'vyholená hlava', 'ježek', 'sestřih', 'sestřih do ztracena', 'krátce dopředu', 'sčesané na stranu', 'patka', 'ulízané dozadu', 'podhol', 'pixie', 'shag', 'mikádo', 'rozpuštěné vlasy', 'vlasy s ofinou', 'culík', 'dva culíky', 'cop', 'cop přes rameno', 'dva copy', 'cop kolem hlavy', 'copánky u hlavy', 'drdol', 'drdol na temeni', 'napůl stažené vlasy', 'vikingský účes', 'afro', 'dredy', 'číro', 'mulet', 'kouty', 'věnec', 'tonzura'],
    traits: ['krátké', 'polodlouhé', 'dlouhé', 'husté', 'řídké', 'rovné', 'vlnité', 'kudrnaté', 'učesané', 'rozcuchané'],
    details: ['pěšinka vlevo', 'pěšinka uprostřed', 'pěšinka vpravo', 'ofina', 'vlasy za ušima', 'volné pramínky'],
    more: ['bez ofiny', 'nízký culík', 'vlasy po pas', 'ulízané vlasy', 'dlouhá ofina', 'krátká ofina', 'vlasy dozadu', 'vlasy dopředu', 'vlasy nahoru', 'krátké po stranách', 'sestříhané po stranách', 'po stranách dohola'], moreTraits: ['jemné'] },
  { key: 'beard', title: 'Vousy', noun: 'vousy',
    shapes: [...Object.values(BEARD_LABELS), ...Object.values(MUSTACHE_LABELS)],
    traits: ['krátké', 'dlouhé', 'husté', 'řídké', 'rovné', 'vlnité', 'kudrnaté'],
    more: ['vousy', 'bez kníru', 'vousy po pas', 'krakonošovy vousy'], moreTraits: ['rozcuchané'] },
  { key: 'brow', title: 'Obočí', noun: 'obočí',
    shapes: ['přirozené obočí', 'rovné obočí', 'obloukové obočí', 'zalomené obočí', 'srostlé obočí', 'bez obočí'],
    traits: ['husté', 'řídké', 'tlusté', 'tenké', 'dlouhé', 'krátké', 'klenuté'], more: [], moreTraits: [] },
];
