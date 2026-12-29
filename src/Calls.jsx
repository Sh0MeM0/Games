import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeft,CheckSquare,Mic,MicOff,PhoneOff,Plus,UsersRound,Video,VideoOff,Volume2,WifiOff} from 'lucide-react'
import {api,useApp,Avatar,Badge,Button,Empty,Field,Modal,PageHeader,Spinner} from './ui'
import './Calls.css'

const active=(stream,kind)=>stream.getTracks().find(t=>t.kind===kind&&t.readyState==='live')
const flags=stream=>({mic:!!active(stream,'audio'),cam:!!active(stream,'video')})
const label=kind=>kind==='audio'?'Микрофон':'Камера'
const capture=kind=>navigator.mediaDevices.getUserMedia(kind==='audio'?
  {audio:{echoCancellation:true,noiseSuppression:true}}:
  {video:{width:{ideal:640},height:{ideal:360},frameRate:{ideal:20,max:30}}})

// Signaling is relayed by the main PC. Media goes only to LAN peers. A stable
// ordering of random peer ids chooses exactly one offerer for each pair.
function meeting(onChange,onIssue,onEnd){
  const media=new MediaStream()
  const links=new Map()
  let room=null,timer,closed=false,failures=0
  const address=()=>({id:room.id,peer:room.peer})
  const update=()=>{
    if(!closed&&room)onChange({...room,...flags(media),media,
      others:room.peers.filter(p=>p.id!==room.peer).map(p=>{
        const link=links.get(p.id)
        return {...p,stream:link?.stream,state:link?.pc.connectionState||'new'}
      })})
  }
  function stop(){
    if(closed)return
    closed=true;clearTimeout(timer)
    for(const t of media.getTracks())t.stop()
    for(const link of links.values())link.pc.close()
    links.clear()
    if(room)api('calls.leave',address()).catch(()=>{})
  }
  async function toggle(kind){
    if(closed)return
    const old=active(media,kind)
    if(old){media.removeTrack(old);old.stop()}
    else{
      let stream
      try{stream=await capture(kind)}
      catch{onIssue(label(kind)+(kind==='audio'?' недоступен':' недоступна')+'. Проверьте устройство и разрешения.');return}
      if(closed){for(const t of stream.getTracks())t.stop();return}
      const track=active(stream,kind)
      if(!track)return
      media.addTrack(track)
      track.onended=()=>{media.removeTrack(track);update()}
    }
    await Promise.all([...links.values()].map(l=>replace(l,kind)))
    update()
  }
  async function replace(link,kind){
    const channel=link.pc.getTransceivers().find(t=>t.receiver.track.kind===kind)
    if(channel&&!closed&&link.pc.connectionState!=='closed'){
      try{await channel.sender.replaceTrack(active(media,kind)||null)}
      catch{if(!closed)onIssue('Не удалось передать поток. Войдите во встречу повторно.')}
    }
  }
  function send(link,signal){
    if(closed||!links.has(link.id))return
    return api('calls.signal',{...address(),to:link.id,signal})
  }
  async function offer(link,restart=false){
    const {pc}=link
    if(pc.signalingState!=='stable'||closed)return
    const sdp=await pc.createOffer({iceRestart:restart})
    await pc.setLocalDescription(sdp)
    await send(link,{sdp:pc.localDescription.toJSON()})
  }
  async function connect(id){
    const pc=new RTCPeerConnection({iceServers:[],bundlePolicy:'max-bundle'})
    const link={id,pc,stream:new MediaStream(),initiator:room.peer<id,queue:[],retries:0}
    links.set(id,link)
    pc.ontrack=({track})=>{
      link.stream.addTrack(track)
      track.onunmute=update
      update()
    }
    pc.onicecandidate=({candidate})=>{
      if(candidate)send(link,{candidate:candidate.toJSON()})?.catch(()=>{})
    }
    pc.onconnectionstatechange=()=>{
      if(closed||!links.has(id))return
      update()
      if(link.initiator&&pc.connectionState==='failed'&&link.retries++<2)
        offer(link,true).catch(()=>{})
    }
    if(link.initiator){
      // Keep both channels negotiated even if the user joins muted, so
      // turning a device on later only needs replaceTrack, not another offer.
      for(const kind of ['audio','video']){
        pc.addTransceiver(kind,{direction:'sendrecv'})
        await replace(link,kind)
      }
      await offer(link)
    }
  }
  async function receive({from,signal}){
    const link=links.get(from)
    if(!link||!signal||closed)return
    const {pc}=link
    if(signal.sdp){
      const type=link.initiator?'answer':'offer'
      if(signal.sdp.type!==type)return
      await pc.setRemoteDescription(signal.sdp)
      if(!link.initiator){
        for(const t of pc.getTransceivers()){
          t.direction='sendrecv'
          await replace(link,t.receiver.track.kind)
        }
        await pc.setLocalDescription(await pc.createAnswer())
        await send(link,{sdp:pc.localDescription.toJSON()})
      }
      for(const c of link.queue.splice(0))await pc.addIceCandidate(c).catch(()=>{})
    }else if(signal.candidate){
      if(pc.remoteDescription)await pc.addIceCandidate(signal.candidate).catch(()=>{})
      else link.queue.push(signal.candidate)
    }
  }
  async function poll(){
    if(closed)return
    try{
      const data=await api('calls.poll',{...address(),...flags(media)})
      if(closed)return
      room.peers=data.peers
      for(const [id,link] of links)if(!room.peers.some(p=>p.id===id)){
        links.delete(id);link.pc.close()
      }
      for(const p of room.peers){
        if(closed)return
        if(p.id!==room.peer&&!links.has(p.id))await connect(p.id)
      }
      for(const message of data.messages){
        try{await receive(message)}catch{if(!closed)onIssue('Сбой соединения с участником. Попробуйте войти снова.')}
      }
      failures=0;update()
    }catch(e){
      if(closed)return
      if(++failures>=5||e.message.includes('завершено')){
        stop();onEnd(e.message);return
      }
    }
    if(!closed)timer=setTimeout(poll,failures?1400:650)
  }
  async function start(params){
    for(const [want,kind] of [[params.mic,'audio'],[params.cam,'video']]){
      if(closed)return
      if(want)await toggle(kind)
    }
    if(closed)return
    room=await api('calls.join',{...params,...flags(media)})
    if(closed){api('calls.leave',address()).catch(()=>{});return}
    update();poll()
  }
  return {start,stop,toggle}
}

