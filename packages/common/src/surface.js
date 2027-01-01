import * as THREE from 'three';

// Jedna bezešvá mapa pro všechny postavy. R = nestejnoměrné barvivo,
// G = vlákna, B = zrno usně, A = kartáčování kovu. Vše jsou lineární data.
let tile;
export function surfaceTexture() {
  if (tile) return tile;
  const size = 512;
  const data = new Uint8ClampedArray(size * size * 4);
  let seed = 7943;
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296 - 0.5);
  const noise = Float32Array.from({ length: size * size }, random);
  const { lerp } = THREE.MathUtils;
  function sample(x, y, period) {
    const scale = size / period;
    const i = Math.floor(x / scale), j = Math.floor(y / scale);
    const u = x / scale - i, v = y / scale - j;
    const a = i % period, b = (i + 1) % period;
    const c = j % period * size, d = (j + 1) % period * size;
    return lerp(lerp(noise[c+a], noise[c+b], u), lerp(noise[d+a], noise[d+b], u), v);
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const grain = noise[i];
    const stain = sample(x,y,4) + sample(x,y,8) + sample(x,y,16) + sample(x,y,32);
    const fine = sample(x,y,64) + sample(x,y,128);
    const warp = Math.cos(x * Math.PI / 4 + stain);
    const weft = Math.cos(y * Math.PI / 4 - stain);
    data[4*i] = 128 + 86 * stain + 105 * fine + 90 * grain;
    data[4*i+1] = 128 + 68 * (warp + weft) + 85 * grain;
    data[4*i+2] = 70 + 210 * Math.abs(fine) + 80 * grain;
    data[4*i+3] = 128 + 95 * sample(x,y*16,256) + 100 * noise[y] + 70 * grain;
  }
  tile = new THREE.DataTexture(new Uint8Array(data.buffer), size, size);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.magFilter = THREE.LinearFilter;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.generateMipmaps = true;
  tile.needsUpdate = true;
  return tile;
}

/**
 * Přidá materiálu jemnou strukturu povrchu: v shaderu pak je vec4 texelDetail.
 * Vzorkujeme ve třech rovinách před deformací kostrou. Váhy z normály
 * odstraní protažení vzoru na bocích i závislost na rozložení UV švů.
 * @param {{ uniforms: Record<string, any>, vertexShader: string, fragmentShader: string }} shader shader z onBeforeCompile, upraví se na místě
 * @param {string} point výraz GLSL s místem v textuře (vec3)
 */
export function patchSurface(shader, point) {
  shader.uniforms.surfaceTile = { value: surfaceTexture() };
  shader.vertexShader = `varying vec3 surfaceWeights;
    ${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
    surfaceWeights = normal * normal;`);
  shader.fragmentShader = `uniform sampler2D surfaceTile;
    varying vec3 surfaceWeights;
    vec4 surfaceAt(vec3 p) {
      vec3 w = surfaceWeights / max(0.00001, dot(surfaceWeights,vec3(1.0)));
      return texture2D(surfaceTile, p.zy) * w.x
           + texture2D(surfaceTile, p.xz) * w.y
           + texture2D(surfaceTile, p.xy) * w.z - 0.5;
    }
    ${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
    vec4 texelDetail = surfaceAt(${point});`);
}
