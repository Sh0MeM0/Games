'use strict'
const {join}=require('node:path')
const fs=require('node:fs')
const storage=require('./storage.cjs')
const labels={
  created:'Новые задачи',tasks:'Изменения задач и сроков',taskChat:'Сообщения в задачах',
  mail:'Новые письма Mail.ru',messages:'Личные и групповые сообщения',groups:'Приглашения в группы',
  reports:'Отчёты сотрудников',people:'Сотрудники и заявки',schedule:'Изменения графика',
  deadlines:'Сроки сегодня и просрочки',birthdays:'Дни рождения',calls:'Видеовстречи',connection:'Связь с основным ПК'
}
module.exports=function notifications({root,icon,rpc,active,background,open,online,report=()=>{},Notification=require('electron').Notification}){
  const file=join(root,'notifications.json')
  let prefs={}
  try{prefs=JSON.parse(fs.readFileSync(file,'utf8'))||{}}catch{}
  const settings=()=>Object.entries(labels).map(([key,title])=>({key,title,enabled:prefs[key]!==false}))
  const change=(key,enabled)=>{
    if(!Object.hasOwn(labels,key)||typeof enabled!=='boolean')throw Error('Неизвестный вид уведомления')
    const next={...prefs,[key]:enabled}
    storage.write(file,next);prefs=next
  }
  const live=new Set()
  function show(item,test=false){
    if(!test&&((item.kind!=='mail'&&!background())||prefs[item.kind]===false))return
    if(!Notification.isSupported()){if(test)throw Error('Уведомления Windows недоступны');return}
    const note=new Notification({title:'ЭкоВодПроект · '+(labels[item.kind]||'Проверка уведомлений'),body:item.body.slice(0,200),icon})
    live.add(note)
    note.on('click',()=>open(item))
    note.once('close',()=>live.delete(note))
    note.once('failed',()=>{live.delete(note);report('notifications',new Error())})
    setTimeout(()=>live.delete(note),90000).unref()
    note.show()
  }
  function display(items){
    const groups=new Map()
    for(const item of items){
      if(!groups.has(item.kind))groups.set(item.kind,[])
      groups.get(item.kind).push(item)
    }
    for(const group of groups.values()){
      const item=group.at(-1)
      show(group.length===1?item:{...item,body:group.length+' событий · '+item.body})
    }
  }
  let after,previousCalls,date,lastOnline,checking=false,key,lastCalls=0
  async function poll(){
    if(checking)return
    const id=active()
    if(!id)return
    if(id!==key){key=id;after=previousCalls=date=lastOnline=undefined;lastCalls=0}
    checking=true
    try{
      const connected=online()
      if(lastOnline!==undefined&&lastOnline!==connected)show({kind:'connection',page:'settings',body:connected?'Связь восстановлена':'Автономный режим. Изменения сохраняются на этом ПК.'})
      lastOnline=connected
      if(!connected)return
      const result=await rpc('notices.poll',{after})
      if(id!==active())return
      after=result.last
      if(background())display(result.items)
      const now=new Date(),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
      if(background()&&date!==today){
        const {people,news}=await rpc('state',{})
        if(id!==active()||!people)return
        const birthdays=people.filter(p=>p.status==='active'&&p.birthday?.slice(-5)===today.slice(5))
        const tasks=news.filter(t=>t.due&&t.due<=today)
        if(birthdays.length)show({kind:'birthdays',page:'calendar',body:birthdays.map(p=>p.name).join(', ')})
        if(tasks.length)show({kind:'deadlines',page:'calendar',body:'Сегодня · '+tasks.filter(t=>t.due===today).length+'   Просрочено · '+tasks.filter(t=>t.due<today).length})
        date=today
      }
      if(prefs.calls!==false&&Date.now()-lastCalls>=12000){
        lastCalls=Date.now()
        const calls=await rpc('calls.list',{})
        if(id!==active())return
        if(previousCalls)display(calls.filter(c=>!c.mine&&!previousCalls.has(c.id)).map(c=>({kind:'calls',body:c.title,page:'calls'})))
        previousCalls=new Set(calls.map(c=>c.id))
      }
    }catch(e){report('notifications',e)}finally{checking=false}
  }
  const timer=setInterval(poll,4500)
  timer.unref()
  function mail(){
    if(active())show({kind:'mail',page:'mail',body:'Во «Входящих» новое письмо. Открыть почту'})
  }
  return {settings,change,poll,mail,test:()=>show({body:'Уведомления работают',page:'settings'},true)}
}
