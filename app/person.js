import { behaviorPart, drawingPart, personWith } from '@chargen/character';
import { outfitPart } from '@chargen/clothes';
import { randomCharacter } from '@chargen/generators';

// Postava, se kterou pracuje aplikace: { shape, groom, colors, drawing, outfit, behavior }.
export const person = personWith([drawingPart, outfitPart, behaviorPart]);
export const { newCharacter, readDescription, saveText, loadText, saveConfig, loadConfig } = person;

// Náhodné postavy na scéně po spuštění. Vzhled si nese i popis a seed, ze kterých vznikl, aby je editor ukázal;
// jakmile vzhled nahradí JSON scény, přestanou platit a zmizí s ním.
const OPENING = { Adam: 'male', Barbora: 'female', Cyril: 'male', David: 'male', Eva: 'female' };
export const openingPeople = () => /** @type {[string, import('@chargen/character').Sex][]} */ (Object.entries(OPENING)).map(([name, sex]) => ({ name, look: { sex, ...randomCharacter(sex) } }));
