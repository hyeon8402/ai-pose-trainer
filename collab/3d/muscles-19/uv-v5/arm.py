import numpy as np
from scipy.interpolate import PchipInterpolator

def arm(P,L,D):
    x,y,z=P.T
    z=abs(z)
    u=69.50-3*x
    v=3*(330-y)
    def line(a,*pts):
        return PchipInterpolator(pts[::2],pts[1::2])(np.clip(a,pts[0],pts[-2]))
    outer=line(v,160,273,185,180,210,118,240,86,270,67,320,49,400,36,440,34,490,43,545,51,564,60)
    split=line(v,291,164,302,141,320,121,358,101,410,87,466,78,542,71,564,64)
    inner=line(v,291,164,313,169,365,170,405,167,450,156,482,154,514,161)
    end=line(v,395,252,450,210,490,184,514,161)
    lateral=(u>=outer)&(u<=split)&(v<564)
    long=(u>=inner)&(u<np.maximum(end,161+(514-v)*2.08))&(v<514)
    top=line(u,65,249,97,216,142,197,202,181,275,162,320,159)
    visible=(z>line(v,160,102,230,106,290,114,350,128,405,138,475,148,565,157))
    zone=visible&(v>146)&(v<570)&np.isin(L,[3,4,5,6,7])
    gap=(v>291)&(u>split)&(u<inner)&(v<line(u,68,561,85,549,123,526,155,508))
    tri=zone&(v>top)&(lateral|long)
    D[zone&gap]=0
    D[zone&(L==6)&(v>468)&(v>514-0.48*(u-161))&(u>end)]=0
    D[tri]=6
    return D
