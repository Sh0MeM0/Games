'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const {createServer}=require('../server/index.cjs')
const {createReplica}=require('../desktop/replica.cjs')
const {request}=require('../desktop/transport.cjs')
async function fixture(t){
 const base=path.resolve(__dirname,'../../scratch')
 fs.mkdirSync(base,{recursive:true})
 const dir=fs.mkdtempSync(path.join(base,'team13-')),port=47977
 const server=await createServer({dir,port})
 await server.start()
 const password='sample-only-123'
 const {token}=await server.local('host.setup',{password})
 const host=(a,p={})=>server.local(a,p,token)
 async function join(name,extra={}){
   const {id,code}=await host('people.invite',{name,...extra})
   const connection={ip:'127.0.0.1',pin:server.fingerprint}
   const auth=await request(connection,'join',{code,password},port)
   const call=(a,p={})=>request({...connection,...auth},a,p,port)
   return {id,call,me:async()=>(await call('state')).me}
 }
 t.after(async()=>{await server.close();fs.rmSync(dir,{recursive:true,force:true})})
 return {dir,join,host}
}
test('День без года, високосная дата и отзыв публикации года при синхронизации',async t=>{
 const {dir,host,join}=await fixture(t)
 const a=await join('Анна',{prepare:true,birthday:'02-29'}),b=await join('Олег')
 const view=async()=>((await b.call('sync.pull')).state.people.find(p=>p.id===a.id)).birthday
 assert.equal(await view(),'02-29')
 await assert.rejects(a.call('profile.save',{...await a.me(),birthday:'02-30'}))
 const replica=createReplica({file:path.join(dir,'client.db'),auto:false,send:a.call})
 t.after(()=>replica.close())
 await replica.sync()
 await replica.call('profile.save',{...await a.me(),birthday:'1996-02-29',showBirthYear:true})
 await replica.sync()
 assert.equal(await view(),'1996-02-29')
 await replica.call('profile.save',{...await a.me(),showBirthYear:false})
 await replica.sync()
 assert.equal(await view(),'02-29')
 assert.equal((await a.me()).birthday,'1996-02-29')
 assert.equal((await host('state')).people.find(p=>p.id===a.id).showBirthYear,false)
})
test('Подтверждённая должность, запрет самоназначения, чужая задача только для чтения и отзыв полномочий',async t=>{
 const {dir,host,join}=await fixture(t)
 const a=await join('Анна'),b=await join('Олег')
 const {id}=await host('tasks.save',{title:'Расчёт',due:'2028-04-04',sections:[{title:'План',due:'2028-04-02'}],responsibleId:a.id})
 await host('tasks.send',{id,text:'Внутреннее обсуждение'})
 const due='2028-05-01',job=(await host('state')).positions.find(row=>row.name==='Главный инженер проекта')
 await a.call('profile.save',{...await a.me(),position:job.name,positionId:job.id,canReschedule:true,viewAll:true})
 assert.equal((await a.me()).canReschedule,false)
 const task=(await a.call('tasks.get',{id})).task
 await assert.rejects(a.call('tasks.save',{...task,due}))
 await assert.rejects(a.call('tasks.save',{...task,sections:[]}))
 await assert.rejects(a.call('tasks.save',{...task,due:null}))
 await assert.rejects(a.call('positions.save',job))
 assert.equal((await b.call('tasks.list')).length,0)
 assert.equal((await b.call('tasks.browse')).items[0].preview,true)
 const preview=await b.call('tasks.preview',{id})
 assert.equal(preview.messages,undefined)
 assert.equal(preview.title,'Расчёт')
 await assert.rejects(b.call('tasks.send',{id,text:'обход'}))
 await assert.rejects(b.call('tasks.get',{id}))
 await assert.rejects(b.call('tasks.reschedule',{...task,due}))
 await host('positions.save',{...job,confirm:[a.id]})
 assert.equal((await a.me()).canReschedule,true)
 assert.equal((await a.me()).viewAll,true)
 const other=await host('tasks.save',{title:'Чужой проект',due:'2028-04-15'})
 await a.call('tasks.reschedule',{id:other.id,version:other.version,due})
 await assert.rejects(a.call('tasks.save',{...other,title:'Другое название',version:2}))
 const replica=createReplica({file:path.join(dir,'client.db'),auto:false,send:a.call})
 t.after(()=>replica.close())
 await replica.sync()
 await replica.call('tasks.reschedule',{...task,due})
 await host('positions.save',{...job,version:2,reschedule:false,viewAll:false})
 await replica.sync()
 assert.equal(replica.status().conflicts,1)
 await assert.rejects(replica.call('tasks.get',{id:other.id}))
 assert.equal((await host('tasks.get',{id})).task.due,'2028-04-04')
})
test('Группы и личные сообщения, передача файла через TLS, автономная очередь и проверка доступа к истории',async t=>{
 const {dir,host,join}=await fixture(t)
 const a=await join('Анна'),b=await join('Олег'),c=await join('Иван')
 const file={name:'Документы.zip',data:Buffer.alloc(5*1024*1024,27).toString('base64')}
 const direct=await a.call('chat.start',{direct:true,members:[b.id]})
 assert.equal((await b.call('chat.start',{direct:true,members:[a.id]})).id,direct.id)
 await assert.rejects(host('chat.messages',{room:direct.id}))
 const {id:room}=await a.call('chat.start',{members:[b.id],title:'Отдел'})
 await assert.rejects(b.call('chat.members',{room,members:[c.id]}))
 await assert.rejects(a.call('chat.send',{room,file:{name:'bad.exe',data:'QQ=='}}))
 const sent=await a.call('chat.send',{room,file,text:'Вложение'})
 assert.equal((await b.call('chat.file',{room,id:sent.id})).data,file.data)
 await assert.rejects(c.call('chat.file',{room,id:sent.id}))
 const memberIds=async()=>(await a.call('chat.list')).find(r=>r.id===room).members
 await a.call('chat.members',{room,previous:await memberIds(),members:[b.id,c.id]})
 assert.equal((await c.call('chat.messages',{room})).items.length,0)
 await assert.rejects(c.call('chat.file',{room,id:sent.id}))
 let lost=false
 const reopen=()=>createReplica({file:path.join(dir,'employee.db'),auto:false,send:async(action,p)=>{
   const data=await b.call(action,p)
   if(lost&&action==='sync.push'){lost=false;throw Error('Сеть недоступна')}
   return data
 }})
 let replica=reopen()
 t.after(()=>replica.close())
 await replica.sync()
 assert.equal((await replica.call('chat.messages',{room})).items[0].text,'Вложение')
 await replica.call('chat.send',{room,text:'Без сети',file:{name:'Отчёт.pdf',data:'QQ=='}})
 replica.close();replica=reopen()
 lost=true
 await assert.rejects(replica.sync())
 await replica.sync()
 assert.equal((await a.call('chat.messages',{room})).items.length,2)
 assert.equal((await c.call('chat.messages',{room})).items[0].text,'Без сети')
 await a.call('chat.members',{room,previous:await memberIds(),members:[c.id]})
 await assert.rejects(b.call('chat.file',{room,id:sent.id}))
 await assert.rejects(b.call('chat.messages',{room}))
 await replica.call('chat.send',{room,text:'Отзыв'})
 await replica.sync()
 assert.equal(replica.status().conflicts,1)
 await assert.rejects(replica.call('chat.messages',{room}))
 assert.equal((await a.call('chat.messages',{room})).items.length,2)
})
test('Уведомления для участников и директора, без чужих отчётов и закрытых чатов',async t=>{
 const {join,host}=await fixture(t)
 const a=await join('Анна'),b=await join('Олег'),c=await join('Денис')
 const {last:after}=await host('notices.poll')
 const {id}=await host('tasks.save',{title:'Работа',executorId:a.id})
 await a.call('tasks.send',{id,text:'Сообщение задачи'})
 const {id:room}=await a.call('chat.start',{direct:true,members:[b.id]})
 await a.call('chat.send',{room,text:'Закрытое сообщение'})
 await a.call('reports.save',{day:'2026-03-05',body:'Сегодня',updatedAt:0})
 const notices=async call=>(await call('notices.poll',{after})).items.map(i=>i.kind)
 assert.deepEqual(await notices(host),['taskChat','reports'])
 assert.deepEqual(await notices(a.call),['created'])
 assert.deepEqual(await notices(b.call),['messages'])
 assert.deepEqual(await notices(c.call),[])
})
test('Уведомления в фоне, группировка и независимое отключение видов',async t=>{
 const {EventEmitter}=require('node:events')
 const received=[]
 class Notice extends EventEmitter{
   static isSupported(){return true}
   constructor(options){super();this.options=options}
   show(){received.push(this)}
 }
 const root=fs.mkdtempSync(path.resolve(__dirname,'../../scratch')+'/notice-')
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 let events=[],background=false,clicked,active=true
 const rpc=async action=>action==='notices.poll'?{items:events,last:0}:action==='state'?{people:[],news:[]}:[]
 const create=()=>require('../desktop/notifications.cjs')({root,Notification:Notice,rpc,active:()=>active,online:()=>true,background:()=>background,open:item=>{clicked=item}})
 const notes=create()
 events=[{kind:'reports',body:'Отчёт'},{kind:'tasks',body:'Задача'},{kind:'tasks',body:'Срок'}]
 await notes.poll()
 assert.equal(received.length,0)
 background=true
 notes.change('reports',false)
 await notes.poll()
 assert.equal(received.length,1)
 assert.match(received[0].options.body,/2 событий/)
 received[0].emit('click')
 assert.equal(clicked.kind,'tasks')
 assert.equal(create().settings().find(v=>v.key==='reports').enabled,false)
 active=false
})

