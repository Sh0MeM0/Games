const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const url=process.env.URL||'http://127.0.0.1:3332/'
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
 const p=await b.newPage({viewport:{width:1024,height:700}})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 try{
  const cdp=await p.context().newCDPSession(p)
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:4})
  const start=Date.now()
  await p.goto(url)
  await p.locator('.tk-task').first().waitFor()
  console.log('Task rows visible after',Date.now()-start,'ms, including page load, 4x CPU throttling')
  const go=async(name,selector)=>{
   const start=Date.now()
   await p.locator('.side-link').filter({hasText:name}).click()
   await p.locator(selector).first().waitFor()
   console.log(name,Date.now()-start,'ms',await p.locator(selector).count(),'rows',await p.locator('*').count(),'DOM nodes')
   const widths=await p.evaluate(()=>[document.querySelector('main').scrollWidth,document.querySelector('main').offsetWidth])
   assert(widths[0]<=widths[1]+1,'Layout overflow: '+name)
  }
  await go('Сотрудники','.team-person')
  await p.getByPlaceholder('Найти сотрудника').fill('Сотрудник 9999')
  await p.getByText('Сотрудник 9999',{exact:true}).first().waitFor()
  await go('Отчёты','.rp-staff tbody tr')
  await go('Рабочее время','.rp-staff tbody tr')
  await go('Календарь','.bc-day')
  await go('Задачи','.tk-task')
  await p.getByRole('button',{name:'Новая задача'}).click()
  await p.locator('dialog').waitFor()
  assert((await p.locator('dialog *').count())<1000)
  assert.deepEqual(errors,[])
  console.log('OK: last person search, large teams, calendar, task editor, no JS errors.')
 }finally{await b.close()}
})()
