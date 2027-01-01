'use strict'
// Separate from unread counters. Merely fetching a thread (or receiving a push)
// must never identify the recipient as having seen an individual message.
const emoji=['👍','❤️','😂','🔥','👏','🎉','😮','😢','👎','🙏']
function input(p,action,check){
  check(['chat','task'].includes(p.kind)&&Number.isSafeInteger(p.id)&&p.id>0,'Неверный чат')
  check(Array.isArray(p.ids)&&p.ids.length>=1&&p.ids.length<=80&&p.ids.every(id=>Number.isSafeInteger(id)&&id>0&&id<1e12),'Проверьте номера сообщений')
  if(action==='messages.react')check(p.ids.length===1&&(emoji.includes(p.emoji)||p.emoji===''),'Выберите реакцию')
  return [...new Set(p.ids)]
}
module.exports=Object.assign(function marks({db,sql,check,internals}){
  db.exec(`CREATE TABLE IF NOT EXISTS message_marks(
    kind TEXT NOT NULL, topic INTEGER NOT NULL, msg INTEGER NOT NULL, user INTEGER NOT NULL,
    viewed INTEGER NOT NULL DEFAULT 0, emoji TEXT NOT NULL DEFAULT '',
    PRIMARY KEY(kind,topic,msg,user)) WITHOUT ROWID`)
  const view=sql(`INSERT INTO message_marks(kind,topic,msg,user,viewed) VALUES(?,?,?,?,1)
    ON CONFLICT(kind,topic,msg,user) DO UPDATE SET viewed=1 WHERE viewed=0`)
  const react=sql(`INSERT INTO message_marks(kind,topic,msg,user,emoji) VALUES(?,?,?,?,?)
    ON CONFLICT(kind,topic,msg,user) DO UPDATE SET emoji=excluded.emoji`)
  function run(u,p,action){
    const ids=input(p,action,check),args=JSON.stringify(ids)
    const chat=p.kind==='chat'
    if(chat){
      const m=sql('SELECT since FROM chat_members WHERE room=? AND userId=?').get(p.id,u.id)
      check(m&&m.since===p.since&&ids.every(id=>id>m.since),'Нет доступа к переписке')
    }else{
      const t=internals.taskForSync(u,p.id)
      if(action==='messages.react')check(!t.archived&&internals.taskRights(u,t).discuss,'Нет права обсуждать задачу')
    }
    const rows=sql(chat?'SELECT id,author FROM chat_messages WHERE room=? AND id IN (SELECT value FROM json_each(?))'
      :'SELECT id,authorId author FROM task_messages WHERE taskId=? AND id IN (SELECT value FROM json_each(?))').all(p.id,args)
    check(rows.length===ids.length,'Сообщение недоступно')
    if(action==='messages.react')return void react.run(p.kind,p.id,ids[0],u.id,p.emoji)
    if(action==='messages.seen'){
      db.exec('SAVEPOINT viewed')
      try{
        for(const row of rows)if(row.author!==u.id)view.run(p.kind,p.id,row.id,u.id)
        db.exec('RELEASE viewed')
      }catch(e){db.exec('ROLLBACK TO viewed; RELEASE viewed');throw e}
      return
    }
    // A former group member cannot appear in a later membership period.
    const marks=sql(`SELECT msg,user,viewed,emoji FROM message_marks
      WHERE kind=? AND topic=? AND msg IN (SELECT value FROM json_each(?))`+
      (chat?' AND EXISTS(SELECT 1 FROM chat_members WHERE room=topic AND userId=user AND since<msg)':'')+
      ' ORDER BY msg,user').all(p.kind,p.id,args)
    const result=Object.fromEntries(ids.map(id=>[id,{seen:[],reactions:[]}]))
    for(const {msg,user,viewed,emoji} of marks){
      if(viewed)result[msg].seen.push(user)
      if(emoji)result[msg].reactions.push([user,emoji])
    }
    return result
  }
  return Object.fromEntries(['messages.info','messages.seen','messages.react'].map(a=>[a,(u,p)=>run(u,p,a)]))
},{input,emoji})
