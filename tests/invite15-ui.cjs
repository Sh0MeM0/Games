'use strict'
const {chromium}=require('playwright')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {once}=require('node:events')
const assert=require('node:assert/strict')
const net=require('../desktop/internet.cjs'),{createServer}=require('../server/index.cjs')
const scratch=path.resolve(__dirname,'../../scratch')
const dir=fs.mkdtempSync(path.join(scratch,'invite-'))
const url='http://127.0.0.1:43302/'
const {randomBytes}=require('node:crypto')
async function run(){
 const sample=spawn(process.execPath,['demo.cjs'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:'43302',DEMO_DIR:dir}})
 let b,server
 try{
  await once(sample.stdout,'data')
  const peer={mode:'auto',id:randomBytes(32).toString('hex'),cloud:randomBytes(32).toString('hex')}
  const base=path.join(dir,'synthetic')
  fs.mkdirSync(base)
  server=await createServer({dir:base,internetLink:t=>net.invitation(peer,t)})
  const owner=await server.local('host.setup',{password:randomBytes(16).toString('hex')})
  const host=(a,p)=>server.local(a,p,owner.token)
  const names=['Екатерина Миронова','Александра Лунина']
  for(const name of names)await host('people.invite',{name,prepare:true,later:true})
  const errors=[]
  b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
  const page=async()=>{
   const p=await b.newPage({locale:'ru-RU',viewport:{width:1366,height:840}})
   p.setDefaultTimeout(5800)
   p.on('pageerror',err=>errors.push(err.message))
   return p
  }
  const p=await page()
  const button=(p,name)=>p.getByRole('button',{name,exact:true}).first().click()
  const capture=(locator,name)=>locator.screenshot({path:path.join(scratch,name+'.png')})
  await p.exposeFunction('rpc',host)
  await p.addInitScript(()=>{
    const info={mode:'host',connected:true,data:'D:\\База',version:'1.4.19',ips:['192.168.1.10'],autostart:true,
      internet:{mode:'auto',address:'',ready:true,cloudReady:true,streamReady:true},updates:{phase:'sharing',authorized:{}}}
    window.orbit={linkTab:async()=>{throw Error('Unexpected browser launch')},checkLink:async()=>structuredClone(info),status:async()=>structuredClone(info),onVisibility:()=>()=>{},
     authorizePrevious:async c=>{info.updates.authorized[c]=true;return structuredClone(info)},
     configure:async data=>{info.internet={...data,primaryReady:true,backupReady:!!data.address,ready:true};return structuredClone(info)},
     call:async(a,p)=>window.rpc(a,p),copyInvitation:async link=>{window.copied=link;return true}}
  })
  await p.goto(url)
  const nav=name=>p.locator('.side-link[title="'+name+'"]').click()
  await nav('Сотрудники')
  await p.locator('.team-menu').getByText('Подключения',{exact:true}).click()
  const links=[]
  for(const [i,name] of names.entries()){
    await p.locator('.team-rows').getByText(name,{exact:true}).click()
    await button(p,'Выдать ссылку')
    await p.locator('.invite-number strong').filter({hasText:'-'}).waitFor()
    const area=p.getByLabel('Интернет-ссылка',{exact:true})
    const link=await area.inputValue()
    assert.equal(await p.locator('.invite-number strong').innerText(),net.reference(link))
    assert(await area.evaluate(el=>el.clientHeight>=el.scrollHeight-1&&el.clientWidth>=el.scrollWidth-1))
    links.push(link)
    if(i===0)await capture(p.locator('dialog'),'invite15')
    await button(p,'Копировать интернет-ссылку')
    assert.equal(await p.evaluate(()=>window.copied),link)
    await button(p,'Готово')
    const {token}=await server.remote('join.link',{ticket:net.parse(link).ticket})
    assert.equal((await server.remote('state',{},token)).me.name,name)
  }
  assert.notEqual(links[0],links[1])
  await nav('Настройки')
  await p.locator('.eco-tabs').getByText('Интернет',{exact:true}).click()
  await p.getByText('Резервная связь готова').waitFor()
  await p.getByText('Фоновая связь через сервер').waitFor()
  assert.equal(await p.locator('.net-panel input[type="checkbox"]').count(),1)
  assert.equal(await p.getByText('Подключить через браузер').count(),0)
  await capture(p.locator('.net-panel'),'network15')
  await button(p,'Проверить связь')
  await p.getByText(/Зашифрованный пакет отправлен/).waitFor()
  await p.locator('.net-panel summary').click()
  await p.locator('.net-panel input[placeholder="https://relay.example.org"]').fill('https://relay.example.org')
  await p.locator('.net-panel').getByRole('button',{name:'Применить'}).click()
  await p.getByText('Резервный узел подключён').waitFor()
  await capture(p.locator('.net-panel'),'backup15')
  await p.locator('.eco-tabs').getByText('Обновления',{exact:true}).click()
  const panel=p.locator('.panel').filter({hasText:'Обновления · 1.4.19'}).last()
  await p.waitForTimeout(3800)
  await capture(panel,'upgrade15')
  await button(p,'Подключить версию 1.4.14')
  await p.getByText('Для сотрудников с 1.4.14 обновление доступно').waitFor()
  const c=await page()
  await c.addInitScript(link=>{
    window.orbit={status:async()=>({connected:false,invite:{link}}),
      onJoining:cb=>{window.progress=cb},joinLink:async()=>new Promise((resolve,reject)=>{
        window.stop=()=>reject(Error('Подключение отменено'))
        window.progress({attempt:2,limit:4,seconds:21})
      }),cancelJoin:async()=>window.stop()}
  },links[0])
  await c.goto(url)
  await c.getByText(net.reference(links[0])).waitFor()
  await capture(c.locator('.connect-card form'),'accept15')
  await button(c,'Принять приглашение')
  await c.getByText(/Ждём сеть/).waitFor()
  await button(c,'Отменить подключение')
  await c.getByText('Подключение отменено').waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS prepared cards, different copied URLs and matched employee profiles, paired references, optional relay, approval, cancel')
 }finally{
  await b?.close()
  await server?.close()
  sample.kill();await once(sample,'exit').catch(()=>{})
  fs.rmSync(dir,{recursive:true,force:true})
 }
}
run().catch(e=>{console.error(e.message.slice(0,800));process.exitCode=1})
