'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const tls=require('node:tls'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {mailbox,options,decode}=require('../desktop/mail.cjs')
const {ImapFlow}=require('../desktop/node_modules/imapflow')
const raw=Buffer.from(['From: Sender <sender@example.org>','Subject: Estimate','Date: Fri, 24 Apr 2026 10:30:00 +0300',
 'MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="boundary"','','--boundary','Content-Type: text/plain; charset=utf-8','','Приложен файл.',
 '--boundary','Content-Type: application/pdf; name="project.pdf"','Content-Disposition: attachment; filename="project.pdf"',
 'Content-Transfer-Encoding: base64','','JVBERi0=','--boundary--',''].join('\r\n'))
test('Письмо из IMAP без изменения флагов, пароль в защищённом хранилище, только выбранные вложения',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'eco-mail-'))
 const cert=require('../server/tls.cjs')(root)
 const forge=require('node-forge'),x=forge.pki.certificateFromPem(cert.cert)
 x.setExtensions([{name:'subjectAltName',altNames:[{type:2,value:'localhost'}]}])
 x.sign(forge.pki.privateKeyFromPem(cert.key),forge.md.sha256.create())
 cert.cert=forge.pki.certificateToPem(x)
 const seen=[],sockets=new Set()
 let push,arrivals=0
 const pushed=new Promise(ok=>{push=ok})
 const server=tls.createServer(cert,s=>{
  sockets.add(s)
  s.on('error',()=>{})
  s.write('* OK [CAPABILITY IMAP4rev1 IDLE] Mail test ready\r\n')
  let pending='',idleTag=''
  s.on('data',chunk=>{
   pending+=chunk
   while(pending.includes('\r\n')){
    const i=pending.indexOf('\r\n'),line=pending.slice(0,i)
    pending=pending.slice(i+2)
    const [tag,action]=line.split(' '),cmd=line.slice(tag.length+1)
    if(tag==='DONE'){s.write(idleTag+' OK IDLE done\r\n');continue}
    seen.push(action)
    if(action==='IDLE'){
      idleTag=tag
      s.write('+ idling\r\n')
      if(arrivals===0){arrivals++;s.write('* 2 EXISTS\r\n')}
      continue
    }
    const reply=msg=>s.write('* '+msg+'\r\n')
    if(action==='CAPABILITY')reply('CAPABILITY IMAP4rev1 IDLE')
    if(action==='LIST'||action==='LSUB')reply(action+' (\\HasNoChildren) "/" "INBOX"')
    if(action==='EXAMINE'){
      reply('FLAGS (\\Seen)');reply('1 EXISTS');reply('OK [UIDVALIDITY 42] Stable');reply('OK [UIDNEXT 8] Next')
    }
    if(cmd.includes('FETCH')){
     if(cmd.includes('BODY.PEEK[]')){
       seen.push('PEEK')
       s.write('* 1 FETCH (UID 7 BODY[] {'+raw.length+'}\r\n')
       s.write(raw);s.write(')\r\n')
     }else reply('1 FETCH (UID 7 FLAGS () RFC822.SIZE '+raw.length+' ENVELOPE ("Fri, 24 Apr 2026 10:30:00 +0300" "Estimate" (("Sender" NIL "sender" "example.org")) NIL NIL NIL NIL NIL NIL NIL))')
    }
    if(cmd.includes('SEARCH'))reply('SEARCH 7')
    s.write(tag+' OK '+(action==='EXAMINE'?'[READ-ONLY] ':'')+'done\r\n')
   }
  })
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const connect=opts=>{
   assert.equal(opts.host,'imap.mail.ru')
   assert.equal(opts.port,993)
   assert.equal(opts.tls.rejectUnauthorized,true)
   return new ImapFlow({...opts,host:'127.0.0.1',port:server.address().port,servername:'localhost',
     tls:{...opts.tls,ca:[cert.cert],servername:'localhost'},socketTimeout:3000,greetingTimeout:2000})
 }
 const safeStorage={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async s=>Buffer.from(s).reverse(),
    decryptStringAsync:async buf=>({result:buf.reverse().toString()})}
 const m=mailbox({root,safeStorage,connect,onChange:push})
 t.after(()=>{m.reset();for(const s of sockets)s.destroy();server.close();fs.rmSync(root,{recursive:true,force:true})})
 const owner='1'.repeat(64),call=(a,p)=>m.invoke(owner,a,p)
 const login=await call('login',{user:'demo@example.org',pass:'only-for-this-test',remember:true})
 assert.equal(login.folders[0].path,'INBOX')
 const list=await call('list',{folder:'INBOX'})
 assert.equal(list.items[0].uid,7)
 assert.equal(list.items[0].subject,'Estimate')
 assert.equal(await Promise.race([pushed,new Promise(r=>setTimeout(r,4200).unref())]),'INBOX')
 assert(seen.includes('IDLE'))
 assert.equal((await call('watch',{folder:'INBOX',stamp:list.stamp})).changed,true)
 const fresh=await call('list',{folder:'INBOX'})
 assert.equal(fresh.total,2)
 assert.equal((await call('watch',{folder:'INBOX',stamp:fresh.stamp})).changed,false)
 assert.equal((await call('list',{folder:'INBOX',query:'test'})).total,1)
 const p={folder:'INBOX',uid:7,validity:list.validity}
 const letter=await call('read',p)
 assert.match(letter.text,/Приложен файл/)
 assert.equal(letter.files[0].name,'project.pdf')
 assert.equal(letter.files[0].data,undefined)
 assert.equal((await call('task',{key:letter.key,files:[]})).files.length,0)
 assert.deepEqual(fs.readdirSync(root).sort(),['identity.json','mail'])
 assert.deepEqual(fs.readdirSync(path.join(root,'mail')),[owner+'.json'])
 const copy=await call('task',{key:letter.key,files:[0]})
 assert.equal(copy.files[0].data,'JVBERi0=')
 assert(!JSON.stringify(copy).includes('only-for-this-test'))
 assert(seen.includes('EXAMINE')&&seen.includes('PEEK')&&!seen.includes('STORE'))
 await assert.rejects(call('read',{...p,validity:'bad'}),/Обновите список/)
 await call('leave')
 await assert.rejects(call('task',{key:letter.key,files:[0]}))
 m.reset()
 assert.equal((await call('status')).user,'demo@example.org')
 assert.deepEqual(await m.invoke('2'.repeat(64),'status'),{})
 await call('logout')
 assert.deepEqual(await call('status'),{})
 assert.deepEqual(fs.readdirSync(path.join(root,'mail')),[])
})
test('HTML-письмо отображается обычным текстом, ошибки IMAP не раскрывают пароль',async()=>{
 const v=await decode(Buffer.from('Content-type: text/html; charset=utf-8\r\n\r\n<b>Объект</b><script>alert(2)</script><img src="https://example.invalid/a"/>'))
 assert.match(v.text,/Объект/)
 assert.doesNotMatch(v.text,/<script|<img|alert\(2\)/)
 assert.equal(options({}).logger,false)
 const m=mailbox({root:os.tmpdir(),connect:opts=>{throw Error(opts.auth.pass)}})
 await assert.rejects(m.invoke('0'.repeat(64),'login',{user:'demo@mail.ru',pass:'private-data'}),e=>!e.message.includes('private-data'))
})

