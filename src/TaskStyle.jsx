import React,{useRef,useState} from 'react'
import {LayoutGrid,Table2,List,ImagePlus,Image as ImageIcon,Check} from 'lucide-react'
import {Button,Modal} from './ui'
import {imageTypes,picture} from './pictures'
import {themes,categories} from './wallpapers'
export function paint(value){
 return themes[value]?.[1]||(/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(value)?'url("'+value+'") center / cover no-repeat':themes[0][1])
}
function setting(key){
 try{return localStorage.getItem(key)}catch{return null}
}
export function Wallpaper({title="Фон задач",current,save,close}){
 const ref=useRef(),[value,set]=useState(current),[error,fail]=useState(''),[busy,wait]=useState(false)
 const [category,change]=useState(themes[current]?.[2]||categories[0])
 const source=String(value).startsWith('data:')
 async function choose(e){
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  try{wait(true);fail('');set(await picture(file))}catch(e){fail(e.message)}finally{wait(false)}
 }
 return <Modal title={title} width={670} onClose={close} footer={<>
  <Button variant="secondary" onClick={close}>Отмена</Button>
  <Button disabled={busy} onClick={()=>{try{save(value)}catch{fail('Недостаточно места для фона. Выберите изображение поменьше.')}}}>Применить</Button></>}>
   <div className="stack">
    <div className="view-switch wall-tabs" role="group" aria-label="Категории фонов">
     {categories.map(group=><button type="button" key={group} aria-pressed={category===group}
      onClick={()=>change(group)}>{group}</button>)}
    </div>
    <div className="wall-themes">{themes.map(([name,color,group=categories[0]],i)=>category===group&&<button type="button" aria-pressed={String(value)===String(i)} key={name}
     onClick={()=>{set(i);fail('')}} disabled={busy}><span style={{background:color,backgroundSize:group===categories[0]||group===categories[3]?undefined:"84px auto"}}>{String(value)===String(i)&&<Check size={21}/>}</span>{name}</button>)}</div>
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
 const [meeting,plan]=useState(false)
 const [grid,toggle]=useState(()=>setting(key+'mode')==='grid')
 const [bg,select]=useState(()=>setting(key+'bg')||'0')
 const [open,show]=useState(false)
 const painted=String(bg)!=='0'
 const style=React.useMemo(()=>painted?{background:paint(bg),backgroundAttachment:themes[bg]?.[2]?'scroll':'fixed'}:undefined,[bg,painted])
 function mode(on){
  plan(false);toggle(on)
  try{localStorage.setItem(key+'mode',on?'grid':'list')}catch{toast('Не удалось запомнить вид задач','error')}
 }
 const tools=<>
  <div className="view-switch" role="group" aria-label="Вид задач">
   <button type="button" title="Список задач для планёрки" aria-pressed={meeting} onClick={()=>plan(true)}><Table2 size={16}/>Планёрка</button>
   <button type="button" aria-pressed={!meeting&&!grid} onClick={()=>mode(false)}><List size={16}/>Список</button>
   <button type="button" aria-pressed={!meeting&&grid} onClick={()=>mode(true)}><LayoutGrid size={16}/>Плашки</button>
  </div>
  <Button variant="secondary" icon={ImageIcon} onClick={()=>show(true)}>Фон</Button>
  {open&&<Wallpaper current={bg} close={()=>show(false)} save={v=>{localStorage.setItem(key+'bg',String(v));select(v);show(false)}}/>}
 </>
 return {grid,meeting,tools,page:{className:'page tk-list'+(grid?' tk-tiles':'')+(painted?' tk-painted':''),style}}
}
