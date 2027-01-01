'use strict'
// Isolate the server from the load generator. One independent TLS agent per employee.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {fork}=require('node:child_process'),{once}=require('node:events')
const {setTimeout:sleep}=require('node:timers/promises')
const root=path.resolve(process.env.ECO_SERVER_ROOT||path.join(__dirname,'..'))
const port=Number(process.env.ECO_TEST_PORT||27894)
const mib=n=>+(n/1048576).toFixed(1)
async function serve(n,dir){
 const {createServer}=require(path.join(root,'server/index.cjs'))
 const server=await createServer({dir,port})
 const password=require('node:crypto').randomBytes(18).toString('hex')
 const {token}=await server.local('host.setup',{password})
 const host=(a,p)=>server.local(a,p,token)
 const users=[]
 for(let i=0;i<n;i++){
   const {code,id}=await host('people.invite',{name:'Учебный сотрудник '+(i+1)})
   const auth=await server.local('join',{code,password})
   await host('people.access',{id,access:{createTasks:true,scope:'all',invite:false,assign:false,manageRights:false}})
   users.push({id,token:auth.token,pin:server.fingerprint,ip:'127.0.0.1'})
 }
 await server.start()
 let peak=process.memoryUsage.rss()
 const timer=setInterval(()=>peak=Math.max(peak,process.memoryUsage.rss()),25)
 process.send(users)
 process.once('message',async()=>{
   const state=process.memoryUsage(),tasks=(await host('tasks.list')).length
   const db=new (require('node:sqlite').DatabaseSync)(path.join(dir,'orbita.sqlite'),{readOnly:true})
   const reports=db.prepare('select count(*) n from report_entries').get().n
   db.close();clearInterval(timer)
   await server.close()
   process.send({employees:n,tasks,reports,rss:mib(state.rss),heap:mib(state.heapUsed),peak:mib(Math.max(peak,process.resourceUsage().maxRSS*1024))})
   process.disconnect()
 })
}
async function run(n){
 const work=path.resolve(__dirname,'../../scratch')
 fs.mkdirSync(work,{recursive:true})
 const dir=fs.mkdtempSync(path.join(work,'office-'))
 const env=process.env.ECO_SERVER_ROOT?process.env:{...process.env,UV_THREADPOOL_SIZE:'2'}
 const processHost=fork(__filename,[String(n),dir],{env,stdio:['ignore','inherit','inherit','ipc']})
 try{
  const [users]=await once(processHost,'message')
  const endpoints=users.map(u=>{
    const file=path.join(root,'desktop/transport.cjs')
    delete require.cache[require.resolve(file)]
    const {request}=require(file)
    return (a,p={})=>request(u,a,p,port)
  })
  const start=performance.now()
  await Promise.all(endpoints.map(async(send,i)=>{
    const {today}=await send('time.heartbeat')
    await send('tasks.save',{title:'Объект '+i})
    await send('reports.save',{day:today,updatedAt:0,body:'Обследование '+i})
    let cursor={}
    for(let k=0;k<8;k++){
     const {state,revision,chatVersion,trips}=await send('sync.pull',{...cursor,tripsSince:cursor.tripsSince??-1})
     if(state.version)Object.assign(cursor,{version:state.version,rosterVersion:state.rosterVersion})
     Object.assign(cursor,{revision,chatVersion:chatVersion||cursor.chatVersion,tripsSince:trips.seq})
     await send('notices.poll',{})
     await sleep(120)
    }
  }))
  const ms=Math.round(performance.now()-start)
  processHost.send('done')
  const [r]=await once(processHost,'message')
  assert.equal(r.tasks,n);assert.equal(r.reports,n)
  console.log(JSON.stringify({...r,ms}))
  if(processHost.exitCode===null)await once(processHost,'exit')
 }finally{if(processHost.exitCode===null)processHost.kill();fs.rmSync(dir,{recursive:true,force:true})}
}
;(async()=>{if(process.send)return serve(+process.argv[2],process.argv[3]);for(const n of [6,40,50,100])await run(n)})().catch(e=>{console.error(e);process.exit(1)})
