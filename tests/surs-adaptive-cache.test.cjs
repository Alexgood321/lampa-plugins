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

test('cold error is throttled and retries on next demand after cooldown',()=>{
    const f=fixture();assert.equal(f.ask('x',1000,10000,true),null);
    assert.equal(f.ask('x'),null);assert.equal(f.calls(),1);
    f.advance(15001);assert.equal(f.ask('x').results[0].id,2);
});
test('stale refresh uses at most two slots, foreground gets priority',()=>{
    const f=fixture(), jobs=[];for(let i=0;i<5;i++)f.ask('s'+i,1000,10000);
    f.advance(1001);
    for(let i=0;i<5;i++)f.cache.get('s'+i,1000,10000,ok=>jobs.push({key:'s'+i,ok}),()=>{});
    f.flush();assert.equal(jobs.length,2);
    f.cache.get('visible',1000,10000,ok=>jobs.push({key:'visible',ok}),()=>{});
    assert.equal(jobs[2].key,'visible');
    while(jobs.length)jobs.shift().ok({results:[{id:1}]});
    assert.equal(f.cache.size().running,0);
});
test('successful page survives valid empty refresh until bounded reserve expires',()=>{
    const f=fixture();f.ask('x',1000,10000);f.advance(1001);
    f.cache.get('x',1000,10000,ok=>ok({results:[]}),()=>{});f.flush();
    assert.equal(f.ask('x',1000,10000).results[0].id,1);
    f.advance(15001);let result; // reserve and retry cooldown have both expired
    f.cache.get('x',1000,10000,ok=>ok({results:[]}),x=>result=x);
    assert.equal(result.results.length,0);
});
test('virtual latency comparison for identical repeated shelf loads',()=>{
    function run(mode){
        let now=1000000000,scheduled=[],elapsed=[],requests=0;
        function defer(fn,ms){scheduled.push({fn,at:now+ms});}
        function advance(target){
            for(;;){scheduled.sort((a,b)=>a.at-b.at);if(!scheduled.length||scheduled[0].at>target)break;
                let task=scheduled.shift();now=task.at;task.fn();}
            now=target;
        }
        let cache=create(()=>now,defer,{get:()=>({}),set:()=>{}});
        for(let i=0;i<96;i++){
            const start=now;let count=0;
            function fetch(ok){requests++;defer(()=>ok({results:[{id:1}]}),200);}
            for(let k=0;k<4;k++){
                const done=()=>{if(++count===4)elapsed.push(now-start);};
                if(mode==='A')fetch(done);
                else cache.get('s'+k,mode==='B'?21600000:3600000,86400000,fetch,done);
            }
            advance(start+900000);
        }
        return {requests,cold:elapsed[0],meanWarm:elapsed.slice(1).reduce((a,b)=>a+b,0)/95};
    }
    const a=run('A'),b=run('B'),c=run('C');
    assert.equal(a.requests,384);assert.equal(b.requests,16);assert.equal(c.requests,80); // TTL starts at completed response (200ms after the first request).
    assert.equal(c.cold,a.cold);assert.ok(c.meanWarm<=a.meanWarm*.5);
    console.log('VIRTUAL_LATENCY',JSON.stringify({A:a,B:b,C:c}));
});

test('persistent snapshot survives a new cache instance without refetching',()=>{
    let stored={},pending=[],now=1000000000;
    const storage={get:()=>stored,set:(k,v)=>{stored=JSON.parse(JSON.stringify(v));}};
    const make=()=>create(()=>now,(fn)=>pending.push(fn),storage);
    let result;make().get('scope:ru',3600000,86400000,ok=>ok({results:[{id:17}]}),x=>result=x);
    while(pending.length)pending.shift()();
    now+=1000;
    make().get('scope:ru',3600000,86400000,()=>{throw Error('must not fetch');},x=>result=x);
    assert.equal(result.results[0].id,17);
});
test('watchdog releases hung request and ignores its late callback',()=>{
    let now=1000000000,expire,late,errors=0,okCount=0,canceled=0;
    const cache=create(()=>now,()=>{}, {get:()=>({}),set:()=>{}},
        fn=>{expire=fn;return ()=>canceled++;});
    cache.get('hung',1000,10000,ok=>late=ok,()=>okCount++,()=>errors++);
    assert.equal(cache.size().running,1);expire();
    assert.equal(errors,1);assert.equal(canceled,1);assert.equal(cache.size().running,0);
    late({results:[{id:1}]});assert.equal(okCount,0);
    now+=15001;
    cache.get('hung',1000,10000,ok=>ok({results:[{id:2}]}),()=>okCount++);
    assert.equal(okCount,1);
});
