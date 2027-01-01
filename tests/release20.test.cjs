'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const crypto=require('node:crypto')
const {createServer}=require('../server/index.cjs')
const release=require('../desktop/release.cjs')
const approve=require('../desktop/local-release.cjs')
const temp=t=>{
 const folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'eco20-'))
 t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
 return folder
}
test('Offline signing uses only the approved package and the existing publisher. Mismatches do not publish.',async t=>{
 const folder=temp(t)
 const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519')
 const key=publicKey.export({type:'spki',format:'pem'})
 const passphrase=crypto.randomBytes(24).toString('hex')
 const keyFile=path.join(folder,'key.pem'),passwordFile=path.join(folder,'pw.txt')
 fs.writeFileSync(keyFile,privateKey.export({type:'pkcs8',format:'pem',cipher:'aes-256-cbc',passphrase}),{mode:0o600})
 fs.writeFileSync(passwordFile,passphrase,{mode:0o600})
 const dir=path.join(folder,'distribution')
 fs.mkdirSync(dir)
 const bytes=crypto.randomBytes(1600000)
 fs.writeFileSync(path.join(dir,'EcoUpdate.exe'),bytes)
 const args={folder:dir,version:'1.4.20',keyFile,passwordFile,expected:release.sha(bytes)}
 await assert.rejects(approve({...args,expected:'0'.repeat(64)},key))
 await assert.rejects(approve(args))
 assert(!fs.existsSync(path.join(dir,'release.json')))
 const source=await approve(args,key)
 assert.deepEqual(fs.readdirSync(dir).sort(),['EcoUpdate.exe','release.json'])
 assert(!JSON.stringify(source.envelope).includes(passphrase))
 const provider=release.serve(source)
 const candidate=await release.download({folder:path.join(folder,'client'),envelope:provider.manifest(),key,version:'1.4.19',target:'1.4.20',send:(a,p)=>provider.block(p)})
 assert.equal(candidate.hash,args.expected)
})
test('Every animated avatar lives within its budget. Corrupt and oversized GIFs are rejected.',()=>{
 const {savePhoto}=require('../server/profile.cjs')
 const save=bytes=>{
   const data='data:image/gif;base64,'+bytes.toString('base64')
   savePhoto(()=>({run(){}}),'photo:'+release.sha(data),data)
 }
 for(const [id] of require('../src/pets.json')){
   const bytes=fs.readFileSync(path.join(__dirname,'../public/face-'+id+'.gif'))
   save(bytes)
   assert.throws(()=>save(bytes.subarray(0,-1)))
   bytes.writeUInt16LE(1500,6)
   assert.throws(()=>save(bytes))
 }
})
test('Notice cards escape names and notification text',()=>{
 const html=require('../desktop/toast.cjs').card('<bad>','<img src=x onerror=alert(1)>','tasks')
 assert(!html.includes('<bad>')&&!html.includes('<img'))
 assert(html.includes('&#60;img'))
})
test('Daily reset, new connection baseline and private read status are independent of stored messages',async t=>{
 const server=await createServer({dir:temp(t)})
 t.after(()=>server.close())
 const password='sample-only-123'
 const {token}=await server.local('host.setup',{password})
 const host=(a,p={})=>server.local(a,p,token)
 const {id,code}=await host('people.invite',{name:'Ирина'})
 const join=async code=>{
  const auth=await server.local('join',{code,password})
  return (a,p={})=>server.remote(a,p,auth.token)
 }
 let employee=await join(code)
 await assert.rejects(employee('reports.visibility',{userId:id,hidden:true}))
 await employee('reports.save',{day:'2026-03-05',body:'Документы',updatedAt:0})
 await host('reports.visibility',{userId:id,hidden:true})
 assert.equal((await employee('state')).me.reportHidden,1)
 await host('reports.visibility',{userId:id,hidden:false})
 assert.equal((await employee('state')).me.reportHidden,0)
 assert((await employee('reports.month',{month:'2026-03'})).days.some(d=>d.body==='Документы'))
 const {last:after}=await host('notices.poll')
 const {id:task}=await host('tasks.save',{title:'Сроки',executorId:id})
 const {id:room}=await host('chat.start',{direct:true,members:[id]})
 await host('chat.send',{room,text:'Привет'})
 assert.deepEqual((await host('notices.poll',{after})).items,[])
 const unread=async()=>[(await employee('chat.list'))[0].unread,(await employee('tasks.news'))[0].unread]
 assert.deepEqual(await unread(),[1,1])
 const oldSeen=(await employee('chat.list'))[0].seen
 const next=await host('people.code',{id})
 await new Promise(resolve=>setTimeout(resolve,10))
 employee=await join(next.code)
 assert.deepEqual(await unread(),[0,0])
 assert.deepEqual((await employee('notices.poll',{after})).items,[])
 await host('chat.send',{room,text:'Сегодня'})
 await host('tasks.send',{id:task,text:'Проверить'})
 assert.deepEqual(await unread(),[1,1])
 const original=Date.now
 try{
  Date.now=()=>original()+86400000
  assert.deepEqual(await unread(),[0,0])
  assert.deepEqual((await employee('notices.poll',{after})).items,[])
  assert.equal((await employee('chat.list'))[0].seen,oldSeen)
  assert.equal((await employee('chat.messages',{room})).items.length,2)
 }finally{Date.now=original}
 await host('reports.visibility',{userId:id,hidden:true})
 await host('people.status',{id,status:'archived'})
 assert.equal((await host('state')).people.find(p=>p.id===id).status,'archived')
 assert((await host('reports.month',{userId:id,month:'2026-03'})).days.some(d=>d.body==='Документы'))
})
