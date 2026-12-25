import test from 'node:test'
import assert from 'node:assert/strict'
import {blockers,effective,habitat,sampleTerrain,spawnError,elevationCode} from '../studio/spawns.js'
import {defaults,vanilla} from '../studio/world.js'
import {forestDefaults} from '../studio/forest.js'
import {validate} from '../studio/editor.js'

test('spawn altitude fallback respects the water-only sentinel',()=>{
  assert.equal(effective({}).minAltitude,0)
  assert.equal(effective({minAltitude:-10000,maxAltitude:0}).minAltitude,-1000)
  assert.equal(effective({maxAltitude:1,minAltitude:-2}).minAltitude,-2)
  assert.equal(effective({maxAltitude:-2}).minAltitude,-1000)
})

test('day, environment and progression are independent preview filters',()=>{
  const rule={spawnAtDay:false,requiredGlobalKey:'defeated_gdking',requiredEnvironments:'Rain, Sporewood_Hollow'}
  assert.deepEqual(blockers(rule),[])
  assert.equal(blockers(rule,{time:'day',weather:'Clear',testKeys:true}).length,3)
  assert.deepEqual(blockers(rule,{time:'night',weather:'sporewood_hollow',testKeys:true,keys:'defeated_gdking'}),[])
  assert.equal(blockers({...rule,spawnAtNight:false}).length,1)
  assert.equal(blockers({inForest:false,outsideForest:false}).length,1)
  assert.equal(blockers({spawnChance:0}).length,1)
  assert.equal(blockers({enabled:false,maxSpawned:0}).length,2)
})

test('AND rows, OR tokens, forbidden conditions, and counted keys',()=>{
  const rule={requiredGlobalKeys:['killedtroll 10','a, b'],forbiddenGlobalKeys:['c, d','e'],forbiddenEnvironments:'Rain, Misty'}
  const testKeys=(keys,weather='Clear')=>blockers(rule,{testKeys:true,keys,weather})
  assert.deepEqual(testKeys('b, killedtroll 10, c'),[])
  assert.equal(testKeys('a, killedtroll 9').length,1)
  assert.equal(testKeys('a, killedtroll 15, d, e','Misty').length,2)
  assert.equal(testKeys('killedtroll 10').length,1)
})

test('rule validation allows imported level zero while catching invalid ranges',()=>{
  assert.equal(validate('spawns',{prefab:'Abomination',maxLevel:0}),'')
  for(const row of [{minDistance:800,maxDistance:700},{groupSizeMin:4,groupSizeMax:2},{spawnChance:101},
    {maxLevel:1.5},{minTilt:10,maxTilt:5},{spawnInterval:-2},{maxSpawned:-1}])assert.ok(spawnError(row))
  assert.equal(spawnError({minDistance:800,maxDistance:0,maxTilt:99}),'')
})

test('habitat uses distance in meters, custom biomes, depth, tilt, forest and biome areas',()=>{
  const grid={n:2,total:4,step:20,radius:1000,names:['none','meadows','pinecoast'],ids:[1,2,2,2],
    heights:[10,5,-4,10],forest:[1,0,1,1],tilt:[5,10,1,40],edge:[1,0,0,1],distance:[5,200,400,850]}
  const hits=row=>habitat(grid,row).hits
  assert.equal(hits({}),2)
  assert.equal(hits({biome:'PineCoast',inForest:false}),1)
  assert.equal(hits({biome:'PineCoast',outsideForest:false}),0)
  assert.equal(hits({maxAltitude:0,minOceanDepth:3,maxOceanDepth:5}),1)
  assert.equal(hits({maxAltitude:0,maxOceanDepth:3}),0)
  assert.equal(hits({minDistance:201,maxDistance:850,maxTilt:45}),1)
  assert.equal(hits({biomeArea:'median',biome:'Meadows'}),0)
  assert.equal(hits({biomeArea:'edge',biome:'Meadows'}),1)
  assert.deepEqual([...habitat(grid,{biome:'PineCoast'}).mask],[1,255,9,6])
})

test('land-only highlights stop at the shoreline while fish and amphibious rules keep water',()=>{
  const grid={n:2,total:4,radius:1000,names:['blackforest'],ids:[0,0,0,0],
    heights:[-6,-.5,0,.5],forest:[1,1,1,1],tilt:[0,0,0,0],edge:[0,0,0,0],distance:[10,20,30,40]}
  const troll=habitat(grid,{prefab:'Troll',minAltitude:0,biome:'BlackForest'})
  assert.deepEqual([...troll.mask],[9,9,9,255])
  assert.equal(elevationCode(troll.band,-.01),9)
  assert.equal(elevationCode(troll.band,.01),0)
  const fish=habitat(grid,{prefab:'Fish1',minAltitude:-10,maxAltitude:-2})
  assert.deepEqual([...fish.mask],[255,3,3,10])
  assert.equal(elevationCode(fish.band,2),10)
  assert.equal(habitat(grid,{prefab:'Neck',minAltitude:-1.5,maxAltitude:.5,maxOceanDepth:1}).hits,3)
  assert.equal(habitat(grid,{minAltitude:-10,minOceanDepth:2,maxOceanDepth:5}).hits,0)
})

test('painted custom slots override terrain rules and display relief leaves eligibility intact',()=>{
  const n=8,world={palette:[...vanilla,['PineCoast','FE01FE','336644']],rules:[{biome:'Meadows'}],
    settings:{...defaults,...forestDefaults},paint:new Uint8Array(n*n),map:{size:n,pixels:new Uint16Array(n*n).fill(35000)}}
  world.paint[4*n+4]=10
  const result=()=>habitat(sampleTerrain(world,n),{biome:'PineCoast',maxTilt:90})
  const initial=result()
  assert.equal(initial.hits,1)
  world.settings.relief=12
  assert.deepEqual(result(),initial)
})
