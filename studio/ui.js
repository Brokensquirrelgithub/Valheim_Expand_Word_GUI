import {createElement,MapPin,Settings,Trees,Mountain,Brush,ListFilter,Files,Pencil,Undo2,Redo2,FolderOpen,Save,Download,
  CircleHelp,ChevronRight,Box,Map,Layers,Plus,Minus,Scan,Grid3x3,Fingerprint,Camera,Globe,
  PawPrint,Waves,Image,SlidersHorizontal,Eye,RotateCcw,Upload,X,Mouse,Move,Rotate3d,Trash2,
  ChevronDown,ChevronUp,Copy,FileCode2,FolderInput,FileInput,Eraser,Hand,SunSnow,FilePlus2,Check} from 'lucide'

const icons={MapPin,Settings,Trees,Mountain,Brush,ListFilter,Files,Pencil,Undo2,Redo2,FolderOpen,Save,Download,
  CircleHelp,ChevronRight,Box,Map,Layers,Plus,Minus,Scan,Grid3x3,Fingerprint,Camera,Globe,
  PawPrint,Waves,Image,SlidersHorizontal,Eye,RotateCcw,Upload,X,Mouse,Move,Rotate3d,Trash2,
  ChevronDown,ChevronUp,Copy,FileCode2,FolderInput,FileInput,Eraser,Hand,SunSnow,FilePlus2,Check}
export const $=id=>document.getElementById(id)
export const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const icon=k=>createElement(icons[k]).outerHTML
export const swatch=c=>`<span class="swatch" style="background:#${c}"></span>`
export const pretty=k=>String(k).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase())
export function button(label,action,cls='',title=''){
  const el=document.createElement('button')
  el.type='button';el.className=cls;el.innerHTML=label;el.title=title
  el.onclick=action
  return el
}
export function node(cls,html=''){
  const d=document.createElement('div');d.className=cls;d.innerHTML=html;return d
}
export function dialog(title,html,action,label='Done'){
  const d=$('dialog')
  d.innerHTML=`<div class="row"><h2>${esc(title)}</h2><button title="Close">${icon('X')}</button></div>${html}<div class="error" id="msg"></div>`
  const close=()=>$('modal').close()
  d.querySelector('button').onclick=close
  if(action){
    const row=node('actions')
    row.append(button('Cancel',close),button(label,async()=>{
      try{await action();close()}catch(e){$('msg').textContent=e.message}
    },'primary'))
    d.append(row)
  }
  $('modal').showModal()
}
let timer
export function toast(s,ms=3600){
  $('toast').textContent=s;$('toast').style.display='block'
  clearTimeout(timer);timer=setTimeout(()=>$('toast').style.display='none',ms)
}
export function download(name,bytes){
  const a=document.createElement('a')
  a.download=name
  a.href=URL.createObjectURL(bytes instanceof Blob?bytes:new Blob([bytes]))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
