'use strict'
const {app, BrowserWindow, WebContentsView, Menu, Tray, nativeImage, ipcMain, dialog, shell, safeStorage, powerMonitor} = require('electron')
const {pathToFileURL} = require('node:url')
const fs = require('node:fs')
const path = require('node:path')
const {backgroundHost,launchGate,connectionRecovery}=require('./host.cjs')
const {request,fingerprint,validate,PORT} = require('./transport.cjs')

const {createHash,randomBytes}=require('node:crypto')
const internet=require('./internet.cjs')
const linkTab=require('./link-tab.cjs')
const {createReplica}=require('./replica.cjs')
const storage=require('./storage.cjs')
const release=require('./release.cjs')
const {clientUpdates,launchInstaller}=require('./updates.cjs')
const version=require('../package.json').version
let upgradedFrom,source,updater,applying=false,inFlight=0
const {printReport}=require('./print.cjs')
const {rawInvitation,parseInvitation}=require('./invitations.cjs')
const launchURL=rawInvitation(process.argv)
const autoAt=process.argv.includes('--eco-autostart')?Date.now():0
let invite=parseInvitation(launchURL),loaded=false
function deliverInvitation(){
  if(!invite||!loaded||!win||win.isDestroyed())return
  showWindow()
  if(mode()){
    const message=invite.error||(mode()==='host'
      ?'На этом ПК уже работает основной сервер. Откройте приглашение на компьютере сотрудника.'
      :'Рабочее место уже подключено. Для смены карточки сначала завершите синхронизацию, отключите старую карточку в настройках и снова откройте ссылку.')
    invite=null
    void dialog.showMessageBox(win,{title:'Приглашение в ЭкоВодПроект',message})
  }else win.webContents.send('orbita:invite',invite)
}
let internetHost,remoteClient,internetError='',config={mode:'off',address:''}
const activeSettings=()=>internetHost?.status()||{...config,ready:false,error:internetError}
// The 1.4.18 tab preference is retired. Never launch an external window
// during startup, reconnect or resume. The manual command is still explicit.
const nativeLink=require('./link-windows.cjs')
function stopLink(){linkTab.close();nativeLink.close();require('./link-browser.cjs').close()}
function tabState(){
  const s=activeSettings()
  return {role:server?'host':'client',joined:!!client.token,denied:!!s.cloudError?.includes('LINK_DENIED'),
    ready:server?!!(s.cloudReady&&s.cloudTab):!!replica?.status()?.online}
}
function startTab(){
  return linkTab.start(url=>shell.openExternal(url),()=>{internetHost?.retryCloud?.()},tabState)
}
function internetFile(){return path.join(data,'internet.json')}
async function publishRoute(){
  const host=internetHost
  if(config.mode!=='auto')stopLink()
  else if(config.address)linkTab.close()
  host?.onPeer(peer=>{
    if(!quitting&&!moving&&host===internetHost){
      void server.peer(peer).catch(e=>report('internet',e))
      if(!peer)recovery.retry()
    }
  })
  await server.peer(host?.status().ready?host.peer():null)
}
const recovery=connectionRecovery({
  needed:()=>server&&!quitting&&!moving&&config.mode!=='off'&&(!internetHost||!!internetHost.status().error),
  failed:e=>{
    report('internet',e)
    internetError='Интернет-подключение временно недоступно. Повторим автоматически. '+e.message
  },
  start:async()=>{
    const saved=JSON.parse(fs.readFileSync(internetFile(),'utf8'))
    if(!/^[a-f0-9]{64}$/.test(saved.key))throw Error('Не найден ключ интернет-подключения')
    if(internetHost){
      const old=internetHost
      internetHost=null
      await old.close()
    }
    const host=await require('./parallel.cjs').managed(config,Buffer.from(saved.key,'hex'),server.remote,{legacyHints:server.legacyHints,report})
    if(moving||quitting){await host.close();return}
    internetHost=host
    await publishRoute()
    internetError=''
  }
})
function startInternet(){
  const file=internetFile()
  if(!fs.existsSync(file))return
  try{
    const saved=JSON.parse(fs.readFileSync(file,'utf8'))
    config=internet.settings(saved)
    recovery.wake()
  }catch(e){
    report('internet',e)
    internetError='Проверьте сохранённые настройки интернет-подключения.'
  }
}
async function configure(input){
  if(!server)throw Error('Настройки доступны только на основном ПК')
  const next=internet.settings(input)
  const file=internetFile()
  const saved=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null
  const key=saved?.key||randomBytes(32).toString('hex')
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('Неверный ключ интернет-подключения')
  if(internetHost&&JSON.stringify(next)===JSON.stringify(config)&&!internetHost.status().error)return status()
  if(next.mode==='auto'&&config.mode==='auto'&&internetHost&&!internetHost.status().error){
    storage.write(file,{...next,key})
    config=next
    await internetHost.replace(next.address)
    await publishRoute()
    return status()
  }
  const replace=next.mode==='direct'&&config.mode==='direct'&&internetHost?.status().ready
  const newHost=next.mode==='off'?null:replace?internetHost:await require('./parallel.cjs').managed(next,Buffer.from(key,'hex'),server.remote,{legacyHints:server.legacyHints,report})
  try{
    storage.write(file,{...next,key})
    await server.revokeLinks()
  }catch(e){if(!replace)await newHost?.close();throw e}
  if(replace)internetHost.setAddress(next.address)
  else await internetHost?.close()
  internetHost=newHost;config=next;internetError=''
  await publishRoute()
  return status()
}
let replica,moving=false
const win32 = process.platform==='win32'
const TITLE='ЭкоВодПроект'
app.setName(TITLE)
app.commandLine.appendSwitch('lang','ru-RU')
if (win32) app.setAppUserModelId('ru.orbita.workspace')
if (!app.commandLine.hasSwitch('user-data-dir'))
  app.setPath('userData',path.join(app.getPath('appData'),'Orbita'))
