'use strict'
// No preload, network requests or application APIs in the notification window.
const escape=s=>s.replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
function card(title,body,kind){
 const accent=['messages','groups','taskChat'].includes(kind)?'#08866f':kind==='deadlines'?'#c55719':'#465be0'
 return `<!doctype html><html lang="ru"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
 <style>
 *{box-sizing:border-box}body{margin:10px;font:14px/1.36 "Segoe UI",sans-serif;color:#17233c}
 section{position:relative;background:linear-gradient(125deg,#fff 56%,#f0f3ff);box-shadow:0 3px 10px #14265040;border-radius:20px;overflow:hidden;border:1px solid #dfe5f3}
 a{display:block;color:inherit;text-decoration:none;padding:14px 18px 14px 22px}
 a:first-child:before{content:"";position:absolute;left:8px;top:17px;bottom:17px;border-radius:4px;width:4px;background:${accent}}
 b{font-size:12px;letter-spacing:.25px;color:${accent};display:block;margin-bottom:7px}
 strong{display:block;margin-bottom:4px}span{overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:#3b4c66}
 a+a{position:absolute;right:9px;top:9px;font-size:19px;color:#627492;background:#e8edf780;border-radius:50%;padding:0;text-align:center;width:27px;height:27px}
 a:hover{background:#dce7ff62}a+a:hover{background:#dde5f7}
 </style><section><a href="https://notification.invalid/open"><b>ЭкоВодПроект</b><strong>${escape(title)}</strong><span>${escape(body)}</span></a><a href="https://notification.invalid/dismiss" aria-label="Закрыть">×</a></section></html>`
}
let current
function popup({title,body,kind,click,fallback}){
 const {BrowserWindow,screen}=require('electron')
 const {x,y,width,height}=screen.getPrimaryDisplay().workArea
 const w=Math.min(width,360),h=150
 const win=new BrowserWindow({x:x+width-w-6,y:y+height-h-4,width:w,height:h,
   frame:false,transparent:true,show:false,skipTaskbar:true,resizable:false,alwaysOnTop:true,
   focusable:false,hasShadow:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,javascript:false}})
 current?.destroy()
 current=win
 const timer=setTimeout(()=>{if(!win.isDestroyed())win.destroy()},6800)
 win.once('closed',()=>{clearTimeout(timer);if(current===win)current=null})
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 // Intercept the two static actions before navigation. Never load an external page.
 win.webContents.on('will-navigate',(e,url)=>{
   e.preventDefault()
   if(current!==win)return
   win.destroy()
   if(url==='https://notification.invalid/open')click()
 })
 win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(card(title,body,kind))).then(()=>{
   if(current===win)win.showInactive()
 }).catch(()=>{if(current===win){win.destroy();fallback()}})
 return win
}
module.exports={card,popup}
