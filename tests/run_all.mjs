// Spustí všechny testy (ostatní soubory *.mjs v téhle složce) souběžně. Vypíše jen výsledky a celý výstup těch, které selhaly.
// node tests/run_all.mjs [--fast] [slova…]
//   --fast  vynechá zdlouhavé simulace látky
//   slova   jen testy, které mají některé z nich v názvu (třeba „hair scene“)
//
// Zdlouhavý test se dělí na části. Na dotaz „--parts“ vypíše jako JSON seznam argumentů, se kterými se má pustit:
// [["male", "skirt"], ["female", "skirt"], …]. Podle zmínky o „--parts“ ho tenhle skript také pozná.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { basename, join } from 'node:path';

const args = process.argv.slice(2);
const unknown = args.find((a) => a.startsWith('--') && a !== '--fast');
if (unknown) { console.error(`Neznámá volba ${unknown}.`); process.exit(1); }
const fast = args.includes('--fast');
const names = args.filter((a) => !a.startsWith('--'));

const jobs = [];
for (const file of fs.readdirSync(import.meta.dirname).filter((f) => f.endsWith('.mjs') && f !== basename(import.meta.filename)).sort()) {
  const name = file.slice(0, -4);
  if (names.length && !names.some((n) => name.includes(n))) continue;
  const path = join(import.meta.dirname, file);
  const slow = fs.readFileSync(path, 'utf8').includes("'--parts'");
  if (slow && fast) continue;
  const parts = slow ? JSON.parse(execFileSync(process.execPath, [path, '--parts'], { encoding: 'utf8' })) : [[]];
  for (const part of parts) jobs.push({ label: [name, ...part].join(' '), slow, args: [path, ...part] });
}
if (!jobs.length) { console.error('Žádný test neodpovídá.'); process.exit(1); }
// Dlouhé napřed, aby na konci nečekalo celé jedno jádro na jediný z nich.
jobs.sort((a, b) => b.slow - a.slow);

const run = ({ label, args: command }) => new Promise((done) => {
  const start = performance.now();
  const child = spawn(process.execPath, command, { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { output += text; });
  child.on('close', (code, signal) => {
    const seconds = ((performance.now() - start) / 1000).toFixed(0);
    if (code === 0) console.log(`✓ ${label} (${seconds} s)`);
    else console.log(`✗ ${label} (${seconds} s, ${signal ?? `kód ${code}`})\n${output}`);
    done(code === 0 ? null : label);
  });
});

const started = performance.now();
const failed = [];
const queue = jobs.values();
// Dvě jádra zůstanou volná pro ostatní práci na počítači.
await Promise.all(Array.from({ length: Math.max(1, os.availableParallelism() - 2) }, async () => {
  for (const job of queue) { const bad = await run(job); if (bad) failed.push(bad); }
}));
console.log(`\n${jobs.length - failed.length} z ${jobs.length} v pořádku za ${((performance.now() - started) / 1000).toFixed(0)} s.`);
if (failed.length) { console.log(`Selhalo: ${failed.join(', ')}`); process.exitCode = 1; }
