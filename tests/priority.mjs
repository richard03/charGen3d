// Přednost vrchní vrstvy: pořadí posunů v hloubce, zakryté části pod šosy a úklid po svlečení.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Matrix4, Quaternion, ShaderLib, Vector3 } from 'three';
import { Rig } from '../packages/character/src/skeleton/rig.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { prepareCorrectives } from '../packages/character/src/body/correct.js';
import { Flesh } from '../packages/character/src/body/flesh.js';
import { Wardrobe } from '../packages/clothes/src/linen.js';
import { piece } from '../packages/clothes/src/outfit.js';
import { landmarks } from '../packages/clothes/src/shell.js';
import { priorityVertex } from '../packages/clothes/src/priority.js';

assert.match(priorityVertex(ShaderLib.standard.vertexShader), /gl_Position = projectionMatrix \* nearer/);
for (const sex of ['male', 'female']) {
  const bytes = fs.readFileSync(new URL(`../packages/character/src/body/models/body_${sex}_lod0.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const meshes = [];
  scene.traverse((m) => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find((m) => m.geometry.attributes.position.count > 1000);
  const rig = new Rig(scene, skin), correct = prepareCorrectives(skin), shape = new BodyShape(rig, meshes, sex);
  const body = { sex, shape, skins: [skin] };
  body.flesh = new Flesh(body);
  shape.apply({}); correct(shape.params); body.shapeUsed = {};
  const wardrobe = new Wardrobe(body), original = skin.geometry, { waist, knee, centerZ } = landmarks(shape, true);
  // Posun na přivrácené (x) a odvrácené (w) straně v pásu výšek, vpředu nebo vzadu. Bez rukou.
  const shifts = (geometry, low, high, back) => {
    const { lift, restPosition = geometry.attributes.position } = geometry.attributes, near = [], far = [];
    for (let i = 0; i < lift.count; i++) {
      const y = restPosition.getY(i), z = restPosition.getZ(i) - centerZ;
      if (lift.getW(i) >= 1 || y < low || y > high || Math.abs(restPosition.getX(i)) > (back ? 0.05 : 0.15) || (back ? z > -0.06 : z < 0.06)) continue;
      near.push(lift.getX(i)); far.push(lift.getW(i));
    }
    assert.ok(near.length, 'v pásu nejsou žádné body');
    return { near: [Math.min(...near), Math.max(...near)], far: [Math.min(...far), Math.max(...far)] };
  };
  const tube = (item) => wardrobe.parts.get(`${item}:tube`).geometry;
  const thigh = [knee + 0.12, waist - 0.15];
  for (const closure of ['closed', 'open']) {
    wardrobe.update([piece('tunic', undefined, { length: 'ankle' }), piece('coat', undefined, { length: 'knee', closure })]);
    for (const back of [true, false]) {
      const coat = shifts(tube('coat'), ...thigh, back), tunic = shifts(tube('tunic'), ...thigh, back);
      assert.ok(coat.near[0] > tunic.near[1], `${sex} ${closure}: kabát má přednost před tunikou`);
      assert.ok(coat.far[1] < tunic.far[0], `${sex} ${closure}: rub kabátu je za tunikou`);
      // Pod rozepnutým kabátem ustoupí tunika jen vzadu.
      assert.equal(tunic.near[1] < -0.05, back || closure === 'closed', `${sex} ${closure} ${back ? 'vzadu' : 'vpředu'}: ústup tuniky`);
    }
    const legs = shifts(original, waist - 0.3, waist - 0.12, true), low = shifts(tube('tunic'), 0, knee - 0.2, true);
    assert.ok(legs.near[1] < shifts(tube('tunic'), ...thigh, true).near[0], `${sex} ${closure}: tělo je za tunikou`);
    assert.ok(low.near[0] > 0, `${sex} ${closure}: pod lemem kabátu tunika neustupuje`);
  }
  // Na předloktí má vrchní vrstva přednost: rukavice před rukávem.
  for (const under of ['shirt', 'tunic', 'gambeson']) {
    wardrobe.update([piece(under, undefined, { sleeves: 'long' }), piece('gloves', undefined, { cuff: 'long' })]);
    const wrists = (key) => {
      const { lift, position, restPosition = position } = wardrobe.parts.get(key).geometry.attributes, out = [];
      const { x } = shape.byName.get('hand_l').pos;
      for (let i = 0; i < lift.count; i++) if (lift.getW(i) >= 1 && Math.abs(restPosition.getX(i)) > Math.abs(x) - 0.1) out.push(lift.getW(i));
      assert.ok(out.length, `${sex}: ${key} na předloktí`);
      return out;
    };
    assert.ok(Math.min(...wrists('gloves')) > Math.max(...wrists(under)), `${sex}: rukavice má přednost před rukávem (${under})`);
  }
  // Plášť visí přes ruce v rukavicích, ne pod nimi: na předloktí je před nimi a střihl se až na ně.
  wardrobe.update([piece('cape'), piece('gloves', undefined, { cuff: 'long' }), piece('shoes')]);
  {
    const { lift } = wardrobe.parts.get('gloves').geometry.attributes, outer = wardrobe.parts.get('cape:tube').geometry.attributes.lift;
    const all = (a, get) => Array.from({ length: a.count }, (_, i) => a[get](i));
    const hands = Math.max(...all(lift, 'getX').map((x, i) => x + Math.max(0, lift.getW(i) - 1)));
    assert.ok(Math.max(...all(outer, 'getX')) > hands, `${sex}: rukavice má přednost před pláštěm`);
    const room = (outfit) => { wardrobe.update(outfit); return Math.max(...wardrobe.parts.get('cape:tube').cloth.body.offset); };
    const gloves = piece('gloves', undefined, { cuff: 'long' });
    assert.ok(room([piece('cape'), gloves]) > room([piece('cape')]) + 0.002, `${sex}: plášť o rukavicích neví`);
  }
  // Opasek v pase má přednost před šosy, které se pod ním nadouvají.
  wardrobe.update([piece('gambeson'), piece('mail'), piece('belt')]);
  const strap = wardrobe.parts.get('belt').geometry, { center } = strap.userData;
  const lifts = (geometry, low) => {
    const { lift, restPosition = geometry.attributes.position } = geometry.attributes, out = [];
    for (let i = 0; i < lift.count; i++) if (restPosition.getY(i) > low) out.push(lift.getX(i));
    assert.ok(out.length, 'v pase nejsou žádné body');
    return out;
  };
  assert.ok(Math.min(...lifts(strap, center - 0.02)) > Math.max(...lifts(tube('mail'), center - 0.04)) + 0.01, `${sex}: opasek je před kroužkovou košilí`);
  // Šosy drží v pase tam, kde opasek.
  const caps = () => { const { cap } = wardrobe.parts.get('mail:tube').cloth.surface; return cap ? cap.filter(Number.isFinite).length : 0; };
  const belted = caps();
  wardrobe.update([piece('gambeson'), piece('mail')]);
  assert.ok(belted > caps() + 20, `${sex}: opasek šosy stáhne`);
  // Přes plátovou zbroj obepíná opasek pas, ne ruce visící vedle boků, a pláty na nohou postavu rozkročí.
  const reach = () => { const p = wardrobe.parts.get('belt').geometry.attributes.position; let x = 0; for (let i = 0; i < p.count; i++) x = Math.max(x, Math.abs(p.getX(i))); return x; };
  wardrobe.update([piece('belt')]);
  const bare = reach();
  wardrobe.update([piece('armor'), piece('belt')]);
  assert.ok(reach() < bare + 0.07, `${sex}: opasek přes zbroj odstává (${reach().toFixed(3)} proti ${bare.toFixed(3)} m)`);
  assert.ok(rig.legRoom > 0, `${sex}: zbroj na nohou potřebuje místo`);
  // Kyrys leží těsně na těle: vzadu a nahoře na hrudi neodstává, vpředu nad pasem má u muže jen vyklenutí husích prsou.
  // Ženský se pod prsy zužuje a drží u břicha.
  const shell = wardrobe.parts.get('armor').geometry, reachAt = (position, y, side, part) => {
    let far = -Infinity;
    for (let i = 0; i < position.count; i++) if (part?.[i] !== 'arm' && Math.abs(position.getY(i) - y) < 0.015 && Math.abs(position.getX(i)) < 0.1) far = Math.max(far, side * position.getZ(i));
    return far;
  };
  for (const [side, up, most] of [[-1, 0.12, 0.045], [-1, 0.22, 0.045], [1, 0.22, 0.045], [1, 0.08, sex === 'female' ? 0.05 : 0.09]]) {
    const slack = reachAt(shell.attributes.position, waist + up, side, shell.userData.part) - reachAt(shape.skin.position, waist + up, side);
    assert.ok(slack > 0 && slack < most, `${sex}: kyrys ${side > 0 ? 'vpředu' : 'vzadu'} ${up} m nad pasem je ${(1000 * slack).toFixed(0)} mm od těla`);
  }
  // Samotný kyrys: opasek ho obepne a rukáv neleží před okrajem zádového plátu.
  wardrobe.update([piece('shirt'), piece('armor', undefined, { extent: 'body' }), piece('belt')]);
  assert.ok(reach() < bare + 0.07, `${sex}: opasek přes kyrys odstává (${reach().toFixed(3)} proti ${bare.toFixed(3)} m)`);
  {
    const nearest = (key) => { const { lift } = wardrobe.parts.get(key).geometry.attributes; return Array.from({ length: lift.count }, (_, i) => lift.getW(i)).filter((w) => w > 1); };
    assert.ok(Math.min(...nearest('armor')) > Math.max(...nearest('shirt')), `${sex}: rukáv má přednost před kyrysem`);
  }
  wardrobe.update([piece('armor'), piece('belt')]);
  // Nákrčník leží na kyrysu: pod jeho okrajem vpředu i vzadu není mezera.
  {
    const { restPosition, position } = wardrobe.parts.get('armor').geometry.attributes, p = restPosition ?? position, list = [];
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 0.012 && Math.abs(p.getY(i) - landmarks(shape, true).neck) < 0.09) list.push([p.getY(i), p.getZ(i)]);
    for (const side of [1, -1]) {
      const { neck } = landmarks(shape, true), y = neck - (side > 0 ? 0.08 : 0.046) * shape.metrics.size;
      const at = list.filter(([h, z]) => side * (z - centerZ) > 0.03 && Math.abs(h - y) < 0.014).map(([, z]) => side * z);
      const outer = Math.max(...at), under = at.filter((z) => z < outer - 0.0005);
      assert.ok(under.length && outer - Math.max(...under) < 0.012, `${sex}: nákrčník ${side > 0 ? 'vpředu' : 'vzadu'} odstává od kyrysu`);
    }
  }
  // Otočení paže kolem vlastní osy (ženský klidový postoj ho má skoro 50°) nárameník nepřetočí. Měří se jeho přední okraj.
  {
    const mesh = wardrobe.parts.get('armor'), { parts } = mesh.articulation, { position } = mesh.geometry.attributes;
    const caps = parts.filter((q) => q.axis), v = new Vector3();
    assert.ok(caps.length >= 10, `${sex}: nárameníky mají osu paže`);
    const front = () => { const m = new Matrix4(); mesh.skeleton.update(); wardrobe.animate(1 / 60); let z = -Infinity; for (const { start, end, bone } of caps) { m.fromArray(mesh.skeleton.boneMatrices, 16 * bone); for (let i = start; i < end; i++) z = Math.max(z, v.fromBufferAttribute(position, i).applyMatrix4(m).z); } return z; };
    const before = front(), axis = caps[0].axis.clone(), saved = ['upperarm_l', 'upperarm_r'].map((name) => { const b = skin.skeleton.bones.find((x) => x.name === name); return [b, b.quaternion.clone()]; });
    for (const [b] of saved) {
      // Osa paže v souřadnicích kosti: klidová matice kosti převede směr ze sítě.
      const k = skin.skeleton.bones.indexOf(b), local = axis.clone().setX(Math.sign(caps.find((q) => q.bone === k).axis.x) * Math.abs(axis.x)).transformDirection(skin.skeleton.boneInverses[k]);
      b.quaternion.multiply(new Quaternion().setFromAxisAngle(local, 0.8));
    }
    scene.updateMatrixWorld(true);
    const after = front();
    assert.ok(Math.abs(after - before) < 0.004, `${sex}: nárameník se s paží přetočil o ${(1000 * (after - before)).toFixed(0)} mm`);
    for (const [b, q] of saved) b.quaternion.copy(q);
    scene.updateMatrixWorld(true);
    front();
  }
  // Plátová bota drží šířku chodidla, do stran z ní nic netrčí.
  const spread = (position, side) => { let near = Infinity, far = 0; for (let i = 0; i < position.count; i++) { const x = side * position.getX(i); if (position.getY(i) < 0.05 * shape.metrics.size && x > 0) { near = Math.min(near, x); far = Math.max(far, x); } } return [near, far]; };
  for (const side of [-1, 1]) {
    const [near, far] = spread(wardrobe.parts.get('armor:legs').geometry.attributes.position, side), [inner, outer] = spread(shape.skin.position, side);
    assert.ok(inner - near < 0.025 && far - outer < 0.025, `${sex}: plátová bota trčí do strany (${(1000 * (inner - near)).toFixed(0)} a ${(1000 * (far - outer)).toFixed(0)} mm)`);
  }
  // Každou nohu vzadu obepínají čtyři řemínky, dva na stehně a dva na holeni, a zůstanou i po zředění.
  const legs = wardrobe.parts.get('armor:legs'), { strap: hide, position: spot, skinIndex } = legs.geometry.attributes;
  for (const index of [legs.fullIndex, legs.thin(legs.fullIndex, 1200)]) for (const name of ['thigh_l', 'thigh_r', 'calf_l', 'calf_r']) {
    const heights = [...new Set(index.array)].filter((i) => hide.getX(i) && legs.skeleton.bones[skinIndex.getX(i)].name === name).map((i) => spot.getY(i)).sort((a, b) => a - b);
    assert.equal(heights.filter((y, i) => !i || y - heights[i - 1] > 0.03).length, 2, `${sex}: ${name} drží dva řemínky`);
  }
  // Pláty se ředí po řadách a vejdou se do limitu.
  const plates = wardrobe.parts.get('armor');
  for (const limit of [800, 2500]) assert.ok(plates.thin(plates.fullIndex, limit).count / 3 <= limit, `${sex}: pláty do ${limit} trojúhelníků`);
  wardrobe.update([]);
  assert.equal(rig.legRoom, 0);
  assert.ok(original.attributes.lift.array.every((v) => v === 0), `${sex}: po svlečení posun zmizí`);
}
console.log('Přednost vrchní vrstvy v pořádku');
