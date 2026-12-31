// Práce s hlášenými problémy:
//   node tools/reports/cli.mjs list                                 seznam nahlášených a čekajících na rozhodnutí
//   node tools/reports/cli.mjs shoot <hlášení> [--live=3] [--command="jdi"] [--to=složka]   snímky současným kódem
//   node tools/reports/cli.mjs fixed <hlášení> "příčina a oprava"    přesune do opravených
//   node tools/reports/cli.mjs ask <hlášení> "otázka"                přesune k rozhodnutí
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { DIR, STATES, afterFolder, closeReport, findReport, listReports } from './store.mjs';

const { values, positionals: [command, id, note] } = parseArgs({
  allowPositionals: true, options: { live: { type: 'string' }, command: { type: 'string' }, to: { type: 'string' } },
});

async function list() {
  for (const state of ['reported', 'undecided']) {
    const found = await listReports(state);
    console.log(`${STATES[state]} (${found.length})`);
    for (const name of found) {
      const text = await readFile(join(DIR, STATES[state], name, 'popis.md'), 'utf8');
      console.log(`  ${name}: ${text.split('\n').slice(1).find((line) => line.trim()) ?? ''}`);
    }
  }
}

try {
  if (command === 'list') await list();
  else if (command === 'shoot') {
    const { shootReport } = await import('./shoot.mjs');
    const report = await findReport(id);
    const live = Number(values.live ?? (values.command ? 3 : 0));
    if (!(live >= 0 && live <= 60)) throw new Error('--live je počet sekund od 0 do 60.');
    const folder = values.to ? basename(values.to) : await afterFolder(report);
    if (folder === 'před') throw new Error('Původní snímky se nepřepisují.');
    console.log(await shootReport(report, folder, { live, command: values.command ?? '' }));
  } else if (command === 'fixed') console.log(await closeReport(id, 'fixed', note));
  else if (command === 'ask') console.log(await closeReport(id, 'undecided', note));
  else throw new Error('Použití: list | shoot <hlášení> | fixed <hlášení> "oprava" | ask <hlášení> "otázka"');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
