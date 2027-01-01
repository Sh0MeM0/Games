'use strict'
const {strict:assert}=require('node:assert')
const fs=require('node:fs'),path=require('node:path')
const {spawn,execFileSync}=require('node:child_process')
const {setTimeout:pause}=require('node:timers/promises')
const {randomBytes}=require('node:crypto')
const {createServer}=require('../../server/index.cjs')
const {createReplica}=require('../replica.cjs')
if(process.platform!=='win32'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Use an isolated Windows runner')
const exe=path.join(process.env.LOCALAPPDATA,'Programs','Orbita','Orbita.exe')
const profile=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'office-')),dir=path.join(profile,'data')
const n=50
function snapshot(){
 const json=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$p=@(Get-Process -Name Orbita -ErrorAction Stop);$private=(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $p.Id -contains $_.IDProcess } | Measure-Object WorkingSetPrivate -Sum).Sum;@{count=$p.Count;privateWorkingSetMB=[math]::Round($private/1MB,1);cpuSeconds=[math]::Round(($p|Measure-Object CPU -Sum).Sum,2)}|ConvertTo-Json -Compress"],{encoding:'utf8'}).trim()
 console.log('BENCH memory',json)
}
async function run(){
 const server=await createServer({dir}),password=randomBytes(24).toString('hex')
 const {token}=await server.local('host.setup',{password})
 const host=(a,p)=>server.local(a,p,token)
 const users=[]
 for(let i=0;i<n;i++){
   const {code,id}=await host('people.invite',{name:'Учебный сотрудник '+(i+1)})
   const auth=await server.local('join',{code,password})
   await host('people.access',{id,access:{createTasks:true,scope:'all',invite:false,assign:false,manageRights:false}})
   users.push({id,token:auth.token,pin:server.fingerprint,ip:'127.0.0.1'})
 }
 for(let i=0;i<500;i++)await host('tasks.save',{title:'Расчёт '+i,responsibleId:users[i%n].id})
 await server.close()
 const clients=users.map(u=>{
   const file=require.resolve('../transport.cjs')
   delete require.cache[file]
   const {request}=require(file)
   const send=(a,p={})=>request(u,a,p)
   const cache=createReplica({auto:false,send,file:path.join(profile,'test'+u.id+'.sqlite')})
   return {id:u.id,send,cache}
 })
 const all=fn=>Promise.all(clients.map(fn))
 async function timed(label,fn){
   const times=[],start=performance.now()
   await all(async c=>{await fn(c);times.push(Math.round(performance.now()-start))})
   times.sort((a,b)=>a-b)
   console.log('BENCH '+label+' median/p95/max ms',times[24],times[47],times[49])
 }
 for(let run=1;run<=5;run++){
   const start=performance.now()
   const p=spawn(exe,['--force-renderer-accessibility','--user-data-dir='+profile],{stdio:'ignore'})
   try{
     const ready=(async()=>{
       for(let i=0;i<180;i++){
         await pause(80)
         assert.equal(p.exitCode,null)
         try{const r=await clients[0].send('state');if(r.me.id===users[0].id)return Math.round(performance.now()-start)}catch{}
       }
       throw Error('Host not ready')
     })()
     const ui=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',`
       Add-Type -AssemblyName UIAutomationClient
       Add-Type -AssemblyName UIAutomationTypes
       $p=Get-Process -Id ${p.pid}
       $condition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty,'Новая задача')
       for($i=0;$i -lt 100;$i++){
         $p.Refresh()
         if($p.MainWindowHandle){
           $root=[System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
           if($root.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$condition)){Write-Output 'ready';exit 0}
         }
         Start-Sleep -Milliseconds 100
       }
       exit 1`],{stdio:['ignore','pipe','inherit']})
     const shown=new Promise(resolve=>{
       ui.stdout.on('data',()=>resolve(Math.round(performance.now()-start)))
       ui.on('exit',()=>resolve(0))
     })
     console.log('BENCH start',run,'TLS ms',await ready,'UI ms',await shown)
     assert(await shown,'No New Task control')
     if(run===1||run===5){
       await pause(2000)
       snapshot()
       await timed('pull',c=>c.cache.sync())
       if(run===1){
         await all(async c=>{
           const {today}=await c.cache.call('time.heartbeat')
           await c.cache.call('tasks.save',{title:'Новая '+c.id,responsibleId:1})
           await c.cache.call('reports.save',{day:today,updatedAt:0,body:'Обследование '+c.id})
         })
         await timed('write',c=>c.cache.sync())
       }
       await timed('refresh',c=>c.cache.sync())
       await all(async c=>{assert.equal(c.cache.status().pending,0);assert.equal(c.cache.status().conflicts,0)})
       const db=new (require('node:sqlite').DatabaseSync)(path.join(dir,'orbita.sqlite'),{readOnly:true})
       assert.equal(db.prepare('select count(distinct json_extract(data,\'$.title\')) n from tasks').get().n,550)
       assert.equal(db.prepare('select count(distinct body) n from report_entries').get().n,n)
       db.close()
       snapshot()
       console.log('BENCH PASSED 550 unique tasks / 50 reports')
     }
   }finally{
     if(p.exitCode===null)execFileSync('taskkill.exe',['/pid',String(p.pid),'/T','/F'],{stdio:'ignore'})
     await pause(1350)
   }
 }
 clients.forEach(c=>c.cache.close())
}
run().catch(e=>{console.error(e);process.exit(1)})
