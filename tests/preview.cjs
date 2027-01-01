const {chromium}=require('playwright')
const path=require('node:path')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
 const p=await b.newPage({viewport:{width:1440,height:900}})
 const url=process.env.URL||'http://127.0.0.1:3315/'
 p.setDefaultTimeout(4000)
 p.on('pageerror',err=>console.error(err))
 p.on('console',msg=>{if(msg.type()==='error')console.error(msg.text())})
 const capture=async (name)=>{await p.waitForTimeout(380);await p.screenshot({path:path.resolve(__dirname,'../../scratch',name+'.png')})}
 try{
  await p.goto(url)
  await p.getByText('122.26',{exact:false}).first().waitFor()
  await capture('tasks')
  await p.getByText('122.26',{exact:false}).first().click()
  await capture('detail')
  for(const [name,section] of [['team','Сотрудники'],['calendar','Календарь'],['reports','Отчёты'],['time','Рабочее время'],['settings','Настройки'],['calls','Видеовстречи']]){
   await p.locator('.side-link').filter({hasText:section}).click()
   await capture(name)
   if(name==='reports'){await p.locator('main').getByText('Марина Белова',{exact:false}).first().click();await capture('sheet')}
   if(name==='time'){await p.locator('main').getByText('Марина Белова',{exact:false}).first().click();await capture('records')}
  }
  await p.setViewportSize({width:390,height:844});await p.reload();await capture('mobile')
 }finally{await b.close()}
})()
