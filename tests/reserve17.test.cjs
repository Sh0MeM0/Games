'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {randomBytes}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')
const DHT=require('../desktop/node_modules/hyperdht')
const cloud=require('../desktop/cloud.cjs')
const {permitted,browserFetch}=require('../desktop/link-browser.cjs')
const api='https://ecovodproekt-link.ecovpwork.chatgpt.site'
test('The relay browser accepts only exact HTTPS service URLs and supported requests',async()=>{
 for(const url of [api+'/connection',api+'/v1/time',api+'/v1/register',api+'/v1/put'])assert(permitted(url))
 for(const url of ['http://example.org','file:///c:/test',api+'/connection#x',api+'/v1/time?private=1',api+'/v1/../secret',api+'.example.org/v1/time',api+'/check',api+'/v1/another']){
  assert(!permitted(url))
  await assert.rejects(browserFetch(url,{method:'POST'}))
 }
 await assert.rejects(browserFetch(api+'/v1/time',{method:'POST'}))
})
test('HTTP 403 on time falls back to browser, registered session checked before ready',async t=>{
 const seen=[]
 const http=async url=>{seen.push('first:'+url.split('/').pop());return new Response('Forbidden',{status:403})}
 let session
 const browser=async(url,o)=>{
  const action=url.split('/').pop()
  seen.push('web:'+action)
  if(action==='time'){assert(!o.headers['content-type']);return Response.json({service:'eco15',now:Date.now()})}
  if(action==='register'){session=o.headers['x-eco-session'];return Response.json({ok:true})}
  if(action==='online')return Response.json({session})
  await pause(20);return Response.json({jobs:[]})
 }
 const h=cloud.host(DHT.keyPair(),randomBytes(32),async()=>{}, {http,browser})
 t.after(()=>h.close())
 for(let i=0;i<80&&!h.ready();i++)await pause(10)
 assert(h.ready());assert(h.viaBrowser())
 assert.deepEqual(seen.slice(0,4),['first:time','web:time','web:register','web:online'])
})
test('Service registration denial is final, even with browser and alternate transports',async t=>{
 let requests=0
 const http=async url=>url.endsWith('time')?Response.json({service:'eco15',now:Date.now()}):Response.json({ok:false},{status:403})
 const extra=async()=>{requests++;throw Error('unexpected')}
 const h=cloud.host(DHT.keyPair(),randomBytes(32),async()=>{}, {http,browser:extra,fallback:extra})
 t.after(()=>h.close())
 for(let i=0;i<50&&!h.fault();i++)await pause(10)
 assert(!h.ready());assert.match(h.fault(),/LINK_DENIED.*регистрация/);assert.equal(requests,0)
})
test('Do not repeat encrypted packets when a write is refused. No ticket in the network error.',async t=>{
 const ticket=randomBytes(32).toString('hex')
 const calls=[]
 const http=async(url,o)=>{
  calls.push(url.split('/').pop())
  if(url.endsWith('online'))return Response.json({now:Date.now(),session:randomBytes(32).toString('hex')})
  assert(!o.body.includes(ticket))
  return new Response('Forbidden',{status:403})
 }
 const c=cloud.client({cloud:randomBytes(32).toString('hex'),id:DHT.keyPair().publicKey.toString('hex')},{http,browser:http,fallback:http})
 t.after(()=>c.close())
 await assert.rejects(c.send('join.link',{ticket}),e=>e.code==='LINK_EDGE'&&e.message.includes('передача')&&!e.message.includes(ticket))
 assert.deepEqual(calls,['online','put'])
})
