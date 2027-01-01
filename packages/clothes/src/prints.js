import * as THREE from 'three';

// Vzory látek a kůže z fotek s licencí CC0, skládá je tools/prints/build.mjs. Obrázek je poměr k barvě kusu:
// barvu dál určuje postava, vzor ji jen místy zesvětlí nebo ztmaví.
export const SIZE = 512; // bodů na stranu
export const STRONGEST = 2.5; // kolikrát nejvýš je vzor světlejší než barva kusu (bílá v obrázku)

// Opakování v metrech a jak moc se vzor propíše do reliéfu (m).
const FILES = {
  check: { url: () => new URL('./prints/check.jpg', import.meta.url), size: 0.3, relief: 0 },
  stripes: { url: () => new URL('./prints/stripes.jpg', import.meta.url), size: 0.2, relief: 0 },
  ornament: { url: () => new URL('./prints/ornament.jpg', import.meta.url), size: 0.8, relief: 0.0002 },
  quilted: { url: () => new URL('./prints/quilted.jpg', import.meta.url), size: 0.3, relief: 0.0012 },
  worn: { url: () => new URL('./prints/worn.jpg', import.meta.url), size: 0.5, relief: 0.0002 },
};
export const PRINTS = Object.keys(FILES);

// Obrázky jsou společné pro všechny postavy. Dokud se nenačtou, je látka hladká.
const maps = new Map();
let loading = null;
export function loadPrints() {
  loading ??= Promise.all(Object.entries(FILES).map(async ([name, { url }]) => {
    const map = await new THREE.TextureLoader().loadAsync(url().href); // poměry, ne barvy: bez převodu barevného prostoru
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
    map.needsUpdate = true;
    maps.set(name, map);
  })).catch((error) => { loading = null; throw error; });
  return loading;
}

/**
 * Vzor kusu: zvolený, nebo odřená kůže u obnošeného koženého kusu. Prázdný text = bez vzoru.
 * @param {Partial<import('./types.js').Piece>} g
 * @param {string} material
 */
export const printOf = (g, material) => (g.pattern && g.pattern !== 'none' ? g.pattern : material === 'leather' && g.wear === 'worn' ? 'worn' : '');

// Uniformy čtou vzor při každém kreslení, proto stačí změnit look.print a obrázek smí dorazit později.
export function printUniforms(look) {
  const empty = new THREE.Vector2(), scale = new THREE.Vector2();
  return {
    printMap: { get value() { return maps.get(look.print) ?? null; } },
    printScale: { get value() { const map = maps.has(look.print) && FILES[look.print]; return map ? scale.set(map.size, map.relief) : empty; } },
  };
}

// Vzor se promítá zepředu a zezadu, na bocích ze strany. Plášť je rovný kus látky: svislé pruhy jdou podél jeho předního okraje.
export const printShader = (cape) => `
  if (printScale.x > 0.0) {
    vec2 at = ${cape ? 'vec2(fabricUV.x, texturePoint.y - 0.6 * length(texturePoint.xz))'
    : 'surfaceWeights.z >= surfaceWeights.x ? texturePoint.xy : texturePoint.zy'};
    vec3 du = dFdx(texturePoint), dv = dFdy(texturePoint);
    bool facing = surfaceWeights.z >= surfaceWeights.x;
    vec2 dx = ${cape ? 'dFdx(at)' : 'facing ? du.xy : du.zy'}, dy = ${cape ? 'dFdy(at)' : 'facing ? dv.xy : dv.zy'};
    float root = textureGrad(printMap, at / printScale.x, dx / printScale.x, dy / printScale.x).r;
    float tone = ${STRONGEST.toFixed(1)} * root * root;
    diffuseColor.rgb *= tone;
    relief += printScale.y * (min(tone, 1.0) - 1.0);
  }`;
