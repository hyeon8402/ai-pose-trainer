import numpy as np, sys
from PIL import Image
from edit import X,U,I,ids,raster
base=np.array(Image.open('/home/claude/ai-pose-trainer/web/models/muscle-patch.png'))  # v17
def texels():
    tri=np.isin(ids[I],[8,9]).any(1)&(X[I][:,:,0].min(1)>0.02)&(np.abs(X[I][:,:,2]).max(1)<0.085)&(X[I][:,:,1].max(1)>0.0)&(X[I][:,:,1].min(1)<0.24)
    R=raster(tri); return [np.concatenate([r[k] for r in R]) for k in range(4)]
def edge(ys,xs,P,maj):
    eff=np.where(base[ys,xs]==255,maj,base[ys,xs]); z=np.abs(P[:,2]); y=P[:,1]
    yy=np.arange(.02,.226,.005); zz=[]
    for c in yy:
        m=(np.abs(y-c)<.004)&(eff==8); zz.append(np.percentile(z[m],97) if m.sum()>50 else np.nan)
    zz=np.array(zz); ok=~np.isnan(zz); zz=np.interp(yy,yy[ok],zz[ok])
    # smooth: the outer envelope of the abs, without the notches
    k=np.ones(7)/7; pad=np.r_[[zz[0]]*3,zz,[zz[-1]]*3]; sm=np.convolve(pad,k,'valid')
    return yy,np.maximum(sm,zz*0.97)
def apply(band=.014):
    ys,xs,P,maj=texels(); yy,zb=edge(ys,xs,P,maj)
    cur=base[ys,xs]; eff=np.where(cur==255,maj,cur); z=np.abs(P[:,2]); y=P[:,1]; new=cur.copy()
    lim=np.interp(y,yy,zb); m=(y>yy[0])&(y<yy[-1])&np.isin(eff,[8,9])
    new[m&(z<lim)&((eff==9)|(np.abs(z-lim)<band))]=8
    new[m&(z>=lim)&(eff==8)]=9
    patch=base.copy(); ch=new!=cur; patch[ys[ch],xs[ch]]=new[ch]
    return patch,int(ch.sum()),list(zip(yy.round(3).tolist(),zb.round(4).tolist()))
if __name__=='__main__':
    p,n,e=apply(); Image.fromarray(p).save(sys.argv[1]); print('changed',n); print(e[::4])
