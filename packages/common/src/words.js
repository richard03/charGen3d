/**
 * Malá písmena bez háčků a čárek. Slovníky postavy i oblečení čtou text v téhle podobě.
 * @param {string} s
 * @returns {string}
 * @example normalize('Žluťoučký') // 'zlutoucky'
 */
export const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
