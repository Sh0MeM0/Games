// The first six indices are the saved wallpaper IDs from 1.4.0. Append only.
export const themes=[
 ['Светлый','#f5f7fb'],
 ['Залив','radial-gradient(ellipse at 2% 20%,#85d5ca,transparent 65%),linear-gradient(125deg,#d9f6ec,#8ab4e9)'],
 ['Сирень','radial-gradient(ellipse at 95% 35%,#f4d7ed,transparent 70%),linear-gradient(135deg,#aeb6fa,#d4e5fd)'],
 ['Лес','radial-gradient(ellipse at 10% 12%,#cde9b2,transparent 60%),linear-gradient(135deg,#d9efdf,#61ad9c)'],
 ['Песок','linear-gradient(125deg,#fae6bd,#f4c7b8 70%,#ebb7bb)'],
 ['Сумерки','linear-gradient(135deg,#243452,#466086 60%,#6466a0)'],
 ['Рассвет','radial-gradient(ellipse at 70% 80%,#ffe8ac,transparent 58%),linear-gradient(155deg,#9488d4,#ffb2b1)'],
 ['Мята','radial-gradient(ellipse at 23% 10%,#f6ffe4,transparent 72%),linear-gradient(120deg,#a1f2c5,#79d4d7)'],
 ['Северное сияние','radial-gradient(ellipse at 85% 5%,#52e6c6,transparent 65%),linear-gradient(120deg,#162d60,#7560b3)'],
 ['Черника','linear-gradient(140deg,#393f76 0%,#8063c2 48%,#dda7e6)'],
 ['Медовый','linear-gradient(135deg,#fff3d4,#eec189 65%,#c47b5c)'],
 ['Графит','linear-gradient(130deg,#243348,#526578 60%,#788b99)']
]
export const categories=['Цвета','Природа','С юмором','Пейзажи']
const [,nature,fun]=categories

