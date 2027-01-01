import React,{useMemo,useState,useEffect} from 'react'
import {StickyNote,Plus,CalendarClock,CheckCircle2,Cake,CalendarDays,ChevronLeft,ChevronRight,Gift} from 'lucide-react'
import {api,useApp,PageHeader,IconButton,Avatar,Button,Badge,Modal} from './ui'
import './Calendar.css'

const pad=n=>String(n).padStart(2,'0')
const dateKey=d=>pad(d.getMonth()+1)+'-'+pad(d.getDate())
const months=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь']
const neighbor=(d,delta)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+delta)
// Starting today, stop at the first day after the next three calendar months.
function nextBirthday(key,today,until){
  const [month,day]=key.split('-').map(Number)
  const year=today.getFullYear()+Number(key<dateKey(today))
  const d=new Date(year,month-1,day)
  return d>=today&&d<until&&dateKey(d)===key?d:null
}

const byName=new Intl.Collator('ru',{sensitivity:'base',numeric:true})
const shortDate=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long'})
const dayKey=d=>d.getFullYear()+'-'+dateKey(d)
const birthdayLabel=p=>p.showBirthYear&&p.birthday?.length===10?' · '+p.birthday.slice(0,4)+' г.':''
const taskStatus=t=>t.late?'Просрочено':t.status==='done'?'Завершено':'Крайний срок'
function DayGrid({year,month,today,groups,open,showAll,tasks,openTask,notes,edit}){
  const first=new Date(year,month,1)
  const start=(first.getDay()+6)%7
  const days=new Date(year,month+1,0).getDate()
  const count=Math.ceil((days+start)/7)*7
  return <div className="bc-grid">
    {['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(label=><div key={label} className="bc-head">{label}</div>)}
    {Array.from({length:count},(_,i)=>{
      const date=neighbor(first,i-start)
      const active=date.getMonth()===month
      const now=+date===+today
      const title=shortDate.format(date)
      const entries=active&&groups.get(dateKey(date))||[]
      const due=active&&tasks.get(dayKey(date))||[]
      const personal=active&&notes.get(dayKey(date))||[]
      const shown=due.slice(0,entries.length||personal.length?1:2)
      const birthdays=entries.slice(0,2-shown.length-Number(!!personal.length))
      const more=Math.max(0,personal.length-1)+entries.length+due.length-shown.length-birthdays.length
      return <div key={i} data-day={dayKey(date)} className={'bc-day'+(active?'':' bc-fade')+(now?' bc-now':'')+(due[0]?.late?' bc-overdue':'')}>
        <span aria-current={now?'date':undefined}>{date.getDate()}</span>
        {active&&<button type="button" className="bc-add" aria-label={'Добавить пометку · '+title} title="Добавить пометку" onClick={()=>edit({day:dayKey(date),note:''})}><Plus size={15}/></button>}
        {personal.length>0&&<button type="button" className="bc-event bc-memo" title={personal[0].note} onClick={()=>edit(personal[0])}><StickyNote size={14}/><span>{personal[0].note}</span></button>}
        {shown.map(t=><button key={'t'+t.id} type="button" className={'bc-event bc-task '+(t.late?'bc-late':t.status==='done'?'bc-done':'')} onClick={()=>openTask(t.id)} title={taskStatus(t)+' · '+t.title} aria-label={taskStatus(t)+' · '+t.title}>
          {t.status==='done'?<CheckCircle2 size={14}/>:<CalendarClock size={14}/>}<span>{t.title}</span></button>)}
        {birthdays.map(p=>
          <button type="button" className={'bc-event bc-tone-'+(p.id%4)} key={p.id} title={p.name+' · '+title+birthdayLabel(p)} aria-label={p.name+' · '+title+birthdayLabel(p)} onClick={()=>open(p.id)}>
            <Cake size={14}/><span>{p.name}{birthdayLabel(p)}</span>
          </button>)}
        {more>0&&<button type="button" className="bc-more" aria-label={'Все события · '+title} onClick={()=>showAll(date)}>+{more}</button>}
      </div>
    })}
  </div>
}

function Pager({page,count,onPage}){
  return <div className="bc-pager">
    <IconButton label="Назад по списку" icon={ChevronLeft} onClick={()=>onPage(page-1)} disabled={!page}/>
    <small>{page+1} из {count}</small>
    <IconButton label="Дальше по списку" icon={ChevronRight} onClick={()=>onPage(page+1)} disabled={page+1>=count}/>
  </div>
}

function DayList({edit,entries,date,onClose,open,openTask}){
  const [offset,setOffset]=useState(0)
  const [query,search]=useState('')
  const filtered=useMemo(()=>query?entries.filter(p=>p.name.toLowerCase().includes(query.toLowerCase())):entries,[query,entries])
  const pages=Math.ceil(filtered.length/20)
  const page=Math.max(0,Math.min(pages-1,offset))
  return <Modal title={'События · '+shortDate.format(date)} onClose={onClose}
    footer={pages>1?<Pager page={page} count={pages} onPage={setOffset}/>:null}>
    {(entries.length>20||query)&&<input type="search" placeholder="Сотрудник или задача" aria-label="Найти событие" value={query} onChange={e=>{search(e.target.value);setOffset(0)}}/>}
    {!filtered.length&&<p className="bc-empty">Никого не нашли</p>}
    {filtered.slice(page*20,page*20+20).map(p=>
      p.note?<button key={p.id} type="button" className="bc-person" onClick={()=>{onClose();edit(p)}}><StickyNote size={18}/><span><b>{p.note}</b><small>Личная пометка</small></span></button>:
      p.task?<button type="button" className={'bc-person '+(p.late?'bc-late':'')} key={'t'+p.id} onClick={()=>openTask(p.id)}><CalendarClock size={19}/><span><b>{p.name}</b><small>{taskStatus(p)}</small></span></button>:
      <button key={p.id} type="button" className="bc-person"  onClick={()=>{onClose();open(p.id)}}>
        <Avatar user={p} size={34}/><span><b>{p.name}</b><small>День рождения{birthdayLabel(p)}</small></span>
      </button>)}
  </Modal>
}

function QuickNote({entry,close,saved}){
  const [text,change]=useState(entry.note),[error,fail]=useState(''),[busy,wait]=useState(false)
  const {toast}=useApp()
  async function submit(remove=false){
    if(busy||remove&&!window.confirm('Удалить эту пометку?'))return
    wait(true)
    try{
      const item=await api('calendar.save',{id:entry.id,version:entry.version,day:entry.day,note:text.trim(),remove})
      saved(item);toast(remove?'Пометка удалена':'Пометка сохранена')
    }catch(e){fail(e.message);wait(false)}
  }
  return <Modal title={'Пометка · '+entry.day.split('-').reverse().join('.')} width={470} onClose={close} footer={<>
    {entry.id&&<button className="text-link" style={{marginRight:'auto',color:'#b52342'}} disabled={busy} onClick={()=>submit(true)}>Удалить</button>}
    <Button variant="secondary" disabled={busy} onClick={close}>Отмена</Button>
    <Button disabled={busy||!text.trim()} onClick={()=>submit()}>Сохранить</Button></>}>
    <div className="stack"><textarea autoFocus aria-label="Текст пометки" placeholder="Например, позвонить заказчику в 11:00" rows={4} maxLength={1200} value={text}
     onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&text.trim())submit()}} onChange={e=>change(e.target.value)}/>
    <small>Личная пометка · Ctrl + Enter для сохранения</small>{error&&<p className="text-error">{error}</p>}</div>
  </Modal>
}

