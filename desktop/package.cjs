'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const asar=require('@electron/asar')
const RE=require('resedit')
const pngToIco=require('./ico.cjs')
const {ensure,sha256}=require('./assets.cjs')
const {version}=require('./package.json')
const root=path.resolve(__dirname,'..')
const output=path.resolve(root,process.env.ORBIT_INSTALLER||'../EcoVodProekt-Setup.exe')
const {nsis,compiler,work,path7za,archive}=ensure()

// Generate an isolated app.asar. Test and demo files are never part of a release.
async function bundle(dir){
  const app=fs.mkdtempSync(path.join(work,'bundle-'))
  const files=['desktop/main.cjs','desktop/automatic.cjs','desktop/join.cjs','desktop/parallel.cjs','desktop/cloud.cjs','desktop/link-server.cjs','desktop/relay-address.cjs','desktop/link-browser.cjs','desktop/link-tab.cjs','desktop/link-windows.cjs','desktop/link-preload.cjs','desktop/host.cjs','desktop/host-worker.cjs','desktop/mail.cjs','desktop/webmail.cjs','server/letter.cjs','desktop/invitations.cjs','desktop/publisher.cjs','desktop/previous-publisher.cjs','desktop/publisher14.cjs','desktop/transition.cjs','desktop/signing-key.cjs','desktop/release.cjs','desktop/updates.cjs','desktop/diagnostics.cjs','desktop/internet.cjs','desktop/internet-worker.cjs','desktop/preload.cjs','desktop/transport.cjs','desktop/replica.cjs','desktop/storage.cjs','desktop/print.cjs','desktop/meeting.cjs','desktop/notifications.cjs','desktop/toast.cjs','desktop/local-release.cjs','desktop/badge.cjs',
    'desktop/windows-icon.cjs','server/avatars.json','server/profile.cjs','server/sync.cjs','server/positions.cjs','server/chat.cjs','server/message-marks.cjs','server/notices.cjs',
    'server/index.cjs','server/tls.cjs','server/tasks.cjs','server/task-edits.cjs','server/task-review.cjs','server/reports.cjs','server/trips.cjs','server/calendar.cjs','server/calls.cjs',
    'dist','node_modules/node-forge/lib','node_modules/node-forge/package.json','node_modules/node-forge/LICENSE']
  for(const name of files)fs.cpSync(path.join(root,name),path.join(app,name),{recursive:true})
  // Only runtime packages from the lockfile. Retain nested dependency versions.
  for(const [name,info] of Object.entries(require('./package-lock.json').packages)){
    if(!name||info.dev)continue
    const src=path.join(__dirname,name)
    if(!fs.existsSync(src)&&info.optional)continue
    fs.cpSync(src,path.join(app,'desktop',name),{recursive:true,filter:f=>!['node_modules','prebuilds'].includes(path.basename(f))})
  }
  // Keep native addons outside ASAR and use only the N-API Windows x64 binaries
  // from the exact npm tarballs verified by npm ci. No install-time downloads.
  for(const name of ['udx-native','sodium-native']){
    const addon=name+'.node'
    const from=path.join(__dirname,'node_modules',name,'prebuilds','win32-x64',addon)
    fs.copyFileSync(from,path.join(dir,addon))
    const entry=path.join(app,'desktop','node_modules',name,'binding.js')
    if(!fs.readFileSync(entry,'utf8').includes('require-addon'))throw Error('Неожиданный формат модуля '+name)
    fs.writeFileSync(entry,"module.exports=require(require('node:path').join(__dirname,'../../../..','"+addon+"'))\n")
  }
  // The print window has a separate, network-free data URL. Embed exactly
  // the Inter files shipped by Vite, including their Unicode ranges.
  const fontRoot=path.join(root,'node_modules/@fontsource-variable/inter')
  const fonts=fs.readFileSync(path.join(fontRoot,'index.css'),'utf8').replace(
    /url\(\.\/files\/([a-z0-9-]+\.woff2)\)/g,(_,name)=>{
      const bytes=fs.readFileSync(path.join(fontRoot,'files',name))
      return 'url(data:font/woff2;base64,'+bytes.toString('base64')+')'
    })
  if(!fonts.includes('data:font/woff2;')||fonts.includes('./files/'))throw Error('Не удалось собрать шрифты печати')
  fs.writeFileSync(path.join(app,'desktop/report-font.css'),fonts)
  const meta={name:'orbita',productName:'ЭкоВодПроект',version,main:'desktop/main.cjs'}
  fs.writeFileSync(path.join(app,'package.json'),JSON.stringify(meta))
  const file=path.join(dir,'app.asar')
  await asar.createPackage(app,file)
  const packed=asar.listPackage(file).map(s=>s.replaceAll('\\','/'))
  for(const req of ['/dist/index.html','/dist/icon.png','/desktop/main.cjs','/desktop/mail.cjs','/desktop/node_modules/imapflow/package.json','/desktop/node_modules/mailparser/package.json','/desktop/diagnostics.cjs','/desktop/internet.cjs','/desktop/internet-worker.cjs','/desktop/link-browser.cjs','/desktop/link-tab.cjs','/desktop/link-windows.cjs','/desktop/link-preload.cjs','/server/index.cjs','/desktop/windows-icon.cjs','/server/avatars.json','/node_modules/node-forge/lib/index.js'])
    if(!packed.includes(req))throw Error('Не упакован файл '+req)
  console.log('Готово:',file,sha256(file))
}
function notices(dest){
  const list=[]
  for(const base of [root,__dirname])
  for(const [name,info] of Object.entries(require(path.join(base,'package-lock.json')).packages)){
    if(!name||info.dev)continue
    const dir=path.join(base,name)
    if(!fs.existsSync(dir))continue
    const license=fs.readdirSync(dir).find(f=>/^licen[cs]e(?:\..*)?$/i.test(f))
    if(license)list.push(name.slice(13)+' '+info.version+'\n\n'+fs.readFileSync(path.join(dir,license),'utf8'))
  }
  fs.writeFileSync(path.join(dest,'ThirdPartyNotices.txt'),list.join('\n\n-----------------------------------\n\n'))
}
function branded(src,out,ico){
  const exe=RE.NtExecutable.from(fs.readFileSync(src),{ignoreCert:true})
  const res=RE.NtExecutableResource.from(exe)
  const g=RE.Resource.IconGroupEntry.fromEntries(res.entries)[0]
  RE.Resource.IconGroupEntry.replaceIconsForResource(res.entries,g.id,g.lang,
    RE.Data.IconFile.from(ico).icons.map(item=>item.data))
  for(const v of RE.Resource.VersionInfo.fromEntries(res.entries)){
    v.setFileVersion(...version.split('.').map(Number),0,1033)
    v.setProductVersion(...version.split('.').map(Number),0,1033)
    for(const lang of v.getAllLanguagesForStringValues())
      v.setStringValues(lang,{CompanyName:'ЭкоВодПроект',FileDescription:'ЭкоВодПроект',InternalName:'Orbita',
        OriginalFilename:'Orbita.exe',ProductName:'ЭкоВодПроект',LegalCopyright:'ЭкоВодПроект'})
    v.outputToResourceEntries(res.entries)
  }
  res.outputResource(exe)
  fs.writeFileSync(out,Buffer.from(exe.generate()))
}
function runtime(ico){
  // Reuse a verified, branded runtime when only application code changes.
  const key=sha256(archive).slice(0,12)+'-'+sha256(ico).slice(0,16)+'-'+version
  const base=path.join(work,'win64-'+key)
  const runtime=path.join(base,'runtime')
  if(!fs.existsSync(path.join(base,'complete'))){
    const source=path.join(base,'source')
    execFileSync(path7za,['x','-y','-o'+source,archive])
    fs.mkdirSync(path.join(runtime,'resources'),{recursive:true})
    fs.mkdirSync(path.join(runtime,'locales'),{recursive:true})
    for(const entry of fs.readdirSync(source,{withFileTypes:true}))
      if(entry.isFile() && entry.name!=='electron.exe') fs.copyFileSync(path.join(source,entry.name),path.join(runtime,entry.name))
    for(const loc of ['ru.pak','en-US.pak']) fs.copyFileSync(path.join(source,'locales',loc),path.join(runtime,'locales',loc))
    branded(path.join(source,'electron.exe'),path.join(runtime,'Orbita.exe'),fs.readFileSync(ico))
    fs.writeFileSync(path.join(base,'complete'),key)
  }
  return runtime
}
// Only names from this build may be replaced or removed, including on rollback.
function swaps(files){
  const list=files.map(s=>s.replaceAll('/','\\'))
  const dirs=['resources','resources\\distribution','locales']
  const lines=dirs.map(d=>'CreateDirectory "$INSTDIR\\'+d+'"')
  lines.push('IfErrors stageFailed')
  for(const [i,name] of list.entries()){
    const dst='$INSTDIR\\'+name
    lines.push('ClearErrors',
      'IfFileExists "'+dst+'" 0 swap'+i,
      'Rename "'+dst+'" "$Stage\\old'+i+'"',
      'IfErrors undo'+(i-1<0?'None':i-1),
      'swap'+i+':',
      'Rename "$Stage\\'+name+'" "'+dst+'"',
      'IfErrors restore'+i)
  }
  lines.push('Goto swapDone')
  for(let i=list.length-1;i>=0;i--){
    const dst='$INSTDIR\\'+list[i]
    if(i<list.length-1)lines.push('undo'+i+':','Rename "'+dst+'" "$Stage\\'+list[i]+'"')
    lines.push('restore'+i+':','IfFileExists "$Stage\\old'+i+'" 0 +2','Rename "$Stage\\old'+i+'" "'+dst+'"')
  }
  lines.push('undoNone:','Goto stageFailed','swapDone:')
  list.forEach((name,i)=>lines.push('Delete "$Stage\\old'+i+'"'))
  for(const d of dirs.reverse())lines.push('RMDir "$Stage\\'+d+'"')
  lines.push('RMDir "$Stage"')
  const file=path.join(work,'swap.nsh')
  fs.writeFileSync(file,lines.join('\n')+'\n')
  return file
}
function uninstaller(dir){
  const files=fs.readdirSync(dir,{recursive:true}).map(s=>s.replaceAll('\\','/'))
  const owned=files.filter(f=>fs.statSync(path.join(dir,f)).isFile()).concat('resources/distribution/EcoUpdate.exe','resources/distribution/release.json')
  const lines=owned.map(f=>'Delete "$INSTDIR\\'+f.replaceAll('/','\\')+'"')
  for(const sub of ['resources\\distribution','resources','locales'])lines.push('RMDir "$INSTDIR\\'+sub+'"')
  const file=path.join(work,'uninstall.nsh')
  fs.writeFileSync(file,lines.join('\n')+'\n')
  return {manifest:file,swap:swaps(owned)}
}
async function main(){
  const ico=path.join(work,'orbita.ico')
  fs.writeFileSync(ico,pngToIco(fs.readFileSync(path.join(root,'public/icon.png'))))
  const dir=runtime(ico)
  fs.copyFileSync(ico,path.join(dir,'resources','EcoVodProekt.ico'))
  console.log('Runtime:',dir)
  if(process.argv.includes('--runtime'))return
  const assets=path.join(work,'assets')
  const dll=execFileSync('unzip',['-p',path.join(assets,'vclibs.zip'),'vcruntime140.dll'])
  fs.writeFileSync(path.join(dir,'vcruntime140.dll'),dll)
  const tar=execFileSync(path7za,['e','-so',path.join(assets,'iroh.tgz')],{maxBuffer:24*1024*1024})
  fs.writeFileSync(path.join(work,'iroh.tar'),tar)
  const addon=execFileSync(path7za,['e','-so',path.join(work,'iroh.tar'),'package/iroh.win32-x64-msvc.node'],{maxBuffer:24*1024*1024})
  fs.writeFileSync(path.join(dir,'resources','iroh.win32-x64-msvc.node'),addon)
  if(sha256(path.join(dir,'vcruntime140.dll'))!=='d5a99b38807c3df803876ce5f1e71dc43cd7ac2c882582387e550941bc99cd00'||
     sha256(path.join(dir,'resources','iroh.win32-x64-msvc.node'))!=='745b21a3b3679c0bab6d04fc8c024f3d2898a5b4b0bb0358eecef41a217aa62f')
    throw Error('Ошибка проверки компонентов подключения')
  notices(dir)
  for(const name of ['PET-CREDITS.txt','PHOTO-CREDITS.txt'])
    fs.appendFileSync(path.join(dir,'ThirdPartyNotices.txt'),'\n\n'+fs.readFileSync(path.join(root,'public',name),'utf8'))
  fs.appendFileSync(path.join(dir,'ThirdPartyNotices.txt'),'\n\n'+fs.readFileSync(path.join(__dirname,'INTERNET-NOTICES.txt'),'utf8'))
  const golang=process.env.ECO_GO||'go'
  const goEnv={...process.env,GOOS:'windows',GOARCH:'amd64',CGO_ENABLED:'0',GOTOOLCHAIN:'local'}
  const native=path.join(dir,'resources','EcoNetwork.exe')
  execFileSync(golang,['build','-trimpath','-buildvcs=false','-ldflags','-s -w','-o',native,path.join(__dirname,'windows-net','main_windows.go')],{env:goEnv,stdio:'inherit'})
  console.log('EcoNetwork.exe SHA-256',sha256(native))
  fs.appendFileSync(path.join(dir,'ThirdPartyNotices.txt'),'\n\nGo runtime\n'+fs.readFileSync(path.join(__dirname,'windows-net','GO-LICENSE.txt'),'utf8'))
  await bundle(path.join(dir,'resources'))
  if(process.argv.includes('--app'))return
  const {manifest,swap}=uninstaller(dir)
  const panel=path.join(work,'wizard.bmp')
  require('./wizard.cjs')(path.join(root,'public/icon.png'),panel)
  const partial=path.join(work,'EcoVodProekt-'+process.pid+'.exe')
  const metadata=path.join(path.dirname(output),'release.json')
  const privateKey=process.argv.includes('--local-sign')?null:require('./signing-key.cjs')()
  const cmd=['-V2','-DPANEL='+panel,'-DOUT='+partial,'-DSWAP='+swap,'-DVER='+version,'-DSTAGE='+dir,'-DMANIFEST='+manifest,'-DICO='+ico,path.join(__dirname,'setup.nsi')]
  if(process.argv.includes('--compact'))cmd.splice(1,0,'-DCOMPACT')
  execFileSync(compiler,cmd,{stdio:'inherit',env:{...process.env,NSISDIR:nsis}})
  if(privateKey){
    const envelope=require('./sign-release.cjs')(fs.readFileSync(partial),version,privateKey)
    require('./release.cjs').parse(envelope)
    fs.writeFileSync(metadata,JSON.stringify(envelope))
  }else if(fs.existsSync(metadata))throw Error('Выберите чистую папку без release.json')
  fs.renameSync(partial,output)
  console.log(output,'SHA-256',sha256(output))
}
main().catch(e=>{console.error(e);process.exitCode=1})
