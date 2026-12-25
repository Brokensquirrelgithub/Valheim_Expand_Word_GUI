import * as T from 'three'
import {clamp,probe,raster} from './world.js'
import {baseForest,forestAt,markers} from './forest.js'
import {elevationCode} from './spawns.js'

// Store the high and low bytes in separate channels for filtered 16-bit heights
// even on GPUs without float texture filtering. UV (0,0) is the northwest.
const heights=`
uniform sampler2D dem;
uniform sampler2D paint, zones, modifiers;
uniform float zoneSize, adjusted, previewId;
float zone(vec2 p,float sizePx){
  if(previewId>0.)return (previewId+.5)/256.;
  float id=texture2D(paint,(p*(sizePx-1.)+.5)/sizePx).r*255.;
  if(id<.5)id=texture2D(zones,(p*(zoneSize-1.)+.5)/zoneSize).r*255.;
  return (floor(id+.5)+.5)/256.;
}
uniform float pixels, radius, edge, sea, amount, blend, add, mask, relief;
float raw(vec2 p){
  vec2 h=texture2D(dem,(p*(pixels-1.)+.5)/pixels).rg;
  return dot(h,vec2(256.,1.))/257.;
}
float elevation(vec2 p){
  float h=raw(p);
  float y=h*(amount*blend*mix(1.,h,mask)+add)-.15+1.-2.*sea;
  float d=length(p*2.-1.)*(radius+edge)-radius;
  y=mix(y,-.2,clamp(d/edge,0.,1.));
  y=mix(y,-2.,clamp((d-edge+10.)*.1,0.,1.));
  y=200.*y-30.;
  if(adjusted==0.)return y;
  float slot=zone(p,pixels);
  vec4 m=texture2D(modifiers,vec2(slot,.25));
  vec3 bounds=texture2D(modifiers,vec2(slot,.75)).rgb;
  y=y*m.x+m.y;
  if(y<0.)y*=m.z;
  float dir=bounds.z<0.?-1.:1.;
  if(y>bounds.y)y=bounds.y+dir*pow(y-bounds.y,abs(bounds.z));
  if(y<bounds.x)y=bounds.x-dir*pow(bounds.x-y,abs(bounds.z));
  return y;
}
varying vec2 st;
`
const vert=heights+`
void main(){
  st=vec2(uv.x,1.-uv.y);
  vec3 q=position;
  q.z=max(0.,elevation(st))*relief/(radius+edge);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);
}`
const frag=heights+`
uniform sampler2D swatches;
uniform sampler2D forestBase,forestMask;
uniform sampler2D habitatTex;
uniform float showHabitat;
uniform vec4 habitatBand;
uniform float maskSize,forestAmount,forestAdd,forestMultiply;
uniform float beach, layer, grid, focusId, contours, snow, opacity;
float random2(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(random2(i),random2(i+vec2(1,0)),f.x),
             mix(random2(i+vec2(0,1)),random2(i+1.),f.x),f.y);
}
float line(float x,float w){
  return 1.-smoothstep(0.,max(.00001,fwidth(x)*w),abs(fract(x+.5)-.5));
}
void main(){
  vec2 p=st*2.-1.;
  float r=length(p);
  if(r>1.)discard;
  float h=elevation(st);
  float slot=zone(st,pixels);
  vec3 biome=texture2D(swatches,vec2(slot,.25)).rgb;
  float dx=max(1./pixels,max(fwidth(st.x),fwidth(st.y))*.6);
  vec2 du=vec2(dx,0.);
  vec2 grad=vec2(elevation(st+du)-elevation(st-du),elevation(st+du.yx)-elevation(st-du.yx));
  vec3 normal=normalize(vec3(-grad,dx*(radius+edge)*.88));
  vec3 sun=normalize(vec3(-.72,-.68,.72));
  float light=dot(normal,sun);
  float rough=1.-normal.z;
  float grain=noise(st*980.)*.45+noise(st*380.)*.35+noise(st*105.)*.2;
  float slope=rough*.9+grain*.16;
  float shade=.69+.55*light+.17*(grain-.5);
  vec3 col;
  if(h<=0.){
    float depth=-h;
    float wave=noise(st*vec2(160.,1250.)+noise(st*52.)*4.);
    col=mix(vec3(.21,.55,.57),vec3(.055,.25,.33),smoothstep(0.,12.,depth));
    col=mix(col,vec3(.025,.12,.20),smoothstep(9.,42.,depth));
    col+=.023*(wave-.5)+.018*(grain-.5);
    col+=vec3(.43,.40,.31)*(1.-smoothstep(.0,1.35,depth))*(.46+wave*.54);
  }else{
    vec3 grass=mix(vec3(.48,.56,.28),vec3(.19,.34,.20),smoothstep(2.,42.,h));
    grass+=vec3(.12,.09,.045)*(noise(st*55.)-.5);
    vec4 tint=texture2D(swatches,vec2(slot,.75));
    grass=mix(grass,tint.rgb,.72*tint.a);
    vec3 stone=mix(vec3(.38,.35,.30),vec3(.56,.54,.5),grain);
    col=mix(grass,stone,smoothstep(.24,.68,slope+(h/snow)*.23));
    float frost=smoothstep(snow*.76,snow*1.22,h+snow*((grain-.5)*.34-rough*.48));
    col=mix(col,vec3(.91,.94,.95),frost);
    col=mix(col,vec3(.84,.74,.54),1.-smoothstep(beach*.38,beach+.01,h+rough*beach));
    col*=shade;
    col+=vec3(.012,.037,.071)*max(0.,1.-light);
  }
  if(layer==1.){
    vec3 tinted=biome*mix(1.,shade,.58);
    float strength=opacity*mix(.35+.65*smoothstep(.9,1.,opacity),1.,step(0.,h));
    col=mix(col,tinted,strength);
  }
  if(layer==2.)col=vec3(raw(st));
  if(layer==3.)col=mix(vec3(.065,.23,.33),mix(vec3(.33,.58,.39),vec3(.95,.80,.54),smoothstep(0.,100.,h)),step(0.,h))*shade;
  if(layer==3.)col=mix(col,vec3(1.),smoothstep(100.,250.,h));
  if(layer==4.&&h>0.){
    float n=texture2D(forestBase,(st*511.+.5)/512.).r;
    if(maskSize>0.){
      float m=texture2D(forestMask,(st*(maskSize-1.)+.5)/maskSize).r;
      n=clamp(n*(1.-forestMultiply+forestMultiply*m)+m*forestAdd,0.,1.);
    }
    float f=clamp(1.850145-1.705074*n+1.-2.*forestAmount,.145071,1.850145);
    f*=texture2D(modifiers,vec2(slot,.25)).w;
    vec3 woods=mix(vec3(.055,.24,.18),vec3(.34,.59,.34),smoothstep(.25,1.15,f));
    vec3 field=mix(vec3(.66,.63,.36),vec3(.91,.78,.49),smoothstep(1.15,1.85,f));
    col=mix(col,(f<1.15?woods:field)*shade,.84);
  }
  if(contours==1.&&h>0.)col*=1.-.31*line(h/10.,1.)*(1.-smoothstep(4.,12.,fwidth(h)));
  vec2 km=p*(radius+edge)/1000.;
  if(grid==1.)col=mix(col,vec3(.86,.88,.78),max(line(km.x,1.),line(km.y,1.))*.25);
  if(focusId>0.&&floor(slot*256.)!=focusId)col=mix(col,vec3(dot(col,vec3(.299,.587,.114))),.74)*.42;
  if(showHabitat>0.){
    float hit=step(.99,texture2D(habitatTex,st).r);
    float depth=max(0.,-h);
    if((h<=0.&&habitatBand.x>=0.)||h<habitatBand.x||h>habitatBand.y||
       depth<habitatBand.z||(habitatBand.w>0.&&depth>habitatBand.w)||r*(radius+edge)>radius)hit=0.;
    vec3 muted=h<=0.?col*.85:mix(col,vec3(dot(col,vec3(.299,.587,.114))),.5)*.5;
    col=mix(muted,mix(col,vec3(1.,.69,.22),.72),hit);
  }
  gl_FragColor=vec4(col,1.);
}`