// Self-contained, seamless vector tiles. Rendered once by CSS regardless of
// the number of tasks. No requests to the network, fonts or external artwork.
function tile(group,title,paper,ink,drawing,other=drawing){
 const stamp=(x,y,r,body)=>'<g transform="translate('+x+' '+y+') rotate('+r+' 30 30)">'+body+'</g>'
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="160" height="144" viewBox="0 0 160 144">'+
  '<rect width="160" height="144" fill="'+paper+'"/><g stroke="'+ink+'" fill="none" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">'+
  '<g opacity=".36"><path d="M37 97v12m-6-6h12m75-74v12m-6-6h12"/><circle cx="142" cy="58" r="3"/><circle cx="16" cy="125" r="2"/><path d="M74 69l4-4 4 4-4 4Z"/></g>'+
  stamp(10,6,-9,drawing)+stamp(90,78,10,other)+'</g></svg>'
 themes.push([title,'url("data:image/svg+xml,'+encodeURIComponent(svg)+'") -16px 0 / 128px auto repeat',group])
}
const sun='<circle cx="30" cy="30" r="13" fill="#ffcf55"/><path d="M30 5v6m0 38v6M5 30h6m38 0h6M12 12l5 5m26 26 5 5m-36 0 5-5m26-26 5-5"/>'
const cloud='<path fill="white" d="M17 45a11 11 0 1 1 1-22 14 14 0 0 1 27 2 10 10 0 1 1 0 20Z"/>'
const leaf='<path fill="#84c89a" d="M10 49Q0 14 51 9q0 48-41 40Z"/><path d="m6 55 35-36M18 42l-1-11m9 3 12 1m-7-6v-8"/>'
const peak='<path fill="#95b5ca" d="M2 49 22 17l9 15 10-22 17 39Z"/><path fill="#fff" d="m14 30 8-13 8 13-9-3Zm18 0 9-20 9 21-9-6Z"/>'
const pine='<path fill="#a16b4b" d="M27 44h6v10h-6Z"/><path fill="#65ae97" d="M30 4 15 25h7L10 38h9l-10 9h42l-10-9h9L38 25h7Z"/>'
const daisy='<path fill="#fffdf3" d="M24 18C23 1 37 1 36 18 51 8 57 23 43 29 60 35 51 50 38 40 39 58 22 59 23 40 10 51 1 35 17 29 3 23 10 8 24 18Z"/><circle cx="30" cy="29" r="8" fill="#ffc859"/>'
const star='<path d="M30 4 38 21 56 24 43 37 46 55 30 46 14 55 17 37 4 24 22 21Z" fill="#ffe18c"/>'
const moon='<path fill="#fff3cd" d="M37 6A24 24 0 1 0 54 41Q24 42 37 6Z"/>'
const waves='<path d="M4 23q6 8 13 0t13 0 13 0 13 0M4 33q6 8 13 0t13 0 13 0 13 0M4 43q6 8 13 0t13 0 13 0 13 0"/>'
const drop='<path fill="#9adffc" d="M30 4Q13 26 13 36a17 17 0 1 0 34 0Q47 26 30 4Z"/><path d="M21 36q0 7 6 8" stroke="#fff" stroke-width="4"/>'
tile(nature,'Солнечный день','#c5e9ff','#6295b5',sun,cloud)
tile(nature,'Вершины','#e0f0f8','#56829c',peak,cloud)
tile(nature,'Хвойный бор','#d9ece4','#327565',pine,peak)
tile(nature,'Ромашки','#f7e5d2','#ab7657',daisy)
tile(nature,'Молодая зелень','#e6f4ce','#519464',leaf)
tile(nature,'Роса','#c9eee1','#458c80',drop,leaf)
tile(nature,'Морской бриз','#a8e1eb','#3688a5',waves,'<path fill="white" d="M27 7v29H6ZM34 15v21h18Z"/><path fill="#ef8664" d="M5 41h50L43 51H16Z"/>')
tile(nature,'Дождик','#d3e2fb','#537ca9',cloud,drop)
tile(nature,'Лунная ночь','#28375c','#d6e0ff',moon,star)
tile(nature,'Земляника','#ffe3e5','#a5535c','<path fill="#fc8888" d="M30 54Q-7 14 30 15 67 14 30 54Z"/><path fill="#8ad191" d="M30 13 17 9l5 8-8 7 16-4 16 4-8-7 5-8Z"/><path d="M23 30v2m13-3v2m-6 6v2" stroke="white"/>',daisy)
tile(nature,'Лимонад','#fff6c9','#ad8838','<circle cx="30" cy="30" r="22" fill="#fffcee"/><circle cx="30" cy="30" r="17" fill="#ffdc54"/><path stroke="white" d="M13 30h34M30 13v34M18 18l24 24M18 42l24-24"/>',leaf)
tile(nature,'Снежинки','#c3d9f3','#f8fbff', [0,60,120].map(r=>'<path transform="rotate('+r+' 30 30)" d="M30 5v50m-6-45 6 7 6-7M24 50l6-7 6 7"/>').join(''))

