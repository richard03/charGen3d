import * as THREE from 'three';
import { correctiveShader } from '../shape/correct.js';
import { garments } from './outfit.js';
import { breathe } from '../face/life.js';

const { smoothstep, lerp } = THREE.MathUtils;

// Střih zůstává v klidových souřadnicích, i když už je postava v pohybu.
export function patternFor(shape, item) {
  const { position0, weights, bones } = shape.skin;
  const y = (name) => shape.byName.get(name).pos.y;
  const band = item === 'bandeau';

  const trunk = shape.bones.map((b) => /^(pelvis|spine_|thigh_)/.test(b.name));
  const inside = new Uint8Array(weights.length / 4);
  for (let i = 0; i < inside.length; i++) {
    let share = 0;
    for (let j = 4*i; j < 4*i+4; j++) if (trunk[bones[j]]) share += weights[j];
    inside[i] = share > 0.5;
  }
  // Nejnižší přechod trupu do paže omezí výšku celého pásu, bez vykrojení.
  let high = band ? y('spine_03') + 0.025 : y('spine_01') + 0.022;
  if (band) {
    const idx = shape.skin.index.array;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i+1], c = idx[i+2];
      if (inside[a] === inside[b] && inside[b] === inside[c]) continue;
      const bottom = Math.min(position0[3*a+1], position0[3*b+1], position0[3*c+1]);
      if (bottom > y('spine_02')) high = Math.min(high, bottom - 0.002);
    }
  }
  const low = band ? high - 0.068 : lerp(y('thigh_l'), y('calf_l'), 0.45);

  // Zásah prakticky v rohu trojúhelníku patří přímo vrcholu.
  const heights = Float64Array.from(inside, (_,i) => {
    const y = position0[3*i+1];
    return Math.abs(y-low)<0.00005 ? low : Math.abs(y-high)<0.00005 ? high : y;
  });
  const height = (i) => heights[i];
  const covered = (i) => inside[i] && height(i) > low + 0.01 && height(i) < high - 0.01;
  return { low, high, height, inside, covered, band };
}

// Průsečík na hraně má vlastní váhy. Sloty kostí se mohou na koncích lišit.
function binding(attrs, a, b, t) {
  const weights = new Map();
  for (const [i, factor] of [[a, 1-t], [b, t]]) for (let k = 0; k < 4; k++) {
    const id = attrs.skinIndex.getComponent(i,k);
    weights.set(id, (weights.get(id) ?? 0) + factor * attrs.skinWeight.getComponent(i,k));
  }
  const sorted = [...weights].sort((a,b) => b[1] - a[1]).slice(0,4);
  const sum = sorted.reduce((s, pair) => s + pair[1], 0);
  while (sorted.length < 4) sorted.push([0,0]);
  const ids = sorted.map(([id]) => id);
  const i = t < 0.5 ? a : b;
  const slot = (k) => ids.indexOf(attrs.skinIndex.getComponent(i, attrs.joint.getComponent(i,k)));
  const x = slot(0), y = slot(1);
  const joint = x < 0 || y < 0 ? [0,0,0,0] : [x,y,attrs.joint.getZ(i),attrs.joint.getW(i)];
  return { ids, weights: sorted.map(([,w]) => w/sum), joint, i };
}

const sizes = { position: 3, restPosition: 3, uv: 2, skinIndex: 4, skinWeight: 4, joint: 4, jointAxis: 3, flesh: 3 };

