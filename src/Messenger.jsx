import {authorStyle} from './MessageMarks'
import React,{useEffect,useState,useRef,useMemo} from 'react'
import {MessageCircle,UsersRound,UserRoundPlus,Search,Paperclip,SendHorizontal,Download,FileText,X,ArrowLeft} from 'lucide-react'
import {PageHeader,Avatar,Empty,Modal,Button,IconButton,Field,api,demo,errorText,useApp} from './ui'
import './Messenger.css'
const sizeLabel=n=>n<1024?n+' Б':n<1048576?Math.ceil(n/1024)+' КБ':(n/1048576).toFixed(1)+' МБ'
const clock=n=>new Date(n).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})
import {messageDay as day,useMessageMarks} from './MessageMarks'
import {gifText,GifPicker,MessageText,Preview,pictureType,useChatBackground} from './ChatMedia'
const title=(r,me,people)=>r.direct?people.get(r.members.find(id=>id!==me.id))?.name||'Сотрудник':r.title
const member=(id,people)=>people.get(id)||{id,name:'Сотрудник'}
function Portrait({room,me,people}){
 return room.direct?<Avatar size={40} user={member(room.members.find(x=>x!==me.id),people)}/>:<span className="msg-icon"><UsersRound size={21}/></span>
}
function Members({mode,room,close,select}){
 const {me,people}=useApp()
 const edit=mode==='edit',direct=mode==='direct'
 const [name,set]=useState(room?.title||''),[filter,search]=useState('')
 const [ids,choose]=useState(edit?room.members.filter(id=>id!==me.id):[])
 const [error,fail]=useState(''),[busy,lock]=useState(false)
 const staff=people.filter(p=>p.status==='active'&&p.id!==me.id)
 const all=staff.length>0&&staff.every(p=>ids.includes(p.id))
 const candidates=staff.filter(p=>(p.name+' '+p.position).toLowerCase().includes(filter.trim().toLowerCase()))
 const [limit,more]=useState(60)
 async function save(){
   lock(true);fail('')
   try{
     if(edit)await api('chat.members',{room:room.id,members:ids,previous:room.members})
     const id=edit?room.id:(await api('chat.start',{direct,title:name,members:ids})).id
     await select(id);close()
   }catch(e){fail(e.message);lock(false)}
 }
 return <Modal title={edit?'Участники группы':direct?'Личное сообщение':'Новая группа'} onClose={close} footer={<>
   <Button variant="secondary" onClick={close}>Отмена</Button>
   <Button disabled={busy||(!edit&&!ids.length)||(!edit&&!direct&&!name.trim())} onClick={save}>{edit?'Сохранить':direct?'Открыть чат':'Создать группу'}</Button></>}>
   <div className="stack">
    {!direct&&!edit&&<Field label="Название группы"><input placeholder="Например, проектный отдел" value={name} onChange={e=>set(e.target.value)} maxLength={90}/></Field>}
    {!direct&&<small>Выбрано · {ids.length}. Чат видят только создатель и приглашённые участники. Новые участники увидят сообщения с момента добавления. {edit?'Снимите отметку, чтобы исключить человека.':''}</small>}
    <input type="search" placeholder="Поиск по имени или должности" value={filter} onChange={e=>{search(e.target.value);more(60)}}/>
    {!direct&&<div className="row between"><Button size="sm" variant="secondary" disabled={busy||!staff.length||staff.length>300} onClick={()=>choose(all?[]:staff.map(p=>p.id))}>{all?'Снять выбор':'Выбрать всех'}</Button><small>{staff.length>300?'До 300 участников помимо вас':'Все сотрудники · '+staff.length}</small></div>}
    <div className="msg-pick">{candidates.slice(0,limit).map(p=><label key={p.id} className="row">
      <input type={direct?'radio':'checkbox'} name="selected" checked={ids.includes(p.id)} onChange={e=>choose(direct?[p.id]:e.target.checked?[...ids,p.id]:ids.filter(x=>x!==p.id))}/>
      <Avatar user={p} size={34}/><span><b>{p.name}</b><small>{p.position}</small></span>
    </label>)}
    {!candidates.length&&<p className="note">Нет подходящих сотрудников</p>}
    {limit<candidates.length&&<Button variant="ghost" onClick={()=>more(limit+60)}>Показать ещё</Button>}</div>
    {error&&<p className="text-error">{error}</p>}
   </div>
 </Modal>
}
function convertFile(file){
 return new Promise((ok,fail)=>{
   const reader=new FileReader()
   reader.onload=()=>ok({name:file.name,data:String(reader.result).split(',')[1]})
   reader.onerror=()=>fail(Error('Не удалось прочитать файл'))
   reader.readAsDataURL(file)
 })
}
function Thread({room,who,back,manage,update,online}){
 const {me,toast}=useApp()
 const [items,set]=useState([]),[older,more]=useState(false),[busy,lock]=useState(false),[error,fail]=useState('')
 const [text,type]=useState(''),[file,pick]=useState(null),[members,toggle]=useState(false)
 const list=useRef(),box=useRef(),input=useRef(),rowId=useRef(0),wantEnd=useRef(true),seq=useRef(0)
 const direct=room.direct,canEdit=room.owner===me.id
 const inactive=direct&&room.members.some(id=>who.get(id)?.status!=='active')
 const marks=useMessageMarks(list,items,{kind:'chat',id:room.id,since:room.since},!inactive)
 const background=useChatBackground(room)
 const [gifs,chooseGif]=useState(false),[preview,display]=useState(null)
 async function load(before){
   const current=++seq.current
   try{
     const page=await api('chat.messages',{room:room.id,since:room.since,before})
     if(current!==seq.current||!list.current)return
     fail('')
     const el=list.current, oldHeight=el.scrollHeight
     const end=el.scrollHeight-el.scrollTop-el.clientHeight<80
     if(before){
       set(old=>[...page.items,...old]);more(page.more)
       requestAnimationFrame(()=>{el.scrollTop+=el.scrollHeight-oldHeight})
     }else{
       const tail=page.items.at(-1)?.id||0
       if(rowId.current!==tail){
         rowId.current=tail
         set(old=>{
           if(!old.length||!page.items.some(m=>m.id===old[0].id)&&old.at(-1)?.id<page.items[0]?.id)return page.items
           const earlier=old.filter(m=>m.id<(page.items[0]?.id||0)&&!m.pending)
           return [...earlier,...page.items]
         })
         if(!items.length)more(page.more)
         if(end||wantEnd.current)requestAnimationFrame(()=>{el.scrollTop=el.scrollHeight})
         wantEnd.current=false
       }
       const read=page.items.filter(m=>!m.pending).at(-1)?.id
       if(read&&read>room.seen&&room.unread&&!document.hidden&&document.hasFocus()){
         await api('chat.read',{room:room.id,lastId:read});update()
       }
     }
    }catch(e){
     if(current!==seq.current)return
     if(/нет доступа|чат недоступен|сеанс завершён/i.test(e.message)){
       set([]);more(false);toggle(false);rowId.current=0;update()
     }
     fail(e.message)
   }
 }
 useEffect(()=>{
   load()
   const timer=setInterval(()=>{if(!document.hidden)load()},2500)
   return ()=>{++seq.current;clearInterval(timer)}
 },[room.id,room.latest?.id,room.seen,room.unread])
 async function send(e,gif){
   e?.preventDefault()
   if(busy||(!gif&&!text.trim()&&!file))return
   lock(true)
   try{
     await api('chat.send',{room:room.id,since:room.since,text:gif||text.trim(),file:!gif&&file?await convertFile(file):null})
     if(!gif){type('');pick(null)}
     wantEnd.current=true
     await load();await update()
   }catch(e){toast(e.message,'error')}finally{lock(false);requestAnimationFrame(()=>input.current?.focus())}
 }
 async function save(m){
   try{
     const p={room:room.id,id:m.id}
     if(!demo){
       const filename=await window.orbit.saveAttachment(p)
       if(filename)toast('Сохранён файл «'+filename+'»')
       return
     }
     const data=await api('chat.file',p)
     const link=document.createElement('a')
     link.download=data.name
     link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(data.data),c=>c.charCodeAt(0))]))
     link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
   }catch(e){toast(errorText(e),'error')}
 }
 return <section className="msg-thread">
   <div className="msg-head row">
     <IconButton className="msg-back" icon={ArrowLeft} label="К списку чатов" onClick={back}/>
     <Portrait room={room} me={me} people={who}/>
     <div className="msg-name"><b>{title(room,me,who)}</b>
       {direct?<small>{inactive?'Сотрудник в архиве':'Личная переписка'}</small>:<button className="text-link" onClick={()=>toggle(true)}>Участники · {room.members.length}</button>}
     </div>
     {background.button}
     {canEdit&&<IconButton label="Изменить состав группы" disabled={!online} icon={UserRoundPlus} onClick={manage}/>}
   </div>
   <div ref={list} className="msg-scroller" style={background.style}>
     {older&&items.length>0&&<Button size="sm" variant="ghost" onClick={()=>load(items[0].id)}>Ранние сообщения</Button>}
     {!items.length&&!error&&<Empty icon={MessageCircle} title="Начните переписку" text="Отправьте первое сообщение или прикрепите файл."/>}
     {items.map((m,i)=>{
       const mine=m.author===me.id,author=member(m.author,who),same=i&&day(items[i-1].at)===day(m.at)
       return <React.Fragment key={m.id}>
         {!same&&<div className="msg-day">{day(m.at)}</div>}
         <div style={authorStyle(m.author)} className={'msg-line'+(mine?' mine':'')+(same&&items[i-1].author!==m.author?' changed-writer':'')}>
           {!mine&&!direct&&<Avatar user={author} size={28}/>}
           <div className="msg-bubble" {...marks.bind(m)}>
             {!mine&&!direct&&<b>{author.name}</b>}
             {!!m.text&&<MessageText text={m.text}/>}
             {m.name&&pictureType(m.name)&&<button type="button" className="msg-picture" onClick={()=>display(m)}>{pictureType(m.name)==='gif'?'Показать GIF':'Открыть изображение'}</button>}
             {m.name&&<button className="msg-attachment row" title={online?'Сохранить файл':'Сохранить локальную копию'} onClick={()=>save(m)}><FileText size={23}/><span>{m.name}<small>{sizeLabel(m.size)}</small></span><Download size={16}/></button>}
             {marks.footer(m,clock(m.at))}
           </div>
         </div>
       </React.Fragment>
     })}
     {error&&<p className="text-error">{error}</p>}
   </div>
   {marks.popup}
   {gifs&&<GifPicker choose={i=>{chooseGif(false);send(null,gifText(i))}} close={()=>chooseGif(false)}/>}
   {preview&&<Preview room={room.id} m={preview} close={()=>display(null)}/>}
   {!inactive&&<form className="msg-form" onSubmit={send}>
     {file&&<div className="row msg-file"><Paperclip size={15}/><span className="clamp">{file.name}</span><small>{sizeLabel(file.size)}</small><IconButton icon={X} label="Убрать файл" onClick={()=>pick(null)}/></div>}
     <div className="row">
      <input hidden ref={box} type="file" onChange={e=>{
        const f=e.target.files[0];e.target.value=''
        if(f&&(!f.size||f.size>5242880))toast('Выберите непустой файл до 5 МБ','error')
        else if(f)pick(f)
      }}/>
      <IconButton icon={Paperclip} label="Прикрепить файл до 5 МБ" size={21} disabled={busy} onClick={()=>box.current.click()}/>
      <button className="msg-gif-button" type="button" disabled={busy} onClick={()=>chooseGif(true)} title="Выбрать GIF">GIF</button>
      <textarea value={text} ref={input} rows={2} placeholder={online?'Напишите сообщение…':'Сообщение отправится при подключении…'} maxLength={4000} disabled={busy} onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing)send(e)}}/>
      <IconButton className="msg-send" type="submit" icon={SendHorizontal} label="Отправить" disabled={busy||(!file&&!text.trim())}/>
     </div>
   </form>}
   {members&&<Modal title="Участники группы" onClose={()=>toggle(false)}><div className="msg-pick">{room.members.map(id=><label key={id} className="row"><Avatar user={member(id,who)} size={32}/>{member(id,who).name}{room.owner===id&&<small>Создатель</small>}</label>)}</div></Modal>}
 </section>
}
export default function Messenger(){
 const {me,people,info,rooms=[],reloadRooms,route}=useApp()
 const who=useMemo(()=>new Map(people.map(p=>[p.id,p])),[people])
 const [current,select]=useState(route.room),[mode,edit]=useState(null),[q,search]=useState('')
 const online=!info.sync||info.sync.online
 useEffect(()=>{if(route.room)select(route.room)},[route])
 const room=rooms.find(r=>r.id===current)
 useEffect(()=>{if(room&&!room.unread)window.orbit?.opened?.('messages',room.id)},[room?.id,room?.unread])
 const shown=rooms.filter(r=>title(r,me,who).toLowerCase().includes(q.trim().toLowerCase()))
 return <div className="page msg-page">
   <PageHeader title="Мессенджер" actions={<>
      <Button variant="secondary" icon={UsersRound} disabled={!online} onClick={()=>edit('group')}>Новая группа</Button>
      <Button icon={MessageCircle} disabled={!online} onClick={()=>edit('direct')}>Написать</Button>
   </>}/>
   <div className={'panel msg-layout'+(room?' inside':'')}>
    <section className="msg-sidebar">
      <div className="msg-find"><Search size={16}/><input aria-label="Поиск чатов" placeholder="Найти чат" type="search" value={q} onChange={e=>search(e.target.value)}/></div>
      <div className="msg-list">
       {!shown.length&&<p className="note">{q?'Чатов не найдено':'Здесь появятся ваши чаты'}</p>}
       {shown.map(r=><button key={r.id} className="msg-row row" aria-pressed={current===r.id} onClick={()=>select(r.id)}>
         <Portrait room={r} me={me} people={who}/>
         <span className="msg-name"><b>{title(r,me,who)}</b><small>{r.latest?.text||r.latest?.name||(r.direct?'Личная переписка':'Новая группа')}</small></span>
         <span className="msg-meta"><small>{clock(r.latest?.at||r.created)}</small>{!!r.unread&&<b>{r.unread}</b>}</span>
       </button>)}
      </div>
    </section>
    {room?<Thread key={[me.id,room.id,room.since].join(':')} room={room} who={who} back={()=>select(null)} online={online} manage={()=>edit('edit')} update={reloadRooms}/>:
      <Empty icon={MessageCircle} title={rooms.length?'Выберите чат':'Личные и групповые чаты'} text={online?'Обсуждайте работу и обменивайтесь файлами до 5 МБ.':'Для создания чата дождитесь подключения к основному ПК.'} action={online&&<Button variant="secondary" onClick={()=>edit('direct')}>Выбрать собеседника</Button>}/>}
   </div>
   {mode&&(mode!=='edit'||room)&&<Members mode={mode} room={mode==='edit'?room:null} close={()=>edit(null)} select={async id=>{await reloadRooms();select(id);search('')}}/>}
 </div>
}
