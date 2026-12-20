import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import distance_transform_edt
from PIL import Image

import ctypes as ct
def bake(p,t,uv,L):
    S=4096
    base=np.array(Image.open("v7/patch.png"))
    v=np.c_[uv*S-.5,np.zeros(len(p))].astype('f')
    d=np.zeros((S,S),'f');ids=np.full((S,S),-1,'i');b=np.zeros((S,S,3),'f')
    ct.CDLL('./uv.so').draw(S,S,len(t),*[ct.c_void_p(a.ctypes.data) for a in [v,t,d,ids,b]])
    print('overlaps',np.sum(d>0),np.sum(ids>=0))
    out=np.array(Image.open('v7/patch.png'))
    for i in range(0,S,128):
     s=slice(i,i+128);k=ids[s]>=0;I=t[ids[s][k]];B=b[s][k]
     P=(p[I]*B[:,:,None]).sum(1)
     l=L[I[np.arange(len(I)),B.argmax(1)]]
     out[s][k]=leg(P,l,out[s][k])
    from scipy.ndimage import maximum_filter
    mask=(out!=base)&(d==0)
    out=base.copy()
    out[maximum_filter(mask,5)&(ids<0)|mask]=0
    Image.fromarray(out).save('v8/patch.png')

def leg(P,L,D):
    x,y,z=P.T
    u=394-3.75*x
    v=75+3.75*(126-y)
    def curve(*a):
        return PchipInterpolator(a[::2],a[1::2])(np.clip(v,a[0],a[-2]))
    front=curve(240,411,300,427,370,431,520,422,655,409,770,398,950,378,1100,370,1220,377,1310,383)
    back=curve(240,496,310,519,455,505,570,508,605,512,690,474,780,458,930,453,1090,436,1230,420,1310,409)
    area=(u>=front)&(u<=back)&(v>=244)&(v<1305)&(abs(z)>curve(240,58,495,65,820,76,1100,78,1305,76))
    area |= (L==18)&(v>=244)&(v<730)&(u>back)&(u<590)&(abs(z)>65)
    D[area&np.isin(L,[14,15,16,18])]=0
    return D
