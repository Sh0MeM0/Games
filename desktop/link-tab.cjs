'use strict'
// Explicit fallback for a network in which only the user's default browser
// can reach the service. This loopback endpoint never accepts RPCs. It only
// hands off requests already prepared by cloud.cjs and correlates responses.
const http=require('node:http')
const {randomBytes}=require('node:crypto')
const origin='https://ecovodproekt-link.ecovpwork.chatgpt.site'
const base=origin+'/v1/'
const route=/^(?:time|diagnostic|find|online|register|poll|take|send|result|put|done|hints)$/
const failure=()=>Object.assign(Error('Вкладка связи недоступна.'),{code:'LINK_TAB',connectionFailure:true})
const cap=524288
const max=4*Math.ceil(cap/3)+1024
function createTab(){
 let live
 function close(){live?.close()}
 function active(){return !!live&&live.active()}
 async function start(open,onReady,readState=()=>({})){
   close()
   const ticket=randomBytes(32).toString('hex')
   let address,seen=0,ended=false,held,reset,expiry,id=0
   const pending=new Map()
   const active=()=>!ended&&seen>0&&Date.now()-seen<23000
   const server=http.createServer({maxHeaderSize:8192,requestTimeout:12000,headersTimeout:7500},(req,res)=>{
     const end=(s,data)=>{res.writeHead(s);res.end(data)}
     if(ended||!address||req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==address||
       req.headers.origin!==origin||!['/eco18/next','/eco18/result','/eco18/close'].includes(req.url))return end(403)
     res.setHeader('Access-Control-Allow-Origin',origin)
     res.setHeader('Cache-Control','no-store')
     res.setHeader('X-Content-Type-Options','nosniff')
     if(req.method==='OPTIONS'){
       res.setHeader('Access-Control-Allow-Methods','POST')
       res.setHeader('Access-Control-Allow-Headers','content-type, x-eco-tab')
       res.setHeader('Access-Control-Allow-Private-Network','true')
       res.setHeader('Access-Control-Max-Age','300')
       return end(204)
     }
     if(req.method!=='POST'||req.headers['x-eco-tab']!==ticket)return end(403)
     const size=Number(req.headers['content-length']||0)
     if(!Number.isSafeInteger(size)||size>max||req.headers['transfer-encoding'])return end(413)
     if(req.url==='/eco18/close'){end(204);setImmediate(stop);return}
     if(req.url==='/eco18/next'){
       if(size!==0||held)return end(409)
       const initial=!active()
       seen=Date.now();clearTimeout(expiry);expiry=setTimeout(stop,65000)
       held=res
       res.on('close',()=>{if(held===res){held=null;clearTimeout(reset)}})
       reset=setTimeout(()=>deliver(true),6500)
       if(initial)onReady?.()
       deliver(initial)
       return
     }
     if(!size||req.headers['content-type']!=='application/json')return end(400)
     const parts=[]
     req.on('error',()=>{})
     req.on('data',part=>parts.push(part))
     req.on('end',()=>{
       let item
       try{
         const r=JSON.parse(Buffer.concat(parts).toString())
         item=pending.get(r.id)
         if(!item?.sent)return end(204)
         if(!Number.isInteger(r.status)||r.status<200||r.status>599||
           !['application/octet-stream','application/json','text/html','other'].includes(r.type)||
           typeof r.body!=='string'||r.body.length>max)throw failure()
         const bytes=Buffer.from(r.body,'base64')
         if(bytes.length>(r.type==='application/octet-stream'?cap:16384))throw failure()
         const headers={'content-type':r.type,'x-eco-last':r.last===true?'1':'0'}
         item.finish(null,new Response([204,205,304].includes(r.status)?null:bytes,{status:r.status,headers}))
       }catch{if(item?.sent)item.finish(failure())}
       end(204)
     })
   })
   function deliver(heartbeat){
     if(!held||ended)return
     const item=Array.from(pending.values()).find(x=>!x.sent)
     if(!item&&!heartbeat)return
     const res=held;held=null;clearTimeout(reset)
     if(item)item.sent=true
     const state=readState()
     res.setHeader('Content-Type','application/json')
     res.end(JSON.stringify({job:item?.data,role:state.role==='host'?'host':'client',ready:!!state.ready,
       denied:!!state.denied,joined:!!state.joined}))
   }
   function fetch(url,{method,headers,body,signal}){
     const action=url.slice(base.length)
     if(!active()||!url.startsWith(base)||!route.test(action)||method!==(action==='time'?'GET':'POST')||
       signal.aborted||pending.size>=64||(body?.byteLength||0)>cap||
       Object.keys(headers).some(h=>!/^x-eco-(hub|secret|id|part|last|lookup|locator|time|auth|public|signature|session|check)$|^content-type$/.test(h)))
       return Promise.reject(failure())
     const data={id:++id,action,headers,body:body?Buffer.from(body).toString('base64'):''}
     return new Promise((ok,fail)=>{
       function finish(e,r){
         if(!pending.delete(data.id))return
         signal.removeEventListener('abort',cancel)
         if(e)fail(e);else ok(r)
       }
       const cancel=()=>finish(failure())
       signal.addEventListener('abort',cancel,{once:true})
       pending.set(data.id,{data,finish,sent:false})
       deliver(false)
     })
   }
   function stop(){
     if(ended)return
     ended=true;clearTimeout(reset);clearTimeout(expiry)
     if(live?.close===stop)live=null
     for(const request of pending.values())request.finish(failure())
     server.close();server.closeAllConnections()
   }
   server.maxConnections=16
   live={active,close:stop,fetch}
   try{
     await new Promise((resolve,reject)=>{
       server.once('error',reject);server.listen(0,'127.0.0.1',resolve)
     })
     if(ended){server.close();throw failure()}
     server.on('error',stop)
     address='127.0.0.1:'+server.address().port
     expiry=setTimeout(stop,120000)
     await open(origin+'/browser#'+server.address().port+'.'+ticket)
   }catch{stop();throw Error('Не удалось открыть вкладку связи. Проверьте браузер по умолчанию в Windows.')}
 }
 return {start,close,active,waiting:()=>!!live&&!active(),fetch:(url,o)=>live?live.fetch(url,o):Promise.reject(failure())}
}
module.exports={...createTab(),createTab}