test('Закрытие в трей после своих правок и остановки таймера. Изменения коллег продолжают приходить',async t=>{
 const {host,join,dir}=await fixture(t)
 const a=await join('Анна')
 const {EventEmitter}=require('node:events')
 const received=[]
 class Toast extends EventEmitter{
  static isSupported(){return true}
  constructor(data){super();this.data=data}
  show(){received.push(this.data.body)}
 }
 let background=false,active=true
 const notifier=rpc=>require('../desktop/notifications.cjs')({root:dir,Notification:Toast,rpc,
   active:()=>active,online:()=>true,background:()=>background,open:()=>{}})
 const hostNotes=notifier(host),clientNotes=notifier(a.call)
 t.after(()=>{active=false})
 await hostNotes.poll()
 const director=(await host('state')).me
 await host('profile.save',{...director,phone:'12345'})
 await host('time.plan',{userId:1,start:'10:00',end:'19:00'})
 await host('time.heartbeat')
 await host('time.stop')
 background=true
 await hostNotes.poll()
 assert.deepEqual(received,[])
 background=false
 await clientNotes.poll()
 const replica=createReplica({file:path.join(dir,'notices.sqlite'),auto:false,send:a.call})
 t.after(()=>replica.close())
 await replica.sync()
 await replica.call('profile.save',{...await a.me(),phone:'123'})
 await replica.call('time.stop')
 await replica.sync()
 background=true
 await clientNotes.poll()
 assert.deepEqual(received,[])
 await hostNotes.poll()
 assert.equal(received.length,1)
 assert.match(received.pop(),/Анна/)
 await host('profile.save',{...await a.me(),phone:'456'})
 await host('time.plan',{userId:a.id,start:'08:00',end:'17:00'})
 await hostNotes.poll()
 assert.deepEqual(received,[])
 await clientNotes.poll()
 assert.equal(received.length,2)
 assert.match(received[0],/карточка/)
 assert.match(received[1],/график/)
 received.length=0
 await host('profile.save',{...await a.me()})
 await host('time.plan',{userId:a.id,start:'08:00',end:'17:00'})
 await clientNotes.poll()
 assert.deepEqual(received,[])
})
test('Автономное создание с разными ролями, повторный вход и передача раздела без дубликатов',async t=>{
 const {host,join,dir}=await fixture(t)
 const a=await join('Автор'),b=await join('Постановщик'),c=await join('Исполнитель'),d=await join('Сотрудник')
 await host('people.access',{id:a.id,access:{...((await a.me()).access),createTasks:true}})
 const open=()=>createReplica({file:path.join(dir,'task-team.sqlite'),auto:false,send:a.call})
 let r=open()
 t.after(()=>r.close())
 await r.sync()
 const task=await r.call('tasks.save',{title:'Расчёты',creatorId:b.id,responsibleId:a.id,executorId:c.id,
   sections:[{title:'План',assigneeId:d.id},{title:'Вода',assigneeId:d.id}],observers:[d.id],manualCoexecutors:[]})
 assert.deepEqual(task.coexecutors,[d.id])
 assert.deepEqual(task.observers,[])
 assert.equal(r.status().pending,1)
 r.close();r=open()
 assert.equal((await r.call('tasks.list'))[0].creatorId,b.id)
 await r.sync()
 assert.equal(r.status().pending,0)
 const remote=(await host('tasks.list'))[0]
 assert.deepEqual([remote.creatorId,remote.responsibleId,remote.executorId],[b.id,a.id,c.id])
 assert.deepEqual(remote.coexecutors,[d.id])
 const log=await d.call('tasks.get',{id:remote.id})
 assert.equal(log.messages[0].authorId,a.id)
 const modified=await r.call('tasks.save',{...remote,sections:remote.sections.map(s=>({...s,assigneeId:c.id}))})
 assert.deepEqual(modified.coexecutors,[c.id])
 await r.sync()
 assert.deepEqual((await host('tasks.list'))[0].coexecutors,[c.id])
 await assert.rejects(d.call('tasks.get',{id:remote.id}),/Нет доступа/)
 assert.equal(r.status().conflicts,0)
})

