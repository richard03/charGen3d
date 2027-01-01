import { finish, surfaceLook } from './finish.js';
import { loadPrints, printOf } from './prints.js';
import { TRIMMED, loadTrims, sewTrims, trimOf, tubeEdges } from './trims.js';
import * as THREE from 'three';
import { Loose, SkinSource, breathe, correctiveShader } from '@chargen/character';
import { bent, countRegions, latest, reduceCover, swapIndex } from '@chargen/common';
import { Cape } from './cape.js';
import { Drape } from './drape.js';
import { articulate, rigidGear, gearMaterial } from './gear.js';
import { hasFaulds, mailCoif, plateArmor } from './armor.js';
import { GARMENTS, garments, SURFACE } from './outfit.js';
import { clearPriority, priorityVertex, setPriority } from './priority.js';
import { clearTuck, computeTuck } from './tuck.js';
import { SHELLS, STAND, cutShell, edgesOf, fieldOf, landmarks, sewNormals, skirtTube } from './shell.js';

const { smoothstep, lerp } = THREE.MathUtils;

// Střih zůstává v klidových souřadnicích, i když už je postava v pohybu.
export function patternFor(shape, item, length = 'mid', highLimit = Infinity) {
  const { position0, weights, bones } = shape.skin;
  const y = (name) => shape.byName.get(name).pos.y;
  const band = item === 'bandeau';

  const trunk = shape.bones.map((b) => /^(pelvis|spine_|thigh_)/.test(b.name));
  const inside = new Uint8Array(weights.length / 4);
  for (let i = 0; i < inside.length; i++) {
    let share = 0;
    for (let j = 4*i; j < 4*i+4; j++) if (trunk[bones[j]]) share += weights[j];
    inside[i] = Number(share > 0.5);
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
  const low = band ? high - 0.068 : lerp(y('thigh_l'), y('calf_l'), { short: 0.2, mid: 0.45, knee: 0.85 }[length] ?? 0.45);

  high = Math.min(high, highLimit);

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
export function binding(attrs, a, b, t) {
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

export function cutLinen(shape, pattern, index = shape.skin.index, covers = []) {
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
    let gap = band ? 0.0018 + 0.001*(1-hem) : 0.0024 + 0.0018*gathers;
    if (!band) gap *= 0.38 + 0.62*smoothstep(Math.abs(rest.x) + Math.abs(rest.z), 0.02, 0.09);
    if (edge < 1e-6) lining.set(v,p.clone().addScaledVector(n,-0.002*scale));
    p.addScaledVector(n, scale * (gap + hem*0.0006));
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
    if (covers.some(f => f[a] > 0.016 && f[b] > 0.016 && f[c] > 0.016)) continue;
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
    for (const node of points.values()) node.p.z += Math.sign(node.dz) * Math.min(Math.abs(node.dz), 0.0003 * scale);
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
  return sewNormals(geometry, outerCount);
}

// Vzhled materiálů: drsnost, lesk vláken a hustota vazby (0 = bez vazby, kůže).
const MATERIALS = {
  steel: { thickness: 0.003, roughness: 0.44, sheen: 0, sheenColor: 0xeeeeee, weave: 0 },
  linen: { thickness: 0.0012, roughness: 0.91, sheen: 0.32, sheenColor: 0xefdfbf, weave: 3300 },
  wool: { thickness: 0.0024, roughness: 0.96, sheen: 0.28, sheenColor: 0x9a9184, weave: 1400 },
  leather: { thickness: 0.002, roughness: 0.52, sheen: 0, sheenColor: 0x000000, weave: 0 },
};

function fabric(body, height, item, material) {
  if (item === 'clasp') return new THREE.MeshStandardMaterial({ color: '#dca854', metalness: 0.55, roughness: 0.32, vertexColors: true, side: THREE.DoubleSide });
  if (GARMENTS[item].rigid) return gearMaterial({material, item});
  const { weave, roughness, sheen, sheenColor } = MATERIALS[material];
  /** @type {any} */
  const mat = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, roughness, sheen, sheenColor, metalness: material === 'steel' ? 0.56 : 0 });
  const cutHeight = mat.cutHeight = { value: height };
  mat.look = { value: [0, 0], print: '', trim: null };
  // Bez vlastního klíče by three.js dal všem látkám program té, která se přeložila první.
  mat.customProgramCacheKey = () => (TRIMMED.includes(item) ? 'fabric-trimmed' : 'fabric');
  mat.standCollar = { value: false };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.motion = body.life.motion;
    shader.uniforms.headCenter = { value: body.hair.surface.center0 };
    shader.uniforms.braies = { value: item === 'braies' };
    shader.uniforms.weave = { value: weave };
    shader.uniforms.cutHeight = cutHeight;
    shader.uniforms.standCollar = mat.standCollar;
    shader.uniforms.neckBase = { value: new THREE.Vector2(body.shape.byName.get('neck_01').pos.y + STAND.back, body.shape.byName.get('neck_01').pos.z) };
    shader.uniforms.outerStyle = { value: ({ vest: 1, coat: 2, gambeson: 3, mail: 4, cape: 5 })[item] ?? 0 };
    shader.uniforms.shoe = { value: item === 'shoes' };
    shader.uniforms.knee = { value: body.shape.byName.get('calf_l').pos.y };
    shader.uniforms.waistY = { value: body.shape.byName.get('spine_01').pos.y + 0.022 };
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
      uniform float weave;
      uniform bool braies, shoe, standCollar;
      uniform vec2 neckBase;
      uniform float knee, waistY, outerStyle;
      ${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
      // Záhyby u kloubů a pod pasem, podélné švy na bocích.
      vec3 q = clothPoint;
      float joint = exp(-abs(q.y-knee)*17.0) + exp(-abs(q.y-waistY)*32.0);
      float sleeve = smoothstep(0.18,0.28,abs(q.x));
      joint += sleeve * exp(-abs(abs(q.x)-0.37)*23.0) + exp(-abs(q.y-waistY+0.17)*26.0);
      float phase = (q.y + sleeve*abs(q.x)*0.68 + 0.013*sin(q.z*38.0+q.x*14.0)) * (weave == 0.0 ? 128.0 : weave == 1400.0 ? 184.0 : 266.0);
      float seam = abs(q.z - 0.01 - 0.014*sin(q.y*7.0));
      if (outerStyle != 5.0) diffuseColor.rgb *= 1.0 + 0.04 * joint * sin(phase) - 0.18 * (1.0-smoothstep(0.0007,0.002+fwidth(seam),seam));
      if (shoe) diffuseColor.rgb *= mix(0.32, 1.0, smoothstep(0.013,0.017,q.y));
      // Šev, kterým je stojatý límec přišitý ke košili nebo kabátu.
      if (standCollar && abs(q.x) < 0.12) {
        float level = abs(q.y - neckBase.x + ${STAND.slope.toFixed(3)} * (q.z - neckBase.y));
        diffuseColor.rgb *= 1.0 - 0.42 * (1.0 - smoothstep(0.0008, 0.0018 + fwidth(level), level));
      }
      float hem = min(fabricUV.y,cutHeight-fabricUV.y);
      if (outerStyle == 4.0) {
        vec2 chain = fabricUV;
        chain.x = q.x+0.6*q.z;
        chain.y = q.y;
        chain *= vec2(108.0,155.0);
        chain.x += mod(floor(chain.y),2.0)*0.5;
        float ring = abs(length(fract(chain)-0.5)-0.36);
        float detail = 1.0-smoothstep(0.4,1.7,length(fwidth(chain)));
        diffuseColor.rgb *= mix(0.77,1.3-smoothstep(0.04,0.15,ring),detail);
      }
      if (outerStyle > 0.0 && outerStyle < 4.0) {
        float placket = abs(q.x);
        float front = smoothstep(0.025,0.07,q.z);
        float row = mod(q.y-waistY+0.035,0.07)-0.035;
        float button = 1.0-smoothstep(0.006,0.008,length(vec2(placket,row)));
        diffuseColor.rgb *= 1.0 - 0.29 * front * (1.0-smoothstep(0.011,0.013,placket));
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.67,0.39,0.12),front*button);
        if (outerStyle > 2.5) {
          vec2 quilt = abs(fract(vec2(q.x+q.z+q.y,q.x+q.z-q.y)*12.0)-0.5);
          diffuseColor.rgb *= 0.72 + 0.28*smoothstep(0.0,0.12,min(quilt.x,quilt.y));
        }
      }
      float px = max(fwidth(hem),0.0001);
      float stitch = 1.0-smoothstep(0.0003,0.0006+px,abs(hem-0.007));
      vec2 thread = weave > 0.0 ? sin(fabricUV*weave)*(1.0-smoothstep(vec2(0.0003),vec2(0.001),fwidth(fabricUV*weave/3300.0))) : vec2(0.0);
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
      `).replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      // Přehnutý lem má normálu vnější látky, aby se od ní v ohybu neoddělil. Stínuje se podle skutečné plochy.
      if (hem < 0.00001) normal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));`);
    finish(shader, material, mat.look, TRIMMED.includes(item));
    shader.vertexShader = priorityVertex(shader.vertexShader);
  };
  return mat;
}

