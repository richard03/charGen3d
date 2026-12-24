import * as THREE from 'three';
import { cuttingMap, landmarks, waistRadii } from './shell.js';

const { smoothstep, lerp } = THREE.MathUtils;
const tau = 2 * Math.PI;

// Pás leží nad obočím. Měříme skutečný tvar hlavy po všech úpravách,
// stejnou elipsu používá generátor účesu pro stlačení vlasů.
export function hatFit(shape) {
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

export function compressHair(p, fit) {
  const { y, z, rx, rz, h } = fit;
  const t = smoothstep(p.y, y - 0.034, y);
  if (!t) return;
  const radius = Math.hypot(p.x / rx, (p.z - z) / rz);
  const f = lerp(1, Math.min(1, 0.9 / Math.max(0.001, radius)), t);
  p.set(p.x * f, Math.min(p.y, y + h * 0.62), z + (p.z - z) * f);
}

// Samostatné prstence tvoří obruby,
// pásky a přesahy plátů, barevné detaily přežijí i export do GLB.
class Rings {
  constructor(shape) {
    this.lames = [];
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
    for (const [k,v,n] of [['position',this.pos,3],['uv',this.uv,2],['color',this.color,3],['skinWeight',this.weights,4]])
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

function plate(rings, shape, under, g) {
  const L = landmarks(shape, true), s = shape.metrics.size;
  const { position: p } = shape.skin, { share } = cuttingMap(shape);
  const bottom = L.waist + 0.012*s, top = L.neck - 0.055*s;
  const levels = [0,0.025,0.06,0.19,0.34,0.51,0.68,0.78,0.88,0.97,1];
  const rows = levels.map(t => {
    const y = lerp(bottom,top,t);
    let half = 0, front = -Infinity, back = Infinity;
    for (let i = 0; i < p.count; i++) {
      if (share[4*i] < 0.55 || Math.abs(p.getY(i)-y) > s*0.037) continue;
      const gap = (0.017 + under[i])*s;
      half = Math.max(half, Math.abs(p.getX(i))+gap);
      front = Math.max(front,p.getZ(i)+gap);
      back = Math.min(back,p.getZ(i)-gap);
    }
    const width = Math.min(half, (Math.abs(shape.byName.get('upperarm_l').next.x)+0.01*s)) *
      (1-0.34*smoothstep(t,0.63,1));
    return {y, width, front, back, t};
  });
  rings.add('spine_03',rows,({y,width,front,back,t},a) => {
    const x = Math.sin(a), z = Math.cos(a);
    const rim = t < 0.03 || t > 0.96;
    const curve = v => Math.sign(v)*Math.abs(v)**0.78;
    return [width*curve(x),y, (front+back)/2 + curve(z)*(front-back)/2 +
      Math.max(0,z)**12 * (0.011 + 0.016*Math.sin(t*Math.PI))*s, rim ? 0.48 : 1];
  });
  if (g.shoulders === 'none') return;
  for (const side of ['l','r']) {
    const name = 'upperarm_'+side;
    const shoulder = shape.byName.get(name).next;
    const sign = Math.sign(shoulder.x);
    const radius = s*(g.shoulders === 'large' ? 0.139 : 0.112) * (1+0.15*Math.max(0,shape.params.fat));
    for (let i=0;i<3;i++) {
      const rows = i === 0 ? [[0,1],[0.06,1],[0.45,0.91],[0.72,0.64],[0.85,0.001]] :
        [[0,0.94],[0.06,0.94],[0.53,0.87]];
      const start = rings.pos.length / 3;
      rings.add(name, rows, ([t,r],a) => {
        const down = i*0.33-t;
        return [shoulder.x+radius*(sign*(0.1+down*0.36)+Math.sin(a)*r*(1-i*0.05)),
          shoulder.y-radius*down,shoulder.z+radius*Math.cos(a)*r, t===0?0.3:1];
      },24);
      rings.lames.push({start,end:rings.pos.length/3,center:shoulder.clone(),arm:rings.bones.findIndex(b=>b.name===name),
        chest:rings.bones.findIndex(b=>b.name==='spine_03'),part:i,radius});

    }
  }
}

// Pláty závisejí na úhlu mezi paží a hrudníkem. Každý se otočí a posune
// jako celek. Doraz omezuje rozevření, aby zůstalo překrytí sousedních dílů.
export function articulate(mesh) {
  const { position, normal } = mesh.geometry.attributes;
  const { parts, rest, normals } = mesh.articulation;
  const bones = mesh.skeleton.boneMatrices;
  const matrix = new THREE.Matrix4(), inverse = new THREE.Quaternion(), q = new THREE.Quaternion();
  const temp = new THREE.Vector3();
  for (const {start,end,center,arm,chest,part,radius} of parts) {
    inverse.setFromRotationMatrix(matrix.fromArray(bones,arm*16)).normalize().invert();
    q.setFromRotationMatrix(matrix.fromArray(bones,chest*16)).normalize().premultiply(inverse);
    const angle = 2*Math.acos(Math.min(1,Math.abs(q.w)));
    const lift = smoothstep(angle,0.12,1.9);
    q.slerp(new THREE.Quaternion(),1-Math.min(0.52,0.68/Math.max(0.01,angle))*(1-part*0.47));
    for (let j=start;j<end;j++) {
      temp.fromArray(rest,j*3).sub(center).applyQuaternion(q).add(center);
      temp.y += lift*radius*(0.14+part*0.04);
      position.setXYZ(j,temp.x,temp.y,temp.z);
      temp.fromArray(normals,j*3).applyQuaternion(q);
      normal.setXYZ(j,temp.x,temp.y,temp.z);
    }
  }
  position.needsUpdate = normal.needsUpdate = true;
}

function belt(rings, shape, g, layers) {
  const { waist, centerZ: pelvisZ } = landmarks(shape, true);
  const scale = shape.metrics.size;
  const onSkirt = layers.some(mesh => mesh.cloth?.full);
  const center = waist - (onSkirt ? 0.022 * scale : 0);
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
  const ease = 0.007 * scale;
  rings.add('spine_01', rows, ({ level, y, radius }, a) => {
    const r = radius[Math.round(a * segments / tau)] + ease;
    return [r * Math.sin(a), y, centerZ + r * Math.cos(a), Math.abs(level) === 1 ? 0.35 : 1];
  }, segments, bindAt);
  const { radius } = rows[3];
  const front = centerZ + radius[0] + ease;
  const buckle = bindAt(0, center, front);
  const curve = x => Math.sign(x) * Math.abs(x) ** 0.82;
  rings.add('spine_01',[-1,-0.7,0.7,1],(h,a)=>[
    0.044*scale*curve(Math.sin(a)),center+scale*h*0.023,front+scale*(0.012+0.009*Math.cos(a)),
    Math.abs(h)===1||Math.abs(Math.sin(a))>0.86?3:0.45],16,() => buckle);
  if(g.pouch==='yes') {
    const angle = Math.PI / 3, at = radius[segments / 6];
    const x = at*Math.sin(angle), z = centerZ + at*Math.cos(angle);
    const pouch = bindAt(x, center, z);
    // Širší strana měšce leží podél opasku, objem se soustředí u dna.
    const nx = Math.sin(angle), nz = Math.cos(angle);
    rings.add('spine_01',[[-0.14,0.05],[-0.13,0.8],[-0.095,1],[-0.05,0.91],[-0.03,0.6],[0,0.43]],
      ([h,r],a) => {
        const along = 0.061 * r * Math.sin(a);
        const depth = ease / scale + r * (0.032 + 0.032 * Math.cos(a));
        return [x + scale*(nx*depth + nz*along), center + h*scale,
          z + scale*(nz*depth - nx*along), h === -0.03 ? 0.32 : 1];
      },20,() => pouch);
  }
}

function collar(rings, shape) {
  const {neck,neckZ} = landmarks(shape,true), scale = shape.metrics.size;
  const steps = Array.from({length:13},(_,i)=>i*tau/12);
  rings.add('spine_03',steps,(t,a)=>{
    const nap = Math.sin(17*a+3*t)*Math.sin(11*a-4*t);
    const r = scale*(0.102+(0.037+0.006*nap)*Math.cos(t));
    return [r*Math.sin(a),neck+scale*(0.041*Math.sin(t)-0.055*Math.cos(a)-0.009),
      neckZ + 0.024*scale + r*Math.cos(a)*1.08,0.3+0.16*nap];
  },64);
}

export function rigidGear(shape, g, under, layers) {
  const rings = new Rings(shape);
  if (g.item === 'armor') plate(rings,shape,under,g);
  else if (g.item === 'belt') belt(rings,shape,g,layers);
  else if (g.item === 'collar') collar(rings,shape);
  else crown(rings,shape,g);
  const geometry = rings.finish();
  const articulation = rings.lames.length ? {parts:rings.lames,rest:geometry.attributes.position.array.slice(),
    normals:geometry.attributes.normal.array.slice()} : null;
  return {geometry, articulation, pattern:{covered:()=>false}, height:0};
}

export function gearMaterial(g) {
  const metal = g.material === 'steel';
  const mat = new THREE.MeshStandardMaterial({side:THREE.DoubleSide, vertexColors:true,
    metalness:metal?0.64:0, roughness:metal?0.32:0.89});
  return mat;
}
