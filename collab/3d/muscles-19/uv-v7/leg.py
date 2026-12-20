import numpy as np
from scipy.interpolate import PchipInterpolator

def leg(P,L,D):
    x,y,z=P.T
    u=abs(z)*4.168
    v=(126-y)*4.168+61
    def line(a,*pts):
        return PchipInterpolator(pts[::2],pts[1::2])(np.clip(a,pts[0],pts[-2]))
    outer=line(v,339,276,450,253,545,230,665,222,810,211,960,184,1090,160,1200,164,1330,156,1370,175)
    inner=line(v,339,276,393,228,525,194,665,178,820,151,976,136,1090,129,1220,133,1340,138,1370,175)
    edge=line(v,339,276,393,209,445,169,508,136,570,119,650,105,840,101,970,110,1080,130)
    front=(x>line(v,335,37,510,32,790,22,1050,18,1340,13))&(u<515)&np.isin(L,[0,15,17,18])
    D[front&(v>=340)&(v<1080)&(u>=edge)&(u<inner)]=17
    D[front&(v>=340)&(v<1370)&(u>=inner)&(u<=outer)]=0
    D[(L==15)&(v>920)&(v<1365)&(u<inner)]=17
    D[(L==15)&(v>920)&(v<1365)&(u>=inner)&(u<outer)]=0
    flank=line(v,446,253,505,277,560,321,630,398,720,462,785,488)
    D[(L==15)&(v>300)&(v<785)&(u>outer)&(u>flank)]=18
    bottom=line(u,152,1320,180,1376,232,1429,273,1426,302,1413,322,1350,333,1280,349,1269)
    knee=front&(v>1130)&(v<1450)&(u>151)&(u<349)
    D[knee&(u>=outer)&(v<=bottom)]=15
    D[knee&(v>bottom)&(L==15)]=0
    # User-selected display group beside the uncolored strip.
    D[front&(v>=340)&(v<1080)&(u>=edge)&(u<inner)&(D==17)]=15
    return D
