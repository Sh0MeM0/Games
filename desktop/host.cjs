'use strict'
const path=require('node:path')
const {fork}=require('node:child_process')

// The host owns SQLite, TLS and replication off the window's event loop.
// Only this private IPC connection is allowed to invoke local director actions.
async function backgroundHost({dir,root,version,source,port,report=()=>{}}){
  const entry=path.join(__dirname,'host-worker.cjs')
  const electron=!!process.versions.electron
  // Keep the crypto and compression pool local to this worker. Two lanes
  // bound concurrent registration memory without blocking the UI process.
  const env={...process.env,UV_THREADPOOL_SIZE:'2'}
  const child=electron?require('electron').utilityProcess.fork(entry,[],{env,serviceName:'ЭкоВодПроект · Сервер',stdio:'ignore'}):
    fork(entry,[],{env,serialization:'advanced',stdio:['ignore','ignore','inherit','ipc']})
  const pending=new Map()
  let seq=0,stopped=false,closing=false,spawned=false
  const send=message=>electron?child.postMessage(message):child.send(message)
  const failure=()=>Error('Сервер остановлен. Перезапустите программу на основном ПК.')
  function stop(){
    if(stopped)return
    stopped=true
    for(const {reject} of pending.values())reject(failure())
    pending.clear()
    if(spawned&&!closing)report('server',failure())
  }
  child.once('exit',stop)
  child.once('error',stop)
  child.on('message',m=>{
    if(m.log){report(m.log,m.error);return}
    const request=pending.get(m.id)
    if(!request)return
    pending.delete(m.id)
    if(m.error)request.reject(Object.assign(Error(m.error.message),{code:m.error.code}))
    else request.resolve(m.result)
  })
  const call=(op,...args)=>new Promise((resolve,reject)=>{
    if(stopped||closing&&op!=='close')return reject(failure())
    const id=++seq
    pending.set(id,{resolve,reject})
    try{send({op,args,id})}catch(e){pending.delete(id);reject(e)}
  })
  try{
    await new Promise((ok,fail)=>{
      child.once('spawn',()=>{spawned=true;ok()})
      child.once('error',fail)
      child.once('exit',()=>{if(!spawned)fail(failure())})
    })
    const info=await call('init',{dir,root,version,distribution:source&&path.dirname(source.file),port})
    return {
      publish:async payload=>{info.authorized=await call('publish',payload)},
      authorized:()=>info.authorized,authorize:async(...files)=>{info.authorized=await call("authorize",...files)},
      initialized:()=>info.initialized,fingerprint:info.fingerprint,
      ips:()=>require('../server/index.cjs').ips(),
      start:()=>call('start'),revokeLinks:()=>call('revokeLinks'),
      legacyHints:()=>call('legacyHints'),
      peer:peer=>call('peer',peer),
      local:(...args)=>call('local',...args),
      remote:(...args)=>call('remote',...args),
      async close(){
        if(closing||stopped)return
        closing=true
        try{await call('close')}finally{if(!stopped)child.kill()}
      }
    }
  }catch(e){closing=true;if(!stopped)child.kill();throw e}
}

// A manual click or invitation always bypasses the Windows sign-in delay.
function launchGate(run,ms=30000){
  let timer,started=false
  function start(){
    if(started)return
    started=true
    clearTimeout(timer)
    run()
  }
  return {start,schedule(){if(!started&&!timer)timer=setTimeout(start,ms)},cancel(){started=true;clearTimeout(timer)}}
}
module.exports={backgroundHost,launchGate}

// Work locally as soon as SQLite is ready. Restoring a saved remote listener
// must never hold up the window, race the settings dialog or rotate its key.
function connectionRecovery({start,needed,failed,initial=3000,cap=60000}){
  let timer,pending,stopped=false,changing=false,delay=initial
  function retry(){
    if(stopped||changing||timer||!needed())return
    timer=setTimeout(()=>{timer=null;wake()},delay)
    timer.unref()
    delay=Math.min(cap,delay*2)
  }
  function wake(){
    if(stopped||pending||changing||!needed())return
    clearTimeout(timer);timer=null
    pending=Promise.resolve().then(start).then(()=>{delay=initial},failed)
      .finally(()=>{pending=null;retry()})
  }
  async function change(apply){
    changing=true;clearTimeout(timer);timer=null
    try{
      await pending
      if(stopped)throw Error('Программа закрывается')
      return await apply()
    }finally{changing=false;delay=initial;retry()}
  }
  function stop(){stopped=true;clearTimeout(timer)}
  return {wake,retry,change,stop}
}
module.exports.connectionRecovery=connectionRecovery
