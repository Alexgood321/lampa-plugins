'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../build/surs.source.txt'),'utf8');
const code=src.split('// BEGIN ADAPTIVE SHELF CACHE')[1].split('    var adaptiveShelfCache =')[0];
const create=vm.runInNewContext(code+'\ncreateAdaptiveShelfCache');
function fixture(){
    let now=1000000000, tasks=[], stored={};
    const cache=create(()=>now,(f,ms)=>tasks.push({f,ms}),{get:()=>stored,set:(k,v)=>{stored=v;}});
    let calls=0;
    function ask(key,ttl=3600000,reserve=86400000,error=false){
        let result;
        cache.get(key,ttl,reserve,(ok,fail)=>{calls++;if(error)fail();else ok({results:[{id:calls}]});},x=>result=x,()=>result=null);
        return result;
    }
    return {cache,ask,calls:()=>calls,advance:ms=>now+=ms,flush:()=>{while(tasks.length)tasks.shift().f();}};
}
test('fresh hit, independent clone, stale revalidation and fallback',()=>{
    const f=fixture();let a=f.ask('x');a.results[0].id=999;
    assert.equal(f.ask('x').results[0].id,1);assert.equal(f.calls(),1);
    f.advance(3600000);assert.equal(f.ask('x',3600000,86400000,true).results[0].id,1);
    f.flush();assert.equal(f.calls(),2);assert.equal(f.ask('x').results[0].id,1);f.flush();assert.equal(f.calls(),2);
    f.advance(15001);f.ask('x');f.flush();assert.equal(f.ask('x').results[0].id,3);
    f.advance(86400001);assert.equal(f.ask('x',3600000,86400000,true),null);
});
test('deduplication and global four-request limit',()=>{
    const f=fixture(), completions=[];let calls=0,delivered=0;
    const fetch=ok=>{calls++;completions.push(ok);};
    for(let i=0;i<9;i++)f.cache.get('k'+i,1000,10000,fetch,()=>delivered++);
    f.cache.get('k0',1000,10000,fetch,()=>delivered++);
    assert.equal(calls,4);assert.equal(f.cache.metrics.joined,1);
    while(completions.length)completions.shift()({results:[{id:1}]});
    assert.equal(calls,9);assert.equal(delivered,10);assert.equal(f.cache.metrics.peak,4);
});
test('bounded cache and separate keys',()=>{
    const f=fixture();for(let i=0;i<100;i++)f.ask('k'+i);
    assert.ok(f.cache.size().entries<=80);assert.ok(f.cache.size().bytes<=750000);
});
test('A/B/C repeated access model, same request every fifteen minutes',()=>{
    const adaptive=fixture(), six=fixture();let baseline=0;
    for(let i=0;i<96;i++){
        baseline++;adaptive.ask('x');six.ask('x',21600000,86400000);
        adaptive.flush();six.flush();adaptive.advance(900000);six.advance(900000);
    }
    assert.equal(baseline,96);assert.equal(six.calls(),4);assert.equal(adaptive.calls(),24);
    console.log(JSON.stringify({A:baseline,B:six.calls(),C:adaptive.calls()}));
});
