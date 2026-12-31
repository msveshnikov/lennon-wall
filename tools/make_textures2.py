"""Этап 1. Дополняет stamps.png до 2048x1536 (старые участки не трогает) и делает текстуры сцены.
Атлас L8: брызги 0,0; щетина 512,0; трафареты SDF 256 на 1536,0 (2x4); зерно бетона 512 на 0,1024; кляксы SDF 256 x3 на 512,1024;
ворс валика 128 на 1280,1024; ладони SDF 128 x6 на 512,1280. SDF: 0.5 край, наклон 0.25 стороны на единицу."""
import sys, os, numpy as np, cv2
from PIL import Image
R=os.path.expanduser('~/wall/'); C=R+'client/'
rng=np.random.default_rng(1980)
def fnoise(h,w,sy,sx,r=None):
    n=np.fft.fft2((r or rng).standard_normal((h,w))); fy=np.fft.fftfreq(h)[:,None]; fx=np.fft.fftfreq(w)[None,:]
    n=np.fft.ifft2(n*np.exp(-2*np.pi**2*((fy*sy)**2+(fx*sx)**2))).real; return (n-n.mean())/n.std()
def eq(a):
    r=np.empty(a.size); r[np.argsort(a,axis=None)]=np.linspace(0,1,a.size); return r.reshape(a.shape)
def sdf(mask,n):
    """mask 0/1 крупно -> SDF n x n"""
    m=(mask>0.5).astype(np.uint8); s=m.shape[0]
    d=cv2.distanceTransform(m,cv2.DIST_L2,5)-cv2.distanceTransform(1-m,cv2.DIST_L2,5)
    d=cv2.resize(d.astype(np.float32),(n,n),interpolation=cv2.INTER_AREA)/s
    return np.clip(0.5+d/0.25,0,1)

# ---- бетон 1 x 1 м, 1024 px, бесшовный: RGB цвет, A высота
N=1024
big=fnoise(N,N,150,150); mid=fnoise(N,N,30,30); sm=fnoise(N,N,6,6); fine=fnoise(N,N,1.1,1.1); grain=fnoise(N,N,2.4,2.4)
h=0.62+0.035*mid+0.03*sm+0.04*fine+0.02*grain; shade=np.zeros((N,N))
for _ in range(1500):
    cx,cy=rng.uniform(0,N,2); r=min(0.7+rng.exponential(1.15),8.5)
    K=int(r*2+4); ix=(np.arange(-K,K+1)+int(cx))%N; iy=(np.arange(-K,K+1)+int(cy))%N
    gx,gy=np.meshgrid(np.arange(-K,K+1),np.arange(-K,K+1)); e=rng.uniform(0.75,1.3)
    m=np.clip((r-np.hypot(gx*e,gy/e))/(0.35*r+0.7),0,1); sel=np.ix_(iy,ix)
    h[sel]=np.minimum(h[sel],h[sel]*(1-m)+m*(0.5-0.05*min(r,8))); shade[sel]=np.maximum(shade[sel],m*0.8)
h=np.clip(h,0,1)
v=(0.655+0.02*big+0.017*mid+0.014*sm+0.022*fine)*(1-0.42*shade); warm=0.008*fnoise(N,N,90,90)
Image.fromarray(np.round(np.clip(np.dstack([v*1.012+warm,v,v*0.965-warm,h]),0,1)*255).astype(np.uint8),'RGBA').save(C+'assets/concrete.png')

# ---- атлас
old=np.asarray(Image.open(C+'shared/stamps.png'))[:1024,:1536]
A=np.zeros((1536,2048),np.uint8); A[:1024,:1536]=old
def put(a,x,y): A[y:y+a.shape[0],x:x+a.shape[1]]=np.round(np.clip(a,0,1)*255).astype(np.uint8)
hh=cv2.resize(h.astype(np.float32),(512,512),interpolation=cv2.INTER_AREA)
hh=hh-cv2.GaussianBlur(np.tile(hh,(3,3)),(0,0),14)[512:1024,512:1024]*.85
put(eq(hh+0.012*fnoise(512,512,0.7,0.7)+0.012*fnoise(512,512,2,2)),0,1024)
nap=eq(1.0*fnoise(128,128,1.5,1.5)+0.5*fnoise(128,128,3.2,3.2)); put(nap,1280,1024)
for i,k in enumerate(['heart','dove','peace','star','flower','guitar','palm']):
    m=np.asarray(Image.open(R+f'build/sten/{k}.png').convert('L'))/255.
    m=cv2.warpAffine(m,np.float32([[.86,0,1024*.07],[0,.86,1024*.07]]),(1024,1024)); put(sdf(m,256),1536+(i&1)*256,(i>>1)*256)
