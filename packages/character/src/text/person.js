import { newCharacter } from './read.js';
import { readDescription } from './describe.js';
import { generate, loadConfig, loadText, saveConfig, saveText } from './studio.js';

// Postava sama je { shape, groom, colors }. Další moduly k ní přidávají doplňky, třeba oblečení (outfit) nebo chování
// (behavior). personWith vrátí čtení a zápis postavy i se zadanými doplňky; personWith([]) je postava samotná.
//
// Doplněk: {
//   key: klíč na postavě i v JSON,
//   empty(sex): výchozí hodnota,
//   read(text): vybere z textu svoje věty → { text: zbytek textu, value(sex), unseen?: [nepodporované výrazy],
//     endings?: { male, female } podle rodu přídavných jmen },
//   words(value, sex): věty do popisu, nebo '',
//   load(value, sex, invalid): ověří hodnotu z JSON (undefined u staršího souboru), chybu ohlásí přes invalid(cesta),
// }
// V popisu a v JSON jdou doplňky v zadaném pořadí, z textu si berou věty od posledního.
export function personWith(parts = []) {
  const extras = (sex) => Object.fromEntries(parts.map((part) => [part.key, part.empty(sex)]));
  return {
    newCharacter: (sex) => newCharacter(sex, parts),
    readDescription: (text, sex) => readDescription(text, sex, parts),
    generate: (sex, random) => ({ ...generate(sex, random), ...extras(sex) }),
    saveText: (sex, person) => saveText(sex, person, parts),
    loadText: (text) => loadText(text, parts),
    saveConfig,
    loadConfig: (text) => loadConfig(text, parts),
  };
}
