// Výběry ze seznamů. random je funkce jako Math.random, takže výsledek jde zopakovat.
export const choose = (list, random) => list[Math.floor(random() * list.length)];

// Tabulky vah mají pro každou možnost dvojici [muž, žena].
export const column = (sex) => (sex === 'female' ? 1 : 0);
export function weighted(table, sex, random) {
  const at = column(sex);
  const entries = (Array.isArray(table) ? table : Object.entries(table)).filter(([, w]) => w[at] > 0);
  let left = random() * entries.reduce((sum, [, w]) => sum + w[at], 0);
  return (entries.find(([, w]) => (left -= w[at]) < 0) ?? entries.at(-1))[0];
}

export function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Náhoda ze seedu, pro každý klíč jiná a nezávislá na ostatních.
export function seeded(seed, key) {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 0x85ebca6b) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = Math.imul(h ^ (h >>> 15), h | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
