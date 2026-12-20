import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import distance_transform_edt
from PIL import Image

import ctypes as ct
def bake(p,t,uv,L):
    S=4096
    base=np.array(Image.open("v11/patch.png"))
    v=np.c_[uv*S-.5,np.zeros(len(p))].astype('f')
    d=np.zeros((S,S),'f');ids=np.full((S,S),-1,'i');b=np.zeros((S,S,3),'f')
    ct.CDLL('./uv.so').draw(S,S,len(t),*[ct.c_void_p(a.ctypes.data) for a in [v,t,d,ids,b]])
    print('overlaps',np.sum(d>0),np.sum(ids>=0))
    out=np.array(Image.open('v11/patch.png'))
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
    Image.fromarray(out).save('v12/patch.png')

def refine(P,L,D):
    x,y,z=P.T
    h=500-y
    z=abs(z)
    def curve(*a):
        return PchipInterpolator(a[::2],a[1::2])(np.clip(h,a[0],a[-2]))
    group=np.where(D==255,L,D)
    group=np.where(D==255,L,D)
    # Lower lateral pectoral fold
    fold=curve(241,9,249,17,259,21,269,25,277,29,285,32)
    edge=curve(241,95,250,92,261,88,270,81,277,75,284,57)
    under=(h>241)&(h<289)&(z>51)&(z<98)&((x<fold)|(z>edge))
    D[under&np.isin(group,[1,9])&(x>6)]=9
    # Anterior edge of lats
    rim=curve(242,-9,250,-3,265,1,285,4,300,4,317,2,328,-3,343,-16,358,-23,375,-32)
    zone=(h>=242)&(h<=375)&(z>curve(242,84,270,78,310,71,345,61,375,60))&(x>-25)&np.isin(group,[9,12])
    # Blend front contour back into the v11 rear contour.
    sweep=curve(300,80,311,76,335,63,357,48,380,32,400,21,407,14)
    limit=np.maximum(rim,(sweep-.819152*z)/.573576)
    limit=np.where(h<307,rim,np.minimum(rim+curve(307,0,320,2,340,0,351,0),limit))
    D[zone&(h<359)&(x<=limit)]=12
    D[zone&(h<359)&(x>limit)]=9
    return D
