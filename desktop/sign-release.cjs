'use strict'
// Build-only. No private material or signing code is shipped inside app.asar.
const {sign}=require('node:crypto')
const {product,maxBlock,sha,validVersion}=require('./release.cjs')
module.exports=function manifest(bytes,version,key){
  if(!validVersion(version))throw Error('Неверная версия')
  // Content-defined boundaries keep large unmodified regions reusable even
  // if the new installer header has shifted by a few bytes.
  const blocks=[],marker=Buffer.from([0x4e,0x71])
  let start=0
  while(start<bytes.length){
    const limit=Math.min(bytes.length,start+maxBlock)
    const cut=bytes.subarray(start,limit).indexOf(marker,256*1024)
    const end=cut<0?limit:start+cut
    blocks.push([end-start,sha(bytes.subarray(start,end))])
    start=end
  }
  const body=JSON.stringify({product,version,size:bytes.length,hash:sha(bytes),blocks})
  return {body,signature:sign(null,Buffer.from(body),key).toString('base64')}
}
