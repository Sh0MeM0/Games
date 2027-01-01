'use strict'
const { DatabaseSync } = require('node:sqlite')
const { randomBytes, scrypt, scryptSync, timingSafeEqual, createHash, createHmac, X509Certificate } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const https = require('node:https')
const os = require('node:os')
const identity = require('./tls.cjs')
const derive = require('node:util').promisify(scrypt)
const check = (v,msg='Недостаточно прав') => { if (!v) throw new Error(msg) }
const digest = value=>createHash('sha256').update(value).digest('hex')
const bytes = n=>randomBytes(n).toString('hex')
function passwordHash(password,salt=bytes(16)) {
  check(typeof password==='string' && password.length<=256 && password.trim().length>=8,'Пароль должен содержать от 8 до 256 символов')
  return salt+'.'+scryptSync(password,salt,64).toString('hex')
}
const {clean,profile,savePhoto}=require('./profile.cjs')
// The director is bound to the primary computer. A delegated administrator
// remains an employee on the network, without authority over the host.
const basic=Object.freeze({manageRights:false,invite:false,assign:false,createTasks:false,scope:'all',reports:'own',editAll:false})
const elevated=Object.freeze({manageRights:true,invite:true,assign:true,createTasks:true,scope:'all',reports:'all',editAll:true})
function permissions(value){
  check(value && ['all','department'].includes(value.scope) &&
    ['manageRights','invite','assign','createTasks'].every(k=>typeof value[k]==='boolean'),'Проверьте выбранные права')
  const {manageRights,invite,assign,createTasks,scope,reports='own',editAll=false}=value
  check(['own','department','all'].includes(reports)&&typeof editAll==='boolean','Проверьте выбранные права')
  const extra={}
  for(const key of ['viewAll','reschedule','transfer']){
    if(value[key]===undefined)continue
    check(typeof value[key]==='boolean','Проверьте выбранные права')
    extra[key]=value[key]
  }
  return manageRights?elevated:{manageRights,invite,assign,createTasks,scope,reports,editAll,...extra}
}
const within=(u,departmentId)=>u.access.scope==='all'||!!u.departmentId&&u.departmentId===departmentId
const canAssign=(u,v)=>u.access.assign&&v?.role==='employee'&&v.status==='active'&&
  u.id!==v.id&&!v.access.manageRights&&(!v.departmentId||within(u,v.departmentId))
const canApprove=u=>u.access.assign&&u.access.invite&&(u.access.scope==='all'||!!u.departmentId)
function ips(){
  return [...new Set(Object.values(os.networkInterfaces()).flat().filter(a=>a&&!a.internal&&a.family==='IPv4'&&!a.address.startsWith('169.254.')).map(a=>a.address))]
}

