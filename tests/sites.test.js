import test from 'node:test'
import assert from 'node:assert/strict'
import {defaults,vanilla,ruleOffset,paletteFor} from '../studio/world.js'
import {forestDefaults} from '../studio/forest.js'
import {biomeStyles} from '../studio/biomes.js'
import {simulate,groupSites,identify,bossVariants,bossSummary} from '../studio/sites.js'

const makeWorld=(s={})=>({
  settings:{...defaults,...forestDefaults,radius:1000,edge:100,...s},palette:vanilla,
  styles:biomeStyles([],vanilla),rules:[{biome:'Meadows'}],
  map:{size:64,pixels:new Uint16Array(4096).fill(10000)},paint:new Uint8Array(4096)
})
const site={prefab:'StartTemple',quantity:1,biome:'Meadows',minAltitude:0}

test('boss warnings catch a failed variant without revealing or reserving its locations',()=>{
  const rare={...site,prefab:'Dragonqueen'},bad={...rare,minAltitude:9000}
  const groups=groupSites([rare,bad,bad,{...site,prefab:'GDKing',enabled:false},site].map((row,index)=>({file:'test',index,row})))
  const variants=bossVariants(groups),rows=groups.map(g=>g.chosen.row)
  assert.equal(variants[0].length,1)
  const {results}=simulate(makeWorld(),rows,variants)
  assert.deepEqual(results.map(r=>r.pins),simulate(makeWorld(),rows).results.map(r=>r.pins))
  const checks=bossSummary(groups,results)
  assert.equal(checks.length,7)
  assert.equal(checks.find(b=>b.name==='Moder').text,'1 of 2 variants failed')
  assert.equal(checks.find(b=>b.name==='The Elder').state,'risk')
  assert.equal(checks.find(b=>b.name==='Eikthyr').state,'unknown')
  assert.doesNotMatch(JSON.stringify([checks,results[0].alternatives]),/"pins"|"x"|"z"/)
  assert.equal(bossSummary(groups,simulate(makeWorld(),rows).results).find(b=>b.name==='Moder').state,'ok')
  const noMap=simulate({...makeWorld(),missingMap:true},rows,variants)
  assert.equal(bossSummary(groups,noMap.results).find(b=>b.name==='Moder').state,'unknown')
})

test('custom terrain follows the base seed, fixed numeric seeds stay fixed',()=>{
  const defs=[{biome:'Pines',terrain:'BlackForest'}]
  const p=paletteFor([],defs),styles=biomeStyles(defs,p)
  const offset=r=>ruleOffset(r,defaults,p,styles)
  assert.equal(offset({biome:'Pines'}),offset({biome:'BlackForest'}))
  assert.equal(offset({biome:'Pines',seed:'Plains'}),offset({biome:'Plains'}))
  assert.equal(offset({biome:'Pines',seed:'-5000'}),-5000)
  assert.equal(offset({biome:'Ocean'}),offset({biome:'Swamp'}))
})

test('placement is repeatable, respects seed, radius bands, priority and single zone occupancy',()=>{
  const rows=[{...site,prefab:'B',quantity:8,minDistance:.4,maxDistance:.6},{...site,prefab:'A',unique:true,quantity:10,prioritized:true}]
  const a=simulate(makeWorld(),rows)
  assert.deepEqual(a.results,simulate(makeWorld(),rows).results)
  assert.notDeepEqual(a.results[0].pins,simulate(makeWorld({seed:'B'}),rows).results[0].pins)
  assert.equal(a.results[1].pins.length,1)
  assert.equal(a.results[0].pins.length,8)
  assert.ok(a.results[0].pins.every(p=>Math.hypot(p.x,p.z)>=400&&Math.hypot(p.x,p.z)<=600))
  const center=simulate(makeWorld(),[{...site,maxDistance:.025},{...site,prefab:'High',prioritized:true,maxDistance:.025}])
  assert.deepEqual(center.results.map(r=>r.status),['failed','ok'])
  assert.match(center.results[0].reason,/1 occupied/)
})

test('forest and painted biome probes match terrain, and checks distinguish empty searches, invalid rules and disabled entries',()=>{
  const w=makeWorld()
  w.paint.fill(4)
  w.forest={size:64,pixels:new Uint16Array(4096).fill(65535)}
  const mountain={...site,biome:'Mountain'}
  const run=simulate(w,[site,{...mountain,inForest:true,forestTresholdMin:1.15,forestTresholdMax:2},
    {...mountain,minAltitude:200},{...site,minDistance:.6,maxDistance:.2},{...site,enabled:false},
    {...mountain,minTerrainDelta:1,maxDistance:.9},mountain,{...mountain,minTerrainDelta:1}])
  assert.deepEqual(run.results.map(r=>r.status),['empty','empty','empty','invalid','off','empty','ok','ok'])
  assert.ok(run.results[7].pins.every(p=>Math.hypot(p.x,p.z)>990))
  assert.match(run.results[2].reason,/terrain spans/)
  assert.equal(run.results[2].stage,'distance')
  assert.equal(run.candidates(2).length,run.results[2].counts.distance*3)
  assert.equal(run.candidates(6).length,run.results[6].counts.terrain*3)
  assert.equal(simulate({...w,missingMap:true},[site]).results[0].status,'unknown')
})

test('distance lists, competing groups, and spacing limit simulated placements',()=>{
  const run=simulate(makeWorld(),[
    {...site,prefab:'Tower',centerFirst:true,groups:'Stone, Huts'},
    {...site,prefab:'Crypt',closeTo:['Stone, 250','Huts, 200']},
    {...site,prefab:'Camp',awayFrom:'Tower, 2000'},
    {...site,prefab:'Other',maxDistanceFromSimilar:1000,groupMax:'Missing'},
    {...site,prefab:'Rare',minDistanceFromSimilar:2200,quantity:3}])
  assert.deepEqual(run.results.map(r=>r.status),['ok','ok','failed','failed','partial'])
  const [a,b]=run.results.map(r=>r.pins[0])
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<=200)
})

test('scaled location bounds follow custom height settings only if enabled',()=>{
  const w=makeWorld()
  w.styles[1].delta=35
  const rule={...site,maxAltitude:40}
  assert.equal(simulate(w,[rule]).results[0].status,'empty')
  w.settings.scaleLocations=true
  assert.equal(simulate(w,[rule]).results[0].status,'ok')
})

test('identical records do not multiply targets, clones remain distinct and choices leave sources alone',()=>{
  const entries=[site,{...site,enabled:false},{...site},{...site,prefab:'StartTemple:Second'}].map((row,index)=>({file:'a',index,row}))
  const groups=groupSites(entries)
  assert.equal(groups.length,2)
  assert.equal(groups[0].variants,2)
  assert.equal(groups[0].chosen.index,0)
  assert.equal(groupSites(entries,new Map([['StartTemple','a#1']]))[0].chosen.index,1)
  assert.equal(entries[0].row.enabled,undefined)
  assert.equal(identify({prefab:'Dragonqueen'}).label,'Moder')
  assert.equal(identify({prefab:'Hildir_camp'}).type,'trader')
})
