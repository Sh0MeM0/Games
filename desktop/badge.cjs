'use strict'
const path=require('node:path'),fs=require('node:fs')
const storage=require('./storage.cjs')
const glyphs=['75557','26227','71747','71717','55711','74717','74757','71111','75757','75717','02720']
function badgePixels(count,base){
  // Electron NativeImage uses BGRA on Windows. Supersample a compact red
  // counter so it stays legible when Explorer scales it to 16 or 20 px.
  const pixels=base?Buffer.from(base):Buffer.alloc(64*64*4)
  const digits=String(Math.min(99,count))+(count>99?'+':'')
  const w=[0,41,57,64][digits.length],h=base?41:58,x=base?64-w:(64-w)/2,y=base?64-h:(64-h)/2
  const dx=digits.length===1?6:digits.length===2?6:5,dy=base?5:7
  const left=x+Math.floor((w-dx*(digits.length*4-1))/2),top=y+Math.floor((h-dy*5)/2)
  function paint(x,y,c){pixels.writeUInt32LE(c,4*(64*y+x))}
  for(let j=y;j<y+h;j++)for(let i=Math.ceil(x);i<x+w;i++){
    const r=Math.min(w,h)/2
    const d=Math.hypot(Math.max(0,Math.abs(i+.5-x-w/2)-w/2+r),Math.max(0,Math.abs(j+.5-y-h/2)-h/2+r))
    if(d<=r)paint(i,j,d>r-2?0xffffffff:0xffd91136)
  }
  ;[...digits].forEach((ch,n)=>{
    const rows=glyphs[ch==='+'?10:+ch]
    for(let i=0;i<3*dx;i++)for(let j=0;j<5*dy;j++)
      if(Number(rows[Math.floor(j/dy)])&(4>>Math.floor(i/dx)))paint(left+n*4*dx+i,top+j,0xffffffff)
  })
  return pixels
}
function icons({window,tray,logo,nativeImage}){
 let last=-1
 const make=pixels=>nativeImage.createFromBitmap(pixels,{width:64,height:64,scaleFactor:1})
 return (n,force=false)=>{
   const w=window(),t=tray()
   if(!w||w.isDestroyed()||!t||t.isDestroyed()||!force&&n===last)return
   const label='ЭкоВодПроект'+(n?' · Новых уведомлений — '+n:'')
   const base=logo().resize({width:64,height:64})
   t.setToolTip(label)
   t.setImage((n?make(badgePixels(n,base.toBitmap())):base).resize({width:32,height:32}))
   if(process.platform==='win32')w.setOverlayIcon(n?make(badgePixels(n)).resize({width:32,height:32}):null,label)
   last=n
 }
}
function counter({root,draw=()=>{},owner,now=()=>new Date(),report=()=>{}}){
 const file=path.join(root,'today-count.json')
 let state,day,who
 const read=new Map()
 const total=()=>Object.values(state?.counts||{}).reduce((a,r)=>a+r.count,0)
 const refresh=force=>{try{draw(total(),force)}catch(e){report('notifications',e)}}
 function save(){
   refresh()
   try{storage.write(file,state)}catch(e){report('notifications',e)}
 }
 function check(){
   const date=now().toDateString(),id=owner()
   if(id===who&&date===day)return
   who=id;day=date;read.clear()
   state={day,who,counts:{}}
   try{
     const obj=JSON.parse(fs.readFileSync(file,'utf8'))
     if(obj.who===who&&obj.day===day&&Object.values(obj.counts).every(v=>Number.isSafeInteger(v.count)&&v.count>0))state=obj
   }catch{}
   refresh(true)
 }
 function add(items){
   check()
   const added=[]
   for(const item of items){
     const key=item.page+'#'+(item.id||item.room||0)
     if(item.ref&&item.ref<=(read.get(key)||0))continue
     const row=state.counts[key]??={count:0,last:0}
     if(item.ref&&item.ref<=row.last)continue
     row.count++;row.last=Math.max(row.last,item.ref||0)
     added.push(item)
   }
   if(added.length)save()
   return added
 }
 function clear(page,id=0,through=0){
   check()
   const key=page+'#'+id
   if(through>0&&through<1e12)read.set(key,Math.max(through,read.get(key)||0))
   if(page==='bell'){
     if(!total())return
     state.counts={}
   }else{
     if(!state.counts[key]||through&&state.counts[key].last>through)return
     delete state.counts[key]
   }
   save()
 }
 return {check,add,clear,refresh:()=>{check();refresh(true)},total}
}
module.exports={counter,icons,badgePixels}
