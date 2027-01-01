import React,{useState} from 'react'
import {Volume2} from 'lucide-react'
import {categories,playCue} from './sounds'
import {useApp,IconButton} from './ui'
export function SoundControls(){
 const {info,toast,updateInfo}=useApp()
 const sound=info.sounds
 const [busy,lock]=useState(false)
 if(!sound)return null
 async function save(category,index){
   lock(true)
   try{updateInfo(await window.orbit.setSound(category,index))}
   catch{toast('Не удалось сохранить звук','error')}
   finally{lock(false)}
 }
 return <div className="sound-settings">
  <h3 className="row"><Volume2 size={18}/>Звуки уведомлений</h3>
  {categories.map(([category,title,names])=><div key={category}>
    <label htmlFor={'tone-'+category}>{title}</label>
    <select id={'tone-'+category} disabled={busy} value={sound[category]} onChange={e=>{
      const index=Number(e.target.value)
      playCue({category,index,volume:sound.volume},true);save(category,index)
    }}><option value="0">Без звука</option>{names.map((name,i)=><option value={i+1} key={name}>{name}</option>)}</select>
    <IconButton icon={Volume2} label={'Прослушать · '+title} disabled={!sound[category]||!sound.volume}
       onClick={()=>playCue({category,index:sound[category],volume:sound.volume},true)}/>
  </div>)}
  <div><label htmlFor="volume">Громкость</label>
    <select id="volume" disabled={busy} value={sound.volume} onChange={e=>save('volume',Number(e.target.value))}>
      {Array.from({length:11},(_,i)=><option key={i} value={i*10}>{i*10}%</option>)}
    </select></div>
  <small>Цифры в трее и на панели задач сбрасываются в полночь. Непрочитанные сообщения и события остаются в программе.</small>
 </div>
}
