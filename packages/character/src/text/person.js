import { newCharacter } from './read.js';
import { readDescription } from './describe.js';
import { loadConfig, loadText, saveConfig, saveText } from './studio.js';

/**
 * Čtení a zápis postavy i se zadanými doplňky. personWith([]) je postava samotná: { shape, groom, colors }.
 * V popisu a v JSON jdou doplňky v zadaném pořadí, z textu si berou věty od posledního.
 * @param {import('../types.js').Extra[]} [parts] třeba outfitPart z balíčku clothes nebo behaviorPart
 */
export function personWith(parts = []) {
  return {
    newCharacter: (sex) => newCharacter(sex, parts),
    readDescription: (text, sex) => readDescription(text, sex, parts),
    saveText: (sex, person) => saveText(sex, person, parts),
    loadText: (text) => loadText(text, parts),
    saveConfig,
    loadConfig: (text) => loadConfig(text, parts),
  };
}
