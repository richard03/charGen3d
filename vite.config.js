import { defineConfig } from 'vite';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const DIR = resolve(import.meta.dirname, 'feedback');

// Verze pravidel, ke které kritika patří: commit a zda byl strom čistý.
function version() {
  try {
    const git = (...args) => execFileSync('git', args, { cwd: import.meta.dirname, encoding: 'utf8' }).trim();
    const dirty = git('status', '--porcelain', '--', '.', ':!feedback').length > 0;
    return { commit: git('rev-parse', '--short', 'HEAD'), dirty };
  } catch {
    return null;
  }
}

function body(req) {
  return new Promise((done, fail) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { text += chunk; });
    req.on('end', () => done(text));
    req.on('error', fail);
  });
}

// Sběr zpětné vazby z debug módu (?debug): jen při `npm run dev`, do sestavené aplikace se nedostane.
// Každá kritika je jeden řádek feedback/feedback.jsonl, snímek postavy leží vedle ve feedback/shots.
function feedback() {
  return {
    name: 'feedback',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/feedback', async (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
        try {
          const { shot, ...entry } = JSON.parse(await body(req));
          if (typeof entry.critique !== 'string' || !entry.critique.trim()) throw new Error('Chybí kritika.');
          const time = new Date();
          const id = time.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
          let image = null;
          const png = /^data:image\/png;base64,(.+)$/.exec(shot ?? '');
          if (png) {
            await mkdir(resolve(DIR, 'shots'), { recursive: true });
            image = `shots/${id}.png`;
            await writeFile(resolve(DIR, image), Buffer.from(png[1], 'base64'));
          }
          await mkdir(DIR, { recursive: true });
          const record = { id, time: time.toISOString(), version: version(), ...entry, image };
          await appendFile(resolve(DIR, 'feedback.jsonl'), JSON.stringify(record) + '\n');
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ id }));
        } catch (e) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: e.message }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [feedback()],
  server: {
    watch: { ignored: ['**/feedback/**'] },
    allowedHosts: ['richards-mac-mini.tailda07ce.ts.net'], // přístup přes Tailscale
  },
});
