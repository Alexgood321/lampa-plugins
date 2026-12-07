/* Run: node tests/kinopub-pro-alpha.test.js */
async function run(src) {
    var store=new Map(), listeners={}, settings={}, requests=[], timers=[], notices=[], selected=[], plays=[], handler;
    var storage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
    var empty={length:0,first(){return this;}};
    var button={length:1,off(){return this;},on(n,f){handler=f;return this;},closest(){return {length:1};}};
    var container={length:1,first(){return this;},children(sel){return sel==='.full-start__button'?{filter:()=>empty}:empty;},append(b){if(b!==button)throw Error('wrong button');}};
    function $(html){return String(html).includes('view--kinopub-pro')?button:{find:()=>({text:()=>{},after:()=>{}})};}
    $.extend=Object.assign;$.ajax=o=>requests.push(o);
    var L={SettingsApi:{addComponent:()=>{},addParam:o=>settings[o.param.name]=o},Listener:{follow:(n,f)=>listeners[n]=f},PlayerVideo:{listener:{follow:(n,f)=>listeners['video:'+n]=f}},Player:{listener:{follow:(n,f)=>listeners['player:'+n]=f},play:o=>plays.push(o),playlist:()=>{}},Noty:{show:n=>notices.push(n)},Modal:{open:o=>selected.push(o),close:()=>{}},Controller:{toggle:()=>{}},Select:{show:o=>selected.push(o)}};
    var drain=async()=>{for(var i=0;i<20;i++)await Promise.resolve();};
    var results=[];
    function check(b,m){if(!b)throw Error(m);results.push(m);}
    function reply(data){if(!requests.length)throw Error('no pending request');requests.shift().success(data);}
    new Function('window','Lampa','localStorage','$','setTimeout','clearTimeout','document',src)({appready:true},L,storage,$,(f,d)=>{timers.push({f,d});return timers.length;},()=>{},{querySelector:()=>null});
    check(!!listeners.full&&!!settings.kinopub_pro_login,'source and settings registered');
    settings.kinopub_pro_login.onChange();await drain();
    check(requests.length===1&&requests[0].data.client_id==='xbmc','default compatible application client');
    requests.shift().error({status:400,responseJSON:{error:'invalid_client'}});await drain();
    check(notices.some(x=>x.includes('OAuth')),'invalid OAuth client reported');
    storage.setItem('kinopub_pro_client',JSON.stringify({id:'mock-client',secret:'mock-secret'}));
    settings.kinopub_pro_login.onChange();check(requests[0].data.grant_type==='device_code'&&requests[0].data.client_id==='mock-client','custom client overrides compatible default');
    reply({code:'mock',user_code:'ABCDEF',verification_uri:'https://kino.pub/device',expires_in:600,interval:7});await drain();
    check(selected.length===1&&timers[0].d===7000,'modal and polling interval');
    timers.shift().f();check(requests[0].data.grant_type==='device_token','device token poll');
    requests.shift().error({status:400,responseJSON:{error:'authorization_pending'}});await drain();
    check(timers[0].d===7000,'pending authorization retry');
    timers.shift().f();reply({access_token:'test-access',refresh_token:'test-refresh',expires_in:3600});await drain();
    check(JSON.parse(storage.getItem('kinopub_pro_token')).access==='test-access','token persisted');
    check(requests[0].url.endsWith('/v1/device/notify')&&requests[0].method==='POST','device registered');reply({status:200});await drain();
    listeners.full({type:'complite',object:{activity:{render:()=>({find:()=>container})}},data:{movie:{title:'Тест',year:2026}}});
    check(typeof handler==='function','native source button added');
    handler();await drain();check(requests[0].url.endsWith('/v1/items/search')&&requests[0].headers.Authorization==='Bearer test-access','authorized search');
    reply({items:[{id:123,title:'Тест',year:2026,type:'movie'}]});await drain();
    selected.at(-1).onSelect(selected.at(-1).items[0]);await drain();
    check(requests[0].url.endsWith('/v1/items/123'),'selected item requested');
    reply({item:{title:'Тест',videos:[{id:456,audios:[{index:2,lang:'rus',author:{title:'Студия'}}]}]}});await drain();
    check(requests[0].data.mid===456,'media links requested');
    reply({files:[{quality:'720p',h:720,urls:{hls:'https://example.invalid/720.m3u8'}},{quality:'1080p',h:1080,urls:{hls:'https://example.invalid/1080.m3u8'}}]});await drain();
    check(selected.at(-1).items[0].title==='1080p','quality sorted and exposed');
    selected.at(-1).onSelect(selected.at(-1).items[0]);
    check(selected.at(-1).items[0].title.includes('Студия'),'audio selection exposed');
    selected.at(-1).onSelect(selected.at(-1).items[0]);
    check(plays[0].url==='https://example.invalid/1080.m3u8','selected quality passed to player');
    settings.kinopub_pro_logout.onChange();
    check(storage.getItem('kinopub_pro_token')===null,'logout clears token');
    return results;
}
if(typeof module!=='undefined') {
    module.exports=run;
    if(require.main===module)run(require('node:fs').readFileSync(require('node:path').join(__dirname,'../kinopub.js'),'utf8')).then(r=>r.forEach(x=>console.log('PASS '+x))).catch(e=>{console.error(e);process.exitCode=1;});
}
