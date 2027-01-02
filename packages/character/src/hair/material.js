// Materiál vlasů a vousů: průsvitnost pramenů, šednutí, lesk a kresba ve stylu 2D.
import * as THREE from 'three';
import { inked } from '../face/skin.js';
import { RELIEF } from './painted.js';
import { hairTextures } from './textures.js';

/**
 * Styl 2D: značka vlasů v průhlednosti barevného obrazu (viz app/comic.js). Prameny mají jinou než copy a plášť,
 * u kterých se kreslí i záhyby. Mezi hodnotami musí zůstat odstup kvůli vyhlazeným hranám.
 */
export const HAIR_MARK = { spike: 0.1, root: 0.25, strand: 0.35, rope: 0.6 }; // root: okraj, kde vousy vyrůstají z kůže, ten obrys nemá

const CUT = 0.6; // od jakého krytí bitmapy kreslí vlasy neprůhledné jádro

// solid: neprůhledné jádro, zapisuje hloubku a vrhá stín. soft: co z bitmapy zbylo, tedy průsvitné konečky
// a odstávající vlasy, se prolne do scény. Lesk se táhne napříč prameny jako na skutečných vlasech.
// Další parametry jsou uniformy, které mění Hair: hairAge (šediny a řídnutí), sway (pohup), strandMaps (malované prameny,
// viz painted.js). headCenter je střed hlavy v klidu.
export function hairMaterial(kind, { hairAge, sway, strandMaps, headCenter }) {
  const { strands, curls, roots } = hairTextures();
  const soft = kind === 'soft';
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.85, envMapIntensity: 0.3, map: strands, side: THREE.DoubleSide, alphaTest: soft ? 0.004 : CUT, transparent: soft, depthWrite: !soft,
  });
  // Průsvitné konečky značku pod sebou nemění.
  if (soft) Object.assign(material, { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  material.customProgramCacheKey = () => `hair-${kind}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.hairAge = hairAge;
    shader.uniforms.sway = sway;
    shader.uniforms.curls = { value: curls };
    shader.uniforms.roots = { value: roots };
    shader.uniforms.painted = strandMaps.map;
    shader.uniforms.paintedFlow = strandMaps.flow;
    shader.uniforms.inked = inked;
    shader.uniforms.headCenter = { value: headCenter };
    const shared = 'varying vec3 vRest;\nvarying vec3 vSide;\nvarying float vFuzz;\nvarying float vShell;\nvarying float vRoot;\nvarying vec2 vCard;\nvarying float vTemple;\n';
    shader.vertexShader = `attribute float temple;\nattribute float swayWeight;\nattribute float fuzz;\nattribute float shell;\nattribute float root;\nattribute vec2 card;\nuniform vec3 sway;\nuniform float inked;\nuniform vec3 headCenter;\n${shared}${shader.vertexShader}`
      // Kreslené vlasy stínuje tvar celého účesu, ne každý pramen zvlášť; jinak by se stín rozpadl na skvrny.
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      vec3 bulk = position - headCenter;
      bulk.y = max(bulk.y, 0.0);
      objectNormal = mix(objectNormal, normalize(bulk + vec3(0.0, 0.001, 0.0)), inked * (shell > 0.5 ? 0.85 : 0.35));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vRest = position;\nvSide = normal;\nvFuzz = fuzz;\nvShell = shell;\nvRoot = root;\nvCard = card;\nvTemple = temple;
      transformed += sway * swayWeight;`);
    shader.fragmentShader = `uniform float inked;\nuniform vec2 hairAge; uniform sampler2D curls;\nuniform sampler2D roots;\nuniform sampler2D painted;\nuniform sampler2D paintedFlow;\n${shared}${shader.fragmentShader}`
      // Původní barva vrcholu musí být známá před přimícháním stříbrných vlasů.
      .replace('#include <color_fragment>', '')
      .replace('#include <map_fragment>', `
      #include <color_fragment>
      vec4 strand = texture2D(map, vMapUv);
      bool isPainted = vShell > 8.5;
      if (isPainted) {
        // Prameny obtisknuté do textury: r odstín, g výška, b číslo pramene, a krytí.
        strand = texture2D(painted, vMapUv);
      } else if (vShell > 4.5) {
        // Chomáček ježka: plný uprostřed, na okrajích a ke špičce se rozpadá na jednotlivé vlasy.
        strand.a *= 1.0 - smoothstep(0.35, 1.0, abs(vCard.x) + 0.35 * vMapUv.y);
      } else if (vShell > 3.5) {
        // Jemné vlasy u čela zůstávají průsvitné i uprostřed pásku.
        strand.a = vCard.y * 0.51 * (1.0 - smoothstep(0.1, 1.0, abs(vCard.x)));
      } else if (vShell > 0.5) {
        // Pramen: okraje roztřepené vlas po vlasu, začátek se pozvolna vynoří z vrstvy pod ním.
        float ragged = texture2D(roots, vec2(vMapUv.x * 5.0, vMapUv.y * 0.6)).r - 0.5;
        strand.a *= 1.0 - smoothstep(0.45, 1.0, abs(vCard.x) + ragged * 0.6);
        strand.a *= smoothstep(0.0, 1.0, vCard.y * 1.3 + ragged * 0.5);
      } else if (vFuzz > 0.5) {
        // Kudrlinky nemají směr, promítají se ze tří stran podle natočení povrchu.
        vec3 w = pow(abs(normalize(vSide)), vec3(4.0));
        vec3 q = vRest * 11.0;
        float curl = (texture2D(curls, q.zy).r * w.x + texture2D(curls, q.xz).r * w.y + texture2D(curls, q.xy).r * w.z) / (w.x + w.y + w.z);
        // Vnější vrstvy tvoří jen nejvyšší kudrlinky, obrys je proto načechraný.
        strand = vec4(vec3(0.16 + curl * 0.85), vFuzz < 1.5 ? 1.0 : smoothstep(0.0, 0.16, curl - 0.2 - 0.11 * (vFuzz - 1.0)));
      }
      // U kůže vlasy řídnou: vlas po vlasu mizí, až zbude jen malba na kůži jako u vyholené hlavy.
      if (vRoot > 0.001) {
        float n = texture2D(roots, vec2(vMapUv.x * 3.0, vMapUv.y * 1.5)).r;
        float threshold = mix(0.27, 0.86, n);
        strand.a *= 1.0 - smoothstep(threshold - 0.14, threshold + 0.14, vRoot);
      }
      ${soft ? `if (strand.a >= ${CUT.toFixed(2)}) discard; // to už nakreslilo jádro` : ''}
      // Vlasy šednou nejdřív na spáncích a nad ušima, vršek a vousy později.
      float silver = mix(mix(0.25 * hairAge.x, min(1.0, 2.4 * hairAge.x), vTemple), hairAge.x, smoothstep(0.45, 1.0, hairAge.x));
      // Tmavší kořínky a mírně světlejší konce, plynule po délce pramene.
      float lift = mix(0.83, 1.06, smoothstep(0.0, 0.88, vMapUv.y)) * (1.0 - 0.22 * vRoot);
      // Stejný odstín po celé délce pramene. Při oddálení splyne do průměru.
      float strandId = vMapUv.x * 164.0;
      float seedHair = isPainted ? strand.b : fract(sin(floor(strandId) * 17.371 + vShell * 9.43) * 1254.51);
      float grey = mix(1.0 - step(silver, seedHair), silver, isPainted ? 0.5 : 0.44 + 0.56 * smoothstep(0.35, 1.5, fwidth(strandId)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.64, 0.63, 0.60) * (0.22 + 0.78 * silver * silver), grey);
      strand.a *= 1.0 - hairAge.y * (0.18 + 0.36 * step(0.5, vShell));
      diffuseColor.rgb *= strand.r * 2.0 * (isPainted ? 1.0 : mix(lift, 1.0, step(0.5, vFuzz)));
      if (inked > 0.0) {
        // Styl 2D: hladká plocha a na ní řídké tenké tahy ve směru vlasu. Tah začíná a končí v různé výšce a ke koncům se ztenčuje.
        vec3 plain = mix(vColor.rgb, vec3(0.64, 0.63, 0.60) * (0.22 + 0.78 * silver * silver), silver);
        plain *= 0.7; // barevný průchod má víc než plné světlo
        bool curls = vFuzz > 0.5;
        if (vShell < 0.5 && !curls) plain *= 1.25; // plášť pod prameny je ztmavený, v ploché kresbě by dělal skvrny
        float across = isPainted ? strand.b * 7.0 : vMapUv.x * 42.0;
        float id = floor(across);
        float seed = fract(sin(id * 12.9898 + vShell * 4.1) * 43758.5453);
        float along = isPainted ? fract(vMapUv.y * 3.0) : vMapUv.y;
        float reach = 0.55 + 0.6 * fract(seed * 57.3), middle = 0.3 + 0.55 * fract(seed * 91.7);
        float body = max(0.0, 1.0 - pow(abs(along - middle) / (0.5 * reach), 2.0));
        float wide = fwidth(vMapUv.x * 42.0);
        float pen = (0.7 + 1.2 * body) * wide * step(seed, 0.72) * step(0.001, body);
        float ink = isPainted ? smoothstep(0.42, 0.3, strand.r) : 1.0 - smoothstep(pen * 0.6, pen + 0.001, abs(fract(across) - 0.5));
        ink *= 1.0 - smoothstep(0.22, 0.5, wide); // zdálky by se tahy slily
        if (curls) ink = smoothstep(0.4, 0.28, strand.r);
        if (vShell > 4.5 && !isPainted) ink = vShell > 5.5 ? 0.0 : step(seed, 0.12) * smoothstep(0.4, 0.1, abs(vCard.x)) * 0.6;
        plain *= 0.97 + 0.12 * (fract(seed * 31.7) - 0.5);
        diffuseColor.rgb = mix(plain, plain * 0.1, clamp(ink, 0.0, 1.0));
      }
      diffuseColor.a *= strand.a;`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      ${soft ? '' : `gl_FragColor.a = mix(gl_FragColor.a, vShell > 4.5 && vShell < 8.5 ? ${HAIR_MARK.spike} : isPainted ? mix(${HAIR_MARK.root}, ${HAIR_MARK.strand}, smoothstep(0.35, 0.9, vCard.y)) : vShell > 0.5 ? ${HAIR_MARK.strand} : ${HAIR_MARK.rope}, inked);`}`)
      // Rub pláště je vidět hlavně v záhybech, kde se plášť přeloží. Svítí se proto jako líc, jinak by záhyby
      // byly tmavé zuby. Vnitřek účesu tmavý zůstane, ten ztmavuje barva vrcholů.
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      normal *= faceDirection;
      if (isPainted) {
        // Reliéf pramenů: sklon výšky v textuře nakloní normálu, stejně jako bump mapa.
        vec2 across = vec2(texture2D(painted, vMapUv + dFdx(vMapUv)).g, texture2D(painted, vMapUv + dFdy(vMapUv)).g) - strand.g;
        across *= ${RELIEF.toFixed(4)} * 0.6;
        vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
        vec3 r1 = cross(py, normal), r2 = cross(normal, px);
        float det = dot(px, r1) * faceDirection;
        normal = normalize(abs(det) * normal - sign(det) * (across.x * r1 + across.y * r2));
      }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      // Lesk vlasů (Kajiya–Kay): vlas je tenký válec, odlesk tvoří pruh napříč prameny. Bílý pruh odráží povrch vlasu,
      // druhý, posunutý ke konečkům, prošel vlasem a má jeho barvu. Směr vlasu je směr, kterým roste v.
      #if NUM_DIR_LIGHTS > 0
      if (vFuzz < 0.5) {
        vec3 dpx = dFdx(-vViewPosition);
        vec3 dpy = dFdy(-vViewPosition);
        vec2 dux = dFdx(vMapUv);
        vec2 duy = dFdy(vMapUv);
        vec3 along = cross(dpy, normal) * dux.y + cross(normal, dpx) * duy.y;
        if (isPainted) {
          vec2 way = texture2D(paintedFlow, vMapUv).rg * 2.0 - 1.0; // směr pramene v textuře
          along = along * way.y + (cross(dpy, normal) * dux.x + cross(normal, dpx) * duy.x) * way.x;
        }
        if (dot(along, along) > 1e-20) {
          along = normalize(along);
          float grain = strand.r * 2.0; // jednotlivé vlasy lesknou každý trochu jinak
          for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
            vec3 L = directionalLights[i].direction;
            vec3 H = normalize(L + geometryViewDir);
            float facing = smoothstep(-0.1, 0.35, dot(normal, L));
            // Posun pruhu se mění vlas od vlasu, takže lesk nesleduje hrany sítě.
            // Na šikmém pohledu rozšiř pruh podle velikosti pixelu.
            float shift = (grain - 1.0) * 0.35;
            float t1 = dot(normalize(along + normal * (0.1 + shift)), H);
            float t2 = dot(normalize(along - normal * (0.2 - shift)), H);
            float blur = clamp(length(vec2(dux.x, duy.x)) * 30.0, 0.0, 1.0);
            float first = pow(max(0.0, 1.0 - t1 * t1), mix(48.0, 19.0, blur)) * (1.0 - 0.36 * blur);
            float second = pow(max(0.0, 1.0 - t2 * t2), 12.0);
            reflectedLight.directSpecular += directionalLights[i].color * facing * grain * (isPainted ? 0.7 : vShell > 0.5 ? 1.0 : 0.4)
              * (mix(vec3(0.01), diffuseColor.rgb * 0.04, 0.5) * first + diffuseColor.rgb * 0.1 * second);
          }
        }
      }
      #endif`);
  };
  return material;
}
