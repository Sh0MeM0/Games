// Disposable Windows runner only. Exercise the shipping ASAR and its sandboxed
// Chromium network page. No employee database or organization credentials.
const {app}=require('electron')
const {strict:assert}=require('node:assert')
const {join}=require('node:path')
const {writeFileSync}=require('node:fs')
const {randomBytes}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')
if(process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.platform!=='win32')throw Error('CI only')
const path=join(process.resourcesPath,'distribution-test.asar','desktop')
const result=join(process.resourcesPath,'test-result.txt')
const origin='https://ecovodproekt-link.ecovpwork.chatgpt.site/v1/'
let step='initialization'
function finish(s,code){writeFileSync(result,s);app.exit(code)}
setTimeout(()=>finish('timeout '+step,1),70000)
app.whenReady().then(async()=>{
 const {browserFetch,close}=require(join(path,'link-browser.cjs'))
 const cloud=require(join(path,'cloud.cjs'))
 const dht=require(join(path,'node_modules','hyperdht'))
 step='public clock'
 const signal=AbortSignal.timeout(32000)
 const clock=await browserFetch(origin+'time',{method:'GET',headers:{},signal})
 assert.equal(clock.status,200);assert.equal((await clock.json()).service,'eco15')
 step='send and receive'
 const sent=await browserFetch(origin+'diagnostic',{method:'POST',headers:{'content-type':'application/octet-stream','x-eco-check':'v17'},body:Buffer.from('eco17'),signal})
 assert.equal(sent.status,200);assert.equal((await sent.json()).sent,true)
 step='isolated session'
 const h=cloud.host(dht.keyPair(),randomBytes(32),async()=>{},{
   http:async()=>new Response('test access refusal',{status:403}),browser:browserFetch
 })
 for(let i=0;i<100&&!h.fault();i++)await pause(200)
 assert.match(h.fault(),/LINK_DENIED/);assert(!h.ready());assert(h.viaBrowser())
 h.close();close()
 step='native fallback'
 const native=require(join(path,'link-windows.cjs'))
 let attempted=false
 const blocked=async()=>new Response('Access denied',{status:403})
 const never=async()=>{attempted=true;throw Error('unnecessary browser')}
 const hidden=cloud.host(dht.keyPair(),randomBytes(32),async()=>{},{
   http:blocked,native,browser:never,fallback:never
 })
 try{
   for(let i=0;i<150&&!hidden.fault();i++)await pause(150)
   assert.match(hidden.fault(),/LINK_DENIED/)
   assert(hidden.viaWindows());assert(!hidden.ready());assert(!attempted)
   assert.equal(require('electron').BrowserWindow.getAllWindows().length,0)
 }finally{hidden.close();native.close()}
 step='signed Windows WebSocket handshake'
 const socket=require(join(path,'link-server.cjs'))
 assert.equal(socket.endpoint(),'wss://ecovodproekt-link.onrender.com/v1/link')
 const probe=socket.host(dht.keyPair(),randomBytes(32).toString('hex'),async()=>{throw Error('Unexpected request')})
 try{
   for(let i=0;i<120&&!probe.fault();i++)await pause(180)
   assert.match(probe.fault(),/LINK_WS_DENIED/)
   assert(!probe.ready())
   assert.equal(require('electron').BrowserWindow.getAllWindows().length,0)
 }finally{probe.close()}
 finish('PASS Windows WSS relay reached, unknown host denied. PASS Windows background after HTTP 403, no browser or window. PASS Windows embedded browser clock, binary round trip and authorization check after HTTP 403',0)
}).catch(e=>finish('Failed '+step+' '+e.name+' '+String(e.message).slice(0,110),1))