// Střih bez barvy a stavu látky: jejich změna nic nepřestavuje.
const cutOf = ({ color, ...cut }) => { for (const key of SURFACE) delete cut[key]; return cut; };
function dye(mesh, g) {
  if (!mesh) return;
  mesh.material.color.set(g.color);
  if (mesh.material.look) Object.assign(mesh.material.look, { value: surfaceLook(g), print: printOf(g, g.material ?? GARMENTS[g.item].material), trim: trimOf(g) });
  if (mesh.material.standCollar) mesh.material.standCollar.value = g.collar === 'stand';
}

// Kus se rozpadá na části: tunika = slupka trupu a rukávů + trubice šosů.
// Jen tyto kusy se kladou přes šosy sukně; ostatní (boty, rukavice) leží na těle.
const ROOM = 0.03; // m, o kolik nejvýš volná spodní vrstva zesílí nohu pod splývavými šosy
const OVER_TUBES = new Set(['tunic','gambeson','mail','coat','armor','cape','belt']);
// Leží kus g přes vrstvu pod ním? Nízké boty jdou pod nohavice kalhot, vysoké přes ně.
const lies = (g, layer) => !layer.key.endsWith(':tube') || OVER_TUBES.has(g.item) || (g.item === 'vest' && layer.item === 'shirt');
const LANDMARK_PROBE = { waist: 1, hip: 1, crotch: 1, knee: 0.5, ankle: 0.1 };
const skirtOrder = (g) => ['waist', 'hip', 'thigh', 'knee'].indexOf(g?.length);
// Tunika k bokům nemá šosy. Ženské spodní prádlo má navíc prsní ovin.
const partsOf = (g) => {
  const tube = SHELLS[g.item]?.tube?.(LANDMARK_PROBE, g);
  const parts = !tube || SHELLS[g.item].field ? [g.item] : [];
  if (tube) parts.push(g.item + ':tube');
  if (g.item === 'cape') parts.push('cape:clasp');
  if (g.item === 'armor' && g.extent === 'full') parts.push('armor:legs');
  return parts;
};
// Části prádla úplně zakryté svrchními kusy se nekreslí.
function coversFor(shape, g, outfit) {
  const candidates = g.item === 'braies' ? ['trousers', 'hose'] : ['shirt', 'tunic', 'vest', 'gambeson', 'mail', 'coat'];
  const above = outfit.filter(o => candidates.includes(o.item));
  const fields = above.map(o => fieldOf(shape, o.item, o).field);
  const skirt = g.item === 'braies' && outfit.find(o => o.item === 'skirt');
  const tube = skirt && SHELLS.skirt.tube(landmarks(shape), skirt);
  const pattern = patternFor(shape, g.item, g.length, tube ? tube.bottom + 0.06 : Infinity);
  // U delší sukně je lem spodků bezpečně zakrytý. Pod krátkou necháme přesah pod jejím lemem.
  const hidden = (tube && tube.bottom < pattern.low - 0.035) || fields.some(field => {
    for (let i = 0; i < field.length; i++) {
      if (!pattern.inside[i]) continue;
      const y = pattern.height(i);
      if (y < pattern.low - 0.012 || y > pattern.high) continue;
      // Spodky i kalhoty mají společný pas.
      if (field[i] < (pattern.band ? 0.008 : Math.min(0.008, pattern.high - y - 0.001))) return false;
    }
    return true;
  });
  return { hidden, fields, pattern, signature: [pattern.high, ...above.map(({ color, ...cut }) => cut)] };
}

