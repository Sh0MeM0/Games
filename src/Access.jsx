import React,{useState} from 'react'
import {AlertCircle,ArrowLeft,Check,ShieldCheck} from 'lucide-react'
import {api,useApp,Avatar,Modal,Field,Button} from './ui'
import './Access.css'

const basic={manageRights:false,invite:false,assign:false,createTasks:false,scope:'all',reports:'own',editAll:false}
const project={...basic,invite:true,createTasks:true}
const deputy={...project,assign:true}
const manager={...deputy,manageRights:true,reports:'all',editAll:true}
function ReportScope({value,disabled,onChange}){
  return <Field label="Просмотр отчётов и рабочего времени">
    <select value={value||'own'} disabled={disabled} onChange={e=>onChange(e.target.value)}>
      <option value="own">Только свои</option>
      <option value="department">Свой отдел</option>
      <option value="all">Все отделы</option>
    </select>
  </Field>
}
const presets=[
  {label:'Обычный сотрудник',value:basic},
  {label:'ГИП',value:project},
  {label:'Начальник отдела',value:{...deputy,scope:'department',reports:'department'}},
  {label:'Заместитель директора',value:deputy},
  {label:'Администратор',value:manager}
]
const custom='Свои настройки'
const keys=[...Object.keys(basic),'transfer']
function normalize(value){
  if(value?.manageRights)return manager
  const extra={}
  for(const key of ['viewAll','reschedule','transfer'])if(typeof value?.[key]==='boolean')extra[key]=value[key]
  return {...extra,manageRights:false,invite:!!value?.invite,assign:!!value?.assign,
    createTasks:!!value?.createTasks,editAll:!!value?.editAll,reports:value?.reports||'own',scope:value?.scope==='department'?'department':'all'}
}
export function accessLabel(access){
  const current=normalize(access)
  return presets.find(p=>keys.every(k=>p.value[k]===current[k]))?.label||custom
}

export default function Access({person,onClose,onBack}){
  const {me,departments,refresh,toast}=useApp()
  const [rights,setRights]=useState(()=>normalize(person.access))
  const [inherit,usePosition]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const director=me.role==='admin'
  const locked=person.role==='admin'||(!director&&(person.access?.manageRights||!me.access?.manageRights))
  const admin=rights.manageRights
  const label=accessLabel(rights)
  const department=departments?.find(d=>d.id===person.departmentId)
  const update=value=>{setRights(normalize(value));setError('')}
  const check=(key,text)=><label className="access-option">
    <input type="checkbox" checked={key==='viewAll'?!!(admin||rights.editAll||(rights.viewAll??person.viewAll)):key==='reschedule'?!!(admin||(rights.reschedule??person.canReschedule)):!!(admin||rights[key])} disabled={busy||locked||(key==='manageRights'?!director:admin)||(key==='viewAll'&&rights.editAll)}
      onChange={e=>update({...rights,[key]:e.target.checked})}/>
    <span>{text}</span>
  </label>

  async function save(){
    if(busy||locked||(!director&&admin))return
    setBusy(true);setError('')
    try{
      await api('people.access',{id:person.id,access:normalize(rights),previous:person.access,inherit})
      await refresh()
      toast('Права сотрудника сохранены')
      onClose()
    }catch(e){setError(e.message)}
    finally{setBusy(false)}
  }
  return <Modal title="Права доступа" width={560} onClose={()=>{if(!busy)onClose()}} footer={<>
    <Button variant="secondary" icon={onBack?ArrowLeft:undefined} disabled={busy} onClick={onBack||onClose}>{onBack?'Назад':'Отмена'}</Button>
    <Button icon={Check} disabled={busy||locked} onClick={save}>{busy?'Сохранение…':'Сохранить права'}</Button>
  </>}>
    <div className="access-editor">
      <div className="row">
        <Avatar user={person} size={42}/>
        <div><h3>{person.name}</h3><small>{person.position||'Должность не указана'} · {department?.name||'Без отдела'}</small></div>
      </div>
      {director&&person.positionId&&<label className="row"><input type="checkbox" checked={inherit} onChange={e=>usePosition(e.target.checked)}/>Использовать права должности вместо личных</label>}
      {!inherit&&<><div className="access-selects">
        <Field label="Набор прав">
          <select value={label} disabled={busy||locked} onChange={e=>update(presets.find(p=>p.label===e.target.value).value)}>
            {label===custom&&<option disabled>{custom}</option>}
            {presets.filter(p=>!p.value.manageRights||director||admin).map(p=><option key={p.label}>{p.label}</option>)}
          </select>
        </Field>
        <Field label="Отделы для назначения">
          <select value={rights.scope} disabled={busy||locked||admin} onChange={e=>update({...rights,scope:e.target.value})}>
            <option value="all">Все отделы</option>
            <option value="department">Только свой отдел</option>
          </select>
        </Field>
      </div>
      <ReportScope value={rights.reports} disabled={busy||locked||admin} onChange={reports=>update({...rights,reports})}/>
      <p className="access-tip">Выбор отдела ограничивает приглашения и переводы. Личные настройки важнее прав должности. Перенос сроков и смену постановщика можно разрешить отдельно.</p>
      {rights.scope==='department'&&!person.departmentId&&<p role="alert" className="access-warning"><AlertCircle size={16}/>Для этих прав назначьте сотруднику отдел в карточке.</p>}
      <div className="access-options">
        {check('invite','Приглашать сотрудников')}
        {check('assign','Распределять сотрудников по отделам')}
        {check('createTasks','Создавать задачи')}
        {check('viewAll','Видеть задачи всех отделов')}
        {check('editAll','Редактировать задачи всех отделов')}
        {check('reschedule','Переносить сроки задач и разделов')}
        {check('transfer','Менять постановщика при редактировании')}
        {check('manageRights','Управлять правами сотрудников')}
      </div>
      <p className="access-tip">{rights.invite&&rights.assign?
        'Сотрудник может подтверждать заявки на подключение без кода.':
        'Для подтверждения заявок без кода нужны права на приглашение и распределение по отделам.'}</p>
      {(admin||!director)&&<div className="access-info">
        <ShieldCheck size={18}/><span>Только директор назначает и снимает администраторов. Администратор управляет правами сотрудников во всех отделах. Он видит все отчёты и может редактировать все задачи. Настройки сервера остаются у директора.</span>
      </div>}
      </>}
      {error&&<div role="alert" className="text-error">{error}</div>}
    </div>
  </Modal>
}

