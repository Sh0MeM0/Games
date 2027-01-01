'use strict'
const test=require('node:test')
const {strict:assert}=require('node:assert')
const {randomBytes}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')
const DHT=require('../desktop/node_modules/hyperdht')
const cloud=require('../desktop/cloud.cjs')
const {createWindowsLink}=require('../desktop/link-windows.cjs')
const forbidden=async()=>new Response('Network policy',{status:403})
const secret=()=>randomBytes(32)
const until=async condition=>{
 for(let i=0;i<120&&!condition();i++)await pause(15)
 assert(condition())
}

test('Windows background connection survives a network outage and resume without opening any tab or reissuing an invitation',async t=>{
 let active=true,session,attempts=0,browserCalls=0
 const never=async()=>{browserCalls++;return forbidden()}
 const windows=async(url,{headers})=>{
  if(!active)return forbidden()
  if(url.endsWith('/time'))return Response.json({service:'eco15',now:Date.now()})
  if(url.endsWith('/register')){
    attempts++;session=headers['x-eco-session'];return Response.json({ok:true})
  }
  if(url.endsWith('/online'))return Response.json({session,now:Date.now()})
  if(url.endsWith('/poll')){
    await pause(40)
    return active?Response.json({jobs:[]}):forbidden()
  }
  throw Error('Wrong endpoint')
 }
 const h=cloud.host(DHT.keyPair(),secret(),async()=>{},{
  http:forbidden,native:{windows,user:forbidden},browser:never,tab:{active:()=>false,fetch:never}
 })
 t.after(()=>h.close())
 await until(h.ready)
 assert(h.viaWindows());assert(!h.viaTab());assert.equal(browserCalls,0)
 const previous=h.hub
 active=false
 await until(()=>!h.ready()&&!!h.fault())
 assert.match(h.fault(),/LINK_EDGE/)
 assert(!h.viaTab())
 active=true;h.retry()
 await until(h.ready)
 assert.equal(h.hub,previous);assert.equal(attempts,2);assert(h.viaWindows())
})
test('Windows user settings recover a failed system route, authoritative denial remains final',async t=>{
 let fallbackCalls=0
 const other=async()=>{fallbackCalls++;return forbidden()}
 const user=async url=>url.endsWith('time')?Response.json({service:'eco15',now:Date.now()}):Response.json({ok:false},{status:403})
 const h=cloud.host(DHT.keyPair(),secret(),async()=>{},{
   http:forbidden,native:{windows:forbidden,user},browser:other,fallback:other
 })
 t.after(()=>h.close())
 await until(()=>!!h.fault())
 assert.match(h.fault(),/LINK_DENIED/);assert(!h.ready());assert(h.viaWindows());assert.equal(fallbackCalls,0)
})
test('Remote uses Windows automatically when normal requests are refused and never duplicates an encrypted write',async t=>{
 let writes=0,other=0
 const onWindows=async url=>{
   if(url.endsWith('/online'))return Response.json({session:secret().toString('hex'),now:Date.now()})
   writes++;return forbidden()
 }
 const c=cloud.client({cloud:secret().toString('hex'),id:DHT.keyPair().publicKey.toString('hex')},
  {http:forbidden,native:{windows:onWindows,user:async()=>{other++;return forbidden()}}})
 t.after(()=>c.close())
 await assert.rejects(c.send('join.link',{ticket:secret().toString('hex')}),{code:'LINK_EDGE'})
 assert.equal(writes,1);assert.equal(other,0)
})
test('Windows transport does not launch a helper on foreign URLs, wrong methods, credentials or oversize requests',async()=>{
 const w=createWindowsLink()
 const options={signal:AbortSignal.timeout(1000),method:'POST',headers:{}}
 const base='https://ecovodproekt-link.ecovpwork.chatgpt.site/v1/'
 for(const fn of [w.windows,w.user]){
  for(const name of ['https://example.com/v1/register',base+'time',base+'poll?extra',base+'../put',base+'register#link']){
    await assert.rejects(fn(name,options),{code:'LINK_WINDOWS'})
  }
  for(const headers of [{cookie:'value'},{'x-eco-id':'a\nb'},{authorization:'no'}]){
    await assert.rejects(fn(base+'put',{...options,headers}),{code:'LINK_WINDOWS'})
  }
  await assert.rejects(fn(base+'put',{...options,body:Buffer.alloc(524289)}),{code:'LINK_WINDOWS'})
 }
 assert.equal(w.running(),false)
})
