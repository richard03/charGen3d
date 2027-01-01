import * as THREE from 'three';

/** 1 = styl 2D: obočí, řasy, vrásky a jizvy se kreslí jako tahy tuší. Společné pro všechny postavy. */
export const inked = { value: 0 };

// Všechny masky používají klidové souřadnice v mm. Šum se pohybuje s kůží.
export const skinFunctions = `
  float skinHash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float skinNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(skinHash(i), skinHash(i+vec2(1,0)), f.x),
               mix(skinHash(i+vec2(0,1)), skinHash(i+vec2(1,1)), f.x), f.y) - 0.5;
  }
  float patchAt(vec2 xy, vec2 center, vec2 width) {
    vec2 d = (xy - center) / width;
    return exp(-dot(d,d));
  }
  // Příčný profil rýhy (0–1). Když je rýha užší než pixel, rozšíří se a změlčí, aby neblikala.
  float skinGroove(float d, float width, float px) {
    float w = max(width, px * 0.8);
    return width / w * exp(-d * d / (w * w));
  }
  // Vzdálenost od úsečky, strana (+1 vlevo od směru a→b) a poloha podél ní 0–1.
  vec3 skinSegment(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
    vec2 d = p - a - ab * t;
    return vec3(length(d), sign(ab.x * d.y - ab.y * d.x), t);
  }
`;

// Jizvy a propadlina pod lícní kostí. faceMarks: jizva přes oko, na tváři, přes ústa (znaménko = strana), propadlina 0–1.
// scar.x je tkáň jizvy 0–1, scar.y tmavá rýha. Navazuje na skinWrinkles.
export const skinMarks = `
  vec2 scar = vec2(0.0);
  if (vHead.z > 0.0) {
    float hollow = skinSegment(faceXY + 2.0 * skinNoise(skinUV * 0.11), vec2(62.0, -33.0), vec2(40.0, -56.0)).x;
    diffuseColor.rgb *= 1.0 - faceMarks.w * (0.17 + 0.38 * inked) * exp(-hollow * hollow / 46.0) * vec3(0.9, 1.0, 1.0);
    float mouthY = lipShape.x * 1000.0;
    for (int i = 0; i < 3; i++) {
      float amount = i == 0 ? faceMarks.x : i == 1 ? faceMarks.y : faceMarks.z;
      if (amount == 0.0) continue;
      vec2 p = vec2(skinUV.x * sign(amount), skinUV.y);
      p += 1.7 * vec2(skinNoise(skinUV * 0.16 + float(i) * 9.0), skinNoise(skinUV * 0.13 + 4.0));
      vec2 a = i == 0 ? vec2(eyeAt.x * 1000.0 - 7.0, 41.0) : i == 1 ? vec2(59.0, -17.0) : vec2(18.0, mouthY + 17.0);
      vec2 b = i == 0 ? vec2(eyeAt.x * 1000.0 + 5.0, -29.0) : i == 1 ? vec2(31.0, -47.0) : vec2(10.0, mouthY - 15.0);
      vec3 cut = skinSegment(p, a, b);
      float ends = sqrt(max(0.0, sin(3.1416 * cut.z)));
      float level = min(1.0, abs(amount)) * smoothstep(0.0, 0.35, ends);
      // Příčné stopy po stezích.
      float along = cut.z * length(b - a) / 7.0;
      float stitch = skinGroove((fract(along) - 0.5) * 7.0, 0.45, pixel) * (1.0 - smoothstep(2.6, 4.0, cut.x)) * step(0.35, skinHash(vec2(floor(along), float(i) + 2.0)));
      scar = max(scar, level * vec2(1.0 - smoothstep(0.9, 1.5 + 1.2 * ends, cut.x), max(skinGroove(cut.x, 0.55 + 0.35 * ends, pixel), 0.6 * stitch)));
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.16, 0.9, 0.88) + vec3(0.035, 0.012, 0.012), 0.75 * scar.x);
    diffuseColor.rgb *= 1.0 - scar.y * vec3(0.38, 0.52, 0.5) * (1.0 + 0.8 * inked);
    diffuseColor.rgb *= 1.0 - 0.8 * inked * smoothstep(0.1, 0.3, -wrinkle);
    wrinkle += 0.28 * scar.x - 0.6 * scar.y;
  }
`;

