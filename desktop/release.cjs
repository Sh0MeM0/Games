'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {createHash,verify}=require('node:crypto')
const publisher=require('./publisher.cjs')
const f=fs.promises
const product='EcoVodProekt/windows-x64/1'
const maxBlock=768*1024
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const validVersion=s=>typeof s==='string'&&/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/.test(s)
const newer=(a,b)=>validVersion(a)&&validVersion(b)&&a.localeCompare(b,'en',{numeric:true})>0
const check=ok=>{if(!ok)throw Error('Проверка обновления не пройдена')}
function parse(envelope,key=publisher){
  const {body,signature}=envelope||{}
  check(typeof body==='string'&&body.length<300000&&typeof signature==='string'&&signature.length===88)
  check(verify(null,Buffer.from(body),key,Buffer.from(signature,'base64')))
  const info=JSON.parse(body)
  check(info.product===product&&validVersion(info.version)&&Number.isSafeInteger(info.size)&&info.size>0&&info.size<=512*1024*1024)
  check(/^[0-9a-f]{64}$/.test(info.hash)&&Array.isArray(info.blocks)&&info.blocks.length<=2400)
  let offset=0
  info.blocks=info.blocks.map(([length,hash])=>{
    check(Number.isSafeInteger(length)&&length>0&&length<=maxBlock&&/^[0-9a-f]{64}$/.test(hash))
    const entry={offset,length,hash}
    offset+=length
    return entry
  })
  check(offset===info.size)
  return info
}
function regular(file){
  const s=fs.lstatSync(file)
  check(s.isFile()&&s.nlink===1)
  return s
}
function installed(folder,version,key=publisher){
  const file=path.join(folder,'EcoUpdate.exe'),meta=path.join(folder,'release.json')
  check(regular(meta).size<400000)
  const envelope=JSON.parse(fs.readFileSync(meta,'utf8'))
  const info=parse(envelope,key)
  check(info.version===version&&regular(file).size===info.size)
  return {file,envelope,info}
}
async function readBlock(handle,block){
  const {length,offset,hash}=block
  const buffer=Buffer.alloc(length)
  const result=await handle.read(buffer,0,length,offset)
  return result.bytesRead===length&&sha(buffer)===hash?buffer:null
}
// No URL, file name, offset or executable command comes from the network.
function serve(source){
  let active=0
  const {file,envelope,info}=source
  return {version:info.version,manifest:()=>envelope,
    async block({index,hash}){
      check(hash===info.hash&&Number.isSafeInteger(index)&&index>=0&&index<info.blocks.length&&active<12)
      active++
      try{
        const handle=await f.open(file,'r')
        try{
          const bytes=await readBlock(handle,info.blocks[index])
          check(bytes)
          return bytes.toString('base64')
        }finally{await handle.close()}
      }finally{active--}
    }}
}
async function checksum(file){
  const h=createHash('sha256')
  for await(const bytes of fs.createReadStream(file))h.update(bytes)
  return h.digest('hex')
}
async function ensureDir(dir){
  try{await f.mkdir(dir,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
  check((await f.lstat(dir)).isDirectory())
}
async function download({folder,source,envelope,version,target,send,alive=()=>true,progress=()=>{},key=publisher}){
  const info=parse(envelope,key)
  check(newer(info.version,version)&&target===info.version&&alive())
  await ensureDir(folder)
  const dir=path.join(folder,info.hash)
  await ensureDir(dir)
  const file=path.join(dir,'EcoUpdate.exe'),meta=path.join(dir,'release.json')
  const present=fs.existsSync(file),existing=present?regular(file).size:0
  const {bavail,bsize}=await f.statfs(dir)
  check(bavail*bsize>Math.max(0,info.size-existing)+16*1024*1024)
  if(fs.existsSync(meta))regular(meta)
  await f.writeFile(meta,JSON.stringify({body:envelope.body,signature:envelope.signature}),{mode:0o600})
  const local=new Map(source?.info.blocks.map(b=>[b.hash,b]))
  const base=source&&await f.open(source.file,'r').catch(()=>null)
  try{
    const out=await f.open(file,present?'r+':'wx+',0o600)
    try{
      for(const [index,b] of info.blocks.entries()){
        check(alive())
        let bytes=b.offset+b.length<=existing?await readBlock(out,b):null
        if(!bytes){
          if(base&&local.has(b.hash))bytes=await readBlock(base,local.get(b.hash))
          if(!bytes){
            const encoded=await send('updates.block',{index,hash:info.hash})
            check(typeof encoded==='string'&&encoded.length<=maxBlock*4/3+4)
            bytes=Buffer.from(encoded,'base64')
            check(bytes.length===b.length&&sha(bytes)===b.hash)
            // Yield between network requests so chat and sync keep priority.
            await new Promise(resolve=>setTimeout(resolve,35))
          }
          check(alive())
          const {bytesWritten}=await out.write(bytes,0,b.length,b.offset)
          check(bytesWritten===b.length)
        }
        progress(Math.floor((b.offset+b.length)*100/info.size))
      }
      await out.truncate(info.size)
      await out.sync()
    }finally{await out.close()}
  }finally{await base?.close()}
  check(alive()&&await checksum(file)===info.hash)
  return {dir,version:info.version,hash:info.hash}
}
async function verifiedFile(candidate,current,key=publisher){
  const {file,info}=installed(candidate.dir,candidate.version,key)
  check(newer(info.version,current)&&candidate.hash===info.hash&&await checksum(file)===info.hash)
  return file
}
// Remove only a verified redundant copy of the exact installed release.
async function clearInstalled(folder,source,key=publisher){
  const dir=path.join(folder,source.info.hash)
  if(!fs.existsSync(dir)||!(await f.lstat(folder)).isDirectory()||!(await f.lstat(dir)).isDirectory())return
  const cached=installed(dir,source.info.version,key)
  check(cached.info.hash===source.info.hash&&await checksum(cached.file)===source.info.hash)
  await f.unlink(cached.file)
  await f.unlink(path.join(dir,'release.json'))
  await f.rmdir(dir).catch(()=>{})
}
module.exports={clearInstalled,sha,product,maxBlock,validVersion,newer,parse,installed,serve,download,verifiedFile}
