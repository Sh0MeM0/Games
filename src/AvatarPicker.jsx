import React,{useState,useRef} from 'react'
import {ImagePlus,ChevronDown} from 'lucide-react'
import {animals,imageTypes,picture,photoKey} from './pictures'
import pets from './pets.json'
import {Avatar,Button} from './ui'

export default function AvatarPicker({data,set,lock}){
 const input=useRef(),[error,fail]=useState(''),[busy,wait]=useState(false)
 const pick=(avatar,avatarData)=>{fail('');set(v=>({...v,avatar,avatarData}))}
 async function upload(e){
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  lock(true);wait(true)
  try{
   const src=await picture(file,true)
   pick(await photoKey(src),src)
  }catch(e){fail(e.message)}finally{wait(false);lock(false)}
 }
 return <details className="portrait-picker">
  <summary>Изменить аватарку <ChevronDown size={15}/></summary>
  <div className="row wrap">
   <Avatar user={data} size={46}/>
   <input type="file" aria-label="Фото для аватарки" hidden accept={imageTypes} ref={input} onChange={upload}/>
   <Button variant="secondary" size="sm" icon={ImagePlus} disabled={busy} onClick={()=>input.current.click()}>Фото или GIF</Button>
   <Button variant="ghost" size="sm" disabled={busy} onClick={()=>pick('')}>Инициалы</Button>
  </div>
  <small>Живые аватарки · свой GIF до 48 КБ, 192 × 192, до 60 кадров</small>
  <div className="portrait-animals" role="group" aria-label="Живые аватарки">
   {pets.map(([id,label])=><button type="button" disabled={busy} key={id} title={label} aria-label={label} onClick={async()=>{
     lock(true);wait(true)
     try{
       const src=await picture(await (await fetch('./face-'+id+'.gif')).blob(),true)
       pick(await photoKey(src),src)
     }catch(e){fail(e.message)}finally{wait(false);lock(false)}
   }}><img width={35} height={35} src={'./face-'+id+'.gif'} alt="" loading="lazy"/></button>)}
  </div>
  <div className="portrait-animals"  role="group" aria-label="Готовые аватарки">
   {Object.entries(animals).map(([id,[label,symbol,bg]])=><button type="button" disabled={busy} key={id} title={label} aria-label={label}
    aria-pressed={data.avatar==='animal:'+id} onClick={()=>pick('animal:'+id)} style={{background:bg}}>{symbol}</button>)}
  </div>
  {error&&<small className="text-error">{error}</small>}
 </details>
}
