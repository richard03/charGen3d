import * as THREE from 'three';
import { oldness, youth } from '../body/age.js';

const { clamp, lerp, smoothstep: step } = THREE.MathUtils;
export const EAR_POINT_SCALE = 0.4;
/** Zkouška: ženský obličej podle větve Codex. Platí od nejbližšího přepočtu tvaru, přepíná se v Nastavení. */
export const FACE_TRIAL = { codex: false };

/**
 * Rysy obličeje po částech: [klíč, popisek, nápověda, minimum, maximum]. Každý parametr je v rozsahu −1 až 1, 0 = původní model.
 * words jsou slova nabízená v panelu, more další tvary, které umí použít popis postavy.
 * @type {{ title: string, words: string[], more?: string[], params: import('../types.js').ParamRow[] }[]}
 */
export const FACE = [
  { title: 'Tvar hlavy', words: ['průměrný obličej', 'kulatý obličej', 'oválný obličej', 'protáhlý obličej', 'hranatý obličej', 'srdčitý obličej', 'diamantový obličej', 'hubený obličej', 'baculatý obličej', 'jemný obličej', 'drsný obličej', 'dětský obličej'],
    more: ['ustupující profil', 'předsunutý profil', 'krátký obličej', 'široký obličej', 'úzký obličej', 'ostrý obličej'], params: [
    ['character', 'Charakter rysů', 'Femininní – maskulinní'],
    ['asymmetry', 'Asymetrie tváře', 'Levá – pravá'],
    ['headWidth', 'Šířka hlavy', 'Úzká – široká'],
    ['faceLength', 'Délka obličeje', 'Krátký – protáhlý'],
    ['profile', 'Sklon profilu', 'Ústa a brada vpředu – vzadu'],
  ] },
  { title: 'Čelo', words: ['vysoké čelo', 'nízké čelo', 'široké čelo', 'úzké čelo', 'vyklenuté čelo', 'ustupující čelo', 'výrazné nadočnicové oblouky', 'jemné nadočnicové oblouky'],
    more: ['rovné čelo'], params: [
    ['foreheadHeight', 'Výška čela', 'Nízké – vysoké'],
    ['foreheadWidth', 'Šířka čela', 'Úzké – široké'],
    ['foreheadSlope', 'Klenutí čela', 'Ustupující – vyklenuté'],
    ['brow', 'Nadočnicové oblouky', 'Jemné – výrazné'],
  ] },
  { title: 'Oči', words: ['velké oči', 'malé oči', 'mandlové oči', 'šikmé oči', 'smutné oči', 'kulaté oči', 'přivřené oči', 'zapadlé oči', 'vypouklé oči', 'oči blízko u sebe', 'oči daleko od sebe'],
    more: ['vykulené oči'], params: [
    ['eyeSize', 'Velikost očí', 'Malé – velké'],
    ['eyeShape', 'Tvar očí', 'Mandlové – kulaté'],
    ['eyeOpen', 'Otevření', 'Přivřené – vykulené'],
    ['eyeTilt', 'Sklon', 'Svěšené – zešikmené'],
    ['eyeSpacing', 'Rozestup', 'U sebe – od sebe'],
    ['eyeDepth', 'Hloubka', 'Zapadlé – vypouklé'],
  ] },
  { title: 'Nos', words: ['velký nos', 'malý nos', 'dlouhý nos', 'krátký nos', 'široký nos', 'úzký nos', 'orlí nos', 'zdvižený nos', 'bambulatý nos', 'špičatý nos'],
    more: ['rovný nos', 'prohnutý nos', 'hrbatý nos', 'svěšený nos', 'plochý nos', 'výrazný nos'], params: [
    ['noseSize', 'Vystouplost nosu', 'Plochý – výrazný'],
    ['noseLength', 'Délka nosu', 'Krátký – dlouhý'],
    ['noseWidth', 'Šířka nosu', 'Úzký – široký'],
    ['noseHump', 'Hřbet nosu', 'Prohnutý – orlí'],
    ['noseTip', 'Sklon špičky', 'Dolů – nahoru'],
    ['noseBulb', 'Špička nosu', 'Ostrá – bambulatá'],
  ] },
  { title: 'Ústa', words: ['plné rty', 'úzké rty', 'široká ústa', 'malá ústa', 'koutky nahoru', 'koutky dolů'],
    more: ['široké rty', 'usměvavá ústa', 'plný horní ret', 'tenký horní ret', 'plný spodní ret', 'tenký spodní ret', 'zapadlá ústa', 'vystouplá ústa'], params: [
    ['mouthWidth', 'Šířka úst', 'Malá – široká'],
    ['lips', 'Plnost rtů', 'Úzké – plné'],
    ['upperLip', 'Horní ret', 'Tenký – plný'],
    ['lowerLip', 'Spodní ret', 'Tenký – plný'],
    ['mouthDepth', 'Hloubka úst', 'Zapadlá – vystouplá'],
    ['mouthCorners', 'Koutky', 'Dolů – nahoru'],
  ] },
  { title: 'Líce', words: ['výrazné lícní kosti', 'jemné lícní kosti', 'vysoké lícní kosti', 'nízké lícní kosti', 'plné tváře', 'propadlé tváře'], more: ['růžové tváře', 'rudé tváře'], params: [
    ['cheekbones', 'Lícní kosti', 'Ploché – výrazné'],
    ['cheekHeight', 'Výška lícních kostí', 'Nízké – vysoké'],
    ['cheeks', 'Tváře', 'Propadlé – plné'],
  ] },
  { title: 'Čelist a brada', words: ['široká čelist', 'úzká čelist', 'výrazná brada', 'malá brada', 'špičatá brada', 'hranatá brada', 'vystouplá brada', 'ustupující brada'],
    more: ['dlouhá brada', 'krátká brada', 'kulatá brada', 'dvojitá brada'], params: [
    ['jawWidth', 'Šířka čelisti', 'Úzká – široká'],
    ['chinLength', 'Délka brady', 'Krátká – dlouhá'],
    ['chinForward', 'Vystouplost brady', 'Ustupující – vystouplá'],
    ['chinWidth', 'Šířka brady', 'Špičatá – hranatá'],
    ['doubleChin', 'Podbradek', 'Žádný – velký', 0],
  ] },
  { title: 'Uši', words: ['velké uši', 'malé uši', 'odstávající uši', 'přilehlé uši', 'špičaté uši'], more: ['kulaté uši'], params: [
    ['earSize', 'Velikost uší', 'Malé – velké'],
    ['earOut', 'Odstávání', 'Přilehlé – odstávající'],
    ['earPoint', 'Špičatost', 'Kulaté – mírně špičaté'],
  ] },
];
export const FACE_PARAMS = FACE.flatMap((part) => part.params);
/** Klíče všech parametrů obličeje. */
export const FACE_KEYS = FACE_PARAMS.map(([key]) => key);

