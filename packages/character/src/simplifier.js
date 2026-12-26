// Zjednodušování sítí ve workeru. Vrátí funkci parts → slib nových indexů pro jednotlivé sítě (viz simplify.js).
// Její vlastnost pending říká, kolik úloh ještě běží.
export function createSimplifier() {
  const worker = new Worker(new URL('./simplify.worker.js', import.meta.url), { type: 'module' });
  const jobs = new Map();
  let jobId = 0;
  worker.onmessage = ({ data }) => {
    const job = jobs.get(data.id);
    jobs.delete(data.id);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.result);
  };
  worker.onerror = (e) => {
    for (const job of jobs.values()) job.reject(new Error(e.message));
    jobs.clear();
  };
  const simplify = (parts) => new Promise((resolve, reject) => {
    const id = ++jobId;
    jobs.set(id, { resolve, reject });
    worker.postMessage({ id, parts }, parts.map((p) => p.index.buffer));
  });
  return Object.defineProperty(simplify, 'pending', { get: () => jobs.size });
}
