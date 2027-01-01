'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {randomBytes}=require('node:crypto')
const {setTimeout:wait}=require('node:timers/promises')
const {createServer}=require('../server/index.cjs')
const {createReplica}=require('../desktop/replica.cjs')
const {request}=require('../desktop/transport.cjs')
const net=require('../desktop/internet.cjs')

async function exercise(t,relay){
  const root=path.resolve(__dirname,'../../scratch')
  fs.mkdirSync(root,{recursive:true})
  const dir=fs.mkdtempSync(path.join(root,'outage-'))
  const file=path.join(dir,'employee.sqlite'),port=relay?47973:47972
  const secret=randomBytes(32),password='local-test-only'
  const options={relayOverride:'http://127.0.0.1:43340/'}
  const route={mode:'relay',address:'https://relay.example.org/'}
  const wall=Date.now
  let server,listener,client,r,token,conn,peer,sent=0,lost=0,drop=false
  const host=(a,p)=>server.local(a,p,token)
  async function start(){
    server=await createServer({dir,port,internetLink:ticket=>listener?.link(ticket)})
    token=(await server.local(server.initialized()?'host.login':'host.setup',{password})).token
    if(relay){
      listener=await net.startHost(route,secret,server.remote,options)
      await listener.online()
    }else await server.start()
  }
  async function stop(){
    await listener?.close();listener=null
    await server?.close();server=null
  }
  async function send(a,p){
    if(!server)throw Error('offline')
    const result=relay?await client.send(a,p,conn.token):await request(conn,a,p,port)
    if(a==='sync.push'){
      sent++
      assert(p.ops.length<=60)
      if(drop&&p.ops.some(v=>v.action==='chat.send'&&v.payload.file)){
        drop=false;lost++;throw Error('Lost reply after SQLite commit')
      }
    }
    return result
  }
  async function open(auto=false){
    r?.close()
    if(relay){await client?.close();client=net.createClient(peer,options)}
    r=createReplica({file,send,auto})
  }
  t.after(async()=>{Date.now=wall;r?.close();await client?.close();await stop();fs.rmSync(dir,{recursive:true,force:true})})
  await start()
  const {id,link,code}=await host('people.invite',{name:'Инженер',prepare:true})
  if(relay){
    const info=net.parse(link)
    peer=info.peer
    client=net.createClient(peer,options)
    conn=await client.send('join.link',{ticket:info.ticket})
  }else{
    conn={ip:'127.0.0.1',pin:server.fingerprint}
    Object.assign(conn,await send('join',{password,code}))
  }
  await host('people.access',{id,access:{createTasks:true,scope:'all',invite:false,assign:false,manageRights:false}})
  const {id:room}=await host('chat.start',{direct:true,members:[id]})
  await open()
  await r.sync()
  await stop()
  await assert.rejects(r.sync(),/offline/)
  const base=new Date(wall()-3*86400000)
  base.setHours(8,30,0,0)
  let now=+base
  const docs=[],entries=[],ids=[]
  for(let day=0;day<2;day++){
    Date.now=()=>now
    now=+base+day*86400000
    const {today}=await r.call('time.heartbeat')
    let updatedAt=0
    // Simulate 08:30–17:00 with the same 20-second heartbeat as in production.
    for(let i=1;i<=1530;i++){
      now+=20000
      await r.call('time.heartbeat')
      if(i%100===0){
        const title='Проверка '+day+'/'+i
        const task=await r.call('tasks.save',{title})
        const full=await r.call('tasks.save',{...task,description:title,sections:[{title:'План'}]})
        await r.call('tasks.section',{id:task.id,version:full.version,sectionId:full.sections[0].id,done:true})
        const msg=await r.call('tasks.send',{id:task.id,text:title})
        await r.call('tasks.send',{id:task.id,text:'Ответ',replyId:msg.id})
        ids.push([task.id,title])
        updatedAt=(await r.call('reports.save',{day:today,updatedAt,body:title})).updatedAt
        const file=i===500?{name:'Данные-'+day+'.pdf',data:randomBytes(1024*1024).toString('base64')}:undefined
        if(file)docs.push(file)
        await r.call('chat.send',{room,text:title,file})
      }
    }
    entries.push([today,'Проверка '+day+'/1500'])
    await r.call('time.stop')
    Date.now=wall
    const count=r.status().pending
    await open()
    assert.equal(r.status().pending,count)
    assert.equal((await r.call('state')).me.id,id)
    assert.equal((await r.call('tasks.list')).length,ids.length)
  }
  now=+base+48*3600000
  Date.now=()=>now
  await r.call('time.heartbeat');await r.call('time.stop')
  Date.now=wall
  const pending=r.status().pending
  assert(pending>3200)
  await start()
  if(relay)assert.equal(listener.peer().id,peer.id)
  await host('chat.send',{room,text:'Сообщение с сервера до восстановления связи'})
  await wait(300)
  drop=true
  await assert.rejects(r.sync(),/Lost reply/)
  assert.equal(lost,1)
  await open(true)
  const until=wall()+45000
  while(!r.status().online&&wall()<until)await wait(100)
  assert.equal(r.status().online,true,JSON.stringify(r.status()))
  assert.equal(r.status().pending,0)
  assert.deepEqual(r.problems(),[])
  const list=await host('tasks.list')
  assert.equal(list.length,ids.length)
  for(const [localId,title] of ids){
    const item=list.find(v=>v.title===title)
    assert(item?.sections[0].done)
    const result=await r.call('tasks.get',{id:localId})
    assert.equal(result.task.id,item.id)
    assert.equal(result.messages.at(-1).replyText,title)
    assert.equal(result.messages.filter(m=>!m.system).length,2)
  }
  for(const [day,title] of entries){
    const month=await host('reports.month',{month:day.slice(0,7),userId:id})
    const entry=month.days.find(d=>d.day===day)
    assert.equal(entry.body,title)
    assert.equal(entry.work,30600)
  }
  const history=(await host('chat.messages',{room})).items
  assert.equal(history.length,31)
  assert(sent<160,'Too many requests for the test queue: '+sent)
  assert.equal(history.find(m=>m.text==='Проверка 0/100').at,+base+2000000)
  assert.equal(new Set(history.map(m=>m.text)).size,31)
  for(const file of docs){
    const message=history.find(m=>m.name===file.name)
    assert.equal((await host('chat.file',{room,id:message.id})).data===file.data,true)
  }
  await r.sync()
  assert.equal(r.status().pending,0)
  await stop()
  await open()
  const cache=(await r.call('chat.messages',{room})).items
  assert.equal(cache.length,history.length)
  for(const file of docs){
    const message=cache.find(m=>m.name===file.name)
    assert.equal((await r.call('chat.file',{room,id:message.id})).data===file.data,true)
  }
  console.log({pending,sent,lost,tasks:list.length,chat:history.length,attachments:docs.length})
}
test('48 simulated hours offline, LAN/TLS, client and host restarts, lost response and automatic recovery',t=>exercise(t,false))
test('48 simulated hours offline via Iroh relay, restarts, lost file ACK and automatic recovery',{skip:!process.env.ORBIT_RELAY_TEST},t=>exercise(t,true))
