/* Compile the exact same branch graph into compact records for the native reader. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),zlib=require('node:zlib');
const assets=path.resolve(__dirname,'../app/src/main/assets');
for(const name of ['library.js','story.js'])vm.runInThisContext(fs.readFileSync(path.join(assets,name),'utf8'));
const folder=path.join(assets,'pages');fs.mkdirSync(folder,{recursive:true});
fs.writeFileSync(path.join(folder,'index.json'),JSON.stringify(TALES.map(s=>({id:s.id,w:s.w,world:WORLDS[s.w].name,title:s.title,genre:s.genre,hook:s.hook,n:s.n}))));
for(const s of TALES){
  const texts=[],nodes=[],ids=new Map();
  function ref(t){if(!ids.has(t)){ids.set(t,texts.length);texts.push(t);}return ids.get(t);}
  function visit(i,trail){const p=readPage(s,trail);const values=[p.title,...p.paragraphs,...p.choices];if(trail.length===5){for(let j=0;j<3;j++)values.push(epilogue(s,trail,j));}nodes[i]=values.map(ref);if(trail.length<5)for(let j=0;j<3;j++)visit(3*i+1+j,trail.concat(j));}
  visit(0,[]);fs.writeFileSync(path.join(folder,s.id+'.gz'),zlib.gzipSync(JSON.stringify({texts,nodes}),{level:9}));
}
