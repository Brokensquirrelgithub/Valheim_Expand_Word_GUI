import {category,readDoc,serialize,setValue} from './files.js'
import {vanilla,key,clamp} from './world.js'

export const baseNames=vanilla.slice(1).map(t=>t[0])
export const isBase=name=>baseNames.some(b=>key(b)===key(name))
export const tokens=value=>String(value??'').split(',').map(s=>s.trim()).filter(Boolean)
export const includesBiome=(row,id)=>!!id&&tokens(row.biome).some(b=>key(b)===key(id))
export const defaultWeather=['Clear','Rain','LightRain','Misty','Thunderstorm','DeepForest Mist','Snow','SnowStorm','Heath clear','SwampRain','Ashrain','Mistlands_clear']
export const types=['vegetation','spawns']
export function readColor(row,kind){
  const value=kind==='map'?row.mapColor??row.colorMap:row.color??row.colorTerrain
  if(value==null)return null
  const channels=typeof value==='string'?tokens(value):[value.r,value.g,value.b,value.a]
  return {
    hex:'#'+[0,1,2].map(i=>Math.round(255*clamp(+channels[i]||0)).toString(16).padStart(2,'0')).join(''),
    a:clamp(finite(channels[3],typeof value==='string'?1:0))
  }
}
export function colorPatch(row,kind,hex,alpha){
  const [objectKey,stringKey]=kind==='map'?['mapColor','colorMap']:['color','colorTerrain']
  const [r,g,b]=hex.slice(1).match(/../g).map(pair=>+(parseInt(pair,16)/255).toFixed(6))
  const a=alpha??readColor(row,kind)?.a??1
  if(row[objectKey]==null&&row[stringKey]!=null)return {[stringKey]:[r,g,b,a].join(', ')}
  return {[objectKey]:{...row[objectKey],r,g,b,a}}
}

// Cache plain rows, never the mutable YAML document. Each transaction edits a new AST.
export function catalog(files,cache=new Map()){
  const entries=[],defs=[],weather=new Set(defaultWeather),life={vegetation:[],spawns:[]}
  for(const file of Object.keys(files).sort()){
    const c=category(file)
    if(cache.get(file)?.source!==files[file])cache.set(file,{source:files[file],rows:readDoc(files[file]).toJS()})
    cache.get(file).rows.forEach((row,index)=>{
      const entry={file,index,row,c}
      entries.push(entry)
      if(c==='biomes')defs.push(entry)
      if(c==='environments'&&row.name)weather.add(row.name)
      if(types.includes(c))life[c].push(entry)
    })
  }
  return {entries,defs,weather:[...weather].sort(),life,custom:defs.filter(d=>!isBase(d.row.biome))}
}

export function issuesFor(data,world){
  const issues=[],known=new Set(baseNames.map(key)),seen=new Set()
  function issue(e,message,level='error',mapOnly=false){
    issues.push({file:e?.file,index:e?.index,message,level,mapOnly})
  }
  for(const e of data.defs){
    const r=e.row,id=key(r.biome||'')
    if(!id||id==='none'||/[,:\r\n]/.test(id))issue(e,'Invalid biome ID.')
    if(seen.has(id))issue(e,'Duplicate definition for '+r.biome+'.')
    known.add(id);seen.add(id)
    if(!isBase(id)){
      if(!String(r.name??'').trim())issue(e,r.biome+' needs a display name.')
      if(!String(r.terrain??'').trim())issue(e,r.biome+' needs a base terrain.')
    }
    if(r.environments!=null){
      if(!Array.isArray(r.environments))issue(e,'Weather must be a list.')
      else{
        let total=0
        for(const env of r.environments){
          const weight=Number(env?.weight??1)
          if(!String(env?.environment??'').trim()||!Number.isFinite(weight)||weight<0)issue(e,'Check weather names and weights in '+r.biome+'.')
          if(env?.environment&&!data.weather.includes(env.environment))issue(e,'Check weather “'+env.environment+'” in game. It is not in the loaded environments.','note')
          total+=weight
        }
        if(r.environments.length&&total<=0)issue(e,'At least one weather weight must be positive.')
      }
    }
    if([r.altitudeDelta,r.altitudeMultiplier,r.waterDepthMultiplier,r.forestMultiplier,r.minimumAltitude,r.maximumAltitude,r.excessFactor].some(v=>v!=null&&!Number.isFinite(Number(v))))issue(e,'Check terrain and forest numbers.')
    if(Number(r.minimumAltitude??-1000)>Number(r.maximumAltitude??10000))issue(e,'Check the altitude limits.')
  }
  if(data.custom.length>23)issue(null,'More than 23 custom biome definitions.')
  for(const e of data.entries){
    const {row:r,c}=e
    const fields=c==='biomes'?['terrain','nature']:c==='world'?['biome','seed']:['biome']
    for(const field of fields){
      const values=tokens(r[field])
      if(c==='world'&&field==='biome'&&values.length>1)issue(e,'Each world rule must select a single biome.')
      for(const v of values){
        if(known.has(key(v))||/^-?\d+$/.test(v))continue
        if(!['biomes','world'].includes(c)&&['none','all','*'].includes(key(v)))continue
        if(field==='seed')issue(e,`Unknown seed “${v}”. Use an integer or a biome ID.`,'warning')
        else issue(e,`${field} refers to “${v}” without a loaded definition.`,c==='biomes'||c==='world'?'error':'warning')
      }
    }
  }
  if(world?.paint){
    const used=new Uint8Array(256)
    for(let i=0;i<world.paint.length;i++)used[world.paint[i]]=1
    for(let i=10;i<used.length;i++)if(used[i]&&!known.has(key(world.palette[i]?.[0])))issue(null,'Paint uses an undefined biome · '+(world.palette[i]?.[0]||i),'error',true)
    const codes=new Set()
    for(const [i,[name,code]] of world.palette.entries()){
      if(i>=10&&!used[i]&&!known.has(key(name)))continue
      if(codes.has(key(code)))issue(null,'Duplicate Better Continents map code #'+code+' for '+name+'.','error',true)
      codes.add(key(code))
    }
  }
  return issues
}

