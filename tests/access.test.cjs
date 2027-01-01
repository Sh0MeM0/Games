'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const net=require('node:net')
const {createServer}=require('../server/index.cjs')
const {request,fingerprint}=require('../desktop/transport.cjs')

const ordinary={manageRights:false,invite:false,assign:false,createTasks:false,scope:'all',reports:'own',editAll:false}
const manager={manageRights:true,invite:true,assign:true,createTasks:true,scope:'all',reports:'all',editAll:true}
const permissions=(call,id,flags={})=>call('people.access',{id,access:{...ordinary,...flags}})
const assign=(call,id,departmentId)=>call('people.assign',{id,departmentId})
const approve=(call,id,departmentId)=>call('people.status',{id,status:'active',departmentId})
const marker=({version,rosterVersion})=>({version,rosterVersion})
const task={title:'Проверить комплект документов'}

// Only the director uses the local transport. Every other action crosses the
// TLS endpoint with the same device token a desktop client keeps between calls.
async function fixture(t){
  const ip='127.0.0.1',password='Тестовый пароль'
  const probe=net.createServer()
  await new Promise((ok,fail)=>probe.once('error',fail).listen(0,ip,ok))
  const port=probe.address().port
  await new Promise(ok=>probe.close(ok))
  const base=path.resolve(__dirname,'../../scratch')
  fs.mkdirSync(base,{recursive:true})
  const dir=fs.mkdtempSync(path.join(base,'access-test-'))
  let server,host
  t.after(async()=>{
    if(server)await server.close()
    fs.rmSync(dir,{recursive:true,force:true})
  })
  async function start(){
    server=await createServer({dir,port})
    host=await server.local(server.initialized()?'host.login':'host.setup',{password})
    await server.start()
  }
  await start()
  const pin=await fingerprint(ip,port)
  const director=(action,p={})=>server.local(action,p,host.token)
  const ownerId=(await director('state')).me.id
  const department=async name=>(await director('department.save',{name})).id
  const a=await department('Проектирование'),b=await department('Лаборатория')
  async function join(data){
    const {token}=await request({ip,pin},'join',{password,...data},port)
    const call=(action,p={})=>request({ip,pin,token},action,p,port)
    const me=async()=>(await call('state')).me
    return {call,me,id:(await me()).id}
  }
  async function employee(name,departmentId=null){
    const {code}=await director('people.invite',{name,departmentId})
    return join({code})
  }
  async function restart(){
    await server.close()
    server=null
    await start()
    assert.equal(server.fingerprint,pin)
  }
  return {director,ownerId,employee,join,restart,a,b,password}
}

test('Права сотрудника меняются в открытом сеансе и сохраняются после перезапуска',async t=>{
  const {director,employee,restart,a,b}=await fixture(t)
  const user=await employee('Марина',a)
  const other=await employee('Павел',b)
  const initial=await user.call('state')
  assert.deepEqual(initial.me.access,ordinary)
  await assert.rejects(user.call('tasks.save',task))
  await assert.rejects(user.call('people.invite',{name:'Ирина',departmentId:a}))
  await assert.rejects(assign(user.call,other.id,a))
  await assert.rejects(permissions(user.call,other.id,{createTasks:true}))
  await assert.rejects(permissions(user.call,user.id,manager))

  // A regular profile update cannot promote its author, even when the submitted
  // payload includes a forged role or access object. Rejecting it is also safe.
  await user.call('profile.save',{...initial.me,role:'admin',access:manager,departmentId:b}).catch(()=>{})
  const afterEdit=await user.me()
  assert.equal(afterEdit.role,'employee')
  assert.deepEqual(afterEdit.access,ordinary)
  assert.equal(afterEdit.departmentId,a)
  await assert.rejects(user.call('tasks.save',task))

  const before=await user.call('state')
  await permissions(director,user.id,{createTasks:true})
  const issued=await user.call('state',marker(before))
  assert.notEqual(issued.unchanged,true)
  assert.deepEqual(issued.me.access,{...ordinary,createTasks:true})
  const created=await user.call('tasks.save',task)
  assert.equal(created.creatorId,user.id)
  await assert.rejects(assign(user.call,other.id,a))
  await assert.rejects(user.call('people.invite',{name:'Ирина',departmentId:a}))
  await user.call('profile.save',{...issued.me,position:'Инженер'})
  assert.equal((await user.me()).access.createTasks,true)

  await restart()
  const persisted=await user.call('state')
  assert.equal(persisted.me.position,'Инженер')
  assert.equal(persisted.me.access.createTasks,true)
  await permissions(director,user.id)
  const revoked=await user.call('state',marker(persisted))
  assert.deepEqual(revoked.me.access,ordinary)
  await assert.rejects(user.call('tasks.save',task))
  assert.equal((await user.call('tasks.get',{id:created.id})).task.id,created.id)
  await restart()
  assert.deepEqual((await user.me()).access,ordinary)
  await assert.rejects(user.call('tasks.save',task))
})