// Vrásky podle věku jako výška povrchu v mm (záporná = rýha). Světlo je pak ukáže reliéfem, ne jen barvou.
// skinDetail.y je hloubka vrásek 0–1. Souřadnice: faceXY od osy obličeje, eye od středu oka.
export const skinWrinkles = `
  float wrinkle = 0.0;
  float age = skinDetail.y;
  if (age > 0.0 && vHead.z > 0.0) {
    vec2 f = faceXY;
    f.y += age * (skinNoise(skinUV * 0.19) + 0.65 * sin(skinUV.x * 0.12));
    float fine = skinNoise(skinUV * vec2(0.32, 1.45)) + 0.4 * skinNoise(skinUV * 0.6);
    wrinkle -= 0.12 * age * smoothstep(0.21, 0.52, fine) * faceMask * (1.0 - smoothstep(0.45, 1.6, pixel));
    vec2 e = eye.xy;
    // Čelo: vodorovné vlnky, ke spánkům se zvedají a slábnou. S věkem jich přibývá.
    if (f.y > 20.0 && f.y < 64.0 && f.x < 52.0) {
      for (int k = 0; k < 4; k++) {
        float fk = float(k);
        float y0 = 29.0 + 7.0 * fk + 0.0035 * f.x * f.x + 1.2 * sin(f.x * 0.11 + fk * 1.7);
        float span = 1.0 - smoothstep(30.0 - 3.0 * fk, 47.0 - 3.0 * fk, f.x);
        float broken = clamp(0.7 + 1.2 * skinNoise(vec2(f.x * 0.08, fk * 3.1)), 0.0, 1.0);
        float count = smoothstep(fk * 0.22, fk * 0.22 + 0.25, age);
        wrinkle -= 0.3 * smoothstep(0.0, 0.7, age) * count * span * broken * skinGroove(f.y - y0, 0.85, pixel);
      }
    }
    // Svislé vrásky mezi obočím.
    wrinkle -= 0.3 * smoothstep(0.3, 0.9, age) * patchAt(vec2(f.y, 0.0), vec2(15.0, 0.0), vec2(7.0, 1.0)) * skinGroove(f.x - 5.5 - 0.1 * (f.y - 15.0), 0.55, pixel);
    // Vějířky u vnějšího koutku oka.
    vec2 c = e - vec2(13.5, -1.0);
    float r = length(c);
    if (c.x > -2.0 && r < 18.0) {
      float crow = 0.0;
      for (int k = 0; k < 3; k++) {
        float fk = float(k);
        float a = -0.5 + 0.45 * fk + 0.012 * r; // paprsky se ke spánku mírně stáčejí nahoru
        float len = (5.0 + 6.0 * age) * (0.75 + 0.35 * fract(fk * 0.618 + 0.3));
        float reach = smoothstep(1.0, 3.5, r) * (1.0 - smoothstep(len * 0.6, len, r));
        crow += reach * skinGroove(dot(c, vec2(-sin(a), cos(a))), 0.7, pixel) * step(0.0, dot(c, vec2(cos(a), sin(a))));
      }
      wrinkle -= 0.26 * smoothstep(0.0, 0.6, age) * crow;
    }
    // Pod okem: váček a pod ním rýha.
    float under = (1.0 - smoothstep(-7.0, -3.0, e.y)) * (1.0 - smoothstep(9.0, 17.0, abs(e.x - 1.0)));
    float orbit = length(eye);
    wrinkle += under * age * (0.6 * patchAt(vec2(orbit, 0.0), vec2(17.5, 0.0), vec2(2.4, 1.0)) - 0.45 * skinGroove(orbit - 21.0, 0.8, pixel));
    // Nosoretní rýha od křídla nosu ke koutku, na straně tváře převislá kůže.
    vec2 corner = vec2(lipShape.y, lipShape.x) * 1000.0;
    vec3 fold = skinSegment(f, vec2(20.0, -36.0), corner + vec2(6.0, -6.0));
    float taper = sqrt(max(0.0, sin(3.1416 * fold.z)));
    float depth = (0.15 * smoothstep(0.05, 0.3, age) + 0.55 * age) * taper * (1.0 - 0.85 * clamp(motion.y, 0.0, 1.0)); // mladé tváře rýhu nemají, při úsměvu ji nahradí oblouk níž
    wrinkle -= depth * skinGroove(fold.x, 0.9 + 0.6 * age, pixel);
    wrinkle += depth * 0.45 * smoothstep(-0.5, 2.0, fold.x * fold.y) * patchAt(vec2(fold.x, 0.0), vec2(2.6, 0.0), vec2(2.4, 1.0));
    // Od koutků dolů k bradě.
    vec3 chin = skinSegment(f, corner + vec2(1.0, -3.0), corner + vec2(-1.5, -21.0));
    wrinkle -= 0.32 * smoothstep(0.45, 0.95, age) * sin(3.1416 * chin.z) * skinGroove(chin.x, 1.3, pixel);
    // Svislé vrásky nad horním rtem.
    float above = f.y - corner.y;
    if (above > 1.5 && above < 12.0 && f.x < corner.x - 2.0) {
      float s = f.x * 0.5 + 1.6 * skinNoise(vec2(f.x * 0.25, 2.0));
      float line = skinGroove((fract(s) - 0.5) / 0.5, 0.35, pixel);
      wrinkle -= 0.16 * smoothstep(0.6, 1.0, age) * line * sin(3.1416 * (above - 1.5) / 10.5);
    }
  }
  wrinkle *= 1.0 - inked; // ve stylu 2D je nahradí tahy ze strokes.js
  // Úsměv: linka úst přejde za barvu rtů do důlku, kolem koutku se vyklene krátká závorka a pod okem se složí víčko.
  float glad = clamp(motion.y, 0.0, 1.2);
  if (glad > 0.02 && vHead.z > 0.0) {
    vec2 m = faceXY - vec2(lipShape.y, lipShape.x - 0.002) * 1000.0;
    float line = skinGroove(m.y - 0.045 * pow(max(m.x + 2.0, 0.0), 2.0), 0.65, pixel) * smoothstep(-7.0, -2.0, m.x) * (1.0 - smoothstep(2.0, 3.4, m.x));
    vec3 dimple = skinSegment(m, vec2(2.4, 0.9), vec2(4.3, 2.3));
    line = max(line, 0.85 * skinGroove(dimple.x, 0.65, pixel) * (1.0 - 0.5 * dimple.z));
    // Závorka: nahoře se stáčí k nosnímu křídlu, u koutku je nejhlubší.
    float up = max(m.y - 2.0, 0.0) / 13.0, low = min(m.y - 2.0, 0.0) / 7.0;
    float at = 9.5 - 9.0 * pow(up, 1.6) - 1.8 * low * low;
    float lean = 1.11 * pow(up, 0.6);
    float bracket = skinGroove((m.x - at) / sqrt(1.0 + lean * lean), 1.3 + 0.4 * age, pixel) * (1.0 - smoothstep(0.65, 1.15, up)) * (1.0 - smoothstep(0.6, 1.0, -low));
    float pouch = skinGroove(length(eye.xy - vec2(0.0, 2.0)) - 17.5, 0.6, pixel) * (1.0 - smoothstep(-10.0, -6.0, eye.y)) * (1.0 - smoothstep(6.0, 12.0, abs(eye.x - 1.0)));
    float chinFold = skinGroove(m.y + lipShape.w * 1000.0 + 3.0, 1.0, pixel) * (1.0 - smoothstep(4.0, 9.0, faceXY.x));
    wrinkle -= glad * (0.42 * line + (0.29 + 0.3 * age) * (1.0 - 0.4 * inked) * bracket + (0.21 + 0.2 * age) * pouch + 0.14 * chinFold);
  }
  // Rýhy jsou trochu tmavší, protože se do nich dostane méně světla.
  diffuseColor.rgb *= 1.0 + 0.52 * clamp(wrinkle, -0.68, 0.0);
`;

