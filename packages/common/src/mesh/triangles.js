/**
 * Počty trojúhelníků v oblastech. Trojúhelník patří do oblasti, kde leží většina jeho vrcholů.
 * @param {ArrayLike<number>} index
 * @param {ArrayLike<number>} region oblast každého vrcholu: 0 tělo, 1 hlava
 * @returns {[number, number]}
 */
export function countRegions(index, region) {
  /** @type {[number, number]} */
  const counts = [0, 0];
  for (let i = 0; i < index.length; i += 3) counts[region[index[i]] + region[index[i + 1]] + region[index[i + 2]] > 1 ? 1 : 0]++;
  return counts;
}
