// Hlavní světlo postavy a jeho stínová mapa přizpůsobená záběru.
import * as THREE from 'three';

export class Sun {
  // key: hlavní světlo se stínem.
  constructor(key) {
    this.key = key;
    this.toLight = new THREE.Vector3(0, 2, 3); // od cíle ke světlu
    this.focus = new THREE.Vector3();
    this.forward = new THREE.Vector3();
  }

  // Stínová mapa pokrývá jen to, co kamera vidí. Na portrétu tak má zlomek milimetru na bod
  // a zachytí i stín vlasů, víček a nosu.
  fitShadow(camera) {
    const { key, focus, forward } = this;
    const { shadow } = key;
    const home = key.parent.getWorldPosition(new THREE.Vector3());
    // Místo na ose pohledu nejblíž svislé ose postavy.
    camera.getWorldDirection(forward);
    focus.copy(camera.position).sub(home);
    const flat = forward.x ** 2 + forward.z ** 2;
    const distance = flat > 0.01 ? Math.max(0.1, -(focus.x * forward.x + focus.z * forward.z) / flat) : focus.y;
    focus.addScaledVector(forward, distance);
    focus.y = THREE.MathUtils.clamp(focus.y, 0, 2.2);
    const view = distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(1, camera.aspect);
    const reach = THREE.MathUtils.clamp(view * 1.4 + 0.1, 0.3, 2);
    key.target.position.copy(focus);
    key.position.copy(focus).add(this.toLight);
    Object.assign(shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    shadow.camera.updateProjectionMatrix();
    shadow.normalBias = Math.max(0.0012, 0.004 * reach);
    // Polostín široký asi 3 mm, v bodech stínové mapy.
    shadow.radius = THREE.MathUtils.clamp(0.0015 * shadow.mapSize.x / reach, 1, 5);
  }
}
