import { priorityVertex } from './priority.js';
import { finish } from './finish.js';
import * as THREE from 'three';
import { hasFaulds } from './armor.js';
import { cuttingMap, landmarks, waistRadii } from './shell.js';

const { smoothstep, lerp } = THREE.MathUtils;
const tau = 2 * Math.PI;

// Pás leží nad obočím. Měříme skutečný tvar hlavy po všech úpravách,
// stejnou elipsu používá generátor účesu pro stlačení vlasů.
function hatFit(shape) {
  const pos = shape.skin.position;
  const scale = shape.metrics.size;
  const eyes = shape.meshes.find(m => m !== shape.skin);
  const y = new THREE.Box3().setFromBufferAttribute(eyes.position).getCenter(new THREE.Vector3()).y + 0.045 * scale;
  let top = y, left = 0, back = Infinity, front = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < y - 0.012 * scale) continue;
    top = Math.max(top, pos.getY(i));
    left = Math.max(left, Math.abs(pos.getX(i)));
    back = Math.min(back, pos.getZ(i));
    front = Math.max(front, pos.getZ(i));
  }
  return { y, z: (front + back) / 2, rx: left + 0.013 * scale,
    rz: (front - back) / 2 + 0.013 * scale, h: top - y + 0.025 * scale };
}

function compressHair(p, fit) {
  const { y, z, rx, rz, h } = fit;
  const t = smoothstep(p.y, y - 0.034, y);
  if (!t) return;
  const radius = Math.hypot(p.x / rx, (p.z - z) / rz);
  // Pod pokrývkou vlasy splasknou až k lebce, hrubší síť přilby by je jinak protnula.
  const room = lerp(0.9, 0.4, smoothstep(p.y, y, y + 0.35 * h));
  const f = lerp(1, Math.min(1, room / Math.max(0.001, radius)), t);
  p.set(p.x * f, Math.min(p.y, y + h * 0.5), z + (p.z - z) * f);
}

/**
 * Pokrývka hlavy, jak ji potřebuje účes (Body.setLook).
 * @param {any} shape tvar modelu (body.shape)
 * @param {string} kind výsledek headCover
 * @returns {?import('@chargen/character').HairCover}
 */
export function hairCover(shape, kind) {
  if (!kind) return null;
  const fit = hatFit(shape);
  return { hidden: kind === 'coif', press: (p) => compressHair(p, fit) };
}

// Samostatné prstence tvoří obruby,
// pásky a přesahy plátů, barevné detaily přežijí i export do GLB.
class Rings {
  /** @type {any} */ center;
  /** Kost, se kterou se celý kus hýbe. @type {any} */ ride;

  constructor(shape) {
    this.bones = shape.skin.mesh.skeleton.bones;
    this.pos = []; this.uv = []; this.ids = []; this.weights = []; this.color = []; this.idx = [];
  }
  add(name, rows, point, segments = 40, source) {
    const bone = this.bones.findIndex(b => b.name === name);
    if (bone < 0) throw Error('Chybí kost ' + name);
    for (let j = 0; j < rows.length; j++) for (let i = 0; i < segments; i++) {
      const [x,y,z,tint = 1] = point(rows[j], tau * i / segments);
      const n = this.pos.length / 3;
      this.pos.push(x,y,z);
      this.uv.push(i / segments, j / (rows.length - 1));
      const skin = source?.(x, y, z);
      this.ids.push(...(skin?.ids ?? [bone,0,0,0]));
      this.weights.push(...(skin?.weights ?? [1,0,0,0]));
      this.color.push(tint,tint,tint);
      if (j) {
        const next = i === segments - 1 ? n + 1 - segments : n + 1;
        this.idx.push(n-segments,next-segments,n, n,next-segments,next);
      }
    }
  }
  finish() {
    const geo = new THREE.BufferGeometry();
    for (const [k,v,n] of /** @type {[string, number[], number][]} */ ([['position',this.pos,3],['uv',this.uv,2],['color',this.color,3],['skinWeight',this.weights,4]]))
      geo.setAttribute(k,new THREE.Float32BufferAttribute(v,n));
    geo.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(this.ids,4));
    geo.setIndex(this.idx);
    geo.computeVertexNormals();
    return geo;
  }
}

