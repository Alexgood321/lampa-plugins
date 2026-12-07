/* Run: node tests/kinopub-pro-alpha.test.js */
async function run(src) {
    var store=new Map(),settings={},listeners={},components={},requests=[],timers=[],notices=[],modals=[],selects=[],plays=[],pushes=[],filters={},active=null,results=[];
    var storage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
    function check(v,m){if(!v)throw Error(m);results.push(m);}
    function Node(markup,empty){this.markup=markup||'';this.length=empty?0:1;this.childrenList=[];this.handlers={};this.hidden=false;this.value='';var self=this;this[0]={addEventListener:function(k,fn,capture){self.handlers['native:'+k]=fn;self.capture=capture;}};}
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
    var fs=[{quality:'720p',url:{hls:'https://example.invalid/720.m3u8'}},{quality:'1080p',url:{hls:'https://example.invalid/1080.m3u8'}}];
    reply({item:{title:'Тест',seasons:[{number:1,episodes:[{id:456,number:1,title:'Pilot',audios:[a],files:fs},{id:457,number:2,title:'Second',files:fs}]},{number:2,episodes:[{id:458,number:1,title:'Next',files:fs}]}]}});await drain();
    var buttons=lastHead.childrenList.slice(1);
    check(buttons.length===4&&buttons.every(x=>!x.hidden&&x.capture===true),'independent visible header buttons with real DOM capture handlers');
    check(filters.filter.length===0,'stock filter is disabled');
    check(lastScroll.content.childrenList.length===2&&lastScroll.content.childrenList[0].childrenList[0].value==='Серия 1 · Pilot','numbered episode rows');
    buttons[0].handlers['hover:enter']();
    check(selects.length===1&&selects[0].items.map(v=>v.key).join(',')==='season,voice,quality','remote filter opens categories');
    var cancelled=0,evt={type:'click',preventDefault:()=>cancelled++,stopImmediatePropagation:()=>cancelled++,stopPropagation:()=>cancelled++};
    buttons[0].handlers['native:click'](evt);
    check(selects.length===1&&cancelled===3,'capture click consumed without duplicate menu');
    selects.at(-1).onBack();
    buttons[3].handlers['native:click'](evt);
    check(selects.at(-1).title==='KinoPub · Качество'&&selects.at(-1).items.some(v=>v.title==='720p'),'direct quality button opens options');
    selects.at(-1).onSelect(selects.at(-1).items.find(v=>v.title==='720p'));
    check(JSON.parse(storage.getItem('kinopub_pro_choice_123')).quality===720,'quality preference persisted');
    check(buttons[3].value.includes('720p'),'quality label updated');
    buttons[2].handlers['hover:enter']();
    check(selects.at(-1).title==='KinoPub · Озвучка'&&selects.at(-1).items.length===2,'direct voice opens options');
    selects.at(-1).onSelect(selects.at(-1).items[1]);
    check(JSON.parse(storage.getItem('kinopub_pro_choice_123')).voice.length>0,'voice preference persisted');
    lastScroll.content.childrenList[0].handlers['hover:enter']();await drain();
    check(requests[0].url.endsWith('/v1/items/media-links')&&requests[0].data.mid===456,'media links requested only on playback');
    reply({files:fs,audios:[a]});await drain();
    check(plays.length===1&&plays[0].url==='https://example.invalid/720.m3u8'&&plays[0].quality['1080p'],'selected quality and alternate resolutions passed to player');
    lastScroll.content.childrenList[1].handlers['hover:enter']();await drain();reply({files:fs,audios:[]});await drain();
    check(plays.length===1&&notices.some(x=>x.includes('Озвучка')||x.includes('озвучка недоступна')),'unavailable requested voice fails closed');
    buttons[1].handlers['native:click'](evt);
    check(selects.at(-1).title==='KinoPub · Сезон','direct season button opens options');
    selects.at(-1).onSelect(selects.at(-1).items[1]);
    check(lastScroll.content.childrenList.length===1&&lastScroll.content.childrenList[0].childrenList[0].value.includes('Next'),'season switch updates episode list');
    lastFilter.onSearch('Другой');await drain();view.destroy();reply({items:[{id:999,title:'Другой'}]});await drain();
    check(requests.length===0,'destroy ignores stale search result');
    settings.kinopub_pro_logout.onChange();check(storage.getItem('kinopub_pro_token')===null,'logout clears token');
    return results;
}
if(typeof module!=='undefined'){
    module.exports=run;
    if(require.main===module)run(require('node:fs').readFileSync(require('node:path').join(__dirname,'../kinopub.js'),'utf8')).then(r=>r.forEach(x=>console.log('PASS '+x))).catch(e=>{console.error(e);process.exitCode=1;});
}
