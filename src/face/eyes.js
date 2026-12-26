import * as THREE from 'three';

const IRIS = Math.asin(6 / 12); // duhovka o průměru 12 mm na oční kouli s poloměrem 12 mm

// Oko kreslené přímo v shaderu: bělmo, duhovka s vlákny a tmavým okrajem a zornice. Nepotřebuje texturu ani trojúhelníky navíc.
// Směr se počítá v klidovém tvaru od středu oka, takže sedí při každé velikosti a úrovni detailu.
export class Eyes {
  constructor(shape) {
    this.color = { value: new THREE.Color() };
    for (const data of shape.meshes) {
      if (data === shape.skin) continue;
      const center = new THREE.Box3().setFromArray(data.position0).getCenter(new THREE.Vector3());
      data.mesh.geometry.setAttribute('restPosition', new THREE.BufferAttribute(data.position0, 3));
      data.mesh.material = this.material(center);
    }
  }

  material(center) {
    const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.irisColor = this.color;
      shader.uniforms.eyeCenter = { value: center };
      shader.vertexShader = `attribute vec3 restPosition;\nuniform vec3 eyeCenter;\nvarying vec3 vEye;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEye = restPosition - eyeCenter;');
      shader.fragmentShader = `uniform vec3 irisColor;\nvarying vec3 vEye;
        float fibre(float a, float n, float seed) {
          // Náhodná světlost vlákna, plynulá a navazující dokola.
          float x = (a / 6.2831853 + 0.5) * n;
          float i = floor(x);
          vec2 h = fract(sin(mod(vec2(i, i + 1.0), n) * 12.9898 + seed) * 43758.5453);
          return mix(h.x, h.y, smoothstep(0.0, 1.0, fract(x)));
        }
        ${shader.fragmentShader}`
        .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 eye = normalize(vEye);
        float r = acos(clamp(eye.z, -1.0, 1.0)) / ${IRIS.toFixed(2)};
        float soft = clamp(fwidth(r), 0.02, 0.3);
        float around = atan(eye.y, eye.x);
        float fibres = fibre(around, 46.0, 1.0) * 0.6 + fibre(around + r * 0.15, 90.0, 7.0) * 0.4;
        vec3 iris = irisColor * (0.6 + 0.75 * fibres);
        iris = mix(iris, iris * 1.5 + 0.02, smoothstep(0.75, 0.45, r));
        iris *= mix(1.0, 0.22, smoothstep(0.74, 1.0, r)); // tmavý okraj duhovky
        iris *= 1.0 - smoothstep(0.36 + soft, 0.36 - soft, r) * 0.985; // zornice
        vec3 white = mix(vec3(0.59, 0.56, 0.54), vec3(0.62, 0.42, 0.37), smoothstep(1.4, 2.6, r) * 0.6);
        diffuseColor.rgb = mix(iris, white, smoothstep(1.0 - soft, 1.0 + soft, r));
        // Víčka a řasy vrhají na oko stín: shora nejvíc, trochu i v koutcích a dole.
        diffuseColor.rgb *= 1.0 - 0.72 * smoothstep(-0.15, 0.44, eye.y);
        diffuseColor.rgb *= 1.0 - 0.5 * smoothstep(0.45, 0.95, abs(eye.x)) - 0.25 * smoothstep(0.25, 0.55, -eye.y);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.07, 0.3, smoothstep(0.95, 1.2, r));');
    };
    return material;
  }
}
