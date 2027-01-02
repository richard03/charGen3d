import { countRegions } from '../packages/common/src/mesh/triangles.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { crossings } from './lib/cloth_intersections.mjs';
import { Box3, Vector3 } from 'three';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ACTIONS } from '../packages/character/src/behavior/actions.js';
import { BodyShape } from '../packages/character/src/body/shape.js';
import { prepareCorrectives } from '../packages/character/src/body/correct.js';
import { Flesh } from '../packages/character/src/body/flesh.js';
import { Wardrobe } from '../packages/clothes/src/linen.js';
import { bodyPart, cuttingMap, fieldOf, hullOf, landmarks, seamRadii, waistRadii } from '../packages/clothes/src/shell.js';
import { tuckAt } from '../packages/clothes/src/tuck.js';
import { GARMENTS, loadOutfit, WEARABLE, garmentWords, groupOf, underwear, piece } from '../packages/clothes/src/outfit.js';
import { hasFaulds } from '../packages/clothes/src/armor.js';
import { hairCover } from '../packages/clothes/src/gear.js';
import { RING, TRIMMED, TRIMS, TRIM_WIDTH, trimOf } from '../packages/clothes/src/trims.js';
import { PRINTS, printOf } from '../packages/clothes/src/prints.js';
import { recolorOutfit } from '../generators/clothes-colors.js';
import { randomOutfit } from '../generators/clothes.js';
import { toggleTag } from '../packages/character/src/text/describe.js';
import { loadText, loadConfig, readDescription, saveConfig, saveText } from '../app/person.js';

const { Rig } = await import('../packages/character/src/skeleton/rig.js');

