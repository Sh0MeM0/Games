/* Run with Node.js. Walk every reachable page, including every final choice. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const assets = path.resolve(__dirname, '../app/src/main/assets');
for (const name of ['library.js', 'story.js'])
  vm.runInThisContext(fs.readFileSync(path.join(assets, name), 'utf8'), {filename:name});
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const titles = new Set(), hooks = new Set(), endings = new Set(), finalOptions = new Set(), owners = new Map(), forks=new Map();
let pages = 0, paths = 0, posts = 0, min = Infinity, max = 0;
const lengths = Array.from({length:6},()=>[Infinity,0]);
const errors=[];
let nativeGraph;
function check(ok, label) { if (!ok && errors.length<30) errors.push(label); }
function walk(s, trail) {
  const page = readPage(s, trail);
  const prose = page.paragraphs.join(' ');
  const nodeIndex=trail.reduce((node,move)=>3*node+1+move,0);
  const record=nativeGraph.nodes[nodeIndex].map(i=>nativeGraph.texts[i]);
  const expected=[page.title,...page.paragraphs,...page.choices];
  if(trail.length===5)for(let i=0;i<3;i++)expected.push(epilogue(s,trail,i));
  assert.deepEqual(record,expected,s.id+' native graph mismatch');
  const count = (prose.match(/[.!?…]+(?=[»”"]?(?:\s|$))/gu)||[]).length;
  min = Math.min(min, count); max = Math.max(max, count); pages++;
  const span=lengths[trail.length]; span[0]=Math.min(span[0],count); span[1]=Math.max(span[1],count);
  check(count>=10, s.id+' at '+trail+' has '+count+' sentences');
  check(page.choices.length===3&&new Set(page.choices).size===3, s.id+' invalid choices');
  check(!/[{}@]|undefined|\bnull\b/.test(prose + page.choices.join(' ')),s.id+' unresolved field');
  const hash=digest(prose);
  check(!owners.has(hash)||owners.get(hash)===s.id, s.id+' text repeats '+owners.get(hash));owners.set(hash,s.id);
  const fork=digest(page.choices.join('\x1f'));
  check(!forks.has(fork)||forks.get(fork)===s.id,s.id+' choices repeat '+forks.get(fork));forks.set(fork,s.id);
  if (trail.length===5) {
    paths++;
    const variants=page.choices.map((_,i)=>epilogue(s,trail,i));
    check(new Set(variants).size===3&&variants.every(v=>v.length>35),s.id+' epilogues'); posts+=3;
  } else {
    const next=page.choices.map((_,i)=>trail.concat(i));
    check(new Set(next.map(t=>readPage(s,t).paragraphs.join(' '))).size===3,s.id+' equivalent choices at '+trail);
    for(const t of next)walk(s,t);
  }
}
assert.equal(TALES.length,300);
for(const world of Object.keys(WORLDS))assert.equal(TALES.filter(s=>s.w===world).length,50);
for(const s of TALES) {
  assert(!titles.has(s.title)&&!hooks.has(s.hook)); titles.add(s.title);hooks.add(s.hook);
  for(const x of s.choices){assert(!endings.has(x.end),s.id+' duplicate ending');endings.add(x.end);}
  const finalSet=s.choices.map(c=>c.label).join('|');assert(!finalOptions.has(finalSet));finalOptions.add(finalSet);
  nativeGraph=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(path.join(assets,'pages',s.id+'.gz'))));
  walk(s,[]);
}
console.log(JSON.stringify({stories:TALES.length,worlds:6,baseEndings:endings.size,pagesChecked:pages,fullPaths:paths,epiloguesChecked:posts,minSentences:min,maxSentences:max,byPage:lengths,errors},null,2));
if(errors.length)process.exitCode=1;
