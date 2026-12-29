// Browser integration of the same application and RPC transport as Electron.
const {chromium}=require('playwright')
const {createServer}=require('../server/index.cjs')
const {request}=require('../desktop/transport.cjs')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const scratch=path.resolve(__dirname,'../../scratch')
const dir=fs.mkdtempSync(path.join(scratch,'flow-'))
const port=47811
const password='example-test-password'
const name='Марина Белова'
const url=process.env.URL||'http://127.0.0.1:3315/'
const errors=[]
async function run(){
 const server=await createServer({dir,port})
 await server.start()
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
 const make=async()=>{
  const p=await b.newPage({viewport:{width:1366,height:850}})
  p.setDefaultTimeout(7500)
  p.on('pageerror',err=>errors.push(err))
  let token,mode
  const host={ip:'127.0.0.1',pin:server.fingerprint}
  await p.exposeFunction('ipc',async(method,...args)=>{
   if(method==='status')return {mode,connected:!!token,initialized:mode==='host',ip:'',ips:['192.168.1.10'],fingerprint:server.fingerprint,autostart:false}
   if(method==='host'){token=(await server.local('host.setup',{password:args[0]})).token;mode='host';return}
   if(method==='connect'){
    token=(await request(host,'join',{password:args[1],code:args[2],name:args[3]},port)).token;mode='client';return
   }
   if(method==='call')return mode==='host'?await server.local(...args,token):await request({...host,token},...args,port)
  })
  await p.addInitScript(()=>{window.orbit={onVisibility:()=>()=>{}};for(const m of ['status','host','connect','call'])window.orbit[m]=(...args)=>window.ipc(m,...args)})
  await p.goto(url)
  return p
 }
 const snap=async(p,n)=>{await p.waitForTimeout(300);await p.screenshot({path:path.join(scratch,n+'.png')})}
 const click=(p,name)=>p.getByRole('button',{name,exact:true}).first().click()
 const nav=(p,x)=>p.locator('.side-link').filter({hasText:x}).click()
 const host=await make(),client=await make()
 try{
  await host.locator('[name=password]').waitFor()
  await snap(host,'host-role')
  await host.locator('[name=password]').fill(password)
  await click(host,'Запустить сервер')
  await host.getByText('С чего начать?').waitFor(); await snap(host,'empty-host')
  await nav(host,'Сотрудники')
  await click(host,'Новый отдел')
  await host.getByLabel('Название отдела').fill('Лаборатория')
  await click(host,'Сохранить')
  await click(host,'Пригласить')
  await host.getByLabel('Имя и фамилия').fill(name)
  await click(host,'Создать приглашение')
  const code=await host.locator('.team-code strong').innerText()
  assert.equal(code.length,12)
  await click(host,'Готово')
  await client.getByText('Второстепенный компьютер').click()
  await snap(client,'client-role')
  await client.getByPlaceholder('192.168.1.10').fill('192.168.1.10')
  await client.locator('[name=password]').fill(password)
  await client.getByPlaceholder('Необязательно').fill(code)
  await click(client,'Подключиться')
  await client.getByLabel('Должность',{exact:true}).fill('Инженер')
  await client.getByLabel('Дата рождения',{exact:false}).fill('1990-12-03')
  await client.getByLabel('В должности с').fill('2025-01-01')
  await click(client,'Сохранить')
  await click(client,'Начать перерыв')
  await click(client,'Продолжить работу')
  await nav(client,'Отчёты')
  await click(client,'Заполнить за сегодня')
  await client.locator('textarea').fill('Проверила расчёты и оформила протокол.')
  await click(client,'Сохранить')
  await client.getByText('Проверила расчёты и оформила протокол.',{exact:true}).first().waitFor()
  await host.reload()
  await nav(host,'Сотрудники')
  await host.getByText(name,{exact:true}).click()
  await click(host,'Уволить')
  await click(host,'Перенести в архив')
  await host.getByText('Карточка и отчёты перенесены в архив').waitFor()
  await nav(host,'Отчёты')
  await host.locator('main').getByText('Архив',{exact:false}).first().click()
  await host.getByText(name,{exact:true}).first().click()
  await host.getByText('Проверила расчёты и оформила протокол.',{exact:true}).first().waitFor()
  await client.reload()
  await client.getByText(/Сеанс завершён/).waitFor()
  await nav(host,'Сотрудники')
  await host.locator('.team-menu button').filter({hasText:'Архив'}).click()
  await click(host,'Карточка · '+name)
  await click(host,'Восстановить и выдать код')
  const renewed=await host.locator('.team-code strong').innerText()
  assert.equal(renewed.length,12)
  assert.notEqual(renewed,code)
  await click(host,'Готово')
  const replacement=await make()
  await replacement.getByText('Второстепенный компьютер').click()
  await replacement.getByPlaceholder('192.168.1.10').fill('192.168.1.10')
  await replacement.locator('[name=password]').fill(password)
  await replacement.getByPlaceholder('Необязательно').fill(renewed)
  await click(replacement,'Подключиться')
  await nav(replacement,'Отчёты')
  await replacement.getByText('Проверила расчёты и оформила протокол.',{exact:true}).first().waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS UI: setup, department, invite, join, profile, timer, report, dismissal, archive, blocked session, restore report on a new device')
 }catch(e){console.error(errors);await snap(host,'host-error');await snap(client,'client-error');throw e}
 finally{await b.close();await server.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
