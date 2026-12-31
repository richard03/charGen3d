import fs from 'node:fs'; import {build} from './mkpeople.mjs'; const p=build();
const mk=(i,n,extra={})=>{const c=structuredClone(p[i]);c.n=n;c.mood=null;c.fit={pose:[0,416,458],side:[0,233,458]}; // stejný záběr, s jakým počítá fit.mjs
  c.character.shape={...extra};c.character.groom.hair.length=0;c.character.drawing={};c.character.colors.skin='#c99b7c'; // bez kresby a se světlou pletí se body najdou přesně
for(const k of ['mustache','chin','jaw','burns','soul'])c.character.groom.beard[k]=0;return c;};
fs.writeFileSync('neutral.json',JSON.stringify([mk(0,0),mk(1,1)]));
