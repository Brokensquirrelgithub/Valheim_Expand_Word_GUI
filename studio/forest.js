import {hash,noise,clamp,sample,key,probe} from './world.js'

export const forestDefaults={forestAmount:.5,forestScale:1,forestAdd:1,forestMultiply:1,allTrees:false}
export const forestFields={forestAmount:'Forest Amount',forestScale:'Forest Scale',forestAdd:'Forestmap Add',forestMultiply:'Forestmap Multiply',allTrees:'Forest Factor Overrides All Trees'}
const low=.145071,high=1.850145
const override=new Set(['FirTree','Pinetree_01','SwampTree2_darkland','SwampTree1','SwampTree2','FirTree_small','FirTree_small_dead','HugeRoot1','SwampTree2_log','FirTree_oldLog','vertical_web','horizontal_web','tunnel_web'])

// A cached estimate of the normalized vanilla input. Keep generation noise separate
// from BC's deterministic map operation so a mask can also be imported losslessly.
export function baseForest(world){
  const s=world.settings,R=s.radius+s.edge
  const signature=JSON.stringify([s.seed,R,s.forestScale])
  if(world.base?.signature===signature)return world.base
  const size=512,pixels=new Uint16Array(size*size),offset=hash(s.seed)%10000
  const scale=(3-2.8*s.forestScale**((1.25-.726965071031*.5)**6))/250
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const x=(2*i/(size-1)-1)*R*scale+offset,y=(1-2*j/(size-1))*R*scale+offset
    const f=.65*noise(x,y)+.25*noise(x*2.4,y*2.4)+.1*noise(x*6,y*6)
    pixels[j*size+i]=Math.round(clamp(.43+1.6*(f-.465))*65535)
  }
  return world.base={size,pixels,signature}
}
export function factor(n,m,s){
  const density=m==null?n:clamp(n*(1-s.forestMultiply+s.forestMultiply*m)+m*s.forestAdd)
  return clamp(high-(high-low)*density+1-2*s.forestAmount,low,high)
}
export function forestAt(world,u,v,id){
  const f=factor(sample(world.base,u,v),world.forest?sample(world.forest,u,v):null,world.settings)
  return f*(world.styles?.[id??probe(world,u,v).id]?.forest??1)
}
export function neutralMap(world){
  const base=baseForest(world),s=world.settings
  // Initialize the rest of the map to approximately reproduce the unpainted input.
  const size=Math.min(2048,world.map.size),pixels=new Uint16Array(size*size)
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const n=sample(base,i/(size-1),j/(size-1))*s.forestMultiply
    pixels[j*size+i]=Math.round(65535*(n+s.forestAdd? n/(n+s.forestAdd):0))
  }
  return {size,pixels}
}
export const zones={
  anywhere:{inForest:false},
  inside:{inForest:true,forestTresholdMin:0,forestTresholdMax:1.15},
  outside:{inForest:true,forestTresholdMin:1.15,forestTresholdMax:2}
}
export function zoneName(r){
  if(!r.inForest)return 'anywhere'
  if((r.forestTresholdMin??0)===0&&r.forestTresholdMax===1.15)return 'inside'
  if(r.forestTresholdMin===1.15&&r.forestTresholdMax===2)return 'outside'
  return 'custom'
}
export function eligible(r,biome,h,f,s){
  if(!r)return h>0&&f<(biome==='Plains'?.8:1.15)&&!['Mountain','DeepNorth','Ocean','AshLands'].includes(biome)
  if(r.enabled===false||r.max===0||h<(r.minAltitude??0)||h>(r.maxAltitude??10000))return false
  if(r.biome&&!key(r.biome).split(',').some(b=>['all','*',key(biome)].includes(b.trim())))return false
  if(s.allTrees&&override.has(r.prefab))return f<1.15
  return !r.inForest||f>=(r.forestTresholdMin??0)&&f<(r.forestTresholdMax??1)
}

// Fixed, jittered samples indicate habitat, never individual game object positions.
export function markers(world,row,focus=0,previewId=0){
  const coords=[]
  const R=world.settings.radius+world.settings.edge
  let state=hash(world.settings.seed)
  const rand=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296)
  for(let j=0;j<105;j++)for(let i=0;i<105;i++){
    const u=(i+rand())/105,v=(j+rand())/105,chance=rand()
    if(Math.hypot(u-.5,v-.5)>.497)continue
    const {height,id}=probe(world,u,v,previewId)
    if(focus&&id!==focus)continue
    const f=forestAt(world,u,v,id)
    if(!row&&chance>clamp(1.43-f,.22,1))continue
    const biome=(!row&&world.styles?.[id]?.base)||world.palette[id][0]
    if(eligible(row,biome,height,f,world.settings))
      coords.push(2*u-1,Math.max(0,height)/R,2*v-1)
  }
  return new Float32Array(coords)
}
