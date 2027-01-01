const days=['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота']
const short=['Вс','Пн','Вт','Ср','Чт','Пт','Сб']
const format = new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
function unit(n,a,b,c){
  return n%100>=11&&n%100<=14?c:n%10===1?a:n%10>=2&&n%10<=4?b:c
}
export function localDay(now=new Date()){
  return Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())
}
function span(n,today,at){
  const months=(at.getUTCFullYear()-today.getUTCFullYear())*12+at.getUTCMonth()-today.getUTCMonth()
  if(months>0&&today.getUTCDate()===at.getUTCDate())
    return months===1?'Через месяц':'Через '+months+' '+unit(months,'месяц','месяца','месяцев')
  if(n%7===0)return n===7?'Через неделю':'Через '+n/7+' '+unit(n/7,'неделю','недели','недель')
  return 'Через '+n+' '+unit(n,'день','дня','дней')
}
// The due date is the single source of truth on every replica. Deferral
// keeps the workflow status, participants and section dates unchanged.
export function deferred(t){return !t.due&&t.status!=='done'&&!t.archived}
export function deadline(t,day=localDay()){
  if(!t.due)return {tone:deferred(t)?'deferred':'none',date:'Без срока',hint:deferred(t)?'Отложено':''}
  const at=new Date(t.due+'T00:00:00Z'),n=(at-day)/86400000
  const closed=t.status==='done'||t.archived
  const hint=closed?'':n<0?'Просрочено на '+(-n)+' '+unit(-n,'день','дня','дней'):
    n===0?'Сегодня':n===1?'Завтра':span(n,new Date(day),at)
  return {date:format.format(at).replace(/\s*г\.$/,''),weekday:days[at.getUTCDay()],short:short[at.getUTCDay()],
    tone:closed?'none':n<0?'late':n===0?'today':n<3?'urgent':n<=7?'week':'later',hint}
}
export function byDue(a,b,dir=1){
  const closed=t=>Number(t.status==='done'||!!t.archived)
  return closed(a)-closed(b)||Number(!a.due)-Number(!b.due)||
    (a.due&&b.due&&a.due!==b.due?(a.due<b.due?-dir:dir):0)
}
