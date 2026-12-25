import {categories,category,readDoc,serialize,setValue,validName} from './files.js'
import {key} from './world.js'
import {spawnError} from './spawns.js'
import {zones,zoneName} from './forest.js'
import {$,esc,pretty,icon,swatch,node,button,dialog,download} from './ui.js'

const altitude={minAltitude:-1000,maxAltitude:10000}
const distance={minDistance:0,maxDistance:1}
const common={prefab:'',enabled:true,biome:'Meadows',...altitude,minTilt:0,maxTilt:35}
const base={
  world:{biome:'Meadows',...altitude,...distance,amount:1,stretch:1,seed:'',minSector:0,maxSector:1,centerX:0,centerY:0,
    sizeX:1,sizeY:1,rotation:0,wiggleDistance:true,wiggleSector:true,wiggleRectangle:true,wiggleDistanceWidth:100,wiggleDistanceLength:20,
    wiggleSectorWidth:.01,wiggleSectorLength:500,wiggleRectangleWidth:100,wiggleRectangleLength:500,boiling:false,snow:false,territory:'',altBiome:''},
  biomes:{biome:'',name:'',terrain:'Meadows',nature:'Meadows',altitudeMultiplier:1,altitudeDelta:0,waterDepthMultiplier:1,
    forestMultiplier:1,environments:[{environment:'Clear',weight:1}],mapColor:{r:.5,g:.6,b:.4},paint:'grass',mapColorMultiplier:1},
  spawns:{...common,name:'',maxSpawned:1,spawnChance:100,spawnInterval:100,minLevel:1,maxLevel:1,minDistance:0,maxDistance:0,
    spawnAtDay:true,spawnAtNight:true,requiredGlobalKey:'',requiredEnvironments:'',groupSizeMin:1,groupSizeMax:1,groupRadius:3,spawnDistance:10,inForest:true,outsideForest:true},
  locations:{prefab:'',enabled:true,biome:'Meadows',...altitude,minDistance:0,maxDistance:0,quantity:1,prioritized:false,unique:false,centerFirst:false,biomeArea:'',altBiome:'',dungeon:'',discoverLabel:'',
    minTerrainDelta:0,maxTerrainDelta:10,exteriorRadius:0,inForest:false,forestTresholdMin:0,forestTresholdMax:1,
    minDistanceFromSimilar:0,maxDistanceFromSimilar:0,group:'',groupMax:'',groups:'',awayFrom:'',closeTo:'',randomSeed:false},
  vegetation:{...common,min:1,max:1,forcePlacement:false,scaleMin:1,scaleMax:1,scaleUniform:true,randTilt:0,chanceToUseGroundTilt:0,biomeArea:'',inForest:false,forestTresholdMin:0,forestTresholdMax:1},
  clutter:{...common,amount:80,instanced:false,onCleared:false,onUncleared:true,scaleMin:1,scaleMax:1,terrainTilt:false,snapToWater:false},
  environments:{name:'',particles:'Clear',isDefault:false,isWet:false,isFreezing:false,isFreezingAtNight:false,isCold:false,isColdAtNight:false,alwaysDark:false,snowBuildup:0,windMin:0,windMax:1}
}
const templates={
  world:{biome:'BlackForest',minAltitude:5,maxAltitude:45,minDistance:0,maxDistance:.4},
  biomes:{biome:'Highlands',name:'Highlands',terrain:'Meadows',environments:[{environment:'Clear',weight:1}]},
  spawns:{prefab:'Boar',biome:'Meadows',enabled:true,spawnChance:100,maxSpawned:2,spawnInterval:120},
  vegetation:{prefab:'Birch1',biome:'Meadows',enabled:true,min:1,max:3},
  clutter:{prefab:'Grass',biome:'Meadows',enabled:true,amount:80},
  locations:{prefab:'Dolmen01',biome:'Meadows',enabled:true,quantity:1},
  environments:{name:'NewWeather',particles:'Clear',isWet:false}
}
export function validate(c,r){
  const required=c==='biomes'?'biome':c==='environments'?'name':'prefab'
  if(c==='world'){
    if(![r.biome,r.territory,r.altBiome].some(v=>String(v??'').trim()))return 'Choose a biome, territory or alternative biome.'
    if(r.amount<0||r.amount>1)return 'Amount must be between 0 and 1.'
    if(r.stretch<=0||r.sizeX<=0||r.sizeY<=0||r.wiggleSectorLength<=0||r.wiggleRectangleLength<=0)return 'Sizes, stretch and wiggle lengths must be positive.'
    if(r.minDistance<0||r.maxDistance<0||((r.maxDistance??1)<1 && (r.minDistance??0)>=r.maxDistance))return 'Check the distance range.'
  }else if(!String(r[required]??'').trim())return pretty(required)+' is required.'
  if(r.minAltitude!=null&&r.maxAltitude!=null&&Number(r.minAltitude)>=Number(r.maxAltitude))return 'Minimum altitude must be below maximum.'
  if(c==='spawns'&&spawnError(r))return spawnError(r)
  if(c==='vegetation'&&r.inForest&&(r.forestTresholdMin??0)>(r.forestTresholdMax??1))return 'Minimum forest factor exceeds maximum.'
  for(const k of ['Level','Tilt','']){
    if(k===''&&c==='vegetation'&&r.max<1)continue
    if(Number(r['min'+k])>Number(r['max'+k]))return 'Check minimum and maximum '+(k.toLowerCase()||'amount')+'.'
  }
  for(const [k,v] of Object.entries(r)){
    if(typeof base[c][k]==='number'&&v!==null&&!Number.isFinite(Number(v))&&!['scaleMin','scaleMax'].includes(k))return pretty(k)+' needs a number.'
  }
  return ''
}

