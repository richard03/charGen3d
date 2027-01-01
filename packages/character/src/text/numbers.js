// Číselné hodnoty postavy: posuvníky, interní nastavení a čtení starších popisů s čísly.
import { FACE } from '../face/face.js';
import { normalize } from '@chargen/common';
import { BEARD, HAIR, NO_BEARD, NO_HAIR, beardLengthOf, hairLength, hasBeard, hasHair, resizeBeard } from '../hair/styles.js';
import { PARAMS, COLOR_PARAMS, HAIR_PARAMS, SCAR_PARAMS } from '../body/shape.js';

const limit = (v, min = -1) => Math.min(1, Math.max(min, v));

// Posuvníky vlasů a vousů v panelu: [popisek, čtení, zápis]. Z nich i z parametrů tvaru se skládají číselné výrazy.
const withHair = (g) => (hasHair(g.hair) ? g.hair : { ...NO_HAIR, ...HAIR.short });
const withBeard = (g) => (hasBeard(g.beard) ? g.beard : { ...NO_BEARD, ...BEARD.short });
/** @returns {[(g: any) => number, (g: any, v: number) => any]} */
const inside = (part, key) => [(g) => g[part][key] ?? 0, (g, v) => ({ ...g, [part]: { ...g[part], [key]: v } })];
// Které vlastnosti jdou na účesu vidět: holá hlava nemá žádné, ježek nemá objem, copánky u hlavy drží jen délku.
const buzzed = ({ comb, tie, curl, length }) => comb === 'up' && tie === 'none' && curl < 0.5 && hairLength(length) < 0.03;
const styled = ({ hair }) => hasHair(hair) && hair.tie !== 'cornrows';
const shell = ({ hair }) => styled({ hair }) && hair.crown !== 'mohawk' && !(hair.comb === 'up' && hair.curl > 0.5 && hair.tie === 'none') && !buzzed(hair); // ne číro, afro ani ježek
const hanging = (g) => shell(g) && ['none', 'half'].includes(g.hair.tie) && hairLength(g.hair.length) > 0.105;
const browed = ({ brow }) => brow.thick > 0.01;
/**
 * Posuvníky vlasů, vousů a obočí: [popisek, jméno v popisu, čtení, zápis, má na této postavě vliv?].
 * @type {Record<string, [string, string, (groom: import('../types.js').Groom) => number, (groom: import('../types.js').Groom, value: number) => import('../types.js').Groom, (groom: import('../types.js').Groom) => boolean][]>}
 */
export const GROOM_ROWS = {
  hair: [
    ['Délka', 'délka vlasů', (g) => g.hair.length, (g, v) => ({ ...g, hair: v < 0.03 ? { ...NO_HAIR } : { ...withHair(g), length: v } }), () => true],
    ['Objem', 'objem vlasů', ...inside('hair', 'volume'), (g) => styled(g) && !buzzed(g.hair)],
    ['Vlny a kudrny', 'kudrnatost vlasů', ...inside('hair', 'curl'), (g) => styled(g) && !g.hair.dreads],
    ['Rozcuchání', 'rozcuchanost vlasů', ...inside('hair', 'messy'), styled],
    ['Za ušima', 'zastrčení vlasů za uši', ...inside('hair', 'behind'), hanging],
    ['Volné pramínky', 'množství volných pramínků', ...inside('hair', 'wisps'), (g) => shell(g) && !g.hair.dreads && hairLength(g.hair.length) > 0.044],
  ],
  beard: [
    ['Délka', 'délka vousů', (g) => beardLengthOf(g.beard), (g, v) => ({ ...g, beard: v < 0.03 ? { ...NO_BEARD } : resizeBeard(withBeard(g), v) }), () => true],
    ['Hustota', 'hustota vousů', ...inside('beard', 'density'), (g) => hasBeard(g.beard)],
  ],
  brow: [
    ['Tloušťka', 'tloušťka obočí', ...inside('brow', 'thick'), () => true], ['Hustota', 'hustota obočí', ...inside('brow', 'density'), browed],
    ['Délka', 'délka obočí', ...inside('brow', 'length'), browed], ['Klenutí', 'klenutí obočí', ...inside('brow', 'arch'), browed],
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
