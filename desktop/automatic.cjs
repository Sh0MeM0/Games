'use strict'
// Ephemeral HyperDHT endpoints only. No user data, passwords or invitation
// tickets in discovery records. The invitation pins the host's Noise public key.
const DHT=require('hyperdht')
const {hkdfSync}=require('node:crypto')
const {promisify}=require('node:util')
const {gzip,gunzip}=require('node:zlib')
const compress=promisify(gzip),decompress=promisify(gunzip)
const MB=1024*1024,CHUNK=512*1024
const lost='Не удалось связаться с основным ПК. Проверьте, что программа на нём открыта и доступ включён. Если сеть блокирует UDP, попробуйте другую сеть.'
function unavailable(cause){
  const code=cause?.code||'CONNECT_TIMEOUT'
  const network=code==='HOLEPUNCH_DOUBLE_RANDOMIZED_NATS'||code==='REMOTE_NOT_HOLEPUNCHABLE'
  const busy=['REMOTE_ABORTED','HOLEPUNCH_ABORTED','PEER_BUSY'].includes(code)
  const message=network?'Маршрутизаторы не позволили установить прямое соединение. Попробуйте другую сеть или запросите подключение через сервер Iroh Relay организации.':
    busy?'Не удалось согласовать прямое соединение. Повторите через минуту или попробуйте другую сеть.':lost
  return Object.assign(Error(message),{connectionFailure:true,code,busy})
}
function network(options){
  // The non-public bootstrap option is used by isolated integration tests.
  const node=new DHT({ephemeral:true,port:[0,0],...(options.bootstrap?{bootstrap:options.bootstrap,host:'127.0.0.1'}:{})})
  node.on('error',()=>{})
  return node
}
function listen(key,handler,options={}){
  const node=network(options)
  const pair=DHT.keyPair(Buffer.from(hkdfSync('sha256',key,'','EcoVodProekt/auto/1',32)))
  const peer={mode:'auto',address:'',id:pair.publicKey.toString('hex'),hint:''}
  const sockets=new Set()
  let started=false,failed=false,closed=false,active=0,buffered=0
  const server=node.createServer({firewall:()=>closed||sockets.size>=160,shareLocalAddress:false})
  server.on('connection',socket=>{
    socket.on('error',()=>{})
    if(closed||sockets.size>=160)return socket.destroy()
    sockets.add(socket)
    const requests=new Set()
    let authorized=false,failedAuth=0
    socket.setTimeout(18000)
    socket.once('close',()=>sockets.delete(socket))
    socket.on('end',()=>socket.destroy())
    socket.on('data',data=>{
      if(closed||socket.destroyed||data.length<6||data.length>8*MB+4||active>=128||
          requests.size>=12||buffered+data.length>96*MB)return socket.destroy()
      const id=data.readUInt32BE(0)
      if(!id||requests.has(id))return socket.destroy()
      requests.add(id);active++;buffered+=data.length
      handle(id,data).catch(()=>socket.destroy()).finally(()=>{
        requests.delete(id);active--;buffered-=data.length
      })
    })
    async function handle(id,data){
      const {action,payload,token}=JSON.parse(data.subarray(4).toString())
      if(typeof action!=='string'||action.length>70||(!token&&action!=='join.link')||
          (data.length>MB+4&&!['sync.push','chat.send'].includes(action)))throw Error()
      let result
      try{
        const reply=await handler(action,payload,token)
        if(closed||socket.destroyed)return
        result={data:reply??null}
        authorized=true
        socket.setTimeout(105000)
      }catch(e){if(!authorized&&++failedAuth>3)throw e;result={error:e.code||e instanceof TypeError||e instanceof SyntaxError?'Ошибка запроса':e.message}}
      const plain=Buffer.from(JSON.stringify(result))
      if(plain.length>64*MB)throw Error()
      const zipped=plain.length>4096&&!['join.link','people.invite','people.code','people.status'].includes(action)
      const body=zipped?await compress(plain,plain.length<120000?{level:1,windowBits:13,memLevel:5}:{level:1}):plain
      // SecretStream preserves atomic writes. Chunk large replies and respect
      // backpressure, including when a slow peer asks for several attachments.
      for(let pos=0;pos<body.length;pos+=CHUNK){
        if(closed||socket.destroyed)return
        const part=body.subarray(pos,pos+CHUNK),frame=Buffer.allocUnsafe(5+part.length)
        frame.writeUInt32BE(id);frame[4]=(zipped?1:0)|(pos+part.length===body.length?2:0)
        frame.set(part,5)
        if(!socket.write(frame)&&!await socket.flush())return
      }
    }
  })
  server.on('error',()=>{failed=true})
  server.listen(pair).then(()=>{started=true},()=>{failed=true})
  const direct=()=>!closed&&!failed&&started&&node.online&&server.relayAddresses.length>0
  return {
    peer:()=>peer,
    status:()=>({mode:'auto',address:'',ready:direct(),primaryReady:direct(),cloudReady:false,
      error:failed?'Не удалось запустить автоматическую связь. Повторяем подключение.':''}),
    async close(){
      closed=true
      for(const s of sockets)s.destroy()
      await node.destroy().catch(()=>{})
    }
  }
}