// Profil zvonu přilby: [výška podle hlavy, poloměr podle pásu]. Kónická je nahoře do špičky, železný klobouk kulatý.
const HELMS = {
  nasal: [[-0.1, 1.07], [0.02, 1.07], [0.05, 1.03], [0.25, 1.01], [0.45, 0.94], [0.65, 0.81], [0.83, 0.63], [0.99, 0.41], [1.12, 0.2], [1.19, 0.07], [1.21, 0.001]],
  kettle: [[0, 1.04], [0.18, 1.04], [0.36, 1.02], [0.53, 0.95], [0.69, 0.84], [0.83, 0.68], [0.94, 0.48], [1.01, 0.26], [1.035, 0.001]],
};

function helmet(rings, shape, g) {
  const fit = hatFit(shape), { y, z, rx, rz, h } = fit;
  const s = shape.metrics.size;
  const at = (radius, height, a, grow = 0) => [(rx * radius + grow) * Math.sin(a), height, z + (rz * radius + grow) * Math.cos(a)];
  rings.add('head', HELMS[g.type], ([level, r], a) => [...at(r, y + level * h, a), 1], 48);
  if (g.type === 'kettle') {
    // Krempa se svažuje ven a dolů, okraj je zesílený.
    rings.add('head', [[-0.002, 0.004], [0.022, -0.004], [0.05, -0.02], [0.058, -0.026], [0.059, -0.03], [0.053, -0.029], [0, -0.004]],
      ([w, dy], a) => [...at(1.04, y + dy * s, a, w * s), w > 0.052 ? 0.55 : 1], 48);
    return;
  }
  // Obruba zvonu, ze které vpředu vybíhá nánosník.
  rings.add('head', [[1.07, -0.115], [1.1, -0.11], [1.1, 0.06], [1.07, 0.07]], ([r, level], a) => [...at(r, y + level * h, a), r > 1.08 ? 1 : 0.5], 48);
  // Nánosník je rovný pásek: u obruby navazuje a nikde se nedotkne nosu.
  const top = y + 0.05 * h, bottom = y - 0.082 * s, { position } = shape.skin, front = z + rz * 1.1;
  let lean = -0.35;
  for (let i = 0; i < position.count; i++) {
    const py = position.getY(i);
    if (py < bottom - 0.004 * s || py > y - 0.02 * s || Math.abs(position.getX(i)) > 0.014 * s) continue;
    lean = Math.max(lean, (position.getZ(i) + 0.006 * s - front) / (top - py));
  }
  rings.add('head', [[0, 0.5], [0.01, 1], [0.55, 0.8], [0.94, 1.15], [0.99, 0.95], [1, 0.3]], ([t, wide], a) => {
    const py = THREE.MathUtils.lerp(top, bottom, t);
    return [0.0125 * s * wide * Math.sin(a), py, front + lean * (top - py) + 0.0022 * s * (1 + Math.cos(a)), 1];
  }, 12);
}

function crown(rings, shape, g) {
  if (g.item === 'helmet') { helmet(rings, shape, g); return; }
  const { y, z, rx, rz, h } = hatFit(shape);
  const s = shape.metrics.size;
  const brim = g.brim === 'wide' ? 0.095 : 0.048;
  const profile = [[0,1,1],[0.13,1,1],[0.14,1.02,0.15],[0.37,1.01,0.15],[0.39,0.99,1],[1.05,0.91,1],[1.17,0.8,1],[1.18,0.001,1]];
  rings.add('head',profile,([level,r,t],a) =>
    [rx*r*Math.sin(a),y+level*h,z+rz*r*Math.cos(a),t]);
  rings.add('head',[[0,-0.005],[brim,-0.005],[brim,0],[0,0]],([w,dy],a) =>
    [(rx+w*s)*Math.sin(a),y+s*(dy+w*(0.14*Math.sin(a)**2-0.09*Math.cos(a))),z+(rz+w*s)*Math.cos(a),dy ? 0.45 : 1]);
}

