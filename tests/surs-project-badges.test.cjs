'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(path.join(__dirname,'..','surs.js'),'utf8');
const start=src.indexOf('var STREAM_PROJECT_EVIDENCE='),end=src.indexOf('function streamFeedTitle',start);
assert(start>=0&&end>start,'badge helpers and feed row integration present');
const storage={};
function element(){
    return {className:'',textContent:'',attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v;},appendChild(c){this.children.push(c);c.parentNode=this;},removeChild(c){this.children=this.children.filter(x=>x!==c);c.parentNode=null;},querySelector(s){return s==='.surs-project-badge'?this.children.find(x=>x.className.startsWith('surs-project-badge '))||null:null;}};
}
const ctx=vm.createContext({Lampa:{Storage:{get:(k,d)=>Object.hasOwn(storage,k)?storage[k]:d}},document:{createElement:()=>element(),documentElement:{classList:{toggle(){}}}},streamingDate:()=>({start:'2026-08-04',end:'2026-12-02'}),STREAM_FEED_MAX_AGE:48*3600000,streamLiveAction:()=>true,streamRussianVerified:()=>true,streamNewEvidence:()=>true});
vm.runInContext(src.slice(start,end),ctx);
const card=(slug,over={})=>({id:337070,media_type:'tv',title:'ИИнга',stream_platform:slug,stream_date:'2026-10-29',first_air_date:'2026-10-29',...over});
test('original badge is exact typed identity, title and platform',()=>{
assert.equal(ctx.streamProjectRole(card('start'),'start').kind,'original');
assert.equal(ctx.streamProjectRole(card('wink'),'wink'),null);
assert.equal(ctx.streamProjectRole(card('start',{media_type:'movie'}),'start'),null);
assert.equal(ctx.streamProjectRole(card('start',{title:'Другое'}),'start'),null);
assert.equal(ctx.streamProjectRole(card('start'),'wink'),null);
});
test('joint projects are allowed on both confirmed services only',()=>{
for(const slug of ['okko','kion'])assert.equal(ctx.streamProjectRole(card(slug,{id:318010,title:'Полдень'}),slug).kind,'joint');
assert.equal(ctx.streamProjectRole(card('premier',{id:318010,title:'Полдень'}),'premier'),null);
});
test('badge keeps existing callbacks and card data; does not mutate feed; idempotent render',()=>{
const view=element(),root={querySelector:s=>s==='.card__view'?view:null};
let calls=0;const c=card('start',{params:{emit:{onCreate(){calls++;},onVisible(){}}}});
const old=c.params.emit.onCreate,out=ctx.streamProjectDecorate(c,'start');
assert.notEqual(out,c);assert.equal(c.params.emit.onCreate,old);
assert.equal(out.params.emit.onVisible,c.params.emit.onVisible);
out.params.emit.onCreate.call({html:root});out.params.emit.onCreate.call({html:root});
assert.equal(calls,2);assert.equal(view.children.length,1);assert.equal(view.children[0].textContent,'ORIGINAL');
storage.surs_project_badges=false;out.params.emit.onCreate.call({html:root});
assert.equal(view.children.length,1);assert.notEqual(ctx.streamProjectDecorate(c,'start'),c);
delete storage.surs_project_badges;
});
test('new shelves always sort by release date then votes, independent of badges or legacy setting',()=>{
const a=card('start',{stream_kp_votes:9999}),b=card('start',{id:100,title:'Общий фильм',media_type:'movie',stream_date:'2026-11-19',stream_kp_votes:15}),c=card('start',{id:101,title:'Другой фильм',media_type:'movie',stream_date:'2026-11-19',vote_count:20});
const feed={kind:'vod',service:'start',generated_at:new Date().toISOString(),items:[a,b,c],sections:{all:{new:['tv:337070','movie:100','movie:101'],popular:['movie:100','tv:337070','movie:101']},movie:{new:['movie:100','movie:101']},tv:{new:['tv:337070']}}};
for(const priority of [undefined,true,false]){
if(priority===undefined)delete storage.surs_project_priority;else storage.surs_project_priority=priority;
for(const badges of [true,false]){storage.surs_project_badges=badges;
assert.deepEqual(Array.from(ctx.streamFeedRows(feed,'all','new'),c=>c.id),[101,100,337070]);
assert.deepEqual(Array.from(ctx.streamFeedRows(feed,'movie','new'),c=>c.id),[101,100]);
assert.deepEqual(Array.from(ctx.streamFeedRows(feed,'tv','new'),c=>c.id),[337070]);
assert.deepEqual(Array.from(ctx.streamFeedRows(feed,'all','popular'),c=>c.id),[100,337070,101]);
}}
delete storage.surs_project_priority;delete storage.surs_project_badges;
assert.equal(feed.items[0].params,undefined);
assert.equal(ctx.streamProjectRole(ctx.streamFeedRows(feed,'all','new')[2],'start').kind,'original');
});
test('registry evidence is unique and HTTPS; no unsupported role',()=>{
let keys=new Set();for(const e of ctx.STREAM_PROJECT_EVIDENCE){let key=e[0]+'@'+e[2];assert(!keys.has(key));keys.add(key);assert(/^https:\/\//.test(e[4]));assert(ctx.STREAM_PROJECT_LABELS[e[3]]);}
assert.equal(keys.size,20);
assert(src.includes("name:'surs_project_badges'")&&!src.includes("name:'surs_project_priority'"));
});

test('server production evidence is scoped, typed, dated and does not imply original rights',()=>{
const role={kind:'production',evidence:'tmdb_production_credits',platform:'start',identity:'tv:999',title:'Тест',source:'https://www.themoviedb.org/tv/999',checked_at:Date.now()/1000,companies:{start:['startstudio']}};
const c=card('start',{id:999,title:'Тест',stream_project_role:role});
assert.equal(ctx.streamProjectRole(c,'start').kind,'production');
assert.equal(ctx.streamProjectRole({...c,stream_platform:'wink'},'wink'),null);
assert.equal(ctx.streamProjectRole({...c,stream_project_role:{...role,kind:'original'}},'start'),null);
assert.equal(ctx.streamProjectRole({...c,stream_project_role:{...role,checked_at:0}},'start'),null);
assert.equal(ctx.streamProjectRole({...c,stream_project_role:{...role,identity:'movie:999'}},'start'),null);
assert.equal(ctx.streamProjectRole({...c,stream_project_role:{...role,kind:'joint'}},'start').kind,'joint');
assert.equal(ctx.streamProjectRole(card('start',{stream_project_role:role}),'start').kind,'original');
});
test('badge styles are right aligned, larger and without text effects',()=>{
const css=src.match(/\.surs-project-badge \{([^}]+)\}/)[1];
assert(css.includes('right:.44em')&&!css.includes('left:'));
assert(css.includes('font-size:.80em')&&css.includes('font-weight:600')&&css.includes('text-shadow:none'));
assert(src.includes('font-size:.72em'));
});
