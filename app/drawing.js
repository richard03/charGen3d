// Společný základ kreslených stylů: scéna se vykreslí do textury, z hloubky se najdou obrysy a comic.js obraz domaluje.
// Díky tomu platí pro všechny materiály včetně vlastních shaderů pleti, vlasů a látek.
import * as THREE from 'three';

const vertexShader = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const common = /* glsl */`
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
`;

export const noise = /* glsl */`
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)),
                          dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + 1.0, vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
`;

const depthShader = /* glsl */`${common}
// Medián z kříže pěti hloubek odstraní jednotlivé díry i vyčnívající
// vzorky vlasů. Filtrujeme jen geometrii pro linku, barva pramenů zůstane.
void main() {
  vec2 uv = vUv;
  vec2 x = vec2(texel.x, 0.0), y = vec2(0.0, texel.y);
  vec2 a = vec2(texture2D(tDepth, uv-x).r, texture2D(tDepth, uv-y).r);
  vec2 b = vec2(texture2D(tDepth, uv+x).r, texture2D(tDepth, uv+y).r);
  vec2 lo = min(a, b), hi = max(a, b);
  float l = max(lo.x, lo.y), h = min(hi.x, hi.y);
  float depth = clamp(texture2D(tDepth, uv).r, min(l, h), max(l, h));
  float z = -perspectiveDepthToViewZ(depth, near, far);
  gl_FragColor = vec4(packDepthToRG(z / far), 0.0, 1.0);
}

`;

// Maska vzniká na obou stranách skoku. V každém směru porovnáme protilehlé
// sousedy. Osamělý pixel v průsvitných vlasech nevytvoří samostatný obrys.
// FAR: scéna viděná z dálky (stagePainter.js). Obrys nemizí, jen ho nemá podlaha.
export const maskShader = /* glsl */`${common}
#ifdef FAR
uniform mat4 unproject;
#endif
uniform sampler2D tSurface;
float surface(vec2 uv) {
  return far * unpackRGToDepth(texture2D(tSurface, uv).rg);
}

void main() {
  float z = surface(vUv);
  vec2 support = vec2(0.0);
  float closest = z;
  vec2 nearest = vUv;
  for (int i = 0; i < 4; i++) {
    float a = float(i) * 0.78539816;
    vec2 d = round(vec2(cos(a), sin(a))) * texel;
    float p = surface(vUv + d), q = surface(vUv - d);
    float front = min(p, q);
    if (front < closest) { closest = front; nearest = vUv + (p < q ? d : -d); }
    // Plynulý sklon (například podlaha v dálce) není zlom.
    float jump = abs(abs(p - z) - abs(q - z));
    #ifdef FAR
    float gap = 0.03 + 0.002 * front;
    #else
    float gap = 0.045 + 0.014 * front;
    #endif
    support.x += smoothstep(0.32, 0.58, jump);
    support.y += smoothstep(gap, 1.8 * gap, jump);
  }
  vec2 edges = smoothstep(vec2(1.0), vec2(3.0), support);
  #ifdef FAR
  vec4 at = unproject * vec4(vec3(nearest, texture2D(tDepth, nearest).x) * 2.0 - 1.0, 1.0);
  edges *= step(0.02, at.y / at.w);
  #else
  edges *= 1.0 - smoothstep(6.0, 10.0, closest);
  #endif
  gl_FragColor = vec4(edges, 0.0, 1.0);
}`;

const expandShader = /* glsl */`${common}
uniform sampler2D tMask;
void main() {
  // Rozšíření spojité masky podle šířky pera. Na siluetě překryjeme
  // i smíšené pixely pozadí z MSAA. Vnitřní hrany zůstanou užší.
  vec2 line = texture2D(tMask, vUv).rg;
  float radius = 0.5 * ink - 1.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.78539816;
    vec2 d = vec2(cos(a), sin(a)) * texel;
    line.x = max(line.x, texture2D(tMask, vUv + d * radius).r);
    if (radius > 1.0) line.x = max(line.x, texture2D(tMask, vUv + d * 0.5 * radius).r);
    if (ink > 4.0) line.y = max(line.y, texture2D(tMask, vUv + d * (0.25 * ink - 1.0)).g);
  }
  float edge = max(line.x, line.y * 0.78);
  gl_FragColor = vec4(edge, line.y, 0.0, 1.0);
}`;

export class Drawing {
  /** Kolikrát jemněji se kreslí, než je vidět. @type {number} */ oversample;

  constructor(renderer) {
    this.renderer = renderer;
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    });
    this.mask = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RGFormat, depthBuffer: false });
    this.ink = this.mask.clone();
    const u = this.uniforms = {
      texel: { value: new THREE.Vector2() },
      near: { value: 0.1 },
      far: { value: 50 },
      ink: { value: 2 },
      tDepth: { value: this.target.depthTexture },
    };
    const pass = this.pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false,
    });
    // Dvě textury RG8 se střídají. Po detekci hran můžeme hloubku
    // v první textuře přepsat rozšířenou maskou.
    this.depthPass = pass(depthShader, u);
    this.maskPass = pass(maskShader, { ...u, tSurface: { value: this.ink.texture } });
    this.expandPass = pass(expandShader, { ...u, tMask: { value: this.mask.texture } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.maskPass);
    this.quad.frustumCulled = false;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.size = new THREE.Vector2();
  }

  // Scéna viděná z dálky: obrys s dálkou nemizí a podlaha ho nemá.
  seeFar() {
    this.uniforms.unproject ??= { value: new THREE.Matrix4() };
    this.maskPass = this.pass(maskShader, { ...this.uniforms, tSurface: { value: this.ink.texture } });
    this.maskPass.defines = { FAR: '' };
  }

  // Tloušťka linky v bodech, na velké obrazovce o něco silnější.
  lineWidth(h, ratio) { return ratio * THREE.MathUtils.clamp(h / ratio / 290, 2.4, 4); }

  prepare(camera) {
    const { renderer } = this;
    renderer.getDrawingBufferSize(this.size).multiplyScalar(this.oversample ?? 1).round();
    const { x: w, y: h } = this.size;
    this.target.setSize(w, h);
    this.mask.setSize(w, h);
    this.ink.setSize(w, h);
    const u = this.uniforms;
    u.texel.value.set(1 / w, 1 / h);
    u.near.value = camera.near;
    u.far.value = camera.far;
    u.ink.value = this.lineWidth(h, renderer.getPixelRatio() * (this.oversample ?? 1));
  }

  draw(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.camera);
  }

  // Obrysy z hloubky do textury ink.
  outline() {
    this.draw(this.depthPass, this.ink);
    this.draw(this.maskPass, this.mask);
    this.draw(this.expandPass, this.ink);
  }
}
