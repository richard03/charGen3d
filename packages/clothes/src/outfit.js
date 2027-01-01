import { TRIMMED } from './trims.js';
import { normalize } from '@chargen/common';

// Katalog oblečení. Každý druh je podstatné jméno („kalhoty“) s vlastnostmi, které se vybírají zvlášť.
// Pořadí je pořadí vrstev zevnitř ven a pořadí v popisu.
// material: látka pro vykreslení a simulaci. Každý druh má jednu, na postavě ani v JSON se neukládá a nevybírá se.
// form: tvar barvy v popisu (plural „bílé kalhoty“, fem „bílá košile“, masc „bílý ovin“).
// nouns: jak druh pozná čtení textu (bez diakritiky).
// off: dočasně vypnutý kus – střih zůstává, ale nenabízí se, nečte se z textu a nenačítá se.
// options: { klíč: { label, default, values: { hodnota: [slova v popisu, poznávací výraz, před|za podstatným jménem, popisek výběru?] } } }
const LENGTH_LEG = {
  above: ['nad kolena', 'nad kolen\\w*', 'after'],
  knee: ['ke kolenům', 'ke? kolen\\w*|po kolena', 'after'],
  calf: ['do půli lýtek', 'do pul\\w* lytek|po lytka', 'after'],
  ankle: ['ke kotníkům', 'ke? kotnik\\w*|po kotniky|az na zem|ke? zemi', 'after'],
};
const SLEEVES = {
  none: ['bez rukávů', 'bez rukavu', 'after'],
  short: ['s krátkými rukávy', 's? kratk\\w* rukav\\w*', 'after'],
  elbow: ['s rukávy po loket', 's? rukav\\w* po lok\\w*', 'after'],
  forearm: ['s rukávy do půli předloktí', 's? rukav\\w* do pul\\w* predlokt\\w*', 'after'],
  long: ['s dlouhými rukávy', 's? dlouh\\w* rukav\\w*', 'after'],
};
// Prošívanice a kroužková košile: krátká končí v pase, delší mají volné šosy.
const LENGTH_ARMOR = { label: 'Délka', default: 'hip', values: {
  waist: ['krátká', 'kratk\\w*', 'before'], hip: ['přes boky', 'pres bok\\w*', 'after'],
  thigh: ['do půli stehen', 'do pul\\w* stehen', 'after'], knee: LENGTH_LEG.knee } };
const COLLAR = { label: 'Límec', default: 'plain', values: {
  plain: ['bez límce', 'bez limce', 'after'],
  stand: ['se stojatým límcem', '(?:se? )?(?:mal\\w* )?stojat\\w* lime?c(?:em|kem)|s kozesinov\\w* limcem', 'after', 'malý stojatý'] } }; // kožešinový límec je ze starších popisů
const closure = (fem) => ({ label: 'Zapínání', default: 'closed', values: {
  closed: [fem ? 'zapnutá' : 'zapnutý', 'zapnut\\w*', 'before'],
  open: [fem ? 'rozepnutá' : 'rozepnutý', 'rozepnut\\w*|rozevren\\w*', 'before'],
} });
/**
 * Všechny druhy oblečení.
 * @type {Record<string, import('./types.js').Garment>}
 */
