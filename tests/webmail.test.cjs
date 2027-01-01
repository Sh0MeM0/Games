'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {createWebmail,trusted}=require('../desktop/webmail.cjs')
test('Web mail is limited to provider HTTPS pages and a fixed external login',async()=>{
 for(const url of ['https://account.mail.ru/login','https://auth.mail.ru/','https://e.mail.ru/inbox/','https://id.vk.com/','https://login.vk.com/','https://touch.mail.ru/cgi-bin/msglist'])assert(trusted(url))
 for(const url of ['http://account.mail.ru/','https://mail.ru.example.com','https://login.vk.com.example.com/','file:///tmp/','https://attacker@account.mail.ru','https://e.mail.ru:8080/','data:text/html,test','orbita://join'])assert(!trusted(url))
})
test('QR webmail never shares app access, persists a session to disk or transmits credentials to IMAP',async()=>{
 const opened=[],external=[]
 class Window extends EventEmitter{
  constructor(options){
   super();this.options=options;opened.push(this);this.contentView={addChildView(){}}
   this.webContents=Object.assign(new EventEmitter(),{session:Object.assign(new EventEmitter(),{
     setPermissionRequestHandler(){},setPermissionCheckHandler(){},setDevicePermissionHandler(){},
     clearStorageData:async()=>{this.cleared=true},clearCache:async()=>{this.cache=true}
   }),setWindowOpenHandler:fn=>{this.popup=fn}})
  }
  getContentSize(){return [800,600]} removeMenu(){} isMinimized(){return false} show(){} focus(){} isDestroyed(){return !!this.dead}
  destroy(){this.dead=true;this.emit('closed')}
  async loadURL(url){this.url=url}
 }
 class View extends Window{
  constructor(opts){
    super(opts)
    opened.pop();opened.at(-1).guest=this
    this.webContents.loadURL=async url=>{this.url=url}
    this.webContents.isDestroyed=()=>!!this.dead
    this.webContents.close=()=>{this.dead=true}
    opened.at(-1).webContents.executeJavaScript=async()=>{}
  }
  setBounds(){} setVisible(v){this.visible=v} getVisible(){return this.visible}
 }
 const web=createWebmail({BrowserWindow:Window,WebContentsView:View,icon:()=>null,shell:{openExternal:async url=>external.push(url)}})
 await assert.rejects(web.open('', 'login'))
 await assert.rejects(web.open('u','https://bad.example'))
 await web.open('u','login')
 const w=opened[0].guest,opts=w.options.webPreferences
 assert.equal(w.url,'https://account.mail.ru/login')
 assert.equal(opts.preload,undefined);assert.equal(opts.nodeIntegration,false);assert(opts.contextIsolation&&opts.sandbox&&opts.webSecurity)
 assert(!opts.partition.startsWith('persist:'))
 await web.open('u','inbox');assert.equal(w.url,'https://e.mail.ru/inbox/')
 await web.open('u','login');assert.equal(w.url,'https://touch.mail.ru/cgi-bin/msglist')
 await web.open('u','passwords');assert.equal(w.url,'https://account.mail.ru/user/2-step-auth/passwords/')
 assert.equal(opened.length,1)
 let blocked=false
 w.webContents.emit('will-navigate',{preventDefault(){blocked=true}},'https://unknown.example')
 assert(blocked);assert.equal(w.popup({url:'https://unknown.example'}).action,'deny')
 await web.open('u','browser');assert.deepEqual(external,['https://account.mail.ru/login'])
 await web.open('v','login');assert(w.dead&&w.cleared&&w.cache)
 assert.notEqual(opened[1].guest.options.webPreferences.partition,opts.partition)
 web.check(null);assert(opened[1].dead)
})
