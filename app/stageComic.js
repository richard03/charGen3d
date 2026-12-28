// Styl 2D na záložce Scéna. Kreslí se stejně jako v editoru (comic.js), jen jsou postavy dál a je jich víc:
// linky se ztenčují s dálkou, stíny pokrývají celou podlahu a podlaha se liší od papíru, aby byl vidět její okraj.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Comic } from './comic.js';

// Malíř pro createWorld. isDrawn() říká, jestli je zapnutý styl 2D; jinak se scéna kreslí s původním světlem.
export const createComicPainter = (isDrawn) => ({ renderer, scene, controls, key, fill, grid, ring }) => {
  const toLight = key.position.clone();
  const [ringHeight, environment] = [ring.position.y, new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture];
  const comic = new Comic(renderer, { toLight, fitShadow: () => key.position.copy(toLight) }, { key, bounce: fill });
  Object.assign(comic.uniforms.ground.value, { x: 0.00003, y: 0.93 });
  comic.uniforms.horizon.value.set(60, 80);
  comic.enabled = true;
  comic.lineWidth = (h, ratio) => {
    const distance = controls.object.position.distanceTo(controls.target);
    const perMetre = 0.5 * h * controls.object.projectionMatrix.elements[5] / distance / ratio;
    return ratio * THREE.MathUtils.clamp(perMetre / 130, 0.6, 2.6);
  };
  return (camera) => {
    const drawn = isDrawn();
    grid.visible = !drawn;
    scene.environment = drawn ? environment : null; // jen kvůli barvě kovů
    ring.position.y = drawn ? 0.05 : ringHeight; // co leží na podlaze, z obrazu zmizí
    if (drawn) comic.render(scene, camera);
    else {
      key.position.copy(toLight);
      renderer.render(scene, camera);
    }
  };
};
