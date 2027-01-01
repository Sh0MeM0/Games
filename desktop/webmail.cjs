'use strict'
const {randomUUID}=require('node:crypto')
const login='https://account.mail.ru/login'
const locations=Object.freeze({
  login,
  passwords:'https://account.mail.ru/user/2-step-auth/passwords/',
  mobile:'https://touch.mail.ru/cgi-bin/msglist',
  inbox:'https://e.mail.ru/inbox/'
})
const hosts=new Set(['mail.ru','www.mail.ru','account.mail.ru','auth.mail.ru','e.mail.ru','id.mail.ru','passport.mail.ru','id.vk.com','id.vk.ru','login.vk.com','touch.mail.ru'])
function trusted(raw){
  try{
    const url=new URL(raw)
    return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&hosts.has(url.hostname)
  }catch{return false}
}
// The controls live in an offline local window. The remote site can never
// cover them, invoke their actions, or access the desktop preload.
const base='https://controls.invalid/'
const toolbar=`<!DOCTYPE html><html lang="ru"><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'">
<style>
*{box-sizing:border-box}body{margin:0;color:#142849;background:#f4f7fc;font:14px/1.5 "Segoe UI",sans-serif}
nav{height:58px;background:white;border-bottom:1px solid #dfe6f3;display:flex;align-items:center;gap:8px;padding:0 16px}
nav strong{font-size:16px;margin-right:auto}a{padding:7px 13px;background:#fff;border:1px solid #d6deef;border-radius:9px;color:#294065;text-decoration:none}
a:hover{background:#edf1ff}a.primary{background:#425cf4;color:white;border-color:#425cf4}
main{width:min(465px,90%);margin:14vh auto;padding:32px;background:#fff;border:1px solid #dde4ee;border-radius:20px}
h2{font-size:20px;margin:0 0 10px}p{color:#576784;margin:0 0 22px}small{display:block;color:#576784;margin-top:24px}
</style><nav><strong>Почта Mail</strong><a class="primary" href="${base}inbox">Входящие</a><a href="${base}mobile">Мобильная версия</a><a href="${base}reload">Обновить</a><a href="${base}setup">Подключить ящик</a></nav>
<main><h2>Открываем почту…</h2><p>Для чтения писем попробуйте другую версию Mail.ru. Оба варианта используют один сеанс в этом окне.</p>
<a class="primary" href="${base}mobile">Мобильная версия</a> <a href="${base}login">Войти заново</a>
<small>Для кнопки «В задачу» подключите ящик к программе. Создайте пароль внешнего приложения Mail.ru, затем нажмите «Подключить ящик» и введите его в форме.</small>
<p style="margin-top:20px"><a href="${base}passwords">Создать пароль в Mail.ru</a> <a href="${base}browser">В браузере ↗</a></p></main></html>`
// Only measure whether controls have rendered. Never read credentials, QR,
// message contents or cookies. Never navigate automatically away from drafts.
const visible=`Boolean(document.body && Array.from(document.querySelectorAll('button,a,input,iframe,canvas,textarea,img,svg,[role],[contenteditable]')).some(e=>{
 const b=e.getBoundingClientRect();return b.width>2&&b.height>2&&getComputedStyle(e).visibility!=='hidden'}))`
