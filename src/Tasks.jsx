import {GifPicker,gifText,MessageText} from './ChatMedia'
import Meeting from './Meeting'
import {ReviewQueue,TaskHistory} from './TaskReview'
import {authorStyle,useMessageMarks,messageDay} from './MessageMarks'
import {TaskLetter} from './Mailbox'
import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {UserPlus, ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Building2,
  CalendarClock, Check, ChevronDown, ChevronRight, ClipboardList, Clock3,
  Factory, FileCheck2, FlaskConical, HardHat, House, Landmark, Leaf, MapPin, Monitor, MessageCircle, MessagesSquare,
  Pencil, Play, Plus, Reply, RotateCcw, Search, SendHorizontal, SlidersHorizontal, Video, Warehouse, X} from 'lucide-react'
import {api, useApp, Modal, Avatar, Button, IconButton, Empty, Spinner, PageHeader, Field} from './ui'
import './Tasks.css'
import {byDue,deadline,deferred,localDay} from './deadlines.js'
import {useTaskStyle} from './TaskStyle'
import {DateField,endOfDay} from './DateField'

const STATUS = {deferred:'Отложено',active:'В работе',new:'Новая',overdue:'Просрочена',done:'Завершена',archived:'Скрыта ранее'}
const expired = (date)=>date && endOfDay(date)<Date.now()
const stateOf = t=>t.status==='done'?'done':t.archived?'archived':deferred(t)?'deferred':expired(t.due)?'overdue':t.status
const D = date=>new Date(typeof date==='string'&&date.length===10?date+'T12:00:00':date)
const dateShort = date=>D(date).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:D(date).getFullYear()===new Date().getFullYear()?undefined:'numeric'}).replace(' г.','').replace('.','')
const timeShort = date=>D(date).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})
const fullDate = date=>date?.length===10?D(date).toLocaleDateString('ru-RU',{dateStyle:'long'}):date ? D(date).toLocaleString('ru-RU',{dateStyle:'long',timeStyle:'short'}) : 'Не указан'
const toInput = value=>value ? new Date(+D(value)-D(value).getTimezoneOffset()*60000).toISOString().slice(0,16) : ''
const fromInput = value=>value ? D(value).toISOString() : null
const doneCount = t=>t.sections.filter(s=>s.done).length
const identities = t=>[...new Set([t.creatorId,t.responsibleId,t.executorId,...t.coexecutors,...t.observers,...t.sections.map(s=>s.assigneeId)])]
const directories=new WeakMap()
function who(people,id){
  if(!directories.has(people))directories.set(people,new Map(people.map(p=>[p.id,p])))
  return directories.get(people).get(id)||{name:'Сотрудник',id}
}
const plural = (n,one,two,many)=>n%100>=11 && n%100<=14?many:n%10===1?one:n%10>=2 && n%10<=4?two:many

function Deadline({task,full=false,info}){
  const {date,weekday,short,tone,hint}=info||deadline(task)
  const label=task.due?weekday+', '+date:'Без срока'
  return <span className={'tk-deadline due-'+tone+(full?' due-full':'')} title={label}>
    {full&&<span className="due-label"><CalendarClock size={15}/> Крайний срок</span>}
    {task.due?<time dateTime={task.due} aria-label={label}>{full?weekday:short}, {date}</time>:<span>{date}</span>}
    {hint&&<small>{hint}</small>}
  </span>
}

function Status({task}) {
  const name=stateOf(task)
  return <span className={'tk-state is-'+name}>{STATUS[name]}</span>
}
const art=[
  [/завод|абз|промышл|котельн/i,Factory,'blue'],
  [/реконстр|ремонт/i,HardHat,'orange'],
  [/замер|генплан/i,MapPin,'cyan'],
  [/анализ|лаборатор|проб|измерен|исследован/i,FlaskConical,'violet'],
  [/эколог|выброс|охран[аы]|воздух|озелен/i,Leaf,'mint'],
  [/склад|ангар|логист|терминал/i,Warehouse,'orange'],
  [/строит|монтаж|ремонт|возведен/i,HardHat,'orange'],
  [/жил|дом|застрой|квартир/i,House,'cyan'],
  [/акт|документ|согласован|отч[её]т|смет|эксперт/i,FileCheck2,'violet'],
  [/площадк|трасс|дорог|план|геодез/i,MapPin,'mint'],
  [/школ|культур|бан[к]|театр|музе/i,Landmark,'cyan'],
  [/центр|корпус|проект|офис|здан/i,Building2,'blue']
]
function ProjectIcon({task}) {
  const [,Icon,tone]=art.find(([re])=>re.test(task.title))||[null,ClipboardList,['blue','mint','orange','violet','cyan'][task.id%5]]
  return <span className={'tk-art tk-'+tone}><Icon size={20} strokeWidth={1.8}/></span>
}
function SectionMeter({task}) {
  const n=task.sectionCount??task.sections.length, done=task.doneCount??doneCount(task)
  return n ? <span className="tk-meter"><i><b style={{width:100*done/n+'%',background:done===n?'var(--green)':undefined}}/></i>
    {done} из {n} {plural(n,'раздела','разделов','разделов')}</span> : <span className="tk-meter">{task.id>=1e12?'На этом ПК':'Задача № '+task.id}</span>
}

