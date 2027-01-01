'use strict'
// A private discovery network exercises the actual invitation, worker and account paths.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {randomBytes}=require('node:crypto')
const app=path.resolve(process.argv[2]||path.join(__dirname,'../..'))
const DHT=require(path.join(app,'desktop/node_modules/hyperdht'))
const net=require(path.join(app,'desktop/internet.cjs'))
const {backgroundHost}=require(path.join(app,'desktop/host.cjs'))
async function test(){
 const bootstrap=[],nodes=[],clients=[]
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'eco-multi-'))
 let listener,server
 try{
  for(let i=0;i<5;i++){
   const node=new DHT({port:[0,0],host:'127.0.0.1',bootstrap:[...bootstrap],ephemeral:false,firewalled:false})
   nodes.push(node);await node.ready();bootstrap.push('127.0.0.1:'+node.address().port)
  }
  const dir=path.join(root,'data')
  fs.mkdirSync(dir)
  server=await backgroundHost({root,dir,version:require(path.join(app,'package.json')).version,port:0})
  const admin=await server.local('host.setup',{password:randomBytes(20).toString('hex')})
  const host=(a,p)=>server.local(a,p,admin.token)
  listener=await net.startHost({mode:'auto'},randomBytes(32),server.remote,{bootstrap})
  await listener.online()
  await server.peer(listener.peer())
  async function register(i){
   const {id}=await host('people.invite',{name:'User '+i,prepare:true,later:true})
   const {link}=await host('people.code',{id})
   const {ticket,peer}=net.parse(link)
   const client=net.createClient(peer,{bootstrap})
   clients.push(client)
   const {token}=await client.send('join.link',{ticket,retrySecret:randomBytes(32).toString('hex')})
   const check=async()=>assert.equal((await client.send('state',{},token)).me.id,id)
   await check()
   return {id,check,ticket,client}
  }
  const first=await register(1)
  const rest=await Promise.all(Array.from({length:11},(_,i)=>register(i+2)))
  await first.check()
  const all=[first,...rest]
  assert.equal(new Set(all.map(v=>v.id)).size,12)
  await assert.rejects(rest[0].client.send('join.link',{ticket:first.ticket}),/недействительно|использован/)
  await Promise.all(all.map(v=>v.check()))
  console.log('PASS first user stays online, 11 simultaneous personal invitations, 12 isolated accounts, rejected reuse')
 }finally{
  await Promise.allSettled(clients.map(c=>c.close()))
  await listener?.close()
  await server?.close()
  await Promise.all(nodes.map(n=>n.destroy()))
  fs.rmSync(root,{recursive:true,force:true})
 }
}
test().catch(error=>{console.error(error);process.exitCode=1})