// Druhá polovina rozsahu přidává víc než první: běžné hodnoty jsou mírné, krajní dosáhnou i na výrazné tváře z kreseb.
const FOREHEAD_LIMIT = 0.008; // nejvíc o kolik metrů vystoupí čelo dopředu
const far = (v) => v + 0.9 * Math.sign(v) * Math.max(0, Math.abs(v) - 0.5);
const bell = (v, center, width) => Math.exp(-(((v - center) / width) ** 2));

// Obličej podle věku: s léty ubývá tuku v tvářích a rtech, nos a uši se prodlužují, koutky a víčka klesají.
// Mladý obličej má naopak plnější tváře a rty. Mění se jen hodnoty pro tvarování, uložené zadání zůstává.
function aged(p) {
  const old = oldness(p.age);
  const young = youth(p.age);
  const c = p.character ?? 0;
  // U ručně zadaných krajních hodnot postupně vyčerpáme prostor pro další změny.
  const add = (key, by) => {
    const base = p[key] ?? 0;
    return base + by * (1 - Math.abs(base));
  };
  // Mužné a ženské rysy nejsou zrcadlové: ženský obličej nemá vypoulené oči, ustupující bradu ani vyboulené čelo,
  // jen jemnější kosti, níž posazenou špičku nosu a rty, které nevystupují před bradu.
  const m = Math.max(0, c);
  const f = Math.max(0, -c);
  return {
    ...p,
    foreheadSlope: add('foreheadSlope', -0.29 * m - 0.3 * f),
    brow: add('brow', 0.56 * m - 0.2 * f + 0.14 * old),
    eyeDepth: add('eyeDepth', -0.31 * m - 0.5 * f),
    eyeOpen: add('eyeOpen', -0.13 * m - 0.28 * old),
    cheeks: add('cheeks', -0.19 * c - 0.24 * old + 0.19 * young),
    // Vysoko posazené lícní kosti jsou vidět: samy trochu vystoupí. Nízké zůstanou ploché.
    cheekbones: add('cheekbones', 0.9 * Math.max(0, p.cheekHeight ?? 0)),
    lips: add('lips', -0.22 * c - 0.57 * old + 0.12 * young),
    noseLength: add('noseLength', 0.16 * c + 0.28 * old),
    noseWidth: add('noseWidth', 0.19 * c),
    noseSize: add('noseSize', 0.14 * c),
    noseTip: add('noseTip', -0.32 * old - 0.09 * m - 0.9 * f),
    noseBulb: add('noseBulb', 0.16 * old + 0.1 * c),
    earSize: add('earSize', 0.37 * old),
    mouthCorners: add('mouthCorners', -0.4 * old),
    jawWidth: add('jawWidth', 0.39 * c),
    chinWidth: add('chinWidth', 0.39 * c),
    chinForward: add('chinForward', 0.21 * m + 0.75 * f),
    mouthDepth: add('mouthDepth', -0.6 * f),
  };
}
// Ženský obličej z větve Codex: klidový tvar je posunutý a posuvníky mají menší rozsah. Femininní rysy z aged nahrazuje.
const codexFace = (p) => ({
  ...p,
  eyeOpen: -0.18 + p.eyeOpen * 0.8,
  eyeSize: p.eyeSize * 0.58,
  eyeTilt: 0.15 + p.eyeTilt * 0.7,
  eyeDepth: p.eyeDepth * 0.65,
  brow: -0.15 + p.brow * 0.6,
  noseSize: -0.32 + p.noseSize * 0.62,
  noseLength: p.noseLength * 0.72,
  noseWidth: -0.08 + p.noseWidth * 0.68,
  noseTip: 0.13 + p.noseTip * 0.68,
  mouthWidth: -0.14 + p.mouthWidth * 0.68,
  lips: -0.16 + p.lips * 0.62,
  mouthCorners: 0.25 + p.mouthCorners * 0.72,
  cheeks: 0.22 + p.cheeks * 0.74,
  jawWidth: -0.12 + p.jawWidth * 0.85,
  chinForward: 0.22 + p.chinForward * 0.76,
  chinLength: -0.14 + p.chinLength * 0.8,
});
const fade = (v, from, to) => 1 - step(v, from, to);
const FLAT = 1.8; // jak rychle s ženskostí čelo zplošťuje (výchozí žena skoro naplno)
const BROW_GAP = 0.0075;
const SPACING = 0.003; // posun oka do strany při krajním rozestupu; víc už je mimo lidskou anatomii

