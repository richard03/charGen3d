// people2.json → generators/portraits.js: 92 postav podle kreslených portrétů
import fs from 'node:fs';
const R=decodeURIComponent(new URL('../../',import.meta.url).pathname);
const { NO_HAIR, NO_BEARD, BROWS } = await import(R+'packages/character/src/hair/styles.js');
const { yearsOf } = await import(R+'packages/character/src/body/age.js');
const P=JSON.parse(fs.readFileSync('people2.json')); P[90].character.colors.skin='#47281c';
const rest=(o,b)=>Object.fromEntries(Object.entries(o).filter(([k,v])=>v!==b[k]));
const js=(v)=>JSON.stringify(v).replace(/"([a-zA-Z]+)":/g,'$1: ').replaceAll('"',"'").replaceAll(',',', ').replace(/\{/g,'{ ').replace(/\}/g,' }').replaceAll('{  }','{}').replace(/(\d)\.(\d+)/g,(m)=>String(+m));
const rows=P.map(({sex,character:{shape,groom,colors}})=>`  { sex: '${sex}', shape: ${js(rest(shape,{__proto__:null,...Object.fromEntries(Object.keys(shape).map(k=>[k,0]))}))},\n    hair: ${js(rest(groom.hair,NO_HAIR))}, beard: ${js(rest(groom.beard,NO_BEARD))}, brow: ${js(rest(groom.brow,BROWS.natural))}, colors: { hair: '${groom.color}', skin: '${colors.skin}', eyes: '${colors.eyes}' } },`);
fs.writeFileSync(R+'generators/portraits.js',`// Postavy vymodelované podle kreslených portrétů. Pořadí odpovídá kresbám p01–p${P.length} v @chargen/character (face/portraits.js).
// Zapsané je jen to, co se liší od výchozí postavy. Tabulku zapisuje tools/portraits/deliver.mjs.
export const PORTRAIT_PEOPLE = [
${rows.join('\n')}
];
`);
