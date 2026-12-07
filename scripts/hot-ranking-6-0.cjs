'use strict';
// Pure release-first ranking. Inputs have passed the 5.0 evidence gates.
const DAY=86400000,HOUR=3600000;
const CONTROL_WEIGHTS=Object.freeze({freshness:35,attention:30,growth:20,quality:15});
const WEIGHTS=Object.freeze({freshness:40,attention:20,growth:25,quality:15});
function sameWeights(a,b){return !!a&&!!b&&Object.keys(WEIGHTS).every(k=>a[k]===b[k]);}
const id=c=>c.type+':'+c.id,finite=x=>typeof x==='number'&&Number.isFinite(x);
const clamp=x=>Math.min(1,Math.max(0,finite(x)?x:0));
const round=(x,p=3)=>Math.round(x*10**p)/10**p;
function day(value){
  const s=String(value||'').slice(0,10),t=Date.parse(s+'T00:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?t:null;
}
function age(value,now){const t=day(value),n=day(new Date(now).toISOString());
  return t===null||n===null||t>n?Infinity:(n-t)/DAY;}
const decay=d=>Number.isFinite(d)&&d>=0?Math.pow(2,-d/21):0;
function freshness(c,now){
  const releaseAge=age(c.surs_hot_premiere_date,now);
  const primaryAge=c.type==='movie'?age(c.surs_hot_rank_date||c.surs_hot_first_us_release_date||c.surs_hot_original_date||c.surs_hot_premiere_date,now):releaseAge;
  const digitalAge=c.type==='movie'&&c.surs_hot_digital_status==='verified_us_digital_date'?age(c.surs_hot_digital_date,now):Infinity;
  // Direct digital debut has full primary freshness. Delayed first digital
  // launch restores at most 75%; never sum two release bonuses.
  return {value:Math.max(decay(primaryAge),.75*decay(digitalAge)),releaseAge,primaryAge,digitalAge};
}
function observe(c){
  const o={};
  if(c.surs_hot_current_popularity_observed!==false&&finite(c.popularity)&&c.popularity>=0)o.p=c.popularity;
  if(c.surs_hot_current_vote_count_observed!==false&&Number.isSafeInteger(c.vote_count)&&c.vote_count>=0)o.v=c.vote_count;
  if(Number.isSafeInteger(c.surs_hot_trend_day)&&c.surs_hot_trend_day>0)o.td=c.surs_hot_trend_day;
  if(Number.isSafeInteger(c.surs_hot_trend_week)&&c.surs_hot_trend_week>0)o.tw=c.surs_hot_trend_week;
  return o;
}
function nextIntraday(history,candidates,now){
  const t=+new Date(now),slot=Math.floor(t/(3*HOUR)),items={};
  for(const c of candidates){const observed=observe(c);if(Object.keys(observed).length)items[id(c)]=observed;}
  return [...(history?.intraday||[]).filter(s=>finite(Date.parse(s.at))&&Date.parse(s.at)<=t&&
    t-Date.parse(s.at)<=72*HOUR&&Math.floor(Date.parse(s.at)/(3*HOUR))!==slot),
    {at:new Date(t).toISOString(),items}].sort((a,b)=>a.at.localeCompare(b.at)).slice(-25);
}
function change(current,prior,hours){
  if(!finite(current.p)||!finite(prior.p)||hours<=0)return null;
  const p=Math.max(-1,Math.min(1,Math.log((current.p+1)/(prior.p+1))*.8*24/hours));
  let sum=.7*p,weight=.7;
  if(finite(current.v)&&finite(prior.v)&&current.v>=prior.v){
    const count=current.v-prior.v,relative=count/Math.max(100,prior.v);
    const v=Math.min(1,Math.log1p(count*24/hours)/Math.log(101))*Math.min(1,relative*10);
    sum+=.2*v;weight+=.2;
  }
  if(finite(current.td)&&finite(prior.td)){
    sum+=.1*Math.max(-1,Math.min(1,(prior.td-current.td)/20));weight+=.1;
  }
  return sum/weight;
}
function momentum(c,history,now){
  if(c.surs_hot_current_popularity_observed===false)return {signal:0,status:'unknown',source:'unobserved'};
  const current=observe(c),t=+new Date(now);
  const snapshots=(history?.intraday||[]).filter(s=>finite(Date.parse(s.at))&&Date.parse(s.at)<t&&s.items?.[id(c)]);
  const periods={};let sum=0,weights=0;
  for(const [hours,w,tolerance] of [[24,.6,6],[72,.4,9]]){
    const nearest=snapshots.filter(s=>Math.abs((t-Date.parse(s.at))/HOUR-hours)<=tolerance)
      .sort((a,b)=>Math.abs((t-Date.parse(a.at))/HOUR-hours)-Math.abs((t-Date.parse(b.at))/HOUR-hours))[0];
    if(!nearest)continue;
    const value=change(current,nearest.items[id(c)],(t-Date.parse(nearest.at))/HOUR);
    if(value===null)continue;
    periods[hours+'h']=round(value);sum+=w*value;weights+=w;
  }
  if(weights){const m=sum/weights;
    return {signal:round(clamp(m)),status:m>.08?'rising':m<-.08?'falling':'flat',source:'intraday',periods};}
  // Bootstrap from existing daily evidence, without inventing growth.
  const known=c.surs_hot_growth_confirmed===true;
  return {signal:known&&c.surs_hot_growth_status==='rising'?clamp(c.surs_hot_growth_signal):0,
    status:known?c.surs_hot_growth_status:'unknown',source:known?'legacy_daily':'unknown',periods:{}};
}
function launchQualified(c,f,m){
  if(c.type!=='movie'||f.releaseAge>7||!c.surs_hot_interest_evidence?.current_interest_strong)return false;
  const q=c.surs_hot_quality,d=c.surs_hot_trend_day,w=c.surs_hot_trend_week,k=c.surs_hot_kinopoisk_popularity_rank;
  return q>=7.2||(c.surs_hot_fresh_provisional===true&&q>=6.75&&c.vote_average>=7&&c.vote_count>=35&&
    ((d>=1&&d<=25&&w>=1&&w<=25&&m.status==='rising'&&m.signal>=.12)||(k>=1&&k<=30)));
}
function rejection(c,f){
  if(!Number.isFinite(f.releaseAge)||f.releaseAge>90)return 'release_age';
  if(!finite(c.surs_hot_quality)||c.surs_hot_quality<6.55)return 'quality_floor';
  if(c.surs_hot_quality<7.2&&c.surs_hot_fresh_provisional&&f.releaseAge>14)return 'provisional_expired';
  return null;
}
function rank(candidates,history,now,previous,weights=WEIGHTS){
  const previousRank=new Map((previous?.algorithm==='hot-discovery-6.0'?(previous.items||[]):[]).map((c,i)=>[id(c),i]));
  const list=[];
  for(const c of candidates){
    const f=freshness(c,now),m=momentum(c,history,now);
    if(rejection(c,f))continue;
    const score=round(weights.freshness*f.value+weights.attention*clamp(c.surs_hot_attention??c.surs_hot_heat)+
      weights.growth*m.signal+weights.quality*clamp((c.surs_hot_quality-6.55)/2.45),3);
    list.push({c,f,m,score,launch:launchQualified(c,f,m)});
  }
  list.sort((a,b)=>b.score-a.score||id(a.c).localeCompare(id(b.c)));
  const picked=[],remaining=list.slice();
  while(remaining.length&&picked.length<40){
    const position=picked.length+1,provisional=picked.filter(x=>x.c.surs_hot_fresh_provisional).length,
      secondary=picked.filter(x=>x.c.surs_hot_active_season_secondary).length,
      low=picked.filter(x=>x.c.surs_hot_quality<7.2).length;
    const valid=remaining.filter(x=>!(x.c.surs_hot_fresh_provisional&&provisional>=6)&&
      !(x.c.surs_hot_active_season_secondary&&secondary>=5)&&
      !(position<=10&&x.c.surs_hot_quality<7.2&&(low>=1||x.c.surs_hot_quality<6.75)));
    if(!valid.length)break;
    let winner=valid[0],reason='score';
    const near=valid.filter(x=>winner.score-x.score<=1&&previousRank.has(id(x.c)));
    if(near.length&&previousRank.has(id(winner.c))){
      near.sort((a,b)=>previousRank.get(id(a.c))-previousRank.get(id(b.c)));
      winner=near[0];reason='stability';
    }
    if(position<=3){
      const lead=valid.find(x=>x.launch&&x.score>=valid[0].score-8);
      if(lead){winner=lead;reason='qualified_fresh_film';}
    }
    picked.push({...winner,reason});remaining.splice(remaining.indexOf(winner),1);
  }
  return picked.map((x,i)=>({...x.c,surs_hot_v5_score:x.c.surs_hot_base_score,
    surs_hot_base_score:x.score,surs_hot_score:round(x.score,2),surs_hot_demand_score:round(x.score,2),
    surs_hot_weights:Object.fromEntries(Object.entries(weights).map(([k,v])=>[k,v/100])),
    surs_hot_freshness:round(x.f.value,4),surs_hot_rank:i+1,
    surs_hot_v6_release_age:x.f.releaseAge,surs_hot_v6_primary_age:Number.isFinite(x.f.primaryAge)?x.f.primaryAge:null,
    surs_hot_v6_digital_age:Number.isFinite(x.f.digitalAge)?x.f.digitalAge:null,
    surs_hot_v6_momentum:x.m,surs_hot_v6_rank_reason:x.reason,
    surs_hot_editorial_penalty:0,surs_hot_editorial_diversity_penalty:0,
    surs_hot_editorial_interest_penalty:0,surs_hot_editorial_distribution_penalty:0}));
}
function metrics(rows,now){
  const top3=rows.slice(0,3),top10=rows.slice(0,10);
  return {count:rows.length,age3:round(top3.reduce((s,c)=>s+age(c.surs_hot_premiere_date,now),0)/Math.max(1,top3.length)),
    age10:round(top10.reduce((s,c)=>s+age(c.surs_hot_premiere_date,now),0)/Math.max(1,top10.length)),
    quality10:round(top10.reduce((s,c)=>s+c.surs_hot_quality,0)/Math.max(1,top10.length)),
    growth10:round(top10.reduce((s,c)=>s+(c.surs_hot_v6_momentum?.signal||0),0)/Math.max(1,top10.length)),
    below72:top10.filter(c=>c.surs_hot_quality<7.2).length,films3:top3.filter(c=>c.type==='movie').length,
    top3:top3.map(c=>({id:c.id,type:c.type,title:c.title,age:age(c.surs_hot_premiere_date,now)}))};
}
function comparison(old,rows,now){
  const control=metrics(old,now),candidate=metrics(rows,now);
  const ageReduction=control.age3>0?round(1-candidate.age3/control.age3):0;
  const qualityLoss=round(control.quality10-candidate.quality10);
  return {control,candidate,age_reduction:ageReduction,quality_loss:qualityLoss,
    validated:old.length>=10&&rows.length>=12&&candidate.below72<=1&&qualityLoss<=.15&&
      (ageReduction>=.30||(control.age3<=7&&candidate.age3<=7))};
}
function tuningComparison(old,rows,now){
  const control=metrics(old,now),candidate=metrics(rows,now);
  const qualityLoss=round(control.quality10-candidate.quality10);
  return {control_weights:CONTROL_WEIGHTS,candidate_weights:WEIGHTS,control,candidate,
    quality_loss:qualityLoss,age10_delta:round(candidate.age10-control.age10),
    validated:old.length>=10&&rows.length>=Math.min(12,old.length)&&
      candidate.below72<=1&&qualityLoss<=.15&&candidate.age10<=control.age10+1};
}
function shouldPublish(previous,next,now){
  if(!previous||previous.algorithm!==next.algorithm)return true;
  if(JSON.stringify(previous.sources)!==JSON.stringify(next.sources))return true;
  const aWeights=previous.diagnostics?.weights_with_growth,bWeights=next.diagnostics?.weights_with_growth;
  if((aWeights||bWeights)&&!sameWeights(aWeights,bWeights))return true;
  const a=previous.items||[],b=next.items||[];
  if(a.length!==b.length||a.some((c,i)=>id(c)!==id(b[i])))return true;
  const age=+new Date(now)-Date.parse(previous.generated_at);
  // Refresh only after a genuinely collected and validated run.
  return !Number.isFinite(age)||age>=6*HOUR||
    new Date(now).toISOString().slice(0,10)!==String(previous.generated_at).slice(0,10);
}
module.exports={WEIGHTS,CONTROL_WEIGHTS,sameWeights,tuningComparison,age,freshness,observe,nextIntraday,momentum,launchQualified,rejection,rank,metrics,comparison,shouldPublish};
