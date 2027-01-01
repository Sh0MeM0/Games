'use strict'
const fs=require('node:fs')
const {randomBytes,createHash,randomInt}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')
const internet=require('./internet.cjs')
const storage=require('./storage.cjs')

// A retry never needs the URL on disk. Bind a random secret to this Windows
// profile and that exact invitation, so even a restart can recover a lost ACK.
async function retrySecret(file,link,safe){
  const hash=createHash('sha256').update(link).digest('hex')
  try{
    const saved=JSON.parse(fs.readFileSync(file,'utf8'))
    if(saved.hash===hash&&saved.expires>Date.now()){
      const {result}=await safe.decryptStringAsync(Buffer.from(saved.protected,'base64'))
      if(/^[a-f0-9]{64}$/.test(result))return result
    }
  }catch{}
  const secret=randomBytes(32).toString('hex')
  const encrypted=await safe.encryptStringAsync(secret)
  storage.write(file,{hash,expires:Date.now()+24*3600000,protected:encrypted.toString('base64')})
  return secret
}
async function connect({peer,ticket,secret,signal,notify=()=>{},report=()=>{},create=internet.createClient,sleep=pause}){
  const start=Date.now(),limit=4
  const stop=()=>{throw Error('Подключение отменено')}
  for(let i=0;i<limit;i++){
    if(signal.aborted)stop()
    notify({attempt:i+1,limit})
    // Start discovery afresh. Do not retry application-level errors or send
    // writes over two paths in parallel.
    const locator=peer?.mode==='auto'&&!peer.backup&&!peer.cloud?require('./cloud.cjs').legacyLocator(ticket):undefined
    const remote=create(peer,{locator,preferBackup:i>0})
    let closing
    const close=()=>closing??=remote.close().catch(()=>{})
    signal.addEventListener('abort',close,{once:true})
    let error
    try{
      const auth=await remote.send('join.link',{ticket,retrySecret:secret})
      if(!/^[a-f0-9]{64}$/.test(auth?.token)||!auth?.pin)throw Error('Не получен ключ подключения')
      if(signal.aborted)stop()
      const cloud=remote.location?.()
      if(cloud&&/^[a-f0-9]{64}$/.test(cloud))peer.cloud=cloud
      return {remote,auth}
    }catch(e){error=e}
    finally{signal.removeEventListener('abort',close)}
    await close()
    if(signal.aborted)stop()
    if(!error.connectionFailure)throw error
    report('joinLink',error)
    if(i>0&&['LINK_OLD','LINK_DENIED'].includes(error.code))throw error
    // Some NATs require a cooldown of at least 20 seconds after the last peer.
    const delay=(error.busy?21000:[1200,5200,21000][i]||0)+randomInt(800)
    if(i===limit-1||Date.now()-start+delay>70000)throw error
    notify({attempt:i+2,limit,seconds:Math.ceil(delay/1000)})
    try{await sleep(delay,undefined,{signal})}catch(e){if(signal.aborted)stop();throw e}
  }
}
module.exports={retrySecret,connect}
