import numpy as np,json,sys,math,cv2,subprocess,time
from numba import njit,prange
code=sys.argv[1];d=f'/tmp/ar/film/{code}{sys.argv[2] if len(sys.argv)>2 else ""}';C=json.load(open(d+'/cam.json'));W,H=C['W'],C['H'];g=np.load(d+'/geo.npz');V=g['v'].astype('f4');F=g['f'];SS=2
foc=H/2/math.tan(math.radians(C['fov'])/2)
M={int(k):np.array(v,'f8') for k,v in C['m'].items()};keys=C['keys']
def proj(f,s):
    m=M[f];R=m[:3,:3].T;c=(V-m[:3,3])@R.T;return c.astype('f4'),R,m[:3,3]
@njit(parallel=True,fastmath=True,cache=True)
def raster(c,F,W,H,foc):
    nb=16;out=np.zeros((H,W),np.float32) # stores 1/z, 0 = sky
    N=len(F)
    for b in prange(nb):
        y0b=H*b//nb;y1b=H*(b+1)//nb
        P=np.empty((7,3),np.float32);Q=np.empty((7,3),np.float32)
        for i in range(N):
            z0=-c[F[i,0],2];z1=-c[F[i,1],2];z2=-c[F[i,2],2];nr=1.0
            if z0<nr and z1<nr and z2<nr:continue
            n=0
            for k in range(3):
                a=F[i,k];e=F[i,(k+1)%3];za=-c[a,2];ze=-c[e,2]
                if za>=nr:
                    P[n,0]=c[a,0];P[n,1]=c[a,1];P[n,2]=za;n+=1
                if (za>=nr)!=(ze>=nr):
                    t=(nr-za)/(ze-za);P[n,0]=c[a,0]+(c[e,0]-c[a,0])*t;P[n,1]=c[a,1]+(c[e,1]-c[a,1])*t;P[n,2]=nr;n+=1
            for k in range(n):
                iz=1/P[k,2];Q[k,0]=W/2+P[k,0]*iz*foc;Q[k,1]=H/2-P[k,1]*iz*foc;Q[k,2]=iz
            for k in range(1,n-1):
                ax,ay,az=Q[0];bx,by,bz=Q[k];cx,cy,cz=Q[k+1];lo=min(ay,by,cy);hi=max(ay,by,cy)
                if hi<y0b or lo>y1b:continue
                ar=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax)
                if abs(ar)<1e-9:continue
                x0=max(0,int(math.floor(min(ax,bx,cx)-.5)));x1=min(W-1,int(math.ceil(max(ax,bx,cx))));
                for y in range(max(y0b,int(math.floor(lo-.5))),min(y1b-1,int(math.ceil(hi)))+1):
                    py=y+.5
                    for x in range(x0,x1+1):
                        px=x+.5;w0=((bx-px)*(cy-py)-(by-py)*(cx-px))/ar;w1=((cx-px)*(ay-py)-(cy-py)*(ax-px))/ar;w2=1-w0-w1
                        if w0<0 or w1<0 or w2<0:continue
                        iz=w0*az+w1*bz+w2*cz
                        if iz>out[y,x]:out[y,x]=iz
    return out
