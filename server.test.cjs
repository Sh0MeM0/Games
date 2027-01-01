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
 const health=await fetch('http://'+url+'/health')
 assert.equal(health.status,200)
 assert.deepEqual(await health.json(),{service:'ecovodproekt-relay',protocol:1,version:require('./package.json').version})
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

test('large uploads wait their turn, short traffic continues, interruption frees every buffer', {timeout:14000},async t=>{
 const key=generateKeyPairSync('ed25519')
 const id=key.publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex')
 const relay=createRelay([createHash('sha256').update(id).digest('hex')])
 t.after(()=>relay.close())
 relay.http.listen(0,'127.0.0.1')
 await once(relay.http,'listening')
 const url='ws://127.0.0.1:'+relay.http.address().port+'/v1/link',hub=hex(),session=hex()
 async function login(host=false){
   const ws=new WebSocket(url)
   const {challenge}=JSON.parse((await once(ws,'message'))[0])
   const input=Buffer.from(['EcoVodProekt/ws/1',challenge,hub,session].join('/'))
   ws.send(JSON.stringify(host?{role:'host',hub,session,id,signature:sign(null,input,key.privateKey).toString('hex')}:{role:'client',hub}))
   assert.equal(JSON.parse((await once(ws,'message'))[0]).session,session)
   return ws
 }
 const host=await login(true)
 const [a,b,c,d,e]=await Promise.all(Array.from({length:5},()=>login()))
 const input=[]
 host.on('message',(buf,binary)=>{if(binary)input.push(buf)})
 const frame=(num,last=true,length=32)=>{
   const data=Buffer.alloc(length+17,num)
   data[16]=Number(last)
   return data
 }
 async function wait(fn){
   for(let i=0;i<200;i++){
     if(fn())return
     await new Promise(resolve=>setTimeout(resolve,15))
   }
   assert.fail('Unexpected state: '+JSON.stringify(relay.stats()))
 }
 // Neither an interrupted file nor the first part of the waiting file may
 // reach the host. A small message should be answered while both slots are busy.
 a.send(frame(1,false,262144))
 b.send(frame(2,true,100000))
 await wait(()=>input.length===1&&relay.stats().held>0)
 c.send(frame(3,false,262144))
 c.send(frame(3))
 await wait(()=>relay.stats().waiting===1)
 d.send(frame(4))
 await wait(()=>input.length===2)
 assert.deepEqual(input.map(x=>x[0]),[2,4])
 const small=once(d,'message')
 host.send(frame(4))
 assert.deepEqual((await small)[0],frame(4))
 a.terminate()
 await wait(()=>input.length===4)
 assert.deepEqual(input.slice(2),[frame(3,false,262144),frame(3)])
 const receipts=Promise.all([once(b,'message'),once(c,'message')])
 host.send(frame(2))
 host.send(frame(3))
 await receipts
 await wait(()=>relay.stats().pending===0&&relay.stats().held===0&&relay.stats().waiting===0)
 // The primary can also go away while an entire group is uploading.
 for(const [i,s] of [b,c,d,e].entries())s.send(frame(10+i,false,262144))
 await wait(()=>relay.stats().waiting===2)
 host.terminate()
 await wait(()=>relay.stats().connections===0&&relay.stats().pending===0&&relay.stats().held===0&&relay.stats().queued===0)
})
