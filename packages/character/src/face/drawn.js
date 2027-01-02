import * as THREE from 'three';
import { LOOKS } from './looks.js';
import { PORTRAITS as TABLE } from './portraits.js';

/** @type {any[][]} */
const PORTRAITS = TABLE;

// Kresba obličeje pro styl 2D: obočí, tahy a stíny z kreslených portrétů. Díly z různých předloh jdou libovolně míchat,
// leží v klidových souřadnicích hlavy, takže se hýbou s mimikou a přizpůsobí se tvaru tváře i pleti.
// Atlas drawn.png skládá tools/portraits/atlas.mjs podle těchto rozměrů (v bodech). Vousy a barva rtů zůstávají modelu.
export const DRAWN = {
  WIDTH: 336, HEIGHT: 492, COLUMNS: 8, ROWS: 4, // políčko je celá tvář; do každého se vejdou tři předlohy, jedna na barevný kanál
  TOP: 320, // horní hrana políčka v mapě hlavy 2048 × 1344 (360° dokola, výška −0,20 až 0,14 m)
  SCALE: 0.6, // bodů políčka na bod mapy
  SKIN: 232, // hodnota, která znamená barvu pleti
};

// Obočí nakreslené zamračeně: s veselou ani klidnou náladou nejde dohromady. Zamračení umí nálada sama (strokes.js).
const STERN = /zamrač|svrašt|chmu|rozzloben|přísn|stažen|drav|rozjež|nízké (střap|tmav)/i;
const values = (part, blocked) => Object.fromEntries(PORTRAITS.map((portrait, i) => [`p${String(i + 1).padStart(2, '0')}`, { label: LOOKS[part][i], cell: i, sex: portrait[0], years: portrait[1], notes: portrait[2], stern: part === 'brows' && STERN.test(LOOKS[part][i]), blocked: [...blocked].some((note) => portrait[2].includes(note)) }]));

/**
 * Jedna předloha kresby. cell: číslo předlohy v atlasu, years: věk předlohy, blocked: díl na předloze není vidět.
 * @typedef {{ label: string, cell: number, sex: any, years: any, notes: any, stern: boolean, blocked: boolean }} DrawnPart
 */

/**
 * Nabídka dílů: klíč do JSON → { popisek, skupina obličeje, ke které patří (viz FACE), předlohy }. blocked = na předloze ten díl není vidět, náhoda ho nevybere.
 * @type {Record<string, { label: string, group: string, values: Record<string, DrawnPart> }>}
 */
export const DRAWING = {
  brows: { label: 'Textura obočí', group: 'Čelo', values: values('brows', 'f') },
  eyes: { label: 'Textura kolem očí', group: 'Oči', values: values('eyes', '') },
  nose: { label: 'Textura nosu', group: 'Nos', values: values('nose', '') },
  cheeks: { label: 'Textura tváří', group: 'Líce', values: values('cheeks', 'c') },
  forehead: { label: 'Textura čela', group: 'Čelo', values: values('forehead', 'f') },
  mouth: { label: 'Textura kolem úst', group: 'Ústa', values: values('mouth', 'm') },
};
export const drawingOf = (id) => Object.fromEntries(Object.entries(DRAWING).filter(([, part]) => !part.values[id].blocked).map(([part]) => [part, id]));

// Díly ze starších souborů → nejpodobnější předloha.
const RENAMED = {
  eyes: { lashes: 'p02', gentle: 'p75', smoky: 'p34', firm: 'p22', calm: 'p91', tired: 'p32', deep: 'p20', narrow: 'p35', creased: 'p26', weathered: 'p03' },
  nose: { fine: 'p02', neat: 'p36', round: 'p75', shaded: 'p45', plain: 'p59', solid: 'p13', broad: 'p63', dark: 'p25', bony: 'p24', rough: 'p72' },
  cheeks: { soft: 'p75', hollow: 'p14', lined: 'p26', contoured: 'p45', hatched: 'p80', streaked: 'p61', gaunt: 'p52', craggy: 'p06' },
};

