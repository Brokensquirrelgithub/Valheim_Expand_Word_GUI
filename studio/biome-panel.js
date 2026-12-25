import {$,icon,swatch,node,button,esc,dialog,toast} from './ui.js'
import {key} from './world.js'
import {zones} from './forest.js'
import {catalog,issuesFor,transaction,validateDraft,baseNames,readColor,colorPatch,includesBiome,tokens,types} from './biomes.js'

const options=list=>list.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('')
const label={vegetation:'Vegetation',spawns:'Creatures'}
const weights=rows=>rows.reduce((n,r)=>n+Number(r?.weight??1),0)
const share=(row,total)=>total>0?+(100*(row?.weight??1)/total).toFixed(1)+'%':'—'
const field=(id,title,value,type='text')=>`<label class="field">${title}<input id="${id}" type="${type}" value="${esc(value)}" ${type==='number'?'step="any"':''}></label>`
const slotFor=(w,id)=>w.palette.findIndex(t=>key(t[0])===key(id))
const tab=document.querySelector('[data-tab=biomes]')

export class BiomePanel{
  constructor(actions){Object.assign(this,actions);this.reset()}
  reset(){
    this.cache=new Map()
    this.selected=''
    this.isolate=false
    clearTimeout(this.timer)
  }
  data(){return catalog(this.getWorld().files,this.cache)}
  check(data=this.data()){
    const issues=issuesFor(data,this.getWorld())
    const count=issues.filter(i=>i.level!=='note').length
    tab.classList.toggle('hasIssue',!!count)
    tab.title=count?count+' biome checks to review':'Custom biome library'
    return issues
  }
  schedule(){
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>this.check(),320)
  }
  render(){
    const world=this.getWorld(),data=this.data(),issues=this.check(data)
    const current=data.custom.find(d=>d.row.biome===this.selected)||data.custom[0]
    const simulate=this.view.previewId&&current?.row.biome===this.selected
    this.view.previewId=0
    const panel=$('panel')
    panel.innerHTML=`<section class="block stack">
      <div class="row"><h2>Custom biomes</h2><small>${data.custom.length} / 23</small></div>
      <button class="outline" id="newBiome">${icon('Plus')}Create biome</button>
      <div id="library" class="stack"></div></section>
      <div id="bioInfo"></div><section class="block" id="bioChecks"><h3>${icon('Check')}Biome checks</h3></section>`
    $('newBiome').onclick=()=>this.wizard(data,null)
    $('newBiome').disabled=data.custom.length>=23
    if(!current){
      $('library').innerHTML='<p>Choose terrain and colors, mix weather, then add trees and creatures. Place your biome with a brush or an elevation rule.</p>'
      this.view.focus=0
    }else{
      const r=current.row
      this.selected=r.biome
      const id=slotFor(world,r.biome),style=world.styles[id]||world.styles[0]
      const select=document.createElement('select')
      select.id='bioSelect';select.setAttribute('aria-label','Custom biome')
      data.custom.forEach((e,i)=>select.add(new Option(e.row.name||e.row.biome,i,false,e===current)))
      select.onchange=()=>{this.view.previewId=0;this.selected=data.custom[select.selectedIndex].row.biome;this.render()}
      $('library').append(select)
      const linked=type=>data.life[type].filter(e=>includesBiome(e.row,r.biome))
      const rules=data.entries.filter(e=>e.c==='world'&&includesBiome(e.row,r.biome))
      const painted=id>0&&world.paint.includes(id)
      const weather=Array.isArray(r.environments)?r.environments.filter(Boolean):[]
      const total=weights(weather)
      $('bioInfo').innerHTML=`<section class="block stack">
        <div class="row"><strong class="ellipsis" title="${esc(r.biome)}">${esc(r.biome)}</strong><button id="editBiome" class="small outline">${icon('Pencil')}Edit biome</button></div>
        <div class="row"><span>${swatch(style.map)} Map</span><span>${swatch(style.terrain)} Terrain</span><small>${esc(style.base)}</small></div>
        <small>Height ×${style.scale} ${style.delta>=0?'+':''}${style.delta} m · Forest ×${style.forest}</small>
        <div class="group" id="bioLayers"></div>
        <label class="check"><input id="focusBiome" type="checkbox">Dim other biomes</label>
        <label class="check"><input id="simulateBiome" type="checkbox">Try across the whole map</label>
        ${simulate?'<small class="simNotice">Preview only. Paint, coverage totals and exported maps keep their actual placement.</small>':''}
        <small>${rules.length||painted?rules.length+' placement rule'+(rules.length===1?'':'s')+(painted?' · painted':''):'No placement yet. Paint this biome or add a rule in Edit biome.'}</small>
        <div class="row"><button id="paintBiome" class="primary small">${icon('Brush')}Paint biome</button><button id="bioForest" class="outline small">${icon('Trees')}Paint forest</button></div>
        <small>Terrain tint and forest density are estimates.<br>Better Continents brush code ${id>0?swatch(world.palette[id][1])+' #'+world.palette[id][1]:'unavailable'}</small>
        </section><section class="block stack">
        <div class="row"><strong>Weather mix</strong><button class="small" id="editWeather">Edit</button></div>
        <div id="weatherList">${weather.length?'':'<small>No custom weather</small>'}</div>
        <div class="row" id="bioLife"></div>
        <button class="small outline" id="bioSource">${icon('Files')}Open definition</button></section>`
      for(const env of weather){
        const size=share(env,total)
        const line=node('weatherLine',`<div class="row"><span>${esc(env.environment)}</span><span>${size}</span></div><div><i></i></div>`)
        line.querySelector('i').style.width=size
        $('weatherList').append(line)
      }
      for(const type of types)$('bioLife').append(button(label[type]+' · '+linked(type).length,()=>this.wizard(data,current,2,type),'small outline'))
      for(const [layer,title] of [[1,'Map'],[0,'Terrain'],[4,'Forest']]){
        $('bioLayers').append(button(title,()=>{this.layer(layer);this.render()},layer===this.view.layer?'small active':'small'))
      }
      $('bioSource').onclick=()=>this.jump(current)
      $('editBiome').onclick=()=>this.wizard(data,current)
      $('editWeather').onclick=()=>this.wizard(data,current,1)
      $('paintBiome').onclick=()=>this.paint(id)
      $('bioForest').onclick=()=>this.forest(id)
      $('focusBiome').checked=this.isolate
      $('focusBiome').onchange=e=>{this.isolate=e.target.checked;this.render()}
      $('simulateBiome').checked=!!simulate
      $('simulateBiome').onchange=e=>{this.view.previewId=e.target.checked?id:0;this.render()}
      this.view.previewId=simulate&&id>=10?id:0
      $('focusBiome').disabled=!!simulate
      this.view.focus=!simulate&&this.isolate&&id>0?id:0
      if(id<10)for(const k of ['paintBiome','bioForest','focusBiome','simulateBiome'])$(k).disabled=true
    }
    this.view.changed()
    if(!issues.length)$('bioChecks').append(node('hint','All loaded biome references resolve.'))
    else{
      const list=node('stack')
      const order={error:0,warning:1,note:2}
      const sorted=issues.sort((a,b)=>order[a.level]-order[b.level])
      let shown=0
      const more=button('Show more',draw,'small')
      function draw(){
        for(const issue of sorted.slice(shown,shown+25)){
          const level=issue.level==='error'&&issue.mapOnly?'Map error':issue.level[0].toUpperCase()+issue.level.slice(1)
          const el=button('<strong>'+level+'</strong> · '+esc(issue.message)+(issue.file?`<small>${esc(issue.file)} · ${issue.index+1}</small>`:''),()=>jump(issue),'issue '+issue.level)
          el.disabled=!issue.file
          list.append(el)
        }
        shown+=25;more.hidden=shown>=sorted.length
      }
      const jump=this.jump
      const errors=issues.filter(i=>i.level==='error').length
      $('bioChecks').append(node('hint',issues.length+' to review · '+(errors?'errors block affected exports':'no blocking errors')),list,more)
      draw()
    }
  }
  wizard(data,entry,step=0,type='vegetation'){
    const draft=structuredClone(entry?.row??{name:'',biome:'',terrain:'Meadows',environments:[{environment:'Clear',weight:1}]})
    const original=entry?.row||{}
    const links=new Map(),adds=[]
    let rule=null,auto=!entry
    const colors={map:readColor(draft,'map')||{hex:'#679e84',a:1},terrain:readColor(draft,'terrain')||{hex:'#597747',a:1}}
    const modern=data.defs.some(e=>e.row.colorMap!=null||e.row.colorTerrain!=null)
    const setColor=kind=>{
      const base=!entry&&modern?{colorMap:'',colorTerrain:''}:original
      Object.assign(draft,colorPatch(base,kind,colors[kind].hex,colors[kind].a))
    }
    if(!entry){setColor('map');setColor('terrain')}
    dialog(entry?'Edit biome':'Create biome',`<div id="bioSteps"></div><div id="bioPage" class="stack"></div>`)
    const page=$('bioPage'),actions=node('actions')
    $('dialog').append(actions)
    const identity=()=>{
      const fields=[['altitudeDelta','Height offset (m)',0],['altitudeMultiplier','Height scale',1],['waterDepthMultiplier','Water depth',1],['forestMultiplier','Forest factor',1]]
      page.innerHTML=`<div class="fields">
        ${field('bioName','Display name',draft.name)}${field('bioId','Biome ID',draft.biome)}
        <label class="field">Base terrain<select id="bioBase">${options([...new Set([...baseNames,draft.terrain].filter(Boolean))])}</select></label>
        <label class="field">Placement<select id="bioPlace"><option value="">${entry?'Keep current rules':'Paint manually'}</option><option value="band">Add elevation rule</option></select></label>
      </div><div id="band"></div><div class="fields" id="bioColors"></div>
      <div class="fields">${fields.map(([k,title,d])=>field(k,title,draft[k]??d,'number')).join('')}</div>
      <small>Higher forest factors show more open ground in this estimate. ${entry?'Renaming the ID updates references in loaded files.':'You can fine-tune placement later in Rules.'}</small><small id="lavaHint"></small>`
      const place=()=>{
        $('band').innerHTML=rule?`<div class="fields">${field('minAltitude','Above (m)',rule.minAltitude,'number')}${field('maxAltitude','Below (m)',rule.maxAltitude,'number')}</div><small>This rule is placed first. It uses height before biome adjustments.</small>`:''
        if(rule)for(const k of ['minAltitude','maxAltitude'])$(k).oninput=e=>rule[k]=e.target.valueAsNumber
      }
      $('bioPlace').value=rule?'band':''
      $('bioPlace').onchange=e=>{rule=e.target.value?{minAltitude:0,maxAltitude:25}:null;place()}
      place()
      $('bioName').oninput=e=>{
        draft.name=e.target.value
        if(auto)$('bioId').value=draft.biome=draft.name.replace(/[^a-z0-9_-]/gi,'')
      }
      $('bioId').oninput=e=>{auto=false;draft.biome=e.target.value.trim()}
      $('bioBase').value=draft.terrain||''
      $('bioBase').onchange=e=>draft.terrain=e.target.value
      for(const [k] of fields)$(k).oninput=e=>draft[k]=e.target.valueAsNumber
      const hint=()=>$('lavaHint').textContent=colors.terrain.a>.929&&parseInt(colors.terrain.hex.slice(1,3),16)>236&&draft.lava==null?'High red and alpha can enable lava automatically. Lower either value to avoid this.':''
      for(const [k,title] of [['map','Map'],['terrain','Terrain']]){
        const c=colors[k]
        const box=node('colorPair',`<label class="field">${title} color<input type="color" id="${k}Tint" value="${c.hex}"></label>${field(k+'Alpha','Alpha',c.a,'number')}`)
        $('bioColors').append(box)
        $(k+'Tint').oninput=e=>{c.hex=e.target.value;setColor(k);hint()}
        $(k+'Alpha').oninput=e=>{c.a=e.target.valueAsNumber;setColor(k);hint()}
      }
      hint()
    }

    const weather=()=>{
      const rows=Array.isArray(draft.environments)?draft.environments:[]
      page.innerHTML=`<small>Weight sets the relative chance. Percentages assume all entries are eligible. Conditions on existing entries are preserved.</small>
        <datalist id="weatherOptions">${options(data.weather)}</datalist>
        <div class="weatherEdit hint"><span>Environment</span><span>Weight</span><span>Share</span></div><div class="stack" id="weathers"></div>`
      const update=()=>{
        const total=weights(rows)
        page.querySelectorAll('output').forEach((el,i)=>el.value=share(rows[i],total))
      }
      rows.forEach((env,i)=>{
        const line=node('weatherEdit',`<input aria-label="Environment ${i+1}" list="weatherOptions" value="${esc(env?.environment)}"><input type="number" aria-label="Weight ${i+1}" min="0" step="any" value="${esc(env?.weight??1)}"><output></output>`)
        const [name,weight]=line.querySelectorAll('input')
        name.oninput=()=>{(rows[i]??={}).environment=name.value.trim()}
        weight.oninput=()=>{(rows[i]??={}).weight=weight.valueAsNumber;update()}
        line.append(button(icon('X'),()=>{rows.splice(i,1);weather()},'small','Remove weather'))
        $('weathers').append(line)
      })
      update()
      page.append(button(icon('Plus')+'Add weather',()=>{
        draft.environments=rows
        rows.push({environment:['Clear','Rain','Misty',...data.weather].find(s=>!rows.some(e=>e?.environment===s))||'Clear',weight:1})
        weather();page.querySelector('.weatherEdit:last-child input')?.focus()
      },'outline'))
    }
    const life=()=>{
      const plant=type==='vegetation'
      const existing=data.life[type]
      const suggestions=[...new Set([...(plant?['Birch1','FirTree','Pinetree_01','Oak1']:['Boar','Greyling','Skeleton','Deer']),...existing.map(e=>e.row.prefab)])]
      page.innerHTML=`<div class="group" id="lifeTabs"></div>
        <small>Check existing rules to share them with this biome. Global rules already cover all biomes. Disabled rules keep their settings.</small>
        <input id="findLife" type="search" placeholder="Find a prefab or biome" aria-label="Find a prefab or biome">
        <div id="lifeList"></div>
        <strong>New ${plant?'vegetation':'creature'} rule</strong>
        <div class="fields">
          <label class="field">Prefab ID<input id="prefabId" list="prefabs" placeholder="${suggestions[0]}"></label><datalist id="prefabs">${options(suggestions.slice(0,300))}</datalist>
          ${plant?'<label class="field">Forest placement<select id="placement"><option value="anywhere">Anywhere</option><option value="inside">In forest</option><option value="outside">Outside forest</option></select></label>':field('chance','Spawn chance (%)',100,'number')}
        </div><button id="addLife" class="outline">${icon('Plus')}Add rule</button>
        <small>New rules use ${plant?'1–3 placements':'a maximum of 2 creatures and a 120 s interval'}. Adjust details in YAML.</small><div id="addedLife"></div>`
      for(const t of types)$('lifeTabs').append(button(label[t],()=>{type=t;life()},type===t?'active':''))
      const linked=e=>includesBiome(e.row,original.biome||draft.biome)
      const sorted=[...existing].sort((a,b)=>Number(linked(b))-Number(linked(a)))
      const draw=()=>{
        const query=key($('findLife').value)
        const list=$('lifeList')
        list.replaceChildren()
        const matches=sorted.filter(e=>key([e.row.prefab,e.row.biome,e.file].join(' ')).includes(query))
        for(const e of matches.slice(0,100)){
          const r=e.row,names=tokens(r.biome)
          const global=!names.length||names.some(s=>['all','*'].includes(key(s)))
          const line=document.createElement('label')
          line.className='check'
          line.innerHTML=`<input type="checkbox"><span>${esc(r.prefab)}${r.enabled===false?' · disabled':''}<small>${esc(r.biome||'All biomes')} · ${esc(e.file)} #${e.index+1}</small></span>`
          const box=line.firstChild
          box.disabled=global;box.checked=global||(links.get(e)??linked(e))
          box.onchange=()=>{
            if(box.checked===linked(e))links.delete(e)
            else links.set(e,box.checked)
          }
          list.append(line)
        }
        if(matches.length>100)list.append(node('hint','Showing 100 of '+matches.length+'. Refine the search to narrow results.'))
        if(!matches.length)list.append(node('hint',existing.length?'No matches':'No rules loaded. Add a prefab below.'))
      }
      $('findLife').oninput=draw
      draw()
      const drawAdds=()=>{
        $('addedLife').replaceChildren()
        adds.forEach((a,i)=>{
          const div=node('row',`<span>${esc(a.row.prefab)} · ${label[a.type]}</span>`)
          div.append(button(icon('X'),()=>{adds.splice(i,1);drawAdds()},'small','Remove new rule'))
          $('addedLife').append(div)
        })
      }
      drawAdds()
      $('addLife').onclick=()=>{
        const prefab=$('prefabId').value.trim()
        if(!prefab){$('msg').textContent='Enter a prefab ID.';return}
        const spawnChance=plant?0:$('chance').valueAsNumber
        if(!(spawnChance>=0&&spawnChance<=100)){$('msg').textContent='Enter a chance between 0 and 100.';return}
        const row=plant?{min:1,max:3,...zones[$('placement').value]}:{spawnChance,maxSpawned:2,spawnInterval:120}
        adds.push({type,row:{prefab,enabled:true,...row}})
        $('prefabId').value='';$('msg').textContent='';drawAdds()
      }
    }
    const next=()=>{
      try{
        if(step===0){
          draft.name=String(draft.name||'').trim()
          if(Object.values(colors).some(c=>!(c.a>=0&&c.a<=1)))throw Error('Alpha must be between 0 and 1.')
          if(rule&&!(rule.minAltitude<rule.maxAltitude))throw Error('Choose a valid elevation range.')
          if(Object.values(draft).some(Number.isNaN))throw Error('Fill all terrain values.')
        }
        validateDraft(data,entry,step===0?{...draft,environments:[]}:draft)
        if(step<2){step++;draw();return}
        if($('prefabId').value.trim())throw Error('Click Add rule or clear the prefab ID before saving.')
        const deletes=[...links].filter(([e,linked])=>!linked&&tokens(e.row.biome).length===1)
        if(deletes.length&&!confirm('These rules have no other biome and will be deleted from the draft. Continue?\n'+deletes.map(([e])=>e.file+' #'+(e.index+1)+' · '+e.row.prefab).join('\n')))return
        const result=transaction(this.getWorld(),data,entry,draft,links,adds,rule)
        this.selected=draft.biome
        this.commit(result)
        $('modal').close()
        toast((draft.name||draft.biome)+' saved to this project. Undo reverses the whole change.')
      }catch(e){$('msg').textContent=e.message}
    }
    const draw=()=>{
      $('msg').textContent=''
      $('bioSteps').innerHTML=['Terrain','Weather','Life'].map((s,i)=>`<span class="${step===i?'current':''}">${i+1} · ${s}</span>`).join('')
      ;[identity,weather,life][step]()
      const advance=button(step===2?(entry?'Save changes':'Create biome'):'Next '+icon('ChevronRight'),next,'primary')
      advance.id='advance'
      actions.replaceChildren(button(step?'Back':'Cancel',()=>{if(step){step--;draw()}else $('modal').close()}),advance)
      $('modal').scrollTop=0
    }
    draw()
  }
}

