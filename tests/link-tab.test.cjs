'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomBytes}=require('node:crypto')
const {createTab}=require('../desktop/link-tab.cjs')
const origin='https://ecovodproekt-link.ecovpwork.chatgpt.site'
test('External tab requires loopback, trusted origin and temporary session. Limits traffic to the encrypted relay.',async t=>{
 const tab=createTab()
 t.after(()=>tab.close())
 let url,hits=0
 await tab.start(async value=>{url=new URL(value)},()=>hits++)
 const [port,token]=url.hash.slice(1).split('.')
 const local='http://127.0.0.1:'+port+'/eco18/'
 const post=(path,data,extra={})=>fetch(local+path,{method:'POST',headers:{origin,'x-eco-tab':token,'content-type':'application/json',...extra},body:data&&JSON.stringify(data)})
 assert.equal(url.origin,origin)
 assert.equal(url.search,'')
 assert.equal((await post('next',null,{origin:'https://example.com'})).status,403)
 assert.equal((await post('next',null,{'x-eco-tab':'incorrect'})).status,403)
 assert.equal((await post('unknown')).status,403)
 assert(!tab.active())
 const r=await post('next')
 assert.equal(r.status,200);assert.equal(hits,1)
 assert.equal((await r.json()).ready,false)
 const opts={method:'POST',headers:{},signal:AbortSignal.timeout(2000)}
 await assert.rejects(tab.fetch('https://example.com/v1/send',opts))
 await assert.rejects(tab.fetch(origin+'/v1/unknown',opts))
 await assert.rejects(tab.fetch(origin+'/v1/put',{...opts,headers:{cookie:'denied'}}))
 await assert.rejects(tab.fetch(origin+'/v1/put',{...opts,body:Buffer.alloc(524289)}))
 const bytes=randomBytes(524288)
 const wait=tab.fetch(origin+'/v1/send',{...opts,body:bytes})
 const {job}=await (await post('next')).json()
 assert.deepEqual(Buffer.from(job.body,'base64'),bytes)
 assert.equal(job.action,'send')
 await post('result',{id:job.id,status:200,body:job.body,type:'application/octet-stream',last:true})
 const response=await wait
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes)
 assert.equal(response.headers.get('x-eco-last'),'1')
 const pending=tab.fetch(origin+'/v1/poll',opts)
 const rejected=assert.rejects(pending,/Вкладка/)
 tab.close()
 await rejected
 assert(!tab.active())
})
