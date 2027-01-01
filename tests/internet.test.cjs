'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomBytes}=require('node:crypto')
const fs=require('node:fs'),path=require('node:path')
const {createServer}=require('../server/index.cjs')
const net=require('../desktop/internet.cjs')
const {createReplica}=require('../desktop/replica.cjs')
const {setTimeout:delay}=require('node:timers/promises')
const base=path.resolve(__dirname,'../../scratch')
const dirFor=t=>{
  fs.mkdirSync(base,{recursive:true})
  const dir=fs.mkdtempSync(path.join(base,'internet-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
const config={mode:'direct',address:'127.0.0.1'}
const key=randomBytes(32)
const password='local-test-only'
test('One-time link is consumed on the internet listener only, respects revocations and invalidates the LAN code',async t=>{
  const dir=dirFor(t)
  const server=await createServer({dir,internetLink:ticket=>ticket})
  t.after(()=>server.close())
  const {token}=await server.local('host.setup',{password})
  const host=(a,p)=>server.local(a,p,token)
  const {link,code,id}=await host('people.invite',{name:'Ирина'})
  await assert.rejects(host('join.link',{ticket:link}))
  await assert.rejects(server.remote('host.login',{},token))
  await assert.rejects(server.remote('state',{},token))
  await assert.rejects(server.remote('join',{password,code}))
  const auth=await server.remote('join.link',{ticket:link})
  assert.equal((await server.remote('state',{},auth.token)).me.id,id)
  await assert.rejects(server.remote('join.link',{ticket:link}),/недействительно/)
  await assert.rejects(host('join',{password,code}),/недействительно/)
  const again=await host('people.code',{id})
  const newer=await host('people.code',{id})
  await assert.rejects(server.remote('join.link',{ticket:again.link}))
  server.revokeLinks()
  await assert.rejects(server.remote('join.link',{ticket:newer.link}))
  const local=await host('people.invite',{name:'Игорь'})
  await host('join',{password,code:local.code})
  await assert.rejects(server.remote('join.link',{ticket:local.link}))
  const revoke=await host('people.invite',{name:'Тест'})
  await host('people.status',{id:revoke.id,status:'delete'})
  await assert.rejects(server.remote('join.link',{ticket:revoke.link}))
})
test('Parse only supported internet routes and exact tickets',()=>{
  const peer={...config,id:'f'.repeat(64)}
  const link=net.invitation(peer,'a'.repeat(64))
  assert.equal(net.parse(link).peer.id,peer.id)
  assert.equal(net.parse(link+'-'),null)
  assert.equal(net.parse('https://some.server'),null)
  assert.throws(()=>net.invitation(peer,'123'))
  for(const address of ['http://example.org','https://user:pass@example.org','https://example.org/data'])assert.throws(()=>net.settings({mode:'relay',address}))
})
async function exercise(t,route,options){
  const dir=dirFor(t)
  const {publicKey,privateKey}=require('node:crypto').generateKeyPairSync('ed25519')
  const release=require('../desktop/release.cjs')
  const raw=randomBytes(800000)
  const file=path.join(dir,'sample.bin')
  fs.writeFileSync(file,raw)
  const envelope=require('../desktop/sign-release.cjs')(raw,'1.4.4',privateKey)
  const updates=release.serve({file,envelope,info:release.parse(envelope,publicKey)})
  let host,server,client,replica,admin
  async function start(){
    server=await createServer({dir,updates,internetLink:ticket=>host?.link(ticket)})
    admin=await server.local(server.initialized()?'host.login':'host.setup',{password})
    host=await net.startHost(route,key,server.remote,options)
    await host.online()
  }
  const main=(action,p)=>server.local(action,p,admin.token)
  t.after(async()=>{replica?.close();await client?.close();await host?.close();await server?.close()})
  await start()
  assert.ok(host.status().ready)
  const {link,id}=await main('people.invite',{name:'Никита',position:'Инженер',prepare:true})
  const {peer,ticket}=net.parse(link)
  assert.ok(!link.includes(password))
  client=net.createClient(peer,options)
  const auth=await client.send('join.link',{ticket})
  assert.equal(auth.pin,server.fingerprint)
  await assert.rejects(client.send('join.link',{ticket}),/недействительно/)
  const {id:task}=await main('tasks.save',{title:'Расчёты',executorId:id,description:'Инструкция '.repeat(400)})
  const send=(a,p)=>client.send(a,p,auth.token)
  replica=createReplica({file:path.join(dir,'employee.sqlite'),send,auto:false})
  await replica.sync()
  assert.equal((await replica.call('state')).me.id,id)
  assert.equal((await replica.call('tasks.get',{id:task})).task.description.length,4399)
  const packageInfo=await send('updates.manifest',{})
  const candidate=await release.download({folder:path.join(dir,'updates'),target:'1.4.4',version:'1.4.3',envelope:packageInfo,key:publicKey,send})
  assert.deepEqual(fs.readFileSync(await release.verifiedFile(candidate,'1.4.3',publicKey)),raw)
  await host.close();host=null
  await server.close();server=null
  await replica.call('tasks.send',{id:task,text:'Сообщение без сети'})
  await replica.call('reports.save',{day:'2026-03-16',updatedAt:0,body:'Итоги работы'})
  await start()
  assert.equal(host.peer().id,peer.id)
  await delay(350)
  await replica.sync()
  assert.equal(replica.status().pending,0)
  assert.equal((await main('tasks.get',{id:task})).messages.at(-1).text,'Сообщение без сети')
  assert.equal((await main('reports.month',{month:'2026-03',userId:id})).days[15].body,'Итоги работы')
}
test('Real QUIC direct link, sync, server reboot and automatic identity reuse',t=>exercise(t,config,{port:47951}))
test('Two real endpoints established via an independent Iroh relay',{skip:!process.env.ORBIT_RELAY_TEST},t=>
  exercise(t,{mode:'relay',address:'https://relay.example.org/'},{relayOverride:'http://127.0.0.1:43340/'}))

test('Automatic encrypted invitation over isolated HyperDHT, full sync and reconnect after reboot',async t=>{
  const DHT=require('../desktop/node_modules/hyperdht')
  const nodes=[],bootstrap=[]
  try{
    for(let i=0;i<5;i++){
      const n=new DHT({port:[0,0],host:'127.0.0.1',bootstrap:[...bootstrap],ephemeral:false,firewalled:false})
      nodes.push(n)
      await n.ready()
      bootstrap.push('127.0.0.1:'+n.address().port)
    }
    await exercise(t,{mode:'auto'},{bootstrap})
  }finally{await Promise.all(nodes.map(n=>n.destroy()))}
})
