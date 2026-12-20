import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import distance_transform_edt
from PIL import Image
from .leg import leg
import ctypes as ct
def bake(p,t,uv,L):
    S=4096
    base=np.array(Image.open("v5/patch.png"))
    v=np.c_[uv*S-.5,np.zeros(len(p))].astype('f')
    d=np.zeros((S,S),'f');ids=np.full((S,S),-1,'i');b=np.zeros((S,S,3),'f')
    ct.CDLL('./uv.so').draw(S,S,len(t),*[ct.c_void_p(a.ctypes.data) for a in [v,t,d,ids,b]])
    print('overlaps',np.sum(d>0),np.sum(ids>=0))
    out=np.array(Image.open('v5/patch.png'))
    for i in range(0,S,128):
     s=slice(i,i+128);k=ids[s]>=0;I=t[ids[s][k]];B=b[s][k]
     P=(p[I]*B[:,:,None]).sum(1)
     l=L[I[np.arange(len(I)),B.argmax(1)]]
     out[s][k]=leg(P,l,out[s][k])
    print(np.unique(out,return_counts=True),np.sum((out!=255)&(d>0)))
    out[d>0]=255
    from scipy.ndimage import maximum_filter
    for i in range(5):
     a=maximum_filter(out.astype('i2')*-1,3)
     k=(ids<0)&(out==255);out[k]=-a[k]
    out[(ids<0)&(base!=255)]=base[(ids<0)&(base!=255)]
    out[(ids<0)&np.isin(out,[1,2,6,19])]=base[(ids<0)&np.isin(out,[1,2,6,19])]
    Image.fromarray(out).save('v7/patch.png')
