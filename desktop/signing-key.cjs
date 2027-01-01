'use strict'
// Release tooling only. No private material enters the project or the app.
const fs=require('node:fs'),path=require('node:path')
const {createPrivateKey,createPublicKey}=require('node:crypto')
const project=path.resolve(__dirname,'..')
function readSecret(file){
  const real=fs.realpathSync(file)
  const rel=path.relative(project,real)
  const stat=fs.statSync(real)
  if((!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel))||
     !stat.isFile()||stat.size>8192||stat.nlink!==1||
     (process.platform!=='win32'&&(stat.mode&0o077)!==0))
    throw Error('Ключ и пароль должны быть личными файлами вне проекта.')
  return fs.readFileSync(real)
}
module.exports=function signingKey({env=process.env,folder=path.join(project,'../publisher'),publisher=require('./publisher.cjs')}={}){
  const base=path.join(folder,'EcoVodProekt-1.4.15-backup')
  const explicit=env.ECOVOD_SIGNING_KEY
  let bytes,pass,key
  try{
    bytes=readSecret(explicit||base+'.pem')
    if(!explicit||env.ECOVOD_SIGNING_PASSWORD_FILE){
      if(!bytes.includes('BEGIN ENCRYPTED PRIVATE KEY'))throw Error()
      pass=readSecret(env.ECOVOD_SIGNING_PASSWORD_FILE||base+'-password.txt')
      let end=pass.length
      while(end&&(pass[end-1]===10||pass[end-1]===13))end--
      if(!end)throw Error()
      key=createPrivateKey({key:bytes,passphrase:pass.subarray(0,end)})
    }else key=createPrivateKey(bytes)
  }catch{
    throw Error('Не удалось открыть ключ подписи. Проверьте личные файлы и разрешения. Автоматическая замена ключа запрещена.')
  }finally{bytes?.fill(0);pass?.fill(0)}
  if(key.asymmetricKeyType!=='ed25519'||!createPublicKey(key).equals(createPublicKey(publisher)))
    throw Error('Ключ выпуска не соответствует установленным клиентам. Сборка остановлена.')
  return key
}
