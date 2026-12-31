import { latest, reduceCover, patchSurface, swapIndex } from '@chargen/common';
import { skinFunctions, skinTone, skinWrinkles, skinMarks, inked, farFace, lidShade, bloodTint } from '../face/skin.js';
import { drawingCells, drawnFace, drawnMap, drawnMark, drawnUniforms } from '../face/drawn.js';
import { inkStubble, inkWrinkles, strokeFunctions, strokeUniforms } from '../face/strokes.js';
import { skinLighting } from '../face/light.js';
import { naturalLids, naturalLips } from '../colors.js';
import { correctiveShader } from '../body/correct.js';
import { Loose } from '../body/loose.js';
import { animateSkin } from '../face/life.js';
import * as THREE from 'three';
import { separate } from './separate.js';
import { BodyField } from './collide.js';
import { HeadSurface, curve } from './surface.js';
import { bump, azimuth, HAIRLINE, BALD_EDGE, TOP_LINE, TONSURE, PART, TILE_AROUND, FACE, edge, scalpLine, scalpMask, beardAreas, beardDistance, fadeAt, isFade } from './areas.js';
import { addFaces, planBase, planStrands } from './detail.js';
import { crownFill, crownLift, sleekness, tucked, growAfro, growCornrows, growDreads, growMohawk, growStrands, growBeardStrands, growMustache, growWisps, looseEnds } from './strands.js';
import { BeardPainting, PAINTED, RELIEF, canPaint } from './painted.js';
import { beardLength, hairLength, hasBeard, hasHair } from './styles.js';
import { BROW_AREA, TIP, drawBrow, hairTextures, randomizer } from './textures.js';

// Vlasy a vousy jako objem z několika stovek trojúhelníků. Jednotlivé prameny a roztřepené konce dodá
// poloprůhledná bitmapa: u jde dokola hlavy, v od kořínků ke konečkům (od TIP se prameny rozpadají).
// Kreslí se dvakrát: nejdřív neprůhledné jádro, které zapisuje hloubku, pak průsvitné konečky a odstávající
// vlasy ve vrstvách nad povrchem (shell), které se do toho, co je za nimi, prolnou.

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const { COLS, ROWS, THETA } = HeadSurface;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// --- skládání sítě ---
// Vyhlazení plátu: mezi každé dva sloupce a mezi každé dva body ve sloupci přibude bod na hladké křivce,
// která prochází i sousedy (čtyřbodové dělení). Hrubá síť tak nemá ostré lomy a obrys je oblý.
// Sloupec, který se kryje s prvním (účes dokola hlavy, válec ohonu), se napojí bez švu.
const between = (a, b, c, d) => a.clone().multiplyScalar(-1).addScaledVector(b, 9).addScaledVector(c, 9).sub(d).multiplyScalar(1 / 16);
function midpoint(a, b, c, d) {
  const avg = (k) => ((b[k] ?? 0) + (c[k] ?? 0)) / 2;
  return {
    ...b, p: between((a ?? b).p, b.p, c.p, (d ?? c).p), u: avg('u'), v: avg('v'), tone: ((b.tone ?? 1) + (c.tone ?? 1)) / 2,
    sway: avg('sway'), root: avg('root'), hide: b.hide && c.hide, opening: b.opening || c.opening,
  };
}
function refine(list, closed) {
  const n = list.length;
  const at = (i) => (closed ? list[((i % (n - 1)) + (n - 1)) % (n - 1)] : list[i]);
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(list[i]);
    if (i + 1 < n) out.push(midpoint(at(i - 1), list[i], list[i + 1], at(i + 2)));
  }
  return out;
}
function smoothSheet(columns, uOf) {
  const withU = columns.map((column, c) => column && column.map((point) => ({ ...point, u: uOf(c) })));
  const rows = withU.map((column) => column && refine(column, false));
  const [first, last] = [rows[0], rows.at(-1)];
  const closed = rows.length > 2 && first && last && first.every((point, r) => point.p.distanceToSquared(last[r].p) < 1e-12);
  const out = [];
  rows.forEach((column, c) => {
    out.push(column);
    const next = rows[c + 1];
    if (next === undefined) return;
    if (!column || !next) { out.push(null); return; }
    const near = (i) => {
      const k = closed ? ((i % (rows.length - 1)) + (rows.length - 1)) % (rows.length - 1) : i;
      return rows[k] ?? null;
    };
    const [before, after] = [near(c - 1), near(c + 2)];
    out.push(column.map((point, r) => midpoint(before?.[r], point, next[r], after?.[r])));
  });
  return out;
}

class Builder {
  constructor() {
    Object.assign(this, { position: [], uv: [], color: [], spine: [], sway: [], fuzz: [], shell: [], root: [], card: [], wide: [], index: [], parts: [] });
    this.random = randomizer(29);
    this.normal = new Map(); // normály zadané rovnou (prameny), ostatní se dopočítají ze sítě
  }

  get count() { return this.position.length / 3; }

  vertex(p, u, v, color, tone, spine, sway, fuzz, shell, root, across = 0, fade = 1, wide = null) {
    this.position.push(p.x, p.y, p.z);
    this.wide.push(wide?.x ?? 0, wide?.y ?? 0, wide?.z ?? 0); // kam se vrchol posune, když se pramen rozšíří na dvojnásobek
    this.card.push(across, fade);
    this.uv.push(u, v);
    this.color.push(color.r * tone, color.g * tone, color.b * tone);
    this.spine.push(spine);
    this.sway.push(sway);
    this.fuzz.push(fuzz);
    this.shell.push(shell);
    this.root.push(root);
  }

  // Pramen nebo provazec jako mřížka vrcholů, viz detail.js.
  grid(part) {
    const start = this.index.length;
    addFaces(this.index, part);
    this.parts.push({ ...part, start, end: this.index.length });
  }

  // Plát ze sloupců se stejným počtem bodů { p, tone, v, sway, root, hide, opening }. root: 1 = vlasy tu vyrůstají z kůže a řídnou. Chybějící sloupec (null) nechá mezeru.
  // uOf: vodorovná souřadnice textury sloupce. fuzz: 0 = prameny, 1 a víc = kudrlinky v dané vrstvě nad povrchem.
  // cards: kolik vrstev pramenů (úzkých průsvitných pásů) leží nad plátem. Plát pod nimi pak jen tmavě vyplňuje
  // mezery, aby neprosvítala hlava, jako spodní vrstva účesů ve hrách.
  sheet(columns, color, spineOf, uOf = (c) => c / (columns.length - 1), fuzz = 0, cards = 0) {
    const fine = smoothSheet(columns, uOf);
    const layers = fuzz ? 0 : cards;
    const base = layers ? fine.map((column) => column && column.map((point) => ({ ...point, tone: (point.tone ?? 1) * 0.72 }))) : fine;
    this.layer(base, color, spineOf, fuzz, 0);
    for (let layer = 1; layer <= layers; layer++) this.cards(fine, color, spineOf, layer, layers);
  }

  // Prameny podél plátu: každý začíná jinde mezi temenem a polovinou délky, vede po plátu až ke konečkům
  // a je trochu zvednutý, natočený a prohnutý. Vnější vrstvy jsou řidší a světlejší.
  cards(columns, color, spineOf, layer, layers) {
    const { random } = this;
    const lift = 0.0018 * layer;
    const normalAt = (left, right, r) => {
      const along = (left[Math.min(r + 1, left.length - 1)].p.clone().sub(left[Math.max(r - 1, 0)].p));
      const across = right[r].p.clone().sub(left[r].p);
      const n = along.cross(across);
      return n.lengthSq() > 1e-14 ? n.normalize() : null;
    };
    for (let c = 0; c + 1 < columns.length; c++) {
      const [left, right] = [columns[c], columns[c + 1]];
      if (!left || !right) continue;
      const count = layer === layers && layers > 1 ? (random() < 0.6 ? 1 : 0) : 1;
      for (let k = 0; k < count; k++) {
        const f = 0.15 + random() * 0.7;
        const rows = left.length;
        let first = Math.floor(random() * rows * (layer === 1 ? 0.25 : 0.45));
        while (first < rows - 2 && (left[first].hide || right[first].hide)) first++;
        let last = first;
        while (last + 1 < rows && !left[last + 1].hide && !right[last + 1].hide) last++;
        if (last - first < 2) continue;
        // Pramen, který nekončí konečky (ale u vlasové linie), před ní vyzní; linii dělá spodní vrstva u kůže.
        const ends = Math.max(left[last].v ?? 0, right[last].v ?? 0) > TIP * 0.99;
        const tilt = (random() - 0.5) * 0.8;
        const outer = layer / layers;
        const widen = (0.65 + random() * 0.35) * (1 - 0.45 * outer);
        const shade = 0.89 + random() * 0.21 + 0.045 * layer;
        const shift = random();
        let n0 = null;
        const strip = [];
        for (let r = first; r <= last; r++) {
          const [a, b] = [left[r], right[r]];
          const n = normalAt(left, right, r) ?? n0;
          if (!n) break;
          // Plášť má líc ven; podle prvního řádku se drží jedné strany.
          if (n0 && n.dot(n0) < 0) n.negate();
          n0 = n;
          const k = (r - first) / Math.max(1, last - first);
          // Vnější prameny jsou tenčí, odklánějí se do stran a u konců se vracejí k plášti.
          const arch = Math.sin(k * Math.PI);
          const drift = outer * arch * Math.sin(shift * 6.28 + k * 5) * 0.26;
          const part = clamp(f + drift, 0, 1);
          const center = a.p.clone().lerp(b.p, part);
          const span = b.p.clone().sub(a.p);
          const half = Math.min(0.011, Math.max(0.003, span.length() * widen));
          const side = span.normalize().multiplyScalar(Math.cos(tilt)).addScaledVector(n, Math.sin(tilt)).normalize();
          const lerpOf = (key, d) => (a[key] ?? d) + ((b[key] ?? d) - (a[key] ?? d)) * part;
          strip.push({
            center: center.addScaledVector(n, lift * (0.25 + arch * (0.55 + shift * 0.65)) * (1 - lerpOf('root', 0))), side, n,
            half: half * (1 - 0.65 * k * k) * (1 - 0.8 * lerpOf('root', 0)),
            u: lerpOf('u', 0) * 1.7 + shift, v: lerpOf('v', 0), tone: lerpOf('tone', 1) * shade, sway: lerpOf('sway', 0), root: lerpOf('root', 0),
            fade: Math.min(clamp((r - first) / 1.5, 0, 1), ends ? 1 : clamp((last - r) / 2.5, 0, 1)),
          });
        }
        if (strip.length < 3) continue;
        const start = this.count;
        for (const { center, side, n, half, u, v, tone, sway, root, fade } of strip) {
          for (const across of [-1, 0, 1]) {
            // Pramen je napříč mírně vypouklý, ať má i z boku objem.
            const p = center.clone().addScaledVector(side, across * half).addScaledVector(n, (1 - across * across) * half * 0.25);
            this.vertex(p, u + across * 0.03, v, color, tone, spineOf(p), sway, 0, layer, root, across, fade, side.clone().multiplyScalar(across * half));
          }
        }
        this.grid({ from: start, rows: strip.length, cols: 3, flip: true });
      }
    }
  }

  layer(columns, color, spineOf, fuzz, shell) {
    const starts = columns.map((column) => {
      const start = this.count;
      column?.forEach(({ p, u, tone = 1, v = 0, sway = 0, root = 0 }) => this.vertex(p, u, v, color, tone, spineOf(p), sway, fuzz, shell, root));
      return start;
    });
    for (let c = 0; c + 1 < columns.length; c++) {
      const [left, right] = [columns[c], columns[c + 1]];
      if (!left || !right) continue;
      for (let r = 0; r + 1 < left.length; r++) {
        if (left[r].hide && left[r + 1].hide && right[r].hide && right[r + 1].hide) continue; // celé pod kůží
        if (left[r].opening || left[r + 1].opening || right[r].opening || right[r + 1].opening) continue; // nad otvorem v kůži
        const a = starts[c] + r;
        const b = starts[c + 1] + r;
        this.triangle(a, a + 1, b);
        this.triangle(b, a + 1, b + 1);
      }
    }
  }

  // Trojúhelníky s nulovou plochou (kratší sloupce mají konce složené do jednoho bodu) se vynechají.
  triangle(a, b, c) {
    const at = (i) => vec().fromArray(this.position, i * 3);
    const p = at(a);
    if (at(b).sub(p).cross(at(c).sub(p)).lengthSq() > 1e-13) this.index.push(a, b, c);
  }

  geometry(headBone, spineBone) {
    const n = this.count;
    const geo = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['uv', 2], ['color', 3]]) geo.setAttribute(name, new THREE.Float32BufferAttribute(this[name], size));
    geo.setAttribute('swayWeight', new THREE.Float32BufferAttribute(this.sway, 1));
    geo.setAttribute('fuzz', new THREE.Float32BufferAttribute(this.fuzz, 1));
    geo.setAttribute('shell', new THREE.Float32BufferAttribute(this.shell, 1));
    geo.setAttribute('root', new THREE.Float32BufferAttribute(this.root, 1));
    geo.setAttribute('card', new THREE.Float32BufferAttribute(this.card, 2));
    const bones = new Uint16Array(n * 4);
    const weights = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      bones[i * 4] = headBone;
      bones[i * 4 + 1] = spineBone;
      weights[i * 4] = 1 - this.spine[i];
      weights[i * 4 + 1] = this.spine[i];
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.normals(), 3));
    geo.setIndex(this.index);
    return geo;
  }

  // Hladké normály, společné i pro vrcholy zdvojené ve švu.
  normals() {
    const sums = new Map();
    const key = (i) => [0, 1, 2].map((k) => Math.round(this.position[i * 3 + k] * 1e5)).join();
    const keys = Array.from({ length: this.count }, (_, i) => key(i));
    for (const k of keys) if (!sums.has(k)) sums.set(k, vec());
    const at = (i) => vec().fromArray(this.position, i * 3);
    for (let i = 0; i < this.index.length; i += 3) {
      const [a, b, c] = this.index.slice(i, i + 3);
      const p = at(a);
      const n = at(b).sub(p).cross(at(c).sub(p));
      for (const v of [a, b, c]) sums.get(keys[v]).add(n);
    }
    for (const n of sums.values()) n.normalize();
    const out = new Float32Array(keys.length * 3);
    keys.forEach((k, i) => (this.normal.get(i) ?? sums.get(k)).toArray(out, i * 3));
    return out;
  }
}

