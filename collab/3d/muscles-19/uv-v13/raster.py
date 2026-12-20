import numpy as np
from PIL import Image
S=4096
X=np.load('X.npy'); U=np.load('U.npy'); I=np.load('I.npy'); fx,fz=np.load('axis.npy')
ids=np.frombuffer(open('/home/claude/ai-pose-trainer/web/models/muscles.u8','rb').read(),np.uint8)
base_patch=np.array(Image.open('/home/claude/ai-pose-trainer/web/models/muscle-patch.png'))
def theta(P):
    z=np.abs(P[:,2]); return np.degrees(np.arctan2(z-np.polyval(fz,P[:,1]),P[:,0]-np.polyval(fx,P[:,1])))
def raster(tri_sel):
    """yield (texel ys, xs, model points, majority vertex id) for selected triangles"""
    out=[]
    for t in I[tri_sel]:
        uv=U[t]*S-0.5
        x0,y0=np.floor(uv.min(0)).astype(int); x1,y1=np.ceil(uv.max(0)).astype(int)
        xs,ys=np.meshgrid(np.arange(max(0,x0),min(S,x1+1)),np.arange(max(0,y0),min(S,y1+1)))
        xs=xs.ravel(); ys=ys.ravel()
        a,b,c=uv; v0=b-a; v1=c-a; den=v0[0]*v1[1]-v1[0]*v0[1]
        if abs(den)<1e-12: continue
        px=xs-a[0]; py=ys-a[1]
        l1=(px*v1[1]-v1[0]*py)/den; l2=(v0[0]*py-px*v0[1])/den; l0=1-l1-l2
        m=(l0>=-1e-4)&(l1>=-1e-4)&(l2>=-1e-4)
        if not m.any(): continue
        L=np.c_[l0[m],l1[m],l2[m]]
        P=L@X[t]
        w=np.zeros((m.sum(),20)); 
        for j in range(3): w[np.arange(m.sum()),ids[t[j]]]+=L[:,j]
        out.append((ys[m],xs[m],P,w.argmax(1)))
    return out
def apply(line, patch=None, tag=''):
    (ta,ya),(tb,yb)=line
    patch=base_patch.copy() if patch is None else patch
    armtri=np.isin(ids[I],[5,6,7]).any(1)&(np.abs(X[I][:,:,2]).min(1)>0.09)&(X[I][:,:,1].max(1)>0.15)&(X[I][:,:,1].min(1)<0.24)
    n=0
    for ys,xs,P,maj in raster(armtri):
        cur=patch[ys,xs]; eff=np.where(cur==255,maj,cur)
        th=theta(P); y=P[:,1]
        # line from (ta,ya) [lateral top] to (tb,yb) [crease]; lateral of it and below it
        yl=np.interp(th,[tb,ta],[yb,ya])
        sel=(eff==5)&(th>=tb)&(y<yl)
        patch[ys[sel],xs[sel]]=7; n+=sel.sum()
    return patch,n
if __name__=='__main__':
    import sys,json
    line=json.loads(sys.argv[1]); out=sys.argv[2]
    p,n=apply(line); Image.fromarray(p).save(out); print('changed texels',n)
