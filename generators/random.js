/**
 * Základ náhody pro všechny generátory: výběr z možností, výběr podle vah, míchání pořadí a náhoda ze seedu.
 * O postavě tenhle soubor nic neví.
 *
 * Generátory nevolají Math.random přímo, ale dostanou ho jako parametr `random`. Když se místo něj předá náhoda
 * ze seedu (viz seeded), vyjde pokaždé stejný výsledek.
 *
 * @typedef {() => number} Random Funkce jako Math.random: vrací číslo od 0 (včetně) do 1 (vyjma).
 * @typedef {'male' | 'female'} Sex
 * @typedef {[number, number]} Weights Váhy [muž, žena]. Dvojnásobná váha = dvakrát častější, 0 = nikdy.
 */

/**
 * Vybere jednu položku, všechny mají stejnou šanci. Častější položku lze v seznamu zopakovat.
 * @template T
 * @param {T[]} list neprázdný seznam
 * @param {Random} random
 * @returns {T}
 * @example choose(['modré', 'zelené'], Math.random) // 'zelené'
 */
export const choose = (list, random) => list[Math.floor(random() * list.length)];

/**
 * Pořadí pohlaví ve dvojicích vah [muž, žena].
 * @param {Sex} sex
 * @returns {0 | 1}
 */
export const column = (sex) => (sex === 'female' ? 1 : 0);

/**
 * Vybere jednu možnost podle vah pro dané pohlaví.
 * @param {Record<string, Weights> | [string, Weights][]} table možnosti a jejich váhy
 * @param {Sex} sex
 * @param {Random} random
 * @returns {string} vybraná možnost; ta s nulovou vahou nikdy
 * @example weighted({ 'culík': [1, 3], 'plnovous': [2, 0] }, 'female', Math.random) // vždy 'culík'
 */
export function weighted(table, sex, random) {
  const at = column(sex);
  const entries = (Array.isArray(table) ? table : Object.entries(table)).filter(([, w]) => w[at] > 0);
  let left = random() * entries.reduce((sum, [, w]) => sum + w[at], 0);
  return (entries.find(([, w]) => (left -= w[at]) < 0) ?? entries.at(-1))[0];
}

/**
 * Vrátí nový seznam s týmiž položkami v náhodném pořadí (Fisher–Yates). Původní seznam nezmění.
 * @template T
 * @param {T[]} list
 * @param {Random} random
 * @returns {T[]}
 */
export function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Nový seed: celé číslo, ze kterého `seeded` pokaždé odvodí stejnou náhodu.
 * @param {Random} [random]
 * @returns {number}
 */
export const newSeed = (random = Math.random) => Math.floor(random() * 2 ** 31);

/**
 * Opakovatelná náhoda ze seedu. Každý klíč má vlastní řadu čísel, takže jedna vlastnost postavy nezávisí na tom,
 * kolik náhody spotřebovaly ostatní.
 * @param {number} seed
 * @param {string} key co se losuje, třeba 'eyes'
 * @returns {Random}
 * @example seeded(7, 'eyes')() === seeded(7, 'eyes')() // true
 */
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

/**
 * Drobné odchylky od průměru (nejvýš ±0,15), aby dvě postavy nebyly stejné ani tam, kde o nich není co říct.
 * Jsou tak malé, že je popis nejmenuje.
 * @param {string[]} keys parametry, které se mají odchýlit; každý má vlastní náhodu, viz seeded
 * @param {number} seed
 * @param {Record<string, number>} [limits] menší meze pro parametry, u kterých má slovo už malá hodnota
 * @returns {Record<string, number>}
 */
export function slightVariation(keys, seed, limits = {}) {
  return Object.fromEntries(keys.map((key) => {
    const random = seeded(seed, key);
    return [key, Math.round((random() - random()) * (limits[key] ?? 0.15) * 100) / 100];
  }));
}
