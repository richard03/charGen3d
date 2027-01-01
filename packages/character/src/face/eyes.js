import * as THREE from 'three';
import { inked } from './skin.js';

/** Směr k hlavnímu světlu ve scéně, nastavuje ho aplikace. Podle něj se kreslí kaustika v duhovce. */
export const KEY_LIGHT = { value: new THREE.Vector3(0, 1, 1).normalize() };

export const IRIS = 0.60; // úhlový poloměr duhovky v radiánech

/**
 * Styl 2D podle toho v obrazu barev pozná oko a nenechá ho zapadnout do stínu. Běžné plochy mají průhlednost nejvýš 1.
 * Okraj duhovky a zornice mají o 1 víc: styl je vytáhne stejnou tuší jako linky víček.
 */
export const EYE_MARK = 2;

// Oko kreslené přímo v shaderu: bělmo, duhovka s vlákny a tmavým okrajem a zornice. Nepotřebuje texturu ani trojúhelníky navíc.
// Směr se počítá v klidovém tvaru od středu oka, takže sedí při každé velikosti a úrovni detailu.
export class Eyes {
  constructor(shape, life) {
    this.life = life;
    this.color = { value: new THREE.Color() };
    this.realism = { value: 0 }; // 0 = výrazné oči pro kreslený styl, 1 = tlumené podle skutečného oka
    for (const data of shape.meshes) {
      if (data === shape.skin) continue;
      const center = new THREE.Box3().setFromArray(data.position0).getCenter(new THREE.Vector3());
      data.mesh.geometry.setAttribute('restPosition', new THREE.BufferAttribute(data.position0, 3));
      data.mesh.material = this.material(center);
    }
  }

