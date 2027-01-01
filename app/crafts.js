// Rytina a rastr: další způsoby, jak dokončit obraz stylu 2D (comic.js). Comic připraví plochy, stíny a linky,
// tady se z nich stanou ryté linky, nebo tiskové body.
import { common, noise } from './drawing.js';

const shared = /* glsl */`${common}${noise}
uniform sampler2D tPaint;  // co připravil comic.js
uniform float scale;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

// tPaint: r: jak má být místo tmavé, g: linka perem, b: obrys, a: 0 papír, 0.5 stín na zemi, 1 postava
export const engravingShader = /* glsl */`${shared}
const vec3 SHEET = vec3(0.945, 0.915, 0.84);
const vec3 BLACK = vec3(0.115, 0.095, 0.085);
void main() {
  vec4 plate = texture2D(tPaint, vUv);
  vec3 sheet = SHEET * (0.965 + 0.05 * noise(gl_FragCoord.xy / (90.0 * scale)) + 0.02 * hash(floor(gl_FragCoord.xy / scale)));
  float dark = clamp(plate.r, 0.0, 1.0);
  // Rovné šikmé linky přes celou obrazovku, při pohybu postavy stojí. Tón drží jen jejich tloušťka: i nejsvětlejší místo má vlas, i stín proužek papíru.
  float period = max(1.1 * ink, 3.2 * scale);
  float thick = 0.1 + 0.78 * dark;
  float d = abs(fract(dot(gl_FragCoord.xy, vec2(0.5736, 0.8192)) / period) - 0.5) * 2.0;
  float cover = 1.0 - smoothstep(thick - 1.2 / period, thick + 1.2 / period, d);
  cover = max(cover, max(plate.g, plate.b));
  cover *= 0.93 + 0.07 * noise(gl_FragCoord.xy / (1.3 * scale)); // barva na papíře nesedí úplně rovně
  vec3 col = mix(sheet, BLACK, cover);
  gl_FragColor = linearToOutputTexel(vec4(col * col, 1.0));
}`;

// Rozmazání v jednom směru.
export const blurShader = /* glsl */`${common}
uniform sampler2D tPaint;
uniform vec2 along;
void main() {
  vec4 sum = vec4(0.0);
  float weight = 0.0;
  for (int i = -7; i <= 7; i++) {
    float w = exp(-float(i * i) / 18.0);
    sum += w * texture2D(tPaint, vUv + along * texel * float(i) * 0.5 * ink);
    weight += w;
  }
  gl_FragColor = sum / weight;
}`;

// tPaint: rgb: barva, a: linka. tSoft: totéž rozmazané.
// Čtyřbarvotisk: každá barva se tiskne sítí bodů. Body jsou stejně daleko od sebe, sytost drží jen jejich velikost.
// Síť stojí, postava se hýbe pod ní.
export const rasterShader = /* glsl */`${shared}
uniform sampler2D tSoft;
const vec3 SHEET = vec3(0.9, 0.87, 0.78); // papír a barvy v lineárním světle
const vec3 CYAN = vec3(0.01, 0.36, 0.78);
const vec3 MAGENTA = vec3(0.78, 0.02, 0.22);
const vec3 YELLOW = vec3(1.0, 0.8, 0.02);
const vec3 BLACK = vec3(0.022, 0.02, 0.024);

