#!/usr/bin/env node
'use strict';
// Separate global documentary feed. No changes to the US builder or its budgets.
const fs=require('node:fs'),path=require('node:path');
const hot=require('./hot-discovery.cjs'),rank=require('./hot-ranking-6-0.cjs');
const DAY=86400000,ALGORITHM='hot-docs-1.0',MAX_DETAILS=140,MAX_SEASONS=30,MAX_CALLS=230;
const excluded=[16,10763,10764,10766,10767];
const MIN_RAW=6.8,MIN_QUALITY=6.8,MIN_VOTES=12;
const validDate=(x,now)=>Number.isFinite(rank.age(x,now));
const clamp=x=>Math.max(0,Math.min(1,Number(x)||0));
const id=c=>c.type+':'+c.id;
const genres=c=>Array.isArray(c.genres)?c.genres.map(g=>g.id):c.genre_ids||[];
function documentary(c){const g=genres(c);return g.includes(99)&&!g.some(x=>excluded.includes(x))&&c.adult!==true;}
function jobs(now){
  const date=n=>new Date(+new Date(now)-n*DAY).toISOString().slice(0,10);
  const out=[],common='with_genres=99&without_genres='+excluded.join(',')+'&include_adult=false&vote_count.gte='+MIN_VOTES+'&vote_average.gte='+MIN_RAW;
  function add(type,key,lo,hi,sorts,count,band){
    for(const sort of sorts)for(let page=1;page<=count;page++)
      out.push({type,band,url:'discover/'+type+'?'+common+'&'+key+'.gte='+date(lo)+'&'+key+'.lte='+date(hi)+'&sort_by='+sort+'&page='+page});
  }
  for(const type of ['movie','tv']){
    const key=type==='movie'?'primary_release_date':'first_air_date';
    add(type,key,30,0,['popularity.desc',key+'.desc'],2,'fresh');
    add(type,key,90,0,['popularity.desc','vote_count.desc','vote_average.desc'],3,'recent');
    add(type,key,180,91,['popularity.desc','vote_count.desc','vote_average.desc',key+'.desc'],3,'reserve');
  }
  add('tv','air_date',90,0,['popularity.desc'],3,'recent');
  add('tv','air_date',180,91,['popularity.desc','vote_count.desc'],3,'reserve');
  return out;
}
async function pool(items,n,fn){let i=0,out=[];await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{while(i<items.length){const j=i++;out[j]=await fn(items[j]);}}));return out;}
function quality(c,cache,now){
  const v=c.vote_count,r=c.vote_average;
  if(!Number.isSafeInteger(v)||v<MIN_VOTES||!Number.isFinite(r)||r<MIN_RAW||r>10)return null;
  let sum=.5*(v*r+25*6.8)/(v+25),weight=.5,sources=['tmdb'];
  const hit=cache?.entries?.[c.surs_hot_imdb_id];
  if(hit&&hit.imdbId===c.surs_hot_imdb_id&&rank.age(hit.checked_at,now)<=7){
    for(const key of ['imdb','kp']){
      const x=hit[key];if(x&&x.value>=1&&x.value<=10&&x.votes>=30){
        sum+=.25*(x.votes*x.value+60*6.8)/(x.votes+60);weight+=.25;sources.push(key);
      }
    }
  }
  let q=sum/weight;
  if(c.surs_hot_premiere_kind==='season'){
    const x=c.surs_hot_season_rating;
    if(!x||x.votes<30)return null;
    const w=.7*x.votes/(x.votes+50);q=q*(1-w)+w*x.value;
  }
  return {score:Math.round(q*1000)/1000,sources};
}
function admissible(c,age,attention,m){
  if(!documentary(c)||!Number.isFinite(age)||age>180||age<0||
    !Number.isSafeInteger(c.vote_count)||c.vote_count<MIN_VOTES||
    !Number.isFinite(c.vote_average)||c.vote_average<MIN_RAW||c.vote_average>10||
    !Number.isFinite(c.surs_hot_quality)||c.surs_hot_quality<MIN_QUALITY)return false;
  const q=c.surs_hot_quality;
  // Marginal ratings require either more votes or a genuinely visible audience.
  if(age<=90)return q>=7.2||c.vote_count>=25||(age<=30&&attention>=.40)||
    (q>=7.0&&c.vote_count>=18&&attention>=.30);
  // Reserve only: do not confuse lack of history with observed growth.
  return m.status!=='falling'&&((q>=7.4&&attention>=.50&&m.status==='rising')||
    (q>=7.0&&c.vote_count>=25&&attention>=.30));
}
function select(candidates,history,now){
  const list=[];
  for(const c of candidates){
    const age=rank.age(c.surs_hot_premiere_date,now),m=rank.momentum(c,history,now);
    const attention=clamp(Math.log1p(c.popularity)/Math.log(81));
    if(!admissible(c,age,attention,m))continue;
    const score=40*Math.pow(2,-age/21)+25*m.signal+20*attention+15*clamp((c.surs_hot_quality-6.55)/2.45);
    list.push({...c,surs_hot_age:age,surs_hot_score:Math.round(score*100)/100,surs_hot_docs_momentum:m,surs_hot_attention:attention});
  }
  list.sort((a,b)=>b.surs_hot_score-a.surs_hot_score||id(a).localeCompare(id(b)));
  // Never let reserve titles displace recent qualifying premieres.
  const recent=list.filter(c=>c.surs_hot_age<=90),reserve=list.filter(c=>c.surs_hot_age>90);
  const picked=[];
  // At most two lower-confidence titles in TOP-10, without a filler quota.
  for(const c of recent){
    if(c.surs_hot_quality<7.0&&picked.length<10&&picked.filter(x=>x.surs_hot_quality<7.0).length>=2)continue;
    picked.push(c);if(picked.length===40)break;
  }
  if(picked.length<24)picked.push(...reserve.slice(0,24-picked.length));
  return picked.map((c,i)=>({...c,surs_hot_rank:i+1}));
}
function validate(feed,now){
  if(feed?.schema!==1||feed.algorithm!==ALGORITHM||!Array.isArray(feed.items)||!feed.items.length||feed.items.length>40)throw Error('Empty/invalid documentary feed');
  const seen=new Set();
  for(const [i,c] of feed.items.entries()){
    if(!documentary(c)||!['movie','tv'].includes(c.type)||!Number.isSafeInteger(c.id)||c.id<1||c.source!=='tmdb'||!c.poster_path?.startsWith('/')||seen.has(id(c))||!Number.isFinite(c.surs_hot_score)||c.surs_hot_rank!==i+1||!admissible(c,rank.age(c.surs_hot_premiere_date,now),clamp(Math.log1p(c.popularity)/Math.log(81)),c.surs_hot_docs_momentum||{status:'unknown'}))throw Error('Invalid documentary card');
    seen.add(id(c));
  }
  if(feed.items.slice(0,10).filter(c=>c.surs_hot_quality<7.0).length>2)throw Error('Documentary top-ten quality cap');
  return true;
}
async function build({now=new Date(),token,history={},cache={},transport=hot.requestJSON}={}){
  if(!token)throw Error('Missing TMDB credentials');
  let calls=0,seasonCalls=0;const key=/^[0-9a-f]{32}$/i.test(token);
  async function tmdb(p){if(++calls>MAX_CALLS)throw Error('Documentary request budget exceeded');
    const url='https://api.themoviedb.org/3/'+p+(p.includes('?')?'&':'?')+'language=ru-RU'+(key?'&api_key='+encodeURIComponent(token):'');
    // No silent partial publication. Any transport exception aborts the run.
    return transport(url,key?{}:{Authorization:'Bearer '+token});
  }
  const lanes=jobs(now),pages=await pool(lanes,3,async j=>({j,p:await tmdb(j.url)}));
  if(pages.some(x=>!Array.isArray(x.p?.results)))throw Error('Documentary discovery incomplete');
  // Match the existing hard quality gate before spending detail requests.
  // Detail data is still authoritative; discovery is only a candidate filter.
  const seen=new Set(),raw=[],all=new Set(),queues=[];
  for(const {j,p} of pages){
    const rows=p.results.filter(c=>documentary(c)&&Number.isSafeInteger(c.id)&&c.id>0&&
      (!Number.isFinite(c.vote_count)||c.vote_count>=MIN_VOTES)&&
      (!Number.isFinite(c.vote_average)||c.vote_average>=MIN_RAW)).map(c=>({...c,type:j.type}));
    rows.forEach(c=>all.add(id(c)));
    queues.push({band:j.band,rows});
  }
  function take(qs,limit){
    while(raw.length<limit&&qs.some(q=>q.rows.length)){
      for(const q of qs){while(q.rows.length&&seen.has(id(q.rows[0])))q.rows.shift();
        if(q.rows.length&&raw.length<limit){const c=q.rows.shift();seen.add(id(c));raw.push(c);}}
    }
  }
  // Reserve at least 75% of details for the latest 90 days, including new seasons.
  take(queues.filter(q=>q.band!=='reserve'),Math.floor(MAX_DETAILS*.75));
  take(queues,MAX_DETAILS);
  const candidates=(await pool(raw,3,async r=>{
    const d=await tmdb(r.type+'/'+r.id+'?append_to_response=external_ids');
    if(!d)return null; // confirmed 404
    if(d.id!==r.id||!documentary(d)||!d.poster_path||!Number.isFinite(d.popularity)||!Number.isSafeInteger(d.vote_count))return null;
    let p=r.type==='movie'?{date:d.release_date,original:d.release_date,kind:'theatrical'}:hot.tvPremiere(d,now);
    if(!validDate(p.date,now)||rank.age(p.date,now)>180)return null;
    const c=hot.toCard(r,d,r.type,p);
    c.surs_hot_current_popularity_observed=true;c.surs_hot_current_vote_count_observed=true;
    if(p.kind==='season'){
      if(seasonCalls>=MAX_SEASONS)return null;seasonCalls++;
      const season=await tmdb('tv/'+r.id+'/season/'+p.number);
      if(!hot.verifySeason(c,season,now))return null;
    }
    const q=quality(c,cache,now);if(!q)return null;
    c.surs_hot_quality=q.score;c.surs_hot_docs_rating_sources=q.sources;
    return c;
  })).filter(Boolean);
  const items=select(candidates,history,now);
  const feed={schema:1,algorithm:ALGORITHM,generated_at:new Date(now).toISOString(),items,
    sources:{tmdb:true,matched_cached_ratings:true},diagnostics:{discovered:all.size,details_checked:seen.size,discovery_queries:lanes.length,eligible:items.length,quality_checked:candidates.length,lower_rating_selected:items.filter(c=>c.surs_hot_quality<7.1).length,recent_selected:items.filter(c=>c.surs_hot_age<=90).length,reserve_selected:items.filter(c=>c.surs_hot_age>90).length,tmdb_calls:calls,season_calls:seasonCalls,weights:{freshness:40,growth:25,attention:20,quality:15},history_count:(history.intraday||[]).length}};
  validate(feed,now);
  return {feed,history:{schema:1,intraday:rank.nextIntraday(history,candidates,now)}};
}
async function main(){
  const root=path.join(__dirname,'..','data'),read=(name,fallback)=>{try{return JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}};
  const {feed,history}=await build({token:process.env.TMDB_READ_ACCESS_TOKEN||process.env.TMDB_API_KEY,history:read('hot-docs-history.json',{}),cache:read('hot-discovery-kp-cache.json',{})});
  for(const [name,value] of [['hot-docs.json',feed],['hot-docs-history.json',history]]){
    const target=path.join(root,name);fs.writeFileSync(target+'.tmp',JSON.stringify(value)+'\n');fs.renameSync(target+'.tmp',target);
  }
  console.log(JSON.stringify({diagnostics:feed.diagnostics,top:feed.items.slice(0,10).map(c=>({title:c.title,type:c.type,age:c.surs_hot_age,quality:c.surs_hot_quality,score:c.surs_hot_score}))}));
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={documentary,jobs,quality,select,validate,build,MAX_CALLS};
