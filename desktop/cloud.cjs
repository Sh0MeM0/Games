'use strict'
// Purpose-specific HTTPS mailbox for the organization's registered host.
// libsodium Box authenticates the host public key from the invitation. Each RPC
// has a fresh ephemeral client key. No credentials in URLs or plaintext bodies.
const {randomBytes,hkdfSync,createHash}=require('node:crypto')
const sodium=require('sodium-native')
const {promisify}=require('node:util')
const {gzip,gunzip}=require('node:zlib')
const compress=promisify(gzip),decompress=promisify(gunzip)
const {setTimeout:pause}=require('node:timers/promises')
const base='https://ecovodproekt-link.ecovpwork.chatgpt.site/v1/'
const sha=x=>createHash('sha256').update(x).digest('hex')
const hex=n=>randomBytes(n).toString('hex')
const MB=1048576,chunk=MB/2
const down=()=>Object.assign(Error('Резервная связь недоступна. Проверьте интернет на обоих ПК и статус доступа на основном ПК.'),{connectionFailure:true,code:'CONNECT_TIMEOUT'})
function box(data,pk,sk){
 const nonce=randomBytes(24),cipher=Buffer.alloc(data.length+16)
 sodium.crypto_box_easy(cipher,data,nonce,pk,sk)
 return Buffer.concat([nonce,cipher])
}
function unbox(buffer,pk,sk){
 if(buffer.length<41)throw down()
 const plain=Buffer.alloc(buffer.length-40)
 if(!sodium.crypto_box_open_easy(plain,buffer.subarray(24),buffer.subarray(0,24),pk,sk))throw down()
 return plain
}
// The workspace session intentionally blocks all HTTP requests. Use a separate,
// non-persistent Chromium session for this fixed origin with Windows proxy and
// certificate settings. Never import cookies or renderer network permissions.
let session
async function systemFetch(url,options){
 if(!url.startsWith(base))throw down()
 session??=require('electron').session.fromPartition('eco-link-v16',{cache:false})
 return session.fetch(url,{...options,credentials:'omit',bypassCustomProtocolHandlers:true})
}
function issue(e,action){
 const reason=String(e?.cause?.code||e?.message||'')
 const code=e?.code==='LINK_WINDOWS'?'LINK_WINDOWS':e?.code==='LINK_TAB'?'LINK_TAB':e?.code==='LINK_BROWSER'?'LINK_BROWSER':e?.status===403&&e?.external?'LINK_EDGE':
   action==='find'&&e?.status===404?'LINK_OLD':
   action==='online'&&[404,503].includes(e?.status)?'LINK_OFFLINE':
   action==='register'&&e?.status===403?'LINK_DENIED':
   e?.status===429?'LINK_BUSY':e?.status?'LINK_HTTP':
   /CERT|TLS|SSL/.test(reason)?'LINK_TLS':/ENOTFOUND|EAI_AGAIN|ERR_NAME/.test(reason)?'LINK_DNS':
   /PROXY|TUNNEL/.test(reason)?'LINK_PROXY':e?.name==='TimeoutError'?'LINK_TIMEOUT':'LINK_NETWORK'
 const message={
  LINK_WINDOWS:'Нет ответа через сетевые службы Windows. Повторим подключение в фоне.',
  LINK_TAB:'Нет ответа от вкладки связи. Откройте её заново из программы.',
  LINK_BROWSER:'Встроенный браузер не смог открыть службу. Проверьте доступ к сети для приложения.',
  LINK_EDGE:'Сетевой отказ HTTP 403 до подтверждения службой. Проверьте доступ программы к сети.',
  LINK_OLD:'Резервный адрес для прежней ссылки не найден. Обновите основной ПК до 1.4.16, дождитесь «Резервная связь готова» и выдайте новую ссылку из той же карточки.',
  LINK_OFFLINE:'Служба отвечает, но основной ПК к ней не подключён. На нём в настройках дождитесь «Резервная связь готова».',
  LINK_DENIED:'Служба не подтвердила регистрацию основного ПК. Проверьте прежнюю папку данных и сохранность internet.json.',
  LINK_BUSY:'Служба занята. Повторяем подключение.',
  LINK_TLS:'Не удалось проверить сертификат. Проверьте дату и время Windows.',
  LINK_PROXY:'Прокси Windows не пропустил соединение со службой.',
  LINK_DNS:'Не удалось найти адрес службы. Проверьте подключение к интернету.',
  LINK_TIMEOUT:'Истекло время ожидания ответа службы.',
  LINK_HTTP:'Служба ответила с ошибкой HTTP '+(e?.status||0)+'.',
  LINK_NETWORK:'Нет ответа службы по HTTPS. Проверьте интернет и доступ приложения к сети.'
 }[code]
 const stage=({time:'время',register:'регистрация',online:'готовность',poll:'ожидание',find:'старая ссылка',
   hints:'маршрут',take:'приём',put:'передача',result:'ответ',send:'отправка',done:'подтверждение'})[action]
 return Object.assign(Error(message+' ('+code+(stage?' · '+stage:'')+')'),{code,connectionFailure:true,status:e?.status})
}
function wire(hub,signal,options={}){
 const http=options.http||(process.versions.electron&&process.type==='browser'?systemFetch:globalThis.fetch)
 const alternative=options.fallback||(http===systemFetch?globalThis.fetch:null)
 const browser=options.browser||(http===systemFetch?require('./link-browser.cjs').browserFetch:null)
 // The two native transports share one small helper and do not require
 // an open browser. Both use Windows' configured proxy and TLS policy.
 const native=options.native??(http===systemFetch&&process.platform==='win32'?require('./link-windows.cjs'):null)
 const isNative=fn=>!!native&&(fn===native.windows||fn===native.user)
 const tab=options.tab||(http===systemFetch?require('./link-tab.cjs'):null)
 let selected=options.initial||http
 async function post(action,attrs={},body){
   const headers=body?{'content-type':'application/octet-stream'}:{}
   if(hub&&action!=='time')headers['x-eco-hub']=hub
   for(const [k,v] of Object.entries(attrs))headers['x-eco-'+k]=String(v)
   const read=['time','online','find','poll','register'].includes(action)
   const run=async fn=>{
     const timeout=fn===tab?.fetch?26000:isNative(fn)?(['time','online','find'].includes(action)?8500:21000):fn===browser?23000:['time','online','find'].includes(action)?7500:18000
     const r=await fn(base+action,{method:action==='time'?'GET':'POST',headers,body,redirect:'error',cache:'no-store',
       signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)])})
     const type=r.headers.get('content-type')||''
     if(!r.ok||r.status===200&&type.includes('text/html')){
       // A service refusal is authoritative. Never replay it on a second
       // transport. The public time endpoint never requires authentication.
       const external=action==='time'||!type.includes('application/json')
       await r.body?.cancel()
       throw Object.assign(down(),{status:r.ok?403:r.status,external})
     }
     return r
   }
   let cause
   const active=tab?.active()
   const candidates=new Set([active&&tab.fetch,selected!==tab?.fetch&&selected,native?.windows,native?.user,http,browser,alternative].filter(Boolean))
   for(const candidate of candidates){
     if(signal.aborted)throw down()
     try{
       const r=await run(candidate)
       selected=candidate
       return r
     }catch(e){
       if(!cause||!active&&(e.status||e.code==='LINK_BROWSER'))cause=e
       // Only repeat discovery and the identical signed registration.
       // Never transmit an application request or a packet twice.
       if(!read||candidate===tab?.fetch||e.status&&(!e.external||![403,407].includes(e.status)))throw issue(e,action)
     }
   }
   throw issue(cause,action)
 }
 async function ask(...args){
   const r=await post(...args)
   return r.json()
 }
 async function put(action,attrs,data){
   for(let pos=0;pos<data.length;pos+=chunk){
     const result=await ask(action,{...attrs,part:pos/chunk,last:Number(pos+chunk>=data.length)},data.subarray(pos,pos+chunk))
     if(!result.ok)throw down()
   }
 }
 async function get(action,attrs,max){
   const parts=[]
   for(let part=0;part<=max;part++){
     let r
     for(let i=0;i<5;i++){
       r=await post(action,{...attrs,part})
       if(r.status!==204)break
     }
     if(r.status===204||r.headers.get('content-type')!=='application/octet-stream')throw down()
     const data=Buffer.from(await r.arrayBuffer())
     if(!data.length||data.length>chunk)throw down()
     parts.push(data)
     if(r.headers.get('x-eco-last')==='1')return Buffer.concat(parts)
   }
   throw down()
 }
 return {ask,put,get,preferred:()=>selected,viaWindows:()=>isNative(selected),viaTab:()=>!!tab&&selected===tab.fetch,viaBrowser:()=>!!browser&&selected===browser}
}
// Both HTTPS and WebSocket carry the same sealed application messages.
async function answerPacket({bytes,sk,signal,session,id,offset,seen,handler,probing}){
   const pk=bytes.subarray(0,32)
   if(bytes.length>8*MB+1024)throw down()
   const plain=unbox(bytes.subarray(32),pk,sk)
   const {to,request,time,action,payload,token}=JSON.parse(plain.toString())
   if(signal.aborted||to!==session||id!==request||!Number.isSafeInteger(time)||Math.abs(time-Date.now()-offset)>120000||
     typeof action!=='string'||action.length>=70||(!token&&action!=='join.link')||
     (plain.length>MB+512&&!['sync.push','chat.send'].includes(action)))throw down()
   if(seen.has(id)||seen.size>20000)throw down()
   seen.set(id,Date.now())
   let result
   try{
     if(action==='link.probe'){
       if(!probing||token!==probing.nonce||payload?.nonce!==token)throw Error('Проверка завершена')
       result={data:token}
     }else result={data:(await handler(action,payload,token))??null}
   }
   catch(e){result={error:e.code||e instanceof TypeError||e instanceof SyntaxError?'Ошибка запроса':e.message}}
   if(signal.aborted)return
   const raw=Buffer.from(JSON.stringify(result))
   if(raw.length>64*MB)throw down()
   const zipped=raw.length>4096&&!['join.link','people.invite','people.code','people.status'].includes(action)
   const reply=Buffer.concat([Buffer.from([Number(zipped)]),zipped?await compress(raw,{level:1}):raw])
   return box(reply,pk,sk)
}
async function requestPacket({action,payload,token,pk,session,offset,exchange,done}){
   const id=hex(16),publicKey=Buffer.alloc(32),secretKey=Buffer.alloc(32)
   sodium.crypto_box_keypair(publicKey,secretKey)
   let answer
   try{
     const raw=Buffer.from(JSON.stringify({to:session,request:id,time:Date.now()+offset,action,payload,token}))
     if(raw.length>((action==='sync.push'||action==='chat.send'?8:1)*MB+512))throw down()
     const packed=await exchange(id,Buffer.concat([publicKey,box(raw,pk,secretKey)]))
     const plain=unbox(packed,pk,secretKey)
     done?.(id)
     answer=JSON.parse((plain[0]?await decompress(plain.subarray(1),{maxOutputLength:64*MB}):plain.subarray(1)).toString())
   }catch(e){throw e.connectionFailure?e:down()}finally{sodium.sodium_memzero(secretKey)}
   if(answer.error)throw Error(answer.error)
   return answer.data
 }
