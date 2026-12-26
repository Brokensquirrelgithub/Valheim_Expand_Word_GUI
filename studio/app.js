import sampleURL from './South Asia.png'
import {defaults,starter,key,compile,paletteFor,probe,clamp} from './world.js'
import {sourceMap,readHeight,readPaint,fromRows,category,validName,readDoc,pack,unpack,duplicates,heightPNG} from './files.js'
import {CurvePanel} from './curve-panel.js'
import {linear,adjusted,applyCurve} from './curves.js'
import {forestDefaults,forestFields,forestAt,neutralMap,eligible,zoneName} from './forest.js'
import {View} from './view.js'
import {Editor,validate} from './editor.js'
import {profiles} from './profiles.js'
import {BiomePanel} from './biome-panel.js'
import {SitePanel} from './site-panel.js'
import {SpawnPanel} from './spawn-panel.js'
import {biomeStyles} from './biomes.js'
import {$,icon,swatch,pretty,node,button,esc,dialog,toast,download} from './ui.js'

document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon))
const view=new View($('view'),point,stroke)
function changeSeed(seed){
  const previous=world.settings.seed
  record(redo=>world.settings.seed=redo?seed:previous)
  world.settings.seed=seed;refresh()
}
const editor=new Editor(()=>world,replaceFile,open,changeSeed)
const history=[],future=[]
let world,tab='terrain',dirty=false,brush=2,brushSize=350,paintTool=true,land=false
let pending,statsTimer
let forestTool='grow',density=1,forestLand=true,selectedVegetation=''
let searchHabitat=''
let forestLimit=''
const biomes=new BiomePanel({
  getWorld:()=>world,view,
  commit(next){
    const before={files:world.files,palette:world.palette}
    const apply=redo=>Object.assign(world,redo?next:before)
    apply(true);record(apply)
    selectedVegetation='';forestLimit=''
    refresh();renderPanel()
  },
  paint(id){brush=id;paintTool=true;switchTab('paint')},
  forest(id){forestLimit=world.palette[id][0];forestTool='grow';selectedVegetation='';updateVegetation();switchTab('forest')},
  jump({file,index}){
    const rules=category(file)==='world'
    switchTab(rules?'rules':'data')
    editor.file[rules?'world':'data']=file
    editor.index=index;editor.limit=Math.max(editor.limit,index+1)
    editor.render(rules)
    $('activeEntry')?.scrollIntoView({block:'start'})
  },
  layer(id){
    view.layer=id;view.showTrees=id===4
    $('layer').selectedIndex=id;mode()
  }
})
const sites=new SitePanel({
  getWorld:()=>world,view,active:()=>tab==='sites',enter:()=>switchTab('sites'),
  entries:()=>biomes.data().entries.filter(e=>e.c==='locations'),
  jump:biomes.jump,open,changeSeed,replaceFile,flags:()=>profiles.active?.flags
})
const spawns=new SpawnPanel({
  getWorld:()=>world,view,replaceFile,jump:biomes.jump,data:()=>biomes.data(),profile:()=>profiles.active,open,
  format(value){
    const old=world.spawnFormat
    record(redo=>world.spawnFormat=redo?value:old)
    world.spawnFormat=value
  }
})
editor.spawnPreview=(file,index)=>{spawns.select(file,index);switchTab('spawns')}
const curves=new CurvePanel({
  getWorld:()=>world,view,active:()=>tab==='curves',done:()=>switchTab('terrain'),
  save(next){
    const before=world.curve
    const apply=redo=>{
      world.curve=redo?next:before
      world.map=applyCurve(world.originalMap,world.curve)
    }
    if(JSON.stringify(before)!==JSON.stringify(next)){apply(true);record(apply)}
    view.update(world)
    clearTimeout(statsTimer);statsTimer=setTimeout(stats,90)
  }
})
view.overlay=(w,h)=>{sites.draw(w,h);if(tab==='curves')curves.overlay(w,h)}
const vegetationCache=new Map()
function vegetationRows(f){
  const text=world.files[f]
  if(vegetationCache.get(f)?.text!==text)vegetationCache.set(f,{text,rows:readDoc(text).toJS()})
  return vegetationCache.get(f).rows
}
editor.preview=(file,index)=>{
  selectedVegetation=file+'#'+index;searchHabitat='';updateVegetation();switchTab('forest')
}
const settingsFields={
  forestAmount:['Forest amount',0,1,.01,'%',100],forestScale:['Forest scale',0,10,.01,'×'],
  forestAdd:['Forestmap add',0,1,.01,''],forestMultiply:['Forestmap multiply',0,1,.01,''],
  opacity:['Biome opacity',0,1,.01,'%',100],
  amount:['Heightmap amount',0,5,.01,'×'],sea:['Sea level adjustment',0,1,.001,'%',100],
  radius:['World radius',1000,100000,1,'m'],edge:['Edge size',10,10000,1,'m'],
  blend:['Blend',0,1,.01,''],mask:['Mask',0,1,.01,''],add:['Add',-1,1,.01,''],
  relief:['Vertical exaggeration',1,12,.1,'×'],beach:['Beach width in elevation',0,12,.1,'m']
}
function init(w,link=null){
  if(tab==='curves')curves.leave()
  w.originalMap??=w.map
  w.curve??=linear()
  profiles.bind(link)
  w.settings={...forestDefaults,...w.settings}
  vegetationCache.clear()
  biomes.reset();forestLimit=''
  sites.reset()
  spawns.reset()
  selectedVegetation='';searchHabitat='';view.vegetation=null;view.showTrees=false
  forestTool='grow';paintTool=true
  world=w;history.length=0;future.length=0;dirty=false;brush=2;editor.reset()
  refresh();view.fit();switchTab('terrain');controls()
}
function rows(c){
  return Object.keys(world.files).filter(f=>category(f)===c).sort().flatMap(f=>readDoc(world.files[f]).toJS())
}
function refresh(){
  const rules=[]
  world.sources=[]
  for(const file of Object.keys(world.files).filter(f=>category(f)==='world').sort()){
    readDoc(world.files[file]).toJS().forEach((row,index)=>{
      rules.push(row);world.sources.push({file,index})
    })
  }
  world.rules=rules.length?rules:starter
  const definitions=rows('biomes')
  world.palette=paletteFor(world.rules,definitions,world.palette)
  world.styles=biomeStyles(definitions,world.palette)
  biomes.schedule()
  world.available=new Set([...world.rules,...definitions].map(r=>key(r.biome)))
  if(brush>=10&&!world.available.has(key(world.palette[brush]?.[0])))brush=1
  world.lookup=compile(world.rules,world.settings,world.palette,world.styles)
  world.snow=Math.max(1,Number(world.rules.find(r=>key(r.biome)==='mountain')?.minAltitude)||50)
  $('name').textContent=world.name
  $('missingMap').hidden=!world.missingMap
  $('view').classList.toggle('empty',!!world.missingMap)
  updateVegetation()
  view.update(world)
  clearTimeout(statsTimer)
  statsTimer=setTimeout(stats,90)
}
function stats(){
  if(world.missingMap){$('coverage').textContent='No heightmap';return}
  const {settings:s,map}=world
  let land=0,total=0
  const step=Math.max(1,Math.floor(map.size/210))
  for(let j=0;j<map.size;j+=step)for(let i=0;i<map.size;i+=step){
    const d=Math.hypot(i*2/(map.size-1)-1,j*2/(map.size-1)-1)*(s.radius+s.edge)
    if(d>s.radius)continue
    if(probe(world,i/(map.size-1),j/(map.size-1)).height>0)land++
    total++
  }
  const pc=n=>n===0?'0':n===total?'100':Math.max(.1,Math.min(99.9,Math.round(1000*n/total)/10))
  $('coverage').title='Sampled inside the world radius, excluding the outer drop-off'
  $('coverage').innerHTML=swatch('8fac64')+pc(land)+'% land &nbsp; '+swatch('387c92')+pc(total-land)+'% water'
  if($('seaCheck')){
    const msg=!land?'No dry land sampled. Lower sea level to expose land.':land===total?'No water sampled inside the world radius. Raise sea level to flood low terrain.':`${pc(total-land)}% water inside the world radius. Higher sea levels flood more land.`
    $('seaCheck').textContent=msg
    $('seaCheck').className=land===total||!land?'siteNote':'hint'
  }
}
function controls(){
  $('undo').disabled=!history.length;$('redo').disabled=!future.length
  document.title=(dirty?'• ':'')+world.name+' · Worldsmith'
}
function record(change){
  sites.invalidate()
  history.push(change);if(history.length>50)history.shift()
  future.length=0;dirty=true;controls()
}
function undo(redo=false){
  const change=(redo?future:history).pop()
  if(!change)return
  if(tab==='curves')curves.leave()
  change(redo);(redo?history:future).push(change)
  sites.invalidate()
  dirty=true;controls();refresh();view.painted()
  if(tab==='curves'&&world.missingMap)switchTab('terrain')
  else renderPanel()
}
function replaceFile(file,text){
  const old=world.files[file]
  const apply=redo=>{
    if(!redo&&old===undefined)delete world.files[file]
    else world.files[file]=redo?text:old
  }
  apply(true);record(apply)
  if(['world','biomes'].includes(category(file)))refresh()
  else biomes.schedule()
  if(category(file)==='vegetation'){updateVegetation();view.forestChanged()}
}
function switchTab(next){
  if(tab==='spawns'&&next!==tab)spawns.leave()
  if(tab==='curves')curves.leave()
  if(next==='curves')sites.toggle(false)
  if(tab==='sites'&&next!=='sites'){sites.shade=false;sites.band=null;sites.toggle(false)}
  tab=next
  view.focus=0;view.previewId=0
  if(tab==='biomes'){view.vegetation=null;selectedVegetation=''}
  document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===(tab==='curves'?'terrain':tab)))
  editor.index=-1;editor.search='';editor.filter=''
  if(tab==='paint'||tab==='forest')view.mode=2
  if(tab!=='data')view.layer=['terrain','sites','curves','spawns'].includes(tab)?0:tab==='forest'?4:1
  if(tab==='forest')view.showTrees=true
  else if(tab!=='data')view.showTrees=false
  $('layer').selectedIndex=view.layer
  $('panel').scrollTop=0
  renderPanel();mode();view.changed()
}
function renderPanel(){
  const y=$('panel').scrollTop
  if(tab==='terrain')terrain()
  else if(tab==='curves')curves.render()
  else if(tab==='sites')sites.render()
  else if(tab==='spawns')spawns.render()
  else if(tab==='biomes')biomes.render()
  else if(tab==='paint')paintPanel()
  else if(tab==='forest')forestPanel()
  else editor.render(tab==='rules')
  $('panel').scrollTop=y
}
function range(k,spec,value,onUpdate,onDone){
  const [label,min,max,step,unit,m=1]=spec
  const el=node('range',`<div class="row"><label for="s-${k}">${label}</label><span class="unit"><input type="number" aria-label="${label}" min="${min*m}" max="${max*m}" step="${step*m}">${unit}</span></div>
    <input type="range" id="s-${k}" min="${min}" max="${max}" step="${step}">`)
  const [num,slider]=el.querySelectorAll('input')
  let baseline=value,current=value
  const sync=v=>{
    current=+clamp(v,min,max).toFixed(6)
    num.value=+(current*m).toFixed(5);slider.value=current
    slider.style.setProperty('--value',(current-min)/(max-min)*100+'%')
  }
  const done=()=>{
    if(current!==baseline)onDone?.(baseline,current)
    baseline=current
  }
  slider.oninput=()=>{sync(slider.valueAsNumber);onUpdate(current)}
  slider.onchange=done
  num.onchange=()=>{sync(Number.isFinite(num.valueAsNumber)?num.valueAsNumber/m:baseline);onUpdate(current);done()}
  sync(value)
  return el
}
function setting(k){
  return range(k,settingsFields[k],world.settings[k],v=>{
    world.settings[k]=v
    if(['relief','beach','opacity'].includes(k)){view.stale=true;view.render()}
    else{
      if(k==='radius')world.lookup=compile(world.rules,world.settings,world.palette,world.styles)
      view.changed()
      clearTimeout(statsTimer);statsTimer=setTimeout(stats,90)
    }
  },(a,b)=>record(redo=>world.settings[k]=redo?b:a))
}
function terrain(){
  const {map}=world
  $('panel').innerHTML=`<div class="block"><h3>Heightmap</h3>
    <button id="source" class="outline" title="Choose a different heightmap">
      <canvas width="96" height="96" id="thumb"></canvas><div><strong class="ellipsis">${esc(map.name)}</strong><small>${map.size} × ${map.size} · ${map.depth}-bit</small></div>${icon('Upload')}</button></div>
    <div class="block"><h3>${icon('SlidersHorizontal')}World settings<span class="space"></span><button id="reset" class="small" title="Reset world and preview settings">${icon('RotateCcw')}</button></h3>
    <div id="mainRanges"></div><div id="seaCheck"></div>
    <div class="row" id="sizes"></div>
    <details id="advanced"><summary>Advanced blending</summary></details></div>
    <div class="block"><h3>${icon('Eye')}Preview only</h3><div id="visual"></div>
    <p>Snow fades in around ${world.snow} m. Shading and exaggeration stay in the preview.</p></div>`
  const ctx=$('thumb').getContext('2d'),img=ctx.createImageData(96,96)
  for(let i=0;i<96*96;i++){
    const g=map.pixels[Math.floor(Math.floor(i/96)*map.size/96)*map.size+Math.floor(i%96*map.size/96)]/257
    img.data.set([g,g,g,255],i*4)
  }
  ctx.putImageData(img,0,0)
  if(world.missingMap)$('source').after(node('error','No heightmap linked. Choose a PNG to preview terrain.'))
  $('source').onclick=()=>pick('.png',loadHeight)
  if(!world.missingMap){
    const edit=button(icon('SlidersHorizontal')+(adjusted(world.curve)?'Edit height curve · active':'Height curves'),()=>switchTab('curves'),'small outline full')
    edit.id='editCurve';$('source').after(edit)
  }
  $('mainRanges').append(setting('amount'),setting('sea'))
  clearTimeout(statsTimer);statsTimer=setTimeout(stats,90)
  for(const k of ['radius','edge']){
    const el=setting(k)
    el.querySelector('input[type=range]').remove()
    el.querySelector('label').removeAttribute('for')
    $('sizes').append(el.firstChild)
  }
  $('advanced').append(setting('blend'),setting('add'),setting('mask'))
  $('visual').append(setting('relief'),setting('beach'))
  $('reset').onclick=()=>{
    const s=world.settings,next={...s,...defaults}
    record(redo=>world.settings=redo?next:s);world.settings=next;refresh();terrain()
  }
}
function paintPanel(){
  $('panel').innerHTML=`<div class="block"><div class="row"><h2>Biome brush</h2>
    <button id="importPaint" title="Import biome PNG">${icon('Upload')}</button></div>
    <p>Paint over the rules in 2D. Erase a stroke to reveal the rule beneath it.</p>
    <div class="group row"><button id="brush">${icon('Brush')}Paint</button><button id="erase">${icon('Eraser')}Erase</button><button id="pan">${icon('Hand')}Pan</button></div>
    <div id="brushRange" style="margin:18px 0"></div>
    <label class="check"><input id="land" type="checkbox" ${land?'checked':''}> Only paint above water</label></div>
    <div class="block"><h3>Biomes</h3><div class="palette" id="palette"></div>
    <p>Use a full biome map on export to include your strokes.</p>
    <button id="clear" class="outline full">${icon('RotateCcw')}Clear paint</button></div>`
  $('brushRange').append(range('size',['Brush radius',5,2500,5,'m'],brushSize,v=>brushSize=v))
  $('brushRange').append(setting('opacity'))
  $('land').onchange=e=>land=e.target.checked
  const choose=(id,active=true)=>{
    brush=id;paintTool=active;view.mode=2;view.layer=1;$('layer').selectedIndex=1
    mode();paintPanel();view.changed()
  }
  $('brush').onclick=()=>choose(brush||1)
  $('erase').onclick=()=>choose(0)
  $('pan').onclick=()=>choose(brush,false)
  $(paintTool?brush?'brush':'erase':'pan').className='active'
  world.palette.forEach(([name],id)=>{
    const color=world.styles[id].map
    if(id&&(id<10||world.available.has(key(name))))$('palette').append(button(swatch(color)+'<span class="ellipsis">'+esc(pretty(name))+'</span>',()=>choose(id),brush===id&&paintTool?'active':'',name))
  })
  $('clear').onclick=()=>changePaint(new Uint8Array(world.map.size**2))
  $('importPaint').onclick=()=>pick('.png',async f=>changePaint(readPaint(new Uint8Array(await f.arrayBuffer()),world.map.size,world.palette)))
}
function changePaint(next){
  const before=world.paint
  world.paint=next;record(redo=>world.paint=redo?next:before);refresh()
}
function stroke(phase,p){
  if(phase==='start'){
    const forest=tab==='forest'
    const previous=world.forest
    if(forest&&!previous)world.forest=neutralMap(world)
    pending={old:new Map(),last:null,forest,previous,limit:forest&&forestLimit?world.palette.findIndex(t=>t[0]===forestLimit):0,id:forest?(forestTool==='clear'?0:Math.round(density*65535)):brush}
  }
  if(!pending)return
  if(phase==='end'){
    const {old,id,forest,previous}=pending
    if(old.size){
      const indices=Uint32Array.from(old.keys()),values=(forest?Uint16Array:Uint8Array).from(old.values())
      const target=world.forest
      record(redo=>{
        if(forest)world.forest=redo?target:previous
        const pixels=forest?target.pixels:world.paint
        indices.forEach((i,j)=>pixels[i]=redo?id:values[j])
        if(forest)view.forestPainted(indices)
      })
      if(forest)forestStatus()
      else{biomes.schedule();clearTimeout(statsTimer);statsTimer=setTimeout(stats,90)}
    }else if(forest){world.forest=previous;view.forestChanged()}
    pending=null;return
  }
  if(!p){pending.last=null;return}
  const {settings:s,map}=world,R=s.radius+s.edge,{forest,id}=pending
  const n=forest?world.forest.size:map.size,paint=forest?world.forest.pixels:world.paint
  const changed=[]
  const r=Math.max(.71,brushSize*(n-1)/(2*R)),x=p[0]*(n-1),y=p[1]*(n-1)
  const [a,b]=pending.last??[x,y],steps=Math.max(1,Math.ceil(Math.hypot(x-a,y-b)/(.45*r)))
  for(let k=1;k<=steps;k++){
    const cx=a+(x-a)*k/steps,cy=b+(y-b)*k/steps
    for(let j=Math.max(0,Math.ceil(cy-r));j<=Math.min(n-1,cy+r);j++){
      const w=Math.sqrt(Math.max(0,r*r-(j-cy)**2))
      for(let i=Math.max(0,Math.ceil(cx-w));i<=Math.min(n-1,cx+w);i++){
        const idx=j*n+i
        if(paint[idx]===id)continue
        const d=R*Math.hypot(2*i/(n-1)-1,2*j/(n-1)-1)
        if(d>R)continue
        if(pending.limit||(forest?forestLand:land&&brush)){
          const hit=probe(world,i/(n-1),j/(n-1))
          if(pending.limit&&hit.id!==pending.limit)continue
          if((forest?forestLand:land&&brush)&&hit.height<=0)continue
        }
        if(!pending.old.has(idx))pending.old.set(idx,paint[idx])
        paint[idx]=id
        if(forest)changed.push(idx)
      }
    }
  }
  pending.last=[x,y]
  if(forest)view.forestPainted(changed)
  else view.painted()
}
function mode(){
  const flat=view.mode===2
  view.brushing=!world.missingMap&&flat&&((tab==='paint'&&paintTool&&view.layer===1)||(tab==='forest'&&forestTool!=='pan'&&view.layer===4))
  $('treeToggle').classList.toggle('active',!!view.showTrees)
  $('treeToggle').setAttribute('aria-pressed',String(!!view.showTrees))
  $('view').classList.toggle('brush',view.brushing)
  $('m3').classList.toggle('active',!flat);$('m2').classList.toggle('active',flat)
  $('cursor').style.display='none'
  const tips=flat?(view.brushing?[['Brush',tab==='forest'||brush?'Drag to paint':'Drag to erase'],['Move','Right drag to pan']]:[['Move','Drag to pan']]):[['Rotate3d','Drag to orbit'],['Move','Right drag to pan']]
  $('tips').innerHTML=[...tips,['Mouse','Scroll to zoom']].map(([k,t])=>`<span>${icon(k)}${t}</span>`).join('')
  view.render()
}
function point(p,e){
  sites.hover(e)
  $('cursor').style.display='none'
  $('forestReadout').textContent=''
  if(!p){
    $('coords').textContent='X  —    Z  —';$('height').textContent='— m';$('biome').textContent='Move over the map';return
  }
  const {x,y,height,id,painted,d}=probe(world,...p,view.previewId)
  $('coords').textContent=`X ${Math.round(x)}   Z ${Math.round(y)}`
  $('height').textContent=height.toFixed(1)+' m'
  const t=world.palette[id]
  $('biome').innerHTML=swatch(world.styles[id].map)+esc(pretty(t[0]))+(view.previewId?' · preview':painted?' · painted':'')
  if(tab==='spawns')$('forestReadout').textContent=spawns.at(...p,height,d)
  else if(view.showTrees||view.layer===4){
    const f=forestAt(world,...p,id)
    const hit=eligible(view.vegetation,t[0],height,f,world.settings)
    $('forestReadout').textContent=`${height<=0?'Water':f<1.15?'In forest':'Outside forest'} · ${f.toFixed(2)}${view.vegetation?(hit?' · eligible':' · excluded'):''}`
  }
  if(view.brushing){
    const size=2*brushSize*view.scale/(world.settings.radius+world.settings.edge)+'px'
    Object.assign($('cursor').style,{display:'block',width:size,height:size,left:e.offsetX+'px',top:e.offsetY+'px'})
  }
}
view.onPick=(p,e)=>{
  if(tab==='curves')return curves.pick(p)
  if(sites.pick(e))return
  if(tab!=='rules')return
  const {x,y,baseHeight,d,painted}=probe(world,...p)
  const source=world.sources[world.lookup(x,y,baseHeight,d,true)]
  if(!source)return toast('No matching rule. Ocean is the fallback.')
  editor.file.world=source.file
  editor.index=source.index
  editor.search='';editor.filter=''
  editor.limit=Math.max(editor.limit,source.index+1)
  editor.render(true)
  $('activeEntry')?.previousElementSibling?.scrollIntoView({block:'start'})
  if(painted)toast('Paint overrides this rule at the selected point.')
}

