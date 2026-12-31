import * as THREE from 'three';

// Kresba obličeje pro styl 2D: tahy a stíny kolem očí, nosu a na tvářích z kreslených portrétů. Díly z různých předloh
// jdou libovolně míchat, leží v klidových souřadnicích hlavy, takže se hýbou s mimikou a přizpůsobí se tvaru tváře i pleti.
// Atlas drawn.png skládá tools/build_drawn.mjs podle těchto rozměrů (v bodech). Obočí, rty a vousy zůstávají modelu.
export const DRAWN = {
  SIZE: 400, MARGIN: 16, COLUMNS: 4, ROWS: 3, // políčka; okraj je zrcadlo, aby na ose tváře nevznikla linka
  TOP: 560, // horní hrana políčka v mapě hlavy 2048 × 1344 (360° dokola, výška −0,20 až 0,14 m)
  PEAK: 1.1, // nejsvětlejší místo vůči pleti
  SOURCES: ['adam', 'bela', 'boris', 'erik', 'eva', 'hana', 'jitka', 'marta', 'nora', 'radek', 'samuel', 'viktor'],
};

// Nabídka dílů: klíč do JSON → [popisek, předloha, [váha u muže, u ženy], [věk od, do]]. Váhy a věk používá jen náhoda.
export const DRAWING = {
  eyes: { label: 'Kresba očí', values: {
    lashes: ['dlouhé řasy', 'eva', [0, 3], [18, 45]],
    gentle: ['jemné oči', 'hana', [0, 3], [18, 60]],
    smoky: ['výrazné linky', 'jitka', [0, 2], [18, 50]],
    firm: ['přísné oči', 'bela', [0.5, 2], [25, 70]],
    calm: ['klidné oči', 'samuel', [3, 0.5], [18, 60]],
    tired: ['kruhy pod očima', 'adam', [3, 0.5], [25, 70]],
    deep: ['zapadlé oči', 'erik', [2, 0.5], [18, 60]],
    narrow: ['mhouřené oči', 'radek', [2, 0], [25, 65]],
    creased: ['vějířky vrásek', 'marta', [0, 3], [48, 90]],
    weathered: ['ošlehané oči', 'boris', [3, 0], [45, 90]],
  } },
  nose: { label: 'Kresba nosu', values: {
    fine: ['jemný nos', 'eva', [0.5, 3], [18, 90]],
    neat: ['drobné linky', 'nora', [1, 3], [18, 90]],
    round: ['oblé chřípí', 'hana', [1, 2], [18, 90]],
    shaded: ['stín pod nosem', 'bela', [1, 2], [18, 90]],
    plain: ['prostý obrys', 'marta', [1, 1], [35, 90]],
    solid: ['pevný nos', 'adam', [2, 0.5], [18, 90]],
    broad: ['široké chřípí', 'viktor', [2, 0.5], [18, 90]],
    dark: ['tmavé nozdry', 'samuel', [2, 0.5], [18, 90]],
    bony: ['kostnatý nos', 'erik', [2, 0], [25, 90]],
    rough: ['drsný nos', 'boris', [1.5, 0], [45, 90]],
  } },
  cheeks: { label: 'Kresba tváří', values: {
    soft: ['měkký stín', 'eva', [0.5, 4], [18, 60]],
    hollow: ['stín pod lícní kostí', 'hana', [0, 2], [25, 70]],
    lined: ['tenké tahy', 'marta', [0.5, 2], [48, 90]],
    contoured: ['výrazné lícní kosti', 'bela', [1, 1.5], [25, 90]],
    hatched: ['šrafovaná líce', 'samuel', [3, 0], [18, 90]],
    streaked: ['dlouhé tahy', 'radek', [2, 0], [18, 90]],
    gaunt: ['propadlé tváře', 'erik', [1.5, 0], [25, 90]],
    craggy: ['hrubé rýhy', 'boris', [1.5, 0], [45, 90]],
  } },
};

