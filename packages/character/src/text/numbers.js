// Číselné hodnoty postavy: posuvníky, interní nastavení a čtení starších popisů s čísly.
import { FACE } from '../face/face.js';
import { normalize } from '@chargen/common';
import { BEARD, HAIR, NO_BEARD, NO_HAIR, beardLengthOf, hasBeard, hasHair, resizeBeard } from '../hair/styles.js';
import { PARAMS, COLOR_PARAMS, HAIR_PARAMS, SCAR_PARAMS } from '../body/shape.js';

const limit = (v, min = -1) => Math.min(1, Math.max(min, v));

// Posuvníky vlasů a vousů v panelu: [popisek, čtení, zápis]. Z nich i z parametrů tvaru se skládají číselné výrazy.
const withHair = (g) => (hasHair(g.hair) ? g.hair : { ...NO_HAIR, ...HAIR.short });
const withBeard = (g) => (hasBeard(g.beard) ? g.beard : { ...NO_BEARD, ...BEARD.short });
/** @returns {[(g: any) => number, (g: any, v: number) => any]} */
const inside = (part, key) => [(g) => g[part][key] ?? 0, (g, v) => ({ ...g, [part]: { ...g[part], [key]: v } })];
/**
 * Posuvníky vlasů, vousů a obočí: [popisek, jméno v popisu, čtení, zápis].
 * @type {Record<string, [string, string, (groom: import('../types.js').Groom) => number, (groom: import('../types.js').Groom, value: number) => import('../types.js').Groom][]>}
 */
export const GROOM_ROWS = {
  hair: [
    ['Délka', 'délka vlasů', (g) => g.hair.length, (g, v) => ({ ...g, hair: v < 0.03 ? { ...NO_HAIR } : { ...withHair(g), length: v } })],
    ['Objem', 'objem vlasů', ...inside('hair', 'volume')],
    ['Vlny a kudrny', 'kudrnatost vlasů', ...inside('hair', 'curl')],
    ['Rozcuchání', 'rozcuchanost vlasů', ...inside('hair', 'messy')],
    ['Za ušima', 'zastrčení vlasů za uši', ...inside('hair', 'behind')],
    ['Volné pramínky', 'množství volných pramínků', ...inside('hair', 'wisps')],
  ],
  beard: [
    ['Délka', 'délka vousů', (g) => beardLengthOf(g.beard), (g, v) => ({ ...g, beard: v < 0.03 ? { ...NO_BEARD } : resizeBeard(withBeard(g), v) })],
    ['Hustota', 'hustota vousů', ...inside('beard', 'density')],
  ],
  brow: [
    ['Tloušťka', 'tloušťka obočí', ...inside('brow', 'thick')], ['Hustota', 'hustota obočí', ...inside('brow', 'density')],
    ['Délka', 'délka obočí', ...inside('brow', 'length')], ['Klenutí', 'klenutí obočí', ...inside('brow', 'arch')],
  ],
};
// Hodnoty, které v panelu posuvník nemají a vznikají jen skládáním slov.
const HIDDEN_ROWS = {
  hair: [['sides', 'délka po stranách'], ['nape', 'délka na zátylku'], ['fringe', 'délka ofiny']],
  beard: [['mustache', 'délka kníru'], ['chin', 'délka bradky'], ['jaw', 'délka vousů na tvářích'], ['burns', 'délka kotlet'], ['soul', 'délka vousů pod rtem'], ['curl', 'kudrnatost vousů']],
  brow: [['angle', 'zalomení obočí'], ['join', 'srostlost obočí']],
};
// Názvy parametrů tvaru, které by samy o sobě nebyly jednoznačné.
const LABELS = {
  belly: 'velikost břicha', chest: 'velikost hrudníku', shoulders: 'šířka ramen', hips: 'šířka boků', muscle: 'svalnatost',
  eyeShape: 'tvar očí', eyeOpen: 'otevření očí', eyeTilt: 'sklon očí', eyeSpacing: 'rozestup očí', eyeDepth: 'hloubka očí', noseTip: 'sklon špičky nosu', noseBulb: 'bambulatost nosu',
  mouthCorners: 'zvednutí koutků', cheeks: 'plnost tváří', cheekbones: 'výraznost lícních kostí', brow: 'výraznost nadočnicových oblouků', earOut: 'odstávání uší', earPoint: 'špičatost uší',
};
/**
 * @param {import('../types.js').ParamRow} row
 * @param {number} [order]
 */
const shapeNumber = ([key, label, , min, max = 1], order) => ({ key, label: LABELS[key] ?? label.toLowerCase(), order, signed: true, get: (c) => c.shape[key] ?? 0, op: (v) => ({ rank: 3, set: { [key]: Math.min(max, limit(v, min)) } }) });
const groomNumber = (label, get, set) => ({ label, get: (c) => get(c.groom), op: (v) => ({ rank: 3, groom: (g) => set(g, limit(v, 0)) }) });
const groomNumbers = (part) => [
  ...GROOM_ROWS[part].map(([, label, get, set]) => groomNumber(label, get, set)),
  ...HIDDEN_ROWS[part].map(([key, label]) => groomNumber(label, ...inside(part, key))),
];
// Podle částí popisu: { label, order, signed, get(postava), op(hodnota) }
export const NUMBERS = {
  body: PARAMS.map((p) => shapeNumber(p)), face: [
    ...FACE.flatMap(({ params }, order) => params.map((p) => shapeNumber(p, order))),
    ...[...COLOR_PARAMS, ...SCAR_PARAMS, ...HAIR_PARAMS].map((p) => shapeNumber(p, 0)),
  ],
  hair: groomNumbers('hair'), beard: groomNumbers('beard'), brow: groomNumbers('brow'),
};
const LABELED = new Map(Object.values(NUMBERS).flat().map((n) => [normalize(n.label), n]));
const NUMBER = new RegExp(`(?<![a-z])(${[...LABELED.keys()].sort((a, b) => b.length - a.length).join('|')}) ?[:=]? ?([+-]?\\d+)(?![\\d.,]*\\d| ?(?:cm|m|metr|kg))(?: ?%)?`, 'g');
// Nahradí v textu číselné výrazy: put(operace).
export const takeNumbers = (text, put) => text.replace(NUMBER, (_, label, value) => put(LABELED.get(label).op(Number(value) / 100)));
