import {compile,probe,hash,key} from './world.js'
import {baseForest,forestAt} from './forest.js'

export const milestones=[
  ['StartTemple','Starting temple','Meadows'],['Eikthyrnir','Eikthyr','Meadows'],
  ['GDKing','The Elder','BlackForest'],['Bonemass','Bonemass','Swamp'],
  ['Dragonqueen','Moder','Mountain'],['GoblinKing','Yagluth','Plains'],
  ['Mistlands_DvergrBossEntrance1','The Queen','Mistlands'],['FaderLocation','Fader','AshLands']
]
const list=v=>String(v??'').split(',').map(key).filter(Boolean)
const traders={vendor_blackforest:'Haldor',hildir_camp:'Hildir',bogwitch_camp:'Bog Witch'}
export function identify(row){
  const prefab=String(row.prefab||''),[name,...suffix]=prefab.split(':'),id=key(name)
  const found=milestones.find(m=>key(m[0])===id)
  const label=(found?.[1]||Object.getOwnPropertyDescriptor(traders,id)?.value||name||'Unnamed')+(suffix.length?' · '+suffix.join(':'):'')
  let type='other'
  if(id==='starttemple'||list(row.iconAlways)[0]==='starttemple')type='start'
  else if(found||/bossaltar|bossentrance/.test(id))type='boss'
  else if(Object.hasOwn(traders,id)||/merchant|trader|vendor/.test(id))type='trader'
  else if(row.dungeon||/crypt|cave|dungeon|trollcave|infestedmine|dvergrtownentrance/.test(id))type='dungeon'
  return {label,type}
}
export const previewRules=milestones.map(([prefab,,biome],i)=>({
  prefab,biome,quantity:i?3:1,minAltitude:i===4?50:0,maxTerrainDelta:24,
  prioritized:true,centerFirst:!i,minDistance:i*.055,maxDistance:i?1:.25
}))

// Preserve individual YAML sources. Only the chosen row for a repeated prefab
// participates in a run, so duplicated files cannot multiply every target count.
export function groupSites(entries,choices=new Map()){
  const groups=new Map()
  for(const e of entries){
    const id=String(e.row.prefab||'').trim()||e.file+'#'+e.index
    if(!groups.has(id))groups.set(id,[])
    groups.get(id).push(e)
  }
  return [...groups].map(([id,rows])=>{
    const chosen=rows.find(e=>e.file+'#'+e.index===choices.get(id))||rows.find(e=>e.row.enabled!==false)||rows[0]
    const variants=new Set(rows.map(e=>JSON.stringify(Object.entries(e.row).sort(([a],[b])=>a.localeCompare(b))))).size
    return {id,rows,chosen,variants,...identify(chosen.row)}
  })
}

function distanceLists(value){
  const clauses=[]
  for(const raw of Array.isArray(value)?value:[value]){
    const names=[],terms=[]
    for(const s of list(raw)){
      if(!Number.isFinite(+s))names.push(s)
      else while(names.length)terms.push([names.shift(),+s])
    }
    if(terms.length)clauses.push(terms)
  }
  return clauses
}
function constraints(row){
  const away=distanceLists(row.awayFrom),close=distanceLists(row.closeTo)
  const id=key(row.prefab)
  if(+row.minDistanceFromSimilar>0)away.push([id,...list(row.group)].map(name=>[name,+row.minDistanceFromSimilar]))
  if(+row.maxDistanceFromSimilar>0)close.push([id,...list(row.groupMax)].map(name=>[name,+row.maxDistanceFromSimilar]))
  return {away,close,names:[...new Set([id,...list(row.group),...list(row.groupMax),...list(row.groups)])]}
}
function rng(seed){
  let x=hash(seed)||1
  return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296}
}
function audit(r){
  if(!String(r.prefab||'').trim())return 'Missing prefab ID.'
  const ranges=[['minAltitude','maxAltitude',-1000,10000],['minTerrainDelta','maxTerrainDelta',0,10]]
  if(r.inForest)ranges.push(['forestTresholdMin','forestTresholdMax',0,1])
  if(+r.maxDistance!==0&&r.maxDistance!=null)ranges.push(['minDistance','maxDistance',0,1])
  for(const [a,b,lo,hi] of ranges){
    if(!(Number(r[a]??lo)<=Number(r[b]??hi)))return `Check ${a} and ${b}. The range is invalid.`
  }
  if(key(r.biome)==='none')return 'Biome None excludes every biome.'
  if(!Number.isInteger(+(r.quantity??0))||r.quantity<0)return 'Quantity must be a nonnegative integer.'
  if(r.minDistance<0||r.maxDistance<0||r.maxTerrainDelta<0)return 'Distances and terrain differences cannot be negative.'
  return ''
}
const scaled=(h,s)=>{
  if(!s)return h
  const a=h*s.scale+s.delta
  return a<0?a*s.depth:a
}