export const skinTone = `
  vec2 skinUV = vec2(vHead.x * 1000.0, eye.y);
  vec2 faceXY = vec2(abs(skinUV.x), skinUV.y);
  float faceMask = smoothstep(0.003,0.049,vHead.z) * (1.0-smoothstep(105.0,142.0,abs(eye.y)));
  float sheen = 0.0;
  float grain = 0.0;
  float pixel = length(fwidth(skinUV));
  if (faceMask > 0.0) {
    float cheek = patchAt(faceXY, vec2(41,-27), vec2(23,18));
    float nose = patchAt(faceXY, vec2(0,-32), vec2(16,18));
    float brow = patchAt(faceXY, vec2(0,32), vec2(40,26));
    float socket = patchAt(faceXY, vec2(31,-6), vec2(22,12));
    // Úhel kolem hlavy brání roztažení pórů na spáncích.
    vec2 uv = vec2(atan(vHead.x, max(0.001,vHead.z)) * 92.0, eye.y);
    float pigment = skinNoise(uv * 0.16) + skinNoise(uv * 0.47) * 0.55;
    grain = skinNoise(uv * 2.1) * (1.0-smoothstep(0.35,1.3,pixel)) * faceMask;
    float flush = skinNoise(uv * 0.051 + vec2(3.1,7.3));
    diffuseColor.rgb *= 1.0 + flush * faceMask * vec3(0.048,-0.047,-0.024) * (cheek + nose + 0.35);
    // Vějířek vrásek se sevře při úsměvu a mrknutí.
    vec2 fan = eye.xy - vec2(12.0, -1.0);
    float smile = max(0.0, motion.y);
    float folds = abs(abs(fan.y + fan.x * 0.18) - fan.x * 0.31);
    float fold = exp(-folds * 2.4) * patchAt(fan,vec2(7,0),vec2(6,6)) * smoothstep(0.0,4.0,fan.x);
    diffuseColor.rgb *= 1.0 - fold * (0.13 + 0.18 * skinDetail.y) * max(smile, motion.x * 0.65) * faceMask * (1.0-smoothstep(0.5,1.8,pixel));
    vec3 warmth = vec3(0.075,-0.115,-0.08) * (cheek + nose * 0.65);
    vec3 shadow = vec3(0.075,0.14,0.105) * socket;
    diffuseColor.rgb *= 1.0 + faceMask * (warmth - shadow + pigment * vec3(0.042,0.062,0.065)) + grain * 0.072;
    // Ruměnec: prokrvené tváře a nos ubírají zelenou a modrou, kůže zčervená, ale neztmavne.
    float ruddy = skinFlush * faceMask * (cheek * 1.15 + nose * 0.45 + 0.12) * (0.85 + 0.3 * flush);
    diffuseColor.rgb *= 1.0 + ruddy * vec3(0.05, -0.2, -0.17);
    float maturity = skinDetail.z * faceMask;
    float spots = smoothstep(0.38, 0.55, pigment) * smoothstep(0.0, 0.36, flush + 0.2);
    diffuseColor.rgb *= 1.0 + maturity * (pigment * 0.13 - spots * vec3(0.24,0.37,0.43)
      + flush * vec3(0.13,-0.12,-0.09) * (cheek + nose) - socket * vec3(0.08,0.14,0.1));
    grain *= 1.0 + maturity;
    sheen = -maturity * (0.11 + 0.1 * pigment) + faceMask * (nose * 0.13 + brow * 0.08 + cheek * 0.04);
  }
`;

