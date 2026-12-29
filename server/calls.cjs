const {randomUUID}=require('node:crypto')
module.exports=({db,check,person})=>{
 const rooms=new Map()
 function permitted(room,u){
  if (!room.taskId)return true
  const row=db.prepare('SELECT data FROM tasks WHERE id=?').get(room.taskId)
  if(!row)return false
  const t=JSON.parse(row.data)
  return u.role==='admin'||[t.creatorId,t.executorId,t.responsibleId,...t.coexecutors,...t.observers,...t.sections.map(s=>s.assigneeId)].includes(u.id)
 }
 function prune(){
  for(const [key,r] of rooms){
   for(const [id,p] of r.peers)if(Date.now()-p.at>24000||person(p.userId)?.status!=='active')r.peers.delete(id)
   if(!r.peers.size)rooms.delete(key)
  }
 }
 const list=r=>({id:r.id,title:r.title,taskId:r.taskId,peers:[...r.peers.values()].map(({id,userId,mic,cam})=>({id,userId,mic,cam}))})
 function current(u,p){
  prune()
  const r=rooms.get(p.id),member=r?.peers.get(p.peer)
  check(member&&member.userId===u.id&&permitted(r,u),'Подключение к встрече завершено')
  return {r,member}
 }
 return {
  'calls.list'(u){prune();return [...rooms.values()].filter(r=>permitted(r,u)).map(r=>({...list(r),mine:r.createdBy===u.id}))},
  'calls.join'(u,p){
   prune()
   let r=rooms.get(p.id)
   if(!r&&p.taskId)r=[...rooms.values()].find(x=>x.taskId===p.taskId)
   if(!r){
    check(!p.id,'Встреча уже завершена')
    check(typeof p.title==='string'&&p.title.trim()&&p.title.length<=240,'Укажите название встречи')
    check(!p.taskId||Number.isInteger(p.taskId))
    r={id:randomUUID(),createdBy:u.id,title:p.title.trim(),taskId:p.taskId||null,peers:new Map()}
   }
   check(permitted(r,u))
   for(const [id,m] of r.peers)if(m.userId===u.id)r.peers.delete(id)
   const peer=randomUUID()
   r.peers.set(peer,{id:peer,userId:u.id,at:Date.now(),mic:!!p.mic,cam:!!p.cam,messages:[]})
   rooms.set(r.id,r)
   return {...list(r),peer}
  },
  'calls.poll'(u,p){
   const {r,member}=current(u,p)
   Object.assign(member,{at:Date.now(),mic:!!p.mic,cam:!!p.cam})
   return {...list(r),messages:member.messages.splice(0)}
  },
  'calls.signal'(u,p){
   const {r,member}=current(u,p)
   const to=r.peers.get(p.to)
   if(!to)return
   check(to!==member&&to.messages.length<150&&JSON.stringify(p.signal||'').length<=64000,'Сигнал недоступен')
   to.messages.push({from:member.id,signal:p.signal})
  },
  'calls.leave'(u,p){const {r}=current(u,p);r.peers.delete(p.peer);prune()}
 }
}