export function cutLinen(shape, pattern, index = shape.skin.index) {
  const { low, high, height, inside, band } = pattern;
  const { mesh, position0, position, normal } = shape.skin;
  const attrs = mesh.geometry.attributes;
  const data = { position: [], restPosition: [], uv: [], skinIndex: [], skinWeight: [], joint: [], jointAxis: [], flesh: [] };
  const triangles = [], cache = new Map(), lining = new Map();
  const scale = shape.metrics.size;
  const vertex = (a,b,t,y) => {
    const key = a === b ? a : Math.min(a,b) + ':' + Math.max(a,b) + ':' + y;
    if (cache.has(key)) return cache.get(key);
    const v = data.position.length / 3;
    cache.set(key,v);
    const mix = (attr) => new THREE.Vector3().fromBufferAttribute(attr,a).lerp(new THREE.Vector3().fromBufferAttribute(attr,b),t);
    const rest = new THREE.Vector3().fromArray(position0,a*3).lerp(new THREE.Vector3().fromArray(position0,b*3),t);
    const p = mix(position), n = mix(normal).normalize();
    const edge = Math.min(y-low, high-y);
    const hem = 1 - smoothstep(edge, 0.003, 0.013);
    const angle = Math.atan2(rest.x, rest.z);
    const gathers = (1-hem) * (0.5 + 0.5*Math.sin(angle*42 + y*4));
    let gap = band ? 0.0025 + 0.002*(1-hem) : 0.008 + 0.006*gathers;
    if (!band) gap *= 0.38 + 0.62*smoothstep(Math.abs(rest.x) + Math.abs(rest.z), 0.02, 0.09);
    if (edge < 1e-6) lining.set(v,p.clone().addScaledVector(n,-0.002*scale));
    p.addScaledVector(n, scale * (gap + hem*0.001));
    data.restPosition.push(...rest.toArray());
    data.position.push(...p.toArray());
    data.uv.push(rest.x + rest.z*0.6, y-low);
    const bind = binding(attrs,a,b,t);
    data.skinIndex.push(...bind.ids);
    data.skinWeight.push(...bind.weights);
    data.joint.push(...bind.joint);
    data.jointAxis.push(...new THREE.Vector3().fromBufferAttribute(attrs.jointAxis,bind.i).toArray());
    data.flesh.push(...mix(attrs.flesh).toArray());
    return v;
  };

  // Trojúhelník protínáme s pásem ve směru jeho obvodu, včetně obou hran lemu.
  const idx = index.array;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i+1], c = idx[i+2];
    if (!inside[a] || !inside[b] || !inside[c]) continue;
    if (Math.max(height(a),height(b),height(c)) < low || Math.min(height(a),height(b),height(c)) > high) continue;
    const poly = [];
    for (let j = 0; j < 3; j++) {
      const u = idx[i+j], v = idx[i+(j+1)%3];
      const y = height(u), z = height(v);
      if (y >= low && y <= high) poly.push(vertex(u,u,0,y));
      for (const h of y < z ? [low,high] : [high,low]) {
        if ((h-y)*(h-z) < 0) poly.push(vertex(u,v,(h-y)/(z-y),h));
      }
    }
    for (let j = 2; j < poly.length; j++) triangles.push(poly[0],poly[j-1],poly[j]);
  }

  // Uhladíme prohlubně látky jen směrem ven. Sousedé sdílejí polohu i na UV švu.
  const points = new Map(), nodes = [];
  for (let i = 0; i < data.position.length; i += 3) {
    const key = data.restPosition.slice(i,i+3).map(x => Math.round(x*1e6)).join(',');
    if (!points.has(key)) points.set(key, { p: new THREE.Vector3().fromArray(data.position,i), near: new Set(), edge: lining.has(i/3) });
    nodes.push(points.get(key));
  }
  for (let i = 0; i < triangles.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = nodes[triangles[i+j]], b = nodes[triangles[i+(j+1)%3]];
      a.near.add(b); b.near.add(a);
    }
  }
  for (let pass = 0; pass < 5; pass++) {
    for (const node of points.values()) {
      const {p,near} = node;
      const avg = new THREE.Vector3();
      for (const other of near) avg.add(other.p);
      avg.divideScalar(near.size || 1).sub(p);
      node.dz = band && node.edge ? 0 : Math.sign(p.z)*Math.max(0,Math.sign(p.z)*avg.z)*0.78;
    }
    for (const node of points.values()) node.p.z += node.dz;
  }
  nodes.forEach(({p},i) => p.toArray(data.position,3*i));
  // Přehnutý lem uzavírá mezeru mezi povrchem látky a kůží.
  const inner = new Map(), rim = new Map();
  for (const [v,p] of lining) {
    rim.set(v,data.position.length / 3);
    inner.set(v,rim.get(v)+1);
    for (const [name,values] of Object.entries(data)) {
      const size = sizes[name];
      values.push(...values.slice(v*size,(v+1)*size));
      values.push(...(name === 'position' ? p.toArray() : values.slice(v*size,(v+1)*size)));
    }
  }
  const outerCount = triangles.length;
  for (let i=0; i<outerCount; i+=3) for (let j=0; j<3; j++) {
    const a=triangles[i+j], b=triangles[i+(j+1)%3];
    if (inner.has(a) && inner.has(b) && data.uv[2*a+1] === data.uv[2*b+1]) {
      triangles.push(rim.get(b),rim.get(a),inner.get(a),rim.get(b),inner.get(a),inner.get(b));
    }
  }
  const geometry = new THREE.BufferGeometry();
  for (const [key, values] of Object.entries(data)) {
    const Type = key === 'skinIndex' ? THREE.Uint16BufferAttribute : THREE.Float32BufferAttribute;
    geometry.setAttribute(key, new Type(values,sizes[key]));
  }
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

