import {$,icon,esc,download} from './ui.js'
import {curveTable,adjusted,linear,applyCurve} from './curves.js'
import {clamp} from './world.js'
import {heightPNG} from './files.js'

const presets={
  'Lift lowlands':[[0,0],[12,12],[35,50],[82,82],[104,104],[255,255]],
  'Soften peaks':[[0,0],[90,90],[120,120],[200,172],[255,205]],
  'Increase contrast':[[0,0],[54,38],[178,203],[255,255]],
  'Lower midtones':[[0,0],[24,24],[106,78],[220,220],[255,255]]
}
const graphSize=256,pad=8
const px=x=>x+pad,py=y=>255-y+pad
const copy=curve=>structuredClone(curve)

export class CurvePanel{
  constructor(actions){Object.assign(this,actions)}
  render(){
    const world=this.getWorld(),original=world.originalMap
    this.index=0
    this.draft=copy(world.curve)
    this.bins=new Uint32Array(256)
    for(const n of original.pixels)this.bins[n>>8]++
    $('panel').innerHTML=`<section class="block stack" id="heightCurves">
      <div class="row"><h2>Height curves</h2><button class="small outline" id="curveDone">${icon('Check')}Done</button></div>
      <select id="curvePreset" aria-label="Curve preset"><option value="">Custom curve</option>${Object.keys(presets).map(s=>'<option>'+s+'</option>').join('')}</select>
      <canvas id="curveGraph" width="542" height="542" tabindex="0" aria-label="Height curve. Click to add a point. Drag or use arrow keys to adjust. Delete removes a point."></canvas>
      <div class="row hint"><span>Low elevations</span><span>Peaks</span></div>
      <div class="row">
        <label class="field">Input<input id="curveInput" type="number" min="0" max="255"></label>
        <label class="field">Output<input id="curveOutput" type="number" min="0" max="255"></label>
        <button id="curveRemove" title="Remove selected point" class="small outline">${icon('Trash2')}</button>
      </div>
      <small>Click to add a point. Drag up to raise terrain or down to lower it. Add anchor points to protect other heights.</small>
      <div class="row"><button class="small outline" id="curveBefore">${icon('Eye')}Hold for original</button>
      <button class="small outline" id="curveReset">${icon('RotateCcw')}Reset curve</button></div>
      </section>
      <section class="block stack" id="curveScope"><label class="check"><input id="curveLocal" type="checkbox">Limit to a circle</label>
        <div id="curveRegion" class="stack">
          <button class="outline small" id="curveCenter">${icon('MapPin')}Set center on map</button>
          <div class="fields">
          <label class="field">Radius (m)<input type="number" min="1" id="curveRadius"></label>
          <label class="field">Feather (%)<input type="number" min="0" max="100" id="curveFeather"></label>
          </div>
        </div>
        <small id="curveHint"></small></section>
      <section class="block stack">
        <strong class="ellipsis">${esc(original.name)}</strong>
        <small>Save the project to keep your original PNG and editable curve. Game exports use the resulting 16-bit heightmap.</small>
        <div class="row"><button id="originalPNG" class="outline small">${icon('Download')}Original</button>
        <button id="editedPNG" class="outline small">${icon('Download')}Edited PNG</button></div>
      </section>`
    const canvas=$('curveGraph')
    const locate=e=>{
      const b=canvas.getBoundingClientRect()
      return [clamp(Math.round((e.clientX-b.left)/b.width*271-pad),0,255),clamp(255-Math.round((e.clientY-b.top)/b.height*271-pad),0,255)]
    }
    canvas.onpointerdown=e=>{
      if(e.button!==0||this.dragging)return
      canvas.focus()
      const [x,y]=locate(e),p=this.draft.points
      let distance=10,idx=-1
      p.forEach(([a,b],i)=>{const d=Math.hypot(a-x,b-y);if(d<distance){idx=i;distance=d}})
      if(idx===-1){
        idx=p.findIndex(t=>t[0]===x)
        if(idx===-1){
          if(p.length>=32)return
          idx=p.findIndex(t=>t[0]>x)
          p.splice(idx,0,[x,y])
        }else p[idx][1]=y
        this.preview()
      }
      this.index=idx;this.dragging=true
      canvas.setPointerCapture(e.pointerId);this.draw()
    }
    canvas.onpointermove=e=>{
      if(!this.dragging)return
      this.move(...locate(e));this.preview()
    }
    canvas.onlostpointercapture=()=>{
      if(!this.dragging)return
      this.dragging=false;this.commit()
    }
    canvas.onkeydown=e=>{
      const [x,y]=this.draft.points[this.index],step=e.shiftKey?10:1
      if(e.key==='Delete'||e.key==='Backspace')return $('curveRemove').click()
      if(!e.key.startsWith('Arrow'))return
      e.preventDefault()
      this.move(x+step*((e.key==='ArrowRight')-(e.key==='ArrowLeft')),y+step*((e.key==='ArrowUp')-(e.key==='ArrowDown')))
      this.commit()
    }
    for(const id of ['curveInput','curveOutput'])$(id).onchange=()=>{
      const v=$(id).valueAsNumber
      if(!Number.isFinite(v))return this.draw()
      const [x,y]=this.draft.points[this.index]
      this.move(id==='curveInput'?v:x,id==='curveOutput'?v:y)
      this.commit()
    }
    $('curveRemove').onclick=()=>{
      const p=this.draft.points
      if(this.index===0||this.index===p.length-1)return
      p.splice(this.index,1);this.index--;this.commit()
    }
    $('curvePreset').onchange=e=>{
      if(!presets[e.target.value])return
      this.draft.points=copy(presets[e.target.value]);this.index=1;this.commit(true)
    }
    $('curveReset').onclick=()=>{this.draft=linear();this.index=0;this.commit()}
    const before=$('curveBefore')
    before.onpointerdown=e=>{
      if(e.button!==0)return
      before.setPointerCapture(e.pointerId);this.previewOriginal(true)
    }
    before.onlostpointercapture=()=>this.previewOriginal(false)
    before.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();this.previewOriginal(true)}}
    before.onkeyup=before.onblur=()=>this.previewOriginal(false)
    $('curveDone').onclick=this.done
    $('curveLocal').onchange=e=>{
      this.draft.region=e.target.checked?{u:.5,v:.5,radius:.16,feather:.35}:null
      this.commit()
    }
    $('curveCenter').onclick=()=>{
      this.picking=!this.picking
      this.regionControls()
    }
    $('curveRadius').onchange=e=>{
      const span=this.span()
      this.draft.region.radius=clamp(e.target.valueAsNumber||1,1,span)/span;this.commit()
    }
    $('curveFeather').onchange=e=>{
      this.draft.region.feather=clamp(e.target.valueAsNumber||0,0,100)/100;this.commit()
    }
    $('originalPNG').onclick=()=>download('original-heightmap.png',world.originalPNG??heightPNG(original))
    $('editedPNG').onclick=()=>download('heightmap.png',heightPNG(world.map))
    this.draw();this.regionControls()
  }
  span(){
    const s=this.getWorld().settings
    return (s.radius+s.edge)*2
  }
  leave(){
    clearTimeout(this.timer);this.timer=null
    if(this.comparing||this.dragging)this.view.update(this.getWorld())
    this.picking=this.comparing=this.dragging=false
    $('curveOverlay').hidden=true
    $('view').classList.remove('picking')
  }
  previewOriginal(on){
    if(!this.active()||!!this.comparing===on)return
    this.comparing=on
    const w=this.getWorld()
    this.view.update(on?{...w,map:w.originalMap}:w)
    $('curveBefore').classList.toggle('active',on)
    this.regionControls()
  }
  move(x,y){
    const p=this.draft.points,i=this.index
    p[i]=[i===0||i===p.length-1?p[i][0]:clamp(Math.round(x),p[i-1][0]+1,p[i+1][0]-1),clamp(Math.round(y),0,255)]
    this.draw()
  }
  preview(){
    if(this.timer)return
    this.timer=setTimeout(()=>{
      this.timer=null
      if(!this.active())return
      const w=this.getWorld()
      this.view.update({...w,map:applyCurve(w.originalMap,this.draft)})
    },55)
  }
  commit(preset=false){
    clearTimeout(this.timer);this.timer=null
    this.picking=false
    if(!preset)$('curvePreset').value=''
    this.save(copy(this.draft))
    this.draw();this.regionControls()
  }
  regionControls(){
    const r=this.draft.region
    $('curveLocal').checked=!!r
    $('curveRegion').hidden=!r
    $('curveOverlay').hidden=!r||!!this.comparing
    $('view').classList.toggle('picking',!!this.picking)
    if(r){
      $('curveRadius').max=this.span()
      $('curveRadius').value=Math.round(r.radius*this.span())
      $('curveFeather').value=Math.round(r.feather*100)
      $('curveCenter').classList.toggle('active',!!this.picking)
    }
    $('curveHint').textContent=this.comparing?'Showing the original heightmap.':this.picking?'Click the map to set the center.':r?'The effect fades between the two rings. Moving the circle moves this adjustment.':'Applies across the full image.'
    this.view.render()
  }
  pick(p){
    if(!this.picking||!p)return
    const r=this.draft.region
    ;[r.u,r.v]=p;this.commit()
  }
  overlay(w,h){
    if($('curveOverlay').hidden)return
    const r=this.draft?.region
    if(!r)return
    const canvas=$('curveOverlay'),v=this.view
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d'),x=2*r.u-1-v.center.x,z=2*r.v-1-v.center.z
    const a=v.bearing,c=Math.cos(a),s=Math.sin(a),scale=v.scale
    ctx.translate(w/2+scale*(x*c-z*s),h/2+scale*(x*s+z*c)*Math.sin(v.angle))
    ctx.strokeStyle='#ffe1a6';ctx.lineWidth=1.5;ctx.shadowColor='#141916';ctx.shadowBlur=3
    for(const f of [1,1-r.feather]){
      const radius=scale*2*r.radius*f
      ctx.beginPath();ctx.ellipse(0,0,radius,radius*Math.sin(v.angle),0,0,2*Math.PI);ctx.stroke()
      ctx.setLineDash([4,4])
    }
  }
  draw(){
    const canvas=$('curveGraph'),ctx=canvas.getContext('2d')
    const p=this.draft.points,[x,y]=p[this.index],end=this.index===0||this.index===p.length-1
    $('curveInput').disabled=end;$('curveRemove').disabled=end
    $('curveInput').value=x;$('curveOutput').value=y
    $('curveBefore').disabled=!adjusted(this.draft)
    ctx.setTransform(2,0,0,2,0,0)
    ctx.fillStyle='#111a1f';ctx.fillRect(0,0,271,271)
    const max=Math.max(...this.bins)
    ctx.fillStyle='#31464d'
    this.bins.forEach((n,i)=>ctx.fillRect(px(i),py(0),1,-225*Math.sqrt(n/max)))
    ctx.strokeStyle='#a5c4ca36';ctx.lineWidth=1
    ctx.beginPath()
    for(let i=0;i<=4;i++){
      const n=i*255/4
      ctx.moveTo(px(n),py(0));ctx.lineTo(px(n),py(255))
      ctx.moveTo(px(0),py(n));ctx.lineTo(px(255),py(n))
    }
    ctx.stroke()
    ctx.strokeStyle='#98abb6';ctx.setLineDash([3,5])
    ctx.beginPath();ctx.moveTo(px(0),py(0));ctx.lineTo(px(255),py(255));ctx.stroke();ctx.setLineDash([])
    const lut=curveTable(p)
    ctx.beginPath();ctx.strokeStyle='#edc083';ctx.lineWidth=2
    for(let i=0;i<graphSize;i++)ctx.lineTo(px(i),py(lut[i*257]/257))
    ctx.stroke()
    p.forEach(([a,b],i)=>{
      ctx.beginPath();ctx.arc(px(a),py(b),i===this.index?5.5:4.5,0,Math.PI*2)
      ctx.fillStyle=i===this.index?'#f4cb8b':'#192329';ctx.fill()
      ctx.strokeStyle=i===this.index?'#ffefcc':'#edc083';ctx.lineWidth=1.7;ctx.stroke()
    })
  }
}
