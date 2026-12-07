'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const root=path.join(__dirname,'..');
function guards(name){
 const text=fs.readFileSync(path.join(root,'.github/workflows',name+'.yml'),'utf8');
 return [...text.matchAll(/git diff --quiet "\$\{\{ steps\.(checkout|reservation|attempt)\.outputs\.sha \}\}" (?:HEAD|origin\/main) -- (.+); then/g)]
 .map(m=>({kind:m[1],paths:m[2].split(/\s+/).map(p=>p.replace(/^'|'$/g,''))}));
}
function fixture(fn){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'surs-publish-'));
 const git=(...args)=>execFileSync('git',args,{cwd:dir,stdio:['ignore','pipe','pipe']}).toString().trim();
 try{
  git('init','-q');git('config','user.name','Test');git('config','user.email','test@example.invalid');
  const files=['scripts/hot-ranking-6-0.cjs','scripts/hot-discovery.cjs','scripts/hot-docs.cjs','scripts/streaming-discovery.py','scripts/premiere-identity-shadow.py','build/surs.source.txt','surs.js','data/surs-hot-release.json','data/hot-kp-reservation.json','data/hot-discovery-kp-cache.json','data/hot-docs-attempt.json','data/hot-docs.json','data/hot-docs-history.json','data/streaming-discovery/wink.json','num_series.js'];
  for(const p of files){const f=path.join(dir,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'baseline\n');}
  git('add','.');git('commit','-qm','baseline');const base=git('rev-parse','HEAD');
  const changed=(p,remove=false)=>{git('reset','--hard',base);if(remove)fs.unlinkSync(path.join(dir,p));else fs.writeFileSync(path.join(dir,p),'updated\n');git('add','-A');git('commit','-qm','parallel change');};
  const safe=g=>spawnSync('git',['diff','--quiet',base,'HEAD','--',...g.paths],{cwd:dir}).status===0;
  fn({changed,safe});
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
test('real workflow guards permit unrelated changes and reject stale plugin or dependency writes',()=>fixture(({changed,safe})=>{
 const hot=guards('hot-discovery'),docs=guards('hot-docs'),stream=guards('streaming-discovery');
 assert.equal(hot.filter(x=>x.kind==='checkout').length,2);
 assert.equal(docs.filter(x=>x.kind==='checkout').length,2);
 assert.equal(stream.length,1);
 changed('num_series.js');assert([...hot,...docs,...stream].every(safe));
 changed('surs.js');assert(hot.filter(x=>x.kind==='checkout').every(g=>!safe(g)));
 changed('scripts/hot-ranking-6-0.cjs',true);assert([...hot,...docs].filter(x=>x.kind==='checkout').every(g=>!safe(g)));
 changed('scripts/premiere-identity-shadow.py',true);assert(!safe(stream[0]));
 changed('data/hot-kp-reservation.json');assert(!safe(hot.find(x=>x.kind==='reservation')));
 changed('data/hot-docs-attempt.json');assert(!safe(docs.find(x=>x.kind==='attempt')));
 changed('data/streaming-discovery/wink.json');assert(!safe(stream[0]));
}));