test('Передача задачи без связи, перезапуск сотрудника и синхронизация с основным ПК',async t=>{
 const {host,join,dir}=await fixture(t)
 const a=await join('Анна'),b=await join('Павел')
 const task=await host('tasks.save',{title:'Расчёт расхода',creatorId:a.id,responsibleId:1,executorId:1})
 const open=()=>createReplica({file:path.join(dir,'employee-cafe.sqlite'),auto:false,send:a.call})
 let r=open()
 t.after(()=>r.close())
 await r.sync()
 const key={id:task.id}
 const old=(await r.call('tasks.get',key)).task
 assert(old.permissions.reassign)
 const local=await r.call('tasks.save',{...old,creatorId:b.id})
 assert.equal(local.creatorId,b.id)
 assert.equal((await host('tasks.get',key)).task.creatorId,a.id)
 r.close()
 r=open()
 await r.sync()
 await r.sync()
 assert.equal(r.status().conflicts,0)
 assert.equal(r.status().pending,0)
 const {task:actual,messages}=await host('tasks.get',key)
 assert.equal(actual.creatorId,b.id)
 assert.equal(actual.version,task.version+1)
 assert.equal(actual.responsibleId,1)
 assert.equal(messages.at(-1).authorId,a.id)
 assert.match(messages.at(-1).text,/Анна → Павел/)
 assert((await b.call('tasks.get',key)).task.permissions.owner)
 await assert.rejects(a.call('tasks.get',key),/Нет доступа/)
 assert.equal((await r.call('tasks.list')).length,0)
})

test('Синхронизация в трее показывает подключение без начисления часов, отчёты согласованы',async t=>{
 const {host,join,dir}=await fixture(t)
 const employee=await join('Сотрудник')
 const r=createReplica({file:path.join(dir,'employee-c001.sqlite'),auto:false,send:employee.call})
 t.after(()=>r.close())
 const check=async status=>{
   await r.sync()
   const month=await host('reports.month',{userId:employee.id})
   const list=await host('time.team',{userIds:[employee.id]})
   assert.equal(month.status,status)
   assert.equal(list.rows[0].status,status)
   assert.equal(month.total.work,list.rows[0].total.work)
   return month
 }
 await check('idle')
 await r.call('time.heartbeat',{})
 await check('work')
 await r.call('time.pause',{})
 await check('pause')
 await r.call('time.resume',{})
 await check('work')
 await r.call('time.stop',{})
 const time=await check('idle')
 assert(time.days.every(d=>!d.running&&!('deviation' in d)&&!('lateStart' in d)))
 assert.equal((await check('idle')).total.work,time.total.work)
 assert.equal(time.plan.start,'08:30')
 assert.equal(time.plan.end,'17:00')
})
