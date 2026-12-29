'use strict'
const {parseMessage}=require('./chat.cjs')
const {createHash}=require('node:crypto')
function normalize(letter){
  const field=(s,max)=>{
    if(typeof s!=='string'||s.length>max||s.includes('\0'))throw Error('Проверьте размер и текст письма')
    return s
  }
  if(!Array.isArray(letter?.files)||letter.files.length>40)throw Error('Выберите до 40 вложений')
  let total=0
  const files=letter.files.map(input=>{
    if(!input?.data||!input.digest)throw Error('Не получено вложение')
    const {name,file,digest}=parseMessage({file:input})
    total+=file.length
    if(total>5242880)throw Error('Для одной задачи выберите вложения общим размером до 5 МБ')
    return {name,size:file.length,digest,data:input.data}
  })
  const result={from:field(letter.from,1024),subject:field(letter.subject,2048),
    date:field(letter.date,40),text:field(letter.text,250000),files}
  if(Buffer.byteLength(JSON.stringify(result))>7450000)throw Error('Слишком большое письмо. Уменьшите число вложений.')
  return result
}
function metadata(letter){
  return {...letter,files:letter.files.map(({data,...file})=>file)}
}
function fileOf(name,buf){
  return {name,data:buf.toString('base64'),digest:createHash('sha256').update(buf).digest('hex')}
}
module.exports={normalize,metadata,fileOf}
