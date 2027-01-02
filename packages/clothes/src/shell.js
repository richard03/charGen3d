import { FAR, RING } from './trims.js';
import * as THREE from 'three';

// Slupka těla (technika A z návrhu) a trubice sukně. Střih je funkce na vrcholech těla v klidovém tvaru:
// kladná hodnota = kus vrchol zakrývá, v metrech od okraje. Látka se z ní vyřízne přesně podél nulové hladiny.
const { smoothstep, lerp, clamp } = THREE.MathUtils;

const base = (name) => name.replace(/_twist_\d+/, '').replace(/_[lr]$/, '');
const ARM = /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/;
const LEG = /^(thigh|calf|foot|ball)$/;
const TRUNK = 0, LIMB_ARM = 1, LIMB_LEG = 2, HEAD = 3;
// Část těla vrcholu kůže: 'trunk', 'arm', 'leg' nebo 'head' podle převažující váhy.
export const bodyPart = (share, i) => (share[4 * i + LIMB_ARM] > 0.5 ? 'arm' : share[4 * i + LIMB_LEG] > 0.5 ? 'leg' : share[4 * i + HEAD] > 0.5 ? 'head' : 'trunk');
const groupOf = (name) => (ARM.test(base(name)) ? LIMB_ARM : LEG.test(base(name)) ? LIMB_LEG : base(name) === 'head' ? HEAD : TRUNK);

// Výšky a délky, ke kterým se vztahují střihy: pas, boky, rozkrok, koleno, kotník, délka paže.
export function landmarks(shape, shaped = false) {
  const at = (name) => {
    const b = shape.byName.get(name);
    return shaped && b.next ? b.next : b.pos;
  };
  const upper = at('lowerarm_l').distanceTo(at('upperarm_l'));
  const lower = at('hand_l').distanceTo(at('lowerarm_l'));
  return {
    neck: at('neck_01').y, chest: at('spine_03').y, neckZ: at('neck_01').z, waist: at('spine_01').y + 0.022, hip: at('pelvis').y,
    crotch: at('thigh_l').y - 0.075, knee: at('calf_l').y, ankle: at('foot_l').y, centerZ: at('pelvis').z,
    upper, lower, wrist: upper + lower, side: Math.sign(at('thigh_l').x) || 1,
  };
}

// Střihová mapa: pro každý vrchol podíl trupu, paže, nohy a hlavy, poloha podél paže od ramene (a)
// a podél prstu od kloubu (f). Spočítá se jednou pro síť.
const maps = new WeakMap();
export function cuttingMap(shape) {
  const skin = shape.skin;
  if (maps.has(skin)) return maps.get(skin);
  const P = (name) => shape.byName.get(name)?.pos;
  const segment = (from, to, origin = from) => {
    const o = P(origin), d = P(to).clone().sub(P(from));
    const len = P(to).distanceTo(P(from));
    d.divideScalar(len || 1);
    return { o, d, len, at: (x, y, z) => (x - o.x) * d.x + (y - o.y) * d.y + (z - o.z) * d.z };
  };
  // Pro každou kost: skupina, souřadnice podél paže, souřadnice podél prstu.
  const plans = shape.bones.map((b) => {
    const group = groupOf(b.name);
    const s = b.name.match(/_[lr]$/)?.[0];
    if (group !== LIMB_ARM || !s) return { group };
    const up = segment(`upperarm${s}`, `lowerarm${s}`);
    const low = segment(`lowerarm${s}`, `hand${s}`);
    const hand = segment(`hand${s}`, `middle_01${s}`);
    const name = base(b.name);
    const onHand = (x, y, z) => up.len + low.len + hand.at(x, y, z);
    if (name === 'upperarm') return { group, arm: up.at };
    if (name === 'lowerarm') return { group, arm: (x, y, z) => up.len + low.at(x, y, z) };
    if (name === 'hand' || name === 'thumb_01') return { group, arm: onHand, finger: () => -0.03 };
    const [, finger, number] = name.match(/^(\w+?)_0(\d)$/);
    const chain = finger === 'thumb' ? [2, 3] : [1, 2, 3];
    const k = chain.indexOf(Number(number));
    const joint = (j) => `${finger}_0${chain[j]}${s}`;
    // Poslední článek nemá dceřinou kost: pokračuje směrem předchozího.
    const piece = (j) => (j < chain.length - 1 ? segment(joint(j), joint(j + 1)) : segment(joint(j - 1), joint(j), joint(j)));
    const pieces = chain.map((_, j) => piece(j));
    const before = pieces.slice(0, k).reduce((sum, p) => sum + p.len, 0);
    return { group, arm: onHand, finger: (x, y, z) => before + pieces[k].at(x, y, z) };
  });
  const { position0: pos, weights, bones } = skin;
  const n = pos.length / 3;
  const share = new Float32Array(n * 4), arm = new Float32Array(n).fill(-1), finger = new Float32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
    let armW = 0, armSum = 0, fingerW = 0, fingerSum = 0;
    for (let k = 4 * i; k < 4 * i + 4; k++) {
      const w = weights[k];
      if (!w) continue;
      const plan = plans[bones[k]];
      share[4 * i + plan.group] += w;
      if (plan.arm) { armW += w; armSum += w * plan.arm(x, y, z); }
      if (plan.finger) { fingerW += w; fingerSum += w * plan.finger(x, y, z); }
    }
    if (armW) arm[i] = armSum / armW;
    if (fingerW) finger[i] = fingerSum / fingerW;
  }
  const map = { share, arm, finger, L: landmarks(shape), fields: new Map() };
  maps.set(skin, map);
  return map;
}

// Výstřih: kolem krku, vpředu se mírně prohlubuje.
const neckline = (v, L, drop) => {
  const front = Math.max(0, Math.cos(Math.atan2(v.x, v.z - L.neckZ)));
  return L.neck - 0.012 - drop * front ** 3 - v.y;
};
// Krk košile. Stojatý límec je táž slupka vytažená podél krku: začíná na šikmé rovině od jamky vpředu k šíji (level = výška
// nad ní) a má všude stejnou výšku. Rozparek je klín od krku dolů, límec bez rozparku má vpředu aspoň zářez.
export const STAND = { back: 0.024, slope: 0.68, height: 0.036 };
const SLIT = { none: [0, 0], small: [0.075, 0.02], large: [0.16, 0.034] }; // hloubka a šířka jedné strany nahoře
const FRONT = 0.03; // m před kloubem krku; ten leží těsně u šíje, vpředu je až to, co je dál
const standLevel = (v, L) => v.y - L.neck - STAND.back + STAND.slope * (v.z - L.neckZ);
// Volnost a tuhost límce: nahoře trochu odstává od krku a uhlazení ho nesmí odtáhnout do trychtýře k ramenům.
const standEase = (v, L, o) => (o.collar === 'stand' ? 0.003 * smoothstep(standLevel(v, L), 0, STAND.height) : 0);
const standStiff = (v, L, o) => (o.collar === 'stand' ? smoothstep(standLevel(v, L), -0.012, 0.004) : 0);
const shirtNeck = (v, L, o) => {
  const stand = o.collar === 'stand';
  const neck = stand ? STAND.height - standLevel(v, L) : neckline(v, L, 0.045);
  const [cut, wide] = SLIT[o.slit] ?? SLIT.none;
  const depth = cut + (stand ? STAND.height : 0);
  if (!depth || v.z < L.neckZ + FRONT) return neck;
  const edge = L.neck - (stand ? 0.002 : 0.057); // horní okraj vpředu
  return Math.min(neck, Math.abs(v.x) - (wide || 0.007) * (v.y - edge + depth) / depth);
};
// Límec kabátu je stejný jako u košile bez rozparku.
const standNeck = (v, L) => shirtNeck(v, L, { collar: 'stand' });
// Pravidlo podle převažující části těla, jinde kus nesahá.
const by = (v, rules) => {
  let best = TRUNK;
  for (let g = 1; g < 4; g++) if (v.share[g] > v.share[best]) best = g;
  return rules[['trunk', 'arm', 'leg', 'head'][best]] ?? -1;
};

