import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BodyShape } from '../src/shape/shape.js';
import { prepareCorrectives } from '../src/shape/correct.js';
import { Flesh } from '../src/shape/flesh.js';
import { Wardrobe } from '../src/clothes/linen.js';
import { underwear, piece } from '../src/clothes/outfit.js';
import { readDescription, toggleTag } from '../src/character/describe.js';
import { loadText, loadConfig, saveText } from '../src/character/studio.js';

globalThis.document ??= { querySelector: () => null };
const { Rig } = await import('../src/rig.js');

for (const sex of ['male','female']) for (const lod of [0,1]) {
  const bytes = fs.readFileSync(new URL(`../public/models/body_${sex}_lod${lod}.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const meshes = [];
  scene.traverse(m => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find(m => m.geometry.attributes.position.count > 1000);
  const rig = new Rig(scene,skin);
  const update = prepareCorrectives(skin);
  const shape = new BodyShape(rig,meshes);
  const body = { sex, shape, skins: [skin] };
  body.flesh = new Flesh(body);
  const wardrobe = new Wardrobe(body);
  const source = skin.geometry;
  const outfit = underwear('female');
  for (const params of [{}, {fat:1, belly:1, chest:1, hips:1}, {fat:-1, legs:-1, shoulders:-1}]) {
    shape.apply(params);
    update(shape.params);
    body.shapeUsed = params;
    wardrobe.update(outfit);
    assert.ok(skin.geometry.index.count < source.index.count);
    for (const [item,mesh] of wardrobe.parts) {
      const {attributes:a, index} = mesh.geometry;
      assert.ok(index.count > 0);
      assert.equal(mesh.skeleton,skin.skeleton);
      if (item === 'bandeau') {
        const { low, high } = mesh.pattern;
        assert.ok(Math.abs(high-low-0.068) < 1e-6);
        assert.ok(high > shape.byName.get('spine_03').pos.y);
        for (let i=0; i<a.position.count; i++) {
          const t = a.uv.getY(i);
          if (t < 1e-6 || t > high-low-1e-6) {
            assert.ok(Math.abs(a.restPosition.getY(i)-low-t) < 0.00006, 'Lem musí být vodorovný');
          }
        }
      }
      for (const attr of Object.values(a)) assert.ok(attr.array.every(Number.isFinite));
      for (let i=0; i<a.position.count; i++) {
        const sum = [0,1,2,3].reduce((n,k) => n+a.skinWeight.getComponent(i,k),0);
        assert.ok(Math.abs(sum-1)<1e-5);
      }
      const edges = new Set(); const bad = new Set();
      const key = i => [0,1,2].map(k=>Math.round(a.restPosition.getComponent(i,k)*1e6)).join(',');
      for (let i=0; i<index.count; i+=3) for(let j=0;j<3;j++){
        const u=key(index.array[i+j]), v=key(index.array[i+(j+1)%3]);
        if(!edges.delete(v+';'+u))edges.add(u+';'+v);
        if (Math.abs(a.uv.getY(index.array[i+j])-a.uv.getY(index.array[i+(j+1)%3]))>1e-6)bad.add(u+';'+v);
      }
      assert.ok(edges.size > 0);
      assert.deepEqual([...edges].filter(e => bad.has(e)), [], sex+' '+item+' má otvor mimo lemy');
      const degree = new Map();
      for (const edge of edges) for (const v of edge.split(';')) degree.set(v,(degree.get(v) ?? 0)+1);
      if (item === 'bandeau') {
        const next = new Map([...edges].map(edge => edge.split(';')));
        let loops = 0;
        while (next.size) {
          const start = next.keys().next().value;
          let v = start;
          do {
            const to = next.get(v);
            assert.ok(next.delete(v));
            v = to;
          } while (v !== start);
          loops++;
        }
        assert.equal(loops, 2, 'Ovin má pouze horní a dolní lem');
      }
      assert.ok([...degree.values()].every(n => n === 2), sex+' '+item+' má nespojitý lem');
    }
  }
  const cut = wardrobe.parts.get('braies').geometry;
  wardrobe.update([piece('braies','#123456')]);
  assert.equal(wardrobe.parts.size,1);
  assert.equal(wardrobe.parts.get('braies').geometry,cut);
  assert.equal(wardrobe.parts.get('braies').material.color.getHexString(),'123456');
  wardrobe.update([]);
  assert.equal(skin.geometry,source);
}

for (const sex of ['male','female']) {
  const { character } = readDescription('',sex);
  assert.deepEqual(character.outfit, underwear(sex));
  const { outfit, ...old } = character;
  const json = (items) => JSON.stringify({sex,...old,outfit:items});
  assert.deepEqual(loadConfig(json()).character.outfit,outfit);
  assert.deepEqual(loadConfig(json([])).character.outfit,[]);
  assert.deepEqual(loadConfig(json([piece('braies','#123456')])).character.outfit,[piece('braies','#123456')]);
  for (const invalid of [null, {}, [piece('braies'),piece('braies')], [piece('x')], [piece('braies','red')]]) {
    assert.throws(() => loadConfig(json(invalid)));
  }
  for (const items of [[], outfit, [piece('braies')], [piece('bandeau')], [piece('braies','#47688a'),piece('bandeau','#faf9f3')]]) {
    const person = { ...character, outfit:items };
    const text = saveText(sex,person);
    assert.doesNotMatch(text,/[0-9#]/);
    assert.deepEqual(loadText(text).character.outfit,items);
    assert.deepEqual(toggleTag(toggleTag(person,'modré oči'),'modré oči').outfit,items);
  }
}
assert.deepEqual(loadText('Žena. Bez prsního pásu.').character.outfit,[piece('braies')]);
assert.deepEqual(loadText('Muž. Bez spodního prádla.').character.outfit,[]);
assert.deepEqual(loadText('Žena. Modré spodky a bílý prsní pás.').character.outfit,[piece('braies','#47688a'),piece('bandeau','#faf9f3')]);
assert.deepEqual(loadText('Žena. Modré spodky a bílý prsní ovin.').character.outfit,[piece('braies','#47688a'),piece('bandeau','#faf9f3')]);
assert.deepEqual(loadText('Žena. Bez ovinu.').character.outfit,[piece('braies')]);
console.log('Střihy, oděv a ukládání v pořádku');