test('Назначенный администратор управляет обычными правами без доступа к полномочиям директора',async t=>{
  const {director,ownerId,employee,a,b,password}=await fixture(t)
  const lead=await employee('Ольга',a)
  const peer=await employee('Владимир',b)
  const user=await employee('Иван',a)
  await permissions(director,lead.id,manager)
  await permissions(director,peer.id,manager)
  assert.deepEqual((await lead.me()).access,manager)
  assert.equal((await lead.me()).role,'employee')
  assert.equal((await lead.call('tasks.save',task)).creatorId,lead.id)

  await assert.rejects(permissions(lead.call,user.id,manager))
  await assert.rejects(permissions(lead.call,peer.id))
  await assert.rejects(permissions(lead.call,peer.id,{assign:true}))
  await assert.rejects(permissions(lead.call,lead.id))
  await assert.rejects(permissions(lead.call,ownerId))
  await assert.rejects(permissions(director,ownerId))
  assert.deepEqual((await peer.me()).access,manager)
  assert.deepEqual((await user.me()).access,ordinary)
  for(const id of [ownerId,peer.id,lead.id])await assert.rejects(assign(lead.call,id,id===peer.id?a:b))

  await permissions(lead.call,user.id,{createTasks:true})
  assert.equal((await user.call('tasks.save',task)).creatorId,user.id)
  await permissions(lead.call,user.id)
  await assert.rejects(user.call('tasks.save',task))
  await assign(lead.call,user.id,b)
  assert.equal((await user.me()).departmentId,b)

  for(const action of ['host.backup','host.login','host.password'])
    await assert.rejects(lead.call(action,{current:password,password:'Другой тестовый пароль'}))
  const {today}=await user.call('time.heartbeat')
  const entry={userId:user.id,day:today,body:'Обмеры завершены',updatedAt:0}
  await assert.rejects(lead.call('reports.save',entry))
  await user.call('reports.save',entry)
  await lead.call('reports.month',{userId:user.id})
  await assert.rejects(lead.call('people.code',{id:user.id}))
  await assert.rejects(lead.call('people.status',{id:user.id,status:'archived'}))
  assert.equal((await user.me()).status,'active')
  await director('people.status',{id:user.id,status:'archived'})
  await assert.rejects(approve(lead.call,user.id,b))
  await assert.rejects(permissions(lead.call,user.id,{invite:true}))
  await assert.rejects(assign(lead.call,user.id,a))
  assert.ok((await approve(director,user.id,b)).code)
  assert.ok((await director('people.code',{id:user.id})).code)

  await permissions(director,lead.id)
  assert.deepEqual((await lead.me()).access,ordinary)
  await assert.rejects(permissions(lead.call,user.id,{invite:true}))
  await assert.rejects(assign(lead.call,user.id,a))
  await assert.rejects(lead.call('tasks.save',task))
})

test('Приглашение, распределение и подтверждение заявок соблюдают границы отдела',async t=>{
  const {director,employee,join,a,b}=await fixture(t)
  const lead=await employee('Анна',a)
  const local=await employee('Денис',a)
  const outside=await employee('Екатерина',b)
  const free=await employee('Евгений')
  const pending=await join({name:'Виктор'})
  const invite=departmentId=>lead.call('people.invite',{name:'Вера',departmentId})
  const own={scope:'department'}
  await permissions(director,lead.id,{...own,invite:true})
  await assert.rejects(invite(b))
  const invitation=await invite(a)
  await assert.rejects(permissions(director,invitation.id,{invite:true}))
  await assert.rejects(permissions(director,pending.id,{assign:true}))
  const invited=await join({code:invitation.code})
  assert.equal((await invited.me()).departmentId,a)
  assert.deepEqual((await invited.me()).access,ordinary)
  await assert.rejects(assign(lead.call,free.id,a))
  await assert.rejects(approve(lead.call,pending.id,a))

  await permissions(director,lead.id,{...own,assign:true})
  await assert.rejects(invite(a))
  await assert.rejects(approve(lead.call,pending.id,a))
  await assert.rejects(assign(lead.call,pending.id,a))
  await assert.rejects(assign(lead.call,outside.id,a))
  await assert.rejects(assign(lead.call,local.id,b))
  await assert.rejects(assign(lead.call,free.id,b))
  assert.equal((await outside.me()).departmentId,b)
  assert.equal((await local.me()).departmentId,a)
  assert.equal((await free.me()).departmentId,null)
  await assign(lead.call,free.id,a)
  assert.equal((await free.me()).departmentId,a)

  await permissions(director,lead.id,{...own,invite:true,assign:true})
  await assert.rejects(approve(lead.call,pending.id,b))
  assert.equal((await pending.me()).status,'pending')
  await approve(lead.call,pending.id,a)
  const approved=await pending.me()
  assert.equal(approved.status,'active')
  assert.equal(approved.departmentId,a)
  assert.deepEqual(approved.access,ordinary)
  await assert.rejects(lead.call('people.code',{id:approved.id}))

  // Scope follows a transfer immediately, without reconnecting the employee.
  await assign(director,lead.id,b)
  await assert.rejects(invite(a))
  assert.ok((await invite(b)).code)
  await assert.rejects(assign(lead.call,local.id,b))
  await permissions(director,lead.id,{invite:true,assign:true,scope:'all'})
  assert.ok((await invite(a)).code)
  await assign(lead.call,local.id,b)
  assert.equal((await local.me()).departmentId,b)
  await assert.rejects(assign(lead.call,lead.id,a))
  await assert.rejects(permissions(lead.call,local.id,{createTasks:true}))
})