export const GARMENTS = {
  braies: { label: 'Spodky', name: 'spodky', form: 'plural', material: 'linen', color: '#e8e0cf', under: true,
    nouns: ['spodk(?:y|u|ach|ami)', 'bracky'], options: {
      length: { label: 'Délka', default: 'mid', values: {
        short: ['krátké', 'kratk\\w*', 'before'], mid: ['do půli stehen', 'do pul\\w* stehen', 'after'], knee: ['ke kolenům', 'ke? kolen\\w*|po kolena', 'after'] } },
    } },
  bandeau: { label: 'Prsní ovin', name: 'horní díl spodního prádla', form: 'masc', material: 'linen', under: true, color: '#e8e0cf',
    nouns: ['horni dil spodniho pradla', '(?:prsn\\w* )?ovin(?:u|em)?', 'prsn\\w* pas(?:u|e)?'], options: {} },
  // Vlněné punčochy až do pasu, chodidlo uzavřené.
  hose: { label: 'Punčochy', name: 'punčochy', form: 'plural', material: 'wool', color: '#536646',
    nouns: ['puncoch(?:y|ach|ami)?', 'nohavic(?:e|emi|ich)?'], options: {} },
  trousers: { label: 'Kalhoty', name: 'kalhoty', form: 'plural', material: 'wool', color: '#78533e',
    nouns: ['kalhot(?:y|ach|ami)?'], options: {
      fit: { label: 'Šířka', default: 'straight', values: {
        tight: ['úzké', 'uzk\\w*|upnut\\w*', 'before'], straight: ['rovné', 'rovn\\w*', 'before'], wide: ['široké', 'sirok\\w*|voln\\w*|pytlov\\w*|pohodln\\w*', 'before'] } },
      length: { label: 'Délka nohavic', default: 'ankle', values: LENGTH_LEG },
    } },
  shirt: { label: 'Košile', name: 'košile', form: 'fem', material: 'linen', color: '#faf9f3',
    nouns: ['kosil(?:e|i|emi|ich)', 'trick(?:o|a|u|em|ach|ami|um)?'], options: {
      sleeves: { label: 'Rukávy', default: 'long', values: Object.fromEntries(['none', 'short', 'elbow', 'long'].map((k) => [k, SLEEVES[k]])) },
      length: { label: 'Délka', default: 'hip', values: {
        crop: ['nad pupek', 'nad pupek|crop ?top\\w*|odhalujici bricho', 'after', 'crop top'], waist: ['krátká', 'kratk\\w*', 'before'], hip: ['přes boky', 'pres bok\\w*', 'after'], above: LENGTH_LEG.above } },
      slit: { label: 'Rozparek', default: 'none', values: {
        none: ['bez rozparku', 'bez rozparku', 'after'],
        small: ['s malým rozparkem', '(?:s )?(?:(?:mal|kratk)\\w* )?rozparkem(?: u krku)?', 'after', 'malý'],
        large: ['s velkým rozparkem', '(?:s )?(?:velk|dlouh|hlubok)\\w* rozparkem(?: u krku)?', 'after', 'velký'] } },
      collar: COLLAR,
    } },
  skirt: { label: 'Sukně', name: 'sukně', form: 'fem', material: 'wool', color: '#47688a',
    nouns: ['sukn(?:e|i|emi|ich)', 'suknic(?:e|i)'], options: {
      width: { label: 'Šířka', default: 'normal', values: {
        narrow: ['úzká', 'uzk\\w*', 'before'], normal: ['rovná', 'rovn\\w*', 'before'], wide: ['široká', 'sirok\\w*|nabran\\w*|zvonov\\w*', 'before'] } },
      length: { label: 'Délka', default: 'ankle', values: {
        mini: ['velmi krátká', 'velmi kratk\\w*', 'before'], ...LENGTH_LEG,
        floor: ['až na zem', 'az na zem|ke? zemi', 'after'] } },
    } },
  tunic: { label: 'Tunika', name: 'tunika', form: 'fem', material: 'wool', color: '#8d3932',
    nouns: ['tunik(?:a|u|y|ou|ach)', 'tunice'], options: {
      sleeves: { label: 'Rukávy', default: 'long', values: SLEEVES },
      length: { label: 'Délka', default: 'thigh', values: {
        hip: ['přes boky', 'pres bok\\w*', 'after'], thigh: ['do půli stehen', 'do pul\\w* stehen', 'after'],
        knee: LENGTH_LEG.knee, calf: LENGTH_LEG.calf, ankle: LENGTH_LEG.ankle } },
    } },
  vest: { label: 'Vesta', name: 'vesta', form: 'fem', material: 'leather', color: '#78533e',
    nouns: ['vest(?:a|u|e|y|ou)'], options: { closure: closure(true) } },
  gambeson: { label: 'Prošívanice', name: 'prošívanice', form: 'fem', material: 'linen', color: '#e8e0cf',
    nouns: ['prosivanic(?:e|i)', 'gambeson(?:u|em)?'], options: { length: LENGTH_ARMOR } },
  mail: { label:'Kroužková košile',name:'kroužková košile',form:'fem',material:'steel',color:'#878585',
    nouns:['krouzkov\\w* (?:kosil[ei]|zbroj(?:e|i)?)'],options:{ length: LENGTH_ARMOR } },
  coat: { label: 'Kabát', name: 'kabát', form: 'masc', material: 'wool', color: '#47688a',
    nouns: ['kabat(?:u|em|e)?'], options: { closure: closure(false),
      collar: COLLAR,
      length:{ label:'Délka',default:'hip',values:{
        hip:['krátký','kratk\\w*','before'], knee:LENGTH_LEG.knee,
        calf:['dlouhý','dlouh\\w*','before'],
      }},
    } },
  armor: { label: 'Plátová zbroj', name: 'plátová zbroj', form: 'fem', rigid: true, material: 'steel', color: '#babec2',
    nouns: ['(?:pln\\w* )?(?:platov\\w* )?zbroj(?:i|e)?', 'kyr[ayi]s(?:u|em)?'], options: {
      extent: {label:'Rozsah', default:'full', values:{
        body:['jen na trup','jen na trup','after','Kyrys'],
        arms:['bez plátů na nohou','bez platu na nohou|na trup (?:a )?paze','after','Trup a paže'],
        full:['na celé tělo','na cele telo','after','Plná zbroj'],
      } },
    },
    names: { extent: { body: 'kyrys' } }, nameForm: { body: 'masc' } },
  hat: { label:'Klobouk', name:'klobouk', form:'masc', rigid:true, head:true, material:'wool', color:'#3b2a20',
    nouns:['klobouk(?:u|em)?'], options:{
      brim:{label:'Krempa',default:'normal',values:{
        normal:['s úzkou krempou','s uzkou krempou','after'],
        wide:['se širokou krempou','se? sirokou krempou','after'],
      }},
    } },
  helmet: {label:'Přilba',name:'přilba',form:'fem',rigid:true,head:true,material:'steel',color:'#878585',
    nouns:['(?:otevren\\w* )?(?:prilb|helm)[auye](?: s (?:nanosnikem|chranicem nosu))?','(?:zelezn|ocelov)\\w* klobouk(?:u|em)?','(?:krouzkov\\w* )?kukl(?:a|u|y|e|ou)'],
    // Železný klobouk a kukla mají v popisu vlastní jméno, proto k nim nepatří žádné slovo navíc.
    options:{type:{label:'Typ',default:'nasal',values:{
      nasal:['kónická','konick\\w*','before','kónická s nánosníkem'],kettle:['','(?!)','after','železný klobouk'],coif:['','(?!)','after','kroužková kukla'],
    }}},
    names:{type:{kettle:'železný klobouk',coif:'kroužková kukla'}},nameForm:{kettle:'masc'}},
  belt: { label:'Opasek',name:'opasek',form:'masc',rigid:true,material:'leather',color:'#3b2a20',
    nouns:['opas(?:ek|ku|kem)'],options:{pouch:{label:'Měšec',default:'no',values:{
      no:['bez měšce','bez mesce','after'],yes:['s měšcem','s mescem','after'],
    }}}},
  cape: { label:'Plášť',name:'plášť',form:'masc',material:'wool',color:'#8d3932',
    nouns:['plast(?:e|em|i)?'], options:{length:{label:'Délka',default:'calf',values:{
      knee:LENGTH_LEG.knee,calf:LENGTH_LEG.calf,ankle:LENGTH_LEG.ankle,
    }},clasp:{label:'Spona',default:'center',values:{
      center:['se sponou uprostřed','se sponou uprostred','after','uprostřed'],
      left:['se sponou u levého ramene','se sponou u leveho ramene','after','u levého ramene'],
      right:['se sponou u pravého ramene','se sponou u praveho ramene','after','u pravého ramene'],
    }}}},
  gloves: { label: 'Rukavice', name: 'rukavice', form: 'plural', material: 'leather', color: '#3b2a20',
    nouns: ['rukavic(?:e|emi)?', 'palcak(?:y|u)'], options: {
      fingers: { label: 'Prsty', default: 'full', values: { full: ['prstové', 'prstov\\w*', 'before'], none: ['bez prstů', 'bez prstu|bezprst\\w*', 'after'] } },
      cuff: { label: 'Manžeta', default: 'wrist', values: { wrist: ['krátké', 'kratk\\w*', 'before'], long: ['dlouhé', 'dlouh\\w*', 'before'] } },
    } },
  shoes: { label: 'Boty', name: 'boty', form: 'plural', material: 'leather', color: '#3b2a20',
    nouns: ['bot(?:y|ach|ami)?', 'strevic(?:e|ich|emi)', 'holink(?:y|ach|ami)', 'cizm(?:y|ach|ami)'], options: {
      height: { label: 'Výška', default: 'low', values: {
        low: ['nízké', 'nizk\\w*|strevic\\w*', 'before'], ankle: ['kotníkové', 'kotnikov\\w*', 'before'],
        calf: ['polovysoké', 'polovysok\\w*', 'before'], knee: ['vysoké', 'vysok\\w*|holink\\w*|cizm\\w*', 'before'] } },
    } },
};
// Vzor, lem, stav a nýty mění jen povrch, střih zůstává stejný. Spodní prádlo je bez nich.
export const SURFACE = ['pattern', 'trim', 'motif', 'wear', 'studs'];
const WOVEN = '(?:(?:tkan|zdoben|vysivan|zlat)\\w* )?';
const PATTERNED = ['trousers', 'shirt', 'skirt', 'tunic', 'coat', 'cape'];
const ending = { plural: 'é', fem: 'á', masc: 'ý' };
for (const [item, g] of Object.entries(GARMENTS)) {
  if (g.under) continue;
  const end = ending[g.form];
  const none = [`jednobarevn${end}`, 'jednobarevn\\w*', 'before'];
  if (PATTERNED.includes(item)) g.options.pattern = { label: 'Vzor', default: 'none', values: { none,
    check: [`kostkovan${end}`, 'kostkovan\\w*|karovan\\w*', 'before', 'kostka'],
    stripes: [`pruhovan${end}`, 'pruhovan\\w*|prouzkovan\\w*', 'before', 'pruhy'],
    ornament: [`vzorovan${end}`, 'vzorovan\\w*|ornamentaln\\w*|damaskov\\w*|brokatov\\w*', 'before', 'ornament'] } };
  if (item === 'cape') delete g.options.pattern.values.stripes; // pruhovaný plášť se nelíbil
  if (TRIMMED.includes(item)) {
    g.options.trim = { label: 'Lem', default: 'none', values: {
      none: ['bez lemu', 'bez lemu', 'after', 'bez lemu'], narrow: ['s úzkým lemem', `s (?:uzk|tenk)\\w* ${WOVEN}lemem`, 'after', 'úzký'],
      medium: ['s lemem', `s ${WOVEN}lemem`, 'after', 'střední'], wide: ['se širokým lemem', `se? sirok\\w* ${WOVEN}lemem`, 'after', 'široký'] } };
    g.options.motif = { label: 'Vzor lemu', default: 'braid', values: {
      braid: ['s propletencem', 's propletencem', 'after', 'propletenec'], diamonds: ['s kosočtverci', 's kosoctverci', 'after', 'kosočtverce'],
      vine: ['s úponky', 's uponk(?:y|ami)', 'after', 'úponky'] } };
  }
  if (item === 'vest') g.options.pattern = { label: 'Vzor', default: 'none', values: { none: [`hladk${end}`, 'hladk\\w*', 'before'],
    quilted: [`prošívan${end}`, 'prosivan(?!ic)\\w*', 'before', 'prošívaná'] } };
  if (['vest', 'gloves'].includes(item)) g.options.studs = { label: 'Nýty', default: 'no', values: {
    no: ['bez nýtů', 'bez nytu', 'after'], yes: ['s nýty', 's nyt(?:y|ami)|pobit\\w* nyty', 'after'] } };
  g.options.wear = { label: 'Stav', default: 'new', values: {
    new: [`nov${end}`, 'nov(?:y|a|e|ou|em|ych|ymi)|zachoval\\w*', 'before'],
    worn: [`obnošen${end}`, 'obnosen\\w*|odren\\w*|osoupan\\w*|opotreben\\w*|otlucen\\w*|poskraban\\w*', 'before'],
  } };
}

