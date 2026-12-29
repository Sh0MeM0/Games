import React,{useEffect,useRef,useState} from 'react'
import {RefreshCw} from 'lucide-react'
import {useApp,Button} from './ui'
import './updates.css'

export function UpdateInfo(){
 const {info}=useApp()
 const up=info.updates
 if(!up)return null
 const text={
  sharing:'Сотрудники с версией 1.4.3 и выше автоматически получат это обновление при подключении. Оставьте программу открытой или в трее.',
  unavailable:'Пакет обновления недоступен. Повторите установку с официальным установщиком.',
  waiting:'Проверим версию после подключения к основному ПК.',
  current:'Более новой версии на основном ПК нет.',
  legacy:'Основной ПК пока не передаёт обновления.',
  downloading:'Получаем версию '+up.target+' с основного ПК. Можно продолжать работу.',
  retry:up.noSpace?'Недостаточно места. Освободите место на диске программы и в папке данных. Повторим автоматически.':'Не удалось завершить обновление. Проверим пакет и повторим попытку автоматически.',
  ready:'Версия '+up.target+' загружена. Перед установкой программа проверит синхронизацию и создаст резервную копию.'
 }
 return <div className="panel stack"><h3 className="row"><RefreshCw size={18}/>Обновления · {info.version}</h3>
  <p className="note">{text[up.phase]}</p>
  {up.phase==='downloading'&&<div className="row"><progress className="eco-progress" value={up.percent} max="100"/>{up.percent}%</div>}
  {up.phase==='ready'&&<Button variant="secondary" onClick={()=>window.dispatchEvent(new Event('eco-restart'))}>Установить и перезапустить</Button>}
 </div>
}

export function UpdatePrompt(){
 const {info,route,toast}=useApp()
 const [left,count]=useState(15),[later,postpone]=useState(false),[busy,lock]=useState(false)
 const edited=useRef(false),activity=useRef(0),working=useRef(false)
 const target=info.updates?.phase==='ready'?info.updates.target:null
 const synced=info.sync?.online&&!info.sync.pending&&!info.sync.conflicts
 const safe=()=>['tasks','settings'].includes(route.page)&&!document.querySelector('dialog[open],textarea,[contenteditable=true],video,.tk-detail')&&!document.activeElement?.matches('input,select')
 useEffect(()=>{
  const interact=e=>{
   activity.current=Date.now()
   if(e.type==='input'||e.type==='drop'||e.type==='paste')edited.current=true
  }
  const events=['keydown','pointerdown','wheel','input','drop','paste']
  events.forEach(k=>window.addEventListener(k,interact,true))
  return ()=>events.forEach(k=>window.removeEventListener(k,interact,true))
 },[])
 async function restart(){
  if(working.current||!target)return
  if(!synced||!safe()){
   toast('Сохраните изменения, закройте редактор и дождитесь синхронизации.','error')
   return
  }
  working.current=true
  lock(true)
  try{if(await window.orbit.applyUpdate())return}catch{}
  working.current=false
  lock(false);postpone(true)
  toast('Установка отложена. Проверьте подключение и свободное место.','error')
 }
 useEffect(()=>{
  if(!target)return
  const manual=()=>{if(window.confirm('Все изменения сохранены? Программа создаст копию данных и перезапустится.'))restart()}
  window.addEventListener('eco-restart',manual)
  const timer=setInterval(()=>{
   if(later||busy||!synced||edited.current||!safe()||Date.now()-activity.current<10000){count(15);return}
   if(left<=1)restart()
   else count(left-1)
  },1000)
  return ()=>{clearInterval(timer);window.removeEventListener('eco-restart',manual)}
 })
 if(busy)return <div className="eco-busy" role="status"><div className="panel stack"><b>Подготовка обновления {target}</b>Проверяем резервную копию и установочный файл…</div></div>
 if(!target||later||!synced||!safe())return null
 return <div className="eco-update row wrap" role="status">
  <RefreshCw size={16}/>Версия {target} готова. {edited.current?'Установим при полном выходе или следующем запуске.':left<15?'Перезапуск через '+left+' с.':'Перезапустим, когда вы не работаете.'}
  <button className="text-link" onClick={()=>window.dispatchEvent(new Event('eco-restart'))}>Установить</button>
  <button className="text-link" onClick={()=>postpone(true)}>При выходе</button>
 </div>
}
