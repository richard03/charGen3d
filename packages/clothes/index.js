// Oblečení na model z @chargen/character: šatník, střihy, barvy a látky, slovní popis a JSON.
export { Wardrobe, addWardrobe } from './src/linen.js';
export { hairCover } from './src/gear.js';
export { tuckShader } from './src/tuck.js';
export {
  CLOTHES_GROUPS, GARMENTS, WEARABLE, clothesIn, colorWord, dressGroup, groupOf, headCover, linen, loadOutfit,
  ordered, outfitPart, outfitWords, piece, underwear,
} from './src/outfit.js';

// Typy pro JSDoc
/** @typedef {import('./src/types.js').Piece} Piece */
/** @typedef {import('./src/types.js').Garment} Garment */
/** @typedef {import('./src/types.js').GarmentOption} GarmentOption */
/** @typedef {import('./src/types.js').ClothesGroup} ClothesGroup */
