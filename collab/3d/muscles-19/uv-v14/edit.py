import numpy as np, sys
from PIL import Image
import edit
from edit import X,U,I,ids,raster
base=np.array(Image.open('/home/claude/ai-pose-trainer/web/models/muscle-patch.png'))
# glute lower edge (gluteal fold) as height y over the sideways coordinate |z|, from the user's curve (12-20 15:05)
CURVE=[(.028,-.054),(.040,-.053),(.051,-.051),(.061,-.049),(.070,-.046),(.076,-.043),(.080,-.041),(.083,-.039),(.085,-.035),(.086,-.031),(.087,-.027),(.0885,-.021)]
def apply(curve=CURVE,band=0.03):
    patch=base.copy(); c=np.array(curve); n=0
    tri=np.isin(ids[I],[14,16]).any(1)&(X[I][:,:,1].max(1)>-0.09)&(X[I][:,:,1].min(1)<0.0)
    for ys,xs,P,maj in raster(tri):
        cur=patch[ys,xs]; eff=np.where(cur==255,maj,cur); z=np.abs(P[:,2]); y=P[:,1]; new=cur.copy()
        yc=np.interp(z,c[:,0],c[:,1]); m=np.isin(eff,[14,16])&(P[:,0]<-0.01)&(z>=c[0,0])&(z<=c[-1,0])&(np.abs(y-yc)<band)
        new[m&(y>=yc)]=14; new[m&(y<yc)]=16
        ch=new!=cur; patch[ys[ch],xs[ch]]=new[ch]; n+=ch.sum()
    return patch,n
if __name__=='__main__':
    p,n=apply(); Image.fromarray(p).save(sys.argv[1]); print('changed',n)