// Díly u kloubů se otáčejí jako celek o podíl natočení druhé kosti kolem středu kloubu, plech se neohýbá.
// axis = osa končetiny: díl sleduje její vychýlení, ale ne otáčení kolem vlastní osy (nárameník se s paží nepřetáčí dozadu).
export function articulate(mesh) {
  const { position, normal } = mesh.geometry.attributes;
  const { parts, rest, normals } = mesh.articulation;
  const bones = mesh.skeleton.boneMatrices;
  const matrix = new THREE.Matrix4(), inverse = new THREE.Quaternion(), q = new THREE.Quaternion(), still = new THREE.Quaternion();
  const temp = new THREE.Vector3(), swing = new THREE.Quaternion(), twist = new THREE.Quaternion();
  for (const { start, end, center, bone, other, share, axis } of parts) {
    inverse.setFromRotationMatrix(matrix.extractRotation(matrix.fromArray(bones, bone * 16))).invert();
    q.setFromRotationMatrix(matrix.extractRotation(matrix.fromArray(bones, other * 16))).premultiply(inverse);
    if (axis) {
      swing.copy(q).invert();
      const along = swing.x * axis.x + swing.y * axis.y + swing.z * axis.z;
      if (Math.hypot(along, swing.w) > 1e-3) swing.multiply(twist.set(-along * axis.x, -along * axis.y, -along * axis.z, swing.w).normalize());
      q.multiply(twist.slerpQuaternions(still, swing, 1 - share));
    } else q.slerpQuaternions(still, q.clone(), share);
    for (let j = start; j < end; j++) {
      temp.fromArray(rest, j * 3).sub(center).applyQuaternion(q).add(center);
      position.setXYZ(j, temp.x, temp.y, temp.z);
      temp.fromArray(normals, j * 3).applyQuaternion(q);
      normal.setXYZ(j, temp.x, temp.y, temp.z);
    }
  }
  position.needsUpdate = normal.needsUpdate = true;
}

function belt(rings, shape, g, layers) {
  const { waist, centerZ: pelvisZ } = landmarks(shape, true);
  const scale = shape.metrics.size;
  const onSkirt = layers.some(mesh => mesh.cloth?.full);
  // Přes plátovou zbroj se opasek zapíná na horní lamelu šorcu, těsně pod kyrysem.
  const plate = layers.find(hasFaulds);
  const cuirass = !plate && layers.some(mesh => mesh.articulation); // samotný kyrys: opasek obepíná jeho spodní okraj
  const center = waist - (plate ? 0.03 : cuirass ? -0.01 : onSkirt ? 0.022 : 0) * scale;
  rings.center = center; // výška řemene, podle ní opasek stáhne volnou látku
  const [frontRadius, backRadius] = waistRadii(shape, center, pelvisZ, 2, []);
  // Střed pánve je blízko zad. Střed průřezu rozloží vzorky rovnoměrně i po bocích.
  const centerZ = frontRadius && backRadius ? pelvisZ + (frontRadius - backRadius) / 2 : pelvisZ;
  const segments = 48;
  const { position, mesh } = shape.skin;
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const { share } = cuttingMap(shape);
  const torso = [];
  for (let i = 0; i < position.count; i++) {
    if (share[4*i] > 0.5 && Math.abs(position.getY(i) - center) < 0.065 * scale) torso.push(i);
  }
  const bindAt = (x, y, z) => {
    let best = -1, distance = Infinity;
    for (const i of torso) {
      const d = (x-position.getX(i))**2 + (y-position.getY(i))**2 + (z-position.getZ(i))**2;
      if (d < distance) [best, distance] = [i, d];
    }
    if (best < 0) return null;
    return {
      ids: [0,1,2,3].map(i => skinIndex.getComponent(best, i)),
      weights: [0,1,2,3].map(i => skinWeight.getComponent(best, i)),
    };
  };
  // Každá řada má vlastní průřez a váhy okolní kůže, aby pásek držel v pase i při pohybu.
  const rows = [-1,-0.84,-0.5,0,0.5,0.84,1].map(level => {
    const y = center + level * 0.018 * scale;
    return { level, y, radius: waistRadii(shape, y, centerZ, segments, layers) };
  });
  const ease = (plate || cuirass ? 0.01 : 0.007) * scale;
  const hold = plate || cuirass ? () => null : bindAt;
  const bone = cuirass ? 'spine_03' : 'spine_01';
  rings.add(bone, rows, ({ level, y, radius }, a) => {
    const r = radius[Math.round(a * segments / tau)] + ease;
    return [r * Math.sin(a), y, centerZ + r * Math.cos(a), Math.abs(level) === 1 ? 0.35 : 1];
  }, segments, hold);
  const { radius } = rows[3];
  const front = centerZ + radius[0] + ease;
  const buckle = hold(0, center, front);
  const curve = x => Math.sign(x) * Math.abs(x) ** 0.82;
  rings.add(bone,[-1,-0.7,0.7,1],(h,a)=>[
    0.044*scale*curve(Math.sin(a)),center+scale*h*0.023,front+scale*(0.012+0.009*Math.cos(a)),
    Math.abs(h)===1||Math.abs(Math.sin(a))>0.86?3:0.45],16,() => buckle);
  // Na plechu se opasek nehýbe s kůží, ale s lamelou, na které leží.
  if (plate) rings.ride = plate.articulation.parts.find(p => p.belt);
  if(g.pouch==='yes') {
    const angle = Math.PI / 3, at = radius[segments / 6];
    const x = at*Math.sin(angle), z = centerZ + at*Math.cos(angle);
    const pouch = hold(x, center, z);
    // Širší strana měšce leží podél opasku, objem se soustředí u dna.
    const nx = Math.sin(angle), nz = Math.cos(angle);
    rings.add(bone,[[-0.14,0.05],[-0.13,0.8],[-0.095,1],[-0.05,0.91],[-0.03,0.6],[0,0.43]],
      ([h,r],a) => {
        const along = 0.061 * r * Math.sin(a);
        const depth = ease / scale + r * (0.032 + 0.032 * Math.cos(a));
        return [x + scale*(nx*depth + nz*along), center + h*scale,
          z + scale*(nz*depth - nx*along), h === -0.03 ? 0.32 : 1];
      },20,() => pouch);
  }
}

