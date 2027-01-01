'use strict'
const {profile,fields}=require('./profile.cjs')
const taskWrites=new Set(['tasks.save','tasks.reschedule','tasks.status','tasks.archive','tasks.section','tasks.send'])
const tracking=new Set(['time.heartbeat','time.pause','time.resume','time.stop'])

// Each operation and its receipt commit together. Never call arbitrary RPC methods
// from the queue. Check current permissions for every first delivery.
module.exports=({db,check,person,internals,actions,transaction})=>{
  db.exec(`CREATE TABLE IF NOT EXISTS sync_receipts(
    userId INTEGER NOT NULL REFERENCES users(id), op TEXT NOT NULL, reply TEXT NOT NULL,
    PRIMARY KEY(userId,op)) WITHOUT ROWID`)
  // The clock queue is strictly ordered per replica. Keep one high-water mark
  // instead of retaining a new receipt every 20 seconds for every employee.
  db.exec(`CREATE TABLE IF NOT EXISTS sync_clock(userId INTEGER NOT NULL REFERENCES users(id),
    source TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY(userId,source)) WITHOUT ROWID`)
  const clock=db.prepare('SELECT seq FROM sync_clock WHERE userId=? AND source=?')
  const advance=db.prepare('INSERT OR REPLACE INTO sync_clock VALUES(?,?,?)')
  const lookup=db.prepare('SELECT reply FROM sync_receipts WHERE userId=? AND op=?')
  const store=db.prepare('INSERT INTO sync_receipts VALUES(?,?,?)')
  const messages=db.prepare('SELECT * FROM task_messages WHERE taskId=? AND id>? ORDER BY id LIMIT 201')
  const read=db.prepare('SELECT lastId FROM task_reads WHERE taskId=? AND userId=?')
  const plans=db.prepare('SELECT * FROM work_plan WHERE userId=? ORDER BY effective')
  const ledger={
    work_spans:db.prepare('SELECT * FROM work_spans WHERE userId=?'),
    work_live:db.prepare('SELECT * FROM work_live WHERE userId=?'),
    report_entries:db.prepare('SELECT * FROM report_entries WHERE userId=?')
  }
  function apply(u,action,p){
    if(action==='chat.send'){
      const at=Number.isSafeInteger(p.occurredAt)&&p.occurredAt>0&&p.occurredAt<=Date.now()+300000?p.occurredAt:Date.now()
      return {message:actions[action](u,p,at)}
    }
    else if(['chat.read','messages.seen','messages.react'].includes(action))actions[action](u,p)
    else if(tracking.has(action))internals.trackAt(u,action,p)
    else if(action==='tasks.seen')internals.markSeen(u,p.id,p.last)
    else if(taskWrites.has(action)||action==='tasks.fromMail'){
      if(action==='tasks.fromMail'){
        check(!p.id&&p.mail,'Не получены данные письма')
        action='tasks.save'
      }
      if(Number.isSafeInteger(p.occurredAt)&&p.occurredAt>0&&p.occurredAt<=Date.now()+300000)internals.occurredAt=p.occurredAt
      try{
        if(p.id&&p.edits&&action!=='tasks.send')return internals.mergeTask(u,action,p)
        return {id:actions[action](u,p).id}
      }finally{delete internals.occurredAt}
    }
    else if(action==='calendar.save'||action==='trips.save')return {saved:actions[action](u,p).version}
    else if(action==='reports.save')return {stamp:actions[action](u,p).updatedAt}
    else if(action==='profile.save'){
      const current=person(u.id), previous=profile(p.previous), next=profile(p)
      const merged={...current}
      for(const field of fields){
        if(previous[field]===next[field])continue
        check(current[field]===previous[field]||current[field]===next[field],'Карточка уже изменена на основном ПК')
        merged[field]=next[field]
      }
      actions[action](u,{...merged,avatarData:p.avatarData})
    }else throw Error('Эту операцию нельзя отправить из очереди')
    return {}
  }
  function push(u,{ops}){
    check(Array.isArray(ops)&&ops.length>0&&ops.length<=60,'Неверный размер пакета')
    // Replay a run of heartbeats with one disk commit. They do not update
    // the in-memory task or chat indices. Each still keeps its own receipt.
    if(ops.length>1&&ops.every(o=>tracking.has(o?.action)))return transaction(()=>applyBatch(u,ops))
    return applyBatch(u,ops)
  }
  function applyBatch(u,ops){
    const replies=[]
    for(const {op,action,payload,source,seq} of ops){
      check(typeof op==='string'&&/^[a-f0-9-]{36}$/.test(op)&&payload&&typeof payload==='object','Некорректная запись')
      const timed=tracking.has(action)&&typeof source==='string'&&/^[a-f0-9-]{36}$/.test(source)&&Number.isSafeInteger(seq)&&seq>0
      if(timed&&(clock.get(u.id,source)?.seq||0)>=seq){replies.push({});continue}
      const receipt=timed?null:lookup.get(u.id,op)
      if(receipt){replies.push(JSON.parse(receipt.reply));continue}
      db.exec('SAVEPOINT delivery')
      try{
        const result=apply(u,action,payload)
        if(timed)advance.run(u.id,source,seq)
        else store.run(u.id,op,JSON.stringify(result))
        db.exec('RELEASE delivery')
        replies.push(result)
      }catch(e){
        db.exec('ROLLBACK TO delivery; RELEASE delivery')
        if(e.code||e instanceof TypeError)throw e
        replies.push({error:e.message})
        break
      }
    }
    return replies
  }
  function pull(u,{version,rosterVersion,revision,history,chatVersion,activity,tripsSince,eventsSince}){
    internals.synced(u.id,activity)
    const state=actions.state(u,{version,rosterVersion,skipNews:true})
    const stamp=actions['tasks.revision'](u)
    const result={reviewCount:internals.reviewCount(u.id),state,revision:stamp,plans:plans.all(u.id)}
    if(Number.isSafeInteger(eventsSince))result.events=internals.eventChanges(u,eventsSince)
    if(Number.isSafeInteger(tripsSince)){
      result.trips=internals.tripChanges(u,state.me?-1:tripsSince)
    }
    if(internals.chatVersion&&chatVersion!==internals.chatVersion(u)){
      result.chatVersion=internals.chatVersion(u)
      result.rooms=internals.chatList(u)
    }
    if(stamp!==revision)result.tasks=internals.taskManifest(u)
    if(history||!revision||revision.split(':')[0]!==stamp.split(':')[0]){
      result.history={}
      for(const [name,q] of Object.entries(ledger))result.history[name]=q.all(u.id)
    }
    return result
  }
  function pages(u,{items}){
    check(Array.isArray(items)&&items.length<=30,'Неверный размер пакета')
    const pages=[]
    let size=0
    for(const {id,after,mail} of items){
      check(Number.isSafeInteger(after)&&after>=0,'Некорректный номер')
      const task=internals.taskForSync(u,id)
      const rows=messages.all(id,after)
      const page={task,read:read.get(id,u.id)?.lastId||0,rows:rows.slice(0,200),more:rows.length>200}
      if(mail===true)page.letter=internals.packet(u,{id})
      pages.push(page)
      size+=JSON.stringify(page).length
      if(size>600000)break
    }
    return pages
  }
  return {'sync.pull':pull,'sync.pages':pages,'sync.push':push}
}