function createWebmail({BrowserWindow,WebContentsView,shell,icon,setup=()=>{}}){
  let current
  function close(){
    const w=current?.win
    if(w&&!w.isDestroyed())w.destroy()
    current=undefined
  }
  function create(owner){
    const prefs={sandbox:true,contextIsolation:true,webSecurity:true,nodeIntegration:false,nodeIntegrationInSubFrames:false,webviewTag:false,devTools:false}
    const win=new BrowserWindow({title:'Почта Mail · ЭкоВодПроект',icon:icon(),width:1140,height:815,
      minWidth:680,minHeight:540,backgroundColor:'#f4f7fc',autoHideMenuBar:true,
      webPreferences:{...prefs,partition:'ecovod-tools-'+randomUUID()}})
    const view=new WebContentsView({webPreferences:{...prefs,partition:'ecovod-webmail-'+randomUUID()}})
    const wc=view.webContents,session=wc.session,local=win.webContents
    let serial=0,timer,deadline,retried=false,dead=false,last=login,failed=false
    const resize=()=>{const [width,height]=win.getContentSize();view.setBounds({x:0,y:58,width,height:Math.max(height-58,1)})}
    win.removeMenu();win.contentView.addChildView(view);resize();win.on('resize',resize)
    view.setVisible(false)
    win.on('page-title-updated',e=>e.preventDefault())
    function cancel(){
      ++serial;clearTimeout(timer);clearTimeout(deadline)
    }
    function panel(title){
      if(dead)return
      view.setVisible(false)
      void local.executeJavaScript("document.querySelector('h2').textContent="+JSON.stringify(title)).catch(()=>{})
    }
    function error(){
      if(dead)return
      cancel();failed=true;panel('Почта не загрузилась')
    }
    function watch(){
      if(dead)return
      cancel();failed=false
      deadline=setTimeout(error,18000)
    }
    function navigate(url,manual=false){
      if(dead||!trusted(url))return
      if(manual)retried=false
      last=url;watch()
      panel(retried?'Открываем мобильную версию…':'Открываем почту…')
      const previous=serial
      void wc.loadURL(url).catch(e=>{if(!dead&&serial===previous&&e.code!=='ERR_ABORTED')error()})
    }
    function action(where){
      if(dead)return
      if(where==='setup'){setup();return}
      if(where==='browser')return void shell.openExternal(locations.passwords).catch(error)
      if(where==='reload')return navigate(last,true)
      if(Object.hasOwn(locations,where))navigate(locations[where],true)
    }
    local.setWindowOpenHandler(()=>({action:'deny'}))
    local.on('will-navigate',(e,url)=>{
      e.preventDefault()
      const target=e.url||url
      for(const key of ['browser','reload','inbox','login','mobile','setup','passwords'])if(target===base+key)action(key)
    })
    void win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(toolbar)).catch(()=>{})
    session.setPermissionRequestHandler((_w,_p,done)=>done(false))
    session.setPermissionCheckHandler(()=>false)
    session.setDevicePermissionHandler(()=>false)
    session.on('will-download',event=>event.preventDefault())
    const restrict=(event,url)=>{
      if(!trusted(event.url||url)){
        event.preventDefault()
        if(!dead&&!view.getVisible())error()
      }
    }
    wc.on('will-navigate',restrict)
    wc.on('will-redirect',(event,url,_inPlace,main)=>{if((event.isMainFrame??main)!==false)restrict(event,url)})
    wc.setWindowOpenHandler(({url})=>{
      if(trusted(url))setImmediate(()=>navigate(url))
      return {action:'deny'}
    })
    wc.on('did-start-navigation',(event,url,inPlace,main)=>{
      if((event.isMainFrame??main)!==false&&!(event.isSameDocument??inPlace))watch()
    })
    wc.on('did-navigate',(_e,url,status)=>{
      if(dead||!trusted(url))return
      last=url;win.setTitle(new URL(url).hostname+' · Веб-почта · ЭкоВодПроект')
      if(status>=400)error()
    })
    wc.on('did-fail-load',(_e,code,_desc,_url,main)=>{if(main&&code!==-3)error()})
    wc.on('render-process-gone',error)
    wc.on('dom-ready',()=>{
      if(dead||failed||!trusted(wc.getURL()))return
      cancel();view.setVisible(true)
      const now=serial,url=new URL(wc.getURL())
      const inbox=url.hostname==='e.mail.ru'&&/^\/(inbox\/?)?$/.test(url.pathname)
      const mobile=url.hostname==='touch.mail.ru'&&url.pathname==='/cgi-bin/msglist'
      if(!(inbox||mobile)||/compose|draft/i.test(url.hash+url.search))return
      deadline=setTimeout(error,15000)
      timer=setTimeout(async()=>{
        if(dead||serial!==now)return
        let populated
        try{populated=await wc.executeJavaScriptInIsolatedWorld(401,[{code:visible}])}
        catch{if(!dead&&serial===now)error();return}
        if(dead||serial!==now)return
        clearTimeout(deadline)
        if(populated||wc.getURL()!==url.href)return
        if(retried||mobile)return error()
        retried=true;navigate(locations.mobile)
      },5000)
    })
    win.on('closed',()=>{
      dead=true;cancel()
      if(current?.win===win)current=undefined
      if(!wc.isDestroyed())wc.close({waitForBeforeUnload:false})
      void session.clearStorageData().catch(()=>{})
      void session.clearCache().catch(()=>{})
    })
    return {owner,win,action,focusLogin(){
      if(failed||last.startsWith('https://e.mail.ru/'))action('mobile')
      else action('login')
    }}
  }
  async function open(owner,where){
    if(!owner)throw Error('Сначала войдите в рабочую учётную запись')
    if(where==='browser'||where==='appPassword'){await shell.openExternal(where==='browser'?login:locations.passwords);return}
    if(where==='close'){close();return}
    if(!Object.hasOwn(locations,where))throw Error('Неизвестный раздел почты')
    if(current&&current.owner!==owner)close()
    if(!current||current.win.isDestroyed())current=create(owner)
    const w=current.win
    if(w.isMinimized())w.restore()
    w.show();w.focus()
    if(where==='login')current.focusLogin()
    else current.action(where)
  }
  return {open,close,check:owner=>{if(current?.owner!==owner)close()}}
}
module.exports={trusted,createWebmail}
