// Vyfotí nahlášenou postavu současným kódem v bezhlavém Chromu a poskládá porovnání před a po.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { SHOTS } from './store.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LIMIT = 100_000;

// Ovládání Chromu přes rouru: žádný otevřený port ani závislost navíc.
async function openPage(url, profile) {
  const chrome = spawn(CHROME, ['--headless', '--disable-background-networking', '--no-first-run', `--user-data-dir=${profile}`,
    '--enable-unsafe-swiftshader', '--window-size=1400,900', '--remote-debugging-pipe', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const waiting = new Map();
  const fail = (error) => { for (const { reject } of waiting.values()) reject(error); waiting.clear(); };
  chrome.on('error', fail);
  chrome.on('exit', () => fail(new Error('Chrome skončil předčasně.')));
  let id = 0;
  let sessionId;
  let rest = '';
  const send = (method, params = {}) => new Promise((done, reject) => {
    waiting.set(++id, { done, reject });
    chrome.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
  chrome.stdio[3].on('error', fail);
  chrome.stdio[4].setEncoding('utf8').on('data', (data) => {
    const messages = (rest + data).split('\0');
    rest = messages.pop();
    for (const message of messages.map((m) => JSON.parse(m))) {
      if (message.method === 'Runtime.exceptionThrown') console.error(message.params.exceptionDetails.exception?.description);
      const job = waiting.get(message.id);
      if (!job) continue;
      waiting.delete(message.id);
      if (message.error) job.reject(new Error(message.error.message));
      else job.done(message.result);
    }
  });
  try {
    const { targetInfos } = await send('Target.getTargets');
    ({ sessionId } = await send('Target.attachToTarget', { targetId: targetInfos.find((t) => t.type === 'page').targetId, flatten: true }));
    await send('Runtime.enable');
    await send('Page.navigate', { url });
  } catch (error) {
    chrome.kill();
    throw error;
  }
  // Funkce poběží na stránce, argumenty i výsledek jdou přes JSON.
  const run = async (fn, ...args) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return { run, close: () => chrome.kill() };
}

// Dva řádky: nahoře před opravou, dole po ní.
async function compare(rows) {
  const HEIGHT = 700;
  const BAR = 36;
  const loaded = await Promise.all(rows.map(({ shots }) => Promise.all(shots.map(async (src) => {
    const image = Object.assign(new Image(), { src });
    await image.decode();
    return image;
  }))));
  const width = (image) => Math.round(image.width * HEIGHT / image.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(...loaded.map((row) => row.reduce((sum, image) => sum + width(image), 0)));
  canvas.height = rows.length * (HEIGHT + BAR);
  const g = canvas.getContext('2d');
  g.fillStyle = '#22262a';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.font = '22px system-ui';
  loaded.forEach((row, r) => {
    const top = r * (HEIGHT + BAR);
    g.fillStyle = '#eceae6';
    g.fillText(rows[r].title, 12, top + 26);
    let x = 0;
    for (const image of row) {
      g.drawImage(image, x, top + BAR, width(image), HEIGHT);
      x += width(image);
    }
  });
  return canvas.toDataURL('image/png');
}

// report: { path } složky hlášení, folder: kam uložit snímky, options: { live, command }.
export async function shootReport(report, folder, options = {}) {
  const read = async (file) => JSON.parse(await readFile(join(report.path, file), 'utf8'));
  const [config, state] = [await read('postava.json'), await read('stav.json')];
  const profile = mkdtempSync(join(os.tmpdir(), 'chargen-foto-'));
  let server;
  let page;
  let timer;
  const work = async () => {
    server = await createServer({ root: ROOT, cacheDir: join(profile, 'vite'), logLevel: 'error', server: { host: '127.0.0.1', port: 0, open: false, hmr: false, watch: null } });
    await server.listen();
    page = await openPage(server.resolvedUrls.local[0], join(profile, 'chrome'));
    while (!await page.run(() => Boolean(window.chargenReports))) await new Promise((done) => { setTimeout(done, 100); });
    const shots = await page.run((...args) => window.chargenReports.replay(...args), config, state, options);
    const out = join(report.path, folder);
    await mkdir(out, { recursive: true });
    const save = (name, url) => writeFile(join(out, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
    for (const [key, name] of Object.entries(SHOTS)) await save(name, shots[key]);
    const before = [];
    for (const name of Object.values(SHOTS)) {
      const file = join(report.path, 'před', `${name}.png`);
      if (existsSync(file)) before.push(`data:image/png;base64,${await readFile(file, 'base64')}`);
    }
    await save('porovnání', await page.run(compare, [{ title: 'Před opravou', shots: before }, { title: 'Po opravě', shots: Object.values(shots) }]));
    return out;
  };
  try {
    return await Promise.race([work(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Focení trvalo příliš dlouho.')), LIMIT); })]);
  } finally {
    clearTimeout(timer);
    page?.close();
    await server?.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