// Bity pro pas, hrudník, paže a nohy. Vzdálené kusy se navzájem neovlivní.
const zones = { legs: 9, belt: 1, mail: 15, cape: 15, armor: 7, hat: 16, helmet: 16, vest: 7, gambeson: 15, coat: 15, braies: 1, bandeau: 2, shirt: 7, hose: 9, trousers: 9, skirt: 9, gloves: 4, shoes: 8, tunic: 15 };
// Kukla sahá na ramena, dlouhá košile na nohy.
const zoneOf = (g) => (g.type === 'coif' ? 6 : g.item === 'shirt' && g.length === 'above' ? 15 : zones[g.item]);
// Pořadí vrstev zevnitř ven. Boty jdou přes úzké kalhoty, ale pod rovné a široké nohavice a vždy pod sukni.
const order = Object.keys(garments);
function layered(outfit) {
  // Košile pod sukní je zastrčená.
  outfit = [...outfit].sort((a,b) => order.indexOf(a.item) - order.indexOf(b.item));
  if (outfit.some((g) => g.item === 'skirt')) outfit = outfit.map((g) => (g.item === 'shirt' ? { ...g, tucked: true, length: g.length === 'above' ? 'hip' : g.length } : g));
  // Pod plechovou rukavicí je kožená, ne naopak.
  const gloves = outfit.find((g) => g.item === 'gloves');
  if (gloves && outfit.some((g) => g.item === 'armor' && g.extent !== 'body')) {
    outfit = outfit.filter((g) => g !== gloves);
    outfit.splice(outfit.findIndex((g) => g.item === 'armor'), 0, gloves);
  }
  // Plášť visí přes ruce i s rukavicemi.
  const cape = outfit.find((g) => g.item === 'cape');
  if (cape) outfit = [...outfit.filter((g) => g !== cape), cape];
  // Dlouhá košile by zpod šorcu koukala.
  if (outfit.some((g) => g.item === 'armor' && g.extent !== 'body')) outfit = outfit.map((g) => (g.item === 'shirt' && ['hip', 'above'].includes(g.length) && !g.tucked ? { ...g, length: 'waist' } : g));
  const shoes = outfit.find((g) => g.item === 'shoes');
  if (!shoes) return outfit;
  const rest = outfit.filter((g) => g !== shoes);
  const tight = rest.find((g) => g.item === 'trousers' && g.fit === 'tight');
  const after = tight ?? rest.filter((g) => g.item === 'hose' || g.item === 'braies').at(-1);
  const at = after ? rest.indexOf(after) + 1 : 0;
  // Pod nohavicemi boty neodstávají, jinak by se kalhoty dole rozšířily jako zvon.
  const tucked = rest.some((g) => g.item === 'trousers' && g.fit !== 'tight');
  return [...rest.slice(0, at), tucked ? { ...shoes, tucked } : shoes, ...rest.slice(at)];
}

// Zachováme přesahy lemů i trojúhelníky kolem výstřihu a průramků.
// Řezané vrcholy nemají jednoznačný protějšek na těle, ty nikdy nevyřadíme.
// Jak moc kus smáčkne měkký objem vrstev pod sebou (0 = obtiskne je celé, 1 = zbude jen pevná látka).
// Těžký kabát nebo prošívanice spodní prádlo a košili téměř splácnou, košile přes spodky jen trochu.
const PRESS = { armor: 0.92, legs: 0.92, coat: 0.88, gambeson: 0.88, mail: 0.92, vest: 0.7, tunic: 0.6, shirt: 0.55, trousers: 0.6, hose: 0.95, skirt: 0.85, gloves: 0.9, shoes: 0.9 };
// Jak moc kus drží vlastní tvar, když ho smáčkne další vrstva (0 = zbude jen látka, 1 = nesmáčkne se).
const FIRM = { gambeson: 0.8, mail: 1, vest: 0.4 };
// U lemu vrchní kus přechází přes plný objem spodního, dál od okraje ho postupně mačká. Spodní vrstva
// se pod ním stáhne (fitInnerLayers), takže klesá spolu s ním a nikde neprorazí.
const PRESSED = { from: 0.004, to: 0.04 };
// Hluboko pod vrchním kusem se spodní vrstva vůbec nekreslí.
const MASKED = 0.028;

// Spodní kus se pod vrchním, který ho mačká, stáhne k tělu: nejdál k vnitřní ploše vrchního kusu.
// Původní tvar se pamatuje, aby se po svlečení vrchního kusu vrátil.
function fitInnerLayers(layers, shape) {
  const skin = shape.skin.position, scale = shape.metrics.size;
  const p = new THREE.Vector3(), s = new THREE.Vector3();
  for (const [i, { mesh }] of layers.entries()) {
    if (!mesh.envelope?.nearest.length) continue;
    const position = mesh.geometry.attributes.position;
    const geo = mesh.geometry.userData;
    if (geo.loose) position.array.set(geo.loose);
    else geo.loose = position.array.slice();
    position.needsUpdate = true;
    const covers = layers.slice(i + 1).filter(l => PRESS[l.item] && l.mesh.envelope).map(l => l.mesh.envelope);
    if (!covers.length) continue;
    const nearest = mesh.envelope.nearest; // i vrcholy na lemu, které leží mezi dvěma vrcholy kůže
    for (let v = 0; v < position.count; v++) {
      const a = nearest[v];
      if (a == null || a < 0) continue;
      let cap = Infinity;
      for (const e of covers) if (e.field[a] > 0) cap = Math.min(cap, e.inner[a] - e.hem - 0.0008);
      if (cap === Infinity) continue;
      p.fromBufferAttribute(position, v);
      s.fromBufferAttribute(skin, a);
      const d = p.distanceTo(s) / scale;
      if (d > cap) position.setXYZ(v, ...s.lerp(p, Math.max(cap, 0.0005) / d).toArray());
    }
  }
}

// Z dlouhých šosů prošívanice pod kroužkovou košilí je vidět jen kus pod jejím lemem. Skrytá část se nekreslí
// a košili neodtlačuje. Kousek nad lemem zůstává, aby při pohybu nevznikla mezera.
const OVERLAP = 0.1;
// Výška lemu živůtku uprostřed vpředu a vzadu, rukávy sem nezasahují.
const hemOf = (mesh, scale) => {
  const p = mesh.geometry.attributes.position;
  let hem = Infinity;
  for (let v = 0; v < p.count; v++) if (Math.abs(p.getX(v)) < 0.05 * scale) hem = Math.min(hem, p.getY(v));
  return hem;
};
function maskSkirts(parts, shape) {
  const scale = shape.metrics.size;
  const span = (attr) => attr.array.reduce(([lo, hi], v, i) => (i % 3 === 1 ? [Math.min(lo, v), Math.max(hi, v)] : [lo, hi]), [Infinity, -Infinity]);
  // Horní část volných šosů je zasunutá pod tuhými lamelami šorcu.
  let limit = !parts.has('armor') ? Infinity : hasFaulds(parts.get('armor')) ? landmarks(shape, true).hip + 0.035 * scale : landmarks(shape, true).waist + 0.01 * scale;
  // behind: totéž vzadu pod rozepnutým kabátem. Přední polovina zůstává, tu rozevřené šosy odkryjí.
  let behind = Infinity;
  const { centerZ } = landmarks(shape, true), back = (p, v) => p.getZ(v) < centerZ - 0.3 * Math.abs(p.getX(v));
  for (const key of ['coat:tube', 'mail:tube', 'gambeson:tube', 'tunic:tube', 'skirt:tube', 'shirt:tube']) { // zvenku dovnitř, sukně leží přes košili
    const mesh = parts.get(key), shell = parts.get(key.replace(':tube', ''));
    if (!mesh) {
      // Kus bez šosů (krátký kabát) leží na těle: co je pod ním výš než jeho lem, se nekreslí.
      if (shell?.envelope && !shell.open) limit = Math.min(limit, hemOf(shell, scale) + 0.05 * scale);
      continue;
    }
    const rest = mesh.geometry.attributes.restPosition;
    const [bottom, top] = span(rest);
    if (mesh.cloth.open) { // rozepnutý kabát vpředu nic nezakrývá
      behind = Math.min(behind, bottom + 0.1 * scale);
      continue;
    }
    mesh.cloth.hidden = Math.max(0, Math.min(1, (top - limit) / (top - bottom)));
    let index = mesh.fullIndex;
    if (Math.min(limit, behind) < top) {
      const keep = [], idx = index.array;
      for (let t = 0; t < idx.length; t += 3) if ([0, 1, 2].some((c) => { const v = idx[t + c], y = rest.getY(v); return y < limit && !(y > behind && back(rest, v)); })) keep.push(idx[t], idx[t + 1], idx[t + 2]);
      index = new THREE.BufferAttribute(Uint32Array.from(keep), 1);
    }
    swapIndex(mesh.geometry, index);
    mesh.cutIndex = index;
    limit = Math.min(limit, bottom + OVERLAP * scale);
  }
}

