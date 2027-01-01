import { normalize } from '@chargen/common';

/**
 * Výchozí barvy těla, stejné pro muže i ženu. Text čte text/read.js, bez závislosti na scéně.
 * @type {import('./types.js').Colors}
 */
export const DEFAULT_COLORS = { skin: '#b98a70', eyes: '#5d3a1d', lips: null, shadow: null, shadowStrength: 65 }; // stejné pro obě postavy
/** Výchozí barva vlasů, vousů a obočí. */
export const DEFAULT_HAIR = '#4a3020';

// Řádek: [kmeny slova, barva, odstíny pro „světle“ a „tmavě“]. Bez odstínů se barva jen zesvětlí nebo ztmaví.
// Nová barva = nový řádek, výš patří slova, která by jinak zachytil obecnější kmen.
const LIGHT = 'svetl(?:a|e|ou|y|ych|ym|yma|ymi|ejsi\\w*)|nejsvetlejsi\\w*|svetlounk\\w*';
const DARK = 'tmav(?:a|e|ou|y|ych|ym|yma|ymi|si\\w*|ejsi\\w*)|nejtmavsi\\w*|temn\\w*|tmavouck\\w*';
const GRAY = 'sediv\\w*|sed(?:y|a|e|ou|ej|ym|ych|yma|ymi)|sedav\\w*|popelav\\w*|popelov\\w*|ocelov\\w*|kourov\\w*|myson\\w*';
const RED = 'cerven\\w*|rud(?:a|e|ou|y|ej|ych|ym|yma|ymi)|krvav\\w*|karminov\\w*|sarlatov\\w*|rubinov\\w*|ohniv\\w*';
/** Přirozený odstín očních stínů. */
export const NATURAL_SHADOW = '#694237';
/**
 * Obarví jednu část.
 * Nulová intenzita líčení vypne. Samotný posuvník zapne přirozený odstín.
 * @param {import('./types.js').Colors} colors
 * @param {string} part skin, eyes, lips, shadow nebo shadowStrength
 * @param {?(string | number)} value barva #rrggbb nebo síla stínů v procentech, null = výchozí
 * @returns {import('./types.js').Colors} nové barvy, původní nezmění
 */
export function paintedColors(colors, part, value) {
  if ((part === 'shadow' && !value) || (part === 'shadowStrength' && !value)) {
    return { ...colors, shadow: null, shadowStrength: DEFAULT_COLORS.shadowStrength };
  }
  if (part === 'shadowStrength') return { ...colors, shadow: colors.shadow ?? NATURAL_SHADOW, shadowStrength: Number(value) };
  return { ...colors, [part]: value ?? DEFAULT_COLORS[part] };
}

