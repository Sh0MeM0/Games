'use strict'
const {randomUUID,createHash}=require('node:crypto')
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
module.exports=({db,check,person,internals,transaction,localIds})=>{
  db.exec(`CREATE TABLE IF NOT EXISTS trips(
    id TEXT PRIMARY KEY,day TEXT NOT NULL,author INTEGER NOT NULL,seq INTEGER NOT NULL,
    body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS trips_seq ON trips(seq);
    CREATE INDEX IF NOT EXISTS trips_month ON trips(day);
    CREATE TABLE IF NOT EXISTS trip_imports(digest TEXT PRIMARY KEY,trip TEXT NOT NULL);`)
  const write=db.prepare('INSERT OR REPLACE INTO trips(id,day,author,seq,body) VALUES(?,?,?,?,?)')
  const byId=db.prepare('SELECT body FROM trips WHERE id=?')
  const month=db.prepare('SELECT body FROM trips WHERE day BETWEEN ? AND ? ORDER BY day,rowid')
  const latest=db.prepare('SELECT coalesce(max(seq),0) AS n FROM trips')
  const since=db.prepare('SELECT id,body,seq FROM trips WHERE seq>? ORDER BY seq')
  // The RPC dispatcher admits active employees only. All of them share this calendar.
  function fields(p){
    function text(value='',limit=400){
      check(typeof value==='string'&&value.length<=limit,'Проверьте длину полей выезда')
      return value.trim()
    }
    const day=text(p.day,10)
    check(/^(19|20|21)\d\d-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day,'Проверьте дату выезда')
    const members=p.members??[]
    check(Array.isArray(members)&&members.length<=100&&members.every(id=>Number.isSafeInteger(id)&&id>0),'Проверьте участников')
    const row={day,place:text(p.place,240),object:text(p.object),purpose:text(p.purpose,1500),
      note:text(p.note,1500),names:text(p.names,1000),members:[...new Set(members)],cancelled:p.cancelled===true}
    check(row.object||row.place||row.purpose||row.names||row.members.length||row.note,'Заполните хотя бы одно поле выезда')
    return row
  }
  function save(u,p){
    const id=p.id??randomUUID(),version=p.revision??randomUUID()
    check(typeof id==='string'&&uuid.test(id)&&typeof version==='string'&&uuid.test(version)&&version!==p.version,'Проверьте версию выезда')
    const raw=byId.get(id),prev=raw&&JSON.parse(raw.body)
    check((prev?.version??null)===(p.version??null),'Выезд уже изменён. Откройте свежую запись и проверьте правки.')
    const row=fields(p)
    for(const n of row.members)check(prev?.members.includes(n)||person(n)?.status==='active','Сотрудник недоступен. Проверьте участников выезда.')
    const seq=latest.get().n+1
    const item={...row,id,rank:prev?(prev.rank||0):seq,author:prev?.author??u.id,version,created:prev?.created??Date.now()}
    write.run(id,row.day,item.author,seq,JSON.stringify(item))
    return {...item,editable:true}
  }
  internals.tripChanges=(u,n)=>{
    const seq=latest.get().n,reset=n<0||n>seq,rows=[],removed=[]
    if(n!==seq)for(const record of since.iterate(reset?0:n)){
      const row=JSON.parse(record.body)
      rows.push({...row,seq:record.seq})
    }
    return {seq,reset,rows,removed,shared:true}
  }
  internals.applyTrips=({seq,reset,rows,removed})=>{
    check(Number.isSafeInteger(seq)&&Array.isArray(rows)&&Array.isArray(removed),'Неполный график выездов')
    if(reset)db.exec('DELETE FROM trips')
    if(removed.length){
      const drop=db.prepare('DELETE FROM trips WHERE id=?')
      for(const id of removed)drop.run(id)
    }
    for(const {seq:pos,...row} of rows){
      check(uuid.test(row.id)&&Number.isSafeInteger(pos)&&pos>0&&pos<=seq,'Не удалось получить график')
      write.run(row.id,row.day,row.author,pos,JSON.stringify(row))
    }
  }
  return {
    'trips.month'(u,p){
      check(typeof p.month==='string'&&/^(19|20|21)\d\d-(0[1-9]|1[0-2])$/.test(p.month),'Неверный месяц')
      const rows=month.all(p.month+'-01',p.month+'-31').map(v=>JSON.parse(v.body))
      return rows.map(r=>({...r,editable:true}))
        .sort((a,b)=>a.day.localeCompare(b.day)||a.created-b.created||(a.rank||0)-(b.rank||0)||a.id.localeCompare(b.id))
    },
    'trips.save':save,
    'trips.import'(u,p){
      check(!localIds&&transaction,'Для импорта подключитесь к основному ПК')
      check(Array.isArray(p.rows)&&p.rows.length>0&&p.rows.length<=2500,'Проверьте число строк')
      return transaction(()=>{
        let added=0
        const seen=db.prepare('SELECT 1 FROM trip_imports WHERE digest=?')
        const remember=db.prepare('INSERT INTO trip_imports VALUES(?,?)')
        for(const row of p.rows){
          const value=fields(row)
          const key=createHash('sha256').update(JSON.stringify([row.slot,value])).digest('hex')
          if(seen.get(key))continue
          remember.run(key,save(u,value).id);added++
        }
        return {added,skipped:p.rows.length-added}
      })
    }
  }
}
