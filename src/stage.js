import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Brain } from './brain/brain.js';
import { parseCommand } from './brain/commands.js';
import { readCharacterFile } from './character/file.js';
import { createBody, paintBody } from './character/model.js';

const SIDE = 12;
const WALK_LIMIT = SIDE / 2 - 0.6;
const SPAWN_LIMIT = WALK_LIMIT - 0.5;
const SEPARATION = 0.8;

export function createStage(view) {
  const $ = (selector) => view.querySelector(selector);
  const canvas = $('#stageCanvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#32383e');
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
  camera.position.set(6, 11, 16);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.target.y = 0.5;
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.minZoom = 0.7;
  controls.maxZoom = 4;
  controls.update();

  const key = new THREE.DirectionalLight('#fff0db', 3);
  key.position.set(-5, 10, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, far: 32 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.008;
  scene.add(key, new THREE.HemisphereLight('#e5efff', '#7d6960', 2));

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(SIDE, SIDE).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#4d575e', roughness: 1 }),
  );
  floor.receiveShadow = true;
  const grid = new THREE.GridHelper(SIDE, SIDE, '#75818a', '#75818a');
  grid.position.y = 0.005;
  Object.assign(grid.material, { transparent: true, opacity: 0.55, depthWrite: false });
  scene.add(floor, grid);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 0.39, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ffc08f', toneMapped: false }),
  );
  ring.visible = false;
  scene.add(ring);

  const skinMaterial = new THREE.MeshStandardMaterial({ roughness: 0.62 });
  const characters = [];
  let selected = null;
  let width = 0;
  let height = 0;
  const marker = new THREE.Vector3();

  const list = $('#stageCharacters');
  const labels = $('#stageLabels');
  const command = $('#stageCommand');
  const commandText = $('#stageCommandText');
  const reply = $('#stageReply');

  function select(person) {
    selected = person;
    ring.visible = Boolean(person);
    for (const character of characters) {
      character.button.setAttribute('aria-pressed', character === person);
      character.label.classList.toggle('selected', character === person);
    }
    command.hidden = !person;
    $('#stageRecipient').textContent = person ? `Příkaz pro postavu ${person.name}` : '';
    commandText.value = '';
    reply.textContent = '';
  }

  function spawnPoint() {
    for (let attempt = 0; attempt < 120; attempt++) {
      const x = THREE.MathUtils.randFloatSpread(SPAWN_LIMIT * 2);
      const z = THREE.MathUtils.randFloatSpread(SPAWN_LIMIT * 2);
      if (characters.every(({ brain }) => Math.hypot(brain.body.x - x, brain.body.z - z) >= SEPARATION)) return { x, z };
    }
    return null;
  }

  function addCharacter(name, body, point) {
    const brain = new Brain({
      ...point,
      isBlocked(x, z, fromX, fromZ) {
        if (Math.abs(x) > WALK_LIMIT || Math.abs(z) > WALK_LIMIT) return true;
        return characters.some(({ brain: other }) => other !== brain
          && Math.hypot(other.body.x - x, other.body.z - z) < Math.min(
            SEPARATION, Math.hypot(other.body.x - fromX, other.body.z - fromZ),
          ));
      },
    });
    brain.setRig(body.rig);
    scene.add(body.root);
    brain.update(1 / 60);

    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
    const label = Object.assign(document.createElement('span'), { className: 'stage-label', textContent: name });
    const person = { name, body, brain, button, label };
    button.addEventListener('click', () => select(person));
    const item = document.createElement('li');
    item.append(button);
    list.append(item);
    labels.append(label);
    characters.push(person);
    list.hidden = false;
    $('#stageEmpty').hidden = true;
    select(person);
  }

  const dialog = $('#characterDialog');
  const form = $('#characterImport');
  const importStatus = $('#importStatus');
  const addButton = $('#addCharacter');
  addButton.addEventListener('click', () => {
    form.reset();
    importStatus.textContent = '';
    dialog.showModal();
  });
  $('#cancelImport').addEventListener('click', () => dialog.close());
  let loading = false;
  dialog.addEventListener('cancel', (event) => {
    if (loading) event.preventDefault();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (loading) return;
    const fields = new FormData(form);
    const name = fields.get('name').trim();
    const file = fields.get('file');
    if (!name) {
      importStatus.textContent = 'Zadejte jméno postavy.';
      form.elements.namedItem('name').focus();
      return;
    }
    loading = true;
    for (const field of form.elements) field.disabled = true;
    importStatus.textContent = 'Načítám postavu…';
    try {
      const appearance = readCharacterFile(await file.text());
      await importCharacter(name, appearance);
    } catch (error) {
      importStatus.textContent = error.message;
    } finally {
      loading = false;
      for (const field of form.elements) field.disabled = false;
    }
  });

  async function importCharacter(name, appearance) {
    try {
      const body = await createBody(appearance.sex, 0, skinMaterial);
      const point = spawnPoint();
      if (!point) {
        importStatus.textContent = 'Na ploše se nepodařilo najít volné místo. Posuňte některou postavu a zkuste to znovu.';
        return;
      }
      body.shape.apply(appearance.shape);
      body.hair.build(appearance.groom);
      for (const mesh of body.skins) mesh.material = body.hair.skinMaterial;
      paintBody(body, appearance.colors);
      addCharacter(name, body, point);
      dialog.close();
    } catch (error) {
      console.error(error);
      importStatus.textContent = 'Model postavy se nepodařilo načíst. Zkuste to znovu.';
    }
  }

  function send(text) {
    if (!selected || !text.trim()) return false;
    const { orders, unknown } = parseCommand(text);
    const tasks = orders.flatMap((order) => order.tasks);
    selected.brain.command(tasks);
    const messages = [];
    if (tasks.length) messages.push(`${selected.name} rozumí.`);
    if (unknown.length) messages.push(`Neznám příkaz „${unknown.join('“, „')}“.`);
    reply.textContent = messages.join(' ') || 'Zadejte příkaz, třeba „mávni“.';
    return tasks.length > 0 && !unknown.length;
  }

  command.addEventListener('submit', (event) => {
    event.preventDefault();
    if (send(commandText.value)) commandText.value = '';
    else commandText.select();
  });
  command.addEventListener('click', (event) => {
    if (event.target.dataset.say) send(event.target.dataset.say);
  });

  const raycaster = new THREE.Raycaster();
  let press = null;
  canvas.addEventListener('pointerdown', (event) => {
    press = event.isPrimary && event.button === 0 ? event : null;
  });
  canvas.addEventListener('pointercancel', () => { press = null; });
  canvas.addEventListener('pointerup', (event) => {
    const start = press;
    press = null;
    if (!start || event.pointerId !== start.pointerId
      || Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 5) return;
    const bounds = canvas.getBoundingClientRect();
    raycaster.setFromCamera({
      x: (event.clientX - bounds.left) / bounds.width * 2 - 1,
      y: 1 - (event.clientY - bounds.top) / bounds.height * 2,
    }, camera);
    let closest = Infinity;
    let hit = null;
    for (const person of characters) {
      const meshes = [...person.body.skins];
      if (person.body.hair.mesh) meshes.push(person.body.hair.mesh);
      for (const mesh of meshes) mesh.computeBoundingSphere();
      const [intersection] = raycaster.intersectObjects(meshes, false);
      if (intersection && intersection.distance < closest) {
        closest = intersection.distance;
        hit = person;
      }
    }
    select(hit);
  });

  new ResizeObserver(([entry]) => {
    const { width: w, height: h } = entry.contentRect;
    if (!w || !h) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    const halfWidth = Math.max(8.5, 6.4 * w / h);
    const halfHeight = halfWidth * h / w;
    Object.assign(camera, { left: -halfWidth, right: halfWidth, top: halfHeight, bottom: -halfHeight });
    camera.updateProjectionMatrix();
  }).observe(canvas);

  const timer = new THREE.Timer();
  timer.connect(document);
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    if (view.hidden || !width) return;
    const dt = timer.getDelta();
    for (const { brain, body } of characters) {
      brain.update(dt);
      body.hair.update(dt);
    }
    if (selected) ring.position.set(selected.brain.body.x, 0.012, selected.brain.body.z);
    controls.update();
    renderer.render(scene, camera);
    for (const { label, brain, body } of characters) {
      marker.set(brain.body.x, body.shape.metrics.height + 0.19, brain.body.z).project(camera);
      label.hidden = Math.abs(marker.x) > 1 || Math.abs(marker.y) > 1 || Math.abs(marker.z) > 1;
      label.style.left = `${(marker.x + 1) * width / 2}px`;
      label.style.top = `${(1 - marker.y) * height / 2}px`;
    }
  });
  addButton.disabled = false;
}