// Posuny povrchu hlavy v klidové póze. Souřadnice jsou vztažené k očím: ax od osy obličeje do strany, u nad očima, z dopředu.
// Obě poloviny obličeje jsou souměrné, stačí tedy počítat jednu. Velikosti posunů jsou v metrech.
export class FaceShape {
  constructor(eye, noseTip, corner = 0.0265, sink = 0, sex = null) {
    this.female = sex === 'female';
    this.eye = eye; // střed pravého oka { x, y, z }
    this.sink0 = this.sink = sink; // o kolik zasadit oči hlouběji, aby model neměl vypoulené oči (viz measureFace)
    this.shift = noseTip + 0.034; // rozdíl proti hlavě, na které jsou změřené ostatní body
    this.corner = corner; // koutek úst od osy obličeje; ženský model má ústa užší
  }

  // Jemný reliéf základní sítě se vytvoří pouze jednou, ještě před úpravami proporcí.
  sculpt(position) {
    for (let i = 0; i < position.length; i += 3) {
      const x = Math.abs(position[i]);
      const u = position[i + 1] - this.eye.y;
      const z = position[i + 2];
      if (u < -0.105 || u > 0.025) continue;
      const side = Math.sign(position[i]);
      if (x < 0.045 && z > 0.1) {
        const height = u - this.shift;
        // Vnitřek nosní dírky ustupuje za zaoblené křídlo.
        const rim = bell(x, 0.014, 0.004) * bell(height, -0.039, 0.005);
        const inlet = bell(x, 0.009, 0.0038) * bell(height, -0.043, 0.0035) * step(z, 0.127, 0.14);
        position[i] += side * rim * 0.00055;
        position[i + 1] += inlet * 0.001;
        position[i + 2] += rim * 0.00065 - inlet * 0.0016;
        // Koutky přecházejí do tváří drobnou prohlubní.
        const corner = bell(x, this.corner + 0.0005, 0.0045) * bell(height, -0.073, 0.0038);
        position[i + 2] -= corner * 0.0011;
      }
      if (x > 0.071 && z > 0 && z < 0.07) {
        const ear = step(x, 0.071, 0.079);
        const radius = Math.hypot((u + 0.018) / 0.029, (z - 0.034) / 0.017);
        const helix = bell(radius, 0.84, 0.16);
        const bowl = bell(z, 0.039, 0.008) * bell(u, -0.021, 0.009);
        position[i] += side * ear * (0.001 * helix - 0.0017 * bowl);
      }
    }
  }

