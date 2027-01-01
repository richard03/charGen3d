import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadDrawn } from '../face/drawn.js';
import { Eyes } from '../face/eyes.js';
import { FaceMotion } from '../face/life.js';
import { prepareBlood } from '../face/skin.js';
import { Hair } from '../hair/hair.js';
import { Rig, SkinnedLines } from '../skeleton/rig.js';
import { appearance, oldness } from './age.js';
import { correctiveShader, prepareCorrectives } from './correct.js';
import { Flesh } from './flesh.js';
import { BodyShape } from './shape.js';
import { SkinSource } from './skinSource.js';

// Úroveň 0 má 23 336 a úroveň 1 86 856 trojúhelníků.
const MODELS = {
  male: [
    [new URL('./models/body_male_lod0.glb', import.meta.url).href, new URL('./models/body_male_lod0.edges.bin', import.meta.url).href],
    [new URL('./models/body_male_lod1.glb', import.meta.url).href, new URL('./models/body_male_lod1.edges.bin', import.meta.url).href],
  ],
  female: [
    [new URL('./models/body_female_lod0.glb', import.meta.url).href, new URL('./models/body_female_lod0.edges.bin', import.meta.url).href],
    [new URL('./models/body_female_lod1.glb', import.meta.url).href, new URL('./models/body_female_lod1.edges.bin', import.meta.url).href],
  ],
};
const EYE_SHARE = 0.13; // podíl jednoho oka na trojúhelnících hlavy
const EYE_TRIS = 1088;
const STILL = { breath: 0, effort: 0 }; // dech postavy, kterou nic neřídí

function checkerTexture(anisotropy) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    g.fillStyle = `hsl(${(x >> 2) * 45} 45% ${(x + y) % 2 ? 72 - (y >> 2) * 3 : 42 - (y >> 2) * 2}%)`;
    g.fillRect(x * 32, y * 32, 32, 32);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; // UV jsou v UDIM dlaždicích, tedy i mimo 0–1
  t.anisotropy = anisotropy;
  return t;
}

function createSurfaces(patchSkin, anisotropy) {
  // Povrch odsuneme do hloubky, aby čáry sítě neproblikávaly.
  const offset = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
  const surfaces = {
    clay: new THREE.MeshStandardMaterial({ color: '#b98a70', roughness: 0.62, ...offset }),
    normal: new THREE.MeshNormalMaterial(offset),
    uv: new THREE.MeshStandardMaterial({ map: checkerTexture(anisotropy), roughness: 0.8, ...offset }),
  };
  // Korekce kloubů platí pro všechny povrchy, jinak by se tvar při přepnutí povrchu změnil.
  for (const key of ['normal', 'uv']) surfaces[key].onBeforeCompile = (shader) => {
    shader.vertexShader = correctiveShader(shader.vertexShader);
    patchSkin?.(shader);
  };
  return surfaces;
}

function triangleEdges(index) {
  const seen = new Set();
  const out = [];
  for (let i = 0; i < index.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = index[i + k];
      const b = index[i + ((k + 1) % 3)];
      const id = Math.min(a, b) * 2 ** 26 + Math.max(a, b);
      if (!seen.has(id)) { seen.add(id); out.push(a, b); }
    }
  }
  return new Uint32Array(out);
}

// Zjednodušená síť sdílí vrcholy s původní, liší se jen indexy.
function withIndex(full, index) {
  const geo = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(full.attributes)) geo.setAttribute(name, attr);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.boundingSphere = full.boundingSphere;
  return geo;
}

/** Model jedné postavy: tělo, obličej, oči, vlasy a kostra (rig). root se vkládá do scény. */
export class Body {
  /** @type {import('../types.js').Sex} */ sex;
  /** Vkládá se do scény. @type {THREE.Object3D} */ root;
  /** @type {null | ((shader: any) => void)} */ patchSkin;
  /** @type {?import('@chargen/common').Simplify} */ simplify;
  /** @type {THREE.Material} */ wireMaterial;
  /** Sítě těla a očí, full je plný detail. @type {{ mesh: any, full: THREE.BufferGeometry }[]} */ meshes;
  /** Sítě s kůží. @type {any[]} */ skins;
  /** Zobrazená drátěná síť. @type {any} */ wire;
  /** @type {any} */ quadWire;
  /** @type {?THREE.BufferGeometry[]} */ reduced;

