const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
const url=process.env.URL||'http://127.0.0.1:3315/'
const out=path.resolve(__dirname,'../../scratch')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
 const errors=[]
 const page=async()=>{
  const p=await b.newPage({viewport:{width:1366,height:768},deviceScaleFactor:2})
  p.setDefaultTimeout(7500)
  p.on('pageerror',err=>errors.push(err))
  return p
 }
 const verify=async(p,width)=>{
  const label=p.locator('.brand-credit:visible')
  await label.waitFor()
  assert.equal(await label.innerText(),'Made by Gena')
  assert.equal(await label.count(),1)
  const metrics=await label.evaluate(async el=>{
    const img=el.querySelector('img')
    await img.decode()
    const {x,y,width,height}=img.getBoundingClientRect()
    return {x,y,width,height,source:img.naturalWidth,overflow:el.scrollWidth>el.clientWidth+1}
  })
  assert.equal(metrics.overflow,false)
  assert.equal(metrics.width,width)
  assert.equal(metrics.height,width)
  assert.equal(metrics.source,80)
  assert.ok(metrics.y>0&&metrics.y<200)
 }
 try{
  const start=await page()
  await start.addInitScript(()=>window.orbit={status:async()=>({connected:false})})
  await start.goto(url)
  await verify(start,20)
  await start.screenshot({path:path.join(out,'brand-start.png'),clip:{x:40,y:40,width:280,height:122}})
  await start.getByText('Второстепенный компьютер').click()
  await verify(start,20)
  await start.setViewportSize({width:390,height:844})
  await verify(start,18)
  const p=await page()
  await p.goto(url)
  await verify(p,18)
  await p.screenshot({path:path.join(out,'brand-app.png'),clip:{x:0,y:0,width:224,height:106}})
  await p.locator('.desktop-nav').click()
  await p.locator('.brand-credit').waitFor({state:'hidden'})
  assert.equal(await p.locator('.sidebar .brand>img').isVisible(),true)
  await p.locator('.desktop-nav').click()
  await verify(p,18)
  await p.setViewportSize({width:1024,height:690})
  for(const name of ['Задачи','Отчёты','Рабочее время','Сотрудники','Календарь','Видеовстречи','Настройки']){
   await p.locator('.side-link').filter({hasText:name}).click()
   await verify(p,18)
  }
  await p.setViewportSize({width:390,height:844})
  await p.locator('.mobile-nav').click()
  await verify(p,18)
  assert.deepEqual(errors,[])
  console.log('OK: author credit, initial setup on both roles, seven screens, collapsed sidebar, mobile layout')
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
