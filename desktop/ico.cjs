'use strict'
const {PNG}=require('pngjs')
const {imagesToIco}=require('png-to-ico')
// Include native taskbar sizes for 100%, 125%, 150%, 175% and 200% DPI.
// Average covered pixels with premultiplied alpha to keep the circular edge
// clean and the fine lines visible even at small sizes.
function scale(image,n){
  const out=new PNG({width:n,height:n})
  const step=image.width/n
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let a=0,r=0,g=0,b=0
    const l=x*step,t=y*step,right=(x+1)*step,bottom=(y+1)*step
    for(let j=Math.floor(t);j<bottom;j++)for(let i=Math.floor(l);i<right;i++){
      const p=4*(j*image.width+i)
      const w=(Math.min(right,i+1)-Math.max(l,i))*(Math.min(bottom,j+1)-Math.max(t,j))*image.data[p+3]
      a+=w;r+=image.data[p]*w;g+=image.data[p+1]*w;b+=image.data[p+2]*w
    }
    const p=4*(y*n+x)
    if(a){
      out.data[p]=Math.round(r/a);out.data[p+1]=Math.round(g/a);out.data[p+2]=Math.round(b/a)
      out.data[p+3]=Math.round(a/(step*step))
    }
  }
  return out
}
module.exports=buffer=>{
  const src=PNG.sync.read(buffer)
  if(src.width!==src.height||src.width<256)throw Error('Проверьте размер логотипа')
  return imagesToIco([16,20,24,28,32,36,40,48,56,64,96,128,256].map(n=>scale(src,n)))
}
