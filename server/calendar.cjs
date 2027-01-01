'use strict'
const {randomUUID}=require('node:crypto')
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
module.exports=({db,check,internals})=>{
  db.exec('CREATE TABLE IF NOT EXISTS personal_events(owner INTEGER,id TEXT,day TEXT,note TEXT,version TEXT,seq INTEGER,PRIMARY KEY(owner,id));CREATE INDEX IF NOT EXISTS personal_changes ON personal_events(owner,seq)')
  const latest=db.prepare('SELECT coalesce(max(seq),0) n FROM personal_events WHERE owner=?')
  const rows=db.prepare('SELECT id,day,note,version,seq FROM personal_events WHERE owner=? AND seq>? ORDER BY seq')
  const prior=db.prepare('SELECT version FROM personal_events WHERE owner=? AND id=?')
  const put=db.prepare('INSERT OR REPLACE INTO personal_events VALUES(?,?,?,?,?,?)')
  const clear=db.prepare('DELETE FROM personal_events WHERE owner=?')
  internals.eventChanges=(u,n)=>{
    const seq=latest.get(u.id).n,reset=n<0||n>seq
    return {seq,reset,rows:seq===n?[]:rows.all(u.id,reset?0:n)}
  }
  internals.applyEvents=(u,{seq,reset,rows})=>{
    check(Number.isSafeInteger(seq)&&Array.isArray(rows),'Не получены пометки')
    if(reset)clear.run(u.id)
    for(const row of rows){
      check(uuid.test(row.id)&&uuid.test(row.version)&&row.seq>0&&row.seq<=seq,'Не получена пометка')
      put.run(u.id,row.id,row.day,row.note,row.version,row.seq)
    }
  }
  const list=db.prepare("SELECT id,day,note,version FROM personal_events WHERE owner=? AND note<>'' ORDER BY day,seq")
  return {
    'calendar.list'(u,p){
      const seq=latest.get(u.id).n
      return p.seq===seq?{unchanged:true}:{seq,items:list.all(u.id)}
    },
    'calendar.save'(u,p){
      const id=p.id??randomUUID(),version=p.revision??randomUUID()
      check(typeof id==='string'&&uuid.test(id)&&typeof version==='string'&&uuid.test(version)&&version!==p.version,'Проверьте версию пометки')
      const previous=prior.get(u.id,id)
      check((previous?.version??null)===(p.version??null),'Пометка уже изменилась. Откройте её заново.')
      const day=p.day
      check(typeof day==='string'&&/^(19|20|21)\d\d-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day,'Проверьте дату')
      const note=p.remove===true&&previous?'':p.note?.trim()
      check(typeof note==='string'&&note.length<=1200&&(note||previous&&p.remove===true),'Введите текст до 1200 знаков')
      put.run(u.id,id,day,note,version,latest.get(u.id).n+1)
      return {id,day,note,version}
    }
  }
}
