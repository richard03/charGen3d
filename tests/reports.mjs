// Hlášení problémů: uložení a přesuny mezi složkami.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { SHOTS, STATES, afterFolder, closeReport, findReport, listReports, saveReport } from '../tools/reports/store.mjs';

const dir = mkdtempSync(join(os.tmpdir(), 'chargen-chyby-'));
const at = { dir, time: new Date(2026, 11, 31, 17, 24) };
const png = 'data:image/png;base64,iVBORw0KGgo=';
const report = () => ({ text: 'Ruka projde pláštěm.', name: 'Žofie Černá', description: 'Žena.', generated: 'Žena, plášť.', config: { sex: 'female' },
  state: { look: 'comic', command: { text: 'jdi', ago: 2 }, activity: 'chůze' }, shots: Object.fromEntries(Object.keys(SHOTS).map((k) => [k, png])) });
try {
  const id = await saveReport(report(), at);
  assert.equal(id, '2026-12-31-1724-zofie-cerna');
  assert.equal(await saveReport(report(), at), `${id}-2`, 'dvě hlášení ve stejné minutě se nepřepíšou');
  assert.equal(await saveReport({ ...report(), name: '../../x' }, at), '2026-12-31-1724-x', 'jméno nevede mimo složku');
  const path = join(dir, STATES.reported, id);
  const text = () => readFileSync(join((dirOf(id)), 'popis.md'), 'utf8');
  const dirOf = (name) => Object.values(STATES).map((s) => join(dir, s, name)).find(existsSync);
  for (const part of ['Ruka projde pláštěm.', '„jdi“ před 2 s', 'Styl obrazu: 2D', 'Žena, plášť.']) assert.ok(text().includes(part), part);
  assert.deepEqual(JSON.parse(readFileSync(join(path, 'postava.json'))), { sex: 'female' });
  assert.equal(readdirSync(join(path, 'před')).length, 4);

  for (const broken of [{ text: ' ' }, { config: null }, { shots: { view: png } }]) await assert.rejects(saveReport({ ...report(), ...broken }, at));
  assert.equal((await listReports('reported', { dir })).length, 3, 'nepovedené hlášení nic nenechá');
  assert.ok(!readdirSync(dir).some((name) => name.startsWith('.')), 'ani rozepsanou složku');

  await assert.rejects(findReport('zofie', { dir }), /víc hlášením/);
  await assert.rejects(closeReport(id, 'fixed', 'Hotovo', at), /snímky po opravě/);
  await closeReport(id, 'undecided', 'Má být plášť kratší?', at);
  assert.deepEqual(await listReports('undecided', { dir }), [id]);
  const shots = async () => {
    const found = await findReport(id, { dir });
    const folder = await afterFolder(found);
    mkdirSync(join(found.path, folder));
    for (const name of Object.values(SHOTS)) writeFileSync(join(found.path, folder, `${name}.png`), '');
    return folder;
  };
  assert.equal(await shots(), 'po');
  await closeReport(id, 'fixed', 'Plášť bral ruku pozdě.', at);
  assert.ok(text().includes('Má být plášť kratší?') && text().includes('Plášť bral ruku pozdě.'));
  // Uživatel opravu vrátil: nové snímky neznehodnotí minulé.
  renameSync(join(dir, STATES.fixed, id), join(dir, STATES.reported, id));
  assert.equal(await shots(), 'po 2');
  await closeReport(id, 'fixed', 'Podruhé.', at);
  assert.deepEqual(await listReports('fixed', { dir }), [id]);
  console.log('Hlášení problémů: v pořádku');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