function fabric(body, height, band) {
  const mat = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, roughness: 0.91, sheen: 0.32, sheenColor: 0xefdfbf });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.motion = body.life.motion;
    shader.uniforms.headCenter = { value: body.hair.surface.center0 };
    shader.uniforms.braies = { value: !band };
    shader.uniforms.cutHeight = { value: height };
    shader.vertexShader = `attribute vec3 restPosition;
      uniform vec3 headCenter;
      uniform vec4 motion;
      varying vec2 fabricUV;
      varying vec3 clothPoint;
      ${correctiveShader(shader.vertexShader)}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      fabricUV = uv;
      clothPoint = restPosition;
      vec3 vHead = restPosition - headCenter;
      ${breathe}`);
    body.flesh.patch(shader);
    shader.fragmentShader = `varying vec2 fabricUV;
      varying vec3 clothPoint;
      uniform float cutHeight;
      uniform bool braies;
      ${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
      float hem = min(fabricUV.y,cutHeight-fabricUV.y);
      float px = max(fwidth(hem),0.0001);
      float stitch = 1.0-smoothstep(0.0003,0.0006+px,abs(hem-0.007));
      vec2 thread = sin(fabricUV*3300.0)*(1.0-smoothstep(vec2(0.0003),vec2(0.001),fwidth(fabricUV)));
      // Dvojitý šev a šňůrka v tunýlku, uvázaná vpředu uprostřed pasu.
      float waist = cutHeight - fabricUV.y;
      if (braies) {
        float x = clothPoint.x;
        float fold = sin(atan(x,clothPoint.z)*42.0 + clothPoint.y*4.0);
        diffuseColor.rgb *= 1.0 - 0.065*(1.0+fold)*exp(-abs(waist-0.045)*24.0);
        diffuseColor.rgb *= 1.0 - 0.18*exp(-abs(waist-0.027)*520.0);
        if (clothPoint.z>0.0 && abs(x)<0.065) {
          vec2 knot = vec2(abs(x),waist-0.018);
          float loop = abs(length((knot-vec2(0.013,0.004))*vec2(0.68,1.3))-0.008);
          float tail = abs(knot.x - 0.004 - knot.y*0.22 - 0.002*sin(100.0*knot.y));
          float d = min(loop,clamp(knot.y,0.0,x>0.0?0.048:0.06)==knot.y ? tail : 1.0);
          d = min(d, length(knot)-0.002);
          diffuseColor.rgb *= 1.0 - 0.54*exp(-abs(d-0.002)*470.0) + 0.16*exp(-abs(d)*900.0);
        }
      }
      diffuseColor.rgb *= 0.86 + 0.14*smoothstep(0.009,0.012,hem) - stitch*0.22 + dot(thread,vec2(0.055));
      `);
  };
  return mat;
}

export class Wardrobe {
  constructor(body, simplify, onCount) {
    this.simplify = simplify;
    this.onCount = onCount;
    this.body = body;
    this.parts = new Map();
  }

  unmask() {
    if (!this.source) return;
    const skin = this.body.shape.skin.mesh;
    skin.geometry.dispose();
    skin.geometry = this.source;
    this.source = null;
  }

  update(outfit) {
    const body = this.body, skin = body.shape.skin.mesh;
    // Při nízkém detailu může velký trojúhelník těla protnout jemný oděv.
    // Střih i maska proto musí vycházet ze stejné nezakryté triangulace.
    const original = (this.source ?? skin.geometry).index;
    const coarse = this.simplify && original.count < 24000;
    const index = coarse ? body.shape.skin.index : original;
    const dirty = this.shape !== body.shapeUsed || this.index !== index;
    let changed = false;
    for (const [item, mesh] of this.parts) {
      if (outfit.some(g => g.item === item)) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
      this.parts.delete(item);
      changed = true;
    }
    for (const {item,color} of outfit) {
      let mesh = this.parts.get(item);
      if (!mesh) {
        const pattern = patternFor(body.shape,item);
        mesh = new THREE.SkinnedMesh(cutLinen(body.shape,pattern,index),fabric(body,pattern.high-pattern.low,pattern.band));
        mesh.name = garments[item];
        mesh.pattern = pattern;
        mesh.bind(skin.skeleton,skin.bindMatrix);
        mesh.frustumCulled = false;
        mesh.castShadow = mesh.receiveShadow = true;
        skin.add(mesh);
        this.parts.set(item,mesh);
        changed = true;
      } else if (dirty) {
        mesh.geometry.dispose();
        mesh.geometry = cutLinen(body.shape,mesh.pattern,index);
      }
      mesh.material.color.set(color);
    }
    this.shape = body.shapeUsed;
    this.index = index;
    if (changed) this.unmask();
    if (this.source || !this.parts.size) return;
    this.source = skin.geometry;
    const geo = new THREE.BufferGeometry();
    for (const [key, attr] of Object.entries(this.source.attributes)) geo.setAttribute(key,attr);
    const visible = [], idx = index.array;
    const masks = Array.from(this.parts.values(), m => m.pattern.covered);
    for (let i = 0; i < idx.length; i += 3) {
      if (!masks.some(has => has(idx[i]) && has(idx[i+1]) && has(idx[i+2]))) visible.push(idx[i],idx[i+1],idx[i+2]);
    }
    geo.setIndex(visible);
    skin.geometry = geo;
    if (coarse) this.reduce(geo,original.count / index.count);
  }

  // Hrany odkryté maskováním a okraje střihu musí při zjednodušování zůstat na místě.
  async reduce(visible, ratio) {
    const { index, attributes } = visible;
    try {
      const [reduced] = await this.simplify([{
        index: new Uint32Array(index.array),
        position: attributes.restPosition.array,
        normal: attributes.normal.array,
        uv: attributes.uv.array,
        triangles: Math.ceil(index.count / 3 * ratio),
        border: true,
      }]);
      if (this.body.shape.skin.mesh.geometry !== visible) return;
      visible.dispose();
      visible.setIndex(new THREE.BufferAttribute(reduced,1));
      this.onCount();
    } catch (error) {
      console.warn('Odkrytá kůže zůstává v plném detailu.',error);
    }
  }
}