export const lidShade = `
  if (eye.z > 0.0 && lid < 24.0) {
    float outer = smoothstep(-11.0, 12.0, eye.x);
    float upper = smoothstep(-2.2, 1.6, eye.y - 0.11 * eye.x);
    float arc = max(0.0,1.0-eye.x*eye.x/220.0);
    float crease = abs(eye.y - (2.7 + 4.7*arc + 0.9*outer));
    float edge = 1.0-smoothstep(12.0,17.0,abs(eye.x));
    float shade = exp(-abs(lid - 13.3)*0.45) * mix(0.28, 0.8, upper);
    shade += edge * exp(-crease * 1.05) * 0.46 * (1.0-motion.x);
    if (inked > 0.0 && drawnCells[1] >= 0.0) shade *= 0.25; // stíny kolem oka už má kresba
    diffuseColor.rgb *= 1.0 - vec3(0.33,0.48,0.42) * shade;
    float wet = edge * (1.0-upper) * exp(-abs(lid-13.35)*2.8) * (1.0-motion.x);
    sheen += 0.32 * wet;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.64,0.27,0.23), wet * 0.32);
    // Úzký tmavý lem u kořínků řas, silnější na horním víčku a u spánku.
    // Profil štěrbiny v klidovém modelu (mm). Samotná vzdálenost od koule
    // by obarvila i plochu nad řasami tam, kde víčko přiléhá k oku.
    float restY = eye.y - lidTravel * 1000.0;
    float x = eye.x - 1.4;
    float rim = mix(eyeRim.y + 0.021*x*x - restY, restY - eyeRim.x + 0.039*x*x, upper);
    float width = mix(0.88, mix(0.92, 1.66, outer), upper) * (0.7 + 0.3 * eyeAt.w) * (1.0 + inked * mix(0.2, 1.7, upper));
    float soft = 0.35 + min(pixel, 1.0) * 0.4;
    float lash = (1.0 - smoothstep(width-soft, width+soft, max(lid-12.0, rim))) * smoothstep(-14.0,-7.0,eye.x);
    float seam = abs(eye.y + 1.8*arc - 0.55*outer);
    float shut = (1.0 - smoothstep(0.12,0.51+0.55*pixel,seam)) * edge * (0.62+0.28*outer);
    float line = mix(lash * mix(0.84,0.99,upper), shut, smoothstep(0.72,1.0,motion.x));
    sheen -= 0.26 * line;
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.019,0.009,0.007),line * min(1.0,0.9+0.1*eyeAt.w));
  }
`;

