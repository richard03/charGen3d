// → packages/character/src/face/portraits.js
import fs from 'node:fs';const P=JSON.parse(fs.readFileSync('people1.json'));const {yearsOf}=await import('../../packages/character/src/body/age.js');
const S=(...a)=>new Set(a);const noFore=S(7,17,32,54,81,90),marked=S(2,9,11,13,17,23,31,32,49,53,57,60,63,66,69,70,71),tattoo=S(76,78,82,83);
const rows=P.map(p=>{const b=p.character.groom.beard,n=p.n;const flags=[noFore.has(n)?'f':'',Math.max(b.mustache,b.chin)>.12?'m':'',b.jaw>.2?'c':'',marked.has(n)?'s':'',tattoo.has(n)?'t':''].join('');return `  ['${p.sex[0]==='m'?'male':'female'}', ${yearsOf(p.character.shape.age)}, '${flags}'],`;});
fs.writeFileSync(new URL('../../packages/character/src/face/portraits.js',import.meta.url),`// Předlohy kresby v atlasu drawn.png v pořadí políček: pohlaví, věk a poznámky pro náhodu.
// f: čelo kryjí vlasy, m: ústa kryje knír nebo bradka, c: líce kryjí vousy, s: jizvy, t: tetování.
// Tabulku i atlas zapisuje tools/portraits/parts.mjs.
export const PORTRAITS = [
${rows.join('\n')}
];
`);
