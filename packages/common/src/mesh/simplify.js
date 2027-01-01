import { MeshoptSimplifier as simplifier } from 'meshoptimizer/simplifier';
import { countRegions } from './triangles.js';
import { keepApart } from './layers.js';

const LOCK = 1; // meshopt_SimplifyVertex_Lock
const PROTECT = 2; // meshopt_SimplifyVertex_Protect
const UV_EPS = 1e-3;

// Jemnější úrovně mají vrcholy rozdělené i kvůli nepatrným rozdílům v UV a normálách.
// Ty se slučovat smí ("Permissive"), chráníme jen skutečné UV švy.
function seamLocks(position, uv) {
  const remap = simplifier.generatePositionRemap(position, 3);
  const lock = new Uint8Array(remap.length);
  for (let i = 0; i < remap.length; i++) {
    const r = remap[i];
    if (Math.abs(uv[i * 2] - uv[r * 2]) > UV_EPS || Math.abs(uv[i * 2 + 1] - uv[r * 2 + 1]) > UV_EPS) {
      lock[i] |= PROTECT;
      lock[r] |= PROTECT;
    }
  }
  return lock;
}

// Kůže a oči. S polem region (0 tělo, 1 hlava) má každá oblast vlastní cíl v poli targets: zjednodušuje se
// jedna po druhé a vrcholy té druhé jsou mezitím zamčené, takže na krku nevznikne mezera ani hustý prstenec.
// attributes a weights: normála a poloha v ohnutých pózách.
function simplifySkin({ index, position, attributes, weights, uv, triangles, border, region, targets }, pinned) {
  const seams = seamLocks(position, uv);
  if (pinned) pinned.forEach((on, i) => { if (on) seams[i] |= LOCK; });
  /** @type {import('meshoptimizer/simplifier').Flags[]} */
  const flags = border ? ['Permissive', 'LockBorder'] : ['Permissive'];
  const run = (source, lock, count) => simplifier.simplifyWithAttributes(
    source, position, 3, attributes, weights.length, weights, lock, Math.max(0, Math.round(count)) * 3, 1, flags)[0];
  if (!region) return run(index, seams, triangles);
  for (const part of [1, 0]) {
    const counts = countRegions(index, region);
    if (counts[part] <= targets[part]) continue;
    index = run(index, seams.map((flag, i) => (region[i] === part ? flag : flag | LOCK)), counts[1 - part] + targets[part]);
  }
  return index;
}

// Vlasy a oděvy: attributes jsou prokládané hodnoty (normála, UV…) s vahami weights.
// Všechny oděvy jdou najednou, takže nejvíc trojúhelníků zmizí tam, kde to je nejmíň vidět.
// Vlasy (prune) smí přijít o celé prameny. Oděvy ne, a radši překročí cíl, než aby se rozpadly (COVER_ERROR).
const COVER_ERROR = 0.05; // největší odchylka vůči velikosti celého oblečení
function simplifyCover({ index, position, uv, attributes, weights, triangles, prune, keep }, pinned) {
  const lock = prune ? keep && keep.map((on) => (on ? LOCK : 0)) : seamLocks(position, uv);
  if (pinned) pinned.forEach((on, i) => { if (on) lock[i] |= LOCK; });
  return simplifier.simplifyWithAttributes(index, position, 3, attributes, weights.length, weights,
    lock, triangles * 3, prune ? 1 : COVER_ERROR, prune ? ['Prune'] : ['Permissive'])[0];
}

export async function simplify(parts) {
  await simplifier.ready;
  return parts.map((part) => {
    const run = (pinned) => (part.cover ? simplifyCover : simplifySkin)(part, pinned);
    return part.guard ? keepApart(run, part.index, part.guard) : run(null);
  });
}
