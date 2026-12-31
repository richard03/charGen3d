# Obrys profilu: pro každý řádek první bod tahu zleva. → lm/contour.json
import json,numpy as np
from PIL import Image,ImageDraw
from scipy.ndimage import median_filter
ids=open('ids').read().split(); L=json.load(open('lm/ref.json')); out={}
sheet=Image.new('RGB',(166*12,205*8)); 
for n,i in enumerate(ids):
    a=np.asarray(Image.open(f'src/{i}-zboku.png').convert('RGB')).astype(float); g=a@[.3,.59,.11]
    bg=np.median(g[:,:20],1); bg=median_filter(bg,51)
    dark=g<bg[:,None]*.42
    run=dark[:,:-2]&dark[:,1:-1]&dark[:,2:]
    x=np.where(run.any(1),run.argmax(1),-1).astype(float)
    r=L[f'{i}-zepredu'][0]; ny=r[1][1]
    # špička nosu: místo, před kterým i za kterým obrys ustupuje
    best=None
    for y in range(int(ny-75),int(ny+75)):
        if x[y]<0: continue
        s=min(np.median(x[y-62:y-50]),np.median(x[y+38:y+52]))-x[y]
        v=s-.12*abs(y-ny)
        if x[y]==x[max(0,y-15):y+16].min() and (best is None or v>best[0]): best=(v,y)
    out[n]=dict(x=x.tolist(),nose=best[1] if best else None)
    im=Image.open(f'src/{i}-zboku.png').convert('RGB'); d=ImageDraw.Draw(im)
    for y in range(0,1024,3): d.ellipse((x[y]-3,y-3,x[y]+3,y+3),fill=(255,0,0))
    if best: d.ellipse((x[best[1]]-12,best[1]-12,x[best[1]]+12,best[1]+12),outline=(255,255,0),width=5)
    sheet.paste(im.resize((166,205)),((n%12)*166,(n//12)*205))
json.dump(out,open('lm/contour.json','w')); sheet.save('lm/contour.png')
