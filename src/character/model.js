import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { naturalLips } from '../color/colors.js';
import { Eyes } from '../face/eyes.js';
import { Hair } from '../hair/hair.js';
import { Rig } from '../rig.js';
import { BodyShape } from '../shape/shape.js';

export const EYE_TRIS = 1088;
const BASE = import.meta.env.BASE_URL;
const gltf = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(`${BASE}draco/`));
const templates = new Map();

export async function createBody(sex, lod, skinMaterial) {
  const file = `${BASE}models/body_${sex}_lod${lod}.glb`;
  if (!templates.has(file)) {
    const pending = gltf.loadAsync(file);
    pending.catch(() => templates.delete(file));
    templates.set(file, pending);
  }
  const { scene } = await templates.get(file);
  const root = clone(scene);
  const body = { sex, root, meshes: [], skins: [] };
  root.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    // Tvar mění vrcholy i klidové matice. Každá instance potřebuje vlastní.
    mesh.geometry = mesh.geometry.clone();
    mesh.skeleton.boneInverses = mesh.skeleton.boneInverses.map((matrix) => matrix.clone());
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    body.meshes.push({ mesh, full: mesh.geometry });
    if (mesh.geometry.index.count / 3 !== EYE_TRIS) body.skins.push(mesh);
  });
  body.rig = new Rig(root, body.skins[0]);
  body.shape = new BodyShape(body.rig, body.meshes.map(({ mesh }) => mesh), sex);
  body.eyes = new Eyes(body.shape);
  body.hair = new Hair(body, skinMaterial);
  return body;
}

export function paintBody(body, colors) {
  body.eyes.color.value.set(colors.eyes);
  body.hair.setColors(colors.skin, colors.lips ?? naturalLips(colors.skin), colors);
}