  set(input) {
    this.codex = FACE_TRIAL.codex && this.female;
    const params = this.p = this.codex ? codexFace(aged({ ...input, character: 0 })) : aged(input);
    this.sink = this.codex ? 0 : this.sink0;
    this.old = oldness(input.age);
    this.fat = clamp(input.fat ?? 0, -1, 1);
    // Čelist už sama posouvá koutky. Doplň jen malou část změny šířky.
    const { mouthWidth, jawWidth, eyeSpacing, cheeks, cheekbones } = params;
    this.width = clamp(mouthWidth + (0.055 * jawWidth + 0.095 * eyeSpacing) * (1 - Math.abs(mouthWidth)), -1, 1);
    this.boneWidth = 0.019 + 0.003 * cheeks;
    this.boneLift = cheekbones * (cheekbones > 0 ? 0.0085 : 0.0065) * (1 - 0.22 * Math.max(0, cheeks));
    this.active = FACE_KEYS.some((k) => params[k]) || this.old > 0 || this.sink > 0;
    this.atEye = [0, 0, 0];
    if (this.active) this.features(this.eye.x, 0, this.eye.z, this.atEye);
  }

  // Okolí úst: co rozšiřuje dolní část obličeje (čelist, tváře, tuk), koutky nechá na místě.
  // Široká ústa dělá jen šířka úst, ne tlustá nebo hranatá tvář.
  mouthGuard(ax, u) {
    return bell(u, -0.071 + this.shift, 0.016) * fade(ax, 0.03, 0.058);
  }

  // Zapíše posun vrcholu kůže do out = [do strany, nahoru, dopředu].
  skin(ax, u, z, out) {
    this.features(ax, u, z, out);
    const dx = ax - this.eye.x;
    const dz = z - this.eye.z;
    const d = Math.hypot(dx, u * 1.1, dz);
    if (d > 0.042) return;
    const { p, atEye } = this;
    // Víčka se drží oka: co posune oko, posune stejně i je.
    const near = fade(d, 0.016, 0.03);
    for (let k = 0; k < 3; k++) out[k] = lerp(out[k], atEye[k], near);
    const side = step(ax, 0.004, 0.014);
    out[0] += p.eyeSpacing * SPACING * fade(d, 0.016, 0.042) * side;
    out[2] += (p.eyeDepth * 0.005 - this.sink) * near;
    let y = u;
    let front = dz;
    if (p.eyeOpen || p.eyeShape) {
      // Víčko klouže po kouli: co ubere na výšce, přidá dopředu.
      // Přivření u dorazu zesílí, aby z očí zbyla úzká štěrbina.
      const opening = (p.eyeOpen > 0 ? 0.34 * p.eyeOpen : 0.45 * p.eyeOpen - 0.27 * p.eyeOpen ** 4) * fade(d, 0.0145, p.eyeOpen > 0 ? 0.034 : 0.025);
      // Natočení kolem osy X zachová poloměr i u koutků, kde je víčko téměř kolmé.
      const flank = step(Math.abs(dx), 0.001, 0.011) * fade(Math.abs(dx), 0.011, 0.016);
      const curve = 0.26 * (p.eyeShape ?? 0) * flank * fade(d, 0.0145, 0.023);
      const angle = (opening + curve) * u * Math.max(0, dz) / Math.max(0.00006, u*u + dz*dz);
      const sin = Math.sin(angle), cos = Math.cos(angle);
      y = u * cos + dz * sin;
      front = dz * cos - u * sin;
    }
    if (this.codex) {
      // V klidu horní víčko překrývá horní okraj duhovky.
      const r2 = y * y + front * front;
      y -= 0.001 * step(u, -0.002, 0.004) * fade(d, 0.014, 0.023);
      if (dz > 0) front = lerp(front, Math.sqrt(Math.max(0, r2 - y * y)), fade(d, 0.0145, 0.021));
    }
    const size = far(p.eyeSize) * 0.2 * fade(d, 0.016, 0.04);
    const tilt = p.eyeTilt * 0.2 * near;
    out[0] += (dx * size - y * tilt) * side;
    out[1] += y - u + y * size + dx * tilt * side;
    out[2] += front - dz + front * size;
  }

