import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {unzipSync,strFromU8} from 'fflate'
import {encode} from 'fast-png'
import {defaults,altitude,starter,compile,vanilla,probe,sample,paletteFor,raster} from '../studio/world.js'
import {heightPNG,biomePNG,readHeight,readPaint,pack,unpack,fromRows,readDoc,serialize,setValue,config} from '../studio/files.js'
import {validate} from '../studio/editor.js'
import {duplicates} from '../studio/files.js'
const s={...defaults,amount:1,sea:.5}
const map={pixels:Uint16Array.of(0,65535,32767,50000),size:2,name:'test.png'}
const world={name:'Example',settings:s,map,palette:vanilla,paint:Uint8Array.of(1,3,0,0),files:{'expand_world.yaml':fromRows(starter)},lookup:compile(starter,s,vanilla)}
test('V3 override height, water reference, mask, edges and blend',()=>{
  assert.equal(altitude(0,0,s),-60)
  assert.equal(altitude(.3,0,s),0)
  assert.equal(altitude(1,0,s),140)
  assert.ok(Math.abs(altitude(.5,0,{...s,mask:.5,blend:.5,add:.1})+12.5)<1e-6)
  assert.equal(altitude(1,10500,s),-430)
  assert.equal(altitude(.3,10250,s),-35)
})
test('image sampling is bilinear and north is positive Z',()=>{
  assert.equal(sample(map,.5,0),.5)
  assert.equal(probe(world,.5,0).y,10500)
  assert.equal(probe(world,0,.5).x,-10500)
})
test('first matching rule, strict altitudes and wraparound sectors',()=>{
  const lookup=compile([{biome:'Mountain',minAltitude:50},{biome:'Plains',minSector:.75,maxSector:1.25,wiggleSector:false},{biome:'Meadows'}],s,vanilla)
  assert.equal(lookup(0,-1,50,1),5)
  assert.equal(lookup(0,-1,51,1),4)
  assert.equal(lookup(0,1,10,1),1)
  assert.equal(lookup(0,1,10,1,true),2)
  const rect=compile([{biome:'Swamp',sizeX:.1,rotation:90,wiggleRectangle:false}],s,vanilla)
  assert.equal(rect(4000,0,0,4000),3)
  assert.equal(rect(0,4000,0,4000),9)
  assert.equal(compile([{biome:'Swamp',amount:0}],s,vanilla)(0,0,0,0),9)
})
test('duplicate keys need a deliberate choice, including in nested groups',()=>{
  const review=duplicates('- biome: Plains\n  biome: Meadows\n  levels:\n  - n: 2\n    n: 3')
  assert.equal(review.groups.length,2)
  assert.deepEqual(review.groups[0].values.map(v=>v.line),[1,2])
  assert.deepEqual(readDoc(review.resolve([1,0])).toJS(),[{biome:'Meadows',levels:[{n:2}]}])
})
test('16-bit heights are lossless, RGBA input and non-square rejection',()=>{
  assert.deepEqual(readHeight(heightPNG(map),'a').pixels,map.pixels)
  const img=readHeight(readFileSync('studio/South Asia.png'),'South Asia.png')
  assert.equal(img.size,1470);assert.equal(img.depth,8)
  assert.deepEqual(readHeight(heightPNG(img),'a').pixels,img.pixels)
  assert.throws(()=>readHeight(encode({width:3,height:2,channels:1,data:new Uint8Array(6)}),'bad'),/square/)
})
test('every biome colour and brush roundtrip',()=>{
  const palette=paletteFor([{biome:'Foothills'}],[])
  const ids=Uint8Array.from({length:16},(_,i)=>i%palette.length)
  assert.deepEqual(readPaint(biomePNG(ids,4,palette),4,palette),ids)
  assert.deepEqual(raster(world,2,true),Uint8Array.of(1,3,9,9))
})
test('nested YAML edit preserves other fields, comments and data types',()=>{
  const d=readDoc('# test\n- biome: Meadows\n  environments:\n  - environment: Clear\n    weight: 0.3\n  extra: "042"\n')
  setValue(d,[0,'environments',0,'weight'],.6)
  setValue(d,[0,'snow'],false)
  const text=serialize(d)
  assert.match(text,/# test/)
  assert.deepEqual(readDoc(text).toJS()[0],{biome:'Meadows',environments:[{environment:'Clear',weight:.6}],extra:'042',snow:false})
  assert.throws(()=>readDoc('- biome: Ocean\n  biome: Swamp'))
  assert.throws(()=>readDoc('bad: list'))
  assert.ok(validate('world',{biome:'Ocean',amount:2}))
  assert.ok(starter.every(r=>!validate('world',r)))
})
test('project retains editable mask, YAML, settings and 16-bit pixels',()=>{
  const saved=unpack(pack(world,'project'))
  assert.deepEqual(saved.files,world.files);assert.deepEqual(saved.paint,world.paint)
  assert.deepEqual(saved.map.pixels,map.pixels);assert.deepEqual(saved.settings,s)
})
test('game packages use versioned sections and one biome authority',()=>{
  const full=unzipSync(pack(world,'bake',true,'D:\\World\\maps'))
  const cfg=strFromU8(full['BepInEx/config/BetterContinents.cfg'])
  assert.ok(cfg.includes('[01 BetterContinents.Project]\nDirectory = D:\\World\\maps'))
  assert.ok(cfg.includes('Heightmap Override All = true'))
  assert.match(config(s),/\[01 BetterContinents.Global\]/)
  assert.deepEqual(readPaint(full['maps/biomemap.png'],2,vanilla),raster(world,2,true))
  assert.ok(!unzipSync(pack(world,'rules'))['maps/biomemap.png'])
  assert.deepEqual(Object.keys(unzipSync(pack(world,'yaml'))),['BepInEx/config/expand_world/expand_world.yaml'])
})

import {factor,forestDefaults,baseForest,neutralMap,forestAt,eligible,zones,zoneName} from '../studio/forest.js'
test('forest factor uses reversed vanilla range, add/multiply, offset and clamps',()=>{
  assert.equal(factor(.72,0,forestDefaults),1.850145)
  assert.ok(Math.abs(factor(.01,1,forestDefaults)-.145071)<1e-7)
  const f=factor(.5,.5,{...forestDefaults,forestMultiply:.5,forestAdd:.25,forestAmount:.4})
  assert.ok(Math.abs(f-(1.850145-1.705074*.5+.2))<1e-7)
  assert.equal(factor(0,null,{...forestDefaults,forestAmount:0}),1.850145)
})
test('placement presets distinguish a disabled check from explicit outside range',()=>{
  const row={enabled:true,biome:'Meadows, Swamp',minAltitude:2,maxAltitude:30}
  const ok=(zone,f,h=4,b='meadows')=>eligible({...row,...zones[zone]},b,h,f,forestDefaults)
  for(const [k,v] of Object.entries(zones))assert.equal(zoneName(v),k)
  assert.ok(ok('anywhere',.3)&&ok('anywhere',1.7))
  assert.ok(ok('outside',1.7)&&!ok('outside',.3))
  assert.ok(!ok('inside',1.7)&&ok('inside',.3))
  assert.ok(!ok('inside',.3,0)&&!ok('inside',.3,5,'Ocean'))
  assert.ok(!ok('inside',1.15)&&ok('outside',1.15))
  assert.equal(eligible({enabled:false},'Meadows',7,.5,forestDefaults),false)
})
test('forest painting begins neutral at texel centres and project roundtrip keeps 16-bit values',()=>{
  const w={...world,settings:{...s,...forestDefaults}}
  baseForest(w)
  const before=forestAt(w,0,0)
  w.forest=neutralMap(w)
  assert.ok(Math.abs(forestAt(w,0,0)-before)<.0001)
  w.forest.pixels[0]=12345
  const p=unpack(pack(w,'project'))
  assert.deepEqual(p.forest.pixels,w.forest.pixels)
  assert.deepEqual(p.settings,w.settings)
  for(const mode of ['rules','bake']){
    const out=unzipSync(pack(w,mode,true))
    assert.deepEqual(readHeight(out['maps/forestmap.png'],'').pixels,w.forest.pixels)
    assert.match(strFromU8(out['BepInEx/config/BetterContinents.cfg']),/\[06 BetterContinents.Forest\]/)
  }
  assert.match(config(w.settings),/\[04 BetterContinents.Forest\]/)
  assert.ok(!unzipSync(pack(w,'yaml'))['maps/forestmap.png'])
})
