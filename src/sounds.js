// Each cue is a short instrument envelope, generated on demand, without media files.
export const categories=[
 ['task','Задачи и сроки',['Сигнал','Старт','Пульс','Капля','Радар','Гонг','Искра','Будильник','Кубик','Вверх','Отметка','Кнопка','Молоточек','Звезда','Блик','Маяк','Финиш','Готово','Пружина','Кристалл']],
 ['chat','Сообщения',['Пузырик','Кукушка','Бульк','Свисток','Пинг','Мяу','Волна','Бамбук','Попкорн','Ручей','Чирик','Огонёк','Мячик','Кап-кап','Тук-тук','Космос','Дельфин','Перелив','Качели','Улыбка']],
 ['other','Остальные уведомления',['Колокольчик','Флейта','Шёпот','Эхо','Ксилофон','Звон','Салют','Стекло','Ветерок','Арфа','Звоночек','Клавиши','Соня','Лучи','Снег','Листок','Зефир','Заря','Песчинка','Треугольник']]
]
const patterns=[
 [659,988],[440,554,880],[540,540],[970],[820,620,820],[330,495],[1244,1568],[740,932,740],[392,523],[523,659,784,1046],
 [830,622],[510],[294,588,440],[1046,1318,1568],[1174,880],[622,622,932],[392,588,784],[660,990,1320],[494,392,740],[790,1185]
]
let audio,bus,shut,previous=0
export function playCue({category,index,volume},preview=false){
 if(!index||!volume||(!preview&&Date.now()-previous<500))return
 const family=categories.findIndex(([id])=>id===category)
 if(family<0||!patterns[index-1])return
 previous=Date.now()
 const ctx=audio??=new AudioContext()
 if(ctx.state==='suspended')ctx.resume().catch(()=>{})
 bus?.disconnect()
 bus=ctx.createGain();bus.gain.value=0.16*volume/100;bus.connect(ctx.destination)
 const notes=patterns[index-1]
 const gap=[.09,.076,.114][family]+index%4*.015
 const duration=[.18,.145,.32][family]+index%3*.026
 notes.forEach((f,i)=>{
   const start=ctx.currentTime+.012+i*gap
   const root=f*[1,.82,1.14][family]
   const sweep=[1,.98,1.04,.73,1.32][(index+family)%5]
   const pitch=family===1?(index===6?(i===0?1.65:.8):[1.4,.64,1.8,.85][index%4]):sweep
   for(const harmonic of [1,2+family*.51]){
     const osc=ctx.createOscillator(),gain=ctx.createGain()
     osc.type=family===0&&index%2?'triangle':'sine'
     osc.frequency.setValueAtTime(root*harmonic,start)
     osc.frequency.exponentialRampToValueAtTime(root*pitch*harmonic,start+duration*.68)
     gain.gain.setValueAtTime(.0001,start)
     gain.gain.linearRampToValueAtTime(harmonic===1?.92:.15,start+.008)
     gain.gain.exponentialRampToValueAtTime(.0001,start+duration)
     osc.connect(gain);gain.connect(bus)
     osc.start(start);osc.stop(start+duration+.01)
   }
 })
 clearTimeout(shut)
 shut=setTimeout(()=>{bus?.disconnect();bus=null;const old=audio;audio=null;old?.close().catch(()=>{})},3500)
}

// A soft, short click. Navigation never interrupts a longer message cue.
export function clickCue(){
 try{
  if(localStorage.getItem('eco-navigation')==='off')return
  const ctx=audio??=new AudioContext()
  if(ctx.state==='suspended')ctx.resume().catch(()=>{})
  const tone=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+.004
  tone.frequency.setValueAtTime(960,t)
  tone.frequency.exponentialRampToValueAtTime(370,t+.04)
  gain.gain.setValueAtTime(.0001,t)
  gain.gain.linearRampToValueAtTime(.061,t+.003)
  gain.gain.exponentialRampToValueAtTime(.0001,t+.055)
  tone.connect(gain);gain.connect(ctx.destination)
  tone.start(t);tone.stop(t+.06)
  clearTimeout(shut)
  shut=setTimeout(()=>{bus?.disconnect();bus=null;audio=null;ctx.close().catch(()=>{})},3500)
 }catch{}
}