const root = app.getPath('userData')
let cfgFile,data,journal
let mailProfile,mailTimer,newMail=false
const mailAllowed=()=>!quitting&&!moving&&!!(server&&token||replica?.authenticated())
const webmail=require('./webmail.cjs').createWebmail({BrowserWindow,WebContentsView,shell,icon:appIcon,setup(){
  if(!mailAllowed()||!win||win.isDestroyed())return
  showWindow()
  win.webContents.send('orbita:notification',{page:'mail',setup:true})
}})
const mailbox=require('./mail.cjs').mailbox({root,safeStorage,allowed:mailAllowed,onChange:folder=>{
  if(!quitting&&win&&!win.isDestroyed())win.webContents.send('orbita:mail-change',folder)
},onDelivery:()=>{
  if(!mailAllowed()||!win||win.isDestroyed())return
  newMail=new Date().toDateString()
  win.webContents.send('orbita:mail-change','INBOX')
  try{notices.mail()}catch(error){report('notifications',error)}
}})
function resumeMail(){
  if(!mailAllowed())return
  const who=mailOwner()
  webmail.check(who)
  if(mailProfile===who)return
  mailProfile=who
  clearTimeout(mailTimer)
  mailTimer=setTimeout(()=>{
    if(mailAllowed()&&who===mailOwner())mailbox.invoke(who,'resume').catch(e=>report('mail',e))
  },2200)
  mailTimer.unref()
}
const mailOwner=()=>createHash('sha256').update(server?'host:'+server.fingerprint:client.pin+client.token).digest('hex')
async function mailCommand(action,p={}){
  const who=mailOwner()
  // A local, previously activated profile is enough. Never wait for LAN,
  // remote sync, or a full staff/task list when opening a personal mailbox.
  if(!(server&&token)&&!replica?.authenticated())throw Error('Сначала войдите в рабочую учётную запись')
  if(action==='web'){
    if(!mailAllowed())throw Error('Почта временно недоступна')
    return webmail.open(who,p.where)
  }
  if(action==='logout')webmail.close()
  const result=await mailbox.invoke(who,action,p)
  if(who!==mailOwner())throw Error('Изменилась рабочая учётная запись')
  if(action==='logout'||action==='login'||action==='list'&&String(p.folder).toUpperCase()==='INBOX'&&!p.page&&!p.query&&!hidden)newMail=false
  if(action!=='task')return result
  if(!Number.isSafeInteger(p.assignee))throw Error('Выберите исполнителя')
  const saved=await rpc('tasks.save',{mail:result,title:p.title,description:p.description,
    start:new Date().toISOString(),executorId:p.assignee,responsibleId:p.assignee})
  return {id:saved.id}
}
function report(area,error){journal?.record(area,error)}
process.on('uncaughtExceptionMonitor',error=>report('main',error))
process.on('unhandledRejection',error=>report('promise',error))
app.on('child-process-gone',(_,details)=>{
  if(!quitting&&details.reason!=='clean-exit')report('child',{code:details.reason})
})
const index = path.join(__dirname,'../dist/index.html')
const indexURL = pathToFileURL(index).href
const trusted = url=>typeof url==='string' && url.split('#')[0]===indexURL
const pngIcon=path.join(__dirname,'../dist/icon.png')
const icoFile=path.join(process.resourcesPath,'EcoVodProekt.ico')
const icon=win32&&fs.existsSync(icoFile)?icoFile:pngIcon
const {refreshIcons,shortcutIcon}=require('./windows-icon.cjs')
function appIcon(){
  const image=nativeImage.createFromPath(icon)
  return image.isEmpty()?nativeImage.createFromPath(pngIcon):image
}

