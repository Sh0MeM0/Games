'use strict'
const https = require('node:https')
const tls = require('node:tls')
const net = require('node:net')
const gunzip = require('node:util').promisify(require('node:zlib').gunzip)

const PORT = 47631
function validate(ip){
  const host = String(ip).trim()
  const dns=host.length<=253&&host.includes('.')&&/[a-z]/i.test(host)&&host.split('.').every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))
  if (!dns&&(!net.isIPv4(host) || host === '0.0.0.0' || Number(host.split('.')[0]) >= 224))
    throw Error('Введите IP-адрес или DNS-имя основного ПК')
  return host
}

// Certificate identity is established out of band at first connection.
// The HTTP agent never sees a TLS socket until its actual certificate matches.
function dial(ip, port, expected) {
  return new Promise((resolve, reject) => {
    const s = tls.connect({host:validate(ip), port, minVersion:'TLSv1.2', rejectUnauthorized:false})
    s.once('error', reject)
    const handshakeTimeout = () => s.destroy(Error('Превышено время ожидания ответа сервера'))
    s.setTimeout(8000, handshakeTimeout)
    s.once('secureConnect', () => {
      s.off('timeout',handshakeTimeout)
      s.setTimeout(0)
      const cert = s.getPeerCertificate()
      if (!cert.fingerprint256 || Date.parse(cert.valid_from) > Date.now() ||
        Date.parse(cert.valid_to) < Date.now()) {
        s.destroy(Error('Сертификат сервера недействителен. Сверьте дату и время на обоих компьютерах.'))
      } else if (expected !== null && expected !== cert.fingerprint256) {
        s.destroy(Error('Отпечаток сервера изменился. Свяжитесь с администратором перед повторным подключением.'))
      } else resolve(s)
    })
  })
}
// A session can only reuse connections to this specific IP, port AND pin.
// The pool is separate from fingerprint discovery, which sends no HTTP bytes.
const pools = new Map()
function pooled(ip, port, pin) {
  const key=JSON.stringify([ip,port,pin])
  const cached=pools.get(key)
  if(cached)return cached
  const agent = new https.Agent({
    keepAlive:true,timeout:25000,maxSockets:6,maxFreeSockets:2,maxCachedSessions:0
  })
  agent.createConnection = (_,done) => {
    dial(ip,port,pin).then(socket=>done(null,socket), done)
  }
  // Bound memory if a laptop switches servers repeatedly. Existing requests
  // finish normally; retired agents have no reference to future credentials.
  if(pools.size>=4){
    const [old,retired]=pools.entries().next().value
    pools.delete(old)
    retired.keepAlive=false
    for (const list of Object.values(retired.freeSockets))for (const s of list)s.destroy()
  }
  pools.set(key,agent)
  return agent
}
function friendly(err, ip) {
  if (!err.code) return err
  return Error('Нет связи с сервером ' + ip + '. Проверьте адрес, сеть и доступ к порту ' + PORT + '.',{cause:err})
}
async function fingerprint(ip, port=PORT) {
  try {
    const s = await dial(ip,port,null)
    const value = s.getPeerCertificate().fingerprint256
    s.destroy()
    return value
  } catch(e) {throw friendly(e,ip)}
}
async function request(host, action, payload={}, port=PORT) {
  const {ip,pin,token} = host
  if (typeof pin!=='string'||!pin) throw Error('Отпечаток сервера не подтверждён')
  const body = JSON.stringify({action,payload,token})
  if (Buffer.byteLength(body) > (action==='sync.push'||action==='chat.send'?8:1)*1024*1024) throw Error('Слишком большой запрос')
  const agent=pooled(validate(ip),port,pin)
  try {
    return await new Promise((resolve, reject) => {
      const req = https.request({
        hostname:validate(ip), port, path:'/rpc', method:'POST',agent,
        headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),'Accept-Encoding':'gzip'},
        signal: AbortSignal.timeout(16000)
      }, res=>{
        const buf=[]
        let n=0
        res.on('data', chunk=>{
          n+=chunk.length
          if(n>64*1024*1024) res.destroy(Error('Ответ слишком большой'))
          else buf.push(chunk)
        })
        res.on('error',reject)
        res.on('end',async()=>{
          try {
            const raw=Buffer.concat(buf)
            const data=res.headers['content-encoding']==='gzip'
              ?await gunzip(raw,{maxOutputLength:64*1024*1024}):raw
            const result = JSON.parse(data.toString())
            if(result?.error) reject(Error(result.error))
            else if(res.statusCode!==200 || !result || typeof result!=='object') reject(Error('Сервер не распознан'))
            else resolve(result.data)
          } catch { reject(Error('Сервер прислал неверный ответ')) }
        })
      })
      req.on('error',reject)
      req.end(body)
    })
  } catch(e) { throw friendly(e,ip) }
}
function invitation(value){
  if(typeof value!=='string'||value.length>600||!/^orbita:\/\/join\/?\?/i.test(value))return null
  try{
    const u=new URL(value)
    if(u.hash||u.searchParams.getAll('host').length!==1||u.searchParams.getAll('code').length!==1)return null
    const ip=validate(u.searchParams.get('host')||'')
    const code=u.searchParams.get('code')||''
    if(!/^[A-F0-9]{12}$/i.test(code))return null
    return {ip,code:code.toUpperCase()}
  }catch{return null}
}
module.exports={request,validate,fingerprint,PORT,invitation}
