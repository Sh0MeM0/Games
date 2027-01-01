'use strict'
const {DatabaseSync}=require('node:sqlite')
const {randomUUID}=require('node:crypto')
const {intent}=require('../server/task-edits.cjs')
const {parseMessage}=require('../server/chat.cjs')
const {profile,savePhoto}=require('../server/profile.cjs')
const threshold=1_000_000_000_000
const writes=new Set(['calendar.save','tasks.save','tasks.reschedule','tasks.send','tasks.status','tasks.archive','tasks.section','profile.save','reports.save','trips.save',
  'time.heartbeat','time.pause','time.resume','time.stop'])
const reads=new Set(['calendar.list','tasks.mail','tasks.mailFile','reports.month','trips.month','tasks.get','tasks.list','tasks.search','tasks.revision','tasks.news'])
const check=(ok,message='Недостаточно прав')=>{if(!ok)throw Error(message)}

// An employee's cache contains only their authorised rows. No server tokens,
// certificate keys, other employees' reports or administrative tables are copied.
function createReplica({file,send,auto=true,report=()=>{},onRelease=()=>{}}){
  const db=new DatabaseSync(file)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, status TEXT DEFAULT 'active');
    CREATE TABLE IF NOT EXISTS avatars(avatar TEXT PRIMARY KEY,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS attachments(digest TEXT PRIMARY KEY,bytes BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS marks_cache(kind TEXT,topic INTEGER,msg INTEGER,data TEXT,PRIMARY KEY(kind,topic,msg)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS chat_cache(id INTEGER PRIMARY KEY, room INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS chat_by_room ON chat_cache(room,id);
    CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS queue(seq INTEGER PRIMARY KEY AUTOINCREMENT, op TEXT UNIQUE, entity TEXT, action TEXT, payload TEXT, localId INTEGER);
    CREATE INDEX IF NOT EXISTS by_entity ON queue(entity);
    CREATE TABLE IF NOT EXISTS problems(op TEXT PRIMARY KEY, action TEXT, payload TEXT, reason TEXT, at INTEGER);
    CREATE TABLE IF NOT EXISTS aliases(kind TEXT,localId INTEGER,remoteId INTEGER,PRIMARY KEY(kind,localId));
    CREATE TABLE IF NOT EXISTS ids(n INTEGER); INSERT INTO ids SELECT ${threshold} WHERE NOT EXISTS(SELECT 1 FROM ids);`)
  const statements=new Map()
  function sql(q){if(!statements.has(q))statements.set(q,db.prepare(q));return statements.get(q)}
  const get=k=>JSON.parse(sql('SELECT value FROM meta WHERE k=?').get(k)?.value??'null')
  const set=(k,v)=>sql('INSERT OR REPLACE INTO meta VALUES(?,?)').run(k,JSON.stringify(v))
  const pending=entity=>!!sql('SELECT 1 FROM queue WHERE entity=? LIMIT 1').get(entity)
  const resolve=(kind,id)=>sql('SELECT remoteId FROM aliases WHERE kind=? AND localId=?').get(kind,id)?.remoteId??id
  const link=(kind,id,remote)=>sql('INSERT OR REPLACE INTO aliases VALUES(?,?,?)').run(kind,id,remote)
  function atomic(fn){
    db.exec('BEGIN IMMEDIATE')
    try{const result=fn();db.exec('COMMIT');return result}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  if(!get('source'))set('source',randomUUID())
  const source=get('source')
  let directory=get('directory'), people
  function resetPeople(){people=new Map(directory?.people.map(p=>[p.id,p]))}
  resetPeople()
  const internals={}
  const register={db,check,person:id=>people.get(id),internals,localIds:()=>sql('UPDATE ids SET n=n+1 RETURNING n').get().n}
  const actions={...require('../server/tasks.cjs')(register),...require('../server/reports.cjs')(register),...require('../server/trips.cjs')(register),...require('../server/calendar.cjs')(register)}
  let timer,cycle,stopped=false,online=false,failure='',retry=1000,revoked=get('revoked')
  let reviewCount=get('reviewCount')||0,lastSync=get('lastSync'),roster=randomUUID()
  const active=()=>directory?.me.status==='active'
  const queueSize=()=>sql('SELECT count(*) n FROM queue').get().n
  function status(){
    return {online,failure,lastSync,reviewCount,pending:queueSize(),revoked:!!revoked,
      conflicts:sql('SELECT count(*) n FROM problems').get().n}
  }
  function schedule(ms){
    if(!auto||stopped||revoked)return
    clearTimeout(timer)
    timer=setTimeout(()=>sync().catch(()=>{}),ms)
    timer.unref()
  }
  function enqueue(entity,action,payload,localId=null){
    const json=JSON.stringify(payload)
    check(Buffer.byteLength(json)<(action==='chat.send'||action==='tasks.save'&&payload.mail?7600000:950000),'Слишком большой запрос')
    sql('INSERT INTO queue(op,entity,action,payload,localId) VALUES(?,?,?,?,?)').run(randomUUID(),entity,action,json,localId)
    if(!cycle&&(!failure||retry<=2000))schedule(40)
  }
  function storeDirectory(next){
    set('directory',next)
    sql('INSERT OR IGNORE INTO users(id) VALUES(?)').run(next.me.id)
    directory=next
    resetPeople()
    roster=randomUUID()
  }
  function localState(p){
    if(!active())return directory
    const version=roster+actions['tasks.revision'](directory.me)
    if(p.version===version)return {unchanged:true}
    return {...(p.rosterVersion===roster?{}:directory),version,rosterVersion:roster,news:actions['tasks.news'](directory.me)}
  }
  function change(action,p){
    const u=directory.me
    if(action==='profile.save'){
      check(p.id===u.id)
      const v=profile({avatar:u.avatar,...p}),me={...u,...v}
      if(v.avatar!==(u.avatar||'')){
        check(u.avatar!==undefined,'Для аватарок обновите основной ПК и дождитесь синхронизации')
        if(v.avatar.startsWith('photo:'))savePhoto(sql,v.avatar,p.avatarData)
      }
      check(!u.positionId||v.position===u.position,'Изменить назначенную должность может только директор')
      enqueue('profile',action,{...v,previous:profile(u),avatarData:p.avatarData})
      storeDirectory({...directory,me,people:directory.people.map(x=>x.id===u.id?me:x)})
      return null
    }
    if(action.startsWith('time.')){
      const result=actions[action](u,p)
      enqueue('time',action,{paused:p.paused===true,at:result.now})
      signal={at:result.now,kind:!result.active?'idle':result.paused?'pause':'work'}
      return result
    }
    if(action==='calendar.save'){
      check(get('eventsSupport'),'Обновите основной ПК и дождитесь первой синхронизации')
      const result=actions[action](u,p)
      enqueue('event:'+result.id,action,{...p,id:result.id,revision:result.version})
      return result
    }
    if(action==='trips.save'){
      check(get('tripSupport'),'Сначала обновите основной ПК и дождитесь синхронизации')
      const result=actions[action](u,p)
      enqueue('trip:'+result.id,action,{...p,id:result.id,revision:result.version})
      return result
    }
    if(action==='reports.save'){
      const result=actions[action](u,p)
      enqueue('report:'+p.day,action,p,result.updatedAt)
      return result
    }
    if(action==='tasks.save'&&p.mail)check(u.mailTasks,'Сначала обновите основной ПК и дождитесь синхронизации')
    if(action==='tasks.save'&&p.sections)p.sections=p.sections.map(s=>s.id?s:{...s,newId:randomUUID()})
    const prior=p.id&&action!=='tasks.send'?internals.taskForSync(u,p.id):null
    const result=actions[action](u,p)
    if(prior){
      p.edits=intent(action,prior,result)
      if(p.edits.some(c=>c.key.startsWith('part.')&&c.was===null&&c.want?.id))p.knownParts=prior.sections.map(s=>s.id)
    }
    p.occurredAt=action==='tasks.send'?result.createdAt:result.updatedAt
    enqueue('task:'+(p.id||result.id),action,p,result.id)
    return result
  }
  function read(action,p){
    const u=directory.me
    if(action!=='tasks.get'||p.beforeId)return actions[action](u,p)
    const result=actions[action](u,p)
    if(!result.unchanged){
      const last=result.messages.filter(m=>m.id<threshold).at(-1)?.id
      const k='seen:'+p.id
      if(last&&(get(k)||0)<last){
        set(k,last)
        enqueue(k,'tasks.seen',{id:p.id,last})
      }
    }
    return result
  }
  function storeFile(input){
    const {digest,file}=parseMessage({file:input})
    sql('INSERT OR IGNORE INTO attachments VALUES(?,?)').run(digest,file)
    return digest
  }
  async function attachment(p){
    function current(){
      check(!stopped&&!revoked,'Сеанс завершён')
      const r=myRooms().find(r=>r.id===p.room)
      check(r&&Number.isSafeInteger(p.id)&&p.id>r.since,'Нет доступа к файлу')
      const item=JSON.parse(sql('SELECT data FROM chat_cache WHERE room=? AND id=?').get(p.room,p.id)?.data||'null')
      check(item?.name&&item.room===r.id&&item.id===p.id,'Файл недоступен')
      return item
    }
    const item=current()
    if(item.digest){
      const local=sql('SELECT bytes FROM attachments WHERE digest=?').get(item.digest)
      if(local){
        const copy={name:item.name,data:Buffer.from(local.bytes).toString('base64'),digest:item.digest}
        parseMessage({file:copy})
        return copy
      }
    }
    check(online,'Чтобы впервые скачать это вложение, нужен основной ПК')
    const result=await send('chat.file',p)
    const now=current()
    const {file,digest}=parseMessage({file:result})
    check(now.name===result.name&&now.size===file?.length&&(!now.digest||digest===now.digest),'Вложение изменилось. Повторите синхронизацию.')
    atomic(()=>{storeFile(result);cacheMessage({...now,digest})})
    return result
  }
  function cacheMessage(item){
    sql('INSERT OR REPLACE INTO chat_cache VALUES(?,?,?)').run(item.id,item.room,JSON.stringify(item))
  }
  function myRooms(rooms=get('rooms'),uid=directory.me.id){
    return (rooms||[]).filter(r=>r.members?.includes(uid)&&Number.isSafeInteger(r.since))
  }
  function messageAction(action,p){
    const rooms=myRooms()
    if(action==='chat.list'){
      const start=Math.max(new Date(Date.now()).setHours(0,0,0,0),directory.me.noticeStart||0)
      return rooms.map(r=>r.unread&&((r.unreadAsOf??r.latest?.at)<start)?{...r,unread:0}:r)
    }
    const room=rooms.find(r=>r.id===p.room)
    check(room&&(p.since==null||p.since===room.since),'Чат недоступен. Дождитесь синхронизации.')
    if(action==='chat.messages'){
      const rows=sql('SELECT data FROM chat_cache WHERE room=? AND id>? AND id<? ORDER BY id DESC LIMIT 81').all(room.id,room.since,p.before||Number.MAX_SAFE_INTEGER)
      return {items:rows.slice(0,80).reverse().map(r=>JSON.parse(r.data)),more:rows.length>80}
    }
    if(action==='chat.read'){
      if(p.lastId>=threshold||p.lastId<=room.seen)return
      room.seen=p.lastId;room.unread=0
      set('rooms',rooms)
      enqueue('read:'+room.id,action,p)
      return
    }
    check(action==='chat.send')
    const {text,name,file,digest}=parseMessage(p)
    if(file){
      p.file={name,data:p.file.data,digest}
      sql('INSERT OR IGNORE INTO attachments VALUES(?,?)').run(digest,file)
    }
    const m={room:room.id,id:register.localIds(),author:directory.me.id,at:Date.now(),text,name,digest,size:file?.length||0,pending:true}
    enqueue('message:'+m.id,action,{...p,since:room.since,occurredAt:m.at},m.id)
    cacheMessage(m)
    room.latest=m
    set('rooms',[room,...rooms.filter(r=>r!==room)])
    return m
  }
  // A change of membership must take effect even if another download fails
  // or local edits were made while sync.pull was in flight. Keep the outbox.
  function applyMembership(result,uid){
    if(!Array.isArray(result.rooms))return
    const rooms=result.rooms=myRooms(result.rooms,uid)
    const previous=new Map((get('rooms')||[]).map(r=>[r.id,r]))
    const allowed=new Map(rooms.map(r=>[r.id,r.since]))
    atomic(()=>{
      for(const [id,r] of previous)if(allowed.get(id)!==r.since){
        sql('DELETE FROM chat_cache WHERE room=?').run(id)
        sql("DELETE FROM marks_cache WHERE kind='chat' AND topic=?").run(id)
      }
      for(const r of rooms)sql('DELETE FROM chat_cache WHERE room=? AND id<=?').run(r.id,r.since)
      set('rooms',rooms.map(row=>{
        const r={...row,unreadAsOf:Date.now()}
        const old=previous.get(r.id)
        return old?.since===r.since&&old.latest?.pending&&pending('message:'+old.latest.id)?{...r,latest:old.latest}:r
      }))
    })
  }
  async function pullChats(result,next){
    const rooms=result.rooms
    if(!rooms)return
    for(const r of rooms){
      // A receipt can have a higher ID than messages received during an outage.
      // Only a fully downloaded page can advance the inbound cursor.
      let after=Math.max(r.since,get('chatAfter:'+r.id)||0)
      while(after<(r.latest?.id||0)){
        const page=await send('chat.messages',{room:r.id,since:r.since,after})
        if(stopped)return
        if(!page.items.length)break
        atomic(()=>{
          for(const item of page.items){
            check(item.room===r.id&&item.id>r.since,'Изменился доступ к чату')
            if(!item.digest&&item.name){
              const prior=sql('SELECT data FROM chat_cache WHERE room=? AND id=?').get(r.id,item.id)
              if(prior)item.digest=JSON.parse(prior.data).digest||''
            }
            cacheMessage(item)
          }
          after=page.items.at(-1).id
          set('chatAfter:'+r.id,after)
        })
        if(!page.more)break
      }
    }
    next.chatVersion=result.chatVersion
  }
  async function marks(action,p){
    const ids=require('../server/message-marks.cjs').input(p,action,check)
    const uid=directory.me.id,chat=p.kind==='chat'
    function access(){
      check(!stopped&&!revoked&&uid===directory.me.id,'Сеанс завершён')
      if(chat){
        const r=myRooms().find(r=>r.id===p.id)
        check(r&&p.since===r.since&&ids.every(id=>id>r.since),'Нет доступа к переписке')
      }else{
        const t=internals.taskForSync(directory.me,p.id)
        if(action==='messages.react')check(!t.archived&&internals.taskRights(directory.me,t).discuss,'Нет права обсуждать задачу')
      }
      const rows=sql(chat?'SELECT count(*) n FROM chat_cache WHERE room=? AND id IN (SELECT value FROM json_each(?))':
        'SELECT count(*) n FROM task_messages WHERE taskId=? AND id IN (SELECT value FROM json_each(?))').get(p.id,JSON.stringify(ids))
      check(rows.n===ids.length,'Сообщение недоступно')
    }
    access()
    const base='mark:'+p.kind+':'+p.id+':'
    const getMark=id=>sql('SELECT data FROM marks_cache WHERE kind=? AND topic=? AND msg=?').get(p.kind,p.id,id)?.data
    const put=(id,v)=>sql('INSERT OR REPLACE INTO marks_cache VALUES(?,?,?,?)').run(p.kind,p.id,id,JSON.stringify(v))
    const cached=id=>JSON.parse(getMark(id)||'{"seen":[],"reactions":[]}')
    if(action==='messages.info'){
      let remote
      if(online){
        remote=await send(action,p)
        access()
      }
      return atomic(()=>{
        const result={}
        for(const id of ids){
          const value=remote?.[id]
          if(!value||pending(base+id)||pending(base+'view'))result[id]=cached(id)
          else{
            if(getMark(id)!==JSON.stringify(value))put(id,value)
            result[id]=value
          }
        }
        return result
      })
    }
    return atomic(()=>{
      const view=action==='messages.seen',changed=[]
      for(const id of ids){
        const value=cached(id)
        if(view){
          if(value.seen.includes(uid))continue
          value.seen.push(uid)
        }else{
          value.reactions=value.reactions.filter(([user])=>user!==uid)
          if(p.emoji)value.reactions.push([uid,p.emoji])
        }
        put(id,value);changed.push(id)
      }
      if(changed.length)enqueue(base+(view?'view':ids[0]),action,{kind:p.kind,id:p.id,ids:changed,since:p.since,emoji:view?undefined:p.emoji})
    })
  }
  async function call(action,payload={}){
    check(!stopped&&!revoked,'Сеанс завершён')
    if(action==='state'){
      if(!active()){
        try{await sync()}catch(error){
          if(error.message==='Команда недоступна')throw Error('Для первого подключения обновите ЭкоВодПроект на основном ПК до версии 1.4.7.')
          if(error.message.includes('Сеанс завершён'))throw error
          throw Error('Для первой синхронизации включите основной ПК и запустите на нём ЭкоВодПроект. '+error.message)
        }
      }
      check(!revoked,'Сеанс завершён')
      return localState(payload)
    }
    check(active(),'Дождитесь первого подключения к основному ПК')
    const p={...payload}
    if(action==='chat.file')return attachment(p)
    if(['messages.react','messages.seen','messages.info'].includes(action))return marks(action,p)
    if(action==='avatars.get'){
      check(Array.isArray(p.keys)&&p.keys.length<=24)
      const rows={},missing=[]
      const allowed=new Set(directory.people.map(v=>v.avatar).filter(Boolean))
      for(const key of p.keys){
        if(!allowed.has(key))continue
        const local=sql('SELECT data FROM avatars WHERE avatar=?').get(key)
        if(local)rows[key]=local.data
        else missing.push(key)
      }
      if(online&&missing.length){
        const remote=await send(action,{keys:missing})
        check(!stopped&&!revoked,'Сеанс завершён')
        atomic(()=>{for(const key of missing)if(remote[key]){
          savePhoto(sql,key,remote[key])
          rows[key]=remote[key]
        }})
      }
      return rows
    }
    if(['chat.messages','chat.list','chat.send','chat.read'].includes(action))return atomic(()=>messageAction(action,p))
    if(action.startsWith('tasks.')&&p.id)p.id=resolve('task',p.id)
    if(action==='tasks.send'&&p.replyId&&!sql('SELECT 1 FROM task_messages WHERE id=?').get(p.replyId))p.replyId=resolve('message',p.replyId)
    if(action==='reports.month'&&p.userId!==undefined&&p.userId!==directory.me.id){
      check(online,'Нет доступа к чужим отчётам без связи с основным ПК')
      return send(action,p)
    }
    if(reads.has(action))return read(action,p)
    if(writes.has(action))return atomic(()=>change(action,p))
    check(!action.startsWith('sync.'))
    if(!online)throw Error('Для этой операции нужен включённый основной ПК')
    if(action==='calls.join'&&p.taskId)p.taskId=resolve('task',p.taskId)
    const result=await send(action,p)
    if(/^(people|department)\./.test(action)||['chat.start','chat.members','trips.import'].includes(action)){
      // The server already committed the command. Do not lose a one-use
      // invitation if the follow-up directory refresh encounters an outage.
      if(cycle)await cycle.catch(()=>{})
      await sync().catch(()=>{})
    }
    return result
  }
  function renameTask(old,id){
    db.exec('PRAGMA defer_foreign_keys=ON')
    sql('UPDATE tasks SET id=? WHERE id=?').run(id,old)
    sql('UPDATE task_messages SET taskId=? WHERE taskId=?').run(id,old)
    sql('UPDATE task_mail SET taskId=? WHERE taskId=?').run(id,old)
    sql('UPDATE task_reads SET taskId=? WHERE taskId=?').run(id,old)
    sql('UPDATE queue SET entity=? WHERE entity=?').run('task:'+id,'task:'+old)
    link('task',old,id)
    internals.reindex(old)
    internals.reindex(id)
  }
  function discardTask(id){
    sql("DELETE FROM marks_cache WHERE kind='task' AND topic=?").run(id)
    sql('DELETE FROM task_mail WHERE taskId=?').run(id)
    sql('DELETE FROM task_reads WHERE taskId=?').run(id)
    sql('DELETE FROM task_messages WHERE taskId=?').run(id)
    sql('DELETE FROM tasks WHERE id=?').run(id)
    internals.reindex(id)
  }
  function deliver(entry){
    const {action,op,entity}=entry
    const payload=JSON.parse(entry.payload)
    if(action.startsWith('tasks.')&&payload.id)payload.id=resolve('task',payload.id)
    if(action==='tasks.send'&&payload.replyId)payload.replyId=resolve('message',payload.replyId)
    if(action==='reports.save'&&payload.updatedAt)payload.updatedAt=resolve(entity,payload.updatedAt)
    // Legacy hosts must reject this operation instead of silently dropping a letter.
    return {action:action==='tasks.save'&&payload.mail?'tasks.fromMail':action,op,payload,...(entity==='time'?{source,seq:entry.seq}:{})}
  }
  function acknowledge(entry,reply){
    const {op,action,localId,entity}=entry
    if(action==='chat.send'){
      if(!reply.error){
        const {room,file}=JSON.parse(entry.payload),m=reply.message
        check(m&&m.room===room&&m.author===directory.me.id&&Number.isSafeInteger(m.id)&&m.id>0,'Сервер не подтвердил сообщение')
        if(file){
          const digest=storeFile(file)
          check(m.name===file.name&&m.size===Buffer.byteLength(file.data,'base64')&&(!m.digest||digest===m.digest),'Сервер не подтвердил файл. Копия осталась на этом ПК.')
          m.digest=digest
        }
        cacheMessage(m)
      }
      sql('DELETE FROM chat_cache WHERE id=?').run(localId)
    }
    if(reply.reconcile)set('cursor',{})
    if(reply.error){
      // Keep dependent edits together. Never silently overwrite a newer version.
      sql(`INSERT OR IGNORE INTO problems SELECT op,action,payload,?,? FROM queue WHERE entity=? AND (op=? OR ?)`)
        .run(reply.error,Date.now(),entity,op,Number(entity!=='time'))
      if(entity!=='time')sql('DELETE FROM queue WHERE entity=?').run(entity)
      set('cursor',{})
    }else if(action==='tasks.save'&&!JSON.parse(entry.payload).id)renameTask(localId,reply.id)
    else if(action==='tasks.send')link('message',localId,reply.id)
    else if(action==='reports.save')link(entity,localId,reply.stamp)
    sql('DELETE FROM queue WHERE op=?').run(op)
  }
  // Keep the queue on disk. A request can cover up to 60 entries, but there
  // is no lifetime limit on the number of requests. Read large blobs singly.
  function nextBatch(){
    const batch=[],ops=[],reports=new Set()
    let bytes=0
    for(const entry of sql('SELECT * FROM queue ORDER BY seq LIMIT 60').iterate()){
      const size=Buffer.byteLength(entry.payload)+256
      if(batch.length&&bytes+size>512*1024)break
      const op=deliver(entry)
      // Wait until the preceding receipt supplies a real task/message number
      // or the revision for the next save of this particular report.
      if(batch.length&&(op.action.startsWith('tasks.')&&
        (op.payload.id>=threshold||op.payload.replyId>=threshold)||reports.has(entry.entity)))break
      if(op.action==='reports.save'||op.action==='trips.save'||op.action==='calendar.save')reports.add(entry.entity)
      bytes+=size
      batch.push(entry)
      ops.push(op)
      if(bytes>=512*1024)break
    }
    return {batch,ops}
  }
  async function flush(){
    while(!stopped){
      const {batch,ops}=nextBatch()
      if(!batch.length)break
      const replies=await send('sync.push',{ops})
      if(stopped)return
      check(Array.isArray(replies)&&replies.length>0&&replies.length<=batch.length,'Неверный ответ при синхронизации')
      // A failure ends a batch on the host. A malformed response must leave
      // every operation intact so its stable UUID can be retried.
      for(const [i,reply] of replies.entries()){
        const {action}=batch[i]
        check(reply&&typeof reply==='object'&&!Array.isArray(reply)&&
          (reply.error?i===replies.length-1&&typeof reply.error==='string':
           action==='trips.save'||action==='calendar.save'?reply.saved===ops[i].payload.revision:
           action==='reports.save'?Number.isSafeInteger(reply.stamp)&&reply.stamp>0:
           action==='tasks.save'||action==='tasks.send'?Number.isSafeInteger(reply.id)&&reply.id>0&&reply.id<threshold:true),
          'Неполное подтверждение синхронизации')
      }
      atomic(()=>replies.forEach((reply,i)=>acknowledge(batch[i],reply)))
    }
  }
  function replace(table,columns,rows){
    db.exec('DELETE FROM '+table)
    const insert=sql('INSERT INTO '+table+'('+columns.join(',')+') VALUES('+columns.map(()=>'?').join(',')+')')
    for(const row of rows)insert.run(...columns.map(c=>row[c]))
  }
  function history(data){
    replace('work_live',['userId','spanId'],[])
    replace('work_spans',['id','userId','started','ended','kind','reason'],data.work_spans)
    replace('work_live',['userId','spanId'],data.work_live)
    replace('report_entries',['userId','day','body','updatedAt'],data.report_entries)
  }
  function installPage({task,read,rows,letter}){
    const {id}=task
    sql('INSERT INTO tasks VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(id,JSON.stringify(task))
    if(letter)internals.installLetter(id,letter)
    sql('DELETE FROM task_messages WHERE taskId=? AND id>=?').run(id,threshold)
    const insert=sql('INSERT OR IGNORE INTO task_messages(id,taskId,authorId,createdAt,text,system,replyId) VALUES(?,?,?,?,?,?,?)')
    for(const m of rows)insert.run(m.id,id,m.authorId,m.createdAt,m.text,m.system,m.replyId)
    sql('INSERT OR REPLACE INTO task_reads VALUES(?,?,?)').run(id,directory.me.id,Math.max(read,get('seen:'+id)||0))
    internals.reindex(id)
  }
  let offered,signal
  async function pull(){
    const cursor=get('cursor')||{}
    const activity=signal&&Date.now()-signal.at<65000?signal.kind:'idle'
    const result=await send('sync.pull',{...cursor,eventsSince:cursor.eventsSince??-1,tripsSince:cursor.sharedTrips?cursor.tripsSince??-1:-1,activity,updateChannel:'eco-1415'})
    if(stopped)return
    offered=result.release
    if(Number.isSafeInteger(result.reviewCount)&&result.reviewCount!==reviewCount){
      reviewCount=result.reviewCount;set('reviewCount',reviewCount)
    }
    if(result.me?.status==='pending'){storeDirectory(result);return}
    const {state,tasks,plans}=result
    check(state&&result.revision,'Обновите ЭкоВодПроект на основном ПК')
    applyMembership(result,state.me?.id??directory.me.id)
    if(queueSize())return
    const next={...cursor,revision:result.revision}
    atomic(()=>{
      if(state.me){
        const {me,people,departments,positions}=state
        storeDirectory({me,people,departments,positions})
      }
      if(state.version)Object.assign(next,{version:state.version,rosterVersion:state.rosterVersion})
      if(result.events){
        internals.applyEvents(directory.me,result.events)
        next.eventsSince=result.events.seq
        if(!get('eventsSupport'))set('eventsSupport',true)
      }else if(get('eventsSupport'))set('eventsSupport',false)
      if(result.trips){
        internals.applyTrips(result.trips)
        next.tripsSince=result.trips.seq
        next.sharedTrips=result.trips.shared===true
        if(!get('tripSupport'))set('tripSupport',true)
      }else if(get('tripSupport'))set('tripSupport',false)
      if(result.history)history(result.history)
      if(JSON.stringify(plans)!==JSON.stringify(get('plans'))){
        replace('work_plan',['userId','effective','start','end'],plans)
        set('plans',plans)
      }
    })
    if(tasks){
      const known=new Map(sql(`SELECT t.id, EXISTS(SELECT 1 FROM task_mail WHERE taskId=t.id) AS storedMail, (SELECT max(id) FROM task_messages WHERE taskId=t.id AND id<?) AS last,
          (SELECT max(id) FROM task_messages WHERE taskId=t.id) AS top FROM tasks t`).all(threshold).map(r=>[r.id,r]))
      const need=[]
      for(const [id,last,allowed] of tasks){
        const old=known.get(id)
        known.delete(id)
        if(allowed===false&&old?.storedMail)sql('DELETE FROM task_mail WHERE taskId=?').run(id)
        const mail=allowed===true&&!old?.storedMail
        if(old?.last>last){
          atomic(()=>discardTask(id))
          need.push({id,after:0,mail:allowed===true})
        }else if(mail||old?.top!==last||!cursor.revision)need.push({id,after:old?.last||0,mail})
      }
      if(known.size)atomic(()=>{for(const id of known.keys())discardTask(id)})
      while(need.length&&!stopped){
        const pages=await send('sync.pages',{items:need.slice(0,30)})
        if(stopped||queueSize())return
        check(pages.length,'Не удалось получить историю задач')
        atomic(()=>{
          for(const page of pages){
            const item=need.shift()
            check(page.task.id===item.id,'Неверный порядок задач')
            check(!item.mail||page.letter,'Основной ПК не передал письмо')
            installPage(page)
            if(page.more)need.push({id:item.id,after:page.rows.at(-1).id})
          }
        })
      }
    }
    if(!stopped&&!queueSize())await pullChats(result,next)
    if(!stopped&&!queueSize()&&JSON.stringify(next)!==JSON.stringify(cursor))set('cursor',next)
  }
  function sync(){
    if(stopped||revoked)return Promise.reject(Error('Сеанс завершён'))
    if(cycle)return cycle
    clearTimeout(timer)
    cycle=(async()=>{
      try{
        await flush()
        if(!stopped)await pull()
        if(stopped)return
        online=true;retry=1000;failure=''
        lastSync=Date.now()
        if(lastSync-(get('lastSync')||0)>60000)set('lastSync',lastSync)
        // Update failures must never delay or fail normal replication.
        if(active())Promise.resolve().then(()=>{if(!stopped)return onRelease(offered)}).catch(e=>report('update',e))
      }catch(e){
        if(stopped)return
        report('sync',e)
        failure=e.message;online=false
        if(e.message.includes('Сеанс завершён')){revoked=true;set('revoked',true)}
        retry=Math.min(15000,retry*2)
        throw e
      }finally{
        cycle=null
        if(!stopped)schedule(failure?retry+Math.floor(Math.random()*retry*.2):queueSize()?30:3250+Math.floor(Math.random()*500))
      }
    })()
    return cycle
  }
  function close(){if(!stopped){stopped=true;clearTimeout(timer);db.close()}}
  // Stagger idle clients after mass sign-in. First use still calls sync immediately.
  schedule(active()?Math.floor(Math.random()*1400):0)
  return {call,sync,status,close,authenticated:()=>!stopped&&!revoked&&active(),problems:()=>sql('SELECT * FROM problems ORDER BY at DESC LIMIT 100').all(),
    failedAttachment:op=>{
      check(!revoked&&!stopped)
      const row=sql("SELECT payload FROM problems WHERE op=? AND action='chat.send'").get(op)
      check(row,'Вложение недоступно')
      return JSON.parse(row.payload).file
    },
    dismiss:op=>sql('DELETE FROM problems WHERE op=?').run(op)}
}
module.exports={createReplica}
