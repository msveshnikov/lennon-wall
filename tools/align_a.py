"""Фото 1 -> координаты выровненного фото 4. Общие детали + верхняя и нижняя кромки стены."""
import sys; sys.path.insert(0,'/home/ubuntu/wall/tools')
from rectify import *
from scipy.optimize import least_squares
D='/home/ubuntu/wall/assets/source_photos/'; O='/home/ubuntu/wall/build/canvas/'
a=cv2.imread(D+'wall_2017.jpg'); b=cv2.imread(O+'b_flat.png')
X0,Y0=1500,150; roi=cv2.resize(a[Y0:1300,X0:],None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC)
s=cv2.SIFT_create(12000,contrastThreshold=.02); g=lambda x:cv2.cvtColor(x,cv2.COLOR_BGR2GRAY)
# грубо выпрямляем а старой оценкой, чтобы детали стали похожи, потом возвращаем точки назад
af=cv2.imread(O+'a_flat.png'); qa=[(0,66-.466*1322),(2212,66+.466*890),(2212,1641-.72*517),(0,1641+.72*1695)]; Hf=homography(qa,af.shape[1],2560)
P=[];Q=[]
for sq in (1.0,.8,.65):
    t=cv2.GaussianBlur(cv2.resize(af[:,3300:],None,fx=sq,fy=1),(0,0),2.5)
    k1,d1=s.detectAndCompute(g(t),None); k2,d2=s.detectAndCompute(cv2.GaussianBlur(g(b[:,:3200]),(0,0),2.5),None)
    for p,q in cv2.BFMatcher().knnMatch(d1,d2,k=2):
        if p.distance<.8*q.distance: P.append((k1[p.queryIdx].pt[0]/sq+3300,k1[p.queryIdx].pt[1])); Q.append(k2[p.trainIdx].pt)
P=cv2.perspectiveTransform(np.float32(P)[None],Hf)[0]; Q=np.float32(Q)
H,inl=cv2.findHomography(P,Q,cv2.RANSAC,14); ok=inl.ravel()>0; print('пар',len(P),'верных',ok.sum(),'x на фото 4:',Q[ok][:,0].min().round(),Q[ok][:,0].max().round())
p,q=P[ok],Q[ok]; top=np.float32([(1322,66),(1500,149),(1767,273),(2212,481)]); bot=np.float32([(1695,1641),(1500,1781),(1322,1909)])
ap=lambda h,x:cv2.perspectiveTransform(np.float64(x)[None],np.append(h,1).reshape(3,3))[0]
def res(h):
    r=(ap(h,p)-q); return np.concatenate([np.arctan(r.ravel()/20)*20/5, ap(h,top)[:,1]/12,(ap(h,bot)[:,1]-2560)/12])
x=np.diag([1/1000,1/1000,1.]); H0=H/H[2,2]; sc=np.array([H0[0,0],H0[0,1],H0[0,2],H0[1,0],H0[1,1],H0[1,2],H0[2,0],H0[2,1]]); u=np.array([1,1,1e3,1,1,1e3,1e-3,1e-3])
r=least_squares(lambda z:res(z*u),sc/u,max_nfev=4000); h=r.x*u
e=np.linalg.norm(ap(h,p)-q,axis=1); print('ошибка медиана',np.median(e).round(1),'90%',np.percentile(e,90).round(1),'верх',ap(h,top).round().tolist(),'низ',ap(h,bot).round().tolist())
print('углы',ap(h,[(0,0),(0,1659),(1000,800),(1500,800)]).round().tolist()); np.save(O+'Ha.npy',np.append(h,1).reshape(3,3))
