// node tools/compare_faces.mjs [adresář] — srovnání v lokálním Chromu, cesta v CHROME.
// --nose: každé slovo o nosu jako typická podoba a tři náhodné nosy z jeho oblasti, zepředu a z profilu.
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// --eyes [--toon]: detail víček zepředu, ze strany a při mrknutí.
const eyes = process.argv.includes('--eyes');
const randomFaces = process.argv.includes('--random');
const outer = process.argv.includes('--outer');
const cartoon = outer || process.argv.includes('--toon');
const comics = process.argv.includes('--2d') || process.argv.includes('--drawn') || process.argv.includes('--moods'); // styl 2D místo realistického
const clothes = process.argv.includes('--clothes');
const noses = process.argv.includes('--nose');
// --smile: úsměv od klidu po nejsilnější zblízka, zepředu a ze tří čtvrtin; s --toon a --2d v daném stylu.
const smiles = process.argv.includes('--smile');
// --drawn: kresba obličeje pro styl 2D: každý díl zvlášť, náhodné postavy bez ní a s ní, úsměv a mrknutí. Styl 2D se zapne sám.
const drawings = process.argv.includes('--drawn');
// --moods: tahy vrásek podle věku a nálady a strniště ve stylu 2D. Styl 2D se zapne sám.
const moods = process.argv.includes('--moods');
// --faces="popis|popis": portréty s dopočítaným líčením a barvami, jak je uvidí uživatel; s --toon kresleně.
const faces = process.argv.find(arg => arg.startsWith('--faces='))?.slice(8).split('|');
// --close přiblíží paže a trup. --body nebo --body="popis|popis": celé postavy v klidu, jak je drží mozek, zepředu, ze tří čtvrtin, z boku a zezadu.
const bodyArg = process.argv.find(arg => arg === '--body' || arg.startsWith('--body='));
const bodies = bodyArg && (bodyArg.slice(7) || ['', 'Mohutná postava', 'Hubená postava', 'Vychrtlá postava', 'Ruce v bok', 'Založené ruce', 'Ruce za zády',
  'Mohutná postava. Ruce za zády', 'Mohutná postava. Založené ruce', 'Tlustá postava. Ruce v bok'].join('|')).split('|');
