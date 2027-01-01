// Isolated preview only. Never used by the desktop server.
const http=require('node:http'), fs=require('node:fs'),path=require('node:path')
const {createServer,readJSON}=require('./server/index.cjs')
const today=new Date()
const day=(offset,h=17,m=0)=>new Date(today.getFullYear(),today.getMonth(),today.getDate()+offset,h,m)
const iso=(d,h)=>day(d,h).toISOString()
const key=d=>[d.getFullYear(),... [d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0'))].join('-')
async function seed({db,actions}){
 const sql=s=>db.prepare(s)
 if(sql('SELECT id FROM users WHERE id=1').get())return
 db.exec('BEGIN')
 try{
 for (const name of ['Руководство','Проектный отдел','Лаборатория','Отдел экологии','Сметный отдел'])sql('INSERT INTO departments(name) VALUES(?)').run(name)
 const users=[
 ['Алексей Орлов','Директор',1,41],
 ['Марина Белова','Инженер-лаборант',3,2],
 ['Сергей Волков','Главный инженер проекта',2,14],
 ['Ольга Соколова','Эколог',4,0],
 ['Андрей Морозов','Инженер-конструктор',2,25],
 ['Анна Лебедева','Инженер-сметчик',5,9],
 ['Илья Никитин','Архитектор',2,30],
 ['Елена Петрова','Руководитель лаборатории',3,-3],
 ['Павел Власов','Инженер-проектировщик',2,5],
 ['Наталья Громова','Специалист по экологии',4,12]
 ]
 const examples=['Подготовка исходных данных для проектирования.','Выезд на отбор проб промышленных выбросов в г. Борисове.','Расчёты измерений по объектам в Узде и Березино.','Обработка результатов измерений и выписка актов.','Заполнение журнала поверки оборудования.','Подготовка документов для подачи на экспертизу.','Сверка плана участка с кадастровой картой.','Отбор проб атмосферного воздуха. Оформление протоколов.']
 users.forEach(([name,position,dept,offset],i)=>{
  const id=i+1
  sql('INSERT INTO users(id,name,role,status,departmentId,position,birthday,started,createdAt,archivedAt) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,name,i?'employee':'admin',i===9?'archived':'active',dept,position,String(1984+i)+'-'+key(day(offset)).slice(5),key(day(-400+i*9)),+day(-400+i*9),i===9?+day(-5):null)
  for(let n=-75;n<(i===9?-5:0);n++){
   if([0,6].includes(day(n).getDay()))continue
   const j=Math.abs(n+i)
   const line=i===0?'Планирование работ по объектам и проверка сроков.':examples[j%examples.length]
   sql('INSERT INTO report_entries(userId,day,body,updatedAt) VALUES(?,?,?,?)').run(id,key(day(n)),line,+day(n))
   for(const [a,b] of [[day(n,8,50+j%19),day(n,13)],[day(n,14),day(n,17,45+j%31)]])sql('INSERT INTO work_spans(userId,started,ended) VALUES(?,?,?)').run(id,+a,+b)
  }
 })
 for(const [id,assign,scope] of [[3,false,'all'],[8,true,'department']]){
  sql('UPDATE users SET access=? WHERE id=?').run(JSON.stringify({invite:true,createTasks:true,manageRights:false,assign,scope}),id)
 }
 const user=id=>sql('SELECT * FROM users WHERE id=?').get(id)
 const tasks=[
  ['122.26 Возведение АБЗ Костюковичи',3,5,4,3,['Генеральный план','Конструктивные решения','Электроснабжение','Сметная документация','Экология']],
  ['Реконструкция цеха в Борисове',7,7,0,2,['Обмеры','Фасады','Планировочные решения','Согласование']],
  ['Замеры выбросов на производстве',2,2,-2,1,['Подготовка приборов','Отбор проб','Протокол измерений']],
  ['Смета на строительство склада',6,6,6,0,['Проверка объёмов','Расчёт стоимости']],
  ['Экологический паспорт предприятия',4,4,1,2,['Инвентаризация','Расчёт выбросов','Оформление паспорта']],
  ['Проект вентиляции лаборатории',9,9,10,1,['Схема','Расчёт воздухообмена','Спецификация','Чертежи']],
  ['Согласование генплана в Минске',1,7,3,0,['Подготовка схемы','Передача заказчику','Проверка замечаний']],
  ['Анализ проб атмосферного воздуха',8,2,-1,3,['Отбор проб','Измерения','Отчёт']],
  ['Модернизация котельной',5,5,11,1,['Пояснительная записка','Раздел КЖ','Рабочая документация']],
  ['Обследование здания мастерской',3,9,-3,2,['Осмотр','Заключение']]
 ]
 for(const [title,responsibleId,executorId,due,done,items] of [...tasks].reverse()){
  const main=title.startsWith('122')
  const t=actions['tasks.save'](user(1),{title,responsibleId,executorId,creatorId:1,start:iso(-20,9),due:iso(due),description:main?'Проверить проектные решения и передать заказчику комплект документации для экспертизы.':'Подготовить комплект документации. Согласовать результат с руководителем проекта.',coexecutors:main?[7,6,4]:[],observers:[8].filter(id=>id!==responsibleId),sections:items.map((title,i)=>({title,assigneeId:main?[7,5,3,6,4][i]:executorId,due:iso(due-items.length+1+i),done:i<done})),status:done===items.length?'done':done?'active':'new'})
  if(main){
   for(const [id,text] of [[1,'Коллеги, как продвигается работа по объекту?'],[3,'Генплан согласован. По конструкциям и электроснабжению замечания сняли.'],[1,'Отлично, тогда можно передавать на расчёт сметы.'],[6,'Приняла в работу. Сверю объёмы и отправлю расчёт завтра.']])actions['tasks.send'](user(id),{id:t.id,text})
  }else if(done===2)actions['tasks.send'](user(executorId),{id:t.id,text:'Первые два раздела готовы.'})
 }
 db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
}
async function run(){
 const app=await createServer({dir:process.env.DEMO_DIR||path.join(__dirname,'.demo'),demo:true})
 await seed(app)
 const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.png':'image/png','.gif':'image/gif','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2'}
 http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  try{
   if(req.method==='POST'&&req.url==='/rpc'){
    res.setHeader('Content-Type','application/json; charset=utf-8')
    try{
     if(!req.headers['content-type']?.startsWith('application/json'))throw Error('Недопустимый формат')
     const {action,payload,token}=await readJSON(req)
     if(['logout','join'].includes(action))throw Error('Недоступно в демоверсии')
     const data=await app.local(action,payload,token)
     res.end(JSON.stringify({data}))
    }catch(e){res.end(JSON.stringify({error:e.message}))}
    return
   }
   const url=req.url.split('?')[0]
   const file=url==='/'?'index.html':url.slice(1)
   if(!/^(assets\/)?[a-zA-Z0-9._-]+$/.test(file)||!types[path.extname(file)])throw Error()
   const data=fs.readFileSync(path.join(__dirname,'dist',file))
   res.setHeader('Content-Type',types[path.extname(file)])
   res.end(data)
  }catch{res.writeHead(404).end()}
 }).listen(Number(process.env.PORT)||3000,'0.0.0.0',()=>console.log('Демоверсия запущена'))
}
if(require.main===module)run()
module.exports={seed}
