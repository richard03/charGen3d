import * as THREE from 'three';
import { priorityVertex } from './priority.js';
import { bodyPart, cuttingMap } from './shell.js';

// Kůže, která v klidu leží v látce (paže přitisknutá k boku košile bez rukávů), se nekreslí,
// dokud se od látky neodtáhne. Nejde o díru: jakmile paže z látky vyjede, kreslí se zase.
// Atributy: tuckBones = kosti nejbližšího bodu látky, tuck = (tři jejich váhy, hloubka v látce).
// Hloubka je v jednotkách sítě, kladná uvnitř látky, záporná nad ní. Bez blízké látky FAR = 1: tuto hodnotu
// dostane i síť bez atributu (výchozí hodnota atributu ve WebGL je 0, 0, 0, 1), takže se nic neskryje.
const FAR = 1;
const REACH = 0.03; // jak daleko od látky se kůže měří (m)
const MARGIN = 0.002; // kůže těsně nad látkou by s ní problikávala (m)
// Přitisknutá kůže míří proti látce (paže k boku). Kůže, která z látky vychází
// (rameno za průramkem) míří stejně jako látka a zůstává vidět.
const FACING = 0.5;
// Kůže pod látkou má nejbližší bod povrchu přímo nad sebou, ne bokem.
const ALIGN = 0.9;
// Skrývá se jen kůže jiné části těla, než nad kterou látka leží (paže v boku košile).
// Kůže téže části za otvorem látky (ruka za manžetou, krk nad výstřihem) zůstává vidět.

function attributes(geometry) {
  const n = geometry.attributes.position.count;
  if (geometry.attributes.tuck?.count !== n) {
    geometry.setAttribute('tuck', new THREE.BufferAttribute(new Float32Array(4 * n), 4));
    geometry.setAttribute('tuckBones', new THREE.BufferAttribute(new Uint16Array(4 * n), 4));
  }
  return { tuck: geometry.attributes.tuck, bones: geometry.attributes.tuckBones };
}

export function clearTuck(geometry) {
  const { tuck, bones } = attributes(geometry);
  for (let i = 0; i < tuck.count; i++) tuck.setXYZW(i, 1, 0, 0, FAR);
  tuck.needsUpdate = bones.needsUpdate = true;
}

// garments: sítě slupek (ne volné šosy), v klidovém tvaru těla. visible: indexy viditelných trojúhelníků kůže,
// jen jejich vrcholy se měří (kůže pod oblečením se nekreslí).
export function computeTuck(shape, geometry, garments, visible) {
  clearTuck(geometry);
  const { tuck, bones } = attributes(geometry);
  const size = shape.metrics.size;
  const reach = REACH * size;
  const { position: skin, normal: skinNormal } = shape.skin;
  const { share } = cuttingMap(shape);
  // Trojúhelníky látky v mřížce po REACH. Přehnutý lem stojí kolmo ke kůži: kůže za průramkem by pod ním
  // ležela ve směru jeho normály a zmizela by, proto se vynechá.
  const cells = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  const cell = (v) => Math.floor(v / reach);
  for (const mesh of garments) {
    const { position, uv, skinIndex, skinWeight } = mesh.geometry.attributes;
    const { part: parts } = mesh.geometry.userData;
    const index = (mesh.cutIndex ?? mesh.geometry.index).array; // i zjednodušená látka se měří v plném střihu
    for (let t = 0; t < index.length; t += 3) {
      const corners = [index[t], index[t + 1], index[t + 2]];
      // Část těla pod trojúhelníkem určí roh nejdál od lemu: u průramku leží bok košile nad trupem.
      const inner = corners.reduce((a, b) => (uv.getY(b) > uv.getY(a) ? b : a));
      if (uv.getY(inner) < 1e-5) continue;
      const triangle = new THREE.Triangle(...corners.map((v) => new THREE.Vector3().fromBufferAttribute(position, v)));
      const box = new THREE.Box3().setFromPoints([triangle.a, triangle.b, triangle.c]);
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      const face = { triangle, normal: triangle.getNormal(new THREE.Vector3()), corners, skinIndex, skinWeight, sphere,
        part: parts[inner], at: new THREE.Vector3(), stamp: -1 };
      for (let x = cell(box.min.x); x <= cell(box.max.x); x++) for (let y = cell(box.min.y); y <= cell(box.max.y); y++) {
        for (let z = cell(box.min.z); z <= cell(box.max.z); z++) {
          const k = key(x, y, z);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(face);
        }
      }
    }
  }
  if (!cells.size) return;
  const p = new THREE.Vector3(), n = new THREE.Vector3(), to = new THREE.Vector3(), bary = new THREE.Vector3();
  const measured = new Uint8Array(skin.count);
  for (const i of visible) {
    if (measured[i]) continue;
    measured[i] = 1;
    p.fromBufferAttribute(skin, i);
    n.fromBufferAttribute(skinNormal, i);
    const part = bodyPart(share, i);
    // inside: nejbližší látka, ve které kůže leží; any: nejbližší látka vůbec. Kůže, která se neskrývá,
    // dostane zápornou vzdálenost od látky, aby shader v sousedních trojúhelnících ořízl kůži přesně na povrchu látky.
    let inside = null, depth = 0, any = null, near = reach;
    let distance = reach;
    for (let x = cell(p.x) - 1; x <= cell(p.x) + 1; x++) for (let y = cell(p.y) - 1; y <= cell(p.y) + 1; y++) {
      for (let z = cell(p.z) - 1; z <= cell(p.z) + 1; z++) for (const face of cells.get(key(x, y, z)) ?? []) {
        if (face.stamp === i) continue;
        face.stamp = i;
        // Celý trojúhelník je dál než dosavadní nález: nic nezlepší.
        if (p.distanceTo(face.sphere.center) - face.sphere.radius >= distance) continue;
        face.triangle.closestPointToPoint(p, face.at);
        const length = to.subVectors(face.at, p).length();
        if (length < near) { near = length; any = face; }
        if (face.part === part || n.dot(face.normal) > FACING) continue;
        const along = to.dot(face.normal);
        if (length >= distance || Math.abs(along) < ALIGN * length) continue;
        distance = length;
        depth = along;
        inside = face;
      }
    }
    const face = inside ?? any;
    if (!face) continue;
    face.triangle.closestPointToPoint(p, face.at);
    // Látka se v tom místě hýbe jako její nejbližší roh.
    face.triangle.getBarycoord(face.at, bary);
    const v = face.corners[bary.x >= bary.y && bary.x >= bary.z ? 0 : bary.y >= bary.z ? 1 : 2];
    const w = (k) => face.skinWeight.getComponent(v, k);
    tuck.setXYZW(i, w(0), w(1), w(2), inside ? depth + MARGIN * size : -near);
    bones.setXYZW(i, ...[0, 1, 2, 3].map((k) => face.skinIndex.getComponent(v, k)));
  }
}

