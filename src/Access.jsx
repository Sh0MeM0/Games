import React,{useState} from 'react'
import {AlertCircle,ArrowLeft,Check,ShieldCheck} from 'lucide-react'
import {api,useApp,Avatar,Modal,Field,Button} from './ui'
import './Access.css'

const basic={manageRights:false,invite:false,assign:false,createTasks:false,scope:'all'}
const project={...basic,invite:true,createTasks:true}
const deputy={...project,assign:true}
const manager={...deputy,manageRights:true}
const presets=[
  {label:'Обычный сотрудник',value:basic},
  {label:'ГИП',value:project},
  {label:'Начальник отдела',value:{...deputy,scope:'department'}},
  {label:'Заместитель директора',value:deputy},
  {label:'Администратор',value:manager}
]
const custom='Свои настройки'
const keys=Object.keys(basic)
function normalize(value){
  if(value?.manageRights)return manager
  return {manageRights:false,invite:!!value?.invite,assign:!!value?.assign,
    createTasks:!!value?.createTasks,scope:value?.scope==='department'?'department':'all'}
}
export function accessLabel(access){
  const current=normalize(access)
  return presets.find(p=>keys.every(k=>p.value[k]===current[k]))?.label||custom
}

export default function Access({person,onClose,onBack}){
  const {me,departments,refresh,toast}=useApp()
  const [rights,setRights]=useState(()=>normalize(person.access))
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const director=me.role==='admin'
  const locked=person.role==='admin'||(!director&&(person.access?.manageRights||!me.access?.manageRights))
  const admin=rights.manageRights
  const label=accessLabel(rights)
  const department=departments?.find(d=>d.id===person.departmentId)
  const update=value=>{setRights(normalize(value));setError('')}
  const check=(key,text)=><label className="access-option">
    <input type="checkbox" checked={rights[key]} disabled={busy||locked||(key==='manageRights'?!director:admin)}
      onChange={e=>update({...rights,[key]:e.target.checked})}/>
    <span>{text}</span>
  </label>

  async function save(){
    if(busy||locked||(!director&&admin))return
    setBusy(true);setError('')
    try{
      await api('people.access',{id:person.id,access:normalize(rights),previous:person.access})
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
      <div className="access-selects">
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
      <p className="access-tip">Выбор отдела ограничивает приглашения и переводы. Должность в карточке не меняет права.</p>
      {rights.scope==='department'&&!person.departmentId&&<p role="alert" className="access-warning"><AlertCircle size={16}/>Для этих прав назначьте сотруднику отдел в карточке.</p>}
      <div className="access-options">
        {check('invite','Приглашать сотрудников')}
        {check('assign','Распределять сотрудников по отделам')}
        {check('createTasks','Создавать задачи')}
        {check('manageRights','Управлять правами сотрудников')}
      </div>
      <p className="access-tip">{rights.invite&&rights.assign?
        'Сотрудник может подтверждать заявки на подключение без кода.':
        'Для подтверждения заявок без кода нужны права на приглашение и распределение по отделам.'}</p>
      {(admin||!director)&&<div className="access-info">
        <ShieldCheck size={18}/><span>Только директор назначает и снимает администраторов. Администратор управляет правами сотрудников во всех отделах. Настройки сервера и чужие отчёты остаются у директора.</span>
      </div>}
      {error&&<div role="alert" className="text-error">{error}</div>}
    </div>
  </Modal>
}
