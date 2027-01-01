'use strict'
const fs=require('node:fs')
const path=require('node:path')

function shortcutIcon(file){
  return {icon:file,iconIndex:0,appUserModelId:'ru.orbita.workspace'}
}

// Never create, remove or re-pin shortcuts here. Keep the arguments and
// working directory of existing links, including user-renamed taskbar pins.
function refreshIcons({shell,desktop,appData,startup,exe,file}){
  if(!fs.existsSync(file))return
  const windows=path.join(appData,'Microsoft')
  const pinned=path.join(windows,'Internet Explorer','Quick Launch','User Pinned','TaskBar')
  const links=[startup,path.join(desktop,'ЭкоВодПроект.lnk'),
    path.join(windows,'Windows','Start Menu','Programs','ЭкоВодПроект.lnk')]
  try{
    for(const entry of fs.readdirSync(pinned))
      if(/\.lnk$/i.test(entry))links.push(path.join(pinned,entry))
  }catch{} // Pin storage varies across Windows versions.
  const options=shortcutIcon(file)
  for(const name of links){
    try{
      if(!fs.existsSync(name))continue
      const old=shell.readShortcutLink(name)
      if(old.target.toLowerCase()!==exe.toLowerCase())continue
      if(old.icon===file&&old.iconIndex===0&&old.appUserModelId===options.appUserModelId)continue
      shell.writeShortcutLink(name,'update',options)
    }catch{} // A broken or read-only shortcut must not prevent startup.
  }
}
module.exports={shortcutIcon,refreshIcons}
