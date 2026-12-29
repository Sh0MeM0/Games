import React,{useEffect,useMemo,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Archive,ArrowLeft,CalendarDays,ChevronLeft,ChevronRight,Clock3,Coffee,
  Download,FileText,Folder,FolderOpen,Pause,PenLine,Play,Printer,Search,
  Settings2,Timer,UsersRound,WifiOff,Check,Plus} from 'lucide-react'
import {api,errorText,useApp,Modal,Avatar,Button,IconButton,Empty,Spinner,PageHeader,Field,Badge} from './ui'
import './Reports.css'

const pad = n=>String(n).padStart(2,'0')
const dayDate = key=>new Date(key+'T12:00:00')
const fmt=(key,opts)=>dayDate(key).toLocaleDateString('ru-RU',opts)
const cap = str=>str[0].toUpperCase()+str.slice(1)
const titleMonth = month=>cap(fmt(month+'-01',{month:'long'}))+' '+month.slice(0,4)
const dayLabel=day=>fmt(day,{day:'2-digit',month:'short'}).replace('.','')
const dayName=day=>cap(fmt(day,{weekday:'long'}))
const currentMonth = d=>d?d.slice(0,7):[new Date().getFullYear(),pad(new Date().getMonth()+1)].join('-')
const duration=s=>pad(Math.floor(s/3600))+':'+pad(Math.floor(s%3600/60))
const dayTime=s=>s>0&&s<60?'< 1 мин':duration(s)
const details={work:'Работа',pause:'Перерыв',closed:'Программа закрыта',disconnect:'Нет связи'}
const titles={active:'Сотрудники',archived:'Архив'}
const statusInfo={work:['green','Работает'],pause:['orange','Перерыв'],off:['gray','Не в сети']}
const departure=d=>d.deviation==null?'':d.deviation===0?'По графику':(d.deviation>0?'Позже на ':'Раньше на ')+duration(60*Math.abs(d.deviation))
const textOf=d=>d.body||(d.weekend&&!d.first?'Выходной':'')
const daySummary=d=>[d.lateStart?'Начало позже на '+duration(d.lateStart*60):'',departure(d)].filter(Boolean).join(' · ')
const intervals=d=>d.parts.map(p=>p.from+'–'+p.to+'  '+details[p.kind]+(p.lost?' (связь прервалась)':'')).join('\n')

function useQuery(action,params){
  const [result,setResult]=useState(null)
  const [count,rerun]=useState(0)
  const key=JSON.stringify(params)
  const {time}=useApp()
  useEffect(()=>{
    if(!action)return
    let valid=true,running=false
    async function read(){
      if(running)return
      running=true
      try{
        const data=await api(action,JSON.parse(key))
        if(valid)setResult({key,data})
      }catch(e){if(valid)setResult({key,error:e.message})}
      finally{running=false}
    }
    const start=setTimeout(read,action==='time.team'?120:0)
    const timer=setInterval(()=>{if(!document.hidden)read()},20000)
    const wake=()=>{if(!document.hidden)read()}
    document.addEventListener('visibilitychange',wake)
    return ()=>{clearTimeout(start);clearInterval(timer);document.removeEventListener('visibilitychange',wake);valid=false}
  },[key,action,count,time?.paused])
  const reload=()=>rerun(n=>n+1)
  const current=result?.key===key?result:null
  return {data:current?.data,reload,pending:current?.error?
    <Empty title="Не удалось загрузить данные" text={current.error} action={<Button onClick={reload}>Повторить</Button>}/>:<Spinner/>}
}