  material(center) {
    // Vlhký povrch oka a rohovka dávají ostrý odlesk navíc nad matnějším bělmem (čirá vrstva).
    const material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.motion = this.life.motion;
      shader.uniforms.gaze = this.life.gaze;
      shader.uniforms.irisColor = this.color;
      shader.uniforms.realism = this.realism;
      shader.uniforms.inked = inked;
      shader.uniforms.eyeCenter = { value: center };
      shader.uniforms.keyLight = KEY_LIGHT;
      // Směr ke kameře v klidových souřadnicích oka: duhovka leží pod rohovkou, takže se při pohledu z boku posune.
      shader.vertexShader = `attribute vec3 restPosition;\nuniform vec3 eyeCenter;\nvarying vec3 vEye;\nvarying vec3 vToCamera;\nvarying vec3 vToLight;\nuniform vec3 keyLight;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEye = restPosition - eyeCenter;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          mat3 toWorld = mat3(modelMatrix);
          #ifdef USE_SKINNING
            toWorld = mat3(modelMatrix * skinMatrix);
          #endif
          vToCamera = transpose(toWorld) * (cameraPosition - (modelMatrix * vec4(transformed, 1.0)).xyz);
          vToLight = transpose(toWorld) * keyLight;`);
      shader.fragmentShader = `uniform vec4 motion; uniform vec2 gaze; uniform vec3 irisColor; uniform float realism; uniform float inked;\nvarying vec3 vEye;\nvarying vec3 vToCamera;\nvarying vec3 vToLight;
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
        vec3 irisDir = normalize(eye - vec3(gaze, 0.0));
        float r = acos(clamp(irisDir.z, -1.0, 1.0)) / ${IRIS.toFixed(2)};
        // Paralaxa pod rohovkou: paprsek se láme dovnitř oka, duhovka se tedy ukáže kousek dál od kamery.
        vec3 view = normalize(vToCamera);
        vec3 slide = view - eye * dot(view, eye);
        irisDir = normalize(irisDir - slide * 0.1 * (1.0 - smoothstep(0.9, 1.15, r)));
        r = acos(clamp(irisDir.z, -1.0, 1.0)) / ${IRIS.toFixed(2)};
        // Skutečná duhovka má průměr asi 12 mm, kreslená je o něco větší.
        r *= mix(1.0, 1.12, realism);
        float soft = clamp(fwidth(r), 0.02, 0.3);
        float around = atan(irisDir.y, irisDir.x);
        float fibres = fibre(around, 46.0, 1.0) * 0.6 + fibre(around + r * 0.15, 90.0, 7.0) * 0.4;
        // Duhovka pohlcuje víc světla, než kolik ukazuje vybraný odstín, a barvu má méně sytou.
        vec3 pigment = mix(irisColor, mix(vec3(dot(irisColor, vec3(0.2126, 0.7152, 0.0722))), irisColor, 0.68) * 0.62, realism);
        vec3 iris = pigment * (0.38 + 1.05 * fibres);
        iris = mix(iris, iris * 1.5 + 0.02 * (1.0 - realism), 1.0 - smoothstep(0.40, 0.74, r));
        iris *= mix(1.0, 0.22, smoothstep(0.82, 1.0, r)); // tmavý okraj duhovky
        // Rohovka soustředí světlo na stranu duhovky odvrácenou od něj (kaustika).
        vec3 lightIn = normalize(vToLight);
        iris *= 1.0 + 0.55 * smoothstep(0.2, 0.9, dot(normalize(irisDir.xy - vec2(gaze)), -lightIn.xy) * 0.5 + 0.5) * smoothstep(0.35, 0.8, r) * (1.0 - smoothstep(0.85, 1.0, r));
        iris *= 1.0 - (1.0 - smoothstep(0.34 - soft, 0.34 + soft, r)) * 0.985; // zornice
        vec3 white = mix(vec3(0.66, 0.64, 0.61), vec3(0.5, 0.32, 0.29), smoothstep(0.55, 1.0, abs(eye.x)));
        float lowerLid = -eye.y + 0.16 * eye.x * eye.x;
        white *= 1.0 - vec3(0.11,0.19,0.17) * smoothstep(0.12,0.38, lowerLid);
        white *= 1.0 - 0.35 * exp(-max(0.0, r - 1.0) * 9.0); // tmavší limbus přechází do bělma
        white *= 1.0 + 0.06 * (fibre(atan(eye.y, eye.x), 30.0, 3.0) - 0.5) * smoothstep(1.4, 2.2, r); // jemné žilky
        white *= mix(vec3(1.0), vec3(0.8, 0.77, 0.75), realism); // bělmo není bílé, prosvítají jím cévy
        diffuseColor.rgb = mix(iris, white, smoothstep(1.0 - soft, 1.0 + soft, r));
        // Víčka a řasy vrhají na oko stín: shora nejvíc, trochu i v koutcích a dole.
        diffuseColor.rgb *= 1.0 - 0.80 * smoothstep(-0.09, 0.42, eye.y + 0.43 * motion.x + eye.x * eye.x * 0.16);
        diffuseColor.rgb *= 1.0 - 0.56 * smoothstep(0.32, 0.94, abs(eye.x)) - 0.25 * smoothstep(0.25, 0.55, -eye.y);
        float inkLine = 0.0;
        if (inked > 0.0) {
          // Kresba tuší: čisté bělmo, sytá duhovka s černým okrajem, velká zornice a odlesk. Stín víčka je jen úzký pruh nahoře.
          // Zdálky okraj duhovky sílí, aby v obrazu nezmizel, a duhovka o něco povyroste.
          // Velikost bodu obrazu ve stejných jednotkách jako r. Přes fwidth(r) by vyšla v každém směru jiná a zornice by měla tvar kříže.
          float dot1 = 1.25 * max(length(dFdx(irisDir)), length(dFdy(irisDir))) / ${IRIS.toFixed(2)};
          float tiny = smoothstep(0.4, 0.9, dot1); // oko má na výšku jen pár bodů: zbude velká tmavá tečka v bělmu
          r /= 1.17 + 0.12 * smoothstep(0.06, 0.3, dot1) + 0.2 * tiny; // kreslené oči mají větší duhovku
          float ring = 1.0 - clamp(2.4 * dot1, 0.28, 0.56);
          vec3 drawn = irisColor * (0.75 + 0.5 * fibres) * mix(1.7, 1.0, smoothstep(0.45, 0.8, r)) + 0.025;
          drawn *= 1.0 - 0.96 * smoothstep(ring - soft, ring + soft, r);
          drawn *= 1.0 - 0.98 * (1.0 - smoothstep(0.42 - soft, 0.42 + soft, r));
          vec3 ball = vec3(0.86, 0.85, 0.82) * (1.0 - 0.3 * smoothstep(0.6, 1.0, abs(eye.x)));
          drawn *= 1.0 - 0.85 * tiny;
          drawn = mix(drawn, ball, smoothstep(1.0 - soft, 1.0 + soft, r));
          drawn *= 1.0 - 0.6 * (1.0 - smoothstep(0.08, 0.2, dot1)) * smoothstep(0.08, 0.26, eye.y + 0.43 * motion.x + eye.x * eye.x * 0.16);
          float glint = length(irisDir.xy - vec2(lightIn.x < 0.0 ? -0.2 : 0.2, 0.17));
          drawn = mix(drawn, vec3(0.95), (1.0 - tiny) * (1.0 - smoothstep(0.085 - 0.3 * soft, 0.085 + 0.3 * soft, glint)));
          float half1 = 0.5 * dot1;
          inkLine = smoothstep(ring - half1, ring + half1, r) * (1.0 - smoothstep(1.0 - half1, 1.0 + half1, r));
          inkLine = max(inkLine, 1.0 - smoothstep(0.42 - half1, 0.42 + half1, r));
          inkLine *= max(tiny, smoothstep(0.085 - half1, 0.085 + half1, glint));
          inkLine = max(inkLine, tiny * (1.0 - smoothstep(0.7, 1.1, r)));
          diffuseColor.rgb = mix(diffuseColor.rgb, drawn, inked);
        }`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>\ngl_FragColor.a = mix(gl_FragColor.a, ${EYE_MARK.toFixed(1)} + inkLine, inked);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.12, 0.24, smoothstep(0.95, 1.2, r));');
    };
    return material;
  }
}
