'use strict'
// Only the main process can start this transport, with a fixed executable
// and origin. Each call is already serialized for the encrypted service.
// Never put a header, package, ticket or user-supplied argument on the CLI.
const {spawn}=require('node:child_process')
const path=require('node:path')
const {createInterface}=require('node:readline')
const base='https://ecovodproekt-link.ecovpwork.chatgpt.site/v1/'
const allowed=/^(time|diagnostic|find|online|register|poll|take|send|result|put|done|hints)$/
const header=/^(content-type|x-eco-(hub|secret|id|part|last|lookup|locator|time|auth|public|signature|session|check))$/
const unavailable=()=>Object.assign(Error('Сетевая служба Windows недоступна.'),{code:'LINK_WINDOWS',connectionFailure:true})
function createWindowsLink(folder=process.resourcesPath){
 let current,seq=0
 function launch(){
  const proc=spawn(path.join(folder,'EcoNetwork.exe'),[],{
    windowsHide:true,stdio:['pipe','pipe','ignore'],cwd:folder
  })
  const pending=new Map(),lines=createInterface({input:proc.stdout,crlfDelay:Infinity})
  let idle,ended=false
  const channel={close,send}
  function close(){
    if(ended)return
    ended=true
    if(channel===current)current=null
    clearTimeout(idle)
    for(const entry of pending.values())entry.finish(unavailable())
    lines.close()
    proc.stdin.destroy()
    if(proc.exitCode===null&&!proc.killed)proc.kill()
  }
  for(const s of [proc,proc.stdin,proc.stdout])s.on('error',close)
  proc.once('exit',close)
  lines.once('close',close)
  lines.on('line',line=>{
   try{
     if(line.length>750000)throw unavailable()
     const r=JSON.parse(line),entry=pending.get(r.id)
     if(!entry)return
     if(!Number.isInteger(r.status)||r.status<200||r.status>599||
        !['application/octet-stream','application/json','text/html','other'].includes(r.type)){
       entry.finish(unavailable());return
     }
     const bytes=Buffer.from(r.body||'','base64')
     if(bytes.length>(r.type==='application/octet-stream'?524288:16384))throw unavailable()
     entry.finish(null,new Response([204,205,304].includes(r.status)?null:bytes,{status:r.status,
       headers:{'content-type':r.type,'x-eco-last':r.last===true?'1':'0'}}))
   }catch{close()}
  })
  function send(data,signal){
   if(ended||pending.size>=48||proc.stdin.writableLength>4194304||signal.aborted)throw unavailable()
   clearTimeout(idle)
   return new Promise((ok,fail)=>{
    function finish(err,response){
     if(!pending.delete(data.id))return
     signal.removeEventListener('abort',cancel)
     if(!pending.size&&!ended){idle=setTimeout(close,40000);idle.unref()}
     if(err)fail(err);else ok(response)
    }
    function cancel(){
     finish(unavailable())
     if(!pending.size)close()
    }
    pending.set(data.id,{finish})
    signal.addEventListener('abort',cancel,{once:true})
    try{proc.stdin.write(JSON.stringify(data)+'\n')}catch{close()}
   })
  }
  return channel
 }
 const make=engine=>async(url,{method,headers,body,signal})=>{
   const action=url.slice(base.length)
   if(!url.startsWith(base)||!allowed.test(action)||method!==(action==='time'?'GET':'POST')||
      !signal||signal.aborted||body&&(!ArrayBuffer.isView(body)||body.byteLength>524288||!['send','put','diagnostic'].includes(action))||
      Object.entries(headers).some(([k,v])=>!header.test(k)||typeof v!=='string'||!/^[a-zA-Z0-9,./-]{0,4160}$/.test(v)))throw unavailable()
   current??=launch()
   return current.send({id:++seq,engine,action,headers,body:body?Buffer.from(body).toString('base64'):''},signal)
 }
 return {windows:make('windows'),user:make('user'),close:()=>current?.close(),running:()=>!!current}
}
module.exports={...createWindowsLink(),createWindowsLink}
