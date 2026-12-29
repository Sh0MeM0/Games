'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {pipeline}=require('node:stream/promises')

function write(file,obj){
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const fd=fs.openSync(file+'.new','w',0o600)
  try{fs.writeFileSync(fd,JSON.stringify(obj));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  fs.renameSync(file+'.new',file)
}
function locate(root){
  const pointer=path.join(root,'storage.json')
  if(!fs.existsSync(pointer))return path.join(root,'data')
  const {folder}=JSON.parse(fs.readFileSync(pointer,'utf8'))
  if(!path.isAbsolute(folder)||!fs.existsSync(path.join(folder,'.orbita')))throw Error('Папка данных недоступна. Подключите диск и проверьте путь '+folder)
  return folder
}
function destination(source,parent){
  if(parent.startsWith('\\\\'))throw Error('Выберите локальный диск')
  const folder=path.join(fs.realpathSync(parent),'OrbitaData')
  const real=fs.existsSync(source)?fs.realpathSync(source):source
  const rel=path.relative(real,folder)
  if(!rel||(!path.isAbsolute(rel)&&rel.split(path.sep)[0]!=='..')||fs.existsSync(folder))
    throw Error('Выберите другую папку. Нужна новая папка OrbitaData вне текущей базы.')
  return folder
}
async function checksum(file){
  const hash=createHash('sha256')
  await pipeline(fs.createReadStream(file),hash)
  return hash.digest('hex')
}
async function migrate(root,source,folder){
  const f=fs.promises
  await f.mkdir(folder,{mode:0o700})
  async function copyFile(file,target){
    await f.copyFile(file,target,fs.constants.COPYFILE_EXCL)
    if(await checksum(file)!==await checksum(target))throw Error('Ошибка проверки копии '+target)
  }
  async function copy(from,to){
    for(const entry of await f.readdir(from,{withFileTypes:true})){
      const src=path.join(from,entry.name),dst=path.join(to,entry.name)
      if(entry.isDirectory()){await f.mkdir(dst);await copy(src,dst)}
      else if(entry.isFile())await copyFile(src,dst)
      else throw Error('Ссылка в папке данных. Перенос отменён.')
    }
  }
  if(fs.existsSync(source))await copy(source,folder)
  const legacy=path.join(root,'client.json')
  if(source===path.join(root,'data')&&fs.existsSync(legacy))await copyFile(legacy,path.join(folder,'client.json'))
  await f.writeFile(path.join(folder,'.orbita'),'Orbita 1.1')
  write(path.join(root,'storage.json'),{folder})
}
module.exports={write,locate,destination,migrate}
