import React,{useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Check,CheckCheck,Clock3,SmilePlus} from 'lucide-react'
import {api,Avatar,useApp} from './ui'
import './MessageMarks.css'

// Persistent identity across private, group and task threads. Dark ink on white.
export function authorStyle(id){
 const hue=Math.round((Number(id)*137.508+224)%360)
 return {'--ink-name':'hsl('+hue+' 69% '+(hue>45&&hue<184?24:34)+'%)','--ink-edge':'hsl('+hue+' 61% 45%)'}
}
const choices=['👍','❤️','😂','🔥','👏','🎉','😮','😢','👎','🙏']
const empty={seen:[],reactions:[]}
const dateFmt=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'})
export const messageDay=at=>dateFmt.format(at).replace(/^./,x=>x.toUpperCase()).replace(/ г\.$/,'')
const stable=m=>!m.pending&&m.id<1e12

export function useMessageMarks(root,items,topic,canReact=true,keepBottom){
 const {me,people,toast}=useApp()
 const [data,set]=useState({}),[menu,open]=useState(null)
 const busy=useRef(false),stamp=useRef(0),pull=useRef(null)
 const token=[me.id,topic.kind,topic.id,topic.since].join('/')
 const first=items[0]?.id,last=items.at(-1)?.id
 useEffect(()=>{set({});open(null)},[token])
 useEffect(()=>{
   const el=root.current
   if(!el)return
   let timer,poll,stopped=false,loading=false
   const viewed=new Set(),visible=new Map()
   const observing=new IntersectionObserver(entries=>{
     for(const e of entries){
       const id=Number(e.target.dataset.message)
       if(e.isIntersecting&&e.intersectionRect.height>=Math.min(16,e.boundingClientRect.height/2))visible.set(id,e.target)
       else visible.delete(id)
     }
     schedule()
   },{root:el,threshold:[0,.01,.25,.5,1]})
   const active=()=>!document.hidden&&document.hasFocus()&&el.clientHeight&&!document.querySelector('dialog[open]')
   async function load(){
     if(stopped||loading||!active()||!visible.size||busy.current)return
     const seq=stamp.current
     const ids=Array.from(visible.keys()).slice(-80)
     loading=true
     try{
       const unread=ids.filter(id=>!viewed.has(id)&&visible.get(id)?.dataset.mine==='false')
       if(unread.length){
         await api('messages.seen',{...topic,ids:unread})
         unread.forEach(id=>viewed.add(id))
       }
       if(stopped||seq!==stamp.current)return
       const values=await api('messages.info',{...topic,ids})
       if(stopped||seq!==stamp.current||!values)return
       set(old=>ids.some(id=>JSON.stringify(old[id])!==JSON.stringify(values[id]))?{...old,...values}:old)
       if(keepBottom?.current)requestAnimationFrame(()=>{if(!stopped&&keepBottom.current)el.scrollTop=el.scrollHeight})
     }catch(e){
       if(!stopped&&/Нет доступа|Чат недоступен|Сеанс завершён/i.test(e.message)){set({});open(null)}
     }finally{loading=false}
   }
   function schedule(){clearTimeout(timer);timer=setTimeout(load,320)}
   el.querySelectorAll('[data-message]').forEach(node=>observing.observe(node))
   poll=setInterval(load,4000);pull.current=schedule
   window.addEventListener('focus',schedule)
   document.addEventListener('visibilitychange',schedule)
   return ()=>{stopped=true;clearTimeout(timer);clearInterval(poll);observing.disconnect()
     window.removeEventListener('focus',schedule);document.removeEventListener('visibilitychange',schedule)}
 },[token,first,last,items.length])
 useEffect(()=>{
   if(!menu)return
   const dismiss=()=>open(null),escape=e=>{if(e.key==='Escape')dismiss()}
   window.addEventListener('keydown',escape);window.addEventListener('resize',dismiss);window.addEventListener('blur',dismiss)
   return ()=>{window.removeEventListener('keydown',escape);window.removeEventListener('resize',dismiss);window.removeEventListener('blur',dismiss)}
 },[menu])
 const person=id=>people.find(p=>p.id===id)||{id,name:'Сотрудник № '+id}
 const name=id=>person(id).name
 const own=m=>(m.author??m.authorId)===me.id
 const mine=v=>v.reactions.find(([id])=>id===me.id)?.[1]
 async function react(id,emoji){
   if(busy.current||!canReact)return
   const next=mine(data[id]||empty)===emoji?'':emoji
   busy.current=true;stamp.current++;open(null)
   try{
     await api('messages.react',{...topic,ids:[id],emoji:next})
     set(old=>{
       const value=old[id]||empty,reactions=value.reactions.filter(([u])=>u!==me.id)
       if(next)reactions.push([me.id,next])
       return {...old,[id]:{...value,reactions}}
     })
   }catch(e){toast(e.message,'error')}finally{busy.current=false;pull.current?.()}
 }
 function show(e,m){
   e.preventDefault();e.stopPropagation()
   const b=e.currentTarget.getBoundingClientRect()
   open({id:m.id,x:Math.max(8,Math.min(innerWidth-300,(e.clientX||b.left)-120)),y:Math.max(8,Math.min(innerHeight-320,(e.clientY||b.bottom)+6))})
 }
 function bind(m){
   if(!stable(m))return {}
   return {'data-message':m.id,'data-mine':String(own(m)),onContextMenu:e=>show(e,m)}
 }
 function footer(m,time){
   const value=data[m.id]||empty,seen=value.seen
   const hint=stable(m)?seen.length?'Просмотрено · '+seen.map(name).join(', '):'Доставлено на основной ПК. Пока никто не просмотрел':'Ожидает отправки'
   const groups=new Map()
   for(const [id,emoji] of value.reactions)groups.set(emoji,[...(groups.get(emoji)||[]),id])
   return <span className="marks-footer">
     {[...groups].map(([emoji,users])=><button type="button" className="mark-chip" key={emoji} aria-pressed={users.includes(me.id)} title={users.map(name).join(', ')} onClick={e=>canReact?react(m.id,emoji):show(e,m)}>
       {emoji}{users.slice(0,2).map(id=><Avatar key={id} user={person(id)} size={18}/>)}{users.length>2&&'+'+(users.length-2)}</button>)}
     {stable(m)&&canReact&&<button type="button" className="marks-add" aria-label="Реакции" title="Реакции и просмотры" onClick={e=>show(e,m)}><SmilePlus size={15}/></button>}
     <button type="button" className={'marks-time'+(seen.length?' viewed':'')} title={own(m)?hint:'Посмотреть реакции и просмотры'} disabled={!stable(m)} onClick={e=>show(e,m)}>
       {time}{own(m)&&(!stable(m)?<Clock3 size={13}/>:seen.length?<CheckCheck size={17}/>:<Check size={15}/>)}
     </button>
   </span>
 }
 const selected=menu&&items.find(m=>m.id===menu.id)
 const details=data[menu?.id]||empty
 const popup=selected&&createPortal(<div className="marks-cover" onClick={()=>open(null)} onContextMenu={e=>{e.preventDefault();open(null)}}>
   <div role="dialog" aria-label="Реакции и просмотры" className="marks-popup" style={{left:menu.x,top:menu.y}} onClick={e=>e.stopPropagation()}>
     {canReact&&<div className="marks-choose">{choices.map(em=><button key={em} type="button" aria-pressed={mine(details)===em} onClick={()=>react(selected.id,em)} title={mine(details)===em?'Убрать реакцию':'Поставить '+em}>{em}</button>)}</div>}
     <strong><CheckCheck size={16}/> Просмотрено · {details.seen.length}</strong>
     {!details.seen.length&&<small>Пока нет отметок о просмотре</small>}
     {[...new Set([...details.seen,...details.reactions.map(([id])=>id)])].map(id=><div className="mark-person" key={id}>
       <Avatar size={24} user={person(id)}/><span>{name(id)}</span>{details.reactions.find(([u])=>id===u)?.[1]}{details.seen.includes(id)&&<CheckCheck size={15}/>}
     </div>)}
   </div>
 </div>,document.body)
 return {bind,footer,popup}
}
