import numpy as np,subprocess,sys
SR=22050
for f in sys.argv[1:]:
    x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-ac','1','-ar',str(SR),'-f','f32le','-'],capture_output=True).stdout,np.float32)
    r=[np.sqrt((x[int(i*SR/2):int((i+1)*SR/2)]**2).mean()) for i in range(int(len(x)/SR*2))]
    print(f,len(x)/SR,'rms/0.5s',' '.join('%d'%(v*100) for v in r))
    h=256; S=np.abs(np.array([np.fft.rfft(x[i:i+1024]*np.hanning(1024)) for i in range(0,len(x)-1024,h)])); fl=np.maximum(np.diff(np.log1p(S*10),axis=0),0).sum(1); fl=fl-np.convolve(fl,np.ones(40)/40,'same'); fl=np.maximum(fl,0); fr=SR/h
    a=fl[int(14*fr):int(34*fr)]; best=max(((sum(np.interp(np.arange(p,len(a),60/b*fr),np.arange(len(a)),a).mean() for _ in [0]),b,p) for b in np.arange(80,170,.25) for p in np.arange(0,60/b*fr,1)),key=lambda q:q[0]); print('темп',best[1],'фаза',14+best[2]/fr)
    k=np.argsort(-fl)[:12]; print('сильные',sorted(round(i/fr+1024/SR/2,2) for i in k))
