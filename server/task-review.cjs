'use strict'
const {model,changes,value,assign,form,equal,scalar}=require('./task-edits.cjs')
const labels={title:'Название',description:'Описание',start:'Начало работ',due:'Крайний срок',creatorId:'Постановщик',
 responsibleId:'Ответственный',executorId:'Исполнитель',status:'Статус',archived:'Архив',assigneeId:'Исполнитель',done:'Готовность'}
const encode=JSON.stringify,parse=JSON.parse
module.exports=function review({db,check,person,internals,actions,sql,transaction}){
 db.exec(`CREATE TABLE IF NOT EXISTS task_versions(
  taskId INTEGER NOT NULL REFERENCES tasks(id),version INTEGER NOT NULL,actor INTEGER,author TEXT,at INTEGER,received INTEGER,
  kind TEXT NOT NULL,snapshot TEXT NOT NULL,PRIMARY KEY(taskId,version)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS task_section_links(
  taskId INTEGER NOT NULL REFERENCES tasks(id),author INTEGER NOT NULL,local TEXT NOT NULL,remote TEXT NOT NULL,
  PRIMARY KEY(taskId,author,local)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS task_choices(
  id INTEGER PRIMARY KEY,taskId INTEGER NOT NULL REFERENCES tasks(id),field TEXT NOT NULL,
  actor INTEGER NOT NULL,author TEXT NOT NULL,at INTEGER NOT NULL,received INTEGER NOT NULL,
  original TEXT NOT NULL,proposed TEXT NOT NULL,label TEXT NOT NULL,reason TEXT NOT NULL,
  closed INTEGER,decision TEXT,decidedBy TEXT,chosen TEXT);
 CREATE INDEX IF NOT EXISTS task_pending ON task_choices(taskId,field,actor) WHERE closed IS NULL;
 CREATE INDEX IF NOT EXISTS task_mine ON task_choices(actor,id) WHERE closed IS NULL;
 CREATE INDEX IF NOT EXISTS task_decisions ON task_choices(taskId,id DESC);`)
 const admin=u=>check(u.role==='admin','Согласование доступно только на основном ПК')
 const name=id=>person(id)?.name||'Сотрудник № '+id
 const label=(key,t,ref)=>{
  const [family,id,k]=key.split('.')
  if(family==='member')return 'Участие · '+name(Number(id))
  if(family==='part'){
   const part=t.sections.find(s=>s.id===id)||ref
   return 'Раздел «'+(part?.title||'без названия')+'»'+(k?' · '+labels[k]:'')
  }
  return labels[key]
 }
 const insertVersion=sql('INSERT OR IGNORE INTO task_versions VALUES(?,?,?,?,?,?,?,?)')
 let kind=null
 internals.recordTask=(u,old,t)=>{
  if(old)insertVersion.run(t.id,old.version,null,null,old.updatedAt||null,null,'baseline',encode(model(old)))
  insertVersion.run(t.id,t.version,u.id,u.name,t.updatedAt,Date.now(),kind||(old?'edit':'created'),encode(model(t)))
 }
 const pending=sql('SELECT * FROM task_choices WHERE taskId=? AND field=? AND closed IS NULL ORDER BY id')
 const close=sql('UPDATE task_choices SET closed=?,decision=?,decidedBy=?,chosen=? WHERE id=? AND closed IS NULL')
 function add(u,t,c,reason){
  const prev=sql('SELECT * FROM task_choices WHERE taskId=? AND field=? AND actor=? AND closed IS NULL ORDER BY id DESC LIMIT 1').get(t.id,c.key,u.id)
  if(prev&&prev.proposed===encode(c.want))return
  if(prev&&prev.proposed===encode(c.was))close.run(Date.now(),'replaced',u.name,encode(c.want),prev.id)
  sql('INSERT INTO task_choices(taskId,field,actor,author,at,received,original,proposed,label,reason) VALUES(?,?,?,?,?,?,?,?,?,?)')
   .run(t.id,c.key,u.id,u.name,internals.occurredAt||Date.now(),Date.now(),encode(c.was),encode(c.want),label(c.key,t,c.section||c.want||c.was),reason)
 }
 function validate(u,t,action,p,c){
  const [family,id,k]=c.key.split('.')
  const part=family==='part'
  check((scalar.includes(c.key)||/^member\.[1-9]\d*$/.test(c.key)||
    /^part\.[a-f0-9-]{36}(\.(title|assigneeId|due|done))?$/.test(c.key))&&c.was!==undefined&&c.want!==undefined,'Неверное поле')
  const access=internals.taskRights(u,t)
  const due=u.role==='admin'||u.canReschedule||u.access?.manageRights
  const existing=part&&t.sections.find(s=>s.id===id)
  if(action==='tasks.status')check(access.manage&&c.key==='status'&&c.want===p.status)
  else if(action==='tasks.archive')check(access.owner&&c.key==='archived'&&c.want===p.archived)
  else if(action==='tasks.section'){
   check(k==='done'&&p.sectionId===id&&p.done===c.want&&typeof c.want==='boolean')
   check(access.manage||existing?.assigneeId===u.id||(!existing&&c.section?.assigneeId===u.id),'Изменить раздел может его исполнитель или руководитель задачи')
  }else if(action==='tasks.reschedule')check(due&&(c.key==='due'||c.key==='creatorId'||k==='due'))
  else{
   check(action==='tasks.save'&&access.edit&&!['status','archived'].includes(c.key))
   if(c.key==='due'&&t.due&&t.due!==c.want||k==='due'&&existing?.due&&existing.due!==c.want||part&&!k&&existing?.due&&c.want===null)
    check(due,'Нет права менять срок')
  }
  if(c.key==='creatorId')check(access.reassign,'Нет права менять постановщика')
  if(family==='member')check([null,'watch','assist'].includes(c.want))
  if(part&&!k&&c.want!==null)check(c.want?.id===id&&typeof c.want.title==='string'&&c.was===null)
  if(part&&!k&&c.want===null)check(c.was?.id===id)
  if(part&&k&&c.section)check(typeof c.section.done==='boolean')
  if(k==='done')check(typeof c.want==='boolean')
  if(c.key==='title'||c.key==='description'||k==='title')check(typeof c.want==='string')
  if(part&&k)check(c.section?.id===id&&typeof c.section.title==='string')
 }
 function apply(u,t,delta,action){
  const m=model(t)
  for(const c of delta)assign(m,c.key,c.want)
  const p={id:t.id,version:t.version}
  if(action==='tasks.section'){
   const [,sectionId]=delta[0].key.split('.')
   return actions[action](u,{...p,sectionId,done:delta[0].want})
  }
  if(action==='tasks.status')return actions[action](u,{...p,status:m.status})
  if(action==='tasks.archive')return actions[action](u,{...p,archived:m.archived})
  if(action==='tasks.reschedule')return actions[action](u,{...p,due:m.due,creatorId:m.creatorId,sections:m.sections})
  return actions['tasks.save'](u,form(t,m))
 }
 internals.mergeTask=(u,action,p)=>{
  const t=internals.taskForSync(u,p.id),live=model(t)
  check(Array.isArray(p.edits)&&p.edits.length<=1600&&Number.isSafeInteger(p.version),'Неверный формат изменений')
  check(action==='tasks.archive'||!t.archived,'Задача в архиве')
  const safe=[],disputed=[],keys=new Set(),removed=new Map()
  // Two offline additions can have different UUIDs but identical content.
  // Never collapse a row the author had already seen. Translate follow-up
  // edits in this author's queue to the surviving section identifier.
  const link=sql('SELECT remote FROM task_section_links WHERE taskId=? AND author=? AND local=?')
  const known=new Set(Array.isArray(p.knownParts)?p.knownParts:[])
  const claimed=new Set()
  let mapped=false
  for(const c of p.edits){
   check(c&&typeof c.key==='string'&&!keys.has(c.key),'Повтор поля')
   if(c.key.startsWith('part.')){
    const [,id,k]=c.key.split('.')
    const alias=link.get(t.id,u.id,id)?.remote
    if(alias){
     if(p.sectionId===id)p.sectionId=alias
     c.key='part.'+alias+(k?'.'+k:'')
     if(c.section)c.section.id=alias
     if(!k&&c.was)c.was.id=alias
     if(!k&&c.want)c.want.id=alias
     mapped=true
    }
   }
   keys.add(c.key)
   validate(u,t,action,p,c)
   if(c.key.startsWith('part.')&&c.was===null&&c.want?.id&&Array.isArray(p.knownParts)){
    const row=live.sections.find(s=>!known.has(s.id)&&!claimed.has(s.id)&&s.id!==c.want.id&&
      ['title','due','assigneeId','done'].every(k=>s[k]===c.want[k]))
    if(row){
     claimed.add(row.id)
     sql('INSERT OR IGNORE INTO task_section_links VALUES(?,?,?,?)').run(t.id,u.id,c.want.id,row.id)
     mapped=true
     continue
    }
   }
   const current=value(live,c.key)
   if(current===undefined){
    const row='part.'+c.section.id
    if(!removed.has(row))removed.set(row,{key:row,was:c.section,want:{...c.section}})
    removed.get(row).want[c.key.split('.')[2]]=c.want
   }else if(equal(current,c.want)){
    // An identical change needs no new version or system message.
    sql("UPDATE task_choices SET closed=?,decision='replaced',decidedBy=?,chosen=? WHERE taskId=? AND field=? AND actor=? AND proposed=? AND closed IS NULL")
     .run(Date.now(),u.name,encode(c.want),t.id,c.key,u.id,encode(c.was))
   }else if(equal(current,c.was))safe.push(c)
   else disputed.push(c)
  }
  disputed.push(...removed.values())
  const conflict='Есть другая правка этого поля'
  for(const c of disputed)add(u,t,c,conflict)
  let reason=''
  if(safe.length){
   kind=p.version!==t.version||disputed.length?'merge':'edit'
   try{apply(u,t,safe,action)}
   catch(e){
    // Individually valid edits may be incompatible after a concurrent
    // change (e.g. completion and a new unfinished section).
    if(e.code||!/(раньше начала|выходит за период|возобновите|Завершите все разделы|Сначала возобновите)/i.test(e.message))throw e
    reason=e.message
    for(const c of safe)add(u,t,c,reason)
   }finally{kind=null}
  }
  return {id:t.id,reconcile:mapped||!!reason||disputed.length>0||safe.length===0||p.version!==t.version}
 }
 internals.reviewCount=uid=>sql('SELECT count(*) n FROM task_choices WHERE actor=? AND closed IS NULL').get(uid).n
 function current(t,key){return value(model(t),key)??null}
 function group(u,id,field){
  const t=internals.taskForSync(u,id),rows=pending.all(id,field)
  check(rows.length,'Изменения уже рассмотрены. Обновите список.')
  return {id,field,title:t.title,version:t.version,label:rows[0].label,current:current(t,field),archived:t.archived,
   options:rows.map(r=>({id:r.id,author:r.author,actor:r.actor,at:r.at,received:r.received,original:parse(r.original),proposed:parse(r.proposed),reason:r.reason}))}
 }
 function decide(u,p){
  admin(u)
  return transaction(()=>{
   const {id,field,version,choice,latest}=p
   const view=group(u,id,field)
   check(version===view.version&&view.options.at(-1).id===latest,'Задача или варианты изменились. Обновите список и сравните их заново.')
   const t=internals.taskForSync(u,id)
   let want=view.current
   if(choice==='manual'){
    check(['title','description'].includes(field)||field.endsWith('.title'))
    check(typeof p.text==='string')
    want=p.text.trim()
   }else if(choice!=='keep'){
    const selected=view.options.find(o=>o.id===choice)
    check(selected,'Выберите вариант')
    want=selected.proposed
   }
   if(!equal(want,view.current)){
    check(!t.archived||field==='archived','Сначала восстановите задачу из архива')
    kind='decision'
    try{
     const action=field==='archived'?'tasks.archive':field==='status'?'tasks.status':field.endsWith('.done')?'tasks.section':'tasks.save'
     apply(u,t,[{key:field,want}],action)
    }finally{kind=null}
   }
   for(const option of view.options)close.run(Date.now(),choice==='manual'?'manual':choice===option.id?'accepted':'kept',u.name,encode(want),option.id)
   return {id,field,resolved:view.options.length}
  })
 }
 return {
  'host.reviewCount'(u){admin(u);return sql('SELECT count(*) n FROM task_choices WHERE closed IS NULL').get().n},
  'host.reviewList'(u,{before=Number.MAX_SAFE_INTEGER}){
   admin(u)
   const rows=sql('SELECT taskId id,field,max(id) latest,count(*) n,max(received) received FROM task_choices WHERE closed IS NULL GROUP BY taskId,field HAVING max(id)<? ORDER BY latest DESC LIMIT 31').all(before)
   return {more:rows.length>30,items:rows.slice(0,30).map(r=>({...r,title:internals.taskSummary(r.id).title,label:sql('SELECT label FROM task_choices WHERE id=?').get(r.latest).label}))}
  },
  'host.reviewGet'(u,{id,field}){admin(u);return group(u,id,field)},
  'host.reviewDecide':decide,
  'host.taskHistory'(u,{id,before=Number.MAX_SAFE_INTEGER,decisions}){
   admin(u)
   internals.taskForSync(u,id)
   if(decisions){
    const rows=sql('SELECT * FROM task_choices WHERE taskId=? AND id<? ORDER BY id DESC LIMIT 21').all(id,before)
    return {more:rows.length>20,items:rows.slice(0,20).map(r=>({...r,original:parse(r.original),proposed:parse(r.proposed),chosen:parse(r.chosen)}))}
   }
   const rows=sql('SELECT * FROM task_versions WHERE taskId=? AND version<? ORDER BY version DESC LIMIT 16').all(id,before)
   return {more:rows.length>15,items:rows.slice(0,15).map((r,i)=>{
    const snapshot=parse(r.snapshot)
    const diff=rows[i+1]?changes(parse(rows[i+1].snapshot),snapshot):[]
    return {...r,snapshot,diff:diff.map(c=>({...c,label:label(c.key,snapshot,c.section||c.want||c.was)}))}
   })}
  }
 }
}