function host(pair,key,handler,options={}){
 const hub=Buffer.from(hkdfSync('sha256',key,'','EcoVodProekt/mailbox/1',32)).toString('hex')
 const secret=hex(32),auth=sha(secret),session=hex(32)
 const sk=Buffer.alloc(32)
 sodium.crypto_sign_ed25519_sk_to_curve25519(sk,pair.secretKey)
 const controller=new AbortController(),{signal}=controller
 const {ask,put,get,viaBrowser,viaTab,viaWindows,preferred}=wire(hub,signal,options)
 const seen=new Map()
 let seenAt=0,registered=false,offset=0,fault='',lastHints=0,hasHints=false,checking,probing
 const online=()=>!signal.aborted&&seenAt>0&&Date.now()-seenAt<36000
 function update(error){
   const message=error?.message||''
   if(fault!==message&&error)options.report?.('internet',error)
   fault=message
   options.changed?.()
 }
 async function publishHints(){
   if(!options.legacyHints||signal.aborted||Date.now()-lastHints<45000)return
   lastHints=Date.now()
   const hints=await options.legacyHints()
   if(!hasHints&&!hints.length)return
   await ask('hints',{secret,lookup:hints.join(',')})
   hasHints=!!hints.length
 }
 async function check(){
   if(!checking)checking=(async()=>{
     const reply=await ask('online')
     if(reply.session!==session)throw issue({status:503},'online')
     return true
   })().finally(()=>{checking=null})
   return checking
 }
 // Exercise a full encrypted round trip through the real queue without a
 // user, an invitation or a database write. Only our own challenge is valid.
 async function probe(){
   if(probing)return probing.promise
   const c=client({cloud:hub,id:pair.publicKey.toString('hex')},{...options,initial:preferred()})
   const nonce=hex(32)
   const abort=()=>void c.close()
   const timer=setTimeout(abort,24000)
   signal.addEventListener('abort',abort,{once:true})
   const promise=c.send('link.probe',{nonce},nonce).then(v=>{
     if(v!==nonce)throw down()
     return true
   }).finally(()=>{
     clearTimeout(timer);signal.removeEventListener('abort',abort);abort();probing=null
   })
   probing={nonce,promise}
   return promise
 }
 async function register(){
   const clock=await ask('time')
   if(clock.service!=='eco15'||!Number.isSafeInteger(clock.now))throw down()
   const time=clock.now,signature=Buffer.alloc(64)
   offset=time-Date.now()
   sodium.crypto_sign_detached(signature,Buffer.from(['eco15',hub,auth,session,time].join('/')),pair.secretKey)
   const result=await ask('register',{public:pair.publicKey.toString('hex'),auth,session,time,signature:signature.toString('hex')})
   if(!result.ok)throw down()
   await check()
   registered=true;seenAt=Date.now()
   update(null)
   lastHints=0
   void publishHints().catch(e=>{if(!signal.aborted)options.report?.('internet',e)})
 }
 async function processRequest(id){
   if(!/^[a-f0-9]{32}$/.test(id))return
   if(seen.has(id))return
   const bytes=await get('take',{id,secret},16)
   const reply=await answerPacket({bytes,sk,signal,session,id,offset,seen,handler,probing})
   await put('send',{id,secret},reply)
 }
 let wake,revision=0
 function retry(){revision++;wake?.()}
 async function loop(){
   let backoff=1500
   while(!signal.aborted){
     const started=revision
     try{
       if(!registered)await register()
       const {jobs}=await ask('poll',{secret})
       if(!Array.isArray(jobs))throw down()
       seenAt=Date.now();backoff=1500
       void publishHints().catch(e=>{if(!signal.aborted)options.report?.('internet',e)})
       for(const [id,t] of seen)if(t<seenAt-270000)seen.delete(id)
       let ran=false
       for(let i=0;i<jobs.length;i+=4){
         await Promise.allSettled(jobs.slice(i,i+4).map(async id=>{
           if(seen.has(id))return
           ran=true
           try{await processRequest(id)}catch{
             if(!signal.aborted)await put('send',{id,secret},randomBytes(72)).catch(()=>{})
           }
         }))
       }
       if(jobs.length&&!ran)await pause(600,undefined,{signal})
     }catch(e){
       if(signal.aborted)return
       registered=false;seenAt=0
       update(e.connectionFailure&&e.code?.startsWith('LINK_')?e:issue(e,'poll'))
       if(e.status===403)backoff=30000
       if(revision!==started)continue
       const delay=new AbortController()
       wake=()=>delay.abort()
       await pause(backoff,undefined,{signal:AbortSignal.any([signal,delay.signal])}).catch(()=>{})
       wake=null
       backoff=Math.min(30000,backoff*2)
     }
   }
 }
 void loop().catch(()=>{})
 return {hub,viaBrowser,viaTab,viaWindows,retry,approved:online,ready:online,fault:()=>fault,check:probe,close(){controller.abort()}}
}
function client(peer,options={}){
 const pk=Buffer.alloc(32)
 sodium.crypto_sign_ed25519_pk_to_curve25519(pk,Buffer.from(peer.id,'hex'))
 const controller=new AbortController(),{signal}=controller
 let lane=wire(peer.cloud,signal,options)
 let session,offset
 async function ready(){
   if(!peer.cloud&&options.locator){
     const result=await lane.ask('find',{locator:options.locator})
     if(!/^[a-f0-9]{64}$/.test(result.hub))throw issue({status:404},'find')
     peer.cloud=result.hub
     lane=wire(peer.cloud,signal,options)
   }
   const {session:to,now}=await lane.ask('online')
   if(!/^[a-f0-9]{64}$/.test(to)||!Number.isSafeInteger(now))throw down()
   session=to;offset=now-Date.now()
 }
 async function send(action,payload={},token){
   if(!session)await ready()
   return requestPacket({action,payload,token,pk,session,offset,
     exchange:async(id,data)=>{await lane.put('put',{id},data);return lane.get('result',{id},128)},
     done:id=>void lane.ask('done',{id}).catch(()=>{})})
 }
 return {ready,send,close:async()=>controller.abort()}
}
function legacyLocator(ticket){return sha('eco16/hint/'+sha(ticket))}
module.exports={host,client,legacyLocator,requestPacket,answerPacket}
