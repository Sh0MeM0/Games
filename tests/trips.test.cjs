'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {createServer}=require('../server/index.cjs')
const {createReplica}=require('../desktop/replica.cjs')
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'travel-test-'))
 const server=await createServer({dir}),password='office-test'
 const {token}=await server.local('host.setup',{password})
 const host=(a,p)=>server.local(a,p,token)
 const users=[]
 t.after(async()=>{for(const r of users)r.close();await server.close();fs.rmSync(dir,{recursive:true,force:true})})
 async function employee(name){
   const {code,id}=await host('people.invite',{name})
   const auth=await server.local('join',{code,password})
   const call=(a,p)=>server.local(a,p,auth.token)
   const connect=(send=call)=>{
     const r=createReplica({file:path.join(dir,'employee-'+id+'.sqlite'),send,auto:false})
     users.push(r)
     return r
   }
   return {id,call,connect}
 }
 return {host,employee}
}
const month={month:'2027-01'}
const testRow={day:'2027-01-03',place:'Пункт А',object:'Сети',purpose:'Осмотр'}
test('Trips: author, assigned participant, outsider, date validation, concurrent edits and recovery',async t=>{
 const {host,employee}=await fixture(t)
 const alice=await employee('Анна'),bob=await employee('Борис'),other=await employee('Вера')
 let row=await alice.call('trips.save',{...testRow,members:[bob.id],author:other.id})
 assert.equal(row.author,alice.id)
 assert.equal((await bob.call('trips.month',month))[0].editable,true)
 assert.equal((await other.call('trips.month',month))[0].editable,true)
 row=await other.call('trips.save',{...row,object:'Смена'})
 assert.equal(row.author,alice.id)
 row=await bob.call('trips.save',{...row,note:'Принято'})
 await assert.rejects(alice.call('trips.save',{...testRow,day:'2027-02-29'}))
 const updated=await host('trips.save',{...row,cancelled:true})
 await assert.rejects(alice.call('trips.save',{...row,note:'Старая версия'}))
 assert(!(await host('trips.save',{...updated,cancelled:false})).cancelled)
})
test('Trips: independent offline objects, edits, restart, dropped response, participant removal and conflict kept',async t=>{
 const {host,employee}=await fixture(t)
 const alice=await employee('Анна'),bob=await employee('Борис')
 const b=bob.connect()
 let a=alice.connect()
 await a.sync();await b.sync()
 const row=await a.call('trips.save',{...testRow,members:[bob.id]})
 await a.call('trips.save',{...row,note:'Документы'})
 await a.call('trips.save',{...testRow,object:'Объект 2'})
 await b.call('trips.save',{...testRow,object:'Объект 3'})
 assert.equal((await a.call('trips.month',month)).length,2)
 a.close()
 let drop=true
 a=alice.connect(async(action,p)=>{
   const answer=await alice.call(action,p)
   if(drop&&action==='sync.push'){drop=false;throw Error('offline')}
   return answer
 })
 await assert.rejects(a.sync())
 await a.sync();await b.sync()
 assert.equal(a.status().pending,0)
 const rows=await host('trips.month',month)
 assert.equal(rows.length,3)
 const current=rows.find(x=>x.id===row.id)
 assert.equal(current.note,'Документы')
 assert.equal((await b.call('trips.month',month)).length,3)
 await a.call('trips.save',{...current,object:'Локально'})
 await host('trips.save',{...current,object:'В офисе',members:[]})
 await a.sync();await b.sync()
 assert.equal(a.status().conflicts,1)
 assert.equal((await b.call('trips.month',month)).length,3)
 assert.equal((await a.call('trips.month',month)).find(x=>x.id===row.id).object,'В офисе')
})
test('Trips: import preserves independent objects, repeated upload, rollback and shared import',async t=>{
 const {host,employee}=await fixture(t)
 const user=await employee('Борис')
 const payload={rows:[{...testRow,slot:1},{...testRow,slot:2}]}
 const replica=user.connect();await replica.sync()
 await assert.rejects(host('trips.import',{rows:[...payload.rows,{...testRow,day:'bad'}]}))
 assert.equal((await host('trips.month',month)).length,0)
 assert.equal((await replica.call('trips.import',payload)).added,2)
 assert.equal((await replica.call('trips.month',month)).length,2)
 assert.equal((await host('trips.import',payload)).skipped,2)
 assert.equal((await host('trips.month',month)).length,2)
})

test('Trips: a formerly restricted cursor pulls hidden trips once even without new edits',async t=>{
 const {host,employee}=await fixture(t)
 const peer=await employee('Олег')
 await host('trips.save',testRow)
 const cursors=[]
 let old=true
 const r=peer.connect(async(action,p)=>{
   const response=await peer.call(action,p)
   if(action==='sync.pull'){
     cursors.push(p.tripsSince)
     if(old){delete response.trips.shared;response.trips.rows=[]}
   }
   return response
 })
 await r.sync()
 assert.equal((await r.call('trips.month',month)).length,0)
 old=false;await r.sync();await r.sync()
 assert.deepEqual(cursors,[-1,-1,1])
 const [row]=await r.call('trips.month',month)
 await r.call('trips.save',{...row,note:'Совместная правка'})
 await r.sync()
 assert.equal((await host('trips.month',month))[0].note,'Совместная правка')
})
test('Personal events are private, work offline, survive restart, and carry deletion as a versioned change',async t=>{
 const {host,employee}=await fixture(t)
 const alice=await employee('Анна'),bob=await employee('Борис')
 const get=(call)=>call('calendar.list',{})
 let a=alice.connect()
 await a.sync()
 const note=await a.call('calendar.save',{day:'2027-01-03',note:'Первый текст'})
 await a.call('calendar.save',{...note,note:'Подписать договор'})
 a.close();a=alice.connect()
 await a.sync()
 assert.equal(a.status().pending,0)
 const rows=(await get(alice.call)).items
 assert.equal(rows.length,1);assert.equal(rows[0].note,'Подписать договор')
 assert.deepEqual((await get(host)).items,[])
 assert.deepEqual((await get(bob.call)).items,[])
 await assert.rejects(bob.call('calendar.save',{...rows[0],remove:true}))
 await assert.rejects(alice.call('calendar.save',{note:'test',day:'2027-02-29'}))
 await a.call('calendar.save',{...rows[0],remove:true});await a.sync()
 assert.deepEqual((await get(alice.call)).items,[])
})