function MonthPicker({month,onChange}){
  const [year,setYear]=useState(month.slice(0,4))
  useEffect(()=>setYear(month.slice(0,4)),[month])
  function shift(n){
    const d=dayDate(month+'-01')
    d.setMonth(d.getMonth()+n)
    onChange(currentMonth(d.getFullYear()+'-'+pad(d.getMonth()+1)))
  }
  return <div className="rp-month-picker">
    <IconButton label="Предыдущий месяц" icon={ChevronLeft} onClick={()=>shift(-1)} disabled={month<='1900-01'}/>
    <select aria-label="Выбрать месяц" value={month.slice(-2)} onChange={e=>onChange(month.slice(0,5)+e.target.value)}>
      {Array.from({length:12},(_,i)=><option key={i} value={pad(i+1)}>{cap(fmt('2020-'+pad(i+1)+'-01',{month:'long'}))}</option>)}
    </select>
    <input type="text" inputMode="numeric" aria-label="Год отчёта" value={year} maxLength={4}
      onFocus={e=>e.target.select()} onClick={e=>e.target.select()} onBlur={()=>setYear(month.slice(0,4))}
      onChange={e=>{
        const y=e.target.value.replace(/\D/g,'')
        setYear(y)
        if(/^(19|20|21)\d{2}$/.test(y))onChange(y+month.slice(4))
      }}/>
    <IconButton label="Следующий месяц" icon={ChevronRight} onClick={()=>shift(1)} disabled={month>='2199-12'}/>
  </div>
}

function StaffName({user,subtitle}){
  return <span className="rp-identity"><Avatar user={user} size={36}/>
    <span><b>{user.name}</b>{subtitle&&<small>{subtitle}</small>}</span>
  </span>
}

function Presence({status}){
  const [tone,label]=statusInfo[status]||statusInfo.off
  return <Badge tone={tone}><i className="rp-dot"/>{label}</Badge>
}

const russianNames=new Intl.Collator('ru',{sensitivity:'base',numeric:true})
const pageSize=30