// Kresba tuší zdálky: rty a nos by se slily s tváří, proto je nahradí tahy, které mají tloušťku v bodech obrazu.
export const farFace = `
  float farAway = inked * smoothstep(3.0, 5.5, pixel);
  if (farAway > 0.0 && vHead.z > 0.0) {
    float dot1 = pixel * 0.707; // milimetrů na bod
    float thick = clamp(0.8 * dot1, 1.5, 5.0), blur = 0.5 * dot1;
    vec2 mouth = vec2(lipShape.y, lipShape.x) * 1000.0;
    // Ústa: tmavá linka mezi rty a pod ní sytější spodní ret.
    float lower = skinSegment(faceXY, vec2(0.0, mouth.y - 5.5), vec2(mouth.x * 0.5, mouth.y - 4.5)).x;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 0.42, 0.42), farAway * 0.8 * (1.0 - smoothstep(4.0, 5.0 + dot1, lower)));
    float lips = skinSegment(faceXY, vec2(0.0, mouth.y), vec2(mouth.x * 0.92, mouth.y - 0.5)).x;
    // Nos: stín pod špičkou a jedna strana hřbetu.
    float under = skinSegment(faceXY, vec2(0.0, -44.0), vec2(13.0, -41.0)).x;
    float side = skinSegment(skinUV, vec2(9.0, -10.0), vec2(15.0, -37.0)).x;
    diffuseColor.rgb *= 1.0 - farAway * 0.62 * (1.0 - smoothstep(thick, thick + 2.0 * blur, side));
    float stroke = max(0.95 * (1.0 - smoothstep(thick - blur, thick + blur, lips)), 0.85 * (1.0 - smoothstep(thick - blur, thick + blur, under)));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.012, 0.01), farAway * stroke);
  }
`;

// Prokrvení po oblastech těla: ruce, chodidla, kolena a lokty jsou u skutečné kůže červenější než trup,
// protože tam je víc krve blízko povrchu (barva kůže = melanin + hemoglobin). Atribut blood 0–1 z vah kostí.
/** @type {[RegExp, number][]} */
const BLOODY = [[/^(hand|thumb|index|middle|ring|pinky)_/, 0.75], [/^(foot|ball)_/, 0.6]];
export function prepareBlood(mesh) {
  const { skinIndex, skinWeight, joint } = mesh.geometry.attributes;
  const { bones } = mesh.skeleton;
  const amount = bones.map((b) => BLOODY.find(([re]) => re.test(b.name))?.[1] ?? 0);
  const knee = bones.map((b) => /^(calf|lowerarm)/.test(b.name));
  const blood = new Float32Array(skinIndex.count);
  for (let i = 0; i < skinIndex.count; i++) {
    let sum = 0;
    let bend = false;
    for (let k = 0; k < 4; k++) {
      const bone = skinIndex.getComponent(i, k);
      sum += amount[bone] * skinWeight.getComponent(i, k);
      if (knee[bone] && skinWeight.getComponent(i, k) > 0.2) bend = true;
    }
    // Kolena a lokty: přechod mezi kostmi (korekce kloubů už ho má spočítaný).
    if (bend && joint) sum = Math.max(sum, 0.45 * joint.getZ(i));
    blood[i] = sum;
  }
  mesh.geometry.setAttribute('blood', new THREE.BufferAttribute(blood, 1));
}

// Hemoglobin pohlcuje hlavně zelenou a modrou, prokrvená kůže proto zčervená a lehce ztmavne.
export const bloodTint = `
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0, 0.8, 0.8), bloodAmount);
`;
