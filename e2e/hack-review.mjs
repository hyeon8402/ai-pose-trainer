export function rail(points) {
  const avg = xs => xs.reduce((a,b)=>a+b,0)/xs.length;
  const X=avg(points.map(p=>p[1])), Y=avg(points.map(p=>p[2]));
  let xx=0,xy=0,yy=0;
  for (const [,x,y] of points) {
    xx+=(x-X)**2; xy+=(x-X)*(y-Y); yy+=(y-Y)**2;
  }
  const a=Math.atan2(2*xy,xx-yy)/2;
  const q=points.map(([,x,y])=>
    ((x-X)*Math.cos(a)+(y-Y)*Math.sin(a))*Math.sign(Math.sin(a)||1));
  const s=q.map((v,i)=>avg(q.slice(Math.max(0,i-3),i+4)));
  const sorted=[...s].sort((a,b)=>a-b);
  const pct=p=>sorted[Math.floor(p*(s.length-1))];
  const range=pct(.95)-pct(.05);
  if (!(range>0)) return [];
  const reps=[];
  let down=true, lo=0, hi=0;
  for(let i=1;i<s.length;i++){
    if(down){
      if(s[i]<s[lo]) lo=i;
      if(s[i]-s[lo]>.65*range){hi=i;down=false;}
    } else {
      if(s[i]>s[hi]) hi=i;
      if(s[hi]-s[i]>.65*range){
        const cross=p=>{let j=hi+1;while(j<i && s[hi]-s[j]<p*range) j++; return points[j][0];};
        const dt=cross(.65)-cross(.15);
        reps.push({bottom:points[hi][0],returnAt:points[i][0],pxSec:dt > 0 ? 0.5*range/dt : null});
        lo=i;down=true;
      }
    }
  }
  return reps;
}
import fs from "node:fs";
import zlib from "node:zlib";
import {LandmarkFilter} from "../web/js/filter.js";
import {HackSquatCounter} from "../web/js/exercises.js";
for(const model of ["heavy","full"]){
  const frames=JSON.parse(zlib.gunzipSync(fs.readFileSync(
    "e2e/42060hack_"+model+"_landmarks.json.gz")));
  for(const mode of ["base","right","plus8","minus15"]){
    const f=new LandmarkFilter(), c=new HackSquatCounter();
    const sides=c._visibleSides.bind(c), smooth=c._smooth.bind(c);
    if(mode==="right") c._visibleSides=lm=>sides(lm).filter(s=>s.side[1]===24);
    c._smooth=x=>smooth(x+({plus8:8,minus15:-15}[mode]??0));
    const pts=[]; let j=0,both=0;
    for(let i=0;i<=Math.floor(frames.at(-1).t*30);i++){
      const t=i/30;
      while(j+1<frames.length && Math.abs(frames[j+1].t-t)<=Math.abs(frames[j].t-t)) j++;
      const fr=frames[j];
      const lm=f.apply(fr.l?fr.l.map(([x,y,z,v],k)=>[1080*x,620*y,v,...fr.w[k]]):null,100+t);
      if(lm && sides(lm).length===2) both++;
      if(lm && lm[24][2]>=0.4) pts.push([t,lm[24][0],lm[24][1]]);
      c.update(lm,100+t);
    }
    c.finish(100+frames.at(-1).t);
    console.log(model,mode,c.count,both,pts.length);
    if(mode==="base") console.table(rail(pts));
  }
}