export default function Tasks(){
  const {route,me,people,departments,navigate,refresh,toast,info}=useApp()
  const [results,setResults]=useState(null)
  const [browse,showOthers]=useState(false),[extra,setExtra]=useState([]),[preview,peek]=useState(null)
  const [completed,toggleDone]=useState(()=>localStorage.getItem('orbita.done.'+me.id)!=='hide')
  const appearance=useTaskStyle(me.id,toast)
  const allowBrowse=me.role!=='admin'&&!me.viewAll
  const [outside,includeOutside]=useState(()=>localStorage.getItem('eco.teams.'+me.id)!=='mine')
  const [specific,chooseTeam]=useState('')
  const byPerson=React.useMemo(()=>new Map(people.map(p=>[p.id,p.departmentId||0])),[people])
  const team=allowBrowse?'':!outside?String(me.departmentId||0):specific==='0'||departments.some(d=>String(d.id)===specific)?specific:''
  function teamMatch(task){
    return !team||(task.workers||[task.responsibleId]).some(uid=>(byPerson.get(uid)||0)===Number(team))
  }
  function teams(on,id=''){
    includeOutside(on);chooseTeam(id);setTab('all');setResponsible('');setStatus('');setTerm('')
    localStorage.setItem('eco.teams.'+me.id,on?'all':'mine')
  }
  const online=!info.sync||info.sync.online
  const showAll=browse&&allowBrowse&&online
  useEffect(()=>{
    if(!showAll){setExtra([]);peek(null);return}
    let stopped=false,timer,revision
    async function read(){
      try{
        const data=await api('tasks.browse',{revision})
        if(!stopped&&!data.unchanged){revision=data.revision;setExtra(data.items)}
      }catch(e){if(!stopped){toast(e.message,'error');showOthers(false)}}
      if(!stopped)timer=setTimeout(read,8000)
    }
    read()
    return ()=>{stopped=true;clearTimeout(timer)}
  },[showAll,toast])
  async function openTaskRow(t){
    if(!t.preview)return navigate('tasks',{id:t.id})
    try{peek(await api('tasks.preview',{id:t.id}))}catch(e){toast(e.message,'error')}
  }
  const [matches,setMatches]=useState(null)
  const revision=useRef('')
  const [error,setError]=useState('')
  const canCreate=me.role==='admin'||me.access?.createTasks===true
  const [newTask,setNewTask]=useState(false)
  useEffect(()=>{if(!canCreate)setNewTask(false)},[canCreate])
  const [tab,setTab]=useState('all')
  const [term,setTerm]=useState('')
  const [filters,setFilters]=useState(false)
  const [status,setStatus]=useState('')
  const [responsible,setResponsible]=useState('')
  const [sort,setSort]=useState({key:'due',dir:1})
  // Update even when the data revision has not changed overnight.
  const [,setDay]=useState(localDay)
  useEffect(()=>{
    let timer
    function tick(){
      clearTimeout(timer)
      const now=new Date()
      setDay(localDay(now))
      timer=setTimeout(tick,new Date(now.getFullYear(),now.getMonth(),now.getDate()+1)-now+100)
    }
    tick()
    window.addEventListener('focus',tick)
    return ()=>{clearTimeout(timer);window.removeEventListener('focus',tick)}
  },[])
  const [limit,setLimit]=useState(40)
  const search=useRef()
  const id=route.id
  useEffect(()=>{
    if (id) return
    let cancelled=false, pending=false,shown=true
    async function load(){
      if (pending||cancelled||document.hidden||!shown) return
      pending=true
      try {
        const data=await api('tasks.list',{compact:true,revision:revision.current})
        if(!cancelled){
          if(!data.unchanged){revision.current=data.revision;setResults(data.items)}
          setError('')
        }
      } catch(e) {if(!cancelled)setError(e.message)}
      finally{pending=false}
    }
    load()
    const timer=setInterval(load,7000)
    const unsub=window.orbit?.onVisibility(v=>{shown=v;load()})
    document.addEventListener('visibilitychange',load)
    return ()=>{clearInterval(timer);cancelled=true;unsub?.();document.removeEventListener('visibilitychange',load)}
  },[id, me.id])
  useEffect(()=>{setLimit(40)},[tab,term,status,responsible,sort,team])
  const q=term.trim().toLowerCase()
  useEffect(()=>{
    if(!q||id)return
    let cancelled=false
    const timer=setTimeout(async()=>{
      try{
        const ids=await api('tasks.search',{query:q})
        if(!cancelled)setMatches({q,ids:new Set(ids)})
      }catch(e){if(!cancelled)setError(e.message)}
    },230)
    return ()=>{cancelled=true;clearTimeout(timer)}
  },[q,id,results,people])
  const responsibleIds=React.useMemo(()=>new Set([...(results||[]),...extra].map(t=>t.responsibleId)),[results,extra])
  if(id) return <Details key={id} id={id}/>
  const ownIds=new Set(results?.map(t=>t.id))
  const live=[...(results||[]),...(showAll?extra.filter(t=>!ownIds.has(t.id)):[])].filter(t=>!t.archived&&teamMatch(t))
  const open=live.filter(t=>t.status!=='done')
  const tabs=[
    ['all',allowBrowse&&!showAll?'С моим участием':'Все задачи',completed?live:open],
    ['mine','Мои задачи',open.filter(t=>t.mine)],
    ['given','Поручил',open.filter(t=>!t.preview&&t.creatorId===me.id)],
    ['deferred','Отложенные',open.filter(deferred)],
    ['completed','Завершённые',[...live.filter(t=>t.status==='done'),...(results||[]).filter(t=>t.archived&&teamMatch(t))]]
  ].filter(([key])=>key!=='completed'||completed)
  function reset(){chooseTeam('');setStatus('');setResponsible('');setTerm('');setFilters(false)}
  function changeTab(key){setTab(key);setStatus('')}
  const group=tabs.find(([key])=>key===tab)[2]
  const displayed=group.filter(t=>
    (!q||t.title.toLowerCase().includes(q)||(matches?.q===q&&matches.ids.has(t.id))) &&
    (!status||stateOf(t)===status) && (!responsible||t.responsibleId===+responsible))
  function order(key) {
    setSort(prev=>prev.key!==key?{key,dir:1}:prev.dir===1?{key,dir:-1}:{key:'due',dir:1})
  }
  if(sort.key) displayed.sort((a,b)=>{
    const {key,dir}=sort
    if(key==='due')return byDue(a,b,dir)
    const label=t=>key==='responsibleId'?who(people,t.responsibleId).name:key==='status'?STATUS[stateOf(t)]:t.title
    return label(a).localeCompare(label(b),'ru',{numeric:true})*dir
  })
  function heading(key,title) {
    const Icon=sort.key!==key?ArrowUpDown:sort.dir===1?ArrowUp:ArrowDown
    return <button onClick={()=>order(key)} className={sort.key===key?'sorted':''} title="Сортировать">{title}<Icon size={13}/></button>
  }
  const editor=canCreate&&newTask&&<Editor onClose={()=>setNewTask(false)} onSaved={t=>{
    setNewTask(false);reset();setTab('all');refresh()
    if(!allowBrowse||identities(t).includes(me.id))navigate('tasks',{id:t.id})
    else toast('Задача создана и передана участникам')
  }}/>
  const action=canCreate&&<Button icon={Plus} onClick={()=>setNewTask(true)}>Новая задача</Button>
  const hasFilters=Number(!!status)+Number(!!responsible)
  const options=<div className="row wrap tk-visibility">
    {allowBrowse&&<label className="row" title={online?'Чужие задачи доступны без переписки и редактирования':'Для общего просмотра нужен основной ПК'}><input type="checkbox" checked={showAll} disabled={!online} onChange={e=>{showOthers(e.target.checked);changeTab('all');reset()}}/>Показать все задачи, даже без моего участия</label>}
    <label className="row"><input type="checkbox" checked={completed} onChange={e=>{const on=e.target.checked;toggleDone(on);localStorage.setItem('orbita.done.'+me.id,on?'show':'hide');if(!on&&(tab==='completed'||status==='done'))changeTab('all')}}/>Показывать завершённые</label>
    {!allowBrowse&&<>
     <label className="row" title="По ответственному, исполнителю, соисполнителям и исполнителям разделов"><input type="checkbox" checked={outside} onChange={e=>teams(e.target.checked)}/>Показывать проекты других отделов</label>
     <select className="tk-team" aria-label="Отдел проекта" value={team} disabled={!outside} onChange={e=>teams(true,e.target.value)}>
       <option value="">Все отделы</option>
       {departments.map(d=><option key={d.id} value={d.id}>{d.name}{me.departmentId===d.id?' · мой отдел':''}</option>)}
       <option value="0">Без отдела</option>
     </select>
    </>}
  </div>
  if(appearance.meeting)return <div {...appearance.page}>
    <PageHeader title="Задачи" actions={<>{appearance.tools}{action}</>}/>
    <Meeting tasks={results} extra={showAll?extra:[]} browse={allowBrowse} all={showAll} online={online} toggle={showOthers} error={error} open={openTaskRow}/>
    {editor}
    {preview&&<Modal title="Только просмотр" onClose={()=>peek(null)}><div className="stack"><h2>{preview.title}</h2><Deadline task={preview} full/><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{preview.description}</p></div></Modal>}
  </div>
  if(results?.length===0&&!error&&!showAll){
    const alone=me.role==='admin'&&people.filter(p=>selectable(p,me)).length===1
    return <div {...appearance.page}>
      <PageHeader title="Задачи" actions={appearance.tools}/>{options}
      <section className="panel tk-welcome">
        <div className="tk-picture" aria-hidden="true">
          <div className="tk-paper"/>
          <div className="tk-checklist">{[0,1,2].map(n=><div key={n}><i>{n<2&&<Check size={12} strokeWidth={3}/>}</i><b/></div>)}</div>
          <div className="tk-done"><Check size={22} strokeWidth={3}/></div>
        </div>
        <h2>{alone?'С чего начать?':'Пока нет задач'}</h2>
        <p>{alone?'Пригласите сотрудников, чтобы назначать им задачи. Вы также можете создать задачу для себя.':canCreate?'Здесь появятся ваши задачи. Создайте первую или дождитесь назначения от коллеги.':'Здесь появятся задачи, в которые вас добавят коллеги.'}</p>
        <div className="row wrap">
          {alone&&<Button icon={UserPlus} onClick={()=>navigate('team',{invite:true})}>Пригласить сотрудника</Button>}
          {alone?<Button variant="secondary" icon={Plus} onClick={()=>setNewTask(true)}>Новая задача</Button>:action}
        </div>
      </section>
      {editor}
    </div>
  }
  return <div {...appearance.page}>
    <PageHeader title="Задачи" actions={<>{appearance.tools}{me.role==='admin'&&<ReviewQueue/>}{(results||error)&&action}</>}/>
    {options}
    {preview&&<Modal title="Только просмотр" onClose={()=>peek(null)} width={610} footer={<Button variant="secondary" onClick={()=>peek(null)}>Закрыть</Button>}>
      <div className="stack" style={{overflowWrap:'anywhere'}}><h2>{preview.title}</h2><Status task={preview}/>
        <Deadline full task={preview}/>
        <p style={{whiteSpace:'pre-wrap'}}>{preview.description}</p>
        <div>Ответственный · {who(people,preview.responsibleId).name}</div>
        <div>Исполнитель · {who(people,preview.executorId).name}</div>
        {preview.sections.map((s,i)=><div key={i}>{s.done?'✓ ':''}{s.title} · {fullDate(s.due)}</div>)}
        <small>Вы не участвуете в этой задаче. Переписка и изменение данных недоступны.</small>
      </div>
    </Modal>}
    <div className="panel tk-table">
      <div className="tk-tools">
        <select className="tk-mobile-tabs" aria-label="Список задач" value={tab} onChange={e=>changeTab(e.target.value)}>
          {tabs.map(([key,label,items])=><option key={key} value={key}>{label} · {items.length}</option>)}
        </select>
        <div className="tk-tabs">
          {tabs.map(([key,label,items])=>
            <button type="button" key={key} aria-pressed={tab===key} onClick={()=>changeTab(key)}>
              {label} {items.length>0&&<small>{items.length}</small>}
            </button>
          )}
        </div>
        <div className="tk-toolbar">
          <div className="tk-search"><Search size={17}/><input ref={search} maxLength={500} aria-label="Поиск по задачам" placeholder="Поиск по задачам" value={term} onChange={e=>setTerm(e.target.value)}/>
          {term&&<IconButton icon={X} size={15} label="Очистить поиск" onClick={()=>{setTerm('');search.current.focus()}}/>}</div>
          <Button icon={SlidersHorizontal} variant="secondary" aria-pressed={filters} className={filters||hasFilters?'filtered':''} onClick={()=>setFilters(!filters)}>Фильтры{hasFilters?' · '+hasFilters:''}</Button>
        </div>
      </div>
      {filters&&<div className="tk-options">
        {tab!=='completed'&&<select aria-label="Статус" value={status} onChange={e=>setStatus(e.target.value)}>
          <option value="">Все статусы</option>
          {[...(tab==='deferred'?['deferred']:['new','active','overdue','deferred']),...(tab==='all'&&completed?['done']:[])].map(s=><option key={s} value={s}>{STATUS[s]}</option>)}
        </select>}
        <select aria-label="Ответственный" value={responsible} onChange={e=>setResponsible(e.target.value)}>
          <option value="">Все ответственные</option>
          {people.filter(p=>responsibleIds.has(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <Button size="sm" variant="ghost" onClick={reset}>Сбросить</Button>
      </div>}
      {error&&<div className="tk-alert">{error}</div>}
      {(!results||q&&!displayed.length&&matches?.q!==q)&&!error?<Spinner/>:!displayed.length?<Empty icon={ClipboardList}
        title={team&&!q&&!hasFilters?'В выбранном отделе таких задач нет':q||hasFilters?'Ничего не найдено':tab==='completed'?'Пока нет завершённых задач':'Здесь пока нет задач'}
        text={team?'Выберите другой отдел или покажите проекты всех отделов.':q||hasFilters?'Измените запрос или сбросьте фильтры.':tab==='all'&&canCreate?'Создайте задачу, назначьте исполнителя и укажите сроки по разделам.':undefined}
        action={team?<Button variant="secondary" onClick={()=>teams(true)}>Показать все отделы</Button>:q||hasFilters?<Button variant="secondary" onClick={reset}>Сбросить поиск и фильтры</Button>:undefined}
      />:<>
        <div className={appearance.grid?"tk-tile-sort":"tk-grid tk-columns"}>
          {heading('title','Задача')}{heading('responsibleId','Ответственный')}{heading('due','Крайний срок')}{heading('status','Статус')}
          {!appearance.grid&&<span>Чат</span>}
        </div>
        <div className={appearance.grid?'tk-cards':'tk-rows'}>
        {displayed.slice(0,limit).map(t=>{
          const p=who(people,t.responsibleId)
          const dueInfo=deadline(t)
          if(appearance.grid)return <button key={t.id} type="button" data-deadline={dueInfo.tone} className={'tk-card tk-task tile-'+stateOf(t)} onClick={()=>openTaskRow(t)}>
            <span className="row between"><ProjectIcon task={t}/><Status task={t}/></span>
            {t.unread>0&&<b className="tk-new" aria-label={'Новых событий · '+t.unread}>{t.unread}</b>}
            <strong title={t.title}>{t.title}</strong>
            <SectionMeter task={t}/>
            <span className="row between tk-card-info">
              <Deadline task={t} info={dueInfo}/>
              {t.preview?<span className="tk-comments"><Monitor size={14}/> Просмотр</span>:
                <span className={'tk-comments '+(t.unread?'tk-unread':'')} title={t.unread?'Непрочитанные события':'Сообщения'}><MessageCircle size={15}/>{t.messages||0}</span>}
            </span>
            <span className="tk-person" title={'Ответственный · '+p.name}><Avatar user={p} size={26}/><span className="clamp">{p.name}</span><ChevronRight size={15}/></span>
          </button>
          return <button key={t.id} data-deadline={dueInfo.tone} className="tk-grid tk-task" type="button" onClick={()=>openTaskRow(t)}>
            <span className="tk-info"><ProjectIcon task={t}/><span className="tk-body">
              <strong title={t.title}>{t.title}</strong><SectionMeter task={t}/></span></span>
            <span className="tk-person" title={'Ответственный: '+p.name}><Avatar user={p} size={31}/><span>{p.name}</span></span>
            <Deadline task={t} info={dueInfo}/>
            <Status task={t}/>
            {t.preview?<span className="tk-comments" title="Только просмотр"><Monitor size={15}/></span>:<span className={'tk-comments '+(t.unread?'tk-unread':'')} title={t.unread?'Непрочитанных событий: '+t.unread:'Сообщений: '+t.messages}><MessageCircle size={16}/>{t.unread||t.messages}</span>}
            <ChevronRight className="tk-arrow" size={17}/>
          </button>
        })}
        </div>
        {displayed.length>limit&&<div className="tk-more"><Button variant="ghost" icon={ChevronDown} onClick={()=>setLimit(n=>n+40)}>Показать ещё</Button></div>}
      </>}
    </div>
    {editor}
  </div>
}

// Large directories do not need a native option per employee in every row.
const selectable=(p,me)=>p.status==='active'||(me.role==='admin'&&p.status==='invited'&&p.name&&p.name!=='Новый сотрудник')
const displayName=p=>p.name+(p.status==='invited'?' · приглашён':p.status==='archived'?' · архив':'')
function StaffPicker({value,onChange,label,disabled,excluded}){
  const {people,me}=useApp()
  const [show,setShow]=useState(false)
  const [q,setQ]=useState('')
  const [limit,setLimit]=useState(40)
  const found=[]
  if(show){
    const search=q.trim().toLowerCase()
    for(const p of people){
      if(!selectable(p,me)||excluded?.has(p.id))continue
      if(search&&!(p.name+' '+p.position+' '+p.id).toLowerCase().includes(search))continue
      found.push(p)
      if(found.length>limit)break
    }
  }
  return <div className="tk-picker">
    <button type="button" disabled={disabled} aria-label={label} onClick={()=>{setShow(true);setLimit(40);setQ('')}}>
      <span>{value?displayName(who(people,value)):'Добавить сотрудника'}</span><ChevronDown size={15}/>
    </button>
    {show&&<Modal title={label} onClose={()=>setShow(false)}>
      <div className="tk-picklist">
        <input type="search" autoFocus aria-label="Поиск сотрудника" placeholder="Имя, должность или номер" value={q}
          onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}} onChange={e=>{setQ(e.target.value);setLimit(40)}}/>
        {!found.length&&<p>Сотрудники не найдены</p>}
        {found.slice(0,limit).map(p=><button type="button" key={p.id} onClick={()=>{onChange(p.id);setShow(false)}}>
          <Avatar user={p} size={32}/><span><b>{displayName(p)}</b><small>{p.position} · № {p.id}</small></span>
        </button>)}
        {found.length>limit&&<Button variant="ghost" onClick={()=>setLimit(n=>n+40)}>Показать ещё</Button>}
      </div>
    </Modal>}
  </div>
}
function PeopleSelect({value,onChange,label,disabled=false}) {
  const {people,me}=useApp()
  if(people.length>150)return <StaffPicker {...{value,onChange,label,disabled}}/>
  return <select value={value} aria-label={label} disabled={disabled} onChange={e=>onChange(Number(e.target.value))}>
    {!people.some(p=>p.id===value)&&<option disabled value={value}>Сотрудник № {value}</option>}
    {people.filter(p=>selectable(p,me)||p.id===value).map(p=><option value={p.id} key={p.id}>{displayName(p)}</option>)}
  </select>
}
function PeopleTags({label,ids,excluded,onChange,assigned}){
  const {people,me}=useApp()
  const [limit,more]=useState(50)
  return <div className="tk-tags"><Field label={label}>
    {people.length>150?<StaffPicker label={label} excluded={new Set([...ids,...excluded])} onChange={id=>onChange([...ids,id])}/>:<select aria-label={label} value="" onChange={e=>onChange([...ids,+e.target.value])}>
      <option disabled value="">Добавить сотрудника</option>
      {people.filter(p=>selectable(p,me)&&!ids.includes(p.id)&&!excluded.includes(p.id)).map(p=><option value={p.id} key={p.id}>{displayName(p)}</option>)}
    </select>}
  </Field>
  {ids.slice(0,limit).map(id=>assigned?.has(id)?
    <span className="tk-from-section" key={id} title="Назначен исполнителем раздела">{who(people,id).name} · раздел</span>:
    <button type="button" key={id} title="Убрать из списка" onClick={()=>onChange(ids.filter(x=>x!==id))}>{who(people,id).name} <X size={14}/></button>)}{ids.length>limit&&<button type="button" onClick={()=>more(n=>n+50)}>Ещё {ids.length-limit}</button>}</div>
}
function Editor({initial,onSaved,onClose}){
  const {me}=useApp()
  const [form,setForm]=useState(()=>initial?{...initial,
    coexecutors:initial.coexecutors.filter(id=>!initial.sectionCoexecutors?.includes(id)),start:toInput(initial.start).slice(0,10),clock:toInput(initial.start).slice(11),due:initial.due||'',
    sections:initial.sections.map(s=>({...s,due:s.due||''}))}:{title:'',description:'',start:toInput(new Date()).slice(0,10),clock:toInput(new Date()).slice(11),due:'',
    creatorId:me.id,responsibleId:me.id,executorId:me.id,coexecutors:[],observers:[],sections:[]})
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const add=useRef(),rowKey=useRef(0)
  const [removedDue,saveDue]=useState(null)
  const [dateKey,resetDate]=useState(0)
  const defer=()=>{
    resetDate(k=>k+1)
    saveDue(form.due)
    change('due','')
  }
  const change=(name,value)=>setForm(prev=>({...prev,[name]:value}))
  const bind=name=>({value:form[name],onChange:e=>change(name,e.target.value)})
  const locked=!!initial&&!(me.role==='admin'||me.canReschedule||me.access?.manageRights)
  const assigned=new Set(form.sections.map(s=>s.assigneeId))
  const coexecutors=[...new Set([...form.coexecutors,...assigned])]
  const observers=form.observers.filter(id=>!assigned.has(id))
  const fixed=s=>locked&&!!initial.sections.find(x=>x.id===s.id)?.due
  const role=(name,label,disabled)=> <Field label={label} hint={disabled?'Сменить может постановщик или администратор':undefined}><PeopleSelect label={label} value={form[name]} onChange={v=>change(name,v)} disabled={disabled}/></Field>
  const section=(i,patch)=>change('sections',form.sections.map((s,n)=>i===n?{...s,...patch}:s))
  const keepSection=s=>s.id||s.title.trim()||s.due||s.done||s.assigneeSelected
  function addSection(){
    change('sections',[...form.sections,{rowKey:++rowKey.current,title:'',assigneeId:form.executorId,due:'',done:false}])
    requestAnimationFrame(()=>add.current?.focus())
  }
  async function submit(e){
    e.preventDefault()
    if(busy)return
    setBusy(true);setError('')
    try{
      const data=await api('tasks.save',{...form,manualCoexecutors:form.coexecutors,title:form.title.trim(),start:form.start?fromInput(form.start+'T'+(form.clock||'00:00')):null,due:form.due||null,
        sections:form.sections.filter(keepSection).map(({rowKey,assigneeSelected,...s})=>({...s,due:s.due||null}))})
      onSaved(data)
    }catch(err){setError(err.message);setBusy(false)}
  }
  return <Modal width={770} title={initial?'Редактирование задачи':'Новая задача'} onClose={onClose} footer={<>
    {error&&<div className="tk-formerror" role="alert">{error}</div>}
    <Button variant="secondary" disabled={busy} onClick={onClose}>Отмена</Button>
    <Button type="submit" form="tk-edit" disabled={busy}>{initial?'Сохранить':'Создать задачу'}</Button>
  </>}>
    <form id="tk-edit" className="tk-form" onSubmit={submit}>
      <Field label="Название объекта или задачи"><input placeholder="Например, проектирование склада" autoFocus maxLength={220} required {...bind('title')}/></Field>
      <Field label="Описание"><textarea rows={2} placeholder="Что нужно сделать?" maxLength={8000} {...bind('description')}/></Field>
      <div className="tk-three">{role('creatorId','Постановщик',!!initial&&!initial.permissions?.reassign)}{role('responsibleId','Ответственный')}{role('executorId','Исполнитель')}</div>
      <div className="tk-two">
        <Field label="Начало работ"><span className="start-fields"><DateField label="Начало работ" {...bind('start')}/><input aria-label="Время начала" type="time" {...bind('clock')}/></span></Field>
        <Field label="Крайний срок" hint={locked&&initial.due?'Для изменения нужны права на перенос сроков':undefined}><DateField key={dateKey} disabled={locked&&!!initial.due} label="Крайний срок"  {...bind('due')}/></Field>
      </div>
      {initial?.status!=='done'&&<div className="tk-defer">
        <CalendarClock size={16}/>
        {form.due?<><span>Сдать до конца указанного дня</span>
          {!(locked&&initial.due)&&<button type="button" onClick={defer}>Отложить без срока</button>}</>:
          <><span>Без срока проект останется в «Отложенных». Укажите дату, чтобы назначить срок.</span>
          {removedDue&&<button type="button" onClick={()=>{change('due',removedDue);saveDue(null);resetDate(k=>k+1)}}>Вернуть дату</button>}</>}
      </div>}
      <div className="tk-subform">
        <div className="tk-subtitle"><h3>Разделы</h3><Button icon={Plus} variant="secondary" size="sm" onClick={addSection}>Добавить раздел</Button></div>
        {form.sections.map((s,i)=><div className="tk-editrow" key={s.id||s.rowKey}>
          <input type="checkbox" checked={s.done} aria-label={'Готовность раздела '+(i+1)} onChange={e=>section(i,{done:e.target.checked})}/>
          <input required={!!(s.id||s.due||s.done||s.assigneeSelected)} maxLength={180} placeholder="Название раздела" aria-label={'Название раздела '+(i+1)} ref={i===form.sections.length-1?add:null} value={s.title} onChange={e=>section(i,{title:e.target.value})}/>
          <PeopleSelect label={'Исполнитель раздела '+(i+1)} value={s.assigneeId} onChange={v=>section(i,{assigneeId:v,assigneeSelected:true})}/>
          <DateField disabled={fixed(s)} label={'Срок раздела '+(i+1)} value={s.due} onChange={e=>section(i,{due:e.target.value})}/>
          <IconButton disabled={fixed(s)} label="Удалить раздел" icon={X} size={16} onClick={()=>change('sections',form.sections.filter((_,n)=>n!==i))}/>
        </div>)}
      </div>
      <details className="tk-extra" open={!!(assigned.size||initial?.coexecutors?.length||initial?.observers?.length)}>
       <summary><ChevronDown size={16}/>Соисполнители и наблюдатели</summary>
       <div className="tk-two">
        <PeopleTags label="Соисполнители" ids={coexecutors} assigned={assigned} excluded={observers}
          onChange={v=>change('coexecutors',v.filter(id=>!assigned.has(id)||form.coexecutors.includes(id)))}/>
        <PeopleTags label="Наблюдатели" ids={observers} excluded={coexecutors}
          onChange={v=>change('observers',[...v,...form.observers.filter(id=>assigned.has(id))])}/>
      </div>
      </details>
    </form>
  </Modal>
}

function MemberGroup({ids,render}){
  const [limit,more]=useState(40)
  return <>{ids.slice(0,limit).map(render)}
    {ids.length>limit&&<button type="button" className="text-link" onClick={()=>more(n=>n+40)}>Ещё {ids.length-limit}</button>}
  </>
}

// For a project lead with deadline permission but no general edit access.
function DeadlineEditor({task,onClose,onSaved}){
  const [creatorId,setCreator]=useState(task.creatorId)
  const [due,change]=useState(task.due||''),[parts,update]=useState(task.sections)
  const [busy,lock]=useState(false),[error,fail]=useState('')
  async function submit(e){
    e.preventDefault();lock(true)
    try{
      await api('tasks.reschedule',{id:task.id,version:task.version,due,creatorId,sections:parts.map(({id,due})=>({id,due}))})
      onSaved()
    }catch(e){fail(e.message);lock(false)}
  }
  return <Modal title="Редактирование задачи" onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Отмена</Button><Button disabled={busy} type="submit" form="move-dates">Сохранить</Button></>}>
    <form className="stack" id="move-dates" onSubmit={submit}><b>{task.title}</b>
      {task.permissions.reassign?<Field label="Постановщик"><PeopleSelect label="Постановщик" value={creatorId} onChange={setCreator}/></Field>:
        <small>В этой задаче вы можете изменить только сроки.</small>}
      <Field label="Крайний срок"><DateField label="Крайний срок" value={due} onChange={e=>change(e.target.value)}/></Field>
      {parts.map((s,i)=><Field key={s.id} label={s.title}><DateField label={'Срок раздела '+(i+1)} value={s.due||''} onChange={e=>update(parts.map(v=>s===v?{...v,due:e.target.value}:v))}/></Field>)}
      {error&&<p className="text-error">{error}</p>}
    </form>
  </Modal>
}

