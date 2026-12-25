import {unzipSync,strFromU8} from 'fflate'
import {defaults,starter,paletteFor} from './world.js'
import {forestDefaults} from './forest.js'
import {readDoc,readHeight,readPaint,pack,unpack,category,fromRows,sourceMap} from './files.js'
import {$,dialog,esc,node,button,icon,toast} from './ui.js'

const token=document.querySelector('meta[name="worldsmith-local"]')?.content
let app,library,watching=false,loading=false
async function request(route,link={},body=null,mode=''){
  const {name:profile,revision,stamp}=link
  const q=new URLSearchParams({profile,revision,stamp,mode})
  const res=await fetch('/'+route+'?'+q,{method:'POST',headers:{'X-Worldsmith':token},body})
  if(!res.ok)throw Error((await res.json()).error||'Profile operation failed.')
  if(route==='open'||route==='draft')return new Uint8Array(await res.arrayBuffer())
  return res.json()
}
function problem(e){
  const message=e.message==='Failed to fetch'?'Local launcher disconnected. Restart Worldsmith.':e.message
  if($('modal').open)$('msg').textContent=message
  else toast(message,7000)
}
function badge(mod,label){
  const ok=mod.state==='installed'
  return `<span class="mod ${ok?'ok':''}">${label} · ${esc(ok?mod.version||'installed':mod.state)}</span>`
}
function disabled(item){
  return Object.entries(item.flags).filter(([,v])=>v.toLowerCase()==='false').map(([k])=>k)
}
function drawList(){
  if(!$('profileList')||!$('modal').open||!library)return
  const list=$('profileList')
  const y=list.scrollTop
  list.replaceChildren()
  if(!$('root').value)$('root').value=library.root
  $('countProfiles').textContent=library.exists?`${library.profiles.length} profile${library.profiles.length===1?'':'s'} · watching every 6 seconds`:'Folder unavailable. Check the path.'
  for(const p of library.profiles){
    const row=node('profileRow')
    row.innerHTML=`<div class="row"><strong>${esc(p.name)}</strong>${p.name===profiles.active?.name?'<small>Active</small>':''}</div>`
    if(p.error){row.append(node('error',esc(p.error)));list.append(row);continue}
    const warnings=disabled(p)
    row.insertAdjacentHTML('beforeend',`<div class="modList">${badge(p.ew,'Expand World Data')}${badge(p.bc,'Better Continents')}${p.spawns&&p.spawns.state!=='missing'?badge(p.spawns,'Expand World Spawns'):''}</div>
      <small>${p.count} YAML · ${esc(p.height|| (p.expected?'Missing '+p.expected.split(/[\\/]/).pop():'No linked heightmap'))}</small>`)
    if(warnings.length)row.append(node('hint','Disabled in config · '+esc(warnings.join(', '))))
    const actions=node('profileActions')
    actions.append(button('Open live files',()=>load(p,false),'outline small'))
    if(p.draft)actions.append(button('Open draft',()=>load(p,true),'primary small'))
    else actions.append(button('Link current project',()=>{
      if(!confirm(`Use ${p.name} as the home for this project? Save will write a draft there. Live files stay unchanged until you apply.`))return
      profiles.bind(p);app.getWorld().sourceStamp=p.stamp;$('modal').close()
      toast('Linked to '+p.name+' · Save writes a draft')
    },'small'))
    row.append(actions);list.append(row)
  }
  list.scrollTop=y
}
function accept(data){
  library=data
  const link=profiles.active
  if(link){
    const now=library.profiles.find(p=>p.name===link.name)
    const mismatch=!now||now.error||now.stamp!==link.stamp||now.revision!==link.revision
    $('profiles').classList.toggle('warning',!!mismatch)
    if(mismatch&&!profiles.changed)toast('Profile changed externally. Review Profiles before applying.',7000)
    profiles.changed=!!mismatch
    if($('linkStatus'))$('linkStatus').textContent=mismatch?'External changes detected. Reopen live files or download your draft.':'Connected · Save writes to Worldsmith in this profile.'
  }
  drawList()
}
async function scan(){
  if(watching||loading)return
  watching=true
  try{accept(await request('profiles'))}
  catch(e){if($('countProfiles'))$('countProfiles').textContent='Watcher disconnected. Restart the local launcher.'}
  finally{watching=false}
}
async function load(p,draft){
  if(loading)return
  if(app.dirty()&&!confirm('Discard unsaved changes and switch profiles?'))return
  loading=true
  $('modal').close();toast('Opening '+p.name+'…',30000)
  try{
    const bytes=await request(draft?'draft':'open',p)
    let w,link=p
    const notices=[]
    if(draft){
      w=unpack(bytes)
      for(const text of Object.values(w.files))readDoc(text)
      if(w.sourceStamp&&w.sourceStamp!==p.stamp){
        link={...p,stamp:w.sourceStamp}
        notices.push('Live files have changed since this draft. Apply is blocked until you review the live profile.')
      }
    }else{
      const parts=unzipSync(bytes)
      const info=JSON.parse(strFromU8(parts['profile.json']))
      link=info.profile
      const cfg=Object.entries(info.settings).map(([k,v])=>k+' = '+v).join('\n')
      const {next:settings}=app.parseConfig(cfg,{...defaults,...forestDefaults,amount:1,sea:.5})
      settings.scaleLocations=!!link.scaleLocations
      settings.randomLocations=!!link.randomLocations
      const yaml=Object.entries(parts).filter(([f])=>f.startsWith('yaml/')).map(([f,bytes])=>new File([bytes],f.slice(5)))
      const {imported:files,errors}=await app.parseYaml(yaml)
      notices.push(...errors)
      if(!Object.keys(files).some(f=>category(f)==='world')&&!yaml.some(f=>category(f.name)==='world')){
        files['expand_world.yaml']=fromRows(starter)
        notices.push('No world rules found. Starter rules are available in the draft.')
      }
      const missingMap=!parts['heightmap.png']
      const map=missingMap?{name:'Choose a heightmap',size:64,depth:16,pixels:new Uint16Array(4096)}:readHeight(parts['heightmap.png'],link.height)
      if(missingMap)notices.push('Choose a heightmap in Terrain. YAML editing is available.'+(link.expected?' Configured path: '+link.expected:''))
      const forest=parts['forestmap.png']?readHeight(parts['forestmap.png'],'forestmap.png'):null
      const rows=c=>Object.keys(files).filter(f=>category(f)===c).flatMap(f=>readDoc(files[f]).toJS())
      const palette=paletteFor(rows('world'),rows('biomes'))
      let paint=new Uint8Array(map.size**2)
      if(parts['biomemap.png']&&!missingMap){
        try{
          if(parts['biomemap.txt']){
            const colors=new Map(strFromU8(parts['biomemap.txt']).split(/\r?\n/).map(line=>line.toLowerCase().replaceAll(' ','').split(':')))
            for(const t of palette.slice(10)){
              const hex=colors.get(t[0].toLowerCase())?.replace('#','')
              if(/^[a-f0-9]{6}$/.test(hex))t[1]=hex
            }
          }
          paint=readPaint(parts['biomemap.png'],map.size,palette)
        }catch(e){notices.push('Biome map skipped · '+e.message)}
      }
      if(info.settings['Heightmap Override All']==='false'||info.settings.Rivers==='true')
        notices.push('This profile uses additional generation. Preview and map export assume Override All and no rivers.')
      w={name:p.name,map,missingMap,paint,forest,settings,palette,files,sourceStamp:link.stamp}
      w.originalPNG=parts['heightmap.png']
      if(!missingMap&&parts['source/curve.json']){
        try{
          const {curve,name}=JSON.parse(strFromU8(parts['source/curve.json']))
          const saved=sourceMap(parts['source/heightmap.png'],typeof name==='string'?name:link.height,curve)
          if(saved.map.size!==map.size||saved.map.pixels.some((v,i)=>v!==map.pixels[i]))throw Error('Changed live map')
          Object.assign(w,saved)
        }catch{notices.push('The live heightmap differs from its saved curve. Using the live PNG as the source. The earlier original remains in Worldsmith/sources.')}
      }
    }
    app.init(w,link)
    toast(p.name+(draft?' · draft':' · live files loaded'))
    if(notices.length)dialog('Profile notes',notices.map(t=>'<p>'+esc(t)+'</p>').join(''))
  }catch(e){problem(e)}
  finally{loading=false;scan()}
}

