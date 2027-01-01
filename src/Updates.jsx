import React,{createContext,useContext,useEffect,useRef,useState} from 'react'
import {ArrowDownToLine,RefreshCw,ShieldCheck} from 'lucide-react'
import {useApp,Button} from './ui'
import './updates.css'

const UpdateContext=createContext(null)
export const hasUpdate=info=>info.mode==='client'&&['available','downloading','retry','ready'].includes(info.updates?.phase)
function waitReason(info,route){
 const sync=info.sync
 if(!sync?.online||sync.revoked)return 'Ожидаем подключения к основному ПК.'
 if(sync.conflicts)return 'Сначала проверьте несогласованные изменения в настройках.'
 if(sync.pending)return 'Ждём отправки сохранённых изменений.'
 if(route.page==='calls'||document.querySelector('video'))return 'Завершите встречу и выйдите из раздела видеовстреч.'
 if(document.querySelector('dialog[open]'))return 'Закройте открытое окно после сохранения изменений.'
 if(document.querySelector('.msg-file,.tk-composer .tk-quote')||document.querySelector('.mb-login input[type=password]')?.value)
   return 'Сначала завершите ввод данных или отправьте вложение.'
 if(Array.from(document.querySelectorAll('textarea:not([readonly]),[contenteditable=true],.mb-login input[name=user]'))
     .some(el=>el.value??el.textContent))
   return 'Сохраните черновик или отправьте сообщение.'
 if(document.activeElement?.matches('input,textarea,select,[contenteditable=true]'))return 'Завершите ввод данных.'
 return ''
}

// One controller per workspace so the bell, settings and status strip share the
// same request and countdown. A new target always starts with a new offer.
export function UpdateProvider({children}){
 const {info,route,toast,updateInfo}=useApp()
 const up=info.updates||{},target=up.target,ready=up.phase==='ready'
 const [later,defer]=useState(null),[left,count]=useState(5),[reason,explain]=useState('')
 const [busy,lock]=useState(false),[starting,start]=useState(false)
 const working=useRef(false),requesting=useRef(false)
 const postponed=target&&later===target
 useEffect(()=>{defer(null);count(5);explain('')},[target])
 useEffect(()=>window.orbit?.onNotification?.(item=>{
   if(item.kind==='updates'&&item.target===target){defer(null);count(5)}
 }),[target])
 async function accept(close){
   if(requesting.current||working.current||!target)return
   if(ready){close?.();defer(null);count(5);return}
   requesting.current=true;start(true)
   try{
     const updated=await window.orbit.downloadUpdate(target)
     updateInfo(updated);defer(null);close?.()
   }catch{toast('Не удалось начать загрузку. Проверьте подключение к основному ПК.','error')}
   finally{requesting.current=false;start(false)}
 }
 async function install(){
   if(working.current||!ready||postponed||waitReason(info,route))return
   working.current=true;lock(true)
   try{if(await window.orbit.applyUpdate(target))return}catch{}
   working.current=false;lock(false);defer(target);count(5)
   toast('Установка отложена. Закройте дополнительные окна и проверьте связь и свободное место.','error')
 }
 const tick=useRef()
 tick.current=()=>{
   const blocked=waitReason(info,route)
   explain(blocked)
   if(blocked){count(5);return}
   if(left>1)count(left-1)
   else void install()
 }
 useEffect(()=>{
   if(!ready||postponed||busy)return
   count(5)
   const timer=setInterval(()=>tick.current(),1000)
   return ()=>clearInterval(timer)
 },[ready,target,postponed,busy])
 const postpone=()=>{defer(target);count(5)}
 return <UpdateContext.Provider value={{up,accept,postpone,postponed,starting,left,reason}}>
   {children}
   {busy&&<div className="eco-busy" role="status"><div className="panel stack"><b>Устанавливаем версию {target}</b>Проверяем синхронизацию, резервную копию и подпись пакета…</div></div>}
 </UpdateContext.Provider>
}