function texture(data,width,height,format,linear=false){
  const t=new T.DataTexture(data,width,height,format)
  if(linear)t.minFilter=t.magFilter=T.LinearFilter
  t.needsUpdate=true
  return t
}

export class View {
  constructor(canvas,onPoint,onStroke){
    this.canvas=canvas
    this.onPoint=onPoint
    this.onStroke=onStroke
    this.layer=0
    this.grid=false
    this.contours=false
    this.mode=3
    this.az=0
    this.tilt=.88
    this.center=new T.Vector3()
    this.zoom=1
    const gl=canvas.getContext('webgl2',{antialias:true,alpha:true})
    if(gl) {
      this.renderer=new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true})
      this.scene=new T.Scene()
      this.camera=new T.OrthographicCamera(-1,1,1,-1,.01,50)
      this.uniforms={}
      const material=new T.ShaderMaterial({uniforms:this.uniforms,vertexShader:vert,fragmentShader:frag,side:T.DoubleSide})
      this.surface=new T.Mesh(new T.PlaneGeometry(2,2,600,600),material)
      this.surface.rotation.x=-Math.PI/2
      this.scene.add(this.surface)
      this.trees=new T.Points(new T.BufferGeometry(),new T.ShaderMaterial({
        uniforms:{lift:{value:0},size:{value:6},selected:{value:false}},
        vertexShader:`
          uniform float lift,size;
          void main(){
            vec3 p=position;
            p.y=p.y*lift+.001;
            gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
            gl_Position.z-=.00015;
            gl_PointSize=size;
          }`,
        fragmentShader:`
          uniform bool selected;
          void main(){
            vec2 p=gl_PointCoord;
            float x=abs(p.x-.5);
            float w=p.y<.47?p.y*.56:p.y<.8?(p.y-.23)*.67:.065;
            if(x>w+.04)discard;
            vec3 ink=selected?vec3(1.,.75,.24):vec3(.025,.13,.09);
            if(x>w)ink=selected?vec3(.17,.11,.035):vec3(.73,.86,.53);
            gl_FragColor=vec4(ink,.92);
          }`,transparent:true,depthWrite:false
      }))
      this.trees.frustumCulled=false
      this.scene.add(this.trees)
      const wall=new T.Mesh(new T.CylinderGeometry(.998,.998,.034,384,1,true),
        new T.MeshBasicMaterial({color:0x102e3a}))
      wall.position.y=-.018
      this.scene.add(wall)
      const ring=new T.Mesh(new T.RingGeometry(1.008,1.010,512),new T.MeshBasicMaterial({color:0xa78d5d,side:T.DoubleSide}))
      ring.rotation.x=-Math.PI/2
      ring.position.y=-.035
      this.scene.add(ring)
      const lines=[]
      for(let i=0;i<180;i++){
        const a=i*Math.PI/90,b=i%15===0?1.046:i%5===0?1.034:1.023
        for(const r of [1.014,b])lines.push(Math.sin(a)*r,-.035,Math.cos(a)*r)
      }
      const ticks=new T.BufferGeometry()
      ticks.setAttribute('position',new T.Float32BufferAttribute(lines,3))
      this.scene.add(new T.LineSegments(ticks,new T.LineBasicMaterial({color:0x948265})))
    } else {
      this.mode=2
      this.ctx=canvas.getContext('2d')
    }
    this.bind()
    new ResizeObserver(()=>this.render()).observe(canvas)
  }
  uniform(k,v){
    const u=this.uniforms[k]??={value:null}
    if(u.value?.isTexture)u.value.dispose()
    u.value=v
  }
  setSpawnMask(result){
    if(this.spawnMask===result)return
    this.spawnMask=result
    const n=result?.n??1
    if(this.renderer)this.uniform('habitatTex',texture(result?.mask??new Uint8Array(1),n,n,T.RedFormat))
    this.stale=true
    this.render()
  }
  update(world){
    this.world=world
    const {map,paint,palette}=world,n=map.size
    if(this.renderer){
      if(!this.uniforms.habitatTex)this.uniform('habitatTex',texture(new Uint8Array(1),1,1,T.RedFormat))
      if(this.map!==map){
        const rg=new Uint8Array(n*n*2)
        for(let i=0;i<map.pixels.length;i++){rg[i*2]=map.pixels[i]>>8;rg[i*2+1]=map.pixels[i]}
        this.uniform('dem',texture(rg,n,n,T.RGFormat,true))
        this.uniform('pixels',n)
        this.map=map
      }
      if(this.paint!==paint){
        this.uniform('paint',texture(paint,n,n,T.RedFormat))
        this.paint=paint
      }
      const rgb=new Uint8Array(2048),mods=new Float32Array(2048)
      palette.forEach((t,i)=>{
        const style=world.styles[i],c=parseInt(style.map,16),g=parseInt(style.terrain,16)
        rgb.set([c>>16,c>>8,c,255],i*4)
        rgb.set([g>>16,g>>8,g,style.custom?255:0],1024+i*4)
        mods.set([style.scale,style.delta,style.depth,style.forest],i*4)
        mods.set([style.low,style.high,style.excess,0],1024+i*4)
      })
      const params=new T.DataTexture(mods,256,2,T.RGBAFormat,T.FloatType)
      params.needsUpdate=true
      this.uniform('modifiers',params)
      this.uniform('swatches',texture(rgb,256,2,T.RGBAFormat))
      this.uniform('adjusted',Number(world.styles.some(s=>s.scale!==1||s.delta||s.depth!==1||s.low!==-1000||s.high!==10000)))
      if(!this.uniforms.zones){
        this.uniform('zones',texture(new Uint8Array(1),1,1,T.RedFormat))
        this.uniform('zoneSize',1)
      }
    }
    this.changed()
  }
  changed(){
    this.forestChanged()
    this.stale=true
    this.render()
    clearTimeout(this.timer)
    if(this.renderer&&(this.layer===1||this.focus||this.uniforms.adjusted.value||this.world.styles.some(s=>s.custom||s.forest!==1))){
      this.timer=setTimeout(()=>{
        const n=Math.min(1280,this.world.map.size)
        this.uniform('zones',texture(raster(this.world,n),n,n,T.RedFormat))
        this.uniform('zoneSize',n)
        this.render()
      },45)
    }
  }
  forestChanged(){
    this.stale=true
    this.needsTrees=true
    if(this.layer===4||this.showTrees)baseForest(this.world)
    if(this.renderer){
      const {base,forest}=this.world
      if(!this.uniforms.forestBase||base!==this.lastBase){
        this.lastBase=base
        this.uniform('forestBase',this.forestTexture(base))
      }
      if(!this.uniforms.forestMask||forest!==this.lastForest){
        this.lastForest=forest
        this.uniform('forestMask',this.forestTexture(forest))
        this.uniform('maskSize',forest?.size||0)
      }
    }
    this.render()
  }
  forestTexture(map){
    const n=map?.size||1
    const data=new Uint8Array(n*n)
    if(map)for(let i=0;i<data.length;i++)data[i]=map.pixels[i]>>8
    return texture(data,n,n,T.RedFormat,true)
  }
  forestPainted(indices){
    if(this.renderer&&this.lastForest===this.world.forest&&this.lastForest){
      const t=this.uniforms.forestMask.value
      for(const i of indices)t.image.data[i]=this.lastForest.pixels[i]>>8
      t.needsUpdate=true
    }
    this.forestChanged()
  }
  painted(){
    this.needsTrees=true
    if(this.renderer)this.uniforms.paint.value.needsUpdate=true
    this.stale=true
    this.render()
  }
  fit(){
    this.center.set(0,0,0);this.az=0;this.zoom=1;this.tilt=.88
    this.render()
  }
  get angle(){return this.mode===2?Math.PI/2:this.tilt}
  get bearing(){return this.mode===2?0:this.az}
  get scale(){
    const {clientWidth:w,clientHeight:h}=this.canvas
    return Math.min(w*.447,h*(this.mode===2?.414:.518))*this.zoom
  }
  render(){
    if(this.queued)return
    this.queued=true
    requestAnimationFrame(()=>{
      this.queued=false
      if(!this.world)return
      const {clientWidth:w,clientHeight:h}=this.canvas
      if(!w||!h)return
      this.overlay?.(w,h)
      document.querySelector('#needle').style.transform=`rotate(${this.bearing}rad)`
      document.querySelector('#zoom').textContent=Math.round(this.zoom*100)+'%'
      const length=1000*(2**Math.round(Math.log2(95*(this.world.settings.radius+this.world.settings.edge)/this.scale/1000)))
      const bar=document.querySelector('#scale')
      bar.style.width=length*this.scale/(this.world.settings.radius+this.world.settings.edge)+'px'
      bar.textContent=length>=1000?length/1000+' km':length+' m'
      if(this.showTrees&&this.needsTrees){
        this.needsTrees=false
        this.locations=markers(this.world,this.vegetation,this.focus,this.previewId)
        if(this.renderer){
          this.trees.geometry.dispose()
          this.trees.geometry=new T.BufferGeometry()
          this.trees.geometry.setAttribute('position',new T.BufferAttribute(this.locations,3))
        }
      }
      if(!this.renderer)return this.flat(w,h)
      const scale=this.scale, az=this.bearing,a=this.angle
      const dpi=Math.min(2,devicePixelRatio)
      if(this.canvas.width!==Math.floor(w*dpi)||this.canvas.height!==Math.floor(h*dpi))this.renderer.setSize(w*dpi,h*dpi,false)
      const cam=this.camera
      cam.right=w/(2*scale);cam.left=-cam.right
      cam.top=h/(2*scale);cam.bottom=-cam.top
      cam.position.set(Math.sin(az)*Math.cos(a),Math.sin(a),Math.cos(az)*Math.cos(a)).multiplyScalar(10).add(this.center)
      cam.up.set(-Math.sin(az)*Math.sin(a),Math.cos(a),-Math.cos(az)*Math.sin(a))
      cam.lookAt(this.center);cam.updateProjectionMatrix()
      for(const [k,v] of Object.entries(this.world.settings))if(typeof v==='number')this.uniform(k,v)
      this.uniform('relief',this.mode===2?0:this.world.settings.relief)
      this.uniform('snow',this.world.snow)
      this.uniform('layer',this.layer)
      this.uniform('focusId',this.focus||0)
      this.uniform('showHabitat',Number(!!this.spawnMask))
      this.uniform('habitatBand',this.spawnMask?.band??[0,0,0,0])
      this.uniform('previewId',this.previewId||0)
      this.uniform('grid',Number(this.grid))
      this.uniform('contours',Number(this.contours))
      this.trees.visible=!!this.showTrees
      const u=this.trees.material.uniforms
      u.size.value=dpi*clamp(7*Math.sqrt(this.zoom),5,17)
      u.lift.value=this.mode===2?0:this.world.settings.relief
      u.selected.value=!!this.vegetation
      this.renderer.render(this.scene,cam)
    })
  }
  // Software path for PCs where WebGL is disabled.
  flat(w,h){
    const c=this.ctx,r=this.scale
    this.canvas.width=w;this.canvas.height=h
    if(this.stale){
      const n=Math.min(1000,this.world.map.size), img=c.createImageData(n,n)
      for(let j=0;j<n;j++)for(let i=0;i<n;i++){
        const u=i/(n-1),v=j/(n-1)
        if(Math.hypot(u-.5,v-.5)>.5)continue
        const {height:z,id,d}=probe(this.world,u,v,this.previewId)
        let rgb=z<=0?0x195669:z<this.world.settings.beach?0xd7bf8e:z>this.world.snow?0xe4edf3:0x658349
        const style=this.world.styles[id]
        if(style.custom&&z>this.world.settings.beach&&z<this.world.snow)rgb=parseInt(style.terrain,16)
        if(this.layer===1)rgb=parseInt(style.map,16)
        if(this.layer===2)rgb=Math.round(this.world.map.pixels[Math.round(v*(this.world.map.size-1))*this.world.map.size+Math.round(u*(this.world.map.size-1))]/257)*65793
        if(this.layer===3)rgb=z<0?0x194456:z>100?0xf5eecc:0xb69c63
        if(this.layer===4&&z>0)rgb=forestAt(this.world,u,v,id)<1.15?0x347752:0xc4ac69
        let dim=this.focus&&id!==this.focus ? .4 : 1
        if(this.spawnMask){
          const {n:size,mask}=this.spawnMask
          if(d<=this.world.settings.radius&&!elevationCode(this.spawnMask.band,z)&&mask[Math.min(size-1,Math.floor(v*size))*size+Math.min(size-1,Math.floor(u*size))]===255)rgb=0xefaf43
          else dim=z<=0?.85:.5
        }
        img.data.set([(rgb>>16)*dim,((rgb>>8)&255)*dim,(rgb&255)*dim,255],4*(j*n+i))
      }
      this.buffer=document.createElement('canvas')
      this.buffer.width=this.buffer.height=n
      this.buffer.getContext('2d').putImageData(img,0,0)
      this.stale=false
    }
    c.drawImage(this.buffer,w/2-r*(1+this.center.x),h/2-r*(1+this.center.z),2*r,2*r)
    if(this.showTrees){
      c.fillStyle=this.vegetation?'#ffbe3d':'#0c3427'
      for(let i=0;i<this.locations.length;i+=3)c.fillText('▲',w/2+r*(this.locations[i]-this.center.x)-3,h/2+r*(this.locations[i+2]-this.center.z)+3)
    }
  }
  offset(x,y){
    const a=this.bearing,d=y/Math.sin(this.angle)
    return new T.Vector3(x*Math.cos(a)+d*Math.sin(a),0,-x*Math.sin(a)+d*Math.cos(a)).divideScalar(this.scale)
  }
  point(e){
    const box=this.canvas.getBoundingClientRect()
    const p=this.offset(e.clientX-box.left-box.width/2,e.clientY-box.top-box.height/2).add(this.center)
    if(this.mode===3){
      const s=this.world.settings
      const ray=new T.Vector3(Math.sin(this.az),0,Math.cos(this.az)).multiplyScalar(s.relief/(s.radius+s.edge)/Math.tan(this.tilt))
      const at=h=>probe(this.world,(p.x+h*ray.x+1)/2,(p.z+h*ray.z+1)/2,this.previewId).height
      // March from camera toward the sea plane, then refine the nearest intersection.
      const top=Math.max(0,(s.amount*s.blend+Math.max(0,s.add)+.7-2*s.sea)*200)
      const step=Math.max(1,top/128)
      for(let h=top;h>0;h-=step)if(at(h)>=h){
        let lo=h,hi=h+step
        for(let k=0;k<9;k++){const m=(lo+hi)/2;if(at(m)>m)lo=m;else hi=m}
        p.addScaledVector(ray,lo);break
      }
    }
    return Math.hypot(p.x,p.z)<=1?[(1+p.x)/2,(1+p.z)/2]:null
  }
  magnify(by,x=0,y=0){
    const old=this.offset(x,y)
    this.zoom=clamp(this.zoom*by,.55,40)
    this.center.add(old.sub(this.offset(x,y)))
    this.render()
  }
  bind(){
    const el=this.canvas
    let drag=null
    el.oncontextmenu=e=>e.preventDefault()
    el.onwheel=e=>{
      e.preventDefault()
      this.magnify(Math.exp(clamp(-e.deltaY*.0014,-.6,.6)),e.offsetX-el.clientWidth/2,e.offsetY-el.clientHeight/2)
    }
    el.onpointerdown=e=>{
      if(!this.world||drag)return
      const p=this.point(e),left=e.button===0&&!e.shiftKey
      const brush=this.brushing&&left&&p
      drag={x:e.clientX,y:e.clientY,brush,orbit:!brush&&left&&this.mode===3,click:left&&!brush?p:null}
      el.setPointerCapture(e.pointerId)
      if(brush)this.onStroke('start',p)
    }
    el.onpointermove=e=>{
      if(!this.world)return
      if(drag){
        const x=e.clientX-drag.x,y=e.clientY-drag.y
        if(x||y)drag.click=null
        drag.x=e.clientX;drag.y=e.clientY
        if(drag.brush)this.onStroke('move',this.point(e))
        else if(drag.orbit){this.az-=x*.006;this.tilt=clamp(this.tilt+y*.005,.14,1.56)}
        else this.center.sub(this.offset(x,y))
        this.render()
      }
      this.onPoint(this.point(e),e)
    }
    el.onpointerup=e=>{if(drag?.click)this.onPick?.(drag.click,e)}
    el.onlostpointercapture=()=>{if(drag?.brush)this.onStroke('end');drag=null}
    el.onpointerleave=()=>this.onPoint(null)
  }
}
