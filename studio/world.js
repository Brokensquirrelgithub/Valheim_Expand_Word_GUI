// All heights are metres above water. Image rows run north to south.
export const defaults = {
  radius:10000, edge:500, sea:0.41, amount:2, blend:1, add:0, mask:0,
  relief:4, beach:3, seed:'Midgard', opacity:.82
}
export const starter = [
  {biome:'AshLands', centerY:0.4, minDistance:1.2, maxDistance:1.6, boiling:true},
  {biome:'Ocean', maxAltitude:-26},
  {biome:'DeepNorth', centerY:-0.4, minDistance:1.2, maxDistance:1.6},
  {biome:'Mountain', minAltitude:50},
  {biome:'Swamp', minDistance:0.2,maxDistance:0.6,minAltitude:-20,maxAltitude:20,amount:0.4,wiggleDistance:false},
  {biome:'Mistlands', minDistance:0.6,amount:0.6},
  {biome:'Plains', minDistance:0.3,maxDistance:0.8,amount:0.6},
  {biome:'BlackForest', minDistance:0.06,maxDistance:0.6,amount:0.6},
  {biome:'BlackForest', minDistance:0.5},
  {biome:'Meadows'}
]
// Position in this table is the paint layer ID. Display colours are separate from BC codes.
export const vanilla = [
  ['None','000000','828989'], ['Meadows','00FF00','99b968'],
  ['BlackForest','007F00','326f54'],['Swamp','7F7F00','87864a'],
  ['Mountain','FFFFFF','e7edf1'],['Plains','FFFF00','e8be5e'],
  ['Mistlands','7F7F7F','9a86c4'],['AshLands','FF0000','cb5842'],
  ['DeepNorth','00FFFF','81d3dc'],['Ocean','0000FF','3579ad']
]
export const key = s=>String(s).trim().toLowerCase()
export const clamp = (n,min=0,max=1)=>Math.max(min,Math.min(max,n))
export const lerp = (a,b,t)=>a+(b-a)*t
export function sample(map,u,v) {
  const {size:n,pixels:p}=map
  const x=clamp(u)*(n-1),y=clamp(v)*(n-1),i=Math.floor(x),j=Math.floor(y)
  const a=j*n,b=Math.min(n-1,j+1)*n,k=Math.min(n-1,i+1)
  return lerp(lerp(p[a+i],p[a+k],x-i),lerp(p[b+i],p[b+k],x-i),y-j)/65535
}

// BC 0.7.29–31, V3, Override All, no noise layers, centre mountains permitted.
export function altitude(h,d,s) {
  const base=h*(s.amount*s.blend*(1-s.mask+s.mask*h)+s.add)
  let y=base-0.15+(1-2*s.sea)
  if(d>s.radius){
    y=lerp(y,-0.2,clamp((d-s.radius)/s.edge))
    y=lerp(y,-2,clamp((d-s.radius-s.edge+10)/10))
  }
  return y*200-30
}

export function hash(s) {
  let h=2166136261
  for (const c of s) h=Math.imul(h^c.charCodeAt(0),16777619)
  return h>>>0
}
// Deterministic gradient noise proxy. Unity's random offsets and Perlin implementation
// are not supplied by either mod. This only affects rules with fractional amounts.
function gradient(x,y,u,v) {
  let h=Math.imul(x,0x9e3779b1)^Math.imul(y,0x85ebca77)
  h=Math.imul(h^(h>>>16),0x7feb352d)
  h^=h>>>15
  return ((h&1)?-u:u)+((h&2)?-v:v)
}
function fade(t){return t*t*t*(t*(t*6-15)+10)}
export function noise(x,y){
  const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j
  return 0.465+0.44*lerp(
    lerp(gradient(i,j,u,v),gradient(i+1,j,u-1,v),fade(u)),
    lerp(gradient(i,j+1,u,v-1),gradient(i+1,j+1,u-1,v-1),fade(u)),fade(v))
}
export function paletteFor(rows,definitions,existing=vanilla) {
  const colors=existing.map(t=>[...t])
  for(const r of [...definitions,...rows]){
    const name=String(r.biome||'').trim()
    if(!name || colors.some(t=>key(t[0])===key(name)))continue
    let c=hash(key(name))&0xffffff
    while(colors.some(t=>parseInt(t[1],16)===c)) c=(c+1)&0xffffff
    const hex=c.toString(16).padStart(6,'0')
    colors.push([name,hex,hex])
  }
  return colors
}

