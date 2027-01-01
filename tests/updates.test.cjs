'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {generateKeyPairSync,randomBytes}=require('node:crypto')
const {DatabaseSync}=require('node:sqlite')
const {installed,serve,newer,parse,verifiedFile,download}=require('../desktop/release.cjs')
const {clientUpdates}=require('../desktop/updates.cjs')
const sign=require('../desktop/sign-release.cjs')
const {createServer}=require('../server/index.cjs')
const {createReplica}=require('../desktop/replica.cjs')
const {request}=require('../desktop/transport.cjs')
const {protectUpgrade}=require('../desktop/storage.cjs')
const {publicKey:key,privateKey}=generateKeyPairSync('ed25519')
const version='1.4.11',target='1.4.12'
async function settled(up,phase='ready'){
 for(let i=0;i<400&&up.state().phase==='downloading';i++)await new Promise(r=>setTimeout(r,15))
 assert.equal(up.state().phase,phase)
}
function fixture(t){
 const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'eco-upgrade-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const data=path.join(root,'data'),folder=path.join(root,'updates')
 fs.mkdirSync(data)
 function release(v,bytes){
   const dir=path.join(root,v)
   fs.mkdirSync(dir)
   fs.writeFileSync(path.join(dir,'EcoUpdate.exe'),bytes)
   fs.writeFileSync(path.join(dir,'release.json'),JSON.stringify(sign(bytes,v,privateKey)))
   return installed(dir,v,key)
 }
 const bytes=randomBytes(2400000)
 const source=release(target,bytes)
 const server=serve(source)
 const inputs={folder,target,version,envelope:source.envelope,key,send:(_,p)=>server.block(p)}
 return {root,folder,data,bytes,source,server,release,inputs}
}
test('Only a signed newer Windows build is accepted. Corruption, replacement, rollback and out-of-range reads fail',async t=>{
 const {source,server,inputs}=fixture(t)
 assert(newer(target,version))
 for(const v of [version,'1.4.1','1.5.0-beta','../2.0.0','01.5.0',null])assert(!newer(v,version))
 assert.throws(()=>parse(source.envelope))
 assert.throws(()=>parse({...source.envelope,body:source.envelope.body.replace(target,'2.1.1')},key))
 await assert.rejects(server.block({hash:source.info.hash,index:-1}))
 await assert.rejects(download({...inputs,version:target}))
 await assert.rejects(download({...inputs,send:async()=>Buffer.from('bad').toString('base64')}))
 const candidate=await download(inputs)
 const exe=await verifiedFile(candidate,version,key)
 fs.writeFileSync(exe,Buffer.alloc(source.info.size))
 await assert.rejects(verifiedFile(candidate,version,key))
 fs.writeFileSync(source.file,Buffer.alloc(source.info.size))
 await assert.rejects(server.block({hash:source.info.hash,index:0}))
})
test('Interrupted download survives process restart, reuses local blocks and only refetches missing or damaged blocks',async t=>{
 const {source,inputs,release,bytes}=fixture(t)
 const sent=[]
 const send=async(a,p)=>{
  sent.push(p.index)
  if(p.index===2)throw Error('offline')
  return inputs.send(a,p)
 }
 assert(source.info.blocks.length>2)
 await assert.rejects(download({...inputs,send}),/offline/)
 assert.deepEqual(sent,[0,1,2])
 const staged=path.join(inputs.folder,source.info.hash,'EcoUpdate.exe')
 const fd=fs.openSync(staged,'r+')
 fs.writeSync(fd,Buffer.from([bytes[0]^255]),0,1,0);fs.closeSync(fd)
 const received=[]
 const candidate=await download({...inputs,send:async(a,p)=>{received.push(p.index);return inputs.send(a,p)}})
 assert.equal(received[0],0);assert(!received.includes(1))
 assert.deepEqual(fs.readFileSync(await verifiedFile(candidate,version,key)),bytes)
 fs.unlinkSync(staged)
 const base=release(version,bytes)
 await download({...inputs,source:base,send:()=>assert.fail('downloaded identical bytes')})
})
test('TLS: only authorised clients can update. Offline work reaches host before backup. No launch with conflict, damaged backup or failed sync',async t=>{
 const {root,folder,data,server:updates,bytes}=fixture(t)
 const port=47991,password='test-password'
 let server,replica,auth,token,progress,processUpdate
 const host=(a,p)=>server.local(a,p,token)
 async function start(){
  server=await createServer({dir:path.join(root,'office'),port,updates})
  await server.start()
  token=(await server.local(server.initialized()?'host.login':'host.setup',{password})).token
 }
 t.after(async()=>{replica?.close();await server?.close()})
 await start()
 const endpoint={ip:'127.0.0.1',pin:server.fingerprint}
 await assert.rejects(request(endpoint,'updates.manifest',{},port))
 const pending=await request(endpoint,'join',{name:'Заявка',password},port)
 await assert.rejects(request({...endpoint,...pending},'updates.manifest',{},port))
 const {code,id}=await host('people.invite',{name:'Тест'})
 auth={...endpoint,...await request(endpoint,'join',{password,code},port)}
 await host('people.access',{id,access:{manageRights:false,invite:false,assign:false,createTasks:true,scope:'all'}})
 let manifests=0
 const send=(a,p)=>{if(a==='updates.manifest')manifests++;return request(auth,a,p,port)}
 const file=path.join(data,'employee-aabb.sqlite')
 await protectUpgrade(root,data,version)
 fs.writeFileSync(path.join(root,'client.json'),'{"protected":"sample"}')
 const open=()=>createReplica({file,auto:false,send,onRelease:v=>{if(processUpdate)progress=processUpdate.observe(v)}})
 replica=open()
 await replica.sync()
 await server.close();server=null
 await assert.rejects(replica.sync())
 await replica.call('tasks.save',{title:'Офлайн',executorId:id})
 replica.close();replica=open()
 const state={conflicts:0}
 const errors=[]
 const config={key,folder,version,send,status:()=>({...replica.status(),...state}),retryMs:0,report:a=>errors.push(a)}
 processUpdate=clientUpdates(config)
 await start()
 await replica.sync();await progress
 assert.deepEqual(processUpdate.state(),{phase:'available',target})
 assert.equal(manifests,0)
 assert(!processUpdate.canApply())
 assert(processUpdate.request(target))
 await settled(processUpdate)
 assert.equal(manifests,1)
 assert.equal((await host('tasks.list'))[0].title,'Офлайн')
 let runs=0
 const apply=()=>processUpdate.install({root,data,launch:async file=>{
  assert.deepEqual(fs.readFileSync(file),bytes)
  runs++
 }})
 for(const blocked of [{conflicts:1},{pending:1},{online:false},{revoked:true}]){
  Object.assign(state,blocked);assert.equal(await apply(),false)
  for(const k of Object.keys(blocked))delete state[k]
 }
 const bad=path.join(data,'employee-dead.sqlite')
 fs.writeFileSync(bad,'damaged')
 assert.equal(await apply(),false);assert.equal(runs,0)
 assert.deepEqual(errors,['update'])
 fs.unlinkSync(bad)
 await replica.sync();await progress
 assert.equal(await apply(),true)
 assert.equal(runs,1)
 assert.equal(JSON.parse(fs.readFileSync(path.join(data,'.last-version'))).version,version)
 const backups=path.join(data,'backups')
 const dir=path.join(backups,fs.readdirSync(backups).find(p=>fs.existsSync(path.join(backups,p,'verified.json'))))
 assert.equal(fs.readFileSync(path.join(dir,'client.json'),'utf8'),'{"protected":"sample"}')
 const snapshot=new DatabaseSync(path.join(dir,'employee-aabb.sqlite'),{readOnly:true})
 assert.match(snapshot.prepare('SELECT data FROM tasks LIMIT 1').get().data,/Офлайн/)
 snapshot.close()
 processUpdate.close()
 assert(!processUpdate.canApply())
 await send('logout',{})
 await assert.rejects(send('updates.manifest',{}))
})
test('Same, older or pre-updater host does not trigger a download or force a downgrade',async()=>{
 const up=clientUpdates({version,status:()=>({online:true}),report:()=>assert.fail(),send:()=>assert.fail()})
 for(const v of [version,'1.4.2',undefined]){
   await up.observe(v)
   assert(!up.canApply())
   assert.equal(up.state().phase,v?'current':'legacy')
 }
})
test('Consent is version-specific. Reconnect resumes an accepted download once. An unseen or replaced offer cannot launch',async t=>{
 const {root,folder,data,server}=fixture(t)
 const notified=[],blocks=[],errors=[]
 let online=true,manifests=0,interrupt=true
 const up=clientUpdates({folder,version,key,status:()=>({online}),report:(_,e)=>errors.push(e.message),
   notify:v=>notified.push(v),retryMs:0, send:async(a,p)=>{
    if(a==='updates.manifest'){manifests++;return server.manifest()}
    blocks.push(p.index)
    if(interrupt&&p.index===1){interrupt=false;throw Error('offline')}
    return server.block(p)
   }})
 const attempt=()=>up.install({root,data,launch:()=>assert.fail()})
 await up.observe(target)
 await up.observe(target)
 assert.deepEqual(notified,[target])
 assert(!up.request('1.4.99'))
 online=false
 assert(!up.request(target))
 assert(!await attempt())
 assert.equal(manifests,0)
 online=true
 assert(up.request(target))
 assert(up.request(target))
 await settled(up,'retry')
 assert.equal(manifests,1)
 assert.deepEqual(blocks,[0,1])
 assert.deepEqual(errors,['offline'])
 await up.observe(target)
 await settled(up)
 assert.equal(manifests,2)
 assert.equal(blocks.filter(i=>i===0).length,1)
 assert(up.canApply())
 await up.observe('1.4.13')
 assert(!up.request(target))
 assert(!up.canApply())
 assert(!await attempt())
 assert.deepEqual(notified,[target,'1.4.13'])
 assert.equal(manifests,2)
 up.close()
})
