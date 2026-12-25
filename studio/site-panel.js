import {$,esc,icon,button,node,download} from './ui.js'
import {milestones,groupSites,previewRules,bossVariants,bossSummary} from './sites.js'
import {key} from './world.js'
import {readDoc,setValue,serialize} from './files.js'

const types={start:'Start',boss:'Bosses',trader:'Traders',dungeon:'Dungeons',other:'Other sites'}
const colors={start:'#85e1c7',boss:'#f7ba78',trader:'#ffdf72',dungeon:'#cea9ed',other:'#a1d6fa'}
const states={ok:'Target met',partial:'Shortfall',invalid:'Invalid rule',empty:'No samples',failed:'Placement failed',off:'Disabled',unknown:'Unchecked'}
const important=g=>['start','boss'].includes(g.type)
const coord=p=>`X ${Math.round(p.x)}   Z ${Math.round(p.z)}`
const source=e=>e.file+' #'+(e.index+1)
const marker=g=>g.type==='boss'?g.label.replace(/^The /,'').slice(0,2):({start:'S',trader:'T',dungeon:'D',other:'•'})[g.type]
const symbol=g=>`<span class="siteSymbol" style="color:${colors[g.type]}">${esc(marker(g))}</span>`
const pct=n=>+(Number(n)*100).toFixed(2)+'%'
const issue=(g,r)=>g.rows.length>1||r.status!=='ok'&&(important(g)||r.status!=='off')||r.notes.length>0
function job(w,groups){
  const {rules,map,settings,paint,palette,styles,forest,missingMap}=w
  return {world:{rules,map,settings,paint,palette,styles,forest,missingMap},
    rows:groups.map(g=>g.chosen.row),variants:bossVariants(groups)}
}
function createWorker(){
  const url=URL.createObjectURL(new Blob([SITE_WORKER],{type:'text/javascript'}))
  const worker=new Worker(url)
  URL.revokeObjectURL(url)
  return worker
}