const units=(k,c)=>/(Altitude|TerrainDelta|DistanceFromSimilar|exteriorRadius)$/.test(k)?' (m)':/^(minDistance|maxDistance|centerX|centerY|sizeX|sizeY)$/.test(k)?(c==='spawns'?' (m)':' (× radius)'):
  k.endsWith('Sector')&&k!=='wiggleSector'?' (turns)':k==='spawnChance'?' (%)':k==='spawnInterval'?' (seconds)':k==='rotation'?' (°)':''
const options=(list,v)=>list.map(k=>`<option ${k===v?'selected':''}>${esc(k)}</option>`).join('')
const sliders={
  amount:[0,1,.01],minAltitude:[-60,400,1],maxAltitude:[-60,400,1],
  minDistance:[0,1.6,.01],maxDistance:[0,1.6,.01],centerX:[-1,1,.01],centerY:[-1,1,.01],
  minSector:[-1,1,.01],maxSector:[0,2,.01],rotation:[-180,180,1],stretch:[.05,5,.05]
}

export class Editor {
  constructor(getWorld,replace,open,changeSeed){
    Object.assign(this,{getWorld,replace,open,changeSeed})
    this.reset()
  }
  reset(){
    this.file={world:'expand_world.yaml',data:'expand_biomes.yaml'}
    this.index=-1;this.search='';this.filter='';this.limit=60
  }
  render(rules){
    const world=this.getWorld(),panel=$('panel')
    const slot=rules?'world':'data'
    let choices=Object.keys(world.files).filter(f=>(category(f)==='world')===rules).sort()
    if(!rules)for(const c of categories.slice(1))if(!choices.some(f=>category(f)===c))choices.push('expand_'+c+'.yaml')
    if(!choices.length)choices=['expand_world.yaml']
    const file=this.file[slot]=choices.includes(this.file[slot])?this.file[slot]:choices[0]
    const c=category(file),text=world.files[file]??'[]'
    const select=f=>{this.file[slot]=f;this.index=-1;this.search='';this.filter='';this.limit=60;this.render(rules)}
    panel.innerHTML=`<div class="block">
      <div class="row"><h2>${rules?'Biome rules':'Expand World'}</h2><div class="row">
      <button id="importFile" class="small" title="Import files">${icon('FolderOpen')}</button>
      <button id="newFile" class="small" title="Create split file">${icon('FilePlus2')}</button></div></div>
      <p>${rules?'First match wins. Click the map to edit the matching rule. Fractional amounts are estimates.':'Choose a file and edit its entries. New files start with an example you can change.'}</p>
      ${rules?'<details><summary>Preview seed</summary><input id="noiseSeed" maxlength="64" aria-label="Preview seed" value="'+esc(world.settings.seed)+'"><p>Changes estimated biome patches. This does not reproduce a Valheim seed.</p></details>':''}
      <div class="stack"><select aria-label="YAML file" id="fileChoice">${options(choices,file)}</select>
      <div class="row"><button id="newRow" class="outline full">${icon('Plus')} Add ${rules?'rule':'entry'}</button>
      <button id="raw" title="Preview and download YAML">${icon('FileCode2')}</button></div>
      <div class="row"><input id="search" placeholder="Search entries" value="${esc(this.search)}" aria-label="Search entries">
      <select id="filter" aria-label="Filter by biome"><option value="">All biomes</option>${options(world.palette.slice(1).map(t=>t[0]),this.filter)}</select></div>
      <small id="count"></small></div></div>
      <div id="rows" class="block"></div>
      <datalist id="biomes">${options(world.palette.slice(1).map(t=>t[0]))}</datalist>`
    $('fileChoice').onchange=e=>select(e.target.value)
    if(rules)$('noiseSeed').onchange=e=>this.changeSeed(e.target.value)
    $('importFile').onclick=this.open
    $('newFile').onclick=()=>dialog('New split file',`<p>Keep related entries together in their own file.</p><input id="newName" value="expand_${c}_custom.yaml">`,()=>{
      const f=$('newName').value.trim()
      if(!validName(f)||category(f)!==c||choices.some(x=>key(x)===key(f)))throw Error('Use a unique expand_'+c+'_name.yaml file name.')
      this.replace(f,'[]\n');select(f)
    },'Create')
    $('raw').onclick=()=>{
      const current=world.files[file]??'[]'
      dialog(file,`<pre>${esc(current)}</pre>`,()=>download(file,current),'Download YAML')
    }
    let doc
    try{doc=readDoc(text)}catch(e){
      $('rows').textContent=e.message;$('rows').classList.add('error');$('newRow').disabled=true;return
    }
    const save=(index,refresh=true)=>{
      this.index=index
      const source=serialize(doc)
      this.replace(file,source)
      if(refresh)this.render(rules)
    }
    $('newRow').onclick=()=>{
      const pos=rules?0:doc.contents.items.length
      doc.contents.items.splice(pos,0,doc.createNode(templates[c]))
      this.search='';this.filter='';this.limit=Math.max(this.limit,pos+1)
      save(pos)
      $('activeEntry')?.scrollIntoView({block:'nearest'})
    }
    const list=()=>{
      const root=$('rows');root.replaceChildren()
      const rows=doc.toJS()
      let hits=0
      rows.forEach((r,i)=>{
        if(this.search&&!key(JSON.stringify(r)).includes(key(this.search)))return
        if(this.filter&&!key(r.biome).split(',').some(x=>x.trim()===key(this.filter)))return
        if(++hits>this.limit)return
        const title=r.prefab||r.name||r.biome||r.territory||r.altBiome||'Untitled'
        const color=world.styles[world.palette.findIndex(t=>key(t[0])===key(r.biome))]?.map
        const sub=rules?
          [r.minAltitude!=null||r.maxAltitude!=null?`${r.minAltitude??'−∞'} to ${r.maxAltitude??'∞'} m`:'',
          r.minDistance||r.maxDistance?`${r.minDistance??0}–${r.maxDistance??1} R`:'',
          r.amount!=null?'Amount '+r.amount:''].filter(Boolean).join(' · ')||'All remaining terrain':
          r.biome!==title?r.biome:''
        const active=i===this.index
        const row=button(`<span class="index">${String(i+1).padStart(2,'0')}</span>${color?swatch(color):''}<span class="ellipsis">${esc(title)}<small>${esc(sub)}</small></span><span class="space"></span>${icon(active?'ChevronUp':'ChevronDown')}`,()=>{
          this.index=active?-1:i;list()
          if(!active)$('activeEntry')?.scrollIntoView({block:'nearest'})
        },'entry'+(active?' active':''),title)
        root.append(row)
        if(!active)return
        const box=node('editor stack');box.id='activeEntry';root.append(box)
        const actions=node('row'),items=doc.contents.items
        const move=by=>{items.splice(i+by,0,...items.splice(i,1));save(i+by)}
        const up=button(icon('ChevronUp')+' Up',()=>move(-1),'small')
        const down=button(icon('ChevronDown')+' Down',()=>move(1),'small')
        up.disabled=!i;down.disabled=i===items.length-1
        actions.append(up,down,button(icon('Copy'),()=>{items.splice(i+1,0,items[i].clone());save(i+1)},'','Duplicate'),
          button(icon('Trash2'),()=>{doc.delete(i);save(-1)},'danger','Delete entry'))
        const error=node('error',esc(validate(c,r)))
        box.append(actions,error)
        if(c==='spawns')box.append(button(icon('PawPrint')+' Open spawn controls',()=>this.spawnPreview(file,i),'outline small'))
        if(c==='vegetation'){
          const match=node('stack',`<label class="field">Forest placement<select id="placement"><option value="anywhere">Anywhere</option><option value="inside">Inside forest</option><option value="outside">Outside forest</option><option value="custom">Custom range</option></select></label>`)
          const select=match.querySelector('select')
          select.value=zoneName(r)
          select.onchange=()=>{
            const preset=zones[select.value]??{inForest:true,forestTresholdMin:r.forestTresholdMin??0,forestTresholdMax:r.forestTresholdMax??1}
            for(const [k,v] of Object.entries(preset))setValue(doc,[i,k],v)
            save(i)
          }
          match.append(button(icon('Trees')+' Preview habitat',()=>this.preview(file,i),'outline small'))
          box.append(match)
        }
        const build=(parent,obj,path)=>{
          const seq=Array.isArray(obj)
          for(const [k,v] of Object.entries(obj)){
            const p=[...path,seq?Number(k):k]
            const label=seq?'Item '+(Number(k)+1):pretty(k)+units(k,c)
            const remove=button(icon('X'),e=>{e.preventDefault();doc.deleteIn(p);save(i)},'small','Remove '+label)
            if(v!==null&&typeof v==='object'){
              const d=document.createElement('details')
              d.innerHTML=`<summary>${esc(label)}</summary>`
              const group=node('stack')
              build(group,v,p);group.append(button('Remove '+esc(label),remove.onclick,'small danger'))
              d.append(group);parent.append(d);continue
            }
            const field=node('field',`<span>${esc(label)}</span>`)
            field.firstChild.append(remove)
            const input=document.createElement(typeof v==='string'&&v.includes('\n')?'textarea':'input')
            input.setAttribute('aria-label',label)
            if(typeof v==='boolean'){input.type='checkbox';input.checked=v}
            else {
              if(typeof v==='number'){input.type='number';input.step='any'}
              if(['biome','terrain','nature'].includes(k))input.setAttribute('list','biomes')
              input.value=v??''
            }
            input.onchange=()=>{
              if(typeof v==='number'&&!Number.isFinite(input.valueAsNumber)){input.value=v;return}
              const val=typeof v==='number'?input.valueAsNumber:typeof v==='boolean'?input.checked:input.value
              setValue(doc,p,val)
              const current=doc.getIn([i],true).toJSON()
              if(c==='vegetation')$('placement').value=zoneName(current)
              error.textContent=validate(c,current)
              save(i,false)
              row.querySelector('.ellipsis').textContent=current.prefab||current.name||current.biome||'Untitled'
            }
            if(k.startsWith('forestTreshold'))field.firstChild.firstChild.textContent=k.endsWith('Min')?'Minimum forest factor':'Maximum forest factor'
            field.append(input)
            if(rules&&input.type==='number'&&Object.hasOwn(sliders,k)){
              const slider=document.createElement('input')
              const [min,max,step]=sliders[k]
              Object.assign(slider,{type:'range',min,max,step})
              slider.setAttribute('aria-label','Adjust '+label)
              const sync=()=>{
                slider.value=input.value
                slider.style.setProperty('--value',(slider.valueAsNumber-min)/(max-min)*100+'%')
              }
              sync()
              input.addEventListener('change',sync)
              slider.oninput=()=>{input.value=slider.value;sync()}
              slider.onchange=()=>input.onchange()
              field.append(slider)
            }
            parent.append(field)
          }
          const add=(k,value)=>{
            if(seq)doc.addIn(path,value)
            else setValue(doc,[...path,k],value)
            save(i)
            $('activeEntry')?.querySelectorAll('details').forEach(d=>d.open=true)
          }
          if(seq){
            parent.append(button('+ Add item',()=>add('',obj.at(-1)??(path.at(-1)==='environments'?{environment:'Clear',weight:1}:'')),'small outline'))
          }else{
            const pick=document.createElement('select')
            pick.setAttribute('aria-label','Add field')
            const fields=path.length===1?base[c]:{}
            pick.innerHTML='<option value="">+ Add field</option>'+Object.keys(fields).filter(f=>!Object.hasOwn(obj,f)).map(f=>`<option value="${f}">${pretty(f)}</option>`).join('')+'<option value="*">Custom field…</option>'
            pick.onchange=()=>{
              const f=pick.value;pick.value=''
              if(f==='*')dialog('Add field',`<div class="stack"><input id="prop" placeholder="Field name"><select id="kind"><option>Text</option><option>Number</option><option>Switch</option><option>List</option><option>Object</option></select></div>`,()=>{
                const k=$('prop').value.trim()
                if(!/^[a-zA-Z][\w-]*$/.test(k)||k in obj)throw Error('Choose a unique field name.')
                add(k,['',0,false,[],{}][$('kind').selectedIndex])
              },'Add')
              else if(f)add(f,fields[f])
            }
            parent.append(pick)
          }
        }
        build(box,r,[i])
      })
      $('count').textContent=`${hits} of ${rows.length} ${rules?(rows.length===1?'rule':'rules'):(rows.length===1?'entry':'entries')}`
      if(!hits)root.append(node('hint',rows.length?'No matching entries.':'Add an entry to start this file.'))
      if(hits>this.limit)root.append(button('Show more',()=>{this.limit+=60;list()},'outline full'))
    }
    $('search').oninput=e=>{this.search=e.target.value;this.index=-1;list()}
    $('filter').onchange=e=>{this.filter=e.target.value;this.index=-1;list()}
    list()
  }
}
