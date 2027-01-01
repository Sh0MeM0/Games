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
// Bound the decoded surface and frame count as well as the wire size.
function validGif(data){
  const prefix='data:image/gif;base64,'
  if(!data.startsWith(prefix))return false
  const b=Buffer.from(data.slice(prefix.length),'base64')
  if(b.length<14||b.length>48000||prefix+b.toString('base64')!==data||!['GIF87a','GIF89a'].includes(b.toString('ascii',0,6)))return false
  const w=b.readUInt16LE(6),h=b.readUInt16LE(8)
  if(!w||!h||w>192||h>192)return false
  const table=flag=>(flag&128)?6<<(flag&7):0
  let i=13+table(b[10]),frames=0
  while(i<b.length){
    const type=b[i++]
    if(type===59)return frames>0&&i===b.length
    if(type===33)i++
    else if(type===44){
      if(++frames>60||i+9>=b.length)return false
      const x=b.readUInt16LE(i),y=b.readUInt16LE(i+2),a=b.readUInt16LE(i+4),c=b.readUInt16LE(i+6)
      if(!a||!c||x+a>w||y+c>h)return false
      i+=9+table(b[i+8])
      if(i>=b.length||b[i]<2||b[i]>8||!b[i+1])return false
      i++
    }else return false
    while(i<b.length&&b[i])i+=1+b[i]
    i++
  }
  return false
}
function savePhoto(sql,key,data){
  if(typeof data!=='string'||data.length>65000||(!validGif(data)&&!/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(data))||
     key!=='photo:'+require('node:crypto').createHash('sha256').update(data).digest('hex'))
    throw Error('Фото повреждено. Выберите его заново.')
  sql('INSERT OR IGNORE INTO avatars(avatar,data) VALUES(?,?)').run(key,data)
}
module.exports.savePhoto=savePhoto