// Konce rukávů a nohavic podle vlastností kusu (souřadnice podél paže od ramene, výšky v klidovém tvaru).
const sleeveEnd = (L, sleeves) => ({ none: 0.015, short: 0.4 * L.upper, elbow: L.upper + 0.03, forearm: L.upper + 0.55 * L.lower, long: L.wrist - 0.012 })[sleeves];
const legEnd = (L, length) => ({ mini: lerp(L.crotch, L.knee, 0.42), floor: -0.02, above: L.knee + 0.07, knee: L.knee - 0.035, calf: lerp(L.knee, L.ankle, 0.5), ankle: L.ankle + 0.035 })[length];
const gloveCuff = (L, o) => (o.cuff === 'long' ? L.upper + 0.5 * L.lower : L.wrist - 0.06);
const shoeTop = (L, height) => ({ low: L.ankle + 0.035, ankle: L.ankle + 0.085, calf: lerp(L.ankle, L.knee, 0.55), knee: L.knee - 0.07 })[height];
// Průramek kusu bez rukávů: v podpaží vede po trupu kousek pod záhybem, kde váhy trupu převažují o UNDERARM. Váhy se mění plynule, takže okraj
// nesleduje hrany sítě, jako kdyby každý vrchol patřil napevno k jedné části.
const UNDERARM = 0.45;
const ARMHOLE = 0.06; // m, na jaké vzdálenosti váhy zhruba přejdou
const armhole = (v, end) => (v.share[LIMB_ARM] ? Math.max(end - v.a, (v.share[TRUNK] - v.share[LIMB_ARM] - UNDERARM) * ARMHOLE) : Infinity);
// stand: stojatý límec sahá vzadu i na místa, která už patří k hlavě.
const top = (v, L, drop, sleeves, hem, neck = neckline(v, L, drop), stand = false) => {
  const end = sleeveEnd(L, sleeves);
  const hole = sleeves === 'none' ? armhole(v, end) : Infinity; // rukáv vede přes podpaží bez okraje
  return by(v, { trunk: Math.min(neck, v.y - hem, hole), arm: Math.min(neck, sleeves === 'none' ? hole : end - v.a), leg: v.y - hem, head: stand ? neck : -1 });
};

// Střihy: field(vrchol, míry, vlastnosti) > 0 = kus zakrývá. gap je odsazení od toho, co je pod kusem (m),
// widen(vrchol, míry, vlastnosti) přidá volnost, smooth síla uhlazení prohlubní, tube(míry, vlastnosti) trubice šosů.
// Vpředu se výstřih vesty zužuje do V. Rozepnuté přednice od sebe
// u spodního lemu mírně odstávají. Stejné pole řídí střih i viditelnost.
function outerTop(v, L, o) {
  const vest = o.item === 'vest';
  const hem = vest || o.length === 'waist' ? L.waist - 0.055 : o.item === 'coat' && o.length === 'hip' ? L.hip - 0.055 : L.waist - 0.082;
  const drop = vest ? 0.055 : 0.022;
  const cut = top(v, L, drop, vest ? 'none' : 'long', hem, o.collar === 'stand' ? standNeck(v, L) : neckline(v, L, drop), o.collar === 'stand');
  const x = Math.abs(v.x);
  const opening = o.closure === 'open' ? 0.046 + Math.max(0, L.waist - v.y) * 0.2 : 0;
  const collar = vest ? (v.y - L.neck + 0.185) * 0.52 : 0;
  const slit = Math.max(opening, collar);
  return slit > 0 ? Math.min(cut, Math.max(L.neckZ + FRONT - v.z, x - slit)) : cut;
}

function outerProfile(v, L, o) {
  const sleeve = v.share[LIMB_ARM];
  // Volnost navíc k tloušťce látky. Vycpávku prošívanice a kroužky počítá už tloušťka (linen.js), tady by se sečetly
  // podruhé a na ramenou by vznikly balony. Ramena vesty a kabátu drží tvar víc než zbytek.
  const padding = { gambeson: 0.002, mail: 0.001, coat: 0.005 }[o.item] ?? 0.006;
  const shoulder = smoothstep(v.y, L.chest, L.neck);
  const side = smoothstep(Math.abs(v.x), 0.07, 0.17);
  const flare = o.item === 'coat' ? 0.018 * (1 - smoothstep(v.y, L.hip, L.waist)) : 0;
  return padding * (1 + 0.5 * shoulder * side) + flare * (1 - sleeve);
}

const outer = { gap: 0.006, smooth: 0.85, field: outerTop, widen: outerProfile,
  drape: (L, o) => [{ part: 'trunk', start: L.chest, slope: o.item === 'vest' ? 0.14 : 0.045, flare: 0, bottom: L.crotch }] };

// Šosy prošívanice a kroužkové košile. Slupka těla by lem stáhla do rozkroku, volná trubice má lem rovný.
const armorSkirt = (L, o) => o.length === 'waist' ? null : { top: L.waist + 0.015,
  bottom: { hip: L.crotch - 0.02, thigh: lerp(L.crotch, L.knee, 0.45), knee: L.knee + 0.04 }[o.length],
  flare: { hip: 0.004, thigh: 0.02, knee: 0.035 }[o.length], gap: 0.002, reserve: 0.003, settle: 0.16, seat: 0.07 };

export const SHELLS = {
  vest: outer, gambeson: { ...outer, tube: armorSkirt }, mail: { ...outer, field: (v,L,o) => top(v,L,0.036,'elbow',L.waist-(o.length === 'waist' ? 0.055 : 0.082)), tube: armorSkirt },
  coat: { ...outer, widen: (v, L, o) => outerProfile(v, L, o) + standEase(v, L, o), stiff: standStiff,
    tube: (L, o) => (o.length === 'hip' ? null : { top: L.waist + 0.018, bottom: legEnd(L, o.length), flare: 0.04, gap: 0.002, reserve: 0.003, settle: 0.16, seat: 0.07 }) },
  cape: { tube: (L, o) => ({ top: L.neck, bottom: legEnd(L, o.length), clasp: o.clasp }) },
  hose: { gap: 0.0012, smooth: 0.15, last: true, field: (v, L) => by(v, { trunk: L.waist - v.y, leg: L.waist - v.y }) },
  trousers: { gap: 0.003, smooth: 0.5,
    field: (v, L, o) => by(v, { trunk: L.waist - v.y, leg: Math.min(L.waist - v.y, v.y - legEnd(L, o.length)) }),
    widen: (v, L, o) => (o.fit === 'tight' && v.share[LIMB_LEG] > 0.5 ? -0.0015 : 0),
    // Rovné nohavice padají od půli stehna kolmo dolů, široké už od rozkroku a dole se rozšiřují. Úzké kopírují nohu.
    drape: (L, o) => (o.fit === 'tight' ? [] : [{ part: 'leg', start: o.fit === 'wide' ? L.crotch - 0.06 : lerp(L.crotch, L.knee, 0.4),
      slope: 0, straight: true, flare: o.fit === 'wide' ? 0.022 : 0.004, bottom: L.ankle }]) },
  shirt: { gap: 0.005, smooth: 0.7, field: (v, L, o) => top(v, L, 0, o.sleeves, { crop: lerp(L.waist, L.chest, 0.4), waist: L.waist - 0.01, hip: L.crotch, above: L.waist - 0.082 }[o.length], shirtNeck(v, L, o), o.collar === 'stand'),
    widen: standEase, stiff: standStiff,
    drape: (L, o) => [{ part: 'trunk', start: L.chest, slope: 0.15, flare: 0, bottom: L.crotch - 0.05, tuck: o.tucked ? L.waist : -Infinity }],
    // Dlouhá košile má od pasu volné šosy jako tunika.
    tube: (L, o) => (o.length === 'above' ? { top: L.waist + 0.018, bottom: L.knee + 0.085, flare: 0.04, gap: 0.002, reserve: 0.003, settle: 0.16, seat: 0.07 } : null) },
  skirt: { tube: (L, o) => ({ top: L.waist, bottom: legEnd(L, o.length) + 0.035, flare: { narrow: 0.015, normal: 0.07, wide: 0.17 }[o.width], gap: 0.004 }) },
  // Tunika padá z hrudi: u hubených nekopíruje pas a břicho, u tlustých obepne břicho, které hruď přesahuje.
  tunic: { gap: 0.004, smooth: 0.8, field: (v, L, o) => top(v, L, 0.03, o.sleeves, o.length === 'hip' ? L.hip - 0.09 : L.waist - 0.082),
    drape: (L) => [{ part: 'trunk', start: L.chest, slope: 0.12, flare: 0, bottom: L.crotch - 0.1 }],
    tube: (L, o) => (o.length === 'hip' ? null : ({ top: L.waist + 0.018, flare: o.length === 'thigh' ? 0.02 : 0.04, gap: 0.002, reserve: 0.003, settle: 0.16, seat: 0.07,
      bottom: o.length === 'thigh' ? lerp(L.crotch, L.knee, 0.45) : o.length === 'knee' ? L.knee + 0.04 : legEnd(L, o.length) + 0.035 })) },
  gloves: { gap: 0.0017, smooth: 0.1, field: (v, L, o) => {
    const cuff = v.a - gloveCuff(L, o);
    return by(v, { arm: o.fingers === 'none' ? Math.min(cuff, 0.012 - v.f) : cuff });
  },
    // Manžeta odstává: u okraje volnější, k zápěstí se zužuje.
    widen: (v, L, o) => (o.cuff === 'long' ? 0.007 : 0.0045) * (1 - smoothstep(v.a - gloveCuff(L, o), 0, o.cuff === 'long' ? 0.09 : 0.04)) },
  shoes: { gap: 0.005, smooth: 0.6, last: true, field: (v, L, o) => by(v, { leg: shoeTop(L, o.height) - v.y }),
    // Holeň boty stojí: u horního okraje odstává od nohy, k kotníku se přibližuje.
    widen: (v, L, o) => (o.tucked ? 0 : o.height === 'low' ? 0.002 : 0.009) * (1 - smoothstep(shoeTop(L, o.height) - v.y, 0, o.height === 'low' ? 0.03 : 0.14)) },
};

