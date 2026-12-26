import * as THREE from 'three';

// Korekce kloubů. Lineární skinning v ohybu lokte, kolene nebo kyčle ztrácí objem: vnější strana kloubu se
// zploští, jako by se kůže natáhla přes ostrou hranu. Hry to řeší korekčními tvary podle pózy (SMPL, STAR).
// Tady je jednoduchá procedurální obdoba: vrcholy, které se dělí mezi kost a její dceřinou kost, se úměrně
// ohnutí kloubu vytlačí ven po normále. Hlavně na vnější straně ohybu; míra je úměrná tloušťce končetiny
// v místě kloubu, takže prst se vyboulí o milimetry a koleno o centimetr.
const STRENGTH = 0.24;

// Připraví pro síť atributy korekce: joint = (pozice kosti A, pozice kosti B, váha, poloměr), jointAxis = směr
// dceřiné kosti v klidu. Počítá se jednou podle klidového tvaru.
export function prepareCorrectives(mesh) {
  const geo = mesh.geometry;
  const { position, skinIndex, skinWeight } = geo.attributes;
  const { bones, boneInverses } = mesh.skeleton;
  const toMesh = mesh.bindMatrixInverse;
  const rest = boneInverses.map((inv) => inv.clone().invert().premultiply(toMesh));
  const centers = rest.map((m) => new THREE.Vector3().setFromMatrixPosition(m));
  const axes = rest.map((m) => new THREE.Vector3().setFromMatrixColumn(m, 1).normalize());
  const index = new Map(bones.map((b, i) => [b, i]));
  const byName = new Map(bones.map((b, i) => [b.name, i]));
  const main = bones.map((b, i) => byName.get(b.name.replace(/_twist_\d+/, '')) ?? i);
  const n = position.count;
  const joint = new Float32Array(n * 4);
  const limbs = [];
  const axis = new Float32Array(n * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    // Dvě nejsilnější kosti vrcholu.
    let a = -1; let b = -1;
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k);
      if (a < 0 || w > skinWeight.getComponent(i, a)) { b = a; a = k; } else if (b < 0 || w > skinWeight.getComponent(i, b)) b = k;
    }
    const ba = skinIndex.getComponent(i, a);
    const bb = skinIndex.getComponent(i, b);
    // Kost a její dcera, v jakémkoli pořadí. Pomocné kosti (twist) se počítají za svou hlavní kost.
    const ma = main[ba]; const mb = main[bb];
    let order;
    if (index.get(bones[mb].parent) === ma) order = [a, b, mb];
    else if (index.get(bones[ma].parent) === mb) order = [b, a, ma];
    else continue;
    const wa = skinWeight.getComponent(i, a);
    const wb = skinWeight.getComponent(i, b);
    const share = (4 * wa * wb) / ((wa + wb) ** 2 || 1); // 1 uprostřed přechodu, 0 kde patří jedné kosti
    p.fromBufferAttribute(position, i);
    joint.set([order[0], order[1], share, p.distanceTo(centers[order[2]])], i * 4);
    const name = bones[order[2]].name;
    if (share && /^(upperarm|lowerarm|thigh|calf)_/.test(name)) {
      limbs.push({ i, radius: joint[4*i+3], leg: /^(thigh|calf)_/.test(name) });
    }
    axis.set(axes[order[2]].toArray(), i * 3);
  }
  const attribute = new THREE.BufferAttribute(joint, 4);
  geo.setAttribute('joint', attribute);
  geo.setAttribute('jointAxis', new THREE.BufferAttribute(axis, 3));
  // Všechny úrovně detailu sdílejí atribut. Vždy vycházej z původního poloměru.
  return ({ fat, muscle, hips, shoulders }) => {
    const thickness = 1 + 0.17 * fat + 0.12 * muscle;
    for (const { i, radius, leg } of limbs) {
      attribute.setW(i, radius * (thickness + 0.06 * (leg ? hips : shoulders)));
    }
    attribute.needsUpdate = true;
  };
}

// Vloží korekci do vertex shaderu materiálu (po skinningu, v souřadnicích sítě).
export function correctiveShader(vertexShader) {
  return `attribute vec4 joint;\nattribute vec3 jointAxis;\n${vertexShader}`
    .replace('#include <skinning_vertex>', `#include <skinning_vertex>
      #ifdef USE_SKINNING
      if (joint.z > 0.0) {
        mat4 parentBone = getBoneMatrix(skinIndex[int(joint.x)]);
        mat4 childBone = getBoneMatrix(skinIndex[int(joint.y)]);
        mat3 toMesh = mat3(bindMatrixInverse);
        vec3 a = normalize(toMesh * mat3(parentBone) * mat3(bindMatrix) * jointAxis);
        vec3 b = normalize(toMesh * mat3(childBone) * mat3(bindMatrix) * jointAxis);
        float bend = 1.0 - dot(a, b); // 0 rovně, 1 v pravém úhlu
        vec3 n = normalize(objectNormal);
        // Vnější strana ohybu je ta, od které se dceřiná kost odklání.
        float outer = 0.3 + 0.7 * smoothstep(-0.3, 0.5, -dot(n, normalize(b - a + 1e-5)));
        transformed += n * (${STRENGTH.toFixed(3)} * joint.w * joint.z * min(bend, 1.2) * outer);
      }
      #endif`);
}
