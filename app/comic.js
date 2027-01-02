// Styl 2D: komiksová kresba tuší. Scéna se vykreslí dvakrát: jednou jen barvy bez světla a jednou jen světlo.
// Z barev vzniknou ploché kolorované plochy, ze světla stíny ve dvou stupních, a plná čerň.
import * as THREE from 'three';
import { DRAWN_MARK, EYE_MARK, HAIR_MARK, SOFT_MARK } from '@chargen/character';
import { blurShader, engravingShader, rasterShader } from './crafts.js';
import { Drawing, common, noise } from './drawing.js';

const samples = /* glsl */`
uniform sampler2D tFlat;
uniform sampler2D tLight;
uniform mat4 unproject; // z obrazovky do světa
uniform float focal;    // výška obrazu v bodech na metr ve vzdálenosti 1 m
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 world(vec2 uv) {
  vec4 p = unproject * vec4(vec3(uv, texture2D(tDepth, uv).x) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
`;

// r: hlavní světlo, b: natočení vzhůru, a: zakrytí shora (pod bradou, pod vlasy a v záhybech).
const lightShader = /* glsl */`${common}${samples}
void main() {
  float z = viewZ(vUv);
  if (z >= far * 0.99) { gl_FragColor = vec4(1.0, 0.0, 1.0, 0.0); return; }
  vec3 sum = vec3(0.0);
  float weight = 0.0;
  // Podíl světla a barvy je čisté osvětlení. Vyhlazení přes stejnou plochu zbaví stíny zrna textur.
  for (int i = 0; i < 13; i++) {
    float a = float(i) * 2.3999632;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * sqrt(float(i) / 13.0) * 1.9 * ink * texel;
    #ifdef FAR
    float loose = 2.0 * z / focal * length((uv - vUv) / texel); // zdálky dělí sousední body i centimetry
    #else
    float loose = 0.0;
    #endif
    float w = 1.0 - smoothstep(0.006, 0.02, abs(viewZ(uv) - z) - loose);
    sum += w * min(texture2D(tLight, uv).rgb / (texture2D(tFlat, uv).rgb + 0.012), 1.5);
    weight += w;
  }
  sum /= max(weight, 1e-3);
  float covered = 0.0;
  float reach = 0.075 * focal / z; // 7,5 cm nad bodem
  for (int i = 0; i < 16; i++) {
    float a = 0.35 + 2.44 * (mod(float(i), 8.0) + 0.5) / 8.0;
    vec2 d = vec2(cos(a), sin(a)) * reach * (i < 8 ? 0.4 : 1.0);
    float gap = z - viewZ(vUv + d * texel);
    covered += smoothstep(0.022, 0.05, gap) * (1.0 - smoothstep(0.2, 0.3, gap));
  }
  gl_FragColor = vec4(sum, covered / 16.0);
}`;

const creaseShader = /* glsl */`${common}
uniform float focal;
void main() {
  float z = viewZ(vUv);
  // Záhyb povrchu: úhel, o který se povrch v bodě zlomí dovnitř. Kde povrch na obou stranách strmě ubíhá
  // stejným směrem, díváme se na něj zešikma: mírné lomy mezi polygony by se tam sečetly a při otáčení problikávaly.
  float crease = 0.0;
  float px = z / focal; // metrů na bod
  for (int i = 0; i < 4; i++) {
    float a = float(i) * 0.78539816;
    vec2 d = round(vec2(cos(a), sin(a)) * ink * 1.1); // celé body, jinak by strany nebyly stejně daleko
    float reach = px * length(d);
    float l = (viewZ(vUv + d * texel) - z) / reach, r = (viewZ(vUv - d * texel) - z) / reach;
    float slant = l * r < 0.0 ? min(abs(l), abs(r)) : 0.0;
    float turn = -(atan(l) + atan(r)) * step(abs(l - r) * reach, 0.02);
    crease = max(crease, turn * (1.0 - smoothstep(0.3, 0.8, slant)));
  }
  gl_FragColor = vec4(smoothstep(0.6, 1.05, crease), 0.0, 0.0, 1.0);
}`;