// Vertex shader: o kolik se vrchol vzdálil od místa, kam by ho odnesla látka. Dokud méně než hloubka, je v látce.
export function tuckVertex(vertexShader) {
  return `attribute vec4 tuck;\nattribute vec4 tuckBones;\nvarying float vTuck;\n${vertexShader}`
    .replace('#include <skinning_vertex>', `vec3 tuckRest = transformed;
      #include <skinning_vertex>
      vTuck = -1.0;
      #ifdef USE_SKINNING
      if (tuck.w < 0.5) {
        mat4 cloth = tuck.x * getBoneMatrix(tuckBones.x) + tuck.y * getBoneMatrix(tuckBones.y)
          + tuck.z * getBoneMatrix(tuckBones.z) + (1.0 - tuck.x - tuck.y - tuck.z) * getBoneMatrix(tuckBones.w);
        vec3 carried = (bindMatrixInverse * cloth * bindMatrix * vec4(tuckRest, 1.0)).xyz;
        vTuck = tuck.w - distance(transformed, carried);
      }
      #endif`);
}

export function tuckFragment(fragmentShader) {
  return `varying float vTuck;\n${fragmentShader}`.replace('void main() {', 'void main() {\n  if (vTuck > 0.0) discard;');
}

/**
 * Úprava shaderu kůže, která schová kůži ležící v látce. Patří do createBodyLoader jako patchSkin.
 * @param {{ vertexShader: string, fragmentShader: string }} shader upraví se na místě
 */
export const tuckShader = (shader) => {
  shader.vertexShader = priorityVertex(tuckVertex(shader.vertexShader));
  shader.fragmentShader = tuckFragment(shader.fragmentShader);
};

// Totéž na procesoru (pro testy): kladné = vrchol i je právě v látce. Bez korekcí kloubů a pohybu masa.
const m = new THREE.Matrix4(), sum = new THREE.Matrix4(), rest = new THREE.Vector3(), now = new THREE.Vector3();
export function tuckAt(mesh, i) {
  const { tuck, tuckBones } = mesh.geometry.attributes;
  if (!tuck || tuck.getW(i) > 0.5) return -1;
  const { skeleton } = mesh;
  const weights = [tuck.getX(i), tuck.getY(i), tuck.getZ(i)];
  weights.push(1 - weights[0] - weights[1] - weights[2]);
  sum.makeScale(0, 0, 0).elements[15] = 0;
  weights.forEach((w, k) => {
    const bone = tuckBones.getComponent(i, k);
    m.multiplyMatrices(skeleton.bones[bone].matrixWorld, skeleton.boneInverses[bone]);
    for (let e = 0; e < 16; e++) sum.elements[e] += w * m.elements[e];
  });
  rest.fromBufferAttribute(mesh.geometry.attributes.position, i);
  mesh.getVertexPosition(i, now);
  rest.applyMatrix4(mesh.bindMatrix).applyMatrix4(sum).applyMatrix4(mesh.bindMatrixInverse);
  return tuck.getW(i) - now.distanceTo(rest);
}