function pick(accept,callback,multiple=false,folder=false){
  $('modal').close()
  const el=folder?$('folder'):$('input')
  el.value='';el.accept=accept;el.multiple=multiple
  el.onchange=async()=>{
    if(!el.files.length)return
    try{await callback(multiple?[...el.files]:el.files[0])}
    catch(e){dialog('Could not open file','<p class="error">'+esc(e.message)+'</p>')}
  }
  el.click()
}
function open(){
  dialog('Open',`<div class="stack">
    <button id="openProfiles" class="outline full">${icon('Settings')}r2modman profiles</button>
    <button id="loadProject" class="outline full">${icon('FolderOpen')}Worldsmith project (.zip)</button>
    <button id="loadMap" class="outline full">${icon('Image')}Replace heightmap (.png)</button>
    <button id="loadYaml" class="outline full">${icon('FileInput')}Import Expand World YAML files</button>
    <button id="loadFolder" class="outline full">${icon('FolderInput')}Import expand_world folder</button>
    <button id="loadCfg" class="outline full">${icon('SlidersHorizontal')}Import BetterContinents.cfg values</button>
    </div><p>Files stay on this computer. Importing world rules replaces the rule set. Other YAML files replace matching names only.</p>`)
  $('openProfiles').onclick=profiles.show
  $('loadProject').onclick=()=>pick('.zip',async f=>{
    if(dirty&&!confirm('Open this project and discard unsaved changes?'))return
    const w=unpack(new Uint8Array(await f.arrayBuffer()))
    for(const text of Object.values(w.files))readDoc(text)
    init(w);toast('Project opened')
  })
  $('loadMap').onclick=()=>pick('.png',loadHeight)
  $('loadYaml').onclick=()=>pick('.yaml',loadYaml,true)
  $('loadFolder').onclick=()=>pick('',loadYaml,true,true)
  $('loadCfg').onclick=()=>pick('.cfg',loadConfig)
}
async function loadHeight(f){
  const source=sourceMap(new Uint8Array(await f.arrayBuffer()),f.name)
  const {map}=source
  if(world.paint.some(Boolean)&&!confirm('Replacing the heightmap will clear current paint. Continue?'))return
  const old={map:world.map,originalMap:world.originalMap,originalPNG:world.originalPNG,curve:world.curve,name:world.name,paint:world.paint,missingMap:world.missingMap}
  const next={...source,name:f.name.replace(/\.png$/i,''),paint:new Uint8Array(map.size**2),missingMap:false}
  record(redo=>Object.assign(world,redo?next:old))
  Object.assign(world,next);refresh();view.fit();switchTab('terrain')
  toast('Heightmap loaded · kept your world settings and rules')
}
function parseConfig(text,old){
  const next={...old}
  const fields={radius:'World Size',edge:'Edge Size',sea:'Sea Level Adjustment',amount:'Heightmap Amount',blend:'Heightmap Blend',add:'Heightmap Add',mask:'Heightmap Mask',...forestFields}
  let count=0
  for(const [k,label] of Object.entries(fields)){
    const match=text.match(new RegExp('^'+label+' *= *([^\\r\\n]+)','mi'))
    if(!match)continue
    if(k==='allTrees'){next[k]=match[1].trim().toLowerCase()==='true';count++;continue}
    const v=Number(match[1]),[,min,max]=settingsFields[k]
    if(!Number.isFinite(v)||v<min||v>max)throw Error('Unsupported '+label)
    next[k]=v;count++
  }
  return {next,count}
}
async function loadConfig(f){
  const old=world.settings,{next,count}=parseConfig(await f.text(),old)
  if(!count)throw Error('No Better Continents settings found.')
  record(redo=>world.settings=redo?next:old)
  world.settings=next;refresh();switchTab('terrain')
  dialog('Terrain settings imported',`<p>Imported ${count} settings. Choose the matching PNG separately.</p><p>Preview and export use Override All with centre mountains allowed, edge drop-off enabled, and rivers, alpha and ocean channels disabled. Other configuration values are ignored.</p>`)
}
function reviewDuplicates(conflicts){
  return new Promise(resolve=>{
    dialog('Review duplicate fields','<p>Choose which value to keep in the imported copy. Original files stay unchanged. Cancel skips the listed files.</p><div class="stack" id="conflicts"></div>',()=>{
      if($('conflicts').querySelector('select:invalid'))throw Error('Choose a value for each field.')
      resolve(true)
    },'Use selected values')
    $('modal').addEventListener('close',()=>resolve(false),{once:true})
    for(const item of conflicts){
      $('conflicts').append(node('hint',esc(item.file)))
      item.inputs=item.groups.map(g=>{
        const field=node('field',esc(g.k))
        const select=document.createElement('select')
        select.required=true
        select.add(new Option('Select value…',''))
        g.values.forEach(({line,label},i)=>select.add(new Option('Line '+line+' · '+label,String(i))))
        field.append(select);$('conflicts').append(field)
        return select
      })
    }
  })
}
async function parseYaml(files){
  const imported={},errors=[],conflicts=[]
  let skipped=0
  for(const f of files){
    if(!validName(f.name)){skipped++;continue}
    if(Object.hasOwn(imported,f.name)){errors.push(f.name+' · duplicate file name');continue}
    try{
      const text=await f.text()
      try{readDoc(text)}catch(error){
        const review=duplicates(text)
        if(!review.groups.length)throw error
        conflicts.push({...review,file:f.name})
        continue
      }
      imported[f.name]=text
    }catch(e){errors.push(f.name+' · '+e.message)}
  }
  if(conflicts.length){
    const ok=await reviewDuplicates(conflicts)
    for(const item of conflicts){
      if(!ok){errors.push(item.file+' · unresolved duplicates');continue}
      try{imported[item.file]=item.resolve(item.inputs.map(s=>Number(s.value)))}
      catch(e){errors.push(item.file+' · '+e.message)}
    }
  }
  return {imported,errors,skipped}
}
async function loadYaml(files){
  const {imported,errors,skipped}=await parseYaml(files)
  const names=Object.keys(imported)
  if(!names.length)throw Error(errors.join('\n')||'No supported expand_*.yaml files found.')
  const before=world.files,after={...before,...imported}
  if(names.some(f=>category(f)==='world')){
    for(const f of Object.keys(before))if(category(f)==='world')delete after[f]
    Object.assign(after,imported)
  }
  if(names.some(f=>category(f)==='world')&&Object.keys(before).some(f=>category(f)==='world'&&!names.includes(f))&&
    !confirm('Replace the current rule set with the selected world files? You can undo this import.'))return
  record(redo=>world.files=redo?after:before);world.files=after
  editor.reset()
  const rules=names.find(f=>category(f)==='world')
  editor.file[rules?'world':'data']=rules||names[0]
  refresh();switchTab(rules?'rules':'data')
  const summary=`Imported ${names.length} files · ${skipped} unsupported files skipped`
  if(errors.length)dialog('Import report',`<p>${summary}</p><p>Could not load these files</p><pre>${esc(errors.join('\n'))}</pre>`)
  else toast(summary)
}
function filename(){
  return world.name.replace(/[\\/:*?"<>|]/g,'_')
}
function validateWorld(mode){
  if(mode!=='project'){
    const issue=biomes.check().find(i=>i.level==='error'&&(mode==='bake'||!i.mapOnly))
    if(issue)throw Error((issue.file?issue.file+' #'+(issue.index+1)+' · ':'')+issue.message+' Open Biomes to review.')
    if(mode!=='yaml'&&world.missingMap)throw Error('Choose a heightmap first, or export YAML only.')
    for(const [f,text] of Object.entries(world.files)){
      const entries=readDoc(text).toJS()
      entries.forEach((r,i)=>{
        const error=validate(category(f),r)
        if(error)throw Error(`${f}, entry ${i+1} · ${error}`)
      })
    }
    if(mode!=='yaml'&&!rows('world').some(r=>r.biome))throw Error('Add at least one biome rule.')
    if(mode==='bake'){
      const painted=new Set(world.paint)
      const active=world.palette.filter((t,i)=>i<10||world.available.has(key(t[0]))||painted.has(i))
      if(active.length>33||active.some(t=>/[:\r\n]/.test(t[0])))throw Error('Check biome names and the 23 custom biome limit.')
      const missing=world.palette.find((t,i)=>i>=10&&painted.has(i)&&!world.available.has(key(t[0])))
      if(missing)throw Error('Paint still uses '+missing[0]+'. Restore that biome or erase its paint.')
    }
  }
}
async function save(mode,old,dir,copy=false){
  validateWorld(mode)
  toast('Preparing files…',30000)
  await new Promise(resolve=>setTimeout(resolve,60))
  try{
    const data=pack(world,mode,old,dir)
    if(mode==='project'&&profiles.active&&!copy){
      await profiles.save(data)
      dirty=false;controls();toast('Draft saved in '+profiles.active.name);return
    }
    download(filename()+(mode==='project'?'.worldsmith':mode==='yaml'?'-yaml':'-world')+'.zip',data)
    if(mode==='project'){dirty=false;controls()}
    toast(mode==='project'?'Project ZIP ready':'Export ZIP ready')
  }catch(e){toast('Could not create ZIP');throw e}
}
function exportWorld(){
  const painted=world.paint.some(Boolean)
  dialog('Export world',`<p>${esc(world.name)} · ${Object.keys(world.files).length} YAML files · ${world.map.size} × ${world.map.size}</p>
    ${profiles.active?'<button id="applyProfile" class="outline full">Apply to '+esc(profiles.active.name)+'…</button>':''}
    <label class="option"><input type="radio" name="mode" value="bake" ${painted?'checked':''}><span>Full biome map<small>Freeze the preview rules and paint into biomemap.png. Disable World data in Expand World Data for this mode.</small></span></label>
    <label class="option"><input type="radio" name="mode" value="rules" ${painted?'disabled':'checked'}><span>In-game rules<small>Let Expand World choose biomes. Fractional rules may differ from the preview. ${painted?'Clear paint to enable.':''}</small></span></label>
    <label class="option"><input type="radio" name="mode" value="yaml"><span>YAML only<small>Just the Expand World files, without maps or brush strokes.</small></span></label>
    <div class="stack" id="configOptions"><label class="field">Better Continents version<select id="version"><option>0.7.29</option><option>0.7.31</option></select></label>
    <label class="field">Maps folder after extraction (optional)<input id="dir" placeholder="Set Directory in the mod after extracting"></label>
    <small>Includes a 16-bit heightmap, a fresh Override All configuration and setup instructions. Merge with care in an existing profile.</small></div>`,
    async()=>{
      if($('dir').value.match(/[\r\n]/))throw Error('Enter a single path.')
      const action=$('dialog').querySelector('.primary')
      action.disabled=true
      try{await save(document.querySelector('input[name=mode]:checked').value,$('version').selectedIndex===0,$('dir').value.trim())}
      finally{action.disabled=false}
    },'Download ZIP')
  sites.preflight()
  if(profiles.active){
    $('version').selectedIndex=profiles.active.old?0:1
    $('applyProfile').onclick=()=>profiles.apply(document.querySelector('input[name=mode]:checked').value)
  }
  document.querySelectorAll('input[name=mode]').forEach(el=>el.onchange=()=>$('configOptions').style.display=el.value==='yaml'?'none':'grid')
}
function updateControls(){
  if(!document.querySelector('meta[name="worldsmith-updates"]'))return
  const token=document.querySelector('meta[name="worldsmith-local"]').content
  const box=node('stack updateBox',`<div class="row"><strong>Worldsmith <span id="appVersion"></span></strong>
    <button class="small outline" id="checkUpdates" disabled>Check for updates</button></div>
    <label class="check"><input type="checkbox" id="autoUpdates" disabled>Check GitHub Releases daily</label>
    <small id="lastUpdateCheck" role="status">Reading update settings…</small>
    <small>WinSparkle only checks for releases. You choose when to download. Your projects and profiles stay local.</small>`)
  $('dialog').querySelector('h2').parentElement.after(box)
  const check=$('checkUpdates'),auto=$('autoUpdates'),last=$('lastUpdateCheck')
  let busy=false
  async function request(action){
    if(busy)return
    busy=true
    try{
      const res=await fetch('/updates?action='+action,{method:'POST',headers:{'X-Worldsmith':token}})
      if(!res.ok)throw Error()
      const data=await res.json()
      if(!box.isConnected)return
      $('appVersion').textContent='v'+data.version
      auto.checked=data.automatic
      auto.disabled=check.disabled=false
      last.toggleAttribute('data-checked',data.lastCheck>0)
      last.textContent=data.lastCheck>0?'Last successful check · '+new Date(data.lastCheck*1000).toLocaleString():'No successful check yet.'
      if(action==='on')last.textContent+=' Daily checks resume on next launch.'
    }catch{
      last.textContent='Update service unavailable. Reopen Worldsmith to retry.'
      auto.disabled=check.disabled=true
    }finally{busy=false}
  }
  check.onclick=()=>request('check')
  auto.onchange=()=>request(auto.checked?'on':'off')
  request('status')
  const timer=setInterval(()=>{
    if(!box.isConnected||!$('modal').open)return clearInterval(timer)
    request('status')
  },2000)
}
function help(){
  dialog('Guide & accuracy',`<p><strong>Terrain</strong> uses a square 8 or 16-bit PNG, north at the top. Heightmap amount scales the relief. Higher sea adjustment floods more land. Set vertical exaggeration to 1× for true scale.</p>
  <p><strong>Rules</strong> run top to bottom. Distances use fractions of the radius. A sector starts at south and runs west, north, east. Use the Biomes layer to check results. Multiple world files are previewed in filename order.</p>
  <p><strong>Paint</strong> overrides the rules in 2D. Switch to 3D to inspect the Biomes layer. The full biome map export locks in that distribution. Save project keeps strokes editable.</p>
  <p><strong>YAML</strong> edits seven categories. Import your existing files before adding entries to keep their other definitions. Select the code icon for a single file download.</p>
  <p><strong>Forest</strong> · Grow or clear forest on land. Green is inside and tan is outside at factor 1.15. The first stroke creates a full map from estimated noise. Tiny trees illustrate woodland. Gold markers indicate possible sites for a selected vegetation rule, not exact spawns.</p>
  <p><strong>Profiles</strong> · The desktop app and local launcher watch r2modman. Save keeps a draft inside the linked profile. Apply writes live files with a backup. Close the game before applying.</p>
  <p><strong>Biomes</strong> · Create a custom biome, assign weather and life, then paint or add a placement rule. Painted placement requires the full biome map. Biome checks review references across loaded files.</p>
  <p><strong>Height curves</strong> · Add or drag points to change elevations. Limit to a circle for a local adjustment. Save project keeps the original and the curve. Reset curve restores the source heights.</p>
  <p><strong>Sites</strong> · Validate world checks generation rules with coordinates hidden. Define a search area by biome and distance. Reveal simulated locations only when you want spoilers. With no location files loaded, the example is for illustration only.</p>
  <p><strong>Spawns</strong> · Search by creature, biome or file. Gold shows estimated habitat for one rule. Hover to check exclusions. Test time, weather and world keys without saving those filters. Use Weather &amp; world keys to edit the actual requirements.</p>
  <p><strong>Limits</strong> · Better Continents V3 with Override All, no added noise, default 30 m water, centre mountains allowed. Beach, snow, terrain colors, forest factors and fractional rules are estimates. Biome height adjustments assume Expand World runs after the heightmap. Seed-only generation, zone blending and exact game placements are not simulated.</p>
  <p>Ctrl+S saves a project. Ctrl+Z and Ctrl+Y undo and redo. F fits the map.</p>`)
  updateControls()
  const notices=$('notices')?.content.textContent
  if(notices)$('dialog').append(button('Software licenses',()=>dialog('Software licenses','<pre>'+esc(notices)+'</pre>'),'small outline'))
}
profiles.start({getWorld:()=>world,dirty:()=>dirty,init,validateWorld,parseConfig,parseYaml,preflight:()=>sites.preflight(),copy:()=>save('project',false,'',true),saved:()=>{dirty=false;controls()}})
$('open').onclick=open
$('missingMap').onclick=()=>pick('.png',loadHeight)
$('help').onclick=help
$('save').onclick=()=>save('project').catch(e=>toast(e.message))
$('export').onclick=exportWorld
$('title').onclick=()=>{
  dialog('Rename world',`<input id="rename" value="${esc(world.name)}" maxlength="80">`,()=>{
    const name=$('rename').value.trim(),old=world.name
    if(!name)throw Error('Enter a name.')
    record(redo=>world.name=redo?name:old);world.name=name;$('name').textContent=name;controls()
  },'Rename')
  $('rename').select()
}
$('undo').onclick=()=>undo()
$('redo').onclick=()=>undo(true)
$('m3').onclick=()=>{view.mode=3;mode()}
$('m2').onclick=()=>{view.mode=2;mode()}
$('layer').onchange=e=>{view.layer=e.target.selectedIndex;mode();view.changed();if(tab==='biomes')renderPanel()}
$('treeToggle').onclick=()=>{view.showTrees=!view.showTrees;mode();view.forestChanged()}
$('fit').onclick=()=>view.fit()
$('needle').onclick=()=>{view.az=0;view.render()}
$('plus').onclick=()=>view.magnify(1.3)
$('minus').onclick=()=>view.magnify(1/1.3)
for(const k of ['grid','contours'])$(k).onclick=()=>{
  view[k]=!view[k];$(k).classList.toggle('active',view[k]);view.render()
}
$('capture').onclick=()=>{
  view.render()
  requestAnimationFrame(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=$('view').width;canvas.height=$('view').height
    const ctx=canvas.getContext('2d')
    ctx.drawImage($('view'),0,0)
    if(!$('siteOverlay').hidden&&sites.report)ctx.drawImage($('siteOverlay'),0,0,canvas.width,canvas.height)
    canvas.toBlob(blob=>download(filename()+'-preview.png',blob))
  })
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>switchTab(b.dataset.tab))
window.onkeydown=e=>{
  if($('modal').open)return
  const k=e.key.toLowerCase(),cmd=e.ctrlKey||e.metaKey
  if(cmd&&k==='s'){e.preventDefault();document.activeElement.blur();$('save').click();return}
  if(cmd&&k==='o'){e.preventDefault();open();return}
  if(['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName))return
  if(cmd&&(k==='z'||k==='y')){e.preventDefault();undo(k==='y'||e.shiftKey)}
  else if(!cmd&&k==='f')view.fit()
}
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}}
if(!view.renderer){
  for(const k of ['m3','grid','contours'])$(k).disabled=true
  toast('WebGL 2 unavailable. Showing a simplified 2D map.',7000)
}
try{
  const bytes=Uint8Array.from(atob(sampleURL.split(',')[1]),c=>c.charCodeAt(0))
  const source=sourceMap(bytes,'South Asia.png')
  init({name:'South Asia',settings:{...defaults},...source,paint:new Uint8Array(source.map.size**2),files:{'expand_world.yaml':fromRows(starter)}})
}catch(e){console.error(e);toast(e.message,60000)}


function updateVegetation(){
  const file=selectedVegetation.slice(0,selectedVegetation.lastIndexOf('#'))
  const index=selectedVegetation.split('#').at(-1)
  view.vegetation=world.files[file]?vegetationRows(file)[Number(index)]:null
  if(!view.vegetation)selectedVegetation=''
}
function forestStatus(){
  if(!$('forestStatus'))return
  $('forestStatus').textContent=world.forest?`forestmap.png · ${world.forest.size}² · included in map exports`:'Estimated forest · paint to create forestmap.png'
  $('forestDownload').disabled=$('forestRemove').disabled=!world.forest
}
function forestPanel(){
  $('panel').innerHTML=`<div class="block">
    <div class="row"><h2>Forest brush</h2><div class="row"><button id="forestLoad" class="small" title="Load forestmap.png">${icon('Upload')}</button>
    <button id="forestDownload" class="small" title="Download forestmap.png">${icon('Download')}</button></div></div>
    <p id="forestStatus"></p>
    <div class="group row"><button id="grow">${icon('Trees')}Grow</button><button id="clear">${icon('Eraser')}Clear</button><button id="pan">${icon('Hand')}Pan</button></div>
    <div id="forestRanges"></div>
    <label class="check"><input id="forestLand" type="checkbox" ${forestLand?'checked':''}>Only paint above water</label>
    <label class="field">Restrict brush to biome<select id="forestLimit"><option value="">All biomes</option></select></label>
    <div class="forestLegend">${swatch('397f53')}Inside ${swatch('cbb36a')}Outside <span class="space"></span><small>1.15 boundary</small></div>
    </div><div class="block">
    <h3>${icon('Trees')}Vegetation</h3>
    <div class="stack"><input type="search" id="habitatSearch" aria-label="Search vegetation" placeholder="Search prefab, biome or placement" value="${esc(searchHabitat)}">
    <select id="species" aria-label="Vegetation preview"></select></div>
    <p id="habitat"></p><button class="outline full small" id="editSpecies"></button>
    </div>
    <div class="block"><details><summary>Better Continents forest settings</summary><div id="forestOptions"></div>
    <label class="check"><input type="checkbox" id="override" ${world.settings.allTrees?'checked':''}>Override tree thresholds</label>
    <p>Overrides selected vanilla tree prefabs. Black clears, white adds forest. The underlying game noise is estimated.</p>
    <button id="forestRemove" class="outline full">Remove forest map</button></details></div>`
  $('forestRanges').append(range('forestSize',['Brush radius',5,2500,5,'m'],brushSize,v=>brushSize=v))
  if(forestTool==='grow')$('forestRanges').append(range('density',['Paint value',0,1,.01,'%',100],density,v=>density=v))
  for(const name of ['grow','clear','pan']){
    $(name).classList.toggle('active',forestTool===name)
    $(name).onclick=()=>{
      forestTool=name;view.mode=2;view.layer=4;$('layer').selectedIndex=4
      mode();view.forestChanged();renderPanel()
    }
  }
  $('forestLand').onchange=e=>forestLand=e.target.checked
  world.palette.forEach(([name],i)=>{
    if(i&&(i<10||world.available.has(key(name))))$('forestLimit').add(new Option(pretty(name),name))
  })
  $('forestLimit').value=forestLimit
  if($('forestLimit').selectedIndex<0){forestLimit='';$('forestLimit').value=''}
  $('forestLimit').onchange=e=>forestLimit=e.target.value
  const filter=()=>{
    const query=key(searchHabitat),select=$('species')
    select.replaceChildren(new Option('Forest indicators',''))
    let matches=0
    for(const f of Object.keys(world.files)){
      if(category(f)!=='vegetation')continue
      const group=document.createElement('optgroup')
      group.label=f
      vegetationRows(f).forEach((r,i)=>{
        const id=f+'#'+i
        const label=`${r.prefab||'Unknown'} · ${zoneName(r)} · ${r.biome||'any biome'}${r.enabled===false?' · disabled':''}`
        if(key(label).includes(query))matches++
        else if(id!==selectedVegetation)return
        group.append(new Option(label,id))
      })
      if(group.children.length)select.append(group)
    }
    if(query)select.options[0].text='Forest indicators · '+matches+' matches'
    if(view.vegetation)select.value=selectedVegetation
  }
  $('habitatSearch').oninput=e=>{searchHabitat=e.target.value;filter()}
  filter()
  $('species').onchange=e=>{
    selectedVegetation=e.target.value;updateVegetation();view.showTrees=true
    mode();view.forestChanged();renderPanel()
  }
  const r=view.vegetation
  $('habitat').textContent=r?`Gold markers show possible sites for ${r.prefab}. ${r.inForest?'Forest factor '+(r.forestTresholdMin??0)+' to '+(r.forestTresholdMax??1)+'.':'Any forest factor.'} Biome and altitude filters apply.`:'Tiny trees indicate likely woodland. Choose a vegetation entry to see where it can grow.'
  $('editSpecies').textContent=r?'Edit placement rule':'Open vegetation YAML'
  $('editSpecies').onclick=()=>{
    const f=selectedVegetation.slice(0,selectedVegetation.lastIndexOf('#')),i=selectedVegetation.split('#').at(-1)
    switchTab('data')
    editor.file.data=f||Object.keys(world.files).find(f=>category(f)==='vegetation')||'expand_vegetation.yaml'
    editor.index=r?Number(i):-1;editor.limit=Math.max(60,editor.index+1)
    editor.render(false);$('activeEntry')?.scrollIntoView({block:'start'})
  }
  $('forestOptions').append(...['forestAmount','forestScale','forestMultiply','forestAdd'].map(setting))
  $('override').onchange=e=>{
    const next=e.target.checked
    record(redo=>world.settings.allTrees=redo?next:!next)
    world.settings.allTrees=next;view.forestChanged()
  }
  const replace=next=>{
    const previous=world.forest
    record(redo=>world.forest=redo?next:previous)
    world.forest=next;view.forestChanged();forestStatus()
  }
  $('forestLoad').onclick=()=>pick('.png',async f=>replace(readHeight(new Uint8Array(await f.arrayBuffer()),f.name)))
  $('forestDownload').onclick=()=>download('forestmap.png',heightPNG(world.forest))
  $('forestRemove').onclick=()=>replace(null)
  forestStatus()
}
