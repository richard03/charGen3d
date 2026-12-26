import { personWith } from '@chargen/character';
import { behaviorPart } from '@chargen/behavior';
import { outfitPart } from '@chargen/clothes';

// Postava, se kterou pracuje aplikace: { shape, groom, colors, outfit, behavior }.
export const person = personWith([outfitPart, behaviorPart]);
export const { newCharacter, readDescription, generate, saveText, loadText, saveConfig, loadConfig } = person;
