# Dawn's own colours on the crisp edges of the photo it was made from (a guided filter: colour = a*guide + b, near each pixel).
import numpy as np, io
from PIL import Image, ImageDraw
S='./'; r='public/img/'  # run it where main's public/ is; it writes its files there
load=lambda n: np.asarray(Image.open(r+n+'.webp').convert('RGB'),dtype=np.float64)/255
def box(x,k):
    p=np.pad(x,((k+1,k),(k+1,k)),mode='edge').cumsum(0).cumsum(1); n=2*k+1
    return (p[n:,n:]-p[:-n,n:]-p[n:,:-n]+p[:-n,:-n])/(n*n)
g=load('sign-in-2x').mean(2); K=14; eps=2e-4
mg=box(g,K); vg=box(g*g,K)-mg*mg
out={}
# Only near the photo's own edges, and below them; the sky and the sun stay as they are.
near=box((vg>4e-4).astype(float),10); near[:950]=0; W=box(np.clip(near*3,0,1),4)[...,None]
for n in('dawn-sunrise','dawn-day'):
    d=load('theme/'+n+'-2x'); o=np.zeros_like(d)
    for c in range(3):
        m=box(d[...,c],K); a=(box(g*d[...,c],K)-mg*m)/(vg+eps); b=m-a*mg; o[...,c]=box(a,3)*g+box(b,3)
    o=W*o+(1-W)*d
    im=Image.fromarray((o.clip(0,1)*255+.5).astype('uint8')); out[n]=im
    for q in(70,80,88):
        f=io.BytesIO(); im.save(f,'WEBP',quality=q,method=6); print(n,'quality',q,len(f.getvalue())//1024,'KB')
    im.save(S+n+'-new.webp',quality=80,method=6); im.resize((470,836),Image.LANCZOS).save(S+n+'-new-1x.webp',quality=80,method=6); import os; print('  1x',os.path.getsize(S+n+'-new-1x.webp')//1024,'KB'); e=abs(o.clip(0,1)-d); print('  average colour change',round(e.mean()*255,2),'of 255')
sheet=Image.new('RGB',(1930,1730),'white'); dr=ImageDraw.Draw(sheet)
for i,n in enumerate(out):
    for j,(lab,im) in enumerate((('now',Image.open(r+'theme/'+n+'-2x.webp').convert('RGB')),('sample',Image.open(S+n+'-new.webp').convert('RGB')))):
        x=(i*2+j)*482; c=im.crop((75,1100,382,1355)).resize((470,390),Image.BICUBIC); sheet.paste(c,(x,20)); dr.text((x,4),f'{n}, {lab}: as a laptop shows it',fill='black')
        sheet.paste(im.crop((500,1180,807,1435)).resize((470,390),Image.BICUBIC),(x,1300))
        sheet.paste(im.resize((470,835),Image.LANCZOS),(x,440)); dr.text((x,424),'the whole picture',fill='black')
sheet.save(S+'dawn-trial.png')