function ReportFolders({timeView}){
  const {people,departments,navigate,time,route,me}=useApp()
  const [query,setQuery]=useState(route.filters?.query||'')
  const [group,setGroup]=useState(route.filters?.group||'')
  const [tab,setTab]=useState(route.archive?'archived':'active')
  const [targetMonth,pickMonth]=useState(route.month||'')
  const month=targetMonth||currentMonth(time?.today)
  const [page,setPage]=useState(route.filters?.page||0)
  const grouped=useMemo(()=>{
    const groups={active:[],archived:[]}
    for(const p of people){
      if(p.status==='active'||p.status==='archived')groups[p.status].push(p)
    }
    for(const users of Object.values(groups))users.sort((a,b)=>russianNames.compare(a.name,b.name))
    return groups
  },[people])
  const filtered=useMemo(()=>{
    const search=query.trim().toLowerCase()
    return !group&&!search?grouped[tab]:grouped[tab].filter(p=>
      (!group||p.departmentId===Number(group))&&(!search||(p.name+' '+p.position).toLowerCase().includes(search)))
  },[grouped,tab,group,query])
  const pages=Math.ceil(filtered.length/pageSize)
  const current=Math.max(0,Math.min(pages-1,page))
  const skip=current*pageSize
  const visible=filtered.slice(skip,skip+pageSize)
  const summary=useQuery(timeView&&tab==='active'&&visible.length?'time.team':null,{month,userIds:visible.map(p=>p.id)})
  const names=useMemo(()=>new Map(departments.map(d=>[d.id,d.name])),[departments])
  const groupName=id=>names.get(id)||'Без отдела'
  const open=(p)=>navigate(timeView?'time':'reports',{userId:p.id,month,filters:{page:current,group,query}})
  const thisMonth=timeView&&month===summary.data?.today.slice(0,7)
  const seeTime=timeView&&tab==='active'
  return <div className="page rp">
    <PageHeader title={timeView?'Учёт рабочего времени':'Отчёты'}
      actions={<Button icon={timeView?Clock3:FileText} onClick={()=>open(me)}>{timeView?'Моё время':'Мой отчёт'}</Button>}/>
    <section className="panel rp-list">
      <div className="rp-tools">
        <div className="rp-tabs">
          {Object.keys(titles).map(name=><button key={name} type="button" onClick={()=>{setPage(0);setTab(name)}} aria-pressed={name===tab}>
            {name==='active'?<UsersRound size={16}/>:<Archive size={16}/>}{titles[name]}
            <small>{grouped[name].length}</small>
          </button>)}
        </div>
        <MonthPicker month={month} onChange={pickMonth}/>
      </div>
      <div className="rp-tools rp-filters">
        <label><Search size={17}/><input aria-label="Найти сотрудника" type="search" value={query} onChange={e=>{setPage(0);setQuery(e.target.value)}} placeholder="Найти сотрудника"/></label>
        <select value={group} aria-label="Отдел" onChange={e=>{setPage(0);setGroup(e.target.value)}}>
          <option value="">Все отделы</option>
          {departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {pages>1&&<div className="rp-pager">
          <small>{skip+1}–{skip+visible.length} из {filtered.length}</small>
          <IconButton icon={ChevronLeft} label="Предыдущая страница" disabled={current===0} onClick={()=>setPage(current-1)}/>
          <input key={current} type="number" min="1" max={pages} aria-label="Страница сотрудников" defaultValue={current+1}
            onKeyDown={e=>{if(e.key==='Enter')e.target.blur()}}
            onBlur={e=>{
              const next=Math.trunc(e.target.valueAsNumber)
              if(next>0&&next<=pages)setPage(next-1)
              else e.target.value=current+1
            }}/>
          <IconButton icon={ChevronRight} label="Следующая страница" disabled={current+1>=pages} onClick={()=>setPage(current+1)}/>
        </div>}
      </div>
      {seeTime&&visible.length>0&&!summary.data?summary.pending:!filtered.length?
        <Empty icon={tab==='archived'?Archive:FolderOpen}
          title={tab==='archived'&&!query&&!group?'Архив пуст':'Сотрудники не найдены'}
          text={!query&&!group?'После увольнения здесь останутся отчёты и история времени сотрудника.':'Попробуйте изменить запрос или отдел.'}/>:
        <div className="rp-scroll">
          <table className="rp-table rp-staff">
            <thead><tr><th>{timeView?'Сотрудник':'Папка сотрудника'}</th>
              {seeTime?<><th>Сейчас</th>{thisMonth&&<><th>Начало</th><th>Сегодня</th></>}<th>За месяц</th></>:<><th>Должность</th><th>Отдел</th></>}
              <th aria-label="Открыть"/></tr></thead>
            <tbody>{visible.map(p=>{
              const item=seeTime&&summary.data.rows.find(it=>it.userId===p.id)
              return <tr key={p.id} onClick={()=>open(p)}>
                <td><button type="button" className="rp-folder-link" onClick={e=>{e.stopPropagation();open(p)}}>
                  {timeView?<StaffName user={p} subtitle={groupName(p.departmentId)}/>:
                    <><span className={'rp-folder'+(tab==='archived'?' rp-archived':'')}><Folder size={24} strokeWidth={1.6} fill="currentColor"/></span>
                    <b>{p.name}</b></>}
                </button></td>
                {seeTime?<><td><Presence status={item?.status}/></td>{thisMonth&&<>
                  <td>{item?.current?.first||'—'}</td><td>{item?.current?.first?dayTime(item.current.work):'—'}</td>
                </>}
                  <td><b>{item?.total.days?dayTime(item.total.work):'—'}</b></td></>:<>
                  <td>{p.position||'—'}</td><td>{groupName(p.departmentId)}</td></>}
                <td><ChevronRight size={17}/></td></tr>
            })}</tbody>
          </table>
        </div>}
    </section>
    {timeView&&<p className="rp-note"><Clock3 size={15}/>Время по компьютеру сервера{summary.data?.tz?' ('+summary.data.tz+')':''}. Учитывается работа программы за вычетом перерывов. Нажмите на сотрудника, чтобы посмотреть дни.</p>}
  </div>
}

function DayEdit({user,row,close,refresh}){
  const [value,setValue]=useState(row.body)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const {toast}=useApp()
  async function save(){
    if(busy)return
    setBusy(true);setError('')
    try{
      await api('reports.save',{userId:user.id,day:row.day,body:value,updatedAt:row.updatedAt})
      toast('Отчёт сохранён')
      refresh();close()
    }catch(e){setError(e.message);refresh()}
    finally{setBusy(false)}
  }
  return <Modal title={fmt(row.day,{day:'numeric',month:'long',year:'numeric'})} onClose={close} width={600}
      footer={<><Button variant="secondary" disabled={busy} onClick={close}>Отмена</Button>
        <Button onClick={save} icon={Check} disabled={busy}>{busy?'Сохранение…':'Сохранить'}</Button></>}>
    <div className="rp-dialog">
      <div className="rp-dialog-info"><span>{dayName(row.day)}{row.weekend?' · выходной':''}</span>
        <Badge tone="blue"><Clock3 size={14}/>{dayTime(row.work)} за день</Badge></div>
      <Field label="Выполненная работа" hint={value.length+' из 5000 · Ctrl + Enter для сохранения'}>
        <textarea rows={7} maxLength={5000} autoFocus placeholder="Что вы сделали за день?" value={value}
          onChange={e=>setValue(e.target.value)} onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter')save()}}/>
      </Field>
      {error&&<div className="rp-error" role="alert">{error}</div>}
    </div>
  </Modal>
}

function Schedule({user,plan,close,refresh}){
  const [start,setStart]=useState(plan.start),[end,setEnd]=useState(plan.end)
  const [error,setError]=useState('')
  const {toast}=useApp()
  async function save(){
    try{
      await api('time.plan',{userId:user.id,start,end})
      toast('Новый график действует с сегодняшнего дня');refresh();close()
    }catch(e){setError(e.message)}
  }
  return <Modal title="Рабочий график" onClose={close} footer={<>
    <Button onClick={close} variant="secondary">Отмена</Button>
    <Button onClick={save}>Сохранить</Button></>}>
    <div className="rp-dialog">
      <StaffName user={user} subtitle={user.position}/>
      <div className="rp-pair">
        <Field label="Начало"><input type="time" value={start} onChange={e=>setStart(e.target.value)}/></Field>
        <Field label="Окончание"><input type="time" value={end} onChange={e=>setEnd(e.target.value)}/></Field>
      </div>
      <p className="rp-note">График действует с сегодняшнего дня по будням. По нему рассчитываются опоздания и отклонения от времени окончания. Прошлые дни останутся без изменений.</p>
      {error&&<div role="alert" className="rp-error">{error}</div>}
    </div>
  </Modal>
}

function Intervals({day,close}){
  return <Modal title={fmt(day.day,{day:'numeric',month:'long',year:'numeric'})} onClose={close}>
    <div className="rp-dialog">
      <div className="rp-dialog-info"><span>{dayName(day.day)}</span>
        <Badge tone="gray">{day.weekend?'Выходной':'График '+day.plan.start+'–'+day.plan.end}</Badge></div>
      <div className="rp-intervals">
        {day.parts.map((p,i)=>{
          const Icon=p.kind==='work'?Clock3:p.kind==='pause'?Coffee:WifiOff
          return <div key={i} className={'rp-int rp-'+p.kind}><Icon size={18}/><span><b>{details[p.kind]}</b>
            <small>{p.from} – {p.ongoing?'сейчас':p.to}{p.lost?' · потеря связи':''}</small></span><b>{dayTime(p.seconds)}</b></div>
        })}
      </div>
      <div className="rp-dialog-info"><b>Рабочее время</b><b>{dayTime(day.work)}</b></div>
      {daySummary(day)&&<p className="rp-note">{daySummary(day)}</p>}
    </div>
  </Modal>
}

function ReportRows({data,editable,edit,detail}){
  return <div className="rp-scroll">
    <table className="rp-table rp-sheet">
      <thead><tr><th>Дата</th><th>День недели</th><th>Выполнение</th><th><Clock3 size={14}/> Время</th></tr></thead>
      <tbody>{data.days.map(d=><tr key={d.day} className={d.day===data.today?'rp-today':d.weekend?'rp-weekend':''}>
        <td>{dayLabel(d.day)}</td><td>{dayName(d.day)}{d.day===data.today&&<span className="rp-today-dot" title="Сегодня"/>}</td>
        <td className={d.body?'rp-content':'rp-content rp-blank'}>{editable?
          <button type="button" className="rp-entry" aria-label={'Изменить отчёт за '+d.day} onClick={()=>edit(d)}>
            <span>{textOf(d)||<span className="rp-entry-hint">Добавить запись</span>}</span><PenLine size={15}/>
          </button>:<span>{textOf(d)||'—'}</span>}</td>
        <td>{d.parts.length?<button type="button" className="rp-value" onClick={()=>detail(d)} title="Посмотреть интервалы">{dayTime(d.work)}</button>:'—'}</td>
      </tr>)}</tbody>
      <tfoot><tr><td colSpan="3">Итого за месяц</td><td>{duration(data.total.work)}</td></tr></tfoot>
    </table>
  </div>
}

function TimeRows({data,detail}){
  const [mode,setMode]=useState('all')
  const list=data.days.filter(d=>mode!=='worked'||d.parts.length)
  return <>
    <div className="rp-tools rp-ttools">
      <div className="rp-tabs">
        <button type="button" aria-pressed={mode==='all'} onClick={()=>setMode('all')}>Все дни</button>
        <button type="button" aria-pressed={mode==='worked'} onClick={()=>setMode('worked')}>С интервалами</button>
      </div>
      <small>Часовой пояс сервера · {data.tz}</small>
    </div>
    {!list.length?<Empty icon={Timer} title="За этот месяц нет интервалов"/>:
      <div className="rp-scroll">
        <table className="rp-table rp-hours">
          <thead><tr><th>Дата</th><th>Начало</th><th>Окончание</th><th>Перерывы</th><th>Работа</th><th>По графику</th><th/></tr></thead>
          <tbody>{list.map(d=><tr key={d.day} className={(d.day===data.today?'rp-today':d.weekend?'rp-weekend':'')+(d.parts.length?' rp-clickable':'')}
            onClick={()=>d.parts.length&&detail(d)}>
            <td>{dayLabel(d.day)} <span className="rp-short-day">{fmt(d.day,{weekday:'short'})}</span></td>
            <td>{d.first||'—'}</td><td>{d.running?<Presence status={data.status}/>:d.last||'—'}</td>
            <td>{d.rest?dayTime(d.rest):'—'}</td><td><b>{d.first?dayTime(d.work):'—'}</b></td>
            <td><div className="rp-alerts">{d.lateStart>0&&<Badge tone="orange">Опоздание {duration(60*d.lateStart)}</Badge>}
              {d.weekend?'Выходной':d.deviation!==null?<Badge tone={d.deviation<0?'orange':d.deviation>0?'blue':'green'}>{departure(d)}</Badge>:!d.lateStart?'—':null}
              {d.parts.some(p=>p.lost)&&<Badge tone="gray">Обрыв связи</Badge>}</div></td>
            <td>{d.parts.length>0&&<IconButton icon={ChevronRight} label={'Интервалы за '+d.day}/>}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </>
}

function Totals({data}){
  return <div className="rp-summary">
    {[[Timer,'Рабочее время',duration(data.total.work)],[Coffee,'Перерывы и отключения',duration(data.total.rest)],
      [CalendarDays,'Дней с работой',data.total.days]].map(([Icon,label,num])=>
        <div key={label}><span><Icon size={21}/></span><div><small>{label}</small><b>{num}</b></div></div>)}
  </div>
}

function sheet(user,data,timeView){
  const title=timeView?'Учёт рабочего времени':'Отчёт выполненных работ'
  const headers=timeView?['Дата','Начало','Окончание','Перерывы','Работа','По графику','Интервалы']:['Дата','День недели','Выполнение','Время']
  const rows=data.days.map(d=>timeView?
    [dayLabel(d.day),d.first||'',d.last||'',d.rest?duration(d.rest):'',d.first?duration(d.work):'',d.weekend?'Выходной':daySummary(d),intervals(d)]:
    [dayLabel(d.day),dayName(d.day),textOf(d),d.first?duration(d.work):''])
  return {title,headers,rows,subtitle:user.name+' · '+titleMonth(data.month)}
}

function Printable({user,data,timeView}){
  const {title,headers,rows,subtitle}=sheet(user,data,timeView)
  return createPortal(<article className={'rp-print'+(timeView?' rp-print-time':'')}>
    <h1>{title}</h1>
    <p>{subtitle}</p>
    <table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}
        <tr><th colSpan={timeView?4:3}>Итого рабочего времени</th><th colSpan={timeView?3:1}>{duration(data.total.work)}</th></tr>
      </tbody>
    </table>
  </article>,document.body)
}

async function download(user,data){
  const {default:write}=await import('write-excel-file/universal-single-thread')
  const sheets=[false,true].map(timeView=>{
    const {title,headers,rows,subtitle}=sheet(user,data,timeView)
    const widths=timeView?[14,12,16,14,12,28,44]:[14,21,62,13]
    const full=(value,style)=>[{value,columnSpan:headers.length,align:'center',alignVertical:'center',fontWeight:'bold',...style},...Array(headers.length-1).fill(null)]
    const standard={alignVertical:'center',borderColor:'#CED5DF',borderStyle:'thin',align:'center',wrap:true}
    const bold={...standard,fontWeight:'bold',backgroundColor:'#DFE9FF',height:25}
    const cellTime=s=>({value:s/86400,format:'[h]:mm',type:Number})
    const parts=rows.map((row,i)=>{
      const day=data.days[i]
      const lines=Math.max(...row.map((v,j)=>v.split('\n').reduce((n,s)=>n+Math.max(1,Math.ceil(s.length/(widths[j]*.78))),0)))
      return row.map((value,j)=>{
        const numeric=j===(timeView?4:3)&&day.first?cellTime(day.work):timeView&&j===3&&day.rest?cellTime(day.rest):null
        return {...standard,value,type:String,...numeric,height:Math.min(408,lines*16+8),
          align:(!timeView&&j===2)||(timeView&&j>4)?'left':'center',
          ...(day.weekend?{backgroundColor:'#F3F5F9',fontWeight:'bold'}:{})}
      })
    })
    const last=headers.map((_,j)=>({...bold,value:j===0?'Итого':''}))
    if(timeView)last[3]={...bold,...cellTime(data.total.rest)}
    last[timeView?4:3]={...bold,...cellTime(data.total.work)}
    return {sheet:timeView?'Рабочее время':titleMonth(data.month),orientation:timeView?'landscape':'portrait',
      columns:widths.map(width=>({width})),stickyRowsCount:3,
      data:[full(title,{fontSize:18,height:33}),full(subtitle,{fontSize:13,height:26}),
        headers.map(value=>({...bold,value})),...parts,last]}
  })
  const blob=await write(sheets,{fontFamily:'Calibri',fontSize:11}).toBlob()
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.download=('Отчёт '+user.name+' '+data.month+'.xlsx').replace(/[\\/:*?"<>|]/g,'-')
  link.href=url
  document.body.append(link);link.click();link.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}

function Document({user,timeView}){
  const {route,me,navigate,pauseTime,time,toast}=useApp()
  const [picked,setPicked]=useState(route.month||'')
  const month=picked||currentMonth(time?.today)
  const {data,pending,reload}=useQuery('reports.month',{month,userId:user.id})
  const [edit,setEdit]=useState(null),[detail,setDetail]=useState(null),[plan,setPlan]=useState(false)
  const [exporting,setExporting]=useState(false)
  const [printing,setPrinting]=useState('')
  async function print(pdf=false){
    if(printing||!data)return
    setPrinting(pdf?'pdf':'paper')
    try{
      if(window.orbit?.print){
        const file=await window.orbit.print({...sheet(user,data,timeView),total:duration(data.total.work)},pdf)
        if(pdf&&file)toast('Сохранён файл «'+file+'»')
      }
      else {await document.fonts.ready;window.print()}
    }catch(e){toast(errorText(e),'error')}
    finally{setPrinting('')}
  }
  const admin=me.role==='admin',archived=user.status==='archived',own=user.id===me.id&&!archived
  const switchView=()=>navigate(timeView?'reports':'time',{month,userId:user.id,filters:route.filters})
  const today=data?.days.find(d=>d.day===data.today)
  const back=()=>navigate(timeView?'time':'reports',{month,archive:archived,filters:route.filters})
  const handleExport=async()=>{
    setExporting(true)
    try{await download(user,data)}catch(e){toast('Ошибка экспорта. '+e.message,'error')}
    finally{setExporting(false)}
  }
  return <div className="page rp">
    {admin&&<button type="button" className="rp-back" onClick={back}><ArrowLeft size={16}/> {timeView?'Все сотрудники':'Все папки'}</button>}
    <PageHeader title={timeView?'Рабочее время':'Отчёт выполненных работ'}
      actions={<>
        <Button variant="secondary" icon={Printer} onClick={()=>print()} disabled={!data||!!printing}>{printing==='paper'?'Печать…':'Печать'}</Button>
        {window.orbit?.print&&<Button variant="secondary" icon={FileText} onClick={()=>print(true)} disabled={!data||!!printing}>{printing==='pdf'?'Подготовка…':'PDF'}</Button>}
        <Button variant="secondary" icon={Download} onClick={handleExport} disabled={exporting||!data}>{exporting?'Подготовка…':'Excel'}</Button>
        {own&&!timeView&&today&&<Button icon={today.body?PenLine:Plus} onClick={()=>setEdit(today)}>{today.body?'Изменить за сегодня':'Заполнить за сегодня'}</Button>}
        {timeView&&own&&<Button icon={time?.paused?Play:Pause} onClick={pauseTime}>{time?.paused?'Продолжить':'Перерыв'}</Button>}
      </>}/>
    <section className="panel rp-list">
      <div className="rp-tools">
        <StaffName user={user} subtitle={archived?'Архив · только чтение':user.position}/>
        <div className="rp-tool-end">
          <button type="button" className="rp-links" onClick={switchView}>
            {timeView?<FileText size={16}/>:<Clock3 size={16}/>}{timeView?'Отчёт':'Рабочее время'}
          </button>
          <MonthPicker month={month} onChange={setPicked}/>
        </div>
      </div>
      {!data?pending:<>
        {timeView?<><Totals data={data}/>
          <div className="rp-schedule">
            <div><Clock3 size={16}/> График с понедельника по пятницу <b>{data.plan.start} – {data.plan.end}</b></div>
            {admin&&!archived&&<Button icon={Settings2} variant="ghost" size="sm" onClick={()=>setPlan(true)}>Изменить график</Button>}
          </div>
          <TimeRows data={data} detail={setDetail}/>
        </>:<>
          <div className="rp-sheetbar">
            <span>Дней с записями <b>{data.total.filled}</b></span>
            <span>За месяц <b>{duration(data.total.work)}</b></span>
            {own&&<small>Выберите строку в столбце «Выполнение» для редактирования</small>}
          </div>
          <ReportRows data={data} editable={own} edit={setEdit} detail={setDetail}/>
        </>}
        {!window.orbit?.print&&<Printable user={user} data={data} timeView={timeView}/>}
      </>}
    </section>
    <p className="rp-note"><Clock3 size={15}/>{timeView?
      'Время рассчитывается по работе программы. Последнее окончание сравнивается с графиком по будням. Выберите день, чтобы увидеть перерывы и отключения.':
      'Часы заполняются автоматически по данным учёта времени. Нажмите на значение, чтобы посмотреть интервалы.'}</p>
    {edit&&<DayEdit user={user} row={edit} close={()=>setEdit(null)} refresh={reload}/>}
    {detail&&<Intervals day={detail} close={()=>setDetail(null)}/>}
    {plan&&data&&<Schedule user={user} plan={data.plan} close={()=>setPlan(false)} refresh={reload}/>}
  </div>
}

function Workspace({timeView}){
  const {people,me,route,navigate}=useApp()
  const admin=me.role==='admin'
  useEffect(()=>{document.querySelector('main')?.scrollTo(0,0)},[route.userId])
  if(admin&&!route.userId)return <ReportFolders key={route.page} timeView={timeView}/>
  const user=admin?people.find(p=>p.id===Number(route.userId)):me
  if(!user||!['active','archived'].includes(user.status))return <Empty title="Сотрудник недоступен"
    action={<Button onClick={()=>navigate(route.page)}>Назад</Button>}/>
  return <Document key={route.page+user.id} user={user} timeView={timeView}/>
}

export function Reports(){return <Workspace timeView={false}/>}
export function TimePage(){return <Workspace timeView/>}
