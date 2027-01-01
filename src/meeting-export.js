import write from 'write-excel-file/universal-single-thread'
import {zipSync,unzipSync,strFromU8,strToU8} from 'fflate'
const widths=[6,36,16,22,22,22,29]
const base={alignVertical:'center',borderColor:'#CED7E4',borderStyle:'thin',wrap:true,type:String}
// Split very large teams across continuation rows, below Excel's row height limit.
export function excelRows(rows){
 const out=[]
 for(const [index,row] of rows.entries()){
   const groups=[]
   let group=[],lines=0
   function measure(s,width){return s.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/(width*.79))),0)}
   for(const name of row[6].split('\n')){
     const wrap=measure(name,widths[6])
     if(group.length&&lines+wrap>20){groups.push(group.join('\n'));group=[];lines=0}
     group.push(name);lines+=wrap
   }
   groups.push(group.join('\n'))
   groups.forEach((value,i)=>{
     const cells=[...row.slice(0,6),value]
     if(i)cells.splice(1,5,'Продолжение','','','','')
     const height=Math.min(405,Math.max(...cells.map((s,k)=>measure(s,widths[k])))*14+6)
     out.push(cells.map((text,k)=>({...base,align:k===0||k===2?'center':'left',value:text,height,
       ...(index%2?{backgroundColor:'#F3F6FB'}:{}),...(k===1?{fontWeight:'bold'}:{})})))
   })
 }
 return out
}
export async function saveExcel({title,subtitle,headers,rows}){
 const full=(value,fontSize,height)=>[{value,type:String,wrap:true,columnSpan:7,fontSize,height,fontWeight:'bold',alignVertical:'center',color:'#183765'},...Array(6).fill(null)]
 const data=[full(title,15,26),full(subtitle,10,subtitle.length>120?40:23),
   headers.map(value=>({...base,value,height:23,align:'center',fontWeight:'bold',backgroundColor:'#DFE9FF'})),...excelRows(rows)]
 const workbook=await write([{sheet:'Задачи',orientation:'landscape',columns:widths.map(width=>({width})),stickyRowsCount:3,data}],{fontFamily:'Calibri',fontSize:10}).toBlob()
 // Keep all seven columns on a single page across, any number of pages down.
 const files=unzipSync(new Uint8Array(await workbook.arrayBuffer()))
 const sheet='xl/worksheets/sheet1.xml',book='xl/workbook.xml'
 let xml=strFromU8(files[sheet])
 if(xml.includes('<sheetPr>'))xml=xml.replace('<sheetPr>','<sheetPr><pageSetUpPr fitToPage="1"/>')
 else xml=xml.replace(/<worksheet\b[^>]*>/,'$&<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>')
 files[sheet]=strToU8(xml.replace('<pageSetup ','<pageSetup fitToWidth="1" fitToHeight="0" '))
 files[book]=strToU8(strFromU8(files[book]).replace('</sheets>','</sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">Задачи!$1:$3</definedName></definedNames>'))
 const url=URL.createObjectURL(new Blob([zipSync(files,{level:1})],{type:workbook.type}))
 const link=document.createElement('a')
 link.download=('Планёрка — '+subtitle.split('   /   ')[0].slice(0,65)+' — '+new Date().toLocaleDateString('ru-RU')+'.xlsx').replace(/[\\/:*?"<>|]/g,'-')
 link.href=url;document.body.append(link);link.click();link.remove()
 setTimeout(()=>URL.revokeObjectURL(url),60000)
}
