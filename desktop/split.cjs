'use strict'
// Split an unmodified ZIP for 7-Zip or the included offline browser helper.
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {version}=require('./package.json')
const filename='EcoVodProekt-'+version+'-Windows-x64.zip'
const source=path.resolve(process.argv[2]||filename)
const dest=path.resolve(process.argv[3]||path.dirname(source))
const size=19*1024*1024
const zip=fs.readFileSync(source)
if(zip.readUInt32LE(0)!==0x04034b50)throw Error('Нужен архив ZIP')
const parts=[]
fs.mkdirSync(dest,{recursive:true})
for(let offset=0;offset<zip.length;offset+=size){
  const piece=zip.subarray(offset,offset+size)
  const number=String(parts.length+1).padStart(3,'0')
  const name='EcoVodProekt-'+version+'.zip.'+number
  const hash=createHash('sha256').update(piece).digest('hex')
  parts.push({number,name,hash,length:piece.length})
  fs.writeFileSync(path.join(dest,name),piece)
  console.log(name,piece.length,hash)
}
const html=fs.readFileSync(path.join(__dirname,'assemble.html'),'utf8')
  .replaceAll('__VERSION__',version).replaceAll('__PARTS_COUNT__',String(parts.length))
  .replace('__OUTPUT__',filename).replace('__MANIFEST__',JSON.stringify(parts))
fs.writeFileSync(path.join(dest,'Sobrat-EcoVodProekt.html'),html)
