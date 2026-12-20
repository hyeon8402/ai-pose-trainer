import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import distance_transform_edt
from PIL import Image

import ctypes as ct
def bake(p,t,uv,L):
    S=4096
    base=np.array(Image.open("v10/patch.png"))
    v=np.c_[uv*S-.5,np.zeros(len(p))].astype('f')
    d=np.zeros((S,S),'f');ids=np.full((S,S),-1,'i');b=np.zeros((S,S,3),'f')
    ct.CDLL('./uv.so').draw(S,S,len(t),*[ct.c_void_p(a.ctypes.data) for a in [v,t,d,ids,b]])
    print('overlaps',np.sum(d>0),np.sum(ids>=0))
    out=np.array(Image.open('v10/patch.png'))
    for i in range(0,S,128):
     s=slice(i,i+128);k=ids[s]>=0;I=t[ids[s][k]];B=b[s][k]
     P=(p[I]*B[:,:,None]).sum(1)
     l=L[I[np.arange(len(I)),B.argmax(1)]]
     out[s][k]=refine(P,l,out[s][k])
    from scipy.ndimage import distance_transform_edt
    out[d>0]=base[d>0]
    changed=out!=base
    for i in range(3):
        for axis in [0,1]:
            for step in [-1,1]:
                k=(ids<0)&(base==255)&~changed&np.roll(changed,step,axis)
                out[k]=np.roll(out,step,axis)[k]
                changed[k]=True
    Image.fromarray(out).save('v11/patch.png')

def refine(P,L,D):
    x,y,z=P.T
    h=500-y
    z=abs(z)
    def curve(*a):
        return PchipInterpolator(a[::2],a[1::2])(np.clip(h,a[0],a[-2]))
    group=np.where(D==255,L,D)
    u=.819152*z+.573576*x
    def edge(*a):
        return PchipInterpolator(a[::2],a[1::2])(np.clip(u,a[0],a[-2]))
    upper=edge(-7,196,15,183,36,171,45,170,66,177,86,190,105,210,119,231)
    lower=edge(-7,196,15,201,31,206,50,216,64,223,92,228,120,237)
    cap=(x<-22)&(h>160)&(h<238)&(u>=-7)&np.isin(group,[3,4,10,11])
    D[cap&(h<upper)]=np.where(z<83,10,3)[cap&(h<upper)]
    D[cap&(h>=upper)&(h<lower)]=4
    D[cap&(h>=lower)&(u<65)]=11
    blade=(x<-22)&(h>241)&(h<285)&np.isin(group,[11,12])
    D[blade]=np.where(h<edge(-15,267,6,271,25,273,40,270,56,265,74,260),11,12)[blade]
    sweep=curve(300,80,311,76,335,63,357,48,380,32,400,21,407,14)
    flank=(h>300)&(h<407)&(x<4)&(z>curve(320,12,350,22,380,35,400,43,407,47))&(u<sweep)&np.isin(group,[9,12,13])
    D[flank]=12
    center=curve(265,42,280,37,300,27,318,16,332,6,342,0)
    D[(h>265)&(z<center)&(x<-22)&np.isin(group,[12,13])]=10
    return D
