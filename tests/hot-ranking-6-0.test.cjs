'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const h=require('../scripts/hot-ranking-6-0.cjs');
const now=new Date('2026-11-30T12:00:00Z');
const day=n=>new Date(+now-n*86400000).toISOString().slice(0,10);
const card=(i,days,q=7.8,extra={})=>({id:i,type:'movie',title:'Film '+i,
  surs_hot_premiere_date:day(days),surs_hot_rank_date:day(days),surs_hot_quality:q,
  surs_hot_attention:.65,surs_hot_growth_status:'rising',surs_hot_growth_confirmed:true,
  surs_hot_growth_signal:.3,surs_hot_interest_evidence:{current_interest_strong:true},
  vote_average:7.6,vote_count:500,popularity:100,...extra});
test('freshness decays and delayed digital never resets full age',()=>{
  assert.equal(h.freshness(card(1,0),now).value,1);
  assert.equal(h.freshness(card(1,21),now).value,.5);
  const c=card(1,0,8,{surs_hot_rank_date:day(100),surs_hot_digital_date:day(0),surs_hot_digital_status:'verified_us_digital_date'});
  assert.equal(h.freshness(c,now).value,.75);
  c.surs_hot_digital_status='digital_date_unconfirmed';assert.ok(h.freshness(c,now).value<.05);
});
test('fresh quality film beats otherwise identical old film',()=>assert.equal(h.rank([card(1,60),card(2,3)],{},now)[0].id,2));
test('no weak, future or expired releases',()=>assert.deepEqual(h.rank([card(1,-1),card(2,0,6.2),card(3,91),card(4,3)],{},now).map(x=>x.id),[4]));
test('top ten quality cap',()=>{
  const rows=h.rank([...Array.from({length:12},(_,i)=>card(i+1,20,8)),card(20,1,6.8),card(21,1,6.9),card(22,0,6.6)],{},now);
  assert.ok(rows.slice(0,10).filter(c=>c.surs_hot_quality<7.2).length<=1);
  assert.ok(rows.slice(0,10).every(c=>c.surs_hot_quality>=6.75));assert.equal(rows.length,15);
});
test('short selection is not padded',()=>assert.equal(h.rank([card(1,1,6.7),card(2,1,6.1)],{},now).length,0));
test('provisional promotion requires votes and strong evidence',()=>{
  const c=card(1,5,6.8,{surs_hot_fresh_provisional:true,vote_count:58,vote_average:7.15,surs_hot_trend_day:21,surs_hot_trend_week:17});
  assert.equal(h.launchQualified(c,h.freshness(c,now),h.momentum(c,{},now)),true);
  c.vote_count=12;assert.equal(h.launchQualified(c,h.freshness(c,now),h.momentum(c,{},now)),false);
});
test('provisional low-quality release expires',()=>assert.equal(h.rank([card(1,15,6.9,{surs_hot_fresh_provisional:true})],{},now).length,0));
test('unknown growth is not invented',()=>{
  const c=card(1,5,7.8,{surs_hot_growth_confirmed:false});assert.equal(h.momentum(c,{},now).signal,0);assert.equal(h.momentum(c,{},now).status,'unknown');
});
test('timestamped observation distinguishes rise and fall and ignores unobserved values',()=>{
  const c=card(1,5,7.8,{popularity:150,vote_count:600});
  const history={intraday:[{at:new Date(+now-86400000).toISOString(),items:{'movie:1':{p:50,v:500}}}]};
  assert.equal(h.momentum(c,history,now).source,'intraday');
  assert.equal(h.momentum(c,history,now).status,'rising');
  c.popularity=10;assert.equal(h.momentum(c,history,now).status,'falling');
  c.surs_hot_current_popularity_observed=false;assert.equal(h.momentum(c,history,now).status,'unknown');assert.equal(h.observe(c).p,undefined);
});
test('intraday bounded and same-slot replacement',()=>{
  let history={};
  for(let i=0;i<30;i++)history={intraday:h.nextIntraday(history,[card(1,2)],new Date(+now+i*3*3600000))};
  assert.ok(history.intraday.length<=25);
  const t=new Date(+now+29*3*3600000+60000),before=history.intraday;
  const after=h.nextIntraday(history,[card(1,2)],t);
  assert.ok(after.length<=before.length);
  assert.equal(after.filter(x=>Math.floor(Date.parse(x.at)/10800000)===Math.floor(+t/10800000)).length,1);
  assert.ok(after.every(x=>+t-Date.parse(x.at)<=72*3600000));
});
test('preserves provisional cap',()=>assert.equal(h.rank(Array.from({length:15},(_,i)=>card(i+1,3,7.8,{surs_hot_fresh_provisional:true})),{},now).length,6));
test('stable ranks are deterministic; launch preference wins',()=>{
  const first=h.rank([card(2,5),card(1,5)],{},now);assert.deepEqual(first.map(c=>c.id),[1,2]);
  const prev={algorithm:'hot-discovery-6.0',items:[...first].reverse()};
  assert.deepEqual(h.rank([card(2,5),card(1,5)],{},now,prev).map(c=>c.id),[1,2]);
  assert.deepEqual(h.rank([card(2,12),card(1,12)],{},now,prev).map(c=>c.id),[2,1]);
});
test('stable order only refreshes daily',()=>{
  const items=[card(1,1),card(2,2)],p={algorithm:'hot-discovery-6.0',generated_at:now.toISOString(),sources:{tmdb:true},items};
  assert.equal(h.shouldPublish(p,{...p,items:items.slice()},now),false);
  assert.equal(h.shouldPublish(p,{...p,items:items.slice().reverse()},now),true);
  assert.equal(h.shouldPublish(p,p,new Date(+now+86400000)),true);
});
test('activation gate rejects quality loss, allows already-fresh control',()=>{
  const old=Array.from({length:12},(_,i)=>card(i+1,30,8)),next=old.map(c=>({...c,surs_hot_premiere_date:day(3)}));
  assert.equal(h.comparison(old,next,now).validated,true);
  assert.equal(h.comparison(old,next.map(c=>({...c,surs_hot_quality:7.5})),now).validated,false);
  assert.equal(h.comparison(next,next,now).validated,true);
});

