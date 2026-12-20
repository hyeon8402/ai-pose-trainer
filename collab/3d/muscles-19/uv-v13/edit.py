import numpy as np, sys, json
from PIL import Image
from edit import X,U,I,ids,base_patch,theta,raster
# the user's lines (12-20 14:39), unprojected onto the model: (theta deg around the arm, height y)
A=[(-10,.213),(-11,.222),(-12,.230),(-11,.237),(-5,.247),(0,.256),(3,.264),(5,.273)]   # side delt | front delt, down to the delt tip
B=[(-10,.213),(-6,.222),(1,.228),(4,.235),(10,.242),(14,.248),(19,.252),(24,.255)]     # delt lower edge
C=24.0                                                                                  # biceps | triceps
APEX=(23.5,.204)
E=[(-100,.163),(-9,.163),(2,.171),(13,.187),APEX]                                       # biceps / forearm
D=[APEX,(35,.189),(45,.180),(56,.172),(70,.164),(82,.156),(100,.146)]                   # triceps / forearm
def f(pts,q,axis=0):
    p=np.array(sorted(pts,key=lambda t:t[axis])); return np.interp(q,p[:,axis],p[:,1-axis])
def apply(band=0.02):
    patch=base_patch.copy()
    tri=np.isin(ids[I],[2,3,5,6,7]).any(1)&(np.abs(X[I][:,:,2]).min(1)>0.09)&(X[I][:,:,1].max(1)>0.12)&(X[I][:,:,1].min(1)<0.28)
    n=0
    for ys,xs,P,maj in raster(tri):
        cur=patch[ys,xs]; eff=np.where(cur==255,maj,cur); th=theta(P); y=P[:,1]; new=cur.copy(); e=eff.copy()
        def put(m,v): new[m]=v; e[m]=v
        # forearm below E (inner side) and D (outer side), one clean edge
        yE=f(E,th); yD=f(D,th); inner=(th>=-100)&(th<=APEX[0]); outer=(th>APEX[0])&(th<=100)
        put(inner&np.isin(e,[5,7])&(y<yE)&((e==5)|(np.abs(y-yE)<band)),7)
        put(inner&(e==7)&(y>=yE)&(np.abs(y-yE)<band),5)
        put(outer&np.isin(e,[5,6,7])&(y<yD)&((e==5)|(np.abs(y-yD)<band)),7)
        put(outer&(e==7)&(y>=yD)&(np.abs(y-yD)<band),6)
        # biceps | triceps: a straight line at theta C from the apex up to the delt
        up=(y>=np.where(th>APEX[0],yD,yE))&(y<.258)
        put(up&(e==5)&(th>C)&(th<70),6)
        put(up&(e==6)&(th<=C)&(th>C-12),5)
        # the delt tip: between line B (lower edge) and line A, down to (-10, .213)
        thA=f(A,y,axis=1); thB=f(B,y,axis=1)
        put((y>=.213)&(y<.256)&(th>thA)&(th<thB)&np.isin(e,[2,3,5,6]),3)
        put((y>=.256)&(y<.275)&(th>thA)&(th<40)&(e==5),3)
        put((y>=.213)&(y<.256)&(th>=thB)&(th<=C)&np.isin(e,[3])&(th-thB<10),5)
        ch=new!=cur; patch[ys[ch],xs[ch]]=new[ch]; n+=ch.sum()
    return patch,n
if __name__=='__main__':
    p,n=apply(); Image.fromarray(p).save(sys.argv[1]); print('changed',n)
