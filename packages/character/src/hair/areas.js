import * as THREE from 'three';
import { curve } from './surface.js';

const { lerp, smoothstep } = THREE.MathUtils;
export const bump = (x, width) => Math.exp(-((x / width) ** 2));

// --- kde rostou vlasy a vousy ---
// Souřadnice jsou vztažené k očím: x do strany, u nad očima, z dopředu. Azimut 0 = obličej, π = týl.
export const azimuth = (x, z) => Math.atan2(Math.abs(x), z - 0.045);
// Za uchem linie hned klesá k ušnímu lalůčku a dál k týlu; jinak hlava nad ušima vypadá vyholená.
// Nad uchem vede linie těsně nad jeho horním okrajem (ten leží asi u výšky očí, u mužů o 6 mm výš).
export const BEHIND_EAR = [[1.44, 0.009], [1.7, 0.008], [1.9, -0.028], [2.15, -0.05], [2.45, -0.062], [Math.PI, -0.07]];
// Na spáncích vlasy sahají dopředu a dolů skoro k výšce očí; holý spánek působil jako vyholené místo nad uchem.
export const HAIRLINE = [[0, 0.073], [0.45, 0.074], [0.75, 0.062], [0.9, 0.042], [1.02, 0.014], [1.12, 0.0], [1.3, -0.006], ...BEHIND_EAR];
export const RECEDING = [[0, 0.086], [0.25, 0.09], [0.55, 0.102], [0.85, 0.085], [1.02, 0.04], [1.12, 0.0], [1.3, -0.006], ...BEHIND_EAR];
export const BALD_EDGE = [[0, -0.02], [0.95, 0.0], [1.3, 0.05], [2, 0.062], [Math.PI, 0.05]]; // horní okraj věnce vlasů
export const TOP_LINE = [[0, 0.06], [0.8, 0.056], [1.5, 0.055], [2.2, 0.05], [Math.PI, 0.035]]; // hranice vršku a stran
export const TONSURE = 0.094;
export const CHEEK = [[0.25, -0.062], [0.5, -0.055], [0.8, -0.043], [1.05, -0.026], [1.2, -0.004], [1.4, 0.002]];
// Horní okraj plnovousu: od kníru pod nosem přes tváře ke spánku.
export const FULL_LINE = [[0, -0.0475], [0.24, -0.049], [0.36, -0.054], [0.55, -0.053], [0.8, -0.043], [1.05, -0.026], [1.2, -0.004], [1.4, 0.004]];
export const JAWLINE = [[0, -0.126], [0.8, -0.114], [1.15, -0.09], [1.42, -0.062]];
export const PART = { left: 0.032, right: -0.032, center: 0 }; // kde se vlasy dělí
export const TILE = 1.3; // opakování textury na radián kolem hlavy
export const TILE_AROUND = 8 / (Math.PI * 2); // celý počet opakování, aby textura v týlu navázala
export const FACE = 1.1; // azimut, od kterého padá plášť dlouhých vlasů; jeho okraj u obličeje zakryjí prameny
export const edge = (v, soft = 0.006) => smoothstep(v, -soft, soft);
export const hairlineOf = (hair) => (hair.crown === 'receding' ? RECEDING : HAIRLINE);

// Sestřih do ztracena: kolik vlasů zbývá v dané výšce boku. 0 u vlasové linie, 1 pod vrškem. Jinak všude 1.
export const isFade = (hair) => hair.sides > 0.02 && hair.sides < 0.2 && hair.tie === 'none' && hair.crown === 'full';
export const fadeAt = (hair, phi, y) => {
  if (!isFade(hair)) return 1;
  const az = Math.abs(phi);
  const line = scalpLine(hair, phi);
  return lerp(1, smoothstep(y, line + 0.004, Math.max(line + 0.02, curve(TOP_LINE, az) + 0.012)), smoothstep(az, 0.75, 1.05));
};

// Nepravidelná hranice sdílená pláštěm a malbou u kořínků.
export function scalpLine(hair, phi) {
  const az = Math.abs(phi);
  const temple = 1 - smoothstep(az, 0.7, 1.35);
  const uneven = 0.0014 * Math.sin(9 * phi) + 0.0007 * Math.sin(24 * phi + 1);
  // Dozadu sčesané vlasy odkryjí spánky a uprostřed čela zbude mírná špička.
  const swept = hair.comb === 'back' && hair.crown === 'full' ? 0.013 * bump(az - 0.6, 0.24) - 0.004 * bump(phi, 0.16) : 0;
  return curve(hairlineOf(hair), az) + swept + temple * ((hair.thinning ?? 0) * (0.008 + 0.016 * bump(az - 0.66, 0.26)) + uneven - 0.0025 * bump(phi, 0.21));
}

