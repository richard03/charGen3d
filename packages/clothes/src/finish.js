import { patchSurface } from '@chargen/common';

// Rozměr opakování v metrech, váhy jednotlivých kanálů pro mikroreliéf.
const finishes = {
  linen:   [0.105, [0.12, 0.88, 0, 0]],
  wool:    [0.175, [0.42, 0.58, 0, 0]],
  leather: [0.19,  [0.24, 0, 0.76, 0]],
  steel:   [0.24,  [0.16, 0, 0, 0.84]],
};

export function finish(shader, material) {
  const [size, weights] = finishes[material];
  shader.uniforms.tileSize = { value: size };
  shader.uniforms.grainWeights = { value: weights };
  shader.vertexShader = `attribute vec3 cutPoint;
    varying vec3 texturePoint;
    ${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
    texturePoint = cutPoint;`);
  shader.fragmentShader = `varying vec3 texturePoint;
    uniform float tileSize;
    uniform vec4 grainWeights;
    ${shader.fragmentShader}`
    .replace('#include <color_fragment>', `#include <color_fragment>
      float tooth = dot(texelDetail, grainWeights);
      float patina = surfaceAt(2.17 * texturePoint + 0.37).r;
      float metal = grainWeights.a;
      diffuseColor.rgb *= 1.0 + (0.41 - 0.20 * metal) * texelDetail.r
        + vec3(0.33,0.40,0.47) * patina + 0.42 * tooth;
      float relief = tooth * (0.00052 - metal * 0.00042);`)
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
}
