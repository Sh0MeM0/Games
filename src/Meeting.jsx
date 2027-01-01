import React,{useState} from 'react'
import {Download,FileText,Printer,Search,Table2} from 'lucide-react'
import {Button,Empty,Spinner,useApp,errorText} from './ui'
import {byDue,deadline} from './deadlines'
import './Meeting.css'
const headings=['№','Задача','Крайний срок','Постановщик','Ответственный','Исполнитель','Соисполнители']
const norm=s=>s.toLowerCase().replaceAll('ё','е')
const day=s=>s.slice(0,10).split('-').reverse().join('.')
export default function Meeting({tasks,extra,browse,all,online,toggle,error,open}){
 const {toast,people,departments}=useApp()
 const [team,pick]=useState(''),[query,search]=useState(''),[done,include]=useState(false),[busy,lock]=useState('')
 const names=new Map(people.map(p=>[p.id,p]))
 const name=id=>id?names.get(id)?.name||'Сотрудник № '+id:'—'
 const dep=team==='0'?'Без отдела':departments.find(d=>String(d.id)===team)?.name||'Все отделы'
 const ids=new Set(tasks?.map(t=>t.id))
 const words=norm(query).trim().split(/\s+/)
 const items=[...(tasks||[]),...extra.filter(t=>!ids.has(t.id))]
   .filter(t=>!t.archived&&(done||t.status!=='done')&&(!team||
     [t.responsibleId,t.executorId,...(t.coexecutors||[])].some(id=>id&&(names.get(id)?.departmentId||0)===+team)))
   .sort((a,b)=>byDue(a,b)||a.id-b.id)
   .map(t=>{
     const co=[...new Set(t.coexecutors||[])].filter(Boolean).map(name)
     const cells=[t.title+(t.status==='done'?' · Завершена':''),t.due?day(t.due):t.status==='done'?'Без срока':'Отложено',name(t.creatorId),name(t.responsibleId),name(t.executorId),co.join('\n')||'—']
     return {t,cells,co}
   }).filter(r=>words.every(w=>norm(r.cells.join(' ')).includes(w)))
 async function exportAs(kind){
   lock(kind)
   try{
     const rows=items.map(({cells},i)=>[String(i+1),...cells])
     const sheet={kind:'meeting',title:'Задачи для планёрки',subtitle:[dep,new Date().toLocaleDateString('ru-RU'), 'Задач · '+items.length, browse&&!all?'С моим участием':'',query.trim()?'Поиск «'+query.trim()+'»':''].filter(Boolean).join('   /   '),headers:headings,rows}
     if(kind==='xlsx')await (await import('./meeting-export')).saveExcel(sheet)
     else if(window.orbit?.print){
       const file=await window.orbit.print(sheet,kind==='pdf')
       if(file)toast('Сохранено · '+file)
     }else{await document.fonts.ready;window.print()}
   }catch(e){toast(errorText(e),'error')}finally{lock('')}
 }
 const ready=!!items.length&&!busy
 return <section className="panel meeting">
  <div className="mt-bar row between wrap">
   <h3 className="row"><Table2 size={19}/>Задачи для планёрки <small>{items.length}</small></h3>
   <div className="row wrap">
    {[['pdf','PDF',FileText],['xlsx','Excel',Download],['print','Печать',Printer]].map(([k,label,icon])=>
     <Button key={k} icon={icon} size="sm" variant={k==='print'?'primary':'secondary'} disabled={!ready} onClick={()=>exportAs(k)}>{busy===k?'Подготовка…':label}</Button>)}
   </div>
  </div>
  <div className="mt-filter row wrap">
   <select aria-label="Отдел для планёрки" value={team} onChange={e=>pick(e.target.value)}>
    <option value="">Все отделы</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}<option value="0">Без отдела</option>
   </select>
   <div className="tk-search"><Search size={16}/><input aria-label="Поиск для планёрки" placeholder="Задача или сотрудник" value={query} maxLength={100} onChange={e=>search(e.target.value)}/></div>
   <label className="row"><input type="checkbox" checked={done} onChange={e=>include(e.target.checked)}/>С завершёнными</label>
   {browse&&<label className="row"><input type="checkbox" checked={all} disabled={!online} onChange={e=>toggle(e.target.checked)}/>Показать и без моего участия</label>}
  </div>
  {error&&<div className="tk-alert">{error}</div>}
  {!tasks&&!error?<Spinner/>:!items.length?<Empty icon={Table2} title="По этим условиям задач нет" text="Выберите другой отдел или измените поиск."/>:
    <table className="mt-table">
      <caption>{dep} · {new Date().toLocaleDateString('ru-RU')}</caption>
      <thead><tr>{headings.map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{items.map(({t,cells},i)=><tr key={t.id} data-tone={deadline(t).tone}>
        <td>{i+1}</td>
        <td><button onClick={()=>open(t)}>{cells[0]}</button></td>
        {cells.slice(1).map((s,k)=><td key={k} data-label={headings[k+2]}>{s}</td>)}
      </tr>)}</tbody>
    </table>}
 </section>
}
