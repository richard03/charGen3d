import * as THREE from 'three';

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
    sheen = faceMask * (nose * 0.13 + brow * 0.08 + cheek * 0.04);
  }
`;

export const lidShade = `
  if (eye.z > 0.0 && lid < 24.0) {
    float outer = smoothstep(-11.0, 12.0, eye.x);
    float upper = smoothstep(-1.5, 2.0, eye.y);
    float arc = max(0.0,1.0-eye.x*eye.x/220.0);
    float crease = abs(eye.y - (2.7 + 4.7*arc + 0.9*outer));
    float edge = 1.0-smoothstep(12.0,17.0,abs(eye.x));
    float shade = exp(-abs(lid - 13.3)*0.45) * mix(0.28, 0.8, upper);
    shade += edge * exp(-crease * 1.05) * 0.46 * (1.0-motion.x);
    diffuseColor.rgb *= 1.0 - vec3(0.33,0.48,0.42) * shade;
    float wet = edge * (1.0-upper) * exp(-abs(lid-13.35)*2.8) * (1.0-motion.x);
    sheen += 0.32 * wet;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.64,0.27,0.23), wet * 0.32);
    float width = mix(0.25, mix(0.45, 1.18, outer), upper) * (0.45 + 0.55 * eyeAt.w);
    float lash = 1.0 - smoothstep(12.4,13.2+width,lid);
    float seam = abs(eye.y + 1.8*arc - 0.55*outer);
    float shut = (1.0 - smoothstep(0.12,0.51+0.55*pixel,seam)) * edge * (0.62+0.28*outer);
    float line = mix(lash * mix(0.26,0.93,upper), shut, smoothstep(0.72,1.0,motion.x));
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.019,0.009,0.007),line * min(1.0,0.48+0.46*eyeAt.w));
  }
`;

// Prokrvení po oblastech těla: ruce, chodidla, kolena a lokty jsou u skutečné kůže červenější než trup,
// protože tam je víc krve blízko povrchu (barva kůže = melanin + hemoglobin). Atribut blood 0–1 z vah kostí.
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