// One stable sample in each 64 m zone, with bounded subsampling on giant worlds.
// Keep the surface in the worker for fast inspection of different rules.
export function surface(w){
  w.lookup=compile(w.rules,w.settings,w.palette,w.styles)
  baseForest(w)
  const R=w.settings.radius,span=R+w.settings.edge,limit=Math.floor(R/64)
  const stride=Math.max(1,Math.ceil(limit/235))
  const points=[],random=rng(w.settings.seed+'|zones')
  const at=(x,z)=>probe(w,.5+x/(2*span),.5-z/(2*span))
  const byBiome=new Map()
  for(let j=-limit;j<=limit;j+=stride)for(let i=-limit;i<=limit;i+=stride){
    const cx=i*64,cz=j*64
    const x=cx+random()*24-12,z=cz+random()*24-12
    const d=Math.hypot(x,z)
    if(d>R)continue
    const {height:h,id}=at(x,z)
    const p={x,z,d,h,id,zone:points.length,cx,cz}
    points.push(p)
    if(!byBiome.has(id))byBiome.set(id,[])
    byBiome.get(id).push(p)
  }
  function edge(p){
    if(p.edge===undefined)p.edge=[[-30,-30],[-30,30],[30,-30],[30,30]].some(([a,b])=>at(p.cx+a,p.cz+b).id!==p.id)
    return p.edge
  }
  const deltas=new Map()
  function delta(p,radius){
    const radiusKey=Math.max(2,Math.min(80,Math.round(radius||10)))
    if(!deltas.has(radiusKey)){
      if(deltas.size>=16)deltas.delete(deltas.keys().next().value)
      deltas.set(radiusKey,new Float32Array(points.length).fill(-1))
    }
    const arr=deltas.get(radiusKey)
    if(arr[p.zone]<0){
      let min=p.h,max=p.h
      for(const [a,b] of [[-1,0],[1,0],[0,-1],[0,1]]){
        const h=at(p.x+a*radiusKey,p.z+b*radiusKey).height
        min=Math.min(min,h);max=Math.max(max,h)
      }
      arr[p.zone]=max-min
    }
    return arr[p.zone]
  }
  function evaluate(r,inspectStage='terrain'){
    const biomes=list(r.biome),areas=list(r.biomeArea)
    const mask=areas.includes('edge')!==areas.includes('median')?areas.includes('edge'):null
    const ids=biomes.map(s=>w.palette.findIndex(t=>key(t[0])===s))
    const all=!ids.length||biomes.some(b=>['all','*'].includes(b))
    const batches=all?[points]:[...new Set(ids)].map(i=>byBiome.get(i)||[])
    const minD=+(r.minDistance??0)*R,maxD=(+r.maxDistance||1)*R
    const limits=w.palette.map((_,i)=>{
      const s=w.settings.scaleLocations?w.styles?.[i]:null
      return [scaled(+(r.minAltitude??-1000),s),scaled(+(r.maxAltitude??10000),s)]
    })
    let biome=0,distance=0,altitude=0,area=0,forest=0,low=Infinity,high=-Infinity
    const eligible=[]
    for(const batch of batches)for(const p of batch){
      biome++
      if(inspectStage==='biome'){eligible.push(p);continue}
      if(p.d<minD||p.d>maxD)continue
      distance++
      if(inspectStage==='distance'){eligible.push(p);continue}
      low=Math.min(low,p.h);high=Math.max(high,p.h)
      if(p.h<limits[p.id][0]||p.h>limits[p.id][1])continue
      altitude++
      if(inspectStage==='altitude'){eligible.push(p);continue}
      if(mask!==null&&edge(p)!==mask)continue
      area++
      if(inspectStage==='area'){eligible.push(p);continue}
      if(r.inForest){
        p.f??=forestAt(w,.5+p.x/(2*span),.5-p.z/(2*span),p.id)
        if(p.f<(r.forestTresholdMin??0)||p.f>(r.forestTresholdMax??1))continue
      }
      forest++
      if(inspectStage==='forest'){eligible.push(p);continue}
      const v=delta(p,+r.exteriorRadius)
      if(v<(r.minTerrainDelta??0)||v>(r.maxTerrainDelta??10))continue
      eligible.push(p)
    }
    const counts={biome,distance,altitude,area,forest,terrain:eligible.length}
    const reason=!biome?'No sampled zone matched the requested biome. Check biome paint and definitions.':
      !distance?'All matching samples lie outside the distance range. Widen the distance band.':
      !altitude?`Matching terrain spans ${low.toFixed(1)} to ${high.toFixed(1)} m. Review the altitude limits.`:
      !area?'No sample passed the biome edge or interior requirement.':
      !forest?'No sample passed the forest factor range. Review forest paint or thresholds.':
      !eligible.length?'No sample passed the local terrain difference limits. Review the grade or footprint.':''
    return {eligible,counts,reason}
  }
  return {points,evaluate,stride}
}

// Compare distinct rows in the same placement slot. Each trial gets the same
// previous placements. Only the selected row reserves zones in the main run.
export function bossVariants(groups){
  return groups.map(g=>{
    if(g.type!=='boss'||g.variants<2)return []
    const signature=r=>JSON.stringify(Object.entries(r).sort(([a],[b])=>a.localeCompare(b)))
    const seen=new Set([signature(g.chosen.row)]),other=[]
    for(const e of g.rows){
      const value=signature(e.row)
      if(!seen.has(value)){seen.add(value);other.push(e.row)}
    }
    return other
  })
}

