import { IRIS } from './face/eyes.js';
import { PAINTED } from './hair/painted.js';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

/**
 * GLB obsahuje kostru a současnou pózu. Procedurální shadery nahrazují přenosné materiály.
 * S postavou se uloží i sítě připojených doplňků (body.attachments), třeba oblečení.
 * @param {import('./body/body.js').Body} body
 * @param {import('./types.js').Colors & { hair?: string }} colors
 * @returns {Promise<any>} obsah souboru GLB
 */
export async function exportBody(body, colors) {
  // Pomocná drátěná síť sdílí kostru, sama se nekopíruje.
  const parent = body.wire?.parent;
  body.wire?.removeFromParent();
  let root;
  const original = [];
  try {
    root = clone(body.root);
    body.root.traverse((node) => original.push(node));
  } finally {
    parent?.add(body.wire);
  }
  const copies = new Map();
  let index = 0;
  root.traverse((node) => copies.set(original[index++], node));
  const clothes = new Set(body.attachments.flatMap(({ parts }) => [...parts.values()]));
  const parts = new Set([...clothes, ...body.meshes.map(({ mesh }) => mesh), body.hair.mesh]);
  for (const [source, mesh] of copies) {
    if (!source.isMesh && !source.isLine) continue;
    if (!parts.has(source)) {
      mesh.removeFromParent();
      continue;
    }
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) {
      const attr = source.geometry.getAttribute(name);
      if (attr) geometry.setAttribute(name, attr.clone());
    }
    geometry.setIndex(source.geometry.index.clone());
    mesh.geometry = geometry;
    if (source === body.hair.mesh) {
      mesh.name = 'Vlasy';
      // GLB nemá shader jednotlivých vlasů. Uložíme jejich průměrnou barvu.
      const strands = source.geometry.attributes.color.clone();
      const grey = body.hair.hairAge.value.x;
      const tint = new THREE.Color(0.64, 0.63, 0.60).multiplyScalar(0.22 + 0.78 * grey ** 2);
      const strand = new THREE.Color();
      for (let i = 0; i < strands.count; i++) {
        strand.fromBufferAttribute(strands, i).lerp(tint, grey);
        strands.setXYZ(i, strand.r, strand.g, strand.b);
      }
      geometry.setAttribute('color', strands);
      mesh.material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7 });
      // Vousy mají prameny v textuře, uloží se jako samostatná síť s hotovou barvou.
      const shell = source.geometry.attributes.shell;
      const [plain, painted] = [[], []];
      for (const i of geometry.index.array) (shell.getX(i) === PAINTED ? painted : plain).push(i);
      if (painted.length) {
        geometry.setIndex(plain);
        const beard = new THREE.SkinnedMesh(geometry.clone().setIndex(painted), new THREE.MeshStandardMaterial({
          map: body.hair.painting.bake(body.hair.hairColor.clone().lerp(tint, grey)), alphaTest: 0.6, side: THREE.DoubleSide, roughness: 0.7,
        }));
        beard.geometry.deleteAttribute('color');
        beard.name = 'Vousy';
        beard.bind(mesh.skeleton, mesh.bindMatrix);
        mesh.parent.add(beard);
      }
    } else if (clothes.has(source)) {
      if (source.material.vertexColors) geometry.setAttribute('color', source.geometry.attributes.color.clone());
      mesh.material = new THREE.MeshStandardMaterial({ color: source.material.color, roughness: source.material.roughness,
        metalness: source.material.metalness, vertexColors: source.material.vertexColors, side: THREE.DoubleSide });
    } else if (body.skins.includes(source)) {
      mesh.material = new THREE.MeshStandardMaterial({ color: colors.skin, roughness: 0.62 });
    } else {
      const position = source.geometry.attributes.restPosition;
      const center = new THREE.Box3().setFromBufferAttribute(position).getCenter(new THREE.Vector3());
      const point = new THREE.Vector3();
      const values = [];
      for (let i = 0; i < position.count; i++) {
        const z = point.fromBufferAttribute(position, i).sub(center).normalize().z;
        const color = new THREE.Color(z > Math.cos(IRIS * 0.34) ? '#0d0a09' : z > Math.cos(IRIS) ? colors.eyes : '#dedad5');
        values.push(color.r, color.g, color.b);
      }
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(values, 3));
      mesh.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18 });
    }
  }
  root.position.x = root.position.z = 0; // postava může stát kdekoli na scéně, v souboru je uprostřed
  root.updateMatrixWorld(true);
  return new GLTFExporter().parseAsync(root, { binary: true });
}
