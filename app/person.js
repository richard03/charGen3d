import { behaviorPart, personWith } from '@chargen/character';
import { outfitPart } from '@chargen/clothes';
import { randomCharacter } from '@chargen/generators';

// Postava, se kterou pracuje aplikace: { shape, groom, colors, outfit, behavior }.
export const person = personWith([outfitPart, behaviorPart]);
export const { newCharacter, readDescription, saveText, loadText, saveConfig, loadConfig } = person;
// Náhodná postava ve výchozím oblečení a s výchozím chováním.
export const generate = (sex, random) => ({ ...newCharacter(sex), ...randomCharacter(sex, random) });
