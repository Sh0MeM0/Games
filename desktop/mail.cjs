'use strict'
// The IMAP session and credentials stay on this workstation. Only an explicit
// task creation exports a copy, with the files individually chosen by its author.
const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {fileOf,normalize}=require('../server/letter.cjs')
const {parseMessage}=require('../server/chat.cjs')
const limit=30*1024*1024,pageSize=40
const options=auth=>({host:'imap.mail.ru',port:993,secure:true,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true},
  auth,logger:false,emitLogs:false,disableAutoIdle:true,disableCompression:true,
  connectionTimeout:14000,greetingTimeout:12000,socketTimeout:45000,maxLiteralSize:limit})
class Notice extends Error{}
const ensure=(value,message)=>{if(!value)throw new Notice(message)}
const clean=s=>String(s||'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/g,'').trim()
const date=d=>d&&Number.isFinite(+new Date(d))?new Date(d).toISOString():''
async function decode(raw){
  const {simpleParser}=require('mailparser')
  const mail=await simpleParser(raw,{skipHtmlToText:false,skipTextToHtml:true,skipImageLinks:true,maxHtmlLengthToParse:2000000})
  const text=clean(mail.text)
  ensure(text||!mail.html,'Не удалось получить текст HTML-письма. Откройте его на сайте Mail.ru.')
  const files=mail.attachments.map((file,i)=>{
    const name=clean(file.filename)||'Файл '+(i+1)
    const size=file.content.length
    if(!size||size>5242880)return {size,name,blocked:size?'Больше 5 МБ':'Пустой файл'}
    const candidate=fileOf(name,file.content)
    try{parseMessage({file:candidate});return {...candidate,size}}
    catch{return {name,size,blocked:'Недоступный формат или имя файла'}}
  })
  return {key:randomUUID(),subject:clean(mail.subject),from:clean(mail.from?.text),date:date(mail.date),text,files}
}
function mailbox({root,safeStorage,connect=opts=>new (require('imapflow').ImapFlow)(opts)}){
  let account,session,selected,owner,file,folders,timeout,queue=Promise.resolve()
  const clear=()=>{
    clearTimeout(timeout)
    const old=session
    session=null
    if(old)try{old.close()}catch{}
  }
  function reset(){
    clear()
    selected=account=folders=owner=file=null
  }
  async function open(){
    ensure(account,'Подключите почтовый ящик')
    clearTimeout(timeout)
    if(!session?.usable){
      clear()
      const current=session=connect(options(account))
      current.on('error',()=>{if(current===session)clear()})
      await current.connect()
    }
    timeout=setTimeout(clear,150000)
    timeout.unref()
    return session
  }
  async function discover(){
    const c=await open()
    folders=(await c.list()).filter(f=>!f.flags.has('\\Noselect')).map(f=>({
      path:f.path,name:f.name,kind:f.specialUse||''}))
    ensure(folders.length,'Нет доступных папок. Проверьте настройки IMAP в Mail.ru.')
    return {user:account.user,folders}
  }
  async function run(identity,action,p){
    if(identity!==owner){
      reset()
      ensure(/^[a-f0-9]{64}$/.test(identity),'Не удалось определить рабочее место')
      owner=identity
      file=path.join(root,'mail',owner+'.json')
    }
    if(action==='logout'){
      fs.rmSync(file,{force:true})
      reset()
      return {}
    }
    if(action==='status'){
      if(!account&&fs.existsSync(file)){
        try{
          const data=JSON.parse(fs.readFileSync(file,'utf8'))
          const value=JSON.parse((await safeStorage.decryptStringAsync(Buffer.from(data.protected,'base64'))).result)
          ensure(value.owner===owner,'Сменилось рабочее место')
          account=value.auth
        }catch{throw new Notice('Повторите вход в почту. Сохранённые данные недоступны.')}
      }
      return account?discover():{}
    }
    if(action==='login'){
      const user=String(p.user||'').trim().toLowerCase()
      const pass=String(p.pass||'').trim()
      ensure(/^[^@\s]{1,64}@[a-z0-9.-]{1,180}\.[a-z]{2,20}$/.test(user)&&pass&&pass.length<=256,'Введите адрес почты и пароль приложения')
      clear()
      selected=folders=null
      account={user,pass}
      try{
        const result=await discover()
        if(p.remember===true){
          ensure(await safeStorage.isAsyncEncryptionAvailable(),'Защищённое хранилище недоступно. Снимите отметку «Запомнить».')
          const encrypted=await safeStorage.encryptStringAsync(JSON.stringify({owner,auth:account}))
          require('./storage.cjs').write(file,{protected:encrypted.toString('base64')})
        }else fs.rmSync(file,{force:true})
        return result
      }catch(e){reset();throw e}
    }
    ensure(account,'Сначала подключите почту')
    if(action==='task'||action==='attachment'){
      ensure(selected&&selected.key===p.key,'Заново откройте нужное письмо')
      function pick(i){
        const f=selected.files[i]
        ensure(Number.isSafeInteger(i)&&f&&!f.blocked,'Вложение недоступно')
        return f
      }
      if(action==='attachment')return pick(p.index)
      ensure(Array.isArray(p.files)&&new Set(p.files).size===p.files.length&&p.files.length<=40,'Выберите до 40 файлов')
      try{return normalize({...selected,files:p.files.map(pick)})}catch(e){throw new Notice(e.message)}
    }
    ensure(['list','read'].includes(action)&&folders?.some(f=>f.path===p.folder),'Выберите папку')
    const c=await open(),lock=await c.getMailboxLock(p.folder,{readOnly:true})
    try{
      const validity=String(c.mailbox.uidValidity)
      if(action==='list'){
        const term=clean(p.query).slice(0,120),page=Math.max(0,Number.isSafeInteger(p.page)?p.page:0)
        const found=term?await c.search({or:[{from:term},{subject:term}]},{uid:true}):null
        const total=term?found.length:c.mailbox.exists
        const end=total-page*pageSize,start=Math.max(0,end-pageSize)
        const range=term?found.slice(start,end).join(','):(start+1)+':'+end
        const items=end<=0?[]:await c.fetchAll(range,{uid:true,envelope:true,flags:true,size:true},{uid:!!term})
        return {total,page,validity,more:start>0,items:items.map(m=>{
          const e=m.envelope||{},sender=e.from?.[0]
          return {uid:m.uid,subject:clean(e.subject),from:clean(sender?.name||sender?.address),date:date(e.date),
            unseen:!m.flags?.has('\\Seen'),size:m.size}
        }).reverse()}
      }
      ensure(Number.isSafeInteger(p.uid)&&p.uid>0&&p.validity===validity,'Папка изменилась. Обновите список.')
      const uid=String(p.uid)
      const info=await c.fetchOne(uid,{size:true},{uid:true})
      ensure(info&&Number.isSafeInteger(info.size),'Письмо недоступно. Обновите список.')
      ensure(info.size<=limit,'Это письмо больше 30 МБ. Откройте его на сайте Mail.ru.')
      const result=await c.fetchOne(uid,{source:true},{uid:true})
      ensure(result?.uid===p.uid&&result.source?.length<=limit,'Не удалось получить письмо. Обновите список.')
      selected=await decode(result.source)
      return {...selected,files:selected.files.map(({data,digest,...meta})=>meta)}
    }finally{lock.release()}
  }
  function invoke(identity,action,p={}){
    const result=queue.then(()=>run(identity,action,p)).catch(e=>{
      clear()
      if(e instanceof Notice)throw Error(e.message)
      throw Error(e.authenticationFailed?'Mail.ru отклонил вход. Разрешите IMAP и создайте отдельный пароль для почтового приложения.':
        'Не удалось открыть почту. Проверьте интернет, настройки IMAP и пароль приложения Mail.ru.')
    })
    queue=result.catch(()=>{})
    return result
  }
  return {invoke,reset}
}
module.exports={mailbox,options,decode}
