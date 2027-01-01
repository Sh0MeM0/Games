'use strict'
const {join}=require('node:path')
const fs=require('node:fs')
const storage=require('./storage.cjs')
const labels={
  cards:'Показывать всплывающие карточки вместо системных уведомлений',updates:'Обновления программы',created:'Новые задачи',tasks:'Изменения задач и сроков',taskChat:'Сообщения в задачах',
  mail:'Новые письма Mail.ru',messages:'Личные и групповые сообщения',groups:'Приглашения в группы',
  reports:'Отчёты сотрудников',people:'Сотрудники и заявки',schedule:'Изменения графика',
  deadlines:'Сроки сегодня и просрочки',birthdays:'Дни рождения',calls:'Видеовстречи',connection:'Связь с основным ПК'
}
module.exports=function notifications({root,icon,rpc,popup,active,background,open,online,sound=()=>{},badge,report=()=>{},Notification=require('electron').Notification}){
  const file=join(root,'notifications.json')
  let prefs={}
  try{prefs=JSON.parse(fs.readFileSync(file,'utf8'))||{}}catch{}
  const settings=()=>Object.entries(labels).map(([key,title])=>({key,title,enabled:prefs[key]!==false}))
  const change=(key,enabled)=>{
    if(!Object.hasOwn(labels,key)||typeof enabled!=='boolean')throw Error('Неизвестный вид уведомления')
    const next={...prefs,[key]:enabled}
    storage.write(file,next);prefs=next
  }
  function sounds(){return {task:1,chat:1,other:1,volume:60,...prefs.sounds}}
  function setSound(category,value){
    if(!['task','chat','other','volume'].includes(category)||!Number.isInteger(value)||value<0||value>(category==='volume'?100:20))throw Error('Проверьте выбранный звук')
    const next={...prefs,sounds:{...sounds(),[category]:value}}
    storage.write(file,next);prefs=next
  }
  function cue(kind){
    const category=['taskChat','messages','groups'].includes(kind)?'chat':['created','tasks','deadlines'].includes(kind)?'task':'other'
    const value=sounds()
    if(value[category]&&value.volume)sound({category,index:value[category],volume:value.volume})
  }
  const live=new Set()
  function show(item,test=false,amount=1){
    if(!test&&prefs[item.kind]===false)return
    if(!test&&amount&&badge&&!badge.add([item]).length)return
    cue(item.kind)
    if(!test&&item.kind!=='mail'&&!background())return
    const title=labels[item.kind]||'Проверка уведомлений',body=item.body.slice(0,200)
    const click=()=>{
      if(!test&&!['tasks','messages','taskChat','created'].includes(item.kind))badge?.clear(item.page,item.room)
      open(item)
    }
    function fallback(){
      if(!Notification.isSupported()){if(test)throw Error('Уведомления Windows недоступны');return}
      const note=new Notification({silent:true,title:'ЭкоВодПроект · '+title,body,icon})
      live.add(note)
      note.on('click',click)
      note.once('close',()=>live.delete(note))
      note.once('failed',()=>{live.delete(note);report('notifications',new Error())})
      setTimeout(()=>live.delete(note),90000).unref()
      note.show()
    }
    if(prefs.cards!==false&&popup)try{
      const card=popup({title,body,kind:item.kind,click,fallback})
      live.add(card)
      card.once('closed',()=>live.delete(card))
      return
    }catch(error){report('notifications',error)}
    fallback()
  }
  function display(items){
    const groups=new Map()
    const enabled=items.filter(item=>prefs[item.kind]!==false)
    for(const item of badge?badge.add(enabled):enabled){
      if(!groups.has(item.kind))groups.set(item.kind,[])
      groups.get(item.kind).push(item)
    }
    for(const group of groups.values()){
      const item=group.at(-1)
      show(group.length===1?item:{...item,body:group.length+' событий · '+item.body},false,0)
    }
  }
  let after,previousCalls,date,lastOnline,checking=false,key,lastCalls=0
  // Minimise/restore is never a reminder trigger. Only a new calendar day is.
  let previousDay
  async function poll(){
    badge?.check()
    if(checking)return
    const id=active()
    if(!id)return
    if(id!==key){key=id;previousDay=undefined;after=previousCalls=date=lastOnline=undefined;lastCalls=0}
    const day=new Date().toDateString()
    if(day!==previousDay){
      for(const note of live)note.close?.()
      live.clear()
      if(previousDay!==undefined){previousCalls=undefined;date=undefined}
      previousDay=day
    }
    checking=true
    try{
      const connected=online()
      if(lastOnline!==undefined&&lastOnline!==connected)show({kind:'connection',page:'settings',body:connected?'Связь восстановлена':'Автономный режим. Изменения сохраняются на этом ПК.'})
      lastOnline=connected
      if(!connected)return
      const result=await rpc('notices.poll',{after})
      if(id!==active()||new Date().toDateString()!==day)return
      after=result.last
      display(result.items)
      const now=new Date(),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
      if(date===undefined){
        const owner=require('node:crypto').createHash('sha256').update(String(id)).digest('hex')
        date=prefs.reminder?.owner===owner?prefs.reminder.day:today
        if(!prefs.reminder||prefs.reminder.owner!==owner){
          prefs={...prefs,reminder:{owner,day:today}};storage.write(file,prefs)
        }
      }
      if(date!==today){
        const {people,news}=await rpc('state',{})
        if(id!==active()||!people)return
        const birthdays=people.filter(p=>p.status==='active'&&p.birthday?.slice(-5)===today.slice(5))
        const tasks=news.filter(t=>t.due&&t.due.slice(0,10)===today)
        if(birthdays.length)show({kind:'birthdays',page:'calendar',body:birthdays.map(p=>p.name).join(', ')})
        if(tasks.length)show({kind:'deadlines',page:'calendar',body:'Срок сегодня · '+tasks.length})
        date=today
        prefs={...prefs,reminder:{...prefs.reminder,day:today}};storage.write(file,prefs)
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
  function update(target){
    if(active())show({kind:'updates',page:'settings',target,body:'Обновить до версии '+target+'? Нажмите, чтобы скачать обновление и перезапустить программу.'})
  }
  return {settings,change,poll,sounds,setSound,mail,update,test:()=>show({body:'Уведомления работают',page:'settings'},true)}
}
