import { simplify } from './simplify.js';

self.onmessage = async ({ data: { id, parts } }) => {
  try {
    const result = await simplify(parts);
    self.postMessage({ id, result }, result.map((r) => r.buffer));
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