function VideoTile({self,person,stream,cam,mic,state}){
  const element=useRef(null)
  const [blocked,setBlocked]=useState(false)
  const failed=!self&&state==='failed'
  const ready=self||state==='connected'
  useEffect(()=>{
    const video=element.current
    if(!stream)return
    const play=()=>video.play().then(()=>setBlocked(false)).catch(e=>{if(e.name==='NotAllowedError')setBlocked(true)})
    video.srcObject=stream
    stream.addEventListener('addtrack',play)
    play()
    return ()=>{stream.removeEventListener('addtrack',play);video.srcObject=null}
  },[stream])
  const Icon=mic?Mic:MicOff
  return <section className={'vc-tile'+(self?' vc-self':'')} data-connected={ready}>
    <video autoPlay playsInline muted={!!self} ref={element} style={{opacity:cam&&ready?1:0}}/>
    {(!cam||!ready)&&<Avatar user={person} size={70}/>}
    {!ready&&<span className="vc-connecting">{failed?<><WifiOff size={16}/> Нет соединения</>:'Подключение…'}</span>}
    {blocked&&<Button className="vc-sound" icon={Volume2} size="sm" onClick={()=>element.current.play().then(()=>setBlocked(false)).catch(()=>{})}>Включить звук</Button>}
    <div className="vc-label"><Icon size={15}/><span>{person.name}{self?' (вы)':''}</span></div>
  </section>
}

function Confirm({draft,onCancel,onStart,loading,error}){
  const [title,setTitle]=useState(draft.title||'')
  const [mic,toggleMic]=useState(true),[cam,toggleCam]=useState(true)
  const joining=!!draft.id||!!draft.taskId
  return <Modal title={joining?'Войти во встречу':'Новая видеовстреча'} onClose={onCancel} footer={<>
    <Button variant="secondary" onClick={onCancel}>Отмена</Button>
    <Button icon={Video} disabled={loading||!title.trim()} onClick={()=>onStart({id:draft.id,taskId:draft.taskId,title:title.trim(),mic,cam})}>
      {loading?'Подключение…':joining?'Войти':'Начать встречу'}
    </Button>
  </>}>
    <div className="vc-confirm">
      {joining?<h3>{title}</h3>:<Field label="Название встречи"><input maxLength={240} placeholder="Например, планёрка" value={title} onChange={e=>setTitle(e.target.value)}/></Field>}
      <p>{draft.taskId?'Встреча доступна участникам задачи и директору.':'Все сотрудники увидят встречу и смогут присоединиться в разделе «Видеовстречи».'}</p>
      <label><Mic size={18}/>Микрофон<input type="checkbox" checked={mic} disabled={loading} onChange={()=>toggleMic(!mic)}/></label>
      <label><Video size={18}/>Камера<input type="checkbox" checked={cam} disabled={loading} onChange={()=>toggleCam(!cam)}/></label>
      {error&&<p role="alert" className="text-error">{error}</p>}
    </div>
  </Modal>
}