function show(){
  if(!token){
    dialog('r2modman profiles',`<p>Launch <strong>Start Worldsmith.cmd</strong> in the project folder to watch profiles and save changes locally.</p><p>This standalone page supports ZIPs and manual folder imports. Save a project ZIP before switching to the launcher.</p>`)
    return
  }
  const p=profiles.active
  dialog('r2modman profiles',`<div class="stack">
    <label class="field">Profiles folder<div class="row"><input id="root" value="${esc(library?.root||'')}" placeholder="%APPDATA%\\r2modmanPlus-local\\Valheim\\profiles">
    <button class="outline small" id="browseRoot" title="Browse for profiles">${icon('FolderOpen')}</button>
    <button class="outline small" id="setRoot">Watch</button></div></label>
    <small id="countProfiles">Scanning profiles…</small>
    ${p?`<div class="connection"><strong>${esc(p.name)}</strong><p id="linkStatus"></p><div class="profileActions"><button id="linkApply" class="primary small">Apply to profile…</button><button id="linkCopy" class="outline small">Download ZIP</button><button id="unlink" class="small">Unlink</button></div></div>`:''}
    <div id="profileList"></div></div>`)
  $('browseRoot').onclick=async()=>{
    try{
      const {path}=await request('browse')
      if(path&&$('root'))$('root').value=path
    }catch(e){problem(e)}
  }
  $('setRoot').onclick=async()=>{
    try{
      if(profiles.active&&!confirm('Disconnect the current profile and watch a different folder? Your open project will stay in memory.'))return
      const data=await request('root',{},$('root').value)
      profiles.bind(null);accept(data);show()
    }catch(e){problem(e)}
  }
  if(p){
    $('linkStatus').textContent=profiles.changed?'External changes detected. Reopen live files or download your draft.':'Connected · Save writes to Worldsmith in this profile.'
    $('unlink').onclick=()=>{profiles.bind(null);$('modal').close();toast('Unlinked. Save now downloads a ZIP.')}
    $('linkCopy').onclick=()=>{ $('modal').close();app.copy().catch(problem) }
    $('linkApply').onclick=()=>profiles.apply('yaml')
  }
  drawList();scan()
}
export const profiles={
  show,
  start(api){
    app=api
    $('profiles').onclick=show
    if(token){scan();setInterval(scan,6000)}
  },
  bind(item){
    this.active=item;this.changed=false
    $('profiles').classList.remove('warning')
    $('profiles').classList.toggle('linked',!!item)
    $('profileName').textContent=item?.name||'Profiles'
  },
  async save(data){
    const link=this.active
    const result=await request('save',link,data)
    link.revision=result.revision
  },
  apply(initial){
    const link=this.active,w=app.getWorld()
    const painted=w.paint.some(Boolean)
    const allowed=link.bc.state==='installed'&&!w.missingMap
    const names=Object.keys(w.files)
    const disabledFlags=disabled(link)
    dialog('Apply to '+link.name,`<p>Close Valheim first. Changed files are backed up under Worldsmith/backups in this profile. The draft will also be saved.</p>
      <label class="field">Apply<select id="applyMode">
      <option value="yaml">Changed YAML only</option>
      <option value="rules" ${allowed&&!painted?'':'disabled'}>YAML + terrain and forest · in-game rules</option>
      <option value="bake" ${allowed?'':'disabled'}>YAML + terrain, forest and full biome map</option></select></label>
      <p id="applyInfo"></p><details><summary>${names.length} project files</summary><pre>${esc(names.join('\n'))}</pre></details>
      ${disabledFlags.length?'<p>Check disabled settings · '+esc(disabledFlags.join(', '))+'</p>':''}
      <p class="error" id="applyWarning"></p>`,async()=>{
      const mode=$('applyMode').value
      app.validateWorld(mode)
      const btn=$('dialog').querySelector('.primary')
      btn.disabled=true;btn.textContent='Applying…'
      try{
        const result=await request('apply',link,pack(w,mode,link.old,'',true),mode)
        this.bind(result.profile);w.sourceStamp=result.profile.stamp
        await this.save(pack(w,'project'))
        app.saved()
        toast(result.count?`Applied ${result.count} files · backup in ${result.backup}`:'Draft saved · no live changes',8000)
      }finally{btn.disabled=false;btn.textContent='Apply changes'}
    },'Apply changes')
    const mode=$('applyMode')
    mode.value=allowed&&(initial!=='rules'||!painted)?initial:'yaml'
    const blocked=this.changed||link.ew.state!=='installed'
    $('dialog').querySelector('.primary').disabled=blocked
    $('applyWarning').textContent=this.changed?'Profile changed. Reopen live files before applying.':
      blocked?'Enable one copy of Expand World Data first.':!allowed?'Map export needs an enabled Better Continents installation and a linked heightmap.':''
    mode.onchange=()=>{
      $('applyInfo').textContent=mode.value==='yaml'?'Only changed Expand World files are written. Maps, paint and mod settings stay in the draft.':
        'Creates a new maps folder, switches Better Continents to it, and merges Override All settings. Other maps from the previous folder will no longer be loaded. '+(Object.hasOwn(link.flags,'World data')?'World data will be switched ':'Set World data manually to ')+(mode.value==='bake'?'off.':'on.')
    }
    mode.onchange()
    app.preflight()
  }
}