yy,xx=(np.mgrid[0:1024,0:1024]+0.5)/1024-0.5
for k in range(3):                       # кляксы: неровное ядро и лучи-отростки с каплей на конце
    th=np.arctan2(yy,xx); rr=np.hypot(xx,yy); r0=0.275+0*th
    for f in range(2,9): r0+=0.028/f**.8*np.sin(f*th+rng.uniform(0,6.28))
    m=rr<r0
    for _ in range(rng.integers(8,12)):
        a=rng.uniform(0,2*np.pi); L=rng.uniform(.30,.44); w=rng.uniform(.008,.026); ux,uy=np.cos(a),np.sin(a)
        t=xx*ux+yy*uy; s=np.abs(-xx*uy+yy*ux); ww=w*(0.75+1.6*np.clip((0.30-t)/0.12,0,1)**2)
        m|=(t>0.1)&(t<L)&(s<ww); m|=np.hypot(xx-ux*L,yy-uy*L)<w*rng.uniform(1.1,1.9)
    m=cv2.GaussianBlur(m.astype(np.float32),(0,0),7)>0.5; put(sdf(m,256),512+256*k,1024)
def ell(m,cx,cy,rx,ry,a):
    c,s=np.cos(np.radians(a)),np.sin(np.radians(a)); X=(xx-cx)*c+(yy-cy)*s; Y=-(xx-cx)*s+(yy-cy)*c
    m|=(np.abs(X/rx)**2.4+np.abs(Y/ry)**2.4)<1
for k in range(6):                       # отпечаток левой ладони: подушечки фаланг, пятка, бугры
    m=np.zeros((1024,1024),bool); j=lambda s: rng.normal(0,s)
    for bx,by,a,L,w in [(-.20,-.02,-19,.27,.046),(-.075,-.075,-6,.33,.050),(.05,-.07,5,.31,.049),(.165,-.015,18,.24,.043)]:
        a+=j(2.5); ux,uy=np.sin(np.radians(a)),-np.cos(np.radians(a)); L*=1+j(.02)
        for f,ln in [(.17,.17),(.52,.17),(.86,.19)]:
            ell(m,bx+ux*L*f,by+uy*L*f,w*(1.02-.18*f+j(.03)),L*ln*(1+j(.05)),a)
    ell(m,-.10+j(.006),.03,.115,.062,-8); ell(m,.075,.035+j(.006),.115,.066,8)            # бугры под пальцами
    ell(m,.115+j(.006),.215,.085,.165,8); ell(m,-.125,.225+j(.008),.093,.15,24)            # края ладони
    ell(m,.0,.355,.14,.062,0)
    for f,ln in [(.25,.30),(.80,.27)]:
        a=-50+j(3); ell(m,-.225-.215*f*np.sin(np.radians(-a)),.13-.215*f*np.cos(np.radians(a)),.047*(1-.12*f),.215*ln,a)
    m=cv2.GaussianBlur(m.astype(np.float32),(0,0),11)>0.47; put(sdf(m,128),512+128*k,1280)
Image.fromarray(A).save(C+'shared/stamps.png',optimize=True)

# ---- карта стены 20 x 5 м, 2048 x 512: R затемнение, G тепло, B расстояние до трещины (0..8 см), A крупная высота
H,W=512,2048; y=np.linspace(0,5,H)[:,None]; x=np.linspace(0,20,W)[None,:]
st=0.5+0.10*fnoise(H,W,40,40)+0.05*fnoise(H,W,9,9)
run=eq(fnoise(1,W,1,2.6))*np.ones((H,1)); top=np.exp(-y/1.1); st-=0.28*top*np.clip(run-.55,0,1)*2*eq(fnoise(H,W,30,6))      # потёки от козырька
st-=0.20*np.exp(-(5-y)/0.35)*(0.7+0.3*eq(fnoise(H,W,12,20)))
wm=0.5+0.13*fnoise(H,W,60,60)+0.10*np.exp(-(5-y)/0.5)
cr=np.ones((H*4,W*4),np.uint8)*255
for x0,y0,a,n in [(6.4,0.05,80,34),(13.05,4.95,-100,26),(16.6,0.1,96,20),(2.1,4.9,-70,14)]:
    p=np.array([x0,y0]); b=a
    for i in range(n):
        b=a+0.6*(b-a)+rng.normal(0,26); q=p+0.085*np.array([np.cos(np.radians(b)),np.sin(np.radians(b))])
        cv2.line(cr,tuple(np.int32(p*409.6)),tuple(np.int32(q*409.6)),0,1)
        if rng.random()<.13:
            q2,bb=q.copy(),b+rng.choice([-50,50])
            for _ in range(rng.integers(3,8)):
                bb+=rng.normal(0,22); q3=q2+0.06*np.array([np.cos(np.radians(bb)),np.sin(np.radians(bb))]); cv2.line(cr,tuple(np.int32(q2*409.6)),tuple(np.int32(q3*409.6)),0,1); q2=q3
        p=q
d=cv2.distanceTransform(cr,cv2.DIST_L2,5)/409.6; d=cv2.resize(d,(W,H),interpolation=cv2.INTER_AREA)
Image.fromarray(np.round(np.clip(np.dstack([st,wm,d/0.08,0.5+0.16*fnoise(H,W,34,34)]),0,1)*255).astype(np.uint8),'RGBA').save(C+'assets/macro.png')

