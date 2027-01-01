import {playCue,clickCue} from './sounds'
import {WhatsNew,UpdatePrompt,UpdateProvider,UpdateCard,hasUpdate} from './Updates'
import React,{useState,useEffect,useRef,useCallback} from 'react'
import {createRoot} from 'react-dom/client'
import {ListChecks,FileChartColumn,UsersRound,Clock3,Video,CalendarDays,Settings2,Bell,ChevronDown,ChevronRight,Pause,Play,Copy,PanelLeft,Menu,Server,Monitor,CheckCircle2,AlertCircle,Cake,UserRoundPlus,MessagesSquare,CalendarClock,WifiOff,PanelLeftClose} from 'lucide-react'
import './base.css'
import {endOfDay} from './DateField'
import './shell.css'
import {demo,errorText,Context,api,Avatar,IconButton,useApp,Modal,Empty,Spinner,Button,copy,shortDate} from './ui'
import {Logo,Connect,Settings} from './Connection'
const Team=React.lazy(()=>import('./Team'))
const Profile=React.lazy(()=>import('./Team').then(m=>({default:m.Profile})))
const Calendar=React.lazy(()=>import('./Calendar'))
import Tasks from './Tasks'
import Mailbox from './Mailbox'
import {Mail,Route} from 'lucide-react'
const Logistics=React.lazy(()=>import('./Logistics'))
const Messenger=React.lazy(()=>import('./Messenger'))
const Calls=React.lazy(()=>import('./Calls'))
const Reports=React.lazy(()=>import('./Reports').then(m=>({default:m.Reports})))
const TimePage=React.lazy(()=>import('./Reports').then(m=>({default:m.TimePage})))

