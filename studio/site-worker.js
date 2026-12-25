import {simulate} from './sites.js'
let report
self.onmessage=({data})=>{
  try{
    if(data.world){
      report=simulate(data.world,data.rows,data.variants)
      const {results,total,stride}=report
      self.postMessage({results,total,stride})
    }else{
      const points=report.candidates(data.index)
      self.postMessage({points,index:data.index},[points.buffer])
    }
  }catch(e){self.postMessage({error:e.message})}
}
