import test from 'node:test'
import assert from 'node:assert/strict'
import {unzipSync,strFromU8} from 'fflate'
import {catalog,transaction,issuesFor,readColor,colorPatch,biomeStyles,validateDraft} from '../studio/biomes.js'
import {defaults,paletteFor,probe,modifiedHeight,compile} from '../studio/world.js'
import {forestDefaults,forestAt,baseForest} from '../studio/forest.js'
import {readDoc,fromRows,pack,unpack,readPaint} from '../studio/files.js'

const row={biome:'Glen',name:'Green Glen',terrain:'Meadows',mapColor:{r:0,g:1,b:0,a:1},
  altitudeDelta:5,forestMultiplier:.5,environments:[{environment:'Clear',weight:3,requiredGlobalKeys:'boss'},{environment:'Rain',weight:1}]}
const wfile='expand_world.yaml',bfile='expand_biomes_a.yaml'
const read=(world,file)=>readDoc(world.files[file]).toJS()
function fixture(){
  const files={[wfile]:fromRows([{biome:'Meadows'}]),[bfile]:fromRows([row]),
    'expand_vegetation_pines.yaml':'# Keep this\n- prefab: FirTree\n  biome: Meadows\n  max: 3\n',
    'expand_locations.yaml':'- prefab: Hut\n  biome: GLEN, Plains\n',
    'expand_world_other.yaml':'- biome: Glen\n  seed: Glen\n',
    'expand_spawns.yaml':'- prefab: Boar\n  biome: Glen\n- prefab: Deer\n  biome: Glen\n- prefab: Gull\n  biome: Ocean\n'}
  const size=64,map={size,name:'test.png',pixels:new Uint16Array(size*size).fill(10000)}
  const paint=new Uint8Array(size*size)
  paint[32*64+32]=10
  const palette=paletteFor([],[row]),settings={...defaults,...forestDefaults}
  return {name:'Test',files,map,paint,palette,settings,styles:biomeStyles([row],palette),lookup:compile([{biome:'Meadows'}],settings,palette)}
}

test('rename and assignment preserve split-file comments, paint IDs and untouched conditions',()=>{
  const w=fixture(),data=catalog(w.files)
  const links=new Map([[data.life.vegetation[0],true],[data.life.spawns[0],false],[data.life.spawns[1],false]])
  const next=transaction(w,data,data.custom[0],{...row,biome:'Pinewood'},links,[{type:'spawns',row:{prefab:'Wolf'}}],null)
  assert.equal(next.palette[10][1],w.palette[10][1])
  assert.equal(w.palette[10][0],'Glen')
  assert.equal(next.palette[10][0],'Pinewood')
  assert.equal(read(next,'expand_locations.yaml')[0].biome,'Pinewood, Plains')
  assert.equal(read(next,'expand_world_other.yaml')[0].seed,'Pinewood')
  assert.match(next.files['expand_vegetation_pines.yaml'],/# Keep this/)
  assert.equal(read(next,'expand_vegetation_pines.yaml')[0].biome,'Meadows, Pinewood')
  assert.deepEqual(read(next,'expand_spawns.yaml'),[{prefab:'Gull',biome:'Ocean'},{prefab:'Wolf',biome:'Pinewood'}])
  assert.deepEqual(read(next,bfile)[0].environments,row.environments)
  assert.deepEqual(issuesFor(catalog(next.files),{...w,...next}),[])
  const saved=unpack(pack({...w,...next},'project'))
  assert.equal(saved.palette[saved.paint[2080]][0],'Pinewood')
  const game=unzipSync(pack({...w,...next},'bake'))
  assert.match(strFromU8(game['maps/biomemap.txt']),new RegExp('Pinewood: '+w.palette[10][1]))
  assert.equal(readPaint(game['maps/biomemap.png'],64,next.palette)[2080],10)
})

test('visual colors never collide with BC codes and maintain existing YAML format',()=>{
  const w=fixture()
  assert.equal(w.styles[10].map,'00ff00')
  assert.notEqual(w.palette[10][1].toLowerCase(),'00ff00')
  const modern={colorTerrain:'0, 1, 0, 0.35'}
  const patch=colorPatch(modern,'terrain','#309367')
  assert.equal(typeof patch.colorTerrain,'string')
  assert.deepEqual(readColor(patch,'terrain'),{hex:'#309367',a:.35})
  assert.deepEqual(colorPatch(row,'map','#ff0000'),{mapColor:{r:1,g:0,b:0,a:1}})
})

test('custom rule precedes fallback and invalid references are classified',()=>{
  const w=fixture(),data=catalog(w.files)
  const next=transaction(w,data,null,{...row,biome:'Cove'},new Map(),[],{minAltitude:1,maxAltitude:10})
  assert.equal(read(next,wfile)[0].biome,'Cove')
  assert.equal(read(next,bfile)[1].biome,'Cove')
  assert.throws(()=>validateDraft(data,null,{...row,biome:'gLeN'}))
  assert.throws(()=>validateDraft(data,null,{...row,biome:'Edge',environments:[{environment:'Clear',weight:0}]}))
  const over=catalog({[bfile]:fromRows(Array.from({length:23},(_,i)=>({...row,biome:'Sample'+i})))})
  assert.throws(()=>validateDraft(over,null,row),/23/)
  const bad=catalog({[wfile]:'- biome: Missing\n  seed: nonnumeric\n','expand_clutter.yaml':'- prefab: Grass\n  biome: Meadows, BadRef\n'})
  const issues=issuesFor(bad,w)
  assert.equal(issues.find(i=>i.message.includes('Missing')).level,'error')
  assert.equal(issues.find(i=>i.message.includes('BadRef')).level,'warning')
  assert.equal(issues.find(i=>i.message.includes('nonnumeric')).level,'warning')
  assert.ok(issues.some(i=>i.mapOnly))
})

test('terrain changes follow rule lookup, preview never modifies placement, forest multiplier affects probes',()=>{
  const w=fixture()
  const land=probe(w,.5,.5)
  assert.equal(land.height,land.baseHeight+5)
  assert.equal(land.id,10)
  assert.equal(probe(w,.25,.25,10).id,10)
  assert.equal(probe(w,.25,.25).id,1)
  const style={...w.styles[10],low:-10,high:20,depth:3,scale:2}
  assert.equal(modifiedHeight(12,style),23)
  assert.equal(modifiedHeight(-5,style),-10-Math.sqrt(5))
  baseForest(w)
  assert.equal(forestAt(w,.5,.5),forestAt(w,.5,.5,1)*.5)
})