// Kusy, jejichž splývavé šosy leží nahoře těsně na vlastním živůtku až k jeho okraji.
const SEATED = ['shirt', 'tunic', 'gambeson', 'mail', 'coat'];
const seatedParts = (parts) => SEATED.filter((item) => parts.get(item + ':tube')?.cloth.seated);

// Vrstvy pod šosy položenými na živůtku nejsou vidět a nekreslí se.
function seatMask(parts, shape) {
  const { position: y, position0: at } = shape.skin, { waist } = landmarks(shape, true), { neckZ } = landmarks(shape), seated = seatedParts(parts);
  for (const item of SEATED) {
    const envelope = parts.get(item)?.envelope;
    // U rozepnutých předních krajů je spodní vrstva vidět i kousek pod látkou.
    const inside = (i) => !parts.get(item + ':tube').cloth.open || at[3 * i + 2] < neckZ || Math.abs(at[3 * i]) > 0.12;
    if (envelope) envelope.mask = seated.includes(item) ? Float32Array.from(envelope.field, (f, i) => (y.getY(i) < waist && f > 0.004 && inside(i) ? f + MASKED : f)) : undefined;
  }
}

// Živůtek pod vlastními šosy není vidět, jeho okraj by jimi jen vykukoval. Stejně tak horní okraj spodků, pokud kus není rozepnutý.
function trimSeat(parts, shape) {
  const seated = seatedParts(parts), { waist } = landmarks(shape, true), size = shape.metrics.size;
  const trim = (mesh, index, hidden) => {
    const idx = index.array, keep = [];
    for (let t = 0; t < idx.length; t += 3) if (![0, 1, 2].every((c) => hidden(idx[t + c]))) keep.push(idx[t], idx[t + 1], idx[t + 2]);
    mesh.cutIndex = new THREE.BufferAttribute(Uint32Array.from(keep), 1);
    swapIndex(mesh.geometry, mesh.cutIndex);
  };
  // Pas i šosy už odpovídají výšce postavy. restPosition živůtku a spodků patří původnímu tělu.
  for (const item of seated) {
    const bodice = parts.get(item), { position: p } = bodice.geometry.attributes, { part } = bodice.geometry.userData;
    trim(bodice, bodice.cutIndex, (i) => part[i] !== 'arm' && p.getY(i) < waist - 0.012 * size);
  }
  const braies = parts.get('braies'), closed = seated.some((item) => !parts.get(item + ':tube').cloth.open);
  if (braies) {
    const p = braies.geometry.attributes.position;
    trim(braies, braies.fullIndex, (i) => closed && p.getY(i) > waist - 0.095 * size);
  }
}

function maskInnerLayers(layers) {
  for (const [i, { mesh, item }] of layers.entries()) {
    if (!mesh.envelope) continue;
    // Pod každým tvarovaným kusem, který spodní vrstvu mačká, se zakrytá část nekreslí (splácnutá by prorážela).
    const covers = layers.slice(i + 1).filter(l => PRESS[l.item]).map(l => l.mesh.envelope).filter(Boolean);
    const geo = mesh.geometry;
    if (geo.index !== mesh.fullIndex) {
      geo.dispose();
      geo.setIndex(mesh.fullIndex);
    }
    mesh.cutIndex = mesh.fullIndex; // co z kusu zbude po zakrytí, z toho vychází zjednodušení
    if (!covers.length) continue;
    const idx = mesh.fullIndex.array, owner = mesh.envelope.owner;
    const keep = [];
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t+1], c = idx[t+2];
      if (!covers.some(e => (e.mask ?? e.field)[owner[a]] > MASKED && (e.mask ?? e.field)[owner[b]] > MASKED && (e.mask ?? e.field)[owner[c]] > MASKED))
        keep.push(a,b,c);
    }
    geo.setIndex(keep);
    mesh.cutIndex = geo.index;
  }
}

// Krátký kabát nebo vesta drží na těle. Splývavá látka se pod nimi hýbe s nimi, jinak by jimi při kroku prošla.
function coverDrapes(layers, shape, belt) {
  const scale = shape.metrics.size, skin = shape.skin.position, { centerZ } = landmarks(shape, true);
  // Opasek látku stáhne: v pásu kolem něj smí být jen tak daleko od kůže, kde leží jeho řemen.
  const strap = belt?.geometry.attributes.position, around = 72, ring = new Float32Array(around).fill(Infinity);
  let low = Infinity, high = -Infinity;
  const turn = (x, z) => ((Math.round(Math.atan2(x, z) / (2 * Math.PI) * around) % around) + around) % around;
  if (strap) {
    const level = belt.geometry.userData.center;
    for (let i = 0; i < strap.count; i++) if (Math.abs(strap.getY(i) - level) < 0.019 * scale) {
      const x = strap.getX(i), z = strap.getZ(i) - centerZ, a = turn(x, z);
      ring[a] = Math.min(ring[a], Math.hypot(x, z));
      low = Math.min(low, strap.getY(i)); high = Math.max(high, strap.getY(i));
    }
    for (let pass = 0; pass < 3; pass++) for (let a = 0; a < around; a++) if (ring[a] === Infinity) ring[a] = Math.min(ring[(a + 1) % around], ring[(a + around - 1) % around]);
  }
  const strapped = (i) => {
    const y = skin.getY(i);
    if (y < low - 0.012 * scale || y > high + 0.012 * scale) return Infinity;
    const x = skin.getX(i), z = skin.getZ(i) - centerZ;
    return ring[turn(x, z)] - Math.hypot(x, z) - 0.003 * scale;
  };
  for (const [i, { mesh }] of layers.entries()) {
    if (!mesh.cloth?.cover) continue;
    const top = mesh.cloth.rest[1], { surface } = mesh.cloth;
    let hem = top;
    // Pod slupkou svrchního kusu se látka přitiskne k tělu, aby ji nenadouvala.
    const shells = layers.slice(i + 1).filter((l) => PRESS[l.item] && l.mesh.envelope).map((l) => l.mesh.envelope);
    surface.cap = shells.length || strap ? Float32Array.from(surface.ids, (a) => shells.reduce((d, e) => (e.field[a] > 0 ? Math.min(d, (e.inner[a] - e.hem - 0.001) * scale) : d), strapped(a))) : null;
    for (const { mesh: over } of layers.slice(i + 1)) {
      if (over.cloth || !over.envelope) continue;
      hem = Math.min(hem, hemOf(over, scale));
    }
    mesh.cloth.cover((top - hem) / scale);
  }
}

