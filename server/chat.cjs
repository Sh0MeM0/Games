'use strict'
const {createHash,randomUUID}=require('node:crypto')
const {clean}=require('./profile.cjs')
const hash=file=>createHash('sha256').update(file).digest('hex')
const limit=5*1024*1024
function parseMessage(p){
  const text=clean(p.text||'',4000)
  let name='',file=null
  if(p.file){
    name=clean(p.file.name,160,true)
    if(!/^[^<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]+\.(pdf|docx?|xlsx?|pptx?|odt|ods|txt|rtf|csv|dwg|dxf|jpg|jpeg|png|gif|webp|tiff?|zip|rar|7z|mp3|wav|mp4)$/i.test(name)||/^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name))throw Error('Выберите документ, чертёж, изображение, аудио, видео или архив')
    if(typeof p.file.data!=='string'||p.file.data.length>Math.ceil(limit/3)*4)throw Error('Размер файла до 5 МБ')
    file=Buffer.from(p.file.data,'base64')
    if(!file.length||file.length>limit||file.toString('base64')!==p.file.data)throw Error('Файл пуст или повреждён')
  }
  if(!text&&!file)throw Error('Введите сообщение или прикрепите файл')
  const digest=file?hash(file):''
  if(p.file?.digest!=null&&digest!==p.file.digest)throw Error('Контрольная сумма файла не совпадает. Повторите отправку.')
  return {text,name,file,digest}
}
function chat({db,check,sql,person,transaction,internals}){
  db.exec(`
    CREATE TABLE IF NOT EXISTS chats(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, owner INTEGER REFERENCES users(id), pair TEXT UNIQUE, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS chat_members(room INTEGER REFERENCES chats(id), userId INTEGER REFERENCES users(id), since INTEGER NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY(room,userId));
    CREATE INDEX IF NOT EXISTS chat_users ON chat_members(userId,room);
    CREATE TABLE IF NOT EXISTS chat_messages(id INTEGER PRIMARY KEY AUTOINCREMENT, room INTEGER NOT NULL REFERENCES chats(id), author INTEGER NOT NULL REFERENCES users(id), at INTEGER NOT NULL, text TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, file BLOB);
    CREATE INDEX IF NOT EXISTS chat_history ON chat_messages(room,id);
  `)
  if(!sql('PRAGMA table_info(chat_messages)').all().some(c=>c.name==='digest'))db.exec("ALTER TABLE chat_messages ADD COLUMN digest TEXT NOT NULL DEFAULT ''")
  const epoch=randomUUID()
  let counter=0
  const changes=new Map()
  const cutoff=u=>Math.max(new Date(Date.now()).setHours(0,0,0,0),u.noticeStart||0)
  const version=u=>epoch+':'+cutoff(u)+':'+(changes.get(u.id)||0)
  const members=id=>sql('SELECT userId FROM chat_members WHERE room=? ORDER BY userId').all(id).map(v=>v.userId)
  const refresh=(id,extra=[])=>{const stamp=++counter;for(const uid of [...members(id),...extra])changes.set(uid,stamp)}
  function room(u,id){
    check(Number.isSafeInteger(id),'Неверный чат')
    const row=sql('SELECT c.*,m.since,m.seen FROM chats c JOIN chat_members m ON c.id=m.room WHERE c.id=? AND m.userId=?').get(id,u.id)
    check(row,'Нет доступа к переписке')
    return row
  }
  const last=id=>sql('SELECT coalesce(max(id),0) n FROM chat_messages WHERE room=?').get(id).n
  function include(id,ids){
    const from=last(id)
    for(const uid of ids){
      check(Number.isSafeInteger(uid)&&person(uid)?.status==='active','Сотрудник недоступен')
      sql('INSERT OR IGNORE INTO chat_members VALUES(?,?,?,?)').run(id,uid,from,from)
    }
  }
  function remove(id,uid){
    sql('DELETE FROM chat_members WHERE room=? AND userId=?').run(id,uid)
    refresh(id,[uid])
  }
  internals.leaveGroups=uid=>{
    for(const r of sql('SELECT c.id,c.owner FROM chats c JOIN chat_members m ON c.id=m.room WHERE m.userId=? AND c.pair IS NULL').all(uid)){
      remove(r.id,uid)
      if(r.owner===uid)sql('UPDATE chats SET owner=? WHERE id=?').run(members(r.id)[0]||null,r.id)
    }
  }
  const columns='id,room,author,at,text,name,size,digest'
  function list(u){
    const rows=sql('SELECT c.*,m.seen,m.since FROM chats c JOIN chat_members m ON c.id=m.room WHERE m.userId=?').all(u.id)
    return rows.map(({id,title,owner,pair,created,seen,since})=>{
      const latest=sql('SELECT id,at,author,name,substr(text,1,100) text FROM chat_messages WHERE room=? AND id>? ORDER BY id DESC LIMIT 1').get(id,since)
      const unread=sql('SELECT count(*) n FROM chat_messages WHERE room=? AND id>? AND author<>? AND at>=?').get(id,seen,u.id,cutoff(u)).n
      return {id,title,owner,direct:!!pair,members:members(id),created,seen,since,latest,unread}
    }).sort((a,b)=>(b.latest?.at||b.created)-(a.latest?.at||a.created))
  }
  function read(u,{room:id,lastId}){
    const r=room(u,id)
    check(Number.isSafeInteger(lastId)&&lastId>=0&&lastId<=last(id),'Сообщение недоступно')
    if(r.seen<lastId){
      sql('UPDATE chat_members SET seen=? WHERE userId=? AND room=?').run(lastId,u.id,id)
      changes.set(u.id,++counter)
    }
  }
  function send(u,p,at=Date.now()){
    const r=room(u,p.room)
    if(r.pair)check(members(r.id).every(id=>person(id)?.status==='active'),'Сотрудник больше не работает')
    if(p.since!=null)check(p.since===r.since,'Изменился состав группы. Отправьте сообщение заново.')
    const {text,name,file,digest}=parseMessage(p)
    const size=file?.length||0
    const id=sql('INSERT INTO chat_messages(room,author,at,text,name,size,file,digest) VALUES(?,?,?,?,?,?,?,?)').run(r.id,u.id,at,text,name,size,file,digest).lastInsertRowid
    refresh(r.id)
    return {id,room:r.id,author:u.id,at,text,name,size,digest}
  }
  internals.chatVersion=version
  internals.chatList=list
  internals.chatAccess=(u,id,msg=0)=>!!sql('SELECT 1 FROM chat_members WHERE room=? AND userId=? AND (?=0 OR since<?)').get(id,u.id,msg,msg)
  return {
    'chat.list':list,
    'chat.start':(u,p)=>transaction(()=>{
      check(Array.isArray(p.members)&&p.members.length<=300,'Выберите до 300 сотрудников')
      const ids=[...new Set([u.id,...p.members])]
      check(ids.length>=2,'Выберите собеседника')
      const direct=p.direct===true
      check(!direct||ids.length===2,'Выберите одного собеседника')
      const pair=direct?ids.sort((a,b)=>a-b).join(':'):null
      const found=pair&&sql('SELECT id FROM chats WHERE pair=?').get(pair)
      if(found){room(u,found.id);return found}
      const id=sql('INSERT INTO chats(title,owner,pair,created) VALUES(?,?,?,?)').run(direct?'':clean(p.title,90,true),direct?null:u.id,pair,Date.now()).lastInsertRowid
      include(id,ids);refresh(id)
      return {id}
    }),
    'chat.members':(u,p)=>transaction(()=>{
      const r=room(u,p.room)
      check(!r.pair&&r.owner===u.id,'Состав меняет создатель группы')
      check(Array.isArray(p.members)&&p.members.length<=300,'Проверьте список участников')
      const current=members(r.id),next=new Set([u.id,...p.members])
      check(JSON.stringify(current)===JSON.stringify(p.previous),'Состав группы изменился. Откройте её заново.')
      include(r.id,[...next].filter(id=>!current.includes(id)))
      for(const uid of current)if(!next.has(uid))remove(r.id,uid)
      refresh(r.id)
    }),
    'chat.messages'(u,p){
      const r=room(u,p.room)
      check(p.since==null||p.since===r.since,'Нет доступа к переписке')
      const forward=p.after!=null,edge=forward?p.after:(p.before||Number.MAX_SAFE_INTEGER)
      check(Number.isSafeInteger(edge)&&edge>=0)
      const items=forward?sql('SELECT '+columns+' FROM chat_messages WHERE room=? AND id>? ORDER BY id LIMIT 81').all(r.id,Math.max(r.since,edge)):
        sql('SELECT '+columns+' FROM chat_messages WHERE room=? AND id>? AND id<? ORDER BY id DESC LIMIT 81').all(r.id,r.since,edge)
      return {items:forward?items.slice(0,80):items.slice(0,80).reverse(),more:items.length>80}
    },
    'chat.send':send,'chat.read':read,
    'chat.file'(u,p){
      const r=room(u,p.room)
      check(Number.isSafeInteger(p.id)&&p.id>r.since,'Нет доступа к файлу')
      const row=sql('SELECT name,file,digest,size FROM chat_messages WHERE room=? AND id=?').get(r.id,p.id)
      check(row?.file,'Файл недоступен')
      const digest=hash(row.file)
      check(row.file.length===row.size&&(!row.digest||digest===row.digest),'Вложение повреждено. Восстановите файл из копии.')
      if(!row.digest)sql('UPDATE chat_messages SET digest=? WHERE id=?').run(digest,p.id)
      return {name:row.name,digest,data:Buffer.from(row.file).toString('base64')}
    }
  }
}
module.exports=Object.assign(chat,{parseMessage})
