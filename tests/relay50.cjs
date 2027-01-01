'use strict'
// Synthetic company. No use of saved installations, invitations or team data.
// For a live run pass a temporary test identity by file, never an employee key.
const {strict:assert}=require('node:assert')
const fs=require('node:fs'),path=require('node:path')
const {tmpdir}=require('node:os')
const {randomBytes,hkdfSync,createHash}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')
const {performance}=require('node:perf_hooks')
const {createReplica}=require('../desktop/replica.cjs')
const {backgroundHost}=require('../desktop/host.cjs')
const {managed}=require('../desktop/parallel.cjs')
const net=require('../desktop/internet.cjs'),join=require('../desktop/join.cjs')
const DHT=require('../desktop/node_modules/hyperdht')
const text=()=>randomBytes(32).toString('hex')
const until=async(fn,ms=20000)=>{
 const deadline=Date.now()+ms
 while(!fn()){if(Date.now()>deadline)throw Error('timed out waiting for '+fn.toString().slice(0,100));await pause(60)}
}
async function run(){
 const live=!!process.env.ECO_TEST_WS
 const background=!!process.env.ECO_TEST_AUTO
 const count=Number(process.env.ECO_TEST_USERS||50)
 const rtt=Number(process.env.ECO_TEST_RTT||0)
 const extra=Number(process.env.ECO_TEST_EXTRA||0)
 const attachmentKiB=Number(process.env.ECO_TEST_FILE_KB||0)
 assert(Number.isSafeInteger(count)&&count>=12&&count<=120)
 assert(!live||count===50&&!rtt&&!extra&&!attachmentKiB&&!background)
 assert(!attachmentKiB||extra)
 assert(Number.isSafeInteger(extra)&&extra>=0&&extra<=100)
 assert(Number.isSafeInteger(rtt)&&rtt>=0&&rtt<=5000)
 assert(Number.isSafeInteger(attachmentKiB)&&attachmentKiB>=0&&attachmentKiB<=5120)
 console.log({count,rtt,extra,attachmentKiB})
 const key=live?fs.readFileSync(process.env.ECO_TEST_IDENTITY):randomBytes(32)
 assert.equal(key.length,32)
 const pair=DHT.keyPair(Buffer.from(hkdfSync('sha256',key,'','EcoVodProekt/auto/1',32)))
 const fingerprint=createHash('sha256').update(pair.publicKey.toString('hex')).digest('hex')
 const root=fs.mkdtempSync(path.join(tmpdir(),'ecovp-test50-')),dir=path.join(root,'main')
 fs.mkdirSync(dir)
 let relay,listener,server,disconnect=false,committed=0,stopped=0,disconnected
 const members=[],ids=new Set()
 let socketURL=process.env.ECO_TEST_WS,opened=0,issues=[]
 const denied=async()=>new Response('Unavailable',{status:403})
 const never=async()=>{opened++;throw Error('Browser unexpected')}
 const options={bootstrap:['127.0.0.1:1'],enableCloud:true,http:denied,browser:null,fallback:denied,tab:{active:()=>false,fetch:never},connectTimeout:1200,grace:30}
 const all=fn=>Promise.all(members.map(fn))
 const timed=async(label,fn)=>{
   const start=performance.now();await fn();console.log(label,Math.round(performance.now()-start),'ms')
 }
 async function start(){
   server=await backgroundHost({root,dir,version:require('../package.json').version,port:0})
   const {token}=await server.local(server.initialized()?'host.login':'host.setup',{password:text()})
   const local=(action,p={})=>server.local(action,p,token)
   async function remote(action,p,t){
     const result=await server.remote(action,p,t)
     if(action==='sync.push'&&disconnect&&++committed===12){
       disconnect=false
       // Drop active sockets after the primary committed but before the reply.
       stopped++;disconnected=listener.close()
     }
     return result
   }
   listener=await managed({mode:'auto'},key,remote,{...options,socketURL,report:(_,e)=>{
     if(!issues.includes(e.code)){issues.push(e.code);console.log('channel',e.code)}
   }})
   await until(()=>listener.status().streamReady,75000)
   assert(listener.status().cloudReady)
   assert(!listener.status().primaryReady)
   await server.peer(listener.peer())
   assert(await listener.check())
   return local
 }
 try{
   if(!live){
     relay=await require('./relay-process.cjs')(fingerprint)
     socketURL='ws://127.0.0.1:'+relay.port+'/v1/link'
   }
   let host=await start()
   const service=require('../desktop/link-server.cjs')
   const badHost=service.host(DHT.keyPair(),text(),async()=>{}, {socketURL})
   try{
     await until(()=>!!badHost.fault())
     assert.match(badHost.fault(),/LINK_WS_DENIED/)
     assert(!badHost.ready())
   }finally{badHost.close()}
   const absent=service.client({...listener.peer(),cloud:text()},{socketURL})
   try{await assert.rejects(absent.ready(),{code:'LINK_WS_OFFLINE'})}finally{await absent.close()}
   console.log('PASS explicit host refusal and no-session reply')
   console.log('PASS encrypted probe',live?'WSS':'loopback')
   for(let i=1;i<=count;i++){
     const {id}=await host('people.invite',{name:'Инженер '+i,prepare:true,later:true})
     const {link}=await host('people.code',{id})
     ids.add(net.reference(link))
     members.push({id,i,invite:net.parse(link)})
   }
   assert.equal(ids.size,count)
   const create=(p,o)=>net.createClient(p,{...o,...options,socketURL})
   await timed(count+' concurrent invitations',()=>all(async m=>{
     const {auth,remote}=await join.connect({...m.invite,secret:text(),signal:new AbortController().signal,create})
     m.remote=remote;m.token=auth.token
     assert(remote.viaBackup())
     assert.equal((await remote.send('state',{},auth.token)).me.id,m.id)
   }))
   if(relay)assert.equal((await relay.stats()).connections,count+1)
   console.log('PASS '+count+' different users online')
   const bad=create(members[0].invite.peer,{})
   try{await assert.rejects(bad.send('join.link',{ticket:members[0].invite.ticket,retrySecret:text()}),/использовано|недействительно/)}finally{await bad.close()}
   const room=extra?(await host('chat.start',{title:'Стенд',members:members.map(m=>m.id)})).id:null
   const shared=extra?(await host('tasks.save',{title:'Общая задача',coexecutors:members.map(m=>m.id)})).id:null
   let retries=0
   const durations=[],calls={}
   for(const m of members){
     await host('people.access',{id:m.id,access:{createTasks:true,scope:'all',invite:false,assign:false,manageRights:false}})
     const send=async(a,p)=>{
       calls[a]=(calls[a]||0)+1
       if(rtt)await pause(rtt/2)
       const reply=await m.remote.send(a,p,m.token)
       if(rtt)await pause(rtt/2)
       return reply
     }
     m.send=send
     m.replica=createReplica({auto:false,file:path.join(root,'client-'+m.id+'.sqlite'),send})
   }
   await timed('First sync',()=>all(m=>m.replica.sync()))
   async function add(m,stage){
     const day=m.day??(await m.replica.call('time.heartbeat')).today
     m.day=day
     const title='Round '+stage+' / '+m.i
     await m.replica.call('tasks.save',{title})
     // The UI reopens the current row. A host restart can replace a local
     // optimistic timestamp with the authoritative receipt from its ledger.
     const {days}=await m.replica.call('reports.month',{month:day.slice(0,7)})
     const row=days.find(d=>d.day===day)
     assert.equal(row.body,stage===1?'':'Round '+(stage-1)+' / '+m.i)
     await m.replica.call('reports.save',{day,updatedAt:row.updatedAt,body:title})
   }
   async function verify(stage){
     const tasks=await host('tasks.list')
     assert.equal(tasks.length,count*stage+(extra?1:0))
     const names=new Set(tasks.map(x=>x.title))
     assert.equal(names.size,tasks.length)
     for(const m of members){
       assert.equal(m.replica.status().pending,0)
       assert.equal(m.replica.status().online,true)
       assert.equal(m.replica.problems().length,0)
       for(let i=1;i<=stage;i++)assert(names.has('Round '+i+' / '+m.i))
       const month=await host('reports.month',{month:m.day.slice(0,7),userId:m.id})
       const rows=month.days.filter(x=>x.day===m.day)
       assert.equal(rows.length,1)
       assert.equal(rows[0].body,'Round '+stage+' / '+m.i)
     }
     console.log('PASS',tasks.length,'distinct tasks, '+count+' correct reports, no pending operations or conflicts')
   }
   await timed('Concurrent writes',()=>all(async m=>{await add(m,1);await m.replica.sync()}))
   await verify(1)
   if(process.env.ECO_TEST_IDLE){
     await pause(53000)
     await all(async m=>assert.equal((await m.remote.send('state',{},m.token)).me.id,m.id))
     console.log('PASS '+count+' sessions retained after 53 seconds idle')
   }
   await listener.close();await server.close()
   await pause(500)
   const offline=await Promise.allSettled(members.map(m=>m.replica.sync()))
   assert.equal(offline.filter(x=>x.status==='rejected').length,count)
   await all(async m=>{
     await add(m,2)
     if(!extra)return
     for(let i=0;i<extra;i++){
       const text='Комментарий '+m.i+'/'+i
       await m.replica.call('tasks.send',{id:shared,text})
       await m.replica.call('chat.send',{room,text})
     }
     if(attachmentKiB){
       m.file=randomBytes(attachmentKiB*1024).toString('base64')
       await m.replica.call('chat.send',{room,text:'Файл '+m.i,file:{name:'Объект-'+m.i+'.pdf',data:m.file}})
     }
     m.replica.close()
     const file=path.join(root,'client-'+m.id+'.sqlite')
     m.replica=createReplica({auto:false,file,send:m.send})
     assert.equal(m.replica.status().pending,2+2*extra+Number(!!attachmentKiB))
   })
   assert(members.every(m=>m.replica.status().pending>=2))
   console.log('PASS '+count+' offline queues')
   host=await start()
   disconnect=true
   const interrupted=await Promise.allSettled(members.map(m=>m.replica.sync()))
   if(disconnected)await disconnected
   const failed=interrupted.filter(x=>x.status==='rejected').length
   assert.equal(stopped,1)
   assert(failed>0)
   console.log('PASS forced disconnect after commit, interruptions',failed)
   await server.close()
   host=await start()
   const resumed=performance.now()
   await timed('Recovery',()=>all(async m=>{
     for(let round=0;round<4;round++){
       try{await m.replica.sync();durations.push(Math.round(performance.now()-resumed));return}catch(e){retries++;console.log('retry',round,e.code||e.message);if(round===3)throw e;await pause(500)}
     }
   }))
   await verify(2)
   durations.sort((a,b)=>a-b)
   console.log('recovery p50/p95/max ms',durations[Math.ceil(count*.5)-1],durations[Math.ceil(count*.95)-1],durations.at(-1))
   await timed('Refresh',()=>all(m=>m.replica.sync()))
   await verify(2)
   if(extra){
     const n=count*extra
     const tx=new Set()
     for(const m of members)for(let i=0;i<extra;i++)tx.add('Комментарий '+m.i+'/'+i)
     async function history(call,type){
       const texts=[],files=[]
       let before
       for(;;){
         const page=type==='chat'?await call('chat.messages',{room,before}):await call('tasks.get',{id:shared,beforeId:before})
         const rows=page.items||page.messages
         for(const row of rows)if(!row.system){
           if(row.name)files.push(row)
           else texts.push(row.text)
         }
         if(!page.more&&!page.hasOlder)break
         before=rows[0].id
       }
       assert.equal(texts.length,n)
       assert.equal(new Set(texts).size,n)
       assert(texts.every(t=>tx.has(t)))
       return files
     }
     const files=await history(host,'chat')
     await history(host,'tasks')
     assert.equal(files.length,attachmentKiB?count:0)
     for(const m of members){
       await history(m.replica.call,'tasks')
       await history(m.replica.call,'chat')
     }
     await timed('Concurrent downloads',()=>all(async m=>{
       if(attachmentKiB){
         const f=files.find(v=>v.name==='Объект-'+m.i+'.pdf')
         const other=members[m.i%count]
         const v=await other.replica.call('chat.file',{room,id:f.id})
         assert(v.data===m.file)
       }
     }))
     await all(m=>m.replica.sync())
     console.log('PASS on host and all replicas',n,'chat and',n,'task messages;',files.length,'attachments verified byte for byte')
     console.log('RPCs',calls)
     if(relay)assert.equal((await relay.stats()).pending,0)
   }
   if(relay){
     const result=await relay.stats()
     assert.equal(result.held,0)
     assert.equal(result.pending,0)
     assert.equal(result.waiting,0)
   }
   if(background){
     // From this point on the scheduler is responsible for retries and reads.
     for(const m of members){
       m.replica.close()
       const file=path.join(root,'client-'+m.id+'.sqlite')
       m.replica=createReplica({auto:true,file,send:m.send})
     }
     await until(()=>members.every(m=>m.replica.status().online))
     const message=text(),room=(await host('chat.start',{title:'Рассылка',members:members.map(m=>m.id)})).id
     const at=performance.now()
     await host('chat.send',{room,text:message})
     await all(async m=>{
       for(;;){
         const rooms=await m.replica.call('chat.list')
         if(rooms.some(r=>r.id===room&&r.latest?.text===message)){
           const {items}=await m.replica.call('chat.messages',{room})
           if(items.length===1&&items[0].text===message)break
         }
         assert(performance.now()-at<30000,'Automatic delivery timed out')
         await pause(100)
       }
     })
     console.log('Background delivery to all ms',Math.round(performance.now()-at))
     await listener.close();await server.close()
     await until(()=>members.every(m=>!m.replica.status().online))
     await all(m=>add(m,3))
     await pause(8500)
     assert(members.every(m=>m.replica.status().pending===2))
     host=await start()
     await timed('Scheduled recovery',async()=>{
       await until(()=>members.every(m=>{
         const s=m.replica.status()
         return s.online&&s.pending===0
       }),50000)
     })
     await verify(3)
   }
   assert.equal(retries,0,'Unexpected retries after the simulated interruption')
   assert.equal(opened,0)
   console.log('PASS '+count+'/'+count+' without browser, direct UDP unavailable, legacy HTTPS 403')
 }finally{
   await all(async m=>{m.replica?.close();await m.remote?.close()})
   await listener?.close();await server?.close();await relay?.close()
   fs.rmSync(root,{recursive:true,force:true})
 }
}
run().catch(e=>{console.error(e.message,e.stack.split('\n').slice(1,5));process.exitCode=1})