function Details({id}){
  const {me,navigate,refresh,people,toast,openProfile}=useApp()
  const [detail,setDetail]=useState(null)
  const [editing,setEditing]=useState(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [chat,setChat]=useState(false)
  const [pending,setPending]=useState(null)
  const serial=useRef(0), lastSeen=useRef(0)
  const refreshBox=useRef(refresh)
  refreshBox.current=refresh
  const load=useCallback(async()=>{
    const version=++serial.current
    try{
      const data=await api('tasks.get',{id,lastId:lastSeen.current})
      if(version!==serial.current)return
      setError('')
      if(data.unchanged)return
      const last=data.messages.at(-1)?.id
      if(last!==lastSeen.current||!last){
        setDetail(data)
        lastSeen.current=last
        refreshBox.current()
      }
    }catch(e){if(serial.current===version){
      if(e.message.includes('Нет доступа')){setDetail(null);lastSeen.current=0}
      setError(e.message)
    }}
  },[id,me.viewAll,me.access?.editAll,me.access?.manageRights,me.access?.transfer])
  useEffect(()=>{
    let shown=true,timer,cycle=0
    lastSeen.current=0
    async function poll(id){
      if(!shown||document.hidden||!document.hasFocus()||id!==cycle)return
      await load()
      if(id===cycle)timer=setTimeout(()=>poll(id),2600)
    }
    const resume=()=>{clearTimeout(timer);poll(++cycle)}
    const unsub=window.orbit?.onVisibility(v=>{shown=v;resume()})
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('focus',resume)
    resume()
    return ()=>{++cycle;++serial.current;clearTimeout(timer);unsub?.();document.removeEventListener('visibilitychange',resume);window.removeEventListener('focus',resume)}
  },[load])
  const back=()=>navigate('tasks')
  const goBack=<button className="tk-back" onClick={back}><ArrowLeft size={17}/> Все задачи</button>
  if(!detail)return error?<Empty title="Задача недоступна" text={error} action={goBack}/>:<Spinner/>
  const {task:t}=detail
  const {edit,owner,manage}=t.permissions
  const reschedule=me.role==='admin'||me.canReschedule||me.access?.manageRights
  async function change(action,data){
    if(busy)return
    setBusy(true)
    if(action==='section') setPending(data)
    try{
      await api('tasks.'+action,{id,version:t.version,...data})
      await load()
      if(action==='archive')toast('Задача восстановлена')
    }catch(e){toast(e.message,'error');load()}
    finally{setBusy(false);setPending(null)}
  }
  function tag(k){
    const p=who(people,k)
    return <button key={k} className="tk-assignee" type="button" onClick={()=>openProfile(k)} disabled={p.status!=='active'}>
      <Avatar user={p} size={25}/>{p.name}{p.status==='archived'?' · архив':''}
    </button>
  }
  function row(title,content){
    return <div className="tk-line"><span>{title}</span><div>{content}</div></div>
  }
  const done=doneCount(t)
  const complete=t.status==='done'
  const start=t.status==='new'&&(!t.sections.length||done<t.sections.length)
  return <div className={'tk-layout '+(chat?'show-chat':'')}>
    <div className="tk-mobile">
      {goBack}
      <Button icon={chat?ClipboardList:MessagesSquare} variant="secondary" size="sm" onClick={()=>setChat(!chat)}>{chat?'Описание':'Чат задачи'}</Button>
    </div>
    <div className="tk-left">
      <div className="tk-scroll">
        <div className="tk-controls">{goBack}<span>{t.id>=1e12?'Ожидает отправки':'№ '+t.id}</span><Status task={t}/>{me.role==='admin'&&<TaskHistory id={t.id}/>}</div>
        <h2>{t.title}</h2>
        <Deadline full task={t}/>
        {t.hasMail&&t.permissions.discuss&&<TaskLetter key={t.id} id={t.id}/>}
        {(t.description||t.sections.length>0)&&<div className="panel tk-card">
          {t.description&&<p>{t.description}</p>}
          {t.sections.length>0&&<>
            <div className="tk-sectitle"><b>Разделы</b><SectionMeter task={t}/></div>
            {t.sections.map(s=><label key={s.id} className={'tk-section '+(s.done?'is-ready':'')} title={s.done?'Готово · '+fullDate(s.doneAt):''}>
              <input type="checkbox" checked={pending?.sectionId===s.id?pending.done:s.done} disabled={busy||t.archived||complete||!(manage||me.id===s.assigneeId)}
                onChange={e=>change('section',{sectionId:s.id,done:e.target.checked})}/>
              <span><span>{s.title}</span><small>{who(people,s.assigneeId).name}
                {s.due&&<time className={!s.done&&expired(s.due)?'tk-late':''} title={fullDate(s.due)}><Clock3 size={12}/>{dateShort(s.due)}</time>}
              </small></span>
            </label>)}
          </>}
        </div>}
        <div className="panel tk-card">
          {row('Постановщик',tag(t.creatorId))}
          {row('Ответственный',tag(t.responsibleId))}
          {row('Исполнитель',tag(t.executorId))}
          {t.start&&row('Начало',fullDate(t.start))}
          {t.doneAt&&row('Завершена',fullDate(t.doneAt))}
          {row('Дата создания',fullDate(t.createdAt))}
        </div>
        {(t.coexecutors.length>0||t.observers.length>0)&&<div className="panel tk-card">
          {t.coexecutors.length>0&&row('Соисполнители',<MemberGroup ids={t.coexecutors} render={tag}/>)}
          {t.observers.length>0&&row('Наблюдатели',<MemberGroup ids={t.observers} render={tag}/>)}
        </div>}
      </div>
      {(owner||(!t.archived&&(manage||reschedule)))&&<div className="tk-footer">
        {manage&&!t.archived&&<Button disabled={busy} icon={complete?RotateCcw:start?Play:Check}
          onClick={()=>change('status',{status:complete||start?'active':'done'})}>
          {complete?'Возобновить':start?'Взять в работу':'Завершить'}</Button>}
        {(edit||reschedule)&&!t.archived&&<Button variant="secondary" disabled={busy} icon={Pencil} onClick={()=>setEditing(t)}>Изменить</Button>}
        {owner&&t.archived&&<Button icon={RotateCcw} disabled={busy} onClick={()=>change('archive',{archived:false})}>Восстановить задачу</Button>}
      </div>}
    </div>
    <TaskChat detail={detail} load={load} error={error} mobileChat={chat}/>
    {editing&&(edit?<Editor initial={editing} onClose={()=>setEditing(null)} onSaved={saved=>{
      setEditing(null)
      if(me.role!=='admin'&&!me.viewAll&&!identities(saved).includes(me.id)){
        back()
        refresh()
        toast('Задача передана новому постановщику')
      }else load()
    }}/>:
      reschedule&&<DeadlineEditor task={editing} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);load()}}/>)}
  </div>
}

