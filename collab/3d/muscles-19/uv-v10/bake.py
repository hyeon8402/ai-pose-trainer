import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import distance_transform_edt
from PIL import Image

import ctypes as ct
def bake(p,t,uv,L):
    S=4096
    base=np.array(Image.open("v9/patch.png"))
    v=np.c_[uv*S-.5,np.zeros(len(p))].astype('f')
    d=np.zeros((S,S),'f');ids=np.full((S,S),-1,'i');b=np.zeros((S,S,3),'f')
    ct.CDLL('./uv.so').draw(S,S,len(t),*[ct.c_void_p(a.ctypes.data) for a in [v,t,d,ids,b]])
    print('overlaps',np.sum(d>0),np.sum(ids>=0))
    out=np.array(Image.open('v9/patch.png'))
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
                k=(ids<0)&~changed&np.roll(changed,step,axis)
                out[k]=np.roll(out,step,axis)[k]
                changed[k]=True
    Image.fromarray(out).save('v10/patch.png')

def refine(P,L,D):
    x,y,z=P.T
    h=500-y
    z=abs(z)
    def curve(*a):
        return PchipInterpolator(a[::2],a[1::2])(np.clip(h,a[0],a[-2]))
    center=curve(195,48,214,46,242,45,255,44,267,42,280,36,300,23,323,10,342,0)
    inside=curve(319,8,326,11,350,22,380,35,400,43,408,47)
    outside=curve(290,102,310,96,336,80,360,69,390,55,408,47)
    group=np.where(D==255,L,D)
    region=(x<-12)&np.isin(group,[10,11,12,13])&(h>=197)&(h<409)
    D[region&(h>=310)]=13
    D[region&(h>=310)&(z>=inside)&(z<=outside)]=12
    D[region&(z<center)]=10
    flank=(h>325)&(h<411)&(z>outside)&(z<94)&(x>-32)&(x<15)&np.isin(group,[0,9,12,13])
    D[flank]=9
    return D
