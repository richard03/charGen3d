import { MeshoptSimplifier as simplifier } from 'meshoptimizer/simplifier';

const PROTECT = 2; // meshopt_SimplifyVertex_Protect
const UV_EPS = 1e-3;

// Jemnější úrovně mají vrcholy rozdělené i kvůli nepatrným rozdílům v UV a normálách.
// Ty se slučovat smí ("Permissive"), chráníme jen skutečné UV švy.
function seamLocks(position, uv, cloth) {
  const remap = simplifier.generatePositionRemap(position, 3);
  const lock = new Uint8Array(remap.length);
  for (let i = 0; i < remap.length; i++) {
    if (cloth && uv[i * 2 + 1] < 0.016) lock[i] = 1; // meshopt_SimplifyVertex_Lock
    const r = remap[i];
    if (Math.abs(uv[i * 2] - uv[r * 2]) > UV_EPS || Math.abs(uv[i * 2 + 1] - uv[r * 2 + 1]) > UV_EPS) {
      lock[i] |= PROTECT;
      lock[r] |= PROTECT;
    }
  }
  return lock;
}

self.onmessage = async ({ data: { id, parts } }) => {
  try {
    await simplifier.ready;
    const result = parts.map(({ index, position, normal, uv, triangles, border, cloth }) =>
      simplifier.simplifyWithAttributes(
        index, position, 3, normal, 3, [0.3, 0.3, 0.3],
        seamLocks(position, uv, cloth), triangles * 3, 1, border ? ['Permissive', 'LockBorder'] : ['Permissive'],
      )[0]);
    self.postMessage({ id, result }, result.map((r) => r.buffer));
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
