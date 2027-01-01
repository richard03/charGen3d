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
  const f = lerp(1, Math.min(1, 0.9 / Math.max(0.001, radius)), t);
  p.set(p.x * f, Math.min(p.y, y + h * 0.62), z + (p.z - z) * f);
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

function crown(rings, shape, g) {
  const { y, z, rx, rz, h } = hatFit(shape);
  const s = shape.metrics.size;
  const helm = g.item === 'helmet';
  const brim = helm ? 0.012 : g.brim === 'wide' ? 0.095 : 0.048;
  const profile = helm ?
    [[0,0,1],[0.06,0,0.5],[0.09,0,1.3],[0.52,0,1],[0.76,0,1],[0.96,0,1],[1.08,0,1.3]] :
    [[0,0,1],[0.13,0,1],[0.14,0,0.15],[0.37,0,0.15],[0.39,0,1],[1.05,0,1],[1.17,0,1],[1.18,0,1]];
  const radii = helm ? [1.08,1.08,1.06,0.99,0.84,0.56,0.001] : [1,1,1.02,1.01,0.99,0.91,0.8,0.001];
  profile.forEach((row,i) => { row[1] = radii[i]; });
  rings.add('head',profile,([level,r,t],a) =>
    [rx*r*Math.sin(a),y+level*h,z+rz*r*Math.cos(a),t]);
  rings.add('head',[[0,-0.005],[brim,-0.005],[brim,0],[0,0]],([w,dy],a) =>
    [(rx+w*s)*Math.sin(a),y+s*(dy+w*(0.14*Math.sin(a)**2-0.09*Math.cos(a))),z+(rz+w*s)*Math.cos(a),dy ? 0.45 : 1]);
  if (helm) {
    // Ochrana týla, před obličejem zůstává otevřeno.
    rings.add('head',[-1,-0.94,-0.2,0.01],(v,a) => [rx*1.04*Math.sin(a),
      y+v*0.13*s*(1-smoothstep(Math.cos(a),0,0.65)),z+rz*1.04*Math.cos(a),v===-1?0.35:1]);
  }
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
  const { ride } = rings;
  if (ride) {
    for (let i = 0; i < geometry.attributes.position.count; i++) { geometry.attributes.skinIndex.setXYZW(i, ride.bone, 0, 0, 0); geometry.attributes.skinWeight.setXYZW(i, 1, 0, 0, 0); }
    const { position, normal } = geometry.attributes;
    return { geometry, pattern: { covered: () => false }, height: 0, articulation: { parts: [{ ...ride, start: 0, end: position.count }], rest: position.array.slice(), normals: normal.array.slice() } };
  }
  return {geometry, pattern:{covered:()=>false}, height:0};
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
  mat.look = { value: [0, 0, 0] };
  mat.onBeforeCompile = shader => { finish(shader, g.material, mat.look); shader.vertexShader = priorityVertex(shader.vertexShader); leatherStraps(shader); };
  return mat;
}
