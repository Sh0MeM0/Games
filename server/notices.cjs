'use strict'
// Keep references rather than copies of personal messages or reports.
// Access is checked again for the current user when the event is delivered.
module.exports=({db,sql,person,internals})=>{
  db.exec(`
    CREATE TABLE IF NOT EXISTS notices(seq INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT,subject INTEGER,actor INTEGER,ref INTEGER,detail TEXT);
    CREATE TEMP TRIGGER notice_trim AFTER INSERT ON main.notices WHEN new.seq%500=0 BEGIN
      DELETE FROM notices WHERE seq<=new.seq-15000;
    END;
    CREATE TEMP TRIGGER notice_task AFTER INSERT ON main.task_messages BEGIN
      INSERT INTO notices(kind,subject,actor,ref,detail) VALUES(
        CASE WHEN new.system=0 THEN 'taskChat' WHEN new.text='Задача создана' THEN 'created' ELSE 'tasks' END,
        new.taskId,new.authorId,new.id,CASE WHEN new.system=1 THEN substr(new.text,1,120) ELSE '' END);
    END;
    CREATE TEMP TRIGGER notice_message AFTER INSERT ON main.chat_messages BEGIN
      INSERT INTO notices(kind,subject,actor,ref) VALUES('messages',new.room,new.author,new.id);
    END;
    CREATE TEMP TRIGGER notice_member AFTER INSERT ON main.chat_members BEGIN
      INSERT INTO notices(kind,subject,actor,ref) SELECT 'groups',new.room,owner,new.userId FROM chats WHERE id=new.room AND pair IS NULL;
    END;
    CREATE TEMP TRIGGER notice_person AFTER UPDATE ON main.users
    WHEN old.status IS NOT new.status OR old.departmentId IS NOT new.departmentId
      OR old.name IS NOT new.name OR old.position IS NOT new.position OR old.positionId IS NOT new.positionId
      OR old.started IS NOT new.started OR old.birthday IS NOT new.birthday OR old.showBirthYear IS NOT new.showBirthYear
      OR old.phone IS NOT new.phone OR old.email IS NOT new.email OR old.avatar IS NOT new.avatar
      OR old.access IS NOT new.access BEGIN
      INSERT INTO notices(kind,subject,actor,detail) VALUES('people',new.id,notice_actor(),CASE WHEN old.status<>new.status THEN 'Статус сотрудника изменён' ELSE 'Обновлена карточка сотрудника' END);
    END;
    CREATE TEMP TRIGGER notice_request AFTER INSERT ON main.users WHEN new.status='pending' BEGIN
      INSERT INTO notices(kind,subject,detail) VALUES('people',new.id,'Заявка на подключение');
    END;
    CREATE TEMP TRIGGER notice_schedule AFTER INSERT ON main.work_plan BEGIN
      INSERT INTO notices(kind,subject,actor,detail) VALUES('schedule',new.userId,notice_actor(),'Изменён график работы');
    END;
    CREATE TEMP TRIGGER notice_schedule_edit AFTER UPDATE ON main.work_plan
      WHEN old.start IS NOT new.start OR old.end IS NOT new.end BEGIN
      INSERT INTO notices(kind,subject,actor,detail) VALUES('schedule',new.userId,notice_actor(),'Изменён график работы');
    END;
  `)
  if(!sql('PRAGMA table_info(notices)').all().some(c=>c.name==='at'))
    db.exec('ALTER TABLE notices ADD COLUMN at INTEGER NOT NULL DEFAULT 0')
  db.exec(`CREATE TEMP TRIGGER notice_date AFTER INSERT ON main.notices BEGIN
    UPDATE notices SET at=coalesce(CASE
      WHEN new.kind='messages' THEN (SELECT at FROM chat_messages WHERE id=new.ref)
      WHEN new.kind IN ('created','tasks','taskChat') THEN (SELECT createdAt FROM task_messages WHERE id=new.ref)
      END,CAST(unixepoch('subsec')*1000 AS INTEGER)) WHERE seq=new.seq;
  END;`)
  for(const kind of ['INSERT','UPDATE'])db.exec(`CREATE TEMP TRIGGER notice_report_${kind} AFTER ${kind} ON main.report_entries BEGIN
    INSERT INTO notices(kind,subject,actor,detail) VALUES('reports',new.userId,coalesce(notice_actor(),new.userId),new.day);
  END;`)
  const latest=sql('SELECT coalesce(max(seq),0) last FROM notices')
  const rows=sql('SELECT * FROM notices WHERE seq>? ORDER BY seq LIMIT 250')
  function format(u,{kind,subject,actor,ref,detail}){
    if(actor===u.id)return
    if(['created','tasks','taskChat'].includes(kind)){
      if(!internals.taskVisible(u,subject))return
      if((sql('SELECT lastId FROM task_reads WHERE taskId=? AND userId=?').get(subject,u.id)?.lastId||0)>=ref)return
      const task=internals.taskSummary(subject)
      if(!task)return
      return {kind,body:task.title+(kind==='tasks'?' · '+detail:'') ,page:'tasks',id:subject,ref}
    }
    if(kind==='messages'||kind==='groups'){
      if(kind==='groups'&&ref!==u.id)return
      if(!internals.chatAccess(u,subject,kind==='messages'?ref:0))return
      if(kind==='messages'&&(sql('SELECT seen FROM chat_members WHERE room=? AND userId=?').get(subject,u.id)?.seen||0)>=ref)return
      const group=sql('SELECT title FROM chats WHERE id=?').get(subject)
      const author=person(actor)?.name||'Сотрудник'
      return {kind,body:kind==='groups'?group.title:author+(group?.title?' · '+group.title:''),page:'messages',room:subject,ref:kind==='messages'?ref:0}
    }
    if(kind==='reports'&&u.role==='admin'&&!person(subject)?.reportHidden)return {kind,body:person(subject)?.name+' · '+detail.split('-').reverse().join('.'),page:'reports',userId:subject}
    if(kind==='schedule'&&subject===u.id)return {kind,body:detail,page:'time'}
    if(kind==='people'&&(u.role==='admin'||subject===u.id)){
      const v=person(subject)
      if(v)return {kind,body:detail+' · '+v.name,page:'team'}
    }
  }
  return {'notices.poll'(u,{after}){
    const {last}=latest.get()
    if(!Number.isSafeInteger(after)||after<0||after>=last)return {last,items:[]}
    const start=Math.max(new Date(Date.now()).setHours(0,0,0,0),u.noticeStart||0)
    const batch=rows.all(after)
    return {last:batch.at(-1)?.seq??last,items:batch.filter(r=>r.at>=start).map(r=>format(u,r)).filter(Boolean)}
  }}
}
