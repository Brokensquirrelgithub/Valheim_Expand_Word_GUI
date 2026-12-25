import {clamp} from './world.js'

// Graph coordinates use the familiar 0–255 scale. All 65,536 input levels
// are evaluated, including intermediate values between adjacent controls.
export const linear=()=>({points:[[0,0],[255,255]],region:null})
export const adjusted=c=>!!c&&c.points.some(([x,y])=>x!==y)
export function validateCurve(curve){
  const points=curve?.points,region=curve?.region
  const bad=()=>{throw Error('Invalid height curve in this project.')}
  if(!Array.isArray(points)||points.length<2||points.length>32)bad()
  for(const [i,p] of points.entries()){
    if(!Array.isArray(p)||p.length!==2||!p.every(n=>Number.isFinite(n)&&n>=0&&n<=255))bad()
    if(i&&p[0]-points[i-1][0]<.99)bad()
  }
  if(points[0][0]!==0||points.at(-1)[0]!==255)bad()
  if(region!=null&&(![region.u,region.v,region.radius,region.feather].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||region.radius<=0))bad()
  return curve
}

// Shape-preserving cubic Hermite interpolation. Flat or reversing segments
// get a horizontal tangent to avoid introducing new peaks and valleys.
export function curveTable(points){
  const slopes=points.slice(1).map(([x,y],i)=>(y-points[i][1])/(x-points[i][0]))
  const tangent=points.map((_,i)=>{
    const a=slopes[i-1],b=slopes[i]
    if(i===0)return b
    if(i===slopes.length)return a
    return a*b<=0?0:2*a*b/(a+b)
  })
  const lut=new Uint16Array(65536)
  for(let i=0;i<slopes.length;i++){
    const [x,y]=points[i],[end,next]=points[i+1],w=end-x
    for(let j=Math.ceil(x*257);j<=end*257;j++){
      const t=(j/257-x)/w,s=1-t
      const v=y*s*s*(1+2*t)+next*t*t*(1+2*s)+w*t*s*(s*tangent[i]-t*tangent[i+1])
      lut[j]=Math.round(clamp(v,0,255)*257)
    }
  }
  return lut
}
export function applyCurve(original,curve){
  validateCurve(curve)
  if(!adjusted(curve))return original
  const {pixels:src,size:n}=original,lut=curveTable(curve.points),r=curve.region
  const pixels=new Uint16Array(src.length)
  if(!r){
    for(let i=0;i<src.length;i++)pixels[i]=lut[src[i]]
  }else{
    pixels.set(src)
    const cx=r.u*(n-1),cy=r.v*(n-1),radius=r.radius*(n-1),edge=radius*r.feather
    for(let j=Math.max(0,Math.ceil(cy-radius));j<=Math.min(n-1,cy+radius);j++){
      const width=Math.sqrt(Math.max(0,radius**2-(j-cy)**2))
      for(let i=Math.max(0,Math.ceil(cx-width));i<=Math.min(n-1,cx+width);i++){
        const index=j*n+i,a=src[index],t=edge?clamp((radius-Math.hypot(i-cx,j-cy))/edge):1
        pixels[index]=Math.round(a+(lut[a]-a)*t*t*(3-2*t))
      }
    }
  }
  return {...original,depth:16,pixels}
}
