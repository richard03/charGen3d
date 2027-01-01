import * as THREE from 'three';

// Tkané lemy podél okrajů pláště, košile, kabátu a tuniky. Obrázky kreslí tools/prints/trims.mjs. Střih ke každému
// vrcholu zapíše vzdálenost od okrajů a polohu podél nich (trimEdge, trimRing, trimLoop), šířka a motiv se pak mění bez nového střihu.
// length: po kolika šířkách lemu se motiv opakuje.
export const TRIMS = {
  braid: { url: () => new URL('./prints/trim-braid.png', import.meta.url), length: 1.6 },
  diamonds: { url: () => new URL('./prints/trim-diamonds.png', import.meta.url), length: 0.8 },
  vine: { url: () => new URL('./prints/trim-vine.png', import.meta.url), length: 2 },
};
export const TRIM_WIDTH = { narrow: 0.025, medium: 0.05, wide: 0.09 }; // m
export const TRIMMED = ['shirt', 'tunic', 'coat', 'cape'];
export const FAR = 9; // vzdálenost „žádný okraj poblíž“

const maps = new Map();
let loading = null;
export function loadTrims() {
  loading ??= Promise.all(Object.entries(TRIMS).map(async ([name, { url }]) => {
    const map = await new THREE.TextureLoader().loadAsync(url().href);
    Object.assign(map, { wrapS: THREE.RepeatWrapping, flipY: false, anisotropy: 8 });
    map.needsUpdate = true;
    maps.set(name, map);
  })).catch((error) => { loading = null; throw error; });
  return loading;
}

const GOLD = new THREE.Color('#d9a441'), RED = new THREE.Color('#7d2622');
// Podklad lemu je tmavší odstín látky. Na bílé, šedé a hodně tmavé by splynul, tam je červený.
function ground(color) {
  const c = new THREE.Color(color), high = Math.max(c.r, c.g, c.b), low = Math.min(c.r, c.g, c.b);
  return (high - low) / high < 0.35 || high < 0.08 ? RED.clone() : c.multiplyScalar(0.3);
}
/** @param {Partial<import('./types.js').Piece>} g */
export const trimOf = (g) => (TRIM_WIDTH[g.trim] ? { width: TRIM_WIDTH[g.trim], motif: g.motif ?? 'braid', ground: ground(g.color) } : null);

// look.trim se čte při každém kreslení, obrázek smí dorazit později.
export function trimUniforms(look) {
  const size = new THREE.Vector2(), none = new THREE.Vector2(), black = new THREE.Color();
  return {
    trimMap: { get value() { return maps.get(look.trim?.motif) ?? null; } },
    trimSize: { get value() { return maps.has(look.trim?.motif) ? size.set(look.trim.width, TRIMS[look.trim.motif].length) : none; } },
    trimGround: { get value() { return look.trim?.ground ?? black; } },
    trimThread: { value: GOLD },
  };
}

export const trimVertex = 'attribute vec4 trimEdge, trimRing; attribute vec2 trimLoop; varying vec4 vTrimEdge, vTrimRing; varying vec2 vTrimLoop;\n';
export const trimFragment = `varying vec4 vTrimEdge, vTrimRing; varying vec2 vTrimLoop; uniform sampler2D trimMap; uniform vec2 trimSize; uniform vec3 trimGround, trimThread;
  // Poloha podél uzavřeného okraje a její změna na sousední body. Motiv se vejde celočíselně.
  vec3 trimAlong(vec2 dir, float loop) {
    float repeats = max(1.0, floor(loop / (trimSize.x * trimSize.y) + 0.5)) / 6.2831853;
    vec2 dx = dFdx(dir), dy = dFdy(dir);
    return repeats * vec3(atan(dir.y, dir.x), vec2(dir.x * dx.y - dir.y * dx.x, dir.x * dy.y - dir.y * dy.x) / max(1e-6, dot(dir, dir)));
  }\n`;
// V rohu platí bližší okraj, lemy se tam potkají na pokos.
export const trimShader = `
  if (trimSize.x > 0.0) {
    vec3 ring = trimAlong(vTrimRing.xy, vTrimLoop.x), collar = trimAlong(vTrimRing.zw, vTrimLoop.y);
    vec3 front = vec3(vTrimEdge.z, dFdx(vTrimEdge.z), dFdy(vTrimEdge.z)) / (trimSize.x * trimSize.y);
    vec3 lower = vec3(vTrimEdge.x, dFdx(vTrimEdge.x), dFdy(vTrimEdge.x)), side = vec3(vTrimEdge.y, dFdx(vTrimEdge.y), dFdy(vTrimEdge.y));
    vec3 upper = vec3(vTrimEdge.w, dFdx(vTrimEdge.w), dFdy(vTrimEdge.w));
    vec3 along = ring, off = lower;
    if (upper.x < off.x) { along = collar; off = upper; }
    if (side.x < off.x) { along = front; off = side; }
    off /= trimSize.x;
    float soft = clamp(length(off.yz), 1e-4, 0.5);
    float band = 1.0 - smoothstep(1.0 - 0.5 * soft, 1.0 + 0.5 * soft, off.x);
    if (band > 0.0) {
      vec2 woven = textureGrad(trimMap, vec2(along.x, clamp(off.x, 0.01, 0.99)), vec2(along.y, off.y), vec2(along.z, off.z)).rg;
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(trimGround, trimThread, woven.r) * (0.5 + 0.65 * woven.g), band);
      relief += band * (0.0005 + 0.0004 * woven.r);
    }
  }`;

