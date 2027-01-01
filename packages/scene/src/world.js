import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Brain, parseCommand } from '@chargen/character';
import { pace } from './pace.js';
import { SIDE, WALK_LIMIT, sceneFormat } from './format.js';

/**
 * Z čeho se scéna skládá: key a fill jsou hlavní a okolní světlo, ring kroužek pod vybranou postavou.
 * @typedef {{ renderer: THREE.WebGLRenderer, scene: THREE.Scene, controls: OrbitControls, key: THREE.DirectionalLight,
 *   fill: THREE.HemisphereLight, grid: THREE.GridHelper, ring: THREE.Mesh }} PainterParts
 */

const SPAWN_LIMIT = WALK_LIMIT - 0.5;
const SEPARATION = 0.8;
const START = 14; // vzdálenost kamery po otevření (m)
const DOUBLE_CLICK = { time: 400, distance: 12 }; // ms, px

const nothing = () => {};

/**
 * 3D scéna s podlahou a postavami na zadaném plátně. Kliknutí na postavu ji vybere, kliknutí na podlahu tam vybranou
 * postavu pošle, dvojklik ji rozběhne. Tlačítka, jména a pole s JSON patří aplikaci.
 * @param {HTMLCanvasElement} canvas
 * @param {object} options
 * @param {import('./types.js').LookFormat} options.format čtení a zápis jedné postavy
 * @param {(look: import('./types.js').Look) => Promise<import('@chargen/character').Body>} options.createCharacter model podle vzhledu
 * @param {() => boolean} [options.isActive] má se právě kreslit?
 * @param {(person: import('./types.js').Person) => void} [options.onAdd]
 * @param {(person: import('./types.js').Person) => void} [options.onRemove]
 * @param {(person: ?import('./types.js').Person) => void} [options.onSelect]
 * @param {(person: import('./types.js').Person, error: any) => void} [options.onLoad] po načtení modelu, error je null, když se povedlo
 * @param {(now: number) => void} [options.onFrame] po každém snímku
 * @param {(parts: PainterParts) => (camera: THREE.Camera) => void} [options.createPainter] vrátí funkci, která snímek
 *   nakreslí vlastním stylem
 */