const SKIN = 100; // číslo vrstvy kůže, oděvy jsou číslované od nuly

/**
 * Oblékne model z balíčku character: vznikne body.wardrobe, které se dál řídí metodou update(outfit).
 * Model se musí načítat s patchSkin: tuckShader, jinak bude místy vidět kůže, která leží v látce.
 * @param {import('@chargen/character').Body} body
 * @param {() => void} [onCount] ohlásí změnu počtu trojúhelníků
 * @returns {import('@chargen/character').Body & { wardrobe: Wardrobe }} tentýž model
 */
export function addWardrobe(body, onCount) {
  Promise.all([loadPrints(), loadTrims()]).catch((error) => console.error('Vzory látek se nenačetly.', error)); // bez nich je oblečení hladké
  const wardrobe = new Wardrobe(body, body.simplify, onCount);
  body.attachments.push(wardrobe);
  return Object.assign(body, { wardrobe });
}

/** Oblečení jedné postavy. Vytvoří ho addWardrobe. */
export class Wardrobe {
  /**
   * @param {import('@chargen/character').Body} body
   * @param {?import('@chargen/common').Simplify} simplify
   * @param {() => void} [onCount] ohlásí změnu počtu trojúhelníků
   */
  constructor(body, simplify, onCount) {
    this.simplify = simplify;
    this.onCount = onCount;
    this.body = body;
    this.skinSource = body.source ?? new SkinSource(body);
    this.parts = new Map();
    this.loose = new Loose({
      meshes: () => (this.moving ?? []).filter((mesh) => mesh.cloth),
      compute: (time, frames) => this.move(time, { cloth: true, rough: frames > 2 }),
      growth: 0.4,
    });
    this.revision = 0;
    this.top = -Infinity;
    this.budget = Infinity; // nejvyšší počet trojúhelníků všech oděvů
    // Nejdřív oděvy, pak odkrytá kůže podle nich, aby se vrstvy neprotnuly.
    this.reduceClothes = latest(async () => {
      // Plná síť plátů je mnohem hustší než u ostatních oděvů. Bez vyvážení by na ně z limitu skoro nic nezbylo.
      const size = (mesh) => mesh.cutIndex.count / 3, weight = (mesh) => size(mesh) * (mesh.thin && !mesh.cloth ? 0.3 : 1), all = [...this.parts.values()];
      const total = all.reduce((n, mesh) => n + weight(mesh), 0), reduce = this.simplify && all.reduce((n, mesh) => n + size(mesh), 0) > this.budget;
      if (!reduce) for (const mesh of this.parts.values()) swapIndex(mesh.geometry, mesh.cutIndex);
      else {
        // Odkrytá kůže u lemů nesmí látkou projít.
        const skin = this.source && this.skinPiece(this.bare?.index ?? this.body.shape.skin.mesh.geometry.index.array);
        // Síť splývavé látky se ředí pravidelně, její podíl odpovídá velikosti. Zjednodušení podle klidu by v pohybu řezalo nohy.
        let rest = this.budget;
        for (const mesh of this.parts.values()) if (mesh.thin) {
          const index = mesh.thin(mesh.cutIndex, Math.min(size(mesh), this.budget * weight(mesh) / total));
          swapIndex(mesh.geometry, index);
          rest -= index.count / 3;
        }
        await reduceCover(this.simplify, this.pieces(true), Math.max(1, rest), { obstacles: skin && this.obstacle([skin]) });
      }
      if (this.simplify && this.bare) await this.reduceSkin(this.bare);
      this.onCount?.();
    });
  }

  // reduced = jen kusy, které se zjednodušují; splývavá látka a pláty mají vlastní pravidelné ředění.
  pieces(reduced = false) {
    const matrices = this.skinSource.bends();
    return [...this.parts.values()].map((mesh, i) => {
      if (reduced && mesh.thin) return null;
      const { geometry } = mesh;
      const position = mesh.still ?? geometry.attributes.position.array.slice();
      return {
        geometry, position, full: mesh.cutIndex, current: () => mesh.cutIndex,
        // Volnou látku vede simulace, zkušební pózy pro ni neplatí.
        bends: matrices.map((m) => (mesh.still ? position : bent(geometry.attributes, position, m))),
        layer: mesh.still ? -1 : i,
      };
    }).filter(Boolean);
  }

  skinPiece(index) {
    const { mesh, position } = this.body.shape.skin;
    const points = position.array.slice();
    return { index, position: points, bends: this.skinSource.bends().map((m) => bent(mesh.geometry.attributes, points, m)), layer: SKIN };
  }

  // Neměnné vrstvy pro kontrolu průniků, spojené do jedné sítě.
  obstacle(pieces) {
    const count = pieces.reduce((n, p) => n + p.position.length / 3, 0);
    const layer = new Int8Array(count);
    const poses = [0, ...this.skinSource.bends().map((_, i) => i + 1)].map(() => new Float32Array(count * 3));
    const index = [];
    let start = 0;
    for (const p of pieces) {
      [p.position, ...p.bends].forEach((points, i) => poses[i].set(points, start * 3));
      layer.fill(p.layer, start, start + p.position.length / 3);
      for (const i of p.index) index.push(i + start);
      start += p.position.length / 3;
    }
    return { index: Uint32Array.from(index), layer, poses };
  }

  /** Vrátí kůži původní síť. */
  unmask() {
    if (!this.source) return;
    const skin = this.body.shape.skin.mesh;
    skin.geometry.dispose();
    skin.geometry = this.source;
    clearTuck(this.source);
    clearPriority(this.source);
    this.source = this.bare = null;
  }

