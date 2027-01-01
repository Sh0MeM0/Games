'use strict'
const {chromium}=require('playwright')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events')
const assert=require('node:assert/strict')
const scratch=path.resolve(__dirname,'../../scratch')
const dir=fs.mkdtempSync(path.join(scratch,'team20-ui-'))
const sample=spawn(process.execPath,['demo.cjs'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:'43795',DEMO_DIR:dir}})
async function run(){
 const errors=[]
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
 const snap=(p,s)=>p.screenshot({path:path.join(scratch,'ui20-'+s+'.png')})
 const nav=(p,name)=>p.locator('.side-link[title="'+name+'"]').click()
 const button=(p,name)=>p.getByRole('button',{name,exact:true}).first().click()
 const pic=path.resolve(__dirname,'../public/icon.png')
 // The guide uses the actual UI with synthetic directory and connection examples.
 const notifications=require('../desktop/notifications.cjs')({root:dir,active:()=>null,Notification:{}}).settings()
 async function start(mode){
  const p=await b.newPage({viewport:{width:1376,height:862}})
  p.setDefaultTimeout(6000)
  p.on('pageerror',err=>{console.error(err.message);errors.push(err)})
  await p.addInitScript(({mode,notifications})=>{
   const info={mode,version:"1.4.20",upgradedFrom:"1.4.19",updates:{phase:"unavailable"},sounds:{task:1,chat:1,other:1,volume:60},connected:['host','client'].includes(mode),data:'D:\\Работа\\OrbitaData',ips:['192.168.1.10'],ip:mode==='client'?'Интернет':'',
    internet:mode==='host'?{mode:'relay',address:'https://relay.example.org',ready:true}:null,notifications,autostart:true,
    peer:mode==='client'?{mode:'relay',id:'пример'}:null,
    invite:mode==='join'?{link:'orbita://join/v2#example'}:null,
    sync:mode==='client'?{online:false,lastSync:Date.now()-400000,pending:2,conflicts:0}:null}
   window.orbit={publishUpdate:async()=>info,print:async()=>{},status:async()=>info,onVisibility:()=>()=>{},call:async(action,payload)=>{
    const resp=await fetch('./rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,payload,token:mode==='client'?'2':'1'})})
    const result=await resp.json()
    if(result.error)throw Error(result.error)
    if(action==='people.invite')return {code:'EXAMPLE',link:'orbita://join/v2#example'}
    return result.data
   }}
  },{mode,notifications})
  await p.goto('http://127.0.0.1:43795/')
  await p.evaluate(()=>document.fonts.ready)
  return p
 }
 let h
 try{
  h=await start('host')
  await h.locator('.tk-task').first().waitFor()
  await button(h,'Подробнее')
  await snap(h,'updated')
  await button(h,'Скрыть сведения об обновлении')
  await h.reload()
  await h.locator('.tk-task').first().waitFor()
  assert.equal(await h.locator('.release-note').count(),0)
  await nav(h,'Настройки')
  for(const name of ['Интернет','Общие','Хранилище','Обновления','Уведомления']){
    await h.locator('.eco-tabs').getByText(name,{exact:true}).click()
    await h.locator('.settings-sections .panel').first().waitFor()
    if(name==='Уведомления')await h.getByText('Звук при переходе между разделами').click()
    await snap(h,name)
  }
  assert.equal(await h.evaluate(()=>localStorage.getItem('eco-navigation')),'off')
  await nav(h,'Отчёты')
  await button(h,'Другие отчёты')
  await button(h,'Кто сдаёт отчёты')
  const row=h.locator('.rp-staff-list label').filter({hasText:'Марина Белова'})
  await row.click()
  await row.locator('input:not(:checked)').waitFor()
  await snap(h,'reports')
  await button(h,'Готово')
  assert.equal(await h.locator('.rp-list').getByText('Марина Белова').count(),0)
  await button(h,'Кто сдаёт отчёты')
  await row.click()
  await row.locator('input:checked').waitFor()
  await button(h,'Готово')
  await nav(h,'Сотрудники')
  await button(h,'Карточка · Марина Белова')
  await h.locator('summary').first().click()
  await h.locator('.portrait-animals button').first().click()
  await h.locator('dialog img.ui-avatar[src^="data:image/gif"]').first().waitFor()
  await snap(h,'avatars')
  await button(h,'Сохранить')
  await h.locator('dialog').waitFor({state:'detached'})
  await h.reload()
  await nav(h,'Сотрудники')
  await h.locator('.team-person img.ui-avatar[src^="data:image/gif"]').first().waitFor()
  await nav(h,'Мессенджер')
  await button(h,'Новая группа')
  await h.getByPlaceholder('Например, проектный отдел').fill('Рабочая группа')
  await h.getByPlaceholder('Поиск по имени или должности').fill('Марина')
  await button(h,'Выбрать всех')
  await h.getByPlaceholder('Поиск по имени или должности').fill('')
  assert.equal(await h.locator('.msg-pick input:checked').count(),8)
  await h.locator('.msg-pick input').last().click()
  await snap(h,'group')
  await button(h,'Создать группу')
  await button(h,'GIF')
  await h.waitForFunction(()=>document.querySelector('.pet-gif img')?.naturalWidth===216)
  await h.waitForTimeout(450)
  await snap(h,'pets')
  await h.locator('.pet-choices button').first().click()
  await h.locator('.msg-line .pet-gif img').waitFor()
  await button(h,'Фон чата')
  await button(h,'Пейзажи')
  await h.waitForTimeout(400)
  await snap(h,'landscape')
  await button(h,'Озеро Луиз')
  await button(h,'Применить')
  await nav(h,'Задачи')
  await h.locator('.tk-task').first().click()
  await h.locator('.tk-composer textarea').fill('Черновик')
  await h.locator('.tk-gif-button').click()
  await h.locator('.pet-choices button').nth(2).click()
  await h.locator('.tk-message .pet-gif img').waitFor()
  assert.equal(await h.locator('.tk-composer textarea').inputValue(),'Черновик')
  await snap(h,'task-gif')
  assert.deepEqual(errors,[])
  console.log('PASS 1.4.20')
 }catch(e){if(h){await snap(h,'failure');console.log((await h.locator('body').innerText()).slice(-400))}throw e}
 finally{await b.close()}
}
once(sample.stdout,'data').then(run).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sample.kill())
