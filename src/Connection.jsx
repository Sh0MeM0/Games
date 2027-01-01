import {InvitationNumber,JoinProgress} from './Invitation'
import {SoundControls} from './SoundControls'
import {UpdateInfo} from './Updates'
import React,{useState,useEffect} from 'react'
import {Bell,Server,Monitor,Check,LockKeyhole,ArrowRight,Copy,ShieldCheck,HardDriveDownload,FolderOpen,LogOut,KeyRound,RefreshCw,UserRound,Wifi,Clock3} from 'lucide-react'
import {api,useApp,Avatar,Badge,Modal,PageHeader,Field,Button,IconButton,copy,demo,errorText} from './ui'
export function Logo(){
 return <div className="brand">
  <img src="./logo.svg" width={38} height={38} alt=""/>
  <span className="brand-name">ЭкоВодПроект
   <small className="brand-credit"><img src="./gena.png" width={18} height={18} alt=""/><span lang="en">Made by Gena</span></small>
  </span>
 </div>
}
export async function disconnect(){
 if(demo){sessionStorage.orbitUser='1';location.reload();return}
 try{await window.orbit.disconnect();location.reload()}catch(e){window.alert(errorText(e))}
}
function LinkTab({info,updateInfo,joining=false}){
 const [busy,lock]=useState(false),[error,fail]=useState(''),[own,setOwn]=useState(null)
 const view=joining?own||info:info
 const active=view?.tabActive,waiting=view?.tabWaiting
 useEffect(()=>{
   if(!joining||!own)return
   const t=setInterval(()=>window.orbit.status().then(setOwn).catch(()=>{}),2000)
   return ()=>clearInterval(t)
 },[joining,!!own])
 if(!window.orbit?.linkTab)return null
 async function run(action){
   lock(true);fail('')
   try{
     const next=await window.orbit.linkTab(action)
     if(joining)setOwn(next)
     else updateInfo(next)
   }catch(e){fail(errorText(e))}finally{lock(false)}
 }
 return <div style={{marginTop:8}}>
  <p className="note">{active?joining?'Вкладка подключена. Теперь нажмите «Повторить подключение».':'Связь через обычный браузер. Не закрывайте вкладку.':waiting?'Разрешите браузеру связь с приложением на этом ПК. Оставьте вкладку открытой.':'Если сеть отклоняет все фоновые подключения, можно временно подключиться вручную. Для этого варианта оставьте вкладку открытой.'}</p>
  <div className="row wrap" style={{marginTop:8}}>
    {!active&&<Button size="sm" type="button" disabled={busy} onClick={()=>run('open')}>{waiting?'Открыть вкладку заново':'Подключить через браузер'}</Button>}
    {(active||waiting)&&<button type="button" className="text-link" disabled={busy} onClick={()=>run('stop')}>Отключить вкладку</button>}
  </div>
  {error&&<p className="text-error">{error}</p>}
 </div>
}
export function Connect({info,onReady,problem,pending}){
 const [mode,choose]=useState(info?.ip||info?.invite?'client':'host'),[error,fail]=useState(info?.invite?.error||''),[busy,lock]=useState(false)
 const [reveal,showPassword]=useState(false)
 const [link,setLink]=useState(info?.invite?.link||'')
 const [progress,setProgress]=useState(null)
 useEffect(()=>window.orbit?.onJoining?.(setProgress),[])
 const host=mode==='host'
 const [ip,setIp]=useState(info?.invite?.ip||info?.ip||''),[code,setCode]=useState(info?.invite?.code||'')
 function fill(invite){
  choose('client');showPassword(false);setLink(invite.link||'');setIp(invite.ip||'');setCode(invite.code||'');fail(invite.error||'')
 }
 useEffect(()=>window.orbit?.onInvite?.(fill),[])
 function address(value){
  if(/^orbita(?::|%3a)/i.test(value.trim())&&window.orbit?.parseInvitation){
   return window.orbit.parseInvitation(value).then(data=>fill(data||{error:'Проверьте ссылку приглашения'})).catch(e=>fail(errorText(e)))
  }
  if(/^orbita:\/\/join\/v[23][#/]/i.test(value.trim()))return fill({link:value.trim()})
  if(/^orbita:/i.test(value.trim())){
   try{
    const url=new URL(value.trim())
    const ip=url.searchParams.get('host'),code=url.searchParams.get('code')
    if(url.hostname==='join'&&ip&&/^[a-f0-9]{12}$/i.test(code))return fill({ip,code})
   }catch{}
   fail('Проверьте ссылку приглашения')
  }
  setIp(value)
 }
 const submit=async e=>{
  e.preventDefault();lock(true);fail('');setProgress(null)
  const form=Object.fromEntries(new FormData(e.target))
  try{
   if(problem){if(ip&&info?.ip!==ip&&info?.mode==='client')await window.orbit.rebind(ip)}
   else if(link)await window.orbit.joinLink(link)
   else if(host)await window.orbit.host(form.password)
   else await window.orbit.connect(ip.trim(),form.password,code.trim(),form.name||'')
   await onReady()
  }catch(e){fail(errorText(e))}finally{lock(false)}
 }
 return <div className="connection"><div className="welcome">
  <Logo/>
  <div className="orbit-art" aria-hidden="true"><div/><div/><div/><img src="./logo.svg" width="92"/></div>
  <div><h2>Рабочее пространство<br/>вашей команды</h2><p>Задачи и отчёты в офисе, удалённо и без связи.</p></div>
 </div>
 <div className="connect-card"><Logo/>
 {pending?<div className="stack"><Clock3 size={36} color="var(--primary)"/><h1>Заявка отправлена</h1><p>{pending.name}, дождитесь подтверждения заявки. После него карточка откроется автоматически.</p><Button variant="secondary" onClick={disconnect}>Отменить заявку</Button></div>:
 <form className="stack" onSubmit={submit}>
 {problem?<><h1>Нет подключения</h1><p>{problem}</p>
 {info?.mode==='client'&&!info.peer&&<Field label="IP-адрес сервера" hint="Если адрес изменился, введите новый IP того же компьютера."><input required value={ip} onChange={e=>setIp(e.target.value)}/></Field>}
 <Button disabled={busy} type="submit" icon={RefreshCw}>Повторить подключение</Button>
 {(demo||info?.mode==='client')&&<Button variant="secondary" onClick={disconnect}>{demo?'Вернуться к директору':'Выйти и подключиться заново'}</Button>}</>:<>
 {link?<><div className="join-emblem"><ShieldCheck size={30}/></div>
 <h1>Приглашение в ЭкоВодПроект</h1>
 <InvitationNumber link={link}/>
 <p>Сверьте номер с отправителем. Для подключения через интернет пароль и адрес не нужны.</p>
 <p className="note">{link.startsWith('orbita://join/v3/')?'Если прямой связи нет, программа подключится через сервер. Браузер открывать не нужно.':'Прежняя ссылка. При сбое прямой связи проверим резервный адрес. Для этого на основном ПК нужна версия 1.4.16 или новее.'}</p>
 <p className="note">Принимайте приглашения только от своего руководителя. После подключения на этом ПК будут храниться доступные вам данные. Время работы учитывается автоматически.</p>
 {busy&&<JoinProgress state={progress}/>}
 <Button type="submit" disabled={busy}>{busy?'Подключение…':error?'Повторить подключение':'Принять приглашение'}</Button>
 {busy?<Button variant="secondary" onClick={()=>window.orbit.cancelJoin().catch(()=>{})}>Отменить подключение</Button>:
 <Button variant="secondary" onClick={()=>{setLink('');fail('')}}>Ввести другую ссылку</Button>}
 {link&&error&&/LINK_(WINDOWS|EDGE|BROWSER|TAB|HTTP|NETWORK|DNS|PROXY|TLS|TIMEOUT)/.test(error)&&<LinkTab info={info} joining/>}
 {error&&window.orbit?.openLogs&&<button type="button" className="text-link" onClick={()=>window.orbit.openLogs().catch(e=>fail(errorText(e)))}>Открыть журналы ошибок</button>}
 </>:<>
 <h1>{!host&&code?'Приглашение в локальную сеть':'Настройка подключения'}</h1>
 <p className="muted">{!host&&code?'Адрес и код заполнены. Введите пароль сервера и нажмите «Подключиться».':'Выберите роль этого компьютера в вашей сети.'}</p>
 {[[Server,'host','Основной компьютер','Хранит данные и управляет командой'],[Monitor,'client','Второстепенный компьютер','Подключается к серверу организации']].map(([Icon,key,name,text])=><button type="button" className={'choice row '+(mode===key?'chosen':'')} key={key} onClick={()=>{choose(key);showPassword(false);fail('')}}>
 <Icon size={22}/><div><b>{name}</b><small>{text}</small></div><i>{mode===key&&<Check size={14} strokeWidth={3}/>}</i></button>)}
 {!host&&<Field label="Ссылка приглашения, IP или DNS-имя"><input required placeholder="192.168.1.10" value={ip} onChange={e=>address(e.target.value)}/></Field>}
 <Field label={host?'Придумайте пароль подключения':'Пароль сервера'} hint={host?'От 8 до 256 символов. По интернет-ссылке пароль не нужен.':'Пароль нужен только при первом подключении на этом ПК.'}>
  <input name="password" key={mode+code} type={reveal?'text':'password'} required minLength={8} maxLength={256} placeholder="Введите пароль" autoComplete="off" spellCheck={false}/>
 </Field>
 <label className="row"><input type="checkbox" checked={reveal} onChange={e=>showPassword(e.target.checked)}/>Показать пароль</label>
 {!host&&<><Field label="Код приглашения, если вы его получили"><input value={code} onChange={e=>setCode(e.target.value)} placeholder="Необязательно"/></Field>
 {code.trim()?<Field label="Ваше имя, если карточка ещё пустая"><input name="name" key={code} maxLength={100} placeholder="Можно заполнить после входа"/></Field>:<Field label="Имя и фамилия" hint="Без кода потребуется подтверждение заявки."><input required maxLength={100} name="name"/></Field>}</>}
 <Button disabled={busy} type="submit">{busy?'Подключение…':host?'Запустить сервер':'Подключиться'} <ArrowRight size={17}/></Button>
 {info?.data&&<div className="note data-path">Папка данных · {info.data}<br/><button type="button" className="text-link" onClick={()=>window.orbit.moveData().catch(e=>fail(errorText(e)))}>Выбрать другую папку</button> · <button type="button" className="text-link" onClick={()=>window.orbit.openLogs().catch(e=>fail(errorText(e)))}>Открыть журналы ошибок</button></div>}
 <small className="row"><Clock3 size={16}/>Время работы приложения учитывается автоматически. Перерывы отмечайте кнопкой паузы.</small>
 </>}
 </>}
 {error&&<p className="text-error">{error}</p>}
 </form>}</div></div>
}
function ChangePassword({close}){
 const {toast}=useApp()
 const [error,setError]=useState(''),[visible,reveal]=useState(false),[busy,lock]=useState(false)
 async function submit(e){
  e.preventDefault()
  if(busy)return
  const {password,repeat}=Object.fromEntries(new FormData(e.target))
  if(password!==repeat){setError('Пароли не совпадают. Проверьте оба поля.');return}
  lock(true)
  try{await api('host.password',{password});toast('Пароль изменён');close()}
  catch(e){setError(e.message);lock(false)}
 }
 return <Modal title="Изменить пароль подключения" onClose={close} footer={<>
  <Button disabled={busy} variant="secondary" onClick={close}>Отмена</Button>
  <Button disabled={busy} type="submit" form="change-pass">Сохранить</Button></>}>
  <form className="stack" id="change-pass" onSubmit={submit}>
   <p className="note">На основном ПК можно задать новый пароль без старого. Сотрудники, которые уже подключились, продолжат входить автоматически.</p>
   <Field label="Новый пароль" hint="От 8 до 256 символов"><input autoFocus required aria-label="Новый пароль" name="password" type={visible?'text':'password'} autoComplete="new-password" spellCheck={false} minLength={8} maxLength={256}/></Field>
   <Field label="Повторите новый пароль"><input required name="repeat" type={visible?'text':'password'} autoComplete="new-password" spellCheck={false} minLength={8} maxLength={256}/></Field>
   <label className="row"><input type="checkbox" checked={visible} onChange={e=>reveal(e.target.checked)}/>Показать пароль</label>
   {error&&<p role="alert" className="text-error">{error}</p>}
  </form>
 </Modal>
}
function Conflicts({close}){
 const {toast,updateInfo}=useApp()
 const [items,set]=useState([])
 useEffect(()=>{window.orbit.problems().then(set).catch(e=>toast(errorText(e),'error'))},[])
 async function dismiss(op){
  if(!window.confirm('Убрать изменение с этого компьютера? Сначала сохраните нужные данные и вложения.'))return
  updateInfo(await window.orbit.dismiss(op))
  set(items.filter(v=>v.op!==op))
  if(items.length===1)close()
 }
 return <Modal title="Несогласованные изменения" width={640} onClose={close}>
  <div className="stack"><p>На основном ПК сохранена другая версия. Скопируйте нужные данные и внесите их в действующую карточку, задачу или отчёт. Кнопка «Убрать» удалит эту локальную запись.</p>
   {items.map(item=>{
    const p=JSON.parse(item.payload)
    const title=({'chat.send':'Сообщение в мессенджере','chat.read':'Прочтение','tasks.reschedule':'Перенос сроков','calendar.save':'Пометка за '+p.day,'trips.save':'Выезд за '+p.day,'reports.save':'Отчёт за '+p.day,'profile.save':'Моя карточка','tasks.send':'Сообщение','tasks.save':'Задача','tasks.section':'Раздел','tasks.status':'Статус задачи','tasks.archive':'Архив'})[item.action]||'Учёт времени'
    const content=p.file?[p.text,p.file.name].filter(Boolean).join(' · '):p.body||p.text||JSON.stringify(p,(key,value)=>key==='avatarData'?undefined:value,2)
    return <section key={item.op} className="panel stack">
     <h3>{title}{item.action.startsWith('tasks.')&&p.id?' № '+p.id:''}</h3>
     <small>{new Date(item.at).toLocaleString('ru-RU')} · {item.reason}</small>
     <textarea readOnly value={content} rows={5}/>
     <div className="row"><Button size="sm" icon={Copy} onClick={()=>copy(content,toast)}>Копировать</Button>
     {p.file&&<Button variant="secondary" size="sm" onClick={async()=>{try{const file=await window.orbit.saveAttachment({op:item.op});if(file)toast('Сохранён файл «'+file+'»')}catch(e){toast(errorText(e),'error')}}}>Сохранить вложение</Button>}
     <Button variant="secondary" size="sm" onClick={()=>dismiss(item.op)}>Убрать</Button></div>
    </section>
   })}
  </div>
 </Modal>
}
function SyncPanel({show}){
 const {info,updateInfo,toast,refresh}=useApp()
 const [host,set]=useState(info.ip),[busy,lock]=useState(false)
 const sync=info.sync
 async function run(rebind){
  lock(true)
  try{
   updateInfo(await (rebind?window.orbit.rebind(host.trim()):window.orbit.sync()))
   await refresh()
  }catch(e){toast(errorText(e),'error')}finally{lock(false)}
 }
 return <div className="panel stack">
  <h3 className="row"><RefreshCw size={18}/>{sync.online?'Синхронизация':'Автономный режим'}</h3>
  <div>Ожидают отправки · {sync.pending}</div>
  <div className="note">Последняя связь · {sync.lastSync?new Date(sync.lastSync).toLocaleString('ru-RU'):'пока не установлена'}</div>
  {info.peer?.mode==='auto'&&(!sync.online||info.tabWaiting||info.tabActive)&&<LinkTab info={info} updateInfo={updateInfo}/>}
  {sync.failure&&<p className="note">{sync.failure}</p>}
  <p className="note">Задачи, сообщения, отчёт, ваша карточка и время сохраняются на этом ПК. Когда связь восстановится, ЭкоВодПроект отправит изменения автоматически. Для приглашений, управления правами и встреч нужен сервер.</p>
  {sync.conflicts>0&&<Button variant="secondary" onClick={()=>show('conflicts')}>Проверить изменения · {sync.conflicts}</Button>}
  {info.peer?<small>{info.peer.backup?'Резервная связь':'Защищённое подключение'} · {info.peer.id}</small>:<Field label="IP или DNS-имя того же сервера"><input value={host} onChange={e=>set(e.target.value)}/></Field>}
  <div><Button disabled={busy||!host.trim()} onClick={()=>run(host.trim()!==info.ip)}>{busy?'Подключение…':host.trim()!==info.ip?'Проверить и сменить адрес':'Синхронизировать сейчас'}</Button></div>
 </div>
}
function InternetSettings(){
 const {info,updateInfo,toast,navigate}=useApp()
 const current=info.internet
 const [mode,choose]=useState(current.mode==='off'?'auto':current.mode),[address,change]=useState(current.address||''),[busy,lock]=useState(false)
 const enabled=current.mode!=='off',ready=current.ready&&enabled
 const [slow,delay]=useState(false)
 const [checking,setChecking]=useState(false),[result,setResult]=useState(null)
 useEffect(()=>setResult(null),[enabled,current.cloudReady,current.streamReady,current.mode,current.address])
 async function verifyLink(){
  setChecking(true);setResult(null)
  try{
   const next=await window.orbit.checkLink()
   updateInfo(next)
   setResult({ok:true,message:'Проверено в '+new Date().toLocaleTimeString('ru-RU')+'. Зашифрованный пакет отправлен, ответ получен.'})
  }catch(e){setResult({ok:false,message:errorText(e)})}
  finally{setChecking(false)}
 }
 useEffect(()=>{
  delay(false)
  if(!enabled||ready)return
  const t=setTimeout(()=>delay(true),16000)
  return ()=>clearTimeout(t)
 },[enabled,ready,current.mode])
 useEffect(()=>{
  if(!enabled||busy)return
  let alive=true
  const timer=setInterval(()=>window.orbit.status().then(value=>{if(alive)updateInfo(value)}).catch(()=>{}),ready&&(current.mode!=='auto'||current.cloudReady||current.backupReady)?8000:2200)
  return ()=>{alive=false;clearInterval(timer)}
 },[enabled,busy,ready,updateInfo,current.mode,current.cloudReady,current.backupReady])
 async function apply(next){
  if(busy)return
  if(enabled&&next!=='off'&&next!==current.mode&&!window.confirm('Сменить способ подключения? Ранее выданные ссылки перестанут действовать. Удалённым сотрудникам может понадобиться новая ссылка.'))return
  lock(true)
  try{
   const value=await window.orbit.configure({mode:next,address:next==='off'?'':address.trim()})
   updateInfo(value)
   choose(next==='off'?'auto':next);change(value.internet.address)
   toast(next==='off'?'Доступ выключен. Старые приглашения отменены.':'Настройки подключения сохранены')
  }catch(e){toast(errorText(e),'error')}finally{lock(false)}
 }
 return <div className="panel stack net-panel">
  <div className="row between wrap"><h3 className="row"><Wifi size={18}/><label className="row" style={{cursor:'pointer'}}>
    <input type="checkbox" checked={enabled} disabled={busy} onChange={e=>apply(e.target.checked?'auto':'off')}/>Доступ через интернет</label></h3>
   <Badge tone={ready&&(current.mode!=='auto'||current.cloudReady||current.backupReady)?'green':!enabled?'gray':'orange'}>{busy?'Сохранение…':ready?current.mode==='direct'?'Порт открыт на ПК':current.mode==='auto'?current.cloudReady||current.backupReady?'Можно приглашать':'Только напрямую':'Соединение установлено':enabled?'Ожидание сети':'Выключен'}</Badge>
  </div>
  {ready?<><p className="note">Для каждого сотрудника выдайте отдельную ссылку из его карточки. Подключаться можно одновременно. Оставьте основной ПК включённым и приложение открытым или в трее.</p>
   <div><Button size="sm" icon={UserRound} onClick={()=>navigate('team',{invite:true})}>Пригласить сотрудника</Button></div></>:
   <p className="note">{!enabled?'Поставьте галочку для связи в фоне. Можно свернуть программу в трей. Открывать браузер и настраивать роутер не нужно.':
   current.mode==='auto'?(slow?'Сеть пока недоступна. Проверьте интернет или попробуйте другую сеть. Повторяем подключение автоматически.':'Ищем узлы связи. Дождитесь статуса «Можно приглашать».'):
   'Проверяем связь с узлом. Проверьте адрес и исходящий доступ по HTTPS.'}</p>}
  {current.mode==='auto'&&!current.address&&<div className={'join-detail'+(current.cloudReady?'':' pending-link')}><ShieldCheck size={18}/><div>
    <b>{current.cloudReady?'Резервная связь готова':current.cloudError?'Резервная связь недоступна':'Подключаем резервную связь'}</b>
    <p>{current.streamReady?'Сервер подключён. Отправьте каждому сотруднику личную ссылку из его карточки.':current.cloudReady?'Если прямой связи нет, программа подключится через HTTPS.':current.cloudError||'Проверяем защищённое соединение в фоне. Открывать браузер не нужно.'}</p>
    {current.cloudReady&&!current.cloudTab&&<p><b>{current.streamReady?'Фоновая связь через сервер':current.cloudWindows?'Фоновая связь Windows':'Фоновая связь'}</b> · Браузер можно закрыть.</p>}
    {current.streamError&&current.cloudReady&&<p>Запасной сервер пока недоступен. Повторяем подключение в фоне.</p>}
    {current.cloudError&&<p>Оставьте галочку включённой. Программа повторит подключение в фоне. После простоя запуск сервера может занять около минуты.</p>}
    {(info.tabActive||info.tabWaiting||current.cloudError&&!current.cloudError.includes('LINK_DENIED'))&&<LinkTab info={info} updateInfo={updateInfo}/>}
    {current.cloudReady&&window.orbit?.checkLink&&<button type="button" className="text-link net-check" onClick={verifyLink} disabled={checking}>{checking?'Проверяем отправку и получение…':'Проверить связь'}</button>}
    {result&&<p role="status" className={result.ok?'':'text-error'}>{result.message}</p>}
   </div></div>}
  {(!enabled||current.mode==='auto')&&<small>Программа выбирает прямую связь или защищённый сервер. Данные шифруются на ПК. Серверу видны сетевые адреса и объём передачи.</small>}
  {current.mode==='auto'&&current.address&&<div className="join-detail"><ShieldCheck size={18}/><div>
    <b>{current.backupReady?'Резервный узел подключён':'Ожидание резервного узла'}</b>
    <p>{current.backupReady?'Выдайте сотруднику новую ссылку. Если прямой связи нет, версия 1.4.15 попробует узел организации.':
     current.backupError||'Проверьте адрес и доступность узла. Дождитесь подключения перед выдачей новой ссылки.'}</p>
   </div></div>}
  {current.error&&<p className="text-error">{current.error}</p>}
  <details><summary className="text-link" style={{cursor:'pointer'}}>Дополнительные настройки</summary>
   <div className="stack" style={{paddingTop:12}}>
    <Field label="Способ подключения"><select value={mode} onChange={e=>{choose(e.target.value);change(e.target.value===current.mode?current.address:'')}}>
     <option value="auto">Автоматически</option>
     <option value="direct">Напрямую по внешнему адресу</option>
     <option value="relay">Через сервер Iroh Relay</option>
     <option value="test">Проверить на публичных узлах Iroh</option>
    </select></Field>
    {mode==='auto'&&<Field label="Резервный узел Iroh Relay организации" hint="Необязательно. Если сеть сотрудника блокирует UDP, укажите адрес действующего HTTPS-узла. Уже подключённые сотрудники продолжат работать напрямую. Для отключения очистите поле."><input value={address} onChange={e=>change(e.target.value)} placeholder="https://relay.example.org"/></Field>}
    {mode==='direct'&&<Field label="Публичный IPv4 или DNS-имя" hint="Разрешите входящий UDP 47632 и перенаправьте его на этот ПК в роутере. Проверяйте доступ из другой сети."><input value={address} onChange={e=>change(e.target.value)} placeholder="office.example.org"/></Field>}
    {mode==='relay'&&<Field label="Адрес Iroh Relay" hint="Нужен узел Iroh с HTTPS и доступом без API-ключа."><input value={address} onChange={e=>change(e.target.value)} placeholder="https://relay.example.org"/></Field>}
    {mode==='test'&&<p className="note">Только для проверки на вымышленных данных. Общие узлы n0 видят сетевые адреса и объём трафика. Доступность не гарантируется.</p>}
    {enabled&&<small>Смена основного способа подключения отменит выданные ссылки. Снятие галочки прекратит удалённый доступ.</small>}
    {(mode!==current.mode||address!==current.address||current.error)&&<div><Button onClick={()=>apply(mode)} disabled={busy||(['relay','direct'].includes(mode)&&!address.trim())}>Применить</Button></div>}
   </div>
  </details>
 </div>
}
const sections=[['general','Общие',UserRound],['network','Интернет',Wifi],['notifications','Уведомления',Bell],['storage','Хранилище',FolderOpen],['updates','Обновления',RefreshCw]]
function NavigationSound(){
 const [enabled,enable]=useState(()=>localStorage.getItem('eco-navigation')!=='off')
 return <label className="row"><input type="checkbox" checked={enabled} onChange={e=>{
   const on=e.target.checked
   localStorage.setItem('eco-navigation',on?'on':'off');enable(on)
 }}/>Звук при переходе между разделами</label>
}
export function Settings(){
 const {route}=useApp()
 const [section,setSection]=useState(route.section||'general')
 useEffect(()=>{setSection(route.section||'general')},[route])
 const {me,people,info,toast,openProfile,updateInfo}=useApp()
 const [modal,show]=useState(null),[backup,setBackup]=useState(''),[changing,lock]=useState(null)
 const [preference,setPreference]=useState(null)
 const host=info.mode==='host'
 async function run(fn){
  try{await fn()}catch(e){toast(errorText(e),'error')}
 }
 return <div className="page"><PageHeader title="Настройки"/>
 <div className="settings-sections">
 <nav className="eco-tabs" aria-label="Разделы настроек">{sections.map(([key,title,Icon])=>
   <button key={key} type="button" aria-pressed={section===key} onClick={()=>setSection(key)}><Icon size={16}/>{title}</button>)}</nav>
 <div className="stack" key={section}>
 {section==='general'&&<>
  <div className="panel stack"><h3>Личные данные</h3><div className="row"><Avatar user={me} size={44}/><div><b>{me.name}</b><div className="note">{me.position}</div></div></div><div><Button icon={UserRound} variant="secondary" onClick={()=>openProfile(me.id)}>Моя карточка</Button></div></div>
  <div className="panel stack"><h3 className="row"><Clock3 size={18}/>Учёт времени</h3>
   <p className="note">Отсчёт идёт, пока работает программа, в том числе без сети. Сворачивание и закрытие крестиком в трей сохраняют отсчёт. Для перерыва нажмите паузу рядом с таймером. Сон, полный выход и выключение останавливают учёт. Для полного выхода нажмите правой кнопкой на значок у часов → «Выйти из ЭкоВодПроект».</p>
   {!demo&&<label className="row"><input type="checkbox" disabled={changing!==null} checked={changing??!!info.autostart} onChange={e=>{
    const enabled=e.target.checked
    lock(enabled)
    run(async()=>{updateInfo(await window.orbit.autostart(enabled));toast(enabled?'Автозапуск включён':'Автозапуск выключен')}).finally(()=>lock(null))
   }}/>Запускать при входе в Windows</label>}
   {!demo&&<small>При автозапуске отсчёт начинается с запуска ярлыка Windows. Окно откроется примерно через 30 секунд.</small>}
  </div>
 <div className="panel stack"><h3>Интерфейс</h3><NavigationSound/></div></>}
 {section==='network'&&<>
 {demo?<div className="panel stack"><h3>Демонстрационный режим</h3><p className="note">Учебные данные хранятся отдельно. Для подключения по IP, автозапуска и резервных копий установите программу для Windows.</p><Field label="Посмотреть от имени сотрудника"><select value={me.id} onChange={e=>{const id=e.target.value;api('time.stop').finally(()=>{sessionStorage.orbitUser=id;location.reload()})}}>{people.filter(u=>u.status==='active').map(u=><option key={u.id} value={u.id}>{u.name} · {u.position}</option>)}</select></Field></div>:<>
 {host&&info.internet&&<InternetSettings/>}
 {info.sync&&<SyncPanel show={show}/>}
 <div className="panel stack"><h3 className="row"><Server size={18}/>{host?'Основной компьютер':'Сервер организации'}</h3>
 {host&&<p className="note">Адреса для работы в локальной сети указаны ниже. TCP 47631 используйте только внутри доверенной сети. При закрытии окна сервер остаётся в области уведомлений.</p>}
 {info.peer?<p className="note">Через интернет · {info.peer.mode==='direct'?'прямая связь':info.peer.mode==='test'?'тестовые узлы n0':'Iroh Relay'}</p>:(host?info.ips:[info.ip]).map(ip=><div className="row between" key={ip}><strong>{ip}</strong><IconButton icon={Copy} label="Копировать IP" onClick={()=>copy(ip,toast)}/></div>)}
 {host&&!info.ips.length&&<p className="text-error">Нет сетевого адреса. Проверьте подключение к сети.</p>}
 <div><small>Отпечаток сервера SHA-256</small><div className="pin">{info.fingerprint}</div></div>
 <div>{host?<Button variant="secondary" icon={KeyRound} onClick={()=>show('password')}>Изменить пароль</Button>:<Button icon={LogOut} variant="secondary" onClick={()=>show('exit')}>Отключить компьютер</Button>}</div>
 </div>
 </>}</>}
 {section==='notifications'&&<>
 <div className="panel stack"><NavigationSound/><small>В полночь счётчики и список новых событий очищаются. Переписка и сведения о прочтении сохраняются.</small></div>
  {info.notifications&&<div className="panel stack">
    <h3 className="row"><Bell size={18}/>Уведомления на этом компьютере</h3>
    <p className="note">Почта проверяется и в других разделах, и в трее. Уведомления о письмах работают также при открытом окне. Отключение уведомлений не останавливает проверку почты. Остальные уведомления приходят в фоне. После полного выхода проверка и уведомления прекращаются.</p>
    <div className="access-options">{info.notifications.filter(v=>v.key==='updates'?!host:v.key!=='reports'||host).map(({key,title,enabled})=>
      <label className="access-option" key={key}><input type="checkbox" disabled={!!preference} checked={preference?.key===key?preference.on:enabled} onChange={e=>{
        const on=e.target.checked
        setPreference({key,on})
        run(async()=>updateInfo(await window.orbit.notification(key,on))).finally(()=>setPreference(null))
      }}/>{title}</label>)}</div>
    <SoundControls/>
    <div><Button variant="secondary" size="sm" onClick={()=>run(()=>window.orbit.testNotification())}>Проверить уведомления</Button></div>
    <small>Если нужны системные уведомления и режим Windows «Не беспокоить», отключите всплывающие карточки.</small>
  </div>}
 </>}
 {section==='storage'&&<>
  {info.data&&<div className="panel stack"><h3 className="row"><FolderOpen size={18}/>Папка данных</h3>
   <div className="pin data-path">{info.data}</div><p className="note">Выберите локальный диск. ЭкоВодПроект скопирует данные, проверит копию и перезапустится. Прежняя папка сохранится.</p>
   <div className="row wrap"><Button variant="secondary" onClick={()=>run(()=>window.orbit.moveData())}>Изменить папку</Button>
    <Button icon={FolderOpen} variant="secondary" onClick={()=>run(()=>window.orbit.openLogs())}>Открыть журналы ошибок</Button></div>
   <p className="note">Если произошла ошибка, приложите к обращению файл errors.log из папки logs и укажите время сбоя. Файл появится после первой ошибки. Передавать базу и ключи подключения не нужно.</p>
  </div>}
 {host&&<div className="panel stack"><h3>Резервная копия базы</h3><p className="note">Копия содержит персональные данные, отчёты, задачи и переписку. Храните её в защищённом месте.</p>
 <div className="row wrap"><Button icon={HardDriveDownload} onClick={()=>run(async()=>{setBackup(await api('host.backup'));toast('Копия базы создана')})}>Создать копию</Button><Button icon={FolderOpen} variant="secondary" onClick={()=>run(()=>window.orbit.openBackups())}>Открыть папку</Button></div>{backup&&<small>{backup}</small>}</div>}
 {demo&&<p className="panel note">Хранилище доступно в приложении для Windows.</p>}
 </>}
 {section==='updates'&&<><UpdateInfo/>{demo&&<p className="panel note">Обновления доступны в приложении для Windows.</p>}</>}
 </div></div>
 {modal==='conflicts'&&<Conflicts close={()=>show(null)}/>}
 {modal==='password'&&<ChangePassword close={()=>show(null)}/>}
 {modal==='exit'&&<Modal title="Отключить компьютер?" onClose={()=>show(null)} footer={<Button variant="danger" onClick={disconnect}>Отключить</Button>}>Чтобы снова открыть свою карточку, запросите у директора новый код входа.</Modal>}
 </div>
}