  /**
   * Modely načítá createBodyLoader, přímo není třeba třídu vytvářet.
   * @param {import('../types.js').Sex} sex
   * @param {THREE.Object3D} root
   * @param {object} [options] společné materiály a volby, viz createBodyLoader
   * @param {?Uint32Array} [options.edges] hrany drátěné sítě
   * @param {any} [options.surface]
   * @param {THREE.Material} [options.depth]
   * @param {THREE.Material} [options.wireMaterial]
   * @param {null | ((shader: any) => void)} [options.patchSkin]
   * @param {?import('@chargen/common').Simplify} [options.simplify]
   * @param {(triangles?: number) => void} [options.onCount]
   */
  constructor(sex, root, { edges = null, surface, depth, wireMaterial, patchSkin = null, simplify = null, onCount } = {}) {
    Object.assign(this, { sex, root, patchSkin, simplify, wireMaterial, meshes: [], skins: [], wire: null, quadWire: null, reduced: null });
    // Doplňky z jiných modulů, které na postavě leží (třeba šatník): { parts: Map sítí, unmask(), animate(dt), loose }.
    // loose (nemusí být) = Loose, volné části, které se nemusí počítat v každém snímku. unmask vrátí kůži původní síť, než se jí vymění indexy.
    /** @type {import('../types.js').Attachment[]} */
    this.attachments = [];
    root.traverse((/** @type {any} */ o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false; // obálka platí jen pro klidovou pózu
      this.meshes.push({ mesh: o, full: o.geometry });
      // Názvy meshů se mezi postavami liší, oči spolehlivě poznáme podle velikosti.
      if (o.geometry.index.count / 3 !== EYE_TRIS) {
        this.skins.push(o);
        if (depth) o.customDepthMaterial = depth;
      }
    });
    if (edges) {
      this.quadWire = this.wire = this.makeWire(this.skins[0], edges);
      this.skins[0].add(this.wire);
    }
    this.rig = new Rig(root, this.skins[0]);
    this.correctives = this.skins.map(prepareCorrectives);
    for (const skin of this.skins) prepareBlood(skin);
    this.shape = new BodyShape(this.rig, this.meshes.map((m) => m.mesh), sex);
    this.shapeUsed = undefined; // parametry, podle kterých je tělo právě vytvarované
    this.source = new SkinSource(this);
    this.life = new FaceMotion();
    this.eyes = new Eyes(this.shape, this.life);
    this.hair = new Hair(this, surface, simplify, onCount);
    this.flesh = new Flesh(this);
    const paint = this.hair.skinMaterial.onBeforeCompile;
    this.hair.skinMaterial.onBeforeCompile = (shader, renderer) => {
      paint(shader, renderer);
      this.flesh.patch(shader);
    };
  }

  makeWire(mesh, edges) {
    const geo = new THREE.BufferGeometry();
    for (const name of ['position', 'skinIndex', 'skinWeight']) geo.setAttribute(name, mesh.geometry.attributes[name]);
    geo.setIndex(new THREE.BufferAttribute(edges, 1));
    return new SkinnedLines(geo, this.wireMaterial, mesh);
  }

  /**
   * Tvar těla a obličeje. Vlasy se potom musí postavit znovu.
   * @param {import('../types.js').Shape} shape
   */
  applyShape(shape) {
    this.shape.apply({ ...shape, ...appearance(shape, this.sex) });
    this.life.fitLids(this.shape);
    this.flesh.setShape(this.shape.params);
    for (const update of this.correctives) update(this.shape.params);
    this.shapeUsed = shape;
  }

  /**
   * Barvy a povrch kůže, očí a rtů. Barva vlasů je součást účesu.
   * @param {Pick<import('../types.js').Character, 'shape' | 'colors' | 'drawing'>} look
   */
  paint({ shape, colors, drawing }) {
    const { params } = this.shape;
    this.hair.detail.value.set(shape.freckles ?? 0, params.creases, oldness(params.age), params.character);
    this.hair.flush.value = shape.flush ?? 0;
    // Stín pod lícní kostí. Vysoko posazené kosti ho mají i nad plnými tvářemi, jinak by nebyly vidět.
    const hollow = Math.min(1, Math.max(0, 0.95 * (params.cheekHeight ?? 0) * (1 + Math.min(0, params.cheekbones ?? 0)), 0.85 * (params.cheekbones ?? 0) - 0.75 * (params.cheeks ?? 0)));
    this.hair.marks.value.set(shape.scarEye ?? 0, shape.scarCheek ?? 0, shape.scarMouth ?? 0, hollow);
    this.eyes.color.value.set(colors.eyes);
    this.hair.setColors(colors);
    this.hair.setDrawing(drawing);
  }

  /**
   * Celý vzhled postavy najednou.
   * @param {import('../types.js').Character} character
   * @param {?import('../types.js').HairCover} [cover] pokrývka hlavy
   */
  setLook({ shape, groom, colors, drawing }, cover = null) {
    this.applyShape(shape);
    this.hair.build(groom, this.shape.params, cover);
    this.paint({ shape, colors, drawing });
    for (const mesh of this.skins) mesh.material = this.hair.skinMaterial;
  }

