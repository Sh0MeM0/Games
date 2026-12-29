'use strict'
const {chromium}=require('playwright')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events')
const assert=require('node:assert/strict')
const scratch=path.resolve(__dirname,'../../scratch')
fs.mkdirSync(scratch,{recursive:true})
const dir=fs.mkdtempSync(path.join(scratch,'update-ui-'))
async function test(){
 const sample=spawn(process.execPath,['demo.cjs'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:'43785',DEMO_DIR:dir}})
 let b
 try{
  await once(sample.stdout,'data')
  const errors=[]
  b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
  async function create(phase,pending=0){
   const page=await b.newPage({locale:'ru-RU',viewport:{width:1390,height:910}})
   page.on('pageerror',err=>errors.push(err.message))
   await page.addInitScript(({phase,pending})=>{
     const host=phase==='sharing'
     const info={mode:host?'host':'client',connected:true,data:'D:\\Работа\\OrbitaData',
       version:'1.4.6',ips:['192.168.1.10'],ip:'192.168.1.10',autostart:true,
       updates:{phase,target:'1.4.7',percent:67},sync:host?null:{online:true,lastSync:Date.now(),pending,conflicts:0}}
     window.requests=0
     window.orbit={status:async()=>info,onVisibility:()=>()=>{},applyUpdate:async()=>{window.requests++;return true},call:async(action,payload)=>{
       const resp=await fetch('./rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,payload,token:'1'})})
       const result=await resp.json()
       if(result.error)throw Error(result.error)
       return result.data
     }}
   },{phase,pending})
   await page.goto('http://127.0.0.1:43785/')
   await page.locator('.tk-task').first().waitFor()
   return page
  }
  const [clean,editor,blocked,host,download]=await Promise.all([create('ready'),create('ready'),create('ready',3),create('sharing'),create('downloading')])
  await editor.getByRole('button',{name:'Новая задача'}).click()
  await editor.getByPlaceholder('Например, проектирование склада').fill('Незаконченная работа')
  for(const [p,file] of [[host,'host145'],[download,'client145']]){
    await p.locator('.side-link[title="Настройки"]').click()
    const panel=p.locator('.panel').filter({hasText:'Обновления · 1.4.6'}).last()
    await panel.waitFor()
    await p.evaluate(()=>document.fonts.ready)
    await panel.screenshot({path:path.join(scratch,file+'.png')})
  }
  await clean.waitForFunction(()=>window.requests===1,null,{timeout:42000})
  for(const p of [editor,blocked,host,download])assert.equal(await p.evaluate(()=>window.requests),0)
  assert.equal(await editor.getByPlaceholder('Например, проектирование склада').inputValue(),'Незаконченная работа')
  assert.deepEqual(errors,[])
  console.log('PASS automatic restart while idle, no restart for a draft or pending sync, host/client indicators.')
 }finally{await b?.close();sample.kill()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