/** Kusy, které se dají obléct. */
export const WEARABLE = Object.keys(GARMENTS).filter((item) => !GARMENTS[item].off);
export const garments = Object.fromEntries(Object.entries(GARMENTS).map(([item, g]) => [item, g.label]));

/**
 * Odstíny látek a kůže: [barva, množné číslo, rod mužský]. Ženský tvar se odvodí.
 * @type {[color: string, plural: string, masculine: string][]}
 */
export const linen = [
  ['#e8e0cf', 'režné', 'režný'], ['#faf9f3', 'bílé', 'bílý'], ['#292728', 'černé', 'černý'],
  ['#8d3932', 'červené', 'červený'], ['#47688a', 'modré', 'modrý'], ['#536646', 'zelené', 'zelený'],
  ['#78533e', 'hnědé', 'hnědý'], ['#3b2a20', 'tmavě hnědé', 'tmavě hnědý'], ['#878585', 'šedé', 'šedý'],
];
/**
 * Barevné slovo ve tvaru, který kus potřebuje („bílá košile“, „bílé kalhoty“).
 * @param {string} item
 * @param {string[]} entry řádek z linen
 * @param {string} [form] plural, fem nebo masc
 * @returns {string}
 */
export function colorWord(item, [, plural, masc], form = GARMENTS[item].form) {
  return form === 'plural' ? plural : form === 'fem' ? masc.replace(/ý$/, 'á') : masc;
}

