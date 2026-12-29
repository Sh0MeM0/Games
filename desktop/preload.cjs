'use strict'
const {contextBridge, ipcRenderer} = require('electron')
if (process.isMainFrame) {
  const invoke = (name,...args)=>ipcRenderer.invoke('orbita',name,...args)
  contextBridge.exposeInMainWorld('orbit',{
    notification:(key,enabled)=>invoke('notification',key,enabled),
    testNotification:()=>invoke('testNotification'),
    onNotification:callback=>{
      const fn=(_,item)=>callback(item)
      ipcRenderer.on('orbita:notification',fn)
      return ()=>ipcRenderer.removeListener('orbita:notification',fn)
    },
    status:()=>invoke('status'),
    onMailChange:callback=>{
      const fn=(_,folder)=>callback(folder)
      ipcRenderer.on('orbita:mail-change',fn)
      return ()=>ipcRenderer.removeListener('orbita:mail-change',fn)
    },
    mail:(action,params)=>invoke('mail',action,params),
    saveAttachment:value=>invoke('saveAttachment',value),
    saveInvitation:value=>invoke('saveInvitation',value),
    joinLink:value=>invoke('joinLink',value),
    configure:value=>invoke('configure',value),
    moveData:()=>invoke('moveData'),
    print:(sheet,pdf)=>invoke('print',sheet,pdf),
    sync:()=>invoke('sync'),
    problems:()=>invoke('problems'),
    dismiss:op=>invoke('dismiss',op),
    parseInvitation:value=>invoke('parseInvitation',value),
    onInvite:callback=>{
      let current=true
      const fn=(_,invite)=>{current=false;callback(invite)}
      ipcRenderer.on('orbita:invite',fn)
      // Close the gap between the initial status read and React mounting.
      invoke('pendingInvite').then(item=>{if(current&&item)callback(item)}).catch(()=>{})
      return ()=>{current=false;ipcRenderer.removeListener('orbita:invite',fn)}
    },
    host:password=>invoke('host',password),
    connect:(ip,password,code,name)=>invoke('connect',ip,password,code,name),
    call:(action,payload={})=>invoke('call',action,payload),
    autostart:enabled=>invoke('autostart',enabled),
    disconnect:()=>invoke('disconnect'),
    openBackups:()=>invoke('openBackups'),
    openLogs:()=>invoke('openLogs'),
    applyUpdate:()=>invoke('applyUpdate'),
    uiError:(name,stack)=>invoke('renderer',typeof name==='string'?name.slice(0,40):'',typeof stack==='string'?stack.slice(0,8192):'').catch(()=>{}),
    rebind:ip=>invoke('rebind',ip),
    onVisibility:callback=>{
      const fn = (_,shown)=>callback(shown)
      ipcRenderer.on('orbita:visibility',fn)
      return ()=>ipcRenderer.removeListener('orbita:visibility',fn)
    }
  })
}
