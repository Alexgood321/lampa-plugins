'use strict';
// Run on real generated files or on a downloaded published feed and its release runtime.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),dir=process.argv[2]||path.join(root,'data','streaming-discovery','hybrid');
const baseline=process.argv[3]||path.join(root,'data','streaming-discovery');
const src=fs.readFileSync(process.argv[4]||path.join(root,'surs.js'),'utf8');
const read=(d,p)=>JSON.parse(fs.readFileSync(path.join(d,p+'.json'),'utf8'));
const slugs=['kinopoisk','premier','start','ivi','okko','kion','wink','russian'];
const scope=vm.createContext({Lampa:{Storage:{get:(k,d)=>d}},STREAM_FEED_MAX_AGE:48*3600000,STREAM_FEED_MEDIA:{all:'Все',tv:'Сериалы',movie:'Фильмы'},STREAM_FEED_SECTIONS:{new:'Новинки',popular:'Популярное',rating:'По рейтингу',votes:'Самые оцениваемые',seasons:'Новые сезоны'},STREAM_FEED_NAMES:{wink:'Wink',russian:'Россия'},window:{SURS_PERFORMANCE:{}},streamingDate:n=>{const end=new Date(),start=new Date(end-n*86400000);return {start:start.toISOString().slice(0,10),end:end.toISOString().slice(0,10)}}});
const a=src.indexOf('function streamRussianOrigin('),z=src.indexOf('function streamFeedTitle(',a);
assert(a>=0&&z>a);
vm.runInContext(src.slice(a,z),scope);
const titleStart=src.indexOf('function streamFeedTitle('),titleEnd=src.indexOf('function streamFeedRoute(',titleStart);
vm.runInContext(src.slice(titleStart,titleEnd),scope);
const getStart=src.indexOf('function streamFeedCatalog('),getEnd=src.indexOf('function streamFeedPreview(',getStart);
vm.runInContext(src.slice(getStart,getEnd),scope);
let summaries={};
for(const slug of slugs){
const f=read(dir,slug),b=read(baseline,slug);
assert(scope.streamFeedValid(f,slug),slug+' rejected by release client');
const ids=new Set(f.items.map(c=>c.media_type+':'+c.id));assert.equal(ids.size,f.items.length);
for(const c of b.items)assert(ids.has(c.media_type+':'+c.id),slug+' baseline item missing');
for(const m of Object.keys(b.sections))for(const lane of Object.keys(b.sections[m])){
  const refs=new Set(f.sections[m][lane]);assert(b.sections[m][lane].every(k=>refs.has(k)),slug+' baseline shelf item missing');
  if(!['new','seasons'].includes(lane))assert.deepEqual(f.sections[m][lane],b.sections[m][lane]);
}
summaries[slug]={before:b.sections.all.new.length,after:f.sections.all.new.length,items:f.items.length};
}
const wink=read(dir,'wink');
assert(wink.items.some(c=>c.media_type==='tv'&&c.id===337738),'Heavy Luxury not in published items');
for(const m of ['all','tv']){
assert(wink.sections[m].new.includes('tv:337738'),'Heavy Luxury absent from '+m);
scope.streamFeedLoad=(slug,owner,done)=>{assert.equal(slug,'wink');done(wink,'hybrid_ready')};
scope.streamFeedFallback=()=>{throw Error('unexpected fallback')};
const params={url:'surs_stream_feed/wink/'+m+'/new',page:1};
let cards=[];
scope.streamFeedCatalog(params,{},x=>cards.push(...x.results),()=>{throw Error('route failed')});
for(let page=2;page<=Math.ceil(params._sursStreamSession.items.length/20);page++){params.page=page;scope.streamFeedCatalog(params,{},x=>cards.push(...x.results),()=>{throw Error('route failed')});}
const target=cards.find(c=>c.id===337738&&c.media_type==='tv');
assert(target,'Heavy Luxury filtered by actual route '+m);
assert.equal(scope.streamProjectRole(target,'wink').kind,'original');
}
console.log('LIVE_HYBRID_ROUTE_PASS '+JSON.stringify(summaries));