test('release weights give freshness 40 and growth 25 without changing quality',()=>{
  assert.deepEqual(h.WEIGHTS,{freshness:40,attention:20,growth:25,quality:15});
  const c=card(1,0,9,{surs_hot_attention:.5,surs_hot_growth_signal:.4});
  const row=h.rank([c],{},now)[0];
  assert.equal(row.surs_hot_score,75);
  assert.deepEqual(row.surs_hot_weights,{freshness:.4,attention:.2,growth:.25,quality:.15});
  assert.equal(h.rank([c],{},now,null,h.CONTROL_WEIGHTS)[0].surs_hot_score,73);
});
test('weight change forces publication even when ranks are identical',()=>{
  const p={algorithm:'hot-discovery-6.0',generated_at:now.toISOString(),sources:{tmdb:true},items:[card(1,1)],diagnostics:{weights_with_growth:h.CONTROL_WEIGHTS}};
  const n={...p,diagnostics:{weights_with_growth:h.WEIGHTS}};
  assert.equal(h.shouldPublish(p,n,now),true);
  assert.equal(h.shouldPublish(n,n,now),false);
});
test('tuning gate checks age and quality on the same pool',()=>{
  const base=h.rank(Array.from({length:12},(_,i)=>card(i+1,10,8)),{},now,null,h.CONTROL_WEIGHTS);
  const next=h.rank(base,{},now);
  assert.equal(h.tuningComparison(base,next,now).validated,true);
  assert.equal(h.tuningComparison(base,next.map(c=>({...c,surs_hot_quality:7.5})),now).validated,false);
  assert.equal(h.tuningComparison(base,next.map(c=>({...c,surs_hot_premiere_date:day(20)})),now).validated,false);
});

test('validated unchanged feed refreshes by six hours without changing ranks',()=>{
 const p={algorithm:'hot-discovery-6.0',sources:{tmdb:true},generated_at:now.toISOString(),items:[]};
 assert.equal(h.shouldPublish(p,p,new Date(+now+6*3600000-1)),false);
 assert.equal(h.shouldPublish(p,p,new Date(+now+6*3600000)),true);
});