test('Почта в трее без сервера, переподключение без дублей, настройки Windows и выход из ящика',async t=>{
 const {EventEmitter}=require('node:events')
 const wait=ms=>new Promise(r=>setTimeout(r,ms))
 const eventually=async fn=>{for(let i=0;i<120&&!fn();i++)await wait(15);assert(fn())}
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'eco-inbox-'))
 let focused=false,opened,latest=40,validity=9,inbox,deliveries=0
 const toasts=[]
 class Toast extends EventEmitter{
   static isSupported(){return true}
   constructor(opts){super();this.opts=opts}
   show(){toasts.push(this)}
 }
 const notifier=()=>require('../desktop/notifications.cjs')({root,Notification:Toast,active:()=>true,
    online:()=>false,background:()=>!focused,open:v=>{opened=v},rpc:()=>assert.fail('Приём почты не требует рабочего сервера')})
 const notifications=notifier()
 const safeStorage={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async s=>Buffer.from(s).reverse(),
    decryptStringAsync:async buf=>({result:buf.reverse().toString()})}
 const connect=opts=>{
   assert.equal(opts.disableAutoIdle,false)
   const s=new EventEmitter()
   s.connect=async()=>{s.usable=true}
   s.list=async()=>[{path:'INBOX',flags:new Set()}]
   s.mailboxOpen=async(folder,p)=>{
     assert.equal(folder,'INBOX');assert.equal(p.readOnly,true)
     s.mailbox={uidValidity:validity,exists:1};inbox=s
   }
   s.fetchOne=async(seq,requested)=>{
     assert.equal(seq,'*');assert.deepEqual(requested,{uid:true});s.fetched=latest;return {uid:latest}
   }
   s.noop=async()=>true
   s.close=()=>{s.usable=false;s.emit('close')}
   return s
 }
 const m=mailbox({root,safeStorage,connect,onDelivery:()=>{deliveries++;notifications.mail()}})
 const invoke=(action,p)=>m.invoke('9'.repeat(64),action,p)
 t.after(()=>{m.reset();fs.rmSync(root,{recursive:true,force:true})})
 await invoke('login',{user:'demo@example.org',pass:'only-for-this-test',remember:true})
 await invoke('leave')
 await eventually(()=>inbox?.fetched===40)
 assert.equal(toasts.length,0)
 latest=41
 inbox.emit('exists');inbox.emit('exists')
 await eventually(()=>toasts.length===1)
 toasts[0].emit('click');assert.equal(opened.page,'mail')
 notifications.change('mail',false)
 assert.equal(notifier().settings().find(v=>v.key==='mail').enabled,false)
 latest=42;inbox.emit('exists')
 await eventually(()=>deliveries===2)
 assert.equal(toasts.length,1)
 focused=true;notifications.change('mail',true)
 const old=inbox
 old.close();latest=43;m.wake()
 await eventually(()=>inbox!==old&&toasts.length===2)
 inbox.emit('exists');await wait(260)
 assert.equal(toasts.length,2)
 m.reset();latest=50;validity++
 await invoke('resume')
 await eventually(()=>inbox?.fetched===50)
 assert.equal(toasts.length,2)
 latest=51;inbox.emit('exists')
 await eventually(()=>toasts.length===3)
 await invoke('logout')
 assert.equal(inbox.usable,false)
 latest++;inbox.emit('exists');await wait(230)
 assert.equal(toasts.length,3)
 assert.deepEqual(fs.readdirSync(path.join(root,'mail')),[])
})
test('Если нет событий IMAP, резервная проверка получает новый UID и не читает содержимое',async t=>{
 const {watchInbox}=require('../desktop/mail.cjs'),{EventEmitter}=require('node:events')
 const c=new EventEmitter()
 let next=5,result=0,probes=0
 c.connect=async()=>{c.usable=true}
 c.mailboxOpen=async()=>{c.mailbox={exists:1,uidValidity:14}}
 c.noop=async()=>{probes++;next=6}
 c.close=()=>{}
 c.fetchOne=async()=>({uid:next})
 const monitor=watchInbox({auth:{},connect:()=>c,onDelivery:()=>result++,interval:28})
 t.after(monitor.stop)
 await new Promise(resolve=>setTimeout(resolve,200))
 assert(probes>=2)
 assert.equal(result,1)
})
