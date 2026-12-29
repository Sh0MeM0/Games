'use strict'
// Reproducible, isolated Linux startup probe. Run this with Electron via perf.sh.
// Wait for the first usable controls to paint. Sample memory after two seconds.
const {app,dialog}=require('electron')
const fs=require('node:fs')
const path=require('node:path')
const root=path.resolve(__dirname,'../..')
if(process.platform!=='linux'||!app.getPath('userData').startsWith(path.resolve(root,'../scratch/perf-')))throw Error('Use test/perf.sh')
const start=Number(process.env.ORBIT_CLOCK)
const host=process.env.ORBIT_PROBE==='host'
function fail(e){console.error(e);app.exit(1)}
dialog.showErrorBox=(title,error)=>fail(Error(title+' '+error))
function sample(){
  let rss=0,pss=0,n=0
  for(const {pid} of app.getAppMetrics()){
    try{
      const data=fs.readFileSync('/proc/'+pid+'/smaps_rollup','utf8')
      rss+=Number(data.match(/^Rss:\s+(\d+)/m)[1])
      pss+=Number(data.match(/^Pss:\s+(\d+)/m)[1])
      n++
    }catch{}
  }
  if(!n)throw Error('No process memory data')
  return {processes:n,rssMiB:Math.round(rss/1024),pssMiB:Math.round(pss/1024)}
}
async function run(win){
  const selector=host?'.workspace main .ui-btn':'form input[type=password]'
  await win.webContents.executeJavaScript(`new Promise(resolve=>{
    function ready(){
      const target=document.querySelector('${selector}')
      if(target&&target.offsetWidth>0)requestAnimationFrame(()=>resolve(true))
      else requestAnimationFrame(ready)
    }
    requestAnimationFrame(ready)
  })`)
  const ms=Date.now()-start
  await new Promise(done=>setTimeout(done,2000))
  console.log(JSON.stringify({profile:host?'host':'fresh',ms,...sample()}))
  if(!host)await win.webContents.executeJavaScript("window.orbit.host('Тестовый пароль')")
  app.quit()
}
app.on('browser-window-created',(_,win)=>{
  win.webContents.once('did-finish-load',()=>{run(win).catch(fail)})
})
require(path.resolve(process.env.ORBIT_APP||root,'desktop/main.cjs'))
