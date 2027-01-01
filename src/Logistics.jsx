import React,{useEffect,useRef,useState} from 'react'
import {CalendarDays,FileSpreadsheet,MapPin,Plus,Route,Search,UsersRound,X} from 'lucide-react'
import {api,Button,Empty,Field,IconButton,Modal,PageHeader,Spinner,useApp} from './ui'
import {MonthPicker} from './Reports'
import {DateField} from './DateField'
import './Logistics.css'
const pad=n=>String(n).padStart(2,'0')
const isoToday=()=>{const d=new Date();return [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')}
const dateText=day=>day.split('-').reverse().join('.')
const norm=text=>String(text||'').toLowerCase().replaceAll('ё','е')
const weekdays=['Вс','Пн','Вт','Ср','Чт','Пт','Сб']
const label=r=>[r.place,r.object].filter(Boolean).join(' · ')||'Место не указано'
function crew(row,names){
 return [...row.members.map(id=>names.get(id)||'Сотрудник № '+id),row.names].filter(Boolean).join(', ')
}

function TripEditor({value,names,close,saved}){
 const {people,toast}=useApp()
 const [row,set]=useState(value),[search,find]=useState(''),[tasks,list]=useState([]),[busy,lock]=useState(false),[error,fail]=useState('')
 const readonly=row.editable===false
 const change=(key,v)=>set(prev=>({...prev,[key]:v}))
 const bind=key=>({value:row[key]||'',readOnly:readonly,onChange:e=>change(key,e.target.value)})
 useEffect(()=>{
  if(!readonly)api('tasks.list',{compact:true}).then(data=>list((Array.isArray(data)?data:data.tasks||data.items||[]).filter(t=>t.title))).catch(()=>{})
 },[readonly])
 const matches=people.filter(p=>p.status==='active'&&!row.members.includes(p.id)&&norm(p.name+' '+(p.departmentName||'')).includes(norm(search.trim()))).slice(0,10)
 async function save(cancelled=false,another=false){
  if(busy||readonly)return
  lock(true);fail('')
  try{
   const result=await api('trips.save',{...row,cancelled})
   toast(cancelled?'Выезд отменён':another?'Сохранено. Заполните следующий объект.':'Выезд сохранён')
   saved(result.day,another?{day:result.day,members:result.members,names:result.names,place:result.place}:null)
  }catch(e){fail(e.message)}finally{lock(false)}
 }
 return <Modal title={readonly?'Сведения о выезде':value.cancelled?'Отменённый выезд':value.id?'Изменить выезд':'Новый выезд'} width={660} onClose={close} footer={<>
  {value.id&&!readonly&&!value.cancelled&&<button type="button" className="text-link trip-cancel" disabled={busy} onClick={()=>window.confirm('Перенести этот выезд в отменённые?')&&save(true)}>Отменить выезд</button>}
  <Button variant="secondary" onClick={close} disabled={busy}>Закрыть</Button>
  {!readonly&&<>{!value.id&&<Button variant="secondary" icon={Plus} form="trip" type="submit" value="more" disabled={busy}>Ещё объект</Button>}
   <Button form="trip" type="submit" disabled={busy}>{value.cancelled?'Восстановить':'Сохранить'}</Button></>}
 </>}>
  <form id="trip" className="stack" onSubmit={e=>{e.preventDefault();save(false,e.nativeEvent.submitter?.value==='more')}}>
    <div className="trip-where">
      <Field label="Дата выезда"><DateField label="Дата выезда" value={row.day} disabled={readonly} onChange={e=>change('day',e.target.value)}/></Field>
      <Field label="Куда"><input placeholder="Город, адрес или маршрут" maxLength={240} {...bind('place')}/></Field>
    </div>
    <Field label="Объект"><input placeholder="Название или задача из списка" maxLength={400} list="trip-sites" {...bind('object')}/>
      <datalist id="trip-sites">{tasks.map(t=><option key={t.id} value={t.title}/>)}</datalist></Field>
    <div className="trip-crew"><b>Кто едет</b>
      {row.members.length>0&&<div className="row wrap">{row.members.map(id=><span className="trip-person" key={id}>{names.get(id)||'№ '+id}
        {!readonly&&<button type="button" aria-label={'Убрать '+names.get(id)} onClick={()=>change('members',row.members.filter(n=>n!==id))}><X size={14}/></button>}</span>)}</div>}
      {!readonly&&<><input aria-label="Поиск участника" placeholder="Найти сотрудника" value={search} onChange={e=>find(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(matches.length===1){change('members',[...row.members,matches[0].id]);find('')}}}}/>
      <div className="trip-choices">{matches.map(p=><button type="button" key={p.id} onClick={()=>{change('members',[...row.members,p.id]);find('')}}><Plus size={14}/>{p.name}</button>)}
      {!matches.length&&<small>Введите фамилии вручную ниже.</small>}</div></>}
      {(!readonly||row.names)&&<input aria-label="ФИО вручную" placeholder="Другие участники или ФИО вручную" maxLength={1000} {...bind('names')}/>}
    </div>
    <Field label="Цель / задача"><textarea rows={2} placeholder="Что предстоит сделать" maxLength={1500} {...bind('purpose')}/></Field>
    <Field label="Примечание"><textarea rows={2} placeholder="Транспорт, время сбора, документы…" maxLength={1500} {...bind('note')}/></Field>
    {value.author&&<small>Добавил сотрудник · {names.get(value.author)||'№ '+value.author}</small>}
    {error&&<p role="alert" className="text-error">{error}</p>}
  </form>
 </Modal>
}

const text=v=>String(v??'').trim()
async function readSchedule(file){
 if(file.size>2*1024*1024)throw Error('Выберите график XLSX размером до 2 МБ.')
 const {default:read}=await import('read-excel-file/browser')
 const rows=[]
 for(const {data} of await read(file)){
   const h=data.findIndex(r=>norm(r[0])==='дата'&&norm(r[2]).includes('фио')&&norm(r[3]).includes('объект'))
   if(h<0)continue
   for(const r of data.slice(h+1)){
    if(!r.slice(2,12).some(x=>text(x)))continue
    const dt=r[0] instanceof Date?r[0]:typeof r[0]==='number'?new Date((r[0]-25569)*86400000):null
    if(!dt||!Number.isFinite(dt.getTime()))throw Error('Проверьте даты в первом столбце Excel.')
    const day=dt.toISOString().slice(0,10),note=text(r[11])
    let added=false
    for(const i of [2,5,8]){
      const names=text(r[i]),object=text(r[i+1]),purpose=text(r[i+2])
      if(!names&&!object&&!purpose)continue
      rows.push({day,slot:(i-2)/3+1,names,object,purpose,note})
      added=true
    }
    if(!added&&note)rows.push({day,slot:0,note})
   }
 }
 if(!rows.length)throw Error('Нужны строки графика с колонками «Дата», «День недели», «ФИО 1», «Объект / место 1» и «Цель / задача 1».')
 return rows
}
function ImportTrips({close,done}){
 const [rows,set]=useState([]),[busy,lock]=useState(false),[error,fail]=useState('')
 const {toast}=useApp()
 async function preview(file){
   if(!file)return
   lock(true);set([]);fail('')
   try{set(await readSchedule(file))}catch(e){fail(e.message||'Не удалось открыть таблицу.')}finally{lock(false)}
 }
 async function save(){
   lock(true)
   try{
    // Bound each upload on slow connections. Repeating an interrupted import is safe.
    const result={added:0,skipped:0}
    let offset=0
    while(offset<rows.length){
      let bytes=0,end=offset
      while(end<rows.length&&bytes<360000)bytes+=new TextEncoder().encode(JSON.stringify(rows[end++])).length+1
      const part=await api('trips.import',{rows:rows.slice(offset,end)})
      offset=end;result.added+=part.added;result.skipped+=part.skipped
    }
    toast('Добавлено записей · '+result.added+'   Пропущено повторов · '+result.skipped)
    done(rows[0].day)
   }catch(e){fail(e.message)}finally{lock(false)}
 }
 return <Modal title="Импорт графика выездов" width={690} onClose={close} footer={<>
  <Button variant="secondary" onClick={close} disabled={busy}>Закрыть</Button>
  <Button disabled={!rows.length||busy} onClick={save}>{busy?'Обработка…':'Добавить в график'}</Button>
 </>}><div className="stack">
  <p>Выберите Excel с графиком выездов. Загрузятся заполненные строки всех листов. Прежние записи останутся, точные повторы импорта будут пропущены.</p>
  <input type="file" accept=".xlsx" disabled={busy} onChange={e=>preview(e.target.files[0])}/>
  {!!rows.length&&<><b>К добавлению · {rows.length}   Дней · {new Set(rows.map(r=>r.day)).size}</b>
  <p className="note">ФИО сохранятся текстом. Чтобы сотрудник увидел поездку в своём графике, выберите его из списка при редактировании.</p>
  <div className="trip-preview">{rows.map((r,i)=><div key={i}><b>{dateText(r.day)}</b><span>{[r.names,r.object,r.purpose,r.note].filter(Boolean).join(' · ')}</span></div>)}</div></>}
  {error&&<p role="alert" className="text-error">{error}</p>}
 </div></Modal>
}

export default function Logistics(){
 const {time,me,people,info}=useApp()
 const today=time?.today||isoToday()
 const [month,select]=useState(today.slice(0,7)),[rows,set]=useState(null),[error,fail]=useState(''),[tick,reload]=useState(0)
 const [query,search]=useState(''),[filter,view]=useState('all'),[editor,edit]=useState(null),[importing,load]=useState(false)
 const counter=useRef(0),toToday=useRef(false)
 const [year,m]=month.split('-').map(Number)
 const names=new Map(people.map(p=>[p.id,p.name]))
 function go(value){select(value);set(null);reload(n=>n+1)}
 function saved(day,next){
   go(day.slice(0,7));edit(next?{...next,key:++counter.current}:null);load(false);view('all');search('')
 }
 useEffect(()=>{
  let alive=true,busy=false
  async function refresh(){
    if(busy||document.hidden)return
    busy=true
    try{
      const data=await api('trips.month',{month})
      if(alive){set(data);fail('')}
    }catch(e){if(alive)fail(e.message)}finally{busy=false}
  }
  refresh()
  const timer=setInterval(refresh,4500)
  return ()=>{alive=false;clearInterval(timer)}
 },[month,tick])
 useEffect(()=>{
   if(rows&&toToday.current){
    toToday.current=false
    document.querySelector('.trip-today')?.scrollIntoView({block:'center'})
   }
 },[rows])
 const visible=(rows||[]).filter(r=>!!r.cancelled===(filter==='cancelled')&&(filter!=='mine'||r.members.includes(me.id)||r.author===me.id)&&norm([label(r),crew(r,names),r.purpose,r.note].join(' ')).includes(norm(query.trim())))
 const days=Array.from({length:new Date(year,m,0).getDate()},(_,i)=>month+'-'+pad(i+1))
 const grouped=new Map(days.map(d=>[d,[]]))
 for(const row of visible)grouped.get(row.day)?.push(row)
 const shown=days.filter(d=>filter==='all'&&!query.trim()||grouped.get(d).length)
 const add=day=>edit({day,members:[],key:++counter.current})
 return <div className="page trip-page">
  <PageHeader title="Логистика" subtitle="Общий график · Все сотрудники могут просматривать и менять выезды" actions={<>
    {<Button variant="secondary" icon={FileSpreadsheet} disabled={info.sync?.online===false} title={info.sync?.online===false?'Для импорта подключитесь к основному ПК':'Загрузить общий график'} onClick={()=>load(true)}>Импорт Excel</Button>}
    <Button icon={Plus} onClick={()=>add(month===today.slice(0,7)?today:days[0])}>Новый выезд</Button></>}/>
  <div className="panel trip-panel">
   <div className="trip-tools row wrap">
    <MonthPicker month={month} onChange={go} yearLabel="Год выезда"/>
    <Button icon={CalendarDays} variant="secondary" onClick={()=>{toToday.current=true;go(today.slice(0,7));view('all');search('')}}>Сегодня</Button>
    <div className="trip-find"><Search size={16}/><input aria-label="Поиск выездов" placeholder="Место, объект, сотрудник" value={query} onChange={e=>search(e.target.value)}/></div>
    <select aria-label="Вид графика" value={filter} onChange={e=>view(e.target.value)}>
     <option value="all">Все дни</option><option value="planned">Только с выездами</option><option value="mine">Мои выезды</option><option value="cancelled">Отменённые</option>
    </select>
   </div>
   {error?<Empty title="График недоступен" text={error}/>:!rows?<Spinner/>:!shown.length?<Empty icon={Route} title="Выездов не найдено"/>:<>
    <div className="trip-head"><span>Дата</span><div><span>Объект 1</span><span>Объект 2</span><span>Объект 3</span></div><b title="Выездов в выборке">{visible.length}</b></div>
    {shown.map(d=>{
      const dow=new Date(d+'T12:00:00').getDay(),items=grouped.get(d)
      return <div key={d} data-day={d} className={'trip-day '+(d===today?'trip-today':dow===0||dow===6?'trip-weekend':'')}>
        <div className="trip-date"><b>{d.slice(-2)}</b><span>{weekdays[dow]}</span></div>
        <div className="trip-slots">
         {items.map(row=><button className={'trip-item'+(row.cancelled?' trip-void':'')} key={row.id} onClick={()=>edit(row)}>
          <b><MapPin size={14}/>{label(row)}</b>
          {crew(row,names)&&<span><UsersRound size={14}/>{crew(row,names)}</span>}
          {row.purpose&&<span>{row.purpose}</span>}
          {row.note&&<small>{row.note}</small>}
          {!row.editable&&<small>Только просмотр</small>}
         </button>)}
         {!items.length&&<button className="trip-free" onClick={()=>add(d)}><Plus size={14}/> Добавить выезд</button>}
        </div>
        <IconButton label={'Добавить выезд на '+dateText(d)} icon={Plus} size={16} onClick={()=>add(d)}/>
      </div>
    })}</>}
  </div>
  {editor&&<TripEditor key={editor.key||editor.id} value={editor} names={names} close={()=>edit(null)} saved={saved}/>}
  {importing&&<ImportTrips close={()=>load(false)} done={saved}/>}
 </div>
}
