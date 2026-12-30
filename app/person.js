import { behaviorPart, personWith } from '@chargen/character';
import { outfitPart } from '@chargen/clothes';
import { individualize, newSeed, randomBehavior, randomCharacter, randomDescription, randomOutfit } from '@chargen/generators';

// Postava, se kterou pracuje aplikace: { shape, groom, colors, outfit, behavior }.
export const person = personWith([outfitPart, behaviorPart]);
export const { newCharacter, readDescription, saveText, loadText, saveConfig, loadConfig } = person;
// Náhodná postava ve výchozím oblečení a s výchozím chováním.
export const generate = (sex, random) => ({ ...newCharacter(sex), ...randomCharacter(sex, random) });

// Postavy na scéně po spuštění: náhodný vzhled, oblečení i chování.
const OPENING = { Adam: 'male', Barbora: 'female', Cyril: 'male', David: 'male', Eva: 'female' };
export const openingPeople = () => Object.entries(OPENING).map(([name, sex]) => {
  const { character, ops } = readDescription(randomDescription(sex), sex);
  return { name, look: { sex, character: { ...individualize(character, sex, ops, newSeed()), outfit: randomOutfit(sex), behavior: randomBehavior() } } };
});
