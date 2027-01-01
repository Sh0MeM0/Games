'use strict'
// The primary network is never reconfigured when an optional relay is added.
async function managed(config,key,handler,options={}){
  const {startHost,settings}=require('./internet.cjs')
  // The Internet worker handles only direct sockets. HTTPS runs independently
  // in the parent, where Electron has access to the Windows network session.
  const {legacyHints,report,http,fallback,browser,tab,native,enableCloud,socketURL,...worker}=options
  // IPC cannot clone callbacks. Keep the service hooks in the parent for
  // every mode, including manual direct and relay connections.
  if(config.mode!=='auto')return startHost(config,key,handler,worker)
  let relay,listener,closed=false,requested='',error='',timer,generation=0,backup,identity,stream
  const primary=await startHost({mode:'auto'},key,handler,worker)
  function state(){
    const a=primary.status(),b=relay?.status(),streamReady=!!stream?.ready(),online=streamReady||!!backup?.ready()
    return {...a,address:requested,ready:!!(a.ready||b?.ready||online),primaryReady:a.ready,backupReady:!!b?.ready,
      cloudReady:online,streamReady,streamError:stream?.fault()||'',
      cloudWindows:!streamReady&&!!backup?.viaWindows(),cloudTab:!streamReady&&!!backup?.viaTab(),cloudBrowser:!streamReady&&!!backup?.viaBrowser(),cloudError:online?'':stream?.fault()||backup?.fault()||'',error:online?'':a.error,backupError:error||b?.error||''}
  }
  function peer(){
    if(!primary.status().ready&&!backup?.ready()&&!stream?.ready())return relay?.status().ready?relay.peer():null
    const route=primary.status().ready?{...primary.peer()}:{...identity}
    if(relay?.status().ready)route.backup=relay.peer()
    else if(backup&&route.id===identity.id)route.cloud=backup.hub
    return route
  }
  const changed=()=>{
    if(closed)return
    listener?.(peer())
    if(requested&&relay?.status().error)schedule()
  }
  primary.onPeer(changed)
  if(enableCloud??!options.bootstrap){
    try{
      const {hkdfSync}=require('node:crypto')
      const pair=require('hyperdht').keyPair(Buffer.from(hkdfSync('sha256',key,'','EcoVodProekt/auto/1',32)))
      identity={mode:'auto',address:'',id:pair.publicKey.toString('hex'),hint:''}
      backup=require('./cloud.cjs').host(pair,key,handler,{legacyHints,report,changed,http,fallback,browser,tab,native})
      const socket=require('./link-server.cjs')
      if(socket.endpoint(options))stream=socket.host(pair,backup.hub,handler,{...options,changed})
    }catch(e){report?.('internet',e)}
  }
  function schedule(){
    if(!closed&&!timer&&requested){
      timer=setTimeout(()=>{timer=null;void replace(requested)},30000)
      timer.unref()
    }
  }
  async function replace(address){
    clearTimeout(timer);timer=null
    const n=++generation
    requested=address;error=''
    const old=relay
    relay=null
    changed()
    await old?.close()
    if(!address||closed||generation!==n)return
    try{
      const next=await startHost(settings({mode:'relay',address}),key,handler,worker)
      if(closed||generation!==n)return next.close()
      relay=next
      relay.onPeer(changed)
      changed()
    }catch{
      if(generation!==n||closed)return
      error='Резервный узел не запустился. Повторим подключение через 30 секунд.'
      changed();schedule()
    }
  }
  if(config.address)void replace(config.address)
  return {peer,status:state,retryCloud:()=>backup?.retry(),onPeer:fn=>{listener=fn},replace,
    async check(){
      if(stream?.ready())return stream.check()
      if(!backup?.ready())throw Error(backup?.fault()||'Подключаем резервную связь. Повторите проверку через несколько секунд.')
      return backup.check()
    },
    async close(){closed=true;stream?.close();backup?.close();generation++;clearTimeout(timer);await Promise.all([primary.close(),relay?.close()])}}
}

// Race authenticated connections only, never the invitation or a write. Each
// workstation chooses its own route, then reuses that channel for all its RPCs.
function route(primary,secondary,grace=3000,preferBackup=false){
  let selected,pending,closed=false,chosenBackup=false
  const unavailable=()=>Object.assign(Error('Нет связи с основным ПК ни напрямую, ни через резервный узел. Проверьте доступ к интернету и запуск программы на основном ПК.'),{connectionFailure:true,code:'CONNECT_TIMEOUT'})
  const candidates=new Set()
  let cancel
  async function choose(){
    if(closed)throw unavailable()
    if(selected)return selected
    if(!pending){
      pending=new Promise((resolve,reject)=>{
        let done=false,count=0,backupStarted=false
        let failure,started=false
        const timer=setTimeout(preferBackup?startPrimary:startBackup,grace)
        cancel=()=>{clearTimeout(timer);done=true;reject(unavailable())}
        function attempt(factory){
          let transport
          Promise.resolve().then(async()=>{
            if(done)return
            transport=factory()
            candidates.add(transport)
            await transport.ready()
            if(done||closed)return
            for(const other of candidates)if(other!==transport)void other.close().catch(()=>{})
            candidates.clear()
            done=true;clearTimeout(timer);chosenBackup=factory===secondary;selected=transport;resolve(transport)
          }).catch(e=>{
            if(transport&&candidates.delete(transport))void transport.close().catch(()=>{})
            if(done)return
            if(e?.code?.startsWith('LINK_')&&(!failure||e.code.startsWith('LINK_WS')))failure=e
            if(++count===2){clearTimeout(timer);done=true;reject(failure||unavailable())}
            else if(factory===primary)startBackup()
            else startPrimary()
          })
        }
        function startBackup(){
          if(done||backupStarted)return
          backupStarted=true;attempt(secondary)
        }
        function startPrimary(){
          if(done||started)return
          started=true;attempt(primary)
        }
        if(preferBackup)startBackup()
        else startPrimary()
      }).finally(()=>{pending=null;cancel=null})
    }
    return pending
  }
  return {
    ready:choose,viaBackup:()=>!!selected&&chosenBackup,
    async send(...args){
      const conn=await choose()
      if(closed)throw unavailable()
      try{return await conn.send(...args)}
      catch(e){
        if(e.connectionFailure&&conn===selected){
          preferBackup=!chosenBackup;selected=null
          void conn.close().catch(()=>{})
        }
        throw e
      }
    },
    async close(){closed=true;cancel?.();await Promise.allSettled([selected?.close(),...[...candidates].map(v=>v.close())]);candidates.clear()}
  }
}
module.exports={managed,route}