// Kus bez lemu má výchozí vzor lemu, v popisu by se jiný ztratil.
const plainTrim = (g) => (g.trim === 'none' ? { ...g, motif: GARMENTS[g.item].options.motif.default } : g);
const defaults = (item) => Object.fromEntries(Object.entries(GARMENTS[item]?.options ?? {}).map(([key, o]) => [key, o.default]));
/**
 * Nový kus oblečení. Co není zadané, je výchozí.
 * @param {string} item klíč z GARMENTS
 * @param {string} [color] #rrggbb
 * @param {Record<string, string>} [options]
 * @returns {import('./types.js').Piece}
 */
export const piece = (item, color = GARMENTS[item]?.color ?? linen[0][0], options = {}) =>
  plainTrim({ item, color, ...defaults(item), ...options });
/**
 * Spodky; u ženy k nim patří i prsní ovin ve stejné látce.
 * @param {import('./types.js').Sex} sex
 * @returns {import('./types.js').Piece[]}
 */
export const underwear = (sex) => sex === 'female' ? [piece('braies'), piece('bandeau')] : [piece('braies')];
/**
 * Kusy v pořadí, v jakém se oblékají a popisují.
 * @param {Map<string, import('./types.js').Piece>} items item → kus
 * @returns {import('./types.js').Piece[]}
 */