export function Positions({onClose}){
 const {positions=[],people,refresh,toast}=useApp()
 const [selected,select]=useState(positions[0]?.id||0)
 const current=positions.find(p=>p.id===selected)
 const [job,change]=useState(current||{name:'',reschedule:false,access:basic})
 const [confirm,approve]=useState([]),[error,fail]=useState(''),[busy,lock]=useState(false)
 const key=s=>(s||'').trim().replace(/\s+/g,' ').toLowerCase()
 const linked=people.filter(p=>p.positionId===job.id&&job.id)
 const matches=people.filter(p=>p.role==='employee'&&['invited','active'].includes(p.status)&&!p.positionId&&key(p.position)&&key(p.position)===key(job.name))
 function choose(id){
   select(id);approve([]);fail('')
   change(positions.find(v=>v.id===id)||{name:'',reschedule:false,access:basic})
 }
 const admin=job.access.manageRights
 function option(k,title){
   const move=k==='reschedule'||k==='viewAll'
   return <label className="access-option">
     <input type="checkbox" disabled={busy||(admin&&k!=='manageRights')||(k==='viewAll'&&job.access.editAll)} checked={move?admin||!!job[k]||(k==='viewAll'&&job.access.editAll):admin||!!job.access[k]} onChange={e=>{
       const checked=e.target.checked
       if(move)change({...job,[k]:checked})
       else change({...job,access:normalize({...job.access,[k]:checked})})
     }}/>{title}
   </label>
 }
 async function save(e){
   e.preventDefault();lock(true);fail('')
   try{
     const result=await api('positions.save',{...job,confirm})
     await refresh();toast('Должность и права сохранены');onClose()
   }catch(e){fail(e.message)}finally{lock(false)}
 }
 return <Modal title="Права по должностям" width={780} onClose={onClose} footer={<>
   <Button variant="secondary" disabled={busy} onClick={onClose}>Отмена</Button>
   <Button form="job-editor" type="submit" disabled={busy||!job.name.trim()} icon={Check}>Сохранить права</Button>
 </>}>
  <div className="job-layout">
   <div className="job-list">
    <Button size="sm" variant="secondary" onClick={()=>choose(0)}>+ Новая должность</Button>
    {positions.map(v=><button type="button" className="job-link" aria-pressed={selected===v.id} key={v.id} onClick={()=>choose(v.id)}>{v.name}</button>)}
   </div>
   <form id="job-editor" className="access-editor" onSubmit={save}>
    <Field label="Название должности"><input required value={job.name} maxLength={100} onChange={e=>{approve([]);change({...job,name:e.target.value})}} placeholder="Например, ведущий инженер"/></Field>
    <div className="access-options">
      {option('viewAll','Видеть задачи всех отделов')}
      {option('reschedule','Переносить сроки задач и разделов')}
      {option('createTasks','Создавать задачи')}
      {option('editAll','Редактировать задачи всех отделов')}
      {option('transfer','Менять постановщика при редактировании')}
      {option('invite','Приглашать сотрудников')}
      {option('assign','Распределять сотрудников по отделам')}
      {option('manageRights','Управлять правами как администратор')}
    </div>
    <ReportScope value={job.access.reports} disabled={busy||admin} onChange={reports=>change({...job,access:{...job.access,reports}})}/>
    <Field label="Отделы для приглашений и переводов"><select value={job.access.scope} disabled={admin} onChange={e=>change({...job,access:{...job.access,scope:e.target.value}})}><option value="all">Все отделы</option><option value="department">Только свой отдел</option></select></Field>
    <div className="access-info"><ShieldCheck size={18}/><span>Перенос доступен только в видимых задачах. Директор и администраторы всегда могут менять сроки. Права основного ПК остаются у директора.</span></div>
    {!!linked.length&&<div><b>Назначено · {linked.length}</b><p className="note">{linked.map(p=>p.name+(p.personalRights?' (личные права)':'')).join(', ')}</p>
      <small>Настройки применятся ко всем назначенным сотрудникам. Личные права сохранятся. Неиспользованные приглашения потребуется выдать заново.</small></div>}
    {!!matches.length&&<div className="stack"><b>Подтвердить должность</b><small>У этих сотрудников совпадает название. Отметьте тех, кому нужно назначить права должности вместо личных прав.</small>
      {matches.map(p=><label key={p.id} className="row"><input type="checkbox" checked={confirm.includes(p.id)} onChange={e=>approve(e.target.checked?[...confirm,p.id]:confirm.filter(x=>x!==p.id))}/>{p.name}</label>)}</div>}
    {error&&<p role="alert" className="text-error">{error}</p>}
   </form>
  </div>
 </Modal>
}
