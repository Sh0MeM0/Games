import React,{useRef,useState} from 'react'
import {CalendarDays} from 'lucide-react'

const show=iso=>iso?iso.split('-').reverse().join('.'):''
export const endOfDay=iso=>new Date(iso+'T23:59:59.999').getTime()
export function DateField({value='',onChange,label,partial=false,disabled=false}){
  const [text,set]=useState(()=>show(value))
  const field=useRef(),picker=useRef()
  function update(raw){
    let s=raw.trim().replace(/[/,]/g,'.')
    if(/^\d{4}-\d\d-\d\d$/.test(s))s=show(s)
    if(/^\d{3,8}$/.test(s))s=s.slice(0,2)+'.'+s.slice(2,4)+(s.length>4?'.'+s.slice(4):'')
    if(/^\d\d\.\d{3,6}$/.test(s))s=s.slice(0,5)+'.'+s.slice(5)
    const iso=s.split('.').reverse().join('-')
    const checkDate=partial&&/^\d\d-\d\d$/.test(iso)?'2000-'+iso:iso
    const valid=!s||(/^\d{4}-\d\d-\d\d$/.test(checkDate)&&Number(checkDate.slice(0,4))>=1000&&Number.isFinite(Date.parse(checkDate))&&new Date(checkDate).toISOString().slice(0,10)===checkDate)
    field.current.setCustomValidity(valid?'':partial?'Введите день и месяц или полную дату рождения':'Введите существующую дату в формате ДД.ММ.ГГГГ')
    set(s)
    if(valid)onChange({target:{value:iso}})
  }
  function selectYear(e){
    const el=e.currentTarget
    if(el.selectionStart===el.selectionEnd&&el.selectionStart>=6&&text.length===10)el.setSelectionRange(6,10)
  }
  return <span className="date-entry">
    <input ref={field} aria-label={label} type="text" inputMode="numeric" disabled={disabled} placeholder={partial?'ДД.ММ или ДД.ММ.ГГГГ':'ДД.ММ.ГГГГ'}
      maxLength={10} value={text} onClick={selectYear} onChange={e=>update(e.target.value)}/>
    <button type="button" disabled={disabled} aria-label="Открыть календарь" onClick={()=>picker.current.showPicker()}><CalendarDays size={16}/></button>
    <input ref={picker} className="date-picker" tabIndex={-1} aria-hidden="true" type="date" disabled={disabled} value={value?.length===10?value:''} onChange={e=>update(e.target.value)}/>
  </span>
}