export const ordered = (items) => Object.keys(GARMENTS).filter((k) => items.has(k)).map((k) => items.get(k));

/**
 * Ověří oblečení z JSON, i staršího. Neplatné vyhodí chybu.
 * @param {any} value undefined = jen spodní prádlo
 * @param {import('./types.js').Sex} sex
 * @returns {import('./types.js').Piece[]}
 */
export function loadOutfit(value, sex) {
  if (value === undefined) return underwear(sex);
  if (!Array.isArray(value)) throw new Error('Oblečení musí být seznam.');
  const items = new Map();
  // Dřívější samostatné kusy jsou teď vlastnosti.
  const OLD = { mitts: { item: 'gloves', fingers: 'none' }, boots: { item: 'shoes', height: 'knee' } };
  value.forEach((g, i) => {
    if (g && Object.hasOwn(OLD, g.item)) g = { ...g, ...OLD[g.item] };
    if (g?.item === 'coat' && g.collar === 'fur') g = { ...g, collar: 'stand' }; // kožešinový límec nahradil stojatý
    if (['coat', 'shoes'].includes(g?.item) && 'studs' in g) { g = { ...g }; delete g.studs; } // kabát a boty dřív mohly mít nýty
    if (g?.item === 'cape' && g.pattern === 'stripes') g = { ...g, pattern: 'none' };
    if (g?.wear === 'patched') g = { ...g, wear: 'worn' }; // záplaty už nejsou, vypadaly jako potisk
    if (g?.item === 'helmet' && g.type === 'open') g = { ...g, type: 'nasal' }; // dřívější přilba bez krempy a nánosníku
    if (g?.item === 'armor' && 'shoulders' in g) { g = { ...g }; delete g.shoulders; } // nárameníky teď určuje rozsah
    if (g && Object.hasOwn(GARMENTS, g.item) && GARMENTS[g.item].off) return; // vypnutý kus se ze starého souboru vynechá
    const spec = g && typeof g.item === 'string' && Object.hasOwn(GARMENTS, g.item) ? GARMENTS[g.item] : null;
    // Starší soubory mají u kusu i materiál. Přečte se, ale neplatí.
    const bad = !spec || items.has(g.item) || typeof g.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(g.color)
      || Object.entries(g).some(([k, v]) => !['item', 'color', 'material'].includes(k) && (typeof v !== 'string' || !Object.hasOwn(spec.options[k]?.values ?? {}, v)));
    if (spec?.head && [...items.keys()].some(k => GARMENTS[k].head)) throw Error('Klobouk a přilbu nelze nasadit současně.');
    if (bad) throw new Error(`Neplatný kus oblečení v outfit[${i}].`);
    const { item, color, material, ...options } = g;
    items.set(item, piece(item, color, options));
  });
  return ordered(items);
}

// --- čtení z textu ---
// Kus v textu: [bez] [v] [barva] [vlastnosti] podstatné jméno [vlastnosti za ním].
const colors = new Map();
for (const [hex, , masc] of linen) {
  const stem = normalize(masc).slice(0, -1);
  for (const ending of ['y','a','e','ou','em','ym','ych','ymi','eho']) colors.set(stem + ending, hex);
}
const COLOR = [...colors.keys()].sort((a, b) => b.length - a.length).join('|');
// Materiál nejde zvolit. Slova pro něj text dál zná, aby se kus poznal; když nesedí ke druhu, ohlásí se (ignored).
const MATERIAL = 'plsten\\w*|ocelov\\w*(?! +klobouk)|zelezn\\w*(?! +klobouk)|lnen\\w*|vlnen\\w*|kozen\\w*|soukenn\\w*';
const optionWords = (where) => Object.values(GARMENTS).filter((g) => !g.off).flatMap((g) => Object.values(g.options).flatMap((o) =>
  Object.values(o.values).filter(([, , place]) => place === where).map(([, re]) => re)));
