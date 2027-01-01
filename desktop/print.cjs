'use strict'
const {BrowserWindow,dialog}=require('electron')
const {saveUnique}=require('./storage.cjs')
let printing=false
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function render({title,subtitle,headers,rows,total}){
  if(![4,5].includes(headers.length)||rows.length>31||!rows.every(r=>r.length===headers.length))
    throw Error('Проверьте данные отчёта')
  const row=(items,tag)=>'<tr>'+items.map(x=>'<'+tag+'>'+escape(x)+'</'+tag+'>').join('')+'</tr>'
  const time=headers.length===5
  return `<!doctype html><html lang="ru"><meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';font-src data:">
  <title>ЭкоВодПроект — отчёт</title><style>
  @page{size:A4 ${time?'landscape':'portrait'};margin:12mm}
  body{margin:0;color:black;font:${time?9:10}pt 'Inter Variable',sans-serif}
  h1,p{text-align:center;margin:0 0 6pt}h1{font-size:16pt}p{font-size:12pt}
  table{width:100%;border-collapse:collapse;table-layout:fixed}
  th,td{border:.5pt solid black;white-space:pre-wrap;overflow-wrap:anywhere;padding:3pt;text-align:center}
  tr{break-inside:avoid}thead{display:table-header-group}
  ${time?'th:last-child{width:35%}':'thead th:nth-child(3){width:53%}td:nth-child(3){text-align:left}'}
  </style><body><h1>${escape(title)}</h1><p>${escape(subtitle)}</p>
  <table><thead>${row(headers,'th')}</thead><tbody>${rows.map(r=>row(r,'td')).join('')}
  <tr><th colspan="${headers.length-1}">Итого рабочего времени</th><th>${escape(total)}</th></tr></tbody></table></body></html>`
}
async function printReport(parent,sheet,pdf){
  if(printing)throw Error('Печать уже запущена')
  const meeting=sheet.kind==='meeting'
  const html=meeting?require('./meeting.cjs')(sheet):render(sheet)
  if(html.length>(meeting?12*1024*1024:550000))throw Error('Отчёт слишком большой')
  const dialogWindow=new BrowserWindow({parent,show:false,width:1050,height:800,
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,devTools:false}})
  printing=true
  let timer
  try{
    const wc=dialogWindow.webContents
    wc.setWindowOpenHandler(()=>({action:'deny'}))
    if(meeting){
      // Keep user text out of URLs. Only escaped HTML produced here is inserted.
      await wc.loadURL('about:blank')
      await wc.executeJavaScript('document.open();document.write('+JSON.stringify(html)+');document.close()')
    }else await dialogWindow.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html))
    const fonts=await require('node:fs/promises').readFile(require('node:path').join(__dirname,'report-font.css'),'utf8')
    await wc.insertCSS(fonts)
    await wc.executeJavaScript('document.documentElement.offsetWidth')
    await wc.executeJavaScript('document.fonts.ready.then(()=>document.querySelector("table").offsetHeight)')
    const landscape=meeting||sheet.headers.length===5
    if(pdf){
      const choice=await dialog.showSaveDialog(parent,{title:'Сохранить отчёт',defaultPath:meeting?'Планёрка.pdf':'ЭкоВодПроект — отчёт.pdf',filters:[{name:'PDF',extensions:['pdf']}]})
      if(choice.canceled)return
      const bytes=await wc.printToPDF({pageSize:'A4',landscape,preferCSSPageSize:true,printBackground:true})
      return require('node:path').basename(await saveUnique(choice.filePath,bytes))
    }
    await new Promise((ok,fail)=>{
      timer=setTimeout(()=>fail(Error('Нет ответа от принтера. Проверьте очередь печати или сохраните PDF.')),120000)
      wc.print({silent:false,printBackground:true,landscape,pageSize:'A4'},(success,reason)=>{
        if(success||/cancel/i.test(reason))ok()
        else fail(Error('Не удалось напечатать отчёт. Проверьте принтер или сохраните PDF. '+(reason||'')))
      })
    })
  }finally{
    clearTimeout(timer)
    if(!dialogWindow.isDestroyed())dialogWindow.destroy()
    printing=false
  }
}
module.exports={printReport}