export default function Calls(){
  const {me,people,route,toast,navigate}=useApp()
  const [rooms,setRooms]=useState(null),[room,setRoom]=useState(null)
  const [draft,setDraft]=useState(route.taskId?{taskId:route.taskId,title:route.title}:null)
  const [loading,setLoading]=useState(false),[error,setError]=useState(''),[listError,setListError]=useState('')
  const session=useRef(null)
  const person=id=>people.find(p=>p.id===id)||{id,name:'Участник'}
  function leave(){
    session.current?.stop();session.current=null
    setRoom(null);setDraft(null);setLoading(false);setError('');setRooms(null)
  }
  useEffect(()=>{
    const unsub=window.orbit?.onVisibility(v=>{if(!v)leave()})
    const unload=()=>session.current?.stop()
    window.addEventListener('pagehide',unload)
    return ()=>{unsub?.();window.removeEventListener('pagehide',unload);unload();session.current=null}
  },[])
  useEffect(()=>{
    if(room)return
    let valid=true,timer
    async function read(){
      try{
        const list=await api('calls.list')
        if(valid){setRooms(list);setListError('')}
      }catch(e){if(valid)setListError(e.message)}
      if(valid)timer=setTimeout(read,2500)
    }
    read()
    return ()=>{clearTimeout(timer);valid=false}
  },[!!room,!!draft])
  async function join(params){
    if(session.current)return
    if(!window.RTCPeerConnection||!window.MediaStream){setError('Видеосвязь недоступна на этом устройстве');return}
    setLoading(true);setError('')
    const call=meeting(data=>{setDraft(null);setRoom(data)},msg=>toast(msg,'error'),msg=>{leave();toast(msg,'error')})
    session.current=call
    try{await call.start(params)}
    catch(e){
      call.stop()
      if(session.current===call){session.current=null;setLoading(false);setError(e.message)}
    }
  }
  async function toggle(kind){
    if(!session.current)return
    setLoading(true)
    try{await session.current.toggle(kind)}finally{setLoading(false)}
  }
  useEffect(()=>{if(room)setLoading(false)},[!!room])
  if(room){
    const mic=room.mic?'Выключить микрофон':'Включить микрофон',cam=room.cam?'Выключить камеру':'Включить камеру'
    return <div className="page vc-page">
      <PageHeader title={room.title} actions={<Badge tone="green"><UsersRound size={15}/> Участников · {room.peers.length}</Badge>}/>
      <div className={'vc-stage vc-size-'+Math.min(5,room.peers.length)}>
        <VideoTile self person={me} stream={room.media} mic={room.mic} cam={room.cam}/>
        {room.others.map(peer=><VideoTile key={peer.id} person={person(peer.userId)} {...peer}/>)}
      </div>
      {!room.others.length&&<p className="vc-wait">Вы первый участник. Коллеги могут войти через раздел «Видеовстречи».</p>}
      <div className="vc-controls">
        <Button variant={room.mic?'secondary':'ghost'} icon={room.mic?Mic:MicOff} aria-label={mic} title={mic} disabled={loading} onClick={()=>toggle('audio')}>Микрофон</Button>
        <Button variant={room.cam?'secondary':'ghost'} icon={room.cam?Video:VideoOff} aria-label={cam} title={cam} disabled={loading} onClick={()=>toggle('video')}>Камера</Button>
        <Button variant="danger" icon={PhoneOff} onClick={leave}>Выйти</Button>
      </div>
    </div>
  }
  const create=<Button icon={Plus} onClick={()=>setDraft({})}>Новая встреча</Button>
  return <div className="page vc-page">
    <PageHeader title="Видеовстречи" actions={create}/>
    {route.taskId&&<Button className="vc-back" icon={ArrowLeft} variant="ghost" size="sm" onClick={()=>navigate('tasks',{id:route.taskId})}>Вернуться к задаче</Button>}
    <div className="panel vc-list">
      <h3>Сейчас идут {rooms?.length>0&&<Badge>{rooms.length}</Badge>}</h3>
      {listError?<Empty icon={WifiOff} title="Не удалось загрузить встречи" text={listError}/>:!rooms?<Spinner/>:rooms.length?rooms.map(r=>
        <div className="vc-row" key={r.id}>
          <div className="vc-symbol"><Video size={21}/></div>
          <div className="vc-info"><b>{r.title}</b><small>{r.taskId?<><CheckSquare size={13}/> По задаче</>:'Общая встреча'} · Участников {r.peers.length}</small></div>
          <div className="vc-members">{r.peers.slice(0,4).map(p=><Avatar key={p.id} user={person(p.userId)} size={32}/>)}</div>
          <Button size="sm" variant="secondary" onClick={()=>setDraft(r)}>Присоединиться</Button>
        </div>):<Empty icon={Video} title="Активных встреч нет" text="Начните встречу для всех сотрудников или откройте видеозвонок в чате задачи."/>}
    </div>
    {draft&&<Confirm draft={draft} onCancel={leave} onStart={join} loading={loading} error={error}/>}
  </div>
}
