'use strict'
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
module.exports=function meeting({title,subtitle,headers,rows}){
 if(![title,subtitle].every(s=>typeof s==='string'&&s.length<1000)||!Array.isArray(rows)||!Array.isArray(headers)||headers.length!==7||
    !headers.every(s=>typeof s==='string'&&s.length<80)||rows.length>30000)throw Error('Проверьте данные для печати')
 const parts=[]
 for(const r of rows){
   if(!Array.isArray(r)||r.length!==7||!r.every(s=>typeof s==='string'&&s.length<=50000))throw Error('Проверьте строку для печати')
   const names=r[6].split('\n')
   let offset=0
   while(offset<names.length){
     const chunk=[]
     let lines=0
     do{
       const name=names[offset++]
       lines+=Math.max(1,Math.ceil(name.length/20));chunk.push(name)
     }while(offset<names.length&&lines<21)
     const cells=offset===chunk.length?r.slice(0,6):[r[0],'Продолжение','','','','']
     parts.push('<tr>'+[...cells,chunk.join('\n')].map(t=>'<td>'+escape(t)+'</td>').join('')+'</tr>')
   }
 }
 return '<!doctype html><html lang="ru"><meta charset="utf-8">'+
   '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';font-src data:">'+
   '<title>Планёрка</title><style>@page{size:A4 landscape;margin:10mm 9mm}'+
   'body{font:9pt/1.26 "Inter Variable",Arial,sans-serif;color:#142948;margin:0}'+
   'h1{font-size:14pt;margin:0 0 2pt}p{margin:0 0 7pt;overflow-wrap:anywhere}table{table-layout:fixed;border-collapse:collapse;width:100%}'+
   'th,td{border:.5pt solid #8698af;white-space:pre-line;overflow-wrap:anywhere;padding:3.3pt 4pt;vertical-align:middle;text-align:left}'+
   'thead{display:table-header-group}th{background:#e2ebfb;font-weight:650}th,td:nth-child(2){font-weight:600}tr{break-inside:avoid}'+
   'td:first-child,td:nth-child(3){text-align:center;font-variant-numeric:tabular-nums}tbody tr:nth-child(even){background:#f5f8fc}'+
   '</style><body><h1>'+escape(title)+'</h1><p>'+escape(subtitle)+'</p><table><colgroup>'+
   [4,23,11,14,14,14,20].map(n=>'<col style="width:'+n+'%">').join('')+'</colgroup><thead><tr>'+
   headers.map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+parts.join('')+'</tbody></table></body></html>'
}