// Záplatované kusy už nejsou, starší popis se přečte jako obnošený.
const PATCHED = '(?:zaplatovan|spravovan|zasivan)\\w*';
const BEFORE = [...new Set([COLOR, MATERIAL, PATCHED, 'polodlouh\\w*', ...optionWords('before')])].join('|');
const STUDS = new RegExp(` *(?:${Object.values(GARMENTS.vest.options.studs.values).map(([, re]) => re).join('|')})(?![a-z])`, 'g');
// Nárameníky dřív měly vlastní volbu, teď je určuje rozsah zbroje. Starší popis se přečte bez nich.
const PAULDRONS = '(?:s (?:mohutn\\w* )?narameniky|bez narameniku)';
const AFTER = [...new Set([...optionWords('after'), PAULDRONS])].join('|');
const aliases = {
  cape: { kratk: 'knee', dlouh: 'ankle' },
  skirt: { kratk: 'above', polodlouh: 'calf', dlouh: 'ankle' },
  trousers: { kratk: 'above', dlouh: 'ankle' },
  tunic: { kratk: 'hip', dlouh: 'ankle' },
  shirt: { dlouh: 'above' },
  gambeson: { dlouh: 'knee' },
  mail: { dlouh: 'knee' },
};
// Podstatné jméno samo nese vlastnost: „tričko“ je košile s krátkými rukávy. Výslovná vlastnost má přednost.
const implied = { shirt: [['trick', { sleeves: 'short' }]], armor: [['kyr[ayi]s', { extent: 'body' }]],
  helmet: [['(?:krouzkov\\w* )?kukl', { type: 'coif' }], ['(?:zelezn|ocelov)\\w* klobouk', { type: 'kettle' }]] };
const NOUNS = Object.entries(GARMENTS).filter(([, g]) => !g.off).flatMap(([item, g]) => g.nouns.map((re) => [item, re]));
const pattern = new RegExp(`(^|[^a-z])(?:(bez) +)?(?:ve? +)?((?:(?:${BEFORE}) +)*)(${[...NOUNS.map(([, re]) => re), 'spodni(?:m|ho)? pradl[oaeu]', 'obleceni', 'nahy', 'naha'].join('|')})((?: +(?:a +)?(?:${AFTER}))*)(?![a-z])`, 'g');
/**
 * Co má postava na hlavě.
 * @param {import('./types.js').Piece[]} outfit
 * @returns {'' | 'hat' | 'coif'} nic, klobouk nebo přilba, kukla, která schová všechny vlasy
 */
export const headCover = (outfit) => {
  const head = outfit.find((g) => GARMENTS[g.item].head);
  return !head ? '' : head.type === 'coif' ? 'coif' : 'hat';
};
const itemOf = (noun) => NOUNS.find(([, re]) => new RegExp(`^(?:${re})$`).test(noun))?.[0];

// Vlastnosti kusu z okolních slov. Slovo podstatného jména samo může nést vlastnost („holínky“ jsou vysoké).
function materialIn(words) {
  const match = /(?:^| )(plsten|lnen|vlnen|soukenn|kozen|ocelov|zelezn)/.exec(words);
  return match && ({ plsten: 'wool', lnen: 'linen', vlnen: 'wool', soukenn: 'wool', kozen: 'leather', ocelov: 'steel', zelezn: 'steel' })[match[1]];
}

function optionsIn(item, front, back) {
  const found = {};
  for (const [stem, length] of Object.entries(aliases[item] ?? {})) {
    if (new RegExp(`(?:^| )${stem}\\w*`).test(front)) found.length = length;
  }
  for (const [stem, values] of implied[item] ?? []) {
    if (new RegExp(`(?:^| )${stem}\\w*`).test(front)) Object.assign(found, values);
  }
  for (const [key, option] of Object.entries(GARMENTS[item].options)) {
    for (const [value, [, re, place]] of Object.entries(option.values)) {
      if (new RegExp(`(?:^|[^a-z])(?:${re})(?![a-z])`).test(place === 'before' ? front : back)) found[key] = value;
    }
  }
  if (found.motif && !found.trim) found.trim = 'medium'; // „plášť s úponky“ má lem
  return found;
}

/**
 * Najde v textu věty o oblečení.
 * @param {string} text
 * @returns {{ text: string, unsupported: string[], ignored: string[], outfit: (sex: import('./types.js').Sex) => import('./types.js').Piece[] }} text: zbytek textu
 */
