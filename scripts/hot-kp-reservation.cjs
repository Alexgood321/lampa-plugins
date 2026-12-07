#!/usr/bin/env node
'use strict';
// Reserve the maximum possible paid requests durably before any network
// call. A failed/interrupted run deliberately overcounts, never undercounts.
const fs=require('node:fs'),path=require('node:path');
const budget=require('./hot-source-budget.cjs');
const root=path.join(__dirname,'..','data'),ledgerPath=path.join(root,'hot-kp-reservation.json'),cachePath=path.join(root,'hot-discovery-kp-cache.json');
const day=t=>new Date(t).toISOString().slice(0,10);
function usedToday(record,date){
  if(!record||record.date!==date)return 0;
  if(!Number.isSafeInteger(record.used)||record.used<0||record.used>budget.KP_DAILY_BUDGET)throw Error('Invalid current-day quota ledger');
  return record.used;
}
function prepare(cache,ledger,now,run,enabled=true){
  const at=new Date(now),date=day(at),midnight=Date.parse(date+'T00:00:00Z')+86400000;
  if(midnight-+at<15*60000)throw Error('Quota reservation too near UTC reset; skip this attempt');
  if(!run)throw Error('Missing workflow run identity');
  const carried=Math.max(usedToday(cache?.daily_budget,date),usedToday(ledger,date));
  const pacing=budget.pacedRunAllowance({date,used:carried},at);
  const allowance=enabled?pacing.allowed:0;
  return {cache:{...cache,daily_budget:{date,used:carried,limit:budget.KP_DAILY_BUDGET}},
    ledger:{schema:1,date,at:at.toISOString(),run,state:'reserved',carried,allowance,used:carried+allowance}};
}
function settle(cache,ledger,run){
  if(ledger?.state!=='reserved'||ledger.run!==run||cache?.daily_budget?.date!==ledger.date)throw Error('Invalid reservation owner or date');
  const used=usedToday(cache.daily_budget,ledger.date);
  if(used<ledger.carried||used>ledger.used)throw Error('Observed API spend exceeds reservation');
  return {...ledger,state:'settled',used,actual:used-ledger.carried};
}
function read(file,missing){
  try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT'&&missing!==undefined)return missing;throw e;}
}
function write(file,value){fs.writeFileSync(file+'.tmp',JSON.stringify(value)+'\n');fs.renameSync(file+'.tmp',file);}
function main(){
  const run=String(process.env.GITHUB_RUN_ID||'')+':'+String(process.env.GITHUB_RUN_ATTEMPT||'');
  if(!process.env.GITHUB_RUN_ID||!process.env.GITHUB_RUN_ATTEMPT)throw Error('Workflow identity required');
  const cache=read(cachePath),ledger=read(ledgerPath,null);
  if(process.argv[2]==='reserve'){
    const result=prepare(cache,ledger,new Date(),run,!!process.env.KINOPOISK_API_KEY);
    write(ledgerPath,result.ledger);write(cachePath,result.cache);
    console.log('Reserved',result.ledger.allowance,'KP requests; carried',result.ledger.carried);
  }else if(process.argv[2]==='settle'){
    const result=settle(cache,ledger,run);write(ledgerPath,result);console.log('Settled actual KP requests',result.actual);
  }else throw Error('Expected reserve or settle');
}
if(require.main===module)main();
module.exports={prepare,settle};
