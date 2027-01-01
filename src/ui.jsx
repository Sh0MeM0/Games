import React,{createContext,useContext,useEffect,useRef} from 'react'
import {animals} from './pictures'
import {createPortal} from 'react-dom'
import {X,LoaderCircle,Inbox} from 'lucide-react'
export const Context=createContext(null)
export const useApp=()=>useContext(Context)
export const demo=!window.orbit
export function errorText(error){
 return (error?.message||String(error)).replace(/^Error invoking remote method '[^']+': /,'').replace(/^Error: /,'')
}
export async function api(action,payload={}){
 try{
  if(!demo)return await window.orbit.call(action,payload)
  const resp=await fetch('./rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,payload,token:sessionStorage.orbitUser||'1'}),keepalive:action==='time.stop'})
  if(!resp.ok)throw Error('Нет соединения с сервером')
  const result=await resp.json()
  if(result.error)throw Error(result.error)
  return result.data
 }catch(e){throw Error(errorText(e))}
}
export function Button({icon:Icon,variant='primary',className='',size='',type='button',children,...props}){
 return <button type={type} className={['ui-btn','btn-'+variant,size?'btn-'+size:'',className].join(' ')} {...props}>{Icon&&<Icon size={size==='sm'?15:18} strokeWidth={2}/>} {children}</button>
}
export function IconButton({icon:Icon,label,children,className='',size=18,...props}){
 return <button type="button" className={'ui-icon '+className} title={label} aria-label={label} {...props}>{Icon&&<Icon size={typeof size==='number'?size:18}/>} {children}</button>
}
export function Badge({tone='gray',children,className=''}){
 return <span className={'ui-badge tone-'+tone+' '+className}>{children}</span>
}
const palettes=[['#d7f0e9','#14866c'],['#e1e6ff','#4b5bc7'],['#ffead9','#c56b2b'],['#d5edff','#256eaf'],['#f5e1fc','#9849b3'],['#fee1eb','#b7406a'],['#e2f1d7','#61833c'],['#d6f1f5','#197d8b']]
const photos=new Map(),loading=new Map(),pending=new Set()
function loadPhoto(key){
 if(photos.has(key))return Promise.resolve(photos.get(key))
 if(!loading.has(key)){
  let resolve
  const promise=new Promise(done=>{resolve=done})
  loading.set(key,{promise,resolve})
  pending.add(key)
  if(pending.size===1)queueMicrotask(async()=>{
   const all=[...pending];pending.clear()
   while(all.length){
    const keys=all.splice(0,24)
    let rows={}
    try{rows=await api('avatars.get',{keys})}catch{}
    for(const id of keys){
     const src=rows?.[id]
     if(src?.startsWith('data:image/jpeg;base64,')||src?.startsWith('data:image/gif;base64,')){
      photos.set(id,src)
      if(photos.size>64)photos.delete(photos.keys().next().value)
     }
     loading.get(id).resolve(photos.get(id))
     loading.delete(id)
    }
   }
  })
 }
 return loading.get(key).promise
}
export function Avatar({user,size=36,className=''}){
 const key=user?.avatar||''
 const [loaded,setLoaded]=React.useState(null)
 const connected=useApp()?.info?.sync?.online
 useEffect(()=>{
  if(!key.startsWith('photo:')||user.avatarData)return
  let active=true
  loadPhoto(key).then(src=>{if(active&&src)setLoaded({key,src})})
  return ()=>{active=false}
 },[key,user?.avatarData,connected])
 const image=user?.avatarData||(loaded?.key===key&&loaded.src)||photos.get(key)
 const animal=key.startsWith('animal:')&&animals[key.slice(7)]
 if(animal)return <span className={'ui-avatar '+className} title={user.name} style={{width:size,height:size,fontSize:size*.64,background:animal[2]}}>{animal[1]}</span>
 if(image)return <img loading="lazy" decoding="async" className={'ui-avatar '+className} title={user.name} alt="" width={size} height={size} src={image}/>
 const [background,color]=palettes[(user?.id||0)%palettes.length]
 return <span className={'ui-avatar '+className} title={user?.name} style={{width:size,height:size,fontSize:size*.36,background,color}}>{(user?.name||'?').trim().split(/\s+/).slice(0,2).map(p=>p[0]).join('').toUpperCase()}</span>
}
export function Field({label,hint,children,className=''}){
 return <label className={'ui-field '+className}>{label&&<span>{label}</span>}{children}{hint&&<small>{hint}</small>}</label>
}
export function PageHeader({title,subtitle,actions}){
 return <div className="page-header"><div><h1>{title}</h1>{subtitle&&<div className="ui-subtitle">{subtitle}</div>}</div>{actions&&<div className="ui-actions">{actions}</div>}</div>
}
export function Spinner(){return <div className="ui-spin" aria-label="Загрузка"><LoaderCircle size={26}/></div>}
export function Empty({icon:Icon=Inbox,title,text,action}){
 return <div className="ui-empty"><div><Icon size={29} strokeWidth={1.7}/></div><h3>{title}</h3>{text&&<p>{text}</p>}{action}</div>
}
export function Modal({title,onClose,width=520,footer,children}){
 const target=useRef(),close=useRef(onClose)
 close.current=onClose
 useEffect(()=>{
  const dialog=target.current
  dialog.showModal()
  const cancel=e=>{e.preventDefault();close.current?.()}
  dialog.addEventListener('cancel',cancel)
  return ()=>{dialog.removeEventListener('cancel',cancel);dialog.close()}
 },[])
 return createPortal(<dialog className="ui-modal" aria-label={typeof title==='string'?title:undefined} ref={target} style={{width}}>
  <header><h2>{title}</h2><IconButton icon={X} label="Закрыть" onClick={onClose}/></header>
  <div className="ui-modal-content">{children}</div>
  {footer&&<footer>{footer}</footer>}
 </dialog>,document.body)
}
export const fmtDate=(date,opts={day:'numeric',month:'long',year:'numeric'})=>date?new Date(typeof date==='string'&&date.length===10?date+'T12:00:00':date).toLocaleDateString('ru-RU',opts):'—'
export const shortDate=d=>fmtDate(d,{day:'numeric',month:'long'})
export async function copy(value,toast){
 try{await navigator.clipboard.writeText(value);toast('Скопировано')}
 catch{toast('Выделите и скопируйте текст вручную','error')}
}