const smile='<g fill="#28374c" stroke="none"><circle cx="22" cy="32" r="2.4"/><circle cx="38" cy="32" r="2.4"/></g><path d="M26 37q4 5 8 0"/>'
const nap='<path d="M17 33q4 5 8 0m10 0q4 5 8 0M28 39h4M40 11h7l-7 7h7m2-15h8l-8 8h8"/>'
const cuppa='<path fill="#fff" d="M43 24h7a8 8 0 0 1 0 16h-7ZM10 19h36v19q0 13-18 13T10 38Z"/><path d="M8 52h43M19 14q-4-4 0-9m10 9q-4-4 0-9"/>'
const cat='<path fill="#ffcd83" d="M9 29 11 9l13 9q6-2 12 0l13-9 2 20q9 22-21 22T9 29Z"/><path d="m3 32 10 2m-10 6 10-2m44-6-10 2m10 6-10-2"/>'
const hat='<path fill="#ffbf35" d="M11 23q2-18 19-18t19 18ZM8 23h44v5H8ZM26 17V4h8v13"/>'
tile(fun,'Кот-инженер','#ffebcb','#6a4a39',cat+smile+hat,cat+nap)
tile(fun,'Ещё кофе?','#ecd9c9','#785142',cuppa+nap,cuppa+smile)
tile(fun,'Утки в отпуске','#bcebf7','#386c83','<path fill="#ffe167" d="M8 26q6 7 16 4a14 14 0 1 1 19 3q11 17-17 17Q5 50 8 26Z"/><path fill="#ff9046" d="M44 21h13l-11 7Z"/><path d="M15 35q4 10 15 3M5 54h46M28 18h18"/><path fill="#22415c" d="M26 18h16q-8 15-16 0Z"/>',sun+smile)
tile(fun,'Кит и брызги','#bdddf9','#345780','<path fill="#76b8ec" d="M6 36a17 17 0 0 1 34-1q8 6 10-2-8-1-8-10l9 4 6-6q3 10-4 12Q51 54 24 53 6 52 6 36Z"/><path d="M24 16Q21 6 13 8m11 8q0-12 8-11M8 41q5 4 10 0"/><circle cx="18" cy="34" r="2" fill="#28405e"/>',waves)
tile(fun,'Космокот','#45466c','#25284b','<circle cx="30" cy="30" r="28" fill="#b9ddfb"/>'+cat+smile+'<path stroke="white" stroke-width="4" d="M12 17q6-9 16-10"/>',star+smile)
tile(fun,'Пицца зовёт','#ffd9be','#944f42','<path fill="#ffdc68" d="M9 16Q30 2 51 16L30 55Z"/><path stroke="#d57740" stroke-width="7" d="M9 15q21-13 42 0"/><g fill="#ed7253"><circle cx="22" cy="21" r="4"/><circle cx="39" cy="19" r="4"/></g>'+smile)
tile(fun,'Панда на паузе','#ccebe1','#33485b','<g fill="#33485b"><circle cx="14" cy="17" r="10"/><circle cx="46" cy="17" r="10"/></g><ellipse fill="white" cx="30" cy="33" rx="24" ry="20"/><g fill="#33485b"><ellipse cx="20" cy="31" rx="6" ry="8"/><ellipse cx="40" cy="31" rx="6" ry="8"/></g><path d="M19 30h1m19 0h1" stroke="white" stroke-width="3"/><path d="M27 40q3 5 6 0"/>',leaf)
tile(fun,'Авокадо','#e2f0bc','#487154','<path fill="#c1df76" d="M17 16q13-25 26 0l7 17a21 21 0 1 1-40 0Z"/><circle fill="#c47f52" cx="30" cy="43" r="9"/><g transform="translate(0 -10)">'+smile+'</g>')
tile(fun,'Лягушка-босс','#c0ece7','#366660','<path fill="#8ed882" d="M9 26q-1-22 16-10h10q17-12 16 10 13 22-21 22T9 26Z"/><path fill="#ffc85b" d="M23 15 20 5l7 4 3-7 4 7 6-4-3 10Z"/><path d="M16 23h2m24 0h2M20 33q10 10 20 0" stroke-width="3"/>',drop+smile)
tile(fun,'Сонный пончик','#f9d5e7','#995579','<circle cx="30" cy="30" r="24" fill="#efad68"/><circle cx="30" cy="27" r="21" fill="#ff9dc7"/><circle cx="30" cy="25" r="7" fill="#f9d5e7"/><path d="m15 19 3 3m2-10 4 1m13 5 3-3" stroke="#fff" stroke-width="3"/>'+nap,cuppa+smile)
tile(fun,'Облако дел','#c9d5f8','#505e8d',cloud+smile+'<path d="M15 49l-3 6m17-6-3 6m17-6-3 6"/>',sun+smile)
tile(fun,'Летающая тарелка','#cfc9f7','#54477b','<path fill="#c8fff3" d="M12 33q1-23 18-23t18 23Z"/><g transform="translate(0 -10)">'+smile+'</g><ellipse cx="30" cy="38" rx="27" ry="9" fill="#a495ea"/><path d="M13 38h1m15 1h2m15-1h1" stroke="#fff" stroke-width="4"/><path d="M22 51l-4 5m12-5v6m8-6 4 5"/>',star)
themes.push(['Швейцария','url("./lake-16077570.jpg") center / cover no-repeat',categories[3]])
themes.push(['Зеркальная гладь','url("./lake-32123985.jpg") center / cover no-repeat',categories[3]])
themes.push(['Амазония','url("./lake-58558810.jpg") center / cover no-repeat',categories[3]])
themes.push(['Альмзе','url("./lake-75040711.jpg") center / cover no-repeat',categories[3]])
themes.push(['Остров Блед','url("./lake-123819743.jpg") center / cover no-repeat',categories[3]])
themes.push(['Озеро Луиз','url("./lake-80438340.jpg") center / cover no-repeat',categories[3]])
themes.push(['Шпуллерзе','url("./lake-44218653.jpg") center / cover no-repeat',categories[3]])
themes.push(['Лагуна То','url("./lake-28213883.jpg") center / cover no-repeat',categories[3]])
