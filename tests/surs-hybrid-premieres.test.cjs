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
test('client selects hybrid before baseline and retains fallback',()=>{assert(src.includes("routes=hybrid?[root+'hybrid/',cdn+'hybrid/',root,cdn]"));assert(src.includes("streamIndependentEvidence(c,feed.service)"));assert(src.includes('surs_streaming_discovery_v6'))});