// Vlasy a vousy jedné postavy. Síť drží kostra: vršek hlava, dlouhé konce leží na ramenou.
// Rty v klidovém tvaru: výška linky mezi rty vůči očím, polovina šířky, výška horního a dolního rtu.
const LIPS = { male: [-0.0712, 0.029, 0.0077, 0.0095], female: [-0.0673, 0.0265, 0.0093, 0.0098] };

// Síla malovaných řas.
const LASHES = { male: 0.5, female: 1.15 };

// Styl 2D: značka vlasů v průhlednosti barevného obrazu (viz app/comic.js). Prameny mají jinou než copy a plášť,
// u kterých se kreslí i záhyby. Mezi hodnotami musí zůstat odstup kvůli vyhlazeným hranám.
export const HAIR_MARK = { spike: 0.1, strand: 0.35, rope: 0.6 };

const CUT = 0.6; // od jakého krytí bitmapy kreslí vlasy neprůhledné jádro
const MIN_LINKS = 10; // minimum článků v culíku nebo copu
const CHAIN_STEP = 1 / 120; // nejdelší krok simulace v sekundách
// Chování řetízků. pins: kolik článků od kořene drží tělo; drag: jak rychle pohyb utlumí vzduch
// a tření vlasů (1/s); stiff: jak silně ho táhne cíl u kořene a na konci (1/s²); hang: jak moc cíl
// na konci visí dolů místo toho, aby se otáčel s hlavou; gravity: tíže navíc, aby se vlasy při švihu prověsily.
// tail: ohon (zužuje se, nepřeloží se), apart: odtlačuje se od ostatních ohonů.
const TAIL = { tail: true, apart: true, pins: 2, drag: 9, stiff: [160, 25], hang: 0.9, gravity: 0.6, spine: false };
const LOOSE = { pins: 2, drag: 14, stiff: [700, 140], hang: 0.5, gravity: 0.3, spine: true };
const GRAVITY = 9.81;
const RECOIL = 0.9; // jak velká část tahu se vrací předchozímu článku (Müller: Fast Simulation of Inextensible Hair)
const BEND = [0.04, 0.5]; // tuhost copu v mírném oblouku a v ostrém ohybu
const WAKE = 0.85; // jakou část rychlosti chůze má i vzduch kolem vlasů; bez toho by je i pomalá chůze odfoukla dozadu