export default function Calendar(){
  const {people,openProfile,me,time,navigate}=useApp()
  const [tasks,setTasks]=useState([]),[error,setError]=useState('')
  const [personal,setPersonal]=useState([]),[entry,edit]=useState(null),[tick,changed]=useState(0)
  const events=useMemo(()=>{
    const map=new Map()
    for(const note of personal){
      if(!map.has(note.day))map.set(note.day,[])
      map.get(note.day).push(note)
    }
    return map
  },[personal])
  const openTask=id=>navigate('tasks',{id})
  useEffect(()=>{
    let stopped=false,timer,revision,seq
    async function read(){
      try{
        if(document.hidden){timer=setTimeout(read,5000);return}
        const [data,notes]=await Promise.all([api('tasks.list',{compact:true,revision}),api('calendar.list',{seq})])
        if(stopped)return
        if(!notes.unchanged){setPersonal(notes.items);seq=notes.seq}
        setError('')
        if(!data.unchanged){setTasks(data.items.filter(t=>!t.archived&&t.due));revision=data.revision}
      }catch(e){if(!stopped)setError(e.message)}
      if(!stopped)timer=setTimeout(read,4000)
    }
    read()
    return ()=>{stopped=true;clearTimeout(timer)}
  },[tick,me.id])
  const today=time?.today?new Date(time.today+'T00:00:00'):new Date(new Date().setHours(0,0,0,0))
  const future=personal.filter(n=>n.day>=dayKey(today))
  const dueByDate=useMemo(()=>{
    const map=new Map()
    for(const t of tasks){
      if(!map.has(t.due))map.set(t.due,[])
      map.get(t.due).push({...t,name:t.title,task:true,late:t.status!=='done'&&t.due<dayKey(today)})
    }
    for(const rows of map.values())rows.sort((a,b)=>Number(a.status==='done')-Number(b.status==='done'))
    return map
  },[tasks,+today])
  const [selected,setSelected]=useState(null)
  const [all,setAll]=useState(false)
  const [offset,setOffset]=useState(0)
  const [day,showAll]=useState(null)
  const shown=selected||today,month=shown.getMonth(),year=shown.getFullYear()
  // Group birthdays once per directory update. Only 366 distinct birthdays
  // need date arithmetic, even if the directory contains many thousands.
  const groups=useMemo(()=>{
    const map=new Map()
    for(const p of people){
      if(p.status!=='active'||!p.birthday)continue
      const key=p.birthday.slice(-5)
      if(!map.has(key))map.set(key,[])
      map.get(key).push(p)
    }
    for(const rows of map.values())rows.sort((a,b)=>byName.compare(a.name,b.name))
    return map
  },[people])
  const upcoming=useMemo(()=>{
    const until=new Date(today.getFullYear(),today.getMonth()+4,1)
    return [...groups].map(([key,rows])=>({rows,d:nextBirthday(key,today,until)}))
      .filter(x=>x.d).sort((a,b)=>a.d-b.d).flatMap(({rows,d})=>rows.map(p=>({p,d})))
  },[groups,+today])
  const monthTasks=[...dueByDate].filter(([key])=>key.startsWith(year+'-'+pad(month+1)+'-')).sort(([a],[b])=>a.localeCompare(b)).flatMap(([,rows])=>rows)
  const pages=Math.ceil(upcoming.length/20)
  const page=all?Math.max(0,Math.min(pages-1,offset)):0
  function change(delta){setSelected(new Date(year,month+delta,1))}
  return <div className="page bc">
    <PageHeader title="Календарь" actions={<Button variant="secondary" icon={CalendarDays} onClick={()=>setSelected(null)}>Сегодня</Button>}/>
    <div className="bc-layout">
      <section className="panel bc-calendar">
        <div className="bc-month">
          <h2>{months[month]} {year}</h2>
          <div>
            <IconButton label="Предыдущий месяц" icon={ChevronLeft} onClick={()=>change(-1)} disabled={year<=1900&&month===0}/>
            <IconButton label="Следующий месяц" icon={ChevronRight} onClick={()=>change(1)} disabled={year>=2199&&month===11}/>
          </div>
        </div>
        <div className="bc-key row wrap"><span><Cake size={15}/> День рождения</span><span><CalendarClock size={15}/> Крайний срок</span><span>Просрочено</span><span><CheckCircle2 size={15}/> Завершено</span></div>
        {error&&<p className="text-error">{error}</p>}
        <DayGrid notes={events} edit={edit} tasks={dueByDate} openTask={openTask} year={year} month={month} today={today} groups={groups} open={openProfile} showAll={showAll}/>
      </section>
      <div className="stack">
      <section className="panel bc-next">
        <div className="bc-title"><span><CalendarClock size={19}/></span><h3>Сроки за месяц · {monthTasks.length}</h3></div>
        {!monthTasks.length?<p className="bc-empty">Нет задач со сроком в этом месяце</p>:<div className="bc-due-list">{monthTasks.map(t=><button key={t.id} className={'bc-person '+(t.late?'bc-late':'')} onClick={()=>openTask(t.id)}><b className="bc-number">{t.due.slice(-2)}</b><span><b>{t.title}</b><small>{taskStatus(t)}</small></span></button>)}</div>}
      </section>
      <section className="panel bc-next bc-birthdays">
        <div className="bc-title"><span><Gift size={17}/></span><div><h3>Ближайшие дни рождения</h3><small>С сегодняшнего дня по {new Date(today.getFullYear(),today.getMonth()+4,0).toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}</small></div></div>
        {!upcoming.length?<div className="bc-empty">
          <p>В этот период нет дней рождения.</p>
          <Button size="sm" variant="secondary" onClick={()=>openProfile(me.id)}>Мой профиль</Button>
        </div>:<div className="bc-people">
          {upcoming.slice(page*20,all?page*20+20:10).map(({p,d})=>{
            const now=+today===+d
            const tomorrow=+neighbor(today,1)===+d
            const label=shortDate.format(d)
            return <button type="button" className="bc-person" key={p.id} onClick={()=>openProfile(p.id)}>
              <Avatar user={p} size={28}/>
              <span><b>{p.name}</b></span>
              <small title={label+ birthdayLabel(p)}>{now||tomorrow?<Badge tone={now?'green':'blue'}>{now?'Сегодня':'Завтра'}</Badge>:label}{birthdayLabel(p)}</small>
            </button>
          })}
          {pages>1&&all&&<Pager page={page} count={pages} onPage={setOffset}/>}
          {upcoming.length>10&&<button type="button" className="bc-toggle" onClick={()=>{setOffset(0);setAll(!all)}}>{all?'Свернуть':'Показать всех ('+upcoming.length+')'}</button>}
        </div>}
      </section>
      <section className="panel bc-next bc-agenda">
        <div className="bc-title"><span><StickyNote size={17}/></span><h3>Ближайшие события</h3></div>
        {!future.length?<p className="bc-empty">Нажмите «+» у нужного дня, чтобы добавить пометку.</p>:<div className="bc-due-list">{future.map(n=>
          <button type="button" key={n.id} className="bc-person" onClick={()=>edit(n)}>
           <time dateTime={n.day}>{n.day.slice(8)}.{n.day.slice(5,7)}{+n.day.slice(0,4)!==today.getFullYear()?'.'+n.day.slice(0,4):''}</time>
           <span>{n.note}</span>
          </button>)}</div>}
      </section>
    </div>
    </div>
    {entry&&<QuickNote entry={entry} close={()=>edit(null)} saved={item=>{
      edit(null);changed(n=>n+1)
      setPersonal(list=>[...list.filter(v=>v.id!==item.id),...(item.note?[item]:[])].sort((a,b)=>a.day.localeCompare(b.day)))
    }}/>}
    {day&&<DayList edit={edit} openTask={openTask} entries={[...(events.get(dayKey(day))||[]).map(n=>({...n,name:n.note})),...dueByDate.get(dayKey(day))||[],...groups.get(dateKey(day))||[]]} date={day} onClose={()=>showAll(null)} open={openProfile}/>}
  </div>
}