  /**
   * Nové indexy sítí pro nejvyšší počet trojúhelníků. Použije je setIndices.
   * @param {import('../types.js').BodyTarget} target
   * @returns {Promise<Uint32Array[]>}
   */
  reduce(target) {
    const eye = Math.min(EYE_TRIS, Math.round(target.face * EYE_SHARE));
    const targets = [target.body, target.face - 2 * eye];
    return this.simplify(this.meshes.map(({ mesh, full }) => ({
      index: new Uint32Array(full.index.array),
      ...this.source.of(mesh, target.body + target.face),
      uv: full.attributes.uv.array,
      ...(this.skins.includes(mesh) ? { region: this.shape.regions, targets } : { triangles: eye }),
    })));
  }

  /**
   * Vymění indexy sítí těla.
   * @param {?Uint32Array[]} indices výsledek reduce, null = plný detail
   */
  setIndices(indices) {
    for (const attachment of this.attachments) attachment.unmask();
    // dispose() uvolní i sdílené vrcholy; three.js je při dalším vykreslení nahraje znovu.
    if (this.reduced) for (const g of this.reduced) g.dispose();
    if (this.wire) {
      this.wire.removeFromParent();
      if (this.wire !== this.quadWire) this.wire.geometry.dispose();
    }
    this.reduced = indices && indices.map((index, i) => withIndex(this.meshes[i].full, index));
    this.wire = indices ? null : this.quadWire;
    this.meshes.forEach((m, i) => {
      m.mesh.geometry = this.reduced ? this.reduced[i] : m.full;
      if (this.reduced && this.skins.includes(m.mesh)) {
        this.wire = this.makeWire(m.mesh, triangleEdges(indices[i]));
        m.mesh.add(this.wire);
      }
    });
    if (this.wire === this.quadWire && this.wire) this.skins[0].add(this.wire);
  }

  /**
   * Části, které počítá simulace.
   * @returns {import('./loose.js').Loose[]}
   */
  get loose() { return [this.hair, ...this.attachments].flatMap(({ loose }) => loose ?? []); }

  /**
   * Jeden snímek: mimika, vlasy, měkké tkáně a doplňky.
   * @param {number} dt čas od minulého snímku (s)
   * @param {object} [options]
   * @param {{ breath: number, effort: number }} [options.mind] dech, třeba z Brain
   * @param {boolean} [options.still] ruční póza bez mrkání
   * @param {any} [options.face] výraz tváře, viz FaceMotion.update
   */
  update(dt, { mind = STILL, still = false, face = 0 } = {}) {
    this.life.update(dt, mind, still, face);
    this.rig.upright(() => {
      this.hair.update(dt, false);
      this.hair.loose.update(dt);
      this.flesh.update(dt);
      for (const attachment of this.attachments) { attachment.animate(dt, false); attachment.loose?.update(dt); }
    });
  }
}

/**
 * Načítání modelů. Každé načtení má vlastní kostru i geometrii, i když jde o stejný soubor.
 * @param {object} [options]
 * @param {import('@chargen/common').Simplify} [options.simplify] viz createSimplifier v balíčku common
 * @param {(shader: any) => void} [options.patchSkin] úprava shaderu kůže zvenku, společná pro všechny postavy
 * @param {number} [options.anisotropy]
 * @returns {{ surfaces: any, load: (sex: import('../types.js').Sex, lod?: number, options?: { wire?: boolean, onCount?: (triangles?: number) => void }) => Promise<Body> }}
 *   lod: 0 hrubší, 1 jemnější; wire: připravit i drátěnou síť; onCount: ohlásí změnu počtu trojúhelníků vlasů
 */
export function createBodyLoader({ simplify, patchSkin, anisotropy = 1 } = {}) {
  const gltf = new GLTFLoader();
  const surfaces = createSurfaces(patchSkin, anisotropy);
  // Stín kůže: kůže schovaná v látce stín nevrhá, jinak by ho vrhala na látku a kůži těsně nad sebou.
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  if (patchSkin) depth.onBeforeCompile = patchSkin;
  const wireMaterial = new THREE.LineBasicMaterial({ color: '#14181b', transparent: true, opacity: 0.7 });

  async function loadEdges(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return new Uint32Array(await res.arrayBuffer());
  }

  return {
    surfaces,
    // lod: 0 hrubší, 1 jemnější. wire: připravit i drátěnou síť. onCount: ohlásí změnu počtu trojúhelníků vlasů.
    async load(sex, lod = 0, { wire = false, onCount } = {}) {
      const [model, lines] = MODELS[sex][lod];
      const [{ scene: root }, edges] = await Promise.all([gltf.loadAsync(model), wire ? loadEdges(lines) : null, loadDrawn()]);
      return new Body(sex, root, { edges, surface: surfaces.clay, depth, wireMaterial, patchSkin, simplify, onCount });
    },
  };
}
