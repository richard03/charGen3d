// Materiál kůže hlavy: řasy, líčení, pihy, rty, obočí, strniště a kresba stylu 2D na základním materiálu kůže.
import { patchSurface } from '@chargen/common';
import * as THREE from 'three';
import { correctiveShader } from '../body/correct.js';
import { HeadSurface } from '../hair/surface.js';
import { BROW_AREA } from '../hair/textures.js';
import { drawnFace, drawnMap, drawnMark, drawnUniforms } from './drawn.js';
import { animateSkin } from './life.js';
import { skinLighting } from './light.js';
import { bloodTint, farFace, inked, lidShade, skinFunctions, skinMarks, skinTone, skinWrinkles } from './skin.js';
import { inkStubble, inkWrinkles, strokeFunctions, strokeUniforms } from './strokes.js';

const { THETA } = HeadSurface;

// Strniště a pokožka pod vlasy se malují přímo do povrchu hlavy, nestojí žádné trojúhelníky.
// life a surface (HeadSurface) patří tělu, patchSkin upravuje shader zvenku (třeba kůže schovaná v látce).
// Ostatní jsou uniformy { value }, které mění Hair; lashes je síla řas.
export function paintSkin(base, { life, surface, patchSkin, lashes, detail, marks, flush, stubble, drawn, hairPaint, browPaint, browLine, eyeRim, eyeShadow, lips }) {
  const { data, center0 } = surface;
  data.mesh.geometry.setAttribute('restPosition', new THREE.BufferAttribute(data.position0, 3));
  const material = base.clone();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.motion = life.motion;
    shader.uniforms.mood = life.mood;
    shader.uniforms.skinDetail = detail;
    shader.uniforms.faceMarks = marks;
    shader.uniforms.inked = inked;
    shader.uniforms.skinFlush = flush;
    shader.uniforms.weary = life.weary;
    shader.uniforms.stubble = stubble;
    shader.uniforms.drawnMap = drawnMap;
    shader.uniforms.drawnCells = drawn;
    shader.uniforms.hairPaint = hairPaint;
    shader.uniforms.browPaint = browPaint;
    const eye = surface.eye0.clone().sub(center0);
    shader.uniforms.browLine = browLine;
    shader.uniforms.eyeRim = eyeRim;
    shader.uniforms.eyeShadow = eyeShadow;
    shader.uniforms.lidCenters = life.lidCenters;
    shader.uniforms.lidScale = life.lidScale;
    shader.uniforms.eyeAt = { value: new THREE.Vector4(eye.x, eye.y, eye.z, lashes) };
    shader.uniforms.lipColor = lips.color;
    shader.uniforms.lipStrength = lips.strength;
    shader.uniforms.lipShape = lips.shape;
    shader.uniforms.headCenter = { value: center0 };
    shader.vertexShader = `uniform vec3 lidCenters[2]; uniform vec2 lidScale;\nattribute vec3 restPosition;\nattribute float blood;\nuniform vec4 mood, motion, eyeAt, lipShape; uniform vec3 headCenter;\nvarying float lidTravel; varying vec3 vHead; varying float vBlood;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHead = restPosition - headCenter;\nvBlood = blood;' + animateSkin);
    shader.vertexShader = correctiveShader(shader.vertexShader);
    patchSkin?.(shader);
    shader.fragmentShader = `${drawnUniforms}${strokeUniforms}uniform vec4 motion; uniform vec4 skinDetail; uniform vec4 faceMarks; uniform float inked; uniform float skinFlush; uniform sampler2D hairPaint;\nuniform sampler2D browPaint;\nuniform vec3 lipColor;\nuniform float lipStrength;\nuniform vec4 lipShape;\nuniform vec4 eyeAt;\nuniform vec4 eyeShadow; uniform vec2 eyeRim;\nuniform float browLine[17];\nvarying float lidTravel; varying vec3 vHead; varying float vBlood;\n${skinFunctions}\n${strokeFunctions}\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
      // Řasy a stín kolem oka. Víčko leží na kouli, stačí tedy vzdálenost od jejího středu (v mm).
      vec3 eye = (vec3(abs(vHead.x), vHead.yz) - eyeAt.xyz) * 1000.0;
      ${skinTone}
      float lid = length(eye);
      if (vHead.z > 0.0 && eye.y > -50.0 && eye.y < 65.0) {
        vec2 uv = vec2(vHead.x * 1000.0, eye.y);
        vec2 cell = floor(uv / 3.2);
        float seed = fract(sin(dot(cell, vec2(41.123, 17.73))) * 43758.54);
        vec2 spot = fract(uv / 3.2) - 0.25 - 0.5 * fract(vec2(seed * 19.0, seed * 31.0));
        // Výrazné pihy jsou i větší, tmavší a sahají od čela po čelist.
        float many = smoothstep(0.5, 1.0, skinDetail.x);
        float mask = exp(-abs(eye.y + 17.0) * mix(0.085, 0.035, many)) * (1.0 - smoothstep(40.0, 62.0, abs(uv.x)));
        float freckles = (1.0 - smoothstep(0.06 + 0.2 * many * fract(seed * 7.0), 0.22 + 0.2 * many * fract(seed * 7.0), length(spot))) * step(seed, skinDetail.x * (1.0 - 0.3 * many));
        diffuseColor.rgb *= 1.0 - vec3(0.32, 0.48, 0.55) * (1.0 + 0.35 * many) * mask * freckles;
      }
      ${skinWrinkles}
      ${skinMarks}
      ${inkWrinkles}
      // Líčení v klidových souřadnicích sleduje víčka i při změně sklonu a velikosti očí.
      if (eyeShadow.a > 0.0 && lid < 42.0) {
        float x = eye.x / 15.0;
        float y = eye.y - 1.8 * x;
        float outerLid = smoothstep(-1.0, 0.8, x);
        float arch = 5.2 * max(0.0, 1.0 - x * x);
        // Stín slábne od záhybu víčka až k obočí. Výšku čteme ze stejné křivky jako chloupky.
        float sampleX = clamp(abs(vHead.x) * (16.0 / ${BROW_AREA.width}), 0.0, 16.0);
        int i = min(int(sampleX), 15);
        float browY = mix(browLine[i], browLine[i + 1], sampleX - float(i)) - 3.0 * skinDetail.w;
        float rise = smoothstep(arch, browY + 2.0, eye.y);
        float browFade = 1.0 - smoothstep(browY - 11.0, browY + 3.0, eye.y);
        // Za koutkem se stín lehce zvedá ke spánku a rozplývá se i podél spodního okraje.
        float wing = smoothstep(0.55, 1.9, x);
        float upperLid = smoothstep(-4.5, 2.5 + 6.0 * wing, y)
                       * (1.0 - 0.62 * rise) * browFade;
        float lowerLid = 0.28 * (1.0 - smoothstep(0.0, 7.0, abs(y + 0.8 * arch)));
        float edge = smoothstep(-1.5, -0.5, x) * (1.0 - smoothstep(0.65, 2.1, x));
        float mask = mix(lowerLid, 1.0, upperLid) * edge * smoothstep(-15.0, 5.0, eye.z);
        float alpha = eyeShadow.a * mask * mix(0.5, 1.0, outerLid) * (inked > 0.0 && drawnCells[1] >= 0.0 ? 0.5 : 1.0);
        vec3 pigment = sqrt(eyeShadow.rgb) * mix(1.0, 0.72, outerLid);
        vec3 tinted = mix(sqrt(diffuseColor.rgb), pigment, alpha);
        diffuseColor.rgb = tinted * tinted;
      }
      eye.y += lidTravel * 1000.0;
      ${lidShade}
      // Přirozené zastínění nosních dírek, koutků a vnitřku boltce.
      float nostril = patchAt(faceXY, vec2(9.5, -42.0), vec2(4.0, 2.7)) * smoothstep(0.08,0.094,vHead.z);
      float cornerShade = patchAt(faceXY, vec2(lipShape.y*1000.0, lipShape.x*1000.0-2.0+2.2*clamp(motion.y,0.0,1.0)), vec2(3.2,2.1));
      float ear = smoothstep(71.0,80.0,faceXY.x) * patchAt(vec2(vHead.z*1000.0,eye.y),vec2(-7,-20),vec2(9,12));
      diffuseColor.rgb *= 1.0 - vec3(0.52,0.6,0.61) * nostril - 0.29 * cornerShade * faceMask - vec3(0.18,0.35,0.32)*ear;
      // Boltce proti světlu prosvítají, prsty přidá osvětlení podle zakřivení.
      skinThin = smoothstep(0.066, 0.077, abs(vHead.x)) * patchAt(vec2(vHead.z*1000.0, eye.y), vec2(-9.0, -18.0), vec2(17.0, 26.0));
      float ala = patchAt(faceXY, vec2(12.0,-38.0), vec2(6.0,6.0));
      skinThin = max(skinThin, 0.46 * ala * smoothstep(0.08,0.11,vHead.z));
      float bloodAmount = vBlood + 0.4 * skinThin; // uši jsou prokrvené
      ${bloodTint}
      // Pigment a póry i mimo obličej, pod barvou rtů a vousů.
      diffuseColor.rgb *= 1.0 + texelDetail.r * vec3(0.10, 0.16, 0.18);
      float skinPores = texelDetail.b * 0.000055 + grain * 0.00002 + wrinkle * 0.001;
      ${drawnFace}
      // Rty: obrys se srdíčkem nahoře a obloukem dole, koutky klesají.
      float lipMask = 0.0;
      if (vHead.z > 0.0) {
        float across = min(abs(vHead.x) / lipShape.y, 1.0);
        float curve = 1.0 - across * across;
        float v = vHead.y + ${(center0.y - surface.eyeY).toFixed(5)} - lipShape.x + 0.002 * across * across;
        float bow = 1.0 - 0.22 * (1.0 - 0.75 * clamp(motion.y, 0.0, 1.0)) * exp(-vHead.x*vHead.x / 0.00001225);
        float inside = v > 0.0 ? lipShape.z * pow(curve, 0.8) * bow - v : lipShape.w * pow(curve, 0.7) + v;
        lipMask = smoothstep(-0.0014, 0.0015, inside) * smoothstep(0.0, 0.06, curve);
        // Barva je poloprůhledná, kůže pod ní prosvítá. Míchá se v odmocnině, tedy zhruba tak, jak světlost vnímá oko.
        vec3 tint = mix(sqrt(diffuseColor.rgb), sqrt(lipColor), lipStrength - skinDetail.z * 0.18);
        float lines = skinNoise(vec2(vHead.x * (970.0 - v*8500.0), v*160.0));
        tint *= 1.0 + 0.07 * lines * (1.0 - smoothstep(0.5, 1.6, pixel)) - 0.055 * smoothstep(0.0,0.004,v);
        diffuseColor.rgb = mix(diffuseColor.rgb, tint * tint * (1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.0015, abs(v)))), lipMask * (1.0 - 0.7 * scar.x));
      }
      if (vHead.y > -0.165) {
        float row = acos(vHead.y / length(vHead)) / ${THETA.toFixed(5)};
        if (row < 1.0) {
          vec4 paint = texture2D(hairPaint, vec2(atan(vHead.x, vHead.z) / 6.2831853, row));
          ${inkStubble}
          if (inked > 0.0) paint.a = mix(paint.a, smoothstep(0.02, 0.7, paint.a), smoothstep(12.0, 30.0, eye.y)); // ježek je v kresbě souvislá plocha
          diffuseColor.rgb = mix(diffuseColor.rgb, paint.rgb, paint.a);
        }
        // Obočí se promítá zepředu, na obě strany stejně.
        vec2 browUv = vec2(abs(vHead.x) / ${BROW_AREA.width}, (vHead.y + 0.003 * skinDetail.w + ${(center0.y - surface.eyeY - BROW_AREA.low).toFixed(5)}) / ${(BROW_AREA.high - BROW_AREA.low).toFixed(5)});
        vec4 brow = texture2D(browPaint, browUv); // mimo podmínku, jinak na hraně výřezu vzniká linka
        if (vHead.z > 0.0 && browUv.x < 1.0 && browUv.y > 0.0 && browUv.y < 1.0) {
          // Tahem tuší je obočí tmavé, plné a o něco silnější, i když jsou chloupky světlé.
          if (inked > 0.0) {
            float full = brow.a;
            for (int i = -1; i <= 1; i += 2) full = max(full, texture2D(browPaint, browUv + vec2(0.0, float(i) * 0.022)).a);
            if (drawnCells[0] >= 0.0) brow.a = 0.0; // obočí už nakreslila předloha
            else brow = mix(brow, vec4(brow.rgb * 0.08, smoothstep(mix(0.2, 0.08, smoothstep(3.0, 5.5, pixel)), mix(0.6, 0.3, smoothstep(3.0, 5.5, pixel)), full)), inked);
          }
          // Jizva obočí přeruší, chloupky v ní nerostou.
          diffuseColor.rgb = mix(diffuseColor.rgb, brow.rgb, brow.a * (1.0 - 0.9 * scar.x));
        }
      }
      ${farFace}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${drawnMark}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(mix(roughnessFactor - sheen, 0.44, lipMask) + grain * 0.11 + texelDetail.b * 0.16, 0.32, 0.86);');
    patchSurface(shader, 'vHead * 12.0');
    shader.fragmentShader = skinLighting(shader.fragmentShader)
      .replace('normal = skinBump(', 'skinThin = max(skinThin, smoothstep(70.0, 160.0, skinCurve) * step(0.17, length(vHead)));\n      normal = skinBump(');
  };
  return material;
}
