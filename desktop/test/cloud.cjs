'use strict'
// Use only a temporary explicitly permitted QA identity. No employee address,
// existing database, production invitations or persistent credentials.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {randomBytes}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'invite-cloud-test-'))
const net=require('../internet.cjs'),{managed}=require('../parallel.cjs')
const {createServer}=require('../../server/index.cjs'),{parseInvitation}=require('../invitations.cjs')
const DHT=require('../node_modules/hyperdht')
const nodes=[],bootstrap=[],clients=[]
let server,listener
async function start(){
 const seed=fs.readFileSync(process.env.ECO_DISPOSABLE_QA_KEY)
 assert.equal(seed.length,32)
 for(let i=0;i<5;i++){
  const n=new DHT({port:[0,0],host:'127.0.0.1',bootstrap:[...bootstrap],ephemeral:false,firewalled:false})
  nodes.push(n);await n.ready();bootstrap.push('127.0.0.1:'+n.address().port)
 }
 server=await createServer({dir,internetLink:t=>net.invitation(listener.peer(),t)})
 listener=await managed({mode:'auto'},seed,server.remote,{enableCloud:true,bootstrap})
 const admin=await server.local('host.setup',{password:randomBytes(18).toString('hex')})
 const host=(a,p)=>server.local(a,p,admin.token)
 for(let i=0;i<90&&!listener.status().cloudReady;i++)await delay(400)
 assert(listener.status().cloudReady,'The registered mailbox did not become available')
 console.log('PASS mailbox registration')
 const login=async i=>{
   const {id}=await host('people.invite',{name:'User '+i,prepare:true,later:true})
   const {link}=await host('people.code',{id})
   assert(link.startsWith('orbita://join/v3/'))
   const {peer,ticket}=net.parse(parseInvitation(link).link)
   const opts=i===1?{bootstrap,grace:12000}:{bootstrap:['127.0.0.1:1'],grace:100}
   const client=net.createClient(peer,opts)
   clients.push(client)
   const state=await client.send('join.link',{ticket,retrySecret:randomBytes(32).toString('hex')})
   const send=(a,p)=>client.send(a,p,state.token)
   assert.equal((await send('state')).me.id,id)
   return {id,send}
 }
 const first=await login(1)
 console.log('PASS direct connection after activation')
 const others=await Promise.all([2,3,4].map(login))
 assert.equal((await first.send('state')).me.id,first.id)
 console.log('PASS first employee active and three simultaneous independent logins through the live HTTPS mailbox')
 const {id}=await host('tasks.save',{title:'TEST',executorId:others[0].id})
 await others[0].send('tasks.send',{id,text:'Demo via HTTPS'})
 assert.equal((await host('tasks.get',{id})).messages.at(-1).text,'Demo via HTTPS')
 console.log('PASS task message arrived')
 const data=randomBytes(440000).toString('base64')
 const back=await Promise.all(others.map(c=>c.send('state',{padding:data})))
 assert.equal(back.length,others.length)
 console.log('PASS multipart encrypted requests')
 await delay(1100)
}
start().catch(e=>{console.error(e.message.slice(0,200),e.code||'');process.exitCode=1}).finally(async()=>{
 await Promise.allSettled(clients.map(c=>c.close()))
 await listener?.close();await server?.close();await Promise.all(nodes.map(n=>n.destroy()))
 fs.rmSync(dir,{recursive:true,force:true})
})
