import React,{useEffect,useState} from 'react'
import {TicketCheck} from 'lucide-react'

// Same public reference on the invitation, the saved HTML and the recipient PC.
// It is a display hint only and never authorizes a request.
export function InvitationNumber({link}){
 const [entry,set]=useState(null)
 useEffect(()=>{
  let active=true
  crypto.subtle.digest('SHA-256',new TextEncoder().encode(link)).then(bytes=>{
    const hex=Array.from(new Uint8Array(bytes,0,5),v=>v.toString(16).padStart(2,'0')).join('').toUpperCase()
    if(active)set({link,number:hex.slice(0,5)+'-'+hex.slice(5)})
  }).catch(()=>{})
  return ()=>{active=false}
 },[link])
 return <span className="invite-number"><TicketCheck size={17}/>Приглашение № <strong>{entry?.link===link?entry.number:'…'}</strong></span>
}

export function JoinProgress({state}){
 const [remaining,tick]=useState(0)
 useEffect(()=>{
  tick(state?.seconds||0)
  if(!state?.seconds)return
  const timer=setInterval(()=>tick(x=>Math.max(0,x-1)),1000)
  return ()=>clearInterval(timer)
 },[state])
 return <p className="note" role="status">{state?.seconds?
  'Ждём сеть. Следующая попытка через '+remaining+' с. Оставьте окно открытым.':
  'Связываемся с основным ПК'+(state?' · попытка '+state.attempt+' из '+state.limit:'…')}</p>
}