export function clothesIn(text) {
  const items = new Map();
  const unsupported = [];
  const ignored = [];
  let explicit = false; // spodní prádlo jmenované výslovně, jinak zůstává výchozí
  const chars = text.normalize('NFC').split('');
  for (const match of normalize(chars.join('')).matchAll(pattern)) {
    const [all, prefix, without, , noun, tail] = match;
    let before = match[3];
    let after = tail.replace(/ a (?= *\S)/g, ' '); // „s rozparkem a stojatým límcem“
    if (noun === 'obleceni' && !without) continue;
    const item = /^(spodni|nah|obleceni)/.test(noun) ? null : itemOf(noun);
    const color = colors.get(new RegExp(`(?:^| )(${COLOR})(?= |$)`).exec(` ${before}`)?.[1]);
    const material = materialIn(before);
    const own = item ? GARMENTS[item].material : 'linen';
    // Ocelová košile je nesmysl, vlněná se jen ukáže z látky, kterou košile má.
    if (material && material !== own && !without) (material === 'steel' ? unsupported : ignored).push(chars.slice(match.index + prefix.length, match.index + all.length).join('').trim());
    // Kabát a boty dřív mohly mít nýty. Starší popis se přečte bez nich.
    if (['coat', 'shoes'].includes(item) && !without) {
      const plain = after.replace(STUDS, '');
      if (plain !== after) ignored.push(chars.slice(match.index + prefix.length, match.index + all.length).join('').trim());
      after = plain;
    }
    if (item === 'cape') { // pruhy na plášti už nejsou, starší popis se přečte bez nich
      const plain = before.replace(/(?:pruhovan|prouzkovan)\w* */g, '');
      if (plain !== before && !without) ignored.push(chars.slice(match.index + prefix.length, match.index + all.length).join('').trim());
      before = plain;
    }
    if (item && !GARMENTS[item].under) {
      const mended = before.replace(new RegExp(PATCHED), 'obnosena');
      if (mended !== before && !without) ignored.push(chars.slice(match.index + prefix.length, match.index + all.length).join('').trim());
      before = mended;
      const plain = after.replace(new RegExp(` *(?:a +)?${PAULDRONS}(?![a-z])`, 'g'), '');
      if (plain !== after && !without && /bez narameniku|kyr[ayi]s/.test(noun + after)) ignored.push(chars.slice(match.index + prefix.length, match.index + all.length).join('').trim());
      after = plain;
    }
    if (item) {
      // Nevyhazovat nerozpoznané vlastnosti jen proto, že platí pro jiný kus.
      if (!without && GARMENTS[item].head && [...items].some(([k,v]) => k !== item && v && GARMENTS[k]?.head)) {
        unsupported.push(all.trim());
        chars.fill(' ', match.index + prefix.length, match.index + all.length);
        continue;
      }
      const options = Object.values(GARMENTS[item].options).flatMap(o => Object.values(o.values));
      for (const [where, words] of [['before', before], ['after', after]]) {
        const allowed = options.filter(v => v[2] === where).map(v => v[1]);
        if (where === 'before') allowed.push(COLOR, MATERIAL, ...Object.keys(aliases[item] ?? {}).map(stem => stem + '\\w*'));
        if (words.trim() && (!allowed.length || !new RegExp('^(?:(?:' + allowed.join('|') + ')(?: +|$))+$').test(words.trim()))) {
          unsupported.push(all.trim());
        }
      }
    }
    const removed = without || noun.startsWith('nah');
    if (item) items.set(item, removed ? null : piece(item, color ?? GARMENTS[item].color, optionsIn(item, `${before} ${noun}`, after)));
    else items.set(null, removed ? null : { color: color ?? linen[0][0] });
    if (item && GARMENTS[item].under && !without) explicit = true;
    if (noun === 'obleceni' || noun.startsWith('nah')) items.set('all', null);
    chars.fill(' ', match.index + prefix.length, match.index + all.length);
  }
  return {
    unsupported, ignored, text: chars.join(''),
    outfit(sex) {
      const base = new Map();
      if (!items.has('all') && (!explicit || items.has(null))) {
        const set = items.get(null);
        if (!items.has(null) || set) for (const g of underwear(sex)) base.set(g.item, { ...g, ...set });
      }
      for (const [key, value] of items) if (key && key !== 'all') base.set(key, value);
      return ordered(new Map([...base].filter(([, value]) => value)));
    },
  };
}

// --- popis ---
const rgb = (hex) => hex.slice(1).match(/../g).map((v) => parseInt(v, 16));
const closest = (color) => {
  const target = rgb(color);
  const distance = (/** @type {string[]} */ [hex]) => rgb(hex).reduce((d, v, i) => d + (v - target[i]) ** 2, 0);
  return linen.reduce((a, b) => distance(a) <= distance(b) ? a : b);
};
const sentence = (text) => text[0].toUpperCase() + text.slice(1) + '.';

