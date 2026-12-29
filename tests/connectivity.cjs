const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const url=process.env.URL||'http://127.0.0.1:3315/'
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']})
 const errors=[]
 const p=await b.newPage({viewport:{width:1024,height:700}})
 p.on('pageerror',err=>errors.push(err))
 p.setDefaultTimeout(11000)
 try{
  await p.addInitScript(()=>{
   let n=0,visible=true
   window.orbit={
    status:async()=>({connected:true,mode:'client',ip:'192.168.1.3'}),
    call:async(action,payload)=>{
     if(action==='state'&&++n===1){
      await new Promise(resolve=>setTimeout(resolve,7900))
      throw Error('Нет связи с сервером')
     }
     if(action==='tasks.get'&&!visible)window.hiddenRead=true
     return (await (await fetch('/rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,payload,token:'1'})})).json()).data
    },
    onVisibility:cb=>{
     const listen=e=>{visible=e.detail;cb(visible)}
     addEventListener('simulate',listen)
     return ()=>removeEventListener('simulate',listen)
    }
   }
  })
  await p.goto(url)
  await p.getByText('Нет подключения').waitFor()
  await p.getByText('Повторить подключение').click()
  await p.getByText('122.26',{exact:false}).first().waitFor()
  await p.screenshot({path:'../scratch/small-tasks.png'})
  await p.getByText('122.26',{exact:false}).first().click()
  await p.locator('.tk-chathead').waitFor()
  await p.screenshot({path:'../scratch/small-card.png'})
  await p.evaluate(()=>dispatchEvent(new CustomEvent('simulate',{detail:false})))
  await p.waitForTimeout(3300)
  assert.equal(await p.evaluate(()=>!!window.hiddenRead),false)
  await p.evaluate(()=>dispatchEvent(new CustomEvent('simulate',{detail:true})))
  await p.waitForTimeout(500)
  assert.deepEqual(errors,[])
  console.log('PASS: offline recovery after timeout, small-screen task, no new read receipts while in tray')
 }finally{await b.close()}
})()