// PLATE a RASTER: místo hotové kresby podklad pro rytinu a rastr (crafts.js).
const fragmentShader = /* glsl */`${common}${samples}${noise}
uniform sampler2D tCrease;
uniform sampler2D tInk;
uniform sampler2D tShape;
uniform vec2 anchor;  // šrafy se drží postavy, ne obrazovky
uniform vec2 ground;  // x: jak s dálkou roste výška, která se ještě počítá za podlahu, y: jas podlahy proti papíru
uniform float scale;   // bodů obrazu na bod CSS
uniform vec2 horizon; // kde se stíny na podlaze ztrácejí

const vec3 PAPER = vec3(0.475, 0.525, 0.49);
const vec3 INK = vec3(0.028, 0.03, 0.034);

float eyeAt(vec2 uv) { return smoothstep(1.0, ${EYE_MARK.toFixed(1)}, texture2D(tFlat, uv).a); }
// Vlasy a vousy: x kolik jich v bodě je, y jestli jsou to volné prameny (ne cop nebo plášť).
vec2 hairAt(vec2 uv) {
  float a = texture2D(tFlat, uv).a;
  return vec2(1.0 - smoothstep(0.72, 0.92, a), 1.0 - smoothstep(${HAIR_MARK.strand} + 0.08, ${HAIR_MARK.rope} - 0.05, a));
}
// Obrys vlasů proti obličeji a větších pramenů proti sobě. Krátké vlasy u kůže přecházejí do ztracena, bez linky.
float locks(float z, float hair) {
  float line = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.78539816;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * 0.55 * ink * texel;
    float gap = z - viewZ(uv);
    line = max(line, hairAt(uv).x * smoothstep(${HAIR_MARK.root} + 0.02, ${HAIR_MARK.strand} - 0.03, texture2D(tFlat, uv).a) * smoothstep(mix(0.0035, 0.009, hair), mix(0.006, 0.014, hair), gap));
  }
  return line;
}
// Linka víček podél okraje oka, nahoře silnější. Má tloušťku v bodech obrazu, takže nezmizí ani zdálky.
float lids(float z) {
  float mm = 0.001 * focal / z; // bodů na milimetr
  #ifdef FAR
  float widest = mix(4.8, 9.0, 1.0 - smoothstep(100.0, 230.0, focal / z / scale)); // na malé postavě oči kresbu nesou
  #else
  float widest = 4.8;
  #endif
  float thick = min(max(1.5 * mm, 0.75 * ink), widest * mm);
  float line = 0.0;
  for (int i = 0; i < 24; i++) {
    float a = float(i < 12 ? i : i - 12) * 0.52359878;
    vec2 d = vec2(cos(a), sin(a));
    vec2 uv = vUv + d * (i < 12 ? 1.0 : 0.5) * thick * mix(1.0, 0.6, smoothstep(-0.3, 0.3, d.y)) * texel;
    line = max(line, eyeAt(uv) * step(abs(viewZ(uv) - z), 0.012)); // nos ani vlasy před okem linku nemají
  }
  return line;
}
vec3 flatAt(vec2 uv) { return sqrt(clamp(texture2D(tFlat, uv).rgb, 0.0, 1.0)); }

void main() {
  float z = viewZ(vUv);
  vec2 mask = texture2D(tInk, vUv).rg;
  vec2 centered = vUv - 0.5;
  vec3 paper = PAPER * (1.05 - 0.22 * dot(centered, centered) * 2.0);
  paper *= 0.985 + 0.03 * noise(gl_FragCoord.xy / (3.0 * ink));
  vec4 shape = texture2D(tShape, vUv);
  bool empty = z >= far * 0.99;
  vec3 col = paper;
  float line = 0.0, dark = 0.0, fallen = 0.0;
  if (!empty && world(vUv).y < 0.008 + ground.x * z * z) {
    fallen = 1.0 - max(smoothstep(0.08, 0.2, shape.r), smoothstep(horizon.x, horizon.y, z));
    col *= ground.y * mix(1.0, 0.62, fallen); // na podlaze zůstává jen stín
    empty = true;
  }
  // Šrafy: mírně zvlněné šikmé tahy, které se na okraji stínu ztenčují do ztracena.
  vec2 p = (gl_FragCoord.xy - anchor) / ink;
  float along = dot(p, vec2(0.62, 0.785)), across = dot(p, vec2(0.785, -0.62));
  float wave = across / 2.3 + 0.7 * noise(p * 0.07) + 0.25 * noise(vec2(along * 0.12, across * 0.5));
  float stroke = abs(fract(wave) - 0.5) * 2.0;
  float ragged = noise(vec2(floor(wave) * 7.3, along * 0.11));

  // Jak moc se kresba zjednoduší: 0 zblízka, 1 u postavy vysoké jen asi 170 bodů.
  #ifdef FAR
  float small = 1.0 - smoothstep(100.0, 230.0, focal / z / scale);
  #else
  float small = 0.0;
  #endif
  if (!empty) {
    // Barva: vyhlazená přes podobné okolí, kresba očí a úst zůstane.
    vec3 base = flatAt(vUv);
    float eye = eyeAt(vUv); // oči jsou středem kresby, stín je jen přitlumí
    float y = luma(base);
    vec3 sum = base;
    float weight = 1.0;
    float near1 = y, wide = 0.0;
    for (int i = 0; i < 16; i++) {
      float a = float(i) * 0.78539816 + (i < 8 ? 0.0 : 0.39269908);
      vec2 d = vec2(cos(a), sin(a)) * texel * ink;
      float r = i < 8 ? 0.42 : 1.5;
      vec3 c = flatAt(vUv + d * r);
      vec3 diff = c - base;
      float w = exp2(-60.0 * dot(diff, diff));
      sum += c * w;
      weight += w;
      float other = abs(viewZ(vUv + d * r) - z);
      float l = mix(luma(c), y, smoothstep(0.03, 0.08, other));
      if (i < 8) near1 += l; else wide += l;
    }
    col = sum / weight;
    // Tah perem tam, kde je barva o poznání tmavší než okolí: obočí, oči, rty, prameny vlasů.
    near1 /= 9.0;
    wide /= 8.0;
    #if defined(PLATE) || defined(RASTER)
    line = smoothstep(0.2, 0.4, (wide - near1) / (wide + 0.08)); // vzor látky nese barva, ne obrys
    #else
    line = smoothstep(0.1, 0.24, (wide - near1) / (wide + 0.08));
    #endif
    // Záhyb: skutečný je široký několik bodů. Hrana polygonu dá nanejvýš přerušovaný vlas, ten průměr z okolí smaže.
    float fold = 0.0;
    for (int i = 0; i < 9; i++) fold += texture2D(tCrease, vUv + vec2(float(i % 3 - 1), float(i / 3 - 1)) * texel).r / 9.0;
    // Zdálky by se záhyby a řasy kolem oka slily do skvrn a přebily by ho.
    float mm = 0.001 * focal / z, corner = 0.0;
    for (int i = 0; i < 21; i++) corner = max(corner, eyeAt(vUv + vec2(float(i % 7 - 3) * 6.0, float(i / 7 - 1) * 6.0) * mm * texel));
    vec2 hair = hairAt(vUv);
    line *= (1.0 - 0.45 * small) * (1.0 - 0.8 * hair.x);
    // Jemné vrásky na tváři mají zůstat jemné, plná čerň by z nich udělala přerušované čárky.
    float soft = texture2D(tFlat, vUv).a;
    float faint = (1.0 - smoothstep(${SOFT_MARK}, ${DRAWN_MARK}, soft)) * smoothstep(${(SOFT_MARK - 0.03).toFixed(2)}, ${SOFT_MARK}, soft);
    float drawn = (1.0 - smoothstep(${DRAWN_MARK}, 0.995, soft)) * smoothstep(${(SOFT_MARK - 0.03).toFixed(2)}, ${SOFT_MARK}, soft);
    line *= 1.0 - faint;
    fold *= 1.0 - drawn; // záhyby tam už má kresba tváře, zlom sítě by přidal přerušované černé čárky, třeba napříč nosem
    fold *= 1.0 - hair.x * hair.y;
    line = max(line, locks(z, hair.x) * (1.0 - small));
    #ifdef PLATE
    fold = smoothstep(0.55, 0.85, fold); // krátké zlomy by tu vypadaly jako zatoulané tahy
    #elif defined(RASTER)
    fold = smoothstep(0.45, 0.65, fold);
    #else
    fold = smoothstep(0.33, 0.55, fold);
    #endif
    line = max(line, fold * (1.0 - small)) * (1.0 - corner * (1.0 - smoothstep(1.2, 3.0, mm)));
    line = max(line, lids(z)) * (1.0 - eye);
    line = max(line, smoothstep(${(EYE_MARK + 0.15).toFixed(2)}, ${(EYE_MARK + 0.75).toFixed(2)}, texture2D(tFlat, vUv).a)); // okraj duhovky a zornice
    #ifdef RASTER
    line = min(line, 1.0 - 0.5 * corner * (1.0 - smoothstep(1.2, 3.0, mm))); // poloviční linku tisk nezesílí, oči by se zdálky slily
    #endif

    float s = shape.r;
    // Ježek je plocha s pár tahy, stíny jednotlivých chomáčků by z něj udělaly šum.
    float stubby = hair.x * (1.0 - smoothstep(${HAIR_MARK.spike} + 0.05, ${HAIR_MARK.spike} + 0.15, texture2D(tFlat, vUv).a));
    s = mix(s, max(s, 0.42), stubby);
    dark = 1.0 - smoothstep(0.02, 0.26, s);              // odvrácené od světla
    float under = smoothstep(0.62, 0.28, shape.b);           // spodní plochy
    float black = dark * clamp(1.5 * smoothstep(0.12, 0.75, shape.a) + 0.62 * under, 0.0, 1.3);
    float light = luma(col);
    black += 0.36 * (1.0 - smoothstep(0.12, mix(0.34, 0.2, hairAt(vUv).x), light)) * dark; // tmavé vlasy a látky se slijí do černé
    // Zdálky by šrafy byly jen šum: zbude čistá plocha a čerň v nejhlubších místech.
    float spot = smoothstep(-0.06, 0.06, black - mix(mix(0.45, 0.95, stroke * 0.75 + ragged * 0.25), 1.3, small));

    #ifdef PLATE
    // Rytina nemá barvy, jen plynulý tón: světlá pleť na světle zůstane papírem.
    float strands = hair.x * (y - wide); // prameny vlasů
    float bright = pow(clamp(light + 2.5 * strands, 0.0, 1.0), 0.8) * (0.3 + 0.95 * smoothstep(-0.05, 0.95, s)) * (1.0 - 0.3 * shape.a);
    bright += 0.2 * small * (1.0 - bright); // malý obličej musí zůstat čitelný
    bright = mix(bright, 0.16 + 0.95 * bright, hair.x); // i v černých vlasech jsou vidět tahy
    dark = 1.0 - smoothstep(0.06, 0.8, mix(bright, max(bright, light * 0.95), eye));
    #endif
    // Dva stupně stínu s ostrým okrajem.
    float edge = 0.05 * (ragged - 0.5) * (1.0 - small);
    float half1 = smoothstep(0.3, 0.38, s + edge);
    float half2 = smoothstep(0.05, 0.12, s + edge);
    float tone = mix(mix(0.52, 0.66, small), mix(mix(0.74, 0.82, small), 1.0, half1), half2);
    // Bělmo, zuby a bílé vlasy zůstávají světlé i ve stínu.
    float white = smoothstep(0.55, 0.75, light) * (1.0 - smoothstep(0.1, 0.24, max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b))));
    tone = mix(tone, max(tone, 0.76), white);
    tone = mix(tone, max(tone, 0.92), eye);
    spot *= (1.0 - white) * (1.0 - eye);
    #ifdef RASTER
    // Plynulé stíny, aby se velikost tiskových bodů měnila postupně.
    col = clamp(luma(col) + 1.3 * (col - luma(col)), 0.0, 1.0);
    col *= mix(mix(vec3(0.6, 0.58, 0.63), vec3(1.1, 1.09, 1.06), smoothstep(0.0, 0.8, s)) * (1.0 - 0.15 * shape.a), vec3(1.0), 0.8 * eye);
    #else
    col = mix(vec3(light), col, mix(mix(0.76, 1.02, small), 1.1, eye));
    col += small * 0.16 * col * (1.4 - col); // malá postava se musí oddělit od podlahy
    col = mix(col * vec3(0.9, 0.93, 1.0), col * vec3(1.0, 0.985, 0.94), half1) * tone * 0.93;
    #endif
    col += 0.1 * smoothstep(1.02, 1.25, s) * (0.3 + light) * (1.0 - eye) * (1.0 - hair.x);  // lesk
    #ifndef RASTER
    col = mix(col, INK, 0.75 * hair.x * (1.0 - smoothstep(0.1, 0.17, light)) * (1.0 - 0.6 * smoothstep(0.75, 0.95, s))); // tmavé vlasy jsou skoro černé
    col = mix(col, INK, max(spot, line));
    #endif
  }
  float outline = smoothstep(0.15, 0.85, mask.x);
  #if defined(PLATE)
  gl_FragColor = vec4(empty ? 0.6 * fallen : dark, line, outline, empty ? 0.5 * step(0.5, fallen) : 1.0);
  #elif defined(RASTER)
  if (empty) {
    // Pozadí: světlý tón, který k zemi slábne.
    col = mix(vec3(1.0, 0.97, 0.86), vec3(0.62, 0.87, 0.93), smoothstep(0.1, 1.0, vUv.y)) * mix(1.0, 0.6, fallen);
    line = 0.0;
  }
  gl_FragColor = vec4(col, max(line, outline));
  #else
  col = mix(col, INK, outline);
  gl_FragColor = linearToOutputTexel(vec4(col * col, 1.0));
  #endif
}`;

