import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import distance_transform_edt
from PIL import Image

def patch(p,L):
 x,y,z=p.T; h=500-y; z=abs(z)
 D=np.full(len(L),255,'u1')
 def curve(u,*a):return PchipInterpolator(a[::2],a[1::2])(np.clip(u,a[0],a[-2]))
 u=3.6*(65+.848048*z-.529919*x); v=3.6*(h-119)
 edge=curve(v,220,392,250,418,300,448,330,461,380,492,410,513,456,538,523,591)
 outside=curve(v,201,522,228,558,278,587,330,601,400,607,464,601,526,591)
 top=curve(u,390,225,425,220,477,217,525,202,555,222)
 shoulder=(u>=edge)&(u<=outside)&(v>=top)&(v<525)&(x>-8)&(z>51)&np.isin(L,[0,1,2,3,5])
 D[(L==2)&(u>outside)&(x>-8)]=3
 D[shoulder]=2
 chest=(x>6)&(z>1.2)&(u<edge)&(v>curve(z,0,266,11,248,26,236,50,228,65,224))&(v<420)&(z<100)&np.isin(L,[0,1,2,9])
 D[chest]=1
 D[(L==1)&(z<1.2)]=0
 u=2.56*(143-z);v=2.56*(h-660)
 left=curve(v,97,132,135,107,182,83,238,65,327,36,380,39,416,51,441,72,450,95)
 right=curve(v,116,186,152,206,211,227,280,239,342,235,410,222,456,204,498,181)
 peak=curve(u,30,368,83,182,115,124,132,97,159,149,187,116,209,165,245,320)
 base=curve(u,30,355,49,412,77,444,98,449,118,441,137,390,157,465,184,497,213,444,241,315)
 calf=(v>=peak)&(v<=base)&(u>=left)&(u<=right)&(x<curve(h,695,1,720,-5,745,-14,780,-26,805,-34,825,-39,860,-36))&np.isin(L,[0,19])
 D[L==19]=0
 D[calf]=19
 return D

from .arm import arm
import ctypes as ct
def bake(p,t,uv,L):
    S=4096
    v=np.c_[uv*S-.5,np.zeros(len(p))].astype('f')
    d=np.zeros((S,S),'f');ids=np.full((S,S),-1,'i');b=np.zeros((S,S,3),'f')
    ct.CDLL('./uv.so').draw(S,S,len(t),*[ct.c_void_p(a.ctypes.data) for a in [v,t,d,ids,b]])
    print('overlaps',np.sum(d>0),np.sum(ids>=0))
    out=np.full(ids.shape,255,'u1')
    for i in range(0,S,128):
     s=slice(i,i+128);k=ids[s]>=0;I=t[ids[s][k]];B=b[s][k]
     P=(p[I]*B[:,:,None]).sum(1)
     l=L[I[np.arange(len(I)),B.argmax(1)]]
     out[s][k]=arm(P,l,patch(P,l))
    print(np.unique(out,return_counts=True),np.sum((out!=255)&(d>0)))
    out[d>0]=255
    from scipy.ndimage import maximum_filter
    for i in range(5):
     a=maximum_filter(out.astype('i2')*-1,3)
     k=(ids<0)&(out==255);out[k]=-a[k]
    Image.fromarray(out).save('v5/patch.png')
