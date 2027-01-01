'use strict'
const {join}=require('node:path')
const {lookup}=require('node:dns/promises')
const {isIPv4}=require('node:net')
const {promisify}=require('node:util')
const gzip=promisify(require('node:zlib').gzip)
const gunzip=promisify(require('node:zlib').gunzip)
const {validate}=require('./transport.cjs')
const PORT=47632
const ALPN=Buffer.from('orbita/sync/1')
const MAX=1024*1024
const bad='Некорректная ссылка ЭкоВодПроект. Запросите новое приглашение.'
const lost='Нет связи с основным ПК. Проверьте интернет и запуск ЭкоВодПроект на основном ПК.'
const check=(ok,message=bad)=>{if(!ok)throw Error(message)}
function binding(){
  // Electron loads the Windows addon from resources, outside the ASAR.
  if(process.platform==='win32'&&__dirname.includes('app.asar'))
    return require(join(__dirname,'..','..','iroh.win32-x64-msvc.node'))
  return require('@number0/iroh')
}
function settings(input){
  const mode=input?.mode
  if(mode==='off'||mode==='test')return {mode,address:''}
  if(mode==='auto')return {mode,address:input.address?settings({mode:'relay',address:input.address}).address:''}
  const address=String(input?.address||'').trim().toLowerCase()
  if(mode==='direct')return {mode,address:validate(address)}
  check(mode==='relay'&&/^https:\/\/[a-z\d.-]+(?::\d{1,5})?\/?$/.test(address),
    'Нужен адрес сервера Iroh Relay вида https://relay.example.org')
  const url=new URL(address)
  validate(url.hostname)
  return {mode,address:url.origin+'/'}
}
function validPeer(peer){
  const {mode,address}=settings(peer)
  check(mode!=='off'&&typeof peer.id==='string'&&/^[0-9a-f]{64}$/.test(peer.id))
  const hint=mode==='test'?peer.hint||'':''
  if(hint)check(/^https:\/\/[a-z0-9-]+\.relay\.n0\.iroh\.link\.?\/$/.test(hint))
  const value={mode,address,id:peer.id,hint}
  if(mode==='auto'){
    check(!address)
    if(peer.cloud){
      check(!peer.backup&&typeof peer.cloud==='string'&&/^[a-f0-9]{64}$/.test(peer.cloud))
      value.cloud=peer.cloud
    }
    if(peer.backup){
      check(peer.backup.mode==='relay'&&!peer.backup.backup)
      value.backup=validPeer(peer.backup)
    }
  }
  return value
}
function invitation(peer,ticket){
  const {mode,address,id,hint,backup,cloud}=validPeer(peer)
  check(typeof ticket==='string'&&/^[a-f0-9]{64}$/.test(ticket))
  if(cloud)return 'orbita://join/v3/'+Buffer.from(ticket+id+cloud,'hex').toString('base64url')
  const params=[mode,address,id,hint,ticket]
  if(backup)params.push([backup.address,backup.id])
  const route=Buffer.from(JSON.stringify(params)).toString('base64url')
  return 'orbita://join/v2/'+route
}
function parse(value){
  if(typeof value==='string'&&/^orbita:\/\/join\/v3\/[A-Za-z0-9_-]{128}$/.test(value)){
    const encoded=Buffer.from(value.slice(-128),'base64url').toString('hex')
    const ticket=encoded.slice(0,64)
    const peer=validPeer({mode:'auto',id:encoded.slice(64,128),cloud:encoded.slice(128)})
    return {peer,ticket}
  }
  if(typeof value!=='string'||value.length>950||!/^orbita:\/\/join\/v2[#/][A-Za-z0-9_-]+$/.test(value))return null
  try{
    const [mode,address,id,hint,ticket,backup]=JSON.parse(Buffer.from(value.slice('orbita://join/v2/'.length),'base64url').toString('utf8'))
    const peer=validPeer({mode,address,id,hint,backup:backup&&{mode:'relay',address:backup[0],id:backup[1]}})
    if(invitation(peer,ticket)===value.replace('/v2#','/v2/'))return {peer,ticket}
  }catch{}
  return null
}
function reference(link){
  return require('node:crypto').createHash('sha256').update(link).digest('hex').slice(0,10).toUpperCase().replace(/^(.{5})/,'$1-')
}
function invitePage(link,name=''){
  const recipient=String(name).replace(/[&<>"']/g,'').slice(0,100)
  // parse accepts only the canonical orbita URL and a base64url token.
  check(parse(link))
  return `<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>Приглашение в ЭкоВодПроект</title>
<style>
*{box-sizing:border-box}body{font:16px/1.55 system-ui,sans-serif;background:#f3f5fc;color:#182344;margin:0;padding:7vh 16px}
main{max-width:570px;margin:auto;border:1px solid #dfe4f4;background:white;padding:clamp(20px,5vw,42px);border-radius:24px}
b{color:#4056df}h1{font-size:28px;line-height:1.2}a{display:inline-block;background:#4056df;padding:12px 23px;color:white;text-decoration:none;border-radius:10px;font-weight:600}
input{display:block;width:100%;margin-top:12px;color:#25355f;background:#f4f6ff;padding:11px;border:1px solid #c5cfee;border-radius:8px}small{display:block;margin-top:24px;color:#53658a}
</style><main><b>ЭкоВодПроект · Личное приглашение</b>
<h1>Присоединяйтесь к команде</h1>
<p>${recipient?recipient+' · ':''}<b>Приглашение № ${reference(link)}</b></p>
<p>Установите «ЭкоВодПроект» версии 1.4.19 или новее на ПК сотрудника. Нажмите кнопку и выберите «Принять приглашение» в программе. При первом входе основной компьютер должен быть на связи.</p>
<a href="${link}">Открыть ЭкоВодПроект</a>
<p>Сверьте номер приглашения на обоих ПК. Ссылка действует 24 часа с момента выдачи и подходит для одного входа. Никому её не пересылайте.</p>
<small><label>Если программа не открылась, скопируйте всю ссылку и вставьте её в первое поле на экране «Второстепенный компьютер».
<input readonly value="${link}"></label></small></main></html>`
}
function timeout(promise,ms,message=lost){
  let timer
  return Promise.race([promise,new Promise((_,fail)=>{timer=setTimeout(()=>fail(Error(message)),ms)})]).finally(()=>clearTimeout(timer))
}
async function endpoint(config,key,options){
  const {Endpoint,RelayMode}=binding()
  const b=Endpoint.builder()
  if(config.mode==='test')b.applyN0()
  else{
    b.applyMinimal()
    b.relayMode(config.mode==='direct'?RelayMode.disabled():RelayMode.customFromUrls([options.relayOverride||config.address]))
  }
  if(key){
    b.secretKey(key)
    b.alpns([ALPN])
    if(config.mode==='direct')b.bindAddr('0.0.0.0:'+(options.port||PORT))
  }
  return b.bind()
}
function closeConnection(conn){
  try{conn.close(0n,Buffer.alloc(0))}catch{}
}
async function listen(config,key,handler,options={}){
  config=settings(config)
  check(config.mode!=='off')
  if(config.mode==='auto')return require('./automatic.cjs').listen(key,handler,options)
  const ep=await endpoint(config,key,options)
  let stopped=false,count=0,active=0
  const connections=new Set()
  const isReady=()=>config.mode==='direct'||ep.homeRelayStatus().some(r=>r.isConnected)
  function peer(){
    return validPeer({...config,id:ep.id().toString(),hint:config.mode==='test'?ep.addr().relayUrl()||'':''})
  }
  async function serve(bi,session){
    const raw=await bi.recv.readToEnd(8*MAX)
    if(stopped)return
    let response,sensitive=false
    try{
      const {action,payload,token}=JSON.parse(Buffer.from(raw).toString())
      check(typeof action==='string'&&action.length<70,'Неверный запрос')
      sensitive=action==='join.link'||action==='people.invite'||action==='people.code'||action==='people.status'
      const data=await handler(action,payload,token)
      session.authorized=true
      response={data:data??null}
    }catch(e){response={error:e.code||e instanceof TypeError||e instanceof SyntaxError?'Ошибка запроса':e.message}}
    const plain=Buffer.from(JSON.stringify(response))
    check(plain.length<=64*MAX,'Слишком большой ответ')
    const compress=!sensitive&&plain.length>4096
    const body=compress?await gzip(plain,{level:1}):plain
    await bi.send.writeAll(Buffer.concat([Buffer.from([Number(compress)]),body]))
    await bi.send.finish()
  }
  async function handle(incoming){
    let conn,streams=0
    count++
    try{
      conn=await timeout((await incoming.accept()).connect(),10000)
      if(stopped)return
      connections.add(conn)
      const session={authorized:false}
      let unauthenticated=0
      while(!stopped){
        const bi=await timeout(conn.acceptBi(),session.authorized?90000:18000)
        if(stopped||streams>=8||active>=128||(!session.authorized&&++unauthenticated>8))break
        streams++;active++
        timeout(serve(bi,session),30000).catch(()=>closeConnection(conn)).finally(()=>{streams--;active--})
      }
    }finally{
      if(conn){connections.delete(conn);closeConnection(conn)}
      count--
    }
  }
  async function accept(){
    while(!stopped){
      const incoming=await ep.acceptNext()
      if(!incoming)return
      if(count>=160||stopped)await incoming.refuse().catch(()=>{})
      else handle(incoming).catch(()=>{})
    }
  }
  accept().catch(()=>{if(!stopped)void close()})
  async function close(){
    stopped=true
    for(const c of connections)closeConnection(c)
    await ep.close().catch(()=>{})
  }
  return {
    status:()=>({...config,ready:!stopped&&isReady(),error:stopped?'Перезапустите интернет-подключение':''}),
    peer,close
  }
}
function createClient(value,options={}){
  const peer=validPeer(value)
  if(peer.cloud||(options.locator&&peer.mode==='auto'&&!peer.backup)){
    const {cloud,...primary}=peer
    const {route}=require('./parallel.cjs')
    const legacy=()=>require('./cloud.cjs').client(peer,options)
    const backup=()=>{
      const socket=require('./link-server.cjs')
      if(!peer.cloud||!socket.endpoint(options))return legacy()
      // Only race handshake messages. After choosing, never re-send a write.
      return route(()=>socket.client(peer,options),legacy,options.socketGrace??2400)
    }
    const proxy=route(()=>require('./automatic.cjs').createClient(primary,options),
      backup,options.grace??1800,!!options.preferBackup)
    return {...proxy,location:()=>peer.cloud}

  }
  if(peer.backup){
    const {backup,...primary}=peer
    return require('./parallel.cjs').route(()=>createClient(primary,options),()=>createClient(backup,options),options.grace)
  }
  if(peer.mode==='auto')return require('./automatic.cjs').createClient(peer,options)
  let pending,conn,ep,closed=false,attempt=0
  async function connect(generation){
    const {EndpointId,EndpointAddr}=binding()
    const id=EndpointId.fromString(peer.id)
    if(!ep)ep=await endpoint(peer,null,options)
    if(closed){await ep.close();throw Error(lost)}
    let addr
    if(peer.mode==='direct'){
      const ip=isIPv4(peer.address)?peer.address:(await lookup(peer.address,{family:4})).address
      addr=new EndpointAddr(id,null,[ip+':'+(options.port||PORT)])
    }else addr=new EndpointAddr(id,options.relayOverride||peer.address||peer.hint||null,[])
    const c=await ep.connect(addr,ALPN)
    if(closed||generation!==attempt||!id.equals(c.remoteId())){closeConnection(c);throw Error(lost)}
    conn=c
    c.closed().then(()=>{if(conn===c)conn=null}).catch(()=>{})
    return c
  }
  function channel(){
    if(conn&&!conn.closeReason())return Promise.resolve(conn)
    if(!pending){
      const gen=++attempt
      pending=timeout(connect(gen),16000).catch(err=>{attempt++;throw err}).finally(()=>{pending=null})
    }
    return pending
  }
  async function exchange(connection,body){
    const bi=await connection.openBi()
    await bi.send.writeAll(body)
    await bi.send.finish()
    const wire=Buffer.from(await bi.recv.readToEnd(64*MAX+1))
    check(wire.length>1&&wire[0]<=1)
    const result=wire[0]?await gunzip(wire.subarray(1),{maxOutputLength:64*MAX}):wire.subarray(1)
    return JSON.parse(result.toString())
  }
  async function send(action,payload={},token){
    check(!closed,lost)
    const body=Buffer.from(JSON.stringify({action,payload,token}))
    check(body.length<=(action==='sync.push'||action==='chat.send'?8:1)*MAX,'Слишком большой запрос')
    let reply,c
    try{
      c=await channel()
      reply=await timeout(exchange(c,body),26000)
    }catch{
      if(c){if(c===conn)conn=null;closeConnection(c)}
      throw Object.assign(Error(lost),{connectionFailure:true,code:'CONNECT_TIMEOUT'})
    }
    if(reply.error)throw Error(reply.error)
    return reply.data
  }
  async function close(){
    closed=true;attempt++
    if(conn)closeConnection(conn)
    if(ep)await ep.close().catch(()=>{})
  }
  return {send,close,ready:channel}
}


async function startHost(input,key,handler,options={}){
  const config=settings(input)
  const file=join(__dirname,'internet-worker.cjs')
  const electron=!!process.versions.electron
  const child=electron?require('electron').utilityProcess.fork(file,[],{serviceName:'ЭкоВодПроект · Связь',stdio:'ignore'}):
    require('node:child_process').fork(file,[],{stdio:['ignore','ignore','inherit','ipc']})
  let onState
  let current,peer,closing=false,ended=false,failed,ready,spawned=false
  const started=new Promise((ok,fail)=>{ready=ok;failed=fail})
  const done=new Promise(resolve=>{
    const exited=()=>{
      ended=true;resolve()
      current={...config,ready:false,error:closing?'':'Модуль связи остановлен. Повторим подключение автоматически.'}
      if(!closing)onState?.(null)
      failed(Error('Не удалось запустить модуль связи'))
    }
    child.once('exit',exited)
    child.once('spawn',()=>{spawned=true})
    child.on('error',e=>{failed(e);if(!spawned)exited()})
  })
  const post=message=>{
    if(ended)return
    try{
      if(electron)child.postMessage(message)
      else if(child.connected)child.send(message)
    }catch(error){if(!closing)failed(error)}
  }
  child.on('message',async m=>{
    if(closing)return
    if(m.type==='state'){
      current=m.state;peer=m.peer
      onState?.(current.ready?route():null)
      ready()
    }else if(m.type==='failed')failed(Error(m.error))
    else if(m.type==='call'){
      const {id,action,payload,token}=m
      let result,error
      try{result=await handler(action,payload,token)}
      catch(e){error=e.code||e instanceof TypeError?'Не удалось выполнить запрос':e.message}
      if(!closing)post({type:'reply',id,result,error})
    }
  })
  async function close(){
    if(!closing){closing=true;post({type:'stop'})}
    const timer=setTimeout(()=>{if(!ended)child.kill()},2400)
    await done
    clearTimeout(timer)
  }
  const route=()=>validPeer({...peer,...config})
  const launch=()=>post({type:'start',config,key:Buffer.from(key).toString('hex'),options})
  if(electron)child.once('spawn',launch)
  else launch()
  try{await timeout(started,12000,'Модуль связи не запустился')}
  catch(e){await close();throw e}
  return {
    close,peer:route,onPeer:listener=>{onState=listener},
    status:()=>({...current,...config,ready:!closing&&current.ready}),
    setAddress:address=>{if(config.mode==='direct')config.address=validate(address)},
    link:ticket=>!closing&&current.ready?invitation(route(),ticket):null,
    online:async()=>{
      for(let i=0;i<80;i++){
        if(current.ready)return
        if(ended)break
        await new Promise(resolve=>setTimeout(resolve,200))
      }
      throw Error(lost)
    }
  }
}

module.exports={reference,invitePage,startHost,listen,createClient,invitation,parse,settings,validPeer,PORT}