// A single placement can be an intentional difficulty choice. Distinguish it
// from a failure, and never report a substitute prefab as proof of progression.
export function bossSummary(groups,results){
  return milestones.slice(1).map(([id,name])=>{
    const index=groups.findIndex(g=>key(g.id)===key(id))
    const r=results[index]
    if(!r)return {name,index,state:'unknown',text:'No base rule'}
    const attempts=[{placed:r.pins.length,status:r.status,target:r.target},...(r.alternatives||[])]
    const all=attempts.length,positive=attempts.filter(a=>a.placed>0).length
    const result=(state,text)=>({name,index,state,text,variants:all,positive})
    if(attempts.some(a=>a.status==='unknown'))return result('unknown','Map needed')
    if(!positive){
      if(attempts.every(a=>a.status==='off'))return result('risk','All rules off')
      if(attempts.every(a=>a.status==='invalid'))return result('risk','Invalid rules')
      return result('risk','No placement found')
    }
    if(positive<all)return result('risk',`${all-positive} of ${all} variants failed`)
    if(attempts.some(a=>a.placed<a.target))return result('partial','Below target')
    return result('ok',attempts.some(a=>a.placed===1)?'One site possible':'Target met')
  })
}

export function simulate(w,rows,variants=[]){
  const land=w.missingMap?null:surface(w)
  const taken=new Set(),placed=new Map(),results=[]
  const order=rows.map((r,i)=>i).sort((a,b)=>Number(!!rows[b].prioritized)-Number(!!rows[a].prioritized)||a-b)
  function place(r,taken,placed){
    const requested=+(r.quantity??0),target=r.unique?Math.min(1,requested):requested
    const result={target,requested,pins:[],status:'ok',reason:'',notes:[]}
    const problem=audit(r)
    if(r.enabled===false||!requested&&!problem){
      result.status='off';result.reason=r.enabled===false?'Disabled in this rule.':'Quantity is zero or absent.'
      return result
    }
    if(problem){result.status='invalid';result.reason=problem;return result}
    if(r.altBiome||r.surroundCheckVegetation||r.minVegetation>0||r.maxVegetation<1)
      result.notes.push('Alternative biome and vegetation mask checks are omitted.')
    if(r.randomSeed||w.settings.randomLocations)result.notes.push('Random generation is enabled. In-game results can vary.')
    if(!land){result.status='unknown';result.reason='Load a heightmap to check placement.';return result}
    const {eligible,counts,reason}=land.evaluate(r)
    result.counts=counts
    result.stage=Object.keys(counts).reverse().find(k=>counts[k]>0)
    if(!eligible.length){result.status='empty';result.reason=reason;return result}
    const random=rng(w.settings.seed+'|site|'+r.prefab)
    const {away,close,names}=constraints(r)
    let occupied=0,spacing=0,proximity=0
    if(r.centerFirst)eligible.sort((a,b)=>a.d-b.d)
    const maxTrials=Math.min(eligible.length,r.prioritized?40000:12000)
    for(let i=0;i<maxTrials&&result.pins.length<target;i++){
      const j=r.centerFirst?i:i+Math.floor(random()*(eligible.length-i))
      const p=eligible[j]
      eligible[j]=eligible[i]
      if(taken.has(p.zone)){occupied++;continue}
      const near=([name,d])=>placed.get(name)?.some(q=>(q.x-p.x)**2+(q.z-p.z)**2<=d*d)
      if(away.some(line=>line.some(near))){spacing++;continue}
      if(close.some(line=>!line.some(near))){proximity++;continue}
      taken.add(p.zone)
      for(const name of names){
        if(!placed.has(name))placed.set(name,[])
        placed.get(name).push(p)
      }
      result.pins.push({x:p.x,z:p.z,h:p.h})
    }
    if(result.pins.length<target){
      result.status=result.pins.length?'partial':'failed'
      result.reason=`${maxTrials} candidates tried · ${occupied} occupied · ${spacing} too close · ${proximity} missing a required neighbor.`
      if(maxTrials<eligible.length)result.reason+=' Attempt limit reached.'
    }
    return result
  }
  for(const index of order){
    const other=(variants[index]||[]).map(variant=>{
      const trial=place(variant,new Set(taken),new Map(Array.from(placed,([k,v])=>[k,v.slice()])))
      return {status:trial.status,placed:trial.pins.length,target:trial.target,reason:trial.reason}
    })
    results[index]=place(rows[index],taken,placed)
    if(other.length)results[index].alternatives=other
  }
  return {results,total:land?.points.length??0,stride:land?.stride??1,
    candidates(index){
      if(!land||!results[index]?.stage)return new Float32Array()
      const points=land.evaluate(rows[index],results[index].stage).eligible
      const data=new Float32Array(points.length*3)
      for(let i=0;i<points.length;i++){
        const p=points[i]
        data[i*3]=p.x;data[i*3+1]=p.z;data[i*3+2]=p.h
      }
      return data
    }}
}
