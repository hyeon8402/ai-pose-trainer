import numpy as np
def refine(p,L,t):
 x,y,z=p.T; z=abs(z);h=500-y
 def H(*a):return np.interp(h,a[::2],a[1::2])
 def Z(*a):return np.interp(z,a[::2],a[1::2])
 D=L.copy()
 region=(L>=2)&(L<=4)
 front=(x>H(190,-6,230,-7,256,-16))&(z>=H(181,56,190,66,201,78,215,86,230,94,241,100,254,113,261,122))&(z<=H(174,80,177,91,183,104,190,113,202,120,215,123,232,124,250,124,261,123))&(h>=Z(53,183,80,175,90,176,106,183,118,198,126,221))&(h<261)
 rear=(-x>H(164,53,173,49,187,45,200,39,212,31,223,21,236,14,248,8))&(h>=167)&(h<254+.42*x)
 add=(L==0)&front&(h<217)&(z>54)&(x>0)
 D[region]=3
 D[(region&front)|add|((L==5)&front&(x>7)&(h>224))]=2
 D[region&rear&(x<-12)]=4
 from scipy.sparse import coo_matrix
 from scipy.sparse.csgraph import connected_components
 pts,inv=np.unique(p,axis=0,return_inverse=True);inv=inv.ravel()
 tri=inv[t];a=tri.ravel();b=tri[:,[1,2,0]].ravel()
 W=coo_matrix((np.ones(len(a)),(a,b)),shape=(len(pts),len(pts))).tocsr()
 q=np.zeros(len(pts),int);q[inv]=D
 k=q==3;_,l=connected_components(W[k][:,k],directed=False)
 idx=np.where(k)[0][np.bincount(l)[l]<30];q[idx]=np.where(pts[idx,0]>0,2,4)
 return q[inv].astype("u1")
