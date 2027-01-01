'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {createServer}=require('../server/index.cjs')
const {createReplica}=require('../desktop/replica.cjs')
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eco-concurrent-'))
 let s,auth
 const password='local-test-only'
 async function start(){
  s=await createServer({dir})
  auth=await s.local(s.initialized()?'host.login':'host.setup',{password})
 }
 await start()
 const main=(a,p={})=>s.local(a,p,auth.token)
 const all=[]
 t.after(async()=>{for(const r of all)r.close();await s.close();fs.rmSync(dir,{recursive:true,force:true})})
 const access={scope:'all',createTasks:true,editAll:true,manageRights:false,reschedule:true,invite:false,assign:false}
 async function client(name){
  const {code,id}=await main('people.invite',{name,prepare:true})
  const {token}=await main('join',{code,password})
  await main('people.access',{id,access})
  const send=(a,p)=>s.remote(a,p,token)
  let drop=false
  const r=createReplica({auto:false,file:path.join(dir,id+'.sqlite'),send:async(a,p)=>{
   const response=await send(a,p)
   if(drop&&a==='sync.push'){drop=false;throw Error('lost ACK')}
   return response
  }})
  all.push(r)
  return {...r,send,id,lose:()=>{drop=true}}
 }
 const a=await client('Елена'),b=await client('Иван')
 const task=await main('tasks.save',{title:'Расчёты',description:'Исходные',responsibleId:a.id,executorId:b.id,
  sections:[{title:'План',assigneeId:a.id},{title:'Смета',assigneeId:b.id}]})
 const {id}=task
 const get=async c=>(await (c?c.call:main)('tasks.get',{id})).task
 const change=async(c,patch)=>c.call('tasks.save',{...await get(c),...patch})
 const view=field=>main('host.reviewGet',{id,field})
 const decide=(v,choice,text)=>main('host.reviewDecide',{id,field:v.field,version:v.version,latest:v.options.at(-1).id,choice,text})
 await Promise.all(all.map(r=>r.sync()))
 return {a,b,id,get,change,main,view,decide,access,reboot:async()=>{await s.close();await start()}}
}
test('Параллельные правки отдельных полей, одинаковые изменения и два исполнителя разделов',async t=>{
 const {a,b,id,get,change,main}=await fixture(t)
 await change(a,{title:'Объект'})
 await change(b,{description:'Новый текст'})
 await a.sync();await b.sync();await a.sync()
 assert.equal((await get()).title,'Объект');assert.equal((await get(a)).description,'Новый текст')
 await change(a,{description:'Общее'})
 await change(b,{description:'Общее'})
 await b.sync();await a.sync()
 assert.equal((await get()).version,4)
 for(const [i,c] of [a,b].entries()){
  const x=await get(c)
  await c.call('tasks.section',{id,version:x.version,sectionId:x.sections[i].id,done:true})
 }
 await a.sync();await b.sync();await a.sync()
 assert((await get(a)).sections.every(x=>x.done))
 assert.equal((await get()).version,6)
 assert.equal(await main('host.reviewCount'),0)
})
test('Смешанная правка, перезапуск, повтор пакета, текст руководителя, история и защита решения',async t=>{
 const {a,b,change,main,get,id,reboot,view,decide}=await fixture(t)
 await change(a,{description:'Согласовать'})
 await change(b,{description:'Уточнить',title:'Проект 17'})
 await b.call('tasks.send',{id,text:'Вопрос'})
 await a.sync();b.lose();await assert.rejects(b.sync(),/lost ACK/)
 await reboot();await b.sync()
 assert.equal((await get()).title,'Проект 17');assert.equal((await get()).description,'Согласовать')
 assert.equal((await main('tasks.get',{id})).messages.filter(r=>!r.system).length,1)
 assert.equal((await main('host.reviewList')).items[0].n,1)
 const v=await view('description')
 assert.equal(v.options[0].proposed,'Уточнить');assert.equal(v.options[0].original,'Исходные')
 assert.equal(b.status().reviewCount,1)
 for(const key of ['reviewList','reviewCount','reviewGet','reviewDecide','taskHistory'])await assert.rejects(b.send('host.'+key,{id}))
 await main('tasks.save',{...await get(),due:'2027-01-21'})
 await assert.rejects(decide(v,'keep'),/изменились/)
 const v2=await view('description')
 await decide(v2,'manual','Уточнить и согласовать')
 await assert.rejects(decide(v2,'keep'),/рассмотрены/)
 await reboot();await b.sync()
 assert.equal((await get(b)).description,'Уточнить и согласовать')
 assert.equal((await get(b)).due,'2027-01-21')
 assert.equal(b.status().reviewCount,0)
 const h=(await main('host.taskHistory',{id})).items
 assert.equal(h[0].kind,'decision');assert.equal(h[0].author,'Директор')
 assert.equal(h[0].diff[0].was,'Согласовать')
 assert.equal(h.at(-1).snapshot.title,'Расчёты')
 const decisions=(await main('host.taskHistory',{id,decisions:true})).items
 assert.equal(decisions[0].decision,'manual')
 assert.equal(decisions[0].author,'Иван')
})
test('Одинаковые и разные новые разделы, повторные изменения, удаление при редактировании',async t=>{
 const {a,b,change,get,main,view,decide}=await fixture(t)
 const parts=(await get()).sections
 for(const [c,extra] of [[a,'Графика'],[b,'Печать']]){
  await change(c,{sections:[...parts,{title:'Проверка',assigneeId:a.id},{title:extra,assigneeId:c.id}]})
 }
 const rows=(await get(b)).sections
 rows[2].title='Проверка исходных данных'
 await change(b,{sections:rows})
 await a.sync();await b.sync();await a.sync()
 const merged=(await get()).sections
 assert.deepEqual(merged.map(s=>s.title),['План','Смета','Проверка исходных данных','Графика','Печать'])
 assert.equal(await main('host.reviewCount'),0)
 await change(a,{sections:merged.slice(1)})
 await change(b,{sections:merged.map((s,i)=>i===0?{...s,title:'Общий план'}:s)})
 await a.sync();await b.sync()
 const v=await view('part.'+merged[0].id)
 await decide(v,v.options[0].id)
 assert((await get()).sections.some(s=>s.title==='Общий план'))
})
test('Одна цепочка спорных правок, отказ, потеря прав и повторное подключение',async t=>{
 const {a,b,id,change,main,get,view,decide,access}=await fixture(t)
 await change(a,{title:'Сервер'})
 await change(b,{title:'Черновик'})
 await change(b,{title:'Финал'})
 await a.sync();await b.sync()
 const v=await view('title')
 assert.equal(v.options.length,1);assert.equal(v.options[0].proposed,'Финал')
 await decide(v,'keep')
 assert.equal((await get()).title,'Сервер')
 assert.equal((await main('host.taskHistory',{id,decisions:true})).items.length,2)
 await change(b,{title:'После отзыва'})
 await main('people.access',{id:b.id,access:{...access,editAll:false}})
 await b.sync()
 assert.equal((await get()).title,'Сервер');assert.equal(b.problems().length,1)
 assert.equal(await main('host.reviewCount'),0)
})
