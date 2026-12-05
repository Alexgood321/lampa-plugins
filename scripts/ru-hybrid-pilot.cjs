#!/usr/bin/env node
'use strict';
// Experimental read-only feed comparison. No production files or secrets written.
const {requestJSON}=require('./hot-discovery.cjs');
const DAY=86400000, KP='https://kinopoiskapiunofficial.tech/api/v2.2/films', TM='https://api.themoviedb.org/3/';
const LIMIT=24, TYPES=['movie','tv'];
const date=x=>new Date(x).toISOString().slice(0,10);
const imdb=x=>/^tt\d{6,12}$/.test(String(x||''));
const id=x=>Number.isSafeInteger(x)&&x>0;
const russian=x=>Array.isArray(x?.countries)&&x.countries.some(c=>c.country==='Россия');
const typ=x=>x.type==='FILM'?'movie':['TV_SERIES','MINI_SERIES'].includes(x.type)?'tv':null;
const dateField=(x,type)=>type==='movie'?x.release_date:x.first_air_date;
function eligible(x,type,now,days){
  const d=dateField(x,type);
  return id(x.id)&&typeof x.poster_path==='string'&&x.poster_path.startsWith('/')&&
    typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&d>=date(+now-days*DAY)&&d<=date(now)&&x.adult!==true;
}
function exactMatch(k,found,type){
  if(!imdb(k.imdbId)||typ(k)!==type)return null;
  const key=type==='movie'?'movie_results':'tv_results';
  const rows=found?.[key];
  if(!Array.isArray(rows)||rows.length!==1||!id(rows[0].id))return null;
  return rows[0];
}
function verifiedDetail(k,matched,d,type,now,days){
  const external=d?.external_ids?.imdb_id||d?.imdb_id;
  const country=type==='movie'?d?.production_countries?.map(x=>x.iso_3166_1):d?.origin_country;
  return d&&d.id===matched.id&&external===k.imdbId&&country?.includes('RU')&&eligible(d,type,now,days);
}
function sorted(rows,type){return [...new Map(rows.map(x=>[x.id,x])).values()].sort((a,b)=>dateField(b,type).localeCompare(dateField(a,type))||(b.vote_count||0)-(a.vote_count||0)||a.id-b.id).slice(0,40);}
async function compare({now=new Date(),token,kpKey,prior={},transport=requestJSON}={}){
  if(!token||!kpKey)throw Error('Required API credentials missing');
  const used=prior?.date===date(now)&&Number.isSafeInteger(prior.used)?prior.used:0;
  const limit=Math.min(LIMIT,Math.max(0,210-used));
  if(limit<12)throw Error('Insufficient spare daily KP budget for experiment');
  let kpCalls=0,tmCalls=0;
  const key=/^[0-9a-f]{32}$/i.test(token);
  async function tm(p){const url=TM+p+(p.includes('?')?'&':'?')+'language=ru-RU'+(key?'&api_key='+encodeURIComponent(token):'');return transport(url,key?{}:{Authorization:'Bearer '+token},null,()=>{if(++tmCalls>150)throw Error('TMDB pilot budget exhausted');});}
  async function kp(p){return transport(KP+p,{'X-API-KEY':kpKey},null,()=>{if(kpCalls>=limit)throw Error('KP pilot budget exhausted');kpCalls++;});}
  const out={},expanded={};
  for(const type of TYPES){
    const k=type==='movie'?'primary_release_date':'first_air_date',days=type==='movie'?365:180;
    async function discover(window,votes,page){
      const res=await tm('discover/'+type+'?with_origin_country=RU&include_adult=false&sort_by='+k+'.desc&'+k+'.gte='+date(+now-window*DAY)+'&'+k+'.lte='+date(now)+'&vote_count.gte='+votes+'&page='+page);
      if(!Array.isArray(res?.results))throw Error('Incomplete TMDB discovery '+type);
      return res;
    }
    const base=await discover(120,3,1);
    const pages=[];
    for(let p=1;p<=3;p++){const r=await discover(days,type==='movie'?2:0,p);pages.push(...r.results);if(p>=r.total_pages)break;}
    const valid=pages.filter(x=>eligible(x,type,now,days));
    expanded[type]=sorted(valid,type);
    out[type]={current_raw:base.results.length,current_total:base.total_results,current_cyrillic:base.results.filter(x=>/[а-яА-ЯёЁїЇіІєЄґҐ]/.test((x.title||x.name||'')+' '+(x.overview||''))).length,expanded_tmdb:expanded[type].length,matched:0,new_from_kp:0,missing_imdb:0,unmatched:0,rejected:0,kp_candidates:0,checked:0};
  }
  const filters=await kp('/filters');
  const ru=filters?.countries?.find(c=>c.country==='Россия')?.id;
  if(!id(ru))throw Error('KP Russia country not confirmed');
  const candidates=new Map();
  function add(x,source){
    if(!id(x.kinopoiskId)||!russian(x))return;
    const old=candidates.get(x.kinopoiskId);
    candidates.set(x.kinopoiskId,{...old,...x,discovery:old?.discovery||source});
  }
  // Monthly cinema premieres plus yearly lists for film/TV. Lists are not proof of actual release.
  const months=['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
  for(let n=0;n<3;n++){
    const d=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-n,1));
    const r=await kp('/premieres?year='+d.getUTCFullYear()+'&month='+months[d.getUTCMonth()]);
    if(!Array.isArray(r?.items))throw Error('Incomplete KP premiere list');
    r.items.filter(x=>typeof x.premiereRu==='string'&&x.premiereRu<=date(now)).forEach(x=>add({...x,type:'FILM'},'premiere'));
  }
  for(const type of ['FILM','TV_SERIES','MINI_SERIES']){
    const r=await kp('?countries='+ru+'&order=NUM_VOTE&type='+type+'&yearFrom='+(now.getUTCFullYear()-1)+'&yearTo='+now.getUTCFullYear()+'&page=1');
    if(!Array.isArray(r?.items))throw Error('Incomplete KP candidate list');
    r.items.forEach(x=>add(x,'catalog'));
  }
  const groups={movie:[],tv:[]};
  for(const c of candidates.values()){const type=typ(c);if(type)groups[type].push(c);}
  const matched={movie:[],tv:[]};
  for(const type of TYPES)out[type].kp_candidates=groups[type].length;
  // Alternate film and TV so one type cannot monopolize detail budget.
  while(kpCalls<limit&&(groups.movie.length||groups.tv.length)){
    for(const type of TYPES){
      if(kpCalls>=limit||!groups[type].length)continue;
      const c=groups[type].shift(),o=out[type];o.checked++;
      const detail=await kp('/'+c.kinopoiskId);
      if(!detail||detail.kinopoiskId!==c.kinopoiskId||!russian(detail)||typ(detail)!==type){o.rejected++;continue;}
      if(!imdb(detail.imdbId)){o.missing_imdb++;continue;}
      const f=await tm('find/'+detail.imdbId+'?external_source=imdb_id');
      const match=exactMatch(detail,f,type);
      if(!match){o.unmatched++;continue;}
      const d=await tm(type+'/'+match.id+'?append_to_response=external_ids');
      if(!verifiedDetail(detail,match,d,type,now,type==='movie'?365:180)){o.rejected++;continue;}
      o.matched++;
      matched[type].push({id:d.id,type,source:'tmdb',title:d.title||d.name,poster_path:d.poster_path,
        release_date:d.release_date,first_air_date:d.first_air_date,vote_count:d.vote_count,
        kp_id:detail.kinopoiskId,imdb_id:detail.imdbId,kp_rating:detail.ratingKinopoisk});
    }
  }
  for(const type of TYPES){
    const o=out[type],base=expanded[type],ids=new Set(base.map(x=>x.id));
    const additions=matched[type].filter(x=>!ids.has(x.id));
    o.new_from_kp=new Set(additions.map(x=>x.id)).size;
    o.hybrid=sorted([...base,...matched[type]],type).length;
    o.additional_titles=additions.map(x=>({title:x.title,id:x.id,kp_id:x.kp_id,date:dateField(x,type)}));
  }
  return {generated_at:now.toISOString(),kp_prior_used:used,kp_calls:kpCalls,kp_limit:limit,tmdb_calls:tmCalls,comparison:out,
    note:'Baseline is raw TMDB with optional Cyrillic count, not the native Lampa digital-release filter. No streaming availability inferred. Exact IMDb only; unmatched omitted.'};
}
if(require.main===module){
  const fs=require('node:fs');
  const cache=JSON.parse(fs.readFileSync(process.env.KP_BUDGET_FILE||'data/hot-discovery-kp-cache.json','utf8'));
  compare({token:process.env.TMDB_READ_ACCESS_TOKEN||process.env.TMDB_API_KEY,kpKey:process.env.KINOPOISK_API_KEY,prior:cache.daily_budget}).then(x=>console.log('RU_HYBRID_PILOT '+JSON.stringify(x))).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={eligible,exactMatch,verifiedDetail,sorted,compare};
