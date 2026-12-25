import {key,compile,probe,clamp} from './world.js'
import {baseForest,forestAt} from './forest.js'
import {tokens} from './biomes.js'

export const spawnDefaults={
  enabled:true,spawnInterval:0,spawnChance:100,maxSpawned:1,spawnDistance:10,
  groupSizeMin:1,groupSizeMax:1,groupRadius:3,minLevel:1,maxLevel:1,
  levelUpMinCenterDistance:0,overrideLevelupChance:-1,
  spawnAtDay:true,spawnAtNight:true,inForest:true,outsideForest:true,
  inLava:false,outsideLava:true,canSpawnCloseToPlayer:false,insidePlayerBase:false,huntPlayer:false,
  spawnRadiusMin:0,spawnRadiusMax:0,minTilt:0,maxTilt:35,maxAltitude:10000,
  minOceanDepth:0,maxOceanDepth:0,minDistance:0,maxDistance:0,biomeArea:''
}
export const newSpawn=(prefab,biome)=>({prefab,biome,enabled:true,spawnChance:100,maxSpawned:2,spawnInterval:120})
export function effective(row){
  const r={...spawnDefaults,...row}
  if(r.minAltitude==null||+r.minAltitude===-10000)r.minAltitude=r.maxAltitude>0?0:-1000
  return r
}
export const integers=['minLevel','maxLevel','groupSizeMin','groupSizeMax','maxSpawned']
export function spawnError(row){
  const r=effective(row)
  for(const k of integers){
    const min=k.startsWith('group')?1:0
    if(!Number.isInteger(+r[k])||r[k]<min)return k+' must be a whole number of at least '+min+'.'
  }
  if(r.spawnChance<0||r.spawnChance>100)return 'Spawn chance must be between 0 and 100.'
  if(r.overrideLevelupChance!==-1&&(r.overrideLevelupChance<0||r.overrideLevelupChance>100))return 'Use −1 or a level-up chance from 0 to 100%.'
  if(r.spawnInterval<0||r.spawnDistance<0||r.groupRadius<0)return 'Intervals, spacing and group radius must be non-negative.'
  if(r.groupSizeMin>r.groupSizeMax)return 'Minimum group size exceeds maximum.'
  if(r.maxLevel>0&&r.minLevel>r.maxLevel)return 'Minimum level exceeds maximum.'
  if(r.minTilt>r.maxTilt)return 'Minimum slope exceeds maximum.'
  if(row.minAltitude!=null&&r.minAltitude>=r.maxAltitude)return 'Check minimum and maximum altitude.'
  if(r.maxDistance>0&&r.minDistance>r.maxDistance)return 'Check distance from center.'
  if(r.spawnRadiusMax>0&&!r.canSpawnCloseToPlayer&&r.spawnRadiusMin>r.spawnRadiusMax)return 'Check player distance.'
  if(r.maxOceanDepth>0&&r.minOceanDepth>r.maxOceanDepth)return 'Check ocean depth.'
  return ''
}
export const rowsOf=v=>(Array.isArray(v)?v:[v]).map(s=>String(s??'').trim()).filter(Boolean)
function satisfied(value,test){
  const rows=rowsOf(value)
  return rows.length>0&&rows.every(row=>tokens(row).some(test))
}
function keyPair(s){
  const [,name,count]=key(s).match(/^(.+?)\s+(\d+)$/)||[]
  return [name??key(s),count==null?null:Number(count)]
}
export function blockers(row,preview={}){
  const r=effective(row),why=[]
  const problem=spawnError(row)
  if(problem)why.push(problem)
  if(!r.enabled)why.push('Rule disabled')
  if(!r.maxSpawned)why.push('Spawn cap is zero')
  if(!r.spawnChance)why.push('Chance is zero')
  if(!r.spawnAtDay&&!r.spawnAtNight)why.push('Both day and night excluded')
  else if(preview.time==='day'&&!r.spawnAtDay)why.push('Daytime excluded')
  else if(preview.time==='night'&&!r.spawnAtNight)why.push('Nighttime excluded')
  if(!r.inForest&&!r.outsideForest)why.push('All forest settings excluded')
  if(!r.inLava&&!r.outsideLava)why.push('All lava settings excluded')
  if(preview.weather){
    const active=w=>key(w)===key(preview.weather)
    if(rowsOf(r.requiredEnvironments).length&&!satisfied(r.requiredEnvironments,active))why.push('Weather requirement unmet')
    if(satisfied(r.forbiddenEnvironments,active))why.push('Weather excluded')
  }
  if(preview.testKeys){
    const keys=new Map(tokens(preview.keys).map(keyPair))
    const active=k=>{
      const [name,n]=keyPair(k)
      return keys.has(name)&&(n==null||keys.get(name)>=n)
    }
    for(const field of ['requiredGlobalKey','requiredGlobalKeys']){
      if(rowsOf(r[field]).length&&!satisfied(r[field],active))why.push('Required world key missing')
    }
    if(satisfied(r.forbiddenGlobalKeys,active))why.push('Forbidden world key active')
  }
  return why
}

