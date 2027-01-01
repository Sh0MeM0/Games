'use strict'
// Run after npm run build. Requires Chromium on localhost with test media.
// No real camera, microphone, user data or external signaling service is used.
const {chromium,_electron}=require('playwright')
const {spawn}=require('node:child_process')
const fs=require('node:fs')
const path=require('node:path')
const {once}=require('node:events')
const assert=require('node:assert/strict')

async function exercise(){
  const root=path.resolve(__dirname,'..')
  const scratch=path.resolve(root,'../scratch')
  fs.mkdirSync(scratch,{recursive:true})
  const dir=fs.mkdtempSync(path.join(scratch,'calls-'))
  const port=Number(process.env.PORT)||43869
  const url='http://127.0.0.1:'+port+'/'
  const demo=spawn(process.execPath,['demo.cjs'],{cwd:root,env:{...process.env,PORT:port,DEMO_DIR:dir}})
  let browser
  try{
    demo.stderr.on('data',buf=>process.stderr.write(buf))
    await Promise.race([once(demo.stdout,'data'),once(demo,'exit').then(()=>{throw Error('Сбой запуска демосервера')})])
    const args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--disable-dev-shm-usage']
    const electron=process.env.ELECTRON_BIN
    if(electron){
      const entry=path.join(dir,'entry.cjs')
      fs.writeFileSync(entry,"const {app}=require('electron');app.on('window-all-closed',()=>{});app.whenReady().then(()=>{})")
      browser=await _electron.launch({executablePath:electron,args:[...args,'--no-sandbox','--disable-gpu','--user-data-dir='+dir,entry]})
    }else{
      browser=await chromium.launch({executablePath:process.env.CHROMIUM||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args})
    }
    async function participant(id){
      let page
      if(electron){
        const creating=browser.waitForEvent('window')
        await browser.evaluate(async({app,BrowserWindow})=>{
          await app.whenReady()
          const win=new BrowserWindow({width:1300,height:840,webPreferences:{backgroundThrottling:false}})
          await win.loadURL('about:blank')
        })
        page=await creating
      }else page=await browser.newPage({viewport:{width:1300,height:840}})
      page.setDefaultTimeout(16000)
      page.on('pageerror',e=>console.error('client',id,e.message))
      await page.addInitScript(id=>sessionStorage.orbitUser=String(id),id)
      await page.goto(url)
      await page.locator('.side-link').filter({hasText:'Видеовстречи'}).click()
      return page
    }
    const a=await participant(1),b=await participant(2),c=await participant(3)
    const button=(p,name)=>p.getByRole('button',{name,exact:true})
    await button(a,'Новая встреча').click()
    await a.getByLabel('Название встречи').fill('Рабочее совещание')
    await button(a,'Начать встречу').click()
    for(const p of [b,c]){
      await button(p,'Присоединиться').click()
      await button(p,'Войти').click()
    }
    function connected(page,count){
      return page.waitForFunction(count=>{
        const tiles=[...document.querySelectorAll('.vc-tile:not(.vc-self) video')]
        return tiles.length===count && tiles.every(v=>v.videoWidth>0&&!v.paused&&
          v.currentTime>0 && v.srcObject.getAudioTracks().some(t=>t.readyState==='live'&&!t.muted))
      },count)
    }
    try{
      await Promise.all([a,b,c].map(p=>connected(p,2)))
    }catch(error){
      for(const p of [a,b,c])console.error(await p.evaluate(()=>[document.querySelector('main').innerText,[...document.querySelectorAll('video')].map(v=>({width:v.videoWidth,paused:v.paused,audio:v.srcObject?.getAudioTracks()?.[0]?.muted}))]))
      throw error
    }
    console.log('Three participants receiving two live remote audio/video streams each')
    await button(b,'Выключить камеру').click()
    await button(b,'Выключить микрофон').click()
    await a.waitForFunction(()=>[...document.querySelectorAll('.vc-tile:not(.vc-self) video')].some(v=>v.style.opacity==='0'))
    assert.equal(await b.locator('.vc-self video').evaluate(v=>v.srcObject.getTracks().length),0)
    await button(b,'Включить камеру').click()
    await button(b,'Включить микрофон').click()
    await a.waitForFunction(()=>[...document.querySelectorAll('.vc-tile:not(.vc-self) video')].every(v=>v.style.opacity==='1'))
    await connected(a,2)
    await button(c,'Выйти').click()
    await connected(a,1)
    await b.locator('.side-link').filter({hasText:'Календарь'}).click()
    await a.getByText('Вы первый участник.',{exact:false}).waitFor()
    await button(a,'Выйти').click()
    await a.getByText('Активных встреч нет',{exact:true}).waitFor()
    console.log('Mute, resume, leave button, navigation cleanup and final room closure passed')
  }finally{
    await browser?.close()
    if(demo.exitCode==null){const exited=once(demo,'exit');demo.kill();await exited}
    fs.rmSync(dir,{recursive:true,force:true})
  }
}
exercise().catch(error=>{console.error(error);process.exitCode=1})
