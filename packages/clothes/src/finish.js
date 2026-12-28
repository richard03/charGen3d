import { patchSurface } from '@chargen/common';

// Rozměr opakování v metrech, váhy jednotlivých kanálů pro mikroreliéf.
const finishes = {
  linen:   [0.105, [0.12, 0.88, 0, 0]],
  wool:    [0.175, [0.42, 0.58, 0, 0]],
  leather: [0.19,  [0.24, 0, 0.76, 0]],
  steel:   [0.24,  [0.16, 0, 0, 0.84]],
};

// Opotřebení: x = 0 nové, 1 obnošené, y = 1 se záplatami, z = 1 s nýty.
export const surfaceLook = (g) => [g.wear === 'worn' || g.wear === 'patched' ? 1 : 0, g.wear === 'patched' ? 1 : 0, g.studs === 'yes' ? 1 : 0];

const wearFunctions = `
  float wearHash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }`;
// Vzor se kreslí do roviny, ke které je povrch nejblíž přivrácený. Na přechodu rovin se záplaty a nýty zmenší do ztracena.
const wearShader = `
  if (wearLook.x + wearLook.z > 0.0) {
    vec3 side = surfaceWeights / max(0.00001, dot(surfaceWeights, vec3(1.0)));
    float most = max(side.x, max(side.y, side.z));
    float clear = smoothstep(0.02, 0.3, 2.0 * most - 1.0 + min(side.x, min(side.y, side.z)));
    vec2 face = most == side.z ? texturePoint.xy : most == side.x ? texturePoint.zy : texturePoint.xz;
    float plane = most == side.z ? sign(texturePoint.z) : most == side.x ? 5.0 + sign(texturePoint.x) : 9.0;
    float fine = length(fwidth(face));
    if (wearLook.x > 0.0) {
      // Vybledlá a zašpiněná místa, na kovu a kůži odřeniny.
      float stain = surfaceAt(0.9 * texturePoint + 0.13).r + 0.6 * surfaceAt(3.1 * texturePoint).r;
      diffuseColor.rgb *= 1.0 - 0.34 * smoothstep(0.04, 0.3, stain) * vec3(0.8, 1.0, 1.15);
      float hard = max(metal, grainWeights.b);
      float chip = smoothstep(0.14, 0.24, -stain + 0.3 * tooth * (1.0 - metal));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.35 + 0.04, 0.6 * chip * (0.35 + 0.65 * hard));
      relief -= 0.0003 * chip * grainWeights.b;
      for (int k = 0; k < 2; k++) {
        vec2 cell = face / (k == 0 ? 0.085 : 0.05) + float(k) * 3.7;
        vec2 id = floor(cell);
        float seed = wearHash(id + plane * 7.0 + float(k) * 31.0);
        if (seed > 0.3 + 0.35 * hard) continue;
        float turn = 6.2832 * wearHash(id + 5.0 + plane);
        vec2 q = (fract(cell) - 0.5) * (k == 0 ? 0.085 : 0.05);
        q = vec2(cos(turn) * q.x + sin(turn) * q.y, cos(turn) * q.y - sin(turn) * q.x);
        float reach = (k == 0 ? 0.03 : 0.018) * (0.5 + 0.5 * wearHash(id + 11.0));
        q.y += 0.0015 * sin(q.x * 160.0 + seed * 40.0);
        float width = 0.0011 * (1.0 - smoothstep(0.3 * reach, reach, abs(q.x)));
        float px = max(fine, 0.0003);
        float cutLine = clamp((width - abs(q.y)) / px + 0.5, 0.0, 1.0) * step(abs(q.x), reach) * min(1.0, 0.0022 / px);
        diffuseColor.rgb *= 1.0 - 0.72 * cutLine;
        diffuseColor.rgb += 0.1 * hard * clamp((width - abs(q.y - 0.0016)) / px + 0.5, 0.0, 1.0) * step(abs(q.x), reach);
        relief -= 0.0006 * cutLine;
      }
    }
    if (wearLook.y > 0.0) {
      vec2 cell = face / 0.17 + 0.31;
      vec2 id = floor(cell);
      float seed = wearHash(id * 1.7 + plane * 3.0);
      if (seed < 0.5) {
        vec2 q = (fract(cell) - 0.5) * 0.17 - 0.022 * vec2(wearHash(id + 2.0) - 0.5, wearHash(id + 8.0) - 0.5);
        float turn = 0.9 * (wearHash(id + 17.0) - 0.5);
        q = vec2(cos(turn) * q.x + sin(turn) * q.y, cos(turn) * q.y - sin(turn) * q.x);
        vec2 size = clear * mix(vec2(0.026), vec2(0.046), vec2(wearHash(id + 3.0), wearHash(id + 6.0)));
        vec2 d = abs(q) - size;
        float edge = max(d.x, d.y) + 0.0022 * sin(q.x * 190.0) * sin(q.y * 170.0 + 1.0) * (1.0 - metal);
        float px = max(fine, 0.0003);
        float inside = clamp(0.5 - edge / px, 0.0, 1.0) * step(0.3, clear);
        float other = wearHash(id + 23.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(vec3(0.5, 0.47, 0.42), vec3(1.4, 1.3, 1.08), other) + 0.015, inside);
        // Tmavý okraj, stehy kolmo přes něj; na plechu nýty v rozích.
        diffuseColor.rgb *= 1.0 - 0.7 * step(0.3, clear) * (1.0 - smoothstep(0.0009, 0.0011 + 1.4 * px, abs(edge)));
        float along = d.x > d.y ? q.y : q.x;
        float thread = step(abs(fract(along / 0.0085) - 0.5), 0.17) * (1.0 - smoothstep(0.0036, 0.0046, abs(edge)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.04, 0.032), 0.85 * thread * (1.0 - metal) * step(0.3, clear) * (1.0 - smoothstep(0.002, 0.006, fine)));
        float rivet = length(abs(q) - size + 0.0085);
        float head = metal * step(0.5, clear) * (1.0 - smoothstep(0.0032, 0.0036 + px, rivet));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.41, 0.4) * (1.0 - 0.75 * smoothstep(0.0022, 0.0034, rivet)), head);
        relief += 0.0009 * inside + 0.0012 * head;
      }
    }
    if (wearLook.z > 0.0) {
      vec2 cell = face / 0.052;
      cell.x += 0.5 * mod(floor(cell.y), 2.0);
      float r = length(fract(cell) - 0.5) * 0.052;
      float size = 0.0062 * smoothstep(0.1, 0.5, clear);
      float px = max(fine, 0.0003);
      float head = step(0.002, size) * clamp((size - r) / px + 0.5, 0.0, 1.0);
      float dome = sqrt(max(0.0, 1.0 - r * r / max(size * size, 1e-8)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46, 0.43, 0.38) * mix(0.18, 1.0, smoothstep(0.35, 0.75, dome)), head);
      relief += 0.0022 * dome * head;
    }
  }`;

