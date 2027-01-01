'use strict'
// Only editable values participate in a comparison. Never compare clocks,
// access flags, activity counters or the order in which people were added.
const scalar=['title','description','start','due','creatorId','responsibleId','executorId','status','archived']
const sectionKeys=['title','assigneeId','due','done']
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function model(t){
 const inherited=new Set(t.sectionCoexecutors)
 const roles={}
 for(const id of t.coexecutors)if(!inherited.has(id))roles[id]='assist'
 for(const id of t.observers)roles[id]='watch'
 const out=Object.fromEntries(scalar.map(k=>[k,t[k]??null]))
 out.roles=roles
 out.sections=t.sections.map(s=>({id:s.id,title:s.title,assigneeId:s.assigneeId,due:s.due||null,done:!!s.done}))
 return out
}
function changes(before,after){
 const list=[]
 const add=(key,was,want,section)=>{
  if(!equal(was,want))list.push({key,was,want,...(section?{section}:{} )})
 }
 for(const k of scalar)add(k,before[k],after[k])
 for(const id of new Set([...Object.keys(before.roles),...Object.keys(after.roles)])){
  add('member.'+id,before.roles[id]||null,after.roles[id]||null)
 }
 const prev=new Map(before.sections.map(s=>[s.id,s]))
 const next=new Map(after.sections.map(s=>[s.id,s]))
 for(const [id,s] of prev)if(!next.has(id))add('part.'+id,s,null)
 for(const [id,s] of next){
  const old=prev.get(id)
  if(!old)add('part.'+id,null,s)
  else for(const k of sectionKeys)add('part.'+id+'.'+k,old[k],s[k],old)
 }
 return list
}
function intent(action,before,after){
 const diff=changes(model(before),model(after))
 // Checking off a section may also activate a task locally. Let the server
 // compute this consequence against the current task.
 return action==='tasks.section'?diff.filter(c=>c.key.endsWith('.done')):diff
}
function value(m,key){
 const [group,id,k]=key.split('.')
 if(group==='member')return m.roles[id]||null
 if(group==='part'){
  const row=m.sections.find(s=>s.id===id)
  return k?row?.[k]:row||null
 }
 return m[key]
}
function assign(m,key,v){
 const [group,id,k]=key.split('.')
 if(group==='member'){
  if(v)m.roles[id]=v
  else delete m.roles[id]
 }else if(group==='part'){
  const i=m.sections.findIndex(s=>s.id===id)
  if(k){
   if(i<0)throw Error('Раздел уже удалён. Проверьте текущую задачу.')
   m.sections[i][k]=v
  }else if(i<0){if(v)m.sections.push({...v,id})}
  else if(v)m.sections[i]={...v,id}
  else m.sections.splice(i,1)
 }else m[key]=v
}
function form(t,m){
 const members=role=>Object.keys(m.roles).filter(id=>m.roles[id]===role).map(Number)
 const ids=new Set(t.sections.map(s=>s.id))
 return {...m,id:t.id,version:t.version,manualCoexecutors:members('assist'),observers:members('watch'),
  sections:m.sections.map(s=>ids.has(s.id)?s:{...s,newId:s.id,id:undefined})}
}
module.exports={model,changes,intent,value,assign,form,equal,scalar,sectionKeys}
