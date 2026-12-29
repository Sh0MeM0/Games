'use strict'
const fields=['name','position','started','birthday','showBirthYear','phone','email']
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
  return {name:clean(p.name,100,true),position:clean(p.position??''),started:isoDate(p.started),birthday,showBirthYear,
    phone:clean(p.phone??'',40),email:clean(p.email??'',160)}
}
module.exports={fields,clean,profile}
