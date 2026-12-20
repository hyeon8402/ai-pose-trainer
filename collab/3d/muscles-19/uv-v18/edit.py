import numpy as np, sys
from PIL import Image
from edit9 import texels, base
from groove import groove
def curve():
    g=groove(); y=np.array([r[0] for r in g]); env=np.array([r[1] for r in g]); zg=np.array([r[2] for r in g]); gap=np.array([r[3] for r in g])
    z=np.where(gap>0.004,zg,np.nan)
    # where the crease is too shallow to find (lower belly), run just outside the old edge
    z=np.where(np.isnan(z)&(y<0.07),env+0.004,z); ok=~np.isnan(z)&(y<=0.215); z=np.interp(y,y[ok],z[ok])
    pad=np.r_[[z[0]]*2,z,[z[-1]]*2]; med=np.array([np.median(pad[i:i+5]) for i in range(len(z))])
    pad=np.r_[[med[0]],med,[med[-1]]]; sm=np.convolve(pad,[.25,.5,.25],'valid')
    k=y<=0.215; return y[k],sm[k]
def apply():
    yy,zb=curve(); ys,xs,P,maj=texels()
    cur=base[ys,xs]; eff=np.where(cur==255,maj,cur); z=np.abs(P[:,2]); y=P[:,1]; new=cur.copy()
    lim=np.interp(y,yy,zb); m=(y>yy[0])&(y<yy[-1])&np.isin(eff,[8,9])&(z<0.075)
    new[m&(z<lim)]=8; new[m&(z>=lim)]=9
    patch=base.copy(); ch=new!=cur; patch[ys[ch],xs[ch]]=new[ch]
    return patch,int(ch.sum()),list(zip(yy.round(3).tolist(),zb.round(4).tolist()))
if __name__=='__main__':
    p,n,e=apply(); Image.fromarray(p).save(sys.argv[1]); print('changed',n); print(e[::3])
