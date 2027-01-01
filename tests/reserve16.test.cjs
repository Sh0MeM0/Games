'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {randomBytes,hkdfSync,createHash}=require('node:crypto')
const {setTimeout:wait}=require('node:timers/promises')
const DHT=require('../desktop/node_modules/hyperdht')
const cloud=require('../desktop/cloud.cjs')
const {route}=require('../desktop/parallel.cjs')
const key=()=>randomBytes(32).toString('hex')
const sha=x=>createHash('sha256').update(x).digest('hex')
const json=(data,status=200)=>Response.json(data,{status})
const pair=k=>DHT.keyPair(Buffer.from(hkdfSync('sha256',k,'','EcoVodProekt/auto/1',32)))
test('HTTPS recovery resolves an existing invitation privately, verifies a real round trip and never passes the probe to the application',async t=>{
 const ticket=key(),locator=cloud.legacyLocator(ticket),k=randomBytes(32),signing=pair(k)
 let hub,session,hints,deliveries=0
 const pending=new Map(),answers=new Map(),violations=[]
 const http=async(url,o)=>{
  const raw=Buffer.concat([Buffer.from(JSON.stringify(o.headers)),o.body||Buffer.alloc(0)]).toString()
  if(raw.includes(ticket)||raw.includes(sha(ticket)))violations.push('secret')
  const h=o.headers,id=h['x-eco-id']
  switch(url.split('/').pop()){
   case 'time':return json({service:'eco15',now:Date.now()})
   case 'register':hub=h['x-eco-hub'];session=h['x-eco-session'];return json({ok:true})
   case 'online':return json({session,now:Date.now()})
   case 'hints':hints=h['x-eco-lookup'];return json({ok:true})
   case 'find':return h['x-eco-locator']===hints?json({hub}):json({},404)
   case 'poll':await wait(5);return json({jobs:[...pending.keys()]})
   case 'put':pending.set(id,o.body);return json({ok:true})
   case 'take':return new Response(pending.get(id),{headers:{'content-type':'application/octet-stream','x-eco-last':'1'}})
   case 'send':pending.delete(id);answers.set(id,o.body);return json({ok:true})
   case 'result':await wait(15);return answers.has(id)?new Response(answers.get(id),{headers:{'content-type':'application/octet-stream','x-eco-last':'1'}}):new Response(null,{status:204})
   case 'done':answers.delete(id);return json({ok:true})
  }
  throw Error('unknown endpoint')
 }
 const options={legacyHints:async()=>[locator],http:async()=>{throw Error('ERR_PROXY_CONNECTION_FAILED')},fallback:http}
 const host=cloud.host(signing,k,async(a,p)=>{deliveries++;assert.equal(a,'join.link');assert.equal(p.ticket,ticket);return {accepted:true}},options)
 t.after(()=>host.close())
 for(let i=0;i<50&&!host.ready();i++)await wait(10)
 assert(host.ready());assert(await host.check());assert.equal(deliveries,0)
 const peer={id:signing.publicKey.toString('hex')}
 const c=cloud.client(peer,{http,locator})
 t.after(()=>c.close())
 assert.deepEqual(await c.send('join.link',{ticket}),{accepted:true})
 assert.equal(peer.cloud,hub);assert.equal(deliveries,1)
 assert.deepEqual(violations,[])
})
test('Legacy link that cannot resolve reports a specific cause and does not send an invitation',async t=>{
 const peer={id:pair(randomBytes(32)).publicKey.toString('hex')}
 const client=cloud.client(peer,{locator:key(),http:async()=>json({},404)})
 const direct={ready:async()=>{throw Error('busy')},close:async()=>{}}
 const c=route(()=>direct,()=>client,30)
 t.after(()=>c.close())
 await assert.rejects(c.send('join.link'),{code:'LINK_OLD',connectionFailure:true})
})
test('Do not report ready on a public time response alone. A denied registration has a safe diagnostic.',async t=>{
 const k=randomBytes(32)
 let log
 const h=cloud.host(pair(k),k,async()=>{},{
  http:async url=>url.endsWith('time')?json({service:'eco15',now:Date.now()}):json({},403),
  report:(_,e)=>{log=e.code}
 })
 t.after(()=>h.close())
 await wait(50)
 assert(!h.ready());assert.equal(log,'LINK_DENIED');assert.match(h.fault(),/LINK_DENIED/)
})
test('Once a direct RPC drops, the next attempt prefers HTTPS. Never replays the failed write.',async t=>{
 let direct=0,backup=0
 const c=route(()=>({ready:async()=>{},send:async()=>{direct++;throw Object.assign(Error('drop'),{connectionFailure:true})},close:async()=>{}}),
 ()=>({ready:async()=>{},send:async()=>++backup,close:async()=>{}}),5)
 t.after(()=>c.close())
 await assert.rejects(c.send('tasks.save'),/drop/)
 assert.equal(backup,0);assert.equal(await c.send('state'),1);assert.equal(direct,1)
})
test('A stalled preferred backup cannot suppress the timer for the healthy direct socket',async()=>{
 const c=route(()=>({ready:async()=>{},send:async()=>true,close:async()=>{}}),
 ()=>({ready:()=>new Promise(()=>{}),send:async()=>false,close:async()=>{}}),10,true)
 try{assert(await c.send('state'))}finally{await c.close()}
})