export class SitePanel{
  constructor(actions){
    Object.assign(this,actions)
    this.reset()
    $('siteToggle').onclick=()=>{
      if(!this.active()){this.enter();return}
      if(this.report)this.reveal(!this.visible)
    }
  }
  reset(){
    this.choices=new Map()
    this.enabled=new Set(['start','boss','trader'])
    this.selected='';this.query='';this.filter='all';this.shade=false
    this.invalidate()
  }
  invalidate(){
    this.worker?.terminate()
    this.shade=false;this.band=null
    this.worker=null;this.report=null;this.points=null;this.groups=[]
    this.toggle(false)
  }
  toggle(value){
    this.visible=value
    $('siteToggle').classList.toggle('active',value)
    $('siteToggle').setAttribute('aria-pressed',String(value))
    this.syncOverlay()
    $('pinTip').hidden=true
    this.hits=[]
    this.view.render()
  }
  syncOverlay(){
    $('siteOverlay').hidden=!this.visible&&!(this.active()&&(this.shade||this.band))
    this.view.render()
  }
  reveal(value){
    if(!value)this.shade=false
    this.toggle(value)
    this.layers()
    this.detail()
  }
  render(){
    const w=this.getWorld()
    $('panel').innerHTML=`<section class="block stack" id="siteHeader">
      <div class="row"><h2>Locations</h2><button class="small outline" id="siteExport" title="Download simulation report" disabled>${icon('Download')}Report</button></div>
      <div class="row"><input id="siteSeed" aria-label="Preview seed" maxlength="64" value="${esc(w.settings.seed)}"><button class="small primary" id="runSites">Validate world</button></div>
      <div class="hint" id="runStatus" role="status">Sampling the map…</div>
      <div id="siteFlags" class="stack"></div>
      <div id="siteLayers"></div>
      <button class="outline small" id="browseSites" disabled></button>
      </section>
      <div id="siteDetail"></div>
      <section class="block stack" id="siteBrowser">
      <div class="row"><input type="search" id="siteSearch" aria-label="Find location" placeholder="Find a site" value="${esc(this.query)}">
      <select id="siteFilter" aria-label="Location filter"><option value="all">All sites</option><option value="key">Progression</option><option value="issues">Review</option><option value="repeat">Repeated</option></select></div>
      <div class="row hint"><span id="siteCount"></span><span>Placed / target</span></div>
      <div id="siteList"></div></section>`
    $('runSites').onclick=()=>{
      const seed=$('siteSeed').value.trim()
      if(seed!==w.settings.seed)this.changeSeed(seed)
      this.start()
    }
    $('siteSeed').onkeydown=e=>{if(e.key==='Enter')$('runSites').click()}
    $('siteSearch').oninput=e=>{this.query=e.target.value;this.list()}
    $('siteFilter').value=this.filter
    $('siteFilter').onchange=e=>{this.filter=e.target.value;this.list()}
    $('siteExport').onclick=()=>this.export()
    $('browseSites').onclick=()=>this.showFilter('all')
    if(this.report){this.toggle(false);this.summary()}
    else this.start()
  }
  ordered(entries){
    const groups=groupSites(entries,this.choices)
    const order=new Map(entries.map((e,i)=>[e,i]))
    return groups.sort((a,b)=>order.get(a.chosen)-order.get(b.chosen))
  }
  bossCheck(box,groups,results,interactive=false){
    const checks=bossSummary(groups,results)
    const risks=checks.filter(b=>b.state==='risk')
    const unknown=checks.filter(b=>b.state==='unknown')
    const short=checks.filter(b=>b.state==='partial')
    const off=['off','false','0'].includes(key(this.flags()?.['Location data']))
    const message=[
      off?'Location data disabled':'',
      risks.length?'No placement in at least one rule for '+risks.map(b=>b.name).join(', '):'',
      short.length?'Below target for '+short.map(b=>b.name).join(', '):'',
      unknown.length?unknown.length+' unchecked':''
    ].filter(Boolean)
    box.className='bossCheck stack'
    box.innerHTML=`<div class="row"><strong>Boss check</strong><small>Locations hidden</small></div>
      <div class="${risks.length?'error':message.length?'siteNote':'hint'}">${esc(message.join(' · ')||'All seven bosses met their targets in this estimate.')}</div>
      <details><summary>Review boss results</summary><div class="bossRows"></div>
      <small>Each distinct rule gets a separate trial at the same step. The estimate uses this project’s terrain and seed. A single site can be intentional. Existing worlds, load order and actual generation need in-game verification.</small></details>`
    for(const b of checks){
      const html=`<span>${esc(b.name)}</span><span>${esc(b.text)}</span>`
      const cls='row '+b.state
      const item=interactive&&b.index>=0?button(html,()=>{
        this.shade=false;this.toggle(false);this.select(b.index)
      },cls,'Review rule details'):node(cls,html)
      box.querySelector('.bossRows').append(item)
    }
  }
  preflight(){
    const box=node('hint','Checking bosses without revealing locations…')
    const dialog=$('dialog'),action=dialog.querySelector('.primary')
    dialog.querySelector('h2').parentElement.after(box)
    const entries=this.entries()
    if(!entries.length){
      box.textContent='Bosses unchecked · no location rules loaded.'
      return
    }
    if(this.report&&!this.demo)return this.bossCheck(box,this.groups,this.report.results)
    const groups=this.ordered(entries),worker=createWorker()
    const disabled=action.disabled
    action.disabled=true
    const finish=data=>{
      clearTimeout(timer)
      worker.terminate()
      $('modal').removeEventListener('close',cancel)
      if(!box.isConnected)return
      action.disabled=disabled
      if(data?.results)this.bossCheck(box,groups,data.results)
      else box.textContent='Boss check incomplete. Review rules in Sites.'
    }
    const cancel=()=>finish(null)
    const timer=setTimeout(cancel,30000)
    $('modal').addEventListener('close',cancel)
    worker.onmessage=e=>finish(e.data)
    worker.onerror=cancel
    worker.postMessage(job(this.getWorld(),groups))
  }
  start(){
    this.invalidate()
    const w=this.getWorld()
    let entries=this.entries()
    this.demo=!entries.length
    if(this.demo)entries=previewRules.map((row,index)=>({row,file:'Illustration',index}))
    this.groups=this.ordered(entries)
    this.index=this.groups.findIndex(g=>g.id===this.selected)
    $('siteExport').disabled=true
    $('browseSites').disabled=true;$('browseSites').textContent='Checking locations…'
    $('runStatus').textContent='Sampling terrain and checking placement…'
    for(const id of ['siteDetail','siteLayers','siteList','siteFlags','siteCount'])$(id).replaceChildren()
    const worker=this.worker=createWorker()
    const fail=msg=>{
      if(worker!==this.worker)return
      this.invalidate()
      if(this.active()){$('runStatus').textContent='Check failed · '+msg;$('browseSites').textContent='Try Validate world again'}
    }
    worker.onerror=e=>fail(e.message)
    worker.onmessage=({data})=>{
      if(worker!==this.worker)return
      if(data.error)return fail(data.error)
      if(data.points){
        if(this.index===data.index&&this.shade){this.points=data.points;this.view.render()}
        return
      }
      this.report=data
      if(this.active()){this.toggle(false);this.summary()}
    }
    worker.postMessage(job(w,this.groups))
  }
  summary(){
    const {total,stride,results}=this.report,groups=this.groups,w=this.getWorld()
    const repeats=groups.filter(g=>g.rows.length>1)
    const missing=milestones.filter(([id])=>!groups.some(g=>key(g.id.split(':')[0])===key(id))).map(a=>a[1])
    this.missing=missing
    const review=groups.filter((g,i)=>important(g)&&results[i].status!=='ok')
    $('runStatus').textContent=w.missingMap?'Rules only · choose a heightmap for placement':
      `Seeded estimate · ${total.toLocaleString()} samples · ${64*stride} m grid${stride>1?' (subsampled)':''}`
    const warnings=$('siteFlags')
    warnings.replaceChildren()
    if(this.demo){
      warnings.append(node('siteNote','Example rules only. Import expand_locations YAML to check your world. Examples stay out of exports.'),
        button('Import locations',this.open,'outline small'))
    }
    if(!this.demo){
      const check=node('')
      warnings.append(check)
      this.bossCheck(check,groups,results,true)
    }
    if(missing.length)warnings.append(node('siteNote','No loaded rule for '+esc(missing.join(', '))+'. Check default or modded replacements.'))
    if(repeats.length){
      warnings.append(button(esc(repeats.length+' repeated prefab IDs · review'),()=>this.showFilter('repeat'),'small outline repeatButton'))
    }
    if(review.length)warnings.append(button(esc(review.length+' start or boss rules to check'),()=>this.showFilter('key'),'small outline repeatButton'))
    if(this.index<0)this.index=Math.max(0,groups.findIndex((g,i)=>important(g)&&results[i].status!=='ok'))
    this.selected=groups[this.index].id
    this.layers();this.list();this.detail()
    $('browseSites').disabled=false
    $('browseSites').innerHTML='Browse '+groups.length+' sites · '+results.reduce((n,r)=>n+r.pins.length,0).toLocaleString()+' pins '+icon('ChevronDown')
    $('siteExport').disabled=false
  }
  showFilter(f){
    this.query='';$('siteSearch').value=''
    $('siteFilter').value=this.filter=f
    this.list();$('siteBrowser').scrollIntoView({block:'start'})
  }
  layers(){
    const box=$('siteLayers');box.replaceChildren()
    const reveal=button(icon('Eye')+(this.visible?'Hide pins and coordinates':'Reveal simulated locations'),()=>this.reveal(!this.visible),'outline small')
    reveal.id='revealSites'
    reveal.setAttribute('aria-pressed',String(this.visible))
    box.append(reveal)
    if(!this.visible){
      box.append(node('hint','Placement follows generation rules. Pins and report coordinates are hidden.'))
      return
    }
    for(const [k,label] of Object.entries(types)){
      const b=button(`<i style="background:${colors[k]}"></i>${label}`,()=>{
        if(this.enabled.has(k))this.enabled.delete(k)
        else this.enabled.add(k)
        this.toggle(true);this.layers()
      },'small '+(this.enabled.has(k)?'active':''))
      b.setAttribute('aria-pressed',String(this.enabled.has(k)))
      b.dataset.pins=k
      box.append(b)
    }
  }
  list(){
    if(!this.report)return
    const box=$('siteList');box.replaceChildren()
    let count=0
    const ids=this.groups.map((g,i)=>i).sort((a,b)=>Number(important(this.groups[b]))-Number(important(this.groups[a])))
    for(const i of ids){
      const g=this.groups[i],r=this.report.results[i]
      if(!key([g.label,g.id,g.chosen.row.biome,g.chosen.file].join(' ')).includes(key(this.query)))continue
      if(this.filter==='repeat'&&g.rows.length<2||this.filter==='issues'&&!issue(g,r)||this.filter==='key'&&!important(g))continue
      const b=button(`${symbol(g)}<span>${esc(g.label)}<small>${states[r.status]}${g.rows.length>1?' · '+g.rows.length+' rows':''}</small></span><b>${r.pins.length} / ${r.target}</b>`,()=>this.select(i),'siteRow '+r.status+(this.index===i?' active':''),g.id)
      box.append(b)
      count++
    }
    $('siteCount').textContent=count+' of '+this.groups.length+' sites'
  }
  select(i,pin){
    this.index=i;this.selected=this.groups[i].id
    $('pinTip').hidden=true
    this.enabled.add(this.groups[i].type)
    if(!this.active()){this.enter()}
    this.layers();this.list();this.detail(pin)
    $('siteDetail').scrollIntoView({block:'nearest'})
  }
  candidates(){
    this.points=null
    if(this.shade)this.worker.postMessage({index:this.index})
    this.syncOverlay()
  }
  detail(pin){
    this.band=null
    const g=this.groups[this.index],r=this.report.results[this.index],row=g.chosen.row
    const el=$('siteDetail')
    el.className='block stack'
    el.innerHTML=`<div class="row"><strong class="siteName">${symbol(g)}${esc(g.label)}</strong><b class="${r.status}">${r.pins.length} / ${r.target}</b></div>
      <div class="hint">${esc(row.biome||'Any biome')} · ${pct(row.minDistance||0)}–${row.maxDistance?pct(row.maxDistance):'edge'} · ${esc(row.minAltitude??-1000)} to ${esc(row.maxAltitude??10000)} m</div>
      <div class="siteReason ${r.status}">${states[r.status]}${r.reason?' · '+esc(r.reason):''}${row.unique&&r.requested>1?' · Unique caps the target at one.':''}</div>
      ${r.notes.map(text=>'<small>'+esc(text)+'</small>').join('')}
      ${r.counts?`<label class="check ${r.status==='empty'?'rejected':''}"><input type="checkbox" id="siteShade" ${this.shade?'checked':''}>${r.counts.terrain?'Show '+r.counts.terrain.toLocaleString()+' suitable samples':r.stage?'Show '+r.counts[r.stage].toLocaleString()+' samples before rejection':'Show distance limits'}</label>
        <details><summary>Check each requirement</summary>
        <small>Samples remaining before competition</small>
        ${Object.entries(r.counts).map(([k,n])=>`<div class="row"><span>${({biome:'Biome',distance:'Distance',altitude:'Height',area:'Edge or interior',forest:'Forest',terrain:'Terrain difference'})[k]}</span>${n.toLocaleString()}</div>`).join('')}
        </details>`:''}`
    if($('siteShade'))$('siteShade').onchange=e=>{this.shade=e.target.checked;this.candidates()}
    if(this.visible&&r.pins.length){
      const box=node('row'),sel=document.createElement('select')
      sel.id='pinChoice';sel.setAttribute('aria-label','Simulated coordinates')
      r.pins.forEach((p,i)=>sel.add(new Option(coord(p),i,false,p===pin)))
      box.append(sel,button(icon('Scan'),()=>{
        const p=r.pins[sel.selectedIndex],s=this.getWorld().settings,R=s.radius+s.edge
        this.view.center.set(p.x/R,0,-p.z/R);this.view.zoom=5
        this.enabled.add(g.type);this.layers();this.toggle(true)
      },'small outline','Zoom to simulated location'))
      el.append(box)
    }
    if(!this.demo){
      if(g.rows.length>1){
        const box=node('stack siteNote',`<span>${g.rows.length} rows · ${g.variants} distinct. Preview uses one row. Choose a variant to rerun. Original files stay intact.</span>`)
        const sel=document.createElement('select');sel.id='siteVariant';sel.setAttribute('aria-label','Location rule variant')
        g.rows.forEach(e=>sel.add(new Option(`#${e.index+1} · ${e.row.biome||'All'} · ${e.row.enabled===false?'off':e.row.quantity??0} · ${e.file}`,e.file+'#'+e.index,false,e===g.chosen)))
        sel.onchange=()=>{this.choices.set(g.id,sel.value);this.start()}
        box.append(sel);el.append(box)
      }
      this.areaEditor(el,g.chosen)
      el.append(button(icon('Pencil')+'Edit placement rule',()=>this.jump(g.chosen),'small outline',source(g.chosen)))
    }
    this.candidates()
  }
  areaEditor(el,{row,file,index}){
    const w=this.getWorld(),radius=w.settings.radius
    const box=document.createElement('details')
    box.id='siteArea'
    box.innerHTML=`<summary>Define search area</summary>
      <div class="stack">
        <small>Choose a band around the world center and optional biomes. Valheim still picks a site. Only this rule changes.</small>
        <label class="field">Inner radius <output id="innerText"></output><input id="innerRadius" type="range" min="0" max="100" step="0.1"></label>
        <label class="field">Outer radius <output id="outerText"></output><input id="outerRadius" type="range" min="0" max="100" step="0.1"></label>
        <div id="areaBiomes"></div>
        <small>No biome checked allows all biomes.</small>
        <div class="error" id="bandError"></div>
        <div class="row"><button class="small outline" id="clearBand">All areas</button><button class="small primary" id="applyBand">Update rule</button></div>
      </div>`
    el.append(box)
    const names=String(row.biome||'').split(',').map(s=>s.trim()).filter(Boolean)
    const choices=new Map()
    for(const [name] of w.palette.slice(1))if(w.available.has(key(name))||w.palette.slice(1,10).some(t=>t[0]===name))choices.set(key(name),name)
    for(const name of names)choices.set(key(name),name)
    const checks=[]
    for(const name of choices.values()){
      const item=document.createElement('label')
      item.className='check'
      const input=document.createElement('input')
      input.type='checkbox';input.value=name;input.checked=names.includes(name)
      checks.push(input);item.append(input,document.createTextNode(name));$('areaBiomes').append(item)
    }
    const inner=$('innerRadius'),outer=$('outerRadius')
    const max=Math.max(1,+row.minDistance||0,+row.maxDistance||0)
    inner.max=outer.max=max*100
    inner.value=(+row.minDistance||0)*100;outer.value=(+row.maxDistance||1)*100
    const initial=[inner.value,outer.value,checks.map(c=>c.checked)]
    let clear=false
    const update=()=>{
      if(!box.isConnected)return
      const a=inner.valueAsNumber,b=outer.valueAsNumber
      for(const [input,text,n] of [[inner,'innerText',a],[outer,'outerText',b]]){
        $(text).textContent=`${n}% · ${Math.round(radius*n/100)} m`
        input.style.setProperty('--value',n/max+'%')
      }
      $('bandError').textContent=a>=b?'The outer radius must exceed the inner radius.':''
      $('applyBand').disabled=a>=b
      this.band=box.open?{minDistance:a/100,maxDistance:b/100}:null
      this.syncOverlay()
    }
    box.ontoggle=inner.oninput=outer.oninput=update
    $('clearBand').onclick=()=>{clear=true;inner.value=0;outer.value=100;checks.forEach(c=>c.checked=false);update()}
    $('applyBand').onclick=()=>{
      const doc=readDoc(w.files[file])
      const values={}
      if(clear||initial[0]!==inner.value)values.minDistance=inner.valueAsNumber/100
      if(clear||initial[1]!==outer.value)values.maxDistance=outer.valueAsNumber===100?0:outer.valueAsNumber/100
      if(clear||checks.some((c,i)=>c.checked!==initial[2][i]))values.biome=checks.filter(c=>c.checked).map(c=>c.value).join(', ')
      if(!Object.keys(values).length){box.open=false;return}
      for(const [k,v] of Object.entries(values))setValue(doc,[index,k],v)
      this.replaceFile(file,serialize(doc))
      this.start()
    }
    update()
  }
  export(){
    const w=this.getWorld()
    const sites=this.groups.map((g,i)=>{
      const {pins,...result}=this.report.results[i]
      return {prefab:g.id,name:g.label,type:g.type,source:source(g.chosen),
        rows:g.rows.map(source),distinct:g.variants,...result,placed:pins.length,...(this.visible?{pins}:{})}
    })
    const report={mode:this.demo?'Example rules':'Estimated locations',seed:w.settings.seed,map:w.map.name,
      radius:w.settings.radius,samples:this.report.total,gridMetres:this.report.stride*64,
      locationData:this.flags()?.['Location data']??'unknown',missing:this.missing,
      bosses:this.demo?[]:bossSummary(this.groups,this.report.results),sites}
    download('Worldsmith-location-report.json',new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
  }

  draw(width,height){
    if($('siteOverlay').hidden||!this.report)return
    const canvas=$('siteOverlay'),ctx=canvas.getContext('2d'),dpi=Math.min(2,devicePixelRatio)
    if(canvas.width!==Math.round(width*dpi)||canvas.height!==Math.round(height*dpi)){
      canvas.width=Math.round(width*dpi);canvas.height=Math.round(height*dpi)
    }
    ctx.setTransform(dpi,0,0,dpi,0,0);ctx.clearRect(0,0,width,height)
    const v=this.view,s=this.getWorld().settings,R=s.radius+s.edge,scale=v.scale/R
    const A=Math.cos(v.bearing),B=Math.sin(v.bearing),C=Math.sin(v.angle),D=Math.cos(v.angle)*s.relief
    const ox=width/2-v.scale*(A*v.center.x-B*v.center.z)
    const oy=height/2-v.scale*C*(B*v.center.x+A*v.center.z)
    const project=(x,z,h)=>[ox+scale*(x*A+z*B),oy+scale*((x*B-z*A)*C-Math.max(0,h)*D)]
    if(this.active()&&(this.shade||this.band)){
      const row=this.band||this.groups[this.index].chosen.row
      ctx.setLineDash([6,5]);ctx.strokeStyle='#ffdfa8';ctx.lineWidth=1.3
      for(const r of [row.minDistance,row.maxDistance]){
        if(!(r>0&&r<=1))continue
        const radius=r*s.radius*scale
        ctx.beginPath();ctx.ellipse(ox,oy,radius,radius*C,0,0,2*Math.PI);ctx.stroke()
      }
      ctx.setLineDash([])
      const a=this.band?null:this.points,size=Math.max(1.8,Math.min(10,scale*50*this.report.stride))
      ctx.fillStyle=this.report.results[this.index].status==='empty'?'#ff9561d0':'#70ffcfcd'
      for(let i=0;a&&i<a.length;i+=3){
        const [x,y]=project(a[i],a[i+1],a[i+2])
        if(x>=0&&y>=0&&x<width&&y<height)ctx.fillRect(x-size/2,y-size/2,size,size)
      }
    }
    this.hits=[]
    if(!this.visible||this.band)return
    const used=new Set(),order=this.groups.map((_,i)=>i)
    const priority=i=>i===this.index?3:important(this.groups[i])?2:this.groups[i].type==='trader'?1:0
    order.sort((a,b)=>priority(a)-priority(b))
    ctx.textAlign='center';ctx.textBaseline='middle'
    ctx.font='bold 12px Segoe UI, sans-serif'
    for(const i of order){
      const g=this.groups[i]
      if(!this.enabled.has(g.type))continue
      const focus=this.index===i&&this.active(),big=priority(i)>0
      const size=big?10:5
      for(const p of this.report.results[i].pins){
        const [x,y]=project(p.x,p.z,p.h)
        if(x<0||y<0||x>width||y>height)continue
        const cell=(x/11|0)+','+(y/11|0)
        if(!big&&used.has(cell))continue
        used.add(cell)
        this.hits.push({x,y,p,i,size})
        ctx.fillStyle=colors[g.type];ctx.strokeStyle='#111c23';ctx.lineWidth=2
        ctx.beginPath();ctx.arc(x,y,size,0,Math.PI*2);ctx.fill();ctx.stroke()
        if(focus){ctx.strokeStyle='#fff6e5';ctx.beginPath();ctx.arc(x,y,size+2,0,Math.PI*2);ctx.stroke()}
        if(big){ctx.fillStyle='#161d21';ctx.fillText(marker(g),x,y+.5)}
      }
    }
    const label=this.demo?'Example pins':'Simulated locations'
    ctx.font='600 12px Segoe UI, sans-serif';ctx.textAlign='left'
    const tw=ctx.measureText(label).width
    ctx.fillStyle='#121d25e5';ctx.fillRect(22,74,tw+20,24)
    ctx.fillStyle='#f3cf94';ctx.fillText(label,32,86)
  }
  hit(e){
    if(!this.visible||!this.report||this.view.brushing||!e)return
    return this.hits.findLast(h=>(h.x-e.offsetX)**2+(h.y-e.offsetY)**2<=(h.size+4)**2)
  }
  hover(e){
    const hit=this.hit(e),tip=$('pinTip')
    tip.hidden=!hit
    if(!hit)return
    tip.textContent=this.groups[hit.i].label+' · '+coord(hit.p)
    tip.style.left=Math.max(4,Math.min(hit.x+12,this.view.canvas.clientWidth-tip.offsetWidth-4))+'px'
    tip.style.top=Math.max(4,hit.y-44)+'px'
  }
  pick(e){
    const hit=this.hit(e)
    if(!hit)return false
    this.select(hit.i,hit.p)
    return true
  }
}
