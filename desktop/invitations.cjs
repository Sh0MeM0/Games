'use strict'
const {invitation}=require('./transport.cjs')
const internet=require('./internet.cjs')
const invalid='Ссылка приглашения неполная или повреждена. Откройте исходный файл приглашения или попросите новую ссылку.'

// Windows, mail clients and browsers may add a slash, quote the URL or
// escape its delimiters. Never interpret switches or a URL inside other text.
function rawInvitation(argv){
  for(const arg of argv){
    if(typeof arg!=='string')continue
    const value=arg.trim().replace(/^"([^"]+)"$/,'$1')
    if(/^orbita(?::|%3a)/i.test(value))return value.length<=3000?value:'orbita:'
  }
  return null
}
function parseInvitation(raw){
  const value=rawInvitation([raw])
  if(!value)return null
  let url
  try{url=decodeURIComponent(value).replace(/&amp;/gi,'&')}catch{return {error:invalid}}
  const remote=/^orbita:\/\/join\/(v[23])[#/]([a-z0-9_-]+)\/?$/i.exec(url)
  if(remote){
    const link='orbita://join/'+remote[1].toLowerCase()+'/'+remote[2]
    if(internet.parse(link))return {link}
  }
  return invitation(url)||{error:invalid}
}
module.exports={rawInvitation,parseInvitation}