const loginItem = {name:'Orbita',path:process.execPath}
let win, tray, server, token, hidden=false, quitting=false, configuring=false
let client = {}
const mode = ()=>server ? 'host' : client.token ? 'client' : null

const badge=require('./badge.cjs').counter({root,report,owner:()=>mode()?mailOwner():'',
  draw:require('./badge.cjs').icons({window:()=>win,tray:()=>tray,logo:appIcon,nativeImage})})
const notices=require('./notifications.cjs')({root,icon,rpc,report,badge,popup:require('./toast.cjs').popup,
  sound:value=>{if(win&&!win.isDestroyed())win.webContents.send('orbita:sound',value)},
  active:()=>!moving&&!quitting&&!applying&&win&&(server?token:client.token),
  online:()=>!!server||!!replica?.status().online,
  background:()=>!!win&&(hidden||win.isMinimized()||!win.isFocused()),
  open:item=>{
    showWindow()
    if(item.kind==='updates'){
      if(!quitting&&!moving&&!applying&&updater?.request(item.target))
        win?.webContents.send('orbita:notification',item)
      return
    }
    win?.webContents.send('orbita:notification',item)
  }
})
function configWrite(obj){storage.write(cfgFile,obj)}
function attach(){
  if(!client.token)return
  fs.mkdirSync(data,{recursive:true})
  const key=createHash('sha256').update(client.pin+client.token).digest('hex')
  if(client.peer&&!remoteClient)remoteClient=internet.createClient(client.peer)
  const send=(action,p)=>remoteClient?remoteClient.send(action,p,client.token):request(client,action,p)
  if(win32&&app.isPackaged){
    updater=clientUpdates({version,folder:path.join(root,'updates'),source,send,status:()=>replica.status(),report,notify:notices.update})
  }
  replica=createReplica({report,file:path.join(data,'employee-'+key+'.sqlite'),send,onRelease:v=>updater?.observe(v)})
}
function startupLink(){
  return path.join(app.getPath('appData'),'Microsoft','Windows','Start Menu','Programs','Startup','Orbita.lnk')
}
let startupChecked=0,startupEnabled=false
function autostart(){
  if(!win32)return false
  if(Date.now()-startupChecked>60000){
    startupEnabled=readStartup()
    startupChecked=Date.now()
  }
  return startupEnabled
}
function readStartup(){
  if(!win32)return false
  try{
    if(fs.existsSync(startupLink())&&shell.readShortcutLink(startupLink()).target.toLowerCase()===process.execPath.toLowerCase())return true
    return app.getLoginItemSettings(loginItem).openAtLogin
  }catch{return false}
}
function toggleStartup(enable){
  if(!win32)throw Error('Автозапуск доступен в Windows')
  const file=startupLink()
  if(enable){
    fs.mkdirSync(path.dirname(file),{recursive:true})
    if(!shell.writeShortcutLink(file,'create',{target:process.execPath,args:'--eco-autostart',cwd:path.dirname(process.execPath),description:TITLE,...shortcutIcon(icon)}))
      throw Error('Windows не разрешила создать ярлык в папке автозагрузки')
  }else if(fs.existsSync(file))fs.unlinkSync(file)
  app.setLoginItemSettings({...loginItem,openAtLogin:false})
  startupChecked=0
  if(autostart()!==enable)throw Error('Проверьте разрешение на автозапуск в параметрах Windows')
  return status()
}
async function moveData(){
  const result=await dialog.showOpenDialog(win,{title:'Где создать папку OrbitaData?',properties:['openDirectory','createDirectory']})
  if(result.canceled)return
  const folder=storage.destination(data,result.filePaths[0])
  if((await dialog.showMessageBox(win,{type:'question',title:TITLE,buttons:['Скопировать и перезапустить','Отмена'],defaultId:1,cancelId:1,
    message:'Использовать новую папку данных?',detail:folder+'\nЗакройте несохранённые документы. Исходная папка останется на диске как резервная копия.'})).response!==0)return
  moving=true;stopLink()
  recovery.stop()
  try{
    await stopTime()
    replica?.close()
    await Promise.all([internetHost?.close(),remoteClient?.close()])
    await server?.close()
    await storage.migrate(root,data,folder)
  }catch(e){report('transfer',e);dialog.showErrorBox(TITLE,'Не удалось перенести данные. Сохраняется предыдущая папка. '+e.message)}
  app.relaunch()
  app.exit(0)
}
async function drain(){
  if(!replica||replica.status().revoked)return
  const end=Date.now()+1800
  while(replica.status().pending&&Date.now()<end){
    try{await Promise.race([replica.sync(),new Promise(resolve=>setTimeout(resolve,Math.max(1,end-Date.now())))])}
    catch{return}
  }
}
async function remember(conn){
  const encrypted=await safeStorage.encryptStringAsync(JSON.stringify(conn))
  configWrite({ip:conn.ip,protected:encrypted.toString('base64')})
  client=conn
}
async function restore(){
  if(!fs.existsSync(cfgFile))return
  try{
    const cfg=JSON.parse(fs.readFileSync(cfgFile,'utf8'))
    client={ip:cfg.ip}
    if(!cfg.protected)return
    const saved=await safeStorage.decryptStringAsync(Buffer.from(cfg.protected,'base64'))
    const conn=JSON.parse(saved.result)
    if(conn.peer)conn.peer=internet.validPeer(conn.peer)
    else validate(conn.ip)
    if(!conn.token || !conn.pin)throw Error('missing token')
    client=conn
    if(saved.shouldReEncrypt)await remember(conn)
  } catch(e) {
    report('restore',e)
    dialog.showErrorBox(TITLE,'Не удалось прочитать данные подключения. При необходимости получите новый код приглашения на основном компьютере.')
  }
}
async function openServer(setup,password) {
  if(!setup && !fs.existsSync(path.join(data,'orbita.sqlite')))return
  const host=await backgroundHost({dir:data,root,version,source,report})
  try{
    if(!setup && !host.initialized()){await host.close();return}
    await host.start()
    const auth = await host.local(setup ? 'host.setup':'host.login',{password},null)
    token=auth.token
    server=host
  } catch(e) {
    report('server',e)
    await host.close().catch(()=>{})
    if(['EADDRINUSE','EACCES'].includes(e.code))
      throw Error('Порт '+PORT+' недоступен. Проверьте, не запущена ли ещё одна копия сервера.')
    throw e
  }
  setupTray()
  startInternet()
  void notices.poll()
}
let joining
async function joinLink(value){
  const found=internet.parse(value)
  if(!found)throw Error('Ссылка повреждена. Скопируйте её целиком.')
  if(!await safeStorage.isAsyncEncryptionAvailable())throw Error('Не удалось открыть хранилище Windows')
  const pendingFile=path.join(root,'join-pending.json')
  const join=require('./join.cjs')
  const controller=joining=new AbortController()
  try{
    const secret=await join.retrySecret(pendingFile,value,safeStorage)
    const notify=state=>{if(!win?.isDestroyed())win?.webContents.send('orbita:joining',state)}
    const {auth,remote}=await join.connect({...found,secret,signal:controller.signal,notify,report})
    joining=null
    try{
      await remember({ip:'',peer:found.peer,pin:auth.pin,token:auth.token})
      try{fs.unlinkSync(pendingFile)}catch{}
      invite=null
      remoteClient=remote
      attach()
    }catch(error){remoteClient=null;await remote.close();throw error}
  }finally{joining=null}
}
async function connect(ip,password,code,name){
  ip=validate(ip)
  if(!await safeStorage.isAsyncEncryptionAvailable())
    throw Error('Не удалось открыть защищённое хранилище Windows')
  const pin = await fingerprint(ip)
  const {response} = await dialog.showMessageBox(win,{
    type:'question',title:TITLE,buttons:['Подключиться','Отмена'],defaultId:1,cancelId:1,
    message:'Сверьте отпечаток сервера '+ip,
    detail:'На основном компьютере откройте настройки «ЭкоВодПроект». Убедитесь, что все символы совпадают.\n\nSHA-256\n'+pin
  })
  if(response!==0)throw Error('Подключение отменено')
  const conn = {ip,pin}
  const auth = await request(conn,'join',{password,code,name})
  if(typeof auth?.token !== 'string'||!auth.token)throw Error('Не получен ключ подключения')
  await remember({...conn,token:auth.token})
  invite=null
  attach()
}
async function rpc(action,payload={}){
  if(!mode())throw Error('Сеанс завершён')
  return server ? server.local(action,payload,token) : replica.call(action,payload)
}
// The main process remains active when Windows hides the renderer.
let sleeping=false,pulseRunning=false,lastPulse=0,onBreak=false
async function pulse(startup=0){
  if(pulseRunning||sleeping||applying||configuring||!mailAllowed())return
  pulseRunning=true
  try{
    if(startup)await rpc('time.heartbeat',{startup})
    if(sleeping||quitting||moving||applying)return
    const result=await rpc('time.heartbeat',{paused:onBreak})
    onBreak=result.paused
    lastPulse=Date.now()
  }catch(e){report('time',e)}
  finally{pulseRunning=false}
}
async function stopTime(){
  if(mode())await rpc('time.stop').catch(e=>report('time',e))
}
function status(){
  if(!mailAllowed())webmail.close()
  return {
    mode:mode(),connected:Boolean(mode()),initialized:Boolean(server),newMail:newMail===new Date().toDateString(),
    version,upgradedFrom,updates:server?{authorized:server.authorized(),phase:source?'sharing':'unavailable'}:updater?.state(),
    ip:client.peer?'Интернет':client.ip||'',ips:server?.ips()||[],
    tabActive:linkTab.active(),tabWaiting:linkTab.waiting(),
    internet:server?activeSettings():null,peer:client.peer?{backup:remoteClient?.viaBackup?.()||false,mode:client.peer.mode,id:client.peer.id.slice(0,12)}:null,
    fingerprint:server?.fingerprint||client.pin||'',
    notifications:notices.settings(),sounds:notices.sounds(),autostart:autostart(),data,invite:mode()?null:invite,sync:replica?.status()
  }
}
async function exclusive(fn){
  if(configuring)throw Error('Дождитесь завершения предыдущей операции')
  configuring=true
  try{return await fn()}finally{configuring=false}
}
async function applyUpdate(target){
  if(!updater||target!==updater.state().target||sleeping)return false
  if(moving||quitting||configuring||applying||inFlight||!updater?.canApply()||BrowserWindow.getAllWindows().length>1)return false
  applying=true
  let started=false
  try{
    await rpc('time.stop')
    await drain()
    if(!updater.canApply())return false
    started=await updater.install({root,data,installation:path.dirname(process.execPath),launch:file=>launchInstaller(file,hidden)})
    if(started){
      quitting=true;stopLink()
      updater.close()
      replica.close()
      tray?.destroy()
      app.exit(0)
    }
    return started
  }catch(error){report('update',error);return false}
  finally{if(!started){applying=false;void pulse()}}
}
ipcMain.handle('orbita',async(e,name,...args)=>{
  if(!win || e.sender!==win.webContents || e.senderFrame!==win.webContents.mainFrame || !trusted(e.senderFrame?.url))throw Error('Запрос отклонён')
  if(moving)throw Error('Идёт перенос данных')
  if(applying&&name==='status')return status()
  if(applying)throw Error('Идёт установка обновления')
  if(name==='applyUpdate')return applyUpdate(args[0])
  if(name==='downloadUpdate'){
    badge.clear('settings')
    if(quitting||!updater?.request(args[0]))throw Error('Проверьте связь с основным ПК и доступную версию.')
    return status()
  }
  inFlight++
  try{return await dispatch(name,args)}
  catch(error){
    if(error.message!=='Отсчёт остановлен'&&error.message!=='Подключение отменено')report(name,error)
    throw error
  }finally{inFlight--}
})
async function dispatch(name,args){
  switch(name){
    case 'renderer':
      report('renderer',{name:args[0],stack:args[1]})
      return
    case 'linkTab':
      if(quitting||!win.isFocused()||hidden||server&&(!token||config.mode!=='auto'||config.address))
        throw Error('Откройте настройки автоматического подключения в программе.')
      if(args[0]==='open')await startTab()
      else if(args[0]==='stop'){linkTab.close();internetHost?.retryCloud?.()}
      else throw Error('Неизвестное действие')
      return status()
    case 'checkLink':
      if(!server||!token||!internetHost?.check)throw Error('Сначала включите доступ через интернет.')
      await internetHost.check()
      return status()
    case 'openLogs':
      if(await shell.openPath(journal.directory()))throw Error('Не удаётся открыть папку журналов')
      return
    case 'authorizePrevious': {
      if(!server||!token||!win.isFocused()||hidden||!source&&args[0]!=='eco-1415')throw Error('Настройка доступна на основном ПК')
      const host=server
      const select=async(title,ext)=>{
        const {canceled,filePaths}=await dialog.showOpenDialog(win,{title,properties:['openFile','dontAddToRecent'],filters:[{name:title,extensions:[ext]}]})
        if(canceled)return
        const file=filePaths[0]
        if(!file||!path.isAbsolute(file)||file.startsWith('\\\\'))throw Error('Выберите файл с этого ПК')
        return file
      }
      const channel=args[0]
      const local=channel==='eco-1415'&&!source&&app.isPackaged&&win32
      if(local){
        if(!/^[a-f0-9]{64}$/.test(args[1]))throw Error('Введите SHA-256 опубликованного установщика.')
        const {response}=await dialog.showMessageBox(win,{type:'question',buttons:['Отмена','Подписать пакет'],defaultId:0,cancelId:0,
          message:'Разрешить обновление сотрудников до '+version+'?',
          detail:'Сверьте SHA-256 файла EcoVodProekt-Setup.exe на странице выпуска GitHub. Подтверждайте только при полном совпадении.\n\n'+args[1]})
        if(response!==1)return status()
      }
      if(!local&&!['eco-1414','eco-1413'].includes(channel))throw Error('Неизвестная версия программы')
      const prior=local?'1.4.15':channel==='eco-1414'?'1.4.14':'1.4.13'
      const keyFile=await select('1 из 2 · Зашифрованный ключ версии '+prior+' (.pem)','pem')
      if(!keyFile)return status()
      const passwordFile=await select('2 из 2 · Файл пароля к ключу '+prior+' (.txt)','txt')
      if(passwordFile&&host===server){
        if(local){
          const folder=path.join(process.resourcesPath,'distribution')
          await host.publish({folder,version,expected:args[1],keyFile,passwordFile})
          source=release.installed(folder,version)
        }else await host.authorize(keyFile,passwordFile,channel)
      }
      return status()
    }
    case 'setSound':notices.setSound(...args);return status()
    case 'opened':{
      const [page,room]=args
      if(hidden||!win.isFocused())return
      if(['bell','calendar','time','calls','reports','team','settings','mail'].includes(page))badge.clear(page)
      if(page==='messages'&&Number.isSafeInteger(room))badge.clear(page,room)
      return
    }
    case 'notification':
      notices.change(args[0],args[1])
      return status()
    case 'testNotification':return notices.test()
    case 'mail':return mailCommand(args[0],args[1])
    case 'saveAttachment': {
      const file=args[0]?.key?await mailCommand('attachment',args[0]):
        args[0]?.mailTask?await rpc('tasks.mailFile',{id:args[0].mailTask,index:args[0].index}):
        args[0]?.op?replica?.failedAttachment(args[0].op):await rpc('chat.file',args[0])
      require('../server/chat.cjs').parseMessage({file})
      const ext=path.extname(file.name).toLowerCase()
      const result=await dialog.showSaveDialog(win,{title:'Сохранить вложение',defaultPath:file.name,filters:[{name:'Вложение',extensions:[ext.slice(1)]}]})
      if(!result.filePath||result.canceled)return false
      if(path.extname(result.filePath).toLowerCase()!==ext)throw Error('Сохраните исходное расширение файла')
      const saved=await storage.saveUnique(result.filePath,Buffer.from(file.data,'base64'))
      return path.basename(saved)
    }
    case 'saveInvitation': {
      if(!mode())throw Error('Компьютер не подключён')
      const name=String(args[1]||'').replace(/[^a-zA-Zа-яА-ЯёЁіІўЎ0-9 ._-]/gu,' ').trim().slice(0,70)
      const html=internet.invitePage(args[0],name)
      const filename='ЭкоВодПроект '+internet.reference(args[0])+(name?' · '+name:'')+'.html'
      const {filePath,canceled}=await dialog.showSaveDialog(win,{title:'Сохранить приглашение',defaultPath:filename,filters:[{name:'Приглашение',extensions:['html']}]})
      if(!filePath||canceled)return false
      if(path.extname(filePath).toLowerCase()!=='.html')throw Error('Выберите файл .html')
      return path.basename(await storage.saveUnique(filePath,Buffer.from(html)))
    }
    case 'configure':return exclusive(()=>recovery.change(()=>configure(args[0])))
    case 'cancelJoin':joining?.abort();return
    case 'copyInvitation':{
      const link=args[0]
      if(!mode()||!internet.parse(link)||!win.isFocused())throw Error('Не удалось скопировать приглашение')
      const {clipboard}=require('electron')
      clipboard.writeText(link)
      if(clipboard.readText()!==link)throw Error('Проверьте буфер обмена')
      return true
    }
    case 'joinLink':return exclusive(async()=>{
      if(mode())throw Error('Компьютер уже подключён')
      await joinLink(args[0])
      return status()
    })
    case 'moveData':return exclusive(moveData)
    case 'print':return printReport(win,args[0],args[1]===true)
    case 'sync':
      await replica?.sync()
      return status()
    case 'problems':return replica&&!replica.status().revoked?replica.problems():[]
    case 'dismiss':
      replica?.dismiss(args[0])
      return status()
    case 'pendingInvite':return mode()?null:invite
    case 'parseInvitation':return parseInvitation(args[0])
    case 'status':return status()
    case 'host':
    case 'connect':
      return exclusive(async()=>{
        if(mode())throw Error('Подключение уже настроено')
        if(name==='host')await openServer(true,args[0])
        else await connect(...args)
        return status()
      })
    case 'call': {
      const [action,payload]=args
      if(typeof action!=='string'||['host.login','host.setup','join','logout'].includes(action))throw Error('Команда недоступна')
      if(['time.heartbeat','time.pause','time.resume'].includes(action)){
        if(sleeping||moving||applying||quitting||hidden)throw Error('Отсчёт остановлен')
        const result=await rpc(action,action==='time.heartbeat'?{paused:onBreak}:{})
        lastPulse=Date.now();onBreak=result.paused
        return result
      }
      if(action==='state'){
        const data=await rpc(action,payload)
        if(data?.me?.status==='active')resumeMail()
        return data
      }
      const response=await rpc(action,payload)
      if(!hidden&&win?.isFocused()){
        if(action==='tasks.get'&&!payload.beforeId&&response?.messages){
          badge.clear('tasks',Number(payload.id),response.messages.at(-1)?.id)
        }
        if(action==='chat.read')badge.clear('messages',payload.room,payload.lastId)
      }
      return response
    }
    case 'rebind':return exclusive(async()=>{
      if(mode()!=='client'||client.peer)throw Error('Для этого подключения смена IP недоступна')
      const next={...client,ip:validate(args[0])}
      await request(next,'state')
      await remember(next)
      await replica.sync()
      return status()
    })
    case 'disconnect':return exclusive(async()=>{
      if(server)throw Error('Остановить сервер можно через значок в области уведомлений')
      if(replica&&!replica.status().revoked){
        await stopTime()
        await drain()
        if(replica.status().pending||replica.status().conflicts)throw Error('Перед отключением синхронизируйте изменения и проверьте конфликты')
      }
      const old=client
      webmail.close();clearTimeout(mailTimer);mailProfile=null;newMail=false
      await mailbox.invoke(mailOwner(),'logout')
      configWrite({ip:old.ip})
      updater?.close();updater=null
      replica?.close();replica=null
      client={ip:old.ip};badge.check()
      const oldRemote=remoteClient
      remoteClient=null
      if(old.token)await Promise.race([
        (oldRemote?oldRemote.send('logout',{},old.token):request(old,'logout')).catch(()=>{}),new Promise(resolve=>setTimeout(resolve,2000))
      ])
      await oldRemote?.close();stopLink()
    })
    case 'autostart':return toggleStartup(args[0]===true)
    case 'openBackups':
      const directory=path.join(data,'backups')
      if(!server)throw Error('Резервные копии доступны только на основном компьютере')
      fs.mkdirSync(directory,{recursive:true})
      if(await shell.openPath(directory))throw Error('Не удаётся открыть папку резервных копий')
      return
    default:throw Error('Неизвестный запрос')
  }
}

