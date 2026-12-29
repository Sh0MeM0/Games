'use strict'
const {chromium}=require('playwright')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events')
const assert=require('node:assert/strict')
const scratch=path.resolve(__dirname,'../../scratch')
fs.mkdirSync(scratch,{recursive:true})
const dir=fs.mkdtempSync(path.join(scratch,'tasks142-'))
const sample=spawn(process.execPath,['demo.cjs'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:'43783',DEMO_DIR:dir}})
async function run(){
 const errors=[]
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
 const base='http://127.0.0.1:43783/'
 const page=async id=>{
  const p=await b.newPage({locale:'ru-RU',viewport:{width:1376,height:900}})
  p.setDefaultTimeout(25000)
  p.on('pageerror',err=>errors.push(err.message))
  await p.addInitScript(id=>sessionStorage.orbitUser=String(id),id)
  await p.goto(base)
  await p.locator('.tk-task').first().waitFor()
  return p
 }
 const button=(p,name)=>p.getByRole('button',{name,exact:true}).first().click()
 const field=(p,name)=>p.locator('dialog').getByLabel(name,{exact:true})
 const title='Проверка водоснабжения объекта'
 const snap=async(p,name)=>{
  await p.mouse.move(8,8)
  await p.locator('dialog').screenshot({path:path.join(scratch,name+'.png')})
 }
 let e,h,manager
 try{
  e=await page(3)
  await button(e,'Новая задача')
  await e.locator('#tk-edit input[placeholder^="Например"]').fill(title)
  for(const [role,id] of [['Постановщик',2],['Ответственный',3],['Исполнитель',4]]){
   assert(await field(e,role).isEnabled())
   await field(e,role).selectOption(String(id))
  }
  await field(e,'Крайний срок').fill('09.08.2030')
  await button(e,'Добавить раздел')
  await field(e,'Название раздела 1').fill('План сетей')
  await field(e,'Исполнитель раздела 1').selectOption('5')
  assert.match(await e.locator('.tk-from-section').innerText(),/Андрей Морозов/)
  await snap(e,'editor142')
  await button(e,'Добавить раздел')
  await field(e,'Название раздела 2').fill('Расчёт расхода воды')
  await field(e,'Исполнитель раздела 2').selectOption('5')
  assert.equal(await e.locator('.tk-from-section').count(),1)
  await button(e,'Создать задачу')
  await e.locator('.tk-scroll h2').getByText(title).waitFor()
  for(const [k,v] of [['Постановщик','Марина Белова'],['Ответственный','Сергей Волков'],['Исполнитель','Ольга Соколова'],['Соисполнители','Андрей Морозов']]){
   const row=e.locator('.tk-line').filter({hasText:k})
   assert.equal(await row.locator('.tk-assignee').count(),1)
   assert((await row.innerText()).includes(v))
  }
  await button(e,'Изменить')
  assert(await field(e,'Крайний срок').isDisabled())
  await button(e,'Отмена')
  h=await page(1)
  await h.locator('.tk-task').filter({hasText:title}).click()
  await button(h,'Изменить')
  assert.equal(await h.getByText('Перенести сроки',{exact:true}).count(),0)
  await field(h,'Крайний срок').fill('10102030')
  await field(h,'Исполнитель раздела 1').selectOption('6')
  assert.equal(await h.locator('.tk-from-section').count(),2)
  await h.getByRole('button',{name:'Удалить раздел'}).nth(1).click()
  assert.match(await h.locator('.tk-from-section').innerText(),/Анна Лебедева/)
  await button(h,'Сохранить')
  await h.locator('dialog').waitFor({state:'detached'})
  await h.locator('.tk-line').filter({hasText:'Анна Лебедева'}).waitFor()
  await button(h,'Изменить')
  assert.equal(await field(h,'Крайний срок').inputValue(),'10.10.2030')
  await button(h,'Отмена')
  const rpc=async(action,payload={})=>{
   const res=await h.request.post(base+'rpc',{data:{action,payload,token:'1'}})
   const result=await res.json()
   assert(!result.error,result.error)
   return result.data
  }
  const invited=await rpc('people.invite',{name:'Ирина Петрова',prepare:true,later:true})
  await h.reload()
  await button(h,'Новая задача')
  await field(h,'Постановщик').selectOption(String(invited.id))
  assert.match(await field(h,'Постановщик').locator('option:checked').innerText(),/Ирина Петрова · приглашён/)
  await button(h,'Отмена')
  const state=await rpc('state')
  const user=state.people.find(p=>p.id===7)
  await rpc('profile.save',{...user,position:'Главный инженер проекта',confirmPosition:true})
  manager=await page(7)
  await manager.locator('.tk-task').filter({hasText:title}).click()
  await button(manager,'Изменить')
  assert.equal(await manager.locator('#tk-edit').count(),0)
  await field(manager,'Крайний срок').fill('20102030')
  await snap(manager,'dates142')
  await button(manager,'Сохранить')
  await manager.locator('dialog').waitFor({state:'detached'})
  assert.equal((await rpc('tasks.list')).find(t=>t.title===title).due,'2030-10-20')
  assert.deepEqual(errors,[])
  console.log('PASS three editable roles, automatic co-executors, reassignment, date rights, manager date-only edit')
 }catch(err){
  for(const [name,p] of Object.entries({e,h,manager}))if(p)console.log(name,(await p.locator('body').innerText()).slice(-450))
  throw err
 }finally{await b.close()}
}
once(sample.stdout,'data').then(run).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>sample.kill())
