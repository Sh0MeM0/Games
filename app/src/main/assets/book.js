"use strict";
const app=document.getElementById("app"), msg=document.getElementById("status");
const key="polka.library.v1", byId=new Map(TALES.map(s=>[s.id,s]));
const ordered=TALES.slice().sort((a,b)=>a.n-b.n||WORLD_KEYS.indexOf(a.w)-WORLD_KEYS.indexOf(b.w));
const icon='<i class="icon mark" aria-hidden="true"></i>', arrow='<span class="arr" aria-hidden="true">→</span>';
const sizes=[18,21,24,27];
let database=readState(), view="home", active=null, origin="home", shelfTab="reading";
let world="", genre="", query="", limit=18, homeY=0, toastTimer, saveFailed=false;
function readState() {
  let raw="";
  try {raw=window.ShelfStorage?window.ShelfStorage.read():localStorage.getItem(key);} catch(e) {}
  let obj={}; try {obj=JSON.parse(raw)||{};} catch(e) {}
  const clean={v:2,fav:{},books:{},size:[0,1,2,3].includes(obj.size)?obj.size:1,last:obj.v===2&&byId.has(obj.last)?obj.last:null,open:obj.v===2&&!!obj.open};
  for(const s of TALES) {
    if(obj.fav && obj.fav[s.id]===true) clean.fav[s.id]=true;
    const saved=obj.v===2 && obj.books && obj.books[s.id];
    if(!saved || !Array.isArray(saved.path) || saved.path.length>5 || saved.path.some(n=>![0,1,2].includes(n)))continue;
    clean.books[s.id]={path:saved.path,post:saved.path.length===5&&[0,1,2].includes(saved.post)?saved.post:null,
      ends:Array.isArray(saved.ends)?[...new Set(saved.ends.filter(n=>Number.isInteger(n)&&n>=0&&n<18))]:[],at:Number(saved.at)||0};
  }
  return clean;
}
function persist() {
  try {
    const raw=JSON.stringify(database);
    if(window.ShelfStorage) window.ShelfStorage.write(raw); else localStorage.setItem(key,raw);
  } catch(e) {if(!saveFailed){saveFailed=true;toast("Сохранение на устройстве недоступно");}}
}
function esc(s){return String(s).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
function toast(text){clearTimeout(toastTimer);msg.textContent=text;toastTimer=setTimeout(()=>{msg.textContent="";},1750);}
function num(n){const k=n%100;return n+" "+(k>=11&&k<=14?"сказок":n%10===1?"сказка":n%10>=2&&n%10<=4?"сказки":"сказок");}
function book(id){return database.books[id]||(database.books[id]={path:[],post:null,ends:[],at:Date.now()});}
function scrollTopNow(){window.scrollTo({top:0,behavior:"instant"});}
function focusHeading(selector){const el=app.querySelector(selector);if(el){el.tabIndex=-1;try{el.focus({preventScroll:true});}catch(e){}}}
function navState(){document.getElementById("nav-home").setAttribute("aria-current",view==="home"?"page":"false");document.getElementById("nav-shelf").setAttribute("aria-current",view==="shelf"?"page":"false");}
function navHash(){return view==="reader"?"#read/"+active.id:view==="shelf"?"#shelf":"#library";}
function setLocation(push){try{history[push?"pushState":"replaceState"]({},"",navHash());}catch(e){}}
function coverUrl(worldKey){return "img/"+worldKey+".webp";}
function imageTag(s,cls=""){return '<img class="'+cls+'" src="'+coverUrl(s.w)+'" alt="" loading="lazy">';}
function storyCard(s){
  const progress=database.books[s.id],star=!!database.fav[s.id];
  const info=progress?(progress.ends.length?"Финалы "+progress.ends.length+" из 18":"Страница "+(progress.path.length+1)+" из 6"):"6 страниц";
  return '<article class="card"><button class="card-open" type="button" data-do="read" data-id="'+s.id+'">'+imageTag(s)+'<span><span class="meta">'+esc(s.genre)+'</span><strong>'+esc(s.title)+'</strong><small>'+esc(WORLDS[s.w].short)+' · '+info+'</small></span></button><button type="button" class="fav" data-do="fav" data-id="'+s.id+'" aria-label="'+(star?"Убрать из закладок":"В закладки")+' — '+esc(s.title)+'" aria-pressed="'+star+'">'+icon+'</button></article>';
}
function chooseOpt(value,label,current){return '<option value="'+esc(value)+'"'+(value===current?' selected':'')+'>'+esc(label)+'</option>';}
function showHome(push=false,restoreScroll=false){
  view="home";active=null;database.open=false;persist();navState();setLocation(push);
  const recent=database.last&&database.books[database.last], resume=recent&&recent.post===null;
  const s=resume?byId.get(database.last):byId.get("muni-01");
  const tag=resume?'Продолжить чтение':'Сказка с обложки';
  app.innerHTML='<section class="hero"><div class="hero-art"><img src="'+coverUrl(s.w)+'" alt=""></div><div class="hero-copy"><div class="eyebrow"><span aria-hidden="true">✦</span>'+tag+'</div><h1>'+esc(s.title)+'</h1><p>'+esc(resume?'Страница '+(recent.path.length+1)+' из 6 · '+WORLDS[s.w].name:s.hook)+'</p><button class="cta" type="button" data-do="read" data-id="'+s.id+'">'+(resume?'Продолжить':'Читать сказку')+arrow+'</button></div></section>'+
  '<section aria-labelledby="world-title"><div class="section-title"><h2 id="world-title">Миры сказок</h2><span class="count">По 50 историй</span></div><div class="world-grid">'+WORLD_KEYS.map(k=>'<button class="world" type="button" data-do="world" data-id="'+k+'" aria-pressed="'+(world===k)+'"><img loading="lazy" src="'+coverUrl(k)+'" alt=""><strong>'+WORLDS[k].name+'</strong></button>').join("")+'</div></section>'+
  '<section id="catalogue" class="catalogue"><div class="section-title"><h2>Все сказки</h2><span class="count" id="matches" aria-live="polite"></span></div><div class="tools"><label class="search-wrap"><i aria-hidden="true" class="glass"></i><input id="query" type="search" aria-label="Найти сказку или героя" placeholder="Найти сказку или героя" value="'+esc(query)+'"></label><select id="world" aria-label="Мир">'+chooseOpt("","Все миры",world)+WORLD_KEYS.map(k=>chooseOpt(k,WORLDS[k].name,world)).join("")+'</select><select id="genre" aria-label="Жанр">'+chooseOpt("","Все жанры",genre)+GENRES.map(g=>chooseOpt(g,g,genre)).join("")+'</select><button type="button" data-do="clear" id="clear-filter">Сбросить</button></div><div id="results"></div></section>';
  updateCatalogue();if(restoreScroll)requestAnimationFrame(()=>window.scrollTo({top:homeY,behavior:"instant"}));else scrollTopNow();
}
function normalize(s){return s.toLocaleLowerCase("ru").replace(/ё/g,"е");}
function matches(s){
  if(world&&world!==s.w||genre&&genre!==s.genre)return false;
  const q=normalize(query.trim());
  const alias=s.w==="pop"?"hantrix huntrix huntr/x хантрикс охотницы на демонов кей поп руми мира зои":s.w==="moon"?"проксима proxima планета":s.w==="clinic"?"animal hospital аномалия чудики беллык":s.w==="sea"?"червь под водой не плавайте червяк":s.w==="tower"?"червь червяк безопасная зона":"кот муни";
  return !q||normalize(s.title+" "+WORLDS[s.w].name+" "+s.hook+" "+alias).includes(q);
}
function updateCatalogue(){
  const found=ordered.filter(matches);
  document.getElementById("matches").textContent=num(found.length);
  document.getElementById("clear-filter").hidden=!(query||genre||world);
  app.querySelectorAll(".world").forEach(el=>el.setAttribute("aria-pressed",el.dataset.id===world));
  document.getElementById("results").innerHTML=found.length?'<div class="cards">'+found.slice(0,limit).map(storyCard).join("")+'</div>'+(found.length>limit?'<button class="more" data-do="more" type="button">Показать ещё сказки</button>':''):'<p class="empty">Сказок с такими условиями пока нет. Попробуй другое слово или сбрось фильтры.</p>';
}
function showShelf(push=false){
  view="shelf";active=null;database.open=false;persist();navState();setLocation(push);
  const tabs=[["reading","Начатые"],["fav","Закладки"],["finished","Прочитанные"]];
  const found=ordered.filter(s=>shelfTab==="fav"?database.fav[s.id]:shelfTab==="reading"?database.books[s.id]&&database.books[s.id].post===null:database.books[s.id]&&database.books[s.id].ends.length>0).sort((a,b)=>((database.books[b.id]||{}).at||0)-((database.books[a.id]||{}).at||0));
  const empty=shelfTab==="fav"?"Нажми на закладку рядом с названием сказки, и она появится здесь.":shelfTab==="reading"?"Здесь появятся сказки, которые ты начнёшь читать.":"Здесь появятся сказки с открытым финалом.";
  app.innerHTML='<section class="shelf-head"><h1>Моя полка</h1><div class="shelf-tabs">'+tabs.map(([k,t])=>'<button class="shelf-tab" type="button" data-do="tab" data-id="'+k+'" aria-pressed="'+(k===shelfTab)+'">'+t+'</button>').join("")+'</div></section>'+(found.length?'<div class="cards">'+found.map(storyCard).join("")+'</div>':'<p class="empty">'+empty+'</p><button class="quiet" type="button" data-do="home">В библиотеку</button>');
  scrollTopNow();
}
function openStory(id,push){
  const s=byId.get(id);if(!s)return;
  if(view!=="reader"){origin=view;if(view==="home")homeY=window.scrollY;}
  active=s;view="reader";database.last=s.id;database.open=true;book(id).at=Date.now();persist();navState();setLocation(push);
  renderPage();scrollTopNow();focusHeading(".read-head h1");
}
function renderPage(){
  const s=active, st=book(s.id), n=st.path.length, end=n===5, node=readPage(s,st.path);
  const fav=!!database.fav[s.id];
  const done=st.post!==null;
  const title=node.title;
  app.style.setProperty("--read-size",sizes[database.size]+"px");
  const opts='<div class="options"><h3>'+(end?'Какой след оставить в сказке?':'Что произойдёт дальше?')+'</h3>'+node.choices.map((t,i)=>'<button type="button" class="option" data-do="pick" data-val="'+i+'"><span>'+esc(t)+'</span>'+arrow+'</button>').join("")+'</div>';
  const ending=done?'<section class="ending" role="region" aria-label="Эпилог"><div class="eyebrow">Эпилог</div><h3>'+esc(node.choices[st.post])+'</h3><p>'+esc(epilogue(s,st.path,st.post))+'</p></section>':'';
  app.innerHTML='<div class="reader"><div class="read-tools"><button class="quiet" data-do="leave" type="button">← '+(origin==="shelf"?"Моя полка":"Библиотека")+'</button><div class="tool-actions"><button title="Размер текста" aria-label="Изменить размер текста, сейчас '+sizes[database.size]+'" class="quiet square textsize" data-do="size" type="button">Аа</button><button class="quiet square" data-do="fav" data-id="'+s.id+'" type="button" aria-pressed="'+fav+'" aria-label="'+(fav?'Убрать из закладок':'Добавить в закладки')+'">'+icon+'</button></div></div>'+
  '<article class="reader-card"><div class="read-head">'+imageTag(s)+'<div><div class="eyebrow">'+esc(WORLDS[s.w].name)+'</div><h1>'+esc(s.title)+'</h1><p>'+esc(s.genre)+' · '+(end?'Финал '+(endingNumber(st.path)+1)+' · Открыто '+st.ends.length+' из 18':'6 страниц')+'</p></div></div><div class="read-body"><div class="page-track"><span class="ticks" aria-hidden="true">'+Array.from({length:6},(_,i)=>'<i class="tick'+(i<=n?' on':'')+'"></i>').join('')+'</span><span>Страница '+(n+1)+' из 6</span></div><h2>'+esc(title)+'</h2><div class="prose">'+node.paragraphs.map(p=>'<p>'+esc(p)+'</p>').join("")+'</div>'+(done?ending:opts)+'</div></article><div class="reader-bottom">'+(n>0||done?'<button class="quiet" data-do="previous" type="button">← '+(done?'Сменить эпилог':'К прошлому выбору')+'</button>':'<span></span>')+(end?'<div class="end-actions"><button type="button" class="quiet" data-do="restart">С начала</button><button class="quiet" data-do="leave" type="button">К сказкам →</button></div>':'')+'</div></div>';
}
function selectMove(i){
  if(view!=="reader"||![0,1,2].includes(i))return;
  const st=book(active.id);
  if(st.post!==null)return;
  if(st.path.length===5){st.post=i;}else{st.path.push(i);if(st.path.length===5){const ending=endingNumber(st.path);if(!st.ends.includes(ending))st.ends.push(ending);}}
  st.at=Date.now();persist();renderPage();
  if(st.post===null){scrollTopNow();focusHeading(".read-body h2");}else{app.querySelector(".ending").scrollIntoView({block:"center"});focusHeading(".ending h3");}
}
function previous(){
  const st=book(active.id);
  if(st.post!==null)st.post=null;else if(st.path.length)st.path.pop();else return false;
  st.at=Date.now();persist();renderPage();app.querySelector(".options").scrollIntoView({block:"start"});focusHeading(".options h3");return true;
}
function leave(){if(origin==="shelf")showShelf(false);else showHome(false,true);}
function favorite(id){
  if(!byId.has(id))return;
  if(database.fav[id])delete database.fav[id];else database.fav[id]=true;
  persist();toast(database.fav[id]?"Сказка в закладках":"Закладка снята");
  if(view==="reader")renderPage();else if(view==="home")updateCatalogue();else showShelf(false);
}
document.addEventListener("click",event=>{
  const b=event.target.closest("[data-do]");if(!b)return;
  const op=b.dataset.do,id=b.dataset.id;
  if(op==="home")showHome(view!=="home");
  else if(op==="shelf")showShelf(view!=="shelf");
  else if(op==="read")openStory(id,true);
  else if(op==="fav")favorite(id);
  else if(op==="world"){world=world===id?"":id;limit=18;document.getElementById("world").value=world;updateCatalogue();document.getElementById("catalogue").scrollIntoView();}
  else if(op==="clear"){query="";world="";genre="";limit=18;document.getElementById("query").value="";document.getElementById("world").value="";document.getElementById("genre").value="";updateCatalogue();}
  else if(op==="more"){limit+=24;updateCatalogue();}
  else if(op==="tab"){shelfTab=id;showShelf(false);}
  else if(op==="size"){database.size=(database.size+1)%sizes.length;persist();renderPage();toast("Размер текста "+sizes[database.size]);}
  else if(op==="pick")selectMove(Number(b.dataset.val));
  else if(op==="previous")previous();
  else if(op==="restart"){const st=book(active.id);st.path=[];st.post=null;st.at=Date.now();persist();renderPage();scrollTopNow();focusHeading(".read-body h2");}
  else if(op==="leave")leave();
});
document.addEventListener("input",e=>{if(e.target.id==="query"){query=e.target.value;limit=18;updateCatalogue();}});
document.addEventListener("change",e=>{if(e.target.id==="genre"||e.target.id==="world"){if(e.target.id==="genre")genre=e.target.value;else world=e.target.value;limit=18;updateCatalogue();}});
window.bookBack=function(){
  if(view==="reader"){if(!previous())leave();return true;}
  if(view==="shelf"){showHome(false,true);return true;}
  return false;
};
function restoreRoute(initial){
  const fragment=location.hash;
  if(fragment==="#shelf")showShelf(false);
  else if(fragment.startsWith("#read/")&&byId.has(fragment.slice(6)))openStory(fragment.slice(6),false);
  else if(initial&&(fragment==="#restore"||fragment==="")&&database.open&&database.last)openStory(database.last,false);
  else showHome(false);
}
window.addEventListener("popstate",()=>restoreRoute(false));
restoreRoute(true);