// „Hnědé široké kalhoty ke kolenům.“ Výchozí vlastnosti se nezmiňují.
export function garmentWords(g) {
  const spec = GARMENTS[g.item];
  const before = [], after = [];
  // Kus s vlastním jménem má i vlastní rod: přilba je ženská, železný klobouk mužský.
  const form = Object.keys(spec.names ?? {}).map((key) => spec.nameForm?.[g[key]]).find(Boolean);
  for (const [key, option] of Object.entries(spec.options)) {
    if (g[key] === option.default) continue;
    if (spec.names?.[key]?.[g[key]] || (key === 'motif' && g.trim === 'none')) continue;
    let [words, , place] = option.values[g[key]];
    if (form === 'masc') words = words.replace(/á$/, 'ý');
    (place === 'before' ? before : after).push(words);
  }
  const own = Object.entries(spec.names ?? {}).map(([key, names]) => names[g[key]]).find(Boolean);
  const name = own ?? spec.name;
  // Holý kov nemá mezi odstíny látek jméno. Bez barvy se při čtení doplní zase výchozí.
  const bare = g.color === spec.color && !linen.some(([hex]) => hex === g.color);
  return sentence([...(bare ? [] : [colorWord(g.item, closest(g.color), form)]), ...before, name, ...after].join(' '));
}

/**
 * Oblečení jako věty do popisu.
 * @param {import('./types.js').Piece[]} outfit
 * @param {import('./types.js').Sex} [sex]
 * @returns {string}
 */
export function outfitWords(outfit, sex) {
  if (!outfit.length) return 'Bez oblečení.';
  const under = outfit.filter((g) => GARMENTS[g.item].under);
  const over = outfit.filter((g) => !GARMENTS[g.item].under);
  const words = [];
  // Obyčejné prádlo má každý a pod oblečením není vidět: zmíní se, jen když na sobě postava nic jiného nemá.
  if (JSON.stringify(under) === JSON.stringify(underwear(sex))) {
    if (!over.length) words.push('Ve spodním prádle.');
  }
  else if (!under.length) words.push('Bez spodního prádla.');
  else if (under.length === 2 && sex === 'female') {
    // Ovin je ve slovním editoru součást prádla. Spodky mohou jeho výchozí odstín přepsat.
    const [bottom, band] = under;
    words.push(sentence(closest(band.color)[1] + ' spodní prádlo'));
    if (bottom.color !== band.color || bottom.length !== 'mid') words.push(garmentWords(bottom));
  } else words.push(...under.map(garmentWords));
  words.push(...over.map(garmentWords));
  return words.join(' ');
}

/**
 * Doplněk postavy pro personWith z balíčku character: oblečení v popisu a v JSON.
 * @type {import('@chargen/character').Extra}
 */
export const outfitPart = {
  key: 'outfit',
  empty: underwear,
  read(text) {
    const { text: rest, outfit, unsupported, ignored } = clothesIn(text);
    return { text: rest, value: outfit, unseen: unsupported, ignored };
  },
  words: outfitWords,
  load: loadOutfit,
};

// --- skupiny oblečení ---
// Levý panel nabízí oblečení po skupinách; každou jde zvlášť vylosovat nebo svléknout.
const UNDER = ['braies', 'bandeau'];
const ARMOR = ['gambeson', 'mail', 'armor', 'helmet'];
const EXTRA = ['cape', 'hat', 'gloves', 'belt', 'shoes'];
/**
 * Kusy oblečení po skupinách.
 * @type {Record<import('./types.js').ClothesGroup, string[]>}
 */
export const CLOTHES_GROUPS = {
  over: WEARABLE.filter((k) => ![...UNDER, ...ARMOR, ...EXTRA].includes(k)),
  armor: ARMOR.filter((k) => WEARABLE.includes(k)),
  extra: EXTRA.filter((k) => WEARABLE.includes(k)),
  under: UNDER.filter((k) => WEARABLE.includes(k)),
};
/**
 * Skupina, do které kus patří.
 * @param {string} item
 * @returns {import('./types.js').ClothesGroup | undefined}
 */
export const groupOf = (item) => /** @type {import('./types.js').ClothesGroup[]} */ (Object.keys(CLOTHES_GROUPS)).find((group) => CLOTHES_GROUPS[group].includes(item));

/**
 * Oděv, v němž skupinu nahradí nové kusy (prázdný seznam skupinu svlékne). Ostatní kusy zůstanou.
 * Pokrývka hlavy, kterou postava už má z jiné skupiny, má přednost před novou.
 * @param {import('./types.js').Piece[]} outfit
 * @param {import('./types.js').ClothesGroup} group
 * @param {import('./types.js').Piece[]} fresh
 * @returns {import('./types.js').Piece[]}
 */
export function dressGroup(outfit, group, fresh) {
  const items = new Map(outfit.filter((g) => groupOf(g.item) !== group).map((g) => [g.item, g]));
  const covered = [...items.keys()].some((k) => GARMENTS[k].head);
  for (const g of fresh) if (!(covered && GARMENTS[g.item].head)) items.set(g.item, g);
  return ordered(items);
}
