'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {launchGate,backgroundHost}=require('../desktop/host.cjs')
const {setTimeout:wait}=require('node:timers/promises')
const os=require('node:os'),fs=require('node:fs'),path=require('node:path')
const {createReplica}=require('../desktop/replica.cjs')
const {request}=require('../desktop/transport.cjs')
test('Автозапуск отложен, ручное открытие снимает ожидание, повторного запуска нет',async()=>{
 let runs=0
 const gate=launchGate(()=>runs++,32)
 gate.schedule();gate.schedule()
 assert.equal(runs,0)
 gate.start();gate.start()
 assert.equal(runs,1)
 await wait(60)
 assert.equal(runs,1)
 const automatic=launchGate(()=>runs++,20)
 automatic.schedule()
 await wait(50)
 assert.equal(runs,2)
 const cancelled=launchGate(()=>runs++,5)
 cancelled.schedule();cancelled.cancel()
 await wait(40)
 assert.equal(runs,2)
 const nsis=fs.readFileSync(path.resolve(__dirname,'../desktop/setup.nsi'),'utf8')
 assert.match(nsis,/CreateShortcut "\$SMSTARTUP.*"--eco-autostart"/)
})
test('Отдельный сервер, правильные отделы на рабочем месте и отзыв личных прав',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eco-process-')),port=47911
 const h=await backgroundHost({dir,root:dir,port,version:require('../package.json').version})
 let r
 t.after(async()=>{r?.close();await h.close();fs.rmSync(dir,{recursive:true,force:true})})
 await h.start()
 const password='sample-only-01'
 const {token}=await h.local('host.setup',{password})
 const host=(a,p={})=>h.local(a,p,token)
 const dept=(await host('department.save',{name:'Проектирование №1'})).id
 const other=(await host('department.save',{name:'Лаборатория'})).id
 await host('profile.save',{...(await host('state')).me,departmentId:dept})
 const {id,code}=await host('people.invite',{name:'Специалист',departmentId:other})
 const conn={ip:'127.0.0.1',pin:h.fingerprint}
 const send=(a,p={})=>request(conn,a,p,port)
 Object.assign(conn,await send('join',{code,password}))
 r=createReplica({auto:false,file:path.join(dir,'employee-test.sqlite'),send})
 const task=await host('tasks.save',{title:'Чужой проект',due:'2028-08-21'})
 await r.sync()
 const state=()=>r.call('state')
 assert.equal((await state()).people.find(p=>p.id===1).departmentName,'Проектирование №1')
 assert(!(await state()).departments.some(d=>d.id===dept))
 const get=async()=>(await r.call('tasks.get',{id:task.id})).task
 await assert.rejects(get())
 await host('department.save',{id:dept,name:'Проектный отдел №1'})
 await r.sync()
 assert.equal((await state()).people.find(p=>p.id===1).departmentName,'Проектный отдел №1')
 const original=(await state()).me.access
 const grant=async flags=>{await host('people.access',{id,access:{...original,...flags}});await r.sync()}
 await grant({viewAll:true,reschedule:false})
 assert.equal((await get()).permissions.edit,false)
 await assert.rejects(r.call('tasks.save',{...await get(),title:'Нет доступа'}))
 await grant({editAll:true,transfer:false,reschedule:false,reports:'all'})
 await assert.rejects(r.call('tasks.save',{...await get(),creatorId:id}))
 await assert.rejects(r.call('tasks.save',{...await get(),due:'2028-08-22'}))
 await grant({editAll:true,reschedule:true,transfer:true,reports:'all'})
 assert.equal((await r.call('reports.month',{userId:1})).userId,1)
 assert.equal((await get()).permissions.reassign,true)
 await r.call('tasks.save',{...await get(),title:'Проверено',due:'2028-09-10'})
 await r.sync()
 assert.equal((await host('tasks.get',{id:task.id})).task.due,'2028-09-10')
 await grant({})
 await assert.rejects(get())
 await assert.rejects(r.call('reports.month',{userId:1}))
 await host('profile.save',{...(await send('state')).me,position:'Ведущий специалист по согласованию'})
 const job=(await host('state')).positions.find(p=>p.name.startsWith('Ведущий специалист'))
 await host('positions.save',{...job,access:{...job.access,editAll:true,reports:'all',transfer:true},reschedule:true})
 await r.sync()
 assert.equal((await get()).permissions.edit,true)
 await r.call('tasks.save',{...await get(),creatorId:id})
 await r.sync()
 assert.equal((await host('tasks.get',{id:task.id})).task.creatorId,id)
 assert.equal((await r.call('reports.month',{userId:1})).userId,1)
 await assert.rejects(h.remote('host.login',{},conn.token))
})

test('Listener retries without blocking or racing a manual change, backs off and stops on shutdown',async()=>{
 const {connectionRecovery}=require('../desktop/host.cjs')
 const wait=require('node:timers/promises').setTimeout
 let attempts=0,failures=0,needed=true,resolve
 const service=connectionRecovery({initial:20,cap:35,needed:()=>needed,failed:()=>{failures++},
  start:async()=>{
   if(++attempts===1)throw Error('Offline at startup')
   await new Promise(ok=>{resolve=ok})
  }})
 service.wake();service.wake()
 assert.equal(attempts,0)
 for(let i=0;i<50&&!resolve;i++)await wait(10)
 assert.equal(attempts,2);assert.equal(failures,1)
 let changed=false
 const changing=service.change(()=>{needed=false;changed=true})
 await wait(10)
 assert(!changed)
 resolve()
 await changing
 assert(changed)
 needed=true;service.retry();service.stop()
 await wait(100)
 assert.equal(attempts,2)
})