// Rozklad na tiskové barvy: azurová, purpurová, žlutá a černá (podíl pokryté plochy).
vec4 plates(vec2 uv) {
  vec3 c = mix(texture2D(tPaint, uv).rgb, texture2D(tSoft, uv).rgb, 0.4);
  vec3 cmy = 1.0 - pow(clamp(c * 1.03, 0.0, 1.0), vec3(1.45)); // o něco světleji, rastr obraz ztmaví
  float gray = min(cmy.r, min(cmy.g, cmy.b));
  float k = 0.95 * pow(smoothstep(0.5, 0.97, gray), 1.6); // jen do opravdu tmavých míst, jinak by syté barvy zešedly
  // Barvy nejsou čisté: purpurová pohlcuje i trochu modré, azurová trochu zelené. O to se ostatní uberou.
  cmy -= vec3(0.2 * cmy.g, 0.3 * cmy.r + 0.15 * cmy.b, 0.35 * cmy.g);
  return vec4(max(cmy, 0.0) * (1.0 - 0.45 * k), k);
}
// Jedna barva: co z bodu obrazu zakryjí nejbližší tečky. way: natočení sítě, slip: nepřesný soutisk.
float dots(vec2 way, vec2 slip, vec4 plate, float period) {
  vec2 p = gl_FragCoord.xy - slip;
  vec2 q = vec2(dot(p, way), dot(p, vec2(-way.y, way.x))) / period;
  vec2 cell = floor(q - 0.5);
  float cover = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 centre = cell + vec2(i % 2, i / 2) + 0.5;
    vec2 at = (centre.x * way + centre.y * vec2(-way.y, way.x)) * period;
    float area = clamp(dot(plates(at * texel), plate), 0.0, 1.0);
    // Od tří čtvrtin plochy se tečky dotýkají a mezi nimi zbývají jen světlé ostrůvky.
    float radius = area < 0.785 ? sqrt(area / 3.14159265) : mix(0.5, 0.74, (area - 0.785) / 0.215);
    float soft = 0.7 / period;
    cover = max(cover, (1.0 - smoothstep(radius - soft, radius + soft, length(q - centre))) * smoothstep(0.015, 0.04, area));
  }
  return cover;
}
// Zesílená kresba, tenčí by se mezi body ztratila.
float drawn() {
  float line = texture2D(tPaint, vUv).a;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5235988;
    line = max(line, smoothstep(0.52, 0.72, texture2D(tPaint, vUv + vec2(cos(a), sin(a)) * 0.24 * ink * texel).a));
  }
  return smoothstep(0.25, 0.5, line);
}
void main() {
  float period = clamp(1.4 * ink, 3.0 * scale, 4.6 * scale);
  vec2 q = gl_FragCoord.xy / scale;
  // Azurová, purpurová a černá sdílejí jednu síť. Kdyby byla každá natočená jinak, skládaly by se v ploše do rušivých růžiček.
  // Žlutá je skoro neviditelná, ta natočená být může.
  vec2 way = vec2(0.9659258, 0.2588190);
  float y = dots(vec2(1.0, 0.0), vec2(0.0), vec4(0.0, 0.0, 1.0, 0.0), period);
  float c = dots(way, vec2(0.5, -0.3) * scale, vec4(1.0, 0.0, 0.0, 0.0), period);
  float m = dots(way, vec2(-0.4, 0.4) * scale, vec4(0.0, 1.0, 0.0, 0.0), period);
  float k = dots(way, vec2(0.0), vec4(0.0, 0.0, 0.0, 1.0), period);
  float worn = 0.94 + 0.06 * noise(q / 1.4); // barva na hrubém papíře nekryje úplně
  vec3 col = SHEET * (0.95 + 0.07 * noise(q / 2.2) + 0.03 * noise(vec2(q.x / 14.0, q.y / 2.0)));
  col *= mix(vec3(1.0), YELLOW, y * worn) * mix(vec3(1.0), CYAN, c * worn) * mix(vec3(1.0), MAGENTA, m * worn) * mix(vec3(1.0), BLACK, k * worn);
  // Tmavší plochy jsou podbarvené, aby mezi body nesvítil bílý papír. Světlé pozadí zůstává čistě z bodů.
  vec3 tint = mix(texture2D(tPaint, vUv).rgb, texture2D(tSoft, vUv).rgb, 0.4);
  float gray = 1.0 - max(tint.r, max(tint.g, tint.b));
  col = mix(col, SHEET * tint * tint * 1.15, 0.5 * smoothstep(0.04, 0.35, gray));
  col = mix(col, SHEET * BLACK * 0.5, drawn()); // kresba se tiskne plnou černou, sytější než body
  gl_FragColor = linearToOutputTexel(vec4(col, 1.0));
}`;