function action(up){
 return up.phase==='available'?'Обновить до версии '+up.target:up.phase==='retry'?'Повторить загрузку':'Установить и перезапустить'
}
function description(up,online){
 if(!online)return 'Основной ПК недоступен. Продолжим после подключения.'
 if(up.phase==='available')return 'Пакет загрузится с основного ПК. После сохранения данных программа перезапустится.'
 if(up.phase==='downloading')return 'Загружаем версию '+up.target+' · '+up.percent+' %'
 if(up.phase==='retry')return up.noSpace?'Освободите место на диске для обновления.':'Загрузка прервалась. Продолжим автоматически или по нажатию.'
 return 'Версия '+up.target+' загружена. Перед установкой проверим синхронизацию и создадим резервную копию.'
}
function Progress({up}){
 return <progress aria-label="Загрузка обновления" className="eco-progress" value={up.percent} max="100"/>
}

export function UpdateCard({onClose}){
 const {info}=useApp()
 const {up,starting,accept,postpone}=useContext(UpdateContext)
 if(!hasUpdate(info))return null
 const online=info.sync?.online
 return <section className="eco-card" aria-label="Обновление программы">
   <div className="eco-card-head"><span><ArrowDownToLine size={20}/></span><div><b>Обновление ЭкоВодПроекта</b>
     <small>Версия {info.version} → {up.target}</small></div></div>
   <p>{description(up,online)}</p>
   {up.phase==='downloading'?<Progress up={up}/>:<div className="row wrap">
     <Button size="sm" disabled={starting||!online} onClick={()=>accept(onClose)}>{action(up)}</Button>
     {up.phase!=='retry'&&<Button size="sm" variant="ghost" onClick={()=>{postpone();onClose?.()}}>Позже</Button>}
   </div>}
 </section>
}

export function UpdateInfo(){
 const {info,updateInfo,toast}=useApp()
 const [busy,lock]=useState(false)
 const [digest,setDigest]=useState('')
 async function publish(){
   lock(true)
   try{
     const state=await window.orbit.publishUpdate(digest.trim().toLowerCase())
     updateInfo(state)
     if(state.updates?.phase==='sharing')toast('Пакет проверен. Сотрудники могут обновляться.')
   }catch{toast('Проверьте SHA-256, ключ 1.4.15 и файл пароля. Раздача не включена.','error')}
   finally{lock(false)}
 }
 async function authorize(version,channel){
   lock(true)
   try{
     const state=await window.orbit.authorizePrevious(channel)
     updateInfo(state)
     if(state.updates?.authorized?.[channel])toast('Обновление с версии '+version+' доступно')
   }catch{toast('Проверьте ключ и файл пароля от версии '+version+'. Раздача на неё не включена.','error')}
   finally{lock(false)}
 }
 const up=info.updates
 if(!up)return null
 const text={
  sharing:'Обновите основной ПК. После подключения сотрудники с совместимой версией увидят кнопку «Обновить». Программа скачает пакет и перезапустится после сохранения правок. Оставьте основной ПК включённым и программу открытой или в трее.',
  unavailable:'Раздача обновлений выключена. Программа продолжает работать.',
  waiting:'Проверим версию после подключения к основному ПК.',
  current:'Более новой версии на основном ПК нет.',
  legacy:'Основной ПК пока не передаёт обновления.'
 }
 return <div className="panel stack"><h3 className="row"><RefreshCw size={18}/>Обновления · {info.version}</h3>
  {hasUpdate(info)?<UpdateCard/>:<p className="note">{text[up.phase]}</p>}
  {up.phase==='unavailable'&&info.mode==='host'&&window.orbit?.publishUpdate&&<>
   <b>Раздать обновление сотрудникам с версий 1.4.15–1.4.19</b>
   <p className="note">Скопируйте SHA-256 файла EcoVodProekt-Setup.exe со страницы этого выпуска на GitHub. Выберите ключ 1.4.15 (.pem) и его пароль (.txt) на этом компьютере. Сохранится только подпись. Если ключа нет, обновите рабочие места установщиком.</p>
   <input aria-label="SHA-256 установщика" placeholder="SHA-256 установщика · 64 знака" value={digest} onChange={e=>setDigest(e.target.value)}/>
   <div><Button disabled={busy||!/^[a-f0-9]{64}$/i.test(digest.trim())} onClick={publish} icon={ShieldCheck}>{busy?'Проверка…':'Подписать и включить раздачу'}</Button></div>
  </>}
  {up.phase==='sharing'&&window.orbit?.authorizePrevious&&<>
    <b>Подключение предыдущих версий</b>
    <p className="note">Выберите версию сотрудников, затем её ключ (.pem) и файл пароля (.txt) на этом ПК. Сохранится только подпись текущего пакета. Если файлов нет, используйте установщик на рабочих местах.</p>
    {[['1.4.14','eco-1414'],['1.4.13','eco-1413']].map(([version,channel])=><div key={channel}>
     {up.authorized?.[channel]?<span className="row"><ShieldCheck size={18}/>Для сотрудников с {version} обновление доступно</span>:
      <Button size="sm" variant={channel==='eco-1414'?'primary':'secondary'} disabled={busy} onClick={()=>authorize(version,channel)} icon={ShieldCheck}>{busy?'Проверка…':'Подключить версию '+version}</Button>}
    </div>)}
  </>}
 </div>
}

