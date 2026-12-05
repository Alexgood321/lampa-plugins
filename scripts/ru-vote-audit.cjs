'use strict';
const {requestJSON}=require('./hot-discovery.cjs');
const DAY=86400000, TM='https://api.themoviedb.org/3/';
const iso=x=>new Date(x).toISOString().slice(0,10);
const cyr=x=>/[а-яА-ЯёЁїЇіІєЄґҐ]/.test((x.title||x.name||'')+' '+(x.overview||''));
async function main(){
 const token=process.env.TMDB_READ_ACCESS_TOKEN||process.env.TMDB_API_KEY;
 if(!token)throw Error('Missing TMDB credentials');
 const now=new Date(),end=iso(now),start=iso(+now-120*DAY),key=/^[0-9a-f]{32}$/i.test(token);
 let calls=0;
 async function get(p){const u=TM+p+(p.includes('?')?'&':'?')+'language=ru-RU'+(key?'&api_key='+encodeURIComponent(token):'');return requestJSON(u,key?{}:{Authorization:'Bearer '+token},null,()=>{if(++calls>180)throw Error('Request cap');});}
 const matrix=[],movies=new Map();
 for(const type of ['movie','tv']){
  const field=type==='movie'?'primary_release_date':'first_air_date';
  for(const votes of [0,1,2,3]){
   const rows=[];let total=0;
   for(let p=1;p<=3;p++){
    const r=await get('discover/'+type+'?with_origin_country=RU&include_adult=false&sort_by='+field+'.desc&'+field+'.gte='+start+'&'+field+'.lte='+end+'&vote_count.gte='+votes+'&page='+p);
    if(!Array.isArray(r?.results))throw Error('Invalid discovery');
    total=r.total_results;rows.push(...r.results);
    if(p>=r.total_pages)break;
   }
   const unique=[...new Map(rows.map(x=>[x.id,x])).values()];
   if(type==='movie')unique.forEach(x=>movies.set(x.id,x));
   matrix.push({type,votes,total,first_page:unique.slice(0,20).length,first_page_cyr:unique.slice(0,20).filter(cyr).length,three_pages:unique.length,with_poster:unique.filter(x=>x.poster_path).length,cyrillic:unique.filter(cyr).length,rows:unique});
  }
 }
 const home=new Map();
 const pool=[...movies.keys()];let i=0;
 await Promise.all(Array.from({length:3},async()=>{while(i<pool.length){
  const id=pool[i++];try{
   const r=await get('movie/'+id+'/release_dates');
   if(!Array.isArray(r?.results)){home.set(id,'unknown');continue;}
   const dates=r.results.flatMap(x=>(x.release_dates||[]).filter(y=>y.type>=4&&y.release_date).map(y=>y.release_date.slice(0,10))).sort();
   home.set(id,dates[0]&&dates[0]<=end?'yes':'no');
  }catch(e){home.set(id,'unknown');}
 }}));
 const out=matrix.map(({rows,...m})=>({...m,first_page_home:m.type==='movie'?rows.slice(0,20).filter(x=>home.get(x.id)==='yes').length:null,home_confirmed:m.type==='movie'?rows.filter(x=>home.get(x.id)==='yes').length:null,home_unknown:m.type==='movie'?rows.filter(x=>home.get(x.id)==='unknown').length:null,home_and_poster:m.type==='movie'?rows.filter(x=>home.get(x.id)==='yes'&&x.poster_path).length:null,recent_examples:rows.slice(0,5).map(x=>({title:x.title||x.name,date:x.release_date||x.first_air_date,votes:x.vote_count,home:home.get(x.id)}))}));
 console.log('RU_VOTE_MATRIX '+JSON.stringify({generated_at:now.toISOString(),start,end,calls,unique_movie_release_checks:pool.length,matrix:out}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
