// Společné pro postavu, oblečení a aplikaci. O postavě samotné nic neví.

// Zjednodušování sítí na daný počet trojúhelníků. Výpočet běží ve workeru, knihovna meshoptimizer se načítá až v něm.
export { createSimplifier } from './src/mesh/simplifyClient.js';
export { BENT, bent, latest, reduceCover, swapIndex } from './src/mesh/reduceCover.js';
export { countRegions } from './src/mesh/triangles.js';

// Text
export { normalize } from './src/words.js';

// Textura pleti a oděvů
export { patchSurface } from './src/surface.js';

// Typy pro JSDoc
/** @typedef {import('./src/mesh/simplifyClient.js').Simplify} Simplify */
/** @typedef {import('./src/mesh/reduceCover.js').CoverPiece} CoverPiece */