// Doplněk postavy (viz text/person.js): { eyes, nose, cheeks }, chybějící díl = bez kresby. Popis kresbu nejmenuje,
// vybere ji náhoda (generators/drawing.js) nebo uživatel; přesně ji určuje JSON.
export const drawingPart = {
  key: 'drawing',
  empty: () => ({}),
  read: (text) => ({ text, value: () => ({}) }),
  words: () => '',
  load(value, sex, invalid) {
    if (value === undefined) return {}; // starší soubory
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('drawing');
    for (const [part, id] of Object.entries(value)) {
      if (!Object.hasOwn(DRAWING, part) || typeof id !== 'string' || !Object.hasOwn(DRAWING[part].values, id)) invalid(`drawing.${part}`);
    }
    return { ...value };
  },
};

// Čísla políček pro shader, −1 = bez kresby.
export const drawingCells = (drawing = {}) => Object.entries(DRAWING).map(([part, { values }]) => DRAWN.SOURCES.indexOf(values[drawing[part]]?.[1]));

// Atlas je společný pro všechny postavy. Dokud ho loadDrawn nenačte, kreslí se bez něj.
export const drawnMap = { value: null };
let loading = null;
export function loadDrawn() {
  loading ??= new THREE.TextureLoader().loadAsync(new URL('./drawn.png', import.meta.url).href).then((map) => {
    Object.assign(map, { flipY: false, anisotropy: 8 }); // poměry, ne barvy: bez převodu barevného prostoru
    map.needsUpdate = true;
    drawnMap.value = map;
  }).catch((error) => { loading = null; throw error; });
  return loading;
}

const { SIZE, MARGIN, COLUMNS, ROWS, TOP, PEAK } = DRAWN;
export const drawnUniforms = 'uniform sampler2D drawnMap; uniform vec3 drawnCells;\n';
// Poměr k pleti se násobí do barvy, trochu tepleji než šedě.
export const drawnFace = `
  if (inked > 0.0 && max(drawnCells.x, max(drawnCells.y, drawnCells.z)) >= 0.0) {
    vec2 at = vec2(abs(atan(vHead.x, vHead.z)) * ${(2048 / (2 * Math.PI)).toFixed(4)}, (0.14 - vHead.y) * ${(1344 / 0.34).toFixed(4)} - ${TOP.toFixed(1)});
    // Sklon se počítá z polohy, protože úhel se za hlavou láme.
    vec2 turn = vec2(vHead.z, -vHead.x) * ${(2048 / (2 * Math.PI)).toFixed(4)} / max(dot(vHead.xz, vHead.xz), 1e-4);
    vec2 scale = 1.0 / vec2(${((SIZE + MARGIN) * COLUMNS).toFixed(1)}, ${(SIZE * ROWS).toFixed(1)});
    vec2 dx = vec2(dot(turn, dFdx(vHead.xz)), ${(-1344 / 0.34).toFixed(4)} * dFdx(vHead.y)) * scale;
    vec2 dy = vec2(dot(turn, dFdy(vHead.xz)), ${(-1344 / 0.34).toFixed(4)} * dFdy(vHead.y)) * scale;
    if (at.x < ${SIZE.toFixed(1)} && at.y > 0.0 && at.y < ${SIZE.toFixed(1)}) {
      float tone = 1.0;
      for (int i = 0; i < 3; i++) {
        float cell = i == 0 ? drawnCells.x : i == 1 ? drawnCells.y : drawnCells.z;
        if (cell < 0.0) continue;
        vec2 corner = vec2(mod(cell, ${COLUMNS.toFixed(1)}) * ${(SIZE + MARGIN).toFixed(1)} + ${MARGIN.toFixed(1)}, floor(cell / ${COLUMNS.toFixed(1)} + 0.01) * ${SIZE.toFixed(1)});
        vec3 parts = textureGrad(drawnMap, (corner + at) * scale, dx, dy).rgb;
        float ratio = ${PEAK.toFixed(3)} * (i == 0 ? parts.r : i == 1 ? parts.g : parts.b);
        // Horní řasy a záhyb jsou nakreslené na otevřeném víčku, při mrknutí by zůstaly uprostřed něj.
        if (i == 0) ratio = mix(ratio, 1.0, smoothstep(0.25, 0.8, motion.x) * (1.0 - smoothstep(118.0, 134.0, at.y)));
        tone *= ratio;
      }
      diffuseColor.rgb *= pow(vec3(tone), mix(vec3(1.0), vec3(2.0, 2.3, 2.25), inked));
    }
  }
`;