function createClient(peer,options={}){
  let node,socket,pending,closed=false,seq=0
  const waiting=new Map()
  const id=Buffer.from(peer.id,'hex')
  function open(){
    if(closed)return Promise.reject(Error(lost))
    if(pending)return pending
    if(!node)node=network(options)
    const s=socket=node.connect(id,{shareLocalAddress:false})
    let failure
    s.on('error',error=>{failure=error})
    s.on('end',()=>s.destroy())
    s.on('data',data=>{
      if(data.length<6||data.length>CHUNK+5||data[4]>3)return s.destroy()
      const k=data.readUInt32BE(0),part=waiting.get(k)
      if(!part||part.socket!==s||part.size+data.length-5>64*MB)return s.destroy()
      part.chunks.push(data.subarray(5));part.size+=data.length-5
      if(data[4]&2){
        waiting.delete(k);clearTimeout(part.timer)
        part.done({body:Buffer.concat(part.chunks,part.size),zipped:data[4]&1})
      }
    })
    s.once('close',()=>{
      if(s===socket){socket=null;pending=null}
      for(const [k,v] of waiting)if(v.socket===s){
        waiting.delete(k);clearTimeout(v.timer);v.fail(unavailable(failure))
      }
    })
    const timer=setTimeout(()=>s.destroy(),options.connectTimeout||22000)
    pending=s.opened.then(ok=>{
      if(!ok||closed||s!==socket||s.destroyed||!id.equals(s.remotePublicKey)){
        s.destroy();throw unavailable(failure)
      }
      return s
    },error=>{s.destroy();throw unavailable(error)}).finally(()=>clearTimeout(timer))
    return pending
  }
  async function send(action,payload={},token){
    const body=Buffer.from(JSON.stringify({action,payload,token}))
    if(body.length>(['sync.push','chat.send'].includes(action)?8:1)*MB)throw Error('Слишком большой запрос')
    const s=await open()
    if(closed||s.destroyed||waiting.size>=12)throw unavailable()
    seq=(seq+1)>>>0||1
    const k=seq,frame=Buffer.allocUnsafe(4+body.length)
    frame.writeUInt32BE(k);frame.set(body,4)
    const reply=await new Promise((done,fail)=>{
      const timer=setTimeout(()=>{waiting.delete(k);fail(unavailable());s.destroy()},30000)
      waiting.set(k,{socket:s,chunks:[],size:0,done,fail,timer})
      try{s.write(frame)}catch{clearTimeout(timer);waiting.delete(k);s.destroy();fail(unavailable())}
    })
    const plain=reply.zipped?await decompress(reply.body,{maxOutputLength:64*MB}):reply.body
    const result=JSON.parse(plain.toString())
    if(result.error)throw Error(result.error)
    return result.data
  }
  return {send,ready:open,async close(){
    closed=true;socket?.destroy()
    if(node)await node.destroy().catch(()=>{})
  }}
}
module.exports={listen,createClient}
