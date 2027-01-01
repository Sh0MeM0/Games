'use strict'
const {chromium}=require('playwright')
const {createServer}=require('../server/index.cjs')
const {createReplica}=require('../desktop/replica.cjs')
const {request}=require('../desktop/transport.cjs')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const scratch=path.resolve(__dirname,'../../scratch')
const dir=fs.mkdtempSync(path.join(scratch,'offline-ui-'))
const url=process.env.URL||'http://127.0.0.1:3315/'
const port=47812,password='test-only-password'
const shot=(p,name)=>p.screenshot({path:path.join(scratch,'ui-'+name+'.png')})
const click=(p,name)=>p.getByRole('button',{name,exact:true}).first().click()
const nav=(p,x)=>p.locator('.side-link').filter({hasText:x}).click()
const errors=[]
async function run(){
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
 let server,token,client,replica,hostPage,employee
 async function start(){
  server=await createServer({dir,port})
  await server.start()
  token=(await server.local(server.initialized()?'host.login':'host.setup',{password})).token
 }
 const admin=(action,p={})=>server.local(action,p,token)
 function reopen(){
  replica?.close()
  replica=createReplica({file:path.join(dir,'employee.sqlite'),send:(a,p)=>request(client,a,p,port)})
 }
 async function page(host){
  const p=await b.newPage({viewport:{width:1250,height:805}})
  p.setDefaultTimeout(7500)
  p.on('pageerror',err=>errors.push(err))
  let enabled=false
  const status=()=>({mode:host?'host':client?'client':null,connected:host||!!client,ip:host?'':client?.ip,
   ips:host?['192.168.10.1','100.75.0.10']:[],autostart:enabled,sync:host?null:replica?.status(),data:'D:\\Орбита\\OrbitaData'})
  await p.exposeFunction('ipc',async(method,...args)=>{
   if(method==='status')return status()
   if(method==='autostart'){enabled=args[0];return status()}
   if(method==='connect'){
    assert.equal(args[0],'100.75.0.10')
    const h={ip:'127.0.0.1',pin:server.fingerprint}
    client={...h,...await request(h,'join',{password:args[1],code:args[2],name:args[3]},port)}
    reopen()
    return status()
   }
   if(method==='call')return host?admin(...args):replica.call(...args)
   if(method==='sync'){await replica.sync();return status()}
  })
  await p.addInitScript(()=>{window.orbit={onVisibility:()=>()=>{},problems:async()=>[]};for(const m of ['status','autostart','connect','call','sync'])window.orbit[m]=(...args)=>window.ipc(m,...args)})
  await p.goto(url)
  return p
 }
 try{
  await start()
  const h=hostPage=await page(true)
  await nav(h,'Настройки')
  const box=h.getByLabel('Запускать при входе в Windows')
  await box.check()
  assert.equal(await box.isChecked(),true)
  await nav(h,'Сотрудники')
  await click(h,'Пригласить')
  await h.getByLabel('Заполнить карточку заранее').check()
  await h.getByLabel('Имя и фамилия').fill('Лариса Иванова')
  await h.getByLabel('Должность',{exact:true}).fill('Инженер')
  const date=h.getByLabel('В должности с')
  await date.pressSequentially('02082020')
  await date.press('End')
  for(let i=0;i<4;i++)await date.press('Shift+ArrowLeft')
  await date.pressSequentially('2023')
  assert.equal(await date.inputValue(),'02.08.2023')
  await h.getByLabel('Дата рождения').fill('29.02.1996')
  await shot(h,'prepared')
  await click(h,'Сохранить без ссылки')
  await click(h,'Карточка · Лариса Иванова')
  assert.equal(await date.inputValue(),'02.08.2023')
  await click(h,'Выдать ссылку')
  const link=await h.locator('dialog .pin').innerText()
  assert.match(link,/^orbita:\/\/join\?host=100\.75\.0\.10&code=[A-F0-9]{12}$/)
  assert.ok(!link.includes(password))
  await shot(h,'invite')
  const e=employee=await page(false)
  await e.getByText('Второстепенный компьютер').click()
  await e.getByPlaceholder('192.168.1.10').fill(link)
  await e.locator('[name=password]').fill(password)
  assert.equal(await e.getByPlaceholder('Необязательно').inputValue(),link.slice(-12))
  await click(e,'Подключиться')
  await e.locator('.top-user').filter({hasText:'Лариса Иванова'}).waitFor()
  const {me}=await replica.call('state')
  assert.equal(me.position,'Инженер')
  await admin('people.access',{id:me.id,access:{manageRights:false,invite:false,assign:false,createTasks:true,scope:'all'}})
  await replica.sync()
  await h.close()
  await server.close();server=null
  await assert.rejects(replica.sync())
  reopen()
  await e.reload()
  await e.getByText(/Автономный режим\. Данные/).waitFor()
  await click(e,'Новая задача')
  await e.getByPlaceholder('Например, проектирование склада').fill('Создано без сети')
  await e.getByLabel('Начало работ').fill('01.02.2023')
  await click(e,'Добавить раздел')
  await shot(e,'task')
  await click(e,'Создать задачу')
  await e.locator('h2').filter({hasText:'Создано без сети'}).waitFor()
  await click(e,'Изменить')
  await e.getByLabel('Крайний срок').pressSequentially('01022023')
  await click(e,'Сохранить')
  await e.getByText('Среда, 1 февраля 2023',{exact:true}).waitFor()
  await nav(e,'Отчёты')
  const year=e.getByLabel('Год отчёта')
  const original=await year.inputValue()
  await year.click()
  await year.pressSequentially('2023')
  assert.equal(await year.inputValue(),'2023')
  await year.click()
  await year.pressSequentially(original)
  await click(e,'Заполнить за сегодня')
  await e.locator('textarea').fill('Проверено offline')
  await click(e,'Сохранить')
  await e.getByText('Проверено offline',{exact:true}).first().waitFor()
  await e.reload()
  await e.getByText('Создано без сети',{exact:true}).first().waitFor()
  await nav(e,'Настройки')
  await e.locator('.eco-tabs').getByText('Интернет',{exact:true}).click()
  await shot(e,'offline')
  await start()
  for(let i=0;i<80&&replica.status().pending;i++)await e.waitForTimeout(200)
  assert.equal(replica.status().pending,0)
  assert.equal(replica.status().conflicts,0)
  assert.equal((await admin('tasks.list'))[0].due,'2023-02-01')
  assert.ok((await admin('reports.month',{userId:me.id})).days.some(d=>d.body==='Проверено offline'))
  await e.getByText(/Автономный режим\. Данные/).waitFor({state:'hidden'})
  await shot(e,'synced')
  assert.deepEqual(errors,[])
  console.log('PASS UI: select year, prepared profile and invite, link autofill, task and report offline, automatic reconnect')
 }catch(e){
  console.error(errors)
  for(const [name,p] of Object.entries({hostPage,employee}))if(p&&!p.isClosed())await shot(p,'error-'+name)
  throw e
 }finally{await b.close();replica?.close();await server?.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
