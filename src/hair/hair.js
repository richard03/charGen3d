import * as THREE from 'three';
import { HeadSurface, curve } from './surface.js';
import { beardLength, hairLength, hasBeard, hasHair } from './styles.js';
import { BROW_AREA, TIP, drawBrow, hairTextures, randomizer } from './textures.js';

// Vlasy a vousy jako neprůhledný objem z několika stovek trojúhelníků. Jednotlivé prameny a roztřepené konce
// dodá textura: u jde dokola hlavy, v od kořínků ke konečkům (od TIP se prameny rozpadají).

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const { COLS, ROWS, THETA } = HeadSurface;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const bump = (x, width) => Math.exp(-((x / width) ** 2));

// --- kde rostou vlasy a vousy ---
// Souřadnice jsou vztažené k očím: x do strany, u nad očima, z dopředu. Azimut 0 = obličej, π = týl.
const azimuth = (x, z) => Math.atan2(Math.abs(x), z - 0.045);
const HAIRLINE = [[0, 0.073], [0.45, 0.074], [0.78, 0.06], [1.0, 0.036], [1.12, 0.0], [1.3, -0.006], [1.44, 0.014], [1.85, 0.016], [2.05, -0.02], [2.35, -0.055], [Math.PI, -0.07]];
const RECEDING = [[0, 0.086], [0.25, 0.09], [0.55, 0.102], [0.85, 0.085], [1.02, 0.04], [1.12, 0.0], [1.3, -0.006], [1.44, 0.014], [1.85, 0.016], [2.05, -0.02], [2.35, -0.055], [Math.PI, -0.07]];
const BALD_EDGE = [[0, -0.02], [0.95, 0.0], [1.3, 0.05], [2, 0.062], [Math.PI, 0.05]]; // horní okraj věnce vlasů
const TOP_LINE = [[0, 0.06], [0.8, 0.056], [1.5, 0.055], [2.2, 0.05], [Math.PI, 0.035]]; // hranice vršku a stran
const TONSURE = 0.094;
const CHEEK = [[0.25, -0.062], [0.5, -0.055], [0.8, -0.043], [1.05, -0.026], [1.2, -0.004], [1.4, 0.002]];
// Horní okraj plnovousu: od kníru pod nosem přes tváře ke spánku.
const FULL_LINE = [[0, -0.0475], [0.24, -0.049], [0.36, -0.054], [0.55, -0.053], [0.8, -0.043], [1.05, -0.026], [1.2, -0.004], [1.4, 0.004]];
const JAWLINE = [[0, -0.126], [0.8, -0.114], [1.15, -0.09], [1.42, -0.062]];
const PART = { left: 0.032, right: -0.032, center: 0 }; // kde se vlasy dělí
const TILE = 1.3; // opakování textury na radián kolem hlavy
const TILE_AROUND = 8 / (Math.PI * 2); // celý počet opakování, aby textura v týlu navázala
const FACE = 0.97; // azimut, od kterého dlouhé vlasy padají dolů; vpředu zůstává volný obličej
const edge = (v, soft = 0.006) => smoothstep(v, -soft, soft);
const hairlineOf = (hair) => (hair.crown === 'receding' ? RECEDING : HAIRLINE);

function scalpMask(hair, x, u, z) {
  const az = azimuth(x, z);
  let m = edge(u - curve(hairlineOf(hair), az));
  if (hair.crown === 'tonsure') m *= edge(TONSURE - u);
  if (hair.crown === 'balding') m *= edge(curve(BALD_EDGE, az) - u, 0.012);
  return m;
}

// Tvar vousů jako vzdálenost od okraje v metrech: kladná uvnitř, záporná na holé kůži. Podle jednoho popisu se
// maluje kůže i staví objem, takže vousy tvoří jediný souvislý kus.
const mouthGap = (ax, u) => (Math.hypot(ax / 0.034, (u + 0.0765) / 0.0135) - 1) * 0.0135;
const oval = (ax, u, center, width, height) => (1 - Math.hypot(ax / width, (u - center) / height)) * height;
const jawArea = (line, ax, u, az) => Math.min(curve(line, az) - u, u - curve(JAWLINE, az) + 0.006, (1.44 - az) * 0.08);
const soulPatch = (ax, u) => Math.min(0.009 - ax, -0.0855 - u, u + 0.105);
const BEARD_AREAS = {
  full: (b, ax, u, az) => Math.min(jawArea(b.mustache ? FULL_LINE : CHEEK, ax, u, az), mouthGap(ax, u), b.mustache ? 1 : Math.max(ax - 0.038, -0.088 - u)),
  circle: (b, ax, u) => Math.min(oval(ax, u, -0.0875, 0.043, 0.0405), -0.0475 - u, mouthGap(ax, u)),
  goatee: (b, ax, u) => Math.max(Math.min(oval(ax, u, -0.113, 0.034, 0.027), -0.089 - u), b.soul ? soulPatch(ax, u) : -1),
  chops: (b, ax, u, az) => Math.min(jawArea(CHEEK, ax, u, az), ax - 0.034),
  burns: (b, ax, u, az) => Math.min((az - 1) * 0.08, (1.44 - az) * 0.08, u + 0.046, 0.008 - u),
  soul: (b, ax, u) => soulPatch(ax, u),
  mustache: (b, ax, u) => Math.min(0.031 - ax, -0.049 - ax * 0.12 - u, u + 0.07 + ax * 0.15),
};
// Které části vousů tvoří společný kus.
function beardAreas(b) {
  const areas = [];
  if (b.jaw && b.chin) areas.push('full');
  else if (b.join && b.mustache && b.chin) areas.push('circle');
  else {
    if (b.chin) areas.push('goatee');
    if (b.jaw) areas.push('chops');
    if (b.burns && !b.jaw) areas.push('burns');
    if (b.soul && !b.chin) areas.push('soul');
  }
  if (b.mustache && !areas.includes('full') && !areas.includes('circle')) areas.push('mustache');
  return areas;
}
function beardDistance(b, areas, x, u, z) {
  if (z < 0.035 || u > 0.02) return -1;
  const az = azimuth(x, z);
  return Math.max(...areas.map((a) => BEARD_AREAS[a](b, Math.abs(x), u, az)));
}

