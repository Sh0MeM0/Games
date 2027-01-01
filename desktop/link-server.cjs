'use strict'
const {randomBytes}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')
const {WebSocket}=require('ws')
const sodium=require('sodium-native')
const {requestPacket,answerPacket}=require('./cloud.cjs')
const address=require('./relay-address.cjs')
// WebSocket clients otherwise supply their own connection factory, ignoring
// HTTPS_PROXY. Keep Windows TLS validation and honour the configured proxy.
const {Agent}=require('node:https')
const tlsAgent=new Agent({proxyEnv:process.env})
async function resolveAgent(url){
 if(!url.startsWith('wss:'))return undefined
 if(!process.versions.electron||process.type!=='browser'||process.env.HTTPS_PROXY||process.env.https_proxy)return tlsAgent
 // Ask Chromium about Windows settings. Do not copy cookies, login data or
 // certificates, and do not send system credentials to any proxy.
 const session=require('electron').session.fromPartition('eco-link-v16',{cache:false})
 const target=url.replace(/^wss:/,'https:')
 const first=(await session.resolveProxy(target)).split(';')[0].trim()
 if(first==='DIRECT')return tlsAgent
 const proxy=/^(PROXY|HTTPS) ([a-z0-9._-]+|\[[0-9a-f:]+\]):(\d{1,5})$/i.exec(first)
 if(!proxy)throw failure('LINK_WS_HTTP')
 return new Agent({proxyEnv:{HTTPS_PROXY:(proxy[1]==='HTTPS'?'https':'http')+'://'+proxy[2]+':'+proxy[3]}})
}
const CHUNK=256*1024, MB=1024*1024
const valid=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)
const random=()=>randomBytes(32).toString('hex')
const problems={
 LINK_WS_DENIED:'Сервер не подтвердил основной ПК. Проверьте прежнюю папку данных.',
 LINK_WS_OFFLINE:'Сервер доступен. Дождитесь подключения основного ПК.',
 LINK_WS_TIMEOUT:'Сервер связи не ответил вовремя.',
 LINK_WS_HTTP:'Сеть отклонила защищённое подключение к серверу.',
 LINK_WS:'Соединение с сервером прервалось.'
}
function failure(code='LINK_WS'){
 return Object.assign(Error(problems[code]+' ('+code+')'),{code,connectionFailure:true})
}
function endpoint(options={}){
 // The only alternative destinations are supplied by isolated test runners.
 if(options.socketURL!==undefined){
   if(!options.socketURL)return ''
   if(!/^ws:\/\/127\.0\.0\.1:\d+\/v1\/link$/.test(options.socketURL)&&
      !/^wss:\/\/[a-z0-9-]+\.onrender\.com\/v1\/link$/.test(options.socketURL))throw failure()
   return options.socketURL
 }
 return process.versions.electron&&process.type==='browser'&&!options.bootstrap&&!options.http?address:''
}
function connection(url,hub,pair,onPacket,onStop,agent){
 if(!valid(hub))throw failure()
 const ws=new WebSocket(url,{agent,handshakeTimeout:60000,maxPayload:CHUNK+17,perMessageDeflate:false,followRedirects:false})
 const controller=new AbortController()
 const signal=controller.signal
 const parts=new Map(),session=pair?random():''
 let ready=false,challenged=false,received=0,timer,ok,fail
 const established=new Promise((yes,no)=>{ok=yes;fail=no})
 function deadline(ms){
   clearTimeout(timer)
   timer=setTimeout(()=>stop(failure('LINK_WS_TIMEOUT')),ms)
   timer.unref()
 }
 function stop(err=failure()){
   if(signal.aborted)return
   clearTimeout(timer);controller.abort();parts.clear()
   if(ws.readyState===WebSocket.OPEN){
     ws.close(1000)
     setTimeout(()=>ws.terminate(),1200).unref()
   }else ws.terminate()
   fail(err);onStop(err)
 }
 deadline(65000)
 ws.on('error',()=>stop())
 ws.on('unexpected-response',(_req,res)=>{res.destroy();stop(failure('LINK_WS_HTTP'))})
 const lost=code=>stop(failure(code===4010?'LINK_WS_OFFLINE':code===1008&&pair?'LINK_WS_DENIED':'LINK_WS'))
 ws.on('close',lost)
 ws.on('message',(buf,binary)=>{
   if(signal.aborted)return
   try{
     if(ready&&!binary&&buf.length===2&&buf.toString()==='ok'){deadline(36000);ws.send('ack');return}
     if(!binary){
       if(buf.length>1024)throw failure()
       const data=JSON.parse(buf)
       if([1008,1012,1013,4010].includes(data.refused))return lost(data.refused)
       if(ready)throw failure()
       if(!challenged){
         if(!valid(data.challenge))throw failure()
         challenged=true;deadline(12000)
         let login={role:'client',hub}
         if(pair){
           const sig=Buffer.alloc(64)
           sodium.crypto_sign_detached(sig,Buffer.from(['EcoVodProekt/ws/1',data.challenge,hub,session].join('/')),pair.secretKey)
           login={role:'host',hub,session,id:pair.publicKey.toString('hex'),signature:sig.toString('hex')}
         }
         return ws.send(JSON.stringify(login))
       }
       if(!valid(data.session)||pair&&session!==data.session||!Number.isSafeInteger(data.now))throw failure()
       ready=true;deadline(36000)
       ok({session:data.session,offset:data.now-Date.now()});return
     }
     if(!ready||buf.length<18||buf[16]>1)throw failure()
     const id=buf.toString('hex',0,16),last=buf[16]===1
     let record=parts.get(id)
     if(!record){
       if(parts.size>=256)throw failure()
       record={chunks:[],size:0};parts.set(id,record)
     }
     const chunk=buf.subarray(17)
     record.size+=chunk.length;received+=chunk.length
     if(received>96*MB||record.size>(pair?8:64)*MB+1024||record.chunks.length>=258||!last&&chunk.length!==CHUNK)throw failure()
     record.chunks.push(chunk)
     if(last){
       parts.delete(id);received-=record.size
       onPacket(id,record.chunks.length===1?chunk:Buffer.concat(record.chunks))
     }
   }catch{stop()}
 })
 async function send(id,data){
   for(let pos=0;pos<data.length;pos+=CHUNK){
     if(signal.aborted||!ready||ws.readyState!==WebSocket.OPEN||ws.bufferedAmount>32*MB)throw failure()
     const part=data.subarray(pos,pos+CHUNK),frame=Buffer.allocUnsafe(part.length+17)
     frame.write(id,0,16,'hex');frame[16]=Number(pos+part.length===data.length);frame.set(part,17)
     await new Promise((resolve,reject)=>ws.send(frame,err=>err?reject(failure()):resolve()))
   }
 }
 return {established,send,signal,stop}
}
function client(peer,options={}){
 const pk=Buffer.alloc(32)
 sodium.crypto_sign_ed25519_pk_to_curve25519(pk,Buffer.from(peer.id,'hex'))
 const pending=new Map()
 let link,preparing,stopped=false
 function receive(id,bytes){pending.get(id)?.finish(null,bytes)}
 function closed(error){stopped=true;for(const p of pending.values())p.finish(error)}
 async function open(){
   const url=endpoint(options)
   const agent=await resolveAgent(url)
   if(stopped)throw failure()
   link=connection(url,peer.cloud,null,receive,closed,agent)
   return link.established
 }
 function ready(){
   if(stopped)throw failure()
   return preparing??=open()
 }
 function exchange(id,buffer){
   if(stopped||pending.size>=12)throw failure()
   return new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>link.stop(failure('LINK_WS_TIMEOUT')),80000)
     function finish(err,data){
       if(!pending.delete(id))return
       clearTimeout(timer)
       if(err)reject(err);else resolve(data)
     }
     pending.set(id,{finish})
     link.send(id,buffer).catch(()=>link.stop())
   })
 }
 async function send(action,payload={},token){
   const {session,offset}=await ready()
   return requestPacket({action,payload,token,pk,session,offset,exchange})
 }
 return {ready,send,close:async()=>{stopped=true;link?.stop()}}
}
function host(pair,hub,handler,options={}){
 const controller=new AbortController(),{signal}=controller
 const sk=Buffer.alloc(32)
 sodium.crypto_sign_ed25519_sk_to_curve25519(sk,pair.secretKey)
 let link,fault='',online=false,probing,backoff=1000
 const changed=err=>{
   if(err&&fault!==err.message)options.report?.('internet',err)
   fault=err?.message||'';online=!err&&!signal.aborted;options.changed?.()
 }
 async function connect(){
   let current,state,active=0,buffered=0,lastSweep=0,reason
   const url=endpoint(options),agent=await resolveAgent(url)
   if(signal.aborted)return
   const seen=new Map()
   const closed=new Promise(resolve=>{
     current=connection(url,hub,pair,(id,bytes)=>{
       if(!state||active>=192||buffered+bytes.length>80*MB)return
       if(Date.now()-lastSweep>30000){
         lastSweep=Date.now()
         for(const [key,t] of seen)if(t<lastSweep-270000)seen.delete(key)
       }
       active++;buffered+=bytes.length
       answerPacket({...state,bytes,sk,signal:current.signal,id,seen,handler,probing})
        .catch(()=>randomBytes(72))
        .then(reply=>current.send(id,reply)).catch(()=>current.stop())
        .finally(()=>{active--;buffered-=bytes.length})
     },err=>{reason=err;resolve()},agent)
   })
   link=current
   state=await current.established
   if(current.signal.aborted||signal.aborted)return
   backoff=1000;changed(null)
   await closed
   if(!signal.aborted)throw reason
 }
 async function loop(){
   while(!signal.aborted){
     try{await connect()}catch(err){
       if(signal.aborted)break
       changed(err?.connectionFailure?err:failure())
       if(err.code==='LINK_WS_DENIED')backoff=60000
     }
     await pause(backoff+Math.random()*600,undefined,{signal}).catch(()=>{})
     backoff=Math.min(backoff*2,60000)
   }
 }
 async function check(){
   if(probing)return probing.promise
   if(!online)throw failure()
   const c=client({id:pair.publicKey.toString('hex'),cloud:hub},options)
   const nonce=random(),timer=setTimeout(()=>void c.close(),20000)
   const promise=c.send('link.probe',{nonce},nonce).then(v=>{
     if(v!==nonce)throw failure()
     return true
   }).finally(()=>{clearTimeout(timer);void c.close();probing=null})
   probing={nonce,promise,c}
   return promise
 }
 void loop().catch(()=>{if(!signal.aborted)changed(failure())})
 return {ready:()=>online,fault:()=>fault,check,close(){
   online=false;controller.abort();link?.stop();void probing?.c.close();sodium.sodium_memzero(sk)
 }}
}
module.exports={endpoint,host,client}
