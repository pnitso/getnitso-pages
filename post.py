import os,sys
from PIL import Image
import numpy as np
def deviolet(im):
    a=np.asarray(im.convert('RGB').convert('HSV')).astype(float); h=a[...,0]*360/255; w=np.clip((h-212)/8,0,1)*np.clip((275-h)/12,0,1)
    a[...,0]=(h*(1-w)+(214+(h-214)*.12)*w)*255/360; a[...,1]=np.clip(a[...,1]*(1+.18*w),0,255); return Image.fromarray(a.round().astype('uint8'),'HSV').convert('RGB')
os.makedirs('site/f/m',exist_ok=True); N=36; n=0
def sv(im,p,q): im.save(p,'WEBP',quality=q,method=4,alpha_quality=40 if q<70 else 85)
for k in ('golf','hear','bub','sun'):
    for i in range(N):
        p=f'fr/{k}/{i:02d}.png'; real=os.path.exists(p); n+=real
        im=Image.open(p if real else f'x_{k}_{round(i/35*2)}.png').convert('RGBA')
        if k=='bub':
            a=np.asarray(im).astype(float); a[...,3]=np.clip(a[...,3]*1.45,0,255); a[...,:3]=np.clip(a[...,:3]*1.12,0,255); im=Image.fromarray(a.astype('uint8'),'RGBA')
            B=Image.new('RGBA',im.size,'#0B2E66'); B.alpha_composite(im); im=B.convert('RGB')
        if k in('golf','sun'): A=im.getchannel('A'); im=deviolet(im); im.putalpha(A)
        sv(im.resize((1000,1000)) if not real else im,f'site/f/{k}-{i:02d}.webp',82 if k=='bub' else 80); sv(im.resize((640,640),Image.LANCZOS),f'site/f/m/{k}-{i:02d}.webp',80 if k=='bub' else 76)
        if i==(N-1 if k=='sun' else 14): sv(im,f'site/f/{k}-still.webp',84)
for a,b in (('lineup','l1'),('lineup-m','l2'),('sea','s1'),('sea-m','s1')):
    im=Image.open(a+'.png' if os.path.exists(a+'.png') else b+'.png'); im=deviolet(im) if 'sea' in a else im; im.save(f'site/{a}.webp',quality=86,method=6,alpha_quality=90)
print('real frames',n); os.system('du -sh site site/f/m')
