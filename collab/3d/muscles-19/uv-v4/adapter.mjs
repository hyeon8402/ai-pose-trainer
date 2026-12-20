// bytes = decoded grayscale pixels, row zero at v=0. UV after GLB texture transform.
export function patchTexture(T,bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length!==4096**2) throw Error('patch size')
  const map=new T.DataTexture(bytes,4096,4096,T.RedFormat,T.UnsignedByteType)
  map.flipY=false
  map.generateMipmaps=false
  map.minFilter=map.magFilter=T.NearestFilter
  map.needsUpdate=true
  return map
}
export function pick(bytes,u,v,base){
  const index=x=>Math.min(4095,Math.max(0,Math.floor(x*4096)))
  const id=bytes[index(v)*4096+index(u)]
  return id===255?base:id
}
export const fragment=`
uniform sampler2D patchMap;
uniform vec4 tintById[20];
vec4 patchedTint(vec2 uv0, vec4 baseTint){
  int id=int(floor(texture2D(patchMap,uv0).r*255.0+0.5));
  if(id>19) return baseTint;
  return tintById[id];
}`