// Zmenšení obrazu. Hrany, které kresba udělala zubaté, se podél svého směru vyhladí.
const shrinkShader = /* glsl */`
uniform sampler2D tColor;
uniform vec2 texel;
uniform float spread;
varying vec2 vUv;
vec3 at(vec2 uv) { return sqrt(max(texture2D(tColor, uv).rgb, 0.0)); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  vec2 d = texel * max(spread, 0.35);
  vec3 a = at(vUv + d * vec2(-1.0, -1.0)), b = at(vUv + d * vec2(1.0, -1.0)), c = at(vUv + d * vec2(-1.0, 1.0)), e = at(vUv + d);
  vec3 col = 0.25 * (a + b + c + e);
  vec2 x = vec2(texel.x, 0.0), y = vec2(0.0, texel.y);
  vec2 slope = vec2(luma(at(vUv + x)) - luma(at(vUv - x)), luma(at(vUv + y)) - luma(at(vUv - y)));
  float steep = length(slope);
  if (steep > 0.06) {
    vec2 along = vec2(-slope.y, slope.x) / steep * texel;
    vec3 smoothed = (at(vUv - 1.6 * along) + at(vUv - 0.7 * along) + at(vUv + 0.7 * along) + at(vUv + 1.6 * along)) * 0.25;
    col = mix(col, smoothed, 0.7 * smoothstep(0.06, 0.2, steep));
  }
  gl_FragColor = linearToOutputTexel(vec4(col * col, 1.0));
}`;