/**
 * Doplněk postavy (viz text/person.js): { brows, eyes, nose, cheeks, forehead, mouth }, chybějící díl = bez kresby.
 * Popis kresbu nejmenuje, vybere ji náhoda (generators/drawing.js) nebo uživatel; přesně ji určuje JSON.
 * @type {import('../types.js').Extra}
 */
export const drawingPart = {
  key: 'drawing',
  empty: () => ({}),
  read: (text) => ({ text, value: () => ({}) }),
  words: () => '',
  load(value, sex, invalid) {
    if (value === undefined) return {}; // starší soubory
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('drawing');
    return Object.fromEntries(Object.entries(value).map(([part, given]) => {
      if (!Object.hasOwn(DRAWING, part) || typeof given !== 'string') invalid(`drawing.${part}`);
      const id = Object.hasOwn(RENAMED[part] ?? {}, given) ? RENAMED[part][given] : given;
      if (!Object.hasOwn(DRAWING[part].values, id)) invalid(`drawing.${part}`);
      return [part, id];
    }));
  },
};

// Čísla předloh pro shader v pořadí DRAWING, −1 = bez kresby.
export const drawingCells = (drawing = {}) => Object.entries(DRAWING).map(([part, { values }]) => values[drawing[part]]?.cell ?? -1);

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

const { WIDTH, HEIGHT, COLUMNS, ROWS, TOP, SCALE, SKIN } = DRAWN;
const f = (x) => x.toFixed(4);
export const drawnUniforms = 'uniform sampler2D drawnMap; uniform float drawnCells[6];\nfloat drawnSoft = 0.0;\nfloat drawnOn = 0.0;\n';
/**
 * Poměr k pleti se násobí do barvy, trochu tepleji než šedě. Díly na sebe měkce navazují, takže tvář z jedné předlohy je vcelku.
 * Jemné vrásky si nechají svou barvu: styl 2D by z nich udělal černé čárky a tečky. Značku nese alfa pokožky (SOFT = jen barva).
 */
