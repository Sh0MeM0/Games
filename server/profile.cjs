'use strict'
const fields=['name','position','started','birthday','phone','email']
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
  const birthday=isoDate(p.birthday)
  if(birthday&&Date.parse(birthday)>Date.now()+864e5)throw Error('Дата рождения в будущем')
  return {name:clean(p.name,100,true),position:clean(p.position??''),started:isoDate(p.started),birthday,
    phone:clean(p.phone??'',40),email:clean(p.email??'',160)}
}
module.exports={fields,clean,profile}
