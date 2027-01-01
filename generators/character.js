// Celá postava: volá generátory jednotlivých částí (přehled v index.js).
//
// Náhodná postava vzniká stejně jako postava z napsaného textu: z krátkého popisu, ke kterému generátory doplní
// všechno ostatní. Popis v editoru je proto stejně krátký a dá se upravovat, ať postava vznikla kdekoli.
import { groomFor, readDescription, sexIn } from '@chargen/character';
import { randomBehavior } from './behavior.js';
import { FRECKLES, SCARS, completeBodyColors, eyesWord, naturalLipsWord, skinWord } from './body-colors.js';
import { BODY_FEATURES, buildWord, completeBody } from './body.js';
import { randomOutfit } from './clothes.js';
import { randomDrawing } from './drawing.js';
import { FACE_FEATURES, completeFace } from './face.js';
import { completeHairColor, hairColorWord } from './hair-colors.js';
import { beardWord, browTraitWord, browWord, completeHair, cutWord, isBald, textureWord } from './hair.js';
import { choose, newSeed, seeded, shuffled } from './random.js';
import { degreed, lean, meaning } from './words.js';

/** @typedef {import('./random.js').Random} Random */
/** @typedef {import('./random.js').Sex} Sex */

/**
 * O čem popis mluví, a co se proto nesmí dolosovat.
 * @typedef {object} Described
 * @property {Set<string>} keys parametry tvaru, které popis nastavil nebo výslovně zrušil
 * @property {Set<string>} painted obarvené části (eyes, skin, lips, shadow…)
 * @property {import('@chargen/character').Op[]} groomOps úpravy účesu, vousů a obočí
 */

/**
 * Náhodná postava se vším všudy.
 * @param {Sex} sex
 * @param {Random} [random]
 * @returns {{ text: string, seed: number, character: import('@chargen/character').Character }} text: krátký popis, ze kterého postava vznikla;
 *   seed: rozhoduje o tom, co popis neříká; character: { shape, groom, colors, drawing, outfit, behavior }
 */
export function randomCharacter(sex, random = Math.random) {
  const text = randomDescription(sex, random);
  const seed = newSeed(random);
  const { character, ops } = readDescription(text, sex);
  return {
    text,
    seed,
    character: {
      ...completeCharacter({ ...character, drawing: {} }, sex, ops, seed),
      outfit: randomOutfit(sex, random),
      behavior: randomBehavior(random),
    },
  };
}

/**
 * Doplní postavě z popisu všechno, o čem popis mlčí. Rozhoduje seed: dokud se nezmění, úprava textu změní jen to,
 * co text nově řekne. Jednoznačný popis postavy je až JSON (saveConfig). Oblečení a chování nechá, jak jsou.
 * @param {import('@chargen/character').Character} character postava z readDescription
 * @param {Sex} sex
 * @param {import('@chargen/character').Op[]} ops úpravy z readDescription
 * @param {number} seed viz newSeed
 * @returns {import('@chargen/character').Character} celá postava; kresbu obličeje dostane, jen když ji používá (má klíč drawing)
 */
export function completeCharacter(character, sex, ops, seed) {
  /** @type {Described} */
  const described = {
    keys: new Set(ops.flatMap((op) => [...Object.keys(op.set ?? {}), ...Object.keys(op.like ?? {}), ...Object.keys(op.is ?? {}), ...(op.unset ?? [])])),
    painted: new Set(ops.map((op) => op.paint?.part).filter(Boolean)),
    groomOps: ops.filter((op) => op.groom),
  };
  const shape = completeFace(sex, completeBody(character.shape, described, seed), described, seed);
  const groom = completeHairColor(completeHair(sex, character, described, seed), described, seed);
  return {
    ...character,
    shape,
    groom: groomFor(sex, groom),
    colors: completeBodyColors(sex, character, described, seed),
    ...('drawing' in character && { drawing: randomDrawing(sex, shape.age, seeded(seed, 'drawing')) }),
  };
}

const AGES = { male: ['mladík', 'mladý muž', 'starší muž', 'stařec', '20 let', '40 let', '60 let'], female: ['dívka', 'mladá žena', 'starší žena', 'stařena', '20 let', '40 let', '60 let'] };

/**
 * Krátký náhodný popis: pohlaví, 1–4 další základní charakteristiky (stavba, věk, kůže, vlasy) a 0–5 zvláštních
 * rysů (oči, rty, nos, vousy, pihy…).
 * @param {Sex} sex
 * @param {Random} [random]
 * @returns {string} třeba „Žena. Štíhlá postava. Zelené oči.“
 */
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