// Hodnoty střihu na všech vrcholech (v klidovém tvaru, proto se počítají jednou).
export function fieldOf(shape, item, options = {}) {
  const map = cuttingMap(shape);
  const { color, material, ...cut } = options;
  const key = item + JSON.stringify(cut);
  if (map.fields.has(key)) return map.fields.get(key);
  const { position0: pos } = shape.skin;
  const n = pos.length / 3;
  const spec = SHELLS[item];
  const field = new Float32Array(n), widen = new Float32Array(n), stiff = spec.stiff && new Float32Array(n);
  const v = { share: null, x: 0, y: 0, z: 0, a: 0, f: 0 };
  for (let i = 0; i < n; i++) {
    v.share = map.share.subarray(4 * i, 4 * i + 4);
    v.x = pos[3 * i]; v.y = pos[3 * i + 1]; v.z = pos[3 * i + 2];
    v.a = map.arm[i]; v.f = map.finger[i];
    field[i] = spec.field(v, map.L, options);
    if (spec.widen) widen[i] = spec.widen(v, map.L, options);
    if (stiff) stiff[i] = spec.stiff(v, map.L, options);
  }
  const result = { field, widen, stiff };
  map.fields.set(key, result);
  return result;
}

// Okraje pro tkaný lem (trims.js): vzdálenost každého vrcholu kůže od spodního okraje, výstřihu, manžety a přednice.
// U krku a na rukávech je lem užší, proto tam vzdálenost roste rychleji. Na stojatý límec se vejde celý.
// Rozparek a průramky lem nemají. Spodní okraj živůtku se šosy je schovaný, lem je až na nich.
const NARROWER = 0.7;
export function edgesOf(shape, g) {
  const map = cuttingMap(shape), { position0: pos } = shape.skin, { L } = map, n = pos.length / 3, out = new Float32Array(4 * n);
  const coat = g.item === 'coat', stand = g.collar === 'stand';
  const hem = SHELLS[g.item].tube?.(L, g) ? null : coat ? L.hip - 0.055 : g.item === 'tunic' ? L.hip - 0.09 : { crop: lerp(L.waist, L.chest, 0.4), waist: L.waist - 0.01, hip: L.crotch }[g.length];
  const end = coat ? L.wrist - 0.012 : sleeveEnd(L, g.sleeves), drop = coat ? 0.022 : g.item === 'tunic' ? 0.03 : 0.045;
  const v = { share: null, x: 0, y: 0, z: 0 };
  for (let i = 0; i < n; i++) {
    v.share = map.share.subarray(4 * i, 4 * i + 4);
    v.x = pos[3 * i]; v.y = pos[3 * i + 1]; v.z = pos[3 * i + 2];
    const part = by(v, { trunk: 1, arm: 2, leg: 3, head: 4 });
    out[4 * i] = part === 2 || hem == null ? FAR : v.y - hem;
    out[4 * i + 1] = part === 3 ? FAR : stand ? (STAND.height - standLevel(v, L)) * 2.7 : neckline(v, L, drop) / NARROWER;
    // V podpaží vrcholy patří víc k trupu. Lem na něj nesmí přetéct ani mít na přechodu zuby.
    out[4 * i + 2] = v.share[LIMB_ARM] && g.sleeves !== 'none' ? Math.max(0, (end - map.arm[i]) / NARROWER) + 0.25 * Math.max(0, v.share[TRUNK] - v.share[LIMB_ARM]) : FAR;
    out[4 * i + 3] = coat && g.closure === 'open' && v.z > L.neckZ + FRONT ? Math.abs(v.x) - 0.046 - Math.max(0, L.waist - v.y) * 0.2 : FAR;
  }
  return out;
}

const SIZES = { position: 3, restPosition: 3, uv: 2, skinIndex: 4, skinWeight: 4, joint: 4, jointAxis: 3, flesh: 3 };

// Tělo má na švech textury zdvojené vrcholy a lem má tři na jednom místě. Korekce kloubů vytlačuje látku po normále,
// takže všechny musí mít stejnou, jinak se látka v ohybu rozestoupí. Počítá se jen z vnějšího povrchu (prvních outer
// indexů). Vrcholy from až to (podrážka) si nechávají ostré hrany.
export function sewNormals(geometry, outer, from = Infinity, to = Infinity) {
  geometry.computeVertexNormals();
  const { position, restPosition, normal } = geometry.attributes, index = geometry.index.array, sums = new Map(), keys = [];
  for (let i = 0; i < position.count; i++) keys.push(i >= from && i < to ? null : [0, 1, 2].map((k) => Math.round(restPosition.getComponent(i, k) * 1e6)).join());
  const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
  for (let i = 0; i < outer; i += 3) {
    a.fromBufferAttribute(position, index[i]);
    b.fromBufferAttribute(position, index[i + 1]).sub(a);
    c.fromBufferAttribute(position, index[i + 2]).sub(a);
    b.cross(c);
    for (let j = 0; j < 3; j++) {
      const key = keys[index[i + j]];
      if (key === null) continue;
      if (!sums.has(key)) sums.set(key, new THREE.Vector3());
      sums.get(key).add(b);
    }
  }
  for (const n of sums.values()) n.normalize();
  keys.forEach((key, i) => { const n = sums.get(key); if (n?.lengthSq()) normal.setXYZ(i, n.x, n.y, n.z); });
  return geometry;
}