function TaskChat({detail,load,error,mobileChat}){
  const {me,navigate,people,toast}=useApp()
  const {task:t,messages,hasOlder}=detail
  const [draft,setDraft]=useState('')
  const [gifs,showGifs]=useState(false)
  const [busy,setBusy]=useState(false)
  const [reply,setReply]=useState(null)
  const [history,setHistory]=useState({list:[],hasOlder:false})
  const [loading,setLoading]=useState(false)
  const [scrolled,setScrolled]=useState(false)
  const box=useRef(), field=useRef(), sticky=useRef(true), offset=useRef(0)
  const members=identities(t)
  const canChat=!t.archived&&t.permissions.discuss!==false
  const all=[...history.list,...messages.filter(m=>m.id>(history.list.at(-1)?.id||0))]
  const marks=useMessageMarks(box,all,{kind:'task',id:t.id},canChat,sticky)
  // Preserve earlier messages as they leave the live page of the conversation.
  const prev=useRef({messages,hasOlder})
  useLayoutEffect(()=>{
    const prior=prev.current
    if(prior.messages.at(-1)?.id>messages.at(-1)?.id){
      prev.current={messages,hasOlder}
      setHistory({list:[],hasOlder})
      return
    }
    const earlier=prior.messages.filter(m=>m.id<messages[0]?.id)
    prev.current={messages,hasOlder}
    if(earlier.length===prior.messages.length){setHistory({list:[],hasOlder});return}
    if(earlier.length) setHistory(h=>({
      list:[...h.list,...earlier.filter(m=>m.id>(h.list.at(-1)?.id||0))],
      hasOlder:h.list.length?h.hasOlder:prior.hasOlder
    }))
  },[messages])
  function bottom(){
    sticky.current=true
    box.current.scrollTop=box.current.scrollHeight
  }
  useLayoutEffect(()=>{
    if(offset.current){
      box.current.scrollTop=box.current.scrollHeight-offset.current
      offset.current=0
    }else if(sticky.current)bottom()
  },[history,messages,mobileChat])
  async function older(){
    if(loading)return
    setLoading(true)
    try{
      const more=await api('tasks.get',{id:t.id,beforeId:all[0].id})
      offset.current=box.current.scrollHeight-box.current.scrollTop
      setHistory(h=>({hasOlder:more.hasOlder,list:[...more.messages,...h.list]}))
    }catch(e){toast(e.message,'error')}
    finally{setLoading(false)}
  }
  async function send(e,gif){
    e?.preventDefault()
    if(busy||!gif&&!draft.trim())return
    setBusy(true)
    try{
      await api('tasks.send',{id:t.id,text:gif||draft,replyId:reply?.id})
      if(!gif)setDraft('')
      setReply(null)
      if(!gif&&field.current)field.current.style.height='auto'
      sticky.current=true
      load()
    }catch(e){toast(e.message,'error')}
    finally{setBusy(false);field.current?.focus()}
  }
  function quote(author,text){
    return <div className="tk-quote"><strong>{who(people,author).name}</strong><span>{text}</span></div>
  }
  return <div className="tk-chat">
    <div className="tk-chathead">
      <span className="tk-bubble"><MessagesSquare size={20}/></span>
      <div><h3>Чат задачи</h3><small>{members.length} {plural(members.length,'участник','участника','участников')}</small></div>
      <div className="tk-faces">{members.slice(0,4).map(id=><Avatar key={id} user={who(people,id)} size={30}/>)}{members.length>4&&<span>+{members.length-4}</span>}</div>
      {canChat&&<Button icon={Video} size="sm" variant="secondary" onClick={()=>navigate('calls',{taskId:t.id,title:t.title})}>Видеозвонок</Button>}
    </div>
    {error&&<div className="tk-alert">{error}</div>}
    <div className="tk-messages" ref={box} onScroll={e=>{
      const el=e.currentTarget
      sticky.current=el.scrollHeight-el.scrollTop-el.clientHeight<70
      setScrolled(!sticky.current)
    }}>
      {(history.list.length?history.hasOlder:hasOlder)&&<button className="tk-old" disabled={loading} onClick={older}>Ранние сообщения</button>}
      {all.map((m,i)=>{
        const mine=m.authorId===me.id, author=who(people,m.authorId)
        const day=D(m.createdAt).toDateString()
        return <React.Fragment key={m.id}>
          {(!i||D(all[i-1].createdAt).toDateString()!==day)&&<div className="tk-day">{messageDay(m.createdAt)}</div>}
          {m.system?<div className="tk-event" style={authorStyle(m.authorId)} {...marks.bind(m)}><b>{author.name}</b> · {m.text} {marks.footer(m,timeShort(m.createdAt))}</div>:
            <div style={authorStyle(m.authorId)} className={'tk-message '+(mine?'mine':'')+(i&&all[i-1].authorId!==m.authorId?' changed-writer':'')}>
              {!mine&&<Avatar size={32} user={author}/>}
              <div {...marks.bind(m)}>{!mine&&<b>{author.name}</b>}
                {m.replyId&&quote(m.replyAuthorId,m.replyText)}
                <MessageText text={m.text}/>{marks.footer(m,timeShort(m.createdAt))}
              </div>
              {canChat&&<IconButton label="Ответить" icon={Reply} size={16} onClick={()=>{setReply(m);field.current.focus()}}/>}
            </div>}
        </React.Fragment>
      })}
    </div>
    {marks.popup}
    {scrolled&&<IconButton label="К последним сообщениям" className="tk-bottom" icon={ArrowDown} onClick={bottom}/>}
    {gifs&&canChat&&<GifPicker close={()=>showGifs(false)} choose={i=>{showGifs(false);send(null,gifText(i))}}/>}
    {canChat&&<form className="tk-composer"  onSubmit={send}>
      {reply&&<div>{quote(reply.authorId,reply.text)}<IconButton icon={X} label="Отменить ответ" onClick={()=>setReply(null)}/></div>}
      <button type="button" className="tk-gif-button" disabled={busy} onClick={()=>showGifs(true)}>GIF</button>
      <textarea rows={1} value={draft} maxLength={4000} placeholder="Написать сообщение…" aria-label="Сообщение" readOnly={busy}
        ref={field} onChange={e=>{setDraft(e.target.value);e.target.style.height='auto';e.target.style.height=e.target.scrollHeight+'px'}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing)send(e)}}/>
      <IconButton label="Отправить" type="submit" icon={SendHorizontal} disabled={!draft.trim()||busy}/>
    </form>}
  </div>
}
