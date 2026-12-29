import React,{useRef,useState} from 'react'
import {LayoutGrid,List,ImagePlus,Image as ImageIcon,Check} from 'lucide-react'
import {Button,Modal} from './ui'
import {imageTypes,picture} from './pictures'
const themes=[
 ['Светлый','#f5f7fb'],
 ['Залив','radial-gradient(ellipse at 2% 20%,#85d5ca,transparent 65%),linear-gradient(125deg,#d9f6ec,#8ab4e9)'],
 ['Сирень','radial-gradient(ellipse at 95% 35%,#f4d7ed,transparent 70%),linear-gradient(135deg,#aeb6fa,#d4e5fd)'],
 ['Лес','radial-gradient(ellipse at 10% 12%,#cde9b2,transparent 60%),linear-gradient(135deg,#d9efdf,#61ad9c)'],
 ['Песок','linear-gradient(125deg,#fae6bd,#f4c7b8 70%,#ebb7bb)'],
 ['Сумерки','linear-gradient(135deg,#243452,#466086 60%,#6466a0)']
]
function paint(value){
 return themes[value]?.[1]||(/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(value)?'url("'+value+'") center / cover no-repeat':themes[0][1])
}
function setting(key){
 try{return localStorage.getItem(key)}catch{return null}
}
function Wallpaper({current,save,close}){
 const ref=useRef(),[value,set]=useState(current),[error,fail]=useState(''),[busy,wait]=useState(false)
 const source=String(value).startsWith('data:')
 async function choose(e){
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  try{wait(true);fail('');set(await picture(file))}catch(e){fail(e.message)}finally{wait(false)}
 }
 return <Modal title="Фон задач" width={500} onClose={close} footer={<>
  <Button variant="secondary" onClick={close}>Отмена</Button>
  <Button disabled={busy} onClick={()=>{try{save(value)}catch{fail('Недостаточно места для фона. Выберите изображение поменьше.')}}}>Применить</Button></>}>
   <div className="stack">
    <div className="wall-themes">{themes.map(([name,color],i)=><button type="button" aria-pressed={String(value)===String(i)} key={name}
     onClick={()=>{set(i);fail('')}} disabled={busy}><span style={{background:color}}>{String(value)===String(i)&&<Check size={21}/>}</span>{name}</button>)}</div>
    {source&&<div className="wall-preview" style={{background:paint(value),aspectRatio:window.innerWidth/window.innerHeight}}/>}
    <input aria-label="Изображение для фона" type="file" ref={ref} hidden accept={imageTypes} onChange={choose}/>
    <Button icon={ImagePlus} disabled={busy} variant="secondary" onClick={()=>ref.current.click()}>{busy?'Подготовка…':'Выбрать с компьютера'}</Button>
    <small>Фон виден только вам на этом компьютере. Чтобы вернуть обычный вид, выберите «Светлый».</small>
    {error&&<p className="text-error">{error}</p>}
   </div>
 </Modal>
}
export function useTaskStyle(id,toast){
 const key='eco.tasks.'+id+'.'
 const [grid,toggle]=useState(()=>setting(key+'mode')==='grid')
 const [bg,select]=useState(()=>setting(key+'bg')||'0')
 const [open,show]=useState(false)
 const painted=String(bg)!=='0'
 const style=React.useMemo(()=>painted?{background:paint(bg),backgroundAttachment:'fixed'}:undefined,[bg,painted])
 function mode(on){
  toggle(on)
  try{localStorage.setItem(key+'mode',on?'grid':'list')}catch{toast('Не удалось запомнить вид задач','error')}
 }
 const tools=<>
  <div className="view-switch" role="group" aria-label="Вид задач">
   <button type="button" aria-pressed={!grid} onClick={()=>mode(false)}><List size={16}/>Список</button>
   <button type="button" aria-pressed={grid} onClick={()=>mode(true)}><LayoutGrid size={16}/>Плашки</button>
  </div>
  <Button variant="secondary" icon={ImageIcon} onClick={()=>show(true)}>Фон</Button>
  {open&&<Wallpaper current={bg} close={()=>show(false)} save={v=>{localStorage.setItem(key+'bg',String(v));select(v);show(false)}}/>}
 </>
 return {grid,tools,page:{className:'page tk-list'+(grid?' tk-tiles':'')+(painted?' tk-painted':''),style}}
}
