// Náhodná celá postava: složí generátory těla, obličeje, vlasů a barev.
import { readDescription, sexIn } from '@chargen/character';
import { BODY_FEATURES, buildWord, takeBody, yearsWord } from './body.js';
import { FRECKLES, SCARS, colorWords, eyesWord, hairColorWord, naturalLipsWord, skinWord } from './colors.js';
import { FACE_FEATURES, takeFace } from './face.js';
import { beardWord, browTraitWord, browWord, cutWord, hairWords, isBald, textureWord } from './hair.js';
import { choose, shuffled } from './random.js';
import { blendCharacter } from './recipe.js';
import { collector, degreed, lean, meaning } from './words.js';

// Postava { shape, groom, colors } s mnoha výraznými rysy. Většinou složená z kreslených předloh, jinak poskládaná ze slov. Oblečení a chování mají vlastní generátory.
export function randomCharacter(sex, random = Math.random) {
  if (random() < 0.7) return blendCharacter(sex, random);
  const found = collector();
  const build = takeBody(sex, random, found);
  const face = takeFace(sex, random, found, (meaning(build).set.fat ?? 0) >= 0.25);
  const hair = hairWords(sex, random);
  const words = [sex === 'male' ? 'Muž' : 'Žena', ...found.words, ...face, yearsWord(random), ...hair, ...colorWords(sex, random, isBald(hair[0])), random() < 0.2 ? choose(SCARS, random) : ''];
  return readDescription(words.filter(Boolean).join('. '), sex).character;
}

// Krátký popis: pohlaví a 1–4 další základní charakteristiky (stavba, věk, kůže, vlasy) a 0–5 zvláštních rysů
// (oči, rty, nos, vousy, pihy…). Co popis nezmíní, doplní individualize.
const AGES = { male: ['mladík', 'mladý muž', 'starší muž', 'stařec', '20 let', '40 let', '60 let'], female: ['dívka', 'mladá žena', 'starší žena', 'stařena', '20 let', '40 let', '60 let'] };
export function randomDescription(sex, random = Math.random) {
  const male = sex === 'male';
  const cut = cutWord(sex, random);
  const bald = isBald(cut);
  // Základní charakteristiky: pohlaví vždy, k němu 1–4 z ostatních.
  const basics = {
    build: () => buildWord(sex, random),
    age: () => choose(AGES[sex], random),
    skin: () => skinWord(random),
    hairColor: () => hairColorWord(random, bald),
    cut: () => cut,
  };
  const chosen = shuffled(Object.keys(basics), random).slice(0, 1 + Math.floor(random() * 4));
  // Zvláštní rysy: 0–5, každý jiný parametr.
  const taken = new Set();
  const specifics = [];
  const take = (text) => {
    const { keys } = meaning(text);
    if (keys.some((k) => taken.has(k))) return;
    keys.forEach((k) => taken.add(k));
    specifics.push(text);
  };
  const extras = [
    () => eyesWord(random),
    () => naturalLipsWord(random),
    () => choose(FRECKLES, random),
    () => choose(SCARS, random),
    () => browTraitWord(sex, random),
    () => browWord(sex, random),
    ...(male ? [() => beardWord(sex, random)] : []),
    ...(!bald ? [() => textureWord(random)] : []),
    ...[BODY_FEATURES, ...FACE_FEATURES].map((group) => () => {
      const pool = group.filter((text) => random() < lean(text, sex));
      return pool.length ? degreed(choose(pool, random), random) : null;
    }),
  ];
  const count = Math.floor(random() * 6);
  for (const make of shuffled(extras, random)) {
    if (specifics.length >= count) break;
    const text = make();
    if (text) take(text);
  }
  const words = [...chosen.map((key) => basics[key]()), ...specifics];
  const sentence = (text) => text[0].toUpperCase() + text.slice(1);
  // „Stařec“ už pohlaví říká sám, „Muž. Stařec.“ by bylo dvakrát.
  const who = words.findIndex((word) => AGES[sex].includes(word) && sexIn(word));
  const first = who >= 0 ? words.splice(who, 1)[0] : male ? 'Muž' : 'Žena';
  return [first, ...words].map(sentence).join('. ') + '.';
}
