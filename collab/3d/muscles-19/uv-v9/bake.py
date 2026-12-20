import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import distance_transform_edt
from PIL import Image

import ctypes as ct
def bake(p,t,uv,L):
    S=4096
    base=np.array(Image.open("v8/patch.png"))
    v=np.c_[uv*S-.5,np.zeros(len(p))].astype('f')
    d=np.zeros((S,S),'f');ids=np.full((S,S),-1,'i');b=np.zeros((S,S,3),'f')
    ct.CDLL('./uv.so').draw(S,S,len(t),*[ct.c_void_p(a.ctypes.data) for a in [v,t,d,ids,b]])
    print('overlaps',np.sum(d>0),np.sum(ids>=0))
    out=np.array(Image.open('v8/patch.png'))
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
    Image.fromarray(out).save('v9/patch.png')

def refine(P,L,D):
    x,y,z=P.T
    z=abs(z);h=500-y
    def curve(a,*b):
        return PchipInterpolator(b[::2],b[1::2])(np.clip(a,b[0],b[-2]))
    def H(*a):return curve(h,*a)
    def Z(*a):return curve(z,*a)
    # Side seam, symmetric in model space. Override old interpolated borders.
    side=(z>H(418,59,480,68,570,75,680,76))&(h>=419)&(h<697)&np.isin(L,[14,15,16,18])
    front=H(420,-3,448,-7,490,-5,525,-2,561,1,610,4,650,6,687,4)
    rear=H(420,-28,444,-34,478,-30,514,-31,535,-24,559,-18,603,-16,659,-10,687,-6)
    D[side&(x<=front)&(x>=rear)]=0
    D[side&(x<rear)&(x>rear-16)]=np.where(h<Z(65,540,80,531,95,512,110,502),14,16)[side&(x<rear)&(x>rear-16)]
    taper=H(420,40,482,44,510,35,537,20,558,10,581,4,595,1)
    s=side&(x>front)&(x<46)&(h>479)&(h<620)
    D[s]=np.where((h<595)&(x<taper),18,15)[s]
    # Upper back: spine, scapular fold and lat sweep
    back=(x<-12)&np.isin(L,[10,11,12,13])&(h>198)&(h<393)&(D==255)
    trap=H(198,48,217,45,242,42,264,36,285,25,305,13,321,0)
    lat=Z(0,309,12,314,28,335,48,354,65,367,76,358,90,346)
    D[back]=12
    D[back&(h>lat)]=13
    D[back&(h<Z(32,265,49,270,65,272,82,268,99,259))]=11
    D[back&(z<trap)]=10
    # Abs follow the scalloped edge of the blocks.
    a=(D==255)&np.isin(L,[8,9])&(x>29)&(h>275)&(h<460)
    w=H(275,37,296,41,311,41,317,39,328,42,342,42,350,40,364,42,382,41,391,39,408,40,430,36,460,25)
    D[a]=np.where(z<w,8,9)[a]
    # Elbow and wrist
    arm=(D==255)&np.isin(L,[5,7])&(h>311)&(h<360)
    D[arm]=np.where(h<Z(115,331,137,340,147,341,160,333,174,320,190,314),5,7)[arm]
    wrist=(h>445)&(h<474)&(z>135)&np.isin(L,[7,0])
    D[wrist]=np.where(h<Z(145,461,170,463,190,460,205,455),7,0)[wrist]
    # Gluteal fold and back of knees
    fold=(x<-38)&(D==255)&np.isin(L,[14,16])&(h>495)&(h<578)
    D[fold]=np.where(h<Z(0,535,19,548,35,550,53,544,72,532,86,514,100,503),14,16)[fold]
    knee=(x<-8)&(h>645)&(h<704)&np.isin(L,[16,0])&(z>31)&(z<112)&(D==255)
    D[knee]=np.where(h<Z(31,655,46,680,62,694,76,684,86,696,98,685,112,665),16,0)[knee]
    return D