# ---- брусчатка 2 x 2 м, 1024 px, бесшовная: RGB, A высота. Ряды тёсаного камня 10 см, со сдвигом, листья
N=1024; col=np.zeros((N,N,3)); ht=np.zeros((N,N)); yy,xx=np.mgrid[0:N,0:N].astype(float)
wx=xx+3*fnoise(N,N,18,18); wy=yy+3*fnoise(N,N,18,18); rows=18; rh=N/rows
ri=np.floor(wy/rh); cols=16; cw=N/cols; sh=(ri%2)*cw/2; ci=np.floor((wx+sh)/cw)
fx=((wx+sh)/cw-ci-.5)*2; fy=(wy/rh-ri-.5)*2; rid=((ri%rows)*37+(ci%cols)).astype(int)
tone=rng.uniform(.75,1.2,2000)[rid]; hue=rng.normal(0,.02,2000)[rid]; e=(np.abs(fx)**5+np.abs(fy)**5)**(1/5.)
top=np.clip((0.93-e)/0.22,0,1); top=top*top*(3-2*top); f1=fnoise(N,N,1.2,1.2); f2=fnoise(N,N,7,7)
ht=0.1+0.75*top+0.03*f1*top+0.05*f2*top; b=(0.12+0.27*top*tone)*(1+.10*f1+.07*f2); col=np.dstack([b*(1.02+hue),b,b*(1.0-hue)])
for _ in range(46):                      # листья платана
    cx,cy=rng.uniform(0,N,2); s=rng.uniform(13,26); a0=rng.uniform(0,6.28); K=int(s*1.3); ix=(np.arange(-K,K+1)+int(cx))%N; iy=(np.arange(-K,K+1)+int(cy))%N
    gx,gy=np.meshgrid(np.arange(-K,K+1),np.arange(-K,K+1)); t=np.arctan2(gy,gx)-a0; r=np.hypot(gx,gy)
    lim=s*(.55+.42*np.abs(np.cos(2.5*t))**1.4)*(1-.35*(np.cos(t)<-.86)); m=np.clip((lim-r)/1.5,0,1); vein=1-.25*(np.abs(np.sin(2.5*t))<.10)
    c=np.array([[.52,.33,.12],[.60,.42,.14],[.42,.24,.10],[.50,.44,.17]][rng.integers(4)])*rng.uniform(.65,1.05); sel=np.ix_(iy,ix)
    col[sel]=col[sel]*(1-m[...,None])+c*m[...,None]*vein[...,None]*(1+.08*f1[sel])[...,None]; ht[sel]=ht[sel]*(1-m)+m*(.93+.04*np.cos(5*t))
Image.fromarray(np.round(np.clip(np.dstack([col,ht]),0,1)*255).astype(np.uint8),'RGBA').save(C+'assets/cobble.png')

# ---- фон: небо и листва не в фокусе, 2048 x 1024, по x бесшовный
H,W=1024,2048; r2=np.random.default_rng(7); g=np.linspace(0,1,H)[:,None,None]
im=(np.array([.62,.74,.88])*(1-g)+np.array([.90,.92,.92])*g)*np.ones((H,W,1)); im=im.astype(np.float32)
def disc(img,cx,cy,rad,c,al):
    for ox in(-W,0,W): 
        if -rad<cx+ox<W+rad:
            o=img.copy() if 0 else None; cv2.circle(img,(int(cx+ox),int(cy)),int(rad),tuple(map(float,c)),-1,cv2.LINE_AA)
dens=eq(fnoise(H,W,70,120,r2)); lv=np.array([[.16,.22,.08],[.27,.34,.11],[.42,.46,.15],[.56,.52,.18],[.62,.46,.16],[.10,.14,.06]])
for layer in range(3):
    for x0,w0 in [(260,46),(980,60),(1560,40)] if layer==1 else []:
        pts=[(x0+w0*np.sin(t*2.2)+t*40,H-t*H) for t in np.linspace(0,1,14)]
        for p,q in zip(pts,pts[1:]): cv2.line(im,tuple(map(int,p)),tuple(map(int,q)),(.20,.17,.13),w0,cv2.LINE_AA)
        for s in(-1,1): cv2.line(im,tuple(map(int,pts[6])),(int(x0+s*330),60),(.18,.15,.12),w0//2,cv2.LINE_AA)
    for _ in range(5200):
        cx,cy=r2.uniform(0,W),r2.uniform(0,H); lim=.50-.30*(cy/H)
        if dens[int(cy),int(cx)]<lim+.12*(2-layer)-.1: continue
        c=lv[r2.integers(6)]*(.55+.22*layer)*r2.uniform(.75,1.25); disc(im,cx,cy,r2.uniform(5,15),c,1)
im=cv2.GaussianBlur(np.hstack([im[:,-64:],im,im[:,:64]]),(0,0),7)[:,64:-64]
Image.fromarray((im.clip(0,1)*255).astype(np.uint8)).resize((1024,512),Image.LANCZOS).save(C+'assets/backdrop.jpg',quality=88)
