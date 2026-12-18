import {LandmarkFilter} from '../web/js/filter.js';
const frame=(x)=>{const lm=Array.from({length:33},()=>[0,0,0]);lm[11]=[x,0,1];lm[12]=[100,0,1];lm[23]=[0,100,1];return lm};
for(const profile of [null,{bones:{"11-23":{median:1}}}]){
let f=new LandmarkFilter({pick:true,smooth:false,profile});
for(let i=0;i<160;i++){
let l=frame(i<10?0:200);
if(profile)l=l.map(([x,y,v])=>[x,y,v,x/100,y/100,0]);
const out=f.apply(l,i/30);
if([10,40,110,159].includes(i)) console.log(!!profile,i,out[11][2],out[23][2],f.reasons);
}}
