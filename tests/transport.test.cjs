'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const https=require('node:https')
const path=require('node:path')
const fs=require('node:fs')
const {gzipSync}=require('node:zlib')
const identity=require('../server/tls.cjs')
const {request,fingerprint}=require('../desktop/transport.cjs')

test('Клиент повторно использует подтверждённое TLS-соединение и распаковывает gzip',async t=>{
  const dir=path.resolve(__dirname,'../../scratch')
  fs.mkdirSync(dir,{recursive:true})
  const tmp=fs.mkdtempSync(path.join(dir,'transport-test-'))
  const live=new Set()
  let calls=0
  const body='Отдел проектирования '.repeat(400)
  const server=https.createServer(identity(tmp),async(req,res)=>{
    live.add(req.socket)
    calls++
    req.resume()
    if(req.headers['accept-encoding']!=='gzip'){res.writeHead(400);res.end('{}');return}
    res.setHeader('content-encoding','gzip')
    res.end(gzipSync(JSON.stringify({data:body})))
  })
  t.after(async()=>{
    server.closeAllConnections()
    await new Promise(ok=>server.close(ok))
    fs.rmSync(tmp,{force:true,recursive:true})
  })
  const ip='127.0.0.1'
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,ip,ok))
  const port=server.address().port
  const pin=await fingerprint(ip,port)
  assert.equal(calls,0)
  const session={ip,pin,token:'test'}
  for(let i=0;i<20;i++)assert.equal(await request(session,'state',{},port),body)
  assert.equal(live.size,1)
  await assert.rejects(request({...session,pin:'invalid'},'join',{password:'test'},port),/Отпечаток/)
  assert.equal(calls,20)
  assert.equal(await request(session,'state',{},port),body)
  assert.equal(live.size,1)
})
