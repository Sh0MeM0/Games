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
export function Connect({info,onReady,problem,pending}){
 const [mode,choose]=useState(info?.ip||info?.invite?'client':'host'),[error,fail]=useState(info?.invite?.error||''),[busy,lock]=useState(false)
 const [reveal,showPassword]=useState(false)
 const [link,setLink]=useState(info?.invite?.link||'')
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
  if(/^orbita:\/\/join\/v2[#/]/i.test(value.trim()))return fill({link:value.trim()})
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
  e.preventDefault();lock(true);fail('')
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
 <p>Подключитесь к команде через интернет. Адрес и ключ основного компьютера уже указаны в ссылке.</p>
 <p className="note">Принимайте приглашения только от своего руководителя. После подключения на этом ПК будут храниться доступные вам данные. Время работы учитывается автоматически.</p>
 <Button type="submit" disabled={busy}>{busy?'Подключение…':'Принять приглашение'}</Button>
 <Button disabled={busy} variant="secondary" onClick={()=>{setLink('');fail('')}}>Ввести другую ссылку</Button>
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
    const title=({'chat.send':'Сообщение в мессенджере','chat.read':'Прочтение','tasks.reschedule':'Перенос сроков','reports.save':'Отчёт за '+p.day,'profile.save':'Моя карточка','tasks.send':'Сообщение','tasks.save':'Задача','tasks.section':'Раздел','tasks.status':'Статус задачи','tasks.archive':'Архив'})[item.action]||'Учёт времени'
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
  {sync.failure&&<p className="note">{sync.failure}</p>}
  <p className="note">Задачи, сообщения, отчёт, ваша карточка и время сохраняются на этом ПК. Когда связь восстановится, ЭкоВодПроект отправит изменения автоматически. Для приглашений, управления правами и встреч нужен сервер.</p>
  {sync.conflicts>0&&<Button variant="secondary" onClick={()=>show('conflicts')}>Проверить изменения · {sync.conflicts}</Button>}
  {info.peer?<small>Защищённое подключение · {info.peer.id}</small>:<Field label="IP или DNS-имя того же сервера"><input value={host} onChange={e=>set(e.target.value)}/></Field>}
  <div><Button disabled={busy||!host.trim()} onClick={()=>run(host.trim()!==info.ip)}>{busy?'Подключение…':host.trim()!==info.ip?'Проверить и сменить адрес':'Синхронизировать сейчас'}</Button></div>
 </div>
}
function InternetSettings(){
 const {info,updateInfo,toast}=useApp()
 const current=info.internet
 const [mode,choose]=useState(current.mode),[address,change]=useState(current.address||''),[busy,lock]=useState(false)
 useEffect(()=>{
  if(!['relay','test'].includes(current.mode)||current.ready)return
  const timer=setInterval(()=>window.orbit.status().then(updateInfo).catch(()=>{}),2500)
  return ()=>clearInterval(timer)
 },[current.mode,current.ready,updateInfo])
 const changed=mode!==current.mode||address!==current.address
 const ready=current.ready&&current.mode!=='off'
 async function apply(){
  lock(true)
  try{
   const next=await window.orbit.configure({mode,address})
   updateInfo(next);change(next.internet.address)
   toast(mode==='off'?'Интернет-подключение выключено':'Настройки подключения сохранены')
  }catch(e){toast(errorText(e),'error')}finally{lock(false)}
 }
 return <div className="panel stack">
  <div className="row between wrap"><h3 className="row"><Wifi size={18}/>Доступ через интернет</h3>
   <Badge tone={ready?'green':current.mode==='off'?'gray':'orange'}>{ready?current.mode==='direct'?'Порт открыт на ПК':'Соединение установлено':current.mode==='off'?'Выключен':'Ожидание сети'}</Badge>
  </div>
  <p className="note">Сотрудникам достаточно приложения «ЭкоВодПроект» и персональной ссылки. Подключение зашифровано. VPN на рабочих местах не нужен.</p>
  <Field label="Способ подключения"><select value={mode} onChange={e=>{choose(e.target.value);change(e.target.value===current.mode?current.address:'')}}>
   <option value="off">Только локальная сеть</option>
   <option value="direct">Напрямую по внешнему адресу</option>
   <option value="relay">Через сервер Iroh Relay</option>
   <option value="test">Проверить на публичных узлах Iroh</option>
  </select></Field>
  {mode==='direct'&&<Field label="Публичный IPv4 или DNS-имя" hint="Разрешите входящий UDP 47632 и перенаправьте его на этот ПК в роутере. Проверяйте доступ из другой сети."><input value={address} onChange={e=>change(e.target.value)} placeholder="office.example.org"/></Field>}
  {mode==='relay'&&<Field label="Адрес Iroh Relay" hint="Подходит при отсутствии публичного IP. Нужен ваш или предоставленный организацией узел Iroh с HTTPS и доступом без API-ключа."><input value={address} onChange={e=>change(e.target.value)} placeholder="https://relay.example.org"/></Field>}
  {mode==='test'&&<p className="note">Только для проверки на вымышленных данных. Общие узлы n0 видят сетевые адреса и объём трафика. Доступность не гарантируется.</p>}
  {current.error&&<p className="text-error">{current.error}</p>}
  {changed&&current.mode!=='off'&&<small>Выданные интернет-ссылки перестанут действовать. При смене адреса или способа подключения может потребоваться новая ссылка для каждого удалённого сотрудника.</small>}
  {changed||current.error?<div><Button onClick={apply} disabled={busy||(['relay','direct'].includes(mode)&&!address.trim())}>{busy?'Сохранение…':mode==='off'?'Отключить доступ':'Применить'}</Button></div>:
   ready?<p className="note">Откройте «Сотрудники» → «Пригласить». Выберите «Копировать интернет-ссылку» и передайте её лично сотруднику.</p>:
    mode!=='off'&&<p className="note">ЭкоВодПроект ждёт соединения с узлом. Проверьте адрес и исходящий доступ по HTTPS.</p>}
 </div>
}
export function Settings(){
 const {me,people,info,toast,openProfile,updateInfo}=useApp()
 const [modal,show]=useState(null),[backup,setBackup]=useState(''),[changing,lock]=useState(null)
 const [preference,setPreference]=useState(null)
 const host=info.mode==='host'
 async function run(fn){
  try{await fn()}catch(e){toast(errorText(e),'error')}
 }
 return <div className="page"><PageHeader title="Настройки"/>
 <div className="settings-grid"><div className="stack">
  <div className="panel stack"><h3>Личные данные</h3><div className="row"><Avatar user={me} size={44}/><div><b>{me.name}</b><div className="note">{me.position}</div></div></div><div><Button icon={UserRound} variant="secondary" onClick={()=>openProfile(me.id)}>Моя карточка</Button></div></div>
  <div className="panel stack"><h3 className="row"><Clock3 size={18}/>Учёт времени</h3>
   <p className="note">Отсчёт начинается, когда открывается приложение. Для перерыва нажмите паузу рядом с таймером. Кнопка «Свернуть» оставляет окно на панели задач и сохраняет отсчёт. Крестик останавливает отсчёт и прячет окно в трей. Синхронизация продолжается. Для полного выхода нажмите правой кнопкой на значок у часов → «Выйти из ЭкоВодПроект».</p>
   {!demo&&<label className="row"><input type="checkbox" disabled={changing!==null} checked={changing??!!info.autostart} onChange={e=>{
    const enabled=e.target.checked
    lock(enabled)
    run(async()=>{updateInfo(await window.orbit.autostart(enabled));toast(enabled?'Автозапуск включён':'Автозапуск выключен')}).finally(()=>lock(null))
   }}/>Запускать при входе в Windows</label>}
   {!demo&&<small>Автозапуск через 30 секунд после входа. Вручную можно открыть программу сразу.</small>}
  </div>
  {info.notifications&&<div className="panel stack">
    <h3 className="row"><Bell size={18}/>Уведомления Windows</h3>
    <p className="note">Почта проверяется и в других разделах, и в трее. Уведомления о письмах работают также при открытом окне. Отключение уведомлений не останавливает проверку почты. Остальные уведомления приходят в фоне. После полного выхода проверка и уведомления прекращаются.</p>
    <div className="access-options">{info.notifications.filter(v=>v.key!=='reports'||host).map(({key,title,enabled})=>
      <label className="access-option" key={key}><input type="checkbox" disabled={!!preference} checked={preference?.key===key?preference.on:enabled} onChange={e=>{
        const on=e.target.checked
        setPreference({key,on})
        run(async()=>updateInfo(await window.orbit.notification(key,on))).finally(()=>setPreference(null))
      }}/>{title}</label>)}</div>
    <div><Button variant="secondary" size="sm" onClick={()=>run(()=>window.orbit.testNotification())}>Проверить уведомления</Button></div>
    <small>Если уведомления не появляются, проверьте разрешения Windows и режим «Не беспокоить».</small>
  </div>}
  <UpdateInfo/>
  {info.data&&<div className="panel stack"><h3 className="row"><FolderOpen size={18}/>Папка данных</h3>
   <div className="pin data-path">{info.data}</div><p className="note">Выберите локальный диск. ЭкоВодПроект скопирует данные, проверит копию и перезапустится. Прежняя папка сохранится.</p>
   <div className="row wrap"><Button variant="secondary" onClick={()=>run(()=>window.orbit.moveData())}>Изменить папку</Button>
    <Button icon={FolderOpen} variant="secondary" onClick={()=>run(()=>window.orbit.openLogs())}>Открыть журналы ошибок</Button></div>
   <p className="note">Если произошла ошибка, приложите к обращению файл errors.log из папки logs и укажите время сбоя. Файл появится после первой ошибки. Передавать базу и ключи подключения не нужно.</p>
  </div>}
 </div>
 <div className="stack">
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
 {host&&<div className="panel stack"><h3>Резервная копия базы</h3><p className="note">Копия содержит персональные данные, отчёты, задачи и переписку. Храните её в защищённом месте.</p>
 <div className="row wrap"><Button icon={HardDriveDownload} onClick={()=>run(async()=>{setBackup(await api('host.backup'));toast('Копия базы создана')})}>Создать копию</Button><Button icon={FolderOpen} variant="secondary" onClick={()=>run(()=>window.orbit.openBackups())}>Открыть папку</Button></div>{backup&&<small>{backup}</small>}</div>}
 </>}</div></div>
 {modal==='conflicts'&&<Conflicts close={()=>show(null)}/>}
 {modal==='password'&&<ChangePassword close={()=>show(null)}/>}
 {modal==='exit'&&<Modal title="Отключить компьютер?" onClose={()=>show(null)} footer={<Button variant="danger" onClick={disconnect}>Отключить</Button>}>Чтобы снова открыть свою карточку, запросите у директора новый код входа.</Modal>}
 </div>
}
