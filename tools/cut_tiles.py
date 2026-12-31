"""Полотно -> плитки 264x264 (256 + поля 4 px) по уровням. build/base/{lod}/{x}_{y}_{c|m}.webp и manifest.json"""
import cv2, numpy as np, json, os, io, sys, shutil
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
O=os.path.expanduser('~/wall/build/'); G=4; T=256
def job(a):
    p,arr,kw=a; Image.fromarray(arr,'RGBA').save(p,'WEBP',**kw); return os.path.getsize(p)
if __name__=='__main__':
    c=cv2.cvtColor(cv2.imread(O+'canvas/canvas_c.png',-1),cv2.COLOR_BGRA2RGBA).astype(np.float32); c[...,:3]*=c[...,3:]/255      # premultiplied
    m=cv2.imread(O+'canvas/canvas_m.png').astype(np.float32); m=np.dstack([m[...,0],m[...,1],m[...,1]*0,m[...,2]])   # R высота, G блеск, A тело
    shutil.rmtree(O+'base',ignore_errors=True); jobs=[]; man=[]; lod=0
    while True:
        h,w=c.shape[:2]; nx,ny=-(-w//T),-(-h//T); os.makedirs(f'{O}base/{lod}',exist_ok=True); have=[]
        pc,pm=(np.pad(q,((G,ny*T-h+G),(G,nx*T-w+G),(0,0))) for q in(c,m))
        for y in range(ny):
            for x in range(nx):
                s=np.s_[y*T:y*T+T+2*G,x*T:x*T+T+2*G]; a,b=((q[s]+.5).astype(np.uint8) for q in(pc,pm))
                if a[...,3].max()<2: continue
                have.append([x,y]); f=f'{O}base/{lod}/{x}_{y}_'; jobs+=[(f+'c.webp',a,dict(quality=86,method=5,alpha_quality=95,exact=True)),(f+'m.webp',b,dict(quality=75,method=5,alpha_quality=80,exact=True))]
        man.append({'nx':nx,'ny':ny,'have':have})
        if nx==1 and ny==1: break
        c,m=(np.pad(q,((0,q.shape[0]%2),(0,q.shape[1]%2),(0,0))) for q in(c,m)); c,m=((q[::2,::2]+q[1::2,::2]+q[::2,1::2]+q[1::2,1::2])/4 for q in(c,m)); lod+=1
        if lod==4: Image.fromarray((c[...,:3]+158*(1-c[...,3:]/255)).clip(0,255).astype(np.uint8)).save(os.path.expanduser('~/wall/client/assets/minimap.png'))
    with ProcessPoolExecutor(4) as ex: sz=list(ex.map(job,jobs,chunksize=16))
    json.dump({'v':1,'tile':T,'gutter':G,'lods':man},open(O+'base/manifest.json','w'),separators=(',',':'))
    print('уровней',len(man),[len(q['have']) for q in man],'файлов',len(sz),'всего МБ',round(sum(sz)/1e6,1),'цвет КБ/шт',round(np.mean(sz[::2])/1e3,1),'материал',round(np.mean(sz[1::2])/1e3,1))
