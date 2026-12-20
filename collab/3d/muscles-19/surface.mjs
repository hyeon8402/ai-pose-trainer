// Reference adapter for the fixed body.glb. Supply the same Three bundle as body3d.js.
export function surface(T, geometry, ids, meta) {
  const n = geometry.attributes.position.count
  if (ids.length !== n || n !== meta.vertexCount || ids.some(i => i>=meta.ids.length)) throw Error("muscle mask mismatch")
  const rgba = new Float32Array(4*n)
  const attr = new T.BufferAttribute(rgba,4)
  geometry.setAttribute("muscleTint",attr)
  function update(fatigue, fatigueColor, selected=null) {
    const palette=meta.ids.map((name,i)=>{
      const v=Number(fatigue[name]?.percent)
      if (!i) return [0,0,0,0]
      if (selected===name) return [1,1,1,.65]
      if (!Number.isFinite(v)||v<5) return [0,0,0,0]
      const c=new T.Color(fatigueColor(v))
      return [c.r,c.g,c.b,.82]
    })
    for(let j=0;j<n;j++)rgba.set(palette[ids[j]],j*4)
    attr.needsUpdate=true
  }
  function pick(face, bary) {
    const a=ids[face.a],b=ids[face.b],c=ids[face.c]
    const votes=new Float32Array(meta.ids.length)
    votes[a]+=bary.x
    votes[b]+=bary.y
    votes[c]+=bary.z
    const id=votes.indexOf(Math.max(...votes))
    return id && votes[id]>.5 ? meta.ids[id] : null
  }
  return {update,pick}
}
// Add the tint as a varying, in linear color. Do not combine with the previous projection.
export function shaderHook(shader) {
  if (!shader.vertexShader.includes("#include <begin_vertex>") ||
      !shader.fragmentShader.includes("#include <map_fragment>")) throw Error("unsupported shader")
  shader.vertexShader="attribute vec4 muscleTint; varying vec4 vTint;\n"+shader.vertexShader.replace(
    "#include <begin_vertex>", "#include <begin_vertex>\nvTint = vec4(muscleTint.rgb*muscleTint.a,muscleTint.a);")
  shader.fragmentShader="varying vec4 vTint;\n"+shader.fragmentShader.replace("#include <map_fragment>",`
    #include <map_fragment>
    {
      float lum=dot(diffuseColor.rgb,vec3(0.299,0.587,0.114));
      diffuseColor.rgb=diffuseColor.rgb*(1.0-vTint.a)+vTint.rgb*(0.45+1.1*lum);
    }`)
}
