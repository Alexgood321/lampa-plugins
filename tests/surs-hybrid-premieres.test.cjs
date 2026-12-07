'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(path.join(__dirname,'..','surs.js'),'utf8');
const start=src.indexOf('function streamIndependentEvidence'),end=src.indexOf('function streamFeedRead',start);
const ctx=vm.createContext({streamRussianVerified:()=>true,streamLiveAction:c=>!c.stream_is_animation,streamProjectNorm:s=>String(s||'').toLowerCase().replace(/ё/g,'е').replace(/[^a-zа-я0-9]/g,''),streamingDate:n=>({start:n===45?'2026-10-18':'2026-08-04',end:'2026-12-02'}),STREAM_FEED_MAX_AGE:48*3600000,STREAM_FEED_MEDIA:{all:'',movie:'',tv:''},STREAM_FEED_SECTIONS:{new:'',popular:'',rating:'',votes:'',seasons:''},streamNewEvidence:c=>c.stream_new_evidence==='poiskkino_digital'});
vm.runInContext(src.slice(start,end),ctx);
const card={id:337738,media_type:'tv',type:'tv',source:'tmdb',title:'Тяжёлый люкс',poster_path:'/test.jpg',first_air_date:'2026-11-13',stream_date:'2026-11-13',stream_calendar_date:'2026-11-13',stream_calendar_verified_at:Date.now()/1000,stream_sources:['independent_calendar'],stream_platform:'wink',stream_platform_evidence:['telegram_platform_link','kinovoice_calendar_date'],stream_calendar_verification:'calendar_and_tmdb_release_metadata',stream_country_ru:true,stream_new_evidence:'independent_calendar_release',stream_calendar_evidence:[{source:'telegram',title:'Тяжелый люкс',date:'2026-11-13',media:'tv',platform:'wink',platform_url:'https://wink.ru/watch/test'},{source:'kinovoice',title:'Тяжёлый люкс',date:'2026-11-13',media:'tv'}]};
function feed(c=card,slug='wink'){return {schema:1,quality_version:5,hybrid_version:1,service:slug,kind:slug==='russian'?'premieres':'vod',generated_at:new Date().toISOString(),items:[c],sections:Object.fromEntries(['all','movie','tv'].map(m=>[m,Object.fromEntries(['new','popular','rating','votes','seasons'].map(l=>[l,l==='new'&&m!=='movie'?['tv:337738']:[]]))]))}}
test('accepts verified Wink release and national projection',()=>{assert(ctx.streamFeedValid(feed(),'wink'));assert(ctx.streamFeedValid(feed({...card,stream_calendar_platforms:['wink']},'russian'),'russian'))});
test('rejects stale evidence, fake platform link, single source and unmarked feed',()=>{
assert(!ctx.streamFeedValid(feed({...card,stream_calendar_verified_at:0}),'wink'));
assert(!ctx.streamFeedValid(feed({...card,stream_calendar_evidence:[{...card.stream_calendar_evidence[0],platform_url:'https://wink.ru.evil.org/watch/test'},card.stream_calendar_evidence[1]]}),'wink'));
assert(!ctx.streamFeedValid(feed({...card,stream_calendar_evidence:[card.stream_calendar_evidence[0]]}),'wink'));
assert(!ctx.streamFeedValid({...feed(),hybrid_version:0},'wink'));
});
test('expired independent record is removed without discarding valid baseline records',()=>{
 const base={...card,id:12,stream_sources:['poiskkino'],stream_new_evidence:'poiskkino_digital'};
 const old={...card,stream_calendar_verified_at:Date.now()/1000-8*86400};
 const f=feed(old);f.items.push(base);f.sections.all.new.push('tv:12');f.sections.tv.new.push('tv:12');
 const clean=ctx.streamFeedSanitize(f,'wink');
 assert(clean);assert.equal(clean.items.length,1);assert.equal(clean.items[0].id,12);
 assert.deepEqual(Array.from(clean.sections.tv.new),['tv:12']);
 assert.equal(ctx.streamFeedSanitize({...f,sections:{...f.sections,all:{...f.sections.all,new:['tv:999']}}},'wink'),null);
});
test('loader mirrors hybrid, bounds timeouts and ignores late replies',()=>{
 const begin=src.indexOf('function streamFeedLoad('),finish=src.indexOf('function streamNewEvidence(',begin);
 function load(old=null){
  let now=Date.now(),id=0;const tasks=new Map(),requested=[],delivered=[],saved=[];
  const clock={now:()=>now,parse:Date.parse};
  const scope=vm.createContext({Date:clock,streamFeedRead:()=>old,STREAM_FEED_TTL:600000,streamFeedWaiting:{},streamFeedAttempt:{},
   setTimeout:(f,ms)=>{tasks.set(++id,{f,at:now+ms});return id;},clearTimeout:i=>tasks.delete(i),
   streamFeedSanitize:(data,slug)=>ctx.streamFeedSanitize(data,slug),streamFeedRemember:(slug,data)=>saved.push(data),
   window:{SURS_PERFORMANCE:{}},Lampa:{Reguest:function(){this.silent=(url,ok,fail)=>requested.push({url,ok,fail});}}});
  vm.runInContext(src.slice(begin,finish),scope);scope.streamFeedLoad('wink',{},(data,status)=>delivered.push({data,status}));
  function advance(ms){const end=now+ms;while(true){const next=[...tasks].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>end)break;now=next[1].at;tasks.delete(next[0]);next[1].f();}now=end;}
  return {requested,delivered,saved,advance};
 }
 const good=load();good.requested[0].ok(feed());assert.equal(good.requested.length,1);assert.equal(good.delivered[0].status,'hybrid_ready');
 const mirror=load();mirror.advance(1800);assert.equal(mirror.requested.length,2);assert(mirror.requested[1].url.includes('/hybrid/wink.json'));mirror.requested[0].ok(feed());assert.equal(mirror.delivered.length,0);mirror.requested[1].ok(feed());assert.equal(mirror.delivered.length,1);
 const baseline=feed({...card,stream_sources:['poiskkino'],stream_new_evidence:'poiskkino_digital'});delete baseline.hybrid_version;
 const cold=load();cold.requested[0].fail();cold.requested[1].fail();assert.equal(cold.requested.length,3);assert(!cold.requested[2].url.includes('/hybrid/'));cold.requested[2].ok(baseline);assert.equal(cold.delivered[0].status,'ready');
 const cached=load({at:0,feed:feed()});cached.requested[0].fail();cached.requested[1].fail();assert.equal(cached.requested.length,2);assert.equal(cached.delivered[0].status,'stale_cache');assert.equal(cached.saved.length,0);
 const hung=load();hung.advance(4200);assert.equal(hung.delivered.length,1);assert.equal(hung.delivered[0].status,'unavailable');hung.requested[0].ok(feed());assert.equal(hung.delivered.length,1);
});
test('direct official title page can corroborate an independent platform link',()=>{
const t=card.stream_calendar_evidence[0];
const o={source:'official_platform',platform:'wink',media:'tv',title:card.title,date:card.stream_calendar_date,verification:'explicit_platform_premiere',evidence_url:t.platform_url};
const c={...card,stream_calendar_evidence:[t,o]};
assert(ctx.streamFeedValid(feed(c),'wink'));
assert(!ctx.streamFeedValid(feed({...c,stream_calendar_evidence:[t,{...o,evidence_url:'https://wink.ru/watch/other'}]}),'wink'));
});
