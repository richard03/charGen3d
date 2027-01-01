// Realistický vzhled: studiové osvětlení, zastínění koutů a jemnější stíny. Kreslený styl má vlastní průchod v toon.js.
import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

// Fotografické studio pro odrazy a měkké světlo: velký softbox u hlavního světla, slabší výplň z druhé strany,
// kontrový pruh vzadu a světlá podlaha. Hlavní softbox stojí v ose +z, na úhel světla se natočí celé prostředí.
export function studioEnvironment(renderer) {
  const room = new THREE.Scene();
  const box = new THREE.BoxGeometry();
  const wall = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.21, 0.23), side: THREE.BackSide }));
  wall.scale.set(20, 12, 20);
  const panel = (color, power, size, azimuth, elevation) => {
    const mesh = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) }));
    const a = THREE.MathUtils.degToRad(azimuth), e = THREE.MathUtils.degToRad(elevation);
    mesh.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(5.5);
    mesh.lookAt(0, 0, 0);
    mesh.scale.set(size[0], size[1], 0.05);
    room.add(mesh);
  };
  room.add(wall);
  panel('#fff1e2', 9, [2.6, 3.4], 0, 36);
  panel('#e6efff', 0.75, [8, 7], 95, 12);
  panel('#dbe8ff', 6, [1, 4], 180, 24);
  panel('#ffffff', 2.2, [4, 4], 0, 89);
  panel('#c9b3a2', 0.5, [8, 8], 0, -89);
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(room, 0.03);
  generator.dispose();
  room.traverse((/** @type {any} */ o) => o.material?.dispose());
  box.dispose();
  return texture;
}

const vertexShader = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const fragmentShader = /* glsl */`
uniform sampler2D tColor;
uniform sampler2D tShade;
varying vec2 vUv;
void main() {
  vec3 color = max(texture2D(tColor, vUv).rgb, 0.0);
  // Osamělé tmavé body a čárky široké jeden bod jsou chyby na hranách, skutečné zastínění je širší.
  vec2 x = vec2(1.0 / float(textureSize(tShade, 0).x), 0.0), y = vec2(0.0, 1.0 / float(textureSize(tShade, 0).y));
  float open = texture2D(tShade, vUv).r;
  open = max(open, max(min(texture2D(tShade, vUv - x).r, texture2D(tShade, vUv + x).r),
                       min(texture2D(tShade, vUv - y).r, texture2D(tShade, vUv + y).r)));
  // Zastínění platí pro světlo z okolí. Místa v přímém světle ho proto mají slabší.
  float bright = max(color.r, max(color.g, color.b));
  open = mix(open, 1.0, 0.45 * smoothstep(0.25, 1.1, bright));
  // Vícenásobný odraz (Jimenez 2016): v koutech barevného povrchu zůstává jeho barva, kůže se tedy stíní do červena, ne do šeda.
  vec3 albedo = 0.55 * mix(vec3(dot(color, vec3(0.333))), color, 0.6) / max(bright, 1e-4);
  vec3 a = 2.0404 * albedo - 0.3324;
  vec3 b = -4.7951 * albedo + 0.6417;
  vec3 c = 2.7552 * albedo + 0.6903;
  color *= max(vec3(open), ((open * a + b) * open + c) * open);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Normála se dopočítává z hloubky. Na obrysech a v prolukách mezi prameny se počítá přes dvě různé plochy, vyjde skoro
// kolmo k pohledu a zanechala by tmavé čárky. Takovým místům zastínění ubereme, stejně jako vzdálené podlaze.
function trustShade(shader) {
  const line = 'ao = pow(ao, scale);';
  if (!shader.includes(line)) throw new Error('Zastínění: three.js změnil shader GTAO');
  return shader.replace(line, `${line}
    float facing = dot(viewNormal, normalize(-viewPos));
    ao = mix(1.0, ao, smoothstep(0.08, 0.4, facing) * (1.0 - smoothstep(5.0, 9.0, -viewPos.z)));`);
}

export class Realistic {
  // key: hlavní světlo se stínem.
  constructor(renderer, key) {
    this.renderer = renderer;
    this.key = key;
    this.toLight = new THREE.Vector3(0, 2, 3); // od cíle ke světlu
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    });
    this.shade = null;
    this.finish = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, depthTest: false, depthWrite: false,
      uniforms: { tColor: { value: this.target.texture }, tShade: { value: null } },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.finish);
    this.quad.frustumCulled = false;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.size = new THREE.Vector2();
    this.focus = new THREE.Vector3();
    this.forward = new THREE.Vector3();
  }

  // Stínová mapa pokrývá jen to, co kamera vidí. Na portrétu tak má zlomek milimetru na bod
  // a zachytí i stín vlasů, víček a nosu.
  fitShadow(camera) {
    const { key, focus, forward } = this;
    const { shadow } = key;
    const home = key.parent.getWorldPosition(new THREE.Vector3());
    // Místo na ose pohledu nejblíž svislé ose postavy.
    camera.getWorldDirection(forward);
    focus.copy(camera.position).sub(home);
    const flat = forward.x ** 2 + forward.z ** 2;
    const distance = flat > 0.01 ? Math.max(0.1, -(focus.x * forward.x + focus.z * forward.z) / flat) : focus.y;
    focus.addScaledVector(forward, distance);
    focus.y = THREE.MathUtils.clamp(focus.y, 0, 2.2);
    const view = distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(1, camera.aspect);
    const reach = THREE.MathUtils.clamp(view * 1.4 + 0.1, 0.3, 2);
    key.target.position.copy(focus);
    key.position.copy(focus).add(this.toLight);
    Object.assign(shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    shadow.camera.updateProjectionMatrix();
    shadow.normalBias = Math.max(0.0012, 0.004 * reach);
    // Polostín široký asi 3 mm, v bodech stínové mapy.
    shadow.radius = THREE.MathUtils.clamp(0.0015 * shadow.mapSize.x / reach, 1, 5);
    return distance;
  }

  render(scene, camera) {
    const { renderer, target } = this;
    renderer.getDrawingBufferSize(this.size);
    const { x: w, y: h } = this.size;
    if (!this.shade) {
      this.shade = new GTAOPass(scene, camera, 1, 1, { depthTexture: target.depthTexture });
      this.shade.output = GTAOPass.OUTPUT.Off;
      this.shade.gtaoMaterial.fragmentShader = trustShade(this.shade.gtaoMaterial.fragmentShader);
      this.finish.uniforms.tShade.value = this.shade.gtaoMap;
    }
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    // Zastínění je hladké, stačí mu rozlišení v CSS pixelech.
    const ratio = Math.max(1, renderer.getPixelRatio());
    const sw = Math.ceil(w / ratio), sh = Math.ceil(h / ratio);
    if (this.shade.width !== sw || this.shade.height !== sh) this.shade.setSize(sw, sh);
    const distance = this.fitShadow(camera);
    // Zblízka záleží na víčkách a nosu, zdálky na podpaží a záhybech oděvu.
    const radius = THREE.MathUtils.clamp(distance * 0.1, 0.02, 0.22);
    this.shade.updateGtaoMaterial({ radius, thickness: radius * 1.5, distanceExponent: 1.4, scale: 1.25 });
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    /** @type {any} */ (this.shade).render(renderer, null, null);
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.camera);
  }
}