export const SOFT_MARK = 0.95;
/** Značka v alfě pro zbytek kreslené tváře: tahy jsou plné, ale zlomy sítě se v ní nekreslí, protože všechny rýhy už má kresba. */
export const DRAWN_MARK = 0.98;
export const drawnMark = `gl_FragColor.a = mix(gl_FragColor.a, mix(${f(DRAWN_MARK)}, ${f(SOFT_MARK)}, clamp(drawnSoft, 0.0, 1.0)), inked * step(0.5, drawnOn));`;
export const drawnFace = `
  if (inked > 0.0 && vHead.z > 0.0) {
    vec2 at = vec2(atan(vHead.x, vHead.z) * ${f(2048 / (2 * Math.PI))}, (0.14 - vHead.y) * ${f(1344 / 0.34)} - ${f(TOP)});
    // Sklon se počítá z polohy, protože úhel se za hlavou láme.
    vec2 turn = vec2(vHead.z, -vHead.x) * ${f(2048 / (2 * Math.PI))} / max(dot(vHead.xz, vHead.xz), 1e-4);
    vec2 scale = ${f(SCALE)} / vec2(${f(WIDTH * COLUMNS)}, ${f(HEIGHT * ROWS)});
    vec2 dx = vec2(dot(turn, dFdx(vHead.xz)), ${f(-1344 / 0.34)} * dFdx(vHead.y)) * scale;
    vec2 dy = vec2(dot(turn, dFdy(vHead.xz)), ${f(-1344 / 0.34)} * dFdy(vHead.y)) * scale;
    float X = abs(at.x), Y = at.y;
    if (X < ${f(WIDTH / 2 / SCALE - 3)} && Y > 4.0 && Y < ${f(HEIGHT / SCALE - 4)}) {
      float area[6];
      area[4] = 1.0 - smoothstep(212.0, 236.0, Y);
      float left = 1.0 - area[4];
      float seam = 12.0 * (1.0 - smoothstep(95.0, 125.0, X)); // vnitřní konec obočí sahá níž
      area[0] = left * (1.0 - smoothstep(296.0 + seam, 316.0 + seam, Y)) * (1.0 - smoothstep(200.0, 228.0, X));
      left -= area[0];
      float wing = mix(44.0, 94.0, smoothstep(400.0, 480.0, Y));
      area[2] = left * (1.0 - smoothstep(wing - 5.0, wing + 5.0, X)) * (1.0 - smoothstep(540.0, 560.0, Y));
      left -= area[2];
      area[1] = left * (1.0 - smoothstep(425.0, 450.0, Y)) * (1.0 - smoothstep(225.0, 250.0, X));
      left -= area[1];
      area[5] = left * smoothstep(452.0, 480.0, Y) * (1.0 - smoothstep(-12.0, 12.0, X - mix(150.0, 185.0, smoothstep(520.0, 640.0, Y))));
      area[3] = left - area[5];
      // Kolik z kresby zůstane: vrásky na čele, pod očima a na lících zesilují s věkem a směrem k uším se vytrácejí.
      // Obočí, řasy, nos a linka rtů nesou výraz, ty jsou vždy plné.
      float grown = smoothstep(0.0, 0.9, skinDetail.y);
      // Jen linka mezi rty a obrys rtů. Rýhy od nosu ke koutkům a od koutků dolů jsou vrásky.
      float lips = (1.0 - smoothstep(78.0, 100.0, X)) * smoothstep(572.0, 584.0, Y) * (1.0 - smoothstep(655.0, 680.0, Y));
      float strength[6];
      strength[0] = mix(mix(0.45, 0.8, grown), 1.0, smoothstep(28.0, 60.0, X));
      strength[1] = mix(1.0, mix(0.4, 0.68, grown), smoothstep(382.0, 402.0, Y));
      strength[2] = 0.9;
      strength[3] = mix(0.25, 0.62, grown) * (1.0 - smoothstep(120.0, 235.0, X));
      strength[4] = mix(0.3, 0.7, grown) * (1.0 - smoothstep(110.0, 225.0, X));
      strength[5] = mix(mix(0.35, 0.7, grown), 1.0, lips);
      // Kde má kresba zůstat jemná (viz SOFT_MARK): všude kromě obočí, řas, chřípí a rtů.
      float soft[6];
      soft[0] = 1.0 - smoothstep(28.0, 60.0, X);
      soft[1] = max(max(smoothstep(360.0, 376.0, Y), 1.0 - smoothstep(62.0, 80.0, X)), smoothstep(168.0, 186.0, X));
      soft[2] = max(1.0 - smoothstep(462.0, 484.0, Y), smoothstep(70.0, 82.0, X));
      soft[3] = 1.0;
      soft[4] = 1.0;
      soft[5] = 1.0 - lips;
      float tone = 0.0;
      for (int i = 0; i < 6; i++) {
        if (area[i] < 0.004) continue;
        float ratio = 1.0;
        if (drawnCells[i] >= 0.0) {
          float cell = floor(drawnCells[i] / 3.0 + 0.01), channel = drawnCells[i] - 3.0 * cell;
          vec2 corner = vec2(mod(cell, ${f(COLUMNS)}) + 0.5, floor(cell / ${f(COLUMNS)} + 0.01)) / vec2(${f(COLUMNS)}, ${f(ROWS)});
          vec3 three = textureGrad(drawnMap, corner + at * scale, dx, dy).rgb;
          ratio = ${f(255 / SKIN)} * (channel < 0.5 ? three.r : channel < 1.5 ? three.g : three.b);
          // Horní řasy a záhyb jsou nakreslené na otevřeném víčku, při mrknutí by zůstaly uprostřed něj.
          if (i == 1) ratio = mix(ratio, 1.0, smoothstep(0.25, 0.8, motion.x) * (1.0 - smoothstep(358.0, 374.0, Y)));
        }
        // Vráska je stín v kůži, ne tah tuší: ani nejtmavší nepřekryje pleť úplně.
        float shade = ratio < 1.0 ? mix(pow(max(ratio, 0.02), strength[i]), 1.0, 0.45 * soft[i]) : ratio;
        tone += area[i] * shade;
        if (drawnCells[i] >= 0.0) { drawnSoft += area[i] * soft[i]; drawnOn += area[i]; }
      }
      diffuseColor.rgb *= pow(vec3(tone), vec3(2.0, 2.3, 2.25));
    }
  }
`;
