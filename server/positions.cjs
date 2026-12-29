'use strict'
const {clean}=require('./profile.cjs')
const normalize=s=>s.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru')
module.exports=({db,sql,check,permissions,basic,elevated,transaction})=>{
  const cols=new Set(db.prepare('PRAGMA table_info(users)').all().map(row=>row.name))
  db.exec(`CREATE TABLE IF NOT EXISTS positions(
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, normalized TEXT UNIQUE NOT NULL,
    access TEXT NOT NULL, reschedule INTEGER NOT NULL, viewAll INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1)`)
  if(!cols.has('showBirthYear'))db.exec('ALTER TABLE users ADD COLUMN showBirthYear INTEGER NOT NULL DEFAULT 0')
  if(!cols.has('positionId'))transaction(()=>{
    db.exec('ALTER TABLE users ADD COLUMN positionId INTEGER REFERENCES positions(id)')
    for(const name of ['Администратор','Директор','Начальник отдела проектирования','Начальник экологии','Начальник лаборатории','Главный инженер проекта']){
      const rights=name==='Администратор'?elevated:{...basic,createTasks:true}
      insert(name,rights,true)
    }
    // Old position labels were free text. Only a director may confirm a binding.
  })
  function insert(name,rights,reschedule,viewAll=reschedule){
    return sql('INSERT INTO positions(name,normalized,access,reschedule,viewAll) VALUES(?,?,?,?,?)').run(name,normalize(name),JSON.stringify(rights),Number(reschedule),Number(viewAll)).lastInsertRowid
  }
  function decorate(v){
    if(!v)return v
    const job=v.positionId&&sql('SELECT access,reschedule,viewAll FROM positions WHERE id=?').get(v.positionId)
    v.personalRights=!!v.access
    v.access=v.role==='admin'?elevated:v.access?permissions(JSON.parse(v.access)):job?permissions(JSON.parse(job.access)):basic
    v.viewAll=!!(v.role==='admin'||v.access.manageRights||v.access.editAll||(v.personalRights?v.access.viewAll??job?.viewAll:job?.viewAll))
    v.canReschedule=!!(v.role==='admin'||v.access.manageRights||(v.personalRights?v.access.reschedule??job?.reschedule:job?.reschedule))
    v.showBirthYear=!!v.showBirthYear
    return v
  }
  const revoke=id=>sql('DELETE FROM invites WHERE userId=?').run(id)
  function bind(u,target,p,v){
    if(u.role!=='admin'){
      check(!target.positionId||v.position===target.position,'Изменить назначенную должность может только директор')
      return
    }
    if(target.role==='admin'||(target.position===v.position&&!p.confirmPosition))return
    const row=v.position&&sql('SELECT * FROM positions WHERE normalized=?').get(normalize(v.position))
    if(row)v.position=row.name
    const id=row?.id||(v.position?insert(v.position,basic,false):null)
    if(id===target.positionId&&!p.confirmPosition)return
    sql("UPDATE users SET positionId=?,access='' WHERE id=?").run(id,target.id)
    revoke(target.id)
  }
  function list(full){
    return sql('SELECT * FROM positions ORDER BY id').all().map(p=>full?
      {id:p.id,name:p.name,access:permissions(JSON.parse(p.access)),reschedule:!!p.reschedule,viewAll:!!p.viewAll,version:p.version}:{id:p.id,name:p.name})
  }
  function save(u,p){
    check(u.role==='admin')
    const name=clean(p.name,100,true).replace(/\s+/g,' ')
    const access=permissions(p.access)
    const move=access.manageRights||p.reschedule===true
    const old=p.id&&sql('SELECT * FROM positions WHERE id=?').get(p.id)
    check(!p.id||old&&old.version===p.version,'Список должностей изменился. Откройте его заново.')
    check(!sql('SELECT id FROM positions WHERE normalized=? AND id<>?').get(normalize(name),old?.id||0),'Такая должность уже существует')
    const add=p.confirm??[]
    check(Array.isArray(add)&&add.every(Number.isSafeInteger))
    return transaction(()=>{
      const id=old?.id||insert(name,access,move)
      sql('UPDATE positions SET viewAll=? WHERE id=?').run(Number(access.manageRights||p.viewAll===true),id)
      if(old){
        sql('UPDATE positions SET name=?,normalized=?,access=?,reschedule=?,version=version+1 WHERE id=?')
          .run(name,normalize(name),JSON.stringify(access),Number(move),id)
        sql('DELETE FROM invites WHERE userId IN (SELECT id FROM users WHERE positionId=?)').run(id)
        sql('UPDATE users SET position=? WHERE positionId=?').run(name,id)
      }
      for(const uid of add){
        const row=sql('SELECT * FROM users WHERE id=?').get(uid)
        check(row?.role==='employee'&&['invited','active'].includes(row.status)&&!row.positionId&&normalize(row.position)===normalize(name),'Карточка изменилась. Проверьте назначение заново.')
        sql("UPDATE users SET positionId=?,position=?,access='' WHERE id=?").run(id,name,uid)
        revoke(uid)
      }
      return {id}
    })
  }
  return {list,save,decorate,bind}
}
