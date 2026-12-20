"""Generate AI PT IDs using decoded app GLB vertex coordinates (model units x 1000)."""
import numpy as np
from scipy.sparse import coo_matrix
names='none chest frontDelt sideDelt rearDelt biceps triceps forearms abs obliques traps upperBack lats lowerBack glutes quads hamstrings adductors abductors calves'.split()
def labels(p,t):
 x,y,z=p.T;z=abs(z);h=500-y
 def H(*a):return np.interp(h,a[::2],a[1::2])
 def Z(*a):return np.interp(z,a[::2],a[1::2])
 L=np.zeros(len(x),'u1')
 def setid(i,c):L[c]=i
 arm=z>H(160,78,190,84,225,99,260,99,280,103,320,115,360,120,465,120,550,116,580,135)
 torso=(~arm)&(h>122)&(h<444)
 front=x>H(160,0,220,-8,260,-7,320,-5,390,0,429,9)
 setid(9,torso&front&(h>248)&(h<Z(28,475,47,450,83,416)))
 setid(8,(x>44)&(h>269)&(h<Z(0,485,20,470,45,431))&(z<H(265,30,288,40,350,42,400,42,440,39,485,26)))
 setid(12,torso&~front&(h>200)&(h<Z(10,405,40,409,63,386,87,353)))
 setid(13,torso&~front&(h>Z(0,292,32,343,60,374,89,383))&(h<Z(0,475,40,429,80,416)))
 setid(11,torso&(x<-43)&(h>190)&(h<Z(0,253,65,275,91,268,105,253)))
 setid(10,(x<-10)&(z<H(110,22,133,39,157,69,169,94,194,62,201,50,245,42,309,17,329,0))&(h>114)&(h<328))
 # Pec arc: clavicle, sternum, axillary fold and lower contour
 setid(1,(x>9)&(z>2.4)&(h>Z(0,199,20,191,50,183,70,195,90,230))&(h<Z(0,258,8,272,25,277,55,281,75,276,90,265,99,250))&(z<H(175,0,185,59,200,72,225,88,245,94,260,83,275,62,282,28)))
 setid(7,arm&(h>305)&(h<461))
 upper=arm&(h>=194)&(h<Z(90,315,121,342,140,340,164,335,185,325))
 setid(5,upper&(x>=H(213,-20,243,-22,266,-33,300,-19,327,-5,345,7)))
 setid(6,upper&(x<H(213,-20,243,-22,266,-33,300,-19,327,-5,345,7))&(h>Z(0,231,119,225,155,235,180,260)))
 delt=(z>H(158,80,180,68,196,71,224,94,255,128,271,143))&(h>=163)&(h<Z(64,182,98,225,120,244,141,254,153,243,170,233))&(h<254+.42*x)&(L!=1)
 setid(2,delt)
 setid(3,delt&(x<H(160,-12,200,11,242,7,263,-12)))
 setid(4,delt&(x<H(160,-50,183,-53,209,-56,231,-64,250,-65)))
 setid(4,(L==11)&(h<Z(0,173,51,193,93,206,110,211)))
 # pelvic and thigh contours
 leg=(~arm)&(h>=412)&(h<716)
 setid(15,leg&(h>Z(0,519,16,490,43,458,65,433,90,419))&(x>H(420,25,474,8,520,-14,590,-12,660,-6,707,4))&(h<Z(0,652,44,686,60,699,78,661,91,666,113,691)))
 setid(16,leg&(x<=H(420,25,474,8,520,-14,590,-12,660,-6,707,4))&(h>480)&(h<Z(24,665,46,691,80,700,114,679)))
 setid(17,leg&(h>509)&(h<663)&(z<H(450,30,495,42,540,43,578,44,625,35,665,27))&(x<Z(0,57,25,58,48,16))&(x>-32))
 setid(18,leg&(z>H(412,84,449,57,485,65,542,91,580,110))&(h<Z(60,478,85,516,102,548,120,531))&(x<39)&(x>-51))
 setid(14,leg&(x<-9)&(h>Z(0,462,18,436,53,420,80,421,100,455))&(h<Z(0,537,27,550,53,548,74,532,88,510,105,490))&(x<Z(0,-18,39,-9,66,-19,85,-35,110,-60)))
 setid(19,(h>706)&(h<Z(36,825,61,860,86,898,105,865,139,854))&(x<H(701,-2,740,9,784,12,833,4,890,-9)))
 # Weld split UV seams for label smoothing only. Keep original delivery order.
 pts,inv=np.unique(np.round(p,3),axis=0,return_inverse=True);inv=inv.ravel()
 tri=inv[t];a=tri.ravel();b=tri[:,[1,2,0]].ravel()
 W=coo_matrix((1/(1+np.linalg.norm(pts[a]-pts[b],axis=1)),(a,b)),shape=(len(pts),len(pts))).tocsr()
 W=W+W.T
 v=np.zeros((len(pts),20),'f');np.add.at(v,(inv,L),1);v/=v.sum(1)[:,None]
 base=v.copy()
 for _ in range(6):v=.16*base+.84*(W@v)/np.maximum(W.sum(1).A,1e-8)
 # Remove isolated patches on the welded surface by propagating adjacent labels.
 from scipy.sparse.csgraph import connected_components
 Q=v.argmax(1)
 for step in range(4):
  drop=np.zeros(len(pts),bool)
  for i in range(20):
   k=Q==i
   if not k.any():continue
   _,component=connected_components(W[k][:,k],directed=False)
   sizes=np.bincount(component)
   drop[k]=sizes[component]<(45 if i==0 else 220)
  if not drop.any():break
  for _ in range(80):
   weights=W@(np.eye(20,dtype='f')[Q]*(~drop[:,None]))
   change=drop&(weights.max(1)>0)
   if not change.any():break
   Q[change]=weights[change].argmax(1);drop[change]=False
 return Q[inv].astype('u1')
