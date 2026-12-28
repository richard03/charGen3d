// Náhodné oblečení, spodní prádlo a zbroj, nové barvy oblečení.
import { GARMENTS, WEARABLE, groupOf, linen, ordered, piece, underwear } from '@chargen/clothes';
import { choose, weighted } from './random.js';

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
// Stav a nýty u všech kusů: většina oblečení je v pořádku.
const USUAL = { wear: { new: [6, 6], worn: [2, 2], patched: [1, 1] }, studs: { no: [4, 4], yes: [1, 1] } };
const hideColor = (random) => choose(['#3b2a20', '#3b2a20', '#78533e', '#292728'], random);
const LEGS = [['trousers', [4, 2.5]], ['hose', [2, 1]], ['skirt', [0.05, 2.5]]];
const TOPS = [['shirt', [3, 3]], ['tunic', [1, 0.7]]];
export function randomOutfit(sex, random = Math.random) {
  const weigh = (entries) => weighted(entries.filter(([item]) => !GARMENTS[item]?.off), sex, random);
  const pick = (list) => choose(list, random);
  const chance = (p) => random() < p;
  const any = (item) => Object.fromEntries(Object.entries(GARMENTS[item].options).map(([key, o]) =>
    [key, weigh(Object.keys(o.values).map((value) => [value, (LEANINGS[item]?.[key] ?? USUAL[key])?.[value] ?? [1, 1]]))]));
  const cloth = () => pick(linen)[0];
  const hide = () => hideColor(random);
  const outfit = underwear(sex);
  const add = (item, options = {}, color = cloth()) => outfit.push(piece(item, color, { ...any(item), ...options }));

  add(weigh(LEGS));
  const top = weigh(TOPS);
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
    outfit.push(piece('armor',undefined,{shoulders:pick(['normal','large']),extent:loose?'arms':pick(['full','arms'])}));
    if (chance(0.7)) outfit.push(piece('helmet'));
  } else if (roll < 0.38 && !loose) add('cape');
  if (!outfit.some(g=>g.item==='helmet') && chance(0.16)) add('hat',{},hide());
  if (chance(0.15)) add('belt',{},hide());
  return ordered(new Map(outfit.map((g) => [g.item, g])));
}

export function randomUnderwear(sex, random = Math.random) {
  const pick = (list) => choose(list, random);
  const color = pick(['#e8e0cf', '#e8e0cf', '#faf9f3', '#faf9f3', '#292728', '#8d3932', '#47688a']);
  const material = random() < 0.8 ? 'linen' : 'wool';
  const length = pick(Object.keys(GARMENTS.braies.options.length.values));
  const bottom = piece('braies', color, { material, length });
  return sex === 'female' ? [bottom, piece('bandeau', color, { material })] : [bottom];
}

// Zbroj: prošívanice samotná, pod kroužkovou košilí nebo pod plátovou zbrojí; často přilba.
export function randomArmor(random = Math.random) {
  const pick = (list) => choose(list, random);
  const color = pick(['#e8e0cf', '#e8e0cf', '#78533e', '#8d3932', '#47688a', '#292728']);
  const roll = random();
  // Pod pláty je prošívanice krátká, jinak by dlouhé šosy zakryly nohy. Kroužková košile ji nepřesáhne.
  const armor = [piece('gambeson', color, { length: roll < 0.45 ? 'waist' : pick(['hip', 'thigh', 'knee']) })];
  if (roll < 0.45) armor.push(piece('armor', undefined, {
    extent: pick(['full', 'full', 'arms', 'body']),
    shoulders: pick(Object.keys(GARMENTS.armor.options.shoulders.values)),
    ...(random() < 0.2 ? { material: 'leather', color: hideColor(random) } : {}),
  }));
  else if (roll < 0.8) armor.push(piece('mail', undefined, { length: armor[0].length === 'knee' ? pick(['hip', 'thigh']) : 'hip' }));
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
  const cloth = () => choose(linen, random)[0];
  const result = outfit.map((g) => g.material === 'steel' ? { ...g }
    : { ...g, color: g.material === 'leather' ? hideColor(random) : g.item === 'shirt' && random() < 0.5 ? '#faf9f3' : cloth() });
  const bottom = result.find((g) => g.item === 'braies');
  const band = result.find((g) => g.item === 'bandeau');
  if (bottom && band) band.color = bottom.color;
  return result;
}
