// Co popis neurčí. Stejný popis dává pokaždé trochu jinou postavu: parametry, o kterých text mlčí, se mírně odchýlí
// od výchozích hodnot, barva vlasů a očí je některá přirozená, pleť se mírně liší, žena je nalíčená a věk leží mezi
// 24 a 42 lety. Odchylky tvaru jsou tak malé, aby je popis nemusel jmenovat. Rozhoduje seed: dokud se nezmění,
// úprava textu změní jen to, co text nově řekne. Jednoznačný popis postavy je až JSON (saveConfig).
import { ageOf, applyOps, emptyGroom, groomFor, newCharacter, readOps } from '@chargen/character';
import { eyesWord, hairColorWord, mildSkinWord } from './colors.js';
import { randomDrawing } from './drawing.js';
import { COMMON_CUTS } from './hair.js';
import { lipsWord, shadowLevel, shadowWord } from './makeup.js';
import { choose, seeded } from './random.js';
import { VARIED, varyShape } from './shape.js';

export const newSeed = () => Math.floor(Math.random() * 2 ** 31);

const STYLE = ['length', 'tie', 'crown', 'dreads', 'sides', 'fringe'];
const restyles = (op) => op.groom && [emptyGroom(), applyOps(newCharacter(), readOps('dlouhé vlasy').ops).groom]
  .some((groom) => STYLE.some((key) => op.groom(groom).hair[key] !== groom.hair[key]));
const recolors = (op) => op.groom && ['#010203', '#fefdfc'].some((color) => op.groom({ ...emptyGroom(), color }).color !== color);

export function individualize(character, sex, ops, seed) {
  const random = (key) => seeded(seed, key);
  const touched = new Set(ops.flatMap((op) => [...Object.keys(op.set ?? {}), ...Object.keys(op.like ?? {}), ...Object.keys(op.is ?? {}), ...(op.unset ?? [])]));
  const shape = { ...character.shape };
  varyShape(shape, VARIED, touched, seed);
  if (!touched.has('age') && !('age' in shape)) shape.age = ageOf(24 + Math.floor(random('age')() * 19));
  // Barvy: co text nepojmenuje, vybere se z přirozených odstínů.
  const painted = new Set(ops.map((op) => op.paint?.part).filter(Boolean));
  const extra = [];
  if (!painted.has('eyes')) extra.push(eyesWord(random('eyes')));
  if (!painted.has('skin')) extra.push(mildSkinWord(random('skin')));
  let { colors } = character;
  if (sex === 'female') {
    if (!painted.has('lips')) extra.push(lipsWord(colors.skin, random('lips')));
    if (!painted.has('shadow') && !painted.has('shadowStrength')) {
      extra.push(shadowWord(colors.skin, random('shadow')));
      colors = { ...colors, shadowStrength: shadowLevel(random('shadowStrength')) };
    }
  }
  // Střih: když ho text neurčí, nejdřív náhodný běžný a na něj, co text o vlasech říká (barva, vlny…).
  let { groom } = character;
  if (!ops.some(restyles)) {
    const cut = applyOps({ ...character, groom: emptyGroom() }, readOps(choose(COMMON_CUTS[sex], random('cut')), sex).ops.filter((op) => op.groom));
    groom = applyOps(cut, ops.filter((op) => op.groom)).groom;
  }
  // Barva vlasů jen jako barva: slovo „vlasy“ by holé hlavě vrátilo vlasy.
  if (!ops.some(recolors)) groom = { ...groom, color: applyOps(newCharacter(), readOps(hairColorWord(random('hair'))).ops).groom.color };
  const colored = applyOps({ ...character, shape, groom, colors }, extra.flatMap((text) => readOps(text, sex).ops).filter((op) => op.paint));
  // Kresbu obličeje text nejmenuje. Postava bez tohoto doplňku ji nedostane.
  const drawing = 'drawing' in character ? { drawing: randomDrawing(sex, shape.age, random('drawing')) } : {};
  return { ...colored, groom: groomFor(sex, colored.groom), ...drawing };
}
