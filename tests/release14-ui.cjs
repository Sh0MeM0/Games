'use strict'
const {chromium}=require('playwright')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events')
const assert=require('node:assert/strict')
const scratch=path.resolve(__dirname,'../../scratch')
fs.mkdirSync(scratch,{recursive:true})
const dir=fs.mkdtempSync(path.join(scratch,'release14-'))
async function test(){
 const sample=spawn(process.execPath,['demo.cjs'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:'43794',DEMO_DIR:dir}})
 let b
 try{
  await once(sample.stdout,'data')
  const errors=[]
  b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
  const p=await b.newPage({locale:'ru-RU',viewport:{width:1366,height:850}})
  p.setDefaultTimeout(7500)
  p.on('pageerror',err=>errors.push(err.message))
  await p.addInitScript(()=>{
    const info={mode:'host',connected:true,data:'D:\\База',version:'1.4.14',ips:['192.168.1.10'],autostart:true,
     updates:{phase:'sharing'},notifications:[{key:'messages',title:'Личные и групповые сообщения',enabled:true}],sounds:{task:1,chat:1,other:1,volume:60},internet:{mode:'off',address:'',ready:false}}
    window.inputs=[]
    window.orbit={setSound:async(k,v)=>{info.sounds[k]=v;return structuredClone(info)},authorizePrevious:async channel=>{info.updates.authorized={[channel]:true};return structuredClone(info)},
     print:async(sheet,pdf)=>{window.sheet=sheet;window.pdf=pdf},status:async()=>structuredClone(info),onVisibility:()=>()=>{},
     configure:async data=>{window.inputs.push(data);info.internet={...data,ready:data.mode!=='off'};return structuredClone(info)},
     call:async(action,payload)=>{
      const resp=await fetch('./rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,payload,token:'1'})})
      const result=await resp.json()
      if(result.error)throw Error(result.error)
      return result.data
     }}
  })
  await p.goto('http://127.0.0.1:43794/')
  const nav=name=>p.locator('.side-link[title="'+name+'"]').click()
  const button=name=>p.getByRole('button',{name,exact:true}).first().click()
  const snap=async file=>{await p.mouse.move(1,1);await p.waitForTimeout(200);await p.screenshot({path:path.join(scratch,file+'.png')})}
  await button('Плашки')
  await p.locator('.tk-task.tk-card').first().waitFor()
  await snap('cards14')
  await button('Планёрка')
  const rows=p.locator('.mt-table tbody tr')
  await rows.first().waitFor()
  await snap('meeting14')
  const n=await rows.count()
  await p.getByLabel('Отдел для планёрки').selectOption({label:'Лаборатория'})
  assert(await rows.count()<n&&await rows.count()>0)
  await button('Печать')
  const sampleSheet=await p.evaluate(()=>window.sheet)
  assert.equal(sampleSheet.rows.length,await rows.count())
  assert.equal(await p.evaluate(()=>window.pdf),false)
  await p.getByLabel('Отдел для планёрки').selectOption('')
  for(const width of [930,1380]){
    await p.setViewportSize({width,height:900})
    assert(await p.locator('.meeting').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  }
  await button('PDF')
  assert.equal(await p.evaluate(()=>window.pdf),true)
  const sheet=await p.evaluate(()=>window.sheet)
  assert.equal(sheet.rows.length,n)
  assert(sheet.rows.some(row=>row[6].includes('Волков')))
  await p.getByLabel('Поиск для планёрки').fill('костюковичи')
  assert.equal(await rows.count(),1)
  await p.getByLabel('Поиск для планёрки').fill('')
  const download=p.waitForEvent('download')
  await button('Excel')
  await (await download).saveAs(path.join(scratch,'plan14.xlsx'))
  const root=path.join(__dirname,'..')
  const fontRoot=path.join(root,'node_modules/@fontsource-variable/inter')
  const fonts=fs.readFileSync(path.join(fontRoot,'index.css'),'utf8').replace(
    /url\(\.\/files\/([a-z0-9-]+\.woff2)\)/g,(_,name)=>{
      const bytes=fs.readFileSync(path.join(fontRoot,'files',name))
      return 'url(data:font/woff2;base64,'+bytes.toString('base64')+')'
    })
  if(!fonts.includes('data:font/woff2;')||fonts.includes('./files/'))throw Error('Не удалось собрать шрифты печати')
  const printer=await b.newPage()
  const render=require('../desktop/meeting.cjs')
  async function pdf(name,data){
    await printer.setContent(render(data))
    await printer.addStyleTag({content:fonts})
    await printer.evaluate(()=>document.fonts.ready)
    await printer.pdf({path:path.join(scratch,name+'.pdf'),landscape:true,preferCSSPageSize:true,printBackground:true})
  }
  await pdf('plan14',sheet)
  const data=Array.from({length:104},(_,i)=>[String(i+1),'Объект '+(i+1)+' · '+(i%4?'Водоснабжение':'А'.repeat(200)),'24.02.2027','Марина Белова','Алексей Орлов','Людмила Алексеевна Коробейникова',i===15?Array(51).fill('Петрова Александра').join('\n'):'Олег Томский'])
  await pdf('stress14',{...sheet,rows:data})
  await printer.close()
  await button('Плашки')
  await p.locator('.tk-task.tk-card').filter({hasText:'Костюковичи'}).click()
  const names=p.locator('.tk-message:not(.mine)>div>b')
  await names.first().waitFor()
  assert((new Set(await names.evaluateAll(items=>items.map(i=>getComputedStyle(i).color)))).size>=2)
  await snap('authors14')
  await nav('Календарь')
  await p.locator('.bc-now .bc-add').click()
  await p.getByLabel('Текст пометки').fill('11:00 · Сверить график выездов')
  await button('Сохранить')
  await p.locator('.bc-agenda .bc-person').first().waitFor()
  await p.locator('.toast').waitFor({state:'hidden'})
  await p.locator('.bc-agenda').scrollIntoViewIfNeeded()
  await snap('calendar14')
  await p.locator('.bc-memo').first().click()
  await p.getByLabel('Текст пометки').fill('Обновлено')
  await button('Сохранить')
  await p.locator('.bc-agenda').getByText('Обновлено').waitFor()
  await nav('Настройки')
  await p.locator('.eco-tabs').getByText('Уведомления',{exact:true}).click()
  for(const label of ['Задачи и сроки','Сообщения','Остальные уведомления']){
   const select=p.locator('.sound-settings').getByLabel(label,{exact:true})
   assert.equal(await select.locator('option').count(),21)
   await select.selectOption('20')
   assert.equal(await select.inputValue(),'20')
  }
  await p.locator('.toast').waitFor({state:'hidden'})
  await p.locator('.sound-settings').screenshot({path:path.join(scratch,'sounds14.png')})
  await p.locator('.eco-tabs').getByText('Обновления',{exact:true}).click()
  const offer=p.locator('.panel').filter({hasText:'Обновления · 1.4.14'}).last()
  await offer.screenshot({path:path.join(scratch,'transfer14.png')})
  await button('Подключить версию 1.4.13')
  await p.getByText('Для сотрудников с 1.4.13 обновление доступно').waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS meeting, filter, PDF, Excel, 104 rows, distinct colors, note, 60 sound choices and upgrade UI')
 }finally{await b?.close();sample.kill();await once(sample,'exit').catch(()=>{});fs.rmSync(dir,{recursive:true,force:true})}
}
test().catch(e=>{console.error(e);process.exitCode=1})
