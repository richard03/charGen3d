import sys,json,os
from detect import detector,run
d=detector(); f=sys.argv[1]; out={}
for a in sorted(os.listdir(f)):
    if a.endswith('-front.png'):
        r=run(d,f'{f}/{a}'); out[a.split('-')[0]]=r and r[0]
json.dump(out,open(f'{f}/lm.json','w')); print(len(out),[k for k,v in out.items() if not v])
