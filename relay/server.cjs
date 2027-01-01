'use strict'
// Single-instance packet switch. It has no employee accounts, decryption keys,
// filesystem queues or application API. The primary PC proves its identity
// against a fresh challenge before this process can route any bytes to it.
const {createServer}=require('node:http')
const {createPublicKey,verify,randomBytes,createHash}=require('node:crypto')
const {WebSocketServer,WebSocket}=require('ws')
const MB=1024*1024,CHUNK=256*1024,MAX_PEERS=180
// The primary has one upstream WebSocket for all employees. Limit concurrent
// large requests per primary, preserving space for small interactive messages.
const UPLOADS=2,BULK=64*1024,MAX_HELD=96*MB
const health=JSON.stringify({service:'ecovodproekt-relay',protocol:1,version:require('./package.json').version})
const valid=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const sha=s=>createHash('sha256').update(s).digest('hex')
const prefix=Buffer.from('302a300506032b6570032100','hex')
function createRelay(allowed){
 if(!Array.isArray(allowed)||!allowed.length||allowed.length>4||!allowed.every(valid))throw Error('Set HOST_FINGERPRINTS to the approved SHA-256 fingerprints')
 const http=createServer({requestTimeout:12000,headersTimeout:10000,maxHeaderSize:8192},(req,res)=>{
   const ok=req.method==='GET'&&(req.url==='/health'||req.url==='/')
   res.writeHead(ok?200:404,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
   res.end(ok?health:'{}')
 })
 const sockets=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:CHUNK+17})
 const hosts=new Map(),routes=new Map()
 let queued=0,held=0
 http.on('upgrade',(req,socket,head)=>{
   if(req.method!=='GET'||req.url!=='/v1/link'||req.headers.origin||sockets.clients.size>=MAX_PEERS)return socket.destroy()
   sockets.handleUpgrade(req,socket,head,ws=>sockets.emit('connection',ws))
 })
 function send(to,frame){
   const size=frame.length
   if(to.readyState!==WebSocket.OPEN||to.bufferedAmount>24*MB||queued+size>64*MB)return false
   queued+=size
   to.send(frame,err=>{queued-=size;if(err)to.terminate()})
   return true
 }
 function drop(ws,code=1008){
   if(ws.readyState!==WebSocket.OPEN)return
   // A proxy can consume WebSocket control frames. Also report the reason
   // in the data stream before closing, without disclosing any identity.
   send(ws,JSON.stringify({refused:code}))
   ws.close(code)
   setTimeout(()=>ws.terminate(),1500).unref()
 }
 function login(ws,msg){
   if(msg.role==='host'){
     const {id,hub,session,signature}=msg
     if(!valid(id)||!valid(hub)||!valid(session)||!allowed.includes(sha(id))||
       typeof signature!=='string'||!/^[a-f0-9]{128}$/.test(signature))return drop(ws)
     const publicKey=createPublicKey({type:'spki',format:'der',key:Buffer.concat([prefix,Buffer.from(id,'hex')])})
     const input=Buffer.from(['EcoVodProekt/ws/1',ws.nonce,hub,session].join('/'))
     if(!verify(null,input,publicKey,Buffer.from(signature,'hex')))return drop(ws)
     if(hosts.has(hub)&&hosts.get(hub).identity!==id)return drop(ws)
     for(const previous of hosts.values())if(previous.identity===id){hosts.delete(previous.hub);drop(previous,1012)}
     ws.identity=id;ws.hub=hub;ws.session=session
     ws.uploads=new Set();ws.waiting=new Set()
     hosts.set(hub,ws)
   }else if(msg.role==='client'&&valid(msg.hub)){
     const host=hosts.get(msg.hub)
     if(!host||host.readyState!==WebSocket.OPEN)return drop(ws,4010)
     ws.host=host;ws.session=host.session
   }else return drop(ws)
   ws.nonce=null;clearTimeout(ws.timer)
   send(ws,JSON.stringify({session:ws.session,now:Date.now()}))
 }
 // Assemble complete encrypted requests only. A lost connection mid-file
 // must not strand partial data in the primary's shared WebSocket decoder.
 function forget(r){
   held-=r.held;r.held=0;r.frames=null
 }
 function finish(r){
   const ws=r.owner,host=ws.host
   routes.delete(r.id);ws.requests.delete(r.id)
   forget(r)
   host.waiting.delete(r)
   if(host.uploads.delete(r))drain(host)
 }
 function transmit(r){
   const ws=r.owner
   if(!r.complete||r.sent||ws.readyState!==WebSocket.OPEN)return
   if(ws.host.readyState!==WebSocket.OPEN||hosts.get(ws.host.hub)!==ws.host)return drop(ws,4010)
   // Reserve enough room for the entire request before the first frame.
   if(ws.host.bufferedAmount+r.held>24*MB||queued+r.held>64*MB)return drop(ws,1013)
   r.sent=true
   for(const frame of r.frames)if(!send(ws.host,frame))return drop(ws,1013)
   forget(r)
 }
 function drain(host){
   if(host.readyState!==WebSocket.OPEN||hosts.get(host.hub)!==host)return
   for(const r of host.waiting){
     if(host.uploads.size>=UPLOADS)break
     host.waiting.delete(r)
     const ws=r.owner
     if(ws.readyState!==WebSocket.OPEN)continue
     host.uploads.add(r)
     ws.blocked=false;ws.alive=true
     ws.resume()
     transmit(r)
   }
 }
 function buffer(ws,r,bytes,last){
   // Non-final frames are fixed-size in v1. Bound both byte and frame counts.
   if((!last&&bytes.length!==CHUNK+17)||r.frames.length>=33||held+bytes.length>MAX_HELD)return drop(ws,1013)
   held+=bytes.length;r.held+=bytes.length
   r.frames.push(bytes);r.complete=last
   const host=ws.host
   if(host.uploads.has(r))return transmit(r)
   if(host.waiting.has(r))return
   if(host.uploads.size<UPLOADS){
     host.uploads.add(r)
     return transmit(r)
   }
   // Pause the producing socket instead of buffering the rest of the file.
   // Never pause a producer whose unfinished upload would block the queue.
   if(ws.blocked||[...host.uploads].some(other=>other.owner===ws&&!other.complete))return drop(ws,1013)
   host.waiting.add(r)
   ws.blocked=true
   ws.pause()
 }
 function forward(ws,bytes){
   if(bytes.length<18||bytes[16]>1)return drop(ws)
   const id=bytes.toString('hex',0,16),last=bytes[16]===1,part=bytes.length-17
   let r=routes.get(id)
   if(ws.host){
     if(ws.host.readyState!==WebSocket.OPEN||hosts.get(ws.host.hub)!==ws.host)return drop(ws,4010)
     if(!r){
       if(ws.requests.size>=12||routes.size>=320)return drop(ws,1013)
       r={id,owner:ws,request:0,response:0,sent:false,started:Date.now(),held:0,frames:!last||part>=BULK?[]:null}
       routes.set(id,r);ws.requests.add(id)
     }
     if(r.owner!==ws||r.sent||r.complete||(r.request+=part)>8*MB+1024)return drop(ws)
     if(r.frames)return buffer(ws,r,bytes,last)
     r.sent=last
     if(!send(ws.host,bytes))drop(ws,1013)
   }else{
     // Late responses to a disconnected client are discarded.
     if(!r||r.owner.host!==ws||!r.sent)return
     if((r.response+=part)>64*MB+1024||!send(r.owner,bytes))drop(r.owner,1013)
     if(last)finish(r)
   }
 }
 sockets.on('connection',ws=>{
   ws.alive=true;ws.requests=new Set();ws.nonce=randomBytes(32).toString('hex')
   ws.timer=setTimeout(()=>drop(ws),10000)
   ws.on('error',()=>ws.terminate())
   ws.on('close',()=>{
     clearTimeout(ws.timer)
     for(const id of ws.requests)finish(routes.get(id))
     if(ws.hub){
       if(hosts.get(ws.hub)===ws)hosts.delete(ws.hub)
       for(const other of sockets.clients)if(other.host===ws)drop(other,4010)
     }
   })
   ws.on('message',(data,binary)=>{
     if(ws.readyState!==WebSocket.OPEN)return
     try{
       if(ws.nonce&&!binary&&data.length<=1024)return login(ws,JSON.parse(data))
       if(!ws.nonce&&!binary&&data.length===3&&data.toString()==='ack'){ws.alive=true;return}
       if(!ws.nonce&&binary)return forward(ws,data)
       drop(ws)
     }catch{drop(ws)}
   })
   send(ws,JSON.stringify({challenge:ws.nonce}))
 })
 const pulse=setInterval(()=>{
   for(const ws of sockets.clients){
     // Some HTTP proxies answer protocol pings themselves. Verify that
     // the application on the other end is actually receiving data.
     if(ws.nonce)continue
     if(!ws.alive&&!ws.blocked)ws.terminate()
     else if(ws.readyState===WebSocket.OPEN){ws.alive=false;send(ws,'ok')}
   }
   for(const r of routes.values())if(Date.now()-r.started>90000)drop(r.owner,1013)
 },14000)
 pulse.unref()
 function interrupt(){for(const ws of sockets.clients)ws.terminate()}
 return {http,interrupt,stats:()=>({connections:[...sockets.clients].filter(ws=>ws.readyState===WebSocket.OPEN).length,hosts:hosts.size,pending:routes.size,queued,held,waiting:[...hosts.values()].reduce((n,h)=>n+h.waiting.size,0)}),
   close(){clearInterval(pulse);interrupt();sockets.close();return new Promise(ok=>http.close(ok))}}
}
if(require.main===module){
 const relay=createRelay((process.env.HOST_FINGERPRINTS||'').trim().split(','))
 relay.http.listen(Number(process.env.PORT||10000),'0.0.0.0',()=>console.log('EcoVodProekt relay v1 ready'))
 for(const s of ['SIGINT','SIGTERM'])process.once(s,()=>void relay.close())
}
module.exports={createRelay}
