// Hlášení problémů na disku: každé je jedna složka, její stav určuje, ve které ze tří složek leží.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
export const DIR = join(ROOT, 'chyby');
export const STATES = { reported: 'nahlášeno', undecided: 'k rozhodnutí', fixed: 'opraveno' };
// Snímky: klíč posílá aplikace, hodnota je název souboru i popisek.
export const SHOTS = { view: 'pohled', face: 'obličej', front: 'zepředu', side: 'z boku' };
const LOOKS = { real: 'realistický', toon: 'kreslený', comic: '2D' };

// Verze kódu: commit a zda byly ve složce neuložené změny.
export function version() {
  try {
    const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
    return { commit: git('rev-parse', '--short', 'HEAD'), dirty: git('status', '--porcelain').length > 0 };
  } catch {
    return null;
  }
}
const versionText = (v) => (v ? `${v.commit}${v.dirty ? ' + neuložené změny' : ''}` : 'neznámá');

const slug = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'postava';
const two = (n) => String(n).padStart(2, '0');
const stamp = (t) => `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}`;
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const images = (folder, names) => names.map((name) => `![${name}](<${folder}/${name}.png>)`).join('\n');

function circumstances(state, time, v) {
  const doing = state.command ? `poslední příkaz „${state.command.text}“ před ${state.command.ago} s` : 'bez příkazu';
  return [
    `- Kdy: ${time.toLocaleString('cs-CZ')}`,
    `- Verze kódu: ${versionText(v)}`,
    `- Styl obrazu: ${LOOKS[state.look] ?? state.look}`,
    `- Pohyb: ${state.manual ? 'ruční póza na kartě Kostra' : `${doing}; činnost: ${state.activity || 'stojí'}`}`,
  ].join('\n');
}

// Uloží nové hlášení a vrátí jeho id (název složky). Složka se objeví až celá.
export async function saveReport({ text, name, description = '', generated = '', notes = '', config, state, shots }, { dir = DIR, time = new Date() } = {}) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Chybí popis problému.');
  if (!config || typeof config !== 'object' || !state || typeof state !== 'object') throw new Error('Chybí postava.');
  const pictures = Object.entries(SHOTS).map(([key, file]) => {
    const png = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(shots?.[key] ?? '');
    if (!png) throw new Error(`Chybí snímek „${file}“.`);
    return [file, Buffer.from(png[1], 'base64')];
  });
  const who = typeof name === 'string' && name.trim() ? name.trim() : 'Postava';
  const v = version();
  const parts = [
    `# ${who}`, text.trim(),
    '## Okolnosti', circumstances(state, time, v),
    description.trim() && `## Napsaný popis postavy\n\n${description.trim()}`,
    `## Vygenerovaný popis postavy\n\n${generated.trim()}`,
    notes.trim() && `## Poznámky aplikace k popisu\n\n${notes.trim()}`,
    `## Snímky před opravou\n\n${images('před', pictures.map(([file]) => file))}`,
  ];
  const home = join(dir, STATES.reported);
  await mkdir(home, { recursive: true });
  const draft = join(dir, `.rozepsané-${time.getTime()}-${Math.random().toString(36).slice(2, 8)}`);
  try {
    await mkdir(join(draft, 'před'), { recursive: true });
    await writeFile(join(draft, 'popis.md'), `${parts.filter(Boolean).join('\n\n')}\n`);
    await writeFile(join(draft, 'postava.json'), json(config));
    await writeFile(join(draft, 'stav.json'), `${JSON.stringify({ ...state, version: v, time: time.toISOString() })}\n`);
    for (const [file, data] of pictures) await writeFile(join(draft, 'před', `${file}.png`), data);
    const base = `${stamp(time)}-${slug(who)}`;
    let id = base;
    for (let n = 2; Object.values(STATES).some((s) => existsSync(join(dir, s, id))); n++) id = `${base}-${n}`;
    await rename(draft, join(home, id));
    return id;
  } catch (error) {
    await rm(draft, { recursive: true, force: true });
    throw error;
  }
}

export async function listReports(state, { dir = DIR } = {}) {
  const home = join(dir, STATES[state]);
  if (!existsSync(home)) return [];
  const entries = await readdir(home, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory() && existsSync(join(home, e.name, 'popis.md'))).map((e) => e.name).sort();
}

// Najde hlášení podle názvu nebo jeho jednoznačné části.
export async function findReport(part, { dir = DIR } = {}) {
  const all = [];
  for (const state of Object.keys(STATES)) for (const id of await listReports(state, { dir })) all.push({ id, state, path: join(dir, STATES[state], id) });
  const exact = all.filter((r) => r.id === part);
  const found = exact.length ? exact : all.filter((r) => part && r.id.includes(part));
  if (found.length !== 1) throw new Error(found.length ? `„${part}“ odpovídá víc hlášením: ${found.map((r) => r.id).join(', ')}` : `Hlášení „${part}“ neexistuje.`);
  return found[0];
}

// Kam patří snímky po opravě. Vrácené hlášení si nechá i snímky z minulého pokusu: po, po 2, po 3…
export async function afterFolder(report) {
  const text = await readFile(join(report.path, 'popis.md'), 'utf8');
  const tries = (text.match(/^## Oprava/gm) ?? []).length;
  return tries ? `po ${tries + 1}` : 'po';
}

// Zapíše výsledek do popis.md a přesune složku. Opravené hlášení musí mít snímky po opravě.
export async function closeReport(part, state, note, { dir = DIR, time = new Date() } = {}) {
  if (state !== 'fixed' && state !== 'undecided') throw new Error('Hlášení jde uzavřít jako opravené, nebo k rozhodnutí.');
  if (!note?.trim()) throw new Error(state === 'fixed' ? 'Chybí popis příčiny a opravy.' : 'Chybí otázka k rozhodnutí.');
  const report = await findReport(part, { dir });
  if (report.state === state) throw new Error(`Hlášení ${report.id} už je ve složce „${STATES[state]}“.`);
  const folder = await afterFolder(report);
  const after = Object.values(SHOTS).filter((file) => existsSync(join(report.path, folder, `${file}.png`)));
  if (state === 'fixed' && after.length < Object.keys(SHOTS).length) throw new Error(`Chybí snímky po opravě: node tools/reports/cli.mjs shoot ${report.id}`);
  const file = join(report.path, 'popis.md');
  const when = time.toLocaleString('cs-CZ');
  const added = state === 'fixed'
    ? `## Oprava (${when}, kód ${versionText(version())})\n\n${note.trim()}\n\n${images(folder, ['porovnání'])}\n`
    : `## K rozhodnutí (${when})\n\n${note.trim()}\n`;
  const target = join(dir, STATES[state], report.id);
  if (existsSync(target)) throw new Error(`Složka ${target} už existuje.`);
  await writeFile(file, `${(await readFile(file, 'utf8')).trimEnd()}\n\n${added}`);
  await mkdir(join(dir, STATES[state]), { recursive: true });
  await rename(report.path, target);
  return target;
}
