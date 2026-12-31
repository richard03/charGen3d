// Příjem hlášení z aplikace. Jen při `npm run dev`, sestavená aplikace nemá kam ukládat.
import { saveReport } from './store.mjs';

const LIMIT = 80 * 1024 * 1024;

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > LIMIT) throw new Error('Hlášení je příliš velké.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export const reports = () => ({
  name: 'reports',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/api/report', async (req, res) => {
      const answer = (status, data) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(data));
      };
      if (req.method !== 'POST') return answer(405, { error: 'Jen POST.' });
      // Cizí stránka smí bez dotazu poslat jen prostý text, JSON jí prohlížeč nepustí.
      if (!req.headers['content-type']?.startsWith('application/json')) return answer(415, { error: 'Jen JSON.' });
      try {
        answer(200, { id: await saveReport(JSON.parse(await body(req))) });
      } catch (error) {
        answer(400, { error: error.message });
      }
    });
  },
});
