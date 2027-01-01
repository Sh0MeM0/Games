'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const {createHash}=require('node:crypto')
const {saveUnique,protectUpgrade}=require('../desktop/storage.cjs')
const {createServer}=require('../server/index.cjs')
const {createReplica}=require('../desktop/replica.cjs')
const {request}=require('../desktop/transport.cjs')
function fixture(t){
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'eco-test-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 return dir
}
test('Параллельное сохранение одноимённых файлов без перезаписи',async t=>{
 const dir=fixture(t),target=path.join(dir,'Смета.xlsx')
 fs.writeFileSync(target,'исходный файл')
 const data=Array.from({length:12},(_,i)=>Buffer.alloc(1000,i))
 const files=await Promise.all(data.map(bytes=>saveUnique(target,bytes)))
 assert.equal(new Set(files).size,12)
 assert.equal(fs.readFileSync(target,'utf8'),'исходный файл')
 files.forEach((f,i)=>assert.deepEqual(fs.readFileSync(f),data[i]))
 assert.equal(fs.readdirSync(dir).length,13)
})
test('Каждая новая версия защищает базу с WAL, очередь и ключи. Ошибка копирования останавливает переход',async t=>{
 const root=fixture(t),dir=path.join(root,'data')
 fs.mkdirSync(dir)
 const file=path.join(dir,'employee-aaaa.sqlite')
 const db=new DatabaseSync(file)
 try{
  db.exec("PRAGMA journal_mode=WAL;CREATE TABLE q(item);INSERT INTO q VALUES('изменение')")
  fs.writeFileSync(path.join(root,'client.json'),'{}')
  fs.writeFileSync(path.join(dir,'identity.json'),'{"test":1}')
  for(const version of ['1.4.0','1.4.0','1.5.0'])await protectUpgrade(root,dir,version)
  const base=path.join(dir,'backups')
  assert.equal(fs.readdirSync(base).length,2)
  for(const name of fs.readdirSync(base)){
   const backup=path.join(base,name)
   const copy=new DatabaseSync(path.join(backup,'employee-aaaa.sqlite'),{readOnly:true})
   assert.equal(copy.prepare('SELECT item FROM q').get().item,'изменение')
   copy.close()
   const hashes=JSON.parse(fs.readFileSync(path.join(backup,'verified.json'))).hashes
   for(const name of ['client.json','identity.json','employee-aaaa.sqlite'])assert.equal(hashes[name],createHash('sha256').update(fs.readFileSync(path.join(backup,name))).digest('hex'))
  }
  await assert.rejects(protectUpgrade(root,dir,'1.4.0'),/более новой/)
  fs.writeFileSync(path.join(dir,'orbita.sqlite'),'broken')
  await assert.rejects(protectUpgrade(root,dir,'1.6.0'),/остановлено/)
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'.last-version'))).version,'1.5.0')
  assert.equal(db.prepare('SELECT item FROM q').get().item,'изменение')
 }finally{db.close()}
})
test('Рабочий сервер, автономная копия, потерянный ответ, пропущенные входящие, проверка вложений и аватарок',async t=>{
 const dir=fixture(t),port=47983,password='local-sample',file=path.join(dir,'employee-aabb.sqlite')
 const legacy=process.env.ECO_LEGACY?require(path.resolve(process.env.ECO_LEGACY,'server/index.cjs')):{createServer}
 let server=await legacy.createServer({dir,port}),r,token
 const host=(a,p={})=>server.local(a,p,token)
 const att=(s)=>({name:'Данные.txt',data:Buffer.from(s).toString('base64')})
 try{
  await server.start()
  token=(await server.local('host.setup',{password})).token
  const {id,code}=await host('people.invite',{name:'Тест'})
  const auth={ip:'127.0.0.1',pin:server.fingerprint}
  Object.assign(auth,await request(auth,'join',{code,password},port))
  const {id:room}=await host('chat.start',{direct:true,members:[id]})
  const saved=await host('tasks.save',{title:'Сохранить при обновлении',executorId:id})
  const first=await host('chat.send',{room,file:att('старый')})
  const call=(a,p)=>request(auth,a,p,port)
  let drop=true
  const send=async(a,p)=>{
   const result=await call(a,p)
   if(drop&&a==='sync.push'){drop=false;throw Error('Обрыв после записи')}
   return result
  }
  const open=()=>createReplica({file,auto:false,send})
  r=(process.env.ECO_LEGACY?require(path.resolve(process.env.ECO_LEGACY,'desktop/replica.cjs')).createReplica:createReplica)({file,auto:false,send})
  await r.sync()
  await server.close();server=null
  await r.call('chat.send',{room,file:att('в очереди')})
  r.close()
  await protectUpgrade(dir,dir,require('../desktop/package.json').version)
  server=await createServer({dir,port})
  await server.start()
  token=(await server.local('host.login',{})).token
  assert.equal(auth.pin,server.fingerprint)
  assert.equal((await host('tasks.list'))[0].title,'Сохранить при обновлении')
  const key={id:saved.id}
  const before=(await host('tasks.get',key)).task
  assert(before.permissions.reassign)
  await host('tasks.save',{...before,creatorId:id})
  const middle=await host('chat.send',{room,file:att('входящий')})
  r=open()
  assert.equal(r.status().pending,1)
  await assert.rejects(r.sync(),/Обрыв/)
  r.close();r=open()
  await r.sync()
  assert.equal(r.status().pending,0)
  const current=(await r.call('tasks.get',key)).task
  assert.equal(current.creatorId,id)
  assert.equal(current.responsibleId,saved.responsibleId)
  assert(current.permissions.owner)
  const history=await r.call('chat.messages',{room})
  assert.equal(history.items.length,3)
  assert.equal((await host('chat.messages',{room})).items.length,3)
  assert.equal((await r.call('chat.file',{room,id:first.id})).data,att('старый').data)
  assert.equal((await r.call('chat.file',{room,id:middle.id})).data,att('входящий').data)
  const me=(await r.call('state')).me
  await assert.rejects(r.call('profile.save',{...me,avatar:'animal:toString'}))
  await r.call('profile.save',{...me,avatar:'animal:whale'})
  r.close();r=open()
  assert.equal((await r.call('state')).me.avatar,'animal:whale')
  await r.sync()
  assert.equal((await host('state')).people.find(v=>v.id===me.id).avatar,'animal:whale')
  const avatarData='data:image/jpeg;base64,/9j/2Q=='
  const avatar='photo:'+createHash('sha256').update(avatarData).digest('hex')
  await assert.rejects(r.call('profile.save',{...me,avatar,avatarData:'bad'}))
  await r.call('profile.save',{...me,avatar,avatarData})
  await r.sync()
  assert.equal((await host('avatars.get',{keys:[avatar]}))[avatar],avatarData)
  assert.equal((await host('state')).people.find(v=>v.id===me.id).avatar,avatar)
  assert(!JSON.stringify(await host('state')).includes(avatarData))
  const damaged={...att('ошибка'),digest:'000'}
  await assert.rejects(host('chat.send',{room,file:damaged}),/сумма/)
  r.close();r=open()
  for(const [i,s] of ['старый','входящий','в очереди'].entries())
   assert.equal((await r.call('chat.file',{room,id:history.items[i].id})).data,att(s).data)
  assert.equal((await r.call('avatars.get',{keys:[avatar]}))[avatar],avatarData)
  await server.close();server=null
  const db=new DatabaseSync(path.join(dir,'orbita.sqlite'))
  db.prepare('UPDATE chat_messages SET file=? WHERE id=?').run(Buffer.from('подменили'),middle.id)
  db.close()
  server=await createServer({dir,port})
  token=(await server.local('host.login',{})).token
  const restored=(await host('tasks.get',key)).task
  assert.equal(restored.creatorId,id)
  assert.equal(restored.version,saved.version+1)
  await assert.rejects(host('chat.file',{room,id:middle.id}),/повреждено/)
 }finally{r?.close();await server?.close()}
})
test('Выпуск сохраняет имя хранилища и отдельные режимы установки, обновления и удаления',()=>{
 const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8')
 const setup=read('desktop/setup.nsi'),main=read('desktop/main.cjs')
 const version=require('../desktop/package.json').version
 assert.equal(require('../package.json').version,version)
 assert.match(setup,/Uninstall\\Orbita"/)
 assert.match(setup,/NSD_CreateRadioButton[^\n]+"Обновить"/)
 assert.match(setup,/NSD_CreateRadioButton[^\n]+"Удалить"/)
 assert.doesNotMatch(setup,/RMDir\s+\/r|Delete\s+"[^"]*(?:APPDATA|\.sqlite|\\data\\|\\backups\\)/i)
 assert.match(setup,/!include "\$\{MANIFEST\}"/)
 assert.match(main,/app\.setPath\('userData',path\.join\(app\.getPath\('appData'\),'Orbita'\)\)/)
 const start=main.slice(main.indexOf('async function ready()'))
 assert.match(start,/await storage\.protectUpgrade\([^)]*\)[\s\S]*await openServer\(false\)/)
 assert.match(main,/app\.setAppUserModelId\('ru\.orbita\.workspace'\)/)
})
