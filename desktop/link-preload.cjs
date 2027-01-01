'use strict'
// The page has no script and no desktop API. Only the isolated preload runs
// this fixed-origin transport. The renderer never receives application RPCs,
// invitation text, passwords, private signing keys or unencrypted user data.
const {ipcRenderer}=require('electron')
const origin='https://ecovodproekt-link.ecovpwork.chatgpt.site'
const here=()=>window.location.href===origin+'/connection'&&document.querySelector('main[data-eco="17"]')
if(process.isMainFrame)window.addEventListener('DOMContentLoaded',()=>{
  if(!here())return
  const flights=new Map()
  ipcRenderer.on('eco:cancel',(_,id)=>flights.get(id)?.abort())
  ipcRenderer.on('eco:request',async(_,{id,action,headers,body})=>{
    if(!here()||!Number.isSafeInteger(id)||flights.has(id)||
       !/^(?:time|diagnostic|find|online|register|poll|take|send|result|put|done|hints)$/.test(action))return
    const controller=new AbortController()
    flights.set(id,controller)
    try{
      const response=await fetch('/v1/'+action,{method:action==='time'?'GET':'POST',
        credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers,body,signal:controller.signal})
      const type=response.headers.get('content-type')||''
      const limit=type==='application/octet-stream'?524288:16384
      const stream=response.body?.getReader()
      const chunks=[]
      let size=0
      while(stream){
        const {done,value}=await stream.read()
        if(done)break
        if((size+=value.length)>limit){await stream.cancel();throw Error()}
        chunks.push(value)
      }
      const bytes=new Uint8Array(size)
      let pos=0
      for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.byteLength}
      if(here())ipcRenderer.send('eco:response',{id,status:response.status,type,last:response.headers.get('x-eco-last'),bytes})
    }catch{ipcRenderer.send('eco:response',{id,status:0})}
    finally{flights.delete(id)}
  })
  ipcRenderer.send('eco:ready')
},{once:true})
