'use strict'
const letter=require('./letter.cjs')
const {randomUUID} = require('node:crypto')

module.exports = ({db, check, person, internals={}, localIds}) => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY,
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS task_mail (
      taskId INTEGER PRIMARY KEY REFERENCES tasks(id) ON UPDATE CASCADE ON DELETE CASCADE,
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS task_messages (
      id INTEGER PRIMARY KEY, taskId INTEGER NOT NULL REFERENCES tasks(id),
      authorId INTEGER NOT NULL, createdAt INTEGER NOT NULL, text TEXT NOT NULL,
      system INTEGER NOT NULL DEFAULT 0, replyId INTEGER REFERENCES task_messages(id)
    );
    CREATE INDEX IF NOT EXISTS messages_by_task ON task_messages(taskId,id);
    CREATE TABLE IF NOT EXISTS task_reads (
      taskId INTEGER NOT NULL REFERENCES tasks(id), userId INTEGER NOT NULL,
      lastId INTEGER NOT NULL, PRIMARY KEY (taskId,userId)
    );
  `)
  const all = db.prepare('SELECT * FROM tasks ORDER BY id DESC')
  const byId = db.prepare('SELECT * FROM tasks WHERE id=?')
  const create = db.prepare('INSERT INTO tasks(data,id) VALUES (?,?)')
  const update = db.prepare('UPDATE tasks SET data=? WHERE id=?')
  const addMessage = db.prepare(`INSERT INTO task_messages
      (taskId,authorId,createdAt,text,system,replyId,id) VALUES (?,?,?,?,?,?,?)`)
  const messages = db.prepare(`SELECT m.*, r.authorId AS replyAuthorId, r.text AS replyText
      FROM task_messages m LEFT JOIN task_messages r ON r.id=m.replyId
      WHERE m.taskId=? AND m.id<? ORDER BY m.id DESC LIMIT 81`)
  const findReply = db.prepare('SELECT id FROM task_messages WHERE taskId=? AND id=? AND system=0')
  const seen = db.prepare(`INSERT INTO task_reads(taskId,userId,lastId) VALUES (?,?,?)
      ON CONFLICT(taskId,userId) DO UPDATE SET lastId=excluded.lastId WHERE lastId<excluded.lastId`)
  const unread = db.prepare(`SELECT count(*) AS n FROM task_messages
      WHERE taskId=? AND id>coalesce((SELECT lastId FROM task_reads WHERE taskId=? AND userId=?),0)
      AND authorId!=? AND createdAt>=?`)
  const count = db.prepare('SELECT count(*) AS n FROM task_messages WHERE taskId=? AND system=0')
  const latest = db.prepare('SELECT id,createdAt FROM task_messages WHERE taskId=? ORDER BY id DESC LIMIT 1')
  function transaction(fn) {
    db.exec('SAVEPOINT task_change')
    try {
      const result = fn()
      db.exec('RELEASE task_change')
      indexTask(result,true)
      return result
    } catch (e) {
      db.exec('ROLLBACK TO task_change; RELEASE task_change')
      throw e
    }
  }
  function text(value, max, required = false) {
    check(typeof value === 'string' && value.trim().length <= max, 'Допустимо до ' + max + ' символов')
    const s = value.trim()
    check(!required || s, 'Заполните обязательные поля')
    return s
  }
  function deadline(value) {
    if(!value)return null
    if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)){
      check(Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value,'Укажите существующую дату')
      return value
    }
    const d=new Date(date(value))
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
  }
  function date(value) {
    if (!value) return null
    check(typeof value === 'string' && value.length < 60 && Number.isFinite(Date.parse(value)), 'Укажите дату и время')
    return new Date(value).toISOString()
  }
  function id(value) {
    check(Number.isSafeInteger(value) && value > 0, 'Некорректный номер')
    return value
  }
  function member(value, previous, director=false) {
    const p = person(id(value))
    // A named card can be assigned before first login only by the director.
    // On a replica a colleague's unclaimed card may not be in the directory.
    const retain=previous===value&&(!p||p.status==='archived'||p.status==='invited')
    const prepared=director&&p?.status==='invited'&&p.name&&p.name!=='Новый сотрудник'
    check(p?.status==='active'||retain||prepared,'Выберите действующего сотрудника или именную карточку')
    return value
  }
  function members(values, previous = [],director=false) {
    check(Array.isArray(values), 'Проверьте список участников')
    const had=new Set(previous)
    return [...new Set(values)].map(k => member(k, had.has(k) ? k : null,director))
  }
  const broad=u=>u.role==='admin'||u.viewAll===true||u.access?.editAll===true||u.access?.manageRights===true
  const canMove=u=>u.role==='admin'||u.canReschedule===true||u.access?.manageRights===true
  function rights(user, task) {
    const uid = user.id
    const owner = user.role === 'admin' || task.creatorId === uid
    const edit = owner || user.access?.editAll===true || user.access?.manageRights===true || task.responsibleId === uid
    const manage = edit || task.executorId === uid
    const discuss = manage || task.coexecutors.includes(uid) || task.observers.includes(uid)
      || task.sections.some(s => s.assigneeId === uid)
    return {owner, edit, manage, discuss, view:discuss||broad(user), reassign:owner||user.access?.manageRights===true||edit&&user.access?.transfer===true}
  }
  function nextCreator(user,old,value) {
    if (!old) return member(value??user.id,null,user.role==='admin')
    if (value===undefined||value===old.creatorId) return old.creatorId
    check(rights(user,old).reassign,'Нет права менять постановщика задачи')
    return member(value,null,user.role==='admin')
  }
  function transferText(from,to) {
    return 'Постановщик — '+(person(from)?.name||'Сотрудник № '+from)+' → '+person(to).name
  }
  // The explicit list survives section removal. Only section-derived members
  // are released when their last assignment is removed or transferred.
  function team(manual,observers,sections){
    const assigned=new Set(sections.map(s=>s.assigneeId))
    const explicit=new Set(manual)
    const sectionCoexecutors=[...assigned].filter(id=>!explicit.has(id))
    return {sectionCoexecutors,coexecutors:[...manual,...sectionCoexecutors],
      observers:observers.filter(id=>!assigned.has(id))}
  }
  function read(row) {
    const t=JSON.parse(row.data)
    t.due=deadline(t.due)
    for(const s of t.sections)s.due=deadline(s.due)
    // 1.4.1 and earlier stored only manually selected co-executors.
    if(!t.sectionCoexecutors)Object.assign(t,team(t.coexecutors,t.observers,t.sections))
    return {...t,id:row.id}
  }
  // Keep only small summaries and a reverse membership index in memory.
  // Task bodies, messages and the authoritative ACL stay in SQLite.
  const cards=new Map(), byUser=new Map(), changes=new Map()
  const boot=randomUUID()
  let counter=0, globalChange=0
  const cutoff=u=>Math.max(new Date(Date.now()).setHours(0,0,0,0),u.noticeStart||0)
  const revision=u=>[boot,u.id,cutoff(u),broad(u)?'all'+globalChange:0,changes.get(u.id)||0,Number(!!u.access?.editAll)].join(':')
  function indexTask(t,changed){
    const old=cards.get(t.id)
    const mine=new Set([t.responsibleId,t.executorId,...t.coexecutors,...t.sections.map(s=>s.assigneeId)])
    const members=new Set([...mine,t.creatorId,...t.observers])
    const {id,title,creatorId,responsibleId,due,status,archived}=t
    if(changed)globalChange=++counter
    if(old)for(const uid of old.members){
      if(!members.has(uid)){
        const ids=byUser.get(uid)
        ids.delete(id)
        if(!ids.size)byUser.delete(uid)
        changes.set(uid,counter)
      }
    }
    for(const uid of members){
      if(!byUser.has(uid))byUser.set(uid,new Set())
      byUser.get(uid).add(id)
      if(changed)changes.set(uid,counter)
    }
    cards.set(id,{members,mine,hasMail:!!t.hasMail,messages:old?.messages,summary:{
      id,title,creatorId,responsibleId,due,status,archived,executorId:t.executorId,coexecutors:t.coexecutors,
      sectionCount:t.sections.length,doneCount:t.sections.filter(s=>s.done).length
    }})
  }
  for(const row of all.iterate())indexTask(read(row),false)
  function visibleIds(user){
    const ids=broad(user)?cards.keys():byUser.get(user.id)
    return ids?[...ids].sort((a,b)=>b-a):[]
  }
  function search(user,{query}){
    const term=text(query,500,true).toLowerCase()
    const matches=new Map()
    return visibleIds(user).filter(id=>{
      const {members,summary}=cards.get(id)
      if(summary.title.toLowerCase().includes(term)||String(id).includes(term))return true
      for(const uid of members){
        if(!matches.has(uid))matches.set(uid,!!person(uid)?.name.toLowerCase().includes(term))
        if(matches.get(uid))return true
      }
      const t=read(byId.get(id))
      return t.description.toLowerCase().includes(term)||t.sections.some(s=>s.title.toLowerCase().includes(term))
    })
  }
  function load(user, p, right='view', allowArchived=false) {
    const row = byId.get(id(p.id))
    const task = row && read(row)
    check(task && rights(user, task)[right], 'Нет доступа к задаче')
    check(allowArchived || !task.archived, 'Задача в архиве')
    return task
  }
  function checkVersion(task,p) {
    check(task.version === p.version, 'Задача изменилась. Откройте её заново и проверьте данные')
  }
  // During a synchronous queue replay, timestamps describe work on the employee PC.
  const eventTime=()=>internals.occurredAt??Date.now()
  function post(user, task, text, isEvent = true, replyId = null) {
    const item = {taskId:task.id,authorId:user.id,createdAt:eventTime(),text,system:+isEvent,replyId}
    item.id = Number(addMessage.run(task.id,user.id,item.createdAt,text,+isEvent,replyId,localIds?.()??null).lastInsertRowid)
    return item
  }
  function write(user, task, event) {
    const old=task.id&&internals.recordTask?read(byId.get(task.id)):null
    task.updatedAt = eventTime()
    task.version++
    if (task.id) update.run(JSON.stringify(task), task.id)
    else task.id = Number(create.run(JSON.stringify(task),localIds?.()??null).lastInsertRowid)
    internals.recordTask?.(user,old,task)
    post(user,task,event)
    return task
  }
  function formatDate(s) {
    if(s?.length===10)return new Date(s+'T12:00:00').toLocaleDateString('ru-RU',{dateStyle:'long'})
    return s ? new Date(s).toLocaleString('ru-RU',{dateStyle:'long', timeStyle:'short'}) : 'без срока'
  }
  const statuses=['new','active','done']
  function save(user, p) {
    const old = p.id != null ? load(user,p,'edit') : null
    if (old) checkVersion(old,p)
    else check(user.role==='admin'||user.access?.createTasks===true,'Нет права создавать задачи')
    // The designated task owner may differ from the actual author of the event.
    const director=user.role==='admin'
    const creatorId = nextCreator(user,old,p.creatorId)
    const responsibleId = member(p.responsibleId ?? old?.responsibleId ?? creatorId,old?.responsibleId,director)
    const executorId = member(p.executorId ?? old?.executorId ?? responsibleId,old?.executorId,director)
    const status = old?.status ?? p.status ?? 'new'
    check(statuses.includes(status),'Неизвестный статус')
    const start = date(p.start)
    const due = deadline(p.due)
    const startDay = deadline(start)
    check(!start || !due || startDay <= due,'Крайний срок раньше начала работ')
    const inherited=new Set(old?.sectionCoexecutors)
    const manual = p.manualCoexecutors!==undefined
      ? members(p.manualCoexecutors,old?.coexecutors,director)
      : members(p.coexecutors ?? [],old?.coexecutors,director).filter(id=>!inherited.has(id))
    const watchers = members(p.observers ?? [],old?.observers,director)
    const list = p.sections ?? []
    check(Array.isArray(list) && list.length <= 150, 'Добавьте не более 150 разделов')
    const existing = new Set()
    const sections = list.map((item, index)=>{
      check(item && typeof item==='object','Проверьте раздел №'+(index+1))
      const prev = item.id && old?.sections.find(s=>s.id===item.id)
      check(!item.id || (prev && !existing.has(item.id)), 'Проверьте список разделов')
      const sectionId = prev?.id || (typeof item.newId==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(item.newId)?item.newId:randomUUID())
      check(!existing.has(sectionId)&&(!old?.sections.some(v=>v.id===sectionId)||prev),'Повтор номера раздела')
      existing.add(sectionId)
      const title = text(item.title,180,true)
      const sectionDue = deadline(item.due)
      check(!sectionDue || ((!due || sectionDue <= due) && (!start || sectionDue >= startDay)),
        'Срок раздела №' + (index+1) + ' выходит за период задачи')
      const done = !!item.done
      return {id:sectionId,title,due:sectionDue,assigneeId:member(item.assigneeId ?? executorId,prev?.assigneeId,director),
        done,doneAt:done ? prev?.doneAt || eventTime() : null,doneBy:done ? prev?.doneBy || user.id : null}
    })
    const participants=team(manual,watchers,sections)
    const watching=new Set(participants.observers)
    check(!manual.some(k=>watching.has(k)), 'Сотрудник уже указан как соисполнитель')
    if(old&&!canMove(user)){
      check(!old.due||old.due===due,'Нет права менять крайний срок задачи')
      for(const s of old.sections)if(s.due)
        check(sections.some(v=>v.id===s.id&&v.due===s.due),'Нет права менять срок или удалять раздел со сроком')
    }
    check(status !== 'done' || sections.every(s=>s.done), 'Сначала возобновите задачу или отметьте все разделы')
    const task = {
      ...old, title:text(p.title,220,true),description:text(p.description ?? '',8000),
      creatorId,executorId,responsibleId,...participants,start,due,sections,status,
      version:old?.version || 0,createdAt:old?.createdAt || eventTime(),archived:false,
      doneAt:status==='done' ? old?.doneAt || eventTime() : null
    }
    const event = []
    if (!old) event.push('Задача создана')
    else {
      if (due!==old.due) event.push('Крайний срок изменён — '+formatDate(due))
      if (start!==old.start) event.push('Дата начала изменена — '+formatDate(start))
      if (old.creatorId!==creatorId) event.push(transferText(old.creatorId,creatorId))
      if (old.responsibleId!==responsibleId) event.push('Ответственный — '+person(responsibleId).name)
      if (old.executorId!==executorId) event.push('Исполнитель — '+person(executorId).name)
      if (JSON.stringify(sections)!==JSON.stringify(old.sections)) event.push('Список разделов обновлён')
      if (!event.length) event.push('Задача обновлена')
    }
    const packet=p.mail==null?null:letter.normalize(p.mail)
    check(!old||!packet,'Письмо можно добавить только при создании задачи')
    if(packet)task.hasMail=true
    const saved=write(user,task,event.join('\n'))
    if(packet)storeLetter.run(saved.id,JSON.stringify(packet))
    return saved
  }
  function change(action,right,fn) {
    return (user,p)=>transaction(()=>{
      const task = load(user,p,right,action==='archive')
      checkVersion(task,p)
      const message = fn(task,user,p)
      return write(user,task,message)
    })
  }
  // Bound cached rows rather than imposing a limit on employees or projects.
  const newsCache=new Map()
  let cachedRows=0
  function news(u){
    const version=revision(u), previous=newsCache.get(u.id)
    if(previous?.version===version)return previous.items
    if(previous){newsCache.delete(u.id);cachedRows-=previous.items.length+1}
    const items=[]
    for(const id of visibleIds(u)){
      const t=cards.get(id).summary
      if(!t.archived)items.push({id,title:t.title,unread:unread.get(id,id,u.id,u.id,cutoff(u)).n,due:t.status!=='done'?t.due:null})
    }
    newsCache.set(u.id,{version,items})
    cachedRows+=items.length+1
    while(cachedRows>30000){
      const uid=newsCache.keys().next().value
      cachedRows-=newsCache.get(uid).items.length+1
      newsCache.delete(uid)
    }
    return items
  }
  function list(u,p={}){
    const version=revision(u)
    if(p.compact&&p.revision===version)return {unchanged:true,revision:version}
    const current=new Map(news(u).map(v=>[v.id,v.unread]))
    const items=visibleIds(u).map(id=>{
      const card=cards.get(id)
      card.messages??=count.get(id).n
      const extra={unread:current.get(id)??unread.get(id,id,u.id,u.id,cutoff(u)).n,messages:card.messages}
      if(p.compact)return {...card.summary,...extra,mine:card.mine.has(u.id),
        ...(broad(u)?{workers:[...card.mine]}:{})}
      const t=read(byId.get(id))
      return {...t,...extra,permissions:rights(u,t),activityAt:latest.get(id)?.createdAt||t.updatedAt}
    })
    return p.compact?{items,revision:version}:items
  }
  // Only for the replication layer, never exposed in the RPC action map.
  internals.taskVisible=(u,id)=>broad(u)||!!byUser.get(u.id)?.has(id)
  internals.taskSummary=id=>cards.get(id)?.summary
  const storeLetter=db.prepare('INSERT OR REPLACE INTO task_mail(taskId,data) VALUES(?,?)')
  const readLetter=db.prepare('SELECT data FROM task_mail WHERE taskId=?')
  function packet(u,p){
    const t=load(u,p,'discuss',true)
    const row=t.hasMail&&readLetter.get(t.id)
    check(row,'Нет письма. Дождитесь синхронизации с основным ПК.')
    return JSON.parse(row.data)
  }
  internals.installLetter=(id,value)=>storeLetter.run(id,JSON.stringify(letter.normalize(value)))
  internals.packet=packet
  internals.taskManifest=u=>visibleIds(u).map(id=>{
    const card=cards.get(id)
    // Share only the last message number across clients. Membership and
    // permission checks are still specific to each recipient.
    card.last??=latest.get(id)?.id||0
    const row=[id,card.last]
    if(card.hasMail)row.push(card.members.has(u.id)||u.role==='admin'||!!u.access?.editAll||!!u.access?.manageRights)
    return row
  })
  internals.taskRights=rights
  internals.taskForSync=(u,id)=>load(u,{id},'view',true)
  internals.markSeen=(u,id,last)=>{
    load(u,{id},'view',true)
    check(Number.isSafeInteger(last)&&last>0&&last<=(latest.get(id)?.id||0),'Неверный номер сообщения')
    if(seen.run(id,u.id,last).changes)changes.set(u.id,++counter)
  }
  internals.reindex=id=>{
    const row=byId.get(id)
    if(row){
      indexTask(read(row),true)
      cards.get(id).messages=undefined
    }else{
      const card=cards.get(id)
      if(!card)return
      globalChange=++counter
      for(const uid of card.members){byUser.get(uid)?.delete(id);changes.set(uid,counter)}
      cards.delete(id)
    }
  }
  return {
    'tasks.mail':(u,p)=>letter.metadata(packet(u,p)),
    'tasks.mailFile':(u,p)=>{
      const file=packet(u,p).files[p.index]
      check(Number.isSafeInteger(p.index)&&file,'Нет такого вложения')
      require('./chat.cjs').parseMessage({file})
      return file
    },
    'tasks.save': (u,p)=>transaction(()=>save(u,p)),
    'tasks.list': list,
    'tasks.browse':(u,p)=>{
      const stamp=boot+':browse:'+globalChange
      if(p.revision===stamp)return {revision:stamp,unchanged:true}
      return {revision:stamp,items:[...cards.values()].filter(c=>!c.summary.archived&&!c.members.has(u.id)&&!broad(u)).map(c=>({...c.summary,preview:true}))}
    },
    'tasks.preview':(u,p)=>{
      const row=byId.get(id(p.id)),t=row&&read(row)
      check(t&&!t.archived,'Задача недоступна')
      return {id:t.id,title:t.title,description:t.description,start:t.start,due:t.due,status:t.status,
        responsibleId:t.responsibleId,executorId:t.executorId,creatorId:t.creatorId,
        sections:t.sections.map(({title,due,done,assigneeId})=>({title,due,done,assigneeId}))}
    },
    'tasks.search': search,
    'tasks.revision': revision,
    'tasks.news': news,
    'tasks.get': (u,p)=>{
      if(!p.beforeId && p.lastId){
        const taskId=id(p.id)
        check(broad(u)||byUser.get(u.id)?.has(taskId),'Нет доступа к задаче')
        if(latest.get(taskId)?.id===p.lastId)return {unchanged:true}
      }
      const t=load(u,p,'view',true)
      const rows=messages.all(t.id,p.beforeId ? id(p.beforeId) : Number.MAX_SAFE_INTEGER)
      if (!p.beforeId && rows.length && seen.run(t.id,u.id,rows[0].id).changes) changes.set(u.id,++counter)
      return {task:{...t,permissions:rights(u,t)},messages:rows.slice(0,80).reverse(),hasOlder:rows.length>80}
    },
    'tasks.send': (u,p)=>{
      const t=load(u,p,'discuss')
      if (p.replyId) check(findReply.get(t.id,id(p.replyId)),'Сообщение не найдено')
      const message=post(u,t,text(p.text,4000,true),false,p.replyId || null)
      globalChange=++counter
      const card=cards.get(t.id)
      card.last=message.id
      if(card.messages!=null)card.messages++
      for(const uid of card.members)changes.set(uid,counter)
      return message
    },
    'tasks.reschedule':change('reschedule','view',(t,u,p)=>{
      check(canMove(u),'Нет права переносить сроки')
      const creatorId=nextCreator(u,t,p.creatorId)
      const due=p.due===undefined?t.due:deadline(p.due)
      const start=deadline(t.start)
      check(!due||!start||due>=start,'Крайний срок раньше начала работ')
      const changes=[]
      if(t.creatorId!==creatorId)changes.push(transferText(t.creatorId,creatorId))
      t.creatorId=creatorId
      if(t.due!==due)changes.push('Крайний срок изменён — '+formatDate(due))
      t.due=due
      check(Array.isArray(p.sections??[]))
      for(const section of t.sections){
        const patch=p.sections?.find(item=>item.id===section.id)
        const next=patch?deadline(patch.due):section.due
        check(!next||(!due||next<=due)&&(!start||next>=start),'Срок раздела выходит за период задачи')
        if(next!==section.due)changes.push('Срок раздела «'+section.title+'» — '+formatDate(next))
        section.due=next
      }
      check(changes.length,rights(u,t).reassign?'Выберите другого постановщика или измените срок':'Укажите новый срок')
      return changes.join('\n')
    }),
    'tasks.section':change('section','view',(t,u,p)=>{
      const section=t.sections.find(s=>s.id===p.sectionId)
      check(section && (rights(u,t).manage || section.assigneeId===u.id), 'Изменить раздел может его исполнитель или руководитель задачи')
      check(t.status!=='done','Сначала возобновите задачу')
      check(typeof p.done==='boolean','Укажите состояние раздела')
      check(section.done!==p.done,'Этот раздел уже обновлён')
      section.done=p.done
      section.doneAt=p.done ? eventTime() : null
      section.doneBy=p.done ? u.id : null
      if (t.status==='new') t.status='active'
      return (p.done ? 'Раздел готов' : 'Раздел возвращён в работу')+' — '+section.title
    }),
    'tasks.status':change('status','manage',(t,u,p)=>{
      check(statuses.includes(p.status),'Неизвестный статус')
      check(p.status!=='done' || t.sections.every(s=>s.done),'Завершите все разделы задачи')
      const previous=t.status
      t.status=p.status
      t.doneAt=p.status==='done' ? eventTime() : null
      return p.status==='done' ? 'Задача завершена' : p.status==='new' ? 'Новая задача' :
        previous==='done' ? 'Задача возобновлена' : 'Задача взята в работу'
    }),
    'tasks.archive':change('archive','owner',(t,u,p)=>{
      check(typeof p.archived==='boolean' && t.archived!==p.archived, 'Проверьте состояние задачи')
      t.archived=p.archived
      return p.archived ? 'Задача перенесена в архив' : 'Задача восстановлена'
    })
  }
}
