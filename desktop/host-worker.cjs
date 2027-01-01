'use strict'
const {createServer}=require('../server/index.cjs')
const storage=require('./storage.cjs')
const release=require('./release.cjs')
const {invitation}=require('./internet.cjs')
const os=require('node:os')
const port=process.parentPort
const send=value=>port?port.postMessage(value):process.send(value)
let server,peer,updates,signingRoot
const errorData=e=>({message:e.message,code:e.code,name:e.name,stack:e.stack})
async function run(op,args){
  if(op==='init'){
    const {dir,root,version,distribution,port}=args[0]
    // Use below-normal scheduling during a migration or a cold index rebuild.
    if(process.platform==='win32')try{os.setPriority(0,os.constants.priority.PRIORITY_BELOW_NORMAL)}catch{}
    await storage.protectUpgrade(root,dir,version)
    signingRoot=root
    updates=distribution&&require('./transition.cjs')(release.installed(distribution,version),root)
    server=await createServer({dir,port,updates:{
      offers:channel=>!!updates?.offers(channel),
      get version(){return updates?.version},
      manifest:p=>{if(!updates)throw Error('Нет обновления');return updates.manifest(p)},
      block:p=>{if(!updates)throw Error('Нет обновления');return updates.block(p)}
    },internetLink:ticket=>peer?invitation(peer,ticket):null,
      report:(log,error)=>send({log,error:errorData(error)})})
    if(process.platform==='win32')try{os.setPriority(0,os.constants.priority.PRIORITY_NORMAL)}catch{}
    return {authorized:updates?.ready(),initialized:server.initialized(),fingerprint:server.fingerprint}
  }
  if(op==='publish'&&!updates&&server){
    const source=await require('./local-release.cjs')(args[0])
    updates=require('./transition.cjs')(source,signingRoot)
    return updates.ready()
  }
  if(op==='authorize'&&updates){await updates.authorize(...args);return updates.ready()}
  if(op==='legacyHints')return server.legacyHints()
  if(op==='peer'){peer=args[0];return}
  if(op==='start'){await server.start();return}
  if(op==='revokeLinks'){server.revokeLinks();return}
  if(op==='close'){await server.close();return}
  if(op==='local'||op==='remote')return server[op](...args)
  throw Error('Команда недоступна')
}
async function receive({op,args,id}){
  try{const result=await run(op,args);send({id,result})}
  catch(e){send({id,error:errorData(e)})}
}
if(port)port.on('message',e=>receive(e.data))
else {
  process.on('message',receive)
  process.on('disconnect',()=>process.exit(0))
}
