import React,{useMemo,useState} from 'react'
import {Cake,CalendarDays,ChevronLeft,ChevronRight,Gift} from 'lucide-react'
import {useApp,PageHeader,IconButton,Avatar,Button,Badge,Modal} from './ui'
import './Calendar.css'

const pad=n=>String(n).padStart(2,'0')
const dateKey=d=>pad(d.getMonth()+1)+'-'+pad(d.getDate())
const months=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь']
const neighbor=(d,delta)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+delta)
function nextBirthday(key,today){
  const [month,day]=key.split('-').map(Number)
  // 29 February stays 29 February, even when the displayed year is not leap.
  for(let y=today.getFullYear();y<=today.getFullYear()+8;y++){
    const d=new Date(y,month-1,day)
    if(d>=today&&dateKey(d)===key)return d
  }
  return null
}

const byName=new Intl.Collator('ru',{sensitivity:'base',numeric:true})
const shortDate=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long'})
function DayGrid({year,month,today,groups,open,showAll}){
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
      return <div key={i} className={'bc-day'+(active?'':' bc-fade')+(now?' bc-now':'')}>
        <span aria-current={now?'date':undefined}>{date.getDate()}</span>
        {entries.slice(0,2).map(p=>
          <button type="button" className={'bc-event bc-tone-'+(p.id%4)} key={p.id} title={p.name+' · '+title} aria-label={p.name+' · '+title} onClick={()=>open(p.id)}>
            <Cake size={14}/><span>{p.name}</span>
          </button>)}
        {entries.length>2&&<button type="button" className="bc-more" aria-label={'Все именинники · '+title} onClick={()=>showAll(date)}>+{entries.length-2}</button>}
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

function DayList({entries,date,onClose,open}){
  const [offset,setOffset]=useState(0)
  const [query,search]=useState('')
  const filtered=useMemo(()=>query?entries.filter(p=>p.name.toLowerCase().includes(query.toLowerCase())):entries,[query,entries])
  const pages=Math.ceil(filtered.length/20)
  const page=Math.max(0,Math.min(pages-1,offset))
  return <Modal title={'Дни рождения · '+shortDate.format(date)} onClose={onClose}
    footer={pages>1?<Pager page={page} count={pages} onPage={setOffset}/>:null}>
    {(entries.length>20||query)&&<input type="search" placeholder="Найти сотрудника" aria-label="Найти именинника" value={query} onChange={e=>{search(e.target.value);setOffset(0)}}/>}
    {!filtered.length&&<p className="bc-empty">Никого не нашли</p>}
    {filtered.slice(page*20,page*20+20).map(p=>
      <button key={p.id} type="button" className="bc-person" onClick={()=>{onClose();open(p.id)}}>
        <Avatar user={p} size={34}/><span><b>{p.name}</b><small>{p.position}</small></span>
      </button>)}
  </Modal>
}

export default function Calendar(){
  const {people,openProfile,me,time}=useApp()
  const today=time?.today?new Date(time.today+'T00:00:00'):new Date(new Date().setHours(0,0,0,0))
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
  const upcoming=useMemo(()=>[...groups].map(([key,rows])=>({rows,d:nextBirthday(key,today)}))
    .filter(x=>x.d).sort((a,b)=>a.d-b.d).flatMap(({rows,d})=>rows.map(p=>({p,d}))),[groups,+today])
  const pages=Math.ceil(upcoming.length/20)
  const page=all?Math.max(0,Math.min(pages-1,offset)):0
  function change(delta){setSelected(new Date(year,month+delta,1))}
  return <div className="page bc">
    <PageHeader title="Дни рождения" actions={<Button variant="secondary" icon={CalendarDays} onClick={()=>setSelected(null)}>Сегодня</Button>}/>
    <div className="bc-layout">
      <section className="panel bc-calendar">
        <div className="bc-month">
          <h2>{months[month]} {year}</h2>
          <div>
            <IconButton label="Предыдущий месяц" icon={ChevronLeft} onClick={()=>change(-1)} disabled={year<=1900&&month===0}/>
            <IconButton label="Следующий месяц" icon={ChevronRight} onClick={()=>change(1)} disabled={year>=2199&&month===11}/>
          </div>
        </div>
        <DayGrid year={year} month={month} today={today} groups={groups} open={openProfile} showAll={showAll}/>
      </section>
      <section className="panel bc-next">
        <div className="bc-title"><span><Gift size={19}/></span><h3>Ближайшие дни рождения</h3></div>
        {!upcoming.length?<div className="bc-empty">
          <p>Пока никто не указал дату рождения в профиле.</p>
          <Button size="sm" variant="secondary" onClick={()=>openProfile(me.id)}>Мой профиль</Button>
        </div>:<div className="bc-people">
          {upcoming.slice(page*20,all?page*20+20:7).map(({p,d})=>{
            const now=+today===+d
            const tomorrow=+neighbor(today,1)===+d
            const label=d.toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:d.getFullYear()>today.getFullYear()+1?'numeric':undefined})
            return <button type="button" className="bc-person" key={p.id} onClick={()=>openProfile(p.id)}>
              <Avatar user={p} size={36}/>
              <span><b>{p.name}</b><small>{label}</small></span>
              {(now||tomorrow)&&<Badge tone={now?'green':'blue'}>{now?'Сегодня':'Завтра'}</Badge>}
            </button>
          })}
          {pages>1&&all&&<Pager page={page} count={pages} onPage={setOffset}/>}
          {upcoming.length>7&&<button type="button" className="bc-toggle" onClick={()=>{setOffset(0);setAll(!all)}}>{all?'Свернуть':'Показать всех ('+upcoming.length+')'}</button>}
        </div>}
      </section>
    </div>
    {day&&<DayList entries={groups.get(dateKey(day))||[]} date={day} onClose={()=>showAll(null)} open={openProfile}/>}
  </div>
}
