export const animals={
 fox:['Лиса','🦊','#ffecd4'],panda:['Панда','🐼','#d5f3ed'],koala:['Коала','🐨','#d8e6ff'],
 cat:['Кот','🐱','#ffebbd'],dog:['Собака','🐶','#e0f3ff'],bear:['Медведь','🐻','#f4e3db'],
 frog:['Лягушка','🐸','#ddf3ce'],owl:['Сова','🦉','#ece2ff'],rabbit:['Кролик','🐰','#ffe3eb'],
 lion:['Лев','🦁','#ffebd4'],penguin:['Пингвин','🐧','#ddf0ff'],tiger:['Тигр','🐯','#ffe4c5']
}
export const imageTypes='image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif'
export async function picture(file,avatar=false){
 if(!file||!imageTypes.split(',').includes(file.type))throw Error('Выберите JPG, PNG, GIF, BMP, AVIF или WebP.')
 if(file.size>35*1024*1024)throw Error('Выберите изображение до 35 МБ')
 let img
 try{
  img=await createImageBitmap(file,{imageOrientation:'from-image'})
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false})
  const {width:w,height:h}=img,side=Math.min(w,h)
  const scale=Math.min(1,1920/Math.max(w,h))
  canvas.width=avatar?144:Math.max(1,Math.round(w*scale))
  canvas.height=avatar?144:Math.max(1,Math.round(h*scale))
  ctx.fillStyle='#f3f6fa'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.imageSmoothingQuality='high'
  if(avatar)ctx.drawImage(img,(w-side)/2,(h-side)/2,side,side,0,0,144,144)
  else ctx.drawImage(img,0,0,canvas.width,canvas.height)
  const src=canvas.toDataURL('image/jpeg',.84)
  if(!src.startsWith('data:image/jpeg;'))throw Error()
  return src
 }catch{throw Error('Не удалось открыть изображение. Попробуйте другое фото.')}
 finally{img?.close()}
}
export async function photoKey(data){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))
 return 'photo:'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
