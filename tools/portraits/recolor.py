# recolor.py lidé složka výstup : barva kůže podle osvětlených míst tváře na předloze a na modelu
import sys,json,os,numpy as np
from PIL import Image
f,d,o=sys.argv[1:]; P=json.load(open(f)); R=json.load(open('lm/front.json')); M=json.load(open(d+'/lm.json')); ids=open('ids').read().split()
lin=lambda c:np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4); srgb=lambda c:np.where(c<=.0031308,c*12.92,1.055*c**(1/2.4)-.055)
def tone(path,L):
    a=np.asarray(Image.open(path).convert('RGB')).astype(float)/255; px=[]
    for i in [50,280,101,330,9,151,5,195,205,425]:
        x,y=L[i][:2]; px.append(a[int(max(0,y-16)):int(y+16),int(max(0,x-16)):int(x+16)].reshape(-1,3))
    px=np.concatenate(px); l=px@[.3,.59,.11]; lo,hi=np.percentile(l,[55,85]); return np.median(px[(l>=lo)&(l<=hi)],0)
for p in P:
    n=p['n']
    if str(n) not in M or not M[str(n)]: continue
    r=tone(f'src/{ids[n]}-zepredu.png',R[str(n)]); m=tone(f'{d}/{n}-front.png',M[str(n)])
    h=p['character']['colors']['skin']; c=np.array([int(h[k:k+2],16) for k in (1,3,5)])/255
    new=srgb(np.clip(lin(c)*np.clip((lin(r)+.004)/(lin(m)+.004),.25,4),0.004,.93)); p['character']['colors']['skin']='#'+''.join(f'{int(round(v*255)):02x}' for v in new); p['skinError']=float(np.abs(r-m).mean())
json.dump(P,open(o,'w')); print(np.mean([p['skinError'] for p in P if 'skinError' in p]))

json.dump({p['n']:p['character']['colors']['skin'] for p in P},open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'skins.json'),'w'))
