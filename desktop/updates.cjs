'use strict'
const path=require('node:path')
const fs=require('node:fs').promises
const {newer,download,verifiedFile}=require('./release.cjs')
const {protectUpgrade}=require('./storage.cjs')
const {spawn}=require('node:child_process')

function clientUpdates({version,folder,source,send,status,report,key,retryMs=30000}){
  let progress={phase:'waiting'},current,closed=false,busy=false,next=0,target
  const allowed=()=>{
    if(closed)return false
    const state=status()
    return state.online&&!state.revoked
  }
  function fail(e){
    if(closed)return
    report('update',e)
    current=null
    next=Date.now()+retryMs
    progress={phase:'retry',target,noSpace:e?.code==='ENOSPC'}
  }
  async function observe(available){
    if(closed)return
    if(target!==available){
      target=available;next=0;current=null
      progress={phase:'waiting'}
    }
    if(!newer(available,version)){
      progress={phase:available?'current':'legacy'}
      return
    }
    if(busy||current||Date.now()<next||!allowed())return
    const alive=()=>allowed()&&target===available
    busy=true
    progress={phase:'downloading',target,percent:0}
    try{
      const envelope=await send('updates.manifest',{})
      const candidate=await download({folder,source,envelope,version,target:available,send,alive,key,
        progress:percent=>{if(alive())progress.percent=percent}})
      if(alive()){
        current=candidate
        progress={phase:'ready',target}
      }
    }catch(error){if(target===available)fail(error)}
    finally{busy=false}
  }
  function canApply(){
    if(!current||!allowed())return false
    const {pending,conflicts}=status()
    return !pending&&!conflicts
  }
  async function install({root,data,launch,installation}){
    if(!canApply()||busy)return false
    busy=true
    const candidate=current
    try{
      // All edits are frozen by the caller. Snapshot without marking the new
      // version installed. A failed launch must leave the old client usable.
      if(installation){
        const {bavail,bsize}=await fs.statfs(installation)
        if(bavail*bsize<650*1024*1024)throw Object.assign(Error('Недостаточно места для обновления'),{code:'ENOSPC'})
      }
      await protectUpgrade(root,data,candidate.version,{snapshotOnly:true})
      if(installation){
        const {bavail,bsize}=await fs.statfs(installation)
        if(bavail*bsize<600*1024*1024)throw Object.assign(Error('Недостаточно места для обновления'),{code:'ENOSPC'})
      }
      const file=await verifiedFile(candidate,version,key)
      if(!canApply()||candidate!==current)return false
      await launch(file)
      return true
    }catch(error){fail(error);return false}
    finally{busy=false}
  }
  return {observe,install,canApply,state:()=>({...progress}),close(){closed=true;current=null}}
}
function launchInstaller(file,tray,onExit=false){
  return new Promise((ok,fail)=>{
    const args=['/S','/ECOAUTO='+process.pid]
    if(onExit)args.push('/ECOEXIT')
    else if(tray)args.push('/ECOTRAY')
    const child=spawn(file,args,{cwd:path.dirname(file),detached:true,stdio:'ignore',windowsHide:true,shell:false})
    child.once('error',fail)
    child.once('spawn',()=>{child.unref();ok()})
  })
}
module.exports={clientUpdates,launchInstaller}