export class Hair {
  constructor(body, skinMaterial, simplify, onCount) {
    this.skin = body.skins[0];
    this.rig = body.rig;
    this.patchSkin = body.patchSkin; // úprava shaderu kůže zvenku (třeba kůže schovaná v látce)
    this.surface = new HeadSurface(body.shape, this.skin);
    const { bones } = this.skin.skeleton;
    this.headBone = bones.findIndex((b) => b.name === 'head');
    this.spineBone = bones.findIndex((b) => b.name === 'spine_03');
    this.mesh = null;
    this.loose = new Loose({ meshes: () => (this.chains?.length && this.bound ? [this.mesh] : []), compute: (time) => this.moveChains(time), harm: 0.25 });
    this.triangles = 0;
    this.budget = Infinity; // nejvyšší počet trojúhelníků vlasů a vousů
    this.reduce = latest(async () => {
      const { mesh } = this;
      if (!mesh) return;
      const { geometry } = mesh;
      const { full, budget } = this;
      if (full.index.count / 3 <= budget) {
        this.dress(1, 1, 1);
        swapIndex(geometry, full.index);
      } else {
        const { level, target, all } = planBase(full.parts, full.solid.length / 3, budget);
        let base = Array.from(full.solid);
        const ropes = [];
        for (const part of full.parts) if (part.base) addFaces(all ? base : ropes, part, ...level);
        if (target < Infinity && simplify) {
          // Zjednodušují se jen pláty; prameny do toho nemluví, takže základ drží tvar. Plášť u kůže zůstane, dokud je na něj místo.
          const { under } = this;
          const count = base.reduce((sum, v) => sum + (under[v] ?? 0), 0) / 3;
          let keep = null;
          if (count && count < target * 0.6) {
            keep = new Uint8Array(geometry.attributes.position.count);
            keep.set(under);
          }
          const index = new THREE.BufferAttribute(new Uint32Array(base), 1);
          const draft = { attributes: geometry.attributes, index, dispose() {}, setIndex(value) { this.index = value; } };
          await reduceCover(simplify, [{ geometry: draft, full: index, position: full.position, current: () => index }], target, { prune: true, keep });
          if (this.mesh !== mesh) return;
          base = Array.from(draft.index.array);
        }
        for (const v of ropes) base.push(v);
        const { picked, widen, cover } = planStrands(full.parts, budget - base.length / 3, !all && level[1] === 1);
        for (const [part, step] of picked) addFaces(base, part, step);
        this.dress(widen, level[1] > 1 ? 1.25 : 1, cover);
        swapIndex(geometry, new THREE.BufferAttribute(new Uint32Array(base), 1));
      }
      this.triangles = geometry.index.count / 3;
      onCount?.();
    });
    this.swayUniform = { value: vec() };
    this.hairAge = { value: new THREE.Vector2() };
    this.strandMaps = { map: { value: null }, flow: { value: null } }; // viz painted.js
    this.solid = this.hairMaterial('solid');
    this.soft = this.hairMaterial('soft');
    // Stín vrhá jen plášť. Tisíce pramenů by si stínily navzájem a účes by zčernal; vlasy ve skutečnosti světlo propouštějí.
    this.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    this.depth.onBeforeCompile = (shader) => {
      shader.vertexShader = `attribute float shell;\nvarying float vShell;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvShell = shell;');
      shader.fragmentShader = `varying float vShell;\n${shader.fragmentShader}`.replace('#include <map_fragment>', 'if (vShell > 0.5 && vShell < 8.5) discard;\n#include <map_fragment>');
    };
    this.browLine = { value: new Float32Array(17).fill(20) };
    this.eyeShadow = { value: new THREE.Vector4(0, 0, 0, 0) };
    this.female = body.sex === 'female';
    this.lashes = LASHES[body.sex];
    this.eyeRim = { value: body.sex === 'male' ? new THREE.Vector2(3.6, -6.3) : new THREE.Vector2(5.35, -5.1) };
    this.lips = { color: { value: new THREE.Color() }, strength: { value: 0.6 }, shape: { value: new THREE.Vector4(...LIPS[body.sex]) } };
    this.detail = { value: new THREE.Vector4() };
    this.marks = { value: new THREE.Vector4() }; // jizvy a propadlé tváře, viz skinMarks
    this.flush = { value: 0 }; // ruměnec tváří 0–1
    this.drawn = { value: new Float32Array(6).fill(-1) }; // díly kresby pro styl 2D, viz face/drawn.js
    this.stubble = { value: 0 }; // délka strniště 0–1, pro tahy ve stylu 2D
    this.paintSkin(skinMaterial, body.life);
    this.spring = { pos: vec(), vel: vec(), last: null, lastVel: vec() };
  }

  // solid: neprůhledné jádro, zapisuje hloubku a vrhá stín. soft: co z bitmapy zbylo, tedy průsvitné konečky
  // a odstávající vlasy, se prolne do scény. Lesk se táhne napříč prameny jako na skutečných vlasech.
  hairMaterial(kind) {
    const { strands, curls, roots } = hairTextures();
    const soft = kind === 'soft';
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.85, envMapIntensity: 0.3, map: strands, side: THREE.DoubleSide, alphaTest: soft ? 0.004 : CUT, transparent: soft, depthWrite: !soft,
    });
    // Průsvitné konečky značku pod sebou nemění.
    if (soft) Object.assign(material, { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    material.customProgramCacheKey = () => `hair-${kind}`;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.hairAge = this.hairAge;
      shader.uniforms.sway = this.swayUniform;
      shader.uniforms.curls = { value: curls };
      shader.uniforms.roots = { value: roots };
      shader.uniforms.painted = this.strandMaps.map;
      shader.uniforms.paintedFlow = this.strandMaps.flow;
      shader.uniforms.inked = inked;
      shader.uniforms.headCenter = { value: this.surface.center0 };
      const shared = 'varying vec3 vRest;\nvarying vec3 vSide;\nvarying float vFuzz;\nvarying float vShell;\nvarying float vRoot;\nvarying vec2 vCard;\nvarying float vTemple;\n';
      shader.vertexShader = `attribute float temple;\nattribute float swayWeight;\nattribute float fuzz;\nattribute float shell;\nattribute float root;\nattribute vec2 card;\nuniform vec3 sway;\nuniform float inked;\nuniform vec3 headCenter;\n${shared}${shader.vertexShader}`
        // Kreslené vlasy stínuje tvar celého účesu, ne každý pramen zvlášť; jinak by se stín rozpadl na skvrny.
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 bulk = position - headCenter;
        bulk.y = max(bulk.y, 0.0);
        objectNormal = mix(objectNormal, normalize(bulk + vec3(0.0, 0.001, 0.0)), inked * (shell > 0.5 ? 0.85 : 0.35));`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = position;\nvSide = normal;\nvFuzz = fuzz;\nvShell = shell;\nvRoot = root;\nvCard = card;\nvTemple = temple;
        transformed += sway * swayWeight;`);
      shader.fragmentShader = `uniform float inked;\nuniform vec2 hairAge; uniform sampler2D curls;\nuniform sampler2D roots;\nuniform sampler2D painted;\nuniform sampler2D paintedFlow;\n${shared}${shader.fragmentShader}`
        // Původní barva vrcholu musí být známá před přimícháním stříbrných vlasů.
        .replace('#include <color_fragment>', '')
        .replace('#include <map_fragment>', `
        #include <color_fragment>
        vec4 strand = texture2D(map, vMapUv);
        bool isPainted = vShell > 8.5;
        if (isPainted) {
          // Prameny obtisknuté do textury: r odstín, g výška, b číslo pramene, a krytí.
          strand = texture2D(painted, vMapUv);
        } else if (vShell > 4.5) {
          // Chomáček ježka: plný uprostřed, na okrajích a ke špičce se rozpadá na jednotlivé vlasy.
          strand.a *= 1.0 - smoothstep(0.35, 1.0, abs(vCard.x) + 0.35 * vMapUv.y);
        } else if (vShell > 3.5) {
          // Jemné vlasy u čela zůstávají průsvitné i uprostřed pásku.
          strand.a = vCard.y * 0.51 * (1.0 - smoothstep(0.1, 1.0, abs(vCard.x)));
        } else if (vShell > 0.5) {
          // Pramen: okraje roztřepené vlas po vlasu, začátek se pozvolna vynoří z vrstvy pod ním.
          float ragged = texture2D(roots, vec2(vMapUv.x * 5.0, vMapUv.y * 0.6)).r - 0.5;
          strand.a *= 1.0 - smoothstep(0.45, 1.0, abs(vCard.x) + ragged * 0.6);
          strand.a *= smoothstep(0.0, 1.0, vCard.y * 1.3 + ragged * 0.5);
        } else if (vFuzz > 0.5) {
          // Kudrlinky nemají směr, promítají se ze tří stran podle natočení povrchu.
          vec3 w = pow(abs(normalize(vSide)), vec3(4.0));
          vec3 q = vRest * 11.0;
          float curl = (texture2D(curls, q.zy).r * w.x + texture2D(curls, q.xz).r * w.y + texture2D(curls, q.xy).r * w.z) / (w.x + w.y + w.z);
          // Vnější vrstvy tvoří jen nejvyšší kudrlinky, obrys je proto načechraný.
          strand = vec4(vec3(0.16 + curl * 0.85), vFuzz < 1.5 ? 1.0 : smoothstep(0.0, 0.16, curl - 0.2 - 0.11 * (vFuzz - 1.0)));
        }
        // U kůže vlasy řídnou: vlas po vlasu mizí, až zbude jen malba na kůži jako u vyholené hlavy.
        if (vRoot > 0.001) {
          float n = texture2D(roots, vec2(vMapUv.x * 3.0, vMapUv.y * 1.5)).r;
          float threshold = mix(0.27, 0.86, n);
          strand.a *= 1.0 - smoothstep(threshold - 0.14, threshold + 0.14, vRoot);
        }
        ${soft ? `if (strand.a >= ${CUT.toFixed(2)}) discard; // to už nakreslilo jádro` : ''}
        // Vlasy šednou nejdřív na spáncích a nad ušima, vršek a vousy později.
        float silver = mix(mix(0.25 * hairAge.x, min(1.0, 2.4 * hairAge.x), vTemple), hairAge.x, smoothstep(0.45, 1.0, hairAge.x));
        // Tmavší kořínky a mírně světlejší konce, plynule po délce pramene.
        float lift = mix(0.83, 1.06, smoothstep(0.0, 0.88, vMapUv.y)) * (1.0 - 0.22 * vRoot);
        // Stejný odstín po celé délce pramene. Při oddálení splyne do průměru.
        float strandId = vMapUv.x * 164.0;
        float seedHair = isPainted ? strand.b : fract(sin(floor(strandId) * 17.371 + vShell * 9.43) * 1254.51);
        float grey = mix(1.0 - step(silver, seedHair), silver, isPainted ? 0.5 : 0.44 + 0.56 * smoothstep(0.35, 1.5, fwidth(strandId)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.64, 0.63, 0.60) * (0.22 + 0.78 * silver * silver), grey);
        strand.a *= 1.0 - hairAge.y * (0.18 + 0.36 * step(0.5, vShell));
        diffuseColor.rgb *= strand.r * 2.0 * (isPainted ? 1.0 : mix(lift, 1.0, step(0.5, vFuzz)));
        if (inked > 0.0) {
          // Styl 2D: hladká plocha a na ní řídké tenké tahy ve směru vlasu. Tah začíná a končí v různé výšce a ke koncům se ztenčuje.
          vec3 plain = mix(vColor.rgb, vec3(0.64, 0.63, 0.60) * (0.22 + 0.78 * silver * silver), silver);
          plain *= 0.7; // barevný průchod má víc než plné světlo
          bool curls = vFuzz > 0.5;
          if (vShell < 0.5 && !curls) plain *= 1.25; // plášť pod prameny je ztmavený, v ploché kresbě by dělal skvrny
          float across = isPainted ? strand.b * 7.0 : vMapUv.x * 42.0;
          float id = floor(across);
          float seed = fract(sin(id * 12.9898 + vShell * 4.1) * 43758.5453);
          float along = isPainted ? fract(vMapUv.y * 3.0) : vMapUv.y;
          float reach = 0.55 + 0.6 * fract(seed * 57.3), middle = 0.3 + 0.55 * fract(seed * 91.7);
          float body = max(0.0, 1.0 - pow(abs(along - middle) / (0.5 * reach), 2.0));
          float wide = fwidth(vMapUv.x * 42.0);
          float pen = (0.7 + 1.2 * body) * wide * step(seed, 0.72) * step(0.001, body);
          float ink = isPainted ? smoothstep(0.42, 0.3, strand.r) : 1.0 - smoothstep(pen * 0.6, pen + 0.001, abs(fract(across) - 0.5));
          ink *= 1.0 - smoothstep(0.22, 0.5, wide); // zdálky by se tahy slily
          if (curls) ink = smoothstep(0.4, 0.28, strand.r);
          if (vShell > 4.5 && !isPainted) ink = vShell > 5.5 ? 0.0 : step(seed, 0.12) * smoothstep(0.4, 0.1, abs(vCard.x)) * 0.6;
          plain *= 0.97 + 0.12 * (fract(seed * 31.7) - 0.5);
          diffuseColor.rgb = mix(plain, plain * 0.1, clamp(ink, 0.0, 1.0));
        }
        diffuseColor.a *= strand.a;`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        ${soft ? '' : `gl_FragColor.a = mix(gl_FragColor.a, vShell > 4.5 && vShell < 8.5 ? ${HAIR_MARK.spike} : vShell > 0.5 ? ${HAIR_MARK.strand} : ${HAIR_MARK.rope}, inked);`}`)
        // Rub pláště je vidět hlavně v záhybech, kde se plášť přeloží. Svítí se proto jako líc, jinak by záhyby
        // byly tmavé zuby. Vnitřek účesu tmavý zůstane, ten ztmavuje barva vrcholů.
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal *= faceDirection;
        if (isPainted) {
          // Reliéf pramenů: sklon výšky v textuře nakloní normálu, stejně jako bump mapa.
          vec2 across = vec2(texture2D(painted, vMapUv + dFdx(vMapUv)).g, texture2D(painted, vMapUv + dFdy(vMapUv)).g) - strand.g;
          across *= ${RELIEF.toFixed(4)} * 0.6;
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
          vec3 r1 = cross(py, normal), r2 = cross(normal, px);
          float det = dot(px, r1) * faceDirection;
          normal = normalize(abs(det) * normal - sign(det) * (across.x * r1 + across.y * r2));
        }`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Lesk vlasů (Kajiya–Kay): vlas je tenký válec, odlesk tvoří pruh napříč prameny. Bílý pruh odráží povrch vlasu,
        // druhý, posunutý ke konečkům, prošel vlasem a má jeho barvu. Směr vlasu je směr, kterým roste v.
        #if NUM_DIR_LIGHTS > 0
        if (vFuzz < 0.5) {
          vec3 dpx = dFdx(-vViewPosition);
          vec3 dpy = dFdy(-vViewPosition);
          vec2 dux = dFdx(vMapUv);
          vec2 duy = dFdy(vMapUv);
          vec3 along = cross(dpy, normal) * dux.y + cross(normal, dpx) * duy.y;
          if (isPainted) {
            vec2 way = texture2D(paintedFlow, vMapUv).rg * 2.0 - 1.0; // směr pramene v textuře
            along = along * way.y + (cross(dpy, normal) * dux.x + cross(normal, dpx) * duy.x) * way.x;
          }
          if (dot(along, along) > 1e-20) {
            along = normalize(along);
            float grain = strand.r * 2.0; // jednotlivé vlasy lesknou každý trochu jinak
            for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
              vec3 L = directionalLights[i].direction;
              vec3 H = normalize(L + geometryViewDir);
              float facing = smoothstep(-0.1, 0.35, dot(normal, L));
              // Posun pruhu se mění vlas od vlasu, takže lesk nesleduje hrany sítě.
              // Na šikmém pohledu rozšiř pruh podle velikosti pixelu.
              float shift = (grain - 1.0) * 0.35;
              float t1 = dot(normalize(along + normal * (0.1 + shift)), H);
              float t2 = dot(normalize(along - normal * (0.2 - shift)), H);
              float blur = clamp(length(vec2(dux.x, duy.x)) * 30.0, 0.0, 1.0);
              float first = pow(max(0.0, 1.0 - t1 * t1), mix(48.0, 19.0, blur)) * (1.0 - 0.36 * blur);
              float second = pow(max(0.0, 1.0 - t2 * t2), 12.0);
              reflectedLight.directSpecular += directionalLights[i].color * facing * grain * (isPainted ? 0.7 : vShell > 0.5 ? 1.0 : 0.4)
                * (mix(vec3(0.01), diffuseColor.rgb * 0.04, 0.5) * first + diffuseColor.rgb * 0.1 * second);
            }
          }
        }
        #endif`);
    };
    return material;
  }

  // Strniště a pokožka pod vlasy se malují přímo do povrchu hlavy, nestojí žádné trojúhelníky.
  paintSkin(base, life) {
    const { data, center0 } = this.surface;
    data.mesh.geometry.setAttribute('restPosition', new THREE.BufferAttribute(data.position0, 3));
    this.paint = { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) };
    this.paint.value.needsUpdate = true;
    this.browPaint = { value: drawBrow({ thick: 0 }) };
    this.skinMaterial = base.clone();
    this.skinMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.motion = life.motion;
      shader.uniforms.mood = life.mood;
      shader.uniforms.skinDetail = this.detail;
      shader.uniforms.faceMarks = this.marks;
      shader.uniforms.inked = inked;
      shader.uniforms.skinFlush = this.flush;
      shader.uniforms.weary = life.weary;
      shader.uniforms.stubble = this.stubble;
      shader.uniforms.drawnMap = drawnMap;
      shader.uniforms.drawnCells = this.drawn;
      shader.uniforms.hairPaint = this.paint;
      shader.uniforms.browPaint = this.browPaint;
      const eye = this.surface.eye0.clone().sub(center0);
      shader.uniforms.browLine = this.browLine;
      shader.uniforms.eyeRim = this.eyeRim;
      shader.uniforms.eyeShadow = this.eyeShadow;
      shader.uniforms.lidCenters = life.lidCenters;
      shader.uniforms.lidScale = life.lidScale;
      shader.uniforms.eyeAt = { value: new THREE.Vector4(eye.x, eye.y, eye.z, this.lashes) };
      shader.uniforms.lipColor = this.lips.color;
      shader.uniforms.lipStrength = this.lips.strength;
      shader.uniforms.lipShape = this.lips.shape;
      shader.uniforms.headCenter = { value: center0 };
      shader.vertexShader = `uniform vec3 lidCenters[2]; uniform vec2 lidScale;\nattribute vec3 restPosition;\nattribute float blood;\nuniform vec4 mood, motion, eyeAt, lipShape; uniform vec3 headCenter;\nvarying float lidTravel; varying vec3 vHead; varying float vBlood;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHead = restPosition - headCenter;\nvBlood = blood;' + animateSkin);
      shader.vertexShader = correctiveShader(shader.vertexShader);
      this.patchSkin?.(shader);
      shader.fragmentShader = `${drawnUniforms}${strokeUniforms}uniform vec4 motion; uniform vec4 skinDetail; uniform vec4 faceMarks; uniform float inked; uniform float skinFlush; uniform sampler2D hairPaint;\nuniform sampler2D browPaint;\nuniform vec3 lipColor;\nuniform float lipStrength;\nuniform vec4 lipShape;\nuniform vec4 eyeAt;\nuniform vec4 eyeShadow; uniform vec2 eyeRim;\nuniform float browLine[17];\nvarying float lidTravel; varying vec3 vHead; varying float vBlood;\n${skinFunctions}\n${strokeFunctions}\n${shader.fragmentShader}`
        .replace('#include <color_fragment>', `#include <color_fragment>
        // Řasy a stín kolem oka. Víčko leží na kouli, stačí tedy vzdálenost od jejího středu (v mm).
        vec3 eye = (vec3(abs(vHead.x), vHead.yz) - eyeAt.xyz) * 1000.0;
        ${skinTone}
        float lid = length(eye);
        if (vHead.z > 0.0 && eye.y > -50.0 && eye.y < 65.0) {
          vec2 uv = vec2(vHead.x * 1000.0, eye.y);
          vec2 cell = floor(uv / 3.2);
          float seed = fract(sin(dot(cell, vec2(41.123, 17.73))) * 43758.54);
          vec2 spot = fract(uv / 3.2) - 0.25 - 0.5 * fract(vec2(seed * 19.0, seed * 31.0));
          // Výrazné pihy jsou i větší, tmavší a sahají od čela po čelist.
          float many = smoothstep(0.5, 1.0, skinDetail.x);
          float mask = exp(-abs(eye.y + 17.0) * mix(0.085, 0.035, many)) * (1.0 - smoothstep(40.0, 62.0, abs(uv.x)));
          float freckles = (1.0 - smoothstep(0.06 + 0.2 * many * fract(seed * 7.0), 0.22 + 0.2 * many * fract(seed * 7.0), length(spot))) * step(seed, skinDetail.x * (1.0 - 0.3 * many));
          diffuseColor.rgb *= 1.0 - vec3(0.32, 0.48, 0.55) * (1.0 + 0.35 * many) * mask * freckles;
        }
        ${skinWrinkles}
        ${skinMarks}
        ${inkWrinkles}
        // Líčení v klidových souřadnicích sleduje víčka i při změně sklonu a velikosti očí.
        if (eyeShadow.a > 0.0 && lid < 42.0) {
          float x = eye.x / 15.0;
          float y = eye.y - 1.8 * x;
          float outerLid = smoothstep(-1.0, 0.8, x);
          float arch = 5.2 * max(0.0, 1.0 - x * x);
          // Stín slábne od záhybu víčka až k obočí. Výšku čteme ze stejné křivky jako chloupky.
          float sampleX = clamp(abs(vHead.x) * (16.0 / ${BROW_AREA.width}), 0.0, 16.0);
          int i = min(int(sampleX), 15);
          float browY = mix(browLine[i], browLine[i + 1], sampleX - float(i)) - 3.0 * skinDetail.w;
          float rise = smoothstep(arch, browY + 2.0, eye.y);
          float browFade = 1.0 - smoothstep(browY - 11.0, browY + 3.0, eye.y);
          // Za koutkem se stín lehce zvedá ke spánku a rozplývá se i podél spodního okraje.
          float wing = smoothstep(0.55, 1.9, x);
          float upperLid = smoothstep(-4.5, 2.5 + 6.0 * wing, y)
                         * (1.0 - 0.62 * rise) * browFade;
          float lowerLid = 0.28 * (1.0 - smoothstep(0.0, 7.0, abs(y + 0.8 * arch)));
          float edge = smoothstep(-1.5, -0.5, x) * (1.0 - smoothstep(0.65, 2.1, x));
          float mask = mix(lowerLid, 1.0, upperLid) * edge * smoothstep(-15.0, 5.0, eye.z);
          float alpha = eyeShadow.a * mask * mix(0.5, 1.0, outerLid) * (inked > 0.0 && drawnCells[1] >= 0.0 ? 0.5 : 1.0);
          vec3 pigment = sqrt(eyeShadow.rgb) * mix(1.0, 0.72, outerLid);
          vec3 tinted = mix(sqrt(diffuseColor.rgb), pigment, alpha);
          diffuseColor.rgb = tinted * tinted;
        }
        eye.y += lidTravel * 1000.0;
        ${lidShade}
        // Přirozené zastínění nosních dírek, koutků a vnitřku boltce.
        float nostril = patchAt(faceXY, vec2(9.5, -42.0), vec2(4.0, 2.7)) * smoothstep(0.08,0.094,vHead.z);
        float cornerShade = patchAt(faceXY, vec2(lipShape.y*1000.0, lipShape.x*1000.0-2.0+2.2*clamp(motion.y,0.0,1.0)), vec2(3.2,2.1));
        float ear = smoothstep(71.0,80.0,faceXY.x) * patchAt(vec2(vHead.z*1000.0,eye.y),vec2(-7,-20),vec2(9,12));
        diffuseColor.rgb *= 1.0 - vec3(0.52,0.6,0.61) * nostril - 0.29 * cornerShade * faceMask - vec3(0.18,0.35,0.32)*ear;
        // Boltce proti světlu prosvítají, prsty přidá osvětlení podle zakřivení.
        skinThin = smoothstep(0.066, 0.077, abs(vHead.x)) * patchAt(vec2(vHead.z*1000.0, eye.y), vec2(-9.0, -18.0), vec2(17.0, 26.0));
        float ala = patchAt(faceXY, vec2(12.0,-38.0), vec2(6.0,6.0));
        skinThin = max(skinThin, 0.46 * ala * smoothstep(0.08,0.11,vHead.z));
        float bloodAmount = vBlood + 0.4 * skinThin; // uši jsou prokrvené
        ${bloodTint}
        // Pigment a póry i mimo obličej, pod barvou rtů a vousů.
        diffuseColor.rgb *= 1.0 + texelDetail.r * vec3(0.10, 0.16, 0.18);
        float skinPores = texelDetail.b * 0.000055 + grain * 0.00002 + wrinkle * 0.001;
        ${drawnFace}
        // Rty: obrys se srdíčkem nahoře a obloukem dole, koutky klesají.
        float lipMask = 0.0;
        if (vHead.z > 0.0) {
          float across = min(abs(vHead.x) / lipShape.y, 1.0);
          float curve = 1.0 - across * across;
          float v = vHead.y + ${(center0.y - this.surface.eyeY).toFixed(5)} - lipShape.x + 0.002 * across * across;
          float bow = 1.0 - 0.22 * (1.0 - 0.75 * clamp(motion.y, 0.0, 1.0)) * exp(-vHead.x*vHead.x / 0.00001225);
          float inside = v > 0.0 ? lipShape.z * pow(curve, 0.8) * bow - v : lipShape.w * pow(curve, 0.7) + v;
          lipMask = smoothstep(-0.0014, 0.0015, inside) * smoothstep(0.0, 0.06, curve);
          // Barva je poloprůhledná, kůže pod ní prosvítá. Míchá se v odmocnině, tedy zhruba tak, jak světlost vnímá oko.
          vec3 tint = mix(sqrt(diffuseColor.rgb), sqrt(lipColor), lipStrength - skinDetail.z * 0.18);
          float lines = skinNoise(vec2(vHead.x * (970.0 - v*8500.0), v*160.0));
          tint *= 1.0 + 0.07 * lines * (1.0 - smoothstep(0.5, 1.6, pixel)) - 0.055 * smoothstep(0.0,0.004,v);
          diffuseColor.rgb = mix(diffuseColor.rgb, tint * tint * (1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.0015, abs(v)))), lipMask * (1.0 - 0.7 * scar.x));
        }
        if (vHead.y > -0.165) {
          float row = acos(vHead.y / length(vHead)) / ${THETA.toFixed(5)};
          if (row < 1.0) {
            vec4 paint = texture2D(hairPaint, vec2(atan(vHead.x, vHead.z) / 6.2831853, row));
            ${inkStubble}
            if (inked > 0.0) paint.a = mix(paint.a, smoothstep(0.02, 0.7, paint.a), smoothstep(12.0, 30.0, eye.y)); // ježek je v kresbě souvislá plocha
            diffuseColor.rgb = mix(diffuseColor.rgb, paint.rgb, paint.a);
          }
          // Obočí se promítá zepředu, na obě strany stejně.
          vec2 browUv = vec2(abs(vHead.x) / ${BROW_AREA.width}, (vHead.y + 0.003 * skinDetail.w + ${(center0.y - this.surface.eyeY - BROW_AREA.low).toFixed(5)}) / ${(BROW_AREA.high - BROW_AREA.low).toFixed(5)});
          vec4 brow = texture2D(browPaint, browUv); // mimo podmínku, jinak na hraně výřezu vzniká linka
          if (vHead.z > 0.0 && browUv.x < 1.0 && browUv.y > 0.0 && browUv.y < 1.0) {
            // Tahem tuší je obočí tmavé, plné a o něco silnější, i když jsou chloupky světlé.
            if (inked > 0.0) {
              float full = brow.a;
              for (int i = -1; i <= 1; i += 2) full = max(full, texture2D(browPaint, browUv + vec2(0.0, float(i) * 0.022)).a);
              if (drawnCells[0] >= 0.0) brow.a = 0.0; // obočí už nakreslila předloha
              else brow = mix(brow, vec4(brow.rgb * 0.08, smoothstep(mix(0.2, 0.08, smoothstep(3.0, 5.5, pixel)), mix(0.6, 0.3, smoothstep(3.0, 5.5, pixel)), full)), inked);
            }
            // Jizva obočí přeruší, chloupky v ní nerostou.
            diffuseColor.rgb = mix(diffuseColor.rgb, brow.rgb, brow.a * (1.0 - 0.9 * scar.x));
          }
        }
        ${farFace}`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${drawnMark}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(mix(roughnessFactor - sheen, 0.44, lipMask) + grain * 0.11 + texelDetail.b * 0.16, 0.32, 0.86);');
      patchSurface(shader, 'vHead * 12.0');
      shader.fragmentShader = skinLighting(shader.fragmentShader)
        .replace('normal = skinBump(', 'skinThin = max(skinThin, smoothstep(70.0, 160.0, skinCurve) * step(0.17, length(vHead)));\n      normal = skinBump(');
    };
  }

  // Kresba obličeje, viz face/drawn.js. Dokud se nenačte atlas, je tvář bez ní.
  setDrawing(drawing) {
    this.drawn.value.set(drawnMap.value ? drawingCells(drawing) : [-1, -1, -1, -1, -1, -1]);
  }

  // Postaví účes a vousy znovu podle parametrů a současného tvaru postavy.
  // cover = pokrývka hlavy: { hidden: vlasy nejsou vůbec vidět, press(p): stlačí bod vlasů pod pokrývku }, nebo null.
  build(source, { silver = 0, thinning = 0, character = 0 } = {}, cover = null) {
    this.hat = cover?.press ?? null;
    this.hairAge.value.set(silver, thinning);
    const { hair: cut, brow } = source;
    const groom = {
      ...source,
      hair: { ...cut, thinning, volume: cut.volume * (1 - 0.65 * thinning) },
      brow: { ...brow, arch: clamp(brow.arch - 0.22 * character, 0, 1),
        thick: Math.min(1, brow.thick * (1 + 0.32 * character)),
        density: Math.min(1, brow.density * (1 + 0.18 * character) * (1 - 0.3 * thinning)) },
    };
    if (this.mesh) {
      this.mesh.removeFromParent();
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    this.halo?.removeFromParent();
    this.halo = null;
    this.triangles = 0;
    this.bottom = -Infinity; // nejnižší bod vlasů a vousů v klidové póze; bez nich na každé změně tvaru záleží
    this.chains = [];
    this.bindings = [];
    this.bound = null;
    this.field = null;
    this.drawPaint(groom);
    const browColor = new THREE.Color(source.color).lerp(new THREE.Color('#cecac2'), 0.65 * silver ** 2);
    this.paintBrow({ ...groom, color: '#' + browColor.getHexString() });
    const { hair, beard } = groom;
    if (!hasHair(hair) && !hasBeard(beard)) return;
    this.surface.update();
    this.builder = new Builder();
    this.lighten = []; // úseky vrcholů tmavého základu a kolikrát zesvětlají, když nad nimi prameny chybí
    this.under = new Uint8Array(0); // 1 = vrchol pláště na hlavě, který při zjednodušení zůstane
    this.hairColor = new THREE.Color(groom.color);
    // Pod kuklou nejsou vlasy vidět, vousy vyčnívají otvorem pro obličej.
    if (hairLength(hair.length) > 0.006 && !cover?.hidden) this.growHair(hair);
    if (hasBeard(beard)) {
      if (canPaint(beard)) this.paintBeard(beard);
      else this.growBeard(beard);
    }
    if (this.builder.index.length) {
      const geo = this.builder.geometry(this.headBone, this.spineBone);
      // Místo na spáncích pro šedivění. Volné vlasy se při pohybu posouvají v síti, proto se počítá jednou z klidové polohy.
      const { array } = geo.attributes.position;
      const { center, scale } = this.surface;
      geo.setAttribute('temple', new THREE.BufferAttribute(Float32Array.from({ length: array.length / 3 }, (_, i) => {
        const up = (array[i * 3 + 1] - center.y) / scale;
        return (1 - smoothstep(up, 0.02, 0.075)) * lerp(0.35, 1, smoothstep(up, -0.12, -0.04));
      }), 1));
      if (this.hat) {
        const pos = geo.attributes.position, p = vec();
        for (let i=0; i<pos.count; i++) {
          this.hat(p.fromBufferAttribute(pos,i));
          pos.setXYZ(i,p.x,p.y,p.z);
        }
      }
      // Jádro a průsvitný průchod sdílejí síť i kostru, liší se jen materiálem.
      const [solid, halo] = [this.solid, this.soft].map((material) => {
        const mesh = new THREE.SkinnedMesh(geo, material);
        mesh.bind(this.skin.skeleton, this.skin.bindMatrix);
        mesh.frustumCulled = false;
        this.skin.add(mesh);
        return mesh;
      });
      solid.customDepthMaterial = this.depth;
      solid.castShadow = solid.receiveShadow = halo.receiveShadow = true;
      halo.renderOrder = 1; // až po všem neprůhledném, jinak by se neměl s čím prolnout
      this.mesh = solid;
      this.halo = halo;
      this.triangles = geo.index.count / 3;
      geo.computeBoundingBox();
      this.bottom = geo.boundingBox.min.y;
      // Řetízky pak vrcholy posouvají, zjednodušuje se klidový účes.
      const { parts, wide } = this.builder;
      const sheets = []; // trojúhelníky plátů, které nejsou mřížkou
      let at = 0;
      for (const { start, end } of parts) {
        for (; at < start; at++) sheets.push(this.builder.index[at]);
        at = end;
      }
      for (; at < this.builder.index.length; at++) sheets.push(this.builder.index[at]);
      this.full = { index: geo.index, position: geo.attributes.position.array.slice(), color: geo.attributes.color.array.slice(), wide: new Float32Array(wide), parts, solid: sheets };
      this.bindChains(geo);
      this.full.floats = this.bound.floats.slice();
      this.reduce();
    }
    this.builder = null;
  }

  // Prameny vousů skončí v textuře a zbude hladký objem, viz painted.js.
  paintBeard(beard) {
    const { builder, lighten, under } = this;
    this.builder = new Builder();
    this.lighten = [];
    this.growBeard(beard);
    const source = this.builder;
    Object.assign(this, { builder, lighten });
    this.painting ??= new BeardPainting();
    this.strandMaps.map.value = this.painting.map;
    this.strandMaps.flow.value = this.painting.flowMap;
    this.painting.clear();
    this.painting.convert(this, source, builder);
    this.painting.upload();
    // Objem je už tak hrubý a drží na něm textura, při zjednodušení zůstane stejně jako plášť na hlavě.
    this.under = Uint8Array.from(builder.shell, (shell, i) => (shell === PAINTED ? 1 : under[i] ?? 0));
  }

  // Upraví vrcholy podle toho, kolik pramenů se kreslí: zbylé jsou širší (strands), hranaté provazce tlustší (ropes)
  // a tmavý základ zesvětlá, protože ho méně zakrývají (cover). Účes tak zdálky drží objem i barvu.
  dress(strands, ropes, cover) {
    const key = [strands, ropes, cover].join();
    if (this.full.dressed === key || (key === '1,1,1' && !this.full.dressed)) return;
    this.full.dressed = key;
    const { position, color, wide, parts, floats } = this.full;
    const grow = new Float32Array(position.length / 3).fill(strands - 1);
    for (const { base, from, rows, cols } of parts) if (base) grow.fill(ropes - 1, from, from + rows * cols);
    const { attributes } = this.mesh.geometry;
    const { n, ints, floats: moved } = this.bound;
    const chained = new Uint8Array(grow.length);
    for (let i = 0; i < n; i++) {
      const v = ints[i * 5];
      chained[v] = 1;
      for (let k = 0; k < 3; k++) for (const at of [1, 5]) moved[i * 12 + at + k] = floats[i * 12 + at + k] + wide[v * 3 + k] * grow[v];
    }
    const light = new Float32Array(grow.length).fill(1);
    for (const { from, to, by } of this.lighten) light.fill(1 + (by - 1) * (1 - cover), from, to);
    for (let v = 0; v < grow.length; v++) for (let k = v * 3; k < v * 3 + 3; k++) {
      if (!chained[v]) attributes.position.array[k] = position[k] + wide[k] * grow[v]; // ostatní posouvají řetízky
      attributes.color.array[k] = color[k] * light[v];
    }
    attributes.position.needsUpdate = attributes.color.needsUpdate = true;
  }

  // Každý pohyblivý vrchol se naváže na nejbližší místo jednoho nebo dvou nejbližších řetízků (podle vzdálenosti),
  // takže se síť mezi sousedními řetízky neroztrhne. Takové vrcholy nese jen hlava; kam je dát, určí řetízky.
  bindChains(geo) {
    const position = geo.attributes.position;
    const weights = geo.attributes.skinWeight;
    const point = vec();
    const closest = vec();
    // Vrcholů je mnoho, proto bez pomocných objektů.
    const nearest = (chain) => {
      const { path } = this.chains[chain];
      let [least, at, along] = [Infinity, 0, 0];
      for (let k = 0; k + 1 < path.length; k++) {
        const [a, b] = [path[k], path[k + 1]];
        const [x, y, z] = [b.x - a.x, b.y - a.y, b.z - a.z];
        const t = clamp(((point.x - a.x) * x + (point.y - a.y) * y + (point.z - a.z) * z) / (x * x + y * y + z * z || 1), 0, 1);
        const d = (a.x + x * t - point.x) ** 2 + (a.y + y * t - point.y) ** 2 + (a.z + z * t - point.z) ** 2;
        if (d < least) [least, at, along] = [d, k, t];
      }
      closest.lerpVectors(path[at], path[at + 1], along);
      return { d: Math.sqrt(least), chain, k: at, t: along, offset: point.clone().sub(closest) };
    };
    const list = [];
    for (const { from, to, chains, moving } of this.bindings) {
      for (let v = from; v < to; v++) {
        if (!moving(v)) continue;
        point.fromBufferAttribute(position, v);
        const [a, b] = chains.map(nearest).sort((x, y) => x.d - y.d);
        const w = b ? b.d / (a.d + b.d + 1e-9) : 1;
        list.push({ v, a, b: b ?? a, w });
        // Pohyb už spočítala simulace včetně kontaktu. Shader by přidal druhý posun.
        geo.attributes.swayWeight.setX(v, 0);
        weights.setXYZW(v, 1, 0, 0, 0);
      }
    }
    weights.needsUpdate = true;
    const n = list.length;
    const ints = new Uint32Array(n * 5);
    const floats = new Float32Array(n * 12);
    list.forEach(({ v, a, b, w }, i) => {
      ints.set([v, a.chain, a.k, b.chain, b.k], i * 5);
      floats.set([a.t, ...a.offset.toArray(), b.t, ...b.offset.toArray(), w, ...[0, 1, 2].map((k) => geo.attributes.normal.getComponent(v, k))], i * 12);
    });
    this.bound = { n, ints, floats };
    // Tělo, kterým vlasy neprojdou, z polygonů postavy.
    this.field = this.chains.length ? new BodyField(this.surface.data, this.skin.skeleton) : null;
  }


  // Barva kůže a rtů; vlasy a obočí mají barvu v popisu účesu.
  // Nenalíčené oči a rty mají přirozený odstín podle kůže, u žen výraznější.
  setColors({ skin, lips, shadow, shadowStrength = 65 }) {
    const tint = new THREE.Color(shadow ?? naturalLids(skin));
    const bare = this.female ? 0.34 : 0.26;
    this.eyeShadow.value.set(tint.r, tint.g, tint.b, shadow ? Math.max(bare, shadowStrength / 100) : bare);
    this.lips.strength.value = lips ? 0.8 : this.female ? 0.72 : 0.6;
    this.skinMaterial.color.set(skin);
    this.lips.color.value.set(lips ?? naturalLips(skin));
  }

  // Náhradní materiál pro zobrazení normál, null = skutečné vlasy.
  show(material) {
    if (this.mesh) this.mesh.material = material ?? this.solid;
    if (this.halo) this.halo.visible = !material;
  }

  // --- čtení povrchu hlavy ---
  // Řádek mapy, ve kterém sloupec s azimutem phi klesne na výšku u.
  rowAt(phi, u) {
    const col = ((phi / (Math.PI * 2) + 1) % 1) * COLS;
    const p = [0, 0, 0];
    let last = Infinity;
    for (let r = 0; r < ROWS; r++) {
      this.surface.sampleAt(this.surface.rest, 3, col, r, p);
      if (p[1] <= u) return r ? r - clamp((u - p[1]) / (last - p[1] || 1), 0, 1) : 0;
      last = p[1];
    }
    return ROWS - 1;
  }

  // Bod povrchu: poloha p, klidové souřadnice q a směr ven n.
  spot(phi, row) {
    const { surface } = this;
    const col = ((phi / (Math.PI * 2) + 1) % 1) * COLS;
    const read = (array) => vec().fromArray(surface.sampleAt(array, 3, col, row, [0, 0, 0]));
    const dir = surface.direction(col, row, vec());
    const radius = surface.sampleAt(surface.radius, 1, col, row, [0])[0];
    // Skutečný bod kůže; u uší zkrácený, aby je plášť neobtahoval.
    const p = read(surface.point).sub(surface.center);
    p.multiplyScalar(Math.min(1, radius / p.length())).add(surface.center);
    return { p, q: read(surface.rest), n: dir };
  }

  spineWeight(limit = 0.92) {
    const { eye, scale } = this.surface;
    return (p) => limit * smoothstep(-(p.y - eye.y) / scale, 0.1, 0.24);
  }

  // --- vlasy ---
  growHair(hair) {
    if (hair.crown === 'mohawk') { growMohawk(this, hair); return; }
    if (hair.tie === 'cornrows') { growCornrows(this, hair, hairLength(hair.length)); return; }
    if (hair.comb === 'up' && hair.curl > 0.5 && hair.tie === 'none') { growAfro(this, hair); return; }
    const { surface } = this;
    const s = surface.scale;
    const random = randomizer(11);
    const length = hairLength(hair.length);
    const tied = hair.tie !== 'none';
    const half = hair.tie === 'half'; // horní část stažená, zbytek volný
    const loose = (!tied || half) && length > 0.11; // vlasy, které visí pod hlavou
    // Ježek: krátké vlasy vyčesané nahoru netvoří plášť z pramenů, ale husté stojící chomáčky nad tenkou podkladní vrstvou.
    if (hair.dreads) {
      growDreads(this, hair, { length, part: hair.comb === 'side' ? PART[hair.part] : undefined, bottom: 0.105 - length, knots: tied ? this.knots(hair.tie) : [] });
      return;
    }
    const spiky = hair.comb === 'up' && !tied && hair.curl < 0.5 && length < 0.03;
    const part = hair.comb === 'side' ? PART[hair.part] : undefined;
    const bottom = 0.105 - length;
    // Hrany účesu: kde se vlasy dělí a kde začíná obličej, musí mít vlastní sloupce.
    const angles = [0, 0.10, 0.20, 0.32, 0.45, 0.57, 0.68, 0.8, FACE - 0.05, FACE, 1.3, 1.5, 1.72, 1.95, 2.2, 2.45, 2.7, 2.92];
    const phis = [-Math.PI, ...angles.slice(1).map((a) => -a).reverse(), ...angles, Math.PI];
    const ridge = phis.map(() => random() * 2 - 1);
    const cut = phis.map(() => random() - 0.5);
    ridge[phis.length - 1] = ridge[0];
    cut[phis.length - 1] = cut[0];
    const full = spiky ? 0.0025 : tied ? 0.005 + 0.007 * hair.volume
      : loose ? 0.009 + 0.02 * hair.volume
        : Math.min(length * 0.75, 0.006 + 0.02 * hair.volume);

    // Viditelnou tloušťku tvoří prameny, plášť pod nimi je tenčí a tmavší. Ježka nese plášť sám.
    const bodyOf = spiky ? full : full * 0.42;
    const filled = crownLift(hair, loose, full);
    const rough = 1 - 0.85 * sleekness(hair, loose); // rovné vlasy mají plášť bez chomáčů a s rovnou hranou

    // Tloušťka účesu v místě q.
    const thickness = (q, c, along) => {
      const az = azimuth(q.x, q.z);
      const top = THREE.MathUtils.smootherstep(q.y, curve(TOP_LINE, az) - 0.045, curve(TOP_LINE, az) + 0.035); // bez schodu mezi temenem a boky
      let t = bodyOf * (loose ? 1 : lerp(hair.sides, 1, top));
      if (!tied) t *= lerp(0.85, 1.2, top);
      t += filled * crownFill([q.x, q.y, q.z]);
      if (hair.comb === 'back' && !tied) t += Math.min(length, 0.09) * 0.2 * hair.volume * smoothstep(q.z, 0.04, 0.12) * top; // vyčesané čelo
      if (part !== undefined && q.z > -0.01) t *= 1 - 0.7 * bump(q.x - part, 0.011) * top;
      // Hrubé vlny a chomáče místo jednotlivých pramenů.
      const clump = (0.12 + 0.23 * hair.messy) * ridge[c] * rough;
      t *= 1 + clump * smoothstep(along, 0.15, 0.7);
      if (!tied) t *= 1 + hair.messy * rough * 0.32 * Math.sin(c * 5.3 + along * 17) * smoothstep(along, 0, 0.2);
      return t * (1 + hair.curl * 0.3 * Math.sin(q.y * 190 + c * 2.4) * Math.cos(q.x * 130 + q.z * 110));
    };

    // Sloupec pláště vede od temene k vlasové linii a u dlouhých vlasů dál dolů.
    const HEAD = [0, 0.16, 0.34, 0.52, 0.7, 0.85, 0.95, 1];
    const drops = loose ? clamp(Math.ceil((length - 0.1) / (hair.curl > 0.2 ? 0.024 : 0.065)) + 1, 2, 14) : 0;
    const napeLength = hair.nape ? hairLength(hair.nape) : 0;
    const tailDrops = napeLength ? 4 : 0;
    const extra = Math.max(drops, tailDrops, hair.fringe ? 2 : 0);

    const plans = phis.map((phi) => {
      const az = Math.abs(phi);
      const hairline = scalpLine(hair, phi);
      let from = Infinity;
      if (hair.crown === 'balding') from = curve(BALD_EDGE, az);
      if (hair.crown === 'tonsure') from = TONSURE;
      const shaved = hair.sides <= 0.02;
      // Delší vlasy (od sestřihu výš) nad uchem nekončí u kořínků, ale přepadají přes jeho horní okraj.
      // Svázané vlasy jsou přitažené, uchem se jen dotknou.
      const overEar = hair.crown === 'mohawk' ? 0 : (tied ? 0.006 : 0.011) * smoothstep(length, 0.02, 0.045) * smoothstep(az, 0.95, 1.2) * (1 - smoothstep(az, 1.85, 2.1));
      const to = shaved ? Math.max(hairline, curve(TOP_LINE, az))
        : isFade(hair) ? lerp(hairline, Math.max(hairline, curve(TOP_LINE, az) + 0.004), smoothstep(az, 0.75, 1.05)) : hairline - overEar;
      const nape = napeLength && az > 1.9;
      const falls = (loose && az >= lerp(FACE, 1.9, smoothstep(hair.behind ?? 0, 0, 0.4)) && bottom < hairline - 0.004) || nape;
      const fringe = hair.fringe > 0 && az < 0.75;
      return { phi, az, from, to, falls, fringe, nape, blunt: shaved, empty: from < to + 0.006 };
    });

    const columns = plans.map((plan, i) => {
      if (plan.empty) return null;
      const c = i % (plans.length - 1); // první a poslední sloupec se v týlu potkají
      const { phi, az } = plan;
      const rim = plans[i - 1]?.empty || plans[i + 1]?.empty ? 0 : 1; // okraj pláště dosedne na kůži
      const start = plan.from === Infinity ? 0 : this.rowAt(phi, plan.from);
      const end = this.rowAt(phi, plan.falls ? Math.max(plan.to, 0.012) : plan.to);
      const column = [];
      for (const k of HEAD) {
        // U pěšinky se prameny stáčejí ke spánkům, u kůže drží původní vlasovou linii.
        const sweep = part === undefined || plan.fringe ? 0 : Math.tanh((phi - part * 12) * 4)
          * (1 - smoothstep(az, 0.65, 1.2)) * Math.sin(k * Math.PI) * 0.24;
        const { p, q, n } = this.spot(phi + sweep, lerp(start, end, k));
        let t = thickness(q, c, k) * rim;
        // K okraji účesu se plášť sklání ke kůži pozvolna, aby nevypadal jako nasazená čepice.
        const edge = !plan.falls && !plan.fringe;
        // U čela okraj řídne pozvolna; na bocích a vzadu drží vlasy tloušťku až skoro k linii, jinak kolem uší
        // zůstane pruh holé kůže, jako by byly vyholené. Přitažené vlasy drží tloušťku nejdéle.
        const taper = plan.blunt ? 0.36 : hair.crown === 'receding' ? lerp(0.6, 0.08, smoothstep(az, 0.85, 1.1)) : tied ? lerp(0.34, 0.16, smoothstep(az, 0.7, 1.1)) : lerp(0.44, 0.08, smoothstep(az, 0.6, 1.0));
        if (edge) t *= smoothstep(1 - k, 0, taper);
        if (plan.from !== Infinity) t *= clamp(k / 0.35, 0, 1) ** 0.8;
        // Jak moc tu vlasy řídnou a nechávají prosvítat kůži.
        const root = rim ? Math.max(edge ? smoothstep(k, plan.blunt ? 0.76 : lerp(0.85, 0.93, smoothstep(az, 0.6, 1.0)), 1) : 0, plan.from !== Infinity ? 1 - smoothstep(k, 0, 0.35) : 0) : 1;
        const groove = part !== undefined && q.z > 0 ? bump(q.x - part, 0.009) * smoothstep(q.y, 0.06, 0.08) : 0;
        p.addScaledVector(n, (t - (t < 0.001 ? 0.002 : 0)) * s);
        column.push({ p, tone: (0.94 + 0.12 * ridge[c]) * (1 - 0.4 * groove), v: plan.falls || plan.fringe ? k * 0.4 : k * TIP * 0.98, root });
      }
      const last = column.at(-1);
      if (plan.falls) {
        const level = plan.nape && !loose ? 0.105 - napeLength : bottom;
        this.drape(column, plan, { level: level + 0.045 + cut[c] * (0.012 + 0.05 * hair.messy) * rough, extra, body: bodyOf, hair, ridge: ridge[c], c });
      } else if (plan.fringe) {
        // Ofina: plášť pokračuje přes čelo až nad oči.
        const low = lerp(0.064, 0.036, hair.fringe) + cut[c] * 0.006 + (az > 0.55 ? 0.012 : 0);
        for (let i = 1; i <= extra; i++) {
          const k = Math.min(1, i / 2);
          const { p, n } = this.spot(phi, this.rowAt(phi, lerp(plan.to, low, k)));
          column.push({ p: p.addScaledVector(n, lerp(bodyOf, 0.005, k) * s), tone: last.tone * lerp(1, 1.08, k), v: lerp(0.4, TIP, k) });
        }
        // Roztřepené konečky přesahují přes hranu střihu.
        const { p, n } = this.spot(phi, this.rowAt(phi, low - 0.011));
        p.addScaledVector(n, 0.004 * s);
        for (let i = 0; i < 3; i++) column.push({ p: p.clone(), tone: 1.05, v: 1 });
      } else for (let i = 0; i < extra + 3; i++) column.push({ ...last, p: last.p.clone() });
      return column;
    });
    const from = this.builder.count;
    const under = spiky ? this.hairColor : this.hairColor.clone().multiplyScalar(0.62);
    this.builder.sheet(columns, under, this.spineWeight(), (c) => phis[c] * TILE_AROUND, 0, 0);
    if (spiky) this.builder.shell.fill(6); // podklad ježka: v kresleném stylu plocha bez tahů
    if (!spiky) this.lighten.push({ from: 0, to: this.builder.count, by: 1.5 });
    if (!spiky) this.under = Uint8Array.from(this.builder.sway, (v) => (v > 0 ? 0 : 1)); // dosud je v síti jen plášť
    const knots = tied ? this.knots(hair.tie) : [];
    if (!spiky) growStrands(this, hair, { length, part, loose, bottom, body: full, knots, nape: napeLength ? 0.105 - napeLength : null });
    if (spiky) this.growSpikes(hair, length);
    // Padající vlasy vedou vodicí řetízky, jeden na sloupec: od spánku nebo týla až po konečky.
    const guides = [];
    columns.forEach((column, i) => {
      if (!column || !plans[i].falls) return;
      const path = column.slice(HEAD.length - 3, HEAD.length + extra + 1).map(({ p }) => p.clone());
      // Prameny sahají níž než plášť, řetízek je musí vést až ke konečkům.
      const [before, tip] = path.slice(-2);
      path.push(tip.clone().addScaledVector(tip.clone().sub(before).setX(0).normalize(), 0.045 * s));
      guides.push(this.addChain(path, LOOSE, (0.004 + bodyOf * 0.45) * s));
    });
    const { sway } = this.builder;
    if (guides.length) this.bindings.push({ from, to: this.builder.count, chains: guides, moving: (v) => sway[v] > 0 });
    if (length > 0.018 && hair.crown !== 'balding' && hair.sides > 0.02) this.hairlineStrands(hair, part);
    if (hair.wisps) growWisps(this, hair, length);
    if (hair.tie === 'crownbraid') this.crownBraid(hair);
    else for (const knot of knots) this.tail(hair, knot, length);
  }

  // Ježek: husté chomáčky stojí z kůže, mírně skloněné nahoru a dozadu. Každý chomáček tvoří dva překřížené
  // zužující se pásky, aby byl vidět z každé strany. U vlasové linie a na bocích (podle hair.sides) jsou kratší.
  growSpikes(hair, length) {
    const random = randomizer(77);
    const s = this.surface.scale;
    const builder = this.builder;
    const tall = clamp(length * 0.8, 0.006, 0.02);
    const count = 4200;
    const up = vec(0, 1, 0);
    for (let i = 0; i < count; i++) {
      // Rovnoměrně po kulovém vrchlíku: azimut náhodně, výška podle plochy.
      const phi = (random() * 2 - 1) * Math.PI;
      const az = Math.abs(phi);
      const line = scalpLine(hair, phi);
      const end = this.rowAt(phi, line);
      const row = end * Math.sqrt(random());
      const { p, q, n } = this.spot(phi, row);
      const above = q.y - line; // vzdálenost nad vlasovou linií
      const top = smoothstep(q.y, curve(TOP_LINE, az) - 0.04, curve(TOP_LINE, az) + 0.03);
      const h = tall * lerp(hair.sides, 1, top) * smoothstep(above, -0.002, 0.02) * (0.8 + 0.4 * random()) * (1 + hair.messy * (random() - 0.5));
      if (h < 0.002) continue;
      // Směr: od kůže, skloněný nahoru a od čela dozadu, s trochou neklidu.
      const dir = n.clone().multiplyScalar(1.2).addScaledVector(up, 0.45 + 0.3 * smoothstep(az, 0.3, 1.2)).addScaledVector(vec(0, 0, -1), 0.25 * smoothstep(q.z, 0, 0.08))
        .add(vec(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.3 + hair.messy)).normalize();
      const side = vec().crossVectors(dir, n).normalize();
      if (side.lengthSq() < 0.5) side.set(Math.cos(phi), 0, -Math.sin(phi));
      const width = (0.002 + random() * 0.0014) * s;
      const tone = 0.78 + 0.34 * random();
      const u = random();
      const root = p.clone().addScaledVector(n, -0.0008 * s);
      for (const across of [side, vec().crossVectors(dir, side).normalize()]) {
        const from = builder.count;
        for (let j = 0; j <= 2; j++) {
          const t = j / 2;
          // Chomáček se ke špičce zužuje a trochu ohýbá nahoru.
          const at = root.clone().addScaledVector(dir, h * t * s).addScaledVector(up, 0.15 * h * t * t * s);
          const w = width * (1 - 0.85 * t);
          for (const sign of [-1, 1]) {
            builder.vertex(at.clone().addScaledVector(across, w * sign), u + sign * 0.004, t * TIP,
              this.hairColor, tone * (0.8 + 0.3 * t), 0, 0, 0, 5, 0, sign, 1, across.clone().multiplyScalar(w * sign));
          }
        }
        builder.grid({ from, rows: 3, cols: 2, flip: true });
      }
    }
  }

  // Krátké jemné vlasy vyrůstají přímo z povrchu hlavy. Zrno se mezi pózami nemění.
  hairlineStrands(hair, part) {
    const random = randomizer(123);
    const scale = this.surface.scale;
    const builder = this.builder;
    const count = 195;
    for (let i = 0; i < count; i++) {
      const phi = ((i + random()) / count - 0.5) * 2.26;
      if (hair.fringe && Math.abs(phi) < 0.72) continue;
      const side = Math.sign(phi - (part ?? 0) * 12);
      const start = this.rowAt(phi, scalpLine(hair, phi) - random() ** 2 * 0.0045);
      const sweep = side * (0.015 + random() * 0.115);
      const fine = random() < 0.32;
      const depth = Math.min(start, fine ? 0.8 + random() * 1.8 : 2.8 + random() * 3.5); // nejdál k temeni, dál mapa hlavy nesahá
      const height = 0.001 + random() * (0.003 + hair.messy * 0.002);
      const width = (0.00034 + random() * 0.00035) * scale;
      const u = random();
      const tone = 0.65 + 0.6 * random();
      const from = builder.count;
      for (let j = 0; j <= 4; j++) {
        const t = j / 4;
        const a = phi + sweep * t * t * (fine ? 0.58 : 1);
        const { p, n } = this.spot(a, start - depth * t);
        p.addScaledVector(n, scale * (height * Math.sin(t * Math.PI * 0.8) - 0.0003 + 0.003 * t * t));
        const across = vec(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(width * (fine ? 0.55 - 0.48 * t : 0.4 + t));
        for (const sign of [-1, 1]) {
          builder.vertex(p.clone().addScaledVector(across, sign), u + sign * 0.0008, t * 0.3,
            this.hairColor, tone, 0, 0, 0, 4, 0, sign, 0.12 + 0.82 * t);
        }
      }
      builder.grid({ from, rows: 5, cols: 2, flip: true });
    }
  }

  // Volně visící část: padá od uší, klouže po krku a ramenou a dole se uzavře dovnitř.
  drape(column, { az }, { level, extra, body, hair, ridge, c }) {
    const { surface } = this;
    const s = surface.scale;
    const side = az < 1.8 && !(hair.behind > 0.2) ? 1 : -1; // přes hrudník, nebo na záda
    const first = column.at(-1);
    const top = (first.p.y - surface.eye.y) / s;
    const inward = tucked(hairLength(hair.length));
    const p = first.p.clone();
    const out = vec(p.x - surface.center.x, 0, p.z - surface.center.z).normalize();
    for (let i = 1; i <= extra; i++) {
      const k = i / extra;
      const u = lerp(top, Math.min(level, top - 0.01), k);
      const q = p.clone();
      q.y = surface.eye.y + u * s;
      // Pod ušima se plášť stáhne ke krku.
      q.x -= out.x * smoothstep(-u, 0.0, 0.14) * 0.016 * s;
      q.z -= out.z * smoothstep(-u, 0.0, 0.14) * 0.016 * s;
      const wave = Math.sin(u * lerp(60, 100, hair.curl) + c * 1.9) * hair.curl * 0.004 + ridge * 0.002 * k;
      q.addScaledVector(out, (wave - 0.08 * inward * k * k) * s);
      const deep = q.z;
      surface.collide(q, (body * lerp(0.7, 0.25, k) + 0.0025) * s, side);
      if (side > 0 && u > -0.17 && q.z > deep + 0.015 * s) q.z = deep; // za širokou čelistí zůstane schovaný, nepřeskočí před tvář
      column.push({ p: q, tone: (0.94 + 0.14 * ridge) * lerp(1, 1.08, k), v: lerp(0.4, TIP, k), sway: clamp((top - u) * 1.8, 0, 0.8) * k });
    }
    const end = column.at(-1);
    const tip = end.p.clone();
    tip.y -= (0.03 + 0.035 * hair.messy) * s;
    const deep = tip.z;
    surface.collide(tip, (body * 0.35 + 0.003) * s, side);
    if (side > 0 && level > -0.17 && tip.z > deep + 0.015 * s) tip.z = deep;
    const inner = end.p.clone().addScaledVector(out, -(0.008 + body * 0.5) * s);
    const root = first.p.clone().addScaledVector(out, -(body + 0.012) * s);
    // Vnitřní stěna se uzavírá ke krku. U konečků je průsvitná jako ony, jinak by pod nimi byl vidět tmavý lem.
    column.push({ p: tip, tone: end.tone, v: 1, sway: end.sway }, { p: inner, tone: 0.6, v: 0.93, sway: end.sway }, { p: root, tone: 0.4, v: 0.2 });
  }

  // Vodicí řetízek pro volně visící dredy.
  guide(path, gap) { return this.addChain(path, LOOSE, gap); }

  // Místa, kde jsou vlasy stažené.
  knots(tie) {
    const places = {
      ponytail: [[0, 0.35, -1]], low: [[0, -0.32, -1]], sidebraid: [[0.8, -0.6, -0.5]], viking: [[0, 0.3, -1]], half: [[0, 0.42, -1]], topknot: [[0, 1.05, -0.62]], crownbraid: [], bun: [[0, 0.62, -1]], braid: [[0, -0.22, -1]], twintails: [[1, 0.12, -0.45], [-1, 0.12, -0.45]], braids: [[0.85, -0.42, -0.55], [-0.85, -0.42, -0.55]],
    }[tie];
    const { surface } = this;
    return places.map((a) => {
      const d = vec(...a).normalize();
      const r = surface.sample(surface.radius, 1, d, [0])[0] + 0.004 * surface.scale;
      return { p: d.clone().multiplyScalar(r).add(surface.center), n: d };
    });
  }

  // Drdol, ohon nebo cop jako jeden oblý objem.
  tail(hair, { p, n }, length) {
    const { surface } = this;
    const s = surface.scale;
    const fat = lerp(0.8, 1.35, hair.volume);
    if (hair.tie === 'bun' || hair.tie === 'topknot') {
      this.coil(p, n, (hair.tie === 'bun' ? 0.036 : 0.033) * fat * s * lerp(0.85, 1.15, smoothstep(hair.length, 0.4, 0.9)), hair.messy);
      return;
    }
    const braid = ['braid', 'sidebraid', 'braids', 'viking'].includes(hair.tie);
    const front = ['braids', 'twintails', 'sidebraid'].includes(hair.tie);
    const reach = Math.max(0.07, length * (hair.tie === 'ponytail' ? 0.95 : 0.8)) * s;
    const thick = (braid ? 0.02 : 0.029) * fat * (front && !braid ? 0.8 : hair.tie === 'half' ? 0.7 : 1) * s;
    const path = this.fall(p, vec(n.x, braid ? -0.4 : 0.3, n.z), reach, thick, front ? 1 : -1);
    this.chain(path, () => {
      if (braid) this.braid(path, thick, this.hairColor);
      else {
        const points = resample(path, 8);
        this.tube(points, [0.35, 0.8, 1, 1, 0.96, 0.9, 0.8, 0.66, 0.4].map((k) => k * thick), 8, this.hairColor, { spine: () => 0, curl: hair.curl, fuzz: hair.curl > 0.6 ? 1 : 0, loose: true, cards: 2 });
      }
    }, thick);
  }

  // Drdol: silný pramen stočený do závitu, střed vyplní další závit.
  coil(p, n, radius, messy = 0) {
    const x = vec(1, 0, 0).addScaledVector(n, -n.x).normalize();
    const y = vec().crossVectors(n, x);
    const ring = (size, lift, from, turns, thick) => {
      const steps = 20;
      const points = Array.from({ length: steps + 1 }, (_, i) => {
        const a = from + (i / steps) * turns * Math.PI * 2;
        return p.clone().addScaledVector(x, Math.cos(a) * size * radius).addScaledVector(y, Math.sin(a) * size * radius).addScaledVector(n, (lift + 0.12 * (i / steps)) * radius);
      });
      this.tube(points, points.map((_, i) => thick * radius * (0.55 + 0.45 * Math.sin(Math.PI * clamp(i / steps * 1.1, 0, 1)) ** 0.4)), 8, this.hairColor, { spine: () => 0, twist: 0.3, cards: 2 });
    };
    ring(0.66, 0.42, 0.4, 1.15, 0.52);
    ring(0.24, 0.9, 2.6, 1.1, 0.46);
    // Rozcuchaný drdol: konce pramenů z něj trčí do stran.
    if (messy > 0.2) looseEnds(this, p.clone().addScaledVector(n, 0.5 * radius), n, radius, messy);
  }

  // Cop obtočený kolem hlavy.
  crownBraid(hair) {
    const s = this.surface.scale;
    const size = 0.0125 * lerp(0.85, 1.25, hair.volume) * s;
    const path = Array.from({ length: 49 }, (_, i) => {
      const phi = (i / 48) * Math.PI * 2 - Math.PI;
      const { p, n } = this.spot(phi, this.rowAt(phi, 0.0835 - 0.006 * (1 - Math.cos(phi))));
      return p.addScaledVector(n, size * 0.45);
    });
    this.braid(path, size, this.hairColor, { turns: 14, loose: false });
  }

  // Volně visící ohon nebo cop: co grow postaví, rozpohybuje řetízek podél dráhy path (viz moveChains).
  chain(path, grow, radius = 0.017 * this.surface.scale, kind = TAIL) {
    const from = this.builder.count;
    grow();
    // U dlouhých copů držet kontaktní body nejvýše 25 mm od sebe.
    let length = 0;
    for (let i = 1; i < path.length; i++) length += path[i].distanceTo(path[i - 1]);
    const links = Math.max(MIN_LINKS, Math.ceil(length / 0.025));
    const index = this.addChain(resample(path, links), kind, radius);
    this.bindings.push({ from, to: this.builder.count, chains: [index], moving: () => true });
  }

  // Vodicí řetízek: body v klidu, váha páteře v každém z nich a chování (viz TAIL a LOOSE).
  addChain(path, kind, radius) {
    const spine = kind.spine ? path.map(this.spineWeight()) : path.map(() => 0);
    // Průřez ohonu se směrem ke konečkům zužuje.
    const gaps = path.map((_, i) => radius * (kind.tail ? 1 - 0.6 * smoothstep(i / (path.length - 1), 0.6, 1) : 1));
    const lengths = path.map((p, i) => i ? p.distanceTo(path[i - 1]) : 0);
    this.chains.push({ path, spine, kind, gaps, lengths, side: Math.sign(path.at(-1).z - this.surface.center.z), contact: new Uint8Array(path.length) });
    return this.chains.length - 1;
  }

  // Dráha ohonu: vyjde daným směrem, spadne a opře se o záda nebo hrudník.
  fall(from, out, length, gap, side) {
    const p = from.clone();
    const d = out.clone().normalize();
    const path = [p.clone()];
    const steps = 18;
    for (let i = 0; i < steps; i++) {
      d.lerp(vec(0, -1, 0), clamp((length / steps / this.surface.scale) * 22, 0.1, 0.8)).normalize();
      p.addScaledVector(d, length / steps);
      if (i > 2) this.surface.collide(p, gap * 0.9, side);
      path.push(p.clone());
    }
    // Kde začíná trup, odsunula by kolize cop nebo ohon naráz až před hrudník a zlomil by se. Posun se rozloží už od uzlu.
    const jump = path.findIndex((q, i) => i > 1 && Math.abs(q.z - path[i - 1].z) > (length / steps) * 1.2);
    if (jump > 1) {
      const [a, b] = [path[0].z, path[jump].z];
      for (let i = 1; i < jump; i++) {
        path[i].z = lerp(a, b, smoothstep(i / jump, 0, 1));
        this.surface.collide(path[i], gap * 0.5, side);
      }
    }
    return path;
  }

  // Oblý objem kolem dráhy s daným poloměrem v každém bodě. loose: konec se rozpadá do špiček.
  tube(points, radii, sides, color, { spine, sway = 0, curl = 0, twist = 0, fuzz = 0, loose = false, tone = 1, cards = 0, plain = false }) {
    const n = points.length;
    const t = vec();
    const a = vec(1, 0, 0.2);
    const rings = points.map((p, i) => {
      t.subVectors(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
      a.addScaledVector(t, -a.dot(t)).normalize();
      const b = vec().crossVectors(a, t);
      const k = i / (n - 1);
      return Array.from({ length: sides + 1 }, (_, j) => {
        const angle = ((j % sides) / sides) * Math.PI * 2 + twist * i;
        const lump = 1 + (j % 2 ? -0.07 : 0.07) + curl * 0.25 * Math.sin(i * 2.1 + (j % sides) * 1.7);
        const point = p.clone().addScaledVector(a, Math.cos(angle) * radii[i] * lump).addScaledVector(b, Math.sin(angle) * radii[i] * lump);
        return { p: point, tone: tone * (j % 2 ? 0.92 : 1.04), v: loose ? (k < 0.85 ? (k / 0.85) * TIP : lerp(TIP, 1, (k - 0.85) / 0.15)) : k * TIP * 0.9, sway: sway * k * k };
      });
    });
    const columns = Array.from({ length: sides + 1 }, (_, j) => rings.map((ring) => ring[j]));
    if (plain) this.builder.layer(columns.map((column, j) => column.map((point) => ({ ...point, u: (j / sides) * 2 }))), color, spine, fuzz, 0);
    else this.builder.sheet(columns, color, spine, (j) => (j / sides) * 2, fuzz, cards);
  }

  // Cop: tři prameny, které se kolem sebe proplétají, dole volný konec.
  braid(path, size, color, { turns: most = 9, loose = true, plain = false } = {}) {
    const total = path.reduce((sum, p, i) => sum + (i ? p.distanceTo(path[i - 1]) : 0), 0);
    const turns = clamp(total / (size * 4.4), 1, most);
    const n = Math.round(turns * (plain ? 6 : 7)); // plain: tenký copánek bez zjemnění sítě
    const points = resample(path, n);
    const t = vec();
    const a = vec(1, 0, 0.2);
    const frame = points.map((p, i) => {
      t.subVectors(points[Math.min(n, i + 1)], points[Math.max(0, i - 1)]).normalize();
      a.addScaledVector(t, -a.dot(t)).normalize();
      return { p, x: a.clone(), z: vec().crossVectors(a, t) };
    });
    const taper = (i) => (1 - 0.35 * (i / n)) * Math.min(1, 0.6 + (i / n) * 4) * (i === n ? 0.5 : 1);
    const spine = () => 0; // cop drží hlava, zbytek dělá řetízek
    for (let strand = 0; strand < 3; strand++) {
      const line = frame.map(({ p, x, z }, i) => {
        const angle = (i / n) * turns * Math.PI * 2 + (strand * Math.PI * 2) / 3;
        const w = size * taper(i);
        return p.clone().addScaledVector(x, Math.sin(angle) * w * 0.62).addScaledVector(z, Math.sin(angle * 2) * w * 0.3);
      });
      this.tube(line, line.map((_, i) => size * 0.5 * taper(i)), plain ? 4 : 5, color, { spine, plain });
    }
    if (!loose) return;
    const end = points.at(-1);
    const down = end.clone().sub(points.at(-2)).normalize();
    const tail = [0, 0.7, 1.5, 2.6].map((k) => end.clone().addScaledVector(down, k * size));
    this.tube(tail, [0.3, 0.5, 0.55, 0.3].map((k) => k * size), 5, color, { spine, loose: true });
  }

  // --- vousy ---
  growBeard(beard) {
    const grown = { ...beard };
    for (const k of ['mustache', 'chin', 'jaw', 'burns', 'soul']) if (beard[k] <= 0.1) grown[k] = 0; // strniště je jen na kůži
    const areas = beardAreas(grown);
    growBeardStrands(this, grown);
    if (grown.mustache > (areas.includes('mustache') ? 0 : 0.1) && (areas.some((area) => ['mustache', 'full', 'circle'].includes(area)) || grown.tip !== 'none')) growMustache(this, grown);
    if (grown.braid && grown.chin) {
      const s = this.surface.scale;
      const chinLength = beardLength(Math.min(grown.chin, 0.5));
      const { p } = this.spot(0, this.rowAt(0, -0.114));
      p.y -= Math.max(0, chinLength - 0.035) * s;
      p.z += 0.004 * s;
      const path = this.fall(p, vec(0, -1, 0.15), beardLength(grown.chin) * 0.8 * s, 0.015 * s, 1);
      this.chain(path, () => this.braid(path, 0.017 * s, this.hairColor));
    }
  }

  // --- malování na kůži ---
  paintBrow({ brow, color }) {
    const key = JSON.stringify([brow, color]);
    if (key === this.browPainted) return;
    this.browPainted = key;
    this.browPaint.value.dispose();
    this.browPaint.value = drawBrow(brow, color, this.browLine.value);
  }

  drawPaint({ hair, beard, color }) {
    this.stubble.value = Math.max(...['mustache', 'chin', 'jaw', 'burns', 'soul'].map((k) => (beard[k] <= 0.1 ? beard[k] * 10 : 0)));
    const key = JSON.stringify([hair, beard, color, this.hairAge.value.x]);
    if (key === this.painted) return; // tvar postavy na malbě nic nemění
    this.painted = key;
    const { surface } = this;
    const W = 512;
    const H = 320;
    const empty = !hasHair(hair) && !hasBeard(beard);
    const data = new Uint8Array(empty ? 4 : W * H * 4);
    const length = hasHair(hair) ? hairLength(hair.length) : 0;
    const c = new THREE.Color(color).lerp(new THREE.Color('#cac6bf'), this.hairAge.value.x ** 1.6);
    const p = [0, 0, 0];
    const areas = beardAreas(beard);
    // Knír nad strništěm nesmí ztmavit celé tváře.
    const bushy = Math.max(beard.chin, beard.jaw, beard.burns, beard.soul) || beard.mustache;
    if (!empty) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      surface.sampleAt(surface.rest, 3, (x / W) * COLS, (y / (H - 1)) * (ROWS - 1), p);
      const grain = speckle(p);
      let alpha = 0;
      let light = 0.6 + 0.2 * grain;
      if (length && p[1] > -0.08) {
        // Na bocích a vzadu (a u svázaných vlasů všude) kryje kůži skoro celou až k vlasové linii a slabě i kousek pod ní,
        // jinak by kolem uší a na spáncích prosvítala jako vyholená. U čela zůstává okraj průsvitný.
        const cover = hair.tie !== 'none' ? 1 : smoothstep(azimuth(p[0], p[2]), 0.8, 1.2);
        alpha = scalpMask(hair, p[0], p[1] + 0.007 * cover, p[2]) * 0.95 * (1 - 0.7 * hair.thinning) * lerp(0.1 + 0.3 * grain, 1, fadeAt(hair, Math.atan2(p[0], p[2] - 0.045), p[1]) ** 0.8);
        const shaved = length < 0.02 || (hair.crown === 'mohawk' ? Math.abs(p[0]) > 0.02 : hair.sides <= 0.02 && p[1] < curve(TOP_LINE, azimuth(p[0], p[2])));
        // Pod vlasy je kůže pokrytá jako u vyholené hlavy: na kraji účesu prosvítá a vlasy z ní plynule vyrůstají.
        if (shaved) alpha *= (length > 0.02 ? 0.5 : lerp(0.45, 0.85, smoothstep(length, 0.002, 0.006))) * (0.7 + 0.5 * grain);
        else alpha *= lerp(0.6 * (0.7 + 0.5 * grain), 0.85 + 0.15 * grain, cover);
      }
      if (alpha < 0.05 && p[2] > 0.035 && p[1] < 0.02 && hasBeard(beard)) {
        const d = beardDistance(beard, areas, ...p);
        alpha = smoothstep(d, -0.005, 0.004) * clamp(0.3 + bushy * 2.2, 0, 0.92) * (0.5 + 0.7 * grain) * lerp(0.6, 1.08, beard.density);
        light = 0.75 + 0.3 * grain;
      }
      if (!alpha) continue;
      const o = (y * W + x) * 4;
      data[o] = toByte(c.r * light);
      data[o + 1] = toByte(c.g * light);
      data[o + 2] = toByte(c.b * light);
      data[o + 3] = clamp(alpha, 0, 1) * 255;
    }
    const map = new THREE.DataTexture(data, empty ? 1 : W, empty ? 1 : H);
    Object.assign(map, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
    map.needsUpdate = true;
    this.paint.value.dispose();
    this.paint.value = map;
  }

  // Setrvačnost dlouhých vlasů: zpožďují se za pohybem hlavy. chains = false: řetízky spočítá loose, až na ně přijde řada.
  update(dt, chains = true) {
    if (!this.mesh) return;
    this.sway(dt);
    if (chains) this.moveChains(dt);
  }

  sway(dt) {
    const bone = this.skin.skeleton.bones[this.headBone];
    const now = vec().setFromMatrixPosition(bone.matrixWorld);
    const { spring } = this;
    dt = clamp(dt, 0.001, 0.05);
    if (!spring.last || now.distanceTo(spring.last) > 0.5) {
      spring.last = now;
      for (const v of [spring.lastVel, spring.pos, spring.vel]) v.set(0, 0, 0);
      this.swayUniform.value.set(0, 0, 0);
      return;
    }
    const velocity = now.clone().sub(spring.last).divideScalar(dt);
    const push = velocity.clone().sub(spring.lastVel).divideScalar(dt).clampLength(0, 14);
    spring.last = now;
    spring.lastVel.copy(velocity);
    spring.vel.addScaledVector(push, -dt * 0.55).addScaledVector(spring.pos, -95 * dt).multiplyScalar(Math.exp(-7 * dt));
    spring.pos.addScaledVector(spring.vel, dt).clampLength(0, 0.07);
    // Do souřadnic postavy: model se otáčí kolem svislé osy.
    const turn = new THREE.Quaternion().setFromRotationMatrix(this.skin.matrixWorld).invert();
    this.swayUniform.value.copy(spring.pos).applyQuaternion(turn);
  }

  // Volné vlasy jako řetízky. Začátek nese hlava (a u dlouhých vlasů páteř), zbytek se pohybuje setrvačností,
  // silně ho brzdí vzduch a jen slabě ho táhne cíl: tvar nesený tělem smíchaný s tvarem, jaký mají vlasy ve
  // vzpřímeném postoji. Vlasy tak hlavně visí, při pohybu se jen líně zhoupnou a tělem neprojdou.
  moveChains(time) {
    if (!this.chains?.length || !this.bound) return;
    const dt = clamp(time, 0.001, 0.05);
    const { mesh } = this;
    const { skeleton } = this.skin;
    mesh.updateMatrixWorld();
    const carry = (index) => {
      const bone = skeleton.bones[index];
      bone.updateWorldMatrix(true, false);
      return new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse)
        .multiply(bone.matrixWorld).multiply(skeleton.boneInverses[index]).multiply(mesh.bindMatrix);
    };
    const head = carry(this.headBone);
    const spine = carry(this.spineBone);
    const back = head.clone().invert();
    const turnOf = (m) => { const q = new THREE.Quaternion(); m.decompose(vec(), q, vec()); return q; };
    const turns = [turnOf(head), turnOf(spine)];
    const forward = vec(0, 0, 1).applyQuaternion(turns[1]);
    const unturn = turns[0].clone().invert();
    const upright = new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld); // klidová síť ve scéně, bez ohnutí kostí
    this.field.pose(mesh);
    // Kroky vyplní celý snímek. Pevný krok by se se snímky míjel a vlasy by při každém jiném počtu kroků cukly.
    const steps = Math.ceil(dt / CHAIN_STEP - 0.01);
    const h = dt / steps;
    const a = vec();
    const b = vec();
    const wind = vec();
    const middle = vec();
    for (const chain of this.chains) {
      const { path, kind } = chain;
      const n = path.length;
      const carried = path.map((p, i) => a.copy(p).applyMatrix4(head).lerp(b.copy(p).applyMatrix4(spine), chain.spine[i]).clone());
      const goal = carried.map((p, i) => {
        const hang = path[i].clone().sub(path[0]).applyMatrix3(upright).add(carried[0]);
        // Při předklonu svislá dráha ze zátylku míří skrz záda.
        // Omezíme ji podle posunu do těla v souřadnicích hrudníku.
        const weight = smoothstep(i / (n - 1), 0.05, 0.7) * kind.hang;
        if (!kind.spine) return p.clone().lerp(hang, weight);
        const inward = a.subVectors(hang, p).dot(forward) * chain.side;
        return p.clone().lerp(hang, inward < -0.015 ? Math.min(weight, 0.015 / -inward) : weight);
      });
      if (!chain.pos || chain.pos[0].distanceTo(goal[0]) > Math.max(0.3, 6 * time)) {
        const start = kind.spine ? carried : goal;
        chain.pos = start.map((p) => p.clone());
        chain.prev = start.map((p) => p.clone());
        chain.goal = goal;
        chain.h = h;
        chain.wind = vec();
      }
      const { pos, prev } = chain;
      const pins = kind.pins;
      const from = chain.goal;
      chain.goal = goal;
      // Po delší pauze se počítá jen její konec, předtím se vlasy vezly s postavou.
      if (time > dt) {
        a.subVectors(goal[0], from[0]).multiplyScalar(1 - dt / time);
        for (const list of [pos, prev, from]) for (const p of list) p.add(a);
      }
      // Vzduch se nese s postavou: vyhlazená vodorovná rychlost kořene.
      wind.subVectors(goal[0], from[0]).divideScalar(dt).setY(0);
      chain.wind.lerp(wind, 1 - Math.exp(-4 * dt));
      wind.copy(chain.wind).multiplyScalar(WAKE * h);
      const keep = Math.exp(-kind.drag * h);
      for (let i = pins; i < n; i++) prev[i].lerpVectors(pos[i], prev[i], h / chain.h); // rychlost je posun za krok
      chain.h = h;
      for (let step = 0; step < steps; step++) {
        const t = (step + 1) / steps;
        for (let i = 0; i < pins; i++) pos[i].lerpVectors(from[i], goal[i], t);
        for (let i = pins; i < n; i++) {
          const k = (i - pins) / Math.max(1, n - 1 - pins);
          const velocity = a.subVectors(pos[i], prev[i]).sub(wind).multiplyScalar(keep).add(wind);
          prev[i].copy(pos[i]);
          pos[i].add(velocity).y -= GRAVITY * kind.gravity * h * h;
          const pull = lerp(kind.stiff[0], kind.stiff[1], k) * h * h;
          pos[i].lerp(b.lerpVectors(from[i], goal[i], t), pull / (1 + pull));
        }
        if (kind.tail) settleTail(pos, chain.lengths, pins);
        for (let i = pins; i < n; i++) {
          const length = chain.lengths[i];
          const d = a.subVectors(pos[i], pos[i - 1]);
          b.copy(pos[i]);
          pos[i].copy(pos[i - 1]).addScaledVector(d, length / (d.length() || 1));
          // Článek táhne za předchozí stejnou silou, jakou předchozí za něj. Bez toho by délka dodávala energii a konec by kmital.
          if (i > pins) prev[i - 1].addScaledVector(b.sub(pos[i]), -RECOIL);
        }
      }
      // Po omezení délky znovu ověř kontakt. Poslední slovo má povrch kůže.
      for (let i = pins; i < n; i++) {
        const length = chain.lengths[i];
        b.copy(pos[i]);
        const extra = (this.rig?.outerPadding ?? 0) * smoothstep(this.surface.center.y - chain.path[i].y,0.12,0.25);
        for (let pass = 0; pass < 3; pass++) {
          const d = a.subVectors(pos[i], pos[i - 1]);
          if (d.length() > length * 1.02) pos[i].copy(pos[i - 1]).addScaledVector(d, length / d.length());
          const contact = pass === 0 && length > 0.018 && i > pins &&
            this.field.pushSegment(pos[i-1], pos[i], (chain.gaps[i-1] + chain.gaps[i]) * 0.5 + extra, middle);
          if (!this.field.pushOut(pos[i], chain.gaps[i]+extra) && !contact) break;
        }
        // Korekce nesmí přidat rychlost a po dotyku zmizí i ta, která míří do těla. Jinak by vlasy o záda drncaly.
        prev[i].add(b.subVectors(pos[i], b));
        if (b.lengthSq() > 1e-12) {
          b.normalize();
          const into = a.subVectors(pos[i], prev[i]).dot(b);
          if (into < 0) prev[i].addScaledVector(b, into);
        }
      }
      chain.carried = carried;
    }
    const strands = this.chains.filter((c) => c.kind.apart);
    if (strands.length > 1) separate(strands, this.field);
    for (const chain of this.chains) {
      const { carried, pos } = chain;
      const n = pos.length;
      // Natočení v každém článku: nejdřív jak ho nese tělo, pak jak se řetízek proti tomu ohnul.
      const tangent = (list, i) => list[Math.min(n - 1, i + 1)].clone().sub(list[Math.max(0, i - 1)]).normalize();
      chain.turn = carried.map((_, i) => new THREE.Quaternion().setFromUnitVectors(tangent(carried, i), tangent(pos, i))
        .multiply(turns[0].clone().slerp(turns[1], chain.spine[i])));
    }
    const { position, normal: normals } = mesh.geometry.attributes;
    const { n, ints, floats } = this.bound;
    // Vrcholů jsou desetitisíce, proto má každý článek předem hotovou matici do souřadnic hlavy (12 čísel po sloupcích)
    // a vrcholy mezi články je jen prolnou.
    const first = [];
    let nodes = 0;
    for (const { pos } of this.chains) { first.push(nodes); nodes += pos.length; }
    const frames = new Float32Array(nodes * 12);
    const spins = new Float32Array(nodes * 9);
    const m = new THREE.Matrix4();
    const spin = new THREE.Quaternion();
    const one = vec(1, 1, 1);
    this.chains.forEach(({ pos, turn }, c) => pos.forEach((point, i) => {
      const f = (first[c] + i) * 12;
      const e = m.compose(point, turn[i], one).premultiply(back).elements;
      for (let k = 0; k < 4; k++) for (let r = 0; r < 3; r++) frames[f + k * 3 + r] = e[k * 4 + r];
      const g = m.makeRotationFromQuaternion(spin.copy(unturn).multiply(turn[i])).elements;
      for (let k = 0; k < 3; k++) for (let r = 0; r < 3; r++) spins[(first[c] + i) * 9 + k * 3 + r] = g[k * 4 + r];
    }));
    const at = position.array;
    const out = normals.array;
    for (let i = 0; i < n; i++) {
      const g = i * 5;
      const f = i * 12;
      const v = ints[g] * 3;
      const ta = floats[f];
      const tb = floats[f + 4];
      const w = floats[f + 8];
      const A = (first[ints[g + 1]] + ints[g + 2]) * 12;
      const B = (first[ints[g + 3]] + ints[g + 4]) * 12;
      const N = (A / 12) * 9;
      for (let r = 0; r < 3; r++) {
        const mix = (k) => frames[A + k + r] * (1 - ta) + frames[A + 12 + k + r] * ta;
        let sum = mix(0) * floats[f + 1] + mix(3) * floats[f + 2] + mix(6) * floats[f + 3] + mix(9);
        if (w < 0.999) {
          const other = (k) => frames[B + k + r] * (1 - tb) + frames[B + 12 + k + r] * tb;
          sum = sum * w + (1 - w) * (other(0) * floats[f + 5] + other(3) * floats[f + 6] + other(6) * floats[f + 7] + other(9));
        }
        at[v + r] = sum;
        const lean = (k) => spins[N + k + r] * (1 - ta) + spins[N + 9 + k + r] * ta;
        out[v + r] = lean(0) * floats[f + 9] + lean(3) * floats[f + 10] + lean(6) * floats[f + 11];
      }
      if (this.hat) {
        this.hat(a.fromArray(at, v));
        a.toArray(at, v);
      }
    }
    position.needsUpdate = true;
    normals.needsUpdate = true;
  }

}

// Délka a ohyb culíku nebo copu. Každá oprava působí na všechny své články souměrně, takže nepřidává hybnost a cop nekmitá.
const link = new THREE.Vector3();
function settleTail(pos, lengths, pins) {
  for (let pass = 0; pass < 8; pass++) for (let i = pins; i < pos.length; i++) {
    const [a, b, c] = [pos[i - 2], pos[i - 1], pos[i]];
    const [wa, wb] = [i - 2 < pins ? 0 : 1, i - 1 < pins ? 0 : 1];
    if (a) {
      link.addVectors(a, c).multiplyScalar(0.5).sub(b); // o kolik prostřední článek vybočuje ze spojnice sousedů
      const k = lerp(...BEND, smoothstep(link.length() / lengths[i], 0.08, 0.25)) / (wa / 4 + wb + 0.25);
      b.addScaledVector(link, wb * k);
      a.addScaledVector(link, -wa * k / 2);
      c.addScaledVector(link, -k / 2);
    }
    link.subVectors(c, b);
    const size = link.length() || 1;
    link.multiplyScalar((size - lengths[i]) / size / (wb + 1));
    b.addScaledVector(link, wb);
    c.sub(link);
  }
}

// Rozdělí dráhu na daný počet stejně dlouhých úseků.
function resample(path, segments) {
  const at = [0];
  for (let i = 1; i < path.length; i++) at.push(at[i - 1] + path[i].distanceTo(path[i - 1]));
  let i = 1;
  return Array.from({ length: segments + 1 }, (_, s) => {
    const d = (at.at(-1) * s) / segments;
    while (i < path.length - 1 && at[i] < d) i++;
    return path[i - 1].clone().lerp(path[i], clamp((d - at[i - 1]) / (at[i] - at[i - 1] || 1), 0, 1));
  });
}

// Náhodné zrno vázané na místo na kůži, aby se u temene neroztáhlo do šmouh.
function speckle(p) {
  const [a, b, c] = p.map((v) => Math.floor(v * 700));
  const h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177);
  return (Math.imul(h ^ (h >>> 13), 1103515245) >>> 8 & 1023) / 1023;
}
const toByte = (v) => clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1) * 255;
