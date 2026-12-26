// Oblast slova: rozsahy parametrů { klíč: [od, do] }, ve kterých slovo na postavu sedí.
// „Orlí nos“ tak není jeden bod, ale každý nos s hrbem, jehož špička nesměřuje vzhůru.

const EPS = 1e-6;

// Leží hodnoty uvnitř oblasti? Chybějící hodnota je nula (výchozí tvar).
export const inside = (values, region) => Object.entries(region)
  .every(([key, [lo, hi]]) => { const v = values[key] ?? 0; return v >= lo - EPS && v <= hi + EPS; });

// Průnik dvou oblastí, null, když se nepřekrývají.
export function intersect(a, b) {
  const out = { ...a };
  for (const [key, [lo, hi]] of Object.entries(b)) {
    const [l, h] = out[key] ?? [-Infinity, Infinity];
    out[key] = [Math.max(l, lo), Math.min(h, hi)];
    if (out[key][0] > out[key][1] + EPS) return null;
  }
  return out;
}

// Náhodný bod oblasti. Klíče mimo oblast dostanou hodnotu z rozsahu free, aby šlo vidět,
// že slovo platí bez ohledu na ostatní parametry.
export function sampleIn(region, keys, random = Math.random, free = 0.5) {
  return Object.fromEntries(keys.map((key) => {
    const [lo, hi] = region[key] ?? [-free, free];
    const [a, b] = [Math.max(lo, -1), Math.min(hi, 1)];
    return [key, Math.round((a + random() * (b - a)) * 100) / 100];
  }));
}