const UP = new THREE.Vector3(0, 1, 0);

export class Comic extends Drawing {
  // sun: { toLight, fitShadow } směr světla a stíny přizpůsobené záběru (sun.js).
  // lights: { key, bounce } hlavní a okolní světlo scény.
  constructor(renderer, sun, lights) {
    super(renderer);
    this.sun = sun;
    this.lights = lights;
    this.light = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.shape = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.crease = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    Object.assign(this.uniforms, {
      tFlat: { value: this.target.texture },
      tLight: { value: this.light.texture },
      unproject: { value: new THREE.Matrix4() },
      focal: { value: 1 },
      anchor: { value: new THREE.Vector2() },
      ground: { value: new THREE.Vector2(0.0004, 1) },
      horizon: { value: new THREE.Vector2(5, 8) },
      scale: { value: 1 },
    });
    this.lightPass = this.pass(lightShader, this.uniforms);
    this.creasePass = this.pass(creaseShader, this.uniforms);
    const drawing = { ...this.uniforms, tCrease: { value: this.crease.texture }, tInk: { value: this.ink.texture }, tShape: { value: this.shape.texture } };
    this.finishPass = this.pass(fragmentShader, drawing);
    /** Čím je obraz udělaný: tuš, rytina, nebo čtyřbarvotisk. @type {'comic' | 'engraving' | 'raster'} */
    this.medium = 'comic';
    this.paint = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.soft = this.paint.clone();
    this.softer = this.paint.clone();
    const craft = (define, shader) => {
      const base = this.pass(fragmentShader, drawing);
      base.defines = { [define]: '' };
      return { base, finish: this.pass(shader, { ...this.uniforms, tPaint: { value: this.paint.texture }, tSoft: { value: this.soft.texture } }) };
    };
    this.crafts = { engraving: craft('PLATE', engravingShader), raster: craft('RASTER', rasterShader) };
    const blur = (from, x, y) => this.pass(blurShader, { ...this.uniforms, tPaint: { value: from.texture }, along: { value: new THREE.Vector2(x, y) } });
    this.blurPasses = [blur(this.paint, 1, 0), blur(this.softer, 0, 1)];
    this.point = new THREE.Vector3();
  }