export function rigidGear(shape, g, under, layers) {
  const rings = new Rings(shape);
  if (g.item === 'belt') belt(rings,shape,g,layers);
  else crown(rings,shape,g);
  const geometry = rings.finish();
  geometry.userData.center = rings.center;
  // Lebku pod přilbou není vidět, a nekreslí se, aby neprosvítala.
  const fit = g.item === 'helmet' && hatFit(shape), skin = shape.skin.position;
  const covered = fit ? (i) => skin.getY(i) > fit.y - 0.03 * fit.h : () => false;
  const { ride } = rings;
  if (ride) {
    for (let i = 0; i < geometry.attributes.position.count; i++) { geometry.attributes.skinIndex.setXYZW(i, ride.bone, 0, 0, 0); geometry.attributes.skinWeight.setXYZW(i, 1, 0, 0, 0); }
    const { position, normal } = geometry.attributes;
    return { geometry, pattern: { covered: () => false }, height: 0, articulation: { parts: [{ ...ride, start: 0, end: position.count }], rest: position.array.slice(), normals: normal.array.slice() } };
  }
  return { geometry, pattern: { covered }, height: 0 };
}

// Řemínky na plátech (atribut strap) jsou matná kůže vlastní barvy. Kusy bez atributu mají nulu.
function leatherStraps(shader) {
  shader.vertexShader = `attribute float strap;\nvarying float vStrap;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n    vStrap = strap;');
  shader.fragmentShader = `varying float vStrap;\n${shader.fragmentShader}`
    .replace('#include <color_fragment>', '#include <color_fragment>\n      if (vStrap > 0.5) diffuseColor.rgb = vColor.rgb;')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n      if (vStrap > 0.5) roughnessFactor = 0.8;')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n      if (vStrap > 0.5) metalnessFactor = 0.0;');
}

export function gearMaterial(g) {
  const metal = g.material === 'steel';
  /** @type {any} */
  const mat = new THREE.MeshStandardMaterial({side:THREE.DoubleSide, vertexColors:true,
    metalness:metal?0.64:0, roughness:metal?0.32:0.89});
  if (metal && g.item === 'armor') {
    mat.metalness = 0.88;
    mat.roughness = 0.21;
  }
  mat.look = { value: [0, 0], print: '' };
  mat.onBeforeCompile = shader => { finish(shader, g.material, mat.look); shader.vertexShader = priorityVertex(shader.vertexShader); leatherStraps(shader); };
  return mat;
}
