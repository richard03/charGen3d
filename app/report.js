// Nahlášení problému: snímky postavy, její JSON a přesný stav (póza, výraz, kamera, styl), aby šlo totéž
// vyfotit znovu po opravě (tools/reports). Načítá se jen při npm run dev.
import * as THREE from 'three';

const SIZE = [900, 1100]; // snímky ze stálých úhlů
const $ = (s) => document.querySelector(s);
const round = (n) => Math.round(n * 1e5) / 1e5;
const list = (v) => v.toArray().map(round);
const checked = (name) => $(`input[name=${name}]:checked`).value;

// Co postava právě dělá, slovy pro čtenáře hlášení.
function activityOf(brain) {
  if (!brain) return '';
  const { gesture, roll, move, queue } = brain;
  return [roll && 'kotoul', move && (move.run ? 'běh' : 'chůze nebo přešlápnutí'), gesture && `gesto ${gesture.name ?? ''}`.trim(),
    queue.length && `čeká ${queue.map((task) => task.name ?? task.type).join(', ')}`].filter(Boolean).join('; ');
}

// studio: přístup k editoru z main.js.
export function createReporter(studio) {
  const { renderer, canvas, camera, controls, follow } = studio;

  function readState() {
    const { body, brain, tris, manual, command } = studio.now();
    const { rig, life, root } = body;
    const { tumble } = rig;
    return {
      look: checked('look'), surface: checked('surface'),
      wire: $('#wire').checked, codexFace: $('#codexFace').checked, light: Number($('#light').value),
      tris: Object.fromEntries(Object.entries(tris).map(([part, n]) => [part, n === Infinity ? null : n])),
      camera: {
        position: list(camera.position.clone().sub(follow.position)), target: list(controls.target.clone().sub(follow.position)),
        size: [innerWidth, innerHeight], ratio: renderer.getPixelRatio(),
      },
      manual,
      activity: activityOf(brain),
      command: command && { text: command.text, ago: Math.round((performance.now() - command.at) / 1000) },
      root: { position: list(root.position.clone().sub(follow.position)), quaternion: list(root.quaternion) },
      tumble: tumble && { yaw: tumble.yaw, pivot: list(tumble.pivot), lift: tumble.lift },
      bones: Object.fromEntries(rig.skin.skeleton.bones.map((bone) => [bone.name, list(bone.quaternion)])),
      life: { gaze: list(life.gaze.value), mood: list(life.mood.value), motion: list(life.motion.value), weary: round(life.weary.value), droop: round(life.droop ?? 0) },
    };
  }

  // Pohled uživatele a k němu obličej a celá postava zepředu a z boku. Vše v jednom kroku, na obrazovce nic neblikne.
  function shoot() {
    const { body } = studio.now();
    const motion = body.life.motion.value;
    const kept = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), size: renderer.getSize(new THREE.Vector2()), ratio: renderer.getPixelRatio(), lid: motion.x };
    const snap = () => { studio.render(); return canvas.toDataURL('image/png'); };
    const shots = { view: snap() };
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(...SIZE, false);
      camera.clearViewOffset();
      camera.aspect = SIZE[0] / SIZE[1];
      camera.updateProjectionMatrix();
      motion.x = Math.min(motion.x, body.life.droop ?? 0); // zachycené mrknutí by na obličeji mátlo
      const yaw = new THREE.Euler().setFromQuaternion(body.root.quaternion, 'YXZ').y;
      const from = (point, distance, angle, lift = 0) => {
        camera.position.set(Math.sin(yaw + angle), lift, Math.cos(yaw + angle)).multiplyScalar(distance).add(point);
        camera.lookAt(point);
        camera.updateMatrixWorld();
        return snap();
      };
      const whole = studio.bodyFrame();
      shots.face = from(studio.facePoint(), 0.2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), 0.45, 0.05);
      shots.front = from(whole.point, whole.distance, 0);
      shots.side = from(whole.point, whole.distance, Math.PI / 2);
    } finally {
      motion.x = kept.lid;
      renderer.setPixelRatio(kept.ratio);
      renderer.setSize(kept.size.x, kept.size.y, false);
      camera.position.copy(kept.position);
      camera.quaternion.copy(kept.quaternion);
      studio.fit(kept.size.x, kept.size.y);
      studio.render();
    }
    return shots;
  }

  function choose(name, value) {
    const input = $(`input[name=${name}][value=${value}]`);
    if (input && !input.checked) input.click(); // starší hlášení mohou mít styl, který už není
  }

  function applyPose(state) {
    const { body } = studio.now();
    const { rig, life, root } = body;
    root.position.fromArray(state.root.position).add(follow.position);
    root.quaternion.fromArray(state.root.quaternion);
    for (const bone of rig.skin.skeleton.bones) if (state.bones[bone.name]) bone.quaternion.fromArray(state.bones[bone.name]);
    rig.tumble = state.tumble && { ...state.tumble, pivot: new THREE.Vector3().fromArray(state.tumble.pivot) };
    root.updateMatrixWorld(true);
    for (let i = 0; i < 120; i++) body.update(1 / 60, { still: true }); // vlasy a látky dosednou
    for (const part of ['gaze', 'mood', 'motion']) life[part].value.fromArray(state.life[part]);
    life.weary.value = state.life.weary;
    life.droop = state.life.droop;
  }

  // Postaví nahlášenou postavu současným kódem a vyfotí ji ze stejných míst.
  // Bez live drží uloženou pózu. S live se rozhýbe a fotí se po tolika sekundách, případně po příkazu.
  async function replay(config, state, { live = 0, command = '' } = {}) {
    renderer.setAnimationLoop(null);
    choose('look', state.look);
    choose('surface', state.surface);
    $('#wire').checked = state.wire;
    $('#light').value = state.light;
    if ($('#codexFace').checked !== state.codexFace) $('#codexFace').click();
    await studio.show(config, Object.fromEntries(Object.entries(state.tris).map(([part, n]) => [part, n ?? Infinity])));
    if (live) studio.play(live, command);
    else applyPose(state);
    const { position, target, size, ratio } = state.camera;
    renderer.setPixelRatio(ratio);
    studio.fit(...size);
    controls.target.fromArray(target).add(follow.position);
    camera.position.fromArray(position).add(follow.position);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
    return shoot();
  }

  const button = $('#report');
  const dialog = $('#reportDialog');
  const form = dialog.querySelector('form');
  const text = form.elements.text;
  const status = $('#reportStatus');
  const send = form.querySelector('[type=submit]');
  let taken = null;
  button.hidden = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await studio.settle();
      taken = { ...studio.describe(), state: readState(), shots: shoot() };
      $('#reportShots').replaceChildren(...Object.values(taken.shots).map((src) => Object.assign(new Image(), { src, alt: '' })));
      status.textContent = '';
      dialog.showModal();
      text.focus();
    } catch (error) {
      console.error(error);
      studio.say(`Postavu se nepodařilo vyfotit: ${error.message}`);
    } finally {
      button.disabled = false;
    }
  });
  $('#cancelReport').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { taken = null; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!text.value.trim() || !taken || send.disabled) return;
    send.disabled = true;
    status.textContent = 'Ukládám…';
    try {
      const res = await fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...taken, text: text.value }) });
      const answer = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(answer.error ?? `HTTP ${res.status}`);
      text.value = '';
      dialog.close();
      studio.say(`Nahlášeno: chyby/nahlášeno/${answer.id}`);
    } catch (error) {
      status.textContent = `Neuloženo: ${error.message}`;
    } finally {
      send.disabled = false;
    }
  });
  return { replay };
}
