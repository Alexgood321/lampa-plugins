'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),d=require('../scripts/hot-docs.cjs');
const now=new Date('2026-11-30T12:00:00Z'),day=n=>new Date(+now-n*86400000).toISOString().slice(0,10);
const card=(i,n,q=7.8,extra={})=>({id:i,type:'movie',source:'tmdb',poster_path:'/p',genre_ids:[99],vote_average:8,vote_count:50,popularity:40,surs_hot_quality:q,surs_hot_premiere_date:day(n),...extra});
test('documentary classification excludes reality and non-docs',()=>{assert.equal(d.documentary(card(1,1)),true);assert.equal(d.documentary(card(2,1,8,{genre_ids:[99,10764]})),false);assert.equal(d.documentary(card(3,1,8,{genre_ids:[18]})),false);});
test('quality requires credible votes and rating; cache matching is exact',()=>{assert.equal(d.quality(card(1,1,8,{vote_count:2}),{},now),null);assert.equal(d.quality(card(2,1,8,{vote_average:6}),{},now),null);assert.ok(d.quality(card(3,1),{},now).score>=7.2);});
test('fresh qualified docs rank ahead of equal older docs; weak and future excluded',()=>{assert.deepEqual(d.select([card(1,45),card(2,4),card(3,-1),card(4,1,6.7),card(5,181)],{},now).map(x=>x.id),[2,1]);});
test('reserve never outranks recent and requires strong verified quality and interest',()=>{assert.deepEqual(d.select([card(1,100),card(2,1),card(3,110,6.95),card(4,110,8,{vote_count:12}),card(5,110,8,{popularity:1})],{},now).map(x=>x.id),[2,1]);});
test('new seasons require season reception evidence',()=>{assert.equal(d.quality(card(1,1,8,{surs_hot_premiere_kind:'season'}),{},now),null);});
test('feed validates short nonempty selection, rejects duplicates and wrong genre',()=>{const c=d.select([card(1,1)],{},now)[0],f={schema:1,algorithm:'hot-docs-1.0',items:[c]};assert.equal(d.validate(f,now),true);assert.throws(()=>d.validate({...f,items:[c,c]},now));assert.throws(()=>d.validate({...f,items:[{...c,genre_ids:[18]}]},now));});
test('global discovery bounded; no US country restriction',()=>{const j=d.jobs(now);assert.equal(j.length,59);assert.ok(j.every(x=>x.url.includes('with_genres=99')&&!x.url.includes('with_origin_country')));});
test('live-shaped mock build deduplicates, excludes non-doc details and limits requests',async()=>{let calls=0;const r=await d.build({now,token:'fake',transport:async url=>{calls++;if(url.includes('/discover/'))return {results:[{id:1,genre_ids:[99],popularity:40},{id:2,genre_ids:[99],popularity:30}]};const tv=url.includes('/tv/'),id=Number(url.match(/\/(?:movie|tv)\/(\d+)/)[1]);return {id,genres:[{id:id===1?99:18}],title:'Documentary',name:'Documentary',poster_path:'/p',release_date:day(4),first_air_date:day(3),popularity:40,vote_count:60,vote_average:8,seasons:[]};}});assert.equal(r.feed.items.length,2);assert.ok(calls<=d.MAX_CALLS);assert.equal(r.history.intraday.length,1);});
test('partial discovery fails closed',async()=>{await assert.rejects(d.build({now,token:'fake',transport:async()=>null}));});

test('expanded discovery covers fresh, recent, reserve, seasons and quality sort within hard budget',()=>{
  const j=d.jobs(now);
  assert.ok(j.every(x=>x.url.includes('vote_count.gte=12')&&x.url.includes('vote_average.gte=6.8')));
  assert.ok(j.some(x=>x.band==='fresh'&&x.type==='movie'));
  assert.ok(j.some(x=>x.band==='recent'&&x.url.includes('sort_by=vote_average.desc')));
  assert.ok(j.some(x=>x.band==='reserve'&&x.url.includes('air_date.gte=')));
  assert.ok(j.length+140+30<=d.MAX_CALLS);
});
test('expanded search examines 140 unique detail candidates without relaxing quality',async()=>{
  let counter=0,details=0;
  const r=await d.build({now,token:'fake',transport:async url=>{
    if(url.includes('/discover/'))return {results:Array.from({length:20},()=>({id:++counter,genre_ids:[99],vote_average:8,vote_count:50,popularity:40}))};
    details++;
    const id=Number(url.match(/\/(?:movie|tv)\/(\d+)/)[1]);
    return {id,genres:[{id:99}],title:'Doc '+id,name:'Doc '+id,poster_path:'/p',release_date:day(4),first_air_date:day(4),popularity:40,vote_count:50,vote_average:id%3===0?6:8,seasons:[]};
  }});
  assert.equal(details,140);
  assert.equal(r.feed.diagnostics.details_checked,140);
  assert.equal(r.feed.diagnostics.discovered,1180);
  assert.equal(r.feed.items.length,40);
  assert.ok(r.feed.items.every(x=>x.vote_average>=6.8&&x.surs_hot_quality>=6.8));
});

test('reserve fills to 24 without padding and cannot displace recent works',()=>{
  const recent=Array.from({length:10},(_,i)=>card(i+1,60,7.5));
  const reserve=Array.from({length:30},(_,i)=>card(i+100,100,8.5));
  const result=d.select([...recent,...reserve],{},now);
  assert.equal(result.length,24);
  assert.ok(result.slice(0,10).every(c=>c.surs_hot_age<=90));
  assert.ok(result.slice(10).every(c=>c.surs_hot_age>90));
  assert.equal(d.select([...recent,...reserve.map(c=>({...c,vote_count:12}))],{},now).length,10);
});

test('lower documentary floor admits credible 6.8–7.1 releases but rejects weak votes and low ratings',()=>{
  const ok=card(1,5,6.9,{vote_average:6.9,vote_count:30});
  assert.ok(d.quality(ok,{},now).score>=6.8);
  assert.deepEqual(d.select([ok,card(2,5,6.9,{vote_count:5}),card(3,5,6.7),card(4,5,7.5,{vote_average:6.7})],{},now).map(x=>x.id),[1]);
});
test('lower quality cards cannot dominate the first ten',()=>{
  const weak=Array.from({length:8},(_,i)=>card(i+1,1,6.9));
  const strong=Array.from({length:12},(_,i)=>card(i+20,50,8));
  const result=d.select([...weak,...strong],{},now);
  assert.ok(result.slice(0,10).filter(c=>c.surs_hot_quality<7).length<=2);
});