export function validateDraft(data,entry,r){
  const id=String(r.biome??'').trim()
  if(!id||(!entry||id!==entry.row.biome)&&!/^[A-Za-z][\w-]*$/.test(id))throw Error('Start the ID with a letter and use letters, digits, underscores or hyphens.')
  if(isBase(id)||['none','all'].includes(key(id))||data.defs.some(d=>d!==entry&&key(d.row.biome)===key(id)))throw Error('Choose an unused biome ID.')
  if(!entry&&data.custom.length>=23)throw Error('The 23 custom biome slots are full.')
  if(!String(r.name??'').trim()||!r.terrain)throw Error('Enter a name and choose base terrain.')
  if(!isBase(r.terrain)&&!data.defs.some(d=>d!==entry&&key(d.row.biome)===key(r.terrain)))throw Error('Unknown base terrain.')
  if(r.environments!=null&&!Array.isArray(r.environments))throw Error('Weather must be a list. Check the biome definition.')
  if(r.environments?.length){
    if(r.environments.some(env=>!String(env?.environment??'').trim()||!Number.isFinite(Number(env.weight??1))||env.weight<0))throw Error('Check the weather names and weights.')
    if(!r.environments.some(env=>(env.weight??1)>0))throw Error('Set at least one positive weather weight.')
  }
}

export function transaction(world,data,entry,draft,assignments,additions,rule){
  validateDraft(data,entry,draft)
  const docs=new Map(),id=draft.biome,old=entry?.row.biome
  const renaming=old&&id!==old
  const palette=world.palette.map(t=>[...t])
  if(renaming){
    const slot=palette.findIndex(t=>key(t[0])===key(old))
    const existing=palette.findIndex(t=>key(t[0])===key(id))
    if(existing!==-1&&existing!==slot)throw Error('That ID already has a paint slot. Choose another ID.')
    if(slot!==-1)palette[slot][0]=id
  }
  const doc=file=>{
    if(!docs.has(file))docs.set(file,readDoc(world.files[file]??'[]'))
    return docs.get(file)
  }
  const target=c=>Object.keys(world.files).find(f=>key(f)==='expand_'+c+'.yaml')||
    Object.keys(world.files).sort().find(f=>category(f)===c)||'expand_'+c+'.yaml'
  if(!entry)doc(target('biomes')).add(draft)
  else{
    for(const [prop,v] of Object.entries(draft)){
      if(JSON.stringify(v)!==JSON.stringify(entry.row[prop]))setValue(doc(entry.file),[entry.index,prop],v)
    }
  }
  const removes=[]
  for(const e of data.entries){
    const r=e.row
    if(renaming){
      for(const field of e.c==='biomes'?['terrain','nature']:e.c==='world'?['seed']:[]){
        if(key(r[field]??'')===key(old))setValue(doc(e.file),[e.index,field],id)
      }
    }
    if(e.c==='biomes')continue
    const link=assignments.get(e)
    if(link==null&&(!renaming||!includesBiome(r,old)))continue
    let names=tokens(r.biome)
    if(renaming)names=names.map(v=>key(v)===key(old)?id:v)
    if(link===true&&!names.some(v=>key(v)===key(id)))names.push(id)
    if(link===false)names=names.filter(v=>key(v)!==key(id))
    if(!names.length)removes.push(e)
    else setValue(doc(e.file),[e.index,'biome'],names.join(', '))
  }
  for(const e of removes.reverse())doc(e.file).delete(e.index)
  for(const {type,row} of additions){
    if(!types.includes(type)||!row.prefab?.trim())throw Error('Provide a prefab ID.')
    doc(target(type)).add({...row,biome:id})
  }
  if(rule){
    const file=Object.keys(world.files).filter(f=>category(f)==='world').sort()[0]||target('world')
    const d=doc(file)
    d.contents.items.unshift(d.createNode({biome:id,...rule}))
  }
  const files={...world.files}
  for(const [file,d] of docs){
    files[file]=serialize(d)
    readDoc(files[file])
  }
  return {files,palette}
}

// Display colours and BC transport codes are intentionally independent.
export function biomeStyles(definitions,palette){
  const defs=new Map(definitions.map(r=>[key(r.biome),r]))
  return palette.map(([name,code,display],id)=>{
    const row=defs.get(key(name))??{}
    const map=readColor(row,'map'),terrain=readColor(row,'terrain')
    const base=vanilla.find(t=>key(t[0])===key(row.terrain))||vanilla[id]
    const tint=terrain?terrain.hex.slice(1):base?.[2]??display
    return {
      map:map?.hex.slice(1)??display,terrain:tint,base:base?.[0]??name,custom:id>=10&&!!row.biome,
      delta:finite(row.altitudeDelta,0),scale:finite(row.altitudeMultiplier,1),
      depth:finite(row.waterDepthMultiplier,1),forest:finite(row.forestMultiplier,1),
      low:finite(row.minimumAltitude,-1000),high:finite(row.maximumAltitude,10000),excess:finite(row.excessFactor,.5)
    }
  })
}
const finite=(value,fallback)=>value!=null&&Number.isFinite(+value)?+value:fallback
