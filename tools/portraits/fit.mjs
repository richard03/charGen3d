// node fit.mjs vstup.json výstup.json [--render=složka] : dopočte parametry obličeje z předloh; s --render opraví rozdíl změřený na snímku
import fs from 'node:fs'; import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {load,front,vertices,FACE_KEYS,W,H,F,D} from './lib.mjs';
const J=f=>JSON.parse(fs.readFileSync(f));
const EYES=[33,133,159,145,158,153,160,144,157,154,161,163,173,155, 263,362,386,374,385,380,387,373,384,381,388,390,398,382];
const NOSE=[1,2,4,5,6,168,195,197,98,327,64,294,48,278,115,344,97,326,49,279];
const MOUTH=[61,291,0,17,13,14,37,267,39,269,40,270,84,314,91,321,181,405,185,409];
const OVAL=[234,454,93,323,132,361,58,288,172,397,136,365,150,379,149,378,176,400,148,377,152];
const CHEEK=[116,345,117,346,50,280,205,425,123,352,187,411];
const KEYS=FACE_KEYS.filter(k=>!['creases','asymmetry','earPoint','earSize','earOut','neckLength','neckWidth','doubleChin'].includes(k));
const PRIOR={character:3,cheeks:1.2,foreheadHeight:3,headWidth:1.3,eyeOpen:1.5};
function solve(A,b){const n=b.length;for(let i=0;i<n;i++){let m=i;for(let r=i+1;r<n;r++)if(Math.abs(A[r][i])>Math.abs(A[m][i]))m=r;[A[i],A[m]]=[A[m],A[i]];[b[i],b[m]]=[b[m],b[i]];for(let r=i+1;r<n;r++){const f=A[r][i]/A[i][i];if(f){for(let c=i;c<n;c++)A[r][c]-=f*A[i][c];b[r]-=f*b[i];}}}const x=Array(n);for(let i=n-1;i>=0;i--){let s=b[i];for(let c=i+1;c<n;c++)s-=A[i][c]*x[c];x[i]=s/A[i][i];}return x;}
export async function run(people,renders){
  const ref=J('lm/front.json'),con=J('lm/contour.json'),neu=J('neutral/lm.json'),bias=renders?J(renders+'/lm.json'):null; const models={},verts={},out=[];
  for(const q of people){
    const m=models[q.sex]??=await load(q.sex,0); const np=(()=>{const a=m.apply({});return {p:a.p.slice(),c:[...a.c]};})(); const vs=verts[q.sex]??=vertices(m,neu[q.sex==='male'?0:1]);
    const g=q.character.groom, beard=g.beard, chinHair=Math.max(beard.chin,beard.jaw)>.12, stache=beard.mustache>.12, fringe=g.hair.fringe>.4;
    const base={...q.character.shape}; const sexChar=q.sex==='male'?.55:-.55; const x0=KEYS.map(k=>base[k]??(k==='character'?sexChar:0)); const x=[...x0]; const zero=KEYS.map(k=>k==='character'?sexChar:0);
    const sel=[]; const add=(l,w)=>l.forEach(i=>vs[i]>=0&&w&&sel.push([i,w])); add(EYES,1);add(NOSE,1.1);add(MOUTH,stache?.45:1);add(OVAL,chinHair?.12:.55);add(CHEEK,.12);
    if(!chinHair) sel.push([152,1.2]);
    const L=ref[q.n], B=bias?.[q.n];
    const geo=(x)=>m.apply({...base,...Object.fromEntries(KEYS.map((k,i)=>[k,x[i]]))});
    // posun detektoru proti vrcholům na skutečném snímku (vousy, výraz, stíny)
    const off={}; { const {p,c}=geo(x); for(const [i] of sel) if(B){const f=front(p,vs[i],c); const o=[B[i][0]-f[0],B[i][1]-f[1]]; const l=Math.hypot(...o); off[i]=l>30?[0,0]:o;} else { const f=front(np.p,vs[i],np.c),q0=neu[q.sex==='male'?0:1][i]; off[i]=[q0[0]-f[0],q0[1]-f[1]]; } }
    // obrys profilu v bodech předlohy
    const C=con[q.n], cx=C.x, noseY=C.nose; const pts=[]; for(let y=8;y<1015;y+=2) if(cx[y]>=0&&Math.abs(cx[y+4]-cx[y-4])<90) {const t=[cx[y+4]-cx[y-4],8],l=Math.hypot(...t); pts.push([cx[y]+3,y,-t[1]/l,t[0]/l]);}
    const silhouette=(p,c)=>{const n=95,best=Array(n).fill(null);for(let i=0;i<p.length;i+=3){const u=p[i+1]-c[1];if(Math.abs(p[i]-c[0])>(u>.012?.03:.0015))continue;const b=Math.floor((u+.128)/.002);if(b<0||b>=n)continue;const z=p[i+2]-c[2];if(z<.0)continue;if(!best[b]||z>best[b][1])best[b]=[i,z];}return best.filter(Boolean).map(v=>v[0]);};
    // póza: zepředu [měřítko, tx, ty, natočení, otočení, náklon], z boku [měřítko, tx, ty, náklon]
    const eyeD=Math.hypot(L[33][0]-L[263][0],L[33][1]-L[263][1]), eyeM=(()=>{const {p,c}=geo(x);const a=front(p,vs[33],c),b=front(p,vs[263],c);return Math.hypot(a[0]-b[0],a[1]-b[1]);})();
    const mm=eyeD/eyeM; const pose=[Math.log(mm),0,0,0,0,0], side=[Math.log(mm),0,0,0]; let first=true, cost=0, sideCost=0;
    const project=(p,i,c,o,s)=>{ let X=p[i]-c[0],Y=p[i+1]-c[1],Z=p[i+2]-c[2]; const [yaw,pit]=[s[4],s[5]]; const X1=X*Math.cos(yaw)+Z*Math.sin(yaw),Z1=-X*Math.sin(yaw)+Z*Math.cos(yaw); const Y1=Y*Math.cos(pit)-Z1*Math.sin(pit),Z2=Y*Math.sin(pit)+Z1*Math.cos(pit); const z=D-Z2,k=Math.exp(s[0]); const u=k*(F*X1/z+o[0]),v=k*(-F*Y1/z+o[1]); return [u*Math.cos(s[3])-v*Math.sin(s[3])+s[1],u*Math.sin(s[3])+v*Math.cos(s[3])+s[2]]; };
    const projSide=(p,i,c,s)=>{const Y=p[i+1]-c[1],Z=p[i+2]-c[2],k=Math.exp(s[0])*F/D; const y=Y*Math.cos(s[3])-Z*Math.sin(s[3]),z=Y*Math.sin(s[3])+Z*Math.cos(s[3]);return [-k*z+s[1],-k*y+s[2]];};
    const nK=KEYS.length, nP=nK+10;
    for(let it=0;it<9;it++){
      const {p,c}=geo(x); const cur=p.slice(),cc=[...c];
      if(first){ const mid=[0,1].map(k=>sel.reduce((s,[i,w])=>s+w*L[i][k],0)/sel.reduce((s,[,w])=>s+w,0)); const pm=[0,0]; let ws=0; for(const [i,w] of sel){const a=project(cur,vs[i],cc,off[i],pose);pm[0]+=w*a[0];pm[1]+=w*a[1];ws+=w;} pose[1]=mid[0]-pm[0]/ws;pose[2]=mid[1]-pm[1]/ws;
        const sil=silhouette(cur,cc); let nb=null; for(const i of sil){const u=cur[i+1]-cc[1]; if(u<-.015&&u>-.055&&(!nb||cur[i+2]>cur[nb+2]))nb=i;} const a=projSide(cur,nb,cc,side); if(noseY){side[1]=cx[noseY]+3-a[0];side[2]=noseY-a[1];} first=false; }
      const rows=[]; // {r, w, J(i)}
      for(const [i,w] of sel){const a=project(cur,vs[i],cc,off[i],pose); rows.push({t:'f',i:vs[i],o:off[i],r:[L[i][0]-a[0],L[i][1]-a[1]],w:w*.9});}
      cost=Math.sqrt(rows.reduce((s,r)=>s+r.r[0]**2+r.r[1]**2,0)/rows.length)/Math.exp(pose[0]);
      const sidePts=[]; if(noseY) for(const i of silhouette(cur,cc)){const u=cur[i+1]-cc[1]; if(u>(fringe?.012:.052))continue; if(stache&&u<-.045)continue; if(chinHair&&u<-.085)continue; const a=projSide(cur,i,cc,side); let b=null,bd=1e9; for(const q of pts){const d=(q[0]-a[0])**2+(q[1]-a[1])**2; if(d<bd){bd=d;b=q;}} if(!b||bd>70**2)continue; const r=(b[0]-a[0])*b[2]+(b[1]-a[1])*b[3]; const w=(u<.005&&u>-.06?4:u<=-.06?2.5:1)/(1+(r/16)**2); sidePts.push({t:'s',i,n:[b[2],b[3]],r,w});}
      sideCost=sidePts.length?Math.sqrt(sidePts.reduce((s,r)=>s+r.w*r.r**2,0)/sidePts.reduce((s,r)=>s+r.w,0))/Math.exp(side[0]):0;
      const A=Array.from({length:nP},()=>Array(nP).fill(0)),bb=Array(nP).fill(0);
      const cols=[]; const h=.08; for(let k=0;k<nK;k++){const y=[...x];const s=y[k]>.9?-h:h;y[k]+=s;const {p:pp,c:pc}=geo(y);cols.push({pp:pp.slice(),pc:[...pc],s});}
      const accum=(j,r,w)=>{for(let a=0;a<nP;a++)if(j[a]){bb[a]+=w*j[a]*r;for(let b=0;b<nP;b++)A[a][b]+=w*j[a]*j[b];}};
      for(const r of rows){const a=project(cur,r.i,cc,r.o,pose);const j0=Array(nP).fill(0),j1=Array(nP).fill(0);cols.forEach((q,k)=>{const b=project(q.pp,r.i,q.pc,r.o,pose);j0[k]=(b[0]-a[0])/q.s;j1[k]=(b[1]-a[1])/q.s;});for(let k=0;k<6;k++){const s=[...pose];const e=k===1||k===2?1:.01;s[k]+=e;const b=project(cur,r.i,cc,r.o,s);j0[nK+k]=(b[0]-a[0])/e;j1[nK+k]=(b[1]-a[1])/e;}
        const hub=1/(1+(Math.hypot(...r.r)/22)**2); accum(j0,r.r[0],r.w*hub);accum(j1,r.r[1],r.w*hub);}
      for(const r of sidePts){const a=projSide(cur,r.i,cc,side);const j=Array(nP).fill(0);const pr=b=>(b[0]-a[0])*r.n[0]+(b[1]-a[1])*r.n[1];cols.forEach((q,k)=>{j[k]=pr(projSide(q.pp,r.i,q.pc,side))/q.s;});for(let k=0;k<4;k++){const s=[...side];const e=k===1||k===2?1:.01;s[k]+=e;j[nK+6+k]=pr(projSide(cur,r.i,cc,s))/e;}accum(j,r.r,r.w);}
      const LAM=26; for(let k=0;k<nK;k++){const l=LAM*(PRIOR[KEYS[k]]??1);A[k][k]+=l;bb[k]+=l*(zero[k]-x[k]);}
      // náklon a otočení hlavy jsou malé, měřítko z boku zhruba jako zepředu
      const pp=(k,v,l)=>{A[k][k]+=l;bb[k]+=l*(0-v);}; pp(nK+4,pose[4],2e5);pp(nK+5,pose[5],6e5);pp(nK+9,side[3],1.2e6); for(let k=0;k<nP;k++)A[k][k]+=1e-3;
      { const l=1.5e4,a=nK,b=nK+6,e=pose[0]-side[0]; A[a][a]+=l;A[b][b]+=l;A[a][b]-=l;A[b][a]-=l;bb[a]-=l*e;bb[b]+=l*e; }
      // meze kroku i parametrů: co narazí, zafixuje se a zbytek se dopočte znovu
      const fixed=Array(nP).fill(null); let dx; const lo=k=>k<nK?Math.max(-1-x[k],-.4):-1e9, hi=k=>k<nK?Math.min(1-x[k],.4):1e9;
      for(let t=0;t<12;t++){ const free=[...Array(nP).keys()].filter(k=>fixed[k]===null); const sol=solve(free.map(a=>free.map(b=>A[a][b])),free.map(a=>bb[a]-fixed.reduce((v,f,b)=>f===null?v:v+A[a][b]*f,0)));
        dx=[...fixed]; free.forEach((k,i)=>dx[k]=sol[i]); let hit=false; for(const k of free){if(dx[k]<lo(k)-1e-6){fixed[k]=lo(k);hit=true;}else if(dx[k]>hi(k)+1e-6){fixed[k]=hi(k);hit=true;}} if(!hit)break; }
      for(let k=0;k<nK;k++)x[k]=Math.max(-1,Math.min(1,x[k]+dx[k])); for(let k=0;k<6;k++)pose[k]+=dx[nK+k]; for(let k=0;k<4;k++)side[k]+=dx[nK+6+k];
    }
    const last=geo(x), dbg=silhouette(last.p,last.c).map(i=>projSide(last.p,i,last.c,side).map(Math.round)), dbf=sel.map(([i])=>project(last.p,vs[i],last.c,off[i],pose).map(Math.round));
    const r=structuredClone(q); KEYS.forEach((k,i)=>{r.character.shape[k]=Math.round(x[i]*100)/100;}); r.mood=null; r.fit={dbg,dbf,pose,side,front:+cost.toFixed(2),profile:+sideCost.toFixed(2)}; out.push(r);
  }
  return out;
}
if(isMainThread){ const [,,inp,outp]=process.argv; const ren=process.argv.find(a=>a.startsWith('--render='))?.slice(9); const people=J(inp); const N=8; const parts=Array.from({length:N},(_,k)=>people.filter((_,i)=>i%N===k));
  const res=(await Promise.all(parts.map(part=>new Promise((ok,no)=>{const w=new Worker(new URL(import.meta.url),{workerData:{part,ren}});w.on('message',ok);w.on('error',no);})))).flat().sort((a,b)=>a.n-b.n);
  fs.writeFileSync(outp,JSON.stringify(res)); const md=a=>a.sort((x,y)=>x-y)[a.length>>1]; console.log('zepředu',md(res.map(r=>r.fit.front)),'profil',md(res.map(r=>r.fit.profile)),'nejhorší',res.filter(r=>r.fit.front>9||r.fit.profile>6).map(r=>[r.n,r.fit.front,r.fit.profile].join(':')).join(' '));
  const sat={}; for(const r of res)for(const k of KEYS){const v=r.character.shape[k];if(Math.abs(v)>=.97){const q=r.sex[0]+' '+k+(v>0?'+':'−');sat[q]=(sat[q]??0)+1;}} console.log(Object.entries(sat).sort((a,b)=>b[1]-a[1]).map(e=>e.join(' ')).join(', '));
} else parentPort.postMessage(await run(workerData.part,workerData.ren));