const TABLES = {
  shadow: [
    ['prirozen\\w*|hned\\w*|cokoladov\\w*', NATURAL_SHADOW], ['bronzov\\w*|meden\\w*', '#9d5736'],
    ['ruzov\\w*|staroruzov\\w*', '#a05061'], ['svestkov\\w*|vinov\\w*', '#59283f'],
    ['kourov\\w*|sed\\w*', '#38313c'], ['cern\\w*', '#181318'], ['fialov\\w*', '#643d81'],
    ['modr\\w*', '#304878'], ['zelen\\w*', '#345340'], ['zlat\\w*', '#bd8439'],
    [LIGHT, '#bb8869'], [DARK, '#332022'],
  ],
  skin: [
    ['telov\\w*|prirozen\\w*', DEFAULT_COLORS.skin],
    ['porcelanov\\w*|alabastrov\\w*|mlecn\\w*|mramorov\\w*|slonovin\\w*|snehov\\w*|perletov\\w*|prusvitn\\w*|pruhledn\\w*', '#dcbcaa'],
    [`bled\\w*|pobledl\\w*|${LIGHT}|kridov\\w*|neopalen\\w*|bez barvy`, '#cfa48c'],
    ['ruzov\\w*|narudl\\w*|ruzolic\\w*|zarudl\\w*|ruz(?:o|em)\\w*|zardel\\w*|zacervenal\\w*|brunatn\\w*', '#cc9080'],
    ['opalen\\w*|bronzov\\w*|osmahl\\w*|snedl\\w*|dozlatova|zbronzovel\\w*|medov\\w*|orisk\\w*|slunc\\w*', '#a06a45'],
    ['olivov\\w*|zazloutl\\w*|nazloutl\\w*|sezloutl\\w*|zlut\\w*', '#a17e56'],
    ['sned\\w*|karamelov\\w*|skoricov\\w*|pocern\\w*|mulatsk\\w*|indiansk\\w*|arabsk\\w*|cikansk\\w*|kakaov\\w*', '#85573a'],
    ['cokolad\\w*|hned\\w*|kav(?:y|ov\\w*)|mahagonov\\w*', '#5e3a27', { svetle: '#7a4f36', tmave: '#402519' }],
    [DARK, '#6b4430'], // běžně tmavší hnědá; velmi tmavá je až tmavě hnědá
    ['cern\\w*|ebenov\\w*|uhlov\\w*', '#2b1a14'],
    [`${GRAY}|mrtvoln\\w*|kamenn\\w*`, '#85888a'],
    ['bil\\w*|snehobil\\w*|albinsk\\w*|albinotick\\w*', '#e3dad4'],
    ['zelen\\w*', '#5f7f45'], ['modr\\w*|namodral\\w*', '#5679a0'], ['fialov\\w*', '#75598f'], [`${RED}`, '#9c3a2c'], ['zlat\\w*', '#b8914a'],
  ],
  hair: [
    ['blond\\w*|plav\\w*|zlat\\w*|zlatist\\w*|psenic\\w*|slam\\w*|med(?:u|ov\\w*)|obil\\w*|piskov\\w*|zlut\\w*|blondat\\w*', '#bf9c68', { svetle: '#d9bd85', tmave: '#8c6b41' }],
    ['hned\\w*|brunet\\w*|cokoladov\\w*|kavov\\w*|orechov\\w*|oriskov\\w*|hnedav\\w*|karamelov\\w*', '#4a3020', { svetle: '#78543a', tmave: '#2c1c13' }],
    ['kastanov\\w*|kastan\\w*|mahagonov\\w*', '#5c2f1e'],
    ['zrzav\\w*|zrzk\\w*|rzi|rez|medi|lisky|mrkv(?:e|i)|rezav\\w*|rezat\\w*|rysav\\w*|ryz(?:i|iho|im|ich|imi)|medenn?\\w*|lisc\\w*|mrkvov\\w*|tizianov\\w*|rusov\\w*', '#b04a14', { svetle: '#cc7434', tmave: '#84401a' }],
    ['havran\\w*|cern\\w*|uhl\\w*|ebenov\\w*|ebenu|inkoust\\w*|smol\\w*|onyxov\\w*', '#120f0e'],
    ['prosediv\\w*|melirovan\\w*|prosedl\\w*|prokvetl\\w*|prokvetaj\\w*|sedivejic\\w*|sedinkov\\w*|pepr\\w* a sul', '#6d6761'],
    ['stribr\\w*|platinov\\w*|mesicn\\w*', '#c9c8c6'],
    [GRAY, '#8d8a86', { svetle: '#b3b1ad', tmave: '#5a5855' }],
    ['bil\\w*|snehobil\\w*|snezn\\w*|snehov\\w*|bel\\w*|mlecn\\w*', '#e9e6e0'],
    ['tyrkysov\\w*', '#5f9ed8'],
    ['modr\\w*', '#2456a8', { svetle: '#5f9ed8', tmave: '#152f63' }],
    ['zelen\\w*|smaragdov\\w*', '#2f7d3a', { svetle: '#74b95a', tmave: '#1b4a25' }],
    ['ruzov\\w*', '#d4608f'], ['fialov\\w*|purpurov\\w*|levandulov\\w*', '#6b3a94'], [RED, '#a01f22'], ['oranzov\\w*|pomerancov\\w*', '#cf6420'],
    [LIGHT, '#cdb083'], [DARK, '#2a1c14'],
  ],
  eyes: [
    ['modrozelen\\w*|zelenomodr\\w*|tyrkysov\\w*|akvamarinov\\w*|morsk\\w*', '#3fa3a0'],
    ['sedomodr\\w*|modrosed\\w*', '#7f8c95'], ['hnedozelen\\w*|zelenohned\\w*', '#86642f'],
    ['modr\\w*|pomnenkov\\w*|blankytn\\w*|safirov\\w*|chrpov\\w*|nebesk\\w*|azurov\\w*|nebe\\w*|more|pomnenk\\w*', '#56809f'],
    ['hned\\w*|cokoladov\\w*|kavov\\w*|kastan\\w*|srnc\\w*|lanich|lani|laneni|hnedav\\w*|prirozen\\w*', DEFAULT_COLORS.eyes], ['zelen\\w*|smaragd\\w*|travov\\w*|olivov\\w*|mechov\\w*|trav\\w*', '#5c7548'],
    [`${GRAY}|stribrn\\w*|stribrit\\w*`, '#7f8c95'],
    ['oriskov\\w*|orisk\\w*|orechov\\w*', '#86642f'], ['jantar\\w*|medov\\w*|med(?:u|em)?|zlat\\w*|zlut\\w*|konakov\\w*|vlci|oranzov\\w*', '#b87a22'],
    ['cern\\w*|uhlov\\w*|uhel|uhlik\\w*|ebenov\\w*|trnkov\\w*|trnk\\w*|havran\\w*', '#1e130d'],
    ['fialov\\w*|ametystov\\w*', '#7a56b0'], [RED, '#a8231d'], ['bil\\w*|slep\\w*|mlecn\\w*|zakalen\\w*|ledov\\w*', '#d5dade'],
    [LIGHT, '#93abb8'], [DARK, '#2f1d11'],
  ],
  lips: [
    ['ruzov\\w*|ruze', '#c0626c'], ['malinov\\w*|malin\\w*|jahodov\\w*|jahod\\w*', '#a82c4c'], ['koralov\\w*|lososov\\w*|oranzov\\w*', '#cc5a45'], ['broskvov\\w*|merunkov\\w*|telov\\w*', '#cc8468'],
    ['vinov\\w*|bordo\\w*|tresnov\\w*|tresn\\w*|visnov\\w*|rud(?:e|y|a|ou|ych|ym|ymi)|rubinov\\w*', '#6b1a26'], [`${RED}|nalicen\\w*|namalovan\\w*|nabarven\\w*|rtenk\\w*`, '#a81c22'],
    ['hned\\w*|cokoladov\\w*', '#75402f'], ['bled\\w*|bezkrevn\\w*|pobledl\\w*', '#b88d80'], ['fialov\\w*|svestkov\\w*|ostruzinov\\w*', '#66325f'], ['modr\\w*|promrzl\\w*|namodral\\w*', '#4a6288'], ['cern\\w*', '#1c1214'], ['bil\\w*', '#d8cdc8'],
    [LIGHT, '#d09c90'], [DARK, '#6a332c'],
  ],
};
export const COLOR_WORDS = Object.values(TABLES).flat().map(([stems]) => stems);
const COLORS = Object.fromEntries(Object.entries(TABLES).map(([part, rows]) => [part, rows.map(([stems, hex, shades]) => ({ re: new RegExp(`^(?:${stems})$`), hex, shades }))]));

