import React,{useEffect,useRef,useState} from 'react'
import {Image as Picture} from 'lucide-react'
import {api,Modal,IconButton,useApp} from './ui'
import {paint,Wallpaper} from './TaskStyle'
import smileys from './gifs.json'
import pets from './pets.json'
import './Media.css'
const gifs=[...smileys,...pets.map(p=>p[1])]

function wallpaper(key,value){
 return new Promise((ok,fail)=>{
   const open=indexedDB.open('eco-chat-backgrounds',1)
   open.onupgradeneeded=()=>open.result.createObjectStore('pictures')
   open.onerror=()=>fail(open.error)
   open.onsuccess=()=>{
     const db=open.result,tx=db.transaction('pictures',value===undefined?'readonly':'readwrite'),store=tx.objectStore('pictures')
     const req=value===undefined?store.get(key):store.put(value,key)
     tx.oncomplete=()=>{db.close();ok(req.result)}
     tx.onabort=()=>{db.close();fail(tx.error)}
   }
 })
}
export function useChatBackground(room){
 const {me,toast}=useApp()
 const key=[me.id,room.id,room.created]
 const [value,set]=useState(0),[shown,show]=useState(false)
 useEffect(()=>{
   let active=true
   wallpaper(key).then(v=>{if(active)set(v||0)}).catch(()=>{})
   return ()=>{active=false}
 },[])
 const button=<><IconButton label="Фон чата" icon={Picture} onClick={()=>show(true)}/>
  {shown&&<Wallpaper title="Фон чата" current={value} close={()=>show(false)} save={v=>{
    set(v);show(false)
    wallpaper(key,v).catch(()=>toast('Не удалось сохранить фон чата на этом ПК','error'))
  }}/>}</>
 return {button,style:React.useMemo(()=>({background:paint(value)}),[value])}
}
export const gifText=i=>'GIF · '+gifs[i]
export function GifPicker({choose,close}){
 const [animals,show]=useState(true)
 return <Modal title="Отправить GIF" width={590} onClose={close}>
   <div className="view-switch gif-tabs"><button type="button" aria-pressed={animals} onClick={()=>show(true)}>Животные</button><button type="button" aria-pressed={!animals} onClick={()=>show(false)}>Смайлики</button></div>
   {animals?<div className="pet-choices">{pets.map(([id,label],i)=><button type="button" key={id} onClick={()=>choose(i+smileys.length)}><Gif i={i+smileys.length}/><span>{label}</span></button>)}</div>:
   <div className="gif-choices">{smileys.map((g,i)=><button type="button" key={g} title={g} aria-label={g} onClick={()=>choose(i)}>{g.split(' ')[0]}</button>)}</div>}
   <small>Нажмите на анимацию для отправки. Она уже в программе и работает без интернета.</small>
 </Modal>
}
function Gif({i}){
 const ref=useRef(),[play,set]=useState(false)
 useEffect(()=>{
   let active=false
   const update=()=>set(active&&!document.hidden)
   const observer=new IntersectionObserver(([e])=>{active=e.isIntersecting;update()})
   observer.observe(ref.current)
   document.addEventListener('visibilitychange',update)
   return ()=>{observer.disconnect();document.removeEventListener('visibilitychange',update)}
 },[])
 const pet=pets[i-smileys.length]
 if(pet)return <span className="pet-gif" ref={ref}>{play&&<img alt={pet[1]} src={'./pet-'+pet[0]+'.gif'}/>}</span>
 return <span className="msg-gif"  ref={ref}>{play&&<img alt={gifs[i]} title={gifs[i]} width="96" height="96" src={'./eco-gif-'+i+'.gif'}/>}</span>
}
export function MessageText({text}){
 const i=text?.startsWith('GIF · ')?gifs.indexOf(text.slice(6)):-1
 return i<0?<p>{text}</p>:<Gif i={i}/>
}
const formats={jpg:'jpeg',jpeg:'jpeg',png:'png',webp:'webp',gif:'gif'}
export const pictureType=name=>formats[name.split('.').at(-1).toLowerCase()]
// Preflight dimensions without decoding pixels. Open only one attachment at once.
function dimensions(bytes,type){
 const v=new DataView(bytes.buffer)
 if(type==='gif'&&v.getUint32(0)===0x47494638)return [v.getUint16(6,true),v.getUint16(8,true)]
 if(type==='png'&&v.getUint32(0)===0x89504e47)return [v.getUint32(16),v.getUint32(20)]
 if(type==='jpeg'&&v.getUint16(0)===0xffd8){
   for(let p=2;p+9<bytes.length&&bytes[p]===255;){
     const marker=bytes[p+1],n=v.getUint16(p+2)
     if([192,193,194,195].includes(marker))return [v.getUint16(p+7),v.getUint16(p+5)]
     if(n<2)break
     p+=2+n
   }
 }
 if(type==='webp'&&v.getUint32(8)===0x57454250){
   if(bytes[15]===88)return [1+(v.getUint32(24,true)&0xffffff),1+(v.getUint32(27,true)&0xffffff)]
   if(bytes[15]===76)return [1+(v.getUint32(21,true)&16383),1+((v.getUint32(21,true)>>>14)&16383)]
   if(bytes[15]===32)return [v.getUint16(26,true)&16383,v.getUint16(28,true)&16383]
 }
 return [0,0]
}
export function Preview({room,m,close}){
 const [src,set]=useState(''),[error,fail]=useState('')
 useEffect(()=>{
   let url,live=true
   api('chat.file',{room,id:m.id}).then(file=>{
     if(!live)return
     const type=pictureType(file.name),bytes=Uint8Array.fromBase64(file.data)
     const [w,h]=dimensions(bytes,type)
     if(!w||!h||w*h>(type==='gif'||type==='webp'?2500000:16000000))throw Error('Для просмотра этого изображения сохраните его на компьютер.')
     url=URL.createObjectURL(new Blob([bytes],{type:'image/'+type}));set(url)
   }).catch(e=>{if(live)fail(e.message)})
   return ()=>{live=false;if(url)URL.revokeObjectURL(url)}
 },[m.id,room])
 return <Modal title={m.name} width={760} onClose={close}>{src?<img className="msg-preview" alt={m.name} src={src} onError={()=>{set('');fail('Не удалось открыть изображение')}}/>:<p>{error||'Загрузка изображения…'}</p>}</Modal>
}
