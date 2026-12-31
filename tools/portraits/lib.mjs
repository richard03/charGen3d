import fs from 'node:fs';
const R=decodeURIComponent(new URL('../../',import.meta.url).pathname), P=R+'packages/character/src/';
const THREE=await import(R+'node_modules/three/build/three.module.js');
const { GLTFLoader }=await import(R+'node_modules/three/examples/jsm/loaders/GLTFLoader.js');
const { Rig }=await import(P+'skeleton/rig.js'); const { BodyShape }=await import(P+'body/shape.js'); const { appearance }=await import(P+'body/age.js');
export const { FACE_KEYS }=await import(P+'face/face.js');
export const W=832,H=1024,SPAN=.42,F=H/2/Math.tan(Math.PI/30),D=SPAN/2/Math.tan(Math.PI/30);
export async function load(sex,lod=1){
  const data=fs.readFileSync(P+`body/models/body_${sex}_lod${lod}.glb`); const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer,'');
  const meshes=[]; scene.traverse(m=>{if(m.isSkinnedMesh)meshes.push(m);}); const skin=meshes.find(m=>m.geometry.attributes.position.count>5000)??meshes.find(m=>m.geometry.attributes.position.count>1000);
  const body=new BodyShape(new Rig(scene,skin),meshes,sex); body.updateNormals=()=>{};
  const eyes=body.meshes.filter(m=>m!==body.skin);
  const apply=(shape)=>{ body.apply({...shape,...appearance(shape,sex)}); const p=body.skin.position.array, c=[0,0,0]; for(const e of eyes){const lo=[9,9,9],hi=[-9,-9,-9],q=e.position.array;for(let i=0;i<q.length;i+=3)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],q[i+k]);hi[k]=Math.max(hi[k],q[i+k]);}for(let k=0;k<3;k++)c[k]+=(lo[k]+hi[k])/2/eyes.length;} return {p,c}; };
  return {body,apply};
}
// promítnutí jako v render.mjs
export const front=(p,i,c)=>{const z=D-(p[i+2]-c[2]);return [W/2+F*(p[i]-c[0])/z,H/2-F*(p[i+1]-c[1]+.022)/z];};
// Vrcholy kůže pod body detektoru na neutrální tváři
export function vertices(model,lm){ const {p,c}=model.apply({}), out=[]; const cand=[]; for(let i=0;i<p.length;i+=3) if(p[i+1]-c[1]>-.17&&p[i+1]-c[1]<.12&&p[i+2]-c[2]>-.09) cand.push([i,...front(p,i,c),p[i+2]]);
  for(const [x,y] of lm){ let best=null; for(const [i,u,v,z] of cand){const d=Math.hypot(u-x,v-y); if(d>16)continue; const s=d-z*400*.5; if(!best||s<best[1])best=[i,s,d];} out.push(best?best[0]:-1);} return out; }