  /**
   * Oblékne postavu. Nezměněné kusy se znovu nestřihají.
   * @param {import('./types.js').Piece[]} worn
   */
  update(worn) {
    const outfit = worn.map((g) => ({ ...g, material: GARMENTS[g.item].material }));
    const body = this.body, skin = body.shape.skin.mesh;
    // Při nízkém detailu může velký trojúhelník těla protnout jemný oděv.
    // Střih i maska proto musí vycházet ze stejné nezakryté triangulace.
    const original = (this.source ?? skin.geometry).index;
    // Lemy ponechávají málo prostoru pro redukci uvnitř oděvu. Stříháme
    // v plném detailu zdrojového modelu a zjednodušíme jen odkryté tělo.
    const index = body.shape.skin.index;
    const dirty = this.shape !== body.shapeUsed || this.index !== index || this.original !== original;
    this.original = original;
    // Spodní kus úplně schovaný pod svrchním se nekreslí (prádlo pod kalhotami).
    const signature = JSON.stringify(outfit.map(cutOf));
    if (!dirty && this.signature === signature && this.source) {
      for (const g of outfit) for (const key of partsOf(g)) if (key !== 'cape:clasp') dye(this.parts.get(key), g);
      return;
    }
    // Další vrstvy se měří na plném střihu těch spodních.
    for (const mesh of this.parts.values()) swapIndex(mesh.geometry, mesh.cutIndex);
    const keys = new Map(), covers = new Map();
    for (const g of layered(outfit)) {
      if (g.item === 'braies' || g.item === 'bandeau') {
        const mask = coversFor(body.shape, g, outfit);
        if (mask.hidden) continue;
        covers.set(g.item, mask);
      }
      for (const key of partsOf(g)) keys.set(key, g);
      // Šosy prošívanice, které kroužková košile celé zakryje, by ji jen nafoukly.
      if (g.item === 'mail' && keys.has('mail:tube') && skirtOrder(keys.get('gambeson:tube')) <= skirtOrder(g)) keys.delete('gambeson:tube');
    }
    // Pláty na nohou leží hned na kalhotách a botách, košile a šosy padají až přes ně.
    if (keys.has('armor:legs')) {
      const list = [...keys].filter(([key]) => key !== 'armor:legs');
      const after = list.findLastIndex(([, g]) => ['braies', 'hose', 'trousers', 'shoes'].includes(g.item)) + 1;
      list.splice(after, 0, ['armor:legs', { ...keys.get('armor:legs'), item: 'legs' }]);
      keys.clear();
      for (const [key, g] of list) keys.set(key, g);
    }
    let changed = false;
    for (const [key, mesh] of this.parts) {
      if (keys.has(key)) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
      this.parts.delete(key);
      changed = true;
    }
    // Vrstvy jdou zevnitř ven: každý kus se odsadí od toho, co je pod ním (pole under, v metrech).
    const n = body.shape.skin.position0.length / 3;
    const layers = []; // hotové vrstvy pod právě stavěným kusem
    for (const [key, g] of keys) {
      const { item } = g;
      let mesh = this.parts.get(key);
      const cut = cutOf(g);
      const below = layers.filter(layer => (zoneOf(g) & zones[layer.item]) && lies(g, layer)
        // Živůtek končí nad lemem spodního živůtku. Šosy pod ním začínají skryté a nafoukly by ho.
        && !(layer.key === 'gambeson:tube' && ['mail', 'coat'].includes(key) && keys.has(key + ':tube')));
      const armor = item === 'belt' || item === 'cape' ? this.parts.get('armor') : null;
      const belt = item === 'cape' ? this.parts.get('belt') : null;
      const signature = below.map((layer) => layer.key + layer.cut).join(';') + JSON.stringify([cut, covers.get(key)?.signature, armor?.revision, belt?.revision]);
      if (!mesh || dirty || mesh.signature !== signature) {
        // under: vnější povrch spodních vrstev, solid: jen jejich pevná látka (viz SOLID níže).
        // still: jen to, co se hýbe s tělem, bez volně visících šosů.
        const under = new Float32Array(n), solid = new Float32Array(n), still = new Float32Array(n);
        for (const layer of below) {
          for (let i = 0; i < n; i++) {
            under[i] = Math.max(under[i], layer.thickness[i]);
            solid[i] = Math.max(solid[i], layer.solid[i]);
            if (!layer.mesh.cloth) still[i] = Math.max(still[i], layer.thickness[i]);
          }
        }
        const supports = below.map(layer => layer.mesh);
        if (armor) supports.push(armor);
        if (belt && !supports.includes(belt)) supports.push(belt);
        const built = this.build(key, g, under, index, covers.get(key), solid, supports, still);
        const style = key === 'cape:clasp' ? 'clasp' : item === 'legs' ? 'armor' : g.type === 'coif' ? 'mail' : item;
        if (mesh && (mesh.fabric !== g.material || mesh.style !== style)) {
          mesh.material.dispose();
          mesh.material = fabric(body, built.height, style, g.material);
        }
        if (mesh) {
          mesh.geometry.dispose();
          mesh.geometry = built.geometry;
          mesh.pattern = built.pattern;
          changed = true; // jiný střih zakrývá jinou kůži, maska se musí přepočítat
        } else {
          mesh = new THREE.SkinnedMesh(built.geometry, fabric(body, built.height, style, g.material));
          mesh.name = key === 'bandeau' ? 'prsní ovin' : garments[item] ?? garments.armor;
          mesh.pattern = built.pattern;
          mesh.bind(skin.skeleton, skin.bindMatrix);
          mesh.frustumCulled = false;
          mesh.castShadow = mesh.receiveShadow = true;
          skin.add(mesh);
          this.parts.set(key, mesh);
          changed = true;
        }
        if (mesh.material.cutHeight) mesh.material.cutHeight.value = built.height;
        mesh.fabric = g.material;
        mesh.open = g.closure === 'open';
        mesh.style = style;
        mesh.cloth = built.cloth ?? (built.grid ? new Drape(mesh, { ...built.grid, width: g.width ?? item, still: built.still }, body.shape, g.material, built.under) : null);
        mesh.revision = ++this.revision;
        mesh.signature = signature;
        mesh.thickness = (!mesh.cloth?.full && mesh.cloth?.measured?.(body.shape, built.thickness)) || built.thickness; // sukně je volná od pasu, pro ni platí odhad ze střihu
        mesh.solid = built.solid ?? built.thickness;
        mesh.envelope = built.envelope;
        mesh.radius = built.radius;
        mesh.articulation = built.articulation;
        mesh.thin = built.thin ?? (mesh.cloth?.thin && ((cut, target) => mesh.cloth.thin(cut, target)));
        mesh.fullIndex = mesh.cutIndex = mesh.geometry.index;
        // Volná látka a plášť se hýbou. Zjednodušujeme je v podobě, ve které byly ušité.
        mesh.still = mesh.cloth || key === 'cape:clasp' || mesh.articulation ? mesh.geometry.attributes.position.array.slice() : null;
        // Na volné nohavici je podkladová noha užší. Vzor patří na hotový střih.
        // Simulované díly už mají kopii počáteční polohy pro zjednodušování.
        mesh.geometry.setAttribute('cutPoint', mesh.still
          ? new THREE.BufferAttribute(mesh.still, 3) : mesh.geometry.attributes.position);
      }
      // Co kus zakrývá, to další vrstva obalí.
      if (mesh.thickness) layers.push({ key, item, mesh, cut: mesh.revision, thickness: mesh.thickness, solid: mesh.solid });
      if (key !== 'cape:clasp') dye(mesh, g);
    }
    // Prostor pro lokty a ruce měříme jen v horní části volných oděvů.
    body.shape.rig.clothRadius = 0;
    for (const mesh of this.parts.values()) if (mesh.cloth) {
      body.shape.rig.clothRadius = Math.max(body.shape.rig.clothRadius, mesh.cloth.hipRadius);
    }
    this.moving = [...keys.keys()].map(k=>this.parts.get(k)).filter(m=>m.cloth || m.articulation);
    this.signature = signature;
    // Zakryté kusy si ponechají objem i původní index pro další převlečení.
    if (changed) {
      coverDrapes(layers, body.shape, this.parts.get('belt'));
      fitInnerLayers(layers, body.shape);
      seatMask(this.parts, body.shape);
      maskInnerLayers(layers);
      trimSeat(this.parts, body.shape);
      maskSkirts(this.parts, body.shape);
    }
    // Nejvyšší místo oděvů v klidové póze: změna tvaru nad ním oděvy nepřestaví.
    this.top = -Infinity;
    for (const mesh of this.parts.values()) {
      mesh.geometry.computeBoundingBox();
      this.top = Math.max(this.top, mesh.geometry.boundingBox.max.y);
    }
    body.shape.rig.cuirass = this.parts.has('armor');
    // Pláty na vnitřní straně nohou potřebují místo, postava se v nich rozkročí.
    body.shape.rig.legRoom = this.parts.has('armor:legs') ? 0.06 : 0;
    // Pláty na bocích a na pažích se o sebe nesmějí zasekávat, svěšené ruce jsou dál od těla (°).
    body.shape.rig.armRoom = this.parts.has('armor') ? 8 : 0;
    body.shape.rig.armSwing = this.parts.has('cape:tube') ? 0.6 : 1; // pod pláštěm se paže za chůze kývají míň
    body.shape.rig.outerPadding = layers.reduce((sum, l) => sum + (l.mesh.envelope?.padding ?? 0), this.parts.has('armor') ? 0.026 : 0);
    this.shape = body.shapeUsed;
    this.index = index;
    if (changed) this.unmask();
    if (!this.source && this.parts.size) {
      setPriority([...keys].map(([key, g]) => [key, g.item]), this.parts, skin, skin.geometry, landmarks(body.shape, true), body.shape.metrics.size);
      this.mask(original, index);
    }
    this.reduceClothes();
  }

