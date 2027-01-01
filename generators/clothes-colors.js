// Barvy oblečení. Látky mají střídmé odstíny z nabídky, kůže je hnědá nebo černá, kov zůstává kovový.
import { GARMENTS, linen } from '@chargen/clothes';
import { choose } from './random.js';

/** @typedef {import('./random.js').Random} Random */

/** @param {Random} random @returns {string} barva látky #rrggbb */
export const clothColor = (random) => choose(linen, random)[0];
/** @param {Random} random @returns {string} barva kůže (boty, opasek, rukavice, vesta) #rrggbb */
export const leatherColor = (random) => choose(['#3b2a20', '#3b2a20', '#78533e', '#292728'], random);
/** @param {Random} random @returns {string} barva spodního prádla #rrggbb, nejčastěji nebarvené nebo bílé plátno */
export const underwearColor = (random) => choose(['#e8e0cf', '#e8e0cf', '#faf9f3', '#faf9f3', '#292728', '#8d3932', '#47688a'], random);
/** @param {Random} random @returns {string} barva prošívanice pod zbroj #rrggbb */
export const paddingColor = (random) => choose(['#e8e0cf', '#e8e0cf', '#78533e', '#8d3932', '#47688a', '#292728'], random);

/**
 * Obarví celý oděv znovu, kusy a střihy zůstanou. Prsní ovin ladí se spodky.
 * @param {import('@chargen/clothes').Piece[]} outfit kusy oblečení
 * @param {Random} [random]
 * @returns {import('@chargen/clothes').Piece[]} nový oděv
 */
export function recolorOutfit(outfit, random = Math.random) {
  const result = outfit.map((g) => {
    const { material } = GARMENTS[g.item];
    if (material === 'steel') return { ...g };
    return { ...g, color: material === 'leather' ? leatherColor(random) : clothColor(random) };
  });
  const bottom = result.find((g) => g.item === 'braies');
  const band = result.find((g) => g.item === 'bandeau');
  if (bottom && band) band.color = bottom.color;
  return result;
}
