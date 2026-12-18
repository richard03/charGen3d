import { normalize } from '../grades.js';

export const garments = { braies: 'Lněné spodky', bandeau: 'Lněný prsní ovin' };
export const linen = [
  ['#e8e0cf', 'režné', 'režný'], ['#faf9f3', 'bílé', 'bílý'], ['#292728', 'černé', 'černý'],
  ['#8d3932', 'červené', 'červený'], ['#47688a', 'modré', 'modrý'], ['#536646', 'zelené', 'zelený'],
  ['#78533e', 'hnědé', 'hnědý'], ['#878585', 'šedé', 'šedý'],
];
export const piece = (item, color = linen[0][0]) => ({ item, color, material: 'linen' });
export const underwear = (sex) => sex === 'female' ? [piece('braies'), piece('bandeau')] : [piece('braies')];

export function loadOutfit(value, sex) {
  if (value === undefined) return underwear(sex);
  if (!Array.isArray(value)) throw new Error('Oblečení musí být seznam.');
  const items = new Map();
  value.forEach((g, i) => {
    if (!g || typeof g.item !== 'string' || !Object.hasOwn(garments, g.item) || items.has(g.item)
      || g.material !== 'linen' || typeof g.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(g.color)
      || Object.keys(g).some((k) => !['item','color','material'].includes(k))) {
      throw new Error(`Neplatný kus oblečení v outfit[${i}].`);
    }
    items.set(g.item, piece(g.item, g.color));
  });
  return Object.keys(garments).filter((k) => items.has(k)).map((k) => items.get(k));
}

// Oddělíme oděv ještě před určováním rodu a barev očí, rtů a vlasů.
const colors = new Map(linen.flatMap(([hex, a, b]) => [[normalize(a), hex], [normalize(b), hex]]));
const pattern = new RegExp('(^|[^a-z])(?:(bez) +)?(?:v +)?(?:(' + [...colors.keys()].join('|') +
  ') +)?(?:lnen(?:e|y|em|ych|eho) +)?(spodni(?:m|ho)? pradl[oaeu]|spodk(?:y|u|ach)|bracky|prsni(?:ho|m)? pas(?:u|e)?|(?:prsni(?:ho|m)? )?ovin(?:u|em)?|obleceni|nahy|naha)(?![a-z])', 'g');

export function clothesIn(text) {
  const items = new Map();
  let explicit = false;
  const chars = text.normalize('NFC').split('');
  for (const match of normalize(chars.join('')).matchAll(pattern)) {
    const [all, prefix, without, color, noun] = match;
    if (noun === 'obleceni' && !without) continue;
    const item = /^(prsni|ovin)/.test(noun) ? 'bandeau' : /^(spodk|brack)/.test(noun) ? 'braies' : null;
    items.set(item, without || noun.startsWith('nah') ? null : colors.get(color) ?? linen[0][0]);
    if (item && !without) explicit = true;
    chars.fill(' ', match.index + prefix.length, match.index + all.length);
  }
  return {
    text: chars.join(''),
    outfit(sex) {
      const base = new Map();
      if (!explicit || items.has(null)) {
        for (const g of underwear(sex)) base.set(g.item, items.has(null) ? items.get(null) : g.color);
      }
      for (const [key,color] of items) if (key) base.set(key,color);
      return Object.keys(garments).filter(k => base.get(k)).map(k => piece(k,base.get(k)));
    },
  };
}

export function outfitWords(outfit, sex) {
  if (!outfit.length) return 'Bez oblečení.';
  if (JSON.stringify(outfit) === JSON.stringify(underwear(sex))) return 'V lněném spodním prádle.';
  return outfit.map(({ item, color }) => {
    const rgb = (hex) => hex.slice(1).match(/../g).map((v) => parseInt(v, 16));
    const target = rgb(color);
    const distance = ([hex]) => rgb(hex).reduce((d, v, i) => d + (v - target[i]) ** 2, 0);
    const closest = linen.reduce((a, b) => distance(a) <= distance(b) ? a : b);
    const word = closest[item === 'braies' ? 1 : 2];
    return word[0].toUpperCase() + word.slice(1) + ' ' + garments[item].toLowerCase() + '.';
  }).join(' ');
}
