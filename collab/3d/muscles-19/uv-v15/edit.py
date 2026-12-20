import numpy as np, sys
from PIL import Image
from edit import X,U,I,ids,raster
base=np.array(Image.open('/home/claude/ai-pose-trainer/web/models/muscle-patch.png'))
fx,fz=np.load('legaxis.npy')
# inner calf (medial head): front edge as angle around the shin (0 front, -90 inner, ±180 back) over height y
EDGE=[(-.220,-128),(-.232,-104),(-.246,-84),(-.262,-68),(-.28,-58),(-.30,-54),(-.32,-60),(-.335,-72),(-.35,-90),(-.362,-112),(-.374,-140)]
BOTTOM=[(-175,-.329),(-167,-.333),(-162,-.336),(-152,-.343),(-142,-.349),(-134,-.352),(-122,-.352),(-109,-.349),(-40,-.349)]
BACK=[(-.374,-140),(-.355,-152),(-.335,-162),(-.22,-162)]
def apply(edge=EDGE):
    e=np.array(sorted(edge)); patch=base.copy(); n=0
    tri=(np.abs(X[I][:,:,2]).min(1)>0.03)&(X[I][:,:,1].max(1)>-0.38)&(X[I][:,:,1].min(1)<-0.21)
    for ys,xs,P,maj in raster(tri):
        cur=patch[ys,xs]; eff=np.where(cur==255,maj,cur); y=P[:,1]
        th=np.degrees(np.arctan2(np.abs(P[:,2])-np.polyval(fz,y),P[:,0]-np.polyval(fx,y)))
        tf=np.interp(y,e[:,0],e[:,1])
        bk=np.array(sorted(BACK)); tb=np.interp(y,bk[:,0],bk[:,1])
        m=(y>e[0,0])&(y<e[-1,0])&(th<tf)&(th>tb)&np.isin(eff,[0,19])
        new=cur.copy(); new[m]=19
        # bottom: only the bulge (user's line, 15:23) — nothing below it on the inner side
        bt=np.array(BOTTOM); yb=np.interp(th,bt[:,0],bt[:,1])
        cut=(th>-175)&(th<-40)&(y<yb)&(np.where(new==255,maj,new)==19)
        new[cut]=0
        ch=new!=cur; patch[ys[ch],xs[ch]]=new[ch]; n+=ch.sum()
    return patch,n
if __name__=='__main__':
    p,n=apply(); Image.fromarray(p).save(sys.argv[1]); print('changed',n)
