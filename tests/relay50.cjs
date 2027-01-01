'use strict'
// Synthetic company. No use of saved installations, invitations or team data.
// For a live run pass a temporary test identity by file, never an employee key.
const {strict:assert}=require('node:assert')
const fs=require('node:fs'),path=require('node:path')
const {tmpdir}=require('node:os')
const {randomBytes,hkdfSync,createHash}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')
const {once}=require('node:events')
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
   server=await backgroundHost({root,dir,version:'1.4.19',port:0})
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
     relay=require('../relay/server.cjs').createRelay([fingerprint])
     relay.http.listen(0,'127.0.0.1');await once(relay.http,'listening')
     socketURL='ws://127.0.0.1:'+relay.http.address().port+'/v1/link'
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
   for(let i=1;i<=50;i++){
     const {id}=await host('people.invite',{name:'Инженер '+i,prepare:true,later:true})
     const {link}=await host('people.code',{id})
     ids.add(net.reference(link))
     members.push({id,i,invite:net.parse(link)})
   }
   assert.equal(ids.size,50)
   const create=(p,o)=>net.createClient(p,{...o,...options,socketURL})
   await timed('50 concurrent invitations',()=>all(async m=>{
     const {auth,remote}=await join.connect({...m.invite,secret:text(),signal:new AbortController().signal,create})
     m.remote=remote;m.token=auth.token
     assert(remote.viaBackup())
     assert.equal((await remote.send('state',{},auth.token)).me.id,m.id)
   }))
   if(relay)assert.equal(relay.stats().connections,51)
   console.log('PASS 50 different users online')
   const bad=create(members[0].invite.peer,{})
   try{await assert.rejects(bad.send('join.link',{ticket:members[0].invite.ticket,retrySecret:text()}),/использовано|недействительно/)}finally{await bad.close()}
   for(const m of members){
     await host('people.access',{id:m.id,access:{createTasks:true,scope:'all',invite:false,assign:false,manageRights:false}})
     const send=(a,p)=>m.remote.send(a,p,m.token)
     m.replica=createReplica({auto:false,file:path.join(root,'client-'+m.id+'.sqlite'),send})
   }
   await timed('First sync',()=>all(m=>m.replica.sync()))
   async function add(m,stage){
     const day=m.day??(await m.replica.call('time.heartbeat')).today
     m.day=day
     const title='Round '+stage+' / '+m.i
     await m.replica.call('tasks.save',{title})
     const saved=await m.replica.call('reports.save',{day,updatedAt:m.stamp||0,body:title})
     m.stamp=saved.updatedAt
   }
   async function verify(stage){
     const tasks=await host('tasks.list')
     assert.equal(tasks.length,50*stage)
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
     console.log('PASS',tasks.length,'distinct tasks, 50 correct reports, no pending operations or conflicts')
   }
   await timed('Concurrent writes',()=>all(async m=>{await add(m,1);await m.replica.sync()}))
   await verify(1)
   if(process.env.ECO_TEST_IDLE){
     await pause(53000)
     await all(async m=>assert.equal((await m.remote.send('state',{},m.token)).me.id,m.id))
     console.log('PASS 50 sessions retained after 53 seconds idle')
   }
   await listener.close();await server.close()
   await pause(500)
   const offline=await Promise.allSettled(members.map(m=>m.replica.sync()))
   assert.equal(offline.filter(x=>x.status==='rejected').length,50)
   await all(m=>add(m,2))
   assert(members.every(m=>m.replica.status().pending>=2))
   console.log('PASS 50 offline queues')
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
   await timed('Recovery',()=>all(async m=>{
     for(let round=0;round<4;round++){
       try{await m.replica.sync();return}catch(e){if(round===3)throw e;await pause(500)}
     }
   }))
   await verify(2)
   await all(m=>m.replica.sync())
   await verify(2)
   assert.equal(opened,0)
   console.log('PASS 50/50 without browser, direct UDP unavailable, legacy HTTPS 403')
 }finally{
   await all(async m=>{m.replica?.close();await m.remote?.close()})
   await listener?.close();await server?.close();await relay?.close()
   fs.rmSync(root,{recursive:true,force:true})
 }
}
run().catch(e=>{console.error(e.message,e.stack.split('\n').slice(1,5));process.exitCode=1})
