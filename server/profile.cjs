'use strict'
const animals=require('./avatars.json')
const fields=['name','position','started','birthday','showBirthYear','phone','email','avatar']
function clean(s,max=100,required=false){
  if(typeof s!=='string'||s.trim().length>max||(required&&!s.trim()))throw Error('Проверьте длину и заполнение полей')
  return s.trim()
}
function isoDate(s){
  if(!s)return ''
  if(typeof s!=='string'||!/^\d{4}-\d\d-\d\d$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)throw Error('Неверная дата')
  return s
}
function profile(p){
  const partial=typeof p.birthday==='string'&&/^\d\d-\d\d$/.test(p.birthday)
  const birthday=partial?isoDate('2000-'+p.birthday).slice(5):isoDate(p.birthday)
  const showBirthYear=!!(birthday.length===10&&p.showBirthYear===true)
  if(!partial&&birthday&&Date.parse(birthday)>Date.now()+864e5)throw Error('Дата рождения в будущем')
  return {avatar:avatarKey(p.avatar),name:clean(p.name,100,true),position:clean(p.position??''),started:isoDate(p.started),birthday,showBirthYear,
    phone:clean(p.phone??'',40),email:clean(p.email??'',160)}
}
module.exports={fields,clean,profile}

// Keep photographs out of the roster and sync cursors. The same image is stored
// once, and only the reference travels with ordinary contact changes.
function avatarKey(key=''){
  const animal=typeof key==='string'&&key.startsWith('animal:')&&Object.hasOwn(animals,key.slice(7))
  if(typeof key!=='string'||(key!==''&&!animal&&!/^photo:[0-9a-f]{64}$/.test(key)))
    throw Error('Выберите другую аватарку')
  return key
}
function savePhoto(sql,key,data){
  if(typeof data!=='string'||data.length>65000||!/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(data)||
     key!=='photo:'+require('node:crypto').createHash('sha256').update(data).digest('hex'))
    throw Error('Фото повреждено. Выберите его заново.')
  sql('INSERT OR IGNORE INTO avatars(avatar,data) VALUES(?,?)').run(key,data)
}
module.exports.savePhoto=savePhoto
