import {$,esc,icon,button,node,dialog,toast,swatch} from './ui.js'
import {key,clamp} from './world.js'
import {tokens,baseNames} from './biomes.js'
import {readDoc,serialize,setValue,category} from './files.js'
import {effective,integers,newSpawn,rowsOf,blockers,reasons,elevationCode} from './spawns.js'

const opts=values=>values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('')
const unique=values=>[...new Set(values.filter(Boolean))].sort()
const ruleId=e=>e.file+'#'+e.index
const bool=(id,label,checked)=>`<label class="check"><input id="${id}" type="checkbox" ${checked?'checked':''}>${label}</label>`
const group=(id,title,body)=>`<details id="${id}"><summary>${title}</summary><div class="stack">${body}</div></details>`
const list=(id,values)=>`<datalist id="${id}">${opts(values)}</datalist>`
const globalKeys=['defeated_eikthyr','defeated_gdking','defeated_bonemass','defeated_dragon','defeated_goblinking','defeated_queen']
const keyFields=['requiredGlobalKey','requiredGlobalKeys','forbiddenGlobalKeys']
const weatherFields=['requiredEnvironments','forbiddenEnvironments']

export class SpawnPanel{
  constructor(actions){Object.assign(this,actions);this.reset()}
  reset(){
    this.leave()
    this.entry=null
    this.select('',-1)
    this.preview={time:'',weather:'',testKeys:false,keys:''}
    this.shade=true
    this.opened=new Set()
  }
  select(file,index){
    this.selected=ruleId({file,index})
    this.search=''
  }
  leave(){
    this.worker?.terminate()
    this.worker=null
    this.request=0
    this.result=null
    if(this.view.spawnMask)this.view.setSpawnMask(null)
  }
  render(){
    const data=this.data(),world=this.getWorld(),panel=$('panel')
    this.entries=data.life.spawns
    this.files=Object.keys(world.files).filter(f=>category(f)==='spawns').sort()
    this.biomes=unique([...baseNames,...world.palette.slice(1).map(t=>t[0]),...data.defs.map(e=>e.row.biome)])
    const names=fields=>this.entries.flatMap(e=>fields.flatMap(k=>tokens(e.row[k])))
    const keys=unique([...globalKeys,...names(keyFields)])
    const weather=unique([...data.weather,...names(weatherFields)])
    const profile=this.profile(),plugin=profile?.spawns,flag=profile?.flags?.['Spawn data']
    const inferred=this.entries.some(e=>'requiredGlobalKey' in e.row)&&!this.entries.some(e=>'requiredGlobalKeys' in e.row)
    this.detected=plugin?.state==='installed'||(flag==null&&inferred)?'spawns':'data'
    this.standalone=(world.spawnFormat||this.detected)==='spawns'
    const head=node('block stack spBox',`<div class="row"><h2>Spawns</h2><button id="spNew" class="outline small">${icon('Plus')} New rule</button></div>
      ${list('spNames',unique(['Boar','Deer','Wolf','Troll','Greyling','Greydwarf',...this.entries.map(e=>e.row.prefab)]))}
      ${list('spKeys',keys)}${list('spWeather',weather)}`)
    panel.replaceChildren(head)
    $('spNew').onclick=()=>this.create()
    if(plugin?.state==='installed')head.append(node('hint','Expand World Spawns · '+esc(plugin.version||'installed')))
    if(profile&&plugin?.state!=='installed'&&flag==null)head.append(node('siteNote','No active Expand World Spawns plugin or Spawn data setting detected. Verify mod support before applying.'))
    if(plugin?.state!=='installed'&&['off','false','0'].includes(key(flag)))head.append(node('siteNote','Spawn data is off in this profile. Enable it in Expand World Data to use these rules.'))
    if(plugin?.state==='installed'&&['on','true','1'].includes(key(flag)))head.append(node('siteNote','Both spawn systems appear enabled. Check which mod loads these rules.'))
    if(!this.entries.length){
      this.entry=null
      this.leave()
      head.append(node('stack',`<p>No spawn rules loaded. Open a profile with spawn data or create a rule to preview where a creature could appear.</p>
        <small>New rules go into ${esc(this.files[0]||'expand_spawns.yaml')}. Load any existing spawn files first so you keep their entries.</small>`))
      head.append(button(icon('FolderOpen')+' Open files',()=>this.open(),'outline'))
      return
    }
    head.insertAdjacentHTML('beforeend',`<input type="search" id="spSearch" placeholder="Find creature, biome or file" aria-label="Find spawn rule" value="${esc(this.search)}">
      <div class="row"><small id="spCount"></small><button class="small" id="spSource">${icon('FileCode2')} YAML</button></div>
      <select id="spRule" aria-label="Spawn rule"></select><small id="spPath"></small>`)
    $('spSearch').oninput=e=>{this.search=e.target.value;this.filter()}
    $('spRule').onchange=e=>{this.selected=e.target.value;this.choose()}
    $('spSource').onclick=()=>this.jump(this.entry)
    panel.append(node('spBox'))
    panel.lastChild.id='spDetail'
    this.filter()
  }
  filter(){
    const words=key(this.search).split(/\s+/)
    this.filtered=this.entries.filter(({file,row:r})=>{
      const value=key([file,r.name,r.prefab,r.biome].join(' '))
      return words.every(w=>value.includes(w))
    })
    $('spCount').textContent=`${this.filtered.length} of ${this.entries.length} rules`
    const select=$('spRule')
    select.replaceChildren(...this.filtered.map(e=>new Option(this.label(e),ruleId(e))))
    select.value=this.selected
    if(select.selectedIndex<0&&this.filtered.length)select.selectedIndex=0
    this.choose()
  }
  label({row:r,file,index}){
    const source=file.replace(/^expand_spawns_?/i,'').replace(/\.yaml$/i,'')
    const name=r.name&&key(r.name)!==key(r.prefab)?r.name:r.biome||'All biomes'
    return `${r.enabled===false?'Off · ':''}${r.prefab||'?'} · ${name} · ${source} #${index+1}`
  }
  choose(){
    const e=this.entry=this.filtered.find(entry=>ruleId(entry)===$('spRule').value)
    $('spSource').disabled=!e
    $('spRule').hidden=!e
    $('spPath').textContent=e?`${e.file} · row ${e.index+1}`:'No matches. Try a shorter search.'
    $('spDetail').replaceChildren()
    if(!e){this.leave();return}
    this.selected=ruleId(e)
    this.form(e.row)
    this.update()
  }
  create(){
    const files=this.files.length?this.files:['expand_spawns.yaml']
    dialog('New spawn rule',`<div class="stack">
      <label class="field">Creature prefab<input id="spAddName" list="spNames" value="Boar"></label>
      <label class="field">Starting biome<select id="spAddBiome">${opts(this.biomes)}</select></label>
      <label class="field">Spawn file<select id="spAddFile">${opts(files)}</select></label>
      <small>Starts enabled with a 100% chance every 120 seconds and a cap of 2. You can change these settings next.</small></div>`,()=>{
      const file=$('spAddFile').value,prefab=$('spAddName').value.trim()
      if(!prefab)throw Error('Enter a prefab ID.')
      const doc=readDoc(this.getWorld().files[file]??'')
      if(!doc.contents.items.length)doc.contents.flow=false
      doc.add(newSpawn(prefab,$('spAddBiome').value))
      this.save(doc,file,doc.contents.items.length-1)
    },'Create rule')
    $('spAddBiome').value='Meadows'
    if(files.includes(this.entry?.file))$('spAddFile').value=this.entry.file
  }
  save(doc,file,index){
    this.replaceFile(file,serialize(doc))
    this.select(file,index)
    this.render()
    $('panel').scrollTop=0
  }
  edit(field,value){
    const {file,index,row}=this.entry,doc=readDoc(this.getWorld().files[file])
    if(value===undefined)doc.deleteIn([index,field])
    else setValue(doc,[index,field],value)
    this.replaceFile(file,serialize(doc))
    this.entry.row={...row,[field]:value}
    if(value===undefined)delete this.entry.row[field]
    $('spRule').selectedOptions[0].textContent=this.label(this.entry)
    if(/^(biome|biomeArea|inForest|outsideForest|(min|max)(Altitude|Tilt|OceanDepth|Distance))$/.test(field))this.update()
    else this.display()
  }
  form(row){
    const r=effective(row),p=this.preview,detail=$('spDetail')
    const num=(k,title,min=0,max='')=>`<label class="field">${title}<input type="number" id="sp-${k}" data-sp="${k}" min="${min}" max="${max}" step="${integers.includes(k)?1:'any'}" value="${esc(r[k])}"></label>`
    const pair=(a,b)=>`<div class="fields">${a}${b}</div>`
    const check=(k,title)=>bool('sp-'+k,title,r[k]).replace('<input',`<input data-sp="${k}"`)
    const bios=tokens(r.biome),byName=new Map([...this.biomes,...bios].map(b=>[key(b),b]))
    const biomeOptions=[...byName.values()].map((b,i)=>{
      const idx=this.getWorld().palette.findIndex(t=>key(t[0])===key(b))
      const color=this.getWorld().styles[idx]?.map||'8d999d'
      return bool('spBio'+i,swatch(color)+esc(b),bios.some(v=>key(v)===key(b)))
    }).join('')
    detail.innerHTML=`<div class="block stack spPreview">
      <div class="row">${bool('spShade','Habitat overlay',this.shade)}<strong id="spArea"></strong></div>
      <div id="spStatus" role="status"></div>
      ${group('spSim','Test time, weather & progress',`
        <small>Preview only. Leave filters off to see all potential habitat.</small>
        ${pair('<label class="field">Time<select id="spTime"><option value="">Any time</option><option value="day">Day</option><option value="night">Night</option></select></label>',
          `<label class="field">Weather<input id="spSky" list="spWeather" placeholder="Any" value="${esc(p.weather)}"></label>`)}
        ${bool('spTest','Check world keys',p.testKeys)}
        <label class="field">Active keys, separated by commas<input id="spActive" list="spKeys" placeholder="None unlocked" value="${esc(p.keys)}"></label>
        <small>Use a key with a number for counters, e.g. killedtroll 10. This tests a single attempt.</small>`)}
    </div>
    <div class="block stack">
      <div class="row">${check('enabled','Enabled')}<button id="spCopy" class="small outline">${icon('Copy')} Duplicate</button><button class="small danger" id="spRemove" title="Delete rule">${icon('Trash2')}</button></div>
      <label class="field">Creature prefab<input id="sp-prefab" data-sp="prefab" list="spNames" required value="${esc(r.prefab)}"></label>
      ${pair(num('spawnChance','Chance per try (%)',0,100),num('spawnInterval','Interval (seconds)'))}
      ${pair(num('maxSpawned','Spawn cap'),num('spawnDistance','Spacing (m)'))}
      ${pair(check('spawnAtDay','Day'),check('spawnAtNight','Night'))}
      ${pair(check('inForest','In forest'),check('outsideForest','Outside forest'))}
    </div>
    <div class="block stack">
      ${group('spBiomes',`Biomes · <span id="spBioLabel">${esc(bios.join(', ')||'All')}</span>`,`<small>Leave all unchecked for any biome.</small><div class="spBiomes">${biomeOptions}</div>
        <label class="field">Biome area<select id="sp-biomeArea" data-sp="biomeArea"><option value="">Any zone</option><option value="median">Single biome</option><option value="edge">Mixed biomes</option></select></label>`)}
      ${group('spGroup','Groups & levels',`
        ${pair(num('groupSizeMin','Group min',1),num('groupSizeMax','Group max',1))}
        ${num('groupRadius','Group radius (m)')}
        ${pair(num('minLevel','Min level',1),num('maxLevel','Max level',1))}
        ${pair(num('overrideLevelupChance','Level-up (%)',-1,100),num('levelUpMinCenterDistance','From center (m)'))}
        <small>Level 1 has no stars. Use −1 for the default level-up chance.</small>`)}
      ${group('spTerrain','Distance, elevation & slope',`
        ${pair(num('minDistance','Min from center (m)'),num('maxDistance','Max from center (m)'))}
        ${pair(num('minAltitude','Min altitude (m)',''),num('maxAltitude','Max altitude (m)',''))}
        ${pair(num('minTilt','Min slope (°)'),num('maxTilt','Max slope (°)'))}
        ${pair(num('minOceanDepth','Min depth (m)'),num('maxOceanDepth','Max depth (m)'))}
        <small>Zero disables a distance or depth limit. Negative altitude is below sea level.</small>
        ${pair(check('inLava','In lava'),check('outsideLava','Outside lava'))}`)}
      ${group('spGates','Weather & world keys',`<label class="field">Spawn format<select id="spFormat">
        <option value="">Automatic · ${this.detected==='spawns'?'Spawns':'Data'}</option>
        <option value="spawns">Expand World Spawns</option><option value="data">Expand World Data</option></select></label>
        <small>${this.standalone?'Choose one required key. Separate allowed weather names with commas.':'Separate alternatives with commas. Every row must match. A forbidden match blocks spawning.'} Changing format keeps existing fields.</small><div class="stack" id="spConditions"></div>`)}
      ${group('spPlayer','Player distance & behavior',`
        ${pair(num('spawnRadiusMin','Min radius (m)'),num('spawnRadiusMax','Max radius (m)'))}
        <small>Zero uses the game default for that radius.</small>
        ${check('canSpawnCloseToPlayer','Ignore minimum player distance')}
        ${check('insidePlayerBase','Allow inside player bases')}
        ${check('huntPlayer','Hunt players')}`)}
      <small>Gold marks estimated habitat. Terrain, forest and mixed zones are sampled. Player positions, local population, base protection, lava, objects, nearby locations and events are checked in game.</small>
    </div>`
    const area=$('sp-biomeArea')
    if(r.biomeArea&&!['edge','median'].includes(key(r.biomeArea)))area.add(new Option(r.biomeArea,r.biomeArea))
    area.value=['edge','median'].includes(key(r.biomeArea))?key(r.biomeArea):r.biomeArea
    detail.querySelectorAll('details').forEach(el=>{
      el.open=this.opened.has(el.id)
      el.ontoggle=()=>{if(el.isConnected)el.open?this.opened.add(el.id):this.opened.delete(el.id)}
    })
    detail.querySelectorAll('[data-sp]').forEach(el=>{
      el.onchange=()=>{
        const k=el.dataset.sp,old=effective(this.entry.row)[k]
        if(!el.checkValidity()||(!el.value.trim()&&(el.type==='number'||k==='prefab'))){
          toast('Invalid value. Kept the previous setting.')
          el.value=old
          return
        }
        this.edit(k,el.type==='checkbox'?el.checked:el.type==='number'?el.valueAsNumber:el.value.trim())
        if(k==='maxAltitude')$('sp-minAltitude').value=effective(this.entry.row).minAltitude
      }
    })
    const names=[...byName.values()]
    detail.querySelectorAll('.spBiomes input').forEach(el=>el.onchange=()=>{
      const value=names.filter((b,i)=>$('spBio'+i).checked).join(', ')
      $('spBioLabel').textContent=value||'All'
      this.edit('biome',value)
    })
    $('spFormat').value=this.getWorld().spawnFormat||''
    $('spFormat').onchange=e=>{
      const y=$('panel').scrollTop
      this.format(e.target.value||undefined)
      this.render()
      $('panel').scrollTop=y
    }
    this.conditions()
    $('spTime').value=p.time
    $('spShade').onchange=e=>{this.shade=e.target.checked;this.display()}
    $('spTime').onchange=e=>{p.time=e.target.value;this.display()}
    $('spSky').oninput=e=>{p.weather=e.target.value.trim();this.display()}
    $('spTest').onchange=e=>{p.testKeys=e.target.checked;this.display()}
    $('spActive').oninput=e=>{p.keys=e.target.value;p.testKeys=$('spTest').checked=true;this.display()}
    const {file,index}=this.entry
    $('spCopy').onclick=()=>{
      const doc=readDoc(this.getWorld().files[file]),items=doc.contents.items
      items.splice(index+1,0,items[index].clone())
      this.save(doc,file,index+1)
    }
    $('spRemove').onclick=()=>dialog('Delete spawn rule?',`<p>Remove ${esc(this.entry.row.prefab)} from ${esc(file)} at row ${index+1}? You can undo this edit.</p>`,()=>{
      const doc=readDoc(this.getWorld().files[file])
      doc.delete(index)
      this.save(doc,file,Math.max(0,index-1))
    },'Delete rule')
  }
  conditions(){
    const row=this.entry.row,box=$('spConditions')
    const fields={requiredEnvironments:'Required weather',
      ...(this.standalone?{requiredGlobalKey:'Required key'}:{
        forbiddenEnvironments:'Forbidden weather',requiredGlobalKeys:'Required keys',forbiddenGlobalKeys:'Forbidden keys'
      })}
    for(const [k,title] of Object.entries(fields)){
      const legacyKey=k==='requiredGlobalKey'
      const group=node('stack',`<div class="row"><small>${title}</small></div>`)
      const inputs=node('stack')
      const commit=()=>{
        const values=[...inputs.querySelectorAll('input')].map(el=>el.value.trim()).filter(Boolean)
        const array=Array.isArray(this.entry.row[k])||values.length>1
        this.edit(k,values.length?(array?values:values[0]):undefined)
      }
      const add=value=>{
        const item=node('row',`<input aria-label="${title}" list="${weatherFields.includes(k)?'spWeather':'spKeys'}" value="${esc(value)}" placeholder="Any">`)
        const el=item.firstChild
        el.onchange=()=>{
          if(legacyKey&&el.value.includes(',')){
            toast('Legacy rules accept one required key.')
            el.value=this.entry.row[k]??''
          }else commit()
        }
        item.append(button(icon('X'),()=>{
          item.remove()
          if(!inputs.children.length)add('')
          commit()
        },'small','Remove condition'))
        inputs.append(item)
        return el
      }
      if(!this.standalone)group.firstChild.append(button('+ Row',()=>add('').focus(),'small outline'))
      const values=rowsOf(row[k])
      for(const value of values.length?values:[''])add(value)
      group.append(inputs)
      box.append(group)
    }
    const other=this.standalone?['requiredGlobalKeys','forbiddenGlobalKeys','forbiddenEnvironments']:['requiredGlobalKey']
    if(other.some(k=>rowsOf(row[k]).length))box.append(node('siteNote','This rule also contains fields from another format. Review them in YAML before applying.'))
  }
  at(u,v,height,d){
    if(!this.result)return ''
    if(this.blocked.length)return this.blocked[0]
    const {mask,n}=this.result,cell=x=>clamp(Math.floor(x*n),0,n-1)
    if(d>this.getWorld().settings.radius)return reasons[0]
    const value=elevationCode(this.result.band,height)||mask[cell(v)*n+cell(u)]
    return value===255?'Possible habitat':reasons[value]
  }
  update(){
    const w=this.getWorld(),id=++this.request
    this.result=null
    this.display()
    if(w.missingMap)return
    let world
    if(!this.worker||w.lookup!==this.lookup){
      this.worker?.terminate()
      this.lookup=w.lookup
      const {rules,map,settings,paint,palette,styles,forest}=w
      world={rules,map,settings,paint,palette,styles,forest}
      const url=URL.createObjectURL(new Blob([SPAWN_WORKER],{type:'text/javascript'}))
      const worker=this.worker=new Worker(url)
      URL.revokeObjectURL(url)
      const fail=msg=>{
        if(this.worker!==worker)return
        this.leave()
        $('spStatus').textContent='Could not preview habitat. '+msg
      }
      worker.onerror=e=>fail(e.message)
      worker.onmessage=({data})=>{
        if(this.worker!==worker||data.id!==this.request)return
        if(data.error)return fail(data.error)
        this.result=data
        this.display()
      }
    }
    this.worker.postMessage({id,world,row:this.entry.row})
  }
  display(){
    const r=this.entry.row,result=this.result
    const why=this.blocked=blockers(r,this.preview)
    if(!String(r.prefab??'').trim())why.push('Missing prefab')
    const status=$('spStatus'),area=$('spArea')
    status.className='hint'
    area.textContent=''
    if(why.length){
      status.textContent=why.join(' · ')
      status.className='siteNote'
      area.textContent='Blocked'
    }else if(this.getWorld().missingMap)status.textContent='Load a heightmap to see possible habitat.'
    else if(!result)status.textContent='Sampling terrain…'
    else{
      const {hits,total,step,counts,band,water}=result
      area.textContent=hits&&hits/total<.001?'<0.1%':(100*hits/total).toFixed(1)+'% of world'
      if(!hits){
        const code=counts.indexOf(Math.max(...counts.slice(1)),1)
        status.textContent='No matching samples. Most common exclusion · '+reasons[code]+'. Small patches may be missed.'
        status.className='siteNote'
      }else{
        const surface=band[0]>=0?'Dry land only':band[1]<=0||band[2]>0?'Water only':'Land and water'
        status.textContent=`${this.shade?'Gold shows possible habitat':'Overlay hidden'} · ${surface} · ~${Math.round(step)} m samples`
      }
      if(water===0||water===total){
        status.className='siteNote'
        status.textContent+=` · No ${water?'dry land':'water'} sampled inside the world radius. Check sea level in Terrain.`
      }
      if(['requiredLocations','forbiddenLocations','requiredObjects','forbiddenObjects','requiredPersistentEvent'].some(k=>rowsOf(r[k]).length)||r.outsideLava===false)
        status.textContent+=' · Additional in-game conditions apply.'
    }
    if(r.minLevel===0||r.maxLevel===0)status.textContent+=' · Check level 0. Normal levels start at 1.'
    this.view.setSpawnMask(this.shade&&!why.length?result:null)
  }
}