// look: { value: surfaceLook(g) }, dá se měnit i na hotovém materiálu.
export function finish(shader, material, look) {
  const [size, weights] = finishes[material];
  shader.uniforms.tileSize = { value: size };
  shader.uniforms.grainWeights = { value: weights };
  shader.uniforms.wearLook = look;
  shader.vertexShader = `attribute vec3 cutPoint;
    varying vec3 texturePoint;
    ${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
    texturePoint = cutPoint;`);
  shader.fragmentShader = `varying vec3 texturePoint;
    uniform float tileSize;
    uniform vec4 grainWeights;
    uniform vec3 wearLook;
    ${shader.fragmentShader}`
    .replace('#include <color_fragment>', `#include <color_fragment>
      float tooth = dot(texelDetail, grainWeights);
      float patina = surfaceAt(2.17 * texturePoint + 0.37).r;
      float metal = grainWeights.a;
      diffuseColor.rgb *= 1.0 + (0.41 - 0.20 * metal) * texelDetail.r
        + vec3(0.33,0.40,0.47) * patina + 0.42 * tooth;
      float relief = tooth * (0.00052 - metal * 0.00042);
      ${wearShader}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + 0.28 * tooth - 0.22 * patina, 0.16, 1.0);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      // Gradient výšky na povrchu v souřadnicích kamery (Mikkelsen).
      vec3 dx = -dFdx(vViewPosition), dy = -dFdy(vViewPosition);
      vec3 rx = cross(dy, normal), ry = cross(normal, dx);
      float area = dot(dx, rx);
      vec3 slope = dFdx(relief) * rx + dFdy(relief) * ry;
      normal = normalize(normal - slope * sign(area) / max(abs(area), 1e-12));`);
  patchSurface(shader, 'texturePoint / tileSize');
  shader.fragmentShader = shader.fragmentShader.replace('void main() {', `${wearFunctions}\n  void main() {`);
}
