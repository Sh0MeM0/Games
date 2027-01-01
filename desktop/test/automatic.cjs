'use strict'
// Against either the unpacked runtime of a release or development modules.
// Create a private discovery network entirely on loopback.
const {strict:assert}=require('node:assert')
const path=require('node:path')
const {randomBytes}=require('node:crypto')
const desktop=process.argv[2]?path.resolve(process.argv[2],'desktop'):path.resolve(__dirname,'..')
const DHT=require(path.join(desktop,'node_modules','hyperdht'))
const net=require(path.join(desktop,'internet.cjs'))
async function test(){
 const bootstrap=[],nodes=[],clients=[]
 let host
 try{
  for(let i=0;i<5;i++){
   const n=new DHT({port:[0,0],host:'127.0.0.1',bootstrap:[...bootstrap],ephemeral:false,firewalled:false})
   nodes.push(n);await n.ready();bootstrap.push('127.0.0.1:'+n.address().port)
  }
  const bytes=randomBytes(1250000).toString('base64')
  host=await net.startHost({mode:'auto'},randomBytes(32),async(action,p,token)=>{
   if(token!=='test-only')throw Error('Denied')
   return action==='file'?bytes:p.number
  },{bootstrap})
  await host.online()
  const invitation=net.parse(host.link(randomBytes(32).toString('hex')))
  assert.equal(invitation.peer.mode,'auto')
  for(let i=0;i<5;i++)clients.push(net.createClient(invitation.peer,{bootstrap}))
  await Promise.all(clients.map(async(c,i)=>{
    const rows=await Promise.all(Array.from({length:6},(_,number)=>c.send('test',{number},'test-only')))
    assert.deepEqual(rows,[0,1,2,3,4,5])
    if(i===1)assert.equal(await c.send('file',{},'test-only'),bytes)
    await assert.rejects(c.send('test',{},'invalid'),/Denied/)
  }))
  console.log('PASS five encrypted client connections, multiplexed replies, chunked file and rejection')
 }finally{
  await Promise.allSettled(clients.map(c=>c.close()))
  await host?.close()
  await Promise.all(nodes.map(n=>n.destroy()))
 }
}
test().catch(e=>{console.error(e);process.exitCode=1})
