import React,{useEffect,useState} from 'react'
import {History,GitMerge,Check,ArrowRight,ChevronRight,RefreshCw,ChevronLeft} from 'lucide-react'
import {api,Button,Modal,Spinner,Empty,useApp} from './ui'
import './TaskReview.css'

const when=t=>t?new Date(t).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'medium'}):'—'
function useFormat(){
 const {people}=useApp()
 const person=id=>people.find(v=>v.id===id)?.name||'Сотрудник № '+id
 return function format(k,v){
  if(v==null||v==='')return 'Не указано'
  if(k==='status')return ({new:'Новая',active:'В работе',done:'Завершена'})[v]
  if(k==='archived')return v?'В архиве':'В списке'
  if(k.startsWith('member.'))return v==='assist'?'Соисполнитель':'Наблюдатель'
  if(k.endsWith('.done'))return v?'Готово':'В работе'
  if(k.endsWith('Id'))return person(v)
  if(k.endsWith('due'))return v.split('-').reverse().join('.')
  if(k==='start')return when(v)
  if(typeof v==='object')return [v.title,person(v.assigneeId),v.done?'Готово':'В работе',v.due?.split('-').reverse().join('.')].filter(Boolean).join(' · ')
  return String(v)
 }
}
function Compare({view,back,onSaved,reload}){
 const format=useFormat()
 const {id,title,field,label,current,options,version}=view
 const [choice,choose]=useState(null),[text,edit]=useState(String(current??''))
 const [error,setError]=useState(''),[busy,lock]=useState(false)
 const editable=['title','description'].includes(field)||field.endsWith('.title')
 const limit=field==='description'?8000:field==='title'?220:180
 const {toast}=useApp()
 async function save(){
  if(!choice||busy)return
  lock(true);setError('')
  try{
   await api('host.reviewDecide',{id,field,version,latest:options.at(-1).id,choice,text})
   toast('Решение сохранено в истории задачи')
   onSaved()
  }catch(e){setError(e.message);lock(false)}
 }
 return <Modal title="Согласование изменений" width={814} onClose={back} footer={<>
  <Button size="sm" variant="ghost" disabled={busy} onClick={back} icon={ChevronLeft}>К списку</Button>
  <Button size="sm" icon={Check} disabled={!choice||busy||(choice==='manual'&&field!=='description'&&!text.trim())}
   onClick={save}>{busy?'Сохранение…':'Подтвердить решение'}</Button></>}>
  <div className="rv stack">
   <div><small>Задача № {id} · Версия {version}</small><h3>{title}</h3></div>
   <div className="rv-head"><b>{label}</b><small>Решение закроет все варианты этого поля в списке ниже</small></div>
   <label className={'rv-choice current '+(choice==='keep'?'chosen':'')}>
    <input type="radio" name="choice" checked={choice==='keep'} onChange={()=>choose('keep')}/>
    <div><b>Оставить текущее значение</b><p>{format(field,current)}</p></div>
   </label>
   {editable&&<div className={'rv-custom '+(choice==='manual'?'chosen':'')}>
    <label className="row"><input type="radio" name="choice" checked={choice==='manual'} onChange={()=>choose('manual')}/><b>Объединить вручную</b></label>
    {choice==='manual'&&<><textarea aria-label="Итоговый текст" rows={4} maxLength={limit} value={text} onChange={e=>edit(e.target.value)}/>
    <small>{text.length} из {limit} · Можно дополнить текст вариантами ниже</small></>}
   </div>}
   {error&&<div className="rv-error"><span role="alert">{error}</span> <Button size="sm" variant="secondary" onClick={reload}>Обновить варианты</Button></div>}
   <b>Предложения сотрудников · {options.length}</b>
   {options.map(o=>{
    const add=[text.trimEnd(),o.proposed].filter(Boolean).join(field==='description'?'\n':' · ')
    return <article className={'rv-choice '+(choice===o.id?'chosen':'')} key={o.id}>
     <input type="radio" name="choice" aria-label={'Принять вариант от '+o.author} checked={choice===o.id} onChange={()=>choose(o.id)}/>
     <div><button className="rv-pick" onClick={()=>choose(o.id)}><b>{o.author}</b><small>{when(o.at)}</small></button>
     <p>{format(field,o.proposed)}</p>
     {o.reason!=='Есть другая правка этого поля'&&<small>{o.reason}</small>}
     <div className="rv-head"><details><summary>До правки</summary><p>{format(field,o.original)}</p></details>
      {editable&&<Button variant="ghost" size="sm" disabled={add.length>limit} onClick={()=>{choose('manual');edit(add)}}>Добавить к тексту</Button>}
     </div></div>
    </article>
   })}
  </div>
 </Modal>
}
export function ReviewQueue(){
 const [count,setCount]=useState(0),[open,show]=useState(false),[view,setView]=useState(null)
 const [rows,load]=useState(null),[error,setError]=useState(''),[busy,lock]=useState(false)
 const {refresh,toast}=useApp()
 function update(){api('host.reviewCount').then(n=>{if(Number.isInteger(n))setCount(n)}).catch(()=>{})}
 useEffect(()=>{update();const timer=setInterval(()=>{if(!document.hidden)update()},7500);return ()=>clearInterval(timer)},[])
 async function list(more=false){
  show(true);setView(null);setError('');lock(true)
  if(!more)load(null)
  try{
   const res=await api('host.reviewList',more?{before:rows.items.at(-1).latest}:{})
   load(more?{...res,items:rows.items.concat(res.items)}:res)
   update()
  }catch(e){setError(e.message)}finally{lock(false)}
 }
 async function compare(r){
  try{setView(await api('host.reviewGet',{id:r.id,field:r.field}))}
  catch(e){toast(e.message,'error');list()}
 }
 return <>
  <Button className="rv-button" icon={GitMerge} variant="secondary" onClick={()=>list()}>Согласование{count>0&&<b>{count}</b>}</Button>
  {open&&!view&&<Modal title="Согласование изменений" width={760} onClose={()=>show(false)} footer={<Button variant="secondary" icon={RefreshCw} size="sm" disabled={busy} onClick={()=>list()}>Обновить</Button>}>
   <div className="rv stack">
    <p className="note">Здесь собраны спорные поля задач. Независимые правки уже сохранены.</p>
    {error&&<p role="alert" className="text-error">{error}</p>}
    {rows?.items.map(r=><button type="button" className="rv-row" key={r.latest} onClick={()=>compare(r)}>
     <div><small>№ {r.id} · {r.title}</small><b>{r.label}</b></div>
     <span>Вариантов · {r.n}</span><ChevronRight size={17}/></button>)}
    {rows&&!rows.items.length&&<Empty icon={Check} title="Все изменения согласованы"/>}
    {busy?<Spinner/>:rows?.more&&<Button variant="secondary" onClick={()=>list(true)}>Показать ещё</Button>}
   </div>
  </Modal>}
  {open&&view&&<Compare key={view.id+'-'+view.field+'-'+view.version+'-'+view.options.at(-1).id} view={view} back={()=>list()} reload={()=>compare(view)}
   onSaved={()=>{refresh();list()}}/>}
 </>
}
const kinds={baseline:'До обновления программы',created:'Создание задачи',decision:'Решение руководителя',edit:'Изменение',merge:'Объединение правок'}
function Timeline({id,close}){
 const [decisions,tab]=useState(false),[rows,load]=useState(null),[error,setError]=useState(''),[busy,lock]=useState(false)
 const format=useFormat()
 async function fetchPage(more=false){
  lock(true);setError('')
  try{
   const before=more?rows.items.at(-1)[decisions?'id':'version']:undefined
   const r=await api('host.taskHistory',{id,before,decisions})
   load(more?{...r,items:rows.items.concat(r.items)}:r)
  }catch(e){setError(e.message)}finally{lock(false)}
 }
 useEffect(()=>{load(null);fetchPage()},[id,decisions])
 return <Modal title={'История изменений · № '+id} width={786} onClose={close}>
  <div className="rv stack">
   <div className="row wrap">{['Версии задачи','Согласование'].map((s,i)=><Button key={i} size="sm" variant={!!i===decisions?'primary':'secondary'} disabled={busy} onClick={()=>{load(null);tab(!!i)}}>{s}</Button>)}</div>
   {error&&<p className="text-error">{error}</p>}
   {rows&&!rows.items.length&&<p>{decisions?'Предложений пока нет.':'Новые версии появятся после первого изменения задачи.'}</p>}
   {rows?.items.map(r=>decisions?<article className="rv-event" key={r.id}>
    <small>{r.author} · {when(r.at)}</small><h3>{r.label}</h3>
    <p>Предложение · {format(r.field,r.proposed)}</p>
    {r.closed?<><small>{r.decision==='replaced'?'Автор обновил вариант':r.decision==='manual'?'Объединено вручную':r.decision==='accepted'?'Принято':'Рассмотрено'} · {r.decidedBy} · {when(r.closed)}</small><p>Итог · {format(r.field,r.chosen)}</p></>:<b>На согласовании</b>}
   </article>:<article className="rv-event" key={r.version}>
    <div className="rv-head"><b>Версия {r.version} · {kinds[r.kind]}</b><small>{when(r.at)}</small></div>
    <div>{r.author||'Исходная версия без сведений об авторе'}</div>
    {r.diff.map(c=><div key={c.key} className="rv-change"><b>{c.label}</b>
     <div><p>{format(c.key,c.was)}</p><ArrowRight size={16}/><p>{format(c.key,c.want)}</p></div></div>)}
    <details><summary>Состояние задачи</summary>
     <p><b>{r.snapshot.title}</b></p><p>{r.snapshot.description||'Без описания'}</p>
     <p>{format('status',r.snapshot.status)} · {format('archived',r.snapshot.archived)}</p>
     <p>Начало · {format('start',r.snapshot.start)}<br/>Срок · {format('due',r.snapshot.due)}</p>
     <p>Постановщик · {format('creatorId',r.snapshot.creatorId)}<br/>Ответственный · {format('responsibleId',r.snapshot.responsibleId)}<br/>Исполнитель · {format('executorId',r.snapshot.executorId)}</p>
     {Object.entries(r.snapshot.roles).map(([k,v])=><p key={k}>{format('member.',v)} · {format('executorId',+k)}</p>)}
     {r.snapshot.sections.map(s=><p key={s.id}>{format('section',s)}</p>)}
    </details>
   </article>)}
   {busy?<Spinner/>:rows?.more&&<Button variant="secondary" onClick={()=>fetchPage(true)}>Показать ещё</Button>}
  </div>
 </Modal>
}
export function TaskHistory({id}){
 const [open,show]=useState(false)
 return <><Button size="sm" variant="secondary" icon={History} onClick={()=>show(true)}>История</Button>
 {open&&<Timeline id={id} close={()=>show(false)}/>}</>
}