  // Zapne kresbu, která se s dálkou zjednodušuje, a vyhlazení: obraz se nakreslí větší a zmenší se.
  // limit: kolik bodů smí mít nejvýš.
  seeFar(limit = Infinity) {
    super.seeFar();
    for (const material of [this.lightPass, this.finishPass, ...Object.values(this.crafts).map(({ base }) => base)]) material.defines = { ...material.defines, FAR: '' };
    this.limit = limit;
    this.screen = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.shrinkPass = this.pass(shrinkShader, { tColor: { value: this.screen.texture }, texel: this.uniforms.texel, spread: { value: 0.5 } });
  }

  render(scene, camera) {
    const { renderer, uniforms: u } = this;
    const { key, bounce } = this.lights;
    if (this.limit) {
      const { x, y } = renderer.getDrawingBufferSize(this.size);
      this.oversample = THREE.MathUtils.clamp(Math.sqrt(this.limit / (x * y)), 1, 2);
      this.shrinkPass.uniforms.spread.value = 0.25 * this.oversample;
    }
    this.prepare(camera);
    const { x: w, y: h } = this.size;
    u.scale.value = renderer.getPixelRatio() * (this.oversample ?? 1);
    this.screen?.setSize(w, h);
    this.light.setSize(w, h);
    this.shape.setSize(w, h);
    this.crease.setSize(w, h);
    u.focal.value = 0.5 * h * camera.projectionMatrix.elements[5];

    const kept = [key, bounce].map((light) => ({ light, color: light.color.clone(), intensity: light.intensity }));
    const ground = bounce.groundColor.clone();
    const { environmentIntensity } = scene;
    const { autoUpdate } = renderer.shadowMap;
    // Jen barvy: bílé světlo ze všech stran. Kovy nemají vlastní barvu, vidí je odraz okolí.
    key.intensity = 0;
    bounce.color.set(1, 1, 1);
    bounce.groundColor.set(1, 1, 1);
    bounce.intensity = Math.PI;
    scene.environmentIntensity = 0.35;
    // Hlavní světlo jde s pohledem, posuvník ho otáčí kolem postavy. Jako u kresby je tak obličej vždy čitelný.
    camera.updateWorldMatrix(true, false);
    camera.getWorldDirection(this.point);
    const toLight = this.sun.toLight;
    const home = toLight.clone();
    toLight.applyAxisAngle(UP, Math.atan2(-this.point.x, -this.point.z));
    this.sun.fitShadow(camera);
    toLight.copy(home);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    u.unproject.value.copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    key.parent.getWorldPosition(this.point).setY(1.5).project(camera);
    u.anchor.value.set((this.point.x * 0.5 + 0.5) * w, (this.point.y * 0.5 + 0.5) * h);
    // Jen světlo: každé má svůj barevný kanál, takže se z jednoho obrazu přečtou obě.
    key.color.setRGB(1, 0, 0);
    key.intensity = Math.PI;
    bounce.color.setRGB(0, 0, 1);
    bounce.groundColor.setRGB(0, 0, 0);
    scene.environmentIntensity = 0;
    renderer.shadowMap.autoUpdate = false; // stíny už spočítal první průchod
    renderer.setRenderTarget(this.light);
    renderer.render(scene, camera);
    renderer.shadowMap.autoUpdate = autoUpdate;
    for (const { light, color, intensity } of kept) {
      light.color.copy(color);
      light.intensity = intensity;
    }
    bounce.groundColor.copy(ground);
    scene.environmentIntensity = environmentIntensity;

    this.outline();
    this.draw(this.lightPass, this.shape);
    this.draw(this.creasePass, this.crease);
    const craft = this.crafts[this.medium];
    if (craft) {
      this.paint.setSize(w, h);
      this.draw(craft.base, this.paint);
      if (this.medium === 'raster') {
        this.soft.setSize(w, h);
        this.softer.setSize(w, h);
        this.draw(this.blurPasses[0], this.softer);
        this.draw(this.blurPasses[1], this.soft);
      }
    }
    this.draw(craft?.finish ?? this.finishPass, this.screen ?? null);
    if (this.screen) this.draw(this.shrinkPass, null);
  }
}
