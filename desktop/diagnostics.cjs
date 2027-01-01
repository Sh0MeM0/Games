'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {version}=require('../package.json')

// Only known constants and numeric locations can reach disk. Error messages,
// arbitrary filenames, function names and request/response data are not safe.
const modules=new Set(('desktop/host desktop/host-worker desktop/mail desktop/updates desktop/release desktop/main desktop/preload desktop/print desktop/replica desktop/transport desktop/storage desktop/notifications desktop/internet desktop/join desktop/cloud desktop/link-windows desktop/link-tab desktop/link-browser desktop/parallel desktop/automatic desktop/internet-worker desktop/windows-icon server/index server/tasks server/sync server/notices server/profile server/positions server/reports server/chat server/tls server/calls').split(' '))
const operations=new Set(('startup mail shutdown update transfer restore server internet sync notifications renderer rendererCrash preload main promise child time notification testNotification saveAttachment saveInvitation configure linkTab checkLink joinLink moveData print problems dismiss status host connect call rebind disconnect autostart openBackups openLogs').split(' '))
const codes=new Set(('LINK_WS LINK_WS_HTTP LINK_WS_DENIED LINK_WS_OFFLINE LINK_WS_TIMEOUT LINK_WINDOWS LINK_TAB LINK_BROWSER LINK_EDGE LINK_NETWORK LINK_HTTP LINK_OFFLINE LINK_TIMEOUT LINK_DENIED LINK_BUSY LINK_DNS LINK_TLS LINK_PROXY LINK_OLD PEER_BUSY PEER_NOT_FOUND CONNECT_TIMEOUT PEER_CONNECTION_FAILED REMOTE_ABORTED HOLEPUNCH_ABORTED CANNOT_HOLEPUNCH HOLEPUNCH_DOUBLE_RANDOMIZED_NATS REMOTE_NOT_HOLEPUNCHABLE HOLEPUNCH_PROBE_TIMEOUT EACCES EADDRINUSE EPERM ENOENT ENOSPC EISDIR EROFS EMFILE EBUSY EIO ENOTDIR EEXIST ECONNRESET ECONNREFUSED ETIMEDOUT EHOSTUNREACH ENETUNREACH EPIPE ENOTFOUND EAI_AGAIN ERR_SQLITE_ERROR ERR_INVALID_ARG_TYPE ERR_OUT_OF_RANGE SQLITE_BUSY SQLITE_CORRUPT SQLITE_FULL SQLITE_IOERR TypeError RangeError SyntaxError ReferenceError AbortError NetworkError NotAllowedError NotFoundError InvalidStateError Error crashed oom killed launch-failed integrity-failure abnormal-exit').split(' '))
function locations(stack){
  if(typeof stack!=='string')return []
  const frames=[]
  for(const line of stack.slice(0,8192).replaceAll('\\','/').split('\n')){
    if(!/^\s*at /.test(line))continue
    const m=line.match(/\/(server\/[-\w]+|desktop\/[-\w]+)\.cjs:(\d{1,6}):(\d{1,7})\)?$/)
    const ui=line.match(/\/dist\/assets\/[\w-]+\.js:(\d{1,6}):(\d{1,7})\)?$/)
    if(m&&modules.has(m[1]))frames.push(m[1]+':'+m[2]+':'+m[3])
    else if(ui)frames.push('ui:'+ui[1]+':'+ui[2])
    if(frames.length===6)break
  }
  return frames
}
function category(err){
  if(codes.has(err?.code))return err.code
  if(codes.has(err?.cause?.code))return err.cause.code
  const msg=typeof err?.message==='string'?err.message:''
  if(msg.startsWith('Нет связи с '))return 'offline'
  if(msg.startsWith('Сеанс завершён'))return 'session-ended'
  if(msg.startsWith('Недостаточно прав'))return 'permissions'
  if(msg.startsWith('Отпечаток сервера'))return 'server-identity'
  if(msg.startsWith('Сертификат сервера'))return 'certificate'
  if(msg.startsWith('Пароль должен')||msg.startsWith('Неверный пароль'))return 'registration'
  return codes.has(err?.name)?err.name:'Error'
}
const prefix='{"app":"EcoVodProekt",'
function size(file){
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!stat)return 0
  if(!stat.isFile()||stat.nlink!==1)throw Error('Неверный файл журнала')
  if(stat.size){
    const fd=fs.openSync(file,'r'),buf=Buffer.alloc(prefix.length)
    try{fs.readSync(fd,buf,0,buf.length,0)}finally{fs.closeSync(fd)}
    if(buf.toString()!==prefix)throw Error('Файл журнала занят')
  }
  return stat.size
}
function diagnostics(data,mode,{maxBytes=1024*1024}={}){
  const folder=path.join(data,'logs'),file=path.join(folder,'errors.log')
  const previous=path.join(folder,'errors.previous.log')
  function directory(){
    // Do not recreate an absent external data directory, or follow junctions.
    if(!fs.existsSync(folder)){
      try{fs.mkdirSync(folder,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
    }
    if(!fs.lstatSync(folder).isDirectory())throw Error('Папка журналов недоступна')
    return folder
  }
  let since=0
  const recent=new Set()
  // Small, bounded synchronous writes also survive an immediate startup exit.
  // Never allow a secondary error in logging to interrupt normal work.
  function record(operation,err){
    try{
      const now=Date.now()
      if(now-since>=60000||now<since){since=now;recent.clear()}
      if(recent.size>=40)return
      const area=operations.has(operation)?operation:'main'
      const code=category(err),frames=locations(err?.stack)
      const key=[area,code,...frames].join('|')
      if(recent.has(key))return
      recent.add(key)
      const role=mode()
      const line=JSON.stringify({app:'EcoVodProekt',version,time:new Date(now).toISOString(),
        platform:process.platform,arch:process.arch,role:['host','client'].includes(role)?role:'setup',
        area,code,sqlite:err?.code==='ERR_SQLITE_ERROR'&&Number.isSafeInteger(err.errcode)?err.errcode:undefined,frames})+'\n'
      directory()
      const bytes=size(file)
      if(bytes&&bytes+Buffer.byteLength(line)>maxBytes){size(previous);fs.renameSync(file,previous)}
      fs.appendFileSync(file,line,{mode:0o600})
    }catch{}
  }
  return {record,directory}
}
module.exports={diagnostics}