const pages={
 tasks:['Задачи',ListChecks,Tasks],
 mail:['Почта',Mail,Mailbox],
 reports:['Отчёты',FileChartColumn,Reports],
 time:['Рабочее время',Clock3,TimePage],
 team:['Сотрудники',UsersRound,Team],
 calendar:['Календарь',CalendarDays,Calendar],
 messages:['Мессенджер',MessagesSquare,Messenger],
 calls:['Видеовстречи',Video,Calls],
 logistics:['Логистика',Route,Logistics],
 settings:['Настройки',Settings2,Settings]
}
const pad=v=>String(v).padStart(2,'0')
function Timer(){
 const {time,pauseTime,offline,navigate}=useApp()
 const [,tick]=useState(0)
 useEffect(()=>{const t=setInterval(()=>tick(x=>x+1),1000);return ()=>clearInterval(t)},[])
 if(!time)return null
 const s=time.seconds+(!time.paused&&!offline?Math.max(0,Math.floor((Date.now()-time.received)/1000)):0)
 return <div className={'shell-timer row '+(time.paused?'paused':'')}>
 <button className="row" onClick={()=>navigate('time')} title="Учёт времени"><i/><span>{time.paused?'Перерыв':'Рабочий день'}</span><b>{[Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(pad).join(':')}</b></button>
 <button disabled={offline} className="toggle-work" onClick={pauseTime} aria-label={time.paused?'Продолжить работу':'Начать перерыв'} title={time.paused?'Продолжить работу':'Начать перерыв'}>{time.paused?<Play size={13} fill="currentColor"/>:<Pause size={13} fill="currentColor"/>}</button></div>
}
function Workspace(){
 const {info,route,navigate,me,people,rooms,news,openProfile,toast,time,offline}=useApp()
 const [menu,toggle]=useState(false),[compact,collapse]=useState(false),[alerts,show]=useState(false)
 const Page=pages[route.page][2]
 const ip=info.ips?.[0]||info.ip
 const pending=React.useMemo(()=>people.filter(p=>p.status==='pending'),[people])
 useEffect(()=>{
   function opened(){if(!document.hidden&&document.hasFocus())window.orbit?.opened?.(route.page)}
   opened();window.addEventListener('focus',opened)
   return ()=>window.removeEventListener('focus',opened)
 },[route])
 const todayStart=new Date().setHours(0,0,0,0)
 const reminders=(me.noticeStart||me.createdAt||0)<todayStart
 const notes=React.useMemo(()=>[
 ...rooms.filter(r=>r.unread).map(r=>[MessagesSquare,r.title||people.find(p=>r.members.includes(p.id)&&p.id!==me.id)?.name||'Личный чат','Сообщений · '+r.unread,()=>navigate('messages',{room:r.id})]),
 ...pending.filter(p=>p.createdAt>=Math.max(todayStart,me.noticeStart||0)).map(p=>[UserRoundPlus,p.name,'Заявка на подключение',()=>openProfile(p.id)]),
 ...people.filter(p=>reminders&&p.status==='active'&&p.birthday&&p.birthday.slice(-5)===time?.today?.slice(-5)).map(p=>[Cake,p.name,'Сегодня день рождения',()=>navigate('calendar')]),
 ...news.filter(t=>t.unread).map(t=>[MessagesSquare,t.title,'Новые сообщения и события · '+t.unread,()=>navigate('tasks',{id:t.id})]),
 ...news.filter(t=>reminders&&t.due&&endOfDay(t.due)>=todayStart&&endOfDay(t.due)<todayStart+86400000).map(t=>[CalendarClock,t.title,(endOfDay(t.due)<Date.now()?'Срок прошёл':'Срок подходит')+' · '+shortDate(t.due),()=>navigate('tasks',{id:t.id})])],[news,people,rooms,me.id,todayStart,reminders,navigate,openProfile,pending,time?.today,Math.floor(Date.now()/60000)])
 const [alertLimit,moreAlerts]=useState(40)
 const nav=(page)=>{
  const [label,Icon]=pages[page]
  const count=page==='mail'?(info.newMail?'•':0):page==='messages'?rooms.reduce((n,r)=>n+r.unread,0):page==='team'?pending.filter(p=>p.createdAt>=Math.max(todayStart,me.noticeStart||0)).length:page==='tasks'?news.reduce((n,t)=>n+t.unread,0):0
  return <button key={page} className={'side-link '+(page===route.page?'current':'')} title={label} onClick={()=>{toggle(false);navigate(page)}}><Icon size={20} strokeWidth={1.8}/><span>{label}</span>{!!count&&<b>{count}</b>}</button>
 }
 const offer=hasUpdate(info)
 const extras=info.mode==='host'
 const sync=info.sync
 return <div onClickCapture={e=>{
   if(e.target.closest?.('.side-link,.eco-tabs button,.tk-tabs button,.tk-task,.rp-tabs button,.rp-scope button,.rp-links,.rp-back,.view-switch button,.msg-room,.rp-person,.rp-folder'))clickCue()
 }} className={'workspace '+(compact?'compact ':'')+(menu?'nav-open':'')}>
 {menu&&<button className="side-overlay" aria-label="Закрыть меню" onClick={()=>toggle(false)}/>}
 <aside className="sidebar">
 <Logo/>
 <nav><h4>Работа</h4>{['tasks','reports','mail'].map(nav)}<h4>Команда</h4>{['team','messages','calendar','calls','logistics'].map(nav)}</nav>
 <div className="side-bottom">{nav('settings')}
 <div className="server-block">
 <button className="row" onClick={()=>{toggle(false);navigate('settings',{section:'network'})}} title="Параметры подключения">{extras?<Server size={18}/>:<Monitor size={18}/>}<span>{demo?'Демоверсия':extras?'Основной ПК':sync&&!sync.online?'Автономно':'Сервер'}</span><i className={offline||sync&&!sync.online?'disconnected':''}/></button>
 {info.peer?<small>{info.peer.backup?'Резервная связь':'Через интернет'}</small>:ip?<div className="row between"><span>{ip}</span><IconButton icon={Copy} label="Копировать IP" size={14} onClick={()=>copy(ip,toast)}/></div>:<small>{demo?'Учебные данные':'Нет IP-адреса'}</small>}
 </div></div></aside>
 <div className="workarea"><header className="topline">
 <IconButton className="desktop-nav" icon={compact?PanelLeft:PanelLeftClose} label="Свернуть или развернуть меню" onClick={()=>collapse(!compact)}/>
 <IconButton className="mobile-nav" icon={Menu} label="Меню" onClick={()=>toggle(true)}/>
 <div className="crumbs row">{(time?.today?new Date(time.today+'T12:00:00'):new Date()).toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'}).replace(/^./,s=>s.toUpperCase())}</div>
 <div style={{flex:1}}/><Timer/>
 <button className="alerts ui-icon" title="Уведомления" aria-label="Уведомления" onClick={()=>{window.orbit?.opened?.('bell');show(true)}}><Bell size={20}/>{(notes.length>0||offer)&&<i/>}</button>
 <button className="top-user row" title="Моя карточка" onClick={()=>openProfile(me.id)}><Avatar user={me} size={37}/><div className="clamp"><b>{me.name}</b><small>{me.position===me.name?'Моя карточка':me.position||(me.role==='admin'?'Директор':'Сотрудник')}</small></div></button>
 </header>
 <WhatsNew info={info}/>
 {info.mode==='client'&&info.updates&&<UpdatePrompt/>}
 {sync?.reviewCount>0&&<div className="lost row wrap"><AlertCircle size={16}/>Изменения задач на согласовании у руководителя · {sync.reviewCount}. Остальные правки синхронизируются как обычно.</div>}
 {sync&&(!sync.online||sync.conflicts>0)&&<div className="lost row wrap">
 <WifiOff size={16}/>{sync.conflicts?'Есть несогласованные изменения ('+sync.conflicts+'). Ваша копия сохранена.':'Автономный режим. Данные хранятся на этом ПК. Ожидают отправки — '+sync.pending}
 <button className="text-link" onClick={()=>navigate('settings',{section:'network'})}>{sync.conflicts?'Проверить изменения':'Синхронизация'}</button></div>}
 {offline&&<div className="lost row"><WifiOff size={16}/>Связь с сервером потеряна. Время и изменения могут не сохраниться. Пробуем подключиться… <button className="text-link" onClick={()=>location.reload()}>Повторить вход</button></div>}
 <main key={route.page}><React.Suspense fallback={<Spinner/>}><Page key={route.page==='team'?route.filter||'all':route.page==='calls'?route.taskId||'calls':undefined}/></React.Suspense></main></div>
 {alerts&&<Modal title="Уведомления" onClose={()=>show(false)}>{offer&&<UpdateCard onClose={()=>show(false)}/>}{notes.length?<>{notes.slice(0,alertLimit).map(([Icon,title,text,click],i)=><button key={i} className="news-line row" onClick={()=>{show(false);click()}}><Icon size={19}/><div><b>{title}</b><div className="note">{text}</div></div><ChevronRight size={16}/></button>)}{notes.length> alertLimit&&<Button variant="ghost" onClick={()=>moreAlerts(n=>n+40)}>Показать ещё</Button>}</>:!offer&&<Empty icon={Bell} title="Новых уведомлений нет"/>}</Modal>}
 </div>
}
function App(){
 const [info,updateInfo]=useState(null),[state,setState]=useState(null),[problem,issue]=useState(''),[offline,lost]=useState(false)
 const [route,go]=useState({page:'tasks'}),[profile,openProfile]=useState(null),[time,clock]=useState(null),[message,say]=useState(null)
 const versions=useRef({}),first=useRef(true),shown=useRef(true),toastRef=useRef(),version=useRef(0),reading=useRef(false),paused=useRef(false)
 const navigate=useCallback((page,props={})=>{go({page,...props});openProfile(null)},[])
 const toast=useCallback((text,tone)=>{say({text,tone});clearTimeout(toastRef.current);toastRef.current=setTimeout(()=>say(null),3400)},[])
 const refresh=useCallback(async()=>{
  reading.current=true
  const seq=++version.current
  try{
   const next=await api('state',versions.current)
   if(seq!==version.current)return
   lost(false);issue('')
   if(next.unchanged)return
   versions.current={version:next.version,rosterVersion:next.rosterVersion}
   if(!next.me){setState(old=>({...old,...next}));return}
   setState(next)
   if(next.me.status==='active'&&first.current){
    first.current=false
    if(!demo&&next.me.role==='employee'&&!next.me.position)openProfile(next.me.id)
   }
  }catch(e){
   if(seq!==version.current)return
   if(e.message.includes('Сеанс завершён')){issue('Сеанс завершён. Если вы меняли устройство, получите новый код у директора.');setState(null);openProfile(null)}
   else {lost(true);if(!state)issue(e.message)}
  }finally{if(seq===version.current)reading.current=false}
 },[!!state])
 async function init(){
  try{
   const current=demo?{mode:'demo',connected:true,ips:[]}:await window.orbit.status()
   updateInfo(current)
   if(current.connected)await refresh()
  }catch(e){issue(errorText(e))}
 }
 useEffect(()=>{init()},[])
 useEffect(()=>window.orbit?.onSound?.(value=>{try{playCue(value)}catch{}}),[])
 useEffect(()=>window.orbit?.onNotification?.(item=>{
   const {page,id,userId,room}=item
   if(page&&Object.hasOwn(pages,page)){navigate(page,{id,userId,room,...(page==='settings'?{section:item.kind==='updates'?'updates':'network'}:{}),...(page==='mail'?{inbox:Date.now(),setup:item.setup===true}:{})});refresh()}
 }),[refresh,navigate])
 const status=state?.me?.status
 const [chatList,setRooms]=useState([]),chatSeq=useRef(0)
 const chatUser=state?.me?.id
 const rooms=status==='active'?chatList.filter(r=>r.members?.includes(chatUser)):[]
 const reloadRooms=useCallback(async()=>{
   const seq=++chatSeq.current
   try{
     const data=await api('chat.list')
     if(seq===chatSeq.current&&Array.isArray(data))setRooms(old=>JSON.stringify(data)===JSON.stringify(old)?old:data)
   }catch{}
 },[])
 useEffect(()=>{
   setRooms([])
 },[chatUser,status])
 useEffect(()=>{
   if(status!=='active')return
   reloadRooms()
   const timer=setInterval(()=>{if(shown.current)reloadRooms()},route.page==='messages'?2300:6500)
   return ()=>{++chatSeq.current;clearInterval(timer)}
 },[status,chatUser,reloadRooms,route.page])
 useEffect(()=>{
  if(!info?.connected||problem.includes('Сеанс завершён'))return
  let stopped=false,timer
  const schedule=()=>{timer=setTimeout(async()=>{
   try{
    if(!reading.current&&(shown.current||info.mode==='client')){
     if(shown.current)await refresh()
     if(!demo&&!stopped){
      const updated=await window.orbit.status()
      updateInfo(old=>JSON.stringify(old)===JSON.stringify(updated)?old:updated)
     }
    }
   }catch{if(!stopped)lost(true)}
   finally{if(!stopped)schedule()}
  },info?.mode==='client'?3000:status==='active'?12000:4500)}
  schedule()
  return ()=>{stopped=true;clearTimeout(timer)}
 },[status,info?.mode,info?.connected,problem,refresh])
 const stamp=useRef(0)
 const track=useCallback(async(action='heartbeat')=>{
  if(!shown.current)return
  const seq=++stamp.current
  try{
   const data=await api('time.'+action,action==='heartbeat'?{paused:paused.current}:{})
   if(seq===stamp.current){paused.current=data.paused;clock({...data,received:Date.now()})}
  }catch(e){if(shown.current){lost(true);if(action!=='heartbeat')toast(e.message,'error')}}
 },[toast])
 useEffect(()=>{
  if(status!=='active')return
  track()
  const timer=setInterval(()=>track(),20000)
  const unsub=window.orbit?.onVisibility(v=>{shown.current=v;if(v){refresh();track()}else stamp.current++})
  function stop(){if(demo)api('time.stop').catch(()=>{})}
  window.addEventListener('pagehide',stop)
  return ()=>{clearInterval(timer);unsub?.();window.removeEventListener('pagehide',stop)}
 },[status,track,refresh])
 const pauseTime=useCallback(()=>track(time?.paused?'resume':'pause'),[track,time?.paused])
 if(problem||info&&!info.connected||status==='pending')return <Connect info={info} onReady={init} problem={problem} pending={status==='pending'?state.me:null}/>
 if(!state)return <Spinner/>
 return <Context.Provider value={{...state,rooms,reloadRooms,refresh,route,navigate,openProfile,info,updateInfo,time,pauseTime,toast,offline}}>
  <UpdateProvider><Workspace/></UpdateProvider>
  {profile&&<React.Suspense fallback={null}><Profile key={profile} id={profile} onClose={()=>openProfile(null)}/></React.Suspense>}
  {message&&<div role="status" className={'toast row '+(message.tone==='error'?'err':'')}>{message.tone==='error'?<AlertCircle size={18}/>:<CheckCircle2 size={18}/>}{message.text}</div>}
 </Context.Provider>
}
if(window.orbit?.uiError){
 const capture=e=>{try{window.orbit.uiError(e?.name,e?.stack)}catch{}}
 window.addEventListener('error',e=>capture(e.error))
 window.addEventListener('unhandledrejection',e=>capture(e.reason))
}
createRoot(document.getElementById('root')).render(<App/>)
