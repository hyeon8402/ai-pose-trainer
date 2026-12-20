import numpy as np, sys
from PIL import Image
from edit import X,U,I,ids,theta,raster,fx,fz
base=np.array(Image.open('/tmp/arm/v15.png'))  # v15
# arm, second pass (user's lines on the arm-only views, 15:44 inner and 15:51 front).
# theta around the arm: 0 front, +90 outer, -90 inner (toward the body), ±180 back; y = height.
APEX=(24,.210)
# biceps lower edge: from the apex down the front to the tip at the inner elbow, then up the inner side
E=[(-88,.156),(-85,.151),(-82,.148),(-72,.144),(-48,.143),(-41,.147),(-35,.150),(-26,.156),(-15,.164),(-9,.171),(0,.179),(8,.188),(15,.197),APEX]
# biceps inner limit: against the triceps low down (R), against the torso higher up (B) — nothing past it turns biceps
R=[(.156,-88),(.165,-93),(.177,-88),(.19,-84),(.204,-83),(.206,-80),(.21,-72),(.215,-67),(.219,-55),(.225,-48),(.231,-44),(.236,-42)]
TORSO_FROM=.204   # above this height the surface past R belongs to the torso (lats, obliques): left as it was
D=[APEX,(35,.189)]
TRI_BOTTOM=.158
def apply(band=0.02):
    patch=base.copy(); n=0
    r=np.hypot(X[:,0]-np.polyval(fx,X[:,1]),np.abs(X[:,2])-np.polyval(fz,X[:,1]))
    v=(np.abs(X[:,2])>0.097)&(X[:,1]>0.12)&(X[:,1]<0.24)&((r<0.058)|np.isin(ids,[5,6,7]))
    tri=v[I].all(1); Rr=np.array(R); Ee=np.array(E)
    # the arm is fused to the torso up here. On the inner side the arm's own skin faces the body
    # (normal toward -|z|); a surface facing away from the body there is the torso's flank: leave it alone.
    a,b,c=X[I[:,0]],X[I[:,1]],X[I[:,2]]; fn=np.cross(b-a,c-a); fn/=np.linalg.norm(fn,axis=1,keepdims=True)+1e-12
    cen=(a+b+c)/3; out_z=fn[:,2]*np.sign(cen[:,2]); thc=theta(cen)
    torso=(out_z>0.1)&(thc<-25)&(thc>-155)
    global N_TORSO; N_TORSO=int((tri&torso).sum()); tri&=~torso
    for ys,xs,P,maj in raster(tri):
        cur=patch[ys,xs]; eff=np.where(cur==255,maj,cur); th=theta(P); y=P[:,1]; new=cur.copy()
        thR=np.interp(y,Rr[:,0],Rr[:,1]); yE=np.interp(th,Ee[:,0],Ee[:,1])
        zone=(y>.13)&(y<.236)
        inner=zone&(th>thR)&(th<=-9)&(th>=-93)
        arm_ids=np.isin(eff,[5,6,7,12,13,4,9])
        new[inner&(y>=yE)&arm_ids]=5
        new[inner&(y<yE)&arm_ids&(y>.13)]=7
        front=zone&(th>-9)&(th<=APEX[0])&np.isin(eff,[5,7])
        new[front&(y<yE)&((eff==5)|(np.abs(y-yE)<band))]=7
        new[front&(y>=yE)&(eff==7)&(np.abs(y-yE)<band)]=5
        yD=np.interp(th,[D[0][0],D[1][0]],[D[0][1],D[1][1]])
        out=zone&(th>APEX[0])&(th<=D[1][0])&np.isin(eff,[5,6,7])
        new[out&(y<yD)&(np.abs(y-yD)<band)]=7
        new[out&(y>=yD)&(eff==7)&(np.abs(y-yD)<band)]=6
        past=zone&(th<=thR)&(th>-175)&(y<TORSO_FROM)&np.isin(eff,[12,13,4,5,9])
        new[past&(y>=TRI_BOTTOM)]=6; new[past&(y<TRI_BOTTOM)]=7
        ch=new!=cur; patch[ys[ch],xs[ch]]=new[ch]; n+=ch.sum()
    return patch,n
if __name__=='__main__':
    p,n=apply(); Image.fromarray(p).save(sys.argv[1]); print('changed',n,'torso triangles left alone',N_TORSO)
