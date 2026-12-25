import {sampleTerrain,habitat} from './spawns.js'
let grid
self.onmessage=({data:{world,row,id}})=>{
  try{
    if(world)grid=sampleTerrain(world)
    const result=habitat(grid,row)
    self.postMessage({...result,id},[result.mask.buffer])
  }catch(e){self.postMessage({id,error:e.message})}
}