// --- skládání sítě ---
class Builder {
  constructor() {
    Object.assign(this, { position: [], uv: [], color: [], spine: [], sway: [], fuzz: [], index: [] });
  }

  get count() { return this.position.length / 3; }

  vertex(p, u, v, color, tone, spine, sway, fuzz) {
    this.position.push(p.x, p.y, p.z);
    this.uv.push(u, v);
    this.color.push(color.r * tone, color.g * tone, color.b * tone);
    this.spine.push(spine);
    this.sway.push(sway);
    this.fuzz.push(fuzz);
  }

  // Plát ze sloupců se stejným počtem bodů { p, tone, v, sway, hide }. Chybějící sloupec (null) nechá mezeru.
  // uOf: vodorovná souřadnice textury sloupce. fuzz: 0 = prameny, 1 a víc = kudrlinky v dané vrstvě nad povrchem.
  sheet(columns, color, spineOf, uOf = (c) => c / (columns.length - 1), fuzz = 0) {
    const starts = columns.map((column, c) => {
      const start = this.count;
      column?.forEach(({ p, tone = 1, v = 0, sway = 0 }) => this.vertex(p, uOf(c), v, color, tone, spineOf(p), sway, fuzz));
      return start;
    });
    for (let c = 0; c + 1 < columns.length; c++) {
      const [left, right] = [columns[c], columns[c + 1]];
      if (!left || !right) continue;
      for (let r = 0; r + 1 < left.length; r++) {
        if (left[r].hide && left[r + 1].hide && right[r].hide && right[r + 1].hide) continue; // celé pod kůží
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
    return new Float32Array(keys.flatMap((k) => sums.get(k).toArray()));
  }
}

// Vlasy a vousy jedné postavy. Síť drží kostra: vršek hlava, dlouhé konce leží na ramenou.
// Rty v klidovém tvaru: výška linky mezi rty vůči očím, polovina šířky, výška horního a dolního rtu.
const LIPS = { male: [-0.0712, 0.029, 0.0077, 0.0095], female: [-0.0673, 0.0265, 0.0093, 0.0098] };

// Síla malovaných řas.
const LASHES = { male: 0.5, female: 1.15 };

export class Hair {
  constructor(body, skinMaterial) {
    this.skin = body.skins[0];
    this.surface = new HeadSurface(body.shape, this.skin);
    const { bones } = this.skin.skeleton;
    this.headBone = bones.findIndex((b) => b.name === 'head');
    this.spineBone = bones.findIndex((b) => b.name === 'spine_03');
    this.mesh = null;
    this.triangles = 0;
    this.swayUniform = { value: vec() };
    const { strands, curls } = hairTextures();
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, map: strands, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.sway = this.swayUniform;
      shader.uniforms.curls = { value: curls };
      const shared = 'varying vec3 vRest;\nvarying vec3 vSide;\nvarying float vFuzz;\n';
      shader.vertexShader = `attribute float swayWeight;\nattribute float fuzz;\nuniform vec3 sway;\n${shared}${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\nvSide = normal;\nvFuzz = fuzz;\ntransformed += sway * swayWeight;');
      shader.fragmentShader = `uniform sampler2D curls;\n${shared}${shader.fragmentShader}`
        .replace('#include <map_fragment>', `
        vec4 strand = texture2D(map, vMapUv);
        if (vFuzz > 0.5) {
          // Kudrlinky nemají směr, promítají se ze tří stran podle natočení povrchu.
          vec3 w = pow(abs(normalize(vSide)), vec3(4.0));
          vec3 q = vRest * 11.0;
          float curl = (texture2D(curls, q.zy).r * w.x + texture2D(curls, q.xz).r * w.y + texture2D(curls, q.xy).r * w.z) / (w.x + w.y + w.z);
          // Vnější vrstvy tvoří jen nejvyšší kudrlinky, obrys je proto načechraný.
          strand = vec4(vec3(0.16 + curl * 0.85), vFuzz < 1.5 ? 1.0 : smoothstep(0.0, 0.16, curl - 0.2 - 0.11 * (vFuzz - 1.0)));
        }
        diffuseColor.rgb *= strand.r * 2.0 * (gl_FrontFacing ? 1.0 : 0.5);
        diffuseColor.a *= strand.a;`);
    };
    this.browLine = { value: new Float32Array(17).fill(20) };
    this.eyeShadow = { value: new THREE.Vector4(0, 0, 0, 0) };
    this.lashes = LASHES[body.sex];
    this.lips = { color: { value: new THREE.Color() }, shape: { value: new THREE.Vector4(...LIPS[body.sex]) } };
    this.paintSkin(skinMaterial, body.sex);
    this.spring = { pos: vec(), vel: vec(), last: null, lastVel: vec() };
  }

  // Strniště a pokožka pod vlasy se malují přímo do povrchu hlavy, nestojí žádné trojúhelníky.
  paintSkin(base, sex) {
    const { data, center0 } = this.surface;
    data.mesh.geometry.setAttribute('restPosition', new THREE.BufferAttribute(data.position0, 3));
    this.paint = { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) };
    this.paint.value.needsUpdate = true;
    this.browPaint = { value: drawBrow({ thick: 0 }) };
    this.skinMaterial = base.clone();
    this.skinMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.hairPaint = this.paint;
      shader.uniforms.browPaint = this.browPaint;
      const eye = this.surface.eye0.clone().sub(center0);
      shader.uniforms.browLine = this.browLine;
      shader.uniforms.eyeShadow = this.eyeShadow;
      shader.uniforms.eyeAt = { value: new THREE.Vector4(eye.x, eye.y, eye.z, this.lashes) };
      shader.uniforms.femaleFace = { value: sex === 'female' };
      shader.uniforms.lipColor = this.lips.color;
      shader.uniforms.lipShape = this.lips.shape;
      shader.uniforms.headCenter = { value: center0 };
      shader.vertexShader = `attribute vec3 restPosition;\nuniform vec3 headCenter;\nvarying vec3 vHead;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHead = restPosition - headCenter;');
      shader.fragmentShader = `uniform sampler2D hairPaint;\nuniform sampler2D browPaint;\nuniform bool femaleFace;\nuniform vec3 lipColor;\nuniform vec4 lipShape;\nuniform vec4 eyeAt;\nuniform vec4 eyeShadow;\nuniform float browLine[17];\nvarying vec3 vHead;\n${shader.fragmentShader}`
        .replace('#include <color_fragment>', `#include <color_fragment>
        // Řasy a stín kolem oka. Víčko leží na kouli, stačí tedy vzdálenost od jejího středu (v mm).
        vec3 eye = (vec3(abs(vHead.x), vHead.yz) - eyeAt.xyz) * 1000.0;
        float lid = length(eye);
        // Líčení v klidových souřadnicích sleduje víčka i při změně sklonu a velikosti očí.
        if (eyeShadow.a > 0.0 && lid < 42.0) {
          float x = eye.x / 15.0;
          float y = eye.y - 1.8 * x;
          float outerLid = smoothstep(-1.0, 0.8, x);
          float arch = 5.2 * max(0.0, 1.0 - x * x);
          // Stín slábne od záhybu víčka až k obočí. Výšku čteme ze stejné křivky jako chloupky.
          float sampleX = clamp(abs(vHead.x) * (16.0 / ${BROW_AREA.width}), 0.0, 16.0);
          int i = min(int(sampleX), 15);
          float browY = mix(browLine[i], browLine[i + 1], sampleX - float(i));
          float rise = smoothstep(arch, browY + 2.0, eye.y);
          float browFade = 1.0 - smoothstep(browY - 11.0, browY + 3.0, eye.y);
          // Za koutkem se stín lehce zvedá ke spánku a rozplývá se i podél spodního okraje.
          float wing = smoothstep(0.55, 1.9, x);
          float upperLid = smoothstep(-4.5, 2.5 + 6.0 * wing, y)
                         * (1.0 - 0.62 * rise) * browFade;
          float lowerLid = 0.28 * (1.0 - smoothstep(0.0, 7.0, abs(y + 0.8 * arch)));
          float edge = smoothstep(-1.5, -0.5, x) * (1.0 - smoothstep(0.65, 2.1, x));
          float mask = mix(lowerLid, 1.0, upperLid) * edge * smoothstep(-15.0, 5.0, eye.z);
          float alpha = eyeShadow.a * mask * mix(0.5, 1.0, outerLid);
          vec3 pigment = sqrt(eyeShadow.rgb) * mix(1.0, 0.72, outerLid);
          vec3 tinted = mix(sqrt(diffuseColor.rgb), pigment, alpha);
          diffuseColor.rgb = tinted * tinted;
        }
        if (eye.z > 0.0 && lid < 22.0) {
          float upper = smoothstep(-2.5, 2.0, eye.y);
          float outer = smoothstep(-9.0, 9.0, eye.x);
          diffuseColor.rgb *= 1.0 - vec3(0.30, 0.38, 0.40) * exp(-pow((lid - 13.5) / 2.6, 2.0)) * mix(0.55, 1.0, upper);
          float width = mix(0.35, mix(0.5, 1.4, outer), upper) * (0.4 + 0.6 * eyeAt.w);
          float line = 1.0 - smoothstep(width * 0.5, width * 1.5, lid - 12.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.008, 0.007), min(0.95, line * mix(0.35, 0.95, upper) * (0.45 + 0.55 * eyeAt.w)));
        }
        // Vnitřek nosních dírek ženského sculptu v klidových souřadnicích (mm).
        // Okolní světlo by jinak osvětlovalo i dutinu stejně jako tvář.
        if (femaleFace && vHead.z > 0.09) {
          vec3 cavity = (vec3(abs(vHead.x), vHead.yz) * 1000.0 - vec3(9.5, -69.0, 105.5)) / vec3(5.8, 4.5, 7.5);
          diffuseColor.rgb *= mix(0.2, 1.0, smoothstep(0.45, 1.2, length(cavity)));
        }
        // Rty: obrys se srdíčkem nahoře a obloukem dole, koutky klesají.
        float lipMask = 0.0;
        if (vHead.z > 0.0) {
          float across = min(abs(vHead.x) / lipShape.y, 1.0);
          float curve = 1.0 - across * across;
          float v = vHead.y + ${(center0.y - this.surface.eyeY).toFixed(5)} - lipShape.x + 0.002 * across * across;
          float bow = 1.0 - 0.12 * exp(-pow(vHead.x / 0.0035, 2.0));
          float inside = v > 0.0 ? lipShape.z * pow(curve, 0.8) * bow - v : lipShape.w * pow(curve, 0.7) + v;
          lipMask = smoothstep(-0.0006, 0.0008, inside) * smoothstep(0.0, 0.06, curve);
          // Barva je poloprůhledná, kůže pod ní prosvítá. Míchá se v odmocnině, tedy zhruba tak, jak světlost vnímá oko.
          vec3 tint = mix(sqrt(diffuseColor.rgb), sqrt(lipColor), 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, tint * tint * (1.0 - 0.35 * smoothstep(0.0012, 0.0, abs(v))), lipMask);
        }
        if (vHead.y > -0.165) {
          float row = acos(vHead.y / length(vHead)) / ${THETA.toFixed(5)};
          if (row < 1.0) {
            vec4 paint = texture2D(hairPaint, vec2(atan(vHead.x, vHead.z) / 6.2831853, row));
            diffuseColor.rgb = mix(diffuseColor.rgb, paint.rgb, paint.a);
          }
          // Obočí se promítá zepředu, na obě strany stejně.
          vec2 browUv = vec2(abs(vHead.x) / ${BROW_AREA.width}, (vHead.y + ${(center0.y - this.surface.eyeY - BROW_AREA.low).toFixed(5)}) / ${(BROW_AREA.high - BROW_AREA.low).toFixed(5)});
          vec4 brow = texture2D(browPaint, browUv); // mimo podmínku, jinak na hraně výřezu vzniká linka
          if (vHead.z > 0.0 && browUv.x < 1.0 && browUv.y > 0.0 && browUv.y < 1.0) {
            diffuseColor.rgb = mix(diffuseColor.rgb, brow.rgb, brow.a);
          }
        }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.48, lipMask);');
    };
  }

  // Postaví účes a vousy znovu podle parametrů a současného tvaru postavy.
  build(groom) {
    if (this.mesh) {
      this.mesh.removeFromParent();
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    this.triangles = 0;
    this.drawPaint(groom);
    this.paintBrow(groom);
    const { hair, beard } = groom;
    if (!hasHair(hair) && !hasBeard(beard)) return;
    this.surface.update();
    this.builder = new Builder();
    this.hairColor = new THREE.Color(groom.color);
    if (hairLength(hair.length) > 0.006) this.growHair(hair);
    if (hasBeard(beard)) this.growBeard(beard);
    if (this.builder.index.length) {
      const geo = this.builder.geometry(this.headBone, this.spineBone);
      this.mesh = new THREE.SkinnedMesh(geo, this.material);
      this.mesh.bind(this.skin.skeleton, this.skin.bindMatrix);
      this.mesh.frustumCulled = false;
      this.mesh.castShadow = this.mesh.receiveShadow = true;
      this.skin.add(this.mesh);
      this.triangles = geo.index.count / 3;
    }
    this.builder = null;
  }

  // Barva kůže a rtů; vlasy a obočí mají barvu v popisu účesu.
  setColors(skin, lips, { shadow, shadowStrength }) {
    const tint = new THREE.Color(shadow ?? 0);
    this.eyeShadow.value.set(tint.r, tint.g, tint.b, shadow ? shadowStrength / 100 : 0);
    this.skinMaterial.color.set(skin);
    this.lips.color.value.set(lips);
  }

  // Náhradní materiál pro zobrazení normál, null = skutečné vlasy.
  show(material) {
    if (this.mesh) this.mesh.material = material ?? this.material;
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
    if (hair.crown === 'mohawk') { this.growMohawk(hair); return; }
    if (hair.comb === 'up' && hair.curl > 0.5 && hair.tie === 'none') { this.growAfro(hair); return; }
    const { surface } = this;
    const s = surface.scale;
    const random = randomizer(11);
    const length = hairLength(hair.length);
    const tied = hair.tie !== 'none';
    const loose = !tied && !hair.dreads && length > 0.11; // vlasy, které visí pod hlavou
    const part = hair.comb === 'side' ? PART[hair.part] : undefined;
    const bottom = 0.105 - length;
    // Hrany účesu: kde se vlasy dělí a kde začíná obličej, musí mít vlastní sloupce.
    const angles = [0, 0.18, 0.38, 0.6, 0.8, FACE - 0.05, FACE, 1.12, 1.3, 1.5, 1.72, 1.95, 2.2, 2.45, 2.7, 2.92];
    const phis = [-Math.PI, ...angles.slice(1).map((a) => -a).reverse(), ...angles, Math.PI];
    const ridge = phis.map(() => random() * 2 - 1);
    const cut = phis.map(() => random() - 0.5);
    ridge[phis.length - 1] = ridge[0];
    cut[phis.length - 1] = cut[0];
    const bodyOf = tied || hair.dreads ? 0.005 + 0.007 * hair.volume
      : loose ? 0.009 + 0.02 * hair.volume
        : Math.min(length * 0.75, 0.006 + 0.02 * hair.volume);

    // Tloušťka účesu v místě q.
    const thickness = (q, c, along) => {
      const az = azimuth(q.x, q.z);
      const top = smoothstep(q.y, curve(TOP_LINE, az) - 0.02, curve(TOP_LINE, az) + 0.025);
      let t = bodyOf * (loose ? 1 : lerp(hair.sides, 1, top));
      if (!tied) t *= lerp(0.85, 1.2, top);
      if (hair.comb === 'back' && !tied) t += length * 0.45 * hair.volume * smoothstep(q.z, 0.04, 0.12) * top; // vyčesané čelo
      if (part !== undefined && q.z > -0.01) t *= 1 - 0.7 * bump(q.x - part, 0.011) * top;
      // Hrubé vlny a chomáče místo jednotlivých pramenů.
      const clump = (0.14 + 0.32 * hair.messy) * ridge[c];
      t *= 1 + clump * smoothstep(along, 0.15, 0.7);
      if (!tied) t *= 1 + hair.messy * 0.55 * Math.sin(c * 5.3 + along * 17) * smoothstep(along, 0, 0.2);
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
      const hairline = curve(hairlineOf(hair), az);
      let from = Infinity;
      if (hair.crown === 'balding') from = curve(BALD_EDGE, az);
      if (hair.crown === 'tonsure') from = TONSURE;
      const shaved = hair.sides <= 0.02;
      const to = shaved ? Math.max(hairline, curve(TOP_LINE, az)) : hairline;
      const nape = napeLength && az > 1.9;
      const falls = (loose && az >= FACE && bottom < hairline - 0.004) || nape;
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
        const { p, q, n } = this.spot(phi, lerp(start, end, k));
        let t = thickness(q, c, k) * rim;
        if (!plan.falls && !plan.fringe) t *= Math.sqrt(clamp((1 - k) / (plan.blunt ? 0.06 : 0.2), 0, 1));
        if (plan.from !== Infinity) t *= Math.sqrt(clamp(k / 0.2, 0, 1));
        const groove = part !== undefined && q.z > 0 ? bump(q.x - part, 0.009) * smoothstep(q.y, 0.06, 0.08) : 0;
        p.addScaledVector(n, (t - (t < 0.001 ? 0.002 : 0)) * s);
        column.push({ p, tone: (0.94 + 0.12 * ridge[c]) * (1 - 0.4 * groove), v: plan.falls || plan.fringe ? k * 0.4 : k < 0.95 ? (k / 0.95) * TIP : 0.96 });
      }
      const last = column.at(-1);
      if (plan.falls) {
        const level = plan.nape && !loose ? 0.105 - napeLength : bottom;
        this.drape(column, plan, { level: level + cut[c] * (0.012 + 0.05 * hair.messy), extra, body: bodyOf, hair, ridge: ridge[c], c });
      } else if (plan.fringe) {
        // Ofina: plášť pokračuje přes čelo až nad oči.
        const low = lerp(0.056, 0.026, hair.fringe) + cut[c] * 0.006 + (az > 0.55 ? 0.012 : 0);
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
    this.builder.sheet(columns, this.hairColor, this.spineWeight(), (c) => phis[c] * TILE_AROUND, hair.curl > 0.6 ? 1 : 0);
    if (hair.dreads) this.growDreads(hair, length);
    if (tied) for (const knot of this.knots(hair.tie)) this.tail(hair, knot, length);
  }

  // Volně visící část: padá od uší, klouže po krku a ramenou a dole se uzavře dovnitř.
  drape(column, { az }, { level, extra, body, hair, ridge, c }) {
    const { surface } = this;
    const s = surface.scale;
    const side = az < 1.8 ? 1 : -1; // přes hrudník, nebo na záda
    const first = column.at(-1);
    const top = (first.p.y - surface.eye.y) / s;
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
      const wave = Math.sin(u * lerp(60, 100, hair.curl) + c * 1.9) * hair.curl * 0.012 + ridge * 0.004 * k;
      q.addScaledVector(out, wave * s);
      surface.collide(q, (body * lerp(0.9, 0.45, k) + 0.004) * s, side);
      column.push({ p: q, tone: (0.94 + 0.14 * ridge) * lerp(1, 1.08, k), v: lerp(0.4, TIP, k), sway: clamp((top - u) * 1.8, 0, 0.8) * k });
    }
    const end = column.at(-1);
    const tip = end.p.clone();
    tip.y -= (0.018 + 0.03 * hair.messy) * s;
    surface.collide(tip, (body * 0.35 + 0.003) * s, side);
    const inner = end.p.clone().addScaledVector(out, -(0.008 + body * 0.5) * s);
    const root = first.p.clone().addScaledVector(out, -(body + 0.012) * s);
    column.push({ p: tip, tone: end.tone, v: 1, sway: end.sway }, { p: inner, tone: 0.45, v: TIP, sway: end.sway }, { p: root, tone: 0.35, v: 0.2 });
  }

  // Afro: koule kolem hlavy. Vpředu se oble vrací k vlasové linii, po stranách přesahuje přes uši.
  growAfro(hair) {
    const { surface } = this;
    const s = surface.scale;
    const size = Math.min(0.13, hairLength(hair.length) * lerp(0.45, 0.85, hair.volume) + 0.008);
    const n = 22;
    const rows = 10;
    const R = 0.1; // zhruba poloměr hlavy
    const phis = Array.from({ length: n + 1 }, (_, i) => -Math.PI + (i / n) * Math.PI * 2);
    const lump = (a, b) => 1 + (0.05 + 0.08 * hair.messy) * (Math.sin(a * 3 + b * 5) + Math.sin(a * 5 - b * 4 + 1) * 0.7) * smoothstep(b, 0, 0.5);
    // Jádro a dvě průhledné vrstvy kudrlinek nad ním.
    for (const [layer, lift] of [[1, 0], [2, 0.0035], [3, 0.007]]) {
      const columns = phis.map((phi) => {
        const az = Math.abs(phi);
        const end = (this.rowAt(phi, curve(hairlineOf(hair), az)) / (ROWS - 1)) * THETA;
        const over = 0.5 * smoothstep(az, 0.35, 1.7) * size;
        const turn = Math.min(size / R, end * 0.6); // úhel, na kterém se povrch stáčí ke kůži
        const center = end - turn + over / R;
        return Array.from({ length: rows + 1 }, (_, i) => {
          const k = i / rows;
          let theta = (center * k) / 0.55;
          let h = size;
          if (k > 0.55) {
            const a = ((k - 0.55) / 0.45) * (Math.PI / 2);
            theta = center + turn * Math.sin(a);
            h = size * Math.cos(a);
          }
          const { p, n: out } = this.spot(phi, (theta / THETA) * (ROWS - 1));
          const tall = i === rows ? -0.002 : h * lump(phi, theta) + lift;
          return { p: p.addScaledVector(out, tall * s), tone: 0.9 + 0.35 * smoothstep(out.y, -0.2, 0.9) - 0.35 * smoothstep(k, 0.8, 1) };
        });
      });
      this.builder.sheet(columns, this.hairColor, () => 0, undefined, layer);
    }
  }

  // Dredy: jednotlivé provazce ve třech řadách kolem hlavy.
  growDreads(hair, length) {
    const s = this.surface.scale;
    const random = randomizer(17);
    const thick = lerp(0.007, 0.0115, hair.volume) * s;
    for (const [count, height, from] of [[9, 0.092, 0.9], [13, 0.066, 0.8], [13, 0.03, 1.02]]) {
      for (let i = 0; i < count; i++) {
        const turn = lerp(from, Math.PI * 2 - from, (i + 0.5) / count) + (random() - 0.5) * 0.08;
        const phi = turn > Math.PI ? turn - Math.PI * 2 : turn;
        const az = Math.abs(phi);
        const { p, n } = this.spot(phi, this.rowAt(phi, Math.max(height, curve(HAIRLINE, az) + 0.006)));
        const reach = Math.max(0.05, length - (0.1 - height)) * (0.88 + 0.2 * random()) * s;
        const points = resample(this.fall(p, vec(n.x * 0.6, -0.3, n.z * 0.6), reach, thick * 1.1, az < 1.5 ? 1 : -1), 5);
        const radii = points.map((_, k) => thick * (k === 5 ? 0.35 : 1 - 0.05 * k));
        this.tube(points, radii, 4, this.hairColor, { spine: this.spineWeight(0.85), sway: 0.5, fuzz: 1, tone: 0.85 + 0.3 * random() });
      }
    }
  }

  // Číro: hladký hřeben od čela k týlu, nahoře se prameny rozpadají do špiček.
  growMohawk(hair) {
    const s = this.surface.scale;
    const height = Math.min(0.17, hairLength(hair.length) * lerp(0.9, 1.4, hair.volume));
    const front = this.rowAt(0, 0.068);
    const back = this.rowAt(Math.PI, -0.035);
    const n = 16;
    const random = randomizer(3);
    const ridge = Array.from({ length: n + 1 }, (_, i) => {
      const row = lerp(-front, back, i / n);
      const k = i / n;
      const arc = Math.sin(Math.PI * clamp(k * 0.9 + 0.07, 0, 1)) ** 0.6;
      return { ...this.spot(row < 0 ? 0 : Math.PI, Math.abs(row)), k, h: height * arc * (1 + (random() - 0.5) * 0.3 * hair.messy) };
    });
    const width = lerp(0.015, 0.024, hair.volume);
    // Dva boční listy drží objem, prostřední přečnívá.
    for (const [side, lean, reach] of [[1, 0.5, 0.95], [-1, 0.5, 0.95], [0, 0, 1.12]]) {
      const columns = ridge.map(({ p, n: out, h, k }) => {
        const half = width * Math.sin(Math.PI * clamp(k * 0.94 + 0.05, 0, 1)) ** 0.4;
        return [[-0.003, 1, 0.55, 0], [h * 0.35, 0.95, 0.85, 0.35], [h * 0.72 * reach, 0.7, 1.05, TIP], [h * 1.12 * reach, lean, 1.2, 1]]
          .map(([up, x, tone, v]) => ({ p: p.clone().addScaledVector(out, up * s).add(vec(side * half * x * s, 0, 0)), tone, v }));
      });
      if (side > 0) columns.reverse();
      this.builder.sheet(columns, this.hairColor, () => 0, (c) => (c / n) * 4 + side * 0.37, hair.curl > 0.6 ? 1 : 0);
    }
  }

  // Místa, kde jsou vlasy stažené.
  knots(tie) {
    const places = {
      ponytail: [[0, 0.35, -1]], low: [[0, -0.32, -1]], bun: [[0, 0.62, -1]], braid: [[0, -0.22, -1]], twintails: [[1, 0.12, -0.45], [-1, 0.12, -0.45]], braids: [[0.85, -0.42, -0.55], [-0.85, -0.42, -0.55]],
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
    if (hair.tie === 'bun') {
      const radius = 0.034 * fat * s * lerp(0.85, 1.15, smoothstep(hair.length, 0.4, 0.9));
      const path = [-0.4, -0.1, 0.35, 0.8, 1.2, 1.5, 1.6].map((k) => p.clone().addScaledVector(n, k * radius));
      this.tube(path, [0.75, 0.92, 1.02, 0.95, 0.68, 0.3, 0].map((k) => k * radius), 9, this.hairColor, { spine: () => 0, twist: 0.16 });
      return;
    }
    const braid = hair.tie === 'braid' || hair.tie === 'braids';
    const front = hair.tie === 'braids' || hair.tie === 'twintails';
    const reach = Math.max(0.07, length * (hair.tie === 'ponytail' ? 0.95 : 0.8)) * s;
    const thick = (braid ? 0.02 : 0.029) * fat * (front ? 0.8 : 1) * s;
    const path = this.fall(p, vec(n.x, braid ? -0.4 : 0.3, n.z), reach, thick, front ? 1 : -1);
    const sway = clamp((reach / s) * 2, 0, 1);
    if (braid) this.braid(path, thick, this.hairColor, sway * 0.4);
    else {
      const points = resample(path, 8);
      this.tube(points, [0.35, 0.8, 1, 1, 0.96, 0.9, 0.8, 0.66, 0.4].map((k) => k * thick), 8, this.hairColor, { spine: this.spineWeight(0.75), sway, curl: hair.curl, fuzz: hair.curl > 0.6 ? 1 : 0, loose: true });
    }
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
    return path;
  }

  // Oblý objem kolem dráhy s daným poloměrem v každém bodě. loose: konec se rozpadá do špiček.
  tube(points, radii, sides, color, { spine, sway = 0, curl = 0, twist = 0, fuzz = 0, loose = false, tone = 1 }) {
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
    this.builder.sheet(columns, color, spine, (j) => (j / sides) * 2, fuzz);
  }

  // Cop: tři prameny, které se kolem sebe proplétají, dole volný konec.
  braid(path, size, color, sway) {
    const total = path.reduce((sum, p, i) => sum + (i ? p.distanceTo(path[i - 1]) : 0), 0);
    const turns = clamp(total / (size * 4.4), 1, 6);
    const n = Math.round(turns * 7);
    const points = resample(path, n);
    const t = vec();
    const a = vec(1, 0, 0.2);
    const frame = points.map((p, i) => {
      t.subVectors(points[Math.min(n, i + 1)], points[Math.max(0, i - 1)]).normalize();
      a.addScaledVector(t, -a.dot(t)).normalize();
      return { p, x: a.clone(), z: vec().crossVectors(a, t) };
    });
    const taper = (i) => (1 - 0.35 * (i / n)) * Math.min(1, 0.6 + (i / n) * 4) * (i === n ? 0.5 : 1);
    const spine = this.spineWeight(0.75);
    for (let strand = 0; strand < 3; strand++) {
      const line = frame.map(({ p, x, z }, i) => {
        const angle = (i / n) * turns * Math.PI * 2 + (strand * Math.PI * 2) / 3;
        const w = size * taper(i);
        return p.clone().addScaledVector(x, Math.sin(angle) * w * 0.62).addScaledVector(z, Math.sin(angle * 2) * w * 0.3);
      });
      this.tube(line, line.map((_, i) => size * 0.5 * taper(i)), 5, color, { spine, sway });
    }
    const end = points.at(-1);
    const down = end.clone().sub(points.at(-2)).normalize();
    const tail = [0, 0.7, 1.5, 2.6].map((k) => end.clone().addScaledVector(down, k * size));
    this.tube(tail, [0.3, 0.5, 0.55, 0.3].map((k) => k * size), 5, color, { spine, sway, loose: true });
  }

  // --- vousy ---
  growBeard(beard) {
    const grown = { ...beard };
    for (const k of ['mustache', 'chin', 'jaw', 'burns', 'soul']) if (beard[k] <= 0.1) grown[k] = 0; // strniště je jen na kůži
    const areas = beardAreas(grown);
    for (const area of areas) if (area !== 'mustache') this.growArea(grown, area);
    if (grown.mustache && (areas.includes('mustache') || grown.tip === 'curled')) this.mustache(grown);
  }

  // Jeden souvislý kus vousů. Povrch kopíruje obličej, na okrajích se zanoří pod kůži a od brady dolů visí.
  growArea(beard, area) {
    const { surface } = this;
    const s = surface.scale;
    const random = randomizer(23);
    const small = area === 'soul' || area === 'burns';
    const centre = area === 'goatee' || area === 'circle' || area === 'soul';
    const front = [0.05, 0.11, 0.17, 0.23, 0.29, 0.35, 0.42];
    const back = [0.52, 0.66, 0.82, 0.98, 1.12, 1.26, 1.38, 1.46];
    const half = centre ? [...front, 0.5] : area === 'full' ? [...front, ...back]
      : area === 'burns' ? [0.96, 1.06, 1.16, 1.26, 1.36, 1.46] : [0.24, 0.32, 0.4, ...back];
    const mirrored = half.map((v) => -v).reverse();
    const strips = centre || area === 'full' ? [[...mirrored, ...half]] : [mirrored, half];
    const density = lerp(0.7, 1.15, beard.density);
    const chinLength = beardLength(beard.braid ? Math.min(beard.chin, 0.5) : beard.chin);
    const lengthAt = (az, u) => {
      if (small) return beardLength(beard[area]);
      const jaw = beardLength(beard.jaw);
      if (area === 'chops') return jaw;
      const low = centre ? chinLength : lerp(chinLength, jaw, smoothstep(az, 0.4, 1));
      return lerp(low, beardLength(beard.mustache || beard.chin), smoothstep(u, -0.085, -0.066) * (1 - smoothstep(az, 0.3, 0.5)));
    };
    const jagged = half.map(() => random() - 0.5);

    const columnAt = (phi) => {
      const az = Math.abs(phi);
      const jag = jagged[half.indexOf(az)];
      const line = { goatee: -0.08, soul: -0.08, circle: -0.044, burns: 0.012 }[area] ?? curve(beard.mustache && area === 'full' ? FULL_LINE : CHEEK, az) + 0.006;
      const bottom = { burns: -0.05, soul: -0.108 }[area] ?? curve(JAWLINE, az);
      const brim = small ? bottom : lerp(-0.096, bottom + 0.014, smoothstep(az, 0.35, 1.1));
      const point = (row) => {
        const { p, q, n } = this.spot(phi, row);
        const d = beardDistance(beard, [area], q.x, q.y, q.z);
        const length = lengthAt(az, q.y);
        const full = Math.min(0.0035 + length * 0.36, 0.021) * density;
        // Uvnitř oblý okraj, venku plynule pod kůži: hrana vousů tak vychází hladká i na hrubé síti.
        let t = d > 0 ? full * Math.sqrt(1 - (1 - clamp(d / Math.min(0.014, full * 1.6), 0, 1)) ** 2) : Math.max(-0.004, d * 0.7);
        // Knír v plnovousu je výraznější než okolí a přepadá přes ret.
        if (d > 0 && beard.mustache && !small) t += 0.004 * bump(q.y + 0.058 + Math.abs(q.x) * 0.15, 0.007) * smoothstep(0.04 - Math.abs(q.x), 0, 0.012);
        return { p: p.addScaledVector(n, (t - 0.0005) * s), q, d, length };
      };
      const top = this.rowAt(phi, line);
      const brimRow = this.rowAt(phi, brim);
      const rows = small ? 6 : 10;
      const tone = 0.97 + 0.12 * jag;
      const column = Array.from({ length: rows + 1 }, (_, i) => {
        const k = i / rows;
        const { p, d, q } = point(lerp(top, brimRow, k));
        // Stín pod knírem oddělí ret.
        const shade = beard.mustache && !small ? 1 - 0.25 * bump(q.y + 0.0655, 0.004) * smoothstep(0.034 - Math.abs(q.x), 0, 0.01) : 1;
        return { p, tone: tone * lerp(0.9, 1.05, k) * shade, v: k * (small ? 1 : 0.45), hide: d < -0.001 };
      });
      if (small) return column;

      // Od brady dolů: vousy visí, zužují se a končí roztřepenou špičkou.
      const base = point(brimRow);
      const hold = clamp(base.d / 0.012, 0, 1);
      const drop = Math.max(0, base.length - 0.012) * lerp(1, 0.12, smoothstep(az, 0.25, 1.2)) * hold * (1 + jag * 0.12);
      const low = this.rowAt(phi, lerp(-0.117, bottom + 0.002, smoothstep(az, 0.35, 1.1)));
      const slim = beard.braid ? 0.4 : base.length > 0.08 ? 0.5 : 0.78;
      const hang = (k) => {
        const { p, d } = point(lerp(brimRow, low, k));
        if (drop > 0) {
          p.y -= drop * k * s;
          p.x *= lerp(1, slim, k ** 1.4 * smoothstep(drop, 0, 0.03));
          p.z += (0.004 + drop * 0.1) * Math.sin(Math.PI * k * 0.75) * s;
          surface.collide(p, 0.011 * s, 1);
        }
        return { p, hide: d < -0.001 };
      };
      const sway = (k) => clamp((drop - 0.04) * 2.5, 0, 0.4) * k;
      for (const k of [0.25, 0.5, 0.75, 1]) column.push({ ...hang(k), tone: tone * lerp(1.05, 1.12, k), v: lerp(0.45, TIP, k), sway: sway(k) });
      const last = column.at(-1);
      const fringe = last.p.clone();
      fringe.y -= hold * Math.min(0.016, base.length * 0.35) * s;
      const skin = this.spot(phi, this.rowAt(phi, bottom));
      column.push(
        { p: fringe, tone: tone * 1.1, v: 1, sway: last.sway, hide: last.hide },
        { p: last.p.clone().lerp(skin.p, 0.45), tone: 0.5, v: TIP * 0.9, sway: last.sway * 0.5, hide: last.hide },
        { p: skin.p.addScaledVector(skin.n, -0.002 * s), tone: 0.4, v: 0.3, hide: true },
      );
      return column;
    };
    for (const phis of strips) this.builder.sheet(phis.map(columnAt), this.hairColor, this.spineWeight(0.6), (c) => phis[c] * TILE, beard.curl > 0.6 ? 1 : 0);

    if (beard.braid && !small && beard.chin) {
      const { p } = this.spot(0, this.rowAt(0, -0.114));
      p.y -= Math.max(0, chinLength - 0.035) * s;
      p.z += 0.004 * s;
      this.braid(this.fall(p, vec(0, -1, 0.15), beardLength(beard.chin) * 0.8 * s, 0.015 * s, 1), 0.017 * s, this.hairColor, 0.2);
    }
  }

  // Knír jako jeden tvarovaný váleček přes horní ret; nakroucený pokračuje do stran a nahoru.
  mustache(beard) {
    const { surface } = this;
    const s = surface.scale;
    const size = beard.mustache;
    const curled = beard.tip === 'curled';
    const reach = curled ? lerp(0.85, 1.25, size) : lerp(0.8, 1.2, size);
    // [do strany, výška, půlka výšky průřezu, vystouplost]
    const shape = curled
      ? [[0, -0.056, 0.0035, 0.005], [0.01, -0.058, 0.0065, 0.009], [0.022, -0.064, 0.006, 0.01], [0.036, -0.071, 0.0045, 0.009], [0.05, -0.07, 0.003, 0.009], [0.059, -0.061, 0.0022, 0.009], [0.06, -0.05, 0.0014, 0.009], [0.055, -0.045, 0.0006, 0.009]]
      : [[0, -0.056, 0.005, 0.006], [0.01, -0.058, 0.0075, 0.0095], [0.02, -0.062, 0.008, 0.0095], [0.03, -0.069, 0.0065, 0.008], [0.038, -0.078 - size * 0.014, 0.0035, 0.006], [0.042, -0.086 - size * 0.03, 0.0008, 0.004]];
    const bulk = lerp(0.8, 1.35, size) * lerp(0.75, 1.1, beard.density);
    const stations = [...shape.slice(1).reverse().map(([x, ...rest]) => [-x, ...rest]), ...shape];
    const sections = stations.map(([x, u, half, out], i) => {
      const at = (du, gap) => {
        const dir = vec(x * reach, u + du - 0.03, Math.sqrt(Math.max(0, 0.107 ** 2 - (x * 0.75) ** 2)));
        // Bod na kůži se hledá v klidovém tvaru, takže knír zůstane nad rty i po změně obličeje.
        const skin = vec().fromArray(surface.sample(surface.point, 3, dir, [0, 0, 0]));
        return skin.addScaledVector(dir.normalize(), gap * s);
      };
      const h = half * bulk;
      const depth = out * bulk + (beard.jaw ? 0.007 + Math.abs(x) * 0.22 : 0); // nad plnovousem musí knír vystoupit
      const far = curled && Math.abs(x) > 0.04;
      const back = far ? Math.max(0, depth - h * 2) : -0.003;
      const tone = i % 2 ? 1.02 : 0.97;
      // Nakroucený knír má prameny podél, obyčejný odshora dolů.
      const along = curled ? (Math.abs(x) / 0.06) * TIP * 0.95 : null;
      return [
        { p: at(h, back), tone: 0.8 * tone, v: along ?? 0 }, { p: at(h * 0.45, depth), tone: 1.08 * tone, v: along ?? 0.3 },
        { p: at(-h * 0.6, depth * 0.95), tone, v: along ?? TIP }, { p: at(-h * 1.15, back + depth * 0.3), tone: 0.95 * tone, v: along ?? 1 },
        { p: at(0, back), tone: 0.6 * tone, v: along ?? 0.1 },
      ];
    });
    this.builder.sheet(sections, this.hairColor, () => 0, (c) => stations[c][0] * 12, beard.curl > 0.6 ? 1 : 0);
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
    const key = JSON.stringify([hair, beard, color]);
    if (key === this.painted) return; // tvar postavy na malbě nic nemění
    this.painted = key;
    const { surface } = this;
    const W = 320;
    const H = 208;
    const empty = !hasHair(hair) && !hasBeard(beard);
    const data = new Uint8Array(empty ? 4 : W * H * 4);
    const length = hasHair(hair) ? hairLength(hair.length) : 0;
    const c = new THREE.Color(color);
    const p = [0, 0, 0];
    const areas = beardAreas(beard);
    const bushy = Math.max(beard.mustache, beard.chin, beard.jaw, beard.burns, beard.soul);
    if (!empty) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      surface.sampleAt(surface.rest, 3, (x / W) * COLS, (y / (H - 1)) * (ROWS - 1), p);
      const grain = speckle(p);
      let alpha = 0;
      let light = 0.6 + 0.2 * grain;
      if (length && p[1] > -0.08) {
        alpha = scalpMask(hair, ...p) * 0.95;
        const shaved = length < 0.02 || (hair.crown === 'mohawk' ? Math.abs(p[0]) > 0.02 : hair.sides <= 0.02 && p[1] < curve(TOP_LINE, azimuth(p[0], p[2])));
        if (shaved) alpha *= (length < 0.008 || length > 0.02 ? 0.5 : 0.85) * (0.7 + 0.5 * grain);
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

  // Setrvačnost dlouhých vlasů: zpožďují se za pohybem hlavy.
  update(dt) {
    if (!this.mesh) return;
    const bone = this.skin.skeleton.bones[this.headBone];
    const now = vec().setFromMatrixPosition(bone.matrixWorld);
    const { spring } = this;
    dt = clamp(dt, 0.001, 0.05);
    if (!spring.last || now.distanceTo(spring.last) > 0.5) {
      spring.last = now;
      for (const v of [spring.lastVel, spring.pos, spring.vel]) v.set(0, 0, 0);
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