// Kruhy, podél kterých lemy vedou. Manžety jsou dvě.
export const RING = { hem: 0, neck: 1, cuff: 2, otherCuff: 3 };
const BINS = 72, TURN = 2 * Math.PI;

/**
 * Zapíše do sítě vzdálenosti od okrajů a polohu podél nich. Poloha je směr na jednotkové kružnici, rozdělený podle
 * skutečné délky okraje: motiv se na bocích nenatahuje a na švu naváže.
 * @param {THREE.BufferGeometry} geometry
 * Výstřih má vlastní vzdálenost: při nízkém limitu polygonů vede jeden trojúhelník od něj až k manžetě.
 * @param {ArrayLike<number>} edges pro každý vrchol [vzdálenost od spodního okraje nebo manžety, číslo kruhu, vzdálenost od přednice, od výstřihu]
 */
export function sewTrims(geometry, edges) {
  const { position } = geometry.attributes, n = position.count;
  const edge = new Float32Array(4 * n), ring = new Float32Array(4 * n), loop = new Float32Array(2 * n).fill(1), p = new THREE.Vector3();
  for (let i = 0; i < n; i++) { edge.set([edges[4 * i], edges[4 * i + 2], position.getY(i), edges[4 * i + 3]], 4 * i); ring[4 * i] = ring[4 * i + 2] = 1; }
  for (const id of Object.values(RING)) {
    const all = [], rim = [], neck = id === RING.neck;
    for (let i = 0; i < n; i++) {
      const d = edges[4 * i + (neck ? 3 : 0)];
      if (d < FAR / 2 && (neck || edges[4 * i + 1] === id)) { all.push(i); if (d < 0.003) rim.push(i); }
    }
    if (rim.length < 3) continue;
    const mean = (list) => list.reduce((sum, i) => sum.add(p.fromBufferAttribute(position, i)), new THREE.Vector3()).divideScalar(list.length);
    const center = mean(rim), e1 = new THREE.Vector3(1, 0, 0), e2 = new THREE.Vector3(0, 0, 1);
    if (id >= RING.cuff) { // rovina kolmá na paži
      const axis = mean(all).sub(center).normalize();
      e1.set(0, 0, 1).addScaledVector(axis, -axis.z).normalize();
      e2.crossVectors(axis, e1);
    }
    /** @returns {[number, number]} */
    const flat = (i) => { p.fromBufferAttribute(position, i).sub(center); return [p.dot(e1), p.dot(e2)]; };
    const turn = ([x, y]) => (Math.atan2(y, x) / TURN + 1) % 1 * BINS;
    const sum = new Float32Array(BINS), count = new Float32Array(BINS);
    for (const i of rim) { const q = flat(i), b = Math.floor(turn(q)) % BINS; sum[b] += Math.hypot(...q); count[b]++; }
    const radius = Array.from(sum, (r, b) => (count[b] ? r / count[b] : 0));
    for (let pass = 0; pass < BINS && radius.includes(0); pass++) {
      const copy = radius.slice();
      copy.forEach((r, b) => { if (!r) { const near = [copy[(b + 1) % BINS], copy[(b + BINS - 1) % BINS]].filter(Boolean); radius[b] = near.length ? near.reduce((a, c) => a + c) / near.length : 0; } });
    }
    const run = [0]; // délka okraje od nuly k začátku dílku; poloměr platí pro střed dílku
    const at = (b) => { const r = 0.5 * (radius[(b + BINS - 1) % BINS] + radius[b % BINS]), a = b / BINS * TURN; return [r * Math.cos(a), r * Math.sin(a)]; };
    for (let b = 0; b < BINS; b++) { const [x, y] = at(b), [u, v] = at(b + 1); run.push(run[b] + Math.hypot(u - x, v - y)); }
    for (const i of all) {
      const t = turn(flat(i)), b = Math.min(BINS - 1, Math.floor(t)), a = (run[b] + (run[b + 1] - run[b]) * (t - b)) / run[BINS] * TURN;
      ring.set([Math.cos(a), Math.sin(a)], 4 * i + (neck ? 2 : 0));
      loop[2 * i + (neck ? 1 : 0)] = run[BINS];
    }
  }
  geometry.setAttribute('trimEdge', new THREE.BufferAttribute(edge, 4));
  geometry.setAttribute('trimRing', new THREE.BufferAttribute(ring, 4));
  geometry.setAttribute('trimLoop', new THREE.BufferAttribute(loop, 2));
}

// Okraje trubice šosů: N řad po M + 1 vrcholech shora dolů, rozepnutá má i přednice.
export function tubeEdges(geometry, { M, N, open }) {
  const { position } = geometry.attributes, a = new THREE.Vector3(), b = new THREE.Vector3(), edges = new Float32Array(4 * position.count).fill(FAR);
  const gap = (i, j) => a.fromBufferAttribute(position, i).distanceTo(b.fromBufferAttribute(position, j)), W = M + 1;
  for (let m = 0; m < W; m++) for (let k = N - 1, d = 0; k >= 0; k--) { if (k < N - 1) d += gap(k * W + m, (k + 1) * W + m); edges.set([d, RING.hem], 4 * (k * W + m)); }
  for (let k = 0; k < N; k++) {
    const run = [0];
    for (let m = 1; m < W; m++) run.push(run[m - 1] + gap(k * W + m - 1, k * W + m));
    run.forEach((d, m) => { edges[4 * (k * W + m) + 2] = open ? Math.min(d, run[M] - d) : FAR; });
  }
  return edges;
}
