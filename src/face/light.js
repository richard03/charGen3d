import * as THREE from 'three';

// Jak světlo dopadá na kůži. Standardní materiál počítá kůži jako matný plast: tvrdý přechod do stínu, jeden lesk.
// Skutečná kůže světlo pouští pod povrch, kde se rozptýlí (červená složka nejdál), a lesk má dvě vrstvy.
// Tady je to v levné podobě bez dalšího vykreslovacího průchodu:
// 1. Přechod do stínu je měkčí a do červena (předpočítaný rozptyl podle Pennera, zde analyticky). Míra roste
//    se zakřivením povrchu: na nose, uších a prstech je rozptyl vidět víc než na zádech.
// 2. Okraj vrženého stínu je do červena, protože světlo pod kůží doputuje i kousek do stínu.
// 3. Dva laloky lesku (ostrý a rozmazaný) jako u digitálních lidí Epicu.
// 4. Tenká místa (uši, prsty) proti světlu prosvítají červeně.
// 5. Póry jako jemný reliéf, jen když jsou na obrazovce dost velké.

const PARS = /* glsl */`
float skinCurve;     // zakřivení povrchu v 1/m
float skinThin;      // 0–1, jak moc místo prosvítá
vec3 skinRaw;        // barva světla před stínem

vec3 skinDiffuse(float dotNL) {
  // Šířka rozptylu po kanálech: červená zatéká nejdál do stínu, modrá skoro vůbec.
  vec3 w = vec3(0.5, 0.2, 0.13) * (0.55 + 0.45 * smoothstep(8.0, 70.0, skinCurve));
  return pow(clamp((dotNL + w) / (1.0 + w), 0.0, 1.0), 1.0 + w);
}

vec3 skinShadow(float lit) {
  return pow(vec3(lit), vec3(0.55, 1.0, 1.12));
}

vec3 skinTransmit(vec3 lightDir, vec3 viewDir, vec3 normal) {
  float back = clamp(dot(viewDir, -normalize(lightDir + normal * 0.35)), 0.0, 1.0);
  return skinThin * pow(back, 3.0) * vec3(0.75, 0.17, 0.09);
}

vec3 skinBump(vec3 position, vec3 normal, float height) {
  // Reliéf z derivací výšky v obrazovce (Mikkelsen), výška v metrech.
  vec3 sx = dFdx(position);
  vec3 sy = dFdy(position);
  vec3 r1 = cross(sy, normal);
  vec3 r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
  return normalize(abs(det) * normal - grad);
}
`;

// Upraví fragment shader fyzikálního materiálu. Proměnné skinThin a výška pórů skinPores musí nastavit kód barvy.
export function skinLighting(fragmentShader) {
  const pars = THREE.ShaderChunk.lights_physical_pars_fragment
    .replace('vec3 irradiance = dotNL * directLight.color;', `vec3 irradiance = dotNL * directLight.color;
      vec3 skinIrradiance = skinDiffuse(dot(geometryNormal, directLight.direction)) * directLight.color;`)
    .replace('vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );', `
      PhysicalMaterial wide = material;
      wide.roughness = min(1.0, material.roughness * 1.35);
      PhysicalMaterial sharp = material;
      sharp.roughness = material.roughness * 0.8;
      vec3 specularBRDF = mix(BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, sharp ),
        BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, wide ), 0.4);`)
    .replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', `
      reflectedLight.directDiffuse += skinIrradiance * diffuseBRDF * ( 1.0 - F )
        + skinRaw * skinTransmit(directLight.direction, geometryViewDir, geometryNormal) * material.diffuseColor;`);
  const lights = THREE.ShaderChunk.lights_fragment_begin
    .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tskinRaw = directLight.color;')
    .replace(/directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \].*?vDirectionalShadowCoord\[ i \] \) : 1\.0);/,
      'directLight.color *= skinShadow($1);')
    // Bodová a reflektorová světla scéna nemá, ať ale shader platí i pro ně.
    .replace('getPointLightInfo( pointLight, geometryPosition, directLight );', 'getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\tskinRaw = directLight.color;')
    .replace('getSpotLightInfo( spotLight, geometryPosition, directLight );', 'getSpotLightInfo( spotLight, geometryPosition, directLight );\n\t\tskinRaw = directLight.color;');
  for (const [text, chunk] of [['skinDiffuse(dot', pars], ['skinShadow(', lights], ['skinRaw = directLight.color', lights]]) {
    if (!chunk.includes(text)) throw new Error(`Shader kůže: three.js změnil kód osvětlení (${text})`);
  }
  return fragmentShader
    .replace('#include <lights_physical_pars_fragment>', `${PARS}\n${pars}`)
    .replace('#include <lights_fragment_begin>', lights)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      skinCurve = length(fwidth(normalize(vNormal))) / max(length(fwidth(vViewPosition)), 1e-6);
      normal = skinBump(-vViewPosition, normal, skinPores);`);
}
