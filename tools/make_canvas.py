"""Начальный рисунок 10240x2560 из выровненных фото a (фото 1), b (фото 4), c (фото 2).
Пишет build/canvas/canvas_c.png (RGBA) и canvas_m.png (R высота, G блеск, A тело краски)."""
import numpy as np, cv2
O='/home/ubuntu/wall/build/canvas/'; W,H=10240,2560
rng=np.random.default_rng(7)
def noise(s):
    n=cv2.GaussianBlur(rng.standard_normal((H//4,W//4)).astype(np.float32),(0,0),s/4); n=(n-n.mean())/n.std()
    return cv2.resize(n,(W,H),interpolation=cv2.INTER_CUBIC)
N=0.7*noise(70)+0.45*noise(22)+0.25*noise(7)
a,b,c=(cv2.imread(O+k+'_flat.png') for k in 'abc')
valid=lambda im: cv2.erode((np.abs(im.astype(int)-(255,0,255)).sum(-1)>40).astype(np.uint8),np.ones((9,9),np.uint8))
va,vb,vc=map(valid,(a,b,c))
AW=3400; CW=1720                      # ширина куска фото 1 и куска фото 2
def place(im,v,M):
    return cv2.warpAffine(im,M,(W,H),flags=cv2.INTER_CUBIC), cv2.warpAffine(v,M,(W,H),flags=cv2.INTER_NEAREST)
sh=lambda x,y:np.float32([[1,0,x],[0,1,y]])
# фото 1 сразу из исходника (x4) в координаты полотна, см. align_a.py
Ma=np.array([[1,0,AW],[0,1,0],[0,0,1.]])@np.load(O+'Ha.npy')@np.diag([.25,.25,1])
a4=cv2.GaussianBlur(cv2.imread(O+'a4.png'),(0,0),1.2); La=cv2.warpPerspective(a4,Ma,(W,H),flags=cv2.INTER_CUBIC,borderValue=(255,0,255)); Va=valid(La); Va[:, AW+700:]=0; Va[:105,1250:]=0
Lb,Vb=place(b,vb,sh(AW,0)); CX=W-CW; Lc,Vc=place(c,vc,sh(CX,0))
def stats(im,v,x0,x1,y1=1300):
    p=cv2.cvtColor(im[:y1,x0:x1],cv2.COLOR_BGR2LAB)[v[:y1,x0:x1]>0].astype(float); return p.mean(0),p.std(0)
def tone(im,src,dst,k=1.0):
    q=cv2.cvtColor(im,cv2.COLOR_BGR2LAB).astype(np.float32); q=(q-src[0])*(1+k*(dst[1]/src[1]-1))+src[0]+k*(dst[0]-src[0]); return cv2.cvtColor(np.clip(q,0,255).astype(np.uint8),cv2.COLOR_LAB2BGR)
# яркость фото 1 подтянуть к фото 4 по общей полосе, без растягивания контраста
q1,q2=stats(La,Va,AW+60,AW+600),stats(Lb,Vb,AW+60,AW+600); print('Lab фото1',q1[0].round(),'фото4',q2[0].round())
La=np.clip(cv2.cvtColor(La,cv2.COLOR_BGR2LAB).astype(np.float32)+(q2[0]-q1[0])*.62*np.clip((np.arange(W)-(AW-1900))/1900,.12,1)[None,:,None],0,255).astype(np.uint8); La=cv2.cvtColor(La,cv2.COLOR_LAB2BGR)
poly=lambda pts:cv2.fillPoly(np.zeros((H,W),np.uint8),[np.int32(pts)],1)
def edge(mask,w=26,amp=34,bias=30):
    """Облупленный край: расстояние до границы с шумом"""
    t=cv2.distanceTransform(mask,cv2.DIST_L2,5); d=t-bias+N*amp; return np.clip(d/w+.5,0,1)*np.clip(t/8,0,1)
canvas=np.zeros((H,W,3),np.float32); alpha=np.zeros((H,W),np.float32)
def over(im,m):
    global canvas,alpha
    canvas=canvas*(1-m[...,None])+im.astype(np.float32)*m[...,None]; alpha=alpha*(1-m)+m
# люди: на a (в координатах полотна), гитарист и чехол на b, сумка слева на b
pa=np.float32([(1575,1140),(1660,1010),(1720,960),(1800,900),(1850,960),(1900,900),(2000,880),(2212,900),(2212,1659),(1690,1659),(1650,1300)])*4
people_a=poly(cv2.perspectiveTransform(pa[None],Ma)[0])
bag=poly([(AW-10,1780),(AW+190,1800),(AW+320,2000),(AW+330,2320),(AW+230,2560),(AW-10,2560)])
guitar=poly([(AW+2420,1440),(AW+2690,1440),(AW+2800,1640),(AW+2850,2080),(AW+2850,H),(AW+2080,H),(AW+2230,2440),(AW+2330,2330),(AW+2260,2060),(AW+2260,1820),(AW+2370,1700)])
seam=np.zeros((H,W),np.float32); xs=np.arange(W); seam[:]=np.clip((xs-(AW+40))/90,0,1)     # b вступает плавно
ma=edge(Va*(1-people_a))*(1-seam); Vb[:64]=0; mb_shape=Vb*(1-bag)*(1-guitar); mb_shape[:,min(AW+4930,CX-190):]=0
da=cv2.distanceTransform(mb_shape,cv2.DIST_L2,5)
mbe=edge(mb_shape); mbe[:, :AW+400]=np.where(bag[:, :AW+400]>0,0,np.where(da[:, :AW+400]<200,mbe[:, :AW+400],1)); 
row=np.zeros((H,W),np.uint8); row[110:1700,:AW+600]=1; mbe=np.where(row>0,1,mbe)     # стык с a, а не край
# заплаты из неиспользованных кусков, без растяжения
def patch(src,vsrc,box,at,tint=None):
    x0,y0,x1,y1=box; im=np.zeros((H,W,3),np.uint8); v=np.zeros((H,W),np.uint8); h=min(y1-y0,H-at[1]); w=x1-x0
    p=src[y0:y0+h,x0:x1]; im[at[1]:at[1]+h,at[0]:at[0]+w]=p; v[at[1]:at[1]+h,at[0]:at[0]+w]=vsrc[y0:y0+h,x0:x1]
    return im,v
for box,at in (((1735,1150,3960,2560),(1520,1225)),((1735,250,2660,1190),(AW+2070,1400))):
    p,v=patch(c,vc,box,at); over(p,edge(v))
over(La,ma); over(Lb,mbe*np.maximum(seam,0))
mc=Vc.copy(); mc[:52]=0; mc[2520:]=0; over(Lc,edge(mc))
col=canvas/np.maximum(alpha,1e-3)[...,None]*(alpha[...,None]>0)
# читаемые ники соцсетей
for x0,y0,x1,y1 in ((7920,625,8105,705),(5915,2205,6110,2345),(2550,1410,2650,1480),(7995,925,8160,980)):
    q=np.zeros((H,W),np.float32); q[y0:y1,x0:x1]=1; q=cv2.GaussianBlur(q[y0-60:y1+60,x0-60:x1+60],(0,0),9)[...,None]; z=col[y0-60:y1+60,x0-60:x1+60].astype(np.float32)
    col[y0-60:y1+60,x0-60:x1+60]=z*(1-q)+cv2.GaussianBlur(z,(0,0),13)*q
# приглушить: меньше насыщенность и контраст, чтобы свежие мазки выделялись
hsv=cv2.cvtColor((col/255).clip(0,1).astype(np.float32),cv2.COLOR_BGR2HSV); hsv[...,1]*=.86; v=hsv[...,2]; hsv[...,2]=(.055+.90*v-.06*np.clip(v-.8,0,1)); col=cv2.cvtColor(hsv,cv2.COLOR_HSV2BGR)
# местами потёртости до бетона
alpha*=np.clip((2.5-(0.6*N+0.6*noise(40)+0.5*noise(4)))*2,0,1)
L=cv2.cvtColor(col.astype(np.float32),cv2.COLOR_BGR2GRAY); f=lambda s:cv2.GaussianBlur(L,(0,0),s)
d=(f(1.0)-f(5)); d/=np.sqrt(cv2.GaussianBlur(d*d,(0,0),60)+4e-4); edgeh=np.clip(cv2.GaussianBlur(np.abs(f(1.5)-f(4)),(0,0),1.5)*3,0,.12)
hgt=np.clip(.17+.045*d+edgeh+.02*noise(3),0,1); gloss=np.clip(.20+.05*noise(30),.05,.4)
u8=lambda x:(np.clip(x,0,1)*255+.5).astype(np.uint8)
cv2.imwrite(O+'canvas_c.png',np.dstack([u8(col),u8(alpha)])); body=alpha*.8
cv2.imwrite(O+'canvas_m.png',np.dstack([u8(hgt*body),u8(gloss*body),u8(body)]))   # B=высота G=блеск R=тело
pv=(col*alpha[...,None]+.63*(1-alpha[...,None])); cv2.imwrite(O+'pv.png',cv2.resize(u8(pv),(2000,500),interpolation=cv2.INTER_AREA))
print('закрашено',round(float(alpha.mean())*100),'%')
