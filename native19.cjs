'use strict'
// Exercise both Windows HTTPS stacks against the public diagnostic endpoint.
// No attempts to authenticate as an employee or change a registered mailbox.
const {strict:assert}=require('node:assert')
const {resolve,join}=require('node:path')
const {randomBytes}=require('node:crypto')
const dir=resolve(process.argv[2]||'.')
const app=resolve(process.argv[3]||'.')
const w=require(join(app,'link-windows.cjs')).createWindowsLink(dir)
const base='https://ecovodproekt-link.ecovpwork.chatgpt.site/v1/'
const signal=AbortSignal.timeout(65000)
async function run(){
 for(const engine of ['windows','user']){
  const fetch=w[engine]
  const time=await fetch(base+'time',{method:'GET',headers:{},signal})
  assert.equal(time.status,200)
  assert.equal((await time.json()).service,'eco15')
  console.log('PASS '+engine+' HTTPS clock')
  await Promise.all([0,1,2].map(async()=>{
    const r=await fetch(base+'diagnostic',{method:'POST',headers:{'content-type':'application/octet-stream','x-eco-check':'v17'},body:Buffer.from('eco17'),signal})
    assert.equal(r.status,200);assert((await r.json()).sent)
  }))
  const denied=await fetch(base+'register',{method:'POST',headers:Object.fromEntries(['hub','public','auth','session','signature','time'].map(k=>['x-eco-'+k,k==='time'?String(Date.now()):randomBytes(k==='signature'?64:32).toString('hex')])),signal})
  assert.equal(denied.status,403);assert.equal(denied.headers.get('content-type'),'application/json')
  console.log('PASS '+engine+' three binary round trips and rejection of an unknown identity')
 }
 assert(w.running())
 w.close()
 assert(!w.running())
}
run().catch(e=>{console.error(e.name,e.message);process.exitCode=1}).finally(()=>w.close())
