import test from 'node:test'
import assert from 'node:assert/strict'
import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate'
import {encode} from 'fast-png'
import {curveTable,applyCurve,linear,validateCurve} from '../studio/curves.js'
import {defaults,vanilla} from '../studio/world.js'
import {sourceMap,readHeight,pack,unpack} from '../studio/files.js'

const curve={points:[[0,0],[50,85],[110,110],[141,141],[255,255]],region:null}
const bytes=encode({width:3,height:3,depth:8,channels:1,data:Uint8Array.from([1,15,24,33,50,110,155,192,255])})
const source=sourceMap(bytes,'test.png')
const world={...source,settings:defaults,palette:vanilla,name:'test',files:{},paint:new Uint8Array(9)}

test('16-bit curve retains identity and follows anchors without overshoot',()=>{
  const identity=curveTable(linear().points)
  assert.ok(identity.every((v,i)=>v===i))
  const lut=curveTable(curve.points)
  assert.equal(lut[50*257],85*257)
  assert.ok(lut.every((v,i)=>i===0||v>=lut[i-1]))
  assert.ok(lut.every((v,i)=>i<141*257||v===i))
  const peak=curveTable([[0,0],[80,200],[125,20],[255,210]])
  assert.ok(peak.every(v=>v<=210*257))
  assert.throws(()=>validateCurve({points:[[0,0],[15,50],[15,70],[255,255]]}))
})
test('regional curve smoothly fades to exact original outside its circle',()=>{
  const m={size:11,pixels:new Uint16Array(121).fill(50*257)}
  const edited=applyCurve(m,{...curve,region:{u:.5,v:.5,radius:.4,feather:.5}})
  assert.equal(edited.pixels[60],85*257)
  assert.ok(edited.pixels[63]<85*257&&edited.pixels[63]>50*257)
  assert.equal(edited.pixels[64],m.pixels[64])
  assert.equal(edited.pixels[65],m.pixels[65])
  assert.equal(m.pixels[60],50*257)
  assert.equal(applyCurve(m,linear()),m)
})
test('project round trips keep source bytes, exports bake adjusted heights, and old archives still load',()=>{
  const edited={...world,curve,map:applyCurve(source.map,curve)}
  const archive=pack(edited,'project'),saved=unpack(archive)
  assert.deepEqual(saved.originalPNG,bytes)
  assert.deepEqual(saved.map.pixels,edited.map.pixels)
  assert.deepEqual(applyCurve(saved.originalMap,linear()).pixels,source.map.pixels)
  const game=unzipSync(pack(saved,'rules'))
  assert.deepEqual(readHeight(game['maps/heightmap.png'],'edited').pixels,saved.map.pixels)
  assert.ok(!game['source/heightmap.png'])
  const profile=unzipSync(pack(saved,'rules',false,'',true))
  assert.deepEqual(profile['source/heightmap.png'],bytes)
  const old=unzipSync(archive)
  old['worldsmith.json']=strToU8(JSON.stringify({...JSON.parse(strFromU8(old['worldsmith.json'])),version:1,curve:undefined}))
  old['maps/heightmap.png']=old['source/heightmap.png']
  delete old['source/heightmap.png']
  assert.deepEqual(unpack(zipSync(old)).map.pixels,world.map.pixels)
})
