'use strict'
// Isolated Electron test. No network, account, phone, message or credential.
const {app,BrowserWindow,WebContentsView,session,nativeImage}=require('electron')
const {createWebmail}=require('../webmail.cjs')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const work=path.resolve(__dirname,'../../../scratch')
if(!app.getPath('userData').startsWith(path.join(work,'webmail-')))throw Error('Use an isolated webmail-* profile')
app.on('window-all-closed',()=>{})
app.whenReady().then(async()=>{
 let wc,view,external=[],loads=0,blank=true,setup=0
 class TestView extends WebContentsView{
   constructor(opts){
     const part=session.fromPartition(opts.webPreferences.partition)
     assert(!part.isPersistent())
     part.protocol.handle('https',async req=>{
       const isInbox=['e.mail.ru','touch.mail.ru'].includes(new URL(req.url).hostname)
       if(isInbox)loads++
       const html=isInbox?(blank?'':'<button>Mail</button>'):'<button>Login</button>'
       return new Response('<!doctype html><body>'+html+'</body>',{headers:{'Content-Type':'text/html'}})
     })
     super(opts);view=this;wc=this.webContents
   }
 }
 const web=createWebmail({BrowserWindow,WebContentsView:TestView,setup:()=>setup++,shell:{openExternal:async u=>external.push(u)},icon:()=>nativeImage.createEmpty()})
 await web.open('employee1','login')
 const win=BrowserWindow.getAllWindows()[0]
 const ui=script=>win.webContents.executeJavaScript(script)
 async function until(fn,n=70){while(n--){if(await fn())return;await wait(100)}throw Error('Timeout '+fn)}
 await until(()=>wc.getURL()==='https://account.mail.ru/login'&&view.getVisible())
 assert.equal(await wc.executeJavaScript('typeof require+typeof window.orbit'),'undefinedundefined')
 await wc.executeJavaScript("location.href='https://login.vk.com/';true")
 await until(()=>wc.getURL()==='https://login.vk.com/'&&!wc.isLoading())
 await wc.executeJavaScript("location.href='https://e.mail.ru/inbox/';true")
 await until(()=>loads===2)
 await until(()=>!view.getVisible()&&ui("document.querySelector('h2').textContent.includes('не загрузилась')"))
 await wait(400)
 fs.writeFileSync(path.join(work,'webmail-recovery.png'),(await win.webContents.capturePage()).toPNG())
 assert.equal(loads,2)
 assert.equal(wc.getURL(),'https://touch.mail.ru/cgi-bin/msglist')
 const click=key=>ui('document.querySelector("a[href$='+key+']").click()')
 await click('browser')
 await until(()=>external.length===1)
 assert.equal(external[0],'https://account.mail.ru/user/2-step-auth/passwords/')
 await click('setup');await until(()=>setup===1)
 blank=false;await click('inbox')
 await until(()=>loads===3&&view.getVisible())
 await wait(5500)
 assert.equal(loads,3)
 assert.equal(await wc.executeJavaScript('document.querySelector("button").textContent'),'Mail')
 await click('reload')
 await until(()=>loads===4&&view.getVisible())
 await wc.executeJavaScript("location.href='https://unrelated.example/';true")
 await wait(300)
 assert.equal(wc.getURL(),'https://e.mail.ru/inbox/')
 web.close()
 await until(()=>wc.isDestroyed())
 console.log('PASS isolated webmail, blank inbox retry once, recovery, browser, refresh, security and cleanup')
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
