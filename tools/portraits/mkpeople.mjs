// Výchozí postavy z popisu portrétů → people0.json
import fs from 'node:fs';
import { ROWS } from './people.mjs';
import { H,B,S,FEMALE } from './tweak.mjs';
const R=decodeURIComponent(new URL('../../',import.meta.url).pathname);
const { HAIR, NO_HAIR, BEARD, NO_BEARD, BROWS } = await import(R+'packages/character/src/hair/styles.js');
const { ageOf } = await import(R+'packages/character/src/body/age.js');
const { drawingOf }=await import(R+'packages/character/src/face/drawn.js'); const SKINS=fs.existsSync(new URL('skins.json',import.meta.url))?JSON.parse(fs.readFileSync(new URL('skins.json',import.meta.url))):{};
export const build = () => { const ids=fs.readFileSync('ids','utf8').trim().split('\n');
 return ROWS.map(([n,s,age,fat,muscle,cut,hp,beard,bp,color,eyes,marks,thick,mood])=>{ const { silver, ...m }=marks; return { n, id:ids[n], sex:s==='m'?'male':'female', mood:null, look:mood,
  character:{ shape:{ age:ageOf(age), fat, muscle, silver:silver??0, thinning:0, ...m, ...(s==='f'?FEMALE:{}), ...S[n] },
   groom:{ hair:{...NO_HAIR,...HAIR[cut],...hp,...H[n]}, beard:{...NO_BEARD,...(beard?BEARD[beard]:{}),...bp,...B[n]}, brow:{...BROWS.natural,thick,arch:s==='m'?.3:.55,angle:.35}, color },
   drawing:drawingOf('p'+String(n+1).padStart(2,'0')), colors:{ skin:SKINS[n]??'#a87a5c', eyes, lips:null, shadow:null, shadowStrength:65 } } }; }); };
if (process.argv[1].endsWith('mkpeople.mjs')) fs.writeFileSync('people0.json',JSON.stringify(build()));