  // Kůži zakrytou oděvem nekreslíme.
  mask(original, index) {
    const skin = this.body.shape.skin.mesh;
    this.source = skin.geometry;
    const masks = Array.from(this.parts.values(), m => m.pattern.covered);
    const visible = [], idx = index.array;
    for (let i = 0; i < idx.length; i += 3) {
      if (!masks.some(has => has(idx[i]) && has(idx[i+1]) && has(idx[i+2]))) visible.push(idx[i],idx[i+1],idx[i+2]);
    }
    this.tuck(visible);
    const geo = new THREE.BufferGeometry();
    for (const [key, attr] of Object.entries(this.source.attributes)) geo.setAttribute(key,attr);
    geo.setIndex(visible);
    skin.geometry = geo;
    if (original.count < index.count) this.bare = { geometry: geo, index: Uint32Array.from(visible), original: original.array, full: index.array };
  }

  // loose = false: volnou látku spočítá loose, až na ni přijde řada.
  animate(dt, loose = true) { this.move(dt, { plates: true, cloth: loose }); }

  move(dt, { plates = false, cloth, rough = false }) {
    let updated = false;
    const panels = [];
    for (const mesh of this.moving ?? []) {
      if (!(mesh.articulation ? plates : cloth)) continue;
      if (!updated) {
        const skeleton = mesh.skeleton;
        this.body.shape.rig.root.updateMatrixWorld(true);
        skeleton.update();
      }
      updated = true;
      if (mesh.articulation) articulate(mesh);
      else {
        mesh.cloth.step(dt, panels, rough);
        if (mesh.cloth.points) panels.push(mesh.cloth);
      }
    }
  }