function visibility(shown) {
  if(win && !win.isDestroyed())win.webContents.send('orbita:visibility',shown)
}
function showWindow(){
  if(!win || win.isDestroyed())return
  if(win.isMinimized())win.restore()
  win.show()
  win.focus()
  if(hidden){hidden=false;visibility(true)}
}
function setupTray(){
  if(tray)return
  tray=new Tray(appIcon().resize({width:32,height:32}))
  tray.setToolTip('ЭкоВодПроект')
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Открыть ЭкоВодПроект',click:showWindow},
    {type:'separator'},
    {label:'Выйти из ЭкоВодПроект',click:()=>{if(!applying)app.quit()}}
  ]))
  tray.on('click',showWindow)
  badge.refresh()
}
function secureContents(wc){
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  wc.on('will-attach-webview',e=>e.preventDefault())
  const allowed=(contents,permission)=>contents===wc && trusted(wc.getURL()) &&
    ['media','clipboard-sanitized-write'].includes(permission)
  wc.session.setPermissionRequestHandler((contents,permission,done)=>done(allowed(contents,permission)))
  wc.session.setPermissionCheckHandler((contents,permission)=>allowed(contents,permission))
  wc.session.webRequest.onBeforeRequest((d,done)=>done({cancel:/^(https?|wss?|ftp):/i.test(d.url)}))
  wc.session.on('will-download',(event,item)=>{
    const ext=path.extname(item.getFilename()).toLowerCase()
    if(!item.getURL().startsWith('blob:') || !['.xlsx','.csv','.pdf'].includes(ext)) {
      event.preventDefault()
      return
    }
    item.setSaveDialogOptions({title:'Сохранить отчёт',filters:[{name:'Отчёт',extensions:[ext.slice(1)]}]})
  })
  wc.on('context-menu',(_,params)=>{
    const items=[]
    if(params.isEditable)items.push({label:'Вырезать',role:'cut',enabled:params.editFlags.canCut})
    if(params.isEditable||params.selectionText)items.push({label:'Копировать',role:'copy',enabled:params.editFlags.canCopy})
    if(params.isEditable)items.push({label:'Вставить',role:'paste'},{label:'Выделить всё',role:'selectAll'})
    if(items.length)Menu.buildFromTemplate(items).popup({window:win})
  })
}
async function ready(){
  Menu.setApplicationMenu(null)
  if(win32)setTimeout(()=>{
    if(!quitting&&!moving)refreshIcons({shell,desktop:app.getPath('desktop'),appData:app.getPath('appData'),
      startup:startupLink(),exe:process.execPath,file:icoFile})
  },8000).unref()
  data=storage.locate(root)
  try{
    const previous=JSON.parse(fs.readFileSync(path.join(data,'.last-version'),'utf8')).version
    if(release.validVersion(previous)&&release.newer(version,previous))upgradedFrom=previous
  }catch{}
  journal=require('./diagnostics.cjs').diagnostics(data,mode)
  if(!fs.existsSync(path.join(data,'orbita.sqlite')))await storage.protectUpgrade(root,data,version)
  if(win32&&app.isPackaged){
    try{
      let installedKey
      const dist=path.join(process.resourcesPath,'distribution')
      if(fs.statSync(path.join(dist,'release.json')).size>2){
      try{source=release.installed(dist,version)}
      catch(error){
        // An upgraded workstation stores its original signature with the installed
        // payload. It can reuse local blocks. New downloads always require the current key.
        if(version!=='1.4.20'||fs.existsSync(path.join(data,'orbita.sqlite')))throw error
        for(const candidate of [require('./publisher14.cjs'),require('./previous-publisher.cjs')]){
          try{source=release.installed(dist,version,candidate);installedKey=candidate;break}catch{}
        }
        if(!source)throw error
      }
      setTimeout(()=>{if(!quitting&&!moving)void release.clearInstalled(path.join(root,'updates'),source,installedKey).catch(e=>report('update',e))},65000).unref()
      }
    }
    catch(e){report('update',e)}
  }
  cfgFile=path.join(data===path.join(root,'data')?root:data,'client.json')
  await openServer(false)
  if(!server){await restore();attach()}
  const logo=appIcon()
  win = new BrowserWindow({
    title:TITLE,show:false,width:1440,height:940,minWidth:900,minHeight:620,
    backgroundColor:'#f5f7fb',autoHideMenuBar:true,icon:logo,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,
      nodeIntegration:false,webSecurity:true,webviewTag:false,autoplayPolicy:'no-user-gesture-required',backgroundThrottling:true,devTools:false}
  })
  if(win32&&!logo.isEmpty())win.setIcon(logo)
  setupTray()
  win.webContents.on('preload-error',(_,file,error)=>report('preload',error))
  win.webContents.on('render-process-gone',(_,details)=>{
    if(!quitting&&details.reason!=='clean-exit')report('rendererCrash',{code:details.reason})
  })
  secureContents(win.webContents)
  win.on('close',event=>{
    if(moving||applying){event.preventDefault();return}
    if(quitting)return
    if(tray){
      event.preventDefault()
      webmail.close()
      hidden=true
      visibility(false)
      win.hide()
      void pulse()
    }
  })
  win.on('show',()=>badge.refresh())
  win.on('restore',()=>badge.refresh())
  win.on('query-session-end',()=>{sleeping=true;void stopTime()})
  win.on('closed',()=>{win=undefined})
  powerMonitor.on('suspend',()=>{sleeping=true;void stopTime()})
  powerMonitor.on('resume',()=>{
    if(quitting||moving||applying)return
    sleeping=false;badge.refresh();void pulse()
    mailbox.wake()
    recovery.wake()
    internetHost?.retryCloud?.()
    if(replica)void replica.sync().catch(()=>{})
  })
  hidden=!!client.token&&process.argv.includes('--eco-tray')
  await pulse(autoAt)
  setInterval(()=>{if(hidden||Date.now()-lastPulse>=17000)void pulse()},20000).unref()
  await win.loadFile(index)
  loaded=true
  deliverInvitation()
  void notices.poll()
  if(hidden)visibility(false);else showWindow()
}
// Chromium can reorder or discard argv when activating an existing process.
// Keep a validated, bounded URL in the additional data as well as an argv fallback.
if(!app.requestSingleInstanceLock({launchURL}))app.exit(0)
else{
  const launch=launchGate(()=>app.whenReady().then(ready).catch(e=>{
    report('startup',e)
    dialog.showErrorBox('Не удалось запустить ЭкоВодПроект',e.message)
    app.exit(1)
  }))
  app.on('second-instance',(_,argv=[],cwd,extra)=>{
    const incoming=parseInvitation(extra?.launchURL)||parseInvitation(rawInvitation(argv))
    if(!incoming&&argv.includes('--eco-autostart'))return
    launch.start()
    if(incoming&&!joining){invite=incoming;deliverInvitation()}
    else if(loaded)showWindow()
  })
  app.on('window-all-closed',()=>app.quit())
  app.on('before-quit',e=>{
    if(quitting)return
    if(moving||applying){e.preventDefault();return}
    launch.cancel()
    joining?.abort()
    recovery.stop()
    webmail.close();clearTimeout(mailTimer);mailbox.reset()
    updater?.close()
    quitting=true;linkTab.close()
    e.preventDefault()
    visibility(false)
    const timeout=setTimeout(()=>app.exit(0),3000)
    void stopTime().then(drain).then(()=>Promise.all([internetHost?.close(),remoteClient?.close()])).then(()=>server?.close()).catch(e=>report('shutdown',e)).finally(()=>{
      clearTimeout(timeout)
      stopLink()
      replica?.close()
      tray?.destroy()
      app.exit(0)
    })
  })
  if(process.argv.includes('--eco-autostart')&&!launchURL)launch.schedule()
  else launch.start()
}