function finish(data, triangles) {
  const geometry = new THREE.BufferGeometry();
  for (const [key, values] of Object.entries(data)) {
    const Type = key === 'skinIndex' ? THREE.Uint16BufferAttribute : THREE.Float32BufferAttribute;
    geometry.setAttribute(key, new Type(values, SIZES[key]));
  }
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

// Vyřízne kus z povrchu těla podél nulové hladiny střihu a odsadí ho o gaps[vrchol] (m).
// lift: kolik z odsazení (m) vede vodorovně od osy těla místo po normále. binding převezme váhy kostí a korekce kloubů z průsečíku hrany.
export function cutShell(shape, field, gaps, smooth, index, binding, last = false, drapes = [], thickness = 0.0015, shoe = false, stiff = null, radiusUnder = null, lift = null, edges = null) {
  const { mesh, position0, position, normal } = shape.skin;
  const { share, arm, L } = cuttingMap(shape);
  const owner = [], nearest = [], part = [], under = []; // under: část těla kůže pod látkou (konec hrany uvnitř střihu)
  const attrs = mesh.geometry.attributes, trims = []; // trims: viz sewTrims
  const data = Object.fromEntries(Object.keys(SIZES).map((k) => [k, []]));
  const triangles = [], cache = new Map(), lining = new Map(), normals = [], soft = []; // soft: jak moc se smí uhladit
  const scale = shape.metrics.size, { centerZ } = landmarks(shape, true);
  const vertex = (a, b, t) => {
    const key = t === 0 ? a : t === 1 ? b : Math.min(a, b) + ':' + Math.max(a, b);
    if (cache.has(key)) return cache.get(key);
    const v = data.position.length / 3;
    cache.set(key, v);
    const mix = (attr) => new THREE.Vector3().fromBufferAttribute(attr, a).lerp(new THREE.Vector3().fromBufferAttribute(attr, b), t);
    const rest = new THREE.Vector3().fromArray(position0, a * 3).lerp(new THREE.Vector3().fromArray(position0, b * 3), t);
    const p = mix(position), n = mix(normal).normalize();
    const edge = Math.max(0, lerp(field[a], field[b], t));
    const hem = 1 - smoothstep(edge, 0.003, 0.011);
    if (edge < 1e-7) lining.set(v, null);
    const aside = lift ? lerp(lift[a], lift[b], t) * scale : 0;
    if (aside) {
      const z = p.z - centerZ, d = Math.hypot(p.x, z), k = aside * smoothstep(d, 0, 0.04 * scale) / (d || 1); // na ose není kam uhnout
      p.x += p.x * k;
      p.z += z * k;
    }
    p.addScaledVector(n, scale * (lerp(gaps[a], gaps[b], t) + hem * 0.0012) - aside);
    // Mělké sklady na vnitřních stranách kloubů. Na hraně se ztrácejí.
    const armAt = lerp(arm[a], arm[b], t);
    const sleeve = lerp(share[4*a+LIMB_ARM], share[4*b+LIMB_ARM], t);
    const knee = Math.exp(-(((rest.y - L.knee) / 0.051) ** 2)) * (1 - smoothstep(n.z, -0.5, 0.4));
    const elbow = Math.exp(-(((armAt - L.upper) / 0.045) ** 2)) * smoothstep(n.z, -0.4, 0.5);
    const phase = lerp(rest.y, armAt, sleeve) * (thickness > 0.0016 ? 150 : 220) + rest.x * 23;
    p.addScaledVector(n, scale * (1 - hem) * (0.0012 + 0.0012 * Math.sin(phase)) * lerp(knee, elbow, sleeve));
    normals.push(n);
    soft.push(stiff ? 1 - lerp(stiff[a], stiff[b], t) : 1);
    owner.push(t === 0 ? a : t === 1 ? b : -1);
    const near = t < 0.5 ? a : b;
    nearest.push(near);
    part.push(bodyPart(share, near));
    under.push(bodyPart(share, field[a] >= field[b] ? a : b));
    if (edges) {
      const [hemAt, neckAt, cuffAt, frontAt] = [0, 1, 2, 3].map((k) => Math.max(0, lerp(edges[4 * a + k], edges[4 * b + k], t))), cuff = rest.x > 0 ? RING.cuff : RING.otherCuff;
      trims.push(Math.min(hemAt, cuffAt), hemAt <= cuffAt ? RING.hem : cuff, frontAt, neckAt);
    }
    data.restPosition.push(...rest.toArray());
    data.position.push(...p.toArray());
    data.uv.push(rest.x + rest.z * 0.6, edge);
    const bind = binding(attrs, a, b, t);
    data.skinIndex.push(...bind.ids);
    data.skinWeight.push(...bind.weights);
    data.joint.push(...bind.joint);
    data.jointAxis.push(...new THREE.Vector3().fromBufferAttribute(attrs.jointAxis, bind.i).toArray());
    data.flesh.push(...mix(attrs.flesh).toArray());
    return v;
  };

  // Trojúhelník ořízneme rovinou nulové hodnoty střihu (Sutherland–Hodgman pro jednu hranici).
  const idx = index.array;
  for (let i = 0; i < idx.length; i += 3) {
    const corners = [idx[i], idx[i + 1], idx[i + 2]];
    if (corners.every((c) => field[c] < 0)) continue;
    const poly = [];
    for (let j = 0; j < 3; j++) {
      const u = corners[j], w = corners[(j + 1) % 3];
      const fu = field[u], fw = field[w];
      if (fu >= 0) poly.push(vertex(u, u, 0));
      if ((fu >= 0) !== (fw >= 0)) poly.push(vertex(u, w, fu / (fu - fw)));
    }
    for (let j = 2; j < poly.length; j++) triangles.push(poly[0], poly[j - 1], poly[j]);
  }

  // Látka nepadá do prohlubní: vrcholy pod spojnicí sousedů se posunou ven po normále.
  const points = new Map(), nodes = [];
  for (let i = 0; i < data.position.length; i += 3) {
    const key = data.restPosition.slice(i, i + 3).map((x) => Math.round(x * 1e6)).join(',');
    if (!points.has(key)) points.set(key, { p: new THREE.Vector3().fromArray(data.position, i), n: normals[i / 3], near: new Set(), part: part[i / 3], soft: soft[i / 3] });
    nodes.push(points.get(key));
  }
  for (let i = 0; i < triangles.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = nodes[triangles[i + j]], b = nodes[triangles[i + (j + 1) % 3]];
      a.near.add(b); b.near.add(a);
    }
  }
  const avg = new THREE.Vector3();
  if (last) shapeLast([...points.values()], landmarks(shape, true).ankle + 0.015);
  for (const spec of drapes) (spec.part === 'trunk' ? frontDrape : drape)([...points.values()], spec, shape);
  for (let pass = 0; pass < Math.round(smooth * 6); pass++) {
    for (const node of points.values()) {
      avg.set(0, 0, 0);
      for (const other of node.near) avg.add(other.p);
      avg.divideScalar(node.near.size || 1).sub(node.p);
      node.push = Math.max(0, avg.dot(node.n)) * 0.7 * node.soft;
    }
    for (const node of points.values()) node.p.addScaledVector(node.n, node.push);
  }
  // Pod převislým břichem míří normála dolů a odsazení po ní volné šosy pod kusem neobejme: dotáhne se vodorovně.
  if (radiusUnder) for (const { p, part } of points.values()) {
    const under = part !== 'arm' && radiusUnder(p);
    if (!under) continue;
    const need = under.r + (thickness + 0.003) * scale, d = Math.hypot(p.x, p.z - under.cz);
    if (d < need) { p.x *= need / d; p.z = under.cz + (p.z - under.cz) * need / d; }
  }
  // Zespodu převislého břicha vede odsazení od kůže až před sukni a lem by trčel dopředu. Kus tam splývá svisle:
  // nesmí být dál od osy těla než v průměru látka kousek nad ním. Sukně se pod něj složí sama.
  if (lift) {
    const hang = [...points.values()].filter(({ part }) => part !== 'arm').map((node) => ({ node, r: Math.hypot(node.p.x, node.p.z - centerZ), turn: Math.atan2(node.p.x, node.p.z - centerZ) }))
      .sort((a, b) => b.node.p.y - a.node.p.y);
    for (const one of hang) {
      const { p, n } = one.node, facing = smoothstep(-n.y, 0.05, 0.2);
      if (!facing) continue;
      let [sum, count] = [0, 0];
      for (const other of hang) {
        const up = (other.node.p.y - p.y) / scale;
        if (up < 0.02) break;
        const aside = Math.abs(other.turn - one.turn);
        if (up < 0.06 && Math.min(aside, 2 * Math.PI - aside) < 0.2) { sum += other.r; count++; }
      }
      const most = sum / count;
      if (!count || one.r <= most) continue;
      const r = lerp(one.r, most, facing);
      p.x *= r / one.r;
      p.z = centerZ + (p.z - centerZ) * r / one.r;
      one.r = r;
    }
  }
  // Podrážka neleží na žádném vrcholu kůže a vrstvy nad botou ji nemačkají. Souběžná pole musí ale růst s ní,
  // jinak by se lem přidaný níž posunul o počet vrcholů podrážky a vrcholy by se tlačily ke kůži jinde.
  if (shoe) addSoles(nodes, data, triangles, scale, (src) => {
    owner.push(-1);
    nearest.push(-1);
    under.push(under[src]);
  });
  nodes.forEach(({ p }, i) => p.toArray(data.position, 3 * i));
  // Lem sleduje hotový povrch včetně odsazení od spodního kusu.
  for (const v of lining.keys()) {
    const p = new THREE.Vector3().fromArray(data.position, 3 * v);
    lining.set(v, p.addScaledVector(normals[v], -thickness * scale));
  }
  // Skutečné odsazení od kůže (po uhlazení a splývání) pro vrstvy nad tímto kusem, v metrech.
  const offset = new Float32Array(position.count);
  const skinAt = new THREE.Vector3();
  nodes.forEach(({ p }, i) => {
    const a = owner[i];
    if (a < 0) return;
    skinAt.fromBufferAttribute(position, a);
    // Vzdálenost, ne průmět na normálu: splývající látka se odsouvá vodorovně.
    offset[a] = Math.max(offset[a], p.distanceTo(skinAt) / scale);
  });

  // Přehnutý lem uzavírá mezeru mezi látkou a kůží.
  const inner = new Map(), rim = new Map(), surfaceCount = data.position.length / 3;
  for (const [v, p] of lining) {
    rim.set(v, data.position.length / 3);
    inner.set(v, rim.get(v) + 1);
    for (const [name, values] of Object.entries(data)) {
      const size = SIZES[name];
      values.push(...values.slice(v * size, (v + 1) * size));
      values.push(...(name === 'position' ? p.toArray() : values.slice(v * size, (v + 1) * size)));
    }
    under.push(under[v], under[v]);
    if (edges) trims.push(...trims.slice(4 * v, 4 * v + 4), ...trims.slice(4 * v, 4 * v + 4));
    owner.push(owner[v], owner[v]); // lem patří ke stejnému vrcholu kůže
    nearest.push(nearest[v], nearest[v]);
  }
  const outerCount = triangles.length;
  for (let i = 0; i < outerCount; i += 3) for (let j = 0; j < 3; j++) {
    const a = triangles[i + j], b = triangles[i + (j + 1) % 3];
    if (inner.has(a) && inner.has(b)) triangles.push(rim.get(b), rim.get(a), inner.get(a), rim.get(b), inner.get(a), inner.get(b));
  }
  const geometry = sewNormals(finish(data, triangles), outerCount, nodes.length, surfaceCount);
  geometry.userData.part = under;
  geometry.userData.edges = trims;
  return { geometry, offset, owner, nearest };
}

