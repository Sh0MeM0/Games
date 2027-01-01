'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {refreshIcons}=require('../desktop/windows-icon.cjs')
const {profile}=require('../server/profile.cjs')

test('Все готовые аватарки допустимы в профиле. Незнакомые ключи отклоняются',()=>{
 const avatars=require('../server/avatars.json')
 assert.equal(Object.keys(avatars).length,60)
 assert.equal(new Set(Object.values(avatars).map(a=>a[1])).size,60)
 for(const id of Object.keys(avatars)){
  const avatar='animal:'+id
  assert.equal(profile({name:'Тест',avatar}).avatar,avatar)
 }
 for(const id of ['','__proto__','constructor','cat/','whale ','unknown'])
  assert.throws(()=>profile({name:'Тест',avatar:'animal:'+id}),/аватарку/)
})
test('Обновление ярлыков исправляет только существующие ссылки на свою программу',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eco-icons-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const taskbar=path.join(dir,'Microsoft','Internet Explorer','Quick Launch','User Pinned','TaskBar')
 fs.mkdirSync(taskbar,{recursive:true})
 const file=path.join(dir,'EcoVodProekt.ico'),exe=path.join(dir,'Orbita.exe')
 const touch=name=>fs.writeFileSync(name,'')
 touch(file)
 for(const name of ['Архив.lnk','Старый ярлык.LNK','Нет доступа.lnk','Обновлено.lnk'])touch(path.join(taskbar,name))
 const writes=[]
 const shell={
  readShortcutLink(name){
   if(name.endsWith('Нет доступа.lnk'))throw Error()
   if(name.endsWith('Архив.lnk'))return {target:'other.exe'}
   if(name.endsWith('Обновлено.lnk'))return {target:exe,icon:file,iconIndex:0,appUserModelId:'ru.orbita.workspace'}
   return {target:exe.toLowerCase(),icon:exe}
  },
  writeShortcutLink(...args){writes.push(args)}
 }
 refreshIcons({shell,desktop:dir,appData:dir,startup:path.join(dir,'missing.lnk'),exe,file})
 assert.deepEqual(writes,[[path.join(taskbar,'Старый ярлык.LNK'),'update',{icon:file,iconIndex:0,appUserModelId:'ru.orbita.workspace'}]])
})
