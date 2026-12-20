import numpy as np

def refine(p,L,t):
    """Shoulder v2 labels and model positions in 1000x GLB units."""
    x,y,z=p.T
    h,z=500-y,abs(z)
    def H(*a): return np.interp(h,a[::2],a[1::2])
    def Z(*a): return np.interp(z,a[::2],a[1::2])
    D=L.copy()
    top=Z(0,195,15,189,45,182,60,181,90,210)
    bottom=Z(0,260,7,269,15,276,32,282,50,284,65,281,76,275,89,263,97,248)
    rim=H(180,56,190,68,201,78,215,86,230,94,241,96,254,92,270,83,285,60)
    D[(x>9)&(z>2)&(h>top)&(h<bottom)&(z<rim)&np.isin(L,[0,1,8,9])]=1
    seam=H(710,81,730,90,765,87,790,90,810,90,825,93,840,99)
    outer=(h>708)&(h<835)&(z>seam+0.65)&(z<H(708,81,720,91,732,102,750,106,780,119,800,122,816,121,828,115,833,105,835,100))
    inner=(h>711)&(h<852)&(z<seam-0.65)&(z>H(711,74,727,69,744,63,765,56,785,51,803,50,823,53,840,59,852,69))&(z<H(810,90,836,81,852,70))&(z<H(711,74,728,89,740,96))
    rear=x<H(710,-5,740,-8,780,-16,810,-20,845,-22,860,-32)
    D[(L==19)&~((outer|inner)&rear)]=0
    D[(D==1)&(z<2.1)]=0
    # Weld UV seams before removing isolated calf vertices.
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    pts,idx=np.unique(p,axis=0,return_inverse=True)
    idx=idx.ravel()
    tri=idx[t]
    graph=coo_matrix((np.ones(tri.size),(tri.ravel(),tri[:,[1,2,0]].ravel())),shape=(len(pts),len(pts))).tocsr()
    calf=np.unique(idx[D==19])
    _,groups=connected_components(graph[calf][:,calf],directed=False)
    D[np.isin(idx,calf[np.bincount(groups)[groups]<10])]=0
    return D
