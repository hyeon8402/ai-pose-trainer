import fs from "node:fs"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
import {surface} from "./surface.mjs"
const read=name=>fs.readFileSync(new URL(name,import.meta.url))
const meta=JSON.parse(read("manifest.json")), ids=read("muscles.u8")
const sha=b=>createHash("sha256").update(b).digest("hex")
assert.equal(sha(read(process.argv[2]||"../../../web/models/body.glb")),meta.modelSha256)
assert.equal(sha(ids),meta.maskSha256)
assert.equal(meta.ids.length,20)
const counts=meta.ids.map(()=>0)
for(const i of ids)counts[i]++
assert.deepEqual(counts,meta.counts)
assert(counts.every(n=>n>0))
const mock={BufferAttribute:class {constructor(a){this.array=a}},Color:class {r=1;g=0;b=0}}
const g={attributes:{position:{count:ids.length}},setAttribute(k,v){this[k]=v}}
const api=surface(mock,g,ids,meta)
for(let i=1;i<20;i++){
 const key=meta.ids[i]
 api.update({[key]:{percent:50}},()=>"#ff0000")
 let lit=0
 for(let j=0;j<ids.length;j++)if(g.muscleTint.array[4*j+3]>0){assert.equal(ids[j],i);lit++}
 assert.equal(lit,counts[i])
 const a=ids.indexOf(i),b=ids.indexOf(0)
 assert.equal(api.pick({a,b,c:b},{x:.8,y:.1,z:.1}),key)
}
console.log("OK: GLB + mask SHA256, 19 isolated colors and ID picks")
