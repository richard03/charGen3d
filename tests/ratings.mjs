// Hodnocení postav: jeden soubor na postavu, nové hodnocení přepíše staré.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { saveRating } from '../tools/ratings/store.mjs';

const dir = mkdtempSync(join(os.tmpdir(), 'chargen-hodnoceni-'));
try {
  const rating = { stars: 4, name: '../../x', config: { sex: 'female', shape: { age: 0.2, nose: 1 } }, origin: { generators: ['character'], seed: 7 } };
  const id = await saveRating(rating, { dir });
  const read = () => JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'));
  assert.deepEqual([read().stars, read().config, read().origin], [4, rating.config, rating.origin]);
  assert.equal(await saveRating({ ...rating, stars: 2, config: { shape: { nose: 1, age: 0.2 }, sex: 'female' } }, { dir }), id, 'na pořadí klíčů nezáleží');
  assert.equal(read().stars, 2);
  assert.notEqual(await saveRating({ ...rating, config: { sex: 'female', shape: { age: 0.3, nose: 1 } } }, { dir }), id);
  for (const broken of [{ stars: 0 }, { stars: 6 }, { stars: 2.5 }, { stars: '3' }, { config: null }]) await assert.rejects(saveRating({ ...rating, ...broken }, { dir }));
  assert.equal(readdirSync(dir).length, 2);
  console.log('Hodnocení postav: v pořádku');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