async function createServer({dir,port=47631,demo=false,internetLink,updates,report=()=>{}}) {
  fs.mkdirSync(dir,{recursive:true})
  const db=new DatabaseSync(path.join(dir,'orbita.sqlite'))
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY,hash TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS departments(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL);
  CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'employee',status TEXT NOT NULL DEFAULT 'active',
    departmentId INTEGER REFERENCES departments(id) ON DELETE SET NULL,position TEXT DEFAULT '',
    birthday TEXT DEFAULT '',started TEXT DEFAULT '', phone TEXT DEFAULT '',email TEXT DEFAULT '',
    createdAt INTEGER NOT NULL, archivedAt INTEGER);
  CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY,userId INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE);
  CREATE TABLE IF NOT EXISTS invites(userId INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,hash TEXT UNIQUE NOT NULL,expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS join_receipts(
    userId INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    ticketHash TEXT UNIQUE NOT NULL,nonce TEXT NOT NULL,expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS internet_invites(userId INTEGER PRIMARY KEY REFERENCES invites(userId) ON DELETE CASCADE, hash TEXT UNIQUE NOT NULL);`)
  const cols=db.prepare('PRAGMA table_info(users)').all()
  if(!cols.some(c=>c.name==='reportHidden'))db.exec('ALTER TABLE users ADD COLUMN reportHidden INTEGER NOT NULL DEFAULT 0')
  if(!cols.some(c=>c.name==='noticeStart'))db.exec('ALTER TABLE users ADD COLUMN noticeStart INTEGER NOT NULL DEFAULT 0')
  if(!cols.some(c=>c.name==='access'))db.exec("ALTER TABLE users ADD COLUMN access TEXT NOT NULL DEFAULT ''")
  if(!cols.some(c=>c.name==='invitedBy'))db.exec("ALTER TABLE users ADD COLUMN invitedBy INTEGER")
  if(!cols.some(c=>c.name==='avatar'))db.exec("ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT ''")
  db.exec('CREATE TABLE IF NOT EXISTS avatars(avatar TEXT PRIMARY KEY,data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS users_avatar ON users(avatar)')
  // Queries here have fixed SQL strings. Reuse prepared statements for every client.
  const statements=new Map()
  const sql=s=>{if(!statements.has(s))statements.set(s,db.prepare(s));return statements.get(s)}
  const positions=require('./positions.cjs')({db,sql,check,permissions,basic,elevated,transaction})
  const withAccess=positions.decorate
  const initialized=()=>!!sql('SELECT id FROM config WHERE id=1').get()
  const person=id=>withAccess(sql('SELECT * FROM users WHERE id=?').get(id))
  const allPeople=()=>sql('SELECT * FROM users ORDER BY id').all().map(withAccess)
  const admin=u=>check(u.role==='admin')
  function transaction(fn){
    db.exec('BEGIN IMMEDIATE')
    try{const data=fn();db.exec('COMMIT');return data}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  function issue(id,token=bytes(32)){
    sql('DELETE FROM join_receipts WHERE userId=?').run(id)
    sql('INSERT OR REPLACE INTO tokens(hash,userId) VALUES(?,?)').run(digest(token),id)
    return {token}
  }
  async function verifyJoin(password) {
    const source=sql('SELECT hash FROM config WHERE id=1').get()?.hash
    const invalid='Неверный пароль сервера'
    check(source&&typeof password==='string'&&password.trim().length>=8&&password.length<=256,invalid)
    const [salt,value]=source.split('.')
    const result=await derive(password,salt,64)
    check(timingSafeEqual(result,Buffer.from(value,'hex'))&&source===sql('SELECT hash FROM config WHERE id=1').get()?.hash,invalid)
  }
  function dept(id){
    if (!id) return null
    check(Number.isInteger(id)&&sql('SELECT id FROM departments WHERE id=?').get(id),'Отдел не найден')
    return id
  }
  function invitation(id){
    sql('DELETE FROM join_receipts WHERE userId=?').run(id)
    const code=bytes(6).toUpperCase()
    sql('INSERT OR REPLACE INTO invites VALUES(?,?,?)').run(id,digest(code),Date.now()+86400000)
    if(internetLink&&!demo){
      const ticket=bytes(32)
      const link=internetLink(ticket)
      if(link){
        sql('INSERT INTO internet_invites VALUES(?,?)').run(id,digest(ticket))
        return {id,code,link}
      }
    }
    return {id,code}
  }
  function consume(found,name,token){
    check(found,'Приглашение недействительно. Оно уже использовано, заменено или истекло. Запросите новую ссылку из той же карточки.')
    const u=person(found.userId)
    check(u?.role==='employee'&&['active','invited'].includes(u.status))
    sql('DELETE FROM invites WHERE userId=?').run(u.id)
    const rename=u.status==='invited'&&u.name==='Новый сотрудник'&&name
    sql("UPDATE users SET status='active',name=coalesce(?,name) WHERE id=?").run(rename?clean(name,100,true):null,u.id)
    // A replacement workstation starts with a clean inbox. Keep actual read receipts intact.
    sql('UPDATE users SET noticeStart=? WHERE id=?').run(Date.now(),u.id)
    return issue(u.id,token)
  }
  // Keep the authenticated actor through nested actions and offline queue replay.
  // Never infer the editor from the affected profile or a client-supplied field.
  const actors=new (require('node:async_hooks').AsyncLocalStorage)()
  db.function('notice_actor',()=>actors.getStore()??null)
  const internals={}
  const register={db,check,person,allPeople,internals,transaction,sql}
  const actions={
    ...require('./tasks.cjs')(register),
    ...require('./reports.cjs')(register),
    ...require('./calendar.cjs')(register),
    ...require('./trips.cjs')(register),
    ...require('./calls.cjs')(register),
    ...require('./chat.cjs')(register),
    ...require('./message-marks.cjs')(register),
    ...require('./notices.cjs')(register),
    'positions.save':positions.save,
    'reports.visibility'(u,{userId,hidden}){
      admin(u)
      check(Number.isSafeInteger(userId)&&typeof hidden==='boolean'&&person(userId)?.status==='active','Выберите действующего сотрудника')
      sql('UPDATE users SET reportHidden=? WHERE id=?').run(+hidden,userId)
      return {userId,hidden}
    },
    state(u,p={}){
      const {peopleRev}=revision.get()
      const newsRev=actions['tasks.revision'](u)
      const rosterVersion=epoch+'.'+u.id+'.'+peopleRev
      const version=rosterVersion+'.'+newsRev
      if(p.version===version)return {unchanged:true}
      // Only include the directory when it changes. Avoid rescanning the staff
      // table for each employee signing in or opening the app.
      let directory
      if(p.rosterVersion!==rosterVersion){
        if(!roster||roster.rev!==peopleRev){
          const departments=sql('SELECT * FROM departments ORDER BY name').all()
          const names=new Map(departments.map(d=>[d.id,d.name]))
          // A display label on the card grants no rights over that department.
          const full=allPeople().map(v=>({...v,departmentName:names.get(v.departmentId)||''}))
          const shared=[],requests=[],manager=[]
          for(const v of full){
            if(v.status==='pending'||v.status==='invited'){requests.push(v);continue}
            const {noticeStart,access,invitedBy,personalRights,canReschedule,positionId,viewAll,...publicData}=v
            const row=v.status==='archived'?{id:v.id,name:v.name,status:v.status}:
              {...publicData,birthday:v.showBirthYear?v.birthday:v.birthday?.slice(-5)||'',...(access.manageRights?{protectedAccount:true}:{})}
            shared.push(row)
            manager.push(v.status==='active'?{...row,access,viewAll,canReschedule}:row)
          }
          roster={rev:peopleRev,full,shared,manager,requests,indices:new Map(shared.map((v,i)=>[v.id,i])),departments}
        }
        let people=roster.full
        if(u.role!=='admin'){
          people=(u.access.manageRights?roster.manager:roster.shared).slice()
          people[roster.indices.get(u.id)]=u
          if(u.access.invite)for(const v of roster.requests){
            if(v.status==='pending'?canApprove(u):u.access.manageRights||v.invitedBy===u.id&&within(u,v.departmentId))people.push(v.status==='invited'?{...v,birthday:v.birthday?.slice(-5)||''}:v)
          }
        }
        const departments=u.viewAll||u.access.reports==='all'||((u.access.assign||u.access.invite)&&u.access.scope==='all')?roster.departments:roster.departments.filter(d=>d.id===u.departmentId)
        directory={me:{...u,mailTasks:true},people,departments,positions:positions.list(u.role==='admin')}
      }
      const news=p.skipNews?undefined:actions['tasks.news'](u,{})
      return {...directory,version,rosterVersion,news}
    },
    'avatars.get'(u,{keys}){
      check(Array.isArray(keys)&&keys.length<=24)
      const rows={}
      for(const key of new Set(keys)){
        check(typeof key==='string'&&/^photo:[a-f0-9]{64}$/.test(key))
        const owners=sql('SELECT id,status,departmentId,invitedBy FROM users WHERE avatar=?').all(key)
        if(owners.some(v=>v.status==='active'||u.role==='admin'||v.status==='invited'&&u.access.invite&&
          (u.access.manageRights||v.invitedBy===u.id&&within(u,v.departmentId))))
          rows[key]=sql('SELECT data FROM avatars WHERE avatar=?').get(key)?.data
      }
      return rows
    },
    'profile.save'(u,p){
      check(p.id===u.id||u.role==='admin')
      const target=person(p.id)
      check(target&&(target.status==='active'||u.role==='admin'&&target.status==='invited'),'Сотрудник недоступен')
      const v=profile({avatar:target.avatar,...p})
      const group=u.role==='admin'?dept(p.departmentId):target.departmentId
      db.exec('SAVEPOINT profile_change')
      try{
        if(v.avatar!==target.avatar&&v.avatar.startsWith('photo:'))savePhoto(sql,v.avatar,p.avatarData)
        positions.bind(u,target,p,v)
        sql('UPDATE users SET name=?,position=?,birthday=?,showBirthYear=?,started=?,phone=?,email=?,avatar=?,departmentId=? WHERE id=?')
          .run(v.name,v.position,v.birthday,Number(v.showBirthYear),v.started,v.phone,v.email,v.avatar,group,p.id)
        db.exec('RELEASE profile_change')
      }catch(e){db.exec('ROLLBACK TO profile_change; RELEASE profile_change');throw e}
    },
    'department.save'(u,p){
      check(u.access.manageRights)
      const name=clean(p.name,90,true)
      check(!sql('SELECT id FROM departments WHERE name=? AND id<>?').get(name,p.id||0),'Такой отдел уже есть')
      if (p.id) sql('UPDATE departments SET name=? WHERE id=?').run(name,dept(p.id))
      else return {id:sql('INSERT INTO departments(name) VALUES(?)').run(name).lastInsertRowid}
    },
    'department.delete'(u,p){
      admin(u)
      sql('DELETE FROM departments WHERE id=?').run(dept(p.id))
    },
    'people.invite'(u,p){
      const departmentId=dept(p.departmentId)
      check(u.access.invite&&within(u,departmentId),'Нет права приглашать в выбранный отдел')
      return transaction(()=>{
        const name=clean(p.name??'',100,p.prepare===true)||'Новый сотрудник'
        const id=sql("INSERT INTO users(name,status,departmentId,createdAt,invitedBy) VALUES(?,'invited',?,?,?)").run(name,departmentId,Date.now(),u.id).lastInsertRowid
        if(p.prepare){
          admin(u)
          actions['profile.save'](u,{...p,id})
          if(p.later)return {id}
        }
        return invitation(id)
      })
    },
    'people.access'(u,p){
      check(u.access.manageRights&&p.id!==u.id)
      const v=person(p.id)
      check(v?.role==='employee'&&v.status==='active')
      const access=permissions(p.access)
      if(u.role!=='admin')check(!v.access.manageRights&&!access.manageRights,'Администраторов назначает директор')
      if(p.previous)check(JSON.stringify(permissions(p.previous))===JSON.stringify(v.access),'Права изменились. Откройте карточку заново.')
      return transaction(()=>{
        if(p.inherit)check(u.role==='admin'&&v.positionId)
        sql('UPDATE users SET access=? WHERE id=?').run(p.inherit?'':JSON.stringify(access),v.id)
        // Previously issued codes must not unlock newly granted privileges.
        sql('DELETE FROM invites WHERE userId=?').run(v.id)
      })
    },
    'people.assign'(u,p){
      const v=person(p.id)
      const departmentId=dept(p.departmentId)
      check(canAssign(u,v)&&within(u,departmentId),'Нет права на этот перевод')
      if(Object.hasOwn(p,'previous'))check(p.previous===v.departmentId,'Отдел уже изменился. Откройте карточку заново.')
      sql('UPDATE users SET departmentId=? WHERE id=?').run(departmentId,v.id)
    },
    'people.code'(u,{id}){
      const v=person(id)
      check(v?.role==='employee'&&['invited','active'].includes(v.status))
      if(v.status==='active'||v.positionId)admin(u)
      else check(u.access.manageRights||u.access.invite&&v.invitedBy===u.id&&within(u,v.departmentId))
      return transaction(()=>invitation(v.id))
    },
    'people.status'(u,p){
      const v=person(p.id)
      check(v?.role==='employee','Нельзя изменить эту учётную запись')
      const id=v.id
      if(p.status==='delete'){
        check(['pending','invited'].includes(v.status))
        check(u.access.manageRights||v.status==='invited'&&u.access.invite&&v.invitedBy===u.id&&within(u,v.departmentId))
        sql('DELETE FROM users WHERE id=?').run(id);return
      }
      if(p.status==='archived'){
        admin(u)
        check(v.status==='active')
        actions['time.stop'](v,{})
        return transaction(()=>{
          internals.leaveGroups(id)
          sql('DELETE FROM tokens WHERE userId=?').run(id)
          sql('DELETE FROM invites WHERE userId=?').run(id)
          sql("UPDATE users SET status='archived',access='',positionId=NULL,archivedAt=? WHERE id=?").run(Date.now(),id)
        })
      }
      check(p.status==='active'&&['pending','archived'].includes(v.status))
      if(v.status==='archived')admin(u)
      else check(canApprove(u)&&within(u,dept(p.departmentId)))
      return transaction(()=>{
        sql("UPDATE users SET status='active',departmentId=?,archivedAt=NULL WHERE id=?").run(dept(p.departmentId),id)
        if(v.status==='archived')return invitation(id)
      })
    },
    'host.password'(u,p){
      // host.* is restricted to this PC in rpc(). Rotating the join
      // password does not invalidate devices already bound to a user.
      admin(u);check(!demo)
      sql('UPDATE config SET hash=? WHERE id=1').run(passwordHash(p.password))
    },
    'host.backup'(u){
      admin(u);check(!demo)
      const folder=path.join(dir,'backups')
      fs.mkdirSync(folder,{recursive:true})
      const name='EcoVodProekt-'+new Date().toISOString().replaceAll(':','-')+'.sqlite'
      sql('VACUUM INTO ?').run(path.join(folder,name))
      return name
    }
  }
  Object.assign(actions,require('./task-review.cjs')({...register,actions}))
  Object.assign(actions,require('./sync.cjs')({...register,actions}))
  // The random epoch forces a full refresh on reconnect after a server restart.
  // Temporary triggers are scoped to this server process and its one DB handle.
  const epoch=bytes(8)
  let roster=null
  db.exec('CREATE TEMP TABLE revisions(people INTEGER);INSERT INTO revisions VALUES(0);')
  for(const table of ['users','departments','positions']){
    for(const op of ['INSERT','UPDATE','DELETE']){
      db.exec(`CREATE TEMP TRIGGER rev_${table}_${op} AFTER ${op} ON main.${table}
        BEGIN UPDATE revisions SET people=people+1; END;`)
    }
  }
  const revision=sql('SELECT people AS peopleRev FROM revisions')
  async function rpc(action,payload={},token,local=false){
    check(typeof action==='string'&&payload&&typeof payload==='object'&&!Array.isArray(payload),'Некорректный запрос')
    if(action.startsWith('host.'))check(local&&!demo)
    if(action==='host.setup'){
      check(!initialized(),'Сервер уже настроен')
      const hash=passwordHash(payload.password)
      return transaction(()=>{
        sql('INSERT INTO config VALUES(1,?)').run(hash)
        sql("INSERT INTO users(id,name,role,position,createdAt) VALUES(1,'Директор','admin','Директор',?)").run(Date.now())
        return issue(1)
      })
    }
    if(action==='host.login'){check(initialized());return issue(1)}
    if(action==='join'){
      check(!demo);await verifyJoin(payload.password)
      const code=clean(payload.code||'',40).toUpperCase().replace(/[- ]/g,'')
      return transaction(()=>{
        if(code){
          const found=sql('SELECT userId FROM invites WHERE hash=? AND expires>?').get(digest(code),Date.now())
          return consume(found,payload.name)
        }
        const id=sql("INSERT INTO users(name,status,createdAt) VALUES(?,'pending',?)").run(clean(payload.name,100,true),Date.now()).lastInsertRowid
        sql('UPDATE users SET noticeStart=? WHERE id=?').run(Date.now(),id)
        return issue(id)
      })
    }
    const u=demo&&local?person(Number(token)):typeof token==='string'&&token?withAccess(sql('SELECT users.* FROM users JOIN tokens ON id=userId WHERE hash=?').get(digest(token))):null
    check(u&&['pending','active'].includes(u.status),'Сеанс завершён')
    if(!local)check(u.role!=='admin')
    if(action==='logout'){
      check(u.role!=='admin')
      if(u.status==='active')actions['time.stop'](u,{})
      sql('DELETE FROM tokens WHERE userId=?').run(u.id)
      if(u.status==='pending')sql('DELETE FROM users WHERE id=?').run(u.id)
      return
    }
    if(u.status==='pending'&&['state','sync.pull'].includes(action))return {me:u,people:[],departments:[],news:[]}
    check(u.status==='active','Дождитесь подтверждения подключения')
    if(updates&&!local&&action==='updates.manifest')return updates.manifest(payload)
    if(updates&&!local&&action==='updates.block')return updates.block(payload)
    check(Object.hasOwn(actions,action),'Команда недоступна')
    const response=await actors.run(u.id,()=>actions[action](u,payload))
    // Only advertise signed packages to clients on the matching publisher channel.
    if(action==='sync.pull'&&updates&&(updates.offers?updates.offers(payload?.updateChannel):payload?.updateChannel==='eco-1415'))response.release=updates.version
    return response??null
  }
  const credentials=demo?null:identity(dir)
  const attempts=new Map()
  const gzip=require('node:util').promisify(require('node:zlib').gzip)
  const listener=demo?null:https.createServer({...credentials,minVersion:'TLSv1.2',requestTimeout:15000,headersTimeout:12000,keepAliveTimeout:35000},async(req,res)=>{
    res.setHeader('content-type','application/json; charset=utf-8')
    res.setHeader('cache-control','no-store')
    try {
      check(req.url==='/rpc'&&req.method==='POST'&&!req.headers.origin,'Запрос отклонён')
      const {action,payload,token}=await readJSON(req)
      if(action==='join'){
        const ip=req.socket.remoteAddress, now=Date.now(),recent=(attempts.get(ip)||[]).filter(ts=>ts>now-60000)
        check(recent.length<10,'Слишком много попыток. Подождите минуту.')
        attempts.set(ip,[...recent,now])
      }
      const data=await rpc(action,payload,token,false)
      const body=JSON.stringify({data:data??null})
      // Avoid compressing session keys or small recurring heartbeat replies.
      if(action!=='join' && req.headers['accept-encoding']==='gzip' && Buffer.byteLength(body)>=4096){
        const compressed=await gzip(body,body.length<120000?{level:1,windowBits:13,memLevel:5}:{level:1})
        res.setHeader('content-encoding','gzip')
        res.end(compressed)
      }else res.end(body)
    } catch(e){report('server',e);res.end(JSON.stringify({error:e.code?'Не удалось выполнить запрос':e.message}))}
  })
  const fingerprint=credentials?new X509Certificate(credentials.cert).fingerprint256:''
  // Only the authenticated QUIC listener calls this entry point. The LAN path
  // still requires its password, and director RPCs are always local-only.
  async function remote(action,payload,token){
    check(!demo&&typeof action==='string'&&action!=='join'&&!action.startsWith('host.'),'Команда недоступна')
    if(action==='join.link'){
      const ticket=payload?.ticket
      check(typeof ticket==='string'&&/^[a-f0-9]{64}$/.test(ticket),'Некорректная ссылка')
      // A workstation can recover its own lost reply, never replace an active
      // session using only a spent link. Store no reusable token or device secret.
      const secret=payload.retrySecret
      check(secret===undefined||typeof secret==='string'&&/^[a-f0-9]{64}$/.test(secret),'Некорректное подтверждение входа')
      return transaction(()=>{
        const now=Date.now(),hash=digest(ticket)
        const row=sql('SELECT i.userId FROM internet_invites r JOIN invites i ON i.userId=r.userId WHERE r.hash=? AND i.expires>?').get(hash,now)
        if(secret===undefined)return {...consume(row,payload.name),pin:fingerprint}
        const deriveSession=nonce=>createHmac('sha256',Buffer.from(secret,'hex')).update('eco/join/1/'+hash+'/'+nonce).digest('hex')
        if(!row){
          const prior=sql(`SELECT r.nonce,t.hash FROM join_receipts r JOIN tokens t ON t.userId=r.userId
            JOIN users u ON u.id=t.userId WHERE ticketHash=? AND expires>? AND u.status='active' AND u.role='employee'`).get(hash,now)
          if(prior){
            const token=deriveSession(prior.nonce)
            if(timingSafeEqual(Buffer.from(digest(token)),Buffer.from(prior.hash)))return {token,pin:fingerprint}
          }
          throw Error('Приглашение недействительно. Оно уже использовано, заменено или истекло. Запросите новую ссылку из той же карточки.')
        }
        const nonce=bytes(32)
        const auth=consume(row,payload.name,deriveSession(nonce))
        sql('DELETE FROM join_receipts WHERE expires<=?').run(now)
        sql('INSERT INTO join_receipts VALUES (?,?,?,?)').run(row.userId,hash,nonce,now+15*60000)
        return {...auth,pin:fingerprint}
      })
    }
    return rpc(action,payload,token,false)
  }
  return {ips,initialized,fingerprint,
    remote:async(...args)=>{
      try{return await remote(...args)}catch(e){report('internet',e);throw e}
    },
    // Local process only. Neither ticket nor stored digest leaves SQLite's worker.
    legacyHints:()=>sql(`SELECT hash FROM (
      SELECT r.hash AS hash,i.expires FROM internet_invites r JOIN invites i ON i.userId=r.userId
      UNION ALL SELECT ticketHash AS hash,expires FROM join_receipts
    ) WHERE expires>? ORDER BY expires DESC LIMIT 64`).all(Date.now()).map(({hash})=>digest('eco16/hint/'+hash)),
    revokeLinks:()=>transaction(()=>db.exec('DELETE FROM internet_invites; DELETE FROM join_receipts')),
    local:(action,payload,token)=>rpc(action,payload,token,true),
    start:()=>new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(port,'0.0.0.0',()=>{listener.off('error',reject);resolve()})}),
    close:async()=>{if(listener?.listening){listener.closeAllConnections();await new Promise(r=>listener.close(r))}db.close()},
    ...(demo?{db,actions}:{})}
}
async function readJSON(req){
  let bytes=0,buf=[]
  for await (const chunk of req){ bytes+=chunk.length;check(bytes<=8*1048576,'Слишком большой запрос');buf.push(chunk) }
  try{return JSON.parse(Buffer.concat(buf).toString())}catch{throw new Error('Некорректный запрос')}
}
module.exports={createServer,readJSON,ips}
