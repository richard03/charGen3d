# cmp.py složka výstup čísla... : předloha a model vedle sebe, zepředu a z boku
import sys
from PIL import Image,ImageDraw
d,out,*n=sys.argv[1:]; ids=open('ids').read().split(); W,H=208,256; per=2*1
n=[int(x) for x in n]; cols=4
im=Image.new('RGB',(W*4*cols//2,(H*1+16)*((len(n)+1)//2)))
dr=ImageDraw.Draw(im)
for k,i in enumerate(n):
    x=(k%2)*W*4; y=(k//2)*(H+16)
    for j,f in enumerate([f'src/{ids[i]}-zepredu.png',f'{d}/{i}-front.png',f'src/{ids[i]}-zboku.png',f'{d}/{i}-side.png']):
        im.paste(Image.open(f).convert('RGB').resize((W,H),Image.LANCZOS),(x+j*W,y+16))
    dr.text((x+3,y+2),f'#{i}',fill='yellow')
im.save(out)
