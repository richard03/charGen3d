// Počty trojúhelníků v oblastech. Trojúhelník patří do oblasti, kde leží většina jeho vrcholů.
export function countRegions(index, region) {
  const counts = [0, 0];
  for (let i = 0; i < index.length; i += 3) counts[region[index[i]] + region[index[i + 1]] + region[index[i + 2]] > 1 ? 1 : 0]++;
  return counts;
}
