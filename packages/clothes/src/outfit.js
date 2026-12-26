import { normalize } from '@chargen/character';

// Katalog oblečení. Každý druh je podstatné jméno („kalhoty“) s vlastnostmi, které se vybírají zvlášť.
// Pořadí je pořadí vrstev zevnitř ven a pořadí v popisu.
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
const closure = (fem) => ({ label: 'Zapínání', default: 'closed', values: {
  closed: [fem ? 'zapnutá' : 'zapnutý', 'zapnut\\w*', 'before'],
  open: [fem ? 'rozepnutá' : 'rozepnutý', 'rozepnut\\w*|rozevren\\w*', 'before'],
} });
export const GARMENTS = {
  braies: { label: 'Spodky', name: 'lněné spodky', form: 'plural', material: 'linen', color: '#e8e0cf', under: true,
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
        crop: ['nad pupek', 'nad pupek|crop ?top\\w*|odhalujici bricho', 'after', 'crop top'], waist: ['krátká', 'kratk\\w*', 'before'], hip: ['přes boky', 'pres bok\\w*', 'after'] } },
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
      collar:{label:'Límec',default:'plain',values:{
        plain:['bez límce','bez limce','after'],
        fur:['s kožešinovým límcem','s kozesinov\\w* limcem','after'],
      }},
      length:{ label:'Délka',default:'hip',values:{
        hip:['krátký','kratk\\w*','before'], knee:LENGTH_LEG.knee,
        calf:['dlouhý','dlouh\\w*','before'],
      }},
    } },
  armor: { label: 'Plátová zbroj', name: 'plátová zbroj', form: 'fem', rigid: true, material: 'steel', color: '#babec2',
    nouns: ['(?:platov\\w* )?zbroj(?:i|e)?', 'kyr[ay]s(?:u|em)?'], options: {
      shoulders: {label:'Nárameníky', default:'normal', values:{
        none:['bez nárameníků','bez narameniku','after'],
        normal:['s nárameníky','s narameniky','after'],
        large:['s mohutnými nárameníky','s mohutn\\w* narameniky','after'],
      } },
      extent: {label:'Rozsah', default:'full', values:{
        full:['na celé tělo','na cele telo','after'],
        arms:['bez plátů na nohou','bez platu na nohou','after','trup a paže'],
        body:['jen na trup','jen na trup','after','jen trup'],
      } },
    } },
  hat: { label:'Klobouk', name:'klobouk', form:'masc', rigid:true, head:true, material:'wool', color:'#3b2a20',
    nouns:['klobouk(?:u|em)?'], options:{
      brim:{label:'Krempa',default:'normal',values:{
        normal:['s úzkou krempou','s uzkou krempou','after'],
        wide:['se širokou krempou','se? sirokou krempou','after'],
      }},
    } },
  helmet: {label:'Přilba',name:'přilba',form:'fem',rigid:true,head:true,material:'steel',color:'#878585',
    nouns:['(?:otevren\\w* )?(?:prilb|helm)[auye]','(?:krouzkov\\w* )?kukl(?:a|u|y|e|ou)'],
    // Kukla má v popisu vlastní jméno, proto k ní nepatří žádné slovo navíc.
    options:{type:{label:'Typ',default:'open',values:{
      open:['','(?!)','after','otevřená přilba'],coif:['','(?!)','after','kroužková kukla'],
    }}},
    names:{type:{coif:'kroužková kukla'}}},
  belt: { label:'Opasek',name:'opasek',form:'masc',rigid:true,material:'leather',color:'#3b2a20',
    nouns:['opas(?:ek|ku|kem)'],options:{pouch:{label:'Měšec',default:'no',values:{
      no:['bez měšce','bez mesce','after'],yes:['s měšcem','s mescem','after'],
    }}}},
  cape: { label:'Plášť',name:'plášť',form:'masc',material:'wool',color:'#8d3932',
    nouns:['plast(?:e|em|i)?'], options:{length:{label:'Délka',default:'calf',values:{
      knee:LENGTH_LEG.knee,calf:LENGTH_LEG.calf,ankle:LENGTH_LEG.ankle,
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
// Kusy, které se dají obléct.
export const WEARABLE = Object.keys(GARMENTS).filter((item) => !GARMENTS[item].off);
export const garments = Object.fromEntries(Object.entries(GARMENTS).map(([item, g]) => [item, g.label]));

// Odstíny látek a kůže: [barva, množné číslo, rod mužský]. Ženský tvar se odvodí.
export const linen = [
  ['#e8e0cf', 'režné', 'režný'], ['#faf9f3', 'bílé', 'bílý'], ['#292728', 'černé', 'černý'],
  ['#8d3932', 'červené', 'červený'], ['#47688a', 'modré', 'modrý'], ['#536646', 'zelené', 'zelený'],
  ['#78533e', 'hnědé', 'hnědý'], ['#3b2a20', 'tmavě hnědé', 'tmavě hnědý'], ['#878585', 'šedé', 'šedý'],
];
// Barevné slovo ve tvaru, který kus potřebuje („bílá košile“, „bílé kalhoty“).
export function colorWord(item, [, plural, masc]) {
  const form = GARMENTS[item].form;
  return form === 'plural' ? plural : form === 'fem' ? masc.replace(/ý$/, 'á') : masc;
}

const defaults = (item) => Object.fromEntries(Object.entries(GARMENTS[item]?.options ?? {}).map(([key, o]) => [key, o.default]));
export const piece = (item, color = GARMENTS[item]?.color ?? linen[0][0], options = {}) =>
  ({ item, color, material: GARMENTS[item]?.material ?? 'linen', ...defaults(item), ...options });
// Spodky; u ženy k nim patří i prsní ovin ve stejné látce.
export const underwear = (sex) => sex === 'female' ? [piece('braies'), piece('bandeau')] : [piece('braies')];
export const fabrics = { linen: 'len', wool: 'vlna', leather: 'kůže', steel: 'ocel' };
export const materialsFor = item => item === 'mail' ? ['steel'] : GARMENTS[item].material === 'steel' ? ['steel','leather'] : ['linen','wool','leather'];
const fabricWords = { linen: 'lněný', wool: 'vlněný', leather: 'kožený', steel: 'ocelový' };
const ordered = (items) => Object.keys(GARMENTS).filter((k) => items.has(k)).map((k) => items.get(k));

export function loadOutfit(value, sex) {
  if (value === undefined) return underwear(sex);
  if (!Array.isArray(value)) throw new Error('Oblečení musí být seznam.');
  const items = new Map();
  // Dřívější samostatné kusy jsou teď vlastnosti.
  const OLD = { mitts: { item: 'gloves', fingers: 'none' }, boots: { item: 'shoes', height: 'knee' } };
  value.forEach((g, i) => {
    if (g && Object.hasOwn(OLD, g.item)) g = { ...g, ...OLD[g.item] };
    if (g && Object.hasOwn(GARMENTS, g.item) && GARMENTS[g.item].off) return; // vypnutý kus se ze starého souboru vynechá
    const spec = g && typeof g.item === 'string' && Object.hasOwn(GARMENTS, g.item) ? GARMENTS[g.item] : null;
    const bad = !spec || items.has(g.item) || typeof g.material !== 'string' || !materialsFor(g.item).includes(g.material) || typeof g.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(g.color)
      || Object.entries(g).some(([k, v]) => !['item', 'color', 'material'].includes(k) && (typeof v !== 'string' || !Object.hasOwn(spec.options[k]?.values ?? {}, v)));
    if (spec?.head && [...items.keys()].some(k => GARMENTS[k].head)) throw Error('Klobouk a přilbu nelze nasadit současně.');
    if (bad) throw new Error(`Neplatný kus oblečení v outfit[${i}].`);
    const { item, color, material, ...options } = g;
    items.set(item, piece(item, color, { ...options, material }));
  });
  return ordered(items);
}

// --- čtení z textu ---
// Kus v textu: [bez] [v] [barva] [vlastnosti a materiál] podstatné jméno [vlastnosti za ním].
const colors = new Map();
for (const [hex, , masc] of linen) {
  const stem = normalize(masc).slice(0, -1);
  for (const ending of ['y','a','e','ou','em','ym','ych','ymi','eho']) colors.set(stem + ending, hex);
}
const COLOR = [...colors.keys()].sort((a, b) => b.length - a.length).join('|');
const MATERIAL = 'plsten\\w*|ocelov\\w*|zelezn\\w*|lnen\\w*|vlnen\\w*|kozen\\w*|soukenn\\w*';
const optionWords = (where) => Object.values(GARMENTS).filter((g) => !g.off).flatMap((g) => Object.values(g.options).flatMap((o) =>
  Object.values(o.values).filter(([, , place]) => place === where).map(([, re]) => re)));
const BEFORE = [...new Set([COLOR, MATERIAL, 'polodlouh\\w*', ...optionWords('before')])].join('|');
const AFTER = [...new Set(optionWords('after'))].join('|');
const aliases = {
  cape: { kratk: 'knee', dlouh: 'ankle' },
  skirt: { kratk: 'above', polodlouh: 'calf', dlouh: 'ankle' },
  trousers: { kratk: 'above', dlouh: 'ankle' },
  tunic: { kratk: 'hip', dlouh: 'ankle' },
  shirt: { dlouh: 'hip' },
  gambeson: { dlouh: 'knee' },
  mail: { dlouh: 'knee' },
};
// Podstatné jméno samo nese vlastnost: „tričko“ je košile s krátkými rukávy. Výslovná vlastnost má přednost.
const implied = { shirt: [['trick', { sleeves: 'short' }]], armor: [['kyr[ay]s', { extent: 'body' }]],
  helmet: [['(?:krouzkov\\w* )?kukl', { type: 'coif' }]] };
const NOUNS = Object.entries(GARMENTS).filter(([, g]) => !g.off).flatMap(([item, g]) => g.nouns.map((re) => [item, re]));
const pattern = new RegExp(`(^|[^a-z])(?:(bez) +)?(?:ve? +)?((?:(?:${BEFORE}) +)*)(${[...NOUNS.map(([, re]) => re), 'spodni(?:m|ho)? pradl[oaeu]', 'obleceni', 'nahy', 'naha'].join('|')})((?: +(?:${AFTER}))*)(?![a-z])`, 'g');
// Co má postava na hlavě: '' nic, 'hat' klobouk nebo přilbu, 'coif' kuklu, která schová všechny vlasy.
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
  const material = materialIn(front);
  if (material) found.material = material;
  for (const [key, option] of Object.entries(GARMENTS[item].options)) {
    for (const [value, [, re, place]] of Object.entries(option.values)) {
      if (new RegExp(`(?:^|[^a-z])(?:${re})(?![a-z])`).test(place === 'before' ? front : back)) found[key] = value;
    }
  }
  return found;
}

export function clothesIn(text) {
  const items = new Map();
  const unsupported = [];
  let explicit = false; // spodní prádlo jmenované výslovně, jinak zůstává výchozí
  const chars = text.normalize('NFC').split('');
  for (const match of normalize(chars.join('')).matchAll(pattern)) {
    const [all, prefix, without, before, noun, after] = match;
    if (noun === 'obleceni' && !without) continue;
    const item = /^(spodni|nah|obleceni)/.test(noun) ? null : itemOf(noun);
    const color = colors.get(new RegExp(`(?:^| )(${COLOR})(?= |$)`).exec(` ${before}`)?.[1]);
    if (!item && materialIn(before) === 'steel') unsupported.push(all.trim());
    if (item) {
      // Nevyhazovat nerozpoznané vlastnosti jen proto, že platí pro jiný kus.
      const fabric = materialIn(before);
      if (fabric && !materialsFor(item).includes(fabric)) unsupported.push(all.trim());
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
    else items.set(null, removed ? null : { color: color ?? linen[0][0], material: materialIn(before) ?? 'linen' });
    if (item && GARMENTS[item].under && !without) explicit = true;
    if (noun === 'obleceni' || noun.startsWith('nah')) items.set('all', null);
    chars.fill(' ', match.index + prefix.length, match.index + all.length);
  }
  return {
    unsupported, text: chars.join(''),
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
  const distance = ([hex]) => rgb(hex).reduce((d, v, i) => d + (v - target[i]) ** 2, 0);
  return linen.reduce((a, b) => distance(a) <= distance(b) ? a : b);
};
const sentence = (text) => text[0].toUpperCase() + text.slice(1) + '.';

// „Hnědé široké kalhoty ke kolenům.“ Výchozí vlastnosti se nezmiňují.
export function garmentWords(g) {
  const spec = GARMENTS[g.item];
  const before = [], after = [];
  for (const [key, option] of Object.entries(spec.options)) {
    if (g[key] === option.default) continue;
    if (spec.names?.[key]?.[g[key]]) continue;
    const [words, , place] = option.values[g[key]];
    (place === 'before' ? before : after).push(words);
  }
  if (g.material !== spec.material || g.item === 'braies') {
    const word = fabricWords[g.material];
    before.push(colorWord(g.item, [null, word.replace(/ý$/, 'é'), word]));
  }
  const own = Object.entries(spec.names ?? {}).map(([key, names]) => names[g[key]]).find(Boolean);
  const name = own ?? spec.name.replace(/^lněn\S+ /, '');
  // Holý kov nemá mezi odstíny látek jméno. Bez barvy se při čtení doplní zase výchozí.
  const bare = g.color === spec.color && !linen.some(([hex]) => hex === g.color);
  return sentence([...(bare ? [] : [colorWord(g.item, closest(g.color))]), ...before, name, ...after].join(' '));
}

export function outfitWords(outfit, sex) {
  if (!outfit.length) return 'Bez oblečení.';
  const under = outfit.filter((g) => GARMENTS[g.item].under);
  const over = outfit.filter((g) => !GARMENTS[g.item].under);
  const words = [];
  if (JSON.stringify(under) === JSON.stringify(underwear(sex))) words.push('V lněném spodním prádle.');
  else if (!under.length) words.push('Bez spodního prádla.');
  else if (under.length === 2 && sex === 'female') {
    // Ovin je ve slovním editoru součást prádla. Spodky mohou jeho výchozí odstín přepsat.
    const [bottom, band] = under;
    const material = fabricWords[band.material].replace(/ý$/, 'é');
    words.push(sentence(closest(band.color)[1] + ' ' + material + ' spodní prádlo'));
    if (bottom.color !== band.color || bottom.length !== 'mid' || bottom.material !== band.material) words.push(garmentWords(bottom));
  } else words.push(...under.map(garmentWords));
  words.push(...over.map(garmentWords));
  return words.join(' ');
}

// Doplněk postavy pro personWith z @chargen/character: oblečení v popisu a v JSON.
export const outfitPart = {
  key: 'outfit',
  empty: underwear,
  read(text) {
    const { text: rest, outfit, unsupported } = clothesIn(text);
    return { text: rest, value: outfit, unseen: unsupported };
  },
  words: outfitWords,
  load: loadOutfit,
};

// --- náhodné oblečení ---
// Ucelený oděv: spodní prádlo, kalhoty, punčochy nebo sukně, košile nebo tunika, většinou boty.
// Látky mají střídmé odstíny, kůže hnědé nebo černé.
// Váhy podle pohlaví [muž, žena]: co u jednoho pohlaví bývá vzácné (crop top u muže), padne jen výjimečně.
// Chybějící hodnota má váhu 1.
const LEANINGS = {
  shirt: { length: { crop: [0.03, 1], waist: [1, 1], hip: [2, 1] }, sleeves: { none: [0.6, 1] } },
  trousers: { fit: { tight: [0.4, 1.3], wide: [1.2, 0.8] }, length: { above: [0.3, 0.8] } },
  skirt: { length: { mini: [0.2, 0.6] } },
  tunic: { length: { hip: [1, 0.6], thigh: [1.5, 0.8], calf: [0.4, 1], ankle: [0.2, 1] } },
  gloves: { cuff: { long: [0.4, 1] } },
};
const hideColor = (random) => ['#3b2a20', '#3b2a20', '#78533e', '#292728'][Math.floor(random() * 4)];
const LEGS = [['trousers', [4, 2.5]], ['hose', [2, 1]], ['skirt', [0.05, 2.5]]];
const TOPS = [['shirt', [3, 3]], ['tunic', [1, 0.7]]];
export function randomOutfit(sex, random = Math.random) {
  const at = sex === 'female' ? 1 : 0;
  const weighted = (entries) => {
    const open = entries.filter(([item]) => !GARMENTS[item]?.off);
    let left = random() * open.reduce((sum, [, w]) => sum + w[at], 0);
    return (open.find(([, w]) => (left -= w[at]) < 0) ?? open.at(-1))[0];
  };
  const choose = (list) => list[Math.floor(random() * list.length)];
  const chance = (p) => random() < p;
  const any = (item) => Object.fromEntries(Object.entries(GARMENTS[item].options).map(([key, o]) =>
    [key, weighted(Object.keys(o.values).map((value) => [value, LEANINGS[item]?.[key]?.[value] ?? [1, 1]]))]));
  const cloth = () => choose(linen)[0];
  const hide = () => hideColor(random);
  const outfit = underwear(sex);
  const add = (item, options = {}, color = cloth()) => outfit.push(piece(item, color, { ...any(item), ...options }));

  add(weighted(LEGS));
  const top = weighted(TOPS);
  add(top, {}, top === 'shirt' && chance(0.5) ? '#faf9f3' : cloth());
  if (chance(0.85)) add('shoes', { material: 'leather' }, hide());
  if (chance(0.2)) add('gloves', { material: 'leather' }, hide());
  // Materiál látek: výchozí, jen občas jiný (lněné kalhoty, vlněná košile).
  for (const g of outfit) if (g.material !== 'leather' && !GARMENTS[g.item].under && chance(0.2)) g.material = g.material === 'linen' ? 'wool' : 'linen';
  // Záměrně nejvýš jedna volná vrstva. Přilba a klobouk se vylučují.
  const skirt = outfit.some(g=>g.item==='skirt');
  const tunic = outfit.find(g=>g.item==='tunic');
  if (skirt && tunic) tunic.length = 'hip';
  const loose = skirt || (tunic && tunic.length !== 'hip');
  const roll = random();
  if (roll < 0.13) add('vest', {}, hide());
  else if (roll < 0.24) add('coat', loose ? {length:'hip'} : {});
  else if (roll < 0.32) {
    add('gambeson', { length: 'waist' });
    outfit.push(piece('armor',undefined,{shoulders:choose(['normal','large']),extent:loose?'arms':choose(['full','arms'])}));
    if (chance(0.7)) outfit.push(piece('helmet'));
  } else if (roll < 0.38 && !loose) add('cape');
  if (!outfit.some(g=>g.item==='helmet') && chance(0.16)) add('hat',{},hide());
  if (chance(0.15)) add('belt',{},hide());
  return ordered(new Map(outfit.map((g) => [g.item, g])));
}

// --- skupiny oblečení ---
// Levý panel nabízí oblečení po skupinách; každou jde zvlášť vylosovat nebo svléknout.
const UNDER = ['braies', 'bandeau'];
const ARMOR = ['gambeson', 'mail', 'armor', 'helmet'];
export const CLOTHES_GROUPS = {
  under: UNDER.filter((k) => WEARABLE.includes(k)),
  over: WEARABLE.filter((k) => !UNDER.includes(k) && !ARMOR.includes(k)),
  armor: ARMOR.filter((k) => WEARABLE.includes(k)),
};
export const groupOf = (item) => Object.keys(CLOTHES_GROUPS).find((group) => CLOTHES_GROUPS[group].includes(item));

// Oděv, v němž skupinu nahradí nové kusy (prázdný seznam skupinu svlékne). Ostatní kusy zůstanou.
// Pokrývka hlavy, kterou postava už má z jiné skupiny, má přednost před novou.
export function dressGroup(outfit, group, fresh) {
  const items = new Map(outfit.filter((g) => groupOf(g.item) !== group).map((g) => [g.item, g]));
  const covered = [...items.keys()].some((k) => GARMENTS[k].head);
  for (const g of fresh) if (!(covered && GARMENTS[g.item].head)) items.set(g.item, g);
  return ordered(items);
}

export function randomUnderwear(sex, random = Math.random) {
  const choose = (list) => list[Math.floor(random() * list.length)];
  const color = choose(['#e8e0cf', '#e8e0cf', '#faf9f3', '#faf9f3', '#292728', '#8d3932', '#47688a']);
  const material = random() < 0.8 ? 'linen' : 'wool';
  const length = choose(Object.keys(GARMENTS.braies.options.length.values));
  const bottom = piece('braies', color, { material, length });
  return sex === 'female' ? [bottom, piece('bandeau', color, { material })] : [bottom];
}

// Zbroj: prošívanice samotná, pod kroužkovou košilí nebo pod plátovou zbrojí; často přilba.
export function randomArmor(random = Math.random) {
  const choose = (list) => list[Math.floor(random() * list.length)];
  const color = choose(['#e8e0cf', '#e8e0cf', '#78533e', '#8d3932', '#47688a', '#292728']);
  const roll = random();
  // Pod pláty je prošívanice krátká, jinak by dlouhé šosy zakryly nohy. Kroužková košile ji nepřesáhne.
  const armor = [piece('gambeson', color, { length: roll < 0.45 ? 'waist' : choose(['hip', 'thigh', 'knee']) })];
  if (roll < 0.45) armor.push(piece('armor', undefined, {
    extent: choose(['full', 'full', 'arms', 'body']),
    shoulders: choose(Object.keys(GARMENTS.armor.options.shoulders.values)),
    ...(random() < 0.2 ? { material: 'leather', color: hideColor(random) } : {}),
  }));
  else if (roll < 0.8) armor.push(piece('mail', undefined, { length: armor[0].length === 'knee' ? choose(['hip', 'thigh']) : 'hip' }));
  if (random() < 0.65) armor.push(piece('helmet', undefined, { type: random() < 0.35 ? 'coif' : 'open' }));
  return armor.filter((g) => WEARABLE.includes(g.item));
}

// Kusy oblečení jedné skupiny z náhodného oděvu. Přes zbroj, kterou postava má (outfit), nejde vesta ani kabát.
export function randomGroup(sex, group, random = Math.random, outfit = []) {
  if (group === 'under') return randomUnderwear(sex, random);
  if (group === 'armor') return randomArmor(random);
  const armored = outfit.some((g) => groupOf(g.item) === 'armor' && g.item !== 'helmet');
  return randomOutfit(sex, random).filter((g) => groupOf(g.item) === 'over' && !(armored && ['vest', 'coat'].includes(g.item)));
}

// Nové barvy celého oděvu. Kov zůstane kovový, kůže hnědá nebo černá, prsní ovin ladí se spodky.
export function recolorOutfit(outfit, random = Math.random) {
  const cloth = () => linen[Math.floor(random() * linen.length)][0];
  const result = outfit.map((g) => g.material === 'steel' ? { ...g }
    : { ...g, color: g.material === 'leather' ? hideColor(random) : g.item === 'shirt' && random() < 0.5 ? '#faf9f3' : cloth() });
  const bottom = result.find((g) => g.item === 'braies');
  const band = result.find((g) => g.item === 'bandeau');
  if (bottom && band) band.color = bottom.color;
  return result;
}
