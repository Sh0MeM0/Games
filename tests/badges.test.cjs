'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {counter,badgePixels}=require('../desktop/badge.cjs')
const notify=require('../desktop/notifications.cjs')
const {EventEmitter}=require('node:events')
const setup=t=>{
 const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'badge-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 return root
}
test('Badge keeps a per-profile per-day count without notification text; read, restart and midnight',t=>{
 const root=setup(t)
 let day=1,owner='profile',shown=0
 const open=()=>counter({root,owner:()=>owner,now:()=>new Date(2027,2,day),draw:n=>{shown=n}})
 let b=open()
 b.add([{page:'tasks',id:1,body:'personal',ref:1},{page:'messages',room:4,ref:2},{page:'messages',room:4,ref:3}])
 assert.equal(shown,3)
 assert(!fs.readFileSync(path.join(root,'today-count.json'),'utf8').includes('personal'))
 b.clear('tasks',1,1);assert.equal(shown,2)
 b=open();b.check();assert.equal(shown,2)
 b.clear('messages',4,3);assert.equal(shown,0)
 b.add([{page:'messages',room:4,ref:3}]);assert.equal(shown,0)
 b.add([{page:'calendar'}]);day++;b.check();assert.equal(shown,0)
 b.add([{page:'mail'}]);day++;b=open();b.check();assert.equal(shown,0)
 b.add([{page:'team'}]);owner='other';b.check();assert.equal(shown,0)
 b.add([{page:'tasks',id:2}]);b.clear('bell');assert.equal(shown,0)
 const hashes=new Set()
 for(const n of [1,2,3,7,9,10,11,45,99,100]){
   const bytes=badgePixels(n,Buffer.alloc(64*64*4))
   assert(bytes.includes(Buffer.from([54,17,217,255])))
   hashes.add(bytes.toString('base64'))
 }
 assert.equal(hashes.size,10)
})
test('Sound controls persist and respect silent categories; grouped notifications count individual events',async t=>{
 const root=setup(t),b=counter({root,owner:()=>1})
 let active=true
 t.after(()=>{active=false})
 const played=[],pop=[]
 class Notice extends EventEmitter{
   static isSupported(){return true}
   constructor(o){super();pop.push(o)}
   show(){}
 }
 const create=()=>notify({root,Notification:Notice,active:()=>active,online:()=>true,background:()=>true,badge:b,
   open:()=>{},sound:s=>played.push(s),rpc:async action=>action==='notices.poll'?{last:1,items:[
   {kind:'created',id:1,page:'tasks',body:'A'},{kind:'created',id:2,page:'tasks',body:'B'},
   {kind:'messages',room:1,page:'messages',body:'Chat'},{kind:'reports',page:'reports',body:'Rep'}]}:action==='state'?{people:[],news:[]}:[]})
 const n=create()
 n.setSound('volume',30);n.setSound('chat',0);n.setSound('task',20);n.change('reports',false)
 assert.throws(()=>n.setSound('chat',21))
 assert.equal(create().sounds().task,20)
 await n.poll()
 assert.equal(b.total(),3)
 assert.equal(pop.length,2)
 assert(pop.every(x=>x.silent))
 assert.deepEqual(played,[{category:'task',index:20,volume:30}])
})
