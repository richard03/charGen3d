// Typy, na které odkazuje JSDoc. Za běhu se nic z toho nepoužívá, kontroluje je `npm run typecheck`.

/** @typedef {import('@chargen/character').Sex} Sex */

/**
 * Kus oblečení: item je klíč z GARMENTS, color barva #rrggbb a ostatní klíče jsou jeho vlastnosti (options),
 * třeba { item: 'shirt', color: '#faf9f3', sleeves: 'short' }.
 * @typedef {{ item: string, color: string, [option: string]: string }} Piece
 */

/**
 * Vlastnost kusu, třeba délka. Hodnota: [tvar v popisu, výraz pro čtení, kde v popisu stojí, popisek v panelu].
 * @typedef {{ label: string, default: string, values: Record<string, string[]> }} GarmentOption
 */

/**
 * Druh oblečení.
 * @typedef {object} Garment
 * @property {string} label popisek v panelu
 * @property {string} name jméno v popisu
 * @property {string} form tvar přídavných jmen: plural, fem, masc
 * @property {Record<string, string>} [nameForm] rod vlastního jména podle hodnoty vlastnosti, když se liší od rodu kusu
 * @property {string} material linen, wool, leather, steel
 * @property {string} color výchozí barva #rrggbb
 * @property {string[]} nouns výrazy, podle kterých se kus v textu pozná
 * @property {Record<string, GarmentOption>} options
 * @property {Record<string, Record<string, string>>} [names] vlastní jméno podle vlastnosti: vlastnost → hodnota → jméno
 * @property {boolean} [under] spodní prádlo
 * @property {boolean} [head] nosí se na hlavě
 * @property {boolean} [rigid] pevný kus bez látky
 * @property {boolean} [off] vypnutý kus, nejde obléct
 */

/**
 * Skupina oblečení v levém panelu.
 * @typedef {'over' | 'armor' | 'extra' | 'under'} ClothesGroup
 */

export {};
