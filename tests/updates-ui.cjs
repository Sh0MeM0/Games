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
       version:'1.4.14',ips:['192.168.1.10'],ip:'192.168.1.10',autostart:true,
       updates:{phase,target:'1.4.15',percent:67},sync:host?null:{online:true,lastSync:Date.now(),pending,conflicts:0}}
     window.requests=0
     window.downloads=0
     window.advance=()=>{info.updates.phase='ready'}
     window.orbit={status:async()=>structuredClone(info),onVisibility:()=>()=>{},
       downloadUpdate:async target=>{
         if(target!==info.updates.target)throw Error('wrong target')
         window.downloads++
         info.updates.phase='downloading'
         return structuredClone(info)
       },
       applyUpdate:async target=>{
         if(target!==info.updates.target)throw Error('wrong target')
         window.requests++;return true
       },call:async(action,payload)=>{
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
  const [clean,editor,blocked,host,ignore,later]=await Promise.all([
    create('available'),create('ready'),create('ready',3),create('sharing'),create('available'),create('ready')])
  await editor.getByRole('button',{name:'Новая задача'}).click()
  await editor.getByPlaceholder('Например, проектирование склада').fill('Незаконченная работа')
  for (const p of [clean,later]){
    await p.locator('.eco-update').getByText('Позже',{exact:true}).click()
    await p.locator('.eco-update').waitFor({state:'hidden'})
  }
  await clean.getByRole('button',{name:'Уведомления',exact:true}).click()
  const card=clean.locator('dialog .eco-card')
  await card.waitFor()
  await clean.evaluate(()=>document.fonts.ready)
  await clean.locator('dialog').screenshot({path:path.join(scratch,'update12-offer.png')})
  assert.equal(await clean.evaluate(()=>window.downloads),0)
  await card.getByRole('button',{name:'Обновить до версии 1.4.15'}).click()
  await clean.locator('.eco-update progress[value="67"]').waitFor()
  assert.equal(await clean.evaluate(()=>window.downloads),1)
  await clean.screenshot({path:path.join(scratch,'update12-download.png')})
  await clean.evaluate(()=>window.advance())
  for(const p of [host,later]){
    await p.locator('.side-link[title="Настройки"]').click()
  await p.locator('.eco-tabs').getByText('Обновления',{exact:true}).click()
    const panel=p.locator('.panel').filter({hasText:'Обновления · 1.4.14'}).last()
    await panel.waitFor()
    if(p===later)await panel.getByText('Установить и перезапустить').waitFor()
    else assert.equal(await p.locator('.eco-update,.eco-card').count(),0)
  }
  await clean.waitForFunction(()=>window.requests===1,null,{timeout:20000})
  for(const p of [editor,blocked,host,ignore,later]){
    assert.equal(await p.evaluate(()=>window.requests),0)
    assert.equal(await p.evaluate(()=>window.downloads),0)
  }
  await later.locator('.eco-card').getByText('Установить и перезапустить').click()
  await later.waitForFunction(()=>window.requests===1,null,{timeout:12000})
  assert.equal(await clean.evaluate(()=>window.requests),1)
  assert.equal(await later.evaluate(()=>window.downloads),0)
  assert.equal(await editor.getByPlaceholder('Например, проектирование склада').inputValue(),'Незаконченная работа')
  assert.deepEqual(errors,[])
  console.log('PASS offer in bell, opt in only, progress, single restart, postpone, resume in settings, pending changes and draft protection.')
 }finally{await b?.close();sample.kill();await once(sample,'exit').catch(()=>{});fs.rmSync(dir,{recursive:true,force:true})}
}
test().catch(e=>{console.error(e);process.exitCode=1})