export function scalpMask(hair, x, u, z) {
  const az = azimuth(x, z);
  let m = edge(u - scalpLine(hair, Math.atan2(x, z - 0.045)), 0.008);
  if (hair.crown === 'tonsure') m *= edge(TONSURE - u);
  if (hair.crown === 'balding') m *= edge(curve(BALD_EDGE, az) - u, 0.012);
  return m;
}

// Tvar vousů jako vzdálenost od okraje v metrech: kladná uvnitř, záporná na holé kůži. Podle jednoho popisu se
// maluje kůže i staví objem, takže vousy tvoří jediný souvislý kus.
export const mouthGap = (ax, u) => (Math.hypot(ax / 0.034, (u + 0.0765) / 0.0135) - 1) * 0.0135;
// Tenký knírek sleduje horní okraj rtu: uprostřed mělká prohlubeň, pak vrchol a oblouk dolů ke koutku.
// Od okraje rtu (LIPS v hair.js) je všude stejně daleko. Vrací výšku jeho osy vůči očím.
export const THIN = { end: 0.0265, half: 0.0017 };
export const thinLine = (lips, ax) => {
  const across = Math.min(1, ax / (lips[1] + 0.002)), curve = 1 - across * across;
  return lips[0] - 0.002 * across * across + lips[2] * curve ** 0.8 * (1 - 0.22 * Math.exp(-((ax / 0.0045) ** 2))) + 0.0034;
};
export const LIPS = { male: [-0.0712, 0.029, 0.0077, 0.0095], female: [-0.0673, 0.0265, 0.0093, 0.0098] }; // výška mezi rty, koutek, výška horního a spodního rtu
export const oval = (ax, u, center, width, height) => (1 - Math.hypot(ax / width, (u - center) / height)) * height;
export const jawArea = (line, ax, u, az) => Math.min(curve(line, az) - u, u - curve(JAWLINE, az) + 0.006, (1.44 - az) * 0.08);
export const soulPatch = (ax, u) => Math.min(0.009 - ax, -0.0855 - u, u + 0.105);
export const BEARD_AREAS = {
  full: (b, ax, u, az) => Math.min(jawArea(b.mustache ? FULL_LINE : CHEEK, ax, u, az), mouthGap(ax, u), b.mustache ? 1 : Math.max(ax - 0.038, -0.088 - u)),
  circle: (b, ax, u) => Math.min(oval(ax, u, -0.083, 0.047, 0.037), -0.0475 - u, mouthGap(ax, u)),
  goatee: (b, ax, u) => Math.max(Math.min(oval(ax, u, -0.113, 0.034, 0.027), -0.089 - u), b.soul ? soulPatch(ax, u) : -1),
  chops: (b, ax, u, az) => Math.min(jawArea(CHEEK, ax, u, az), ax - 0.034),
  burns: (b, ax, u, az) => Math.min((az - 1) * 0.08, (1.44 - az) * 0.08, u + 0.046, 0.008 - u),
  soul: (b, ax, u) => soulPatch(ax, u),
  // Vousy po čelisti: úzký pás od kotlet pod bradu, tváře i ret zůstávají holé.
  strap: (b, ax, u, az) => Math.min(curve(JAWLINE, az) + lerp(0.026, 0.02, smoothstep(az, 0.4, 1.1)) + 0.09 * smoothstep(az, 1.12, 1.3) - u, u - curve(JAWLINE, az) + 0.006, (1.44 - az) * 0.08),
  mustache: (b, ax, u, az) => (b.tip === 'horseshoe' ? Math.max(Math.min(0.034 - ax, -0.049 - ax * 0.32 - u, u + 0.066 + ax * 0.15), Math.min(0.003 - Math.abs(ax - 0.03), -0.062 - u, u + 0.106, (0.55 - az) * 0.08))
    : b.tip === 'thin' ? Math.min(THIN.end - ax, THIN.half + 0.0004 - Math.abs(u - thinLine(LIPS.male, ax))) : b.tip === 'none' ? Math.min(0.027 - ax, -0.051 - ax * 0.38 - u, u + 0.065 + ax * 0.2) : Math.min(0.031 - ax, -0.049 - ax * 0.32 - u, u + 0.07 + ax * 0.15)),
};
// Které části vousů tvoří společný kus.
export function beardAreas(b) {
  const areas = [];
  if (b.jaw && b.chin && b.strap) areas.push('strap');
  else if (b.jaw && b.chin) areas.push('full');
  else if (b.join && b.mustache && b.chin) areas.push('circle');
  else {
    if (b.chin) areas.push('goatee');
    if (b.jaw) areas.push('chops');
    if (b.burns && !b.jaw) areas.push('burns');
    if (b.soul && !b.chin) areas.push('soul');
  }
  if (b.mustache && !areas.includes('full') && !areas.includes('circle')) areas.push('mustache');
  return areas;
}
export function beardDistance(b, areas, x, u, z) {
  if (z < 0.035 || u > 0.02) return -1;
  const az = azimuth(x, z);
  return Math.max(...areas.map((a) => BEARD_AREAS[a](b, Math.abs(x), u, az)));
}
