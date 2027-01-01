'use strict'
// Keep socket ownership in a dedicated process. Exiting this process also
// releases the Windows UDP binding immediately when the host turns access off.
const {listen}=require('./internet.cjs')
const port=process.parentPort
const send=value=>port?port.postMessage(value):process.send(value)
let host,seq=0,previous
const replies=new Map()
function rpc(action,payload,token){
  return new Promise((resolve,reject)=>{
    const id=++seq
    const timer=setTimeout(()=>{replies.delete(id);reject(Error('Сервер не ответил'))},30000)
    replies.set(id,({error,result})=>{clearTimeout(timer);replies.delete(id);error?reject(Error(error)):resolve(result)})
    send({type:'call',id,action,payload,token})
  })
}
function update(){
  const state=host.status(),peer=state.ready?host.peer():null
  const key=JSON.stringify([state,peer])
  if(key!==previous){previous=key;send({type:'state',state,peer})}
}
async function receive(m){
  if(m.type==='reply')return replies.get(m.id)?.(m)
  if(m.type==='stop'){
    await host?.close()
    process.exit(0)
  }
  if(m.type==='start'){
    try{
      host=await listen(m.config,Buffer.from(m.key,'hex'),rpc,m.options)
      update()
      setInterval(update,1000)
    }catch(error){send({type:'failed',error:error.message})}
  }
}
if(port)port.on('message',e=>receive(e.data))
else{
  process.on('message',receive)
  process.on('disconnect',()=>process.exit(0))
}
