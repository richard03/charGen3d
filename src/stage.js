import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Brain } from './brain/brain.js';
import { parseCommand } from './brain/commands.js';
import { SIDE, WALK_LIMIT, compareScenes, loadScene, sameLook, sameModel, saveScene } from './scene.js';

const SPAWN_LIMIT = WALK_LIMIT - 0.5;
const SEPARATION = 0.8;
const DOUBLE_CLICK = { time: 400, distance: 12 }; // ms, px

// createCharacter postaví model podle vzhledu { sex, character }, newLook vrátí vzhled nové postavy.
// onSelect dostane vybranou postavu nebo null, onAdd postavu právě přidanou dialogem.
export function createStage(view, { createCharacter, newLook, onSelect, onAdd }) {
  const $ = (selector) => view.querySelector(selector);
  const canvas = $('#stageCanvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#32383e');
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.target.y = 0.5;
  camera.position.set(0, 0.65, 1).setLength(SIDE * 1.6).add(controls.target);
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.minDistance = 4;
  controls.maxDistance = SIDE * 2.7;
  controls.update();

  const key = new THREE.DirectionalLight('#fff0db', 3);
  key.position.set(-5, 10, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const shadowExtent = SIDE * 0.75;
  Object.assign(key.shadow.camera, { left: -shadowExtent, right: shadowExtent, top: shadowExtent, bottom: -shadowExtent, far: 32 });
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
    onSelect(person);
  }

  function spawnPoint() {
    for (let attempt = 0; attempt < 120; attempt++) {
      const x = THREE.MathUtils.randFloatSpread(SPAWN_LIMIT * 2);
      const z = THREE.MathUtils.randFloatSpread(SPAWN_LIMIT * 2);
      if (characters.every(({ brain }) => Math.hypot(brain.body.x - x, brain.body.z - z) >= SEPARATION)) return { x, z };
    }
    return null;
  }

  const makeBrain = (point) => {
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
    return brain;
  };

  // point: { x, z, yaw }
  function addCharacter(name, look, point) {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
    const label = Object.assign(document.createElement('span'), { className: 'stage-label', textContent: name });
    const item = document.createElement('li');
    const person = { name, look: null, body: null, brain: makeBrain(point), button, label, item, build: 0 };
    button.addEventListener('click', () => select(person));
    item.append(button);
    list.append(item);
    labels.append(label);
    characters.push(person);
    showEmpty();
    setLook(person, look);
    return person;
  }

  function showEmpty() {
    list.hidden = !characters.length;
    $('#stageEmpty').hidden = characters.length > 0;
  }

  function removeCharacter(person) {
    characters.splice(characters.indexOf(person), 1);
    person.build++; // rozdělané načítání modelu už neplatí
    person.item.remove();
    person.label.remove();
    discard(person.body);
    showEmpty();
    if (selected === person) select(null);
  }

  // Postava se postaví na nové místo a zapomene rozdělané příkazy.
  function place(person, point) {
    person.brain = makeBrain(point);
    person.brain.setBehavior(person.look.character.behavior);
    if (person.body) {
      person.brain.setRig(person.body.rig);
      person.brain.update(1 / 60);
    }
  }

  // Textury se neuvolňují, protože je modely sdílejí.
  function discard(body) {
    if (!body) return;
    body.root.removeFromParent();
    body.root.traverse((o) => {
      o.geometry?.dispose();
      for (const material of [o.material ?? []].flat()) material.dispose();
    });
  }

  // Změněná postava dostane nový model; do jeho načtení je vidět ten starý.
  async function setLook(person, look) {
    if (person.look && person.body && sameLook(person.look, look)) return;
    const sameBody = person.body && sameModel(person.look, look);
    person.look = look;
    person.brain.setBehavior(look.character.behavior);
    if (sameBody) return; // změnilo se jen chování
    const build = ++person.build;
    try {
      const body = await createCharacter(look);
      if (build !== person.build) { discard(body); return; }
      discard(person.body);
      person.body = body;
      person.brain.setRig(body.rig);
      scene.add(body.root);
      person.brain.update(1 / 60);
      $('#stageStatus').textContent = '';
    } catch (error) {
      console.error(error);
      if (build === person.build) $('#stageStatus').textContent = `Model postavy ${person.name} se nepodařilo načíst.`;
    }
  }

  // --- scéna v JSON ---
  // Pole ukazuje aktuální stav včetně chůze. Dokud do něj uživatel píše nebo je v něm chyba, nepřepisuje se.
  const field = $('#sceneConfig');
  const fieldStatus = $('#sceneConfigStatus');
  let shown = '';
  let sceneSynced = 0;
  let sceneTimer = 0;
  const sceneText = () => saveScene(characters.map(({ name, look, brain }) => ({ name, look, ...brain.body })));
  function tellScene(error) {
    field.setAttribute('aria-invalid', !!error);
    fieldStatus.textContent = error;
    fieldStatus.hidden = !error;
  }
  function syncScene() {
    clearTimeout(sceneTimer);
    const text = sceneText();
    if (field.value !== text) {
      const { scrollTop, scrollLeft } = field;
      field.value = text;
      Object.assign(field, { scrollTop, scrollLeft });
    }
    shown = text;
    tellScene('');
  }
  function followScene(now) {
    sceneSynced = now;
    if (document.activeElement !== field && field.value === shown) syncScene();
  }
  // Vrátí true, když je text platná scéna.
  function applyScene() {
    clearTimeout(sceneTimer);
    if (field.value === shown) {
      tellScene('');
      return true;
    }
    try {
      const before = [...characters];
      const changes = compareScenes(loadScene(shown), loadScene(field.value));
      const stays = new Set(changes.map(({ from }) => before[from]));
      for (const person of before) if (!stays.has(person)) removeCharacter(person);
      const next = changes.map(({ entry, from, moved, changed }) => {
        const { name, look, x, z, yaw } = entry;
        const person = before[from];
        const spot = x !== null ? { x, z } : person ? { x: person.brain.body.x, z: person.brain.body.z } : spawnPoint() ?? { x: 0, z: 0 };
        if (!person) return addCharacter(name, look, { ...spot, yaw });
        person.name = person.button.textContent = person.label.textContent = name;
        if (moved) place(person, { ...spot, yaw });
        if (changed) setLook(person, look);
        return person;
      });
      // Pořadí postav odpovídá pořadí v JSON.
      characters.splice(0, Infinity, ...next);
      list.append(...next.map(({ item }) => item));
      if (selected) select(selected); // jméno se mohlo změnit
      shown = field.value;
      tellScene('');
      return true;
    } catch (error) {
      tellScene(error instanceof SyntaxError ? 'JSON má neplatnou syntaxi, scéna se zatím nezměnila.' : error.message);
      return false;
    }
  }
  field.addEventListener('input', () => {
    clearTimeout(sceneTimer);
    sceneTimer = setTimeout(applyScene, 500);
  });
  field.addEventListener('blur', () => { if (applyScene()) syncScene(); });
  $('#copyScene').addEventListener('click', async ({ currentTarget: button }) => {
    try {
      await navigator.clipboard.writeText(field.value);
      button.textContent = 'Zkopírováno';
    } catch {
      field.select();
      button.textContent = 'Označeno, zkopírujte Ctrl+C';
    }
    setTimeout(() => { button.textContent = 'Kopírovat'; }, 1500);
  });

  // --- přidání postavy ---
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
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = form.elements.namedItem('name');
    const name = input.value.trim();
    const problem = !name ? 'Zadejte jméno postavy.' : characters.some((c) => c.name === name) ? 'Postava s tímto jménem už na scéně je.' : '';
    const point = problem ? null : spawnPoint();
    if (!point) {
      importStatus.textContent = problem || 'Na scéně se nepodařilo najít volné místo. Posuňte některou postavu a zkuste to znovu.';
      input.focus();
      return;
    }
    const person = addCharacter(name, newLook(), { ...point, yaw: 0 });
    syncScene();
    select(person);
    dialog.close();
    onAdd(person);
  });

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
  let tap = null; // poslední kliknutí na podlahu: druhé rychle po něm na stejném místě znamená běh
  const dragged = (event, start) => Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 5;
  canvas.addEventListener('pointerdown', (event) => {
    press = event.isPrimary && event.button === 0 ? event : null;
  });
  canvas.addEventListener('pointermove', (event) => {
    if (press?.pointerId === event.pointerId && dragged(event, press)) press = null;
  });
  canvas.addEventListener('pointercancel', () => { press = null; });
  canvas.addEventListener('pointerup', (event) => {
    const start = press;
    press = null;
    if (!start || event.pointerId !== start.pointerId || dragged(event, start)) return;
    const bounds = canvas.getBoundingClientRect();
    raycaster.setFromCamera({
      x: (event.clientX - bounds.left) / bounds.width * 2 - 1,
      y: 1 - (event.clientY - bounds.top) / bounds.height * 2,
    }, camera);
    let closest = Infinity;
    let hit = null;
    for (const person of characters) {
      if (!person.body) continue;
      const meshes = [...person.body.skins, ...person.body.wardrobe.parts.values()];
      if (person.body.hair.mesh) meshes.push(person.body.hair.mesh);
      for (const mesh of meshes) mesh.computeBoundingSphere();
      const [intersection] = raycaster.intersectObjects(meshes, false);
      if (intersection && intersection.distance < closest) {
        closest = intersection.distance;
        hit = person;
      }
    }
    const before = tap;
    tap = null;
    if (hit) {
      select(hit);
      return;
    }
    const [ground] = raycaster.intersectObject(floor, false);
    if (selected && ground) {
      const limit = WALK_LIMIT - 1e-6;
      const { x, z } = ground.point;
      const target = [THREE.MathUtils.clamp(x, -limit, limit), THREE.MathUtils.clamp(z, -limit, limit)];
      const double = before?.person === selected && event.timeStamp - before.time < DOUBLE_CLICK.time
        && Math.hypot(event.clientX - before.x, event.clientY - before.y) < DOUBLE_CLICK.distance;
      if (double) selected.brain.runTo(...before.target);
      else selected.brain.walkTo(...target);
      tap = { person: selected, time: event.timeStamp, x: event.clientX, y: event.clientY, target: double ? before.target : target };
    } else select(null);
  });

  new ResizeObserver(([entry]) => {
    const { width: w, height: h } = entry.contentRect;
    if (!w || !h) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Na úzkém plátně rozšiř záběr, aby výchozí pohled neodřízl boční hrany.
    camera.zoom = Math.min(1, camera.aspect / 1.4);
    camera.updateProjectionMatrix();
  }).observe(canvas);

  const timer = new THREE.Timer();
  timer.connect(document);
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    if (view.hidden || !width) return;
    const dt = timer.getDelta();
    for (const { brain, body } of characters) {
      if (!body) continue; // model se ještě načítá
      brain.update(dt);
      body.life.update(dt, brain, false, brain.face);
      body.hair.update(dt);
      body.flesh.update(dt);
      body.wardrobe.animate(dt);
    }
    if (selected) ring.position.set(selected.brain.body.x, 0.012, selected.brain.body.z);
    if (now - sceneSynced > 500) followScene(now);
    controls.update();
    renderer.render(scene, camera);
    for (const { label, brain, body } of characters) {
      marker.set(brain.body.x, (body?.shape.metrics.height ?? 1.75) + 0.19, brain.body.z).project(camera);
      label.hidden = Math.abs(marker.x) > 1 || Math.abs(marker.y) > 1 || Math.abs(marker.z) > 1;
      label.style.left = `${(marker.x + 1) * width / 2}px`;
      label.style.top = `${(1 - marker.y) * height / 2}px`;
    }
  });
  addButton.disabled = false;
  syncScene();

  return {
    get selected() { return selected; },
    // Vzhled upravený na záložce Postava.
    update(person, look) {
      if (!characters.includes(person)) return;
      setLook(person, look);
      syncScene();
    },
  };
}
