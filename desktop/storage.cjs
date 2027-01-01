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

// Called before opening either the host or a replica. Copy a live WAL database
// through SQLite's backup API. Never copy a .sqlite file independently of its WAL.
async function protectUpgrade(root,folder,version,{snapshotOnly=false}={}){
  const {DatabaseSync,backup}=require('node:sqlite')
  const f=fs.promises
  if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Неизвестная версия программы')
  const marker=path.join(folder,'.last-version')
  if(fs.existsSync(marker)){
    const last=JSON.parse(await f.readFile(marker,'utf8')).version
    if(last===version)return
    if(last.localeCompare(version,'en',{numeric:true})>0)throw Error('Эти данные уже открывались в более новой версии '+last+'. Установите её или более новую.')
  }
  await f.mkdir(folder,{recursive:true})
  const list=(await f.readdir(folder)).filter(n=>/^(orbita|employee-[a-f0-9]+)\.sqlite$|^(identity|client|internet)\.json$/i.test(n))
  const files=list.map(n=>path.join(folder,n))
  if(files.length)for(const name of ['storage.json','notifications.json']){
    const file=path.join(root,name)
    if(fs.existsSync(file))files.push(file)
  }
  const legacy=path.join(root,'client.json')
  if(folder===path.join(root,'data')&&fs.existsSync(legacy)&&!list.includes('client.json'))files.push(legacy)
  if(files.length){
    const base=path.join(folder,'backups')
    await f.mkdir(base,{recursive:true,mode:0o700})
    const dest=await f.mkdtemp(path.join(base,'before-'+version+'-'))
    const hashes={}
    try{
      for(const src of files){
        const name=path.basename(src),dst=path.join(dest,name)
        if(name.endsWith('.sqlite')){
          const db=new DatabaseSync(src,{readOnly:true})
          try{await backup(db,dst)}finally{db.close()}
          const copy=new DatabaseSync(dst,{readOnly:true})
          try{
            if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Нарушена целостность базы '+name)
          }finally{copy.close()}
        }else{
          await f.copyFile(src,dst,fs.constants.COPYFILE_EXCL)
          if(await checksum(src)!==await checksum(dst))throw Error('Ошибка проверки '+name)
        }
        hashes[name]=await checksum(dst)
      }
      write(path.join(dest,'verified.json'),{version,hashes})
    }catch(error){throw Error('Не удалось проверить резервную копию. Обновление базы остановлено. Проверьте свободное место и доступ к папке '+folder+'. '+error.message)}
  }
  if(!snapshotOnly)write(marker,{version})
}

// Publish only a verified file. Creating a hard link is atomic and never replaces
// a user's file. Volumes without hard links use an exclusive copy instead.
async function saveUnique(target,bytes){
  const f=fs.promises
  const hash=createHash('sha256').update(bytes).digest('hex')
  const {dir,name,ext}=path.parse(target)
  const tmp=path.join(dir,'.eco-'+require('node:crypto').randomUUID()+'.partial')
  const out=await f.open(tmp,'wx',0o600)
  try{
    try{await out.writeFile(bytes);await out.sync()}finally{await out.close()}
    if(await checksum(tmp)!==hash)throw Error('Ошибка проверки сохранённого файла')
    for(let i=1;i<=10000;i++){
      const dst=i===1?target:path.join(dir,name+' ('+i+')'+ext)
      try{
        try{await f.link(tmp,dst)}
        catch(e){
          if(!['ENOTSUP','ENOSYS','EPERM','EINVAL','EXDEV','EACCES','UNKNOWN'].includes(e.code))throw e
          await f.copyFile(tmp,dst,fs.constants.COPYFILE_EXCL)
          if(await checksum(dst)!==hash)throw Error('Ошибка копирования. Выберите другой диск.')
        }
        return dst
      }catch(e){if(e.code!=='EEXIST')throw e}
    }
    throw Error('Выберите другое имя')
  }finally{await f.unlink(tmp).catch(()=>{})}
}
module.exports.protectUpgrade=protectUpgrade
module.exports.saveUnique=saveUnique
module.exports.checksum=checksum
