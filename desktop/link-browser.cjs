'use strict'
const path=require('node:path')
const origin='https://ecovodproekt-link.ecovpwork.chatgpt.site'
const landing=origin+'/connection'
const api=origin+'/v1/'
const allowed=/^(?:time|diagnostic|find|online|register|poll|take|send|result|put|done|hints)$/
const permitted=u=>u===landing||u.startsWith(api)&&allowed.test(u.slice(api.length))
const network=()=>Object.assign(Error('Резервная связь через встроенный браузер недоступна.'),{code:'LINK_BROWSER',connectionFailure:true})
let current,seq=0
function open(){
  const {WebContentsView,session}=require('electron')
  const s=session.fromPartition('eco-connection-17',{cache:false})
  s.setPermissionCheckHandler(()=>false)
  s.setPermissionRequestHandler((wc,p,cb)=>cb(false))
  s.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!permitted(d.url)}))
  if(!s.listenerCount('will-download'))s.on('will-download',event=>event.preventDefault())
  const view=new WebContentsView({webPreferences:{session:s,contextIsolation:true,sandbox:true,
    webSecurity:true,nodeIntegration:false,nodeIntegrationInSubFrames:false,webviewTag:false,
    devTools:false,backgroundThrottling:false,preload:path.join(__dirname,'link-preload.cjs')}})
  const wc=view.webContents,waiting=new Map()
  let accept,reject,idle,dead=false
  const started=new Promise((yes,no)=>{accept=yes;reject=no})
  const timer=setTimeout(close,12000)
  const lane={view,send,close}
  function close(){
    if(dead)return
    dead=true
    clearTimeout(idle);clearTimeout(timer)
    if(current===lane)current=null
    reject(network())
    for(const entry of waiting.values())entry.finish(network())
    if(!wc.isDestroyed())wc.close({waitForBeforeUnload:false})
  }
  function release(){
    clearTimeout(idle)
    if(!dead&&!waiting.size){idle=setTimeout(close,45000);idle.unref()}
  }
  const trusted=e=>!dead&&e.sender===wc&&e.senderFrame===wc.mainFrame&&e.senderFrame?.url===landing
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  for(const name of ['will-navigate','will-redirect','will-attach-webview'])wc.on(name,e=>e.preventDefault())
  for(const name of ['destroyed','render-process-gone','preload-error'])wc.once(name,close)
  wc.ipc.on('eco:ready',e=>{
    if(!trusted(e))return
    clearTimeout(timer);accept();release()
  })
  wc.ipc.on('eco:response',(e,reply)=>{
    if(!trusted(e))return
    const entry=waiting.get(reply?.id)
    if(!entry)return
    try{
      const {bytes,type,last,status}=reply
      if(!Number.isInteger(status)||status<200||status>599||!(bytes instanceof Uint8Array)||bytes.length>524288)throw network()
      const headers={'content-type':type||'','x-eco-last':last==='1'?'1':'0'}
      entry.finish(null,new Response([204,205,304].includes(status)?null:bytes,{status,headers}))
    }catch{entry.finish(network())}
  })
  void wc.loadURL(landing).catch(close)
  async function send(action,{headers,body,signal}){
    await started
    if(dead||wc.getURL()!==landing||waiting.size>=80||signal.aborted)throw network()
    clearTimeout(idle)
    const id=++seq
    return new Promise((resolve,fail)=>{
      function finish(error,result){
        if(!waiting.delete(id))return
        signal.removeEventListener('abort',cancel)
        release()
        if(error)fail(error)
        else resolve(result)
      }
      function cancel(){
        try{if(!dead)wc.send('eco:cancel',id)}catch{}
        finish(network())
      }
      waiting.set(id,{finish})
      signal.addEventListener('abort',cancel,{once:true})
      try{wc.send('eco:request',{id,action,headers,body})}catch{finish(network())}
    })
  }
  return lane
}
async function browserFetch(url,o){
  if(!url.startsWith(api)||!permitted(url)||o.method!==(url===api+'time'?'GET':'POST')||
    (o.body?.byteLength||0)>524288||o.signal.aborted)throw network()
  current??=open()
  return current.send(url.slice(api.length),o)
}
module.exports={browserFetch,close:()=>current?.close(),permitted}