@njit(parallel=True,fastmath=True,cache=True)
def warp(iz,R,p,kR,kp,kiz,kim,kw,W,H,SS,foc):
    K=len(kw);out=np.zeros((H*SS,W*SS,3),np.float32);miss=np.zeros((H*SS,W*SS),np.uint8)
    for y in prange(H*SS):
        for x in range(W*SS):
            dx=((x+.5)/SS-W/2)/(foc*1.025);dy=-((y+.5)/SS-H/2)/(foc*1.025);q=iz[y,x]
            wx=R[0,0]*dx+R[1,0]*dy-R[2,0];wy=R[0,1]*dx+R[1,1]*dy-R[2,1];wz=R[0,2]*dx+R[1,2]*dy-R[2,2]
            s0=0.;s1=0.;s2=0.;sw=0.;be=-9.;b0=0.;b1=0.;b2=0.
            for k in range(K):
                if q>0:
                    ax=p[0]+wx/q-kp[k,0];ay=p[1]+wy/q-kp[k,1];az=p[2]+wz/q-kp[k,2]
                else:ax=wx;ay=wy;az=wz
                cx=kR[k,0,0]*ax+kR[k,0,1]*ay+kR[k,0,2]*az;cy=kR[k,1,0]*ax+kR[k,1,1]*ay+kR[k,1,2]*az;cz=-(kR[k,2,0]*ax+kR[k,2,1]*ay+kR[k,2,2]*az)
                if cz<=.5:continue
                u=W/2+cx/cz*foc-.5;v=H/2-cy/cz*foc-.5
                if u<0 or v<0 or u>=W-1.001 or v>=H-1.001:continue
                iu=int(u);iv=int(v);fu=u-iu;fv=v-iv;w=0.;good=0;e=1/cz if q>0 else 0.
                c0=0.;c1=0.;c2=0.;sb=0.
                for j in range(2):
                    for i in range(2):
                        kz=kiz[k,iv+j,iu+i];bw=(fu if i else 1-fu)*(fv if j else 1-fv)+1e-4
                        ok=(kz==0. if q==0 else abs(kz-e)<.012*e+1e-5)
                        if ok:
                            good+=1;sb+=bw;c0+=bw*kim[k,iv+j,iu+i,0];c1+=bw*kim[k,iv+j,iu+i,1];c2+=bw*kim[k,iv+j,iu+i,2]
                if good:
                    w=kw[k]*(1. if good==4 else .12*sb);s0+=w*c0/sb;s1+=w*c1/sb;s2+=w*c2/sb;sw+=w
                elif (kw[k] if q>0 else -(kim[k,iv,iu,0]+kim[k,iv,iu,1]+kim[k,iv,iu,2]))>be: # never seen: the nearest view, or for sky the darkest
                    be=(kw[k] if q>0 else -(kim[k,iv,iu,0]+kim[k,iv,iu,1]+kim[k,iv,iu,2]));b0=kim[k,iv,iu,0];b1=kim[k,iv,iu,1];b2=kim[k,iv,iu,2]
            if sw>1e-7:out[y,x,0]=s0/sw;out[y,x,1]=s1/sw;out[y,x,2]=s2/sw
            else:miss[y,x]=1;out[y,x,0]=b0;out[y,x,1]=b1;out[y,x,2]=b2
    return out,miss
kd={}
def key(k):
    if k not in kd:
        c,R,p=proj(k,1);z=raster(c,F,W,H,foc);hard=cv2.dilate((z>0).astype('u1'),np.ones((5,5),'u1'));z[(z==0)&(hard>0)]=-1;im=cv2.imread(f'{d}/k{k:03d}.png')[:,:,:3].astype('f4')/255;kd[k]=(R,p,z,im)
    return kd[k]
def bloom(a):
    s=cv2.resize(a,(W//4,H//4),interpolation=cv2.INTER_AREA);l=s.max(2,keepdims=True);b=s*np.clip((l-.72)/.28,0,1);acc=sum(cv2.GaussianBlur(b,(0,0),W/1600*r/4)*k for r,k in((6,.3),(18,.28),(50,.25)));return 1-(1-a)*(1-np.clip(cv2.resize(acc,(W,H),interpolation=cv2.INTER_LINEAR),0,1))
if __name__=='__main__':
    only=[int(x) for x in sys.argv[3].split(',')] if len(sys.argv)>3 else None;frames=only or (range(120,300) if code=='PHX' else range(len(M)));pipe=None
    if not only:
        out=f'/tmp/ar/film/{code}.mp4';pipe=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r','60','-i','-','-c:v','libx264','-preset','medium','-crf','14','-pix_fmt','yuv420p','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-vf','scale=out_color_matrix=bt709','-movflags','+faststart',out],stdin=subprocess.PIPE)
    t0=time.time();ms=0
    for f in frames:
        near=sorted(keys,key=lambda k:abs(k-f))[:5];
        for k in [k for k in kd if k not in near]:del kd[k]
        L=[key(k) for k in near];step=20.;kw=np.array([max(1-abs(k-f)/step,0)+1e-3/(1+abs(k-f)/step)**2 for k in near],'f4')
        c,R,p=proj(f,SS);z=raster(c,F,W*SS,H*SS,foc*SS*1.025)
        o,mi=warp(z,R,p,np.stack([l[0] for l in L]),np.stack([l[1] for l in L]),np.stack([l[2] for l in L]),np.stack([l[3] for l in L]),kw,W,H,SS,foc)
        ms=max(ms,mi.mean());a=cv2.resize(o,(W,H),interpolation=cv2.INTER_AREA);a=(np.clip(bloom(a),0,1)*255+np.random.default_rng(f).random((H,W,1))).astype('u1').clip(0,255)
        if only:cv2.imwrite(f'{d}/w{f:03d}.png',a)
        else:pipe.stdin.write(a.tobytes())
    if pipe:pipe.stdin.close();pipe.wait()
    print(code,'frames',len(list(frames)),'s',round(time.time()-t0,1),'worst uncovered',round(float(ms)*100,3),'%')