// --hair, --beard: všechny účesy nebo vousy z nabídky ze tří stran. Vlastní výběr: --hair="popis|popis".
const listArg = (name) => { const arg = process.argv.find(a => a === name || a.startsWith(name + '=')); return arg && arg.slice(name.length + 1).split('|').filter(Boolean); };
const cuts = listArg('--hair'), beards = listArg('--beard');
const zoom = process.argv.includes('--zoom');
const output = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? (cuts || beards ? 'dist/hair' : bodies ? 'dist/bodies' : outer ? 'dist/outer' : cartoon ? 'dist/toon' : clothes ? 'dist/clothes' : noses ? 'dist/noses' : smiles ? 'dist/smile' : drawings ? 'dist/drawn' : moods ? 'dist/moods' : 'dist/faces');
mkdirSync(output, { recursive: true });
// Přístup ke scéně je součástí pouze tohoto testovacího serveru.
const comparison = `
renderer.setAnimationLoop(null);
if (toon.enabled || !comic.enabled || grid.visible || !$('input[name=look][value=comic]').checked ||
    tris.body !== 1500 || tris.face !== 1500 || tris.hair !== 4000 || tris.clothes !== 4000 ||
    $('[data-tris=face][type=number]').valueAsNumber !== tris.face) {
  throw Error('Výchozí styl nebo počet trojúhelníků');
}
$('input[name=look][value=real]').click();
if (toon.enabled || comic.enabled || !grid.visible) throw Error('Přepnutí realistického stylu');
if (${cartoon}) {
  document.querySelector('input[name=look][value=toon]').click();
  if (!toon.enabled || grid.visible) throw Error('Přepnutí kresleného stylu');
}
if (${comics}) {
  document.querySelector('input[name=look][value=comic]').click();
  if (toon.enabled || !comic.enabled || grid.visible) throw Error('Přepnutí stylu 2D');
}
window.checkSliders = async () => {
  await refresh();
  const next = () => new Promise(resolve => requestAnimationFrame(resolve));
  const move = async (key, value) => {
    const { input } = shapeRows.find(r => r.key === key);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await next();
    while (dressTimer) await next(); // účes a pleť se obnoví až po skončení tažení
    return input;
  };
  for (const [key, pane] of Object.entries({ silver: 'Color', flush: 'Color', freckles: 'Color', thinning: 'Hair', earPoint: 'Face' })) {
    const { input } = shapeRows.find(r => r.key === key);
    if (!input.closest('#detail' + pane)) throw Error('Umístění posuvníku ' + key);
  }
  await move('silver', 0.6);
  await move('thinning', 0.35);
  await move('flush', 0.5);
  await move('freckles', 0.7);
  await move('earPoint', -1);
  if (body.shape.params.earPoint !== -1) throw Error('Zaoblení uší');
  await move('earPoint', 1);
  if (body.shape.params.earPoint !== 1 || body.hair.hairAge.value.x !== 0.6 || body.hair.hairAge.value.y !== 0.35) throw Error('Vlasy a uši');
  const before = character();
  $('[data-random="Face"]').click();
  await next();
  const changed = difference(before, character());
  if (!changed.length || changed.some(key => !FACE_KEYS.includes(key))) throw Error('Náhodný obličej změnil jiné části postavy');
  $('#faceReset').click();
  await next();
  if (body.shape.params.earPoint || body.shape.params.silver !== 0.6 || body.shape.params.thinning !== 0.35) throw Error('Původní obličej');
  if (body.hair.flush.value !== 0.5 || body.hair.detail.value.x !== 0.7) throw Error('Ruměnec a pihy');
  $('#colorReset').click();
  await next();
  if ('silver' in shapes[sex] || body.hair.flush.value || body.hair.detail.value.x || body.shape.params.thinning !== 0.35) throw Error('Původní barvy');
  $('#hairReset').click();
  await next();
  if ('thinning' in shapes[sex]) throw Error('Obnovení řídnutí vlasů');
  await move('age', 85);
  if (yearsOf(body.shape.params.age) !== 85 || body.hair.hairAge.value.x < 0.9) throw Error('Věk nebo šedivění');
  const input = await move('creases', 0);
  if (body.hair.detail.value.y !== 0) throw Error('Ruční nastavení vrásek');
  input.closest('label').querySelector('button').click();
  await next();
  if (body.hair.detail.value.y < 0.9) throw Error('Automatické vrásky');
};
window.checkClothes = async () => {
  sex = 'female';
  outfits.female = underwear(sex);
  await refresh();
  const bottom = clothesControls.find(c => c.item === 'braies');
  const band = clothesControls.find(c => c.item === 'bandeau');
  if (band.group.isConnected || !bottom.wear.checked || !band.toggle.checked) throw Error('Společné prádlo');
  bottom.wear.click();
  if (outfits.female.length) throw Error('Svléknutí prádla');
  bottom.wear.click();
  if (outfits.female.length !== 2) throw Error('Obléknutí prádla');
  band.dye.value = '#123456';
  band.dye.dispatchEvent(new Event('input'));
  if (outfits.female[0].color === outfits.female[1].color) throw Error('Samostatná změna barvy');
  switchSex('male');
  switchSex('female');
  if (outfits.female[1]?.color !== '#123456') throw Error('Ztráta barvy po přepnutí');
  await new Promise(resolve => requestAnimationFrame(resolve));
};
window.checkHeadwear = async () => {
  sex='female';
  setCharacter(readDescription('Žena. Dlouhé vlasy. Bílá košile.',sex).character);
  await refresh();
  const original = JSON.stringify(grooms[sex]);
  const positions = () => body.hair.mesh.geometry.attributes.position.array;
  const before = positions().slice();
  const click = async item => {
    clothesControls.find(c=>c.item===item).wear.click();
    await new Promise(resolve=>requestAnimationFrame(resolve));
  };
  await click('hat');
  if (!body.hair.hat || !positions().some((x,i)=>x!==before[i])) throw Error('Vlasy pod kloboukem');
  await click('helmet');
  if (body.wardrobe.parts.has('hat') || !body.wardrobe.parts.has('helmet')) throw Error('Přilba a klobouk');
  await click('helmet');
  if (body.hair.hat || JSON.stringify(grooms[sex])!==original || !positions().every((x,i)=>x===before[i]))
    throw Error('Účes po sejmutí přilby');
};
window.compareClothes = async (who, mode) => {
  sex = who;
  setTris(mode === 'detail' ? LEVELS.at(-1) : DEFAULT_TRIS);
  const sets = ${outer} ? [
    'Bílá košile. Klobouk. Hnědá vesta. Černé kalhoty. Boty.',
    'Bílá košile. Klobouk se širokou krempou. Rozepnutá červená vesta. Kalhoty. Boty.',
    'Opasek s měšcem. Přilba. Plátová zbroj. Modrá prošívanice. Kalhoty. Vysoké boty.',
    'Dlouhý rozepnutý zelený kabát se stojatým límcem. Košile. Kalhoty. Vysoké boty.',
    'Červený plášť. Kroužková košile. Kalhoty. Vysoké boty.',
    'Opasek. Modrý kabát ke kolenům. Kalhoty. Boty.',
    'Bílá košile. Zelená sukně. Boty.',
    'Červená tunika ke kolenům. Boty.',
  ] : [
    'Modrá košile. Hnědé kalhoty. Rukavice. Vysoké boty.',
    'Bílá košile s krátkými rukávy. Modré kalhoty ke kolenům. Boty.',
    'Červená košile. Punčochy. Vysoké boty.',
    'Bílá košile. Úzké kalhoty. Boty.',
  ];
  const w = 352, h = 530;
  const sheet = document.createElement('canvas');
  sheet.width = sets.length * w;
  sheet.height = h * 4;
  const ctx = sheet.getContext('2d');
  renderer.setSize(w,h,false);
  camera.aspect = w/h;
  camera.updateProjectionMatrix();
  for (const [i,text] of sets.entries()) {
    const person = readDescription(text, who).character;
    setCharacter(person);
    await refresh();
    while (simplify.pending) await new Promise(resolve => setTimeout(resolve, 10));
    if (body?.sex !== who || !body.wardrobe.parts.size) throw Error(statusEl.textContent);
    body.root.rotation.set(0,0,0);
    body.rig.apply(new Map(i === 3 ? [['thigh_l.flex', 60]] : []));
    for (let frame = 0; frame < 12; frame++) body.wardrobe.animate(1/60);
    const target = new THREE.Vector3(0,body.shape.metrics.height/2,0);
    if (${outer} && i===2) {
      const {exportBody} = await import('@chargen/character/export');
      const {GLTFLoader} = await import('three/addons/loaders/GLTFLoader.js');
      const glb = await exportBody(body, colors[who]);
      const exported = await new GLTFLoader().parseAsync(glb,'');
      for (const mesh of body.wardrobe.parts.values()) {
        const name = THREE.PropertyBinding.sanitizeNodeName(mesh.name);
        if (!exported.scene.getObjectByName(name)) throw Error('V GLB chybí '+name);
      }
    }
    for (const [row,angle] of [0,Math.PI/2,Math.PI,-Math.PI/2].entries()) {
      camera.position.set(Math.sin(angle)*4.4,0,Math.cos(angle)*4.4).add(target);
      camera.lookAt(target);
      toon.render(scene,camera);
      ctx.drawImage(canvas,i*w,row*h,w,h);
    }
  }
  return sheet.toDataURL();
};
window.compareBodies = async (who) => {
  const { Brain } = await import('/packages/character/src/behavior/brain.js');
  sex = who;
  setTris(LEVELS.at(-1));
  const sets = ${JSON.stringify(bodies)};
  const close = ${process.argv.includes('--close')};
  const w = close ? 380 : 300, h = close ? 400 : 480;
  const sheet = document.createElement('canvas');
  sheet.width = sets.length * w;
  sheet.height = 32 + h * 4;
  const ctx = sheet.getContext('2d');
  ctx.font = '14px sans-serif';
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  renderer.setSize(w,h,false);
  camera.aspect = w/h;
  camera.updateProjectionMatrix();
  for (const [i,text] of sets.entries()) {
    const person = readDescription((who === 'male' ? 'Muž. ' : 'Žena. ') + text + '. Krátké vlasy.', who).character;
    setCharacter(person);
    await refresh();
    while (simplify.pending) await new Promise(resolve => setTimeout(resolve, 10));
    if (body?.sex !== who) throw Error(statusEl.textContent);
    // Vlastní mozek bez náhody, aby šly snímky porovnat.
    const brain = new Brain({ behavior: person.behavior });
    brain.setRig(body.rig);
    for (let t = 0; t < 1.5; t += 1/60) brain.update(1/60);
    body.root.rotation.set(0,0,0);
    body.root.updateMatrixWorld(true);
    for (let frame = 0; frame < 12; frame++) body.wardrobe.animate(1/60);
    const target = new THREE.Vector3(body.root.position.x, close ? body.shape.metrics.height * 0.64 : 0.95, body.root.position.z);
    const away = close ? 2.3 * body.shape.metrics.size : 4.6;
    ctx.fillText(text || 'výchozí', (i+0.5)*w, 22);
    for (const [row,angle] of [0,Math.PI/4,Math.PI/2,Math.PI].entries()) {
      camera.position.set(Math.sin(angle)*away,0.1,Math.cos(angle)*away).add(target);
      camera.lookAt(target);
      toon.render(scene,camera);
      ctx.drawImage(canvas,i*w,32+row*h,w,h);
    }
  }
  return sheet.toDataURL();
};
window.compareHair = async (who, mode) => {
  const { GROOM_MENU, groomFor } = await import('/packages/character/src/hair/styles.js');
  sex = who;
  setTris(LEVELS.at(-1));
  const beard = mode === 'beard';
  const wanted = beard ? ${JSON.stringify(beards ?? null)} : ${JSON.stringify(cuts ?? null)};
  const start = who === 'male' ? 'Muž. 30 let. ' : 'Žena. 30 let. ';
  const part = GROOM_MENU.find(({ key }) => key === mode);
  // Co druhé pohlaví nesmí mít, se přeskočí.
  const sets = wanted.length ? wanted : part.shapes.filter(text => {
    const { groom } = readDescription(start + text + '.', who).character;
    return !readDescription(start + text + '.', who).dropped?.length && groomFor(who, groom) === groom;
  });
  const zoom = ${zoom ? 2 : 1}, w = 230 * zoom, h = 300 * zoom, per = 9 / zoom | 0; // --zoom: dvojnásobné políčko
  const sheet = document.createElement('canvas');
  sheet.width = Math.min(per, sets.length) * w;
  sheet.height = Math.ceil(sets.length / per) * (3 * h + 26);
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#242529';
  ctx.fillRect(0,0,sheet.width,sheet.height);
  ctx.font = '15px sans-serif';
  ctx.textAlign = 'center';
  renderer.setSize(w,h,false);
  camera.aspect = w/h;
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  const times = [];
  for (const [i,text] of sets.entries()) {
    setCharacter(readDescription(start + (beard ? 'Sestřih. ' : '') + text + '.', who).character);
    await refresh();
    while (simplify.pending) await new Promise(resolve => setTimeout(resolve, 10));
    if (body?.sex !== who) throw Error(statusEl.textContent);
    body.life.motion.value.set(0,0,0,0);
    body.root.rotation.set(0,0,0);
    body.groomUsed = null; // změří se celá stavba účesu
    const since = performance.now();
    regroom();
    times.push(text + ' ' + Math.round(performance.now() - since) + ' ms, ' + body.hair.triangles);
    const long = !beard && Number.isFinite(body.hair.bottom) && body.hair.bottom < facePoint().y - 0.22;
    const target = facePoint();
    target.z -= beard ? 0 : 0.03; // střed hlavy, aby se vešla i z boku a zezadu
    target.y += beard ? -0.03 : long ? -0.12 : 0.02;
    const x = i % per * w, y = Math.floor(i / per) * (3 * h + 26);
    ctx.fillStyle = 'white';
    ctx.fillText(text, x + w/2, y + 18);
    const distance = beard ? 0.62 : long ? 1.15 : 0.78;
    for (const [row,angle] of (beard ? [0, 0.75, Math.PI/2] : [0.35, Math.PI/2, Math.PI*0.82]).entries()) {
      camera.position.set(Math.sin(angle)*distance,0.03,Math.cos(angle)*distance).add(target);
      camera.lookAt(target);
      toon.render(scene,camera);
      ctx.drawImage(canvas,x,y+26+row*h,w,h);
    }
  }
  console.log(times.join(' | '));
  window.hairTimes = times.join(' | ');
  return sheet.toDataURL();
};
window.compareNoses = async (who) => {
  const { readOps } = await import('/packages/character/src/text/read.js');
  const { sampleIn } = await import('/packages/character/src/text/regions.js');
  const { FACE } = await import('/packages/character/src/face/face.js');
  const nose = FACE.find(f => f.title === 'Nos');
  const keys = nose.params.map(([key]) => key);
  const words = [...nose.words, ...nose.more].filter(text => readOps(text).ops.some(op => op.is));
  sex = who;
  setTris(LEVELS.at(-1));
  let seed = 11;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const w = 150, h = 180, label = 150, samples = 4;
  const sheet = document.createElement('canvas');
  sheet.width = label + samples * 2 * w;
  sheet.height = 32 + words.length * h;
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#242529';
  ctx.fillRect(0,0,sheet.width,sheet.height);
  ctx.font = '15px sans-serif';
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ['typický', 'z oblasti', 'z oblasti', 'z oblasti'].forEach((t, i) => ctx.fillText(t, label + (i + 0.5) * 2 * w, 22));
  renderer.setSize(w,h,false);
  camera.aspect = w/h;
  camera.updateProjectionMatrix();
  const base = readDescription((who === 'male' ? 'Muž.' : 'Žena.') + ' Holá hlava.', who).character;
  for (const [row, text] of words.entries()) {
    const region = Object.assign({}, ...readOps(text).ops.map(op => op.is ?? {}));
    const typical = readDescription((who === 'male' ? 'Muž. ' : 'Žena. ') + text + '. Holá hlava.', who).character;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'white';
    ctx.fillText(text, 8, 32 + row * h + h / 2);
    ctx.textAlign = 'center';
    for (let i = 0; i < samples; i++) {
      const shape = i ? { ...base.shape, ...sampleIn(region, keys, random) } : typical.shape;
      setCharacter({ ...base, shape });
      await refresh();
      if (body?.sex !== who) throw Error(statusEl.textContent);
      body.life.motion.value.set(0,0,0,0);
      body.root.rotation.set(0,0,0);
      const target = facePoint();
      target.z += 0.11; // nos, ne střed hlavy: z profilu tak stojí uprostřed obrázku
      target.y += 0.0;
      const material = body.skins[0].material;
      for (const mesh of body.skins) mesh.material = surfaces.clay;
      for (const [view, angle] of [0, Math.PI / 2].entries()) {
        camera.position.set(Math.sin(angle)*0.4,0,Math.cos(angle)*0.4).add(target);
        camera.lookAt(target);
        toon.render(scene,camera);
        ctx.drawImage(canvas,label + (i * 2 + view) * w,32 + row * h,w,h);
      }
      for (const mesh of body.skins) mesh.material = material;
    }
  }
  return sheet.toDataURL();
};
// --random porovná stejné tělo, věk, světlo a účes. Mění se pouze parametry obličeje.
window.compareRandom = async (who) => {
  sex = who;
  setTris(DEFAULT_TRIS);
  const base = readDescription((who === 'male' ? 'Muž.' : 'Žena.') + ' 35 let. Sestřih. Hnědé vlasy.', who).character;
  setCharacter(base);
  await refresh();
  body.life.motion.value.set(0,0,0,0);
  body.root.rotation.set(0,0,0);
  const w = 220, h = 258, cols = 6;
  const sheet = document.createElement('canvas');
  sheet.width = cols*w;
  sheet.height = 3*(h+32);
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#242529';
  ctx.fillRect(0,0,sheet.width,sheet.height);
  ctx.font = '16px sans-serif';
  ctx.fillStyle = 'white';
  renderer.setSize(w,h,false);
  camera.aspect = w/h;
  camera.updateProjectionMatrix();
  const { randomCharacter } = await import('@chargen/generators');
  const labels = ['Původní generátor obličeje', 'Náhodná postava', 'Nový generátor obličeje'];
  for (const [row,label] of labels.entries()) {
    let seed = 12345;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const y = row * (h+32);
    ctx.fillText(label,12,y+22);
    for (let col = 0; col < cols; col++) {
      let shape;
      if (row === 0) shape = randomCharacter(who,random).shape;
      if (row === 1) {
        const {character,ops} = readDescription(randomDescription(who,random),who);
        shape = individualize(character,who,ops,col).shape;
      }
      if (row === 2) shape = randomFace(who,base.shape,random);
      shapes[who] = { ...base.shape, ...Object.fromEntries(Object.entries(shape).filter(([k]) => FACE_KEYS.includes(k))) };
      reshape();
      dress();
      const target = facePoint();
      target.z += 0.012;
      target.y += 0.021;
      camera.position.set(0,0,0.69).add(target);
      camera.lookAt(target);
      toon.render(scene,camera);
      ctx.drawImage(canvas,col*w,y+32,w,h);
    }
  }
  return sheet.toDataURL();
};
window.compareSmiles = async (who) => {
  sex = who;
  setTris(toon.enabled || comic.enabled ? DEFAULT_TRIS : LEVELS.at(-1));
  const sets = [['30 let', 0], ['30 let', 0.5], ['30 let', 1], ['30 let. Plné rty', 1], ['30 let. Úzké rty. Široká ústa', 1], ['65 let', 1]];
  const w = 330, h = 330;
  const sheet = document.createElement('canvas');
  sheet.width = sets.length * w;
  sheet.height = 32 + h * 3;
  const ctx = sheet.getContext('2d');
  ctx.font = '15px sans-serif';
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  renderer.setSize(w,h,false);
  camera.aspect = 1;
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  for (const [i,[text,smile]] of sets.entries()) {
    setCharacter(readDescription((who === 'male' ? 'Muž. ' : 'Žena. ') + text + '. Krátké vlasy.', who).character);
    await refresh();
    while (simplify.pending) await new Promise(resolve => setTimeout(resolve, 10));
    if (body?.sex !== who) throw Error(statusEl.textContent);
    body.root.rotation.set(0,0,0);
    body.life.motion.value.set(0,smile,0,0);
    ctx.fillText(text + ' – úsměv ' + smile,(i+0.5)*w,22);
    for (const [row,[angle,distance,down]] of [[0,0.5,0],[0,0.26,0.06],[0.7,0.26,0.06]].entries()) {
      const target = facePoint();
      target.y += 0.012 - down;
      target.z += down;
      camera.position.set(Math.sin(angle)*distance,0,Math.cos(angle)*distance).add(target);
      camera.lookAt(target);
      toon.render(scene,camera);
      ctx.drawImage(canvas,i*w,32+row*h,w,h);
    }
  }
  return sheet.toDataURL();
};
// Výběry kresby v panelu, JSON, historie a zachování při úpravě textu.
window.checkDrawing = async () => {
  await refresh();
  const next = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const cells = () => body.hair.drawn.value.toArray();
  const [eyes] = drawingRows;
  const choose = async id => {
    eyes.select.value = id;
    eyes.select.dispatchEvent(new Event('change', { bubbles: true }));
    await next();
  };
  await choose('');
  if (cells()[0] !== -1) throw Error('Bez kresby');
  await choose('p01');
  if (cells()[0] < 0 || JSON.parse(saveConfig(sex, character())).drawing.eyes !== 'p01') throw Error('Výběr kresby');
  await choose('p02');
  remember.back();
  await next();
  if (eyes.select.value !== 'p01' || character().drawing.eyes !== 'p01') throw Error('Krok zpět');
  description.value += ' Modré oči.';
  applyDescription();
  await next();
  if (character().drawing.eyes !== 'p01') throw Error('Úprava textu změnila kresbu');
  $('[data-random="Face"]').click();
  await next();
  if (Object.keys(character().drawing).length !== 6 || cells().some(cell => cell < 0)) throw Error('Náhodný obličej bez kresby');
  $('#faceReset').click();
  await next();
  if (cells().some(cell => cell >= 0) || eyes.select.value) throw Error('Původní obličej');
};
window.compareDrawings = async (who, mode) => {
  const { DRAWING } = await import('@chargen/character');
  const { randomDrawing } = await import('@chargen/generators');
  sex = who;
  setTris(DEFAULT_TRIS);
  let seed = 4321;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const start = who === 'male' ? 'Muž. ' : 'Žena. ';
  const w = 250, h = 275, per = 8;
  const all = mode === 'parts';
  const cells = [];
  if (all) {
    const character = readDescription(start + '30 let. Sestřih. Světlá pleť.', who).character;
    for (const [part, { label, values }] of Object.entries(DRAWING)) for (const [id, { label: text, blocked }] of Object.entries(values)) if (!blocked) cells.push([{ ...character, drawing: { [part]: id } }, label.split(' ')[1] + ': ' + text, 0.35, [0, 0]]);
  } else {
    const people = [['20 let', 'Světlá pleť'], ['28 let', 'Tmavá pleť'], ['35 let', 'Olivová pleť'], ['40 let', 'Snědá pleť'], ['48 let', 'Světlá pleť'], ['55 let', 'Velmi tmavá pleť'], ['65 let', 'Světlá pleť'], ['80 let', 'Olivová pleť']]
      .map(([age, skin]) => {
        const base = readDescription(start + age + '. Sestřih. ' + skin + '.', who).character;
        return [{ ...base, shape: { ...base.shape, ...randomFace(who, base.shape, random) } }, age, base.shape.age];
      });
    const drawn = people.map(([p, age, years]) => [{ ...p, drawing: randomDrawing(who, years, random) }, age]);
    for (const [p, age] of people) cells.push([p, age + ' bez kresby', 0, [0, 0]]);
    for (const [angle, motion] of [[0, [0, 0]], [0.8, [0, 0]], [0, [0, 1]], [0, [1, 0]]]) for (const [p, age] of drawn) cells.push([p, age + (motion[0] ? ' mrknutí' : motion[1] ? ' úsměv' : ''), angle, motion]);
  }
  const sheet = document.createElement('canvas');
  sheet.width = per * w;
  sheet.height = Math.ceil(cells.length / per) * (h + 20);
  const ctx = sheet.getContext('2d');
  ctx.font = '13px sans-serif';
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  renderer.setSize(w,h,false);
  camera.aspect = w/h;
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  for (const [i,[person,label,angle,[blink,smile]]] of cells.entries()) {
    setCharacter({ ...person, drawing: person.drawing ?? {} });
    if (body?.sex !== who) await refresh();
    else { reshape(); dress(); }
    while (simplify.pending) await new Promise(resolve => setTimeout(resolve, 10));
    if (body?.sex !== who) throw Error(statusEl.textContent);
    body.root.rotation.set(0,0,0);
    body.life.motion.value.set(blink,smile,0,0);
    const target = facePoint();
    target.y += 0.008;
    camera.position.set(Math.sin(angle)*0.46,0,Math.cos(angle)*0.46).add(target);
    camera.lookAt(target);
    toon.render(scene,camera);
    const x = i % per * w, y = Math.floor(i / per) * (h + 20);
    ctx.fillText(label,x+w/2,y+14);
    ctx.drawImage(canvas,x,y+20,w,h);
  }
  return sheet.toDataURL();
};
window.compareMoods = async (who, mode) => {
  const { MOODS } = await import('/packages/character/src/behavior/manners.js');
  sex = who;
  setTris(DEFAULT_TRIS);
  const start = who === 'male' ? 'Muž. ' : 'Žena. ';
  const w = 270, h = 300;
  const cells = [];
  let seed = 4321;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const drawing = {}; // stejná kresba pro celý řádek
  if (mode !== 'stubble') for (const age of [22, 40, 58, 78]) for (const [mood, { face = {} }] of Object.entries(MOODS)) cells.push([start + age + ' let. Sestřih. Světlá pleť.', age + ' ' + mood, 0, face, 1, mode === 'drawn' ? drawing[age] ??= randomDrawing(who, ageOf(age), random) : {}]);
  else for (const [angle, away] of [[0, 1], [0.8, 1], [0, 3]]) for (const text of ['Hnědé vlasy. Světlá pleť. Strniště', 'Blond vlasy. Světlá pleť. Strniště', 'Zrzavé vlasy. Olivová pleť. Strniště', 'Černé vlasy. Velmi tmavá pleť. Strniště', '70 let. Snědá pleť. Strniště', 'Hnědé vlasy. Světlá pleť. Plnovous'])
    cells.push([start + 'Sestřih. ' + text + '.', text.replaceAll(/(vlasy|pleť)\. /g, ''), angle, {}, away]);
  const per = 6;
  const sheet = document.createElement('canvas');
  sheet.width = per * w;
  sheet.height = Math.ceil(cells.length / per) * (h + 20);
  const ctx = sheet.getContext('2d');
  ctx.font = '13px sans-serif';
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  renderer.setSize(w,h,false);
  camera.aspect = w/h;
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  for (const [i,[text,label,angle,face,away = 1,drawing = {}]] of cells.entries()) {
    setCharacter({ ...readDescription(text, who).character, drawing });
    if (body?.sex !== who) await refresh();
    else { reshape(); dress(); }
    while (simplify.pending) await new Promise(resolve => setTimeout(resolve, 10));
    if (body?.sex !== who) throw Error(statusEl.textContent);
    body.root.rotation.set(0,0,0);
    body.life.update(0, null, true, face);
    if (mode === 'stubble' && body.hair.stubble.value > 0 !== text.includes('Strniště')) throw Error('Tahy strniště: ' + text);
    const target = facePoint();
    target.y -= 0.01;
    camera.position.set(Math.sin(angle)*0.5*away,0,Math.cos(angle)*0.5*away).add(target);
    camera.lookAt(target);
    toon.render(scene,camera);
    const x = i % per * w, y = Math.floor(i / per) * (h + 20);
    ctx.fillText(label,x+w/2,y+14);
    ctx.drawImage(canvas,x,y+20,w,h);
  }
  return sheet.toDataURL();
};
window.compareFaces = async (who, mode) => {
  sex = who;
  setTris(toon.enabled || comic.enabled ? DEFAULT_TRIS : LEVELS.at(-1));
  const motion = mode === 'turn';
  const lids = mode === 'eyes';
  const pixelRatio = renderer.getPixelRatio();
  if (motion) renderer.setPixelRatio(who === 'male' ? 2 : 1);
    const custom = ${JSON.stringify(faces ?? null)};
  const labels = custom ?? (lids ? ['35 let', 'mandlové oči', 'kulaté oči', 'přivřené oči'] : motion ? ['35 let'] : mode === 'toon' ? ['25 let', '55 let', '85 let'] : mode === 'character' ? ['výrazně femininní obličej', 'androgynní obličej', 'výrazně maskulinní obličej']
    : ['20 let', '35 let', '50 let', '65 let', '80 let', '90 let']);
  const w = lids ? 360 : 290, h = lids ? 180 : 352;
  const sheet = document.createElement('canvas');
  sheet.width = (motion ? 4 : labels.length) * w;
  sheet.height = h * 3 + 32;
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#242529';
  ctx.fillRect(0,0,sheet.width,sheet.height);
  ctx.font = '16px sans-serif';
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  renderer.setSize(w,h,false);
  camera.aspect = w/h;
  camera.updateProjectionMatrix();
  for (const [i,label] of labels.entries()) {
    const cut = mode === 'hair' || toon.enabled ? 'Sestřih. Hnědé vlasy.' : 'Holá hlava.';
    const read = readDescription((who === 'male' ? 'Muž. ' : 'Žena. ') + label + (custom ? '.' : '. ' + cut), who);
    setCharacter(custom ? individualize(read.character, who, read.ops, i + 1) : read.character);
    await refresh();
    if (body?.sex !== who) throw Error(statusEl.textContent);
    body.life.motion.value.set(0,0,0,0);
    body.root.rotation.set(0,0,0);
    const target = facePoint();
    if (lids) {
      const globe = body.meshes.find(({mesh, full}) => !body.skins.includes(mesh) && full.attributes.restPosition.getX(0) > 0).mesh;
      globe.computeBoundingBox();
      globe.boundingBox.getCenter(target).applyMatrix4(globe.matrixWorld);
    } else {
      target.z += 0.012;
      target.y += 0.021;
    }
    ctx.fillText(label,(i+0.5)*w,22);
    const material = body.skins[0].material;
    if (mode === 'character' || mode === 'clay') for (const mesh of body.skins) mesh.material = surfaces.clay;
    const angles = lids ? [0, 0.7, 0] : motion ? Array.from({length: 12}, (_, f) => 0.72 + f * 0.009) : [0,0.78,Math.PI/2];
    for (const [row,angle] of angles.entries()) {
      if (lids) body.life.motion.value.x = row === 2 ? 1 : 0;
      const distance = lids ? 0.079 : motion ? 0.68 - row * 0.002 : 0.68;
      camera.position.set(Math.sin(angle)*distance,0,Math.cos(angle)*distance).add(target);
      camera.lookAt(target);
      toon.render(scene,camera);
      if (motion) ctx.drawImage(canvas,(row%4)*w,32+Math.floor(row/4)*h,w,h);
      else ctx.drawImage(canvas,i*w,32+row*h,w,h);
    }
    for (const mesh of body.skins) mesh.material = material;
  }
  if (motion) renderer.setPixelRatio(pixelRatio);
  return sheet.toDataURL();
};
`;
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, open: false, hmr: false },
  plugins: [{ name: 'face-review', transform(code, id) {
    if (id.endsWith('/app/main.js')) return code + comparison;
  } }],
});
await server.listen();
const profile = mkdtempSync(join(tmpdir(), 'face-review-'));
const chrome = process.env.CHROME ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const proc = spawn(chrome, ['--headless', '--disable-background-networking', '--no-first-run',
  '--user-data-dir=' + profile, '--enable-unsafe-swiftshader', '--remote-debugging-pipe', 'about:blank'],
{ stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let id = 0, sessionId, buffer = '';
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  pending.set(++id, { resolve, reject });
  proc.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
});
proc.stdio[4].setEncoding('utf8').on('data', data => {
  buffer += data;
  while (buffer.includes('\0')) {
    const end = buffer.indexOf('\0');
    const m = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (m.id) {
      const job = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) job.reject(Error(m.error.message));
      else job.resolve(m.result);
    }
    if (m.method === 'Runtime.exceptionThrown') console.error(m.params.exceptionDetails.exception?.description);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      console.error(m.params.args.map(a => a.description ?? a.value));
      process.exitCode = 1;
    }
  }
});
const closed = new Promise(resolve => proc.once('close', () => {
  for (const job of pending.values()) job.reject(Error('Chrome skončil předčasně'));
  resolve();
}));
const timeout = setTimeout(() => proc.kill(), 180000);
try {
  const { targetId } = (await send('Target.getTargets')).targetInfos.find(t => t.type === 'page');
  sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await send('Runtime.enable');
  await send('Page.navigate', { url: server.resolvedUrls.local[0] });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  while (!await evaluate('typeof compareFaces === "function"')) await new Promise(r => setTimeout(r, 200));
  if (!noses && !smiles && !drawings && !moods && !bodies && !faces && !cuts && !beards) await evaluate(clothes ? 'checkClothes()' : 'checkSliders()');
  if (outer) await evaluate('checkHeadwear()');
  if (drawings) await evaluate('checkDrawing()');
  const modes = moods ? ['mood', 'drawn', 'stubble'] : drawings ? ['parts', 'people'] : cuts || beards ? [...(cuts ? ['hair'] : []), ...(beards ? ['beard'] : [])] : faces ? [cartoon ? 'toon' : 'hair'] : bodies ? ['body'] : randomFaces ? ['random'] : eyes ? ['eyes'] : outer ? ['low'] : cartoon ? ['toon', 'turn', 'low'] : clothes ? ['detail', 'low'] : noses ? ['nose'] : smiles ? ['smile'] : ['age', 'character', 'hair', 'clay'];
  const only = process.argv.find(arg => arg === '--male' || arg === '--female')?.slice(2);
  for (const sex of only ? [only] : beards && !cuts ? ['male'] : ['female', 'male']) for (const mode of modes) {
    if (['beard', 'stubble'].includes(mode) && sex === 'female') continue;
    const png = await evaluate(`${cuts || beards ? 'compareHair' : bodies ? 'compareBodies' : randomFaces ? 'compareRandom' : noses ? 'compareNoses' : smiles ? 'compareSmiles' : drawings ? 'compareDrawings' : moods ? 'compareMoods' : ['detail', 'low'].includes(mode) ? 'compareClothes' : 'compareFaces'}("${sex}", "${mode}")`);
    const path = join(output, sex + '-' + mode + '.png');
    writeFileSync(path, Buffer.from(png.split(',')[1], 'base64'));
    console.log(path);
    if (cuts || beards) console.log(await evaluate('hairTimes'));
  }
} finally {
  clearTimeout(timeout);
  proc.kill();
  await closed;
  await server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
