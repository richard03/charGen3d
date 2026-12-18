// Kreslený vzhled: scéna se vykreslí do textury a teprve celý obraz se „domaluje“.
// Díky tomu platí pro všechny materiály včetně vlastních shaderů pleti, vlasů a látek.
import * as THREE from 'three';

const vertexShader = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const fragmentShader = /* glsl */`
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float near;
uniform float far;
uniform float ink;     // tloušťka linky v pixelech obrazovky
varying vec2 vUv;

float viewZ(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, near, far);
}
// Pracujeme s vnímaným jasem. Prahy v lineárním prostoru by slily oči,
// obočí a stíny do jedné šedé plochy.
vec3 colorAt(vec2 uv) {
  vec3 c = texture2D(tColor, uv).rgb;
  #ifdef TONE_MAPPING
  c = toneMapping(c);
  #endif
  return sqrt(clamp(c, 0.0, 1.0));
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  vec3 base = colorAt(vUv);
  float z = viewZ(vUv);
  if (z >= far * 0.99) {
    gl_FragColor = linearToOutputTexel(vec4(base * base, 1.0));
    return;
  }

  float y = luma(base);
  vec3 sum = base * 2.0;
  float weight = 2.0;
  float surround = 0.0;
  vec2 gradient = vec2(0.0);
  float outline = 0.0;
  // Dva soustředné vzorky odliší okraj siluety od drobných změn hloubky.
  // Obrys vede po bližší straně hrany, bez derivací přes sousední trojúhelníky.
  float gap = 0.045 + 0.014 * z;
  for (int i = 0; i < 8; i++) {
    float angle = float(i) * 0.78539816;
    vec2 stepUV = vec2(cos(angle), sin(angle)) * texel * ink;
    float inner = smoothstep(gap, 1.8 * gap, viewZ(vUv + 0.55 * stepUV) - z);
    float outer = smoothstep(gap, 1.8 * gap, viewZ(vUv + stepUV) - z);
    outline += 0.65 * inner + 0.35 * outer;

    // Bilaterální filtr zachová kontrast zorniček, víček i úst.
    vec3 c = colorAt(vUv + 0.68 * stepUV);
    vec3 diff = c - base;
    float w = exp2(-95.0 * dot(diff, diff));
    sum += c * w;
    weight += w;
    float neighbor = luma(colorAt(vUv + 1.9 * stepUV));
    surround += neighbor / 8.0;
    gradient += vec2(cos(angle), sin(angle)) * (neighbor - y) * 0.25;
  }

  vec3 col = sum / weight;
  float light = luma(col);
  float x = light * 4.5;
  float band = (floor(x) + smoothstep(0.41, 0.59, fract(x))) / 4.5;
  float level = mix(light, band, 0.76);
  // Tmavá strana lokálního kontrastu tvoří barevnou kresbu uvnitř obličeje.
  float accent = smoothstep(0.025, 0.17, surround - y + 0.24 * length(gradient));
  level += 0.45 * (y - light) + 0.24 * clamp(y - surround, -0.2, 0.2);
  col = vec3(level) + 1.23 * (col - light);
  col *= mix(vec3(0.88, 0.87, 0.98), vec3(1.04, 1.0, 0.96), smoothstep(0.18, 0.8, light));
  col *= 1.0 - 0.69 * accent;
  float edge = smoothstep(0.20, 1.35, outline) * (1.0 - smoothstep(6.0, 10.0, z));
  col = mix(clamp(col, 0.0, 1.0), vec3(0.065, 0.045, 0.065), edge);
  gl_FragColor = linearToOutputTexel(vec4(col * col, 1.0));
}`;

export class Toon {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = false;
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    });
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        tColor: { value: this.target.texture },
        tDepth: { value: this.target.depthTexture },
        texel: { value: new THREE.Vector2() },
        near: { value: 0.1 },
        far: { value: 50 },
        ink: { value: 2 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.size = new THREE.Vector2();
  }

  render(scene, camera) {
    const { renderer } = this;
    if (!this.enabled) return renderer.render(scene, camera);
    renderer.getDrawingBufferSize(this.size);
    const { x: w, y: h } = this.size;
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    const u = this.material.uniforms;
    u.texel.value.set(1 / w, 1 / h);
    u.near.value = camera.near;
    u.far.value = camera.far;
    // Linka asi 2–3 CSS pixely, na velké obrazovce o něco silnější.
    u.ink.value = renderer.getPixelRatio() * THREE.MathUtils.clamp(h / renderer.getPixelRatio() / 350, 2, 3.2);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.camera);
  }
}
