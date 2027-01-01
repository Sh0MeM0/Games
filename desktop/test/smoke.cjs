'use strict'
// Separate, isolated profiles only. Example command in desktop/README.md.
const {app,dialog,shell}=require('electron')
const {execFile}=require('node:child_process')
const path=require('node:path')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const work=path.resolve(__dirname,'../../../scratch')
const dir=app.getPath('userData')
if(!dir.startsWith(path.join(work,'smoke-')))throw Error('Use an isolated smoke-test profile')
const role=process.env.ORBIT_ROLE||'host'
let printCalls=0
dialog.showSaveDialog=async(_,opt)=>({filePath:path.join(dir,opt.defaultPath?.endsWith('.html')?'invite.html':'report.pdf')})
const built=process.env.ORBIT_APP
const password='тестовый-пароль'
const root=path.resolve(__dirname,'../..')
const source=built || path.join(work,'mock-app')
if(!built && role==='host'){
  fs.mkdirSync(path.join(source,'dist'),{recursive:true})
  fs.cpSync(path.join(root,'package.json'),path.join(source,'package.json'))
  fs.cpSync(path.join(root,'server'),path.join(source,'server'),{recursive:true})
  fs.cpSync(path.join(root,'node_modules/node-forge'),path.join(source,'node_modules/node-forge'),{recursive:true})
  fs.cpSync(path.join(root,'public/icon.png'),path.join(source,'dist/icon.png'))
  for(const name of ['main.cjs','host.cjs','host-worker.cjs','mail.cjs','webmail.cjs','invitations.cjs','release.cjs','updates.cjs','publisher.cjs','diagnostics.cjs','windows-icon.cjs','transport.cjs','preload.cjs','replica.cjs','internet.cjs','automatic.cjs','internet-worker.cjs','storage.cjs','print.cjs','notifications.cjs','toast.cjs'])
    fs.cpSync(path.join(root,'desktop',name),path.join(source,'desktop',name))
  fs.writeFileSync(path.join(source,'dist/index.html'),'<html><body>test</body></html>')
}
function fail(e){
  console.error(e)
  app.exit(1)
}
dialog.showErrorBox=(title,body)=>fail(Error(title+' '+body))
dialog.showMessageBox=async(_,args)=>{
  assert(args.detail.includes(process.env.ORBIT_PIN))
  return {response:0}
}
function worker(profile,role,env){
  const flags=['--disable-gpu','--use-fake-device-for-media-stream',
    '--user-data-dir='+profile,__filename,...(env.ORBIT_LINK?['--',env.ORBIT_LINK]:[])]
  return new Promise((ok,fail)=>{
    execFile(process.execPath,flags,{timeout:35000,env:{...process.env,...env,ORBIT_ROLE:role}},(e,out,err)=>{
      console.log(out)
      if(e){ console.error(err);fail(e) }
      else ok()
    })
  })
}
async function test(win){
  const ev=code=>win.webContents.executeJavaScript(code,true)
  const call=(name,...args)=>ev('window.orbit.'+name+'(...'+JSON.stringify(args)+')')
  const rpc=(...args)=>call('call',...args)
  const initial=await call('status')
  const snap=async name=>{
    if(!built)return
    await new Promise(ok=>setTimeout(ok,800))
    const png=(await win.webContents.capturePage()).toPNG()
    fs.writeFileSync(path.join(work,name+'.png'),png)
    console.log('body:',(await ev('document.body.innerText')).slice(0,320))
  }
  console.log('initial',role,initial.mode)
  if(role==='host'){
    assert.equal(initial.mode,null)
    await snap('startup')
    if(built){
      await ev(`(() => {
        const input=document.querySelector('input[type=password]')
        input.value=${JSON.stringify(password)}
        input.form.requestSubmit()
      })()`)
      await new Promise(ok=>setTimeout(ok,1600))
    } else await call('host',password)
    const status=await call('status')
    await snap('desktop')
    assert.equal(status.mode,'host')
    assert(status.fingerprint)
    if(built)await ev("navigator.clipboard.writeText('Тест')")
    assert.equal((await rpc('state')).me.role,'admin')
    await assert.rejects(rpc('host.login'))
    const logFolder=path.join(status.data,'logs')
    const file=path.join(logFolder,'errors.log')
    assert(fs.existsSync(file))
    let opened
    shell.openPath=async folder=>{opened=folder;return ''}
    await call('openLogs')
    assert.equal(opened,logFolder)
    if(built){
      await ev(`window.dispatchEvent(new ErrorEvent('error',{error:new TypeError("private-ui-text")}))`)
      await new Promise(ok=>setTimeout(ok,250))
      const logs=fs.readFileSync(file,'utf8')
      assert(logs.includes('"area":"renderer"')&&logs.includes('"code":"TypeError"'))
      assert(!logs.includes(password)&&!logs.includes('private-ui-text')&&!logs.includes(status.data))
      console.log('errors.log OK: main, renderer, private fields, folder')
    }
    const invite=await rpc('people.invite',{name:'Ирина'})
    const profile=fs.mkdtempSync(path.join(work,'smoke-client-'))
    await worker(profile,'register',{ORBIT_PIN:status.fingerprint, ORBIT_CODE:invite.code})
    const cfg=fs.readFileSync(path.join(profile,'client.json'),'utf8')
    assert(!cfg.includes(password)&&!cfg.includes(invite.code))
    await rpc('host.password',{password:'после-регистрации-2027'})
    await worker(profile,'restart',{ORBIT_PIN:status.fingerprint})
    console.log('saved client resumed after password rotation')
    if(built){
      const click=async label=>{
        const target='Array.from(document.querySelectorAll("button")).find(b=>b.innerText.trim()==='+JSON.stringify(label)+')'
        await waitUI(target)
        await ev(target+'.click()')
      }
      const waitUI=async code=>{
        for(let i=0;i<100;i++){
          if(await ev('Boolean('+code+')'))return
          await new Promise(ok=>setTimeout(ok,120))
        }
        throw Error('Timed out waiting for '+code+' '+(await ev('document.body.innerText')).slice(-300))
      }
      const original=await rpc('tasks.save',{title:'Контроль постановщика',start:'2027-01-21T07:00:00Z',due:'2027-01-30'})
      const row='Array.from(document.querySelectorAll(".tk-task")).find(b=>b.innerText.includes("Контроль постановщика"))'
      const owner='document.querySelector(\'#tk-edit select[aria-label="Постановщик"]\')'
      await ev('document.querySelector(\'.side-link[title="Задачи"]\').click()')
      await waitUI(row)
      await ev(row+'.click()')
      await waitUI('document.querySelector(".tk-footer")')
      await click('Изменить')
      await waitUI(owner)
      assert.equal(await ev(owner+'.disabled'),false)
      assert.equal(await ev(owner+'.value'),String(original.creatorId))
      await waitUI('Array.from('+owner+'.options).some(o=>o.value==="'+invite.id+'")')
      await ev('(()=>{const s='+owner+';s.value="'+invite.id+'";s.dispatchEvent(new Event("change",{bubbles:true}))})()')
      await click('Сохранить')
      await waitUI('!document.querySelector("#tk-edit")')
      const updatedOwner=(await rpc('tasks.get',{id:original.id})).task
      assert.equal(updatedOwner.creatorId,invite.id)
      assert.equal(updatedOwner.responsibleId,original.responsibleId)
      assert.equal(updatedOwner.executorId,original.executorId)
      assert.equal(updatedOwner.due,original.due)
      await waitUI('document.querySelector(".tk-footer")')
      await click('Изменить')
      await waitUI(owner)
      assert.equal(await ev(owner+'.value'),String(invite.id))
      console.log('passed host creator reassignment in packaged task editor, unchanged participants, date and reopened selection')
      await click('Отмена')
      await ev(`document.querySelector('.side-link[title="Настройки"]').click()`)
      await new Promise(ok=>setTimeout(ok,300))
      await click('Хранилище');await new Promise(ok=>setTimeout(ok,250))
      await click('Открыть журналы ошибок')
      await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='Открыть журналы ошибок').scrollIntoView({block:'center'})`)
      await new Promise(ok=>setTimeout(ok,500))
      const rect=await ev(`JSON.stringify(Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='Открыть журналы ошибок').closest('.panel').getBoundingClientRect())`)
      const {x,y,width,height}=JSON.parse(rect)
      const panel=await win.webContents.capturePage({x:Math.round(x),y:Math.round(y),width:Math.round(width),height:Math.round(height)})
      fs.writeFileSync(path.join(work,'logpanel.png'),panel.toPNG())
      await click('Интернет');await new Promise(ok=>setTimeout(ok,250))
      await ev("(()=>{const s=document.querySelector('option[value=direct]').parentElement;s.closest('details').open=true;s.value='direct';s.dispatchEvent(new Event('change',{bubbles:true}))})()")
      await new Promise(ok=>setTimeout(ok,250))
      await ev(`(()=>{const field=document.querySelector('input[placeholder="office.example.org"]')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'127.0.0.1')
        field.dispatchEvent(new Event('input',{bubbles:true}))
      })()`)
      await new Promise(ok=>setTimeout(ok,250))
      await click('Применить')
      for(let i=0;i<60&&!(await call('status')).internet.ready;i++)await new Promise(ok=>setTimeout(ok,150))
      await snap('internet-admin')
      await ev(`document.querySelector('.side-link[title="Сотрудники"]').click()`)
      await new Promise(ok=>setTimeout(ok,250))
      await click('Пригласить')
      await new Promise(ok=>setTimeout(ok,250))
      await click('Создать приглашение')
      await snap('internet-send')
      const url=await ev('document.querySelector(".join-url").value')
      assert(url.startsWith('orbita://join/v2/'))
      await click('Сохранить приглашение в файл')
      for(let i=0;i<100&&!fs.existsSync(path.join(dir,'invite.html'));i++)await new Promise(ok=>setTimeout(ok,100))
      assert(fs.readFileSync(path.join(dir,'invite.html'),'utf8').includes('href="'+url+'"'))
      await click('Готово')
    }else await call('configure',{mode:'direct',address:'127.0.0.1'})
    const updated=await call('status')
    assert(updated.internet.ready)
    const invited=await rpc('people.invite',{name:'Дмитрий',prepare:true,position:'Инженер'})
    assert(invited.link?.startsWith('orbita://join/v2/'))
    const name=await call('saveInvitation',invited.link)
    if(built)assert.equal(name,'invite (2).html')
    assert(fs.readFileSync(path.join(dir,name),'utf8').includes('href="'+invited.link+'"'))
    const remoteProfile=fs.mkdtempSync(path.join(work,'smoke-client-'))
    await worker(remoteProfile,'remote',{ORBIT_LINK:invited.link})
    await worker(remoteProfile,'remote-restart',{})
    await call('configure',{mode:'off'})
    const month=await rpc('reports.month',{userId:invite.id})
    assert(['idle','off','work'].includes(month.status))
    await rpc('time.heartbeat')
    win.close()
    await new Promise(ok=>setTimeout(ok,400))
    assert(!win.isVisible())
    assert.equal((await rpc('reports.month')).status,'work')
    const {powerMonitor}=require('electron')
    powerMonitor.emit('suspend')
    await new Promise(ok=>setTimeout(ok,400))
    assert.equal((await rpc('reports.month')).status,'off')
    powerMonitor.emit('resume')
    await new Promise(ok=>setTimeout(ok,500))
    assert.equal((await rpc('reports.month')).status,'work')
    console.log('passed tray clock, sleep and resume')
    app.emit('second-instance')
    assert(win.isVisible())
    await new Promise(ok=>setTimeout(ok,600))
    if(built)assert.equal((await rpc('reports.month')).status,'work')
  } else if(role==='remote'||role==='remote-restart'){
    if(role==='remote'){
      assert.equal(initial.mode,null)
      assert(initial.invite?.link===process.env.ORBIT_LINK)
      if(built){
        await snap('internet-invite')
        await ev('Array.from(document.querySelectorAll("button")).find(b=>b.innerText.trim()==="Принять приглашение").click()')
        for(let i=0;i<60&&!(await call('status')).peer;i++)await new Promise(ok=>setTimeout(ok,150))
      }else await call('joinLink',initial.invite.link)
    }
    assert.equal((await call('status')).peer?.mode,'direct')
    await call('sync')
    assert.equal((await rpc('state')).me.name,'Дмитрий')
    if(role==='remote'){
      await call('notification','reports',false)
      await call('notification','messages',false)
      win.close()
      await new Promise(ok=>setTimeout(ok,350))
      assert(!win.isVisible())
      assert.equal((await rpc('reports.month')).status,'work')
      await call('sync')
      app.emit('second-instance')
      assert(win.isVisible())
      console.log('client kept syncing in tray, timer running')
    }else{
      assert.equal(initial.notifications.find(n=>n.key==='messages').enabled,false)
      assert.equal(initial.notifications.find(n=>n.key==='tasks').enabled,true)
    }
  } else if(role==='register'){
    assert.equal(initial.mode,null)
    if(built){
      await new Promise(ok=>setTimeout(ok,300))
      const requestURL='orbita://join/?host=127.0.0.1&code='+process.env.ORBIT_CODE
      app.emit('second-instance',{},['Orbita.exe','--'],'',{launchURL:requestURL})
      for(let i=0;i<80&&!(await ev(`!!document.querySelector('input[placeholder="Необязательно"]')`));i++)await new Promise(ok=>setTimeout(ok,100))
      assert.equal(await ev(`document.querySelector('input[placeholder="192.168.1.10"]').value`),'127.0.0.1')
      assert.equal(await ev(`document.querySelector('input[placeholder="Необязательно"]').value`),process.env.ORBIT_CODE)
      console.log('passed warm invitation without argv, address and code filled by app')
      await ev(`(() => {
        const input=(selector,value)=>{
          const field=document.querySelector(selector)
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,value)
          field.dispatchEvent(new Event('input',{bubbles:true}))
        }
        input('input[name=password]',${JSON.stringify(password)})
      })()`)
      await new Promise(ok=>setTimeout(ok,300))
      await ev('document.querySelector("form").requestSubmit()')
      for(let i=0;i<60&&(await call('status')).mode!=='client';i++)
        await new Promise(ok=>setTimeout(ok,150))
      assert.equal((await call('status')).mode,'client')
    } else await call('connect','127.0.0.1',password,process.env.ORBIT_CODE,'')
    assert.equal((await rpc('state')).me.name,'Ирина')
    assert((await rpc('time.heartbeat')).active)
    await call('rebind','127.0.0.1')
    const tracks=await ev(`navigator.mediaDevices.getUserMedia({video:true,audio:true}).then(s=>{
      const result=s.getTracks().map(t=>t.kind)
      s.getTracks().forEach(t=>t.stop())
      return result
    })`)
    assert.equal(tracks.length,2)
  } else {
    assert.equal(initial.mode,'client')
    assert.equal((await rpc('state')).me.name,'Ирина')
    await snap('client')
    if(built) {
      await ev('document.querySelector("dialog header button")?.click()')
      await ev(`document.querySelector('.side-link[title="Отчёты"]').click()`)
      await new Promise(ok=>setTimeout(ok,600))
      const report=path.join(dir,'report.xlsx')
      const download=new Promise((ok,fail)=>{
        const id=setTimeout(()=>fail(Error('No XLSX export')),7000)
        win.webContents.session.once('will-download',(_,item)=>{
          item.setSavePath(report)
          item.once('done',(_,state)=>{
            clearTimeout(id)
            if(state==='completed')ok(); else fail(Error(state))
          })
        })
      })
      await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='Excel').click()`)
      await download
      assert.equal(fs.readFileSync(report).toString('ascii',0,2),'PK')
      console.log('XLSX OK',report)
      await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='PDF').click()`)
      const output=path.join(dir,'report.pdf')
      for(let i=0;i<60&&!fs.existsSync(output);i++)await new Promise(ok=>setTimeout(ok,100))
      assert.equal(fs.readFileSync(output).toString('ascii',0,4),'%PDF')
      console.log('PDF OK',output)
      // A file can appear before the PDF request has resolved over IPC.
      // Wait until printing is enabled, then click exactly once.
      const printButton="Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='Печать')"
      for(let i=0;i<60&&!await ev('!!('+printButton+')&&!('+printButton+').disabled');i++)
        await new Promise(ok=>setTimeout(ok,50))
      assert.equal(await ev('('+printButton+').disabled'),false)
      await ev('('+printButton+').click()')
      for(let i=0;i<50&&!printCalls;i++)await new Promise(ok=>setTimeout(ok,100))
      assert.equal(printCalls,1)
      console.log('print dialog requested on first click')
    }
    await call('disconnect')
    assert.equal((await call('status')).mode,null)
  }
  console.log('passed',role)
  app.quit()
}
app.on('browser-window-created',(_,win)=>{
  if(win.getParentWindow()){
    win.webContents.print=(args,callback)=>{
      assert.equal(args.silent,false)
      printCalls++
      callback(true,'')
    }
    return
  }
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error')console.error('web:',message)
  })
  win.webContents.once('did-finish-load',()=>{if(win.webContents.getURL().startsWith('data:'))return;setTimeout(()=>test(win).catch(fail),500)})
})
require(path.join(source,'desktop/main.cjs'))
