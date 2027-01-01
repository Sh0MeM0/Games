// Optional asset generator. Requires gifenc@1.0.3, Chromium and Noto Color Emoji.
const fs=require('fs'),path=require('path'),{chromium}=require('playwright')
const {GIFEncoder,quantize,applyPalette}=require('gifenc')
const names=require('../src/gifs.json')
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium'})
 const p=await browser.newPage()
 try{
  for(const [i,name] of names.entries()){
   const frames=await p.evaluate(({i,icon})=>{
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=96
    const c=canvas.getContext('2d',{willReadFrequently:true}),frames=[]
    for(let n=0;n<12;n++){
     const t=n*Math.PI/6,s=Math.sin(t),a=Math.cos(t)
     c.fillStyle=['#e7f2fe','#fff1d2','#def7eb','#ffe8ef','#f2eaff'][i%5]
     c.fillRect(0,0,96,96)
     for(let j=0;j<8;j++){
       c.save()
       c.translate(48+Math.cos(j*Math.PI/4)*41,48+Math.sin(j*Math.PI/4)*41)
       c.rotate(t+j);c.fillStyle=['#e5ad27','#5c8fe5','#ec7288','#5bc7ae'][j%4]
       const k=2+Math.sin(t+3*j)
       c.fillRect(-k,-1,2*k,2);c.fillRect(-1,-k,2,2*k);c.restore()
     }
     c.save()
     c.translate(48+(i%3===2?s*4:0),48+(i%3===1?4*a:0))
     c.rotate((i%3===0?.21:.10)*s)
     c.scale(1+.09*a,1+.09*a)
     c.font='54px "Noto Color Emoji"';c.textAlign='center';c.textBaseline='middle'
     c.fillText(icon,0,1);c.restore()
     frames.push(btoa(String.fromCharCode(...c.getImageData(0,0,96,96).data)))
    }
    return frames
   },{i,icon:name.split(' ')[0]})
   const gif=GIFEncoder()
   for(const frame of frames){
    const rgba=Uint8Array.from(Buffer.from(frame,'base64')),palette=quantize(rgba,64)
    gif.writeFrame(applyPalette(rgba,palette),96,96,{palette,delay:90,repeat:0})
   }
   gif.finish()
   fs.writeFileSync(path.resolve(__dirname,'../public/eco-gif-'+i+'.gif'),gif.bytes())
  }
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exit(1)})
