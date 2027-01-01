'use strict'
// NSIS welcome panel, 24-bit Windows DIB.
const fs=require('node:fs')
const {PNG}=require('pngjs')
module.exports=function wizard(source,dest){
  const logo=PNG.sync.read(fs.readFileSync(source))
  const width=164,height=314,stride=width*3
  const bmp=Buffer.alloc(54+stride*height)
  bmp.write('BM')
  for(const [offset,n] of [[2,bmp.length],[10,54],[14,40],[18,width],[22,height],[34,stride*height]])bmp.writeUInt32LE(n,offset)
  bmp.writeUInt16LE(1,26)
  bmp.writeUInt16LE(24,28)
  const accent=[151,226,255]
  const blend=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*Math.max(0,Math.min(1,t)))
  function paint(x,y){
    x-=82;y-=146
    const radius=Math.hypot(x,y)
    let color=blend([20,30,58],[67,85,157],Math.exp(-radius*radius/16500))
    for(const r of [62,89,127,178])color=blend(color,accent,.26*(1-Math.abs(r-radius)*1.8))
    for(const [cx,cy,r] of [[50,-37,3.8],[-62,-64,2],[5,89,2.4],[36,-122,1.8],[-46,118,3.3]]){
      const d=Math.hypot(cx-x,cy-y)
      color=blend(color,accent,.48*Math.exp(-d*d/(r*r*5)))
      color=blend(color,accent,2*(r+.3-d))
    }
    if(Math.abs(x)<40&&Math.abs(y)<40){
      const start=(Math.floor((x+40)*logo.width/80)+Math.floor((y+40)*logo.height/80)*logo.width)*4
      color=blend(color,logo.data.subarray(start,start+3),logo.data[start+3]/255)
    }
    return color
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const offset=54+x*3+stride*(height-1-y)
    const total=[0,0,0]
    for(let i=0;i<4;i++)for(let j=0;j<4;j++){
      const rgb=paint(x+(i+.5)/4,y+(j+.5)/4)
      for(let k=0;k<3;k++)total[k]+=rgb[k]
    }
    for(let k=0;k<3;k++)bmp[offset+2-k]=Math.round(total[k]/16)
  }
  fs.writeFileSync(dest,bmp)
}
