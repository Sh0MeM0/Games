'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {randomBytes}=require('node:crypto')
const fs=require('node:fs'),path=require('node:path')
const {createServer}=require('../server/index.cjs')
const net=require('../desktop/internet.cjs'),join=require('../desktop/join.cjs')
const key=()=>randomBytes(32).toString('hex')
const temp=t=>{
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'eco-ack-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 return dir
}
test('Distinct card links. Lost reply recovers only on the originating device, even across a server restart',async t=>{
 const dir=temp(t),peer={mode:'auto',id:key()}
 const start=()=>createServer({dir,internetLink:ticket=>net.invitation(peer,ticket)})
 let s=await start()
 t.after(()=>s.close())
 let admin=await s.local('host.setup',{password:key()})
 const host=(a,p)=>s.local(a,p,admin.token)
 const card=async name=>{
   const {id}=await host('people.invite',{name,prepare:true,later:true})
   const {link}=await host('people.code',{id})
   return {id,link,ticket:net.parse(link).ticket,retrySecret:key()}
 }
 const [a,b]=await Promise.all([card('Алла'),card('Белла')])
 assert.equal(a.link.slice(0,100),b.link.slice(0,100))
 assert.notEqual(net.reference(a.link),net.reference(b.link))
 assert(net.invitePage(b.link,'Белла').includes(net.reference(b.link)))
 assert(!net.invitePage(b.link,'<script>bad()</script>').includes('<script>'))
 const accept=({ticket,retrySecret})=>s.remote('join.link',{ticket,retrySecret})
 const [one,two]=await Promise.all([accept(a),accept(b)])
 await s.close();s=await start()
 admin=await s.local('host.login',{})
 await assert.rejects(accept({...b,retrySecret:key()}),/недействительно/)
 await assert.rejects(accept({...b,retrySecret:undefined}),/недействительно/)
 assert.deepEqual(await accept(b),two)
 assert.equal((await s.remote('state',{},two.token)).me.id,b.id)
 await host('people.code',{id:b.id})
 await assert.rejects(accept(b),/недействительно/)
 assert.deepEqual(await accept(a),one)
 await s.remote('logout',{},one.token)
 await assert.rejects(accept(a),/недействительно/)
 const c=await card('Вера')
 await accept(c)
 s.revokeLinks()
 await assert.rejects(accept(c),/недействительно/)
 const d=await card('Дима')
 await accept(d)
 const now=Date.now
 try{Date.now=()=>now()+901000;await assert.rejects(accept(d),/недействительно/)}
 finally{Date.now=now}
})
test('Busy connection starts fresh after cooldown, same protected retry secret, no automatic retry on rejection',async t=>{
 const file=path.join(temp(t),'join.json')
 const store={encryptStringAsync:async s=>Buffer.from(s.split('').reverse().join('')),decryptStringAsync:async b=>({result:b.toString().split('').reverse().join('')})}
 const link=net.invitation({mode:'auto',id:key()},key())
 const secret=await join.retrySecret(file,link,store)
 assert.equal(await join.retrySecret(file,link,store),secret)
 assert(!fs.readFileSync(file,'utf8').includes(secret))
 assert(!fs.readFileSync(file,'utf8').includes(link))
 assert.notEqual(await join.retrySecret(file,link+'a',store),secret)
 let opens=0,closes=0
 const signal=new AbortController().signal
 const create=()=>{opens++;return {close:async()=>{closes++},async send(action,p){
   assert.equal(p.retrySecret,secret)
   if(opens===1)throw Object.assign(Error('later'),{connectionFailure:true,busy:true})
   if(opens>2)throw Error('Приглашение недействительно')
   return {token:key(),pin:'ok'}
 }}}
 const sleep=async ms=>assert(ms>=20000)
 const options={secret,ticket:key(),signal,create,sleep}
 const {remote}=await join.connect(options)
 assert.equal(closes,1)
 await remote.close()
 await assert.rejects(join.connect(options),/недействительно/)
 assert.equal(opens,3);assert.equal(closes,3)
})
test('Aborting the wait does not send the ticket a second time',async()=>{
 const controller=new AbortController()
 let n=0
 const create=()=>({close:async()=>{},async send(){n++;throw Object.assign(Error('later'),{connectionFailure:true})}})
 const notify=state=>{if(state.seconds)controller.abort()}
 await assert.rejects(join.connect({secret:key(),ticket:key(),signal:controller.signal,create,notify}),/отменено/)
 assert.equal(n,1)
})
test('Race authenticated routes without duplicating an RPC or switching routes on an application rejection',async()=>{
 const {route}=require('../desktop/parallel.cjs')
 const events=[]
 let finish
 const one=()=>({ready:()=>new Promise(resolve=>{finish=resolve}),send:async()=>events.push('unexpected'),close:async()=>events.push('closed')})
 const two=()=>({ready:async()=>{},send:async action=>{events.push(action);if(action==='reject')throw Error('Rejected')},close:async()=>{}})
 const client=route(one,two,1)
 await Promise.all(['join.link','state'].map(a=>client.send(a)))
 await assert.rejects(client.send('reject'),/Rejected/)
 finish()
 await new Promise(resolve=>setImmediate(resolve))
 await client.close()
 assert.deepEqual(events.sort(),['closed','join.link','reject','state'])
})
test('Keep the first employee online when enabling the second path. Second joins over local Iroh relay with UDP discovery unavailable',{skip:!process.env.ORBIT_RELAY_TEST},async t=>{
 const DHT=require('../desktop/node_modules/hyperdht')
 const {managed}=require('../desktop/parallel.cjs')
 const bootstrap=[],nodes=[],dir=temp(t)
 let listener,server,one,two
 t.after(async()=>{
   await Promise.allSettled([one?.close(),two?.close()])
   await listener?.close();await server?.close()
   await Promise.all(nodes.map(n=>n.destroy()))
 })
 for(let i=0;i<5;i++){
  const n=new DHT({port:[0,0],host:'127.0.0.1',bootstrap:[...bootstrap],ephemeral:false,firewalled:false})
  nodes.push(n);await n.ready();bootstrap.push('127.0.0.1:'+n.address().port)
 }
 const wait=async ready=>{
   for(let i=0;i<140;i++){if(ready())return;await new Promise(r=>setTimeout(r,200))}
   assert.fail('listener timeout')
 }
 const relayOverride='http://127.0.0.1:43340/'
 server=await createServer({dir,internetLink:ticket=>net.invitation(listener.peer(),ticket)})
 const admin=await server.local('host.setup',{password:key()})
 listener=await managed({mode:'auto'},randomBytes(32),server.remote,{bootstrap,relayOverride})
 await wait(()=>listener.status().primaryReady)
 const invite=async name=>{
   const {id}=await server.local('people.invite',{name,prepare:true,later:true},admin.token)
   const {link}=await server.local('people.code',{id},admin.token)
   return {...net.parse(link),id}
 }
 const a=await invite('А')
 one=net.createClient(a.peer,{bootstrap})
 const user=await one.send('join.link',{ticket:a.ticket})
 await listener.replace('https://relay.example.org')
 await wait(()=>listener.status().backupReady)
 assert.equal((await one.send('state',{},user.token)).me.id,a.id)
 const b=await invite('Б')
 assert.equal(b.peer.id,a.peer.id)
 assert.equal(b.peer.backup.mode,'relay')
 const options={bootstrap:['127.0.0.1:1'],relayOverride,connectTimeout:1200,grace:20}
 const result=await join.connect({...b,secret:key(),signal:new AbortController().signal,create:peer=>net.createClient(peer,options)})
 two=result.remote
 assert.equal((await two.send('state',{},result.auth.token)).me.id,b.id)
 assert.equal((await one.send('state',{},user.token)).me.id,a.id)
 await listener.replace('')
 assert.equal((await one.send('state',{},user.token)).me.id,a.id)
 assert(!listener.peer().backup)
})
test('Compact v3 links are distinct at the start, opt in only to the built-in service, survive Windows activation and preserve existing v2 links',()=>{
 const {parseInvitation}=require('../desktop/invitations.cjs')
 const base={mode:'auto',id:key(),hint:'',address:''}
 const peer={...base,cloud:key()}
 const first='ab'.repeat(32),second='f1'.repeat(32)
 const link=net.invitation(peer,first)
 assert(link.startsWith('orbita://join/v3/'))
 assert.notEqual(link.slice(0,20),net.invitation(peer,second).slice(0,20))
 assert.deepEqual(net.parse(link),{peer,ticket:first})
 assert.equal(parseInvitation(link+'/').link,link)
 assert.equal(parseInvitation(encodeURIComponent(link)).link,link)
 assert.equal(net.parse(link+'?'),null)
 assert.equal(net.parse(link.slice(0,-1)),null)
 assert.throws(()=>net.invitation({...peer,cloud:'https://example.org/'},first))
 assert.deepEqual(net.parse(net.invitation(base,first)),{peer:base,ticket:first})
})
