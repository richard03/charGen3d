// Hodnocení postav na disku: jedna postava = jeden soubor JSON. Nové hodnocení téže postavy přepíše staré.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { version } from '../reports/store.mjs';

export const DIR = resolve(import.meta.dirname, '../../hodnocení');

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
// Stejná postava dá stejný text, i když mají klíče jiné pořadí.
const sorted = (_, value) => (isObject(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value);

// origin: jak postava vznikla, viz app/rating.js. view: co měl uživatel při hodnocení před sebou.
export async function saveRating({ stars, name = '', config, origin = null, view = null }, { dir = DIR, time = new Date() } = {}) {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new Error('Hodnocení je 1 až 5 hvězdiček.');
  if (!isObject(config)) throw new Error('Chybí postava.');
  const id = createHash('sha256').update(JSON.stringify(config, sorted)).digest('hex').slice(0, 16);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${id}.json`), `${JSON.stringify({ stars, name: String(name), time: time.toISOString(), version: version(), origin, view, config }, null, 2)}\n`);
  return id;
}