// Barva pro celé slovo nebo spojení („tmavě modré“), null, když ji daná část nezná.
const found = new Map();
export function colorOf(part, text) {
  const key = `${part} ${text}`;
  if (found.has(key)) return found.get(key);
  const [, tint, word] = /^(?:(svetle|tmave) )?(.+)$/.exec(text) ?? [];
  const row = COLORS[part].find(({ re }) => re.test(word));
  const value = !row ? null : tint ? row.shades?.[tint] ?? shade(row.hex, tint === 'svetle' ? 0.22 : -0.45) : row.hex;
  if (found.size < 5000) found.set(key, value);
  return value;
}

// Slova, která část prozradí sama: „blond“, „opálený muž“.
/** @type {[string, RegExp][]} */
const IMPLIED = [
  ['hair', /^(blond|plav|zrz|rezav|rezat|rysav|ryzi|brunet|kastan|platin|prosediv|prosed|melir|psenic|havran|rusov|sedivejic|sediv(?!on))/],
  ['skin', /^(opalen|sned|bled|pobledl|sezloutl|nazloutl|porcelan|alabastr|bronz|osmahl|ebenov|olivov|pocern|mulat|zarudl|ruzolic|albin|zsin|cokolad|neopal|brunatn|zardel)/],
  ['eyes', /^(orisk|pomnenk)/], ['lips', /^(malinov|koralov|vinov|nalicen|namalovan)/],
];
export const impliedPart = (word) => IMPLIED.find(([part, re]) => re.test(word.replace(/^(svetle|tmave) /, '')) && colorOf(part, word))?.[0];
// Podstatná jména, ke kterým se barva váže.
export const COLOR_NOUNS = { shadow: 'stin(?:y|u|um|ech|ama|em)?', skin: 'kuz(?:e|i|ich|emi)|plet(?:i|e)?|pokozk\\w*|teint\\w*|komplex\\w*' };

