'use strict'
// Report bytes on the wire (HTTP body only) for a synthetic, initial directory.
const fs=require('node:fs')
const path=require('node:path')
const https=require('node:https')
const {DatabaseSync}=require('node:sqlite')
const {createServer}=require('../../server/index.cjs')
const {request}=require('../transport.cjs')
const assert=require('node:assert/strict')
async function run(){
 const work=path.resolve(__dirname,'../../../scratch')
 fs.mkdirSync(work,{recursive:true})
 const dir=fs.mkdtempSync(path.join(work,'payload-'))
 const port=Number(process.env.PORT)||47883
 const server=await createServer({dir,port})
 try{
  const password='пароль-для-теста'
  const {token}=await server.local('host.setup',{password})
  const {code}=await server.local('people.invite',{name:'Ирина'},token)
  const db=new DatabaseSync(path.join(dir,'orbita.sqlite'))
  const add=db.prepare('INSERT INTO users(name,createdAt,position) VALUES(?,?,?)')
  db.exec('BEGIN')
  for(let i=2;i<10000;i++)add.run('Сотрудник '+i,Date.now(),'Инженер')
  db.exec('COMMIT')
  db.close()
  await server.start()
  const account={ip:'127.0.0.1',pin:server.fingerprint}
  Object.assign(account,await request(account,'join',{password,code},port))
  let bytes=0,encoding
  const send=https.request
  https.request=function(opts,fn){
    return send(opts,res=>{
      encoding=res.headers['content-encoding']
      res.on('data',chunk=>{bytes+=chunk.length})
      fn(res)
    })
  }
  const state=await request(account,'state',{},port)
  assert.equal(encoding,'gzip')
  assert.equal(state.people.length,10000)
  const uncompressed=Buffer.byteLength(JSON.stringify({data:state}))
  assert(bytes<uncompressed)
  console.log({profiles:state.people.length,uncompressed,bytes,encoding})
  https.request=send
 }finally{
  await server.close()
  fs.rmSync(dir,{recursive:true,force:true})
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
