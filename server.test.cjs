'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {generateKeyPairSync,sign,randomBytes,createHash}=require('node:crypto')
const {once}=require('node:events')
const {WebSocket}=require('ws')
const {createRelay}=require('./server.cjs')
const hex=()=>randomBytes(32).toString('hex')
test('requires a permitted host, fresh proof and the correct room, isolates clients and expires sessions',async t=>{
 const key=generateKeyPairSync('ed25519')
 const id=key.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex')
 assert.throws(()=>createRelay([]))
 const relay=createRelay([createHash('sha256').update(id).digest('hex')])
 t.after(()=>relay.close())
 relay.http.listen(0,'127.0.0.1')
 await once(relay.http,'listening')
 const url='127.0.0.1:'+relay.http.address().port
 assert.equal((await fetch('http://'+url+'/health')).status,200)
 const hub=hex(),session=hex()
 async function start(){
   const ws=new WebSocket('ws://'+url+'/v1/link')
   const {challenge}=JSON.parse((await once(ws,'message'))[0])
   const input=Buffer.from(['EcoVodProekt/ws/1',challenge,hub,session].join('/'))
   return {ws,send:data=>ws.send(JSON.stringify(data)),proof:{role:'host',hub,session,id,signature:sign(null,input,key.privateKey).toString('hex')}}
 }
 const first=await start()
 first.send(first.proof)
 assert.equal(JSON.parse((await once(first.ws,'message'))[0]).session,session)
 for(const login of [first.proof,{role:'client',hub:hex()},{...first.proof,id:hex()}]){
   const second=await start()
   const close=once(second.ws,'close'),reason=once(second.ws,'message')
   second.send(login)
   const expected=login.role==='host'?1008:4010
   assert.deepEqual(JSON.parse((await reason)[0]),{refused:expected})
   assert.equal((await close)[0],expected)
 }
 const users=await Promise.all(Array.from({length:50},async()=>{
   const p=await start()
   p.send({role:'client',hub})
   assert.equal(JSON.parse((await once(p.ws,'message'))[0]).session,session)
   return p.ws
 }))
 assert.equal(relay.stats().connections,51)
 const data=randomBytes(75);data[16]=1
 users[0].send(data)
 assert.deepEqual((await once(first.ws,'message'))[0],data)
 users[1].send(data)
 assert.equal((await once(users[1],'close'))[0],1008)
 first.ws.send(data)
 assert.deepEqual((await once(users[0],'message'))[0],data)
 assert.equal(relay.stats().pending,0)
 const done=Promise.all(users.filter(x=>x.readyState===1).map(x=>once(x,'close')))
 first.ws.close()
 await done
 assert.equal(relay.stats().hosts,0)
})