// node tests/clothes.mjs [male|female] [0|1] omezí kontrolu střihů na jednu kostru a jednu síť.
const [,, onlySex, onlyLod] = process.argv;
// Části pro souběžné spuštění, viz tests/run_all.mjs.
if (onlySex === '--parts') {
  console.log(JSON.stringify(['male', 'female'].flatMap((sex) => ['0', '1'].map((lod) => [sex, lod]))));
  process.exit();
}
for (const sex of ['male','female']) for (const lod of [0,1]) {
  if ((onlySex && sex !== onlySex) || (onlyLod && lod !== +onlyLod)) continue;
  const bytes = fs.readFileSync(new URL(`../packages/character/src/body/models/body_${sex}_lod${lod}.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const meshes = [];
  scene.traverse(m => { if (m.isSkinnedMesh) meshes.push(m); });
  const skin = meshes.find(m => m.geometry.attributes.position.count > 1000);
  const rig = new Rig(scene,skin);
  const update = prepareCorrectives(skin);
  const shape = new BodyShape(rig, meshes, sex);
  const body = { sex, shape, skins: [skin] };
  body.flesh = new Flesh(body);
  const wardrobe = new Wardrobe(body);
  const source = skin.geometry;
  const outfit = underwear(sex);
  // Krátký kabát přes sukni pod převislým břichem splývá dolů, lem netrčí dopředu.
  if (sex === 'female') {
    const params = { age: 0.5, fat: 1, belly: 0.8 };
    shape.apply(params);
    update(shape.params);
    body.shapeUsed = params;
    wardrobe.update([piece('shirt'), piece('skirt', undefined, { length: 'floor' }), piece('coat', undefined, { length: 'hip' })]);
    const { position } = wardrobe.parts.get('coat').geometry.attributes, { hip } = landmarks(shape, true), rows = [];
    for (let i = 0; i < position.count; i++) if (Math.abs(position.getX(i)) < 0.06 && position.getZ(i) > 0.15 && position.getY(i) < hip + 0.03) rows.push([position.getY(i), position.getZ(i)]);
    const low = Math.min(...rows.map(([y]) => y)), front = (from, to) => Math.max(...rows.filter(([y]) => y >= low + from && y <= low + to).map(([, z]) => z));
    assert.ok(front(0, 0.02) < front(0.04, 0.09) + 0.006, `LOD${lod}: lem kabátu trčí o ${(1000 * (front(0, 0.02) - front(0.04, 0.09))).toFixed(0)} mm`);
  }
  // U vysoké postavy musí po ořezu zůstat v pase překryv obou dílů tuniky po celém obvodu.
  {
    const params = { age: -0.83, height: 0.9, hips: 0.08, legs: -0.03 };
    shape.apply(params);
    update(shape.params);
    body.shapeUsed = params;
    wardrobe.update([piece('trousers', undefined, { fit: 'tight', length: 'calf' }),
      piece('tunic', undefined, { length: 'thigh', sleeves: 'elbow' })]);
    const { waist, centerZ } = landmarks(shape, true);
    for (const key of ['tunic', 'tunic:tube']) {
      const { geometry } = wardrobe.parts.get(key);
      const radii = seamRadii(geometry, waist, centerZ, 48);
      assert.ok(radii.every(r => r > 0), `${sex} LOD${lod}: ${key} nedosahuje po celém obvodu k pasu`);
      // Nad pasem se žádný díl nesmí při kreslení vysunout před druhý.
      const { position, lift } = geometry.attributes;
      for (const i of new Set(geometry.index.array)) {
        if (position.getY(i) >= waist && geometry.userData.part?.[i] !== 'arm') {
          assert.equal(lift.getX(i), 0, `${sex} LOD${lod}: ${key} má nad pasem posun v hloubce`);
        }
      }
    }
  }
  // Tunika přes sukni: v žlábku páteře nesmí trčet hrot a z lemu v rozkroku viset cíp.
  for (const params of [{ age: -0.83, height: 0.08, hips: 0.03, legs: 0.07 }, {}, { fat: 1, belly: 1, chest: 1, hips: 1 }, { fat: -1, legs: -1, shoulders: -1 }]) {
    shape.apply(params);
    update(shape.params);
    body.shapeUsed = params;
    const tunic = piece('tunic', undefined, { length: 'hip', sleeves: 'short' });
    const measure = (worn) => {
      wardrobe.update([...underwear(sex), ...worn, tunic]);
      const mesh = wardrobe.parts.get('tunic'), { position: p, restPosition: r } = mesh.geometry.attributes, idx = mesh.fullIndex.array;
      const near = new Map(), spot = (i) => [0, 1, 2].map((c) => Math.round(r.getComponent(i, c) * 1e6)).join(','), at = new Map();
      for (let i = 0; i < p.count; i++) if (!at.has(spot(i))) at.set(spot(i), i);
      for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
        const [a, b] = [spot(idx[t + k]), spot(idx[t + (k + 1) % 3])];
        if (a !== b) for (const [u, w] of [[a, b], [b, a]]) near.set(u, (near.get(u) ?? new Set()).add(w));
      }
      let low = Infinity;
      const tip = new Map(); // jak daleko bod trčí ze středu svých sousedů
      for (const [k, set] of near) {
        low = Math.min(low, p.getY(at.get(k)));
        tip.set(k, Math.hypot(...[0, 1, 2].map((c) => [...set].reduce((sum, o) => sum + p.getComponent(at.get(o), c), 0) / set.size - p.getComponent(at.get(k), c))));
      }
      return { low, tip };
    };
    // Lem: spodní okraj všech kusů, manžety i výstřih mají nulovou vzdálenost a kruh se správnou délkou, šířka lemu se vejde.
    for (const g of [piece('tunic'), piece('tunic', undefined, { length: 'hip', sleeves: 'short' }), piece('shirt'), piece('coat', undefined, { length: 'knee', closure: 'open' }), piece('cape')]) {
      wardrobe.update([...underwear(sex), g]);
      const key = g.item, shell = wardrobe.parts.get(key), skirt = wardrobe.parts.get(key + ':tube');
      for (const mesh of [shell, skirt].filter(Boolean)) {
        const { trimEdge: e, trimRing: r, trimLoop: l, position } = mesh.geometry.attributes;
        assert.ok([e, r, l].every((a) => a.count === position.count) && [...e.array, ...r.array, ...l.array].every(Number.isFinite), `${sex} ${key}: lem`);
        for (let i = 0; i < r.count; i++) assert.ok(Math.abs(Math.hypot(r.getX(i), r.getY(i)) - 1) < 1e-4 && Math.abs(Math.hypot(r.getZ(i), r.getW(i)) - 1) < 1e-4);
      }
      const { trimEdge: hem, trimLoop } = (skirt ?? shell).geometry.attributes, near = [...Array(hem.count).keys()].filter((i) => hem.getX(i) < 0.003);
      assert.ok(near.length > 20 && near.some((i) => trimLoop.getX(i) > 0.7), `${sex} ${key}: spodní lem`);
      if (shell) {
        const edges = shell.geometry.userData.edges;
        for (const ring of [RING.cuff, RING.otherCuff]) assert.ok(edges.some((id, i) => i % 4 === 1 && id === ring && edges[i - 1] < 0.003), `${sex} ${key}: okraj ${ring}`);
        assert.ok(edges.some((d, i) => i % 4 === 3 && d < 0.003), `${sex} ${key}: výstřih`);
      }
      // Vzdálenost od okraje roste po síti plynule, jinak by měl lem zuby.
      if (g.sleeves === 'short') {
        const e = shell.geometry.attributes.trimEdge, { edges } = shell.geometry.userData, rest = shell.geometry.attributes.restPosition, idx = shell.fullIndex.array;
        const { L, share, arm } = cuttingMap(shape), { nearest } = shell.envelope;
        for (let t = 0; t < idx.length; t += 3) {
          const d = [0, 1, 2].map((c) => e.getX(idx[t + c])), cuff = [0, 1, 2].every((c) => edges[4 * idx[t + c] + 1] !== RING.hem);
          if (cuff) assert.ok(Math.min(...d) > 0.02 || Math.max(...d) < 0.15, `${sex}: lem rukávu má zub ${d}`);
        }
        // Na trup pod podpažím lem nepřeteče a výstřih má svou vzdálenost i na rukávu.
        for (let i = 0; i < nearest.length; i++) if (nearest[i] >= 0 && share[4 * nearest[i]] > 0.75) assert.ok(e.getX(i) > 0.09 || rest.getY(i) < L.hip, `${sex}: lem rukávu na trupu, ${arm[nearest[i]]}`);
        for (let i = 0; i < e.count; i++) assert.ok(e.getX(i) > 0.003 || edges[4 * i + 1] === RING.hem || e.getW(i) > 0.05, `${sex}: manžeta a výstřih splynuly`);
      }
      const before = (skirt ?? shell).geometry;
      wardrobe.update([...underwear(sex), { ...g, trim: 'wide', motif: 'vine' }]);
      assert.equal((skirt ?? shell).geometry, before, 'lem nesmí kus znovu stříhat');
      assert.equal((skirt ?? shell).material.look.trim.width, TRIM_WIDTH.wide);
    }
    const bare = measure([]), over = measure([piece('skirt', undefined, { length: 'floor' })]), size = shape.metrics.size;
    const spike = Math.max(...[...over.tip].map(([k, d]) => d - (bare.tip.get(k) ?? 0))) / size;
    assert.ok(spike < 0.027, `${sex}: z tuniky přes sukni trčí hrot ${(spike * 100).toFixed(1)} cm`);
    assert.ok(bare.low - over.low < 0.01 * size, `${sex}: z lemu tuniky visí cíp ${((bare.low - over.low) * 100).toFixed(1)} cm`);
  }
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
      // Vrcholy na stejném místě mají stejnou normálu i korekci kloubu, jinak se látka v ohybu na švu rozestoupí.
      const spots = new Map();
      for (const i of new Set(index.array)) {
        const first = spots.get(key(i)) ?? i;
        spots.set(key(i), first);
        for (const name of ['normal', 'joint']) for (let k = 0; k < 3; k++) {
          const attr = a[name];
          assert.ok(Math.abs(attr.getComponent(i, k) - attr.getComponent(first, k)) < 1e-4, `${sex} ${item}: šev se v ohybu rozestoupí (${name})`);
        }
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
  // Všechny kusy najednou: každá část má geometrii, platná čísla a váhy se součtem 1.
  const all = Object.keys(GARMENTS).map((item) => piece(item));
  for (const params of [{}, {fat:1, belly:1, hips:1}]) {
    shape.apply(params);
    update(shape.params);
    body.shapeUsed = params;
    wardrobe.update(all);
    assert.ok(!wardrobe.parts.has('braies') && !wardrobe.parts.has('bandeau'), 'Prádlo pod kalhotami a košilí se nekreslí');
    for (const key of ['hose','trousers','shirt','skirt:tube','gloves','shoes']) {
      const mesh = wardrobe.parts.get(key);
      assert.ok(mesh, `${sex}: chybí ${key}`);
      const { attributes: a, index } = mesh.geometry;
      assert.ok(index.count > 300, `${sex}: ${key} je skoro prázdný`);
      for (const attr of Object.values(a)) assert.ok(attr.array.every(Number.isFinite), `${sex}: ${key} má neplatná čísla`);
      for (let i = 0; i < a.position.count; i++) {
        const sum = [0,1,2,3].reduce((n,k) => n+a.skinWeight.getComponent(i,k),0);
        assert.ok(Math.abs(sum-1)<1e-5, `${sex}: ${key} váhy`);
      }
    }
    // Vnější vrstva leží dál od těla než vnitřní: rovné kalhoty přes boty, sukně přes košili.
    for (const [outerKey, innerKey, set] of [['trousers','shoes',[piece('trousers'),piece('shoes',undefined,{height:'knee'})]],
      ['shoes','trousers',[piece('trousers',undefined,{fit:'tight'}),piece('shoes',undefined,{height:'knee'})]],
      ['skirt:tube','shoes',[piece('skirt',undefined,{width:'narrow'}),piece('shoes',undefined,{height:'knee'})]],
      ['skirt:tube','shirt',all]]) {
      wardrobe.update(set);
      const outer = wardrobe.parts.get(outerKey).thickness, inner = wardrobe.parts.get(innerKey).thickness;
      let overlap = 0;
      const inside = outerKey === 'skirt:tube' ? outer : fieldOf(shape,outerKey,set.find((g) => g.item === outerKey)).field;
      for (let i = 0; i < outer.length; i++) if (inside[i] > 0.01 && outer[i] > 0.004 && inner[i] > 0.004) { overlap++; assert.ok(outer[i] > inner[i], `${outerKey} nad ${innerKey}`); }
      assert.ok(overlap > 100, `${outerKey} a ${innerKey} se překrývají`);
    }
  }
  // Každá varianta střihu se postaví a sedí na těle.
  for (const [item, spec] of Object.entries(GARMENTS)) for (const [key, option] of Object.entries(spec.options)) {
    for (const value of Object.keys(option.values)) {
      wardrobe.update([piece(item, undefined, { [key]: value })]);
      for (const [part, mesh] of wardrobe.parts) {
        assert.ok(mesh.geometry.index.count > 100, `${sex}: ${part} ${key}=${value} je prázdný`);
        assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite), `${sex}: ${part} ${key}=${value}`);
      }
    }
  }
  // Změna střihu přepočítá zakrytou kůži (jinak by pod kratším rukávem zůstala ruka neviditelná).
  const hiddenSkin = (g) => { wardrobe.update([g]); return source.index.count - skin.geometry.index.count; };
  for (const [g, h] of [[piece('shirt',undefined,{sleeves:'long'}), piece('shirt',undefined,{sleeves:'short'})],
    [piece('braies',undefined,{length:'knee'}), piece('braies',undefined,{length:'short'})],
    [piece('gloves'), piece('gloves',undefined,{fingers:'none'})]]) {
    const long = hiddenSkin(g), short = hiddenSkin(h);
    assert.ok(short < long, `${sex}: maska po změně ${JSON.stringify(h)}`);
    assert.equal(hiddenSkin(g), long);
  }
  // Rozparek odkrývá kůži na hrudi, stojatý límec sahá po krku výš než výstřih a drží se u něj.
  {
    const { L } = cuttingMap(shape), at = (o) => fieldOf(shape, 'shirt', piece('shirt', undefined, o)).field;
    const plain = at({}), small = at({ slit: 'small' }), large = at({ slit: 'large' }), stand = at({ collar: 'stand' });
    const count = (f) => f.reduce((n, v) => n + (v > 0), 0);
    assert.ok(count(plain) > count(small) && count(small) > count(large), `${sex} ${lod}: velikost rozparku`);
    assert.ok(count(stand) > count(plain), `${sex} ${lod}: stojatý límec`);
    const rim = (o) => { wardrobe.update([piece('shirt', undefined, o)]); const { restPosition: r } = wardrobe.parts.get('shirt').geometry.attributes;
      let high = -Infinity;
      for (let i = 0; i < r.count; i++) high = Math.max(high, r.getY(i));
      return high - L.neck; };
    const collar = rim({ collar: 'stand' });
    assert.ok(collar > 0.045 && collar < 0.09 && collar > rim({}) + 0.03, `${sex} ${lod}: výška límce ${collar}`);
    for (const slit of ['none', 'small', 'large']) {
      wardrobe.update([piece('shirt', undefined, { collar: 'stand', slit })]);
      rig.apply(new Map());
      assert.equal(crossings(skin, wardrobe.parts.get('shirt')), 0, `${sex} ${lod}: kůže prochází límcem (${slit})`);
    }
    // Kabát má stejný límec, vzadu bez zářezu: kolem celé šíje sahá stejně vysoko.
    for (const [item, options] of [['shirt', {}], ['coat', {}], ['coat', { closure: 'open' }]]) {
      wardrobe.update([piece(item, undefined, { collar: 'stand', ...options })]);
      rig.apply(new Map());
      const cloth = wardrobe.parts.get(item), { restPosition: r } = cloth.geometry.attributes, nape = new Map();
      for (let i = 0; i < r.count; i++) if (Math.abs(r.getX(i)) < 0.03 && r.getZ(i) < L.neckZ + 0.03 && r.getY(i) > L.neck) { const k = Math.round(r.getX(i) / 0.01); nape.set(k, Math.max(nape.get(k) ?? 0, r.getY(i) + 0.68 * (r.getZ(i) - L.neckZ) - L.neck)); }
      const tops = [...nape.values()];
      assert.ok(tops.length >= 4 && Math.min(...tops) > 0.055, `${sex} ${lod}: límec ${item} ${JSON.stringify(options)} vzadu ${tops.map((t) => t.toFixed(3))}`);
      assert.equal(crossings(skin, cloth), 0, `${sex} ${lod}: kůže prochází límcem (${item} ${JSON.stringify(options)})`);
    }
    // Pod sukní se dlouhá košile zastrčí, pod plátovou zbrojí zkrátí, jinak má volné šosy.
    const long = piece('shirt', undefined, { length: 'above' });
    for (const [others, tube] of [[[], true], [['trousers'], true], [['skirt'], false], [['armor'], false]]) {
      wardrobe.update([long, ...others.map((name) => piece(name))]);
      assert.equal(wardrobe.parts.has('shirt:tube'), tube, `${sex}: šosy košile s ${others}`);
    }
    // Sukně leží přes zastrčenou košili každé délky, takže je vidět celá až k pasu.
    for (const length of ['waist', 'hip', 'above']) {
      wardrobe.update([piece('shirt', undefined, { length }), piece('skirt')]);
      assert.equal(wardrobe.parts.get('skirt:tube').cloth.hidden, 0, `${sex} ${lod}: košile (${length}) uřízla vršek sukně`);
    }
    // Svrchní kusy leží přes šosy košile, i když se látka po oblečení usadí.
    for (const [outer, options] of [['vest'], ['coat'], ...['gambeson', 'mail'].flatMap((item) => ['hip', 'thigh'].map((length) => [item, { length }]))]) {
      wardrobe.update([long, piece(outer, undefined, options)]);
      rig.apply(new Map());
      for (let f = 0; f < 30; f++) wardrobe.animate(1 / 60);
      const inner = wardrobe.parts.get('shirt:tube'), over = wardrobe.parts.get(outer + ':tube') ?? wardrobe.parts.get(outer);
      const n = crossings(inner, over) + crossings(over, inner);
      assert.equal(n, 0, `${sex} ${lod}: šosy košile a ${outer}`);
    }
  }
  // Delší kus pokryje víc těla, širší stojí dál od něj.
  const covered = (g) => { wardrobe.update([g]); return [...wardrobe.parts.values()].reduce((n, m) => n + m.thickness.filter((t) => t > 0.001).length, 0); };
  assert.ok(covered(piece('shirt',undefined,{sleeves:'long'})) > covered(piece('shirt',undefined,{sleeves:'short'})), 'dlouhé rukávy');
  assert.ok(covered(piece('shoes',undefined,{height:'knee'})) > covered(piece('shoes')), 'vysoké boty');
  assert.ok(covered(piece('trousers')) > covered(piece('trousers',undefined,{length:'knee'})), 'kalhoty ke kolenům');
  const reach = (g) => { wardrobe.update([g]); const p = wardrobe.parts.get('trousers').geometry.attributes.position; let r = 0; for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.5) r = Math.max(r, Math.abs(p.getX(i))); return r; };
  assert.ok(reach(piece('trousers',undefined,{fit:'wide'})) > reach(piece('trousers',undefined,{fit:'tight'})) + 0.01, 'široké kalhoty');
  wardrobe.update(underwear('female'));
  shape.apply({});
  update(shape.params);
  body.shapeUsed = {};
  wardrobe.update(underwear('female'));
  const cut = wardrobe.parts.get('braies').geometry;
  wardrobe.update([piece('braies','#123456')]);
  assert.equal(wardrobe.parts.size, 1); // explicitně jen spodky
  assert.equal(wardrobe.parts.get('braies').geometry,cut);
  assert.equal(wardrobe.parts.get('braies').material.color.getHexString(),'123456');
  for (const length of ['short', 'knee', 'mid']) {
    wardrobe.update([piece('braies', undefined, { length })]);
    const mesh = wardrobe.parts.get('braies');
    assert.equal(mesh.material.cutHeight.value, mesh.pattern.high - mesh.pattern.low);
  }
  wardrobe.update([piece('braies', undefined, { length: 'knee' }), piece('trousers', undefined, { length: 'above' })]);
  assert.ok(wardrobe.parts.get('braies')?.geometry.index.count, 'Spodky vykukují pod krátkými kalhotami');
  if (sex === 'female') {
    const params = {
      age: 0.17, height: -0.6, fat: -0.05, muscle: 0.1, belly: 0.09, chest: -0.02,
      shoulders: -0.02, hips: 0.08, arms: -0.09, asymmetry: -0.05,
    };
    shape.apply(params);
    update(shape.params);
    body.shapeUsed = params;
    rig.apply(new Map());

    const { centerZ } = landmarks(shape, true);
    const bare = { index: shape.skin.index, attributes: { position: shape.skin.position } };
    const closeTo = (mesh, surface, row, maxGap, segments = 48) => {
      const p = mesh.geometry.attributes.position;
      const y = p.getY(row);
      const [frontRadius, backRadius] = seamRadii(bare, y, centerZ, 2);
      const origin = !mesh.cloth && row ? centerZ + (frontRadius - backRadius) / 2 : centerZ;
      const radii = seamRadii(surface, y, origin, segments);
      for (let i = 0; i < segments; i++) {
        const angle = i * 2 * Math.PI / segments;
        const radius = p.getX(row + i) * Math.sin(angle) + (p.getZ(row + i) - origin) * Math.cos(angle);
        const gap = radius - radii[i];
        assert.ok(radii[i] > 0 && gap > 0 && gap < maxGap, `Odsazení v pase: ${gap}`);
      }
    };
    const belt = piece('belt');
    wardrobe.update([belt]);
    const fittedBelt = wardrobe.parts.get('belt');
    closeTo(fittedBelt, bare, 3 * 48, 0.014);
    scene.updateMatrixWorld(true);
    skin.skeleton.update();
    assert.equal(crossings(fittedBelt, skin), 0, 'Opasek neprochází kůží');

    const outfit = [...underwear(sex), piece('shirt', undefined, { sleeves: 'none', length: 'crop' }),
      piece('skirt', undefined, { length: 'floor' }), piece('shoes'), belt];
    wardrobe.update(outfit);
    const skirt = wardrobe.parts.get('skirt:tube');
    assert.ok(!wardrobe.parts.has('braies'), 'Dlouhá sukně zakrývá celý lem spodků');
    // Prstence sukně mají navíc zdvojený vrchol ve švu.
    closeTo(skirt, bare, 0, 0.015, skirt.cloth.M);
    closeTo(skirt, bare, skirt.cloth.M + 1, 0.015, skirt.cloth.M);
    const overSkirt = wardrobe.parts.get('belt');
    closeTo(overSkirt, skirt.geometry, 3 * 48, 0.014);
    scene.updateMatrixWorld(true);
    assert.equal(crossings(overSkirt, skirt), 0, 'Opasek neprochází pasem sukně');

    // Kapsle stehen dříve vytlačovaly boky v klidu o několik centimetrů.
    wardrobe.update([piece('shirt'), piece('skirt')]);
    for (let frame = 0; frame < 20; frame++) wardrobe.animate(1 / 60);
    const settled = wardrobe.parts.get('skirt:tube').geometry.attributes.position;
    const shirt = wardrobe.parts.get('shirt');
    const { hip, crotch } = landmarks(shape, true);
    const around = wardrobe.parts.get('skirt:tube').cloth.M, line = around + 1;
    for (let row = 0; settled.getY(row) > crotch + 0.025; row += line) {
      const y = settled.getY(row);
      if (row > line) assert.ok(settled.getZ(row) >= settled.getZ(row - line) - 0.012,
        "Přední díl se pod břichem nepropadá");
      if (y > hip + 0.025) continue;
      const under = waistRadii(shape, y, centerZ, around, [shirt]);
      for (const side of [around / 4, around * 3 / 4]) {
        const gap = Math.abs(settled.getX(row + side)) - under[side];
        assert.ok(gap > 0 && gap < 0.02, `Odsazení sukně od boku po simulaci: ${gap}`);
      }
    }

    const longUnderwear = piece('braies', undefined, { length: 'knee' });
    wardrobe.update([longUnderwear]);
    const fullHeight = wardrobe.parts.get('braies').pattern.high;
    wardrobe.update([longUnderwear, piece('skirt', undefined, { length: 'mini' })]);
    const visible = wardrobe.parts.get('braies');
    assert.ok(visible.geometry.index.count > 0 && visible.pattern.high < fullHeight, 'Pod krátkou sukní zbývá jen spodní část spodků');
    wardrobe.update([longUnderwear]);
    assert.equal(wardrobe.parts.get('braies').pattern.high, fullHeight, 'Po svlečení sukně se vrátí celý střih spodků');
  }
  // Těžký kabát měkké spodní vrstvy splácne: přes košili a prádlo stojí jen o málo dál než na holém těle.
  const coatAt = (outfit) => {
    wardrobe.update(outfit);
    const t = wardrobe.parts.get('coat').thickness.filter((v) => v > 0.001);
    return t.reduce((a, b) => a + b, 0) / t.length;
  };
  const bareCoat = coatAt([piece('coat')]);
  assert.ok(coatAt([...underwear(sex), piece('trousers'), piece('shirt'), piece('coat')]) - bareCoat < 0.007, `${sex}: kabát obtiskl spodní vrstvy`);
  // Prošívanice ani kroužková košile nesmí stát daleko od těla: medián odstupu od kůže v metrech.
  const standoff = (item, outfit) => {
    wardrobe.update(outfit.map((name) => piece(name)));
    const { geometry, envelope } = wardrobe.parts.get(item), p = geometry.attributes.position, s = shape.skin.position;
    const d = [];
    envelope.nearest.forEach((a, v) => {
      if (a >= 0) d.push(Math.hypot(p.getX(v) - s.getX(a), p.getY(v) - s.getY(a), p.getZ(v) - s.getZ(a)) / shape.metrics.size);
    });
    return d.sort((a, b) => a - b)[d.length >> 1];
  };
  for (const [item, outfit, limit] of [['gambeson', ['shirt', 'gambeson'], 0.018], ['mail', ['shirt', 'gambeson', 'mail'], 0.029], ['mail', ['mail'], 0.012]]) {
    const d = standoff(item, outfit);
    assert.ok(d < limit, `${sex} ${lod} ${outfit.join('+')}: ${item} odstává ${(d * 1000).toFixed(1)} mm`);
  }
  for (const [inner, outer] of [['shirt','gloves'], ['hose','trousers'], ['trousers','shirt'], ['shirt','coat'], ['shirt','gambeson'], ['gambeson','coat']]) {
    wardrobe.update([piece(inner), piece(outer)]);
    rig.apply(new Map());
    const a = wardrobe.parts.get(inner), b = wardrobe.parts.get(outer);
    assert.equal(crossings(a,b) + crossings(b,a), 0, sex + ' ' + inner + ' / ' + outer);
  }
  const poses = {
    klid: {},
    krok: { 'thigh_l.flex': 30, 'thigh_r.flex': -12 },
    přednožení: { 'thigh_l.flex': 60 },
    běh: { 'thigh_l.flex': 55, 'thigh_r.flex': -14, 'calf_r.flex': 70, 'calf_l.flex': 20 },
    dřep: { 'thigh_l.flex': 90, 'thigh_r.flex': 90, 'calf_l.flex': 95, 'calf_r.flex': 95 },
    předklon: { 'spine_01.flex': 18, 'spine_02.flex': 15 },
    paže: { 'upperarm_l.flex': 110, 'upperarm_r.flex': 110 },
  };
  for (const params of [{}, {fat:1,belly:1,hips:1}, {fat:-1,legs:-1,shoulders:-1}]) {
    shape.apply(params);
    update(shape.params);
    body.shapeUsed = params;
    for (const garment of [piece('skirt'), piece('skirt', undefined, { width: 'narrow' }),
      piece('tunic', undefined, { length: 'knee' }), piece('shirt', undefined, { length: 'above' }),
      piece('gambeson', undefined, { length: 'knee' }), piece('mail', undefined, { length: 'thigh' }),
      piece('coat',undefined,{length:'knee'}), piece('coat',undefined,{length:'calf',closure:'open'})]) { // plášť hlídá cape.mjs
      rig.apply(new Map());
      wardrobe.update([garment]);
      const cloth = wardrobe.parts.get(garment.item + ':tube');
      // Volná látka závisí na pohybu: pózy se střídají plynule, ale rychle (0,2 s). Noha nesmí látkou projít,
      // v prudkém pohybu se smí jen dotknout několika hran (celá noha by jich protnula kolem čtyřiceti).
      // Skutečnou chůzi a běh hlídá drape.mjs.
      const drape = cloth.cloth, label = `${garment.width ?? garment.length} ${garment.item} ${sex} LOD${lod} ${JSON.stringify(params)}`;
      const perimeter = (row) => { let sum = 0; for (let j = 0; j < drape.M; j++) { const a = 3 * (row * drape.M + j), b = 3 * (row * drape.M + (j + 1) % drape.M);
        sum += Math.hypot(drape.rest[a] - drape.rest[b], drape.rest[a + 1] - drape.rest[b + 1], drape.rest[a + 2] - drape.rest[b + 2]); } return sum; };
      const hem = Array.from({ length: drape.M }, (_, j) => { const i = 3 * ((drape.N - 1) * drape.M + j); return [drape.rest[i], drape.rest[i + 2]]; });
      const outline = hullOf(hem).reduce((sum, a, i, all) => { const b = all[(i + 1) % all.length]; return sum + Math.hypot(a[0] - b[0], a[1] - b[1]); }, 0);
      if (garment.width === 'normal') assert.ok(perimeter(drape.N - 1) > 1.05 * outline, `${label}: lem se skládá do záhybů`);
      let last = {};
      for (const [name, pose] of Object.entries(poses)) {
        const keys = [...new Set([...Object.keys(last), ...Object.keys(pose)])];
        for (let f = 1; f <= 20; f++) {
          const t = Math.min(1, f / 12);
          rig.apply(new Map(keys.map((k) => [k, (last[k] ?? 0) * (1 - t) + (pose[k] ?? 0) * t])));
          wardrobe.animate(1 / 60);
        }
        last = pose;
        assert.ok(cloth.geometry.attributes.position.array.every(Number.isFinite));
        assert.ok(!drape.pierced(), `${label}: ${name}, noha prošla látkou`);
        // Trup a nohy se látky smí jen dotknout, prsty u lemu ke kotníkům ji smí zachytit.
        let toes = 0;
        const { skinIndex, skinWeight } = skin.geometry.attributes;
        const n = crossings(skin, cloth, (i) => {
          let b = 0;
          for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, b)) b = j;
          if (/^(foot|ball)/.test(skin.skeleton.bones[skinIndex.getComponent(i, b)].name)) toes++;
        }) - toes;
        // Tunika na nejplnějším těle se v hlubokém dřepu na zjednodušené kostře dotkne stehen víc.
        const most = lod ? (garment.item === 'tunic' && params.fat > 0 && name === 'dřep' ? 45 : 24) : 12;
        assert.ok(n <= most && toes <= 60, `${label}: ${name}, ${n} průniků, chodidla ${toes}`);
      }
      if (garment.width === 'narrow') for (let angle = 0; angle <= 90; angle += 3) {
        rig.apply(new Map(Object.entries(poses.dřep).map(([joint, value]) => [joint, value * angle / 90])));
        wardrobe.animate(1 / 60);
        const n = crossings(skin, cloth);
        assert.ok(n <= 8 * (lod ? 2 : 1), `${label}: dřep ${angle}°, ${n} průniků`);
      }
    }
  }
  // Spodní vrstva se po rozepnutí odhalí bez přestavby svého střihu.
  shape.apply({});
  update(shape.params);
  body.shapeUsed = {};
  rig.apply(new Map());
  const shirt = piece('shirt');
  wardrobe.update([shirt]);
  const shirtMesh = wardrobe.parts.get('shirt');
  const originalIndex = shirtMesh.geometry.index;
  wardrobe.update([shirt, piece('vest')]);
  const closed = shirtMesh.geometry.index.count;
  wardrobe.update([piece('vest',undefined,{closure:'open'}),shirt]);
  assert.ok(closed < shirtMesh.geometry.index.count && shirtMesh.geometry.index.count < originalIndex.count);
  wardrobe.update([shirt]);
  assert.equal(wardrobe.parts.get('shirt').geometry.index,originalIndex);

  // Délky prošívanice a kroužkové košile: každá další sahá níž a lem šosů je v klidu rovný.
  for (const item of ['gambeson', 'mail']) {
    let last = Infinity;
    for (const length of Object.keys(GARMENTS[item].options.length.values)) {
      wardrobe.update([piece(item, undefined, { length })]);
      const tube = wardrobe.parts.get(item + ':tube');
      assert.equal(!!tube, length !== 'waist', `${item} ${length}: šosy`);
      const { restPosition } = (tube ?? wardrobe.parts.get(item)).geometry.attributes;
      const low = restPosition.array.reduce((m, v, i) => (i % 3 === 1 ? Math.min(m, v) : m), Infinity);
      assert.ok(low < last - 0.03, `${item} ${length}: lem ${low} není níž než ${last}`);
      last = low;
      if (!tube) continue;
      const { M } = tube.cloth, hem = Array.from({ length: M }, (_, m) => restPosition.getY(restPosition.count - 1 - m));
      assert.ok(Math.max(...hem) - Math.min(...hem) < 0.01, `${item} ${length}: křivý lem`);
    }
  }
  // Šosy prošívanice pod stejně dlouhou kroužkovou košilí se nestaví, z delších zůstane jen spodní kus.
  wardrobe.update([piece('gambeson'), piece('mail')]);
  assert.ok(!wardrobe.parts.has('gambeson:tube'));
  wardrobe.update([piece('gambeson', undefined, { length: 'knee' }), piece('mail')]);
  const under = wardrobe.parts.get('gambeson:tube');
  assert.ok(under.geometry.index.count > 0 && under.geometry.index.count < under.fullIndex.count);
  wardrobe.update([piece('gambeson', undefined, { length: 'knee' })]);
  assert.equal(wardrobe.parts.get('gambeson:tube').geometry.index.count, wardrobe.parts.get('gambeson:tube').fullIndex.count, 'Bez kroužkové košile jsou šosy celé');

  // Kukla obepne hlavu a nechá volný obličej.
  // Přilba: lebka i splasklé vlasy jsou celé uvnitř zvonu a nánosník se nedotýká nosu, i když je nos velký.
  for (const params of [{}, { noseSize: 1 }]) for (const type of ['nasal', 'kettle']) {
    shape.apply(params); update(shape.params); body.shapeUsed = params;
    wardrobe.update([piece('helmet', undefined, { type })]);
    const { position: p } = wardrobe.parts.get('helmet').geometry.attributes, { size } = shape.metrics, label = `${sex} ${lod} ${type}`;
    const { press } = hairCover(shape, 'hat'), v = new Vector3();
    let [low, high] = [Infinity, -Infinity];
    for (let i = 0; i < p.count; i++) { low = Math.min(low, p.getY(i)); high = Math.max(high, p.getY(i)); }
    // Vlas kdekoli nad obrubou skončí blíž ose hlavy než plech ve stejné výšce.
    const axis = shape.byName.get('head').pos.z, rim = type === 'nasal' ? low + 0.15 * size : low + 0.06 * size;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < rim || p.getY(i) > high - 0.03 * size) continue;
      const bell = Math.hypot(p.getX(i), p.getZ(i) - axis), out = 0.25 / Math.max(0.01, bell);
      press(v.set(p.getX(i) * out, p.getY(i), axis + (p.getZ(i) - axis) * out));
      assert.ok(v.y < p.getY(i) - 0.01 || Math.hypot(v.x, v.z - axis) < bell, `${label}: vlasy vyčnívají z přilby`);
    }
    if (type === 'kettle') continue;
    const skinAt = shape.skin.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > low + 0.05 * size || Math.abs(p.getX(i)) > 0.012 * size) continue;
      for (let j = 0; j < skinAt.count; j++) if (Math.abs(skinAt.getY(j) - p.getY(i)) < 0.003 && Math.abs(skinAt.getX(j) - p.getX(i)) < 0.006) assert.ok(p.getZ(i) > skinAt.getZ(j), `${label}: nánosník se dotýká nosu`);
    }
  }
  shape.apply({}); update(shape.params); body.shapeUsed = {};
  wardrobe.update([piece('helmet', undefined, { type: 'coif' })]);
  {
    const { position: p, skinWeight: w, skinIndex } = wardrobe.parts.get('helmet').geometry.attributes;
    assert.ok(p.array.every(Number.isFinite));
    for (let i = 0; i < p.count; i++) assert.ok(Math.abs([0, 1, 2, 3].reduce((n, k) => n + w.getComponent(i, k), 0) - 1) < 1e-4);
    const eyes = new Box3().setFromBufferAttribute(shape.meshes.find((m) => m !== shape.skin).position);
    const face = Array.from({ length: p.count }, (_, i) => i).filter((i) => Math.abs(p.getX(i)) < 0.04 && p.getZ(i) > eyes.min.z && p.getY(i) < eyes.max.y && p.getY(i) > eyes.min.y - 0.05);
    assert.equal(face.length, 0, 'Kukla zakrývá obličej');
    let through = 0;
    crossings(skin, wardrobe.parts.get('helmet'), (i) => { if (bodyPart(cuttingMap(shape).share, i) === 'head') through++; });
    assert.equal(through, 0, `${sex} ${lod}: hlava prochází kuklou`);
  }

  // Rozsah zbroje: celá má i nohy, menší jen trup s pažemi, samotný kyrys nemá ani šorc a nárameníky.
  const sizes = ['full', 'arms', 'body'].map((extent) => {
    wardrobe.update([piece('armor', undefined, { extent })]);
    assert.equal(wardrobe.parts.has('armor:legs'), extent === 'full');
    const mesh = wardrobe.parts.get('armor');
    assert.equal(hasFaulds(mesh), extent !== 'body');
    assert.equal(mesh.geometry.userData.part.includes('arm'), extent !== 'body');
    return mesh.geometry.index.count;
  });
  assert.ok(sizes[0] === sizes[1] && sizes[1] > sizes[2]);
  // Po ohnutí kloubů zůstane každý díl u těla.
  for (const params of [{}, { fat: 1, belly: 1, hips: 1 }, { fat: -1, legs: -1, shoulders: -1 }]) {
    shape.apply(params);
    update(shape.params);
    body.shapeUsed = params;
    wardrobe.update([piece('trousers'), piece('shoes'), piece('armor')]);
    for (const [name, pose] of Object.entries(poses)) {
      rig.apply(new Map(Object.entries(pose)));
      wardrobe.animate(1 / 60);
      for (const key of ['armor', 'armor:legs']) assert.ok(wardrobe.parts.get(key).geometry.attributes.position.array.every((v) => Math.abs(v) < 3), `${sex} ${name} ${key}`);
    }
    rig.apply(new Map());
  }
  shape.apply({});
  update(shape.params);
  body.shapeUsed = {};

  // Převlečení nemění ani jediný vrchol plechu. U kloubů kontrolujeme
  // délky všech hran po natočení, včetně nákolenek a závěsů šorcu.
  const plates = ['armor', 'armor:legs'];
  wardrobe.update([piece('armor')]);
  const bare = plates.map(key => wardrobe.parts.get(key).articulation.rest.slice());
  wardrobe.update([piece('trousers'), piece('shoes'), piece('gambeson'), piece('mail'), piece('armor'), piece('helmet')]);
  rig.apply(new Map(Object.entries({ ...poses.paže, ...poses.běh })));
  wardrobe.animate(1/60);
  for (const [k, key] of plates.entries()) {
    const mesh = wardrobe.parts.get(key);
    const { rest } = mesh.articulation;
    const { position, skinWeight, skinIndex } = mesh.geometry.attributes;
    assert.deepEqual(rest, bare[k], key + ' kopíruje spodní vrstvy');
    assert.notDeepEqual(position.array, rest);
    assert.ok(skinWeight.array.every((w, i) => w === (i % 4 ? 0 : 1)));
    const idx = mesh.fullIndex.array;
    for (let t = 0; t < idx.length; t++) {
      const i = idx[t], j = idx[t % 3 === 2 ? t - 2 : t + 1];
      assert.equal(skinIndex.getX(i), skinIndex.getX(j));
      const distance = p => Math.hypot(p[3*i]-p[3*j], p[3*i+1]-p[3*j+1], p[3*i+2]-p[3*j+2]);
      assert.ok(Math.abs(distance(rest) - distance(position.array)) < 1e-5, key + ' mění rozměry');
    }
  }
  assert.ok(wardrobe.parts.get('helmet').geometry.attributes.skinWeight.array.every((w,i)=>w===(i%4?0:1)));
  wardrobe.update([]);
  assert.equal(rig.cuirass,false);
  assert.equal(rig.outerPadding,0);
  rig.apply(new Map());

  // Paže v klidu leží na boku. Kde košile paži nezakrývá, kůže paže prochází bokem košile:
  // shader ji tam nekreslí (tuck), dokud se paže od látky neodtáhne.
  for (const params of [{}, {fat:0.45, belly:0.15, hips:0.3, legs:-0.7}]) {
    shape.apply(params);
    update(shape.params);
    body.shapeUsed = params;
    const { share } = cuttingMap(shape);
    for (const sleeves of ['none','short','long']) {
      wardrobe.update([...underwear(sex), piece('hose'), piece('shirt', undefined, { sleeves, length: 'waist' })]);
      const shirt = wardrobe.parts.get('shirt');
      const label = [sex, lod, JSON.stringify(params), sleeves].join(' ');
      // Průramek nesmí kopírovat hrany sítě: střihová hodnota se na žádné hraně kůže nesmí skokem změnit.
      if (sleeves === 'none') {
        const { field } = fieldOf(shape, 'shirt', piece('shirt', undefined, { sleeves, length: 'waist' }));
        const idx = shape.skin.index.array, p = shape.skin.position0;
        let jump = 0;
        for (let i = 0; i < idx.length; i++) {
          const a = idx[i], b = idx[i - i % 3 + (i + 1) % 3];
          if (field[a] < 0 === field[b] < 0 || bodyPart(share, a) === 'leg' || bodyPart(share, b) === 'leg') continue;
          const length = Math.hypot(...[0, 1, 2].map((k) => p[3 * a + k] - p[3 * b + k]));
          jump = Math.max(jump, Math.abs(field[a] - field[b]) - 3 * length);
        }
        assert.ok(jump < 0.02, `${label}: skok na okraji průramku ${jump}`);
      }
      const arms = [];
      for (const pose of [new Map(), new Map([['upperarm_l.abduct',90],['upperarm_r.abduct',90]])]) {
        rig.apply(pose);
        skin.updateMatrixWorld(true);
        const value = Float32Array.from({ length: skin.geometry.attributes.position.count }, (_, i) => tuckAt(skin, i));
        let all = 0, seen = 0;
        crossings(skin, shirt, (i, j, t) => { all++; if (value[i] * (1 - t) + value[j] * t <= 0) seen++; });
        const shown = new Set(skin.geometry.index.array);
        arms.push([...shown].filter((i) => value[i] > 0 && bodyPart(share, i) === 'arm').length);
        // Na hrubé síti projde hrana mezi dvěma vrcholy nad látkou vyboulenou látkou, to hodnoty ve vrcholech nespraví.
        if (!pose.size) assert.ok(seen <= Math.max(10, all * (lod ? 0.25 : 0.5)), `${label}: kůže prosvítá košilí (${seen} z ${all})`);
        if (sleeves === 'long') assert.equal([...shown].filter((i) => value[i] > 0).length, 0, `${label}: pod dlouhým rukávem se nic neskrývá`);
      }
      // Odtažená paže se zase kreslí celá, kromě kůže, která u průramku v látce opravdu zůstala.
      assert.ok(arms[1] <= Math.min(10, Math.max(3, arms[0] / 4)), `${label}: po upažení zůstalo skryto ${arms[1]} vrcholů paže`);
    }
  }
  rig.apply(new Map());
  wardrobe.update([]);
  assert.equal(skin.geometry,source);
  assert.ok(skin.geometry.attributes.tuck.array.every((v, i) => i % 4 !== 3 || v === 1), 'Svlečená kůže se nikde neskrývá');

  // Krátká košile se dříve při nastavení 7 000 zlomila přes celý hrudník.
  if (sex === 'male' && lod === 0) {
    await MeshoptSimplifier.ready;
    body.shapeUsed = { age: 0.92, fat: -0.2, muscle: 0.4, belly: -0.4, shoulders: 0.7, legs: 0.15 };
    shape.apply(body.shapeUsed);
    update(shape.params);
    const clothes = [piece('braies'), piece('hose'), piece('shirt', undefined, { sleeves: 'short', length: 'waist' }), piece('shoes')];
    const cuts = () => [...wardrobe.parts.values()].map(m => m.geometry.index.array.slice());
    wardrobe.update(clothes);
    const full = cuts();
    wardrobe.update([]);
    const jobs = [];
    wardrobe.simplify = ([part]) => {
      jobs.push(part);
      return [MeshoptSimplifier.simplify(part.index, part.position, 3, 3 * part.triangles, 1, ['LockBorder'])[0]];
    };
    wardrobe.onCount = () => {};
    for (const budget of [7000, 15000]) {
      const [index] = MeshoptSimplifier.simplify(new Uint32Array(source.index.array), shape.skin.position0, 3, budget * 3, 1);
      skin.geometry = source.clone();
      skin.geometry.setIndex([...index]);
      wardrobe.update(clothes);
      await new Promise(setImmediate);
      assert.equal(jobs.length, 1, 'Zjednodušuje se jen odkrytá kůže');
      const job = jobs.pop();
      assert.ok(skin.geometry.index.count < job.index.length);
      const [limit, seen] = [index, job.index].map((list) => countRegions(list, shape.regions)[0]);
      assert.equal(job.targets[0], Math.min(limit, seen), 'Celý limit těla patří odkryté kůži');
      assert.deepEqual(cuts(), full, 'Oděv má stejný střih při každém rozpočtu těla');
      wardrobe.update([]);
    }
    skin.geometry = source;
  }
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
  for (const items of [[], outfit, [piece('braies','#47688a')], [piece('braies',undefined,{length:'short'})]]) {
    const person = { ...character, outfit:items };
    const text = saveText(sex,person);
    assert.doesNotMatch(text,/[0-9#]/);
    assert.deepEqual(loadText(text).character.outfit,items);
    assert.deepEqual(toggleTag(toggleTag(person,'modré oči'),'modré oči').outfit,items);
  }
}
assert.deepEqual(loadText('Muž. Bez spodního prádla.').character.outfit,[]);
assert.deepEqual(loadText('Žena. Modré krátké spodky.').character.outfit,[piece('braies','#47688a',{length:'short'})]);
assert.deepEqual(loadText('Muž. Hnědé kalhoty nad kolena.').character.outfit,[piece('braies'),piece('trousers','#78533e',{length:'above'})]);
assert.throws(()=>loadText('Muž. Klobouk a přilba.'));
assert.throws(()=>loadText('Žena. Ocelová košile.'));
{
  // Nárameníky určuje rozsah. Starší popis i soubor s vlastní volbou se dál načte.
  for (const words of ['s mohutnými nárameníky', 's nárameníky', 'bez nárameníků', 'bez plátů na nohou a s nárameníky']) {
    assert.deepEqual(loadText(`Žena. Ocelová plátová zbroj ${words}.`).character.outfit.at(-1), piece('armor', undefined, { extent: words.includes('nohou') ? 'arms' : 'full' }), words);
  }
  const old = { ...JSON.parse(saveConfig('male', readDescription('', 'male').character)), outfit: [{ ...piece('armor'), shoulders: 'none' }] };
  assert.deepEqual(loadConfig(JSON.stringify(old)).character.outfit, [piece('armor')]);
  assert.ok(!('shoulders' in GARMENTS.armor.options));
  // Vzor je v popisu před podstatným jménem a neplete se s prošívanicí.
  for (const [text, item, pattern] of [['Zelený kostkovaný plášť', 'cape', 'check'], ['Pruhovaná košile', 'shirt', 'stripes'], ['Červený vzorovaný kabát', 'coat', 'ornament'], ['Prošívaná vesta', 'vest', 'quilted'], ['Kostkované kalhoty', 'trousers', 'check']]) {
    const g = loadText(`Muž. ${text}.`).character.outfit.at(-1);
    assert.deepEqual([g.item, g.pattern], [item, pattern], text);
  }
  // Lem má šířku a motiv, samotný motiv stačí. Plášť nemá pruhy, starší soubor i popis se přečte bez nich.
  for (const [text, item, trim, motif] of [['Zelený plášť se širokým lemem', 'cape', 'wide', 'braid'], ['Bílá košile s úzkým tkaným lemem s kosočtverci', 'shirt', 'narrow', 'diamonds'], ['Modrý kabát s úponky', 'coat', 'medium', 'vine'], ['Tunika', 'tunic', 'none', 'braid']]) {
    const g = loadText(`Muž. ${text}.`).character.outfit.at(-1);
    assert.deepEqual([g.item, g.trim, g.motif], [item, trim, motif], text);
    assert.equal(!!trimOf(g), trim !== 'none');
    const again = loadText(`Muž. ${garmentWords(g)}`).character.outfit.at(-1);
    assert.deepEqual(again, g, garmentWords(g));
  }
  assert.equal(loadOutfit([{ ...piece('cape'), pattern: 'stripes' }], 'male')[0].pattern, 'none');
  assert.equal(loadText('Muž. Modrý pruhovaný plášť.').character.outfit.at(-1).pattern, 'none');
  for (const item of Object.keys(GARMENTS)) assert.equal(!!GARMENTS[item].options.trim, TRIMMED.includes(item), item);
  for (const name of Object.keys(GARMENTS.cape.options.motif.values)) assert.ok(TRIMS[name] && fs.existsSync(new URL(`../packages/clothes/src/prints/trim-${name}.png`, import.meta.url)), name);
  assert.equal(loadText('Muž. Prošívanice.').character.outfit.at(-1).item, 'gambeson');
  assert.equal(garmentWords(piece('cape', '#536646', { pattern: 'check' })), 'Zelený kostkovaný plášť.');
  // Každý vzor má svůj obrázek a v průměru nemění barvu kusu. Náhodný oděv má nejvýš jeden.
  for (const name of Object.values(GARMENTS).flatMap(({ options }) => Object.keys(options.pattern?.values ?? {}))) assert.ok(name === 'none' || PRINTS.includes(name), name);
  for (const name of PRINTS) assert.ok(fs.existsSync(new URL(`../packages/clothes/src/prints/${name}.jpg`, import.meta.url)), name);
  assert.deepEqual([{ pattern: 'check', wear: 'worn' }, { pattern: 'none', wear: 'worn' }, { wear: 'new' }].map((g) => printOf(g, 'leather')), ['check', 'worn', '']);
  for (let i = 0; i < 200; i++) assert.ok(randomOutfit('female').filter((g) => g.pattern && g.pattern !== 'none').length < 2);
  // Záplaty nejsou, vypadaly jako potisk. Starší záplatovaný kus se načte jako obnošený.
  assert.ok(Object.values(GARMENTS).every(({ options }) => !('patched' in (options.wear?.values ?? {}))));
  assert.deepEqual(loadText('Muž. Hnědý záplatovaný kabát ke kolenům.').character.outfit.at(-1), piece('coat', '#78533e', { length: 'knee', wear: 'worn' }));
  // Přilba je kónická s nánosníkem, nebo železný klobouk s krempou. Dřívější přilba bez obojího se načte jako kónická.
  for (const [text, options] of [['Přilba', {}], ['Otevřená přilba', {}], ['Kónická přilba', {}], ['Přilba s nánosníkem', {}], ['Železný klobouk', { type: 'kettle' }], ['Obnošený železný klobouk', { type: 'kettle', wear: 'worn' }]]) {
    assert.deepEqual(loadText(`Muž. ${text}.`).character.outfit.at(-1), piece('helmet', undefined, options), text);
  }
  assert.equal(loadText('Muž. Černý klobouk.').character.outfit.at(-1).item, 'hat');
  assert.equal(garmentWords(piece('helmet', '#292728', { type: 'kettle', wear: 'worn' })), 'Černý obnošený železný klobouk.');
  assert.deepEqual(loadConfig(JSON.stringify({ ...old, outfit: [{ ...piece('helmet'), type: 'open' }] })).character.outfit, [piece('helmet')]);
  const mended = { ...old, outfit: [{ ...piece('armor'), wear: 'patched' }] };
  assert.deepEqual(loadConfig(JSON.stringify(mended)).character.outfit, [piece('armor', undefined, { wear: 'worn' })]);
  assert.deepEqual(loadText('Muž. Záplatovaná plátová zbroj.').character.outfit.at(-1), piece('armor', undefined, { wear: 'worn' }));
  assert.equal(garmentWords(piece('armor', undefined, { extent: 'body', wear: 'worn' })), 'Obnošený kyrys.');
  assert.deepEqual(Object.values(GARMENTS.armor.options.extent.values).map((v) => v[3]), ['Kyrys', 'Trup a paže', 'Plná zbroj']);
}
for (const [text, extent] of [['Kyrys', 'body'], ['Kyris', 'body'], ['Plátová zbroj jen na trup', 'body'], ['Plátová zbroj na trup a paže', 'arms'], ['Plná zbroj', 'full'], ['Plná plátová zbroj', 'full']]) {
  assert.equal(loadText(`Muž. ${text}.`).character.outfit.at(-1).extent, extent, text);
}
assert.equal(garmentWords(piece('armor', undefined, { extent: 'body' })), 'Kyrys.');
assert.match(garmentWords(piece('armor', '#1d1d1f', { extent: 'body' })), /ý kyrys\.$/);
assert.deepEqual(loadText('Muž. Dlouhý rozepnutý vlněný kabát s malým stojatým límcem.').character.outfit.at(-1),
  piece('coat',undefined,{length:'calf',closure:'open',collar:'stand'}));
{
  // Kožešinový límec nahradil stojatý, starší soubor se s ním dál načte.
  const old = { ...JSON.parse(saveConfig('male', readDescription('', 'male').character)), outfit: [{ ...piece('coat'), collar: 'fur' }] };
  assert.deepEqual(loadConfig(JSON.stringify(old)).character.outfit, [piece('coat', undefined, { collar: 'stand' })]);
  assert.equal(loadText('Muž. Kabát s kožešinovým límcem.').character.outfit.at(-1).collar, 'stand');
}
assert.deepEqual(loadText('Muž. Krátká prošívanice, kroužková zbroj do půli stehen a kroužková kukla.').character.outfit,
  [piece('braies'), piece('gambeson', undefined, { length: 'waist' }), piece('mail', undefined, { length: 'thigh' }), piece('helmet', undefined, { type: 'coif' })]);
assert.throws(() => loadText('Muž. Klobouk a kroužková kukla.'));
assert.equal(loadText('Žena. Červená sukně.').character.outfit.at(-1).item, 'skirt');
assert.equal(loadText('Muž. Dlouhá tunika.').character.outfit.at(-1).item, 'tunic');
for (const sex of ['male','female']) for (let i = 0; i < 200; i++) {
  const outfit = randomOutfit(sex);
  assert.ok(outfit.every((g) => WEARABLE.includes(g.item)));
  const has = (item) => outfit.some((g) => g.item === item);
  assert.ok(has('shoes') && !has('hat') && outfit.every((g) => groupOf(g.item) !== 'armor'), 'náhodný oděv má boty a nemá zbroj ani klobouk');
  assert.ok(sex === 'male' ? has('trousers') && !has('skirt') : has('trousers') !== has('skirt'), 'muž má kalhoty, žena kalhoty nebo sukni');
  assert.deepEqual(loadText(saveText(sex,{...readDescription('',sex).character,outfit})).character.outfit,outfit);
}
assert.deepEqual(loadText('Muž. Modrá košile nad kolena s velkým rozparkem u krku a malým stojatým límcem.').character.outfit,
  [piece('braies'), piece('shirt', '#47688a', { length: 'above', slit: 'large', collar: 'stand' })]);
assert.equal(loadText('Muž. Košile s rozparkem.').character.outfit.at(-1).slit, 'small');
{
  // Stará košile bez nových vlastností se načte jako dosud. Náhodná košile má i jiné barvy než bílou.
  const { slit, collar, ...old } = piece('shirt');
  assert.deepEqual(loadConfig(JSON.stringify({ ...JSON.parse(saveConfig('male', readDescription('', 'male').character)), outfit: [old] })).character.outfit, [piece('shirt')]);
  const colors = new Map();
  for (let i = 0; i < 2000; i++) for (const outfit of [randomOutfit('male'), recolorOutfit([piece('shirt')])]) for (const g of outfit) if (g.item === 'shirt') colors.set(g.color, (colors.get(g.color) ?? 0) + 1);
  const total = [...colors.values()].reduce((a, b) => a + b);
  assert.ok(colors.size >= 7 && Math.max(...colors.values()) < total * 0.25, 'barvy náhodné košile');
}
assert.deepEqual(loadText('Muž. Zelené punčochy.').character.outfit,[piece('braies'),piece('hose')]);
// Svrchní oblečení: výchozí prádlo zůstává, pokud ho text výslovně nevyloučí.
assert.deepEqual(loadText('Muž. Bílá košile a hnědé kalhoty.').character.outfit,[piece('braies'),piece('trousers','#78533e'),piece('shirt','#faf9f3')]);
assert.deepEqual(loadText('Žena. Bez spodního prádla. Zelené kalhoty, vysoké boty.').character.outfit,[piece('trousers','#536646'),piece('shoes',undefined,{height:'knee'})]);
assert.deepEqual(loadText('Muž. Černé rukavice bez prstů.').character.outfit,[piece('braies'),piece('gloves','#292728',{fingers:'none'})]);
assert.deepEqual(loadText('Muž. Hnědé široké kalhoty ke kolenům, košile s krátkými rukávy.').character.outfit,
  [piece('braies'),piece('trousers','#78533e',{fit:'wide',length:'knee'}),piece('shirt',undefined,{sleeves:'short'})]);
assert.deepEqual(loadText('Muž. V holínkách a krátké košili.').character.outfit,[piece('braies'),piece('shirt',undefined,{length:'waist'}),piece('shoes',undefined,{height:'knee'})]);
// Dřívější samostatné kusy se načtou jako vlastnosti.
{
  const { character } = readDescription('','male');
  const { outfit, ...old } = character;
  const json = JSON.stringify({sex:'male',...old,outfit:[{item:'mitts',color:'#292728',material:'leather'},{item:'boots',color:'#3b2a20',material:'leather'}]});
  assert.deepEqual(loadConfig(json).character.outfit,[piece('gloves','#292728',{fingers:'none'}),piece('shoes',undefined,{height:'knee'})]);
}
assert.deepEqual(loadText('Muž. Rukavice a boty.').character.outfit,[piece('braies'),piece('gloves'),piece('shoes')]);
for (const sex of ['male','female']) {
  const { character } = readDescription('',sex);
  // Každá hodnota každé vlastnosti projde textem tam i zpět.
  const variants = WEARABLE.map((item) => [item, GARMENTS[item]]).flatMap(([item, spec]) => Object.entries(spec.options).flatMap(([key, o]) =>
    Object.keys(o.values).map((value) => [piece(item, undefined, { [key]: value })])));
  for (const items of [WEARABLE.filter(k=>k!=='helmet').map((k) => piece(k)), [piece('hose'),piece('trousers','#47688a'),piece('shoes','#292728')], ...variants,
    [piece('trousers','#292728',{fit:'tight',length:'calf'}),piece('shirt',undefined,{sleeves:'none',length:'waist'}),piece('gloves',undefined,{fingers:'none',cuff:'long'})]]) {
    const person = { ...character, outfit: items };
    const text = saveText(sex,person);
    assert.deepEqual(loadText(text).character.outfit,items,text);
  }
}
console.log('Střihy, oděv a ukládání v pořádku');

// Přepnutí pohlaví: vousy zůstanou muži, dva culíky ženě; ostatní se přenese.
{
  const { carryGroom, emptyGroom } = await import('../packages/character/src/hair/styles.js');
  const man = { ...emptyGroom(), beard: { ...emptyGroom().beard, chin: 0.6 }, color: '#111111' };
  const woman = { ...emptyGroom(), hair: { ...emptyGroom().hair, tie: 'twintails' } };
  const toWoman = carryGroom('female', man, woman);
  assert.equal(toWoman.beard.chin, 0, 'žena nemá vousy');
  assert.equal(toWoman.color, '#111111', 'barva vlasů se přenese');
  const back = carryGroom('male', toWoman, man);
  assert.equal(back.beard.chin, 0.6, 'muži se vousy vrátí');
  assert.notEqual(carryGroom('male', woman, man).hair.tie, 'twintails', 'muž nemá dva culíky');
}
assert.deepEqual(loadText('Žena. Bílá košile crop top.').character.outfit,[...underwear('female'),piece('shirt',undefined,{length:'crop'})]);
console.log('Přepnutí pohlaví v pořádku');

const oldBand = { item: 'bandeau', color: '#47688a' };
const legacy = { sex: 'female', ...readDescription('Žena.', 'female').character, outfit: [oldBand] };
assert.deepEqual(loadConfig(JSON.stringify(legacy)).character.outfit, [oldBand]);
assert.deepEqual(loadText('Žena. Modrý lněný prsní ovin.').character.outfit, [oldBand]);
assert.deepEqual(loadText('Žena. V modré košili a červených kalhotách.').character.outfit,
  [...underwear('female'), piece('trousers','#8d3932'),piece('shirt','#47688a')]);
assert.equal(loadText('Muž. V černých botách.').character.outfit.at(-1).color, '#292728');
assert.deepEqual(loadText('Muž. Bez bot.').character.outfit, underwear('male'));
assert.deepEqual(loadText('Muž. Odřená hnědá vesta s nýty, záplatované kalhoty.').character.outfit,
  [piece('braies'), piece('trousers', undefined, { wear: 'worn' }), piece('vest', undefined, { wear: 'worn', studs: 'yes' })]);
for (const item of ['coat', 'shoes']) { // Kabát a boty nýty nemají, starší soubor s nimi se ale načte.
  assert.ok(!('studs' in piece(item)));
  assert.deepEqual(loadConfig(JSON.stringify({ ...legacy, outfit: [{ ...piece(item), studs: 'yes' }] })).character.outfit, [piece(item)]);
}
assert.deepEqual(loadText('Muž. Hnědý kabát ke kolenům s nýty.').character.outfit, loadText('Muž. Hnědý kabát ke kolenům.').character.outfit);
assert.deepEqual(readDescription('Muž. Boty s nýty. Vesta s nýty.', 'male').ignored, ['Boty s nýty']);
{ // Starší soubor stav oblečení nezná.
  const { wear, ...old } = piece('trousers');
  assert.deepEqual(loadConfig(JSON.stringify({ ...legacy, outfit: [old] })).character.outfit, [piece('trousers')]);
}
assert.throws(() => loadText('Žena. Košile ke kolenům.'));
{ // Materiál se nevybírá: ve starším souboru ani v popisu nic nezmění, ale načtení nebrání.
  const old = { ...piece('shirt'), material: 'wool' };
  assert.deepEqual(loadConfig(JSON.stringify({ ...legacy, outfit: [old] })).character.outfit, [piece('shirt')]);
  assert.deepEqual(loadText('Muž. Vlněná košile.').character.outfit, loadText('Muž. Košile.').character.outfit);
  assert.deepEqual(readDescription('Muž. Vlněná košile. Kožené boty.', 'male').ignored, ['Vlněná košile']);
  for (let i = 0; i < 50; i++) assert.ok(randomOutfit('female').every((g) => !('material' in g)));
}
for (const outfit of [[piece('braies'), oldBand], [oldBand], [piece('shirt',undefined,{sleeves:'elbow'})]]) {
  const words = saveText('female', { ...legacy, outfit });
  assert.doesNotMatch(words, /ovin/i);
  assert.deepEqual(loadText(words).character.outfit, outfit, words);
}
