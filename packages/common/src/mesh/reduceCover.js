import * as THREE from 'three';

/**
 * Jeden kus ke zjednodušení.
 * @typedef {object} CoverPiece
 * @property {THREE.BufferGeometry} geometry
 * @property {THREE.BufferAttribute} full úplný index
 * @property {Float32Array} position klidový tvar
 * @property {() => THREE.BufferAttribute} current úplný index, který má kus teď; když se mezitím přešil, výsledek se zahodí
 * @property {Float32Array[]} [bends] u oděvů vrcholy v ohnutých pózách
 * @property {number} [layer] u oděvů číslo vrstvy, −1 = volná látka bez kontroly
 */

// Zjednodušení vlasů a oděvů. Vrcholy zůstávají, mění se jen indexy, takže simulace, kostra i shadery běží dál beze změny.

// Atributy, které je na síti vidět, a jejich váha proti odchylce tvaru.
const WEIGHTS = { normal: 0.3, uv: 0.3, card: 0.15, color: 0.3 };

/**
 * Během práce se další požadavky slijí do jednoho, takže tažení posuvníku nezahltí frontu.
 * Vrácený slib se splní, až není co dělat.
 * @param {() => Promise<void>} task
 * @returns {() => Promise<void>} spustí práci, nebo si vyžádá další kolo, když už běží
 */
export function latest(task) {
  let running = null;
  let again = false;
  const work = async () => {
    try {
      while (again) {
        again = false;
        await task();
      }
    } catch (error) {
      console.warn('Síť zůstává v plném detailu.', error);
    } finally {
      running = null;
    }
  };
  return () => {
    again = true;
    return running ??= work();
  };
}

/**
 * Vymění síti indexy. Staré uvolní z grafické karty, stejné nechá být.
 * @param {THREE.BufferGeometry} geometry
 * @param {THREE.BufferAttribute} index
 */
export function swapIndex(geometry, index) {
  if (geometry.index === index) return;
  geometry.dispose();
  geometry.setIndex(index);
}

/**
 * Vrcholy ohnuté podle matic kostí (rig.matricesIn).
 * @param {Record<string, { array: ArrayLike<number> }>} attributes atributy sítě, použijí se skinIndex a skinWeight
 * @param {ArrayLike<number>} position souřadnice x, y, z za sebou
 * @param {ArrayLike<number>} matrices matice kostí za sebou, každá 16 čísel
 * @returns {Float32Array}
 */
export function bent({ skinIndex, skinWeight }, position, matrices) {
  const out = new Float32Array(position.length);
  const bones = skinIndex.array, weights = skinWeight.array;
  for (let v = 0; v < position.length / 3; v++) {
    const x = position[3 * v], y = position[3 * v + 1], z = position[3 * v + 2];
    for (let k = 4 * v; k < 4 * v + 4; k++) {
      const w = weights[k], m = bones[k] * 16;
      if (!w) continue;
      out[3 * v] += w * (matrices[m] * x + matrices[m + 4] * y + matrices[m + 8] * z + matrices[m + 12]);
      out[3 * v + 1] += w * (matrices[m + 1] * x + matrices[m + 5] * y + matrices[m + 9] * z + matrices[m + 13]);
      out[3 * v + 2] += w * (matrices[m + 2] * x + matrices[m + 6] * y + matrices[m + 10] * z + matrices[m + 14]);
    }
  }
  return out;
}
/** Váha polohy v ohnuté póze (m) proti poloze v klidu. */
export const BENT = 0.4;

/**
 * Zjednoduší vlasy nebo oděvy na společný počet trojúhelníků. Když se vejdou, vrátí jim plnou síť.
 * @param {?import('./simplifyClient.js').Simplify} simplify null = nezjednodušovat
 * @param {CoverPiece[]} pieces
 * @param {number} budget nejvyšší počet trojúhelníků všech kusů dohromady
 * @param {object} [options]
 * @param {boolean} [options.prune] vlasy: smí zmizet celé prameny
 * @param {?Uint8Array} [options.keep] u vlasů vrcholy, které musí zůstat, 1 = ano
 * @param {?object} [options.obstacles] kůže, se kterou se oděvy nesmějí protnout: { index, layer, poses }
 * @returns {Promise<void>}
 */
export async function reduceCover(simplify, pieces, budget, { prune = false, keep = null, obstacles = null } = {}) {
  const total = pieces.reduce((sum, { full }) => sum + full.count / 3, 0);
  if (!simplify || total <= budget) {
    for (const { geometry, full } of pieces) swapIndex(geometry, full);
    return;
  }
  const names = Object.keys(WEIGHTS).filter((name) => pieces.some(({ geometry }) => geometry.attributes[name]));
  const sizes = names.map((name) => pieces.find(({ geometry }) => geometry.attributes[name]).geometry.attributes[name].itemSize);
  const weights = names.flatMap((name, i) => Array(sizes[i]).fill(WEIGHTS[name]));
  const poses = pieces[0].bends?.length ?? 0;
  const bend = weights.length; // odtud jsou v attributes ohnuté pózy
  weights.push(...Array(poses * 3).fill(BENT));
  const stride = weights.length;
  const starts = [];
  let count = 0;
  for (const { position } of pieces) {
    starts.push(count);
    count += position.length / 3;
  }
  const position = new Float32Array(count * 3);
  const attributes = new Float32Array(count * stride);
  const bends = Array.from({ length: poses }, () => new Float32Array(count * 3));
  const layer = new Int8Array(count);
  const uv = new Float32Array(count * 2);
  const index = new Uint32Array(total * 3);
  let at = 0;
  pieces.forEach((piece, p) => {
    position.set(piece.position, starts[p] * 3);
    if (piece.geometry.attributes.uv) uv.set(piece.geometry.attributes.uv.array, starts[p] * 2);
    const vertices = piece.position.length / 3;
    let offset = 0;
    names.forEach((name, i) => {
      const attr = piece.geometry.attributes[name];
      if (attr) for (let v = 0; v < vertices; v++) for (let k = 0; k < sizes[i]; k++) {
        attributes[(starts[p] + v) * stride + offset + k] = attr.array[v * sizes[i] + k];
      }
      offset += sizes[i];
    });
    piece.bends?.forEach((points, b) => {
      bends[b].set(points, starts[p] * 3);
      for (let v = 0; v < vertices; v++) for (let k = 0; k < 3; k++) attributes[(starts[p] + v) * stride + bend + 3 * b + k] = points[3 * v + k];
    });
    layer.fill(piece.layer ?? -1, starts[p], starts[p] + vertices);
    for (const v of piece.full.array) index[at++] = v + starts[p];
  });
  const sources = pieces.map(({ geometry, full }) => ({ geometry, full }));
  const guard = poses ? { poses: [position, ...bends], layer, obstacles } : null;
  const [reduced] = await simplify([{ cover: true, guard, index, position, uv, attributes, weights, prune, keep, triangles: Math.max(1, Math.round(budget)) }]);
  const lists = pieces.map(() => []);
  for (let i = 0; i < reduced.length; i += 3) {
    let p = pieces.length - 1;
    while (starts[p] > reduced[i]) p--;
    lists[p].push(reduced[i] - starts[p], reduced[i + 1] - starts[p], reduced[i + 2] - starts[p]);
  }
  // Kus, který se mezitím přešil nebo svlékl, má jiný úplný index. O ten se postará další kolo.
  sources.forEach(({ geometry, full }, p) => {
    if (pieces[p].current() !== full) return;
    swapIndex(geometry, new THREE.BufferAttribute(new Uint32Array(lists[p]), 1));
  });
}
