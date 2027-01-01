// Styly obrazu na záložce Scéna. 2D i kreslený se kreslí stejně jako v editoru (comic.js, toon.js), jen jsou postavy dál a je jich víc:
// linky se ztenčují s dálkou, ale obrys nezmizí. Ve stylu 2D mají malé postavy jednodušší kresbu (FAR v comic.js), stíny pokrývají celou podlahu a podlaha se liší od papíru, aby byl vidět její okraj.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Comic } from './comic.js';
import { Toon } from './toon.js';

const LIGHT = -40; // posuvník světla, při kterém má scéna původní světlo (°)

// Malíř pro createWorld. getView() vrátí { look, tone, light }. look je styl: 'comic' (2D), 'toon' (kreslený), nebo 'real', poslední dva
// mají původní světlo scény. tone je podání barev (ACESFilmic…), light směr světla z posuvníku ve stupních.
export const createStagePainter = (getView) => ({ renderer, scene, controls, key, fill, grid, ring }) => {
  const toLight = key.position.clone();
  const lit = new THREE.Vector3(-4.5, 8, 9); // proti původnímu světlu víc zepředu, aby obličeje nezůstaly ve stínu
  const home = { toLight: toLight.clone(), lit: lit.clone() };
  key.shadow.mapSize.set(4096, 4096);
  const { right: widest } = key.shadow.camera;
  // Stínová mapa pokrývá jen to, co je vidět. Zblízka jsou tak stíny ostřejší.
  const fitShadow = (camera) => {
    const { target } = controls;
    const reach = Math.min(widest, 2 + camera.position.distanceTo(target) * 0.75);
    const part = 1 - reach / widest; // při plném záběru je střed uprostřed podlahy
    key.target.position.set(target.x * part, 0, target.z * part);
    key.position.copy(key.target.position).addScaledVector(comic.plain.toLight, 1.1);
    key.target.updateMatrixWorld();
    if (Math.abs(key.shadow.camera.right - reach) < 1e-3) return;
    Object.assign(key.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    key.shadow.camera.updateProjectionMatrix();
  };
  const [ringHeight, environment] = [ring.position.y, new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture];
  const comic = new Comic(renderer, { toLight: lit, fitShadow }, { key, bounce: fill });
  Object.assign(comic.uniforms.ground.value, { x: 0.00003, y: 0.93 });
  comic.uniforms.horizon.value.set(60, 80);
  comic.enabled = true;
  comic.seeFar(6e6);
  const toon = new Toon(renderer);
  toon.enabled = true;
  toon.seeFar();
  comic.lineWidth = toon.lineWidth = (h, ratio) => {
    const distance = controls.object.position.distanceTo(controls.target);
    const perMetre = 0.5 * h * controls.object.projectionMatrix.elements[5] / distance / ratio;
    return ratio * THREE.MathUtils.clamp(perMetre / 100, 1.15, 2.6);
  };
  return (camera) => {
    const { look, tone, light } = getView();
    const turn = THREE.MathUtils.degToRad(light - LIGHT);
    toLight.copy(home.toLight).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
    lit.copy(home.lit).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
    renderer.toneMapping = THREE[`${tone}ToneMapping`];
    const drawn = look === 'comic';
    grid.visible = look === 'real';
    scene.environment = look === 'real' ? null : environment; // jen kvůli barvě kovů
    scene.environmentIntensity = 0.3; // styl 2D si ji při kreslení nastavuje sám
    ring.position.y = drawn ? 0.05 : ringHeight; // co leží na podlaze, z obrazu zmizí
    if (drawn) {
      comic.render(scene, camera);
      return;
    }
    key.position.copy(toLight);
    key.target.position.set(0, 0, 0);
    key.target.updateMatrixWorld();
    Object.assign(key.shadow.camera, { left: -widest, right: widest, top: widest, bottom: -widest });
    key.shadow.camera.updateProjectionMatrix();
    (look === 'toon' ? toon : renderer).render(scene, camera);
  };
};
