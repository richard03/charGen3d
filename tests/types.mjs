// JSDoc odpovídá kódu (TypeScript, viz tsconfig.json) a všechno, co balíčky a generátory nabízejí, ho má.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', root], { cwd: root, encoding: 'utf8' });
assert.equal(status, 0, `${stdout}${stderr}`);

// Řádek, na kterém soubor položku definuje; když ji jen předává dál, hledá se v dalším souboru.
function definition(file, name) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const at = lines.findIndex((line) => new RegExp(`^export (?:async )?(?:function\\*?|class|const|let) ${name}\\b`).test(line));
  if (at >= 0) return { file, lines, at };
  const from = [...text.matchAll(/export \{([^}]+)\} from '([^']+)'/g)].find(([, names]) => names.split(',').some((n) => n.trim() === name));
  assert.ok(from, `${name} v ${file}`);
  return definition(join(dirname(file), from[2]), name);
}

let count = 0;
const missing = [];
for (const entry of ['packages/common/index.js', 'packages/character/index.js', 'packages/character/export.js', 'packages/clothes/index.js', 'packages/scene/index.js', 'generators/index.js']) {
  const file = join(root, entry);
  for (const [, names] of fs.readFileSync(file, 'utf8').matchAll(/export \{([^}]+)\} from/g)) {
    for (const name of names.split(',').map((n) => n.trim()).filter(Boolean)) {
      const { lines, at, file: home } = definition(file, name);
      const end = lines[at - 1]?.trim() ?? '';
      let start = at - 1;
      while (start > 0 && !lines[start].includes('/**')) start--;
      const doc = lines.slice(start, at).join('\n');
      // Funkce s parametry musí popsat i je.
      const bare = /^export (?:async )?(?:function\*? \w+\((?!\))|const \w+ = (?:async )?(?:\((?!\))[^=]*\)|\w+) =>)/.test(lines[at]) && !/@param|@type/.test(doc);
      if (!end.endsWith('*/') || bare) missing.push(`${home}:${at + 1} ${name}`);
      count++;
    }
  }
}
assert.deepEqual(missing, [], 'chybí JSDoc');
console.log(`Typy sedí, JSDoc má všech ${count} veřejných položek.`);