export function createWorld(canvas, {
  format, createCharacter, isActive = () => true, onAdd = nothing, onRemove = nothing, onSelect = nothing, onLoad = nothing, onFrame = nothing,
  createPainter = ({ renderer, scene }) => (camera) => renderer.render(scene, camera),
}) {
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
  camera.position.set(0, 0.65, 1).setLength(START).add(controls.target);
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
  const fill = new THREE.HemisphereLight('#e5efff', '#7d6960', 2);
  scene.add(key, fill);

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
  ring.position.y = 0.012;
  scene.add(ring);
  const paint = createPainter({ renderer, scene, controls, key, fill, grid, ring });

  /** @type {import('./types.js').Person[]} */
  const characters = [];
  /** @type {?import('./types.js').Person} */
  let selected = null;
  let width = 0;
  let height = 0;
  const marker = new THREE.Vector3();
  const { saveScene, loadScene, compareScenes, sameLook, sameModel } = sceneFormat(format);

  /**
   * Vybere postavu, null výběr zruší.
   * @param {?import('./types.js').Person} person
   */
  function select(person) {
    selected = person;
    ring.visible = Boolean(person);
    onSelect(person);
  }

  /**
   * Volné místo na podlaze.
   * @returns {?{ x: number, z: number }} null = nenašlo se
   */
  function spawnPoint() {
    for (let attempt = 0; attempt < 120; attempt++) {
      // Nejdřív se hledá místo uprostřed, kam je po otevření vidět.
      const reach = Math.min(SPAWN_LIMIT, 3 + attempt * 0.12);
      const x = THREE.MathUtils.randFloatSpread(reach * 2);
      const z = THREE.MathUtils.randFloatSpread(reach * 2);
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

  /**
   * Přidá postavu, její model se načte na pozadí.
   * @param {string} name
   * @param {import('./types.js').Look} look
   * @param {import('./types.js').Place} point
   * @returns {import('./types.js').Person}
   */
  function add(name, look, point) {
    const person = { name, look: null, body: null, brain: makeBrain(point), build: 0 };
    characters.push(person);
    onAdd(person);
    setLook(person, look);
    return person;
  }

  /**
   * Odebere postavu ze scény.
   * @param {import('./types.js').Person} person
   */
  function remove(person) {
    characters.splice(characters.indexOf(person), 1);
    person.build++; // rozdělané načítání modelu už neplatí
    discard(person.body);
    onRemove(person);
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

  /**
   * Změněná postava dostane nový model; do jeho načtení je vidět ten starý.
   * @param {import('./types.js').Person} person
   * @param {import('./types.js').Look} look
   */
  async function setLook(person, look) {
    if (person.look && person.body && sameLook(person.look, look)) return;
    const sameBody = person.body && sameModel(person.look, look);
    person.look = look;
    person.brain.setBehavior(look.character.behavior);
    if (!sameBody) await build(person); // jinak se změnilo jen chování
  }

  async function build(person) {
    const build = ++person.build;
    try {
      const body = await createCharacter(person.look);
      if (build !== person.build) { discard(body); return; }
      discard(person.body);
      person.body = body;
      person.brain.setRig(body.rig);
      scene.add(body.root);
      person.brain.update(1 / 60);
      onLoad(person, null);
    } catch (error) {
      console.error(error);
      if (build === person.build) onLoad(person, error);
    }
  }

  /** Načte všechny modely znovu, třeba s jiným počtem trojúhelníků. */
  function rebuild() {
    for (const person of characters) build(person);
  }

  /**
   * Popis scény v JSON, tak jak právě je (i s chůzí).
   * @returns {string}
   */
  const text = () => saveScene(characters.map(({ name, look, brain }) => ({ name, look, ...brain.body })));

  /**
   * Upraví scénu podle textu. Neplatný text vyhodí chybu a nic nezmění.
   * @param {string} after
   * @param {string} [before] text, ze kterého úprava vyšla
   */
  function apply(after, before = text()) {
    const old = [...characters];
    const changes = compareScenes(loadScene(before), loadScene(after));
    const stays = new Set(changes.map(({ from }) => old[from]));
    for (const person of old) if (!stays.has(person)) remove(person);
    const next = changes.map(({ entry, from, moved, changed }) => {
      const { name, look, x, z, yaw } = entry;
      const person = old[from];
      const spot = x !== null ? { x, z } : person ? { x: person.brain.body.x, z: person.brain.body.z } : spawnPoint() ?? { x: 0, z: 0 };
      if (!person) return add(name, look, { ...spot, yaw });
      person.name = name;
      if (moved) place(person, { ...spot, yaw });
      if (changed) setLook(person, look);
      return person;
    });
    // Pořadí postav odpovídá pořadí v JSON.
    characters.splice(0, Infinity, ...next);
  }

  /**
   * Příkaz vybrané postavě.
   * @param {string} text
   * @returns {{ tasks: number, unknown: string[] }} kolika úkolům rozumí a která slova nezná
   */
  function command(text) {
    const { orders, unknown } = parseCommand(text);
    const tasks = orders.flatMap((order) => order.tasks);
    selected.brain.command(tasks);
    return { tasks: tasks.length, unknown };
  }

  /**
   * Místo nad hlavou postavy v bodech plátna, nebo null mimo záběr.
   * @param {import('./types.js').Person} person
   * @returns {?{ x: number, y: number }}
   */
  function above({ brain, body }) {
    marker.set(brain.body.x, (body?.shape.metrics.height ?? 1.75) + 0.19, brain.body.z).project(camera);
    if (Math.abs(marker.x) > 1 || Math.abs(marker.y) > 1 || Math.abs(marker.z) > 1) return null;
    return { x: (marker.x + 1) * width / 2, y: (1 - marker.y) * height / 2 };
  }

  // Jak moc je postava vidět, podle toho dostane čas na simulaci. Mimo záběr z ní může zůstat stín.
  const nearby = new THREE.Vector3();
  function visibility(person) {
    const { x, z } = person.brain.body;
    const size = 1 / Math.max(1, nearby.set(x, 1, z).distanceTo(camera.position));
    nearby.project(camera);
    const outside = Math.abs(nearby.x) > 1.2 || Math.abs(nearby.y) > 1.5 || Math.abs(nearby.z) > 1;
    return size * (outside ? 0.2 : 1) * (person === selected ? 2 : 1);
  }

  const raycaster = new THREE.Raycaster();
  let press = null;
  /** @type {?{ person: import('./types.js').Person, time: number, x: number, y: number, target: [number, number] }} */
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
    raycaster.setFromCamera(new THREE.Vector2(
      (event.clientX - bounds.left) / bounds.width * 2 - 1,
      1 - (event.clientY - bounds.top) / bounds.height * 2,
    ), camera);
    let closest = Infinity;
    let hit = null;
    for (const person of characters) {
      if (!person.body) continue;
      const meshes = [...person.body.skins, ...person.body.attachments.flatMap(({ parts }) => [...parts.values()])];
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
      /** @type {[number, number]} */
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
    if (!isActive() || !width) return;
    const dt = timer.getDelta();
    pace(characters.flatMap((person) => {
      const weight = person.body && visibility(person);
      return person.body?.loose.map((part) => ({ part, weight })) ?? [];
    }), dt);
    for (const { brain, body } of characters) {
      if (!body) continue; // model se ještě načítá
      brain.update(dt);
      body.update(dt, { mind: brain, face: brain.face });
    }
    if (selected) Object.assign(ring.position, { x: selected.brain.body.x, z: selected.brain.body.z });
    controls.update();
    paint(camera);
    onFrame(now);
  });

  return { characters, get selected() { return selected; }, select, spawnPoint, add, remove, setLook, rebuild, text, apply, command, above };
}
