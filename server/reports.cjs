'use strict'

// All business dates and cutoffs follow the host clock, even across a DST change.
const ttl = 65000
const pad = n => String(n).padStart(2, '0')
const key = d => [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
const hhmm = d => pad(d.getHours())+':'+pad(d.getMinutes())
const isClock = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
const seconds = ms => Math.floor(ms/1000)
const defaultPlan = {start:'08:30',end:'17:00'}

module.exports = ({db, check, person, internals={}}) => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_spans (
      id INTEGER PRIMARY KEY,
      userId INTEGER NOT NULL REFERENCES users(id),
      started INTEGER NOT NULL,
      ended INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'work' CHECK(kind IN ('work','pause')),
      reason TEXT NOT NULL DEFAULT 'stop'
    );
    CREATE INDEX IF NOT EXISTS work_period ON work_spans (userId,ended);
    CREATE TABLE IF NOT EXISTS work_live (
      userId INTEGER PRIMARY KEY REFERENCES users(id),
      spanId INTEGER UNIQUE NOT NULL REFERENCES work_spans(id)
    );
    CREATE TABLE IF NOT EXISTS work_plan (
      userId INTEGER NOT NULL REFERENCES users(id),
      effective TEXT NOT NULL,
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      PRIMARY KEY (userId,effective)
    );
    CREATE TABLE IF NOT EXISTS report_entries (
      userId INTEGER NOT NULL REFERENCES users(id),
      day TEXT NOT NULL,
      body TEXT NOT NULL,
      updatedAt INTEGER NOT NULL,
      PRIMARY KEY (userId,day)
    );
  `)
  const live = db.prepare('SELECT s.* FROM work_live l JOIN work_spans s ON s.id=l.spanId WHERE l.userId=?')
  const insert = db.prepare("INSERT INTO work_spans(userId,started,ended,kind,reason) VALUES(?,?,?,?,'open')")
  const extend = db.prepare('UPDATE work_spans SET ended=?,reason=? WHERE id=?')
  const attach = db.prepare('INSERT INTO work_live(userId,spanId) VALUES(?,?)')
  const detach = db.prepare('DELETE FROM work_live WHERE userId=?')
  const records = db.prepare('SELECT * FROM work_spans WHERE userId=? AND ended>=? AND started<? ORDER BY started,id')
  const dailyWorked = db.prepare(`SELECT coalesce(sum(max(0,min(ended,?)-max(started,?))),0) AS ms
    FROM work_spans WHERE userId=? AND ended>=? AND started<=? AND kind='work'`)
  const activeById = db.prepare("SELECT id FROM users WHERE id IN (SELECT value FROM json_each(?)) AND status='active'")
  const activePage = db.prepare("SELECT id FROM users WHERE id>? AND status='active' ORDER BY id LIMIT 50")
  const plans = db.prepare('SELECT effective,start,end FROM work_plan WHERE userId=? AND effective<=? ORDER BY effective DESC')
  const entries = db.prepare('SELECT day,body,updatedAt FROM report_entries WHERE userId=? AND day BETWEEN ? AND ?')
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const isLive = (span,now) => span && span.ended <= now && now-span.ended <= ttl

  // Successful replica pulls indicate a live connection even while the work
  // timer is stopped in the tray. This transient signal never writes hours.
  const recent=new Map()
  internals.synced=(uid,activity)=>{
    recent.set(uid,{at:Date.now(),activity:['work','pause','idle'].includes(activity)?activity:null})
  }
  function statusOf(uid,span,now){
    const sync=recent.get(uid)
    if(sync&&now>=sync.at&&now-sync.at<=30000)
      return sync.activity||(isLive(span,now)?span.kind:'idle')
    if(sync)recent.delete(uid)
    return isLive(span,now)?span.kind:'off'
  }

  // Keep the last confirmed timestamp on disk. A lost client never accumulates
  // unconfirmed hours after a crash, network failure or shutdown of the server.
  function tracking(user,action,paused=false,now=Date.now()) {
    const uid = user.id
    recent.delete(uid)
    const todayDate = new Date(now), today = key(todayDate)
    const midnight = todayDate.setHours(0,0,0,0)
    db.exec('SAVEPOINT tracking')
    let current
    try {
      current = live.get(uid)
      if (current && !isLive(current,now)) {
        if(current.kind==='pause')paused=true
        extend.run(current.ended,'lost',current.id)
        detach.run(uid)
        current = null
      }
      const next = action === 'stop' ? null : action === 'pause' ? 'pause'
        : action === 'resume' ? 'work' : current?.kind || (paused?'pause':'work')
      if (current) {
        const closing = next !== current.kind
        extend.run(now,closing ? (next ? 'switch' : 'stop') : 'open',current.id)
        if (closing) {
          detach.run(uid)
          current = null
        }
      }
      if (!current && next) attach.run(uid,insert.run(uid,now,now,next).lastInsertRowid)
      current = live.get(uid)
      db.exec('RELEASE tracking')
    } catch (error) {
      db.exec('ROLLBACK TO tracking; RELEASE tracking')
      throw error
    }
    const worked = dailyWorked.get(now,midnight,uid,midnight,now).ms
    return {now,today,seconds:seconds(worked),active:!!current,paused:current?.kind === 'pause'}
  }

  function member(user,id=user.id) {
    const p=Number.isSafeInteger(id)&&person(id)
    check(p&&(user.id===id || user.role==='admin'||user.access?.reports==='all'||
      user.access?.reports==='department'&&user.departmentId&&p.departmentId===user.departmentId),'Нет доступа к данным сотрудника')
    check(p && ['active','archived'].includes(p.status),'Сотрудник недоступен')
    return p
  }

  function period(month,now){
    const today=key(new Date(now))
    month=month || today.slice(0,7)
    check(typeof month === 'string' && /^(19|20|21)\d\d-(0[1-9]|1[012])$/.test(month),'Неверный месяц')
    const [y,m]=month.split('-').map(Number)
    const start=new Date(y,m-1,1), stop=new Date(y,m,1)
    return {month,today,now,y,m,start:+start,stop:+stop,count:new Date(y,m,0).getDate()}
  }

  // Only process the visible page, without building 31 full report rows, reading
  // report text or loading work schedules for each employee. Split spans on the
  // same local-midnight boundaries as individual reports, including DST days.
  function teamData(userIds,afterId,when){
    if(userIds!==undefined)check(Array.isArray(userIds)&&userIds.length<=50&&
      userIds.every(n=>Number.isSafeInteger(n)&&n>0),'Запросите до 50 сотрудников на странице')
    else check(Number.isSafeInteger(afterId)&&afterId>=0,'Неверный номер сотрудника')
    const page=userIds===undefined?activePage.all(afterId):activeById.all(JSON.stringify(userIds))
    const {today,now,month,y,m,start,stop,count}=when
    const cutoffs=Array.from({length:count+1},(_,i)=>+new Date(y,m-1,i+1))
    const todayIndex=month===today.slice(0,7)?Number(today.slice(-2))-1:-1
    return page.map(({id:userId})=>{
      const current=todayIndex>=0?{first:null,work:0}:null
      const open=live.get(userId)
      const status=statusOf(userId,open,now)
      let work=0,rest=0,days=0,lastWorkDay=-1,previousEnd=null,index=0
      for(const row of records.iterate(userId,start,stop)){
        while(index<count&&row.started>=cutoffs[index+1])index++
        for(let i=index;i<count&&row.ended>=cutoffs[i];i++){
          const a=Math.max(row.started,cutoffs[i]),b=Math.min(row.ended,cutoffs[i+1])
          if(b<a||(a===b&&row.started<cutoffs[i]&&!(open?.id===row.id&&(status==='work'||status==='pause')&&i===todayIndex)))continue
          if(previousEnd!==null&&previousEnd>cutoffs[i]&&a>previousEnd)rest+=a-previousEnd
          previousEnd=b
          if(row.kind==='work'){
            if(lastWorkDay!==i){days++;lastWorkDay=i}
            work+=b-a
            if(i===todayIndex){
              if(current.first===null)current.first=hhmm(new Date(a))
              current.work+=b-a
            }
          }else rest+=b-a
        }
      }
      if(current)current.work=seconds(current.work)
      return {total:{work:seconds(work),rest:seconds(rest),days},status,userId,current}
    })
  }

  function monthData(p,period){
    const {today,now,month,y,m,start,stop,count}=period
    const saved=entries.all(p.id,month+'-01',month+'-31')
    const rows=records.all(p.id,start,stop)
    const schedule=plans.all(p.id,month+'-31')
    const current=live.get(p.id)
    const status=statusOf(p.id,current,now)
    const active=!!current&&(status==='work'||status==='pause')
    const days=[]
    let rawWork=0,rawBreak=0
    for (let i=1;i<=count;i++){
      const left=new Date(y,m-1,i)
      const right=new Date(y,m-1,i+1)
      const day=key(left)
      const weekend=left.getDay()===0 || left.getDay()===6
      const plan=schedule.find(v=>v.effective<=day)||defaultPlan
      const record=saved.find(r=>r.day===day)
      const parts=[]
      let first=null,last=null,work=0,rest=0,previousEnd=null,lastReason=null
      function add(kind,a,b,ongoing=false,lost=false) {
        const ms=b-a
        const part={kind,from:hhmm(new Date(a)),to:b===+right?'24:00':hhmm(new Date(b)),seconds:seconds(ms),ongoing,lost}
        if(kind==='work') {
          if(first===null) first=part.from
          last=part.to
          work+=ms
        } else {
          rest+=ms
        }
        parts.push(part)
      }
      for(const row of rows) {
        if(row.ended<+left || row.started>=+right) continue
        const a=Math.max(+left,row.started)
        const b=Math.min(+right,row.ended)
        const ongoing=!!active && row.id===current.id && day===today
        if(b<a || (a===b && !ongoing && row.started<+left))continue
        if(previousEnd!==null && a>previousEnd) add(lastReason==='lost'?'disconnect':'closed',previousEnd,a)
        lastReason=row.reason==='open'&&!ongoing&&row.ended<+right?'lost':row.reason
        add(row.kind,a,b,ongoing,lastReason==='lost')
        previousEnd=b
      }
      const running=day===today&&!!active
      rawWork+=work
      rawBreak+=rest
      days.push({day,weekend,plan,first,last,running,
        work:seconds(work),rest:seconds(rest),parts,
        body:record?.body||'',updatedAt:record?.updatedAt||0})
    }
    const total={work:seconds(rawWork),rest:seconds(rawBreak),days:days.filter(d=>d.first).length,
      filled:days.filter(d=>d.body).length}
    return {userId:p.id,days,month,today,total,status,tz,plan:plans.get(p.id,today)||defaultPlan}
  }

  function saveEntry(user,{userId,day,body,updatedAt}){
    const p=member(user,userId)
    check(user.id===p.id && p.status==='active','Заполнять можно только свой действующий отчёт')
    check(typeof day==='string' && /^(19|20|21)\d\d-\d\d-\d\d$/.test(day)
      && key(new Date(day+'T12:00:00'))===day,'Неверная дата')
    check(typeof body==='string' && body.length<=5000 && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(body),'Допустимо не более 5000 символов обычного текста')
    const prev=db.prepare('SELECT updatedAt FROM report_entries WHERE userId=? AND day=?').get(p.id,day)
    check((prev?.updatedAt||0)===updatedAt,'Запись изменилась. Скопируйте свой текст и откройте день заново.')
    const stamp=Math.max(Date.now(),updatedAt+1)
    db.prepare(`INSERT INTO report_entries(userId,day,body,updatedAt) VALUES(?,?,?,?)
      ON CONFLICT(userId,day) DO UPDATE SET body=excluded.body,updatedAt=excluded.updatedAt`)
      .run(p.id,day,body.trim(),stamp)
    return {body:body.trim(),day,updatedAt:stamp}
  }

  internals.trackAt=(u,action,{paused,at})=>{
    const last=db.prepare('SELECT ended FROM work_spans WHERE userId=? ORDER BY ended DESC LIMIT 1').get(u.id)?.ended||0
    check(Number.isSafeInteger(at)&&at>=last&&at<=Date.now()+300000,'Проверьте часы компьютера. Интервал пересекается с учтённым временем или относится к будущему.')
    tracking(u,action.slice(5),paused===true,at)
  }
  return {
    'time.heartbeat':(u,p={})=>{
      const now=Date.now()
      // Include only this Windows launch's short startup delay. Never overlap
      // an existing interval or infer time from an earlier login.
      if(Number.isSafeInteger(p.startup)&&p.startup>now-60000&&p.startup<=now&&!live.get(u.id)){
        const end=db.prepare('SELECT max(ended) AS at FROM work_spans WHERE userId=?').get(u.id).at||0
        if(p.startup>=end)return tracking(u,'heartbeat',false,p.startup)
      }
      return tracking(u,'heartbeat',p.paused===true,now)
    },
    'time.pause':u=>tracking(u,'pause'),
    'time.resume':u=>tracking(u,'resume'),
    'time.stop':u=>tracking(u,'stop'),
    'time.plan':(u,{userId,start,end})=>{
      check(u.role==='admin','График может изменить только директор')
      const target=member(u,userId)
      check(target.status==='active','Сотрудник в архиве')
      check(isClock(start)&&isClock(end)&&start<end,'Укажите время в пределах одного дня. Начало должно быть раньше окончания.')
      const today=key(new Date(Date.now()))
      db.prepare(`INSERT INTO work_plan VALUES(?,?,?,?) ON CONFLICT(userId,effective)
        DO UPDATE SET start=excluded.start,end=excluded.end`).run(target.id,today,start,end)
      return {effective:today,start,end}
    },
    'time.team':(user,{month,userIds,afterId=0})=>{
      if(user.role!=='admin'&&user.access?.reports!=='all'){
        check(user.access?.reports==='department'&&Array.isArray(userIds)&&userIds.length<=50,'Нет доступа к сводке')
        for(const id of userIds)member(user,id)
      }
      const when=period(month,Date.now())
      const rows=teamData(userIds,afterId,when)
      return {rows,month:when.month,today:when.today,tz}
    },
    'reports.month':(user,{month,userId})=>monthData(member(user,userId),period(month,Date.now())),
    'reports.save':saveEntry
  }
}
