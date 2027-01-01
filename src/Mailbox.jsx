import React,{useEffect,useState,useRef} from 'react'
import {QrCode,ExternalLink,Mail,Inbox,Paperclip,RefreshCw,Search,ChevronLeft,ChevronRight,LogOut,ListPlus,LockKeyhole,Download,ArrowLeft} from 'lucide-react'
import {api,Button,Empty,Field,IconButton,Modal,PageHeader,Spinner,errorText,useApp} from './ui'
import './Mailbox.css'

const when=(d,full=false)=>d?new Date(d).toLocaleString('ru-RU',full?{dateStyle:'long',timeStyle:'short'}:{day:'numeric',month:'short'}):''
const size=n=>n>=1048576?(n/1048576).toFixed(1)+' МБ':Math.ceil(n/1024)+' КБ'
const folderNames={'\\Inbox':'Входящие','\\Sent':'Отправленные','\\Drafts':'Черновики','\\Junk':'Спам','\\Trash':'Корзина','\\Archive':'Архив'}
const mail=(action,p)=>window.orbit.mail(action,p)
function Letter({letter:l,id}){
 const {toast}=useApp()
 async function save(index){
  try{
   const name=await window.orbit.saveAttachment(id?{mailTask:id,index}:{key:l.key,index})
   if(name)toast('Сохранено · '+name)
  }catch(e){toast(errorText(e),'error')}
 }
 return <div className="mb-letter">
   <h3>{l.subject||'Без темы'}</h3>
   <div className="mb-by">{l.from} <small>{when(l.date,true)}</small></div>
   {l.files.length>0&&<div className="mb-attachments">{l.files.map((f,i)=>
    <button type="button" key={i} disabled={!!f.blocked} onClick={()=>save(i)}>
      <Paperclip size={15}/><span>{f.name} <small>{size(f.size)} {f.blocked}</small></span>{!f.blocked&&<Download size={15}/>}
    </button>)}</div>}
   <div className="mb-text">{l.text||'В письме нет текста'}</div>
 </div>
}
export function TaskLetter({id}){
 const [letter,set]=useState(null),[error,fail]=useState(''),[counter,reload]=useState(0)
 useEffect(()=>{
  let active=true
  api('tasks.mail',{id}).then(value=>{if(active)set(value)}).catch(e=>{if(active)fail(e.message)})
  return ()=>{active=false}
 },[id,counter])
 return <section className="panel mb-copy">
  <h4 className="row"><Mail size={17}/> Письмо к задаче</h4>
  {letter?<Letter letter={letter} id={id}/>:error?<Empty title={error} action={<Button onClick={()=>reload(counter+1)}>Повторить</Button>}/>:<Spinner/>}
 </section>
}
function Assign({letter:l,onClose}){
 const {people,navigate,refresh,toast,offline}=useApp()
 const [title,name]=useState((l.subject||'Письмо без темы').slice(0,220)),[assignee,assign]=useState('')
 const [description,describe]=useState(''),[files,choose]=useState(()=>l.files.flatMap((f,i)=>f.blocked?[]:[i]))
 const [busy,lock]=useState(false),[error,fail]=useState('')
 const total=files.reduce((n,i)=>n+l.files[i].size,0)
 const excess=total>5242880||files.length>40
 async function create(e){
  e.preventDefault()
  if(busy||excess)return
  lock(true);fail('')
  try{
   const {id}=await mail('task',{key:l.key,title,description,assignee:Number(assignee),files})
   navigate('tasks',{id});toast(offline?'Задача сохранена на этом ПК и ожидает синхронизации':'Задача создана')
   refresh()
  }catch(e){fail(errorText(e));lock(false)}
 }
 return <Modal title="Задача из письма" width={610} onClose={()=>{if(!busy)onClose()}} footer={<>
   <Button variant="secondary" disabled={busy} onClick={onClose}>Отмена</Button>
   <Button form="mb-create" type="submit" icon={ListPlus} disabled={busy||!assignee||!title.trim()||excess}>Создать задачу</Button>
 </>}>
  <form id="mb-create" className="stack" onSubmit={create}>
   <Field label="Название задачи"><input value={title} onChange={e=>name(e.target.value)} maxLength={220} required/></Field>
   <Field label="Ответственный и исполнитель"><select required value={assignee} onChange={e=>assign(e.target.value)}>
    <option value="">Выберите сотрудника</option>
    {people.filter(p=>p.status==='active').sort((a,b)=>a.name.localeCompare(b.name,'ru')).map(p=>
      <option key={p.id} value={p.id}>{p.name}{p.position?' · '+p.position:''} · № {p.id}</option>)}
   </select></Field>
   <Field label="Описание"><textarea rows={3} placeholder="Что нужно сделать?" value={description} onChange={e=>describe(e.target.value)} maxLength={8000}/></Field>
   {l.files.length>0&&<div className="mb-choose">
    <b>Вложения · {size(total)} из 5 МБ</b>
    {l.files.map((f,i)=><label className="row" key={i}>
     <input type="checkbox" checked={files.includes(i)} disabled={!!f.blocked} onChange={e=>choose(e.target.checked?[...files,i]:files.filter(n=>n!==i))}/>
     {f.name} <small>{size(f.size)} {f.blocked}</small>
    </label>)}
    {excess&&<p className="text-error">Оставьте до 40 файлов общим размером до 5 МБ.</p>}
   </div>}
   <p className="mb-note">Участники задачи и руководители с правом редактирования увидят отправителя, текст письма и отмеченные вложения. Название и описание доступны при просмотре всех задач. Проверьте, нет ли в них личных данных.</p>
   {error&&<p className="text-error" role="alert">{error}</p>}
  </form>
 </Modal>
}
export default function Mailbox(){
 const {me,route}=useApp()
 const [account,set]=useState(null),[busy,lock]=useState(true),[error,fail]=useState('')
 const [folder,choose]=useState(''),[list,show]=useState(null),[query,type]=useState('')
 const [letter,read]=useState(null),[creating,create]=useState(false)
 const [reconnecting,mark]=useState(false),[arrived,announce]=useState(false)
 const version=useRef(0)
 const available=!!window.orbit?.mail
 const requested=useRef(route.inbox)
 const allowed=me.role==='admin'||me.access?.createTasks
 async function run(fn){
  version.current++;fail('');lock(true)
  try{await fn()}catch(e){fail(errorText(e))}finally{lock(false)}
 }
 async function load(path=folder,page=0,term=query){
  choose(path);type(term);read(null);show(null);announce(false);mark(false)
  show({...await mail('list',{folder:path,page,query:term}),term})
 }
 async function init(credentials){
  const a=await mail(credentials?'login':'status',credentials)
  if(!a.user)return
  set(a)
  await load((a.folders.find(f=>f.path.toUpperCase()==='INBOX'||f.kind==='\\Inbox')||a.folders[0]).path,0,'')
 }
 useEffect(()=>{
  if(!available)return
  run(()=>init())
  return ()=>{version.current++;mail('leave').catch(()=>{})}
 },[])
 useEffect(()=>{
  if(!account||!route.inbox||requested.current===route.inbox||busy||creating)return
  requested.current=route.inbox
  const inbox=account.folders.find(f=>f.path.toUpperCase()==='INBOX'||f.kind==='\\Inbox')
  if(inbox)run(()=>load(inbox.path,0,''))
 },[route.inbox,account,busy,creating])
 // Keep the open letter, scroll position and any task draft intact while
 // updating the list. Ignore late replies from a previous folder or account.
 useEffect(()=>{
  if(!account||!folder||busy||!available)return
  let alive=true,updating=false,again=false,wait
  const serial=version.current
  const valid=()=>alive&&serial===version.current
  const page=list?.page||0,term=list?.term||''
  async function update(force=false){
    if(!valid()||document.hidden)return
    if(updating){again=true;return}
    updating=true
    try{
      const changed=force||!list||(await mail('watch',{folder,stamp:list.stamp})).changed
      if(!valid())return
      if(changed){
        const next=await mail('list',{folder,page,query:term})
        if(!valid())return
        if(list&&list.validity!==next.validity&&!creating)read(null)
        if((term||page)&&force)announce(true)
        show({...next,term})
        if(!list)fail('')
      }
      if(valid())mark(false)
    }catch{if(valid())mark(true)}
    finally{
      updating=false
      if(again&&valid()){again=false;schedule()}
    }
  }
  function schedule(path){
    if(path&&path!==folder)return
    clearTimeout(wait)
    wait=setTimeout(()=>update(true),180)
  }
  const visible=()=>{if(!document.hidden)schedule()}
  const unsub=window.orbit.onMailChange?.(schedule)
  const timer=setInterval(()=>update(),8000)
  window.addEventListener('online',visible)
  document.addEventListener('visibilitychange',visible)
  return ()=>{alive=false;clearInterval(timer);clearTimeout(wait);unsub?.()
    window.removeEventListener('online',visible);document.removeEventListener('visibilitychange',visible)}
 },[account,folder,busy,list,available,creating])
 function login(e){
  e.preventDefault()
  const data=new FormData(e.target)
  e.target.elements.pass.value=''
  run(()=>init({user:data.get('user'),pass:data.get('pass'),remember:data.has('remember')}))
 }
 const loginBox=useRef()
 useEffect(()=>{
  if(route.setup&&!busy&&!account)loginBox.current?.focus()
 },[route.inbox,busy,account])
 async function openMessage(m,assign=false){
  if(busy||creating)return
  await run(async()=>{
    if(letter?.uid!==m.uid){
      read(null)
      const contents=await mail('read',{folder,uid:m.uid,validity:list.validity})
      read({...contents,uid:m.uid})
    }
    if(assign&&allowed)create(true)
  })
 }
 const [webBusy,opening]=useState(false),[webError,webFailed]=useState('')
 async function web(where){
  if(webBusy&&where!=='close'&&where!=='browser')return
  opening(true);webFailed('')
  try{await mail('web',{where})}catch(e){webFailed(errorText(e))}finally{opening(false)}
 }
 const logout=()=>run(async()=>{await mail('logout');set(null);read(null);show(null);type('');create(false)})
 if(!available)return <div className="page"><PageHeader title="Почта"/><Empty icon={Mail} title="Вход в Mail.ru доступен в программе для Windows"/></div>
 const notice=error&&<p role="alert" className="mb-note text-error">{error}</p>
 return <div className="page mb-page">
   <PageHeader title="Почта" subtitle={account&&account.user+(reconnecting?' · Восстанавливаем связь с Mail.ru':!busy&&list?' · Автообновление':'')} actions={account&&<>
    <Button size="sm" variant="secondary" icon={QrCode} onClick={()=>web('login')} disabled={webBusy}>Вход по QR-коду</Button>
    <Button size="sm" variant="secondary" disabled={busy} icon={RefreshCw} onClick={()=>run(()=>init())}>Обновить</Button>
    <Button size="sm" variant="secondary" disabled={busy} icon={LogOut} onClick={logout}>Отключить ящик</Button>
   </>}/>
   {webError&&<p role="alert" className="mb-note text-error">{webError}</p>}
   {!account?busy?<Spinner/>:<div className="mb-methods">
   <section className="panel mb-login mb-qr stack">
    <h2 className="row"><span className="mb-icon"><QrCode/></span>Вход по QR-коду</h2>
    <p className="muted">QR-код открывает веб-почту в отдельном окне. Для кнопки «В задачу» подключите ящик в блоке «Почта в программе».</p>
    <div className="mb-steps">
      <p><span>Откройте страницу входа Mail.ru по адресу <b>account.mail.ru</b></span></p>
      <p>Наведите камеру телефона на QR-код на экране компьютера.</p>
      <p>Выберите нужный ящик в приложении Почты Mail и подтвердите вход.</p>
    </div>
    <Button icon={QrCode} disabled={webBusy} onClick={()=>web('login')}>{webBusy?'Открываем…':'Войти по QR-коду'}</Button>
    <div className="row wrap mb-qr-links">
     <button type="button" className="text-link" onClick={()=>web('browser')}>В браузере <ExternalLink size={13}/></button>
     <button type="button" className="text-link" onClick={()=>web('inbox')}>Открыть входящие</button>
     <button type="button" className="text-link" onClick={()=>web('close')}>Завершить сеанс</button>
    </div>
    <button className="text-link" type="button" disabled={webBusy} onClick={()=>web('mobile')}>Открыть мобильную версию в программе</button>
    <small>Если после подтверждения видна пустая страница, программа попробует мобильную версию в том же сеансе. Закрытие окна и уход в трей завершают сеанс веб-почты.</small>
   </section>
   <form className="panel mb-login stack" onSubmit={login}>
    <h2 className="row"><span className="mb-icon"><Mail/></span>Почта в программе</h2>
    <p className="muted">Для списка писем и кнопки «В задачу» один раз создайте пароль приложения Mail.ru. Выберите «Полный доступ к Почте» для IMAP.</p>
    <button className="text-link mb-create-pass" type="button" disabled={webBusy} onClick={()=>web('passwords')}>Создать пароль приложения после входа по QR-коду <ExternalLink size={13}/></button>
    <button className="text-link mb-create-pass" type="button" disabled={webBusy} onClick={()=>web('appPassword')}>Открыть создание пароля в браузере <ExternalLink size={13}/></button>
    <Field label="Электронная почта"><input ref={loginBox} name="user" type="email" placeholder="name@mail.ru" required autoComplete="username"/></Field>
    <Field label="Пароль приложения Mail.ru"><input type="password" name="pass" required autoComplete="off" maxLength={256}/></Field>
    <label className="row"><input type="checkbox" name="remember"/>Запомнить в этом профиле Windows</label>
    <Button type="submit" icon={LockKeyhole}>Войти в почту</Button>
    <small>Новые письма проверяются и в трее. Для фоновой проверки после перезапуска включите «Запомнить». Письма открываются только для чтения.</small>
    {error&&<button type="button" className="text-link" onClick={logout}>Удалить сохранённый вход</button>}
   </form>{notice}</div>:<>
    {notice}
    <section className={'panel mb-box '+(letter?'mb-open':'')}>
     <aside>
      <form className="mb-filter" onSubmit={e=>{e.preventDefault();if(!busy)run(()=>load())}}>
       <select aria-label="Папка" value={folder} disabled={busy} onChange={e=>run(()=>load(e.target.value,0,''))}>
        {account.folders.map(f=><option key={f.path} value={f.path}>{f.path.toUpperCase()==='INBOX'?'Входящие':folderNames[f.kind]||f.path}</option>)}
       </select>
       <div className="row"><input type="search" aria-label="Поиск писем" placeholder="Отправитель или тема" maxLength={120} value={query} onChange={e=>type(e.target.value)}/>
       <IconButton type="submit" label="Найти письма" icon={Search} disabled={busy}/></div>
      </form>
      {arrived&&<Button size="sm" variant="ghost" onClick={()=>run(()=>load(folder,0,''))}>Показать последние письма</Button>}
      <div className="mb-items" key={folder+list?.page+list?.term}>
       {list?.items.map(m=><div key={m.uid} className={'mb-row'+(letter?.uid===m.uid?' selected':'')}>
        <button type="button" className="mb-open-letter" disabled={busy} onClick={()=>openMessage(m)}>
         <div className="row"><strong className="clamp">{m.from||'Без адреса'}</strong><small>{when(m.date)}</small></div>
         <span className="clamp">{m.unseen&&<i/>}{m.subject||'Без темы'}</span>
        </button>
        {allowed&&<button type="button" className="mb-assign" disabled={busy||creating} title={'Создать задачу из письма «'+(m.subject||'Без темы')+'»'} onClick={()=>openMessage(m,true)}><ListPlus size={14}/>В задачу</button>}
       </div>)}
       {!busy&&!list?.items.length&&<Empty icon={Inbox} title={list?'Писем нет':'Обновите список'}/>}
      </div>
      {list&&<div className="mb-pages row">
       <IconButton label="Новые письма" icon={ChevronLeft} disabled={busy||!list.page} onClick={()=>run(()=>load(folder,list.page-1,list.term))}/>
       <small>Страница {list.page+1} · Писем {list.total}</small>
       <IconButton label="Старые письма" icon={ChevronRight} disabled={busy||!list.more} onClick={()=>run(()=>load(folder,list.page+1,list.term))}/>
      </div>}
     </aside>
     <article>{busy?<Spinner/>:letter?<><div className="row mb-actions">
       <IconButton className="mb-return" label="К списку писем" icon={ArrowLeft} onClick={()=>read(null)}/>
       {allowed?<Button size="sm" icon={ListPlus} onClick={()=>create(true)}>В задачу</Button>:<small>Для создания задач нужно разрешение руководителя</small>}
      </div><Letter letter={letter}/></>:<Empty icon={Mail} title="Выберите письмо" text="Здесь появятся текст письма и вложения."/>}</article>
    </section>
    {creating&&<Assign letter={letter} onClose={()=>create(false)}/>}
   </>}
 </div>
}
