import numpy as np
from edit9 import texels, edge, X
def hull_gap(z,x):
    o=np.argsort(z); z=z[o]; x=x[o]
    # upper hull of (z,x)
    h=[]
    for p in zip(z,x):
        while len(h)>=2 and (h[-1][0]-h[-2][0])*(p[1]-h[-2][1])-(h[-1][1]-h[-2][1])*(p[0]-h[-2][0])>=0: h.pop()
        h.append(p)
    h=np.array(h); return z,np.interp(z,h[:,0],h[:,1])-x
def groove():
    ys,xs,P,maj=texels(); yy,zb=edge(ys,xs,P,maj)
    front=(X[:,0]>0.02)&(np.abs(X[:,2])<0.095)
    out=[]
    for c,z0 in zip(yy,zb):
        m=front&(np.abs(X[:,1]-c)<0.0035)
        best=[]
        for sgn in (1,-1):
            mm=m&(X[:,2]*sgn>0); z=np.abs(X[mm,2]); x=X[mm,0]
            if len(z)<30: continue
            # outer surface only: per z-bin keep the max x
            b=np.round(z/0.0015).astype(int); zz=[];xx=[]
            for k in np.unique(b): q=b==k; zz.append(z[q].mean()); xx.append(x[q].max())
            zz,gap=hull_gap(np.array(zz),np.array(xx))
            w=(zz>z0-0.012)&(zz<z0+0.012)
            if w.any(): best.append((zz[w][gap[w].argmax()],gap[w].max()))
        out.append((c,z0,np.mean([b[0] for b in best]) if best else z0,np.mean([b[1] for b in best]) if best else 0,[round(float(b[0]),4) for b in best]))
    return out
if __name__=='__main__':
    for r in groove(): print(round(r[0],3),round(r[1],4),round(r[2],4),round(r[3],4),r[4])