// EWD inherits the base terrain's noise offset unless a numeric or named seed overrides it.
// The Unity offsets themselves are estimates. Biomes with no dedicated offset use Swamp.
export function ruleOffset(row,s,palette,styles){
  const seed=String(row.seed??'').trim()
  if(/^[+-]?\d+$/.test(seed))return Number(seed)
  const id=palette.findIndex(t=>key(t[0])===key(row.biome))
  const base=styles?.[id]?.base??row.biome
  const name=key(seed&&palette.some(t=>key(t[0])===key(seed))?seed:base)
  const group=['plains','blackforest','meadows','mistlands','ashlands','deepnorth'].includes(name)?name:'swamp'
  return hash(s.seed+'|'+group)%20000-10000
}
export function compile(rows,s,palette,styles) {
  const R=s.radius
  const rules=rows.map((r,index)=>{
    const id=palette.findIndex(t=>key(t[0])===key(r.biome))
    const rad=(r.rotation||0)*Math.PI/180
    const offset=ruleOffset(r,s,palette,styles)
    const lo=r.minSector??0,hi=r.maxSector??1
    return {
      id,index, x:(r.centerX??0)*R,y:(r.centerY??0)*R,
      min:(r.minDistance??0)*R,max:(r.maxDistance??1)*R,
      low:r.minAltitude??-1000,high:r.maxAltitude??10000,
      from:lo<0?lo+1:lo,to:hi>1?hi-1:hi,
      width:r.wiggleDistanceWidth??(r.wiggleDistance===false?0:100),
      freq:r.wiggleDistanceLength??20,
      arc:r.wiggleSectorWidth??(r.wiggleSector===false?0:0.01),
      period:r.wiggleSectorLength||500,
      box:r.sizeX!=null||r.sizeY!=null,
      w:(r.sizeX??Infinity)*R/2,h:(r.sizeY??Infinity)*R/2,
      wobble:r.wiggleRectangle===false?0:r.wiggleRectangleWidth??100,
      cycle:r.wiggleRectangleLength||500,cos:Math.cos(rad),sin:Math.sin(rad),
      threshold:1-(r.amount??1),scale:1/(r.stretch||1),offset
    }
  }).filter(r=>r.id>0)
  return (x,y,height,d,trace=false)=>{
    if(d>R+s.edge) return trace?-1:9
    const angle=Math.atan2(x,y)
    for(const r of rules){
      if(height<=r.low||height>=r.high)continue
      const a=x-r.x,b=y-r.y,dist=(r.x||r.y)?Math.sqrt(a*a+b*b):d
      const min=r.min>0?r.min+Math.sin(angle*r.freq)*r.width:-0.1
      if(dist<=min||(r.max<R && dist>=r.max))continue
      if(r.box){
        const X=a*r.cos-b*r.sin,Y=a*r.sin+b*r.cos
        if(Math.abs(X)>=r.w+Math.sin(Y/r.cycle)*r.wobble||
           Math.abs(Y)>=r.h+Math.sin(X/r.cycle)*r.wobble)continue
      }
      if(r.from!==0||r.to!==1){
        const f=(angle/(2*Math.PI)+1.5+Math.sin(d/r.period)*r.arc)%1
        if(r.from>r.to?(f<r.from&&f>=r.to):(f<r.from||f>=r.to))continue
      }
      if(r.threshold>0 && (r.threshold>=1||noise((r.offset+x*r.scale)*.001,(r.offset+y*r.scale)*.001)<=r.threshold))continue
      return trace?r.index:r.id
    }
    return trace?-1:9
  }
}
export function modifiedHeight(h,style){
  if(!style)return h
  h=h*style.scale+style.delta
  if(h<0)h*=style.depth
  const sign=style.excess<0?-1:1
  if(h>style.high)h=style.high+sign*(h-style.high)**Math.abs(style.excess)
  if(h<style.low)h=style.low-sign*(style.low-h)**Math.abs(style.excess)
  return h
}
export function probe(world,u,v,previewId=0){
  const {settings:s,map,paint,lookup}=world
  const R=s.radius+s.edge,x=(u*2-1)*R,y=(1-v*2)*R,d=Math.hypot(x,y)
  const baseHeight=altitude(sample(map,u,v),d,s)
  const paintId=paint[Math.round(clamp(v)*(map.size-1))*map.size+Math.round(clamp(u)*(map.size-1))]
  const id=previewId||paintId||lookup(x,y,baseHeight,d)
  return {x,y,d,baseHeight,height:modifiedHeight(baseHeight,world.styles?.[id]),id,painted:!previewId&&!!paintId}
}
export function raster(world,n,includePaint=false){
  const {settings:s,map,paint,lookup}=world, R=s.radius+s.edge
  const ids=new Uint8Array(n*n)
  for(let j=0;j<n;j++){
    const v=j/(n-1),y=(1-2*v)*R
    for(let i=0;i<n;i++){
      const u=i/(n-1),x=(2*u-1)*R,d=Math.sqrt(x*x+y*y)
      const h=n===map.size?map.pixels[j*n+i]/65535:sample(map,u,v)
      ids[j*n+i]=(includePaint && paint[j*n+i])||lookup(x,y,altitude(h,d,s),d)
    }
  }
  return ids
}