export function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const parts = [n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(amount > 0 ? c + (255 - c) * amount : c * (1 + amount)));
  return `#${parts.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Rty bez vlastní barvy vycházejí z barvy kůže. Jsou prokrvené, proto tmavší a červenější.
 * @param {string} skin barva kůže #rrggbb
 * @returns {string} #rrggbb
 */
export function naturalLips(skin) {
  const at = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const red = [0.86, 0.45, 0.46];
  return `#${at(skin).map((c, i) => Math.round(c * red[i]).toString(16).padStart(2, '0')).join('')}`;
}

// Okolí očí bez líčení: tenčí a prokrvenější kůže víček je o něco tmavší než tvář.
export const naturalLids = (skin) => shade(skin, -0.55);

/** Nabídka v panelu. Význam slovu dá podstatné jméno. more = další barvy, které umí použít popis postavy. */
export const COLOR_MENU = [
  { part: 'skin', title: 'Kůže', noun: 'kůže', words: ['tělová', 'porcelánová', 'bledá', 'růžová', 'opálená', 'olivová', 'snědá', 'hnědá', 'tmavá', 'černá', 'šedá', 'zelená', 'modrá', 'červená'], more: ['bílá', 'fialová', 'zlatá'] },
  { part: 'hair', title: 'Vlasy, vousy a obočí', noun: 'vlasy', words: ['blond', 'světlé', 'hnědé', 'tmavě hnědé', 'tmavé', 'kaštanové', 'rezavé', 'černé', 'prošedivělé', 'šedivé', 'stříbrné', 'bílé', 'červené', 'oranžové', 'růžové', 'fialové', 'modré', 'zelené'], more: [] },
  { part: 'eyes', title: 'Oči', noun: 'oči', words: ['modré', 'světle modré', 'světlé', 'hnědé', 'tmavě hnědé', 'tmavé', 'zelené', 'šedé', 'oříškové', 'jantarové', 'černé', 'tyrkysové', 'fialové', 'červené'], more: ['bílé'] },
  { part: 'shadow', title: 'Oční stíny', noun: 'oční stíny', words: ['žádné', 'hnědé', 'bronzové', 'růžové', 'švestkové', 'kouřové', 'černé', 'fialové', 'modré', 'zelené', 'zlaté'], more: ['světlé', 'tmavé'] },
  { part: 'lips', title: 'Rty', noun: 'rty', words: ['přirozené', 'světlé', 'tmavé', 'růžové', 'malinové', 'červené', 'vínové', 'korálové', 'broskvové', 'hnědé', 'bledé', 'fialové', 'černé'], more: ['modré', 'bílé'] },
];

// Opačný směr: slova, kterými se barva dá přesně nazvat.
const NAMES = new Map(COLOR_MENU.map(({ part, words, more }) => {
  const names = new Map();
  const all = [...words, ...more];
  const shades = all.flatMap((word) => (/[éá]$/.test(word) && !/^(svět|tmav)/.test(word) ? ['světle', 'tmavě'].map((tint) => `${tint} ${word}`) : []));
  for (const word of [...all, ...shades]) {
    const hex = colorOf(part, normalize(word));
    if (hex && !names.has(hex)) names.set(hex, word);
  }
  return [part, names];
}));
export const colorName = (part, hex) => NAMES.get(part).get(hex);

// Volná barva z výběru dostane nejbližší název z palety dané části těla.
export function nearestColorName(part, hex) {
  const channels = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const [r, g, b] = channels(hex);
  const palette = NAMES.get(part);
  const channelSpread = Math.max(r, g, b) - Math.min(r, g, b);
  // U velmi sytých barev má přednost odstín před jasem přirozené palety.
  if (channelSpread > 125) {
    const hue = (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI + 360) % 360;
    const stem = hue < 16 || hue >= 345 ? 'červen' : hue < 45 ? 'oranžov' : hue < 80 ? 'zlat'
      : hue < 165 ? 'zelen' : hue < 194 ? 'tyrkysov' : hue < 258 ? 'modr' : hue < 295 ? 'fialov' : 'růžov';
    if (part === 'hair' && stem === 'oranžov' && r < 192) return 'rezavé'; // jasně oranžové jsou až barvené vlasy
    const word = stem + (part === 'skin' ? 'á' : 'é');
    if (colorOf(part, normalize(word))) return word;
  }
  let distance = Infinity;
  let name;
  for (const [candidate, word] of palette) {
    if (/^(tmavě|světle) (bíl|čern|světl|tmav|bled|tělov|přirozen)/.test(word)) continue;
    const [x, y, z] = channels(candidate);
    const error = 2 * (r - x) ** 2 + 4 * (g - y) ** 2 + 3 * (b - z) ** 2;
    if (error < distance) {
      distance = error;
      name = word;
    }
  }
  return name;
}
