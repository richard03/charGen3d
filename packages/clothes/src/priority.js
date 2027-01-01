import * as THREE from 'three';
import { hasFaulds } from './armor.js';

const { smoothstep } = THREE.MathUtils;

// Přednost vrchní vrstvy. Volné látky se v pohybu občas o kousek protnou a noha se jich dotkne. Aby spodní vrstva
// neprobleskla skrz vrchní, posune se při kreslení každá vrstva v hloubce podle pořadí. Mění se jen hloubka, na obraze
// zůstává všechno na svém místě. Platí jen pod pasem, kde látka visí volně: výš kusy pevně sedí.
// - Vrchní kus je o STEP blíž než ten pod ním.
// - Co má být podle střihu schované pod šosy (nad jejich lemem), ustoupí za každé z nich o RETREAT. Platí to i pro nohy.
// - Na odvrácené straně těla je vidět rub látky, ta ustoupí za všechno, co je uvnitř.
// - Ruce a rukávy jsou před vším kromě pláště, jinak by se bořily do šosů, o které se opírají.
// Atribut lift: x = posun na přivrácené straně (m, kladný ke kameře), y = kost pánve, z = výška pasu v klidu,
// w = posun na odvrácené straně, pro ruce 1 + nejmenší posun. Síť bez atributu má x = 0, w = 1 a neposouvá se.
const STEP = 0.02;
const RETREAT = 0.1;
const ARMS = 0.5; // na rukou a rukávech stačí mezi vrstvami menší odstup, platí ale v každé výšce
// legs = pláty na nohou.
const LOOSE = new Set(['shirt', 'skirt', 'tunic', 'vest', 'gambeson', 'mail', 'coat', 'legs', 'armor', 'belt', 'gloves', 'cape']);
const ARM = /^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)_/;

// layers: [klíč, položka] zevnitř ven, parts: sítě podle klíče, skin: síť kůže, geometry: její úplná geometrie.
export function setPriority(layers, parts, skin, geometry, { waist, centerZ }, size) {
  const items = [...new Set(layers.map(([, item]) => item))].filter((item) => LOOSE.has(item));
  const { bones } = skin.skeleton, pelvis = bones.findIndex((b) => b.name === 'pelvis'), arm = bones.map((b) => ARM.test(b.name));
  const top = (items.length - Number(items.at(-1) === 'cape')) * STEP;
  // Volné šosy: výška lemu, a jestli jsou vpředu rozepnuté (pak zakrývají jen záda).
  const skirts = layers.flatMap(([key, item], order) => {
    const mesh = parts.get(key), rest = mesh?.geometry.attributes.restPosition;
    if (!key.endsWith(':tube') || !rest || item === 'cape') return [];
    let bottom = Infinity;
    for (let i = 0; i < rest.count; i++) bottom = Math.min(bottom, rest.getY(i));
    return [{ order, item, bottom, open: mesh.cloth.open }];
  });
  const set = (geo, { own = 0, arms = true, cloth = false, plate = false, above, from = 0, to = 0.08 }) => {
    const { skinIndex, skinWeight, position, cutPoint = position, restPosition } = geo.attributes, n = position.count;
    // Jen u volné látky je restPosition už ve velikosti postavy a zůstává stejná i při pohybu.
    const p = cloth ? restPosition : cutPoint;
    let { lift } = geo.attributes;
    if (lift?.count !== n) geo.setAttribute('lift', lift = new THREE.BufferAttribute(new Float32Array(4 * n), 4));
    for (let i = 0; i < n; i++) {
      let share = 0;
      if (arms) for (let j = 0; j < 4; j++) if (arm[skinIndex.getComponent(i, j)]) share += skinWeight.getComponent(i, j);
      if (share > 0.5) { lift.setXYZW(i, top * size, pelvis, waist, 1 + (ARMS * own + (plate ? 0.012 : 0)) * size); continue; } // nárameník je navrchu i proti kyrysu
      const y = p.getY(i), loose = size * smoothstep(waist - y, from * size, to * size);
      let covers = 0;
      if (loose) for (const { bottom, open } of above) {
        const behind = open ? smoothstep(centerZ - p.getZ(i) - 0.5 * Math.abs(p.getX(i)), 0, 0.04 * size) : 1;
        covers += behind * smoothstep(y - bottom, 0, 0.04 * size);
      }
      const near = own - RETREAT * covers;
      // Rukáv nesmí ležet před okrajem zádového plátu. Kyrys má proto před rukávem přednost v každé výšce.
      if (plate && !covers) { lift.setXYZW(i, Math.max(1e-6, loose - ARMS * size) * own, pelvis, waist, 1 + ARMS * own * size); continue; }
      lift.setXYZW(i, loose * near, pelvis, waist, loose * (cloth ? -own - RETREAT * skirts.length : near));
    }
    lift.needsUpdate = true;
  };
  layers.forEach(([key, item], order) => {
    const mesh = parts.get(key);
    if (!mesh?.isSkinnedMesh) return;
    set(mesh.geometry, {
      own: (items.indexOf(item) + 1) * STEP, arms: !mesh.cloth, cloth: Boolean(mesh.cloth),
      above: skirts.filter((s) => s.order > order && s.item !== item),
      ...(item === 'armor' && { plate: true, ...(hasFaulds(mesh) ? { from: -0.16, to: -0.06 } : { from: -0.05, to: 0 }) }), // spodní okraj zbroje
      ...(item === 'belt' && { from: -0.1, to: -0.05 }), // opasek leží přímo v pase, šosy pod ním se v pohybu nadouvají
      ...(item === 'cape' && { from: -0.3, to: -0.15 }), // plášť visí i přes ruce, přednost má už od lopatek
    });
  });
  set(geometry, { above: skirts });
}

export function clearPriority(geometry) {
  const { lift } = geometry.attributes;
  if (lift) { lift.array.fill(0); lift.needsUpdate = true; }
}

export function priorityVertex(vertexShader) {
  return `attribute vec4 lift;\n${vertexShader}`.replace('#include <project_vertex>', `#include <project_vertex>
    #if defined(USE_SKINNING) && !defined(DEPTH_PACKING) // stín počítá se skutečnou polohou
    if (lift.x != 0.0 || lift.w < 0.0) {
      vec4 belt = bindMatrixInverse * getBoneMatrix(lift.y) * vec4(0.0, lift.z, 0.0, 1.0);
      bool perspective = isPerspectiveMatrix(projectionMatrix);
      vec3 up = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
      vec3 away = mvPosition.xyz - (modelViewMatrix * vec4(belt.xyz, 1.0)).xyz;
      vec3 eye = perspective ? -mvPosition.xyz : vec3(0.0, 0.0, 1.0);
      away -= up * dot(up, away);
      eye -= up * dot(up, eye);
      float side = dot(away, eye) / max(1e-5, length(away) * length(eye));
      float closer = lift.w > 0.5 ? max(0.0, lift.w - 1.0) + lift.x * smoothstep(-0.25, -0.1, belt.y - transformed.y) : mix(lift.w, lift.x, smoothstep(-0.75, -0.25, side));
      vec4 nearer = mvPosition;
      if (perspective) nearer.xyz *= 1.0 - closer / length(nearer.xyz); else nearer.z += closer;
      gl_Position = projectionMatrix * nearer;
    }
    #endif`);
}
