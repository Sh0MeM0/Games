'use strict'
const {chromium}=require('playwright')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events')
const assert=require('node:assert/strict')
const scratch=path.resolve(__dirname,'../../scratch')
fs.mkdirSync(scratch,{recursive:true})
const dir=fs.mkdtempSync(path.join(scratch,'mail-ui-'))
async function test(){
 const sample=spawn(process.execPath,['demo.cjs'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:'43793',DEMO_DIR:dir}})
 let b
 try{
  await once(sample.stdout,'data')
  const errors=[]
  b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
  const p=await b.newPage({locale:'ru-RU',viewport:{width:1370,height:875}})
  p.setDefaultTimeout(7500)
  p.on('pageerror',err=>errors.push(err.message))
  const nav=name=>p.locator('.side-link[title="'+name+'"]').click()
  const button=name=>p.getByRole('button',{name,exact:true}).first().click()
  const shot=async(name,node)=>{await p.mouse.move(5,5);await node.screenshot({path:path.join(scratch,'mail-'+name+'.png')})}
  await p.addInitScript(file=>{
   const user='office@example.org'
   const l={subject:'Согласование схемы водоснабжения',from:'Проектный отдел <sender@example.org>',date:'2026-12-29T10:08:00Z',
     text:'Добрый день!\n\nНаправляем обновлённую схему водоснабжения участка. На листе 2 показаны точки подключения.\n\nПросим проверить отметки и передать замечания до пятницы.\n\nС уважением,\nПроектный отдел',files:[file]}
   const call=async(action,payload)=>{
    const resp=await fetch('./rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,payload,token:'1'})})
    const result=await resp.json()
    if(result.error)throw Error(result.error)
    return result.data
   }
   window.orbit={status:async()=>({mode:'host',connected:true,ips:[]}),onVisibility:()=>()=>{},call,
    saveAttachment:async({mailTask,index})=>{window.file=await call('tasks.mailFile',{id:mailTask,index});return window.file.name},
    onMailChange:cb=>{window.arrive=()=>{window.incoming=true;cb('INBOX')};return ()=>{window.arrive=null}},
    mail:async(action,p)=>{
     if(action==='web'){window.webPage=p.where;return}
     if(action==='watch')return {changed:false}
     if(action==='status'||action==='logout')return {}
     if(action==='login')return {user,folders:[{path:'INBOX'},{path:'Отправленные'}]}
     if(action==='list')return {page:0,total:6,validity:'1',items:[l.subject,window.incoming?'Новое письмо без основного ПК':'Материалы для экспертизы','Протоколы анализа воды','Встреча проектной группы','Заявка на обследование','План работ на январь'].map((subject,i)=>({uid:i+1,subject,from:['Проектный отдел','Елена Белова','Лаборатория','Технический совет','Служба заказчика','Сметный отдел'][i],date:new Date(+new Date(l.date)-86400000*i).toISOString(),unseen:i===1||i===3}))}
     if(action==='read')return {...l,key:'selected',files:[{name:file.name,size:62000}]}
     if(action==='task')return call('tasks.save',{mail:{...l,files:p.files.map(i=>l.files[i])},title:p.title,description:p.description,executorId:p.assignee,responsibleId:p.assignee})
    }}
  },require('../server/letter.cjs').fileOf('Схема участка.pdf',Buffer.alloc(62000,42)))
  await p.goto('http://127.0.0.1:43793/')
  await nav('Сотрудники');await button('Права')
  await p.locator('.job-link').filter({hasText:'Главный инженер проекта'}).click()
  await p.locator('#job-editor select').first().selectOption('department')
  await p.getByText('Редактировать задачи всех отделов',{exact:true}).click()
  await shot('rights',p.locator('.ui-modal').last())
  await button('Сохранить права')
  await p.locator('#job-editor').waitFor({state:'hidden'})
  await p.locator('.toast').waitFor({state:'hidden'})
  await nav('Почта')
  await shot('login',p.locator('.mb-methods'))
  for(const [name,target] of [['Войти по QR-коду','login'],['Открыть входящие','inbox'],['Открыть мобильную версию в программе','mobile'],['Открыть создание пароля в браузере','appPassword'],['В браузере','browser'],['Завершить сеанс','close'],['Создать пароль приложения после входа по QR-коду','passwords']]){
    await button(name)
    assert.equal(await p.evaluate(()=>window.webPage),target)
  }
  await p.locator('input[name=user]').fill('office@example.org')
  await p.locator('input[name=pass]').fill('test')
  await button('Войти в почту')
  await p.locator('.mb-items button').first().click()
  await p.locator('.mb-text').waitFor()
  await shot('inbox',p.locator('.mb-box'))
  await p.locator('.mb-actions .ui-btn').click()
  await p.locator('#mb-create select').waitFor()
  await button('Отмена')
  assert.equal(await p.locator('.mb-assign').count(),6)
  await p.locator('.mb-assign').nth(1).click()
  await p.locator('#mb-create select').waitFor()
  await button('Отмена')
  await p.locator('.mb-assign').first().click()
  await p.locator('#mb-create select').selectOption('3')
  await p.locator('#mb-create textarea').fill('Сверить точки подключения с планом и подготовить замечания.')
  await shot('create',p.locator('.ui-modal').last())
  await p.waitForFunction(()=>!!window.arrive)
  await p.evaluate(()=>window.arrive())
  await p.locator('.mb-items').getByText('Новое письмо без основного ПК').waitFor({timeout:2000})
  assert.equal(await p.locator('#mb-create select').inputValue(),'3')
  assert.match(await p.locator('#mb-create textarea').inputValue(),/Сверить точки/)
  await p.locator('[form=mb-create]').click()
  await p.locator('.mb-copy .mb-text').waitFor()
  await p.locator('.mb-copy .mb-attachments button').click()
  await p.waitForFunction(()=>window.file?.name)
  assert.equal(await p.evaluate(()=>window.file.name),'Схема участка.pdf')
  await shot('task',p.locator('.mb-copy'))
  assert.deepEqual(errors,[])
  console.log('PASS report scope, edit all, mailbox, message, task, download')
 }finally{await b?.close();sample.kill();fs.rmSync(dir,{recursive:true,force:true})}
}
test().catch(e=>{console.error(e);process.exitCode=1})
