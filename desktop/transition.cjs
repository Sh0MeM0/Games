'use strict'
// Only the local administrator can authorize an exact installed package.
// Retain a detached signature per prior publisher. Never retain their keys.
const fs=require('node:fs'),path=require('node:path')
const {sign}=require('node:crypto')
const release=require('./release.cjs')
const storage=require('./storage.cjs')
function transition(source,root,previous=require('./previous-publisher.cjs'),current=require('./publisher.cjs'),fourteen=require('./publisher14.cjs')){
  const {body}=source.envelope
  const info=release.parse(source.envelope,current)
  const channels=new Map([['eco-1413',previous],['eco-1414',fourteen]])
  const signed=new Map()
  const file=channel=>path.join(root,'transition-'+channel.slice(4)+'.json')
  function validate(signature,channel){
    const envelope={body,signature}
    release.parse(envelope,channels.get(channel))
    return envelope
  }
  for(const channel of channels.keys())try{
    const location=file(channel)
    if(fs.lstatSync(location).size<1024)signed.set(channel,validate(JSON.parse(fs.readFileSync(location,'utf8')).signature,channel))
  }catch{}
  return {
    ...release.serve(source),
    ready:()=>Object.fromEntries([...channels.keys()].map(c=>[c,signed.has(c)])),
    offers:channel=>channel==='eco-1415'||signed.has(channel),
    manifest:payload=>signed.get(payload?.channel||'eco-1413')||source.envelope,
    async authorize(keyFile,passwordFile,channel){
      if(!channels.has(channel))throw Error('Неизвестная версия программы')
      if(signed.has(channel))return
      if(!release.newer(info.version,'1.4.14')||await storage.checksum(source.file)!==info.hash)
        throw Error('Проверка установленного пакета не пройдена')
      const key=require('./signing-key.cjs')({env:{ECOVOD_SIGNING_KEY:keyFile,ECOVOD_SIGNING_PASSWORD_FILE:passwordFile},publisher:channels.get(channel)})
      const signature=sign(null,Buffer.from(body),key).toString('base64')
      const verified=validate(signature,channel)
      storage.write(file(channel),{signature})
      signed.set(channel,verified)
    }
  }
}
module.exports=transition
