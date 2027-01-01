'use strict'
// An isolated Windows runner uses its installed browser and a temporary
// profile. No employee credentials. Fail CI on a broken localhost handoff.
const assert=require('node:assert/strict')
const {setTimeout:pause}=require('node:timers/promises')
const {resolve,join}=require('node:path')
const {randomBytes}=require('node:crypto')
const {chromium}=require('playwright-core')
const dir=resolve('transport/app/desktop')
const tab=require(join(dir,'link-tab.cjs')).createTab()
const cloud=require(join(dir,'cloud.cjs'))
const dht=require(join(dir,'node_modules/hyperdht'))
const origin='https://ecovodproekt-link.ecovpwork.chatgpt.site'
const controller=new AbortController()
const {signal}=controller
async function run(){
 const browser=await chromium.launch({channel:'msedge',headless:true})
 let host
 try{
   const context=await browser.newContext()
   const page=await context.newPage()
   // The user accepts the site's local network prompt. Scope the test
   // permission to this disposable browser context and this origin only.
   await context.grantPermissions(['local-network-access'],{origin})
   page.on('requestfailed',r=>console.log('Request failed',new URL(r.url()).pathname,r.failure()?.errorText))
   page.on('response',r=>{if(r.status()>=400)console.log('Status',new URL(r.url()).pathname,r.status())})
   page.on('pageerror',e=>console.log('Page error',e.name))
   const blocked=async()=>new Response('Forbidden',{status:403})
   host=cloud.host(dht.keyPair(),randomBytes(32),async()=>{},{tab,http:blocked,browser:blocked,fallback:blocked})
   await pause(250)
   assert.match(host.fault(),/LINK_EDGE/)
   await tab.start(async url=>{
     assert.equal(new URL(url).origin,origin)
     try{await page.goto(url,{waitUntil:'domcontentloaded'})}catch{throw Error('Browser navigation failed')}
   },()=>host.retry(),()=>({role:'host',denied:/LINK_DENIED/.test(host.fault())}))
   for(let i=0;i<120&&!tab.active();i++)await pause(150)
   if(!tab.active())throw Error('Loopback not connected. '+await page.locator('#stage').textContent({timeout:2000}))
   assert.equal(new URL(page.url()).hash,'')
   const response=await tab.fetch(origin+'/v1/diagnostic',{method:'POST',headers:{'content-type':'application/octet-stream','x-eco-check':'v17'},body:Buffer.from('eco17'),signal:AbortSignal.timeout(20000)})
   assert((await response.json()).sent)
   for(let i=0;i<100&&!/LINK_DENIED/.test(host.fault());i++)await pause(160)
   assert.match(host.fault(),/LINK_DENIED/)
   assert(host.viaTab()&&!host.ready())
   console.log('PASS Windows system browser after 403, loopback and public HTTPS binary reply. Unknown host denied.')
 }finally{controller.abort();host?.close();tab.close();await browser.close()}
}
run().catch(e=>{console.error(e.name,String(e.message).replace(/#\d+\.[0-9a-f]{64}/g,'').slice(0,200));process.exitCode=1})
