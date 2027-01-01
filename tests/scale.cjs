const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {createServer}=require('../server/index.cjs')
const {seed}=require('../demo.cjs')
const {performance}=require('node:perf_hooks')
async function run(){
 const base=path.resolve(__dirname,'../../scratch')
 fs.mkdirSync(base,{recursive:true})
 const dir=process.env.DEMO_DIR||fs.mkdtempSync(path.join(base,'scale-'))
 if(fs.existsSync(path.join(dir,'orbita.sqlite')))throw Error('Use an empty scratch directory')
 const app=await createServer({dir,demo:true})
 const {db}=app
 const invoke=(action,payload={},token='1')=>app.local(action,payload,token)
 await seed(app)
 let start=performance.now()
 const ids=[]
 for(let i=0;i<10000;i++){
  const item=await invoke('people.invite',{name:'Сотрудник '+i,departmentId:3})
  ids.push(item.id)
 }
 const issued=db.prepare('SELECT count(*) AS n FROM invites').get().n
 assert.equal(issued,10000)
 console.log('Issued',issued,'invitations in',Math.round(performance.now()-start),'ms (test SQLite)')
 // Populate an isolated fixture without 10,000 network registrations.
 db.exec("BEGIN; UPDATE users SET status='active', birthday='1992-06-05' WHERE status='invited';DELETE FROM invites;COMMIT")
 for(let i=0;i<1000;i++)await invoke('tasks.save',{title:'Расчёт '+i,responsibleId:ids[i],executorId:ids[i],sections:[{title:'Проверка',assigneeId:ids[i]}]})
 let login=performance.now()
 const initial=await invoke('state')
 assert.equal(initial.people.length,10010)
 assert.equal(initial.news.length,1010)
 console.log('First state',Math.round(performance.now()-login),'ms',Buffer.byteLength(JSON.stringify(initial)),'bytes')
 const marker={version:initial.version,rosterVersion:initial.rosterVersion}
 start=performance.now()
 for(let n=0;n<10000;n++)assert.equal((await invoke('state',marker)).unchanged,true)
 console.log('10000 unchanged in-process state calls',Math.round(performance.now()-start),'ms; response',JSON.stringify(await invoke('state',marker)))
 await invoke('tasks.send',{id:1,text:'Новая запись'})
 const changed=await invoke('state',marker)
 assert.equal(changed.people,undefined)
 assert.equal(changed.news.length,1010)
 await invoke('department.save',{name:'Группа'})
 assert.equal((await invoke('state',marker)).people.length,10010)
 assert.equal((await invoke('tasks.list',{compact:true},String(ids[22]))).items.length,1)
 await app.close()
 console.log('Prepared',dir)
}
run().catch(e=>{console.error(e);process.exitCode=1})