// Splývání předku trupu: výšková mapa (sloupec x, výška y) → jak daleko vpředu látka je. Pod startem látka
// neustupuje dozadu rychleji než o slope na metr, takže visí z hrudi přes pas a břicho. Záda se nemění.
function frontDrape(nodes, { start, slope, bottom, tuck = -Infinity }) {
  const SLICE = 0.012, COLUMN = 0.01;
  // Vpředu je bod, jehož normála míří vodorovně dopředu – i spodek břicha, který se dívá dolů.
  const facing = (n) => n.n.z / (Math.hypot(n.n.x, n.n.z) || 1);
  const front = nodes.filter((n) => (n.part === 'trunk' || n.part === 'leg') && facing(n) > 0.2 && n.p.y < start + 0.2 && n.p.y > bottom);
  if (!front.length) return;
  const yTop = Math.max(...front.map((n) => n.p.y));
  const xs = front.map((n) => n.p.x), x0 = Math.min(...xs);
  const K = Math.ceil((yTop - bottom) / SLICE) + 2, C = Math.ceil((Math.max(...xs) - x0) / COLUMN) + 2;
  const Z = Array.from({ length: K }, () => new Float32Array(C).fill(-Infinity));
  const cell = (n) => [(yTop - n.p.y) / SLICE, (n.p.x - x0) / COLUMN];
  for (const n of front) {
    const [k, c] = cell(n).map(Math.round);
    Z[k][c] = Math.max(Z[k][c], n.p.z);
  }
  for (const row of Z) {
    // Mezery (třeba mezi stehny) doplní sousední sloupce lineárně.
    const full = [...row.keys()].filter((c) => row[c] > -Infinity);
    if (!full.length) continue;
    for (let c = 0; c < C; c++) if (row[c] === -Infinity) {
      const l = full.findLast((j) => j < c), r = full.find((j) => j > c);
      row[c] = l === undefined ? row[r] : r === undefined ? row[l] : lerp(row[l], row[r], (c - l) / (r - l));
    }
  }
  for (let k = 1; k < K; k++) {
    if (yTop - k * SLICE >= start) continue;
    for (let c = 0; c < C; c++) if (Z[k - 1][c] > -Infinity) Z[k][c] = Math.max(Z[k][c], Z[k - 1][c] - slope * SLICE);
  }
  // Napnutá látka: každý vodorovný řádek předku je vypouklý (přes obě prsa vede rovně, ne do žlábku mezi nimi).
  for (const row of Z) {
    const pts = [...row.keys()].filter((c) => row[c] > -Infinity).map((c) => [c, row[c]]);
    if (pts.length < 3) continue;
    const hull = [];
    for (const p of pts) {
      while (hull.length >= 2 && cross2(hull[hull.length - 2], hull[hull.length - 1], p) >= 0) hull.pop();
      hull.push(p);
    }
    for (let j = 0; j < hull.length - 1; j++) {
      const [c0, z0] = hull[j], [c1, z1] = hull[j + 1];
      for (let c = c0; c <= c1; c++) row[c] = Math.max(row[c], lerp(z0, z1, (c - c0) / ((c1 - c0) || 1)));
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    const copy = Z.map((row) => row.slice());
    for (let k = 1; k < K - 1; k++) for (let c = 1; c < C - 1; c++) {
      const near = [copy[k - 1][c], copy[k + 1][c], copy[k][c - 1], copy[k][c + 1]];
      if (near.some((z) => z === -Infinity)) continue;
      Z[k][c] = Math.max(copy[k][c], (near.reduce((a, b) => a + b) + 2 * copy[k][c]) / 6);
    }
  }
  const shift = new Map();
  for (const n of front) {
    const [k, c] = cell(n);
    const k0 = clamp(Math.floor(k), 0, K - 1), c0 = clamp(Math.floor(c), 0, C - 1);
    const k1 = Math.min(K - 1, k0 + 1), c1 = Math.min(C - 1, c0 + 1), tk = clamp(k - k0, 0, 1), tc = clamp(c - c0, 0, 1);
    const want = lerp(lerp(Z[k0][c0], Z[k0][c1], tc), lerp(Z[k1][c0], Z[k1][c1], tc), tk);
    if (!(want > n.p.z)) continue;
    // Plně jen na přímém předku, k bokům se splývání vytrácí; nad startem náběh.
    // Košile zastrčená do sukně se v pase stahuje k tělu.
    const weight = smoothstep(facing(n), 0.05, 0.75) * smoothstep(start + 0.06 - n.p.y, 0, 0.08) * smoothstep(n.p.y, tuck, tuck + 0.12);
    shift.set(n, (want - n.p.z) * weight);
  }
  // Posun se po síti rozmaže, aby přední panel přecházel do boků plynule, bez hran. Látka jde jen dopředu.
  let current = shift;
  for (let pass = 0; pass < 12; pass++) {
    const next = new Map();
    for (const n of current.keys()) {
      let sum = 0;
      for (const o of n.near) sum += current.get(o) ?? 0;
      next.set(n, 0.5 * current.get(n) + 0.5 * sum / (n.near.size || 1));
    }
    current = next;
  }
  for (const [n, dz] of current) n.p.z += Math.max(dz, 0.6 * shift.get(n));
}

// Splývání látky: tělo (nebo každá noha zvlášť) se rozřeže na vodorovné plátky, každý se obalí konvexním
// obrysem a pod výškou start už obrys nesmí být menší než o plátek výš (zmenšený o slope na metr výšky).
// Látka tak visí přes prohlubně jako skutečná, flare ji ke spodnímu okraji rozšíří.
const cross2 = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
export function hullOf(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (src) => {
    const out = [];
    for (const p of src) {
      while (out.length >= 2 && cross2(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half([...pts].reverse())];
}
function drape(nodes, { part, start, slope, flare, bottom, straight = false }, shape) {
  const SLICE = 0.012, B = 32;
  const at = (name) => { const b = shape.byName.get(name); return b.next ?? b.pos; };
  // Osa: trup kolem svislice pánve, noha kolem spojnice kyčel–koleno–kotník.
  const axis = (side) => {
    if (!side) { const c = at('pelvis'); return () => [0, c.z]; }
    const s = side * Math.sign(at('thigh_l').x) > 0 ? '_l' : '_r';
    const pts = ['thigh', 'calf', 'foot'].map((n) => at(n + s));
    return (y) => {
      const [a, b] = y > pts[1].y ? [pts[0], pts[1]] : [pts[1], pts[2]];
      const t = clamp((y - a.y) / ((b.y - a.y) || 1), 0, 1);
      return [lerp(a.x, b.x, t), lerp(a.z, b.z, t)];
    };
  };
  const groups = new Map();
  for (const node of nodes) {
    // Trup bere i horní okraj stehen, jinak by se lem košile mezi trupem a stehnem roztrhl do klínu.
    if ((node.part !== part && !(part === 'trunk' && node.part === 'leg')) || node.p.y > start + 0.2 || node.p.y < bottom) continue;
    const side = part === 'leg' ? Math.sign(node.p.x) : 0;
    if (!groups.has(side)) groups.set(side, []);
    groups.get(side).push(node);
  }
  for (const [side, list] of groups) {
    const yTop = Math.max(...list.map((n) => n.p.y)), yLow = Math.min(...list.map((n) => n.p.y));
    const K = Math.max(2, Math.ceil((yTop - yLow) / SLICE) + 1);
    let centre = axis(side);
    if (!side) {
      // Osa trupu v každé výšce uprostřed mezi předkem a zády (u hrudi leží pánev skoro na zádech).
      const lo = new Float32Array(K).fill(Infinity), hi = new Float32Array(K).fill(-Infinity);
      for (const node of list) {
        const k = Math.round((yTop - node.p.y) / SLICE);
        if (Math.abs(node.p.x) > 0.06) continue;
        lo[k] = Math.min(lo[k], node.p.z); hi[k] = Math.max(hi[k], node.p.z);
      }
      let mid = Array.from(lo, (l, k) => (l < hi[k] ? (l + hi[k]) / 2 : NaN));
      const known = mid.map((m, k) => (Number.isNaN(m) ? -1 : k)).filter((k) => k >= 0);
      if (known.length) {
        mid = mid.map((m, k) => {
          if (!Number.isNaN(m)) return m;
          const a = known.findLast((j) => j < k) ?? known[0], b = known.find((j) => j > k) ?? known.at(-1);
          return a === b ? mid[a] : lerp(mid[a], mid[b], (k - a) / (b - a));
        });
        for (let pass = 0; pass < 4; pass++) mid = mid.map((m, k) => (mid[Math.max(0, k - 1)] + 2 * m + mid[Math.min(K - 1, k + 1)]) / 4);
        centre = (y) => {
          const q = clamp((yTop - y) / SLICE, 0, K - 1), k = Math.floor(q);
          return [0, lerp(mid[k], mid[Math.min(K - 1, k + 1)], q - k)];
        };
      }
    }
    const R = Array.from({ length: K }, () => new Float32Array(B).fill(-1));
    const polar = (node) => {
      const [cx, cz] = centre(node.p.y);
      const dx = node.p.x - cx, dz = node.p.z - cz;
      return { cx, cz, dx, dz, r: Math.hypot(dx, dz), a: ((Math.atan2(dx, dz) / (2 * Math.PI) + 1) % 1) * B, k: (yTop - node.p.y) / SLICE };
    };
    // Poloměr látky v mřížce výška × úhel: nejvzdálenější bod buňky.
    for (const node of list) {
      const q = polar(node);
      const k = Math.round(q.k), b = Math.round(q.a) % B;
      R[k][b] = Math.max(R[k][b], q.r);
    }
    // Prázdné buňky se doplní lineárně mezi nejbližšími plnými po obvodu (ne maximem, to by boky přeneslo na záda).
    for (const row of R) {
      const full = [...row.keys()].filter((b) => row[b] >= 0);
      if (!full.length) { row.fill(0); continue; }
      for (let b = 0; b < B; b++) {
        if (row[b] >= 0) continue;
        let l = b, r = b, dl = 0, dr = 0;
        while (row[l] < 0) { l = (l + B - 1) % B; dl++; }
        while (row[r] < 0) { r = (r + 1) % B; dr++; }
        row[b] = (row[l] * dr + row[r] * dl) / (dl + dr);
      }
    }
    for (let k = 1; k < K; k++) {
      const y = yTop - k * SLICE;
      if (y >= start) continue;
      for (let b = 0; b < B; b++) {
        // Trup visí jen vpředu (z hrudi přes pas a břicho); vzadu a na bocích látka sleduje záda.
        const front = part === 'trunk' ? smoothstep(Math.cos(b / B * 2 * Math.PI), 0.25, 0.7) : 1;
        if (front > 0) R[k][b] = Math.max(R[k][b], lerp(R[k][b], R[k - 1][b] - slope * SLICE, front));
      }
    }
    // Rovná nohavice: pod startem válec široký jako nejširší místo (kalhoty přes boty nedělají zvon).
    if (straight) {
      const widest = new Float32Array(B);
      for (let k = 0; k < K; k++) if (yTop - k * SLICE < start) for (let b = 0; b < B; b++) widest[b] = Math.max(widest[b], R[k][b]);
      for (let k = 0; k < K; k++) if (yTop - k * SLICE < start) R[k].set(widest);
    }
    // Uhlazení mřížky, ať povrch nemá schody (jen směrem ven).
    for (let pass = 0; pass < 4; pass++) {
      const copy = R.map((row) => row.slice());
      for (let k = 0; k < K; k++) for (let b = 0; b < B; b++) {
        const up = copy[Math.max(0, k - 1)][b], down = copy[Math.min(K - 1, k + 1)][b];
        const avg = (up + down + copy[k][(b + 1) % B] + copy[k][(b + B - 1) % B] + 2 * copy[k][b]) / 6;
        R[k][b] = Math.max(copy[k][b], avg);
      }
    }
    for (const node of list) {
      const q = polar(node);
      if (q.r < 1e-6) continue;
      const k0 = clamp(Math.floor(q.k), 0, K - 1), k1 = Math.min(K - 1, k0 + 1), tk = clamp(q.k - k0, 0, 1);
      const b0 = Math.floor(q.a) % B, b1 = (b0 + 1) % B, tb = q.a - Math.floor(q.a);
      let want = lerp(lerp(R[k0][b0], R[k0][b1], tb), lerp(R[k1][b0], R[k1][b1], tb), tk);
      // Nad startem jen přemostění prohlubní; plynulý náběh do splývání.
      const below = smoothstep(start + 0.05 - node.p.y, 0, 0.1);
      want = lerp(q.r, Math.max(q.r, want), Math.max(below, 0.5));
      // Trup splývá jen vpředu; záda a boky drží tvar slupky.
      if (part === 'trunk') want = lerp(q.r, want, smoothstep(Math.cos(q.a / B * 2 * Math.PI), 0.25, 0.7));
      if (node.p.y < start) want += flare * ((start - node.p.y) / Math.max(0.05, start - bottom)) ** 1.4;
      if (want > q.r) { node.p.x = q.cx + q.dx / q.r * want; node.p.z = q.cz + q.dz / q.r * want; }
    }
  }
}

// Bota stojí na kopytu: chodidlo se rozřeže napříč na plátky a každý plátek se obalí konvexním obrysem.
// Zmizí tak prsty i prohlubně, podrážka je rovná. Nad kotníkem zůstává tvar nohy.
// Obrys kopyta je společný podešvi a svršku. Podpatek a přední nášlap
// mají vlastní dolní plochy, takže mezi nimi při pohledu ze strany zbude klenba.
function addSoles(nodes, data, triangles, scale, added) {
  for (const sign of [-1, 1]) {
    const footprint = [];
    nodes.forEach(({ p }, i) => {
      if (p.x * sign > 0 && p.y < 0.036 * scale) footprint.push([p.x, p.z, i]);
    });
    if (footprint.length < 3) continue;
    const min = Math.min(...footprint.map(p => p[1]));
    const max = Math.max(...footprint.map(p => p[1]));
    const zAt = t => lerp(min, max, t);
    for (const [, z, i] of footprint) {
      const p = nodes[i].p;
      const toe = smoothstep(z, zAt(0.82), max);
      p.y = Math.max(p.y, scale * (0.012 + 0.005 * toe));
    }
    const slab = (points, bottom, top) => {
      const outline = hullOf(points);
      if (outline.length < 3) return;
      const start = data.position.length / 3, n = outline.length;
      const cx = outline.reduce((sum, p) => sum + p[0], 0) / n;
      for (const y of [bottom, top]) for (const [x, z, src] of outline) {
        const lift = smoothstep(z, zAt(0.82), max) * 0.005;
        data.position.push(cx + (x - cx) * 1.035, scale * (y + lift), z);
        data.restPosition.push(x, y * 0.6, z);
        data.uv.push(z, y);
        for (const key of ['skinIndex', 'skinWeight', 'joint', 'jointAxis', 'flesh']) {
          const size = SIZES[key];
          data[key].push(...data[key].slice(src * size, (src + 1) * size));
        }
        added(src);
      }
      for (let i = 0; i < n; i++) {
        const a = start + i, b = start + (i + 1) % n;
        triangles.push(a, a + n, b, b, a + n, b + n);
        if (i > 0 && i < n - 1) triangles.push(start, a, b, start + n, b + n, a + n);
      }
    };
    slab(footprint, 0.007, 0.015);
    slab(footprint.filter(p => p[1] < zAt(0.34)), 0, 0.0075);
    slab(footprint.filter(p => p[1] > zAt(0.55)), 0, 0.0075);
  }
}

function shapeLast(nodes, ankle) {
  const SLICE = 0.006;
  const bins = new Map();
  for (const node of nodes) {
    if (node.p.y > ankle) continue;
    const key = `${Math.sign(node.p.x)}:${Math.round(node.p.z / SLICE)}`;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(node);
  }
  for (const list of bins.values()) {
    if (list.length < 3) continue;
    const hull = hullOf(list.map(n => [n.p.x, n.p.y]));
    if (hull.length < 3) continue;
    const cx = hull.reduce((s, p) => s + p[0], 0) / hull.length, cy = hull.reduce((s, p) => s + p[1], 0) / hull.length;
    for (const node of list) {
      // Paprsek ze středu plátku přes bod: kde opustí obrys, tam bod posuneme.
      const dx = node.p.x - cx, dy = node.p.y - cy;
      let far = 0;
      for (let j = 0; j < hull.length; j++) {
        const [ax, ay] = hull[j], [bx, by] = hull[(j + 1) % hull.length];
        const ex = bx - ax, ey = by - ay;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-12) continue;
        const t = ((ax - cx) * ey - (ay - cy) * ex) / den;
        const u = ((ax - cx) * dy - (ay - cy) * dx) / den;
        if (t > 0 && u >= 0 && u <= 1) far = Math.max(far, t);
      }
      // Kotník přechází do kopyta plynule.
      const blend = smoothstep(ankle - node.p.y, 0, 0.03);
      if (far > 1) { node.p.x = lerp(node.p.x, cx + dx * far, blend); node.p.y = lerp(node.p.y, cy + dy * far, blend); }
    }
  }
}

// Sukně a šosy tuniky: trubice kolem obou nohou. Obrys se v každé výšce změří na těle (i s oblečením pod ní)
// a směrem dolů se jen rozšiřuje. Horní okraj se drží pánve, spodek se dělí mezi stehna.
// Řez hotovým živůtkem. První prstenec šosů se schová těsně pod jeho povrch.
export function seamRadii(geometry, y, z, count, angles) {
  return sectionRadii(geometry.attributes.position, geometry.index, y, z, count, false, undefined, angles);
}

// Úhel, ve kterém ve výšce y začíná kraj rozepnutého živůtku.
function seamEdge({ attributes: { position: p }, index }, y, z) {
  let edge = Math.PI;
  for (let i = 0; i < index.count; i++) {
    const a = index.getX(i), b = index.getX(i % 3 === 2 ? i - 2 : i + 1), ya = p.getY(a), yb = p.getY(b);
    if ((ya < y) === (yb < y)) continue;
    const t = (y - ya) / (yb - ya);
    edge = Math.min(edge, Math.abs(Math.atan2(lerp(p.getX(a), p.getX(b), t), lerp(p.getZ(a), p.getZ(b), t) - z)));
  }
  return edge;
}

function sectionRadii(position, index, y, z, count, outer = false, include, angles) {
  const ids = index.array;
  const ray = new THREE.Ray(new THREE.Vector3(0, y, z));
  const result = new Float32Array(count);
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone(), hit = a.clone();
  for (let i = 0; i < ids.length; i += 3) {
    a.fromBufferAttribute(position, ids[i]);
    b.fromBufferAttribute(position, ids[i + 1]);
    c.fromBufferAttribute(position, ids[i + 2]);
    if (y < Math.min(a.y, b.y, c.y) || y > Math.max(a.y, b.y, c.y)) continue;
    if (include && !(include(ids[i]) && include(ids[i + 1]) && include(ids[i + 2]))) continue;
    for (let j = 0; j < count; j++) {
      // Nepatrné pootočení: paprsek přesně středem zad by šel po hraně souměrné sítě a minul oba trojúhelníky.
      const t = angles ? angles[j] : j * 2 * Math.PI / count + 1e-4;
      ray.direction.set(Math.sin(t), 0, Math.cos(t));
      if (ray.intersectTriangle(a, b, c, false, hit)) {
        const d = ray.origin.distanceTo(hit);
        if (!result[j] || (outer ? d > result[j] : d < result[j])) result[j] = d;
      }
    }
  }
  return result;
}

export function waistRadii(shape, y, z, count, layers) {
  const { share } = cuttingMap(shape);
  const { position, index } = shape.skin;
  const outsideArm = i => share[4 * i + LIMB_ARM] < 0.5;
  const profile = sectionRadii(position, index, y, z, count, true, outsideArm);
  for (const mesh of layers) {
    const { attributes, userData } = mesh.geometry;
    // Šosy se za pohybu deformují a slupky se mohou splácnout. Střih měříme v klidovém tvaru.
    const position = mesh.cloth ? mesh.cloth.sewn ?? attributes.restPosition
      : userData.loose ? new THREE.BufferAttribute(userData.loose, 3) : attributes.position;
    const outsideSleeve = userData.part && (i => userData.part[i] !== 'arm');
    const layer = sectionRadii(position, mesh.fullIndex, y, z, count, true, outsideSleeve);
    for (let i = 0; i < count; i++) profile[i] = Math.max(profile[i], layer[i]);
  }
  return profile;
}

export function skirtTube(shape, spec, under, options = {}, binding = null, bodice = null, layers = []) {
  const { mesh, position: posAttr } = shape.skin;
  const pos = posAttr.array;
  const map = cuttingMap(shape);
  const L = landmarks(shape, true);
  // seat: kam pod pas (m) šosy kopírují živůtek, pod ním splývají. reserve: vůle nad spodní vrstvou, settle: na jaké délce šosy přejdou ze švu živůtku do volného pádu (m)
  const { top, bottom, flare, gap, reserve = 0.012, settle = 0.06, seat = 0 } = spec(L, options);
  const scale = shape.metrics.size;
  const M = options.segments ?? 48, N = Math.max(12, Math.round((top - bottom) / (options.rowStep ?? 0.02 * 48 / M)) + 1); // prstenec po 2 cm
  const open = options.closure === 'open';
  const cz = L.centerZ;
  const seam = bodice && seamRadii(bodice, top, cz, M);
  const heights = Array.from({ length: N }, (_, k) => lerp(top, bottom, k / (N - 1)));
  const seats = bodice && seat ? heights.filter((y) => y > L.waist - seat * scale).length : 0;
  // Rozepnuté šosy začínají přesně na krajích živůtku a dolů se zvolna rozevírají.
  const slits = heights.map((y, k) => (!open ? 0 : seats ? seamEdge(bodice, heights[Math.min(k, seats - 1)], cz) + 0.15 * Math.max(0, k - seats + 1) / N : 0.32 + 0.19 * k / (N - 1)));
  const around = (k, m) => slits[k] + (m / M) * (2 * Math.PI - 2 * slits[k]);
  const seated = heights.slice(0, seats).map((y, k) => {
    const r = seamRadii(bodice, y, cz, M + 1, Array.from({ length: M + 1 }, (_, m) => around(k, m)));
    // Paprsek přesně podél kraje látku mine, platí pro něj soused.
    for (let pass = 0; pass < 3; pass++) for (let m = 0; m <= M; m++) if (!r[m]) r[m] = r[m + 1] || r[m - 1] || 0;
    return r;
  });
  const radius = heights.map(() => new Float32Array(M));
  const step = (top - bottom) / (N - 1);
  for (let i = 0; i < pos.length / 3; i++) {
    if (map.share[4 * i + LIMB_ARM] > 0.3 || map.share[4 * i + HEAD] > 0.3) continue;
    const y = pos[3 * i + 1];
    if (y > top + step / 2 || y < bottom - step / 2) continue;
    const x = pos[3 * i], z = pos[3 * i + 2] - cz;
    const r = Math.hypot(x, z) + under[i] * scale;
    const bin = ((Math.round(Math.atan2(x, z) / (2 * Math.PI) * M) % M) + M) % M;
    // Každý vrchol patří k nejbližšímu prstenci: pas nepřevezme šířku boků.
    const k = Math.round((top - y) / step);
    if (k >= 0 && k < N) radius[k][bin] = Math.max(radius[k][bin], r);
  }
  const lowest = settle !== 0.06 && !seat ? [] : null; // povrch vrstvy pod šosy; splývavé šosy si odstup najdou při ušití
  for (let k = 0; k < N; k++) {
    const r = radius[k];
    // Prázdné směry (mezi nohama) doplní sousedé, pak se obrys vyklene jako napnutá látka.
    for (let pass = 0; pass < M && r.some((v) => !v); pass++) {
      const copy = r.slice();
      for (let m = 0; m < M; m++) if (!copy[m]) r[m] = Math.max(copy[(m + 1) % M], copy[(m + M - 1) % M]);
    }
    for (let pass = 0; pass < 6; pass++) for (let m = 0; m < M; m++) {
      r[m] = Math.max(r[m], 0.5 * (r[(m + 1) % M] + r[(m + M - 1) % M]) * 1.002);
    }
    lowest?.push(r.slice());
    if (k) for (let m = 0; m < M; m++) r[m] = Math.max(r[m], radius[k - 1][m]);
  }
  // Svisle bez vlnek: prohlubně mezi prstenci se vyplní (jen ven), boky přecházejí do pádu plynule.
  for (let pass = 0; pass < 10; pass++) for (let k = 1; k < N - 1; k++) for (let m = 0; m < M; m++) {
    radius[k][m] = Math.max(radius[k][m], 0.5 * (radius[k - 1][m] + radius[k + 1][m]));
  }
  for (const r of radius) for (let m = 0; m < M; m++) r[m] += (reserve + 0.005 * Math.max(0, shape.params.fat)) * scale; // rezerva nad košilí
  const skeleton = mesh.skeleton.bones;
  const bone = (name) => Math.max(0, skeleton.findIndex((b) => b.name === name));
  const [pelvis, thighL, thighR, calfL, calfR] = ['pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r'].map(bone);
  // Nahoře přebírají šosy váhy z nejbližšího místa těla (jdou s kyčlí a stehnem), dole se dělí mezi stehna.
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const near = [];
  for (let i = 0; i < pos.length / 3; i++) {
    if (map.share[4 * i + LIMB_ARM] > 0.3 || map.share[4 * i + HEAD] > 0.3) continue;
    if (pos[3 * i + 1] < bottom - 0.05 || pos[3 * i + 1] > top + 0.08) continue;
    near.push(i);
  }
  const nearest = (x, y, z) => {
    let best = -1, d = Infinity;
    for (const i of near) {
      const e = (pos[3 * i] - x) ** 2 + (pos[3 * i + 1] - y) ** 2 + (pos[3 * i + 2] - z) ** 2;
      if (e < d) { d = e; best = i; }
    }
    return best;
  };
  const data = Object.fromEntries(Object.keys(SIZES).map((k) => [k, []]));
  // Sukně kopíruje tělo i spodní vrstvy až ke kyčlím. Šířka střihu se projeví až pod nimi.
  const skirt = options.item === 'skirt';
  const fullness = Math.max(shape.params.fat, shape.params.belly, shape.params.hips);
  // Plnější břicho potřebuje u pasu vůli pro hluboký dřep.
  const waistFit = skirt ? 1 - smoothstep(fullness, 0.4, 0.95) : 0;
  const release = Math.min(N - 1, Math.ceil((top - L.crotch) / step));
  const folds = (angle, down) => Math.sin(angle * 9 + down * 1.4) + 0.35 * Math.cos(angle * 5 - down * 3);
  const ease = (down, fold) => scale * (gap * smoothstep(down, 0, 0.25) + flare * down ** 1.6
    + down * (0.004 + flare * 0.04) * fold);
  const outer = heights.map(() => new Float32Array(M));
  for (let k = 0; k < N; k++) {
    const down = k / (N - 1);
    const depth = (top - heights[k]) / scale;
    const fit = skirt ? lerp(waistFit, 1, smoothstep(depth, 0.04, 0.10)) : 0;
    const sideFit = smoothstep(heights[k] - L.crotch, -0.085 * scale, 0.025 * scale);
    const followBody = seam ? 1 : lerp(waistFit, 1, smoothstep(depth, 0, 0.07));
    const waist = fit && sideFit && waistRadii(shape, heights[k], cz, M, layers);
    const bodyFront = 1 - smoothstep(down, 0.1, 0.65);
    // Vzadu jde sukně s hýžděmi až pod rozkrok (v dřepu se hýždě roztáhnou dozadu).
    const bodyBack = Math.max(bodyFront, 1 - smoothstep(L.crotch - heights[k], 0.04, 0.2));
    for (let m = 0; m <= M; m++) {
      const angle = around(k, m);
      const bin = Math.round(angle * M / (2*Math.PI)) % M;
      const body = lerp(bodyFront, bodyBack, smoothstep(-Math.cos(angle), 0, 0.6)) * followBody;
      // Pod kolenem jde sukně s lýtky: v dřepu lem zůstane dole u kotníků a látka vede přes kolena.
      const shin = smoothstep(L.knee + 0.04 - heights[k], 0, 0.14);
      const leg = lerp(smoothstep(down, 0, 0.6) * (0.55 + 0.4 * Math.abs(Math.cos(angle))), 1, shin);
      const fold = folds(angle, down);
      let r = radius[k][bin] + ease(down, fold);
      if (waist?.[bin]) {
        // Na bocích látka přiléhá níž než mezi stehny.
        const side = smoothstep(Math.abs(Math.sin(angle)), 0.65, 0.95);
        const contact = fit * lerp(smoothstep(heights[k], L.crotch, L.hip), sideFit, side);
        const fitted = waist[bin] + scale * lerp(0.011, 0.006, smoothstep(depth, 0.02, 0.08));
        r = lerp(r, fitted, contact);
      }
      // Z břicha látka padá k přednímu okraji sukně bez prohlubně pod pasem.
      if (skirt && k > 1 && k < release) {
        const front = smoothstep(Math.cos(angle), 0.25, 0.85);
        const fall = (k - 1) / (release - 1);
        const at = release / (N - 1);
        const end = radius[release][bin] + ease(at, folds(angle, at));
        const line = lerp(outer[1][bin], end, fall);
        r = lerp(r, Math.max(r, line), front);
      }
      if (seam?.[bin]) r = lerp(seam[bin] - 0.001 * scale, r, smoothstep(top - heights[k], 0, settle * scale));
      // Horní okraj je kousek uvnitř živůtku, další řady těsně nad ním.
      if (seated[k]?.[m]) r = seated[k][m] + scale * (k ? 0.0025 : -0.001);
      if (lowest) r = Math.max(r, lowest[k][bin] + 0.001 * scale);
      const p = [Math.sin(angle) * r, heights[k] + 0.0025 * scale * fold * down ** 3, cz + Math.cos(angle) * r];
      outer[k][bin] = r;
      const left = smoothstep(Math.sin(angle) * L.side, -0.45, 0.45);
      const weights = new Map([[pelvis, (1 - leg) * (1 - body)]]);
      const add = (id, w) => weights.set(id, (weights.get(id) ?? 0) + w);
      add(thighL, leg * left * (1 - body) * (1 - shin));
      add(thighR, leg * (1 - left) * (1 - body) * (1 - shin));
      add(calfL, leg * left * (1 - body) * shin);
      add(calfR, leg * (1 - left) * (1 - body) * shin);
      const source = body > 0 ? nearest(...p) : -1;
      if (source >= 0) for (let j = 0; j < 4; j++) add(skinIndex.getComponent(source, j), skinWeight.getComponent(source, j) * body);
      const top4 = [...weights].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = top4.reduce((t, [, w]) => t + w, 0);
      while (top4.length < 4) top4.push([0, 0]);
      data.position.push(...p);
      data.restPosition.push(...p);
      data.uv.push(angle * r, Math.min(heights[k] - bottom, top - heights[k]));
      if (binding && source >= 0 && body > 0.999) {
        // Plně s tělem: i korekce kloubů (hýždě v dřepu) stejné jako kůže pod sukní.
        const bind = binding(mesh.geometry.attributes, source, source, 0);
        data.skinIndex.push(...bind.ids);
        data.skinWeight.push(...bind.weights);
        data.joint.push(...bind.joint);
        data.jointAxis.push(...[0, 1, 2].map((c) => mesh.geometry.attributes.jointAxis.getComponent(source, c)));
        data.flesh.push(...[0, 1, 2].map((c) => mesh.geometry.attributes.flesh.getComponent(source, c)));
      } else {
        data.skinIndex.push(...top4.map(([id]) => id));
        data.skinWeight.push(...top4.map(([, w]) => w / sum));
        data.joint.push(0, 0, 0, 0);
        data.jointAxis.push(0, 1, 0);
        data.flesh.push(0, 0, 0);
      }
    }
  }
  const triangles = [];
  for (let k = 0; k < N - 1; k++) for (let m = 0; m < M; m++) {
    const a = k * (M + 1) + m, b = a + 1, c = a + M + 1, d = c + 1;
    triangles.push(a, c, b, b, c, d);
  }
  // Tloušťka pro další vrstvy: jak daleko od těla trubice v daném místě je (v metrech před měřítkem).
  // Mezi prstenci a úhly se bere ten vzdálenější soused, aby vnější vrstva sukni nikde neprotnula.
  const radiusAt = (x, y, z) => {
    const ring = (top - y) / step, turn = Math.atan2(x, z) / (2 * Math.PI) * M;
    let r = 0;
    for (const k of [Math.floor(ring), Math.ceil(ring)]) for (const b of [Math.floor(turn), Math.ceil(turn)]) {
      r = Math.max(r, outer[clamp(k, 0, N - 1)][((b % M) + M) % M]);
    }
    return r;
  };
  const thickness = new Float32Array(pos.length / 3);
  for (const i of near) {
    const y = pos[3 * i + 1];
    if (y > top + 0.025 || y < bottom) continue; // nad okraj kousek přesahuje, aby ho další vrstva překryla
    const x = pos[3 * i], z = pos[3 * i + 2] - cz, r = radiusAt(x, y, z);
    thickness[i] = Math.max(0, (r - Math.hypot(x, z)) / scale) + 0.005;
  }
  const radiusHere = (p) => (p.y > top || p.y < bottom ? null : { r: radiusAt(p.x, p.y, p.z - cz), cz });
  return { geometry: finish(data, triangles), thickness, radius: radiusHere, grid: { M, N, open, full: skirt, seated: seats } };
}

export { SIZES };
