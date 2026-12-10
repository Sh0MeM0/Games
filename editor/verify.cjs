/* Compare every reachable path in Android's precompiled graph with the web reader. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const assets = path.resolve(__dirname, '../app/src/main/assets');
for (const name of ['library.js','story.js']) vm.runInThisContext(fs.readFileSync(path.join(assets,name),'utf8'));
const errors = [], titles = new Set(), outcomes = new Set();
const byPage = Array.from({length:6},()=>({min:Infinity,max:0,words:0,count:0}));
let endings = 0, epilogues = 0, states = 0;
const note = (ok, message) => {if (!ok && errors.length < 20) errors.push(message);};
assert.equal(TALES.length,300);
for (const w of WORLD_KEYS) assert.equal(TALES.filter(s=>s.w===w).length,50);
for (const s of TALES) {
  assert(!titles.has(s.title)); titles.add(s.title);
  assert.equal(new Set(s.routes.map(r=>r.scene)).size,3);
  assert.equal(new Set(s.routes.map(r=>r.finish)).size,3);
  for(const r of s.routes){assert(!outcomes.has(r.finish),s.id);outcomes.add(r.finish);}
  const graph=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(assets,'pages',s.id+'.gz'))));
  assert.equal(graph.nodes.length,364);
  const discovered=new Set();
  function visit(trail, index) {
    const page=readPage(s,trail), depth=trail.length;
    const prose=page.paragraphs.join(' ');
    assert.equal(page.paragraphs.length,3);
    const count=(prose.match(/[.!?…]+(?=[»”"]?(?:\s|$))/gu)||[]).length;
    const words=(prose.match(/[А-Яа-яЁё]+(?:[-‑][А-Яа-яЁё]+)*/gu)||[]).length;
    const stat=byPage[depth]; stat.min=Math.min(stat.min,count); stat.max=Math.max(stat.max,count);stat.words+=words;stat.count++; states++;
    note(count>=4 && count<=6,s.id+' ['+trail+'] '+count+' предложений');
    note(!/[{}@]|undefined/.test(prose+page.choices.join(' ')),s.id+' пропуск в тексте');
    assert.equal(page.choices.length,3);assert.equal(new Set(page.choices).size,3,s.id+' '+trail);
    const actual=graph.nodes[index].map(i=>graph.texts[i]);
    const expected=[page.title,...page.paragraphs,...page.choices];
    if(depth===5){
      const three=page.choices.map((_,i)=>epilogue(s,trail,i));
      assert.equal(new Set(three).size,3);
      assert(prose.includes(s.routes[trail[0]].finish));
      expected.push(...three); discovered.add(endingNumber(trail)); endings++;epilogues+=3;
    }else{
      const children=page.choices.map((_,i)=>trail.concat(i));
      assert.equal(new Set(children.map(t=>readPage(s,t).paragraphs.join(' '))).size,3,s.id+' следствие выбора '+trail);
      for(let i=0;i<3;i++)visit(children[i],3*index+1+i);
    }
    assert.deepEqual(actual,expected,s.id+' разница Web/Android');
  }
  visit([],0);
  assert.equal(discovered.size,18,s.id+' доступность финалов');
  // Keep the entire suffix fixed. Switching the first choice must replace the
  // following scenes, action menus and concrete story outcome on every route.
  for(let n=1;n<=5;n++){
    const paths=[0,1,2].map(first=>[first,...Array(n-1).fill(1)]);
    assert.equal(new Set(paths.map(p=>readPage(s,p).paragraphs.join(' '))).size,3,s.id+' независимость маршрутов');
    assert.equal(new Set(paths.map(p=>readPage(s,p).choices.join('|'))).size,3,s.id+' действия разных маршрутов');
  }
  for(const first of [0,1,2]){
    const earned=[first,1,0,2], unearned=[first,1,2,2];
    assert.notEqual(readPage(s,earned).choices[0],readPage(s,unearned).choices[0],s.id+' доступность приёма');
    assert.notEqual(endingNumber(earned.concat(0)),endingNumber(unearned.concat(0)),s.id);
  }
}
console.log(JSON.stringify({stories:TALES.length,originalRouteOutcomes:outcomes.size,states,fullPaths:endings,epilogueTransitions:epilogues,byPage:byPage.map(x=>({min:x.min,max:x.max,meanWords:+(x.words/x.count).toFixed(1)})),errors},null,2));
if(errors.length)process.exitCode=1;
