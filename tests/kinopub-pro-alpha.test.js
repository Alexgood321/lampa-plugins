/* Run: node tests/kinopub-pro-alpha.test.js */
async function run(src) {
    var store=new Map(),settings={},listeners={},components={},requests=[],timers=[],notices=[],modals=[],selects=[],plays=[],pushes=[],filters={},active=null,results=[];
    var storage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
    function check(v,m){if(!v)throw Error(m);results.push(m);}
    function Node(markup,empty){this.markup=markup||'';this.length=empty?0:1;this.childrenList=[];this.handlers={};this.hidden=false;this.value='';var self=this;this[0]={addEventListener:function(k,fn,capture){self.handlers['native:'+k]=fn;self.capture=capture;}};}
    Node.prototype.attr=function(k,v){this[k]=v;return this;};
    Node.prototype.first=function(){return this;};
    Node.prototype.eq=function(i){return this.childrenList[i]||new Node('',true);};
    Node.prototype.text=function(v){if(arguments.length){this.value=String(v);return this;}return this.value;};
    Node.prototype.append=function(v){this.childrenList.push(v);return this;};
    Node.prototype.appendTo=function(v){v.append(this);return this;};
    Node.prototype.empty=function(){this.childrenList=[];return this;};
    Node.prototype.remove=function(){return this;};
    Node.prototype.on=function(k,v){this.handlers[k]=v;return this;};
    Node.prototype.off=function(k){delete this.handlers[k];return this;};
    Node.prototype.after=function(v){this.next=v;return this;};
    Node.prototype.closest=function(){return new Node();};
    Node.prototype.toggleClass=function(k,v){this.hidden=v;return this;};
    Node.prototype.filter=function(){return new Node('',true);};
    Node.prototype.find=function(sel){if(sel==='.online.selector'){var n=new Node('',!this.childrenList.length);n.childrenList=this.childrenList;n.length=n.childrenList.length;return n;}return new Node();};
    Node.prototype.children=function(){return new Node('',true);};
    var source=new Node('source'),card=new Node('card'),play=new Node('play'),shortcut;
    card.find=function(){return play;};
    var root={find:function(sel){return sel==='.full-start-new__buttons'?card:sel==='.buttons--container'?source:new Node('',true);}};
    function $(v){if(typeof v!=='string')return v;if(v==='.view--kinopub-pro-card')return shortcut||new Node('',true);var n=new Node(v);if(v.includes('view--kinopub-pro-card'))shortcut=n;return n;}
    $.extend=Object.assign;$.ajax=o=>requests.push(o);
    function Scroll(){this.node=new Node();this.minus=()=>{};this.render=()=>this.node;this.append=v=>{this.content=v;};this.destroy=()=>{};this.update=()=>{};lastScroll=this;}
    function Explorer(){this.node=new Node();this.render=()=>this.node;this.appendFiles=()=>{};this.appendHead=v=>{lastHead=v;};this.destroy=()=>{};}
    var lastScroll,lastFilter,lastHead;
    function Filter(){this.head=new Node();this.button=new Node('filter button');this.head.find=()=>this.button;this.render=()=>this.head;this.set=(k,v)=>filters[k]=v;this.destroy=()=>{};lastFilter=this;}
    var L={SettingsApi:{addComponent:()=>{},addParam:o=>settings[o.param.name]=o},Storage:{get:(k,d)=>store.has(k)?store.get(k):d,set:(k,v)=>store.set(k,v)},Listener:{follow:(n,f)=>listeners[n]=f},Component:{add:(n,f)=>components[n]=f},Activity:{active:()=>({activity:active}),push:o=>pushes.push(o),backward:()=>{}},Scroll,Explorer,Filter,PlayerVideo:{listener:{follow:(n,f)=>listeners['video:'+n]=f}},Player:{listener:{follow:(n,f)=>listeners['player:'+n]=f},play:o=>plays.push(o),playlist:()=>{}},Noty:{show:n=>notices.push(n)},Modal:{open:o=>modals.push(o),close:()=>{}},Select:{show:o=>selects.push(o)},Controller:{add:()=>{},toggle:()=>{},enable:()=>{},collectionSet:()=>{},collectionFocus:()=>{}}};
    var drain=async()=>{for(var i=0;i<30;i++)await Promise.resolve();};
    function reply(data){if(!requests.length)throw Error('no pending request');requests.shift().success(data);}
    new Function('window','Lampa','localStorage','$','setTimeout','clearTimeout','document','Navigator',src)({appready:true},L,storage,$,(f,d)=>{timers.push({f,d});return timers.length;},()=>{},{querySelector:()=>null},{canmove:()=>true,move:()=>{}});
    check(!!components.kinopub_pro_online&&!!settings.kinopub_pro_login,'native source and settings registered');
    settings.kinopub_pro_login.onChange();await drain();
    check(requests.length===1&&requests[0].data.client_id==='xbmc','default compatible application client');
    requests.shift().error({status:400,responseJSON:{error:'invalid_client'}});await drain();
    check(notices.some(x=>x.includes('OAuth')),'invalid OAuth client reported');
    storage.setItem('kinopub_pro_client',JSON.stringify({id:'mock-client',secret:'mock-secret'}));
    settings.kinopub_pro_login.onChange();check(requests[0].data.grant_type==='device_code'&&requests[0].data.client_id==='mock-client','custom client override');
    reply({code:'mock',user_code:'ABCDEF',verification_uri:'https://kino.pub/device',expires_in:600,interval:7});await drain();
    check(modals.length===1&&timers[0].d===7000,'device flow modal and polling interval');
    timers.shift().f();check(requests[0].data.grant_type==='device_token','poll device token');
    requests.shift().error({status:400,responseJSON:{error:'authorization_pending'}});await drain();
    check(timers[0].d===7000,'pending authorization retry');
    timers.shift().f();reply({access_token:'test-access',refresh_token:'test-refresh',expires_in:3600});await drain();
    check(JSON.parse(storage.getItem('kinopub_pro_token')).access==='test-access','token persisted');
    check(requests[0].url.endsWith('/v1/device/notify'),'device registered');reply({status:200});await drain();
    listeners.full({type:'complite',object:{activity:{render:()=>root}},data:{movie:{name:'Тест',first_air_date:'2026-01-01'}}});
    check(shortcut.hidden&&play.next===shortcut,'optional direct shortcut immediately after native play');
    settings.kinopub_pro_card_button.onChange(true);check(!shortcut.hidden&&store.get('kinopub_pro_card_button')===true,'shortcut toggle persisted');
    settings.kinopub_pro_card_button.onChange(false);check(shortcut.hidden,'shortcut disabled independently');
    settings.kinopub_pro_card_button.onChange(true);shortcut.handlers['hover:enter.kinopubpro']();
    check(pushes.length===1&&pushes[0].component==='kinopub_pro_online','card shortcut opens native activity');
    var C=components.kinopub_pro_online,view=new C(pushes[0]);active=view.activity={loader:()=>{},toggle:()=>{}};view.create();view.start();await drain();
    check(requests[0].url.endsWith('/v1/items/search')&&requests[0].headers.Authorization==='Bearer test-access','authorized search');
    reply({items:[{id:123,title:'Тест',year:2026,type:'serial'}]});await drain();
    check(requests[0].url.endsWith('/v1/items/123'),'unique exact title/year/type auto-selected');
    var a={index:2,lang:'rus',author:{title:'Студия'}};
    var fs=[{quality:'720p',urls:{hls4:'https://example.invalid/720-hls4.mp4',hls2:'https://example.invalid/720-hls2.mp4',hls:'https://example.invalid/720.m3u8',http:'https://example.invalid/720.mp4'}},{quality:'1080p',urls:{hls4:'https://example.invalid/1080-hls4.mp4',hls2:'https://example.invalid/1080-hls2.mp4',hls:'https://example.invalid/1080.m3u8',http:'https://example.invalid/1080.mp4'}}];
    reply({item:{title:'Тест',seasons:[{number:1,episodes:[{id:456,number:1,title:'Pilot',audios:[a],files:fs},{id:457,title:'Second',files:fs}]},{number:2,episodes:[{id:458,number:1,title:'Next',files:fs}]}]}});await drain();
    check(requests[0].url.endsWith('/v1/watching')&&requests[0].data.id===123,'account watching data requested');
    var watching={status:200,item:{id:123,seasons:[{number:1,episodes:[{number:1,status:1,time:1000,duration:1000,updated:1},{id:457,number:2,status:0,time:400,duration:1000,updated:2}]},{number:2,episodes:[{number:1,status:-1,time:0,duration:1000,updated:0}]}]}};
    reply(watching);await drain();
    var shelf=lastHead.childrenList[0],buttons=lastHead.childrenList[1].childrenList.slice(1);
    check(shelf.childrenList.length===2&&shelf.childrenList[0].style.includes('#27845c'),'horizontal season buttons and selected state');
    check(buttons.length===2&&buttons.every(x=>!x.hidden&&x.capture===true),'independent voice and quality controls');
    check(filters.filter.length===0,'stock filter is disabled');
    check(lastScroll.content.childrenList[0].childrenList[0].value==='✓ Серия 1 · Pilot','server completed status shown');
    check(lastScroll.content.childrenList[1].childrenList[0].value==='▶ Серия 2 · Second'&&lastScroll.content.childrenList[1].childrenList[2].value.includes('6:40'),'server resume status and time shown');
    var cancelled=0,evt={type:'click',preventDefault:()=>cancelled++,stopImmediatePropagation:()=>cancelled++,stopPropagation:()=>cancelled++};
    buttons[1].handlers['native:click'](evt);
    check(selects.at(-1).title==='KinoPub · Качество'&&selects.at(-1).items.some(v=>v.title==='720p'),'direct quality button opens options');
    selects.at(-1).onSelect(selects.at(-1).items.find(v=>v.title==='720p'));
    check(JSON.parse(storage.getItem('kinopub_pro_choice_123')).quality===720,'quality preference persisted');
    check(buttons[1].value.includes('720p'),'quality label updated');
    check(lastHead.childrenList[1].style.includes('flex-wrap:nowrap')&&buttons[0].style.includes('text-overflow:ellipsis'),'header remains one row with truncation');
    buttons[0].handlers['hover:enter']();
    check(selects.at(-1).title==='KinoPub · Озвучка'&&selects.at(-1).items.length===2,'direct voice opens options');
    selects.at(-1).onSelect(selects.at(-1).items[1]);
    check(JSON.parse(storage.getItem('kinopub_pro_choice_123')).voice.length>0,'voice preference persisted');
    lastScroll.content.childrenList[0].handlers['hover:enter']();await drain();
    check(requests[0].url.endsWith('/v1/items/media-links')&&requests[0].data.mid===456,'media links requested only on playback');
    reply({files:fs,audios:[a]});await drain();
    check(plays.length===1&&plays[0].url==='https://example.invalid/720-hls2.mp4'&&Object.keys(plays[0].quality).join(',')==='720p','selected quality cannot be overridden by global player preference');
    check(plays[0].timeline.time===0,'completed episode starts from beginning');
    var switched=0,tracks=[{name:'01. Original',selected:true,enabled:true},{name:'02 - Студия',selected:false}];
    Object.defineProperty(tracks[1],'enabled',{set:v=>{if(v)switched++;}});
    listeners['player:start'](plays[0]);listeners['video:tracks']({tracks});
    check(switched===1&&tracks[1].selected&&!tracks[0].selected,'real Lampa HLS enabled setter receives selected track, not array index');
    listeners['video:tracks']({tracks});check(switched===1,'track applied only once');
    var reserves=[];plays[0].error({},u=>reserves.push(u));plays[0].error({},u=>reserves.push(u));plays[0].error({},u=>reserves.push(u));check(reserves.join(',')==='https://example.invalid/720.m3u8,https://example.invalid/720-hls4.mp4','bounded HLS fallback preserves exact quality');
    listeners['player:external'](plays[0]);check(notices.some(v=>v.includes('Внешний плеер: выберите')),'external launch reports manual selection limitation');
    plays[0].timeline.handler(20,200,1000);await drain();check(requests.length===0,'replaying completed episode does not reset its status');
    lastScroll.content.childrenList[1].handlers['hover:enter']();await drain();reply({files:fs,audios:[]});await drain();
    check(plays.length===1&&notices.some(x=>x.includes('Озвучка')||x.includes('озвучка недоступна')),'unavailable requested voice fails closed');
    lastFilter.onSelect('filter',{stype:'voice'},{index:0});
    store.set('kinopub_pro_stream_mode','http');
    lastScroll.content.childrenList[1].handlers['hover:enter']();await drain();reply({files:fs,audios:[]});await drain();
    check(plays.length===2&&plays[1].timeline.time===400&&plays[1].url==='https://example.invalid/720.mp4','resume and explicit HTTPS MP4 mode');
    plays[1].timeline.handler(40,400,1000);await drain();check(requests.length===0,'seeded resume position does not write');
    plays[1].timeline.handler(50,500,1000);await drain();
    check(requests[0].url.endsWith('/v1/watching/marktime')&&requests[0].data.time===500&&requests[0].data.video===2,'native timeline writes changed observed position only');
    reply({status:200});await drain();
    lastScroll.content.childrenList[0].handlers['hover:enter']();await drain();requests.shift().error({status:403,responseJSON:{}});await drain();check(plays.length===2,'failed fresh link request does not launch cached URL');
    settings.kinopub_pro_diagnostics.onChange();check(selects.at(-1).items.some(v=>v.title==='HTTP: 403')&&!JSON.stringify(selects.at(-1).items).includes('example.invalid'),'diagnostic contains no media URL');
    lastScroll.content.childrenList[0].handlers['hover:long']();
    check(selects.at(-1).items[0].title==='Снять отметку просмотра','long press offers explicit reset');
    selects.at(-1).onSelect(selects.at(-1).items[0]);await drain();
    check(requests[0].url.endsWith('/v1/watching')&&requests[0].data.video===1&&requests[0].data.season===1,'fresh episode status before mutation');
    reply(watching);await drain();
    check(requests[0].url.endsWith('/v1/watching/toggle')&&requests[0].data.video===1,'single explicit toggle with episode number');
    reply({status:200,watched:0});await drain();
    watching.item.seasons[0].episodes[0].status=-1;watching.item.seasons[0].episodes[0].time=0;reply(watching);await drain();
    check(lastScroll.content.childrenList[0].childrenList[0].value==='Серия 1 · Pilot','status reread after toggle');
    shelf.childrenList[1].handlers['native:click'](evt);
    check(lastScroll.content.childrenList.length===1&&lastScroll.content.childrenList[0].childrenList[0].value.includes('Next'),'season button updates episode list');
    lastFilter.onSearch('Другой');await drain();view.destroy();reply({items:[{id:999,title:'Другой'}]});await drain();
    check(requests.length===0,'destroy ignores stale search result');
    settings.kinopub_pro_logout.onChange();check(storage.getItem('kinopub_pro_token')===null,'logout clears token');
    return results;
}
if(typeof module!=='undefined'){
    module.exports=run;
    if(require.main===module)run(require('node:fs').readFileSync(require('node:path').join(__dirname,'../kinopub.js'),'utf8')).then(r=>r.forEach(x=>console.log('PASS '+x))).catch(e=>{console.error(e);process.exitCode=1;});
}
