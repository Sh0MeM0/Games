'use strict'
// Run only after native confirmation on the host. Read one block at a time.
// The file and version come from the installed application, never from a client.
const path=require('node:path')
const fs=require('node:fs')
const {sign,createHash}=require('node:crypto')
const release=require('./release.cjs')
const storage=require('./storage.cjs')
module.exports=async function approve({folder,version,expected,keyFile,passwordFile},publisher=require('./publisher.cjs')){
 const file=path.join(folder,'EcoUpdate.exe')
 const stat=await fs.promises.lstat(file)
 if(!stat.isFile()||stat.nlink!==1||!stat.size||stat.size>512*1024*1024||
    typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected)||!release.validVersion(version))
   throw Error('Проверьте файл установщика и его SHA-256.')
 const blocks=[],digest=createHash('sha256')
 let size=0
 for await(const bytes of fs.createReadStream(file,{highWaterMark:release.maxBlock})){
   if((size+=bytes.length)>stat.size)throw Error('Размер файла изменился.')
   digest.update(bytes)
   blocks.push([bytes.length,release.sha(bytes)])
 }
 const hash=digest.digest('hex')
 if(size!==stat.size||hash!==expected)throw Error('SHA-256 установщика не совпадает. Раздача отключена.')
 const key=require('./signing-key.cjs')({env:{ECOVOD_SIGNING_KEY:keyFile,ECOVOD_SIGNING_PASSWORD_FILE:passwordFile},publisher})
 const body=JSON.stringify({product:release.product,version,size,hash,blocks})
 const envelope={body,signature:sign(null,Buffer.from(body),key).toString('base64')}
 release.parse(envelope,publisher)
 storage.write(path.join(folder,'release.json'),envelope)
 return release.installed(folder,version,publisher)
}
