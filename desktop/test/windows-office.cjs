'use strict'
// Only on a disposable hosted Windows machine, against the installed EXE.
const {strict:assert}=require('node:assert')
const fs=require('node:fs'),path=require('node:path')
const {spawn,execFileSync}=require('node:child_process')
const {setTimeout:pause}=require('node:timers/promises')
if(process.platform!=='win32'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Use an isolated Windows runner')
const app=path.resolve('transport/app')
const {createServer}=require(path.join(app,'server/index.cjs'))
const exe=path.join(process.env.LOCALAPPDATA,'Programs','Orbita','Orbita.exe')
const ps=script=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8'}).trim()
function snapshot(label){
 const json=ps("$p=@(Get-Process -Name Orbita -ErrorAction Stop);$private=(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $p.Id -contains $_.IDProcess } | Measure-Object WorkingSetPrivate -Sum).Sum;@{count=$p.Count;privateWorkingSetMB=[math]::Round($private/1MB,1);privateCommitMB=[math]::Round(($p|Measure-Object PrivateMemorySize64 -Sum).Sum/1MB,1)}|ConvertTo-Json -Compress")
 console.log('OFFICE '+label+' '+json)
}
async function run(n){
 const profile=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'office-')),dir=path.join(profile,'data')
 const server=await createServer({dir})
 const password=require('node:crypto').randomBytes(24).toString('hex')
 const {token}=await server.local('host.setup',{password})
 const host=(a,p)=>server.local(a,p,token)
 const users=[]
 for(let i=0;i<n;i++){
   const {code,id}=await host('people.invite',{name:'Учебный сотрудник '+(i+1)})
   const auth=await server.local('join',{code,password})
   await host('people.access',{id,access:{createTasks:true,scope:'all',invite:false,assign:false,manageRights:false}})
   users.push({id,token:auth.token,pin:server.fingerprint,ip:'127.0.0.1'})
 }
 await server.close()
 // This randomly generated CI profile is intentionally not registered.
 // Getting a signed registration refusal proves that the installed Electron
 // build reached the real HTTPS endpoint and parsed its response.
 if(n===6)fs.writeFileSync(path.join(dir,'internet.json'),JSON.stringify({
  mode:'auto',address:'',key:require('node:crypto').randomBytes(32).toString('hex')
 }))
 if(n===6)fs.writeFileSync(path.join(profile,'relay-tab-preference.json'),JSON.stringify({enabled:true}))
 const program=spawn(exe,['--user-data-dir='+profile],{stdio:'ignore'})
 try{
   const clients=users.map(u=>{
     const file=path.join(app,'desktop/transport.cjs')
     delete require.cache[require.resolve(file)]
     const {request}=require(file)
     return (a,p={})=>request(u,a,p)
   })
   let ready=false
   for(let i=0;i<80&&!ready;i++){
     await pause(500)
     assert.equal(program.exitCode,null)
     try{await clients[0]('time.heartbeat');ready=true}catch{}
   }
   assert(ready,'Windows host not started')
   await pause(6500)
   snapshot(n+' startup')
   const start=Date.now()
   await Promise.all(clients.map(async(send,i)=>{
     const {today}=await send('time.heartbeat')
     await send('tasks.save',{title:'Объект '+i,responsibleId:1})
     await send('reports.save',{day:today,updatedAt:0,body:'Обследование '+i})
     await send('sync.pull',{tripsSince:-1,eventsSince:-1,updateChannel:'eco-1415'})
     await send('notices.poll',{})
   }))
   console.log('OFFICE '+n+' simultaneous writes ms '+(Date.now()-start))
   await pause(6000)
   snapshot(n+' connected')
   const db=new (require('node:sqlite').DatabaseSync)(path.join(dir,'orbita.sqlite'),{readOnly:true})
   for(const table of ['tasks','report_entries'])assert.equal(db.prepare('select count(*) n from '+table).get().n,n)
   db.close()
   const count=()=>Object.values(JSON.parse(fs.readFileSync(path.join(profile,'today-count.json'),'utf8')).counts).reduce((a,r)=>a+r.count,0)
   console.log('OFFICE badge before hiding '+count())
   assert(count()>=n)
   assert.equal(ps('(Get-Process -Id '+program.pid+').CloseMainWindow()'),'True')
   await pause(2200)
   const prev=count()
   await clients[0]('tasks.save',{title:'В трее',responsibleId:1})
   await pause(6400)
   assert.equal(count(),prev+1)
   snapshot(n+' tray')
   if(n===6){
     const file=path.join(dir,'logs','errors.log')
     const codes=()=>fs.existsSync(file)?fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s).code):[]
     for(let i=0;i<30&&!codes().includes('LINK_DENIED');i++)await pause(400)
     console.log('OFFICE HTTPS',codes().filter(c=>c.startsWith('LINK_')))
     assert(codes().includes('LINK_DENIED'),'Registration endpoint was not reached by installed app')
     console.log('PASS Windows installed app contacts service, unregistered host rejected')
   }
   console.log('OFFICE PASS '+n+' tasks and reports, hidden notifications')
 }finally{
   if(program.exitCode===null)execFileSync('taskkill.exe',['/pid',String(program.pid),'/T','/F'],{stdio:'ignore'})
   await pause(1800)
 }
}
;(async()=>{await run(6);await run(40)})().catch(e=>{console.error(e);process.exit(1)})
