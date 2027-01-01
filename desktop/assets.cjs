'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const {path7za}=require('7zip-bin')
const work=path.resolve(__dirname,'../../scratch')
const dir=path.join(work,'assets')
const version='45.8.2'
const electron='electron-v'+version+'-win32-x64.zip'
const sources=[
 ['vclibs.zip','https://aka.ms/Microsoft.VCLibs.x64.14.00.Desktop.appx',
   'b56a9101f706f9d95f815f5b7fa6efbac972e86573d378b96a07cff5540c5961'],
 ['iroh.tgz','https://registry.npmjs.org/@number0/iroh-win32-x64-msvc/-/iroh-win32-x64-msvc-2.0.0.tgz',
   '9d794b399fdbaf8a6d0a729aceeaa26f2dd0d966833b825b2ba9765c88355d18'],
 [electron,'https://github.com/electron/electron/releases/download/v'+version+'/'+electron,
   '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'],
 ['nsis.7z','https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-3.0.4.1/nsis-3.0.4.1.7z',
   '9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa']
]
function sha256(file){return createHash('sha256').update(fs.readFileSync(file)).digest('hex')}
function ensure(){
  fs.mkdirSync(dir,{recursive:true})
  for(const [name,url,expected] of sources){
    const file=path.join(dir,name)
    if(!fs.existsSync(file)||sha256(file)!==expected){
      execFileSync('curl',['--retry','2','-fSL',url,'-o',file],{stdio:'inherit'})
      if(sha256(file)!==expected)throw Error('Проверка SHA-256 не пройдена: '+name)
    }
  }
  if(process.platform!=='win32')fs.chmodSync(path7za,0o755)
  const nsis=path.join(work,'nsis')
  execFileSync(path7za,['x','-y','-o'+nsis,path.join(dir,'nsis.7z')])
  const compiler=path.join(nsis,{linux:'linux/makensis',darwin:'mac/makensis',win32:'Bin/makensis.exe'}[process.platform])
  if(process.platform!=='win32')fs.chmodSync(compiler,0o755)
  return {nsis,compiler,work,path7za,archive:path.join(dir,electron)}
}
if(require.main===module)ensure()
module.exports={ensure,sha256}
