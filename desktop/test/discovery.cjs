'use strict'
// Two disposable GitHub runners. This synthetic echo service has no application
// DB, no keys from the application and no access to the RPC dispatcher.
const fs=require('node:fs'),path=require('node:path')
const {randomBytes}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')
const [role,dir]=process.argv.slice(2)
const net=require(path.resolve(dir||path.join(__dirname,'..'),'internet.cjs'))
async function test(){
 if(process.env.GITHUB_ACTIONS!=='true')throw Error('Use an isolated CI runner')
 if(role==='host'){
   const h=await net.startHost({mode:'auto'},randomBytes(32),async(action,payload,token)=>{
      if(action!=='test.echo'||token!=='probe-only'||!/^\w{32}$/.test(payload?.nonce))throw Error('Invalid test')
      return {echo:payload.nonce}
   })
   try{
    for(let i=0;i<60&&!h.status().ready;i++)await pause(1000)
    if(!h.status().ready)throw Error('Discovery unavailable on this runner')
    fs.writeFileSync('peer.txt',h.peer().id)
    console.log('Endpoint published')
    for(let i=0;i<225&&!fs.existsSync('stop-test');i++)await pause(1000)
   }finally{await h.close()}
 }else{
   const id=fs.readFileSync('peer.txt','utf8').trim()
   const nonce=randomBytes(16).toString('hex')
   const clients=Array.from({length:3},()=>net.createClient({mode:'auto',id}))
   try{
     for(let i=0;i<3;i++){
      try{
       const echo=async(client,n)=>{
         const value=(n+nonce).slice(0,32)
         const reply=await client.send('test.echo',{nonce:value},'probe-only')
         if(reply.echo!==value)throw Error('wrong echo')
       }
       await echo(clients[0],0)
       await Promise.all(clients.map(echo))
       await echo(clients[0],9)
       console.log('PASS three concurrent cross-runner encrypted connections via public discovery')
       return
      }catch{await pause(1500)}
     }
     throw Error('Could not establish cross-runner connection')
   }finally{await Promise.all(clients.map(client=>client.close()))}
 }
}
test().catch(e=>{console.error(e);process.exitCode=1})
