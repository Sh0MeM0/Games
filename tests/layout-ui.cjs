'use strict'
const {chromium}=require('playwright')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events')
const assert=require('node:assert/strict')
const scratch=path.resolve(__dirname,'../../scratch')
fs.mkdirSync(scratch,{recursive:true})
const dir=fs.mkdtempSync(path.join(scratch,'layout-ui-'))
const sample=spawn(process.execPath,['demo.cjs'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:'43793',DEMO_DIR:dir}})
async function run(){
 const errors=[]
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
 const nav=(p,name)=>p.locator('.side-link[title="'+name+'"]').click()
 const button=(p,name)=>p.getByRole('button',{name,exact:true}).first().click()
 const shot=(loc,name)=>loc.screenshot({path:path.join(scratch,'layout-'+name+'.png')})
 const notifications=require('../desktop/notifications.cjs')({root:dir,active:()=>null,Notification:{}}).settings()
 async function start(id){
  const p=await b.newPage({viewport:{width:1376,height:890},locale:id===1?'ru-RU':'en-US',deviceScaleFactor:id===1?1:1.5})
  p.setDefaultTimeout(7500)
  p.on('requestfailed',req=>{if(req.resourceType()==='font')errors.push(req.url())})
  p.on('pageerror',err=>errors.push(err))
  await p.addInitScript(({id,notifications})=>{
   const info={mode:id===1?'host':'client',connected:true,notifications,ips:[],autostart:true,ip:id===1?'':'192.168.10.5',sync:id===1?undefined:{online:true,lastSync:Date.now(),pending:0,conflicts:0}}
   window.orbit={notification:async(key,on)=>{info.notifications.find(v=>v.key===key).enabled=on;return info},status:async()=>info,onVisibility:()=>()=>{},call:async(action,payload)=>{
    const resp=await fetch('./rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,payload,token:String(id)})})
    const result=await resp.json()
    if(result.error)throw Error(result.error)
    return result.data
   }}
  },{id,notifications})
  await p.goto('http://127.0.0.1:43793/')
  await p.locator('.shell-timer').waitFor()
  await p.evaluate(()=>document.fonts.ready)
  return p
 }
 try{
  const pages=await Promise.all([start(1),start(2)])
  const issues=[]
  for(const name of ['Задачи','Сотрудники','Отчёты','Календарь','Мессенджер','Почта','Настройки']){
   const signatures=[]
   for(const [role,p] of pages.entries()){
    await nav(p,name)
    const heading=p.locator('main h1').first()
    await heading.waitFor()
    if(name==='Сотрудники')await p.locator('.team-job').first().waitFor()
    if(name==='Отчёты')await p.locator('.rp-entry').first().waitFor()
    await p.evaluate(()=>document.fonts.ready)
    const cdp=await p.context().newCDPSession(p)
    await cdp.send('DOM.enable');await cdp.send('CSS.enable')
    const {root}=await cdp.send('DOM.getDocument')
    for(const selector of name==='Сотрудники'?['main h1','.team-job','.team-dept']:['main h1']){
     const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector})
     const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId})
     assert(fonts.some(f=>f.isCustomFont&&/inter/i.test(f.familyName)),JSON.stringify({name,fonts,selector}))
    }
    await cdp.detach()
    for(const width of [1920,1366,1110,1024,920,900]){
     await p.setViewportSize({width,height:width>1200?840:620})
     await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
     const state=await p.evaluate(()=>{
      const main=document.querySelector('main')
      const nodes=Array.from(document.querySelectorAll('main h1,main button,main input,main select,main textarea,.team-job,.team-dept'))
      const cols=Array.from(document.querySelectorAll('.team-person')).map(r=>['.team-job','.team-dept','.team-actions'].map(q=>r.querySelector(q).getBoundingClientRect().x))
      return {delta:main.scrollWidth-main.clientWidth,bad:nodes.filter(n=>!getComputedStyle(n).fontFamily.includes('Inter')).map(n=>n.className).slice(0,3),
       head:['fontFamily','fontSize','fontWeight','lineHeight'].map(k=>getComputedStyle(document.querySelector('main h1'))[k]),
       grid:new Set(cols.map(c=>c.join('/'))).size}
     })
     if(state.delta>1||state.bad.length||state.grid>1)issues.push({name,role,width,...state})
     if(role)assert.deepEqual(state.head,signatures.shift(),name)
     else signatures.push(state.head)
     if(role===1&&width===920&&name==='Сотрудники')await shot(p.locator('main'),'small-team')
    }
    await p.setViewportSize({width:1376,height:890})
   }
   console.log(name,'tested at 6 widths for two profiles')
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(issues,[])
 }finally{await b.close()}
}
once(sample.stdout,'data').then(run).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sample.kill())