  // Oko zůstává koulí, jen se posune a zvětší.
  eyeball(ax, u, z, out) {
    const { p, eye, atEye } = this;
    const size = far(p.eyeSize) * 0.2;
    out[0] = atEye[0] + p.eyeSpacing * SPACING + (ax - eye.x) * size;
    out[1] = atEye[1] + u * size;
    out[2] = atEye[2] + p.eyeDepth * 0.005 - this.sink + (z - eye.z) * size;
  }

  features(ax, u, z, out) {
    const { p, shift } = this;
    const tip = -0.034 + shift; // špička nosu
    const lip = this.codex ? -0.0673 : -0.071 + shift; // mezi rty
    const below = shift - u; // hloubka pod očima, srovnaná mezi postavami
    let dx = 0;
    let dy = 0;
    let dz = 0;
    const front = step(z, 0.03, 0.09);

    // Oblouk čela, kořen nosu a úhel dolní čelisti tvoří jeden profil.
    const c = p.character ?? 0;
    if (c) {
      dz += c * front * (0.003 * bell(ax, 0, 0.013) * bell(u, 0, 0.018)
        - 0.002 * bell(u, 0.045, 0.026) * bell(ax, 0, 0.043));
      const angle = c * bell(ax, 0.056, 0.019) * bell(below, 0.085, 0.025) * step(z, 0.004, 0.035);
      dy -= angle * 0.004;
      dx += angle * 0.0016;
      dy -= c * 0.0025 * bell(ax, 0.021, 0.014) * bell(below, 0.112, 0.016) * front;
    }

    // Stárnutí měkkých tkání. Všechny masky jsou vztažené k původním očím.
    if (this.old && u > -0.16 && u < 0.09) {
      const age = this.old * front;
      const loss = age * (1 - 0.48 * this.fat);
      const sag = age * (1 + 0.32 * this.fat);
      dx -= loss * 0.004 * bell(ax, 0.068, 0.015) * bell(u, 0.021, 0.027);
      const orbit = bell(ax, this.eye.x, 0.018);
      dz += age * orbit * (0.003 * bell(u, 0.011, 0.006) + 0.0038 * bell(u, -0.016, 0.007)
        - 0.0023 * bell(u, -0.025, 0.006));
      dy -= age * orbit * 0.0035 * bell(u, 0.014, 0.009);
      const cheek = bell(ax, 0.043, 0.023);
      const upper = cheek * bell(below, 0.037, 0.019);
      const lower = cheek * bell(below, 0.076, 0.022);
      dz += 0.0032 * lower * sag - 0.0045 * upper * loss;
      dx += 0.002 * lower * sag * (1 - this.mouthGuard(ax, u)) - 0.0022 * upper * loss;
      dy -= 0.005 * sag * cheek * bell(below, 0.056, 0.035);
      dy -= 0.0025 * age * bell(below, 0.07, 0.02) * bell(ax, 0, 0.024);
      const fold = ax - (0.02 + (below - 0.036) * 0.36);
      dz += age * bell(below, 0.055, 0.018) * (0.0028 * bell(fold, 0.007, 0.006)
        - 0.0021 * bell(fold, 0, 0.004));
    }

    // Čelo
    if (u > 0) {
      dx += ax * p.foreheadWidth * 0.09 * step(u, 0, 0.035) * fade(u, 0.06, 0.1) * front;
      dy += p.foreheadHeight * 0.015 * step(u, 0.02, 0.08) * lerp(0.6, 1, front);
      // Ženské čelo je ploché: místo aby se hned nad obočím stáčelo dozadu jako koule, stoupá k vlasům
      // po mírně skloněné přímce a teprve pak se ohne do temene.
      const flat = Math.min(1, Math.max(0, -(p.character ?? 0)) * FLAT) * bell(ax, 0, 0.06) * step(u, 0.04, 0.06) * step(z, 0.06, 0.095);
      // Vyklenuté čelo nebo čelo před bradou už vepředu je, dál se nevyrovnává.
      const bulge = Math.min(1, Math.max(0, p.foreheadSlope) + Math.max(0, p.profile ?? 0));
      dz += flat * 0.6 * (1 - bulge) * Math.max(0, 0.139 - 0.3 * (u - 0.045) - z);
      const ridge = p.brow * bell(u, 0.018, 0.01) * step(u, 0.004, 0.015) * bell(ax, 0.026, 0.028) * front;
      dz += ridge * (p.brow > 0 ? 0.011 : 0.007);
      dy -= ridge * 0.0015;
    }

    // Nos
    if (z > 0.1 && ax < 0.04) {
      const across = step(z, 0.105, 0.125);
      dy -= p.noseLength * 0.007 * step(below, 0.002, 0.034) * fade(below, 0.044, 0.062) * fade(ax, 0.018, 0.034) * across;
      dz += p.noseSize * (p.noseSize > 0 ? 0.013 : 0.009) * step(below, -0.004, 0.032) * fade(below, 0.039, 0.054) * fade(ax, 0.005, 0.024) * across;
      dx += ax * p.noseWidth * (p.noseWidth > 0 ? 0.34 : 0.3) * step(below, -0.004, 0.028) * fade(below, 0.045, 0.06) * fade(ax, 0.017, 0.04) * across;
      // Orlí nos: hrb pod kořenem vystoupí nad přímku ke špičce a špička se pod ním skloní. Prohnutý hřbet stačí mírnější.
      const hook = Math.max(0, p.noseHump);
      dz += (p.noseHump > 0 ? 0.0085 * hook : 0.0055 * p.noseHump) * bell(below, 0.013 + 0.003 * hook, 0.011) * fade(ax, 0.003, 0.015);
      const end = bell(u, tip, 0.012) * fade(ax, 0.005, 0.02) * step(z, 0.135, 0.156);
      dy += (p.noseTip * 0.006 - hook * 0.003) * end;
      dz -= hook * 0.001 * end;
      const bulb = p.noseBulb * (p.noseBulb > 0 ? 0.4 : 0.3) * bell(Math.hypot(ax, u - tip, (z - 0.152) * 0.8), 0, 0.013);
      dx += ax * bulb;
      dy += (u - tip) * bulb;
      dz += (z - 0.146) * bulb * 0.6;
    }

    // Ústa
    if (z > 0.09 && Math.abs(u - lip) < 0.04) {
      const mouth = bell(u, lip, 0.014);
      dx += ax * this.width * (this.width > 0 ? 0.28 : 0.17) * bell(u, lip, 0.018) * fade(ax, 0.028, 0.062);
      // Horní a spodní ret mají každý ještě vlastní plnost; na čáře mezi rty se plynule střídají.
      // Zapadlá ústa (bez zubů) jsou zatažená dovnitř a rty v nich ztenčí.
      const own = lerp(p.lowerLip ?? 0, p.upperLip ?? 0, step(u, lip - 0.002, lip + 0.002));
      const sunk = Math.max(0, -(p.mouthDepth ?? 0));
      const full = clamp(p.lips + own - 0.45 * sunk, -1, 1.4) * fade(ax, 0.014, 0.031);
      const fullness = full * bell(u, lip, 0.0115);
      dy += (u - lip) * fullness * (fullness > 0 ? 0.4 : 0.6); // plné rty vystoupí víc dopředu než do výšky
      // Dopředu vystoupí střed každého rtu, ne čára mezi nimi. Jinak by plný spodní ret trčel jako ostrá římsa.
      const upper = bell(u, lip + 0.0055, 0.007), lower = bell(u, lip - 0.008, 0.009);
      dz += full * (this.codex ? 0.003 * (upper + lower) : full > 0 ? 0.0045 * upper + 0.003 * lower : 0.003 * (upper + lower));
      // Zapadlá ústa berou s sebou i horní ret a kůži nad ním až k nosu.
      dz += p.mouthDepth > 0 ? p.mouthDepth * 0.004 * bell(u, lip, 0.017) * fade(ax, 0.02, 0.045)
        : -0.0085 * sunk * bell(u, lip + 0.003, 0.018) * fade(ax, 0.02, 0.045);
      // Zdvih koutků končí kousek za koutkem, jinak by se vráska táhla do tváře a ústa vypadala širší.
      const corner = this.corner;
      dy += p.mouthCorners * 0.006 * mouth * step(ax, 0.3 * corner, corner) * fade(ax, corner + 0.002, corner + 0.02);
    }

    // Pod nosem je obličej vykrojený dovnitř a horní ret z něj vystupuje zřetelnou hranou.
    if (!this.codex && z > 0.09) {
      dz -= 0.0032 * bell(u, lip + 0.0165, 0.0065) * fade(ax, 0.012, 0.03);
      dz += 0.002 * bell(u, lip + 0.0065, 0.0045) * fade(ax, 0.012, 0.026);
    }

    // Vystouplá ústa posouvají celou horní čelist, tedy i spodek nosu s křídly a špičkou. Ke kořeni nosu posun vyzní.
    if (p.mouthDepth > 0 && z > 0.09 && u < 0 && u > lip - 0.005) {
      const base = step(u, lip, lip + 0.012) * (1 - step(u, tip + 0.004, -0.004)) * fade(ax, 0.02, 0.045);
      // Plochý nos by v ní jinak zapadl, zmenšuje ho proto jen zčásti.
      const flat = Math.max(0, -p.noseSize) * 0.009 * step(below, -0.004, 0.032) * fade(below, 0.039, 0.054) * fade(ax, 0.005, 0.024) * step(z, 0.105, 0.125);
      dz += p.mouthDepth * (0.006 * base + 0.45 * flat);
    }

    // Líce, čelist a brada
    if (u < 0.03 && z > 0) {
      const bone = this.boneLift * bell(ax, 0.056, 0.022) * bell(below, 0.023, this.boneWidth) * step(z, 0.04, 0.085);
      const temple = this.boneLift * 0.18 * bell(ax, 0.066, 0.016) * bell(below, 0.002, 0.019) * step(z, 0.025, 0.07);
      dx += temple + bone * 0.75;
      dz += bone * 0.6;
      dy += p.cheekHeight * 0.006 * bell(ax, 0.056, 0.022) * step(z, 0.04, 0.085) * bell(below, 0.03, 0.025);
      if (p.cheeks < 0) {
        // Propadlé tváře: prohlubeň pod lícní kostí.
        const hollow = p.cheeks * 0.0055 * bell(ax, 0.052, 0.02) * bell(below, 0.06, 0.022) * step(z, 0.035, 0.075);
        dx += hollow * 0.8;
        dz += hollow * 0.45;
      } else if (p.cheeks > 0) {
        // Plné tváře: široké ploché vyklenutí od lícní kosti po čelist, kolmo k povrchu obličeje.
        // Nejvíc pod vnějším koutkem oka, k nosu, ke spánku i ke krku plynule ubývá.
        const pad = bell(ax, 0.047, 0.03) * bell(below, 0.058, 0.032) * fade(ax, 0.075, 0.09) * step(z, 0.0, 0.06) * step(ax, 0.012, 0.032);
        const fill = p.cheeks * 0.0085 * pad;
        const guard = 1 - this.mouthGuard(ax, u);
        const out = Math.hypot(ax, z - 0.01) || 1;
        dx += fill * ax / out * guard;
        dz += fill * (z - 0.01) / out;
        dy += fill * 0.15; // tuk tváře lehce nadzvedne kůži pod okem
      }
      dx += p.jawWidth * 0.0095 * step(ax, 0.01, 0.052) * bell(below, 0.08, 0.037) * step(z, 0.015, 0.05) * (1 - this.mouthGuard(ax, u));
      if (this.old) {
        // Ve stáří povolí kůže podél čelisti: vedle brady se objeví lalůčky a linie čelisti změkne.
        const jowl = this.old * (1 + 0.26 * this.fat) * bell(ax, 0.043, 0.014) * bell(below, 0.094, 0.013) * step(z, 0.015, 0.05);
        dy -= jowl * 0.0065;
        dx += jowl * 0.0027;
        dz += jowl * 0.0008;
      }
      const chin = step(below, 0.08, 0.11) * step(z, 0.06, 0.115);
      dy -= p.chinLength * (p.chinLength > 0 ? 0.012 : 0.0075) * chin * fade(ax, 0.035, 0.075);
      if (p.doubleChin) {
        // Podbradek: záhyb pod bradou klesne, vystoupí dopředu a zaoblí přechod čelisti do krku.
        const roll = p.doubleChin * bell(below, 0.128, 0.022) * fade(ax, 0.03, 0.078) * step(z, 0.0, 0.06);
        dy -= 0.016 * roll;
        dz += 0.012 * roll;
        dx += ax * 0.16 * p.doubleChin * bell(below, 0.112, 0.03) * step(z, -0.01, 0.05);
      }
      dz += p.chinForward * 0.01 * step(below, 0.078, 0.1) * step(z, 0.07, 0.12) * fade(ax, 0.018, 0.055);
      dx += ax * p.chinWidth * 0.36 * chin * fade(ax, 0.028, 0.06);
    }

    // Uši: od místa, kde vyčnívají z lebky
    if (ax > 0.07 && u < 0.02 && u > -0.07 && z > -0.02 && z < 0.07) {
      const skull = lerp(0.072, 0.079, step(u, -0.03, 0.004));
      const ear = step(ax, skull, skull + 0.006);
      const out2 = ax - 0.074;
      const up = u + 0.022;
      const back = 0.045 - z;
      const size = p.earSize * (p.earSize > 0 ? 0.45 : 0.3) * ear;
      dx += out2 * size * 0.6;
      dy += up * size;
      dz -= back * size;
      const flare = p.earOut * (p.earOut > 0 ? 0.6 : 0.3) * ear * Math.max(0, back);
      dx += flare;
      dz += Math.max(0, p.earOut) * 0.2 * ear * Math.max(0, back);
      // Nula zachová původní boltec. Zaoblení zkrátí vršek méně, než jej špička prodlouží.
      const peak = p.earPoint * (p.earPoint < 0 ? 0.18 : EAR_POINT_SCALE) * ear * step(u, -0.018, 0.004);
      dy += peak * 0.022;
      dz += peak * ((0.028 - z) * 0.55 - 0.008);
      dx += peak * 0.004;
    }

    // Celkové proporce
    dx += ax * far(p.headWidth) * 0.085;
    // Nad očima se protáhne celá lebka. Kdyby jen vpředu, temeno by se svažovalo dozadu.
    dy += u * far(p.faceLength) * (u > 0 ? 0.05 : 0.11 * step(z, -0.02, 0.06));
    // Sklon profilu: čelo jde dopředu a ústa s bradou dozadu, nebo naopak. Osa otáčení je u kořene nosu.
    const profile = (p.profile ?? 0) * 0.17 * clamp(u + 0.012, -0.11, 0.05) * step(z, 0.03, 0.1);
    if (u > 0) {
      // Klenutí čela a sklon profilu posouvají čelo společně. Dopředu jen po mez a k temeni posun vyzní,
      // jinak by se lebka nad čelem zlomila do roviny a hlava by vypadala zkosená dozadu.
      const lean = profile + p.foreheadSlope * 0.013 * step(u, 0.022, 0.07) * front;
      dz += (lean > 0 ? FOREHEAD_LIMIT * Math.tanh(lean / FOREHEAD_LIMIT) : lean) * fade(u, 0.055, 0.12);
    } else dz += profile;
    out[0] = dx;
    out[1] = dy;
    out[2] = dz;
  }
}

