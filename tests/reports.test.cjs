const test = require('node:test')
const assert = require('node:assert/strict')
const {DatabaseSync} = require('node:sqlite')
const reports = require('../server/reports.cjs')

function setup(t, at='2026-12-01T09:00:00') {
  const db=new DatabaseSync(':memory:')
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY, status TEXT DEFAULT 'active');INSERT INTO users(id) VALUES (1),(2),(3)")
  const boss={id:1,role:'admin',status:'active'}
  const alice={id:2,role:'employee',status:'active'}
  const bob={id:3,role:'employee',status:'active'}
  const people=[boss,alice,bob]
  const api=reports({db,check:(cond,msg)=>assert(cond,msg),person:id=>people.find(u=>u.id===id),allPeople:()=>people})
  t.after(()=>db.close())
  let clock=Date.parse(at)
  t.mock.method(Date,'now',()=>clock)
  const tick=s=>clock+=s*1000
  const get=(month,user=alice,id=alice.id)=>api['reports.month'](user,{month,userId:id})
  const action=kind=>api['time.'+kind](alice,{})
  return {api,boss,alice,bob,tick,get,action,db}
}

test('Tracks pauses, program closures and stale heartbeats without crediting offline time',t=>{
  const {tick,action,get,api,boss}=setup(t)
  assert.equal(action('heartbeat').seconds,0)
  tick(60);action('pause')
  tick(50);assert.equal(action('heartbeat').paused,true)
  tick(10);action('resume')
  tick(20);action('stop')
  tick(120);action('heartbeat')
  tick(30);action('heartbeat')
  tick(1200);action('heartbeat')
  tick(10);assert.equal(action('stop').seconds,120)
  const day=get().days[0]
  assert.equal(day.work,120)
  assert.equal(day.rest,1380)
  assert.deepEqual(day.parts.map(p=>p.kind),['work','pause','work','closed','work','disconnect','work'])
  assert.equal(get().total.work,120)
  assert.equal(api['time.team'](boss,{}).rows[1].total.work,120)
})

test('Month boundary, historical schedule changes and leap day',t=>{
  const {tick,action,get,api,boss}=setup(t,'2024-02-29T23:59:40')
  action('heartbeat')
  tick(40);action('heartbeat')
  assert.equal(get('2024-02').days.length,29)
  assert.equal(get('2024-02').days.at(-1).work,20)
  assert.equal(get('2024-02').days.at(-1).last,'24:00')
  assert.equal(get().days[0].work,20)
  assert.equal('deviation' in get().days[0],false)
  api['time.plan'](boss,{userId:2,start:'08:15',end:'16:30'})
  tick(45);action('stop')
  assert.equal('lateStart' in get().days[0],false)
  assert.equal(get().days[0].plan.end,'16:30')
  assert.equal(get('2024-02').days.at(-1).plan.end,'17:00')
  assert.equal(get().days[1].weekend,true)
})

test('Only employee edits own report, director reads archived sheets, conflicts and invalid dates are rejected',t=>{
  const {api,boss,alice,bob,get,db}=setup(t)
  const payload={userId:2,day:'2026-12-08',body:'Выполнена съёмка',updatedAt:0}
  const save=(who,p=payload)=>api['reports.save'](who,p)
  const written=save(alice)
  assert.equal(get(undefined,boss).days[7].body,payload.body)
  assert.throws(()=>get(undefined,bob))
  assert.throws(()=>save(alice,{...payload,body:'Новый текст'}))
  assert.throws(()=>save(alice,{...payload,day:'2026-02-29'}))
  assert.throws(()=>save(boss,{...payload,updatedAt:written.updatedAt}))
  assert.throws(()=>save(bob))
  assert.throws(()=>api['time.team'](bob,{}))
  assert.throws(()=>api['time.plan'](alice,{userId:2,start:'09:00',end:'17:00'}))
  alice.status='archived'
  db.exec("UPDATE users SET status='archived' WHERE id=2")
  assert.throws(()=>save(alice,{...payload,updatedAt:written.updatedAt}))
  assert.equal(get(undefined,boss).days[7].body,payload.body)
  assert.equal(api['time.team'](boss,{}).rows.length,2)
})

test('A break stays paused during a lost connection and resume after sleep',t=>{
  const {tick,api,alice,action,get}=setup(t)
  action('heartbeat')
  tick(60);action('pause')
  tick(85)
  assert.equal(action('heartbeat').paused,true)
  tick(60)
  assert.equal(action('heartbeat').seconds,60)
  action('stop')
  tick(300)
  assert.equal(api['time.heartbeat'](alice,{paused:true}).paused,true)
  tick(30);action('resume')
  tick(60);action('stop')
  assert.equal(get().total.work,120)
})

test('Visible-page summaries handle ten thousand employees, midnight splits and archive permissions',t=>{
  const {db,api,boss,alice,get}=setup(t)
  db.exec(`WITH RECURSIVE n(i) AS (SELECT 4 UNION ALL SELECT i+1 FROM n WHERE i<10000)
    INSERT INTO users(id) SELECT i FROM n;
    UPDATE users SET status='archived' WHERE id=9999;`)
  const add=db.prepare('INSERT INTO work_spans(userId,started,ended) VALUES(?,?,?)')
  const ms=s=>Date.parse('2026-12-'+s)
  add.run(2,ms('01T08:13:00'),ms('01T11:00:00'))
  add.run(2,ms('01T11:12:00'),ms('02T02:19:00'))
  add.run(2,ms('02T08:00:00'),ms('02T12:00:00'))
  add.run(10000,ms('01T08:00:00'),ms('01T12:00:00'))
  const list=params=>api['time.team'](boss,params).rows
  assert.equal(list({}).length,50)
  assert.deepEqual(list({afterId:9997}).map(x=>x.userId),[9998,10000])
  const [a,b]=list({userIds:[9999,10000,2]})
  const sheet=get()
  for(const name of ['work','days','rest'])assert.equal(a.total[name],sheet.total[name])
  assert.equal(a.current.work,sheet.days[0].work)
  assert.equal(a.current.first,'08:13')
  assert.equal(b.total.work,14400)
  assert.throws(()=>api['time.team'](alice,{userIds:[2]}))
  assert.throws(()=>list({userIds:Array(51).fill(2)}))
})

test('График справочный, время на выезде не оценивается и часы после 17 сохраняются',t=>{
  const {tick,action,get}=setup(t,'2026-12-01T16:59:30')
  action('heartbeat')
  tick(60);action('stop')
  const d=get().days[0]
  assert.deepEqual(d.plan,{start:'08:30',end:'17:00'})
  assert.equal(d.work,60)
  assert.equal(d.last,'17:00')
  assert.equal(Object.hasOwn(d,'lateStart'),false)
  assert.equal(Object.hasOwn(d,'deviation'),false)
})

test('Сетевой статус использует часы основного ПК и не продлевает полученное время',t=>{
 const {db,boss,alice,tick}=setup(t)
 const internals={}
 const api=reports({db,internals,check:assert,person:()=>alice})
 const state=()=>api['time.team'](boss,{userIds:[2]}).rows[0]
 internals.trackAt(alice,'time.heartbeat',{at:Date.now()+90000})
 internals.synced(alice.id,'work')
 assert.equal(state().status,'work')
 assert.equal(api['reports.month'](boss,{userId:2}).status,'work')
 tick(40)
 assert.equal(state().status,'off')
 assert.equal(state().total.work,0)
})
