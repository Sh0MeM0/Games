import {InvitationNumber} from './Invitation'
import {canReport} from './Reports'
import React,{useState} from 'react'
import AvatarPicker from './AvatarPicker'
import Access,{accessLabel,Positions} from "./Access"
import {ShieldCheck,Building2,Plus,Users,ChevronRight,Pencil,Trash2,UserPlus,Archive,KeyRound,Search,Copy,FileText,Clock3,FolderOpen,UserRoundCheck} from 'lucide-react'
import {api,useApp,Avatar,Badge,Modal,PageHeader,Empty,Field,Button,IconButton,fmtDate,shortDate,copy,demo} from './ui'
import './Team.css'
import {DateField} from './DateField'

function Position({data,set,locked=false}){
 const {positions=[],people}=useApp()
 const names=[...new Set([...positions.map(p=>p.name),...people.filter(x=>x.status==='active').map(x=>x.position).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,'ru'))
 return <Field label="Должность"><input aria-label="Должность" placeholder="Введите или выберите" list="job-titles" value={data.position||''} maxLength={100} disabled={locked} onChange={e=>set({...data,position:e.target.value})}/>
  <datalist id="job-titles">{names.map(name=><option key={name} value={name}/>)}</datalist></Field>
}
function Birthday({data,set}){
 const full=data.birthday?.length===10
 return <div className="birthday-input">
  <Field label="Дата рождения" hint="Без года достаточно ДД.ММ. Скрытый год виден вам и директору."><DateField label="Дата рождения" partial value={data.birthday||''} onChange={e=>set({...data,birthday:e.target.value,showBirthYear:e.target.value.length===10&&!!data.showBirthYear})}/></Field>
  <label className="row"><input type="checkbox" disabled={!full} checked={!!(full&&data.showBirthYear)} onChange={e=>set({...data,showBirthYear:e.target.checked})}/>Показывать год рождения всем</label>
 </div>
}
function Department({value,onChange}){
 const {departments,me}=useApp()
 if(me.access?.scope==='department')return <Field label="Отдел" hint="Можно назначать сотрудников только в свой отдел"><input disabled value={departments.find(d=>d.id===me.departmentId)?.name||'Отдел не назначен'}/></Field>
 return <Field label="Отдел"><select value={value||''} onChange={e=>onChange(Number(e.target.value)||null)}><option value="">Без отдела</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
}
export function Profile({id,onClose}){
 const {people,me,departments,refresh,toast,navigate,info}=useApp()
 const original=people.find(u=>u.id===id)
 const [v,set]=useState({...original,...(id===me.id&&original?.name==='Новый сотрудник'?{name:''}:{})})
 const snapshot=React.useRef(original).current
 const [code,setCode]=useState(''),[page,show]=useState('main'),[error,fail]=useState(''),[busy,lock]=useState(false)
 const self=id===me.id,admin=me.role==='admin',active=v.status==='active',archived=v.status==='archived',pending=v.status==='pending',invited=v.status==='invited',editable=(admin||self)&&active||admin&&invited
 const rights=me.access||{},limited=rights.scope==='department'
 const delegate=rights.manageRights&&active&&!self&&v.role==='employee'&&(admin||!original?.access?.manageRights)
 const assign=!admin&&rights.assign&&active&&!self&&v.role==='employee'&&!original?.protectedAccount&&(!limited||me.departmentId&&!original?.departmentId)
 const destination=limited?me.departmentId:v.departmentId
 const approve=pending&&rights.invite&&rights.assign&&(!limited||!!me.departmentId)
 const edit=key=>({value:v[key]||'',onChange:e=>set({...v,[key]:e.target.value})})
 const act=async(action,status)=>{
  if(busy)return
  try{
   lock(true);fail('')
   const result=await api(action,action==='profile.save'?v:{id,status,departmentId:destination,previous:snapshot?.departmentId})
   await refresh()
   if(result?.code){
     if(result.id!==id)throw Error('Карточка изменилась. Откройте её заново.')
     setCode(result)
   }
   else {toast(status==='archived'?'Карточка и отчёты перенесены в архив':status==='active'?'Подключение подтверждено':status==='delete'?'Заявка удалена':'Данные сохранены');onClose()}
  }catch(e){fail(e.message)}finally{lock(false)}
 }
 if(code)return <InviteCode code={code} name={v.name} onClose={onClose}/>
 if(!original||original.status!==v.status||original.departmentId!==snapshot?.departmentId||JSON.stringify(original.access)!==JSON.stringify(snapshot?.access))return <Modal title="Карточка изменилась" onClose={onClose} footer={<Button onClick={onClose}>Закрыть</Button>}>Данные сотрудника обновились. Откройте карточку заново.</Modal>
 if(page==='access')return <Access person={snapshot} onClose={onClose} onBack={()=>show('main')}/>
 if(page!=='main')return <Modal title={page==='archived'?'Перенести в архив?':'Отменить подключение?'} onClose={()=>show('main')} footer={<><Button variant="secondary" onClick={()=>show('main')}>Назад</Button><Button disabled={busy} variant="danger" onClick={()=>act('people.status',page)}>{page==='archived'?'Перенести в архив':'Удалить'}</Button></>}>
  <p>{v.name} {page==='archived'?'потеряет доступ. Отчёты и история рабочего времени останутся в архиве. Назначенные задачи сохраните за сотрудником или передайте другому исполнителю в разделе задач.':'не сможет подключиться по этой заявке.'}</p>{error&&<p className="text-error">{error}</p>}</Modal>
 return <Modal title={self?'Моя карточка':archived?'Архивная карточка':pending?'Заявка на подключение':invited?'Приглашение':'Карточка сотрудника'} onClose={onClose} width={570} footer={<>
  <Button variant="secondary" onClick={onClose}>{editable?'Отмена':'Закрыть'}</Button>
  {editable&&<Button disabled={busy} type="submit" form="save-profile">Сохранить</Button>}
  {assign&&<Button disabled={busy||destination===original.departmentId} onClick={()=>act("people.assign")}>{limited?"В свой отдел":"Сохранить отдел"}</Button>}
  {(approve||admin&&archived)&&<Button disabled={busy} onClick={()=>act('people.status','active')}>{pending?'Подтвердить':'Восстановить и выдать код'}</Button>}
  {rights.invite&&invited&&(admin||!v.positionId)&&<Button disabled={busy} onClick={()=>{if(JSON.stringify(snapshot)!==JSON.stringify(v))fail('Сначала сохраните изменения и заново откройте карточку.');else act('people.code')}}>Выдать ссылку</Button>}</>}>
  <form className="stack" id="save-profile" onSubmit={e=>{e.preventDefault();if(editable)act('profile.save')}}>
   <div className="row wrap"><Avatar user={v} size={52}/><div style={{minWidth:0,overflowWrap:"anywhere"}}><h3>{v.name}</h3><span className="note">{v.position||'Должность не указана'}{archived&&' · В архиве с '+fmtDate(v.archivedAt)}</span></div>
    {delegate&&<Button style={{marginLeft:'auto',flexShrink:0}} variant="secondary" size="sm" icon={ShieldCheck} onClick={()=>{if(JSON.stringify(snapshot)!==JSON.stringify(v))fail("Сначала сохраните изменения в карточке. Затем снова откройте её для настройки прав.");else show('access')}}>Права доступа</Button>}</div>
   {active&&v.role==='employee'&&(delegate||self||rights.manageRights)&&<div className="note">Набор прав · {accessLabel(original.access)}</div>}
   {pending&&<p className="note">Сверьте имя с сотрудником. При повторном входе попросите директора выдать код из действующей карточки.</p>}
   {editable?<><AvatarPicker data={v} set={set} lock={lock}/><Field label="Имя и фамилия"><input {...edit('name')} maxLength={100} required/></Field>
    <div className="two-cols"><Position data={v} set={set} locked={!admin&&!!v.positionId}/><Field label="В должности с"><DateField label="В должности с" {...edit('started')}/></Field>
    <Birthday data={v} set={set}/>
    {admin?<Department value={v.departmentId} onChange={departmentId=>set({...v,departmentId})}/>:<Field label="Отдел"><input disabled value={departments.find(d=>d.id===v.departmentId)?.name||v.departmentName||(v.departmentId?'Обновите справочник':'Без отдела')}/></Field>}
    {admin&&!self&&v.position?.trim()&&<div className="job-hint">
      {v.position!==original.position?<small>Сохранение назначит права выбранной должности вместо личных прав. Новая должность получит обычные права.</small>:
      !v.positionId?<label className="row"><input type="checkbox" checked={!!v.confirmPosition} onChange={e=>set({...v,confirmPosition:e.target.checked})}/>Подтвердить должность и назначить её права</label>:
      <small>{v.personalRights?'Действуют личные права.':'Действуют права должности.'} {v.canReschedule?'Можно переносить сроки.':'Перенос сроков запрещён.'}</small>}
    </div>}
    <Field label="Телефон"><input {...edit('phone')} type="tel" maxLength={40}/></Field><Field label="Электронная почта"><input type="email" {...edit('email')} maxLength={160}/></Field></div></>:
    <>{(approve||admin&&archived||assign)?<Department value={v.departmentId} onChange={departmentId=>set({...v,departmentId})}/>:<p>{departments.find(d=>d.id===v.departmentId)?.name||v.departmentName||(v.departmentId?'Обновите справочник':'Без отдела')}</p>}
    {(active||archived)&&<div className="two-cols">{[['В должности с',fmtDate(v.started)],['День рождения',v.birthday?(v.birthday.length===10?fmtDate(v.birthday):shortDate('2000-'+v.birthday.slice(-5))):'—'],['Телефон',v.phone],['Электронная почта',v.email]].map(([label,value])=><div key={label} style={{overflowWrap:'anywhere'}}><small>{label}</small><div>{value||'—'}</div></div>)}</div>}</>}
   {canReport(me,v)&&(active||archived)&&<div className="row wrap"><Button size="sm" variant="secondary" icon={FileText} onClick={()=>navigate('reports',{userId:id})}>Отчёты</Button><Button variant="secondary" size="sm" icon={Clock3} onClick={()=>navigate('time',{userId:id})}>Рабочее время</Button></div>}
   {!self&&(admin&&active||rights.manageRights&&pending||invited&&rights.invite)&&<div className="team-admin row wrap between">
    {active?<><button type="button" className="text-link" onClick={()=>act('people.code')}><KeyRound size={15}/> Код для нового входа</button><button type="button" className="text-link text-error" style={{color:'var(--danger)'}} onClick={()=>show('archived')}><Archive size={15}/> Уволить</button></>:<button type="button" className="text-link" style={{color:'var(--danger)'}} onClick={()=>show('delete')}>{invited?'Отозвать приглашение':'Отклонить заявку'}</button>}</div>}
   {error&&<p className="text-error">{error}</p>}
  </form>
 </Modal>
}
function InviteCode({code:result,name,onClose}){
 const {code,link:onlineLink}=result
 const [copied,mark]=useState('')
 const automatic=onlineLink?.startsWith('orbita://join/v3/')
 const recipient=name?.trim()||'Новый сотрудник'
 async function copyRemote(){
   try{
    if(window.orbit?.copyInvitation)await window.orbit.copyInvitation(onlineLink)
    else await navigator.clipboard.writeText(onlineLink)
    mark(onlineLink)
    toast('Ссылка скопирована · '+recipient)
   }catch{mark('');toast('Не удалось проверить копирование. Сохраните приглашение в файл.','error')}
 }
 const [local,setLocal]=useState(!onlineLink)
 const {info,toast}=useApp()
 const addresses=info.ips?.length?info.ips:[info.ip].filter(Boolean)
 const [address,change]=useState(addresses.find(a=>/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a))||addresses[0]||'')
 const link='orbita://join?host='+encodeURIComponent(address.trim())+'&code='+code
 return <Modal title={local?'Код подключения':'Приглашение через интернет'}  onClose={onClose} footer={<Button onClick={onClose}>Готово</Button>}><div className="stack">
  <div className="row between wrap invite-owner"><h3>{recipient}</h3><span className="note">Карточка № {result.id}</span></div>
  {onlineLink&&!info.peer&&<div className="join-tabs row"><button type="button" aria-pressed={!local} onClick={()=>setLocal(false)}>Через интернет</button><button type="button" aria-pressed={local} onClick={()=>setLocal(true)}>В локальной сети</button></div>}
  {onlineLink&&!local?<><div className="join-detail"><div>
    <InvitationNumber link={onlineLink}/>
    <p>Один вход в эту карточку в течение 24 часов. Сверьте номер приглашения с сотрудником перед входом.</p></div></div>
    <div><textarea className="join-url" rows={4} spellCheck={false} aria-label="Интернет-ссылка" value={onlineLink} readOnly onClick={e=>e.target.select()}/>
    <small className="note">{automatic?info.internet?.cloudReady===false?'Ссылка содержит резервный адрес. Дождитесь статуса «Резервная связь готова» в настройках.':'Прямая и резервная связь · Рекомендуем версию 1.4.19':'Ссылка личная. Сверьте номер приглашения перед отправкой.'}</small></div>
    <Button icon={Copy} onClick={copyRemote}>{copied===onlineLink?'Скопировано · Копировать ещё раз':'Копировать интернет-ссылку'}</Button>
    <Button variant="secondary" icon={FileText} onClick={()=>window.orbit.saveInvitation(onlineLink,recipient).then(file=>file&&toast('Сохранён файл «'+file+'»')).catch(()=>toast('Не удалось сохранить приглашение','error'))}>Сохранить приглашение в файл</Button>
    <p className="note">Отправьте ссылку или файл только этому сотруднику. Повторная выдача отменяет его предыдущую ссылку. Вход на новом ПК отключит прежнее устройство этой карточки.</p>
   </>:<>
  {!onlineLink&&info.internet&&<p className="note">{info.internet.mode==='off'?'Для другого города включите «Доступ через интернет» в настройках и выдайте новую ссылку.':'Дождитесь готовности в настройках интернета и выдайте ссылку повторно. Локальный адрес для подключения из другого города не подходит.'}</p>}
  {!demo&&!info.peer&&<>
    <Field label="Адрес основного ПК" hint="Для компьютеров в одной локальной сети.">
      <input list="invite-addresses" value={address} onChange={e=>change(e.target.value)}/>
    </Field>
    <datalist id="invite-addresses">{addresses.map(a=><option key={a} value={a}/>)}</datalist>
    {addresses.length>1&&<div className="row wrap">{addresses.map(a=><Button variant="secondary" size="sm" key={a} onClick={()=>change(a)}>{a}</Button>)}</div>}
    <div className="pin">{address?link:'Укажите адрес'}</div>
    <Button icon={Copy} disabled={!address.trim()} onClick={()=>copy(link,toast)}>Копировать ссылку приглашения</Button>
  </>}
  <div className="team-code row between"><strong>{code}</strong><IconButton label="Копировать код" icon={Copy} onClick={()=>copy(code,toast)}/></div>
  <p>Передайте ссылку или код сотруднику, а пароль — отдельно. Ссылка и код действуют один раз в течение 24 часов.</p>
  <p className="note">Установите ЭкоВодПроект на втором ПК и откройте ссылку. Её также можно вставить в поле адреса. Повторный вход отключит предыдущее устройство этой карточки.</p>
  {demo&&<Badge tone="orange">Учебные данные · Подключение только в приложении</Badge>}
  </>}
 </div></Modal>
}
function Editor({mode,initial,onClose,done}){
 const invite=mode==='invite'
 const {me}=useApp()
 const [name,set]=useState(initial.name||''),[departmentId,dept]=useState(me.access?.scope==='department'?me.departmentId:initial.departmentId||null),[code,show]=useState(''),[error,fail]=useState(''),[busy,lock]=useState(false)
 const {refresh,toast}=useApp()
 const remove=mode==='remove'
 const [prepare,prepareCard]=useState(false),[extra,details]=useState({})
 const bind=k=>({value:extra[k]||'',onChange:e=>details({...extra,[k]:e.target.value})})
 async function submit(e){
  e.preventDefault();lock(true)
  const later=prepare&&e.nativeEvent.submitter?.value==='later'
  try{
   const result=await api(invite?'people.invite':remove?'department.delete':'department.save',{id:initial.id,name,departmentId,...(prepare?{prepare,later,...extra}:{})})
   await refresh()
   if(later){toast('Карточка сохранена в «Подключениях»');done('invite');onClose()}
   else if(invite)show(result)
   else{toast(remove?'Отдел удалён':'Отдел сохранён');done(remove?null:result?.id||initial.id);onClose()}
  }catch(e){fail(e.message)}finally{lock(false)}
 }
 if(code)return <InviteCode code={code} name={name} onClose={onClose}/>
 return <Modal width={prepare?600:520} onClose={onClose} title={invite?'Пригласить сотрудника':remove?'Удалить отдел?':initial.id?'Изменить отдел':'Новый отдел'} footer={<><Button variant="secondary" onClick={onClose}>Отмена</Button>{prepare&&<Button type="submit" form="team-add" value="later" variant="secondary" disabled={busy}>Сохранить без ссылки</Button>}<Button type="submit" form="team-add" disabled={busy} variant={remove?'danger':'primary'}>{invite?'Создать приглашение':remove?'Удалить':'Сохранить'}</Button></>}><form id="team-add" className="stack" onSubmit={submit}>
  {remove?<p>Отдел «{initial.name}» будет удалён. Сотрудники останутся в списке без отдела, отчёты сохранятся.</p>:<Field label={invite?'Имя и фамилия':'Название отдела'}><input autoFocus required={!invite||prepare} placeholder={invite&&!prepare?'Сотрудник может указать имя сам':''} value={name} maxLength={90} onChange={e=>set(e.target.value)}/></Field>}
  {invite&&<><Department value={departmentId} onChange={dept}/> {me.role==='admin'&&<label className="row"><input type="checkbox" checked={prepare} onChange={e=>prepareCard(e.target.checked)}/>Заполнить карточку заранее</label>}
  {prepare&&<AvatarPicker data={extra} set={details} lock={lock}/>}
  {prepare?<div className="two-cols">
    <Position data={extra} set={details}/>
    <Field label="В должности с"><DateField label="В должности с" {...bind('started')}/></Field>
    <Birthday data={extra} set={details}/>
    <Field label="Телефон"><input {...bind('phone')} type="tel" maxLength={40}/></Field>
    <Field label="Электронная почта"><input type="email" {...bind('email')} maxLength={160}/></Field>
  <small className="job-hint">Права выбранной должности будут назначены сотруднику при подключении.</small></div>:<p className="note">Вы получите одноразовую ссылку. Сотрудник заполнит свою карточку после подключения.</p>}</>}
  {error&&<p className="text-error">{error}</p>}
 </form></Modal>
}
const words=str=>str.toLowerCase().replaceAll('ё','е').match(/[\p{L}\d]+/gu)||[]
function tags(value){
 const tokens=words(value)
 return [...tokens,tokens.map(t=>t[0]).join('')].join(' ')
}
export default function Team(){
 const {people,me,departments,openProfile,route,navigate}=useApp()
 const [filter,choose]=useState(route.filter||null),[query,search]=useState(''),[modal,edit]=useState(route.invite?{mode:"invite"}:null)
 const admin=me.role==='admin',dept=departments.find(d=>d.id===filter)
 const manage=me.access?.manageRights,invite=me.access?.invite&&(me.access.scope!=='department'||!!me.departmentId)
 const [limit,more]=useState(50)
 const counts=React.useMemo(()=>{
  const counts=new Map()
  const add=key=>counts.set(key,(counts.get(key)||0)+1)
  for(const person of people){
   if(person.status==='active'){add(null);add(person.departmentId||'none')}
   else add(person.status==='archived'?'archive':'invite')
  }
  return counts
 },[people])
 const deptNames=React.useMemo(()=>new Map(departments.map(d=>[d.id,d.name])),[departments])
 const index=React.useMemo(()=>{
  const teams=new Map(departments.map(d=>[d.id,tags(d.name)]))
  return people.map(v=>tags(v.name)+' '+tags(v.position||'')+' '+(teams.get(v.departmentId)||tags(v.departmentName||'')||(v.departmentId?'':'без отдела')))
 },[people,departments])
 const rows=React.useMemo(()=>{
  const terms=words(query).map(s=>s.length>=6?s.replace(/(иями|ами|ого|ия|ии|ию|ие|ая|ой|ый|ые|ов|ам|ах)$/,''):s)
  return people.filter((v,i)=>(filter==='archive'?v.status==='archived':filter==='invite'?['invited','pending'].includes(v.status):
    (v.status==='active'&&(!filter||(filter==='none'?!v.departmentId:v.departmentId===filter))||!filter&&terms.length&&invite&&['invited','pending'].includes(v.status)))&&terms.every(word=>index[i].includes(word)))
 },[people,index,filter,query,invite])
 React.useEffect(()=>more(50),[filter,query])
 const tab=(id,name,Icon=Building2)=><button key={id||'any'} className={'row '+(filter===id?'selected':'')} onClick={()=>{choose(id);search('')}}><Icon size={17}/><span className="clamp">{name}</span><small>{counts.get(id)||0}</small></button>
 return <div className="page"><PageHeader title="Сотрудники" actions={<>{admin&&<Button variant="secondary" icon={ShieldCheck} onClick={()=>edit({mode:'rights'})}>Права</Button>}{manage&&<Button variant="secondary" icon={Plus} onClick={()=>edit({mode:'dept'})}>Новый отдел</Button>}{invite&&<Button icon={UserPlus} onClick={()=>edit({mode:'invite',departmentId:dept?.id})}>Пригласить</Button>}</>}/>
  <div className="team-layout"><div className="panel team-menu">
   {tab(null,'Все сотрудники',Users)}
   {invite&&tab('invite','Подключения',UserRoundCheck)}
   <h4>Отделы</h4>
   {departments.map(d=>tab(d.id,d.name))}
   {tab('none','Без отдела')}
   {admin&&<><hr/>{tab('archive','Архив',Archive)}</>}
  </div>
  <div className={"panel team-rows "+(filter==="invite"||query.trim()&&invite?"team-invites":"")}>
   <div className="row between wrap team-tools">
    <div className="row"><h3>{dept?.name||({invite:'Подключения',archive:'Архив',none:'Без отдела'}[filter]||'Все сотрудники')}</h3>
     {dept&&manage&&<><IconButton label="Переименовать" icon={Pencil} onClick={()=>edit({mode:'dept',...dept})}/>{admin&&<IconButton label="Удалить отдел" icon={Trash2} onClick={()=>edit({mode:'remove',...dept})}/>}</>}
    </div>
    <div className="team-search"><Search size={16}/><input type="search" aria-label="Поиск по имени, должности или отделу" placeholder="Найти сотрудника, должность или отдел" maxLength={120} value={query} onChange={e=>search(e.target.value)}/>{query.trim()&&<small aria-live="polite">Найдено · {rows.length}</small>}</div>
   </div>
   {!!rows.length&&<div className="team-grid team-head"><span>Сотрудник</span><span>Должность</span><span>Отдел</span></div>}
   {rows.slice(0,limit).map(v=><div key={v.id} className="team-person team-grid">
    <button className="row" title={v.name} onClick={()=>openProfile(v.id)}><Avatar user={v} size={29}/><b className="clamp">{v.name}</b></button>
    <span className="note clamp team-job" title={v.position}>{v.position||'Должность не указана'}</span>
    <span className="note clamp team-dept" title={deptNames.get(v.departmentId)||v.departmentName}>{deptNames.get(v.departmentId)||v.departmentName||(v.departmentId?'Уточняется':'Без отдела')}</span>
    <div className="team-actions">
    {v.status==='active'||v.status==='archived'?canReport(me,v)?<IconButton icon={FolderOpen} label={'Отчёты · '+v.name} onClick={()=>navigate('reports',{userId:v.id})}/>:null:<button onClick={()=>openProfile(v.id)}><Badge tone={v.status==='pending'?'orange':'blue'}>{v.status==='pending'?'Новая заявка':'Приглашён'}</Badge></button>}
    </div><IconButton icon={ChevronRight} label={'Карточка · '+v.name} onClick={()=>openProfile(v.id)}/>
   </div>)}
   {rows.length>limit&&<div className="team-more"><Button variant="ghost" onClick={()=>more(n=>n+50)}>Показать ещё · {limit} из {rows.length}</Button></div>}
   {!rows.length&&<Empty icon={filter==='archive'?Archive:Users} title={query?'Никого не нашли':filter==='invite'?'Новых заявок нет':filter==='archive'?'Архив пуст':'Здесь пока нет сотрудников'} text={filter==='invite'?'Здесь появятся приглашения и запросы с других компьютеров.':filter==='archive'?'После увольнения здесь останутся карточки сотрудников и их отчёты.':null}/>}
  </div></div>
  {modal?.mode==='rights'&&admin?<Positions onClose={()=>edit(null)}/>:modal&&(modal.mode==="invite"?invite:manage)&&<Editor mode={modal.mode} initial={modal} done={choose} onClose={()=>edit(null)}/>}
 </div>
}