  // Geometrie, maska zakryté kůže a tloušťka pro další vrstvy.
  build(key, g, under, index, covers, solid, supports, still) {
    const item = g.item;
    const shape = this.body.shape;
    const n = shape.skin.position0.length / 3;
    if (item === 'cape') {
      const pattern = { covered: () => false };
      if (key === 'cape:clasp') return { geometry: this.parts.get('cape:tube').cloth.clasp, pattern };
      const cloth = new Cape(shape, SHELLS.cape.tube(landmarks(shape, true), g), still, g.material, supports);
      return { geometry: cloth.geometry, pattern, height: 1000, cloth };
    }
    if (item === 'armor' || item === 'legs') {
      return plateArmor(shape, g, item === 'legs' ? 'legs' : 'body');
    }
    if (g.type === 'coif') return mailCoif(shape, under, this.parts.has('armor'));
    if (GARMENTS[item].rigid) return rigidGear(shape, g, under, supports);
    if (key.endsWith(':tube')) {
      const segments = item === 'skirt' ? { narrow: 84, wide: 116 }[g.width] ?? 96 : 84, rowStep = 0.028;
      // Šosy začínají pod živůtkem, spodní vrstvy jsou u jejich horního okraje schované: mačkají se celé.
      const pressed = under.map((u, i) => solid[i] + (u - solid[i]) * (1 - (PRESS[item] ?? 0)));
      const { geometry, thickness, grid, radius } = skirtTube(shape, SHELLS[item].tube, pressed, { ...g, segments, rowStep }, binding, this.parts.get(item)?.geometry, supports);
      if (TRIMMED.includes(item)) sewTrims(geometry, tubeEdges(geometry, grid));
      // Splývavé šosy padají i přes spodní okraj vlastního živůtku.
      const bodice = this.parts.get(item)?.thickness;
      // Volný lem to, co je pod ním, nezmáčkne: od boků dolů počítá s celým objemem kalhot.
      const marks = landmarks(shape, true), height = shape.skin.position, size = shape.metrics.size;
      const contact = pressed.map((t, i) => {
        const y = height.getY(i), full = lerp(t, Math.max(t, under[i]), smoothstep(marks.waist - y, 0.05 * size, (item === 'coat' && g.closure !== 'open' ? 0.3 : 0.15) * size));
        // U švu jde látka zevnitř živůtku plynule ven.
        return bodice ? lerp(bodice[i] - 0.013, Math.max(full, bodice[i] - 0.004), smoothstep(marks.waist - y, 0.05 * size, 0.15 * size)) : full;
      });
      // V pohybu se počítá tloušťka nohy jen s kalhotami a malou rezervou (ROOM). Volnou látku pod sebou si šosy hlídají zvlášť, ta se hýbe jinak než noha.
      const limb = contact.map((c, i) => Math.min(c, Math.max(still[i] + ROOM, bodice?.[i] ?? 0)));
      return { geometry, grid, radius, under: contact, still: limb, pattern: { covered: () => false }, height: 1000, thickness, 
        solid: thickness.map((t) => Math.min(t, 0.004)) };
    }
    if (SHELLS[item]) {
      const { gap, smooth, last, drape } = SHELLS[item];
      const { field, widen, stiff } = fieldOf(shape, item, g);
      const padding = { vest: 0.008, coat: 0.016, gambeson: 0.011, mail: 0.005 }[item] ?? 0;
      const hem = Math.max(MATERIALS[g.material].thickness, padding * 0.55);
      // Měkké spodní vrstvy se pod tužším kusem splácnou: z jejich objemu (řasení, splývání, vůle) zbude
      // jen část, pevná látka zůstává. U okraje kusu je spodní vrstva vidět, tam se nemačká.
      // Spodní okraj živůtku zbroje přechází do šosů, tam pod ním nic nekouká a nesmí odstávat.
      const joined = (item === 'gambeson' || item === 'mail') && g.length !== 'waist' ? landmarks(shape).waist + 0.03 : -Infinity;
      const press = (i) => (g.fit === 'tight' ? 0.9 : PRESS[item] ?? 0) * (shape.skin.position0[3 * i + 1] < joined ? 1 : smoothstep(field[i], PRESSED.from, PRESSED.to));
      const squeeze = (u, i) => solid[i] + (u - solid[i]) * (1 - press(i));
      const pressed = Float32Array.from(under, squeeze);
      const gapOver = (u, i) => Math.max(gap + widen[i], u + hem + 0.001 + Math.max(0, widen[i]));
      const gaps = pressed.map(gapOver);
      // Volná sukně je od těla vzdálená vodorovně. Po normále by ji kus v rozkroku obcházel dolů a z lemu by visel cíp.
      const lift = supports.some((m) => m.cloth?.full) && gaps.map((g, i) => Math.max(0, g - gapOver(squeeze(Math.max(still[i], Math.min(solid[i], 0.004)), i), i)));
      // Uhlazení látku odtáhne od těla víc než samotné odsazení, proto rezerva podle síly uhlazení.
      const edges = TRIMMED.includes(item) ? edgesOf(shape, g) : null;
      const { geometry, offset, owner, nearest } = cutShell(shape, field, gaps, smooth, index, binding, last, drape?.(landmarks(shape, true), g) ?? [], hem, item === 'shoes', stiff,
        supports.find((m) => m === this.parts.get('shirt:tube'))?.radius, lift || null, edges);
      if (edges) sewTrims(geometry, geometry.userData.edges);
      const thickness = Float32Array.from(field, (f, i) => (Math.max(gaps[i] + 0.004 * smooth, offset[i] * 1.15 + 0.002) + 0.0015) * smoothstep(f, -0.03, 0));
      // Co z kusu zbude, když ho smáčkne další vrstva. Vycpaná prošívanice nebo kroužková zbroj se skoro nesmáčknou.
      const firm = Float32Array.from(field, (f, i) => {
        const pressed = Math.min(thickness[i], (solid[i] + hem + 0.0008 + padding * 0.5) * smoothstep(f, -0.03, 0));
        return pressed + (thickness[i] - pressed) * (FIRM[item] ?? 0);
      });
      return { geometry, pattern: { covered: (i) => field[i] > 0.012 }, height: 1000, thickness, solid: firm,
        envelope: { owner, nearest, inner: gaps, outer: thickness, field, padding, hem } };
    }
    // Spodní prádlo: pás kolem trupu (střih podle výšky).
    const { pattern, fields } = covers;
    const thickness = new Float32Array(n);
    const top = pattern.band ? 0.004 : 0.006;
    for (let i = 0; i < n; i++) {
      if (!pattern.inside[i]) continue;
      const h = pattern.height(i);
      thickness[i] = top * smoothstep(Math.min(h - pattern.low, pattern.high - h), -0.06, 0.01); // široký přechod, ať svrchní kus nemá schod
    }
    const firm = thickness.map((t) => t * (MATERIALS[g.material].thickness + 0.0005) / top);
    return { geometry: cutLinen(shape, pattern, index, fields), pattern, height: pattern.high - pattern.low, thickness, solid: firm };
  }

  // Kůže, která leží v látce (paže na boku košile), se kreslí, jen když se od látky odtáhne.
  tuck(visible) {
    if (!this.source) return;
    computeTuck(this.body.shape, this.source, [...this.parts].filter(([key]) => SHELLS[key]).map(([, mesh]) => mesh), visible);
  }

  // Hrany odkryté maskováním a okraje střihu musí při zjednodušování zůstat na místě.
  // Odkryté tělo dostane celý svůj limit: okraje střihu se nezjednodušují a z pouhého podílu by na prsty nic nezbylo.
  // Hlava si nechá stejný podíl trojúhelníků jako bez oblečení.
  async reduceSkin({ geometry, index, original, full }) {
    const { shape } = this.body;
    const region = shape.regions;
    const [seen, kept, all] = [index, original, full].map((list) => countRegions(list, region));
    const targets = [Math.min(seen[0], kept[0]), Math.ceil(seen[1] * Math.min(1, kept[1] / all[1]))];
    const skin = this.skinPiece(index);
    const clothes = this.pieces().map((piece) => ({ ...piece, index: piece.geometry.index.array }));
    const [reduced] = await this.simplify([{
      index: index.slice(),
      ...this.skinSource.of(shape.skin.mesh, original.length / 3),
      uv: geometry.attributes.uv.array,
      triangles: targets[0] + targets[1],
      region, targets,
      border: true,
      guard: { poses: [skin.position, ...skin.bends], layer: new Int8Array(region.length).fill(SKIN), obstacles: this.obstacle(clothes) },
    }]);
    if (shape.skin.mesh.geometry !== geometry) return;
    geometry.dispose();
    geometry.setIndex(new THREE.BufferAttribute(reduced, 1));
    this.tuck(reduced);
  }
}
