// node render.mjs lidé.json výstup [--only=1,2] [--size=832] : každá postava zepředu a z levého boku ve stylu 2D
import fs from 'node:fs'; import { spawn } from 'node:child_process'; import { join } from 'node:path'; import os from 'node:os';
const ROOT=decodeURIComponent(new URL('../..',import.meta.url).pathname).replace(/\/$/,'');
const { createServer } = await import(ROOT+'/node_modules/vite/dist/node/index.js');
const [file,out]=process.argv.slice(2); const arg=k=>process.argv.find(a=>a.startsWith('--'+k+'='))?.split('=')[1];
const part=arg("part")?.split("/").map(Number); const only=arg('only')?.split(',').map(Number); const W=+(arg('size')??832), H=Math.round(W*1024/832);
let people=JSON.parse(fs.readFileSync(file)); if(only) people=people.filter(p=>only.includes(p.n)); if(part) people=people.filter((p,i)=>i%part[1]===part[0]); fs.mkdirSync(out,{recursive:true});
const code=`
renderer.setAnimationLoop(null);
if (!comic.enabled) $('input[name=look][value=comic]').click();
window.renderPerson = async (p, W, H, views) => {
  const { MOODS } = await import('/packages/character/src/behavior/manners.js');
  sex = p.sex; setTris(LEVELS.at(${arg('low')?0:-1}));
  setCharacter({ ...character(), ...p.character });
  if (body?.sex !== sex) await refresh(); else { reshape(); dress(); }
  while (simplify.pending) await new Promise(r => setTimeout(r, 5));
  if (body?.sex !== sex) throw Error(statusEl.textContent);
  body.root.rotation.set(0,0,0); body.root.position.set(0,0,0);
  body.life.update(0, null, true, p.mood ? MOODS[p.mood]?.face ?? {} : 0);
  body.root.updateMatrixWorld(true);
  const eyes = body.meshes.filter(({mesh}) => !body.skins.includes(mesh)).map(({mesh}) => { mesh.computeBoundingBox(); return mesh.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld); });
  const mid = eyes.reduce((a,b) => a.clone().add(b)).multiplyScalar(1/eyes.length);
  renderer.setSize(W,H,false); const fov = camera.fov, near = camera.near;
  camera.fov = 12; camera.aspect = W/H; camera.clearViewOffset(); camera.updateProjectionMatrix();
  const res = [];
  for (const v of views) {
    const a = v === 'side' ? -Math.PI/2*0+Math.PI/2 : v === 'quarter' ? 0.65 : 0;
    const t = mid.clone(), f = p.fit, q = f && v !== 'quarter' ? (v === 'side' ? f.side : f.pose) : null;
    const span = q ? 0.42 / Math.exp(q[0]) : 0.36, d = span/2/Math.tan(Math.PI/30), m = span / 1024;
    if (q) { t.y += (q[2] - 512) * m; if (v === 'side') t.z += (q[1] - 416) * m; else t.x -= (q[1] - 416) * m; }
    else { t.y -= 0.022; if (v === 'side') t.z -= 0.075; }
    camera.position.set(Math.sin(a)*d, 0, Math.cos(a)*d).add(t); camera.lookAt(t);
    toon.render(scene, camera); res.push(canvas.toDataURL('image/png'));
  }
  return res;
};`;
const server=await createServer({root:ROOT,cacheDir:join(process.cwd(),out,'.vite'+process.pid),logLevel:'error',server:{host:'127.0.0.1',port:0,open:false,hmr:false,watch:null},plugins:[{name:'p',transform(c,id){if(id.endsWith('/app/main.js'))return c+code;}}]});
await server.listen(); const prof=fs.mkdtempSync(join(os.tmpdir(),'pf-'));
const proc=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--disable-background-networking','--no-first-run','--user-data-dir='+prof,'--enable-unsafe-swiftshader','--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
let id=0,sessionId,buf=''; const pend=new Map();
const send=(method,params={})=>new Promise((res,rej)=>{pend.set(++id,{res,rej});proc.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');});
proc.stdio[4].setEncoding('utf8').on('data',d=>{buf+=d;let e;while((e=buf.indexOf('\0'))>=0){const m=JSON.parse(buf.slice(0,e));buf=buf.slice(e+1);if(m.id){const j=pend.get(m.id);pend.delete(m.id);m.error?j.rej(Error(m.error.message)):j.res(m.result);}if(m.method==='Runtime.exceptionThrown')console.error(m.params.exceptionDetails.exception?.description);if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')console.error(m.params.args.map(a=>a.description??a.value));}});
const kill=setTimeout(()=>{console.error('čas vypršel');proc.kill();process.exit(1);},110000);
try{ const {targetId}=(await send('Target.getTargets')).targetInfos.find(t=>t.type==='page'); sessionId=(await send('Target.attachToTarget',{targetId,flatten:true})).sessionId; await send('Runtime.enable'); await send('Page.navigate',{url:server.resolvedUrls.local[0]});
 const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value;};
 while(!await ev('typeof renderPerson==="function"'))await new Promise(r=>setTimeout(r,100));
 const views=(arg('views')??'front,side').split(','); people.sort((a,b)=>a.sex<b.sex?-1:a.sex>b.sex?1:0);
 for(const p of people){const r=await ev(`renderPerson(${JSON.stringify(p)},${W},${H},${JSON.stringify(views)})`);r.forEach((u,i)=>fs.writeFileSync(`${out}/${p.n}-${views[i]}.png`,Buffer.from(u.split(',')[1],'base64')));}
}finally{clearTimeout(kill);proc.kill();await server.close();fs.rmSync(prof,{recursive:true,force:true,maxRetries:3});}