// One physical terrain sample per cell. Display exaggeration never affects slope.
export function sampleTerrain(world,n=512){
  const {settings:s,palette}=world,R=s.radius+s.edge,step=2*R/n
  world.lookup=compile(world.rules,s,palette,world.styles)
  baseForest(world)
  const heights=new Float32Array(n*n),ids=new Uint8Array(n*n),forest=new Uint8Array(n*n)
  const distance=new Float32Array(n*n),tilt=new Float32Array(n*n),edge=new Uint8Array(n*n)
  let total=0,water=0
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=y*n+x,u=(x+.5)/n,v=(y+.5)/n,p=probe(world,u,v)
    heights[i]=p.height;ids[i]=p.id;distance[i]=p.d
    forest[i]=forestAt(world,u,v,p.id)<1.15
    if(p.d<=s.radius){total++;if(p.height<=0)water++}
  }
  // Approximate mixed 64 m zones using the nearest samples to their corners.
  const corner=v=>clamp(Math.round((v+R)/step-.5),0,n-1)
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=y*n+x
    const dx=heights[x===n-1?i:i+1]-heights[x?i-1:i]
    const dy=heights[y===n-1?i:i+n]-heights[y?i-n:i]
    tilt[i]=Math.atan(Math.hypot(dx,dy)/(2*step))*180/Math.PI
    const zx=Math.round(((x+.5)*step-R)/64)*64,zy=Math.round(((y+.5)*step-R)/64)*64
    const l=corner(zx-32),r=corner(zx+32),a=corner(zy-32)*n,b=corner(zy+32)*n
    edge[i]=ids[a+l]!==ids[a+r]||ids[a+l]!==ids[b+l]||ids[a+l]!==ids[b+r]
  }
  return {n,step,total,water,heights,ids,forest,distance,tilt,edge,radius:s.radius,names:palette.map(t=>key(t[0]))}
}
export const reasons=['Outside world','Biome excluded','Outside distance range','Outside altitude range','Forest excluded','Open terrain excluded','Slope excluded','Depth excluded','Biome area excluded','Water excluded','Dry land excluded']
// The renderer treats zero as water. Test both the grid and the actual cursor
// or fragment elevation so a sample on land cannot paint across a coastline.
export function elevationCode(band,h){
  const [low,high,minDepth,maxDepth]=band
  if(h<=0&&low>=0)return 9
  if(h>0&&(high<=0||minDepth>0))return 10
  if(h<low||h>high)return 3
  const depth=Math.max(0,-h)
  return depth<minDepth||(maxDepth>0&&depth>maxDepth)?7:0
}
export function habitat(grid,row){
  const {n,step,total,heights,ids,forest,distance,tilt,edge,radius,names}=grid
  const r=effective(row),biomes=tokens(r.biome).map(key),areas=tokens(r.biomeArea).map(key)
  const allowed=names.map(b=>!biomes.length||biomes.includes('all')||biomes.includes('*')||biomes.includes(b))
  const mixed=!areas.length||areas.includes('edge'),single=!areas.length||areas.includes('median')
  const mask=new Uint8Array(n*n),counts=new Array(reasons.length).fill(0)
  const band=[+r.minAltitude,+r.maxAltitude,+r.minOceanDepth,+r.maxOceanDepth]
  let hits=0
  for(let i=0;i<mask.length;i++){
    const h=heights[i],d=distance[i],excluded=elevationCode(band,h)
    const code=d>radius?0:!allowed[ids[i]]?1:
      d<r.minDistance||(r.maxDistance>0&&d>r.maxDistance)?2:
      excluded?excluded:
      forest[i]&&!r.inForest?4:!forest[i]&&!r.outsideForest?5:
      tilt[i]<r.minTilt||tilt[i]>r.maxTilt?6:
      (edge[i]?!mixed:!single)?8:255
    mask[i]=code
    if(code===255)hits++
    else counts[code]++
  }
  return {mask,n,total,hits,counts,step,band,water:grid.water}
}
