'use strict'
// Exercise the installed previous distribution and the new package on a fresh runner.
// Use the same update protocol and signed package as on an employee PC.
const {strict:assert}=require('node:assert')
const fs=require('node:fs'),path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const {installed,serve}=require('../release.cjs')
const {clientUpdates,launchInstaller}=require('../updates.cjs')
if(process.platform!=='win32'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Use an isolated Windows runner')
async function run(){
 const [dist,root,base]=process.argv.slice(2)
 assert.equal(path.resolve(root),path.resolve(process.env.APPDATA,'Orbita'))
 const data=path.join(root,'data')
 const dir=path.join(root,'updates')
 assert(!fs.existsSync(dir))
 const version=require('../../package.json').version
 const provider=serve(installed(dist,version))
 const previous='1.4.7',source=installed(path.join(base,'resources','distribution'),previous)
 const db=new DatabaseSync(path.join(data,'employee-acde.sqlite'))
 db.exec("PRAGMA journal_mode=WAL;CREATE TABLE check_file(bytes BLOB);INSERT INTO check_file VALUES(x'01020304')")
 const send=async(a,p)=>a==='updates.manifest'?provider.manifest():provider.block(p)
 const up=clientUpdates({version:previous,source,folder:dir,send,status:()=>({online:true,pending:0,conflicts:0}),report:(_,e)=>{throw e}})
 await up.observe(version)
 assert(up.canApply())
 const launched=await up.install({root,data,installation:base,launch:async file=>{
   const folder=fs.readdirSync(path.join(data,'backups')).find(s=>s.startsWith('before-'+version))
   const backup=new DatabaseSync(path.join(data,'backups',folder,'employee-acde.sqlite'),{readOnly:true})
   assert.equal(backup.prepare('SELECT hex(bytes) AS value FROM check_file').get().value,'01020304')
   backup.close()
   db.close()
   await launchInstaller(file,false)
 }})
 assert(launched)
 console.log('Verified signed Windows package and WAL snapshot, started automatic setup')
}
run().catch(e=>{console.error(e);process.exitCode=1})
