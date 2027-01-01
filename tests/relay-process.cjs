'use strict'
// Test-only isolated relay, loopback and ephemeral identities only. Keep the
// simulator, server and all employee SQLite caches out of the relay RSS figure.
const {fork}=require('node:child_process')
const {once}=require('node:events')
const {createRelay}=require('../relay/server.cjs')
if(process.send&&process.argv[2]==='--standalone-test'){
  const relay=createRelay([process.argv[3]])
  let high=0,depth=0
  const timer=setInterval(()=>{
    const {held,waiting}=relay.stats()
    high=Math.max(high,held)
    depth=Math.max(depth,waiting)
  },10)
  relay.http.listen(0,'127.0.0.1',()=>process.send(relay.http.address().port))
  process.once('disconnect',()=>process.exit(0))
  process.on('message',async op=>{
    if(op==='stats')process.send(relay.stats())
    if(op==='close'){
      clearInterval(timer)
      await relay.close()
      const {maxRSS,userCPUTime,systemCPUTime}=process.resourceUsage()
      process.send({peakRSSMiB:+(maxRSS/1024).toFixed(1),cpuMs:Math.round((userCPUTime+systemCPUTime)/1000),
        maxSampledUploadBufferMiB:+(high/1048576).toFixed(2),maxSampledQueue:depth},()=>process.disconnect())
    }
  })
}
module.exports=async fingerprint=>{
  const child=fork(__filename,['--standalone-test',fingerprint],{execArgv:['--max-old-space-size=256']})
  const [port]=await once(child,'message',{signal:AbortSignal.timeout(10000)})
  async function rpc(op){
    const reply=once(child,'message',{signal:AbortSignal.timeout(10000)})
    child.send(op)
    return (await reply)[0]
  }
  return {port,stats:()=>rpc('stats'),close:async()=>{try{console.log('Isolated relay',await rpc('close'))}finally{child.kill()}}}
}