export function UpdatePrompt(){
 const {info}=useApp()
 const {up,starting,accept,postpone,postponed,reason,left}=useContext(UpdateContext)
 if(!hasUpdate(info)||postponed&&up.phase!=='downloading')return null
 const online=info.sync?.online
 return <div className="eco-update row wrap" role="status">
   {up.phase==='available'?<><ArrowDownToLine size={17}/><b>Доступна новая версия</b>
      <Button size="sm" disabled={starting||!online} onClick={()=>accept()}>{action(up)}</Button></>:
    up.phase==='ready'?<><ShieldCheck size={17}/>Версия {up.target} готова. {reason||'Перезапуск через '+left+' с.'}</>:
    <><RefreshCw size={16}/>{description(up,online)}{up.phase==='downloading'&&<Progress up={up}/>}</>}
   {up.phase!=='downloading'&&<button className="text-link" onClick={postpone}>Позже</button>}
 </div>
}

export function WhatsNew({info}){
 const key='eco-release-'+info.version
 const [visible,show]=useState(()=>{
   try{
     if(info.upgradedFrom&&localStorage.getItem(key)!=='closed')localStorage.setItem(key,'new')
     return localStorage.getItem(key)==='new'
   }catch{return !!info.upgradedFrom}
 })
 const [details,expand]=useState(false)
 if(!visible)return null
 return <section className="release-note">
  <div className="row wrap">
   <ShieldCheck size={18}/><strong>Программа обновлена до {info.version}</strong>
   <span>Живые аватарки, GIF и новые настройки</span>
   <button type="button" className="text-link" aria-expanded={details} onClick={()=>expand(!details)}>{details?'Свернуть':'Подробнее'}</button>
   <button type="button" aria-label="Скрыть сведения об обновлении" className="ui-icon" onClick={()=>{show(false);try{localStorage.setItem(key,'closed')}catch{}}}>×</button>
  </div>
  {details&&<ul>
   <li>Новые события и счётчики за текущий день. История переписки сохраняется.</li>
   <li>В разделе «Другие отчёты» администратор выбирает, кто сдаёт отчёты.</li>
   <li>GIF в задачах и переписке, готовые живые аватарки и пейзажи для фона.</li>
   <li>При создании группы можно выбрать всех сотрудников одной кнопкой.</li>
   <li>В настройках появились разделы и переключатель звука переходов.</li>
  </ul>}
 </section>
}