// Najde oči a špičku nosu na nezměněném modelu.
export function measureFace(skin, eyes, sex) {
  const center = [0, 0, 0];
  let n = 0;
  for (const { position0 } of eyes) for (let i = 0; i < position0.length; i += 3) {
    center[0] += Math.abs(position0[i]);
    center[1] += position0[i + 1];
    center[2] += position0[i + 2];
    n++;
  }
  const [x, y, z] = center.map((v) => v / n);
  let tip = 0;
  let far = -Infinity;
  for (let i = 0; i < skin.position0.length; i += 3) {
    const u = skin.position0[i + 1] - y;
    if (Math.abs(skin.position0[i]) > 0.004 || u > 0 || u < -0.055 || skin.position0[i + 2] <= far) continue;
    far = skin.position0[i + 2];
    tip = u;
  }
  // Koutek úst: nejvzdálenější místo na čáře rtů, kde se síť rtů sbíhá (vrchol je tam několikrát kvůli švům).
  const lip = y - 0.071 + clamp(tip, -0.04, -0.026) + 0.034;
  const copies = new Map();
  const p = skin.position0;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i] <= 0 || Math.abs(p[i + 1] - lip) > 0.003 || p[i + 2] < 0.13) continue;
    const key = `${p[i].toFixed(5)},${p[i + 1].toFixed(5)},${p[i + 2].toFixed(5)}`;
    copies.set(key, (copies.get(key) ?? 0) + 1);
  }
  const corners = [...copies].filter(([, n]) => n >= 3).map(([key]) => +key.split(',')[0]);
  const corner = corners.length ? clamp(Math.max(...corners), 0.018, 0.032) : undefined;
  // Hloubka očí: měkká tkáň nad nadočnicovým okrajem stojí u mladých dospělých asi 10 mm před rohovkou.
  // Modely mají oči vysunuté víc (ženský skoro o 6 mm), proto je zasadíme hlouběji, až mezera dosáhne BROW_GAP;
  // zbytek k normě dodá charakter rysů (u mužů výraznější nadočnicové oblouky).
  let apex = -Infinity;
  for (const { position0 } of eyes) for (let i = 2; i < position0.length; i += 3) apex = Math.max(apex, position0[i]);
  let brow = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const u = p[i + 1] - y;
    if (Math.abs(Math.abs(p[i]) - x) < 0.004 && u > 0.012 && u < 0.03) brow = Math.max(brow, p[i + 2]);
  }
  const sink = Number.isFinite(brow) ? clamp(BROW_GAP - (brow - apex), 0, 0.006) : 0;
  return new FaceShape(new THREE.Vector3(x, y, z), clamp(tip, -0.04, -0.026), corner, sink, sex);
}
