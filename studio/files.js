import {parseDocument,Document,isMap,isSeq,isScalar,visit} from 'yaml'
import {encode,decode,convertIndexedToRgb} from 'fast-png'
import {zipSync,unzipSync,strToU8,strFromU8} from 'fflate'
import {defaults,vanilla,raster,key} from './world.js'
import {forestDefaults,forestFields} from './forest.js'
import {applyCurve,linear} from './curves.js'

export const categories=['world','biomes','spawns','locations','vegetation','clutter','environments']
export const category=f=>categories.find(c=>key(f).startsWith('expand_'+c))
export const validName=f=>/^expand_[^\\/:*?"<>|]+\.yaml$/i.test(f)&&category(f)
export function readDoc(text){
  const doc=parseDocument(text,{prettyErrors:true})
  if(doc.errors.length)throw Error(doc.errors[0].message)
  if(!doc.contents)doc.contents=doc.createNode([])
  if(!isSeq(doc.contents)||!doc.contents.items.every(n=>isMap(n))) throw Error('Expected a list of entries, each with named fields.')
  doc.toJS({maxAliasCount:100})
  return doc
}
export const serialize=doc=>doc.toString({lineWidth:0,indentSeq:false})
export const fromRows=rows=>serialize(new Document(rows))
// Only a review dialog can opt in to repairing repeated keys. The default parser
// remains strict so importing or reopening a file can never silently drop a value.
export function duplicates(text) {
  const doc=parseDocument(text,{uniqueKeys:false})
  if(doc.errors.length)throw Error(doc.errors[0].message)
  const groups=[]
  visit(doc,{Map(_,map){
    const found=new Map()
    for(const pair of map.items){
      if(!isScalar(pair.key))continue
      const k=pair.key.value
      if(!found.has(k))found.set(k,[])
      found.get(k).push(pair)
    }
    for(const [k,pairs] of found)if(pairs.length>1){
      const values=pairs.map(p=>({
        line:text.slice(0,p.key.range[0]).split('\n').length,
        label:JSON.stringify(p.value?.toJSON()).slice(0,100)
      }))
      groups.push({k,values,keep:index=>{
        map.items=map.items.filter(pair=>!pairs.includes(pair)||pair===pairs[index])
      }})
    }
  }})
  return {groups,resolve(choices){
    groups.forEach((g,i)=>{
      if(!g.values[choices[i]])throw Error('Choose a value for every repeated field.')
      g.keep(choices[i])
    })
    const result=serialize(doc)
    readDoc(result)
    return result
  }}
}
export function setValue(doc,path,value){
  const old=doc.getIn(path,true)
  if(isScalar(old) && (value===null||typeof value!=='object'))old.value=value
  else doc.setIn(path,value)
}

export function png(bytes){
  if(bytes.length<29)throw Error('Incomplete PNG.')
  const hdr=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  const n=hdr.getUint32(16)
  if(n!==hdr.getUint32(20))throw Error('Better Continents requires a square image. Crop or pad the PNG first.')
  if(n<2||n>8192)throw Error('Choose a square PNG between 2 and 8192 pixels wide.')
  const img=decode(bytes,{checkCrc:true})
  if(img.palette){
    const data=convertIndexedToRgb(img)
    return {...img,data,depth:8,channels:data.length/(n*n)}
  }
  return img
}
export function readHeight(bytes,name){
  const {width:size,depth,data,channels:c}=png(bytes)
  if(depth!==8&&depth!==16)throw Error('Use an 8 or 16 bit PNG.')
  const pixels=new Uint16Array(size*size)
  for(let i=0,j=0;i<pixels.length;i++,j+=c){
    const grey=c<3?data[j]:data[j]*.2126+data[j+1]*.7152+data[j+2]*.0722
    pixels[i]=Math.round(grey*(depth===8?257:1))
  }
  return {size,depth,pixels,name}
}
export const heightPNG=map=>encode({width:map.size,height:map.size,channels:1,depth:16,data:map.pixels})
export function sourceMap(bytes,name,curve=linear()){
  const originalMap=readHeight(bytes,name)
  return {originalMap,originalPNG:bytes,map:applyCurve(originalMap,curve),curve}
}
export function biomePNG(ids,n,palette){
  const rgb=palette.map(t=>parseInt(t[1],16))
  const data=new Uint8Array(n*n*4)
  for(let i=0;i<ids.length;i++){
    const c=rgb[ids[i]]
    data[i*4]=c>>16;data[i*4+1]=c>>8;data[i*4+2]=c;data[i*4+3]=255
  }
  return encode({width:n,height:n,channels:4,depth:8,data})
}
export function readPaint(bytes,n,palette){
  const {width,depth,data,channels:c}=png(bytes)
  if(width!==n||c<3||depth!==8)throw Error('Use an RGB or RGBA biome PNG the same size as the heightmap.')
  const colors=new Map(palette.map((t,i)=>[parseInt(t[1],16),i]))
  const ids=new Uint8Array(n*n)
  for(let i=0;i<n*n;i++){
    const code=data[i*c]*65536+data[i*c+1]*256+data[i*c+2]
    if(!colors.has(code))throw Error('Unknown biome colour #'+code.toString(16).padStart(6,'0')+'. Use exact palette colours, without smoothing.')
    ids[i]=colors.get(code)
  }
  return ids
}
export function config(s,old=false,dir=''){
  const forest={...forestDefaults,...s}
  return `[00 BetterContinents.${old?'Global':'Debug'}]
Enabled = true
${old?'':'Directory = '+dir+'\n\n[01 BetterContinents.Global]\n'}World Size = ${s.radius}
Edge Size = ${s.edge}
Sea Level Adjustment = ${s.sea}
Ocean Channels = false
Ashlands Gap = false
Deep North Gap = false
Rivers = false
Mountains Allowed At Center = true
Map Edge Drop-off = true
${old?'\n[01 BetterContinents.Project]\nDirectory = '+dir+'\n':''}
[02 BetterContinents.Heightmap]
Heightmap Amount = ${s.amount}
Heightmap Blend = ${s.blend}
Heightmap Add = ${s.add}
Heightmap Mask = ${s.mask}
Heightmap Override All = true
Heightmap Alpha = false

[${old?'06':'04'} BetterContinents.Forest]
${Object.entries(forestFields).map(([k,label])=>label+' = '+forest[k]).join('\n')}

[${old?'10':'07'} BetterContinents.Misc]
SelectedPreset = From Config
`
}
export function pack(world,mode,old=false,dir='',forProfile=false){
  const {name,settings,map,paint,palette,files}=world
  const entries={}
  const project=mode==='project'
  if(project){
    entries['worldsmith.json']=strToU8(JSON.stringify({version:2,name,settings,palette,file:map.name,curve:world.curve??linear(),missingMap:!!world.missingMap,sourceStamp:world.sourceStamp,spawnFormat:world.spawnFormat}))
    entries['paint.png']=encode({width:map.size,height:map.size,channels:1,depth:8,data:paint})
  }
  for(const [f,text] of Object.entries(files)){
    if(!validName(f))throw Error('Invalid YAML file name.')
    entries[(project?'yaml/':'BepInEx/config/expand_world/')+f]=strToU8(text)
  }
  if(project||forProfile&&mode!=='yaml'&&world.originalMap&&world.originalMap!==map){
    entries['source/heightmap.png']=world.originalPNG??heightPNG(world.originalMap??map)
    if(!project)entries['source/curve.json']=strToU8(JSON.stringify({curve:world.curve,name:world.originalMap.name}))
  }
  if(!project&&mode!=='yaml')entries['maps/heightmap.png']=heightPNG(map)
  if(mode!=='yaml'&&world.forest)entries['maps/forestmap.png']=heightPNG(world.forest)
  if(!project&&mode!=='yaml'){
    const baked=mode==='bake'
    if(baked){
      const ids=raster(world,map.size,true)
      entries['maps/biomemap.png']=biomePNG(ids,map.size,palette)
      const used=new Set(ids)
      entries['maps/biomemap.txt']=strToU8(palette.filter((_,i)=>i<10||used.has(i)).map(t=>t[0]+': '+t[1]).join('\n'))
    }
    entries['BepInEx/config/BetterContinents.cfg']=strToU8(config(settings,old,dir))
    entries['SETUP.txt']=strToU8(`${name} | Better Continents ${old?'0.7.29':'0.7.31'} + Expand World Data
Use a fresh test profile. Back up existing files before merging settings.
1. Extract maps to a dedicated folder. Set Better Continents Directory to its absolute path in the supplied cfg${dir?' (check the prefilled path)':''}.
2. Copy BetterContinents.cfg and the desired expand_world files into BepInEx/config.
3. ${baked?'The complete biome map contains the preview rules and brush strokes. Disable World data in expand_world_data.cfg so another biome generator does not replace it. Keep expand_world*.yaml for editing. Enable Biome data for custom biomes and verify custom identifiers in game.':'Enable World data in expand_world_data.cfg. Leave biomemap.png out of this folder. The game computes random biome boundaries, so fractional rules can differ.'}
4. Enable the data categories you use. Choose From Config when creating a NEW world.
Preview assumes default water height, no extra terrain modifiers or noise. Forest inputs and vegetation markers are estimates. Locations, weather and zone blending are not simulated.
`)
  }
  return zipSync(entries,{level:1})
}
export function unpack(bytes){
  let total=0
  const parts=unzipSync(bytes,{filter:f=>{
    if(!['worldsmith.json','paint.png','source/heightmap.png','maps/heightmap.png','maps/forestmap.png'].includes(f.name)&&!(f.name.startsWith('yaml/')&&validName(f.name.slice(5))))return false
    total+=f.originalSize
    if(total>384*1024**2)throw Error('Project exceeds the import limit.')
    return true
  }})
  if(!parts['worldsmith.json'])throw Error('Open a Worldsmith project ZIP saved with Save project.')
  const {version,name,settings,palette,file,sourceStamp,missingMap,curve,spawnFormat}=JSON.parse(strFromU8(parts['worldsmith.json']))
  const bad=()=>{throw Error('Invalid Worldsmith project.')}
  if(![1,2].includes(version)||typeof name!=='string'||typeof file!=='string'||!Array.isArray(palette)||palette.length>255||
     !palette.every(t=>typeof t[0]==='string'&&!/[:\r\n]/.test(t[0])&&[t[1],t[2]].every(c=>/^[0-9a-f]{6}$/i.test(c)))||
     JSON.stringify(palette.slice(0,10))!==JSON.stringify(vanilla))bad()
  for(const k in defaults)if(k==='seed'?typeof settings[k]!=='string':!Number.isFinite(settings[k]))bad()
  if(settings.radius<=0||settings.edge<10)bad()
  const source=sourceMap(parts[version===1?'maps/heightmap.png':'source/heightmap.png'],file,version===1?linear():curve)
  const {map}=source
  const p=png(parts['paint.png'])
  if(p.width!==map.size||p.channels!==1||p.depth!==8||p.data.some(v=>v>=palette.length))bad()
  const files={}
  for(const [f,data] of Object.entries(parts))if(f.startsWith('yaml/'))files[f.slice(5)]=strFromU8(data)
  const forest=parts['maps/forestmap.png']?readHeight(parts['maps/forestmap.png'],'forestmap.png'):null
  return {name,settings,palette,...source,paint:p.data,files,forest,sourceStamp,missingMap:!!missingMap,
    spawnFormat:['data','spawns'].includes(spawnFormat)?spawnFormat:undefined}
}
