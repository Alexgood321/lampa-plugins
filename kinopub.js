/* KinoPub Pro 0.1.12-alpha. Independent Lampa source; official API.
 * Compatibility mode uses publicly distributed XBMC application credentials; no public proxy or telemetry.
 * Experimental: direct CORS and audio selection require device validation.
 */
(function () {
    'use strict';
    var VERSION = '0.1.12-alpha', BASE = 'https://api.service-kp.com';
    // Application identity distributed in existing public Kodi-style clients; not a user session.
    // Provider permission and current live compatibility are not confirmed.
    var COMPAT_CLIENT = {id:"xbmc",secret:"cgg3gtifu46urtfp2zp1nqtba0k2ezxh"};
    function client(){return read('client')||COMPAT_CLIENT;}
    var PREFIX = 'kinopub_pro_', ICON = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="22" height="22" rx="5" fill="#287b60"/><path d="M9 6v12l9-6z" fill="#fff"/></svg>';
    var epoch = 0, authRun = 0, openRun = 0, refresh = null, pending = null, timer = null;
    function read(key) { try { return JSON.parse(localStorage.getItem(PREFIX+key) || 'null'); } catch (_) { return null; } }
    function write(key, value) { if (value === null) localStorage.removeItem(PREFIX+key); else localStorage.setItem(PREFIX+key, JSON.stringify(value)); }
    function notify(s) { Lampa.Noty.show('KinoPub: '+s); }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
    function request(path, data, method, token) {
        return new Promise(function(resolve,reject){
            $.ajax({url:BASE+path,method:method||'GET',data:data||{},dataType:'json',timeout:15000,cache:false,
                headers:token?{Authorization:'Bearer '+token}:{},success:function(r){if(r&&r.error)reject({code:r.error,status:400});else resolve(r);},
                error:function(xhr){var body=xhr.responseJSON; if(!body){try{body=JSON.parse(xhr.responseText||'{}');}catch(_){body={};}}reject({status:xhr.status,code:(body||{}).error||''});}});
        });
    }
    function oauth(path, grant, extra) {
        var c=client();
        if(!c||!c.id||!c.secret) return Promise.reject({code:'missing_client'});
        return request('/oauth2/'+path,$.extend({grant_type:grant,client_id:c.id,client_secret:c.secret},extra||{}),'POST');
    }
    function saveToken(t, generation) {
        if(generation!==epoch) throw {code:'cancelled'};
        if(!t.access_token||!t.refresh_token||!(Number(t.expires_in)>0)) throw {code:'bad_response'};
        write('token',{access:t.access_token,refresh:t.refresh_token,until:Date.now()+Number(t.expires_in)*1000});
        return t.access_token;
    }
    function access(force) {
        var t=read('token'), g=epoch;
        if(!t) return Promise.reject({code:'not_authorized'});
        if(!force&&t.until>Date.now()+60000) return Promise.resolve(t.access);
        if(refresh) return refresh;
        var job=oauth('token','refresh_token',{refresh_token:t.refresh}).then(function(r){return saveToken(r,g);});
        refresh=job.then(function(v){if(g===epoch)refresh=null;return v;},function(e){if(g===epoch){refresh=null;if(e.code==='invalid_grant')write('token',null);}throw e;});
        return refresh;
    }
    function api(path, data, method) {
        var g=epoch;
        function send(token){if(g!==epoch)throw {code:'cancelled'};return request('/v1/'+path,data,method||'GET',token);}
        return access(false).then(send).catch(function(e){if(e.status===401&&g===epoch)return access(true).then(send);throw e;}).then(function(r){if(g!==epoch)throw {code:'cancelled'};return r;});
    }
    // Read-only interface for the one-time Sync Pro import. Never export
    // OAuth tokens, playback URLs, account passwords or arbitrary API access.
    function createImportReader(){
        var run=0,session=null,scope=null;
        function error(code){throw Error(code);}
        function valid(){return session!==null&&session.epoch===epoch&&!!read('token');}
        function scalar(x){return typeof x==='string'||typeof x==='number'||typeof x==='boolean'?x:null;}
        function pick(x,keys){if(!x||typeof x!=='object'||Array.isArray(x))return null;var r={};keys.forEach(function(k){if(Object.prototype.hasOwnProperty.call(x,k))r[k]=scalar(x[k]);});return r;}
        function item(x){return pick(x,['id','type','year','imdb','title','kinopoisk']);}
        function folder(x){return pick(x,['id','count','updated']);}
        function pagination(x){return pick(x,['total','current','perpage','total_items']);}
        function account(r){
            var u=r&&r.user;
            if(Number(r&&r.status)!==200||!u||typeof u.username!=='string'||!u.username.trim()||u.username.length>250)error('account_unverified');
            var reg=scalar(u.reg_date);if(reg===null||!/^[1-9]\d{0,15}$/.test(String(reg)))error('account_unverified');
            return JSON.stringify([u.username,String(reg)]);
        }
        async function open(){
            if(!read('token'))error('not_authorized');
            var g=epoch,n=++run,r=await api('user');
            if(g!==epoch||n!==run||!read('token'))error('scope_changed');
            scope=account(r);session={epoch:g,id:String(g)+':'+String(n)};
            return {scope:scope,session:session.id};
        }
        function context(){return valid()?{scope:scope,session:session.id}:null;}
        async function get(path,params){
            if(!valid())error('scope_changed');
            var c=session,expected=scope,q={},isFolder=/^bookmarks\/[1-9]\d{0,11}$/.test(path),isItem=/^items\/[1-9]\d{0,11}$/.test(path);
            if(!['user','bookmarks','history'].includes(path)&&!isFolder&&!isItem)error('read_only_path');
            if(isFolder||path==='history'){
                var page=Number(params&&params.page||1),perpage=Number(params&&params.perpage||50);
                if(!Number.isSafeInteger(page)||page<1||page>100||!Number.isSafeInteger(perpage)||perpage<1||perpage>100)error('pagination_invalid');
                q={page:page,perpage:perpage};
            }
            if(isItem)q={nolinks:1};
            var r=await api(path,q,'GET');
            if(!valid()||session!==c||expected!==scope)error('scope_changed');
            var out={status:r&&r.status};
            // Successful authenticated read may omit redundant body status.
            // Normalize only documented shapes, and never explicit failure.
            if(r&&typeof r==='object'&&!Array.isArray(r)&&r.status===undefined&&!r.error&&r.success!==false&&r.secuses!==false){
                if((path==='bookmarks'&&Array.isArray(r.items))||
                   (isFolder&&Array.isArray(r.items)&&r.folder&&String(r.folder.id)===path.split('/')[1])||
                   (isItem&&r.item&&String(r.item.id)===path.split('/')[1]&&typeof r.item.type==='string'))out.status=200;
            }
            if(r&&(r.success===false||r.secuses===false))out.status=400;
            if(path==='user'){
                if(account(r)!==expected){session=null;scope=null;error('scope_changed');}
                out.user={username:'verified_account',reg_date:1};return out;
            }
            if(path==='bookmarks'||isFolder){
                out.items=Array.isArray(r.items)?r.items.map(path==='bookmarks'?folder:item):null;
                if(isFolder){out.folder=folder(r.folder);if(r.pagination)out.pagination=pagination(r.pagination);}
                return out;
            }
            if(path==='history'){
                // The authenticated GET has already succeeded at the HTTP
                // transport. Some history envelopes omit the redundant JSON
                // status. Only accept that variant with a complete list and
                // pagination object; explicit error statuses are never changed.
                // Sync Pro still validates cardinality, rows and both account reads.
                if(r&&typeof r==='object'&&!Array.isArray(r)&&r.status===undefined&&
                    !r.error&&r.success!==false&&r.secuses!==false&&Array.isArray(r.history)&&
                    r.pagination&&typeof r.pagination==='object'&&!Array.isArray(r.pagination)){
                    var p=r.pagination;
                    if(['total','current','perpage','total_items'].every(function(k){
                        return (typeof p[k]==='number'||typeof p[k]==='string')&&/^\d{1,8}$/.test(String(p[k]));
                    }))out.status=200;
                }
                if(r&&(r.success===false||r.secuses===false))out.status=400;
                out.history=Array.isArray(r.history)?r.history.map(function(x){
                    if(!x||typeof x!=='object'||Array.isArray(x))return null;
                    var row=pick(x,['counter','first_seen','last_seen','time','deleted']);
                    if(!row)return null;
                    // The documented active history listing does not require
                    // a deleted field. Missing means no deletion marker in this
                    // list, not proof of completion or an unwatched state.
                    // Explicit null, unknown values and true are not rewritten.
                    if(!Object.prototype.hasOwnProperty.call(x,'deleted'))row.deleted=false;
                    row.item=item(x.item);row.media=pick(x.media,['id','number','snumber','duration']);return row;
                }):null;out.pagination=pagination(r.pagination);return out;
            }
            out.item=item(r.item);return out;
        }
        return Object.freeze({version:1,open:open,context:context,get:get});
    }
    function report(e){if(e&&e.code==='cancelled')return;var m={missing_client:'Настройте собственный OAuth-клиент',not_authorized:'Требуется авторизация',invalid_client:'Неверные реквизиты OAuth',invalid_grant:'Сессия истекла, войдите снова',bad_response:'Неожиданный ответ API'};notify(m[e&&e.code]||(e&&e.status===0?'Нет связи с API или ограничение CORS': 'Ошибка API'+(e&&e.status?' (HTTP '+e.status+')':'')));}
    function stopAuth(){authRun++;if(timer)clearTimeout(timer);timer=null;}
    function logout(){epoch++;openRun++;stopAuth();refresh=null;pending=null;write('token',null);notify('Локальная сессия удалена');}
    // Fixed QR for https://kino.pub/device, generated locally. No user code or token in QR.
    function deviceQR(uri){
        if(uri.replace(/\/$/,'')!=='https://kino.pub/device')return '';
        var rows=["000000000000000000000000000000000","000000000000000000000000000000000","000000000000000000000000000000000","000000000000000000000000000000000","000011111110100011100011111110000","000010000010100001001010000010000","000010111010111011000010111010000","000010111010000001011010111010000","000010111010111010100010111010000","000010000010000110101010000010000","000011111110101010101011111110000","000000000000010011010000000000000","000010011111110110111100101110000","000000101000101000010001111100000","000000110011100001011101010010000","000011111001011100000010111110000","000000001011000110010011000010000","000010001100111000111000100100000","000011000010110111011100111110000","000010010100001100001001011010000","000010110010101001011111101100000","000000000000100110011000101100000","000011111110110100101010100010000","000010000010101011011000100100000","000010111010111010111111100110000","000010111010110000100110000110000","000010111010001010001100111110000","000010000010001000100001101110000","000011111110111011111000010010000","000000000000000000000000000000000","000000000000000000000000000000000","000000000000000000000000000000000","000000000000000000000000000000000"], path='';
        rows.forEach(function(row,y){for(var x=0;x<row.length;x++)if(row.charAt(x)==='1')path+='M'+x+' '+y+'h1v1h-1z';});
        return '<svg aria-label="kino.pub/device" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 33 33" width="160" height="160" style="display:block;margin:.5em auto;max-width:45%;height:auto" shape-rendering="crispEdges"><rect width="33" height="33" fill="#fff"/><path d="'+path+'" fill="#000"/></svg>';
    }
    function authenticate(done){
        stopAuth();epoch++;refresh=null;var run=authRun,g=epoch;
        oauth('device','device_code').then(function(d){
            if(run!==authRun||g!==epoch)return;
            if(!d.code||!d.user_code||!Number(d.expires_in))throw {code:'bad_response'};
            var uri=String(d.verification_uri||'https://kino.pub/device');
            if(!/^https:\/\/(?:kino\.pub|kino\.watch)\/device\/?$/.test(uri))throw {code:'bad_response'};
            var delay=Math.max(5,Number(d.interval)||5)*1000, end=Date.now()+Number(d.expires_in)*1000;
            var html=$('<div style="text-align:center;padding:1em"><div>Откройте на телефоне или компьютере:</div><div class="kp-url" style="margin:.5em 0"></div><div>Войдите в аккаунт и подтвердите 2FA, затем введите код:</div><div class="kp-code" style="font-size:2em;font-weight:bold;margin:.6em 0"></div><div>Ожидание подтверждения…</div></div>');
            html.find('.kp-url').text(uri);html.find('.kp-code').text(d.user_code);var qr=deviceQR(uri);if(qr)html.find('.kp-url').after(qr);
            function close(){stopAuth();Lampa.Modal.close();Lampa.Controller.toggle('content');}
            Lampa.Modal.open({title:'Авторизация KinoPub',html:html,size:'medium',onBack:close});
            function poll(){
                if(run!==authRun||g!==epoch)return;
                if(Date.now()>=end){close();notify('Код истёк');return;}
                oauth('device','device_token',{code:d.code}).then(function(t){
                    if(run!==authRun||g!==epoch)return;
                    saveToken(t,g);close();notify('Авторизация выполнена');api('device/notify',{title:'KinoPub Pro',hardware:'Lampa',software:'KinoPub Pro '+VERSION},'POST').catch(function(){});if(done)done();
                }).catch(function(e){
                    if(run!==authRun||g!==epoch)return;
                    if(e.code==='authorization_pending'||e.code==='slow_down'||e.status===0||e.status===429||e.status>=500){
                        if(e.code!=='authorization_pending')delay=Math.min(60000,delay+5000);
                        timer=setTimeout(poll,delay);
                    }else{close();report(e);}
                });
            }
            timer=setTimeout(poll,delay);
        }).catch(report);
    }
    function choose(title, items, selected, back){
        if(!items.length){notify('Нет доступных вариантов');if(back)back();return;}
        Lampa.Select.show({title:title,items:items,onSelect:selected,onBack:back||function(){Lampa.Controller.toggle('content');}});
    }
    function normalize(s){return String(s||'').toLowerCase().replace(/ё/g,'е').replace(/[^a-zа-я0-9]+/g,' ').trim();}
    function audioLabel(a){return [a.author&&a.author.title,a.type&&a.type.title,a.lang,a.codec,a.channels? a.channels+' ch':''].filter(Boolean).join(' · ')||'Дорожка '+a.index;}
    function voiceKey(a){return JSON.stringify([a.author&&(a.author.id||a.author.title)||'',a.type&&(a.type.id||a.type.title)||'',a.lang||'',a.codec||'',a.channels||'',a.author||a.type||a.lang?'':a.index]);}
    function allAudioEnabled(){var v=Lampa.Storage.get(PREFIX+'all_audio',false);return v===true||v==='true'||v===1||v==='1';}
    function streamMode(){var m=Lampa.Storage.get(PREFIX+'stream_mode','auto');return ['auto','hls2','hls','hls4','http'].indexOf(m)>=0?m:'auto';}
    function safeMediaURL(v){return typeof v==='string'&&/^https:\/\/[^\s/@:?#]+(?::\d+)?(?:[/?#]|$)/i.test(v)&&!/\s/.test(v);}
    function streams(f,mode){
        var out=[],u=f.urls||{},legacy=f.url||{},order=mode==='auto'?['hls2','hls','hls4']: [mode];
        order.forEach(function(k){var url=u[k]||legacy[k];if(safeMediaURL(url)&&!out.some(function(x){return x.url===url;}))out.push({url:url,format:k});});
        if(mode==='auto'&&safeMediaURL(typeof legacy==='string'?legacy:null)&&!out.length)out.push({url:legacy,format:'direct'});
        return out;
    }
    function stream(f){return streams(f,streamMode())[0];}
    var lastPlayback={stage:'idle'},voiceState='Не выбрана',voiceSerial=0;
    function playbackReport(stage,format,quality,status){lastPlayback={stage:stage,format:format||'',quality:quality||0,status:Number(status)||0};}
    function resolution(f){var q=String(f.quality||f.q||'').toLowerCase();return q==='4k'?2160:(parseInt(q,10)||Number(f.h)||0);}
    function filesOf(media){return Array.isArray(media.files)?media.files:[];}
    function audiosOf(media){return Array.isArray(media.audios)?media.audios:[];}
    function distinct(values){return values.filter(function(v,i){return values.indexOf(v)===i;});}
    function searchItems(movie, query){
        var original=movie.original_title||movie.original_name||'', title=query||movie.title||movie.name||original;
        var year=String(movie.release_date||movie.first_air_date||movie.year||'').slice(0,4);
        var names=distinct([normalize(title),normalize(original)].filter(Boolean));
        function match(x){var n=String(x.title||'').split(' / ').map(normalize);return names.some(function(v){return n.indexOf(v)>=0;});}
        function kind(x){var want=movie.name&&!movie.title||movie.first_air_date||movie.media_type==='tv';var t=String(x.type||'').toLowerCase();return want?/^(serial|tv|series|docuserial|tvshow|anime|concert)$/.test(t):/^(movie|film|documovie|concert|animation|short)$/.test(t);}
        function score(x){return (match(x)?100:0)+(year&&String(x.year)===year?30:0)+(kind(x)?10:0);}
        function run(q){return api('items/search',{q:q,field:'title',perpage:40}).then(function(r){return Array.isArray(r.items)?r.items:[];});}
        if(!title)return Promise.reject({code:'bad_response'});
        return run(title).then(function(list){if(!query&&original&&normalize(original)!==normalize(title)&&!list.some(match))return run(original).then(function(other){return list.concat(other);});return list;}).then(function(list){
            var seen={};list=list.filter(function(x){var id=String(x.id);if(!/^\d+$/.test(id)||seen[id])return false;seen[id]=1;return true;}).sort(function(a,b){return score(b)-score(a);});
            var exact=list.filter(function(x){return !query&&match(x)&&year&&String(x.year)===year&&kind(x);});
            return {items:list,exact:exact.length===1?exact[0]:null};
        });
    }
    // Shared presentation v1. The authoritative status is supplied by Sync Pro;
    // a local provider observation is only a fallback, never a cloud write.
    function episodeUiV1(view){
        var v=view||{},status=['done','inferred','started','none','unknown'].indexOf(v.status)>=0?v.status:'unknown';
        var colors={done:['#244d38','#40b97d','#78e5a8'],inferred:['#2b4335','#40b97d','#78e5a8'],started:['#57442c','#d9a143','#e7b457'],none:['','',''],unknown:['','','']};
        var c=colors[status],complete=status==='done'||status==='inferred';
        function time(n){n=Math.floor(n);var h=Math.floor(n/3600),m=Math.floor(n/60)%60,s=n%60;return (h?h+':'+('0'+m).slice(-2):m)+':'+('0'+s).slice(-2);}
        var p=typeof v.percent==='number'&&isFinite(v.percent)?Math.max(0,Math.min(100,v.percent)):null;
        var label=status==='done'?'Просмотрено':status==='inferred'?'Предположительно просмотрено':status==='started'?'Просмотр начат':status==='none'?'Не просмотрено':'Нет данных просмотра';
        if(status==='started'&&typeof v.position_seconds==='number'&&v.position_seconds>=0&&typeof v.duration_seconds==='number'&&v.duration_seconds>0)
            label=time(v.position_seconds)+' / '+time(v.duration_seconds)+(p!==null?' · '+Math.round(p)+'%':'');
        else if(status==='started')label+=' · без таймкода';
        if(v.local===true)label+=' · локально';
        if(v.pending===true)label+=' · ожидает синхронизации';
        return {status:status,complete:complete,label:label,percent:status==='started'?p:null,
            rowStyle:c[0]?'background-color:'+c[0]+';border-left:3px solid '+c[1]+';box-shadow:inset 0 0 0 1px '+c[1]+';':'',
            color:c[2]||'rgba(255,255,255,.62)',icon:complete?'<path d="M4 12.5l5.1 5.1L20 6.7"/>':status==='started'?'<path d="M9 5l10 7-10 7z"/>':'<circle cx="12" cy="12" r="8"/>',
            action:complete?'Снять отметку просмотра':'Отметить просмотренной'};
    }
    function episodeUiButtonV1(row,view,invoke){
        var ui=episodeUiV1(view);
        row.attr('data-lsp-episode-state',ui.status).attr('style',ui.rowStyle);
        var status=$('<div class="lsp-online-status-v1" style="display:flex;align-items:center;gap:.45em;font-size:.85em;min-width:0"></div>');
        var badge=$('<span role="button" class="lsp-online-mark-v1" tabindex="0" style="display:inline-flex;align-items:center;justify-content:center;flex:0 0 2em;height:2em;border-radius:50%;border:1px solid currentColor;cursor:pointer"><svg viewBox="0 0 24 24" style="width:1.15em;height:1.15em;fill:none;stroke:currentColor;stroke-width:2.3;pointer-events:none">'+ui.icon+'</svg></span>');
        badge.attr('aria-label',ui.action).attr('title',ui.action);
        var last=-Infinity;
        function action(e){
            if(e){if(e.preventDefault)e.preventDefault();if(e.stopImmediatePropagation)e.stopImmediatePropagation();if(e.stopPropagation)e.stopPropagation();}
            var now=Date.now();if(now-last<250)return;last=now;if(invoke)invoke();
        }
        badge.on('hover:enter',action);badge.on('keydown',function(e){if(e&&(e.key==='Enter'||e.key===' '))action(e);});
        if(badge[0]&&badge[0].addEventListener)badge[0].addEventListener('click',action,true);else badge.on('click',action);
        status.attr('style','display:flex;align-items:center;gap:.45em;font-size:.85em;color:'+ui.color);
        status.append(badge);status.append($('<span></span>').text(ui.label));row.append(status);
        if(ui.percent!==null){var bar=$('<div style="height:4px;background:rgba(255,255,255,.16);margin-top:.4em;border-radius:4px"></div>');bar.append($('<div></div>').attr('style','height:4px;background:#40b97d;border-radius:4px;width:'+ui.percent+'%'));row.append(bar);}
        return ui;
    }
    function kinoCanonicalMedia(movie,context,serial){
        movie=movie||{};context=context||{};
        var id=String(movie.tmdb_id||movie.id||''),source=String(movie.source||'').toLowerCase();
        if(!/^[1-9]\d{0,11}$/.test(id)||movie.tmdb_id&&movie.id&&String(movie.id)!==id)return '';
        if(!/^(tmdb|themoviedb)$/.test(source)){
            if(source||String(context.id||'')!==id||! /^(tmdb|themoviedb)$/i.test(String(context.source||'')))return '';
        }
        var expected=serial?'tv':'movie',types=[];
        [movie.media_type,movie.type,context.method].forEach(function(v){if(v==='series')v='tv';if(v==='tv'||v==='movie')types.push(v);});
        if(movie.first_air_date||typeof movie.number_of_seasons==='number')types.push('tv');if(movie.release_date)types.push('movie');
        if(!types.length||types.some(function(k){return k!==expected;}))return '';
        return 'tmdb:'+expected+':'+id;
    }
    function sourceComponent(object){
        var self=this,movie=object.movie||{},scroll=new Lampa.Scroll({mask:true,over:true}),explorer=new Lampa.Explorer(object),filter=new Lampa.Filter(object),html=$('<div></div>');
        var dead=false,started=false,seq=0,playSeq=0,busy=false,item=null,seasons=[],choice={season:'',voice:'',quality:0},storageKey='',focusIndex=0,filterRows=[],filterMenuOpen=false,controls={},header=null,seasonShelf=null,watch=Object.create(null),watchReady=false,watchBusy=false,watchRun=0,watchEpoch=epoch,selectedId=null,userTouched=false,watchDirty=false,progressJob=Promise.resolve();
        var sharedStamp='',sharedVerified=false,verifiedSeasons=Object.create(null),manualEpisodes=Object.create(null),sharedRun=0,sharedUnsubscribe=null,progressSerial=0;
        function current(n){return !dead&&n===seq;}
        function syncApi(){var api=window.LampaSyncPro;return api&&api.episodeViewVersion===1&&typeof api.getEpisodeView==='function'?api:null;}
        function syncStamp(){var api=syncApi(),st=api&&typeof api.status==='function'?api.status():null;return st&&st.authenticated?JSON.stringify([st.device,st.email,epoch]):'';}
        function canonical(){return item?kinoCanonicalMedia(movie,object.syncCard,!!(item.seasons&&item.seasons.length)):'';}
        function episodeKey(ep,index,season){
            if(season==='movie')return seasons.length===1&&seasons[0].episodes.length===1?'movie':'';
            if(!/^(?:0|[1-9]\d{0,2})$/.test(String(season)))return '';
            var p=identity(ep,index,season),num=p&&p.video;
            if(!num&&season==='0')num=positiveInt(ep.number);
            if(!num)return '';
            var list=seasons.filter(function(x){return x.id===season;});
            if(list.length!==1||list[0].episodes.filter(function(x,i){var r=identity(x,i,season);return (r&&r.video||positiveInt(x.number))===num;}).length!==1)return '';
            return 's'+Number(season)+':e'+num;
        }
        function allowed(key){return !!(key&&sharedStamp&&sharedStamp===syncStamp()&&(manualEpisodes[key]||sharedVerified&&(key==='movie'||verifiedSeasons[key.split(':')[0]])));}
        function cloudView(ep,index,season){
            var api=syncApi(),key=episodeKey(ep,index,season),media=canonical();
            if(api&&media&&allowed(key)){var v=api.getEpisodeView(media,key);if(v&&v.known)return v;}
            return null;
        }
        function displayView(ep,index,season){
            var v=cloudView(ep,index,season);if(v)return v;
            var st=statusOf(ep,index,season);
            if(!st)return {status:'unknown'};
            if(st.status===1)return {status:'done',local:true};
            if(st.status===0)return {status:'started',local:true,position_seconds:st.duration>0?st.time:null,duration_seconds:st.duration>0?st.duration:null,percent:st.duration>0?st.time/st.duration*100:null};
            return {status:'none',local:true};
        }
        function redrawShared(){if(!dead&&item&&active()&&!busy&&!watchBusy&&!filterMenuOpen){buildList();focus();}}
        function checkShared(){
            var api=syncApi(),media=canonical(),stamp=syncStamp(),n=seq,w=++sharedRun,g=epoch,id=selectedId,source=item;
            if(!api||!media||!stamp||!item||String(item.id)!==String(id)||typeof api.verifyKinoPubCard!=='function')return;
            if(sharedStamp!==stamp){sharedVerified=false;verifiedSeasons=Object.create(null);manualEpisodes=Object.create(null);}
            sharedStamp=stamp;
            function valid(){return current(n)&&w===sharedRun&&g===epoch&&id===selectedId&&source===item&&stamp===syncStamp();}
            Promise.resolve(sharedVerified||api.verifyKinoPubCard(media,item.imdb)).then(function(ok){
                if(!valid())return false;
                sharedVerified=ok===true;
                if(!sharedVerified||choice.season==='movie')return sharedVerified;
                var season=choice.season,sn=Number(season),key='s'+sn,eps=visibleEpisodes();
                if(verifiedSeasons[key])return true;
                if(!/^(?:0|[1-9]\d{0,2})$/.test(season)||!eps.length||typeof api.verifyEpisodeNumbers!=='function')return false;
                var numbers=eps.map(function(ep,i){var k=episodeKey(ep,i,season);return k?Number(k.split(':e')[1]):null;});
                if(numbers.some(function(x){return x===null;}))return false;
                return Promise.resolve(api.verifyEpisodeNumbers(media,sn,numbers)).then(function(v){if(valid())verifiedSeasons[key]=v===true;return v;});
            }).then(function(){if(valid())redrawShared();}).catch(function(){});
            if(!sharedUnsubscribe&&typeof api.onChange==='function')sharedUnsubscribe=api.onChange(redrawShared);
        }
        function sharedMark(ep,index){
            var api=syncApi(),season=choice.season,key=episodeKey(ep,index,season),media=canonical(),stamp=syncStamp(),n=seq,g=epoch,id=selectedId;
            if(!api||!media||!key||!stamp||typeof api.markEpisode!=='function'){toggleEpisode(ep,index);return;}
            var view=displayView(ep,index,season),want=!(view.status==='done'||view.status==='inferred');
            function apply(){
                if(!current(n)||g!==epoch||id!==selectedId||!active()||choice.season!==season||stamp!==syncStamp()||media!==canonical())return;
                if(sharedStamp!==stamp){sharedVerified=false;verifiedSeasons=Object.create(null);manualEpisodes=Object.create(null);}
                sharedStamp=stamp;
                if(api.markEpisode(media,key,want)){manualEpisodes[key]=true;redrawShared();}
                else notify('Sync Pro: отметка не сохранена');
            }
            if(allowed(key)){apply();return;}
            Lampa.Select.show({title:'Подтвердить соответствие TMDB: '+esc(movie.title||movie.name||'')+' · '+key,
                items:[{title:'Отмена'},{title:want?'Подтвердить и отметить просмотренной':'Подтвердить и снять отметку',approve:true}],
                onBack:focus,onSelect:function(x){if(x&&x.approve)apply();focus();}});
        }
        function active(){var a=Lampa.Activity.active();return !dead&&a&&a.activity===self.activity;}
        function focus(){if(active())Lampa.Controller.toggle('content');}
        function loader(on){if(!dead&&self.activity)self.activity.loader(on);}
        function message(t){html.empty();$('<div class="online__title"></div>').text(t).appendTo(html);scroll.append(html);if(active())Lampa.Controller.enable('content');}
        function fail(e){if(dead)return;loader(false);message(e&&e.code==='not_authorized'?'Требуется авторизация в настройках KinoPub':'Не удалось получить данные KinoPub');report(e);focus();}
        function visibleEpisodes(){var season=seasons.filter(function(v){return v.id===choice.season;})[0]||seasons[0];return season?season.episodes:[];}
        function voiceOptions(){var out=[],seen={};visibleEpisodes().forEach(function(ep){audiosOf(ep).forEach(function(a){var k=voiceKey(a);if(!seen[k]){seen[k]=1;out.push({id:k,title:audioLabel(a)});}});});return [{id:'',title:'По умолчанию'}].concat(out);}
        function qualityOptions(){var values=[];visibleEpisodes().forEach(function(ep){filesOf(ep).forEach(function(f){var q=resolution(f);if(q)values.push(q);});});return [{id:0,title:'Авто (максимальное)'}].concat(distinct(values).sort(function(a,b){return b-a;}).map(function(q){return {id:q,title:q+'p'};}));}
        function save(){if(storageKey)try{write(storageKey,choice);}catch(_){}}
        function positiveInt(v){var n=Number(v);return Number.isInteger(n)&&n>0?n:0;}
        function identity(ep,index,season){
            var video=positiveInt(ep.number), sn=season==='movie'?0:positiveInt(season),mid=positiveInt(ep.id||ep.mid||ep.media_id);
            var mapped=mid&&watchReady&&watchEpoch===epoch&&watch['media:'+mid];
            if(mapped&&mapped.season===sn){if(video&&video!==mapped.video)return null;video=mapped.video;}
            // Never substitute array position in a write: the API accepts episode numbers.
            return positiveInt(selectedId)&&video&&(season==='movie'||sn)?{id:Number(selectedId),video:video,season:sn}:null;
        }
        function watchKey(p){return p.season+':'+p.video;}
        function params(p){var o={id:p.id,video:p.video};if(p.season)o.season=p.season;return o;}
        function statusOf(ep,index,season){
            var p=identity(ep,index,season);
            return watchReady&&watchEpoch===epoch&&p?watch[watchKey(p)]||null:null;
        }
        function timeLabel(n){n=Math.floor(Math.max(0,Number(n)||0));var h=Math.floor(n/3600),m=Math.floor(n/60)%60,v=n%60;return (h?h+':':'')+(h&&m<10?'0':'')+m+':'+(v<10?'0':'')+v;}
        function parseWatching(r){
            var data=r&&r.item;
            if(!data||String(data.id)!==String(selectedId)||Number(r.status)!==200)throw {code:'bad_response'};
            var out=Object.create(null);
            function add(ep,season){
                var p=positiveInt(selectedId)&&positiveInt(ep.number)?{id:Number(selectedId),video:positiveInt(ep.number),season:season==='movie'?0:positiveInt(season)}:null, status=Number(ep.status), duration=Number(ep.duration), time=Number(ep.time), updated=Number(ep.updated);
                if(!p||ep.status==null||ep.time==null||ep.duration==null||[-1,0,1].indexOf(status)<0||!isFinite(time)||time<0||!isFinite(duration)||duration<0)return;
                out[watchKey(p)]={status:status,time:Math.min(time,duration||time),duration:duration,updated:isFinite(updated)?updated:0};
                var mid=positiveInt(ep.id);if(mid)out['media:'+mid]=p;
            }
            if(Array.isArray(data.seasons))data.seasons.forEach(function(season){if(positiveInt(season.number)&&Array.isArray(season.episodes))season.episodes.forEach(function(ep){add(ep,String(season.number));});});
            else if(Array.isArray(data.videos))data.videos.forEach(function(ep){add(ep,'movie');});
            else throw {code:'bad_response'};
            return out;
        }
        function resumeTarget(){
            var ordered=[], partial=[];
            var api=syncApi(),media=canonical(),pointer=api&&media&&typeof api.getResume==='function'?api.getResume(media):null;
            if(pointer&&pointer.episode_key){
                for(var si=0;si<seasons.length;si++)for(var ei=0;ei<seasons[si].episodes.length;ei++){
                    var e=seasons[si].episodes[ei],v=cloudView(e,ei,seasons[si].id);
                    if(v&&v.status==='started'&&episodeKey(e,ei,seasons[si].id)===pointer.episode_key)return {season:seasons[si].id,index:ei,st:null};
                }
            }
            if(!watchReady||watchEpoch!==epoch)return null;
            seasons.forEach(function(season){season.episodes.forEach(function(ep,index){
                var st=statusOf(ep,index,season.id),v=cloudView(ep,index,season.id);
                if(v&&v.status==='none')st=null;
                else if(v&&(v.status==='done'||v.status==='inferred'))st={status:1,time:0,updated:st&&st.updated||0};
                else if(v&&v.status==='started')st={status:0,time:v.position_seconds||0,updated:st&&st.updated||0};
                var o={season:season.id,index:index,st:st};ordered.push(o);if(st&&st.status===0&&st.time>0)partial.push(o);
            });});
            partial.sort(function(a,b){return b.st.updated-a.st.updated;});
            if(partial.length)return partial[0];
            var latest=null;ordered.forEach(function(o,i){if(o.st&&o.st.status===1&&(!latest||o.st.updated>latest.st.updated))latest={i:i,st:o.st};});
            if(latest)for(var j=latest.i+1;j<ordered.length;j++)if(ordered[j].st&&ordered[j].st.status!==1)return ordered[j];
            return null;
        }
        function refreshWatching(restore){
            if(dead||!selectedId||watchBusy)return Promise.resolve(false);
            var n=seq,w=++watchRun,g=epoch,id=selectedId;
            return api('watching',{id:id}).then(function(r){
                if(!current(n)||w!==watchRun||g!==epoch)return false;
                watch=parseWatching(r);watchReady=true;watchEpoch=g;watchDirty=false;
                if(restore&&!userTouched){var target=resumeTarget();if(target){choice.season=target.season;focusIndex=target.index;}}
                buildFilter();buildList();checkShared();if(active()&&!filterMenuOpen)focus();return true;
            }).catch(function(e){if(current(n)&&w===watchRun&&g===epoch){watchReady=false;watch=Object.create(null);buildList();}return false;});
        }
        function toggleEpisode(ep,index){
            var p=identity(ep,index,choice.season), st=statusOf(ep,index,choice.season);
            if(!p||!st||watchBusy){notify('Статус просмотра недоступен');return;}
            var n=seq,g=epoch,want=st.status===1?0:1;
            Lampa.Select.show({title:'KinoPub · Серия '+p.video,items:[{title:want?'Отметить просмотренной':'Снять отметку просмотра',value:want}],onBack:focus,onSelect:function(){
                if(!current(n)||g!==epoch||watchBusy)return;
                watchBusy=true;watchRun++;
                // Toggle is non-idempotent: re-read state immediately before writing,
                // never retry an ambiguous mutation and never omit episode number.
                progressJob.catch(function(){}).then(function(){if(!current(n)||g!==epoch)throw {code:'cancelled'};return api('watching',params(p));}).then(function(r){
                    if(!current(n)||g!==epoch)throw {code:'cancelled'};
                    var fresh=parseWatching(r)[watchKey(p)];
                    if(!fresh)throw {code:'bad_response'};
                    if((fresh.status===1?1:0)===want)return;
                    return access(false).then(function(token){if(!current(n)||g!==epoch)throw {code:'cancelled'};return request('/v1/watching/toggle',params(p),'GET',token);}).then(function(result){
                        if(!result||Number(result.status)!==200||Number(result.watched)!==want)throw {code:'bad_response'};
                    });
                }).catch(function(e){if(current(n)&&g===epoch&&e.code!=='cancelled')notify('Не удалось подтвердить изменение статуса');}).then(function(){
                    if(!current(n)||g!==epoch)return;watchBusy=false;refreshWatching(false);
                });
            }});
        }
        function playbackTimeline(ep,index){
            var p=identity(ep,index,choice.season),st=statusOf(ep,index,choice.season),g=epoch,n=seq,serial=++progressSerial,shared=cloudView(ep,index,choice.season);
            if(!p)return null;
            var time=st&&st.status===0&&!(shared&&(shared.status==='done'||shared.status==='inferred'||shared.status==='none'))?st.time:0,duration=st?st.duration:0,initial=time,last=time;
            return {time:time,duration:duration,percent:duration?Math.min(99,Math.floor(time/duration*100)):0,
                handler:function(percent,position,length){
                    position=Math.floor(Number(position));length=Number(length);
                    // Timeline handler is invoked by Lampa's internal player.
                    // Do not write seeded/unmodified or unknown external positions.
                    if(dead||g!==epoch||n!==seq||serial!==progressSerial||!st||st.status===1||!isFinite(position)||!isFinite(length)||length<=0||position<10||position>length+2||position===initial||Math.abs(position-last)<5)return;
                    last=position;
                    var payload=params(p);payload.time=Math.min(position,Math.floor(length));
                    progressJob=progressJob.catch(function(){}).then(function(){
                        if(dead||g!==epoch||n!==seq||serial!==progressSerial||watchBusy)return;return api('watching/marktime',payload).then(function(r){
                            if(g===epoch&&current(n)&&r&&Number(r.status)===200){watchDirty=true;var c=Lampa.Controller.enabled&&Lampa.Controller.enabled();if(active()&&c&&c.name==='content'&&!filterMenuOpen&&!watchBusy)refreshWatching(false);}
                        });
                    }).catch(function(){});
                }};
        }
        function buildFilter(){
            var opts={season:seasons.map(function(s){return {id:s.id,title:s.title};}),voice:voiceOptions(),quality:qualityOptions()};
            Object.keys(opts).forEach(function(k){if(!opts[k].some(function(v){return v.id===choice[k];}))choice[k]=opts[k][0]?opts[k][0].id:'';});
            var keys=(item&&item.seasons&&item.seasons.length?['season']:[]).concat(['voice','quality']);
            filterRows=keys.map(function(k){var selected=opts[k].filter(function(v){return v.id===choice[k];})[0];return {title:{season:'Сезон',voice:'Озвучка',quality:'Качество'}[k],subtitle:selected?selected.title:'По умолчанию',stype:k,noselect:true,items:opts[k].map(function(v,i){return {title:v.title,index:i,selected:v.id===choice[k]};})};});
            updateControls();
            filter.onSelect=function(type,a,b){if(dead||type!=='filter'||!a||!b||!opts[a.stype]||!opts[a.stype][b.index])return;userTouched=true;choice[a.stype]=opts[a.stype][b.index].id;playSeq++;busy=false;loader(false);if(a.stype==='season'){var target=resumeTarget();focusIndex=target&&target.season===choice.season?target.index:0;}buildFilter();save();buildList();checkShared();focus();};
        }
        function updateControls(){
            ['voice','quality'].forEach(function(k){
                var button=controls[k],row=filterRows.filter(function(v){return v.stype===k;})[0];
                if(!button)return;button.toggleClass('hide',!row);if(row){var label=row.subtitle;if(k==='voice')label=allAudioEnabled()?'В плеере':label==='По умолчанию'?'Авто':label.split(' · ').slice(0,2).join(' · ');if(k==='quality'&&label==='Авто (максимальное)')label='Авто';button.text((k==='voice'?'Озвучка: ':'Качество: ')+label+' ▾');button.attr('title',row.title+': '+row.subtitle);}
            });
            if(!seasonShelf)return;
            seasonShelf.empty();var row=filterRows.filter(function(v){return v.stype==='season';})[0];
            seasonShelf.toggleClass('hide',!row);
            if(row)row.items.forEach(function(v){
                var b=control('season_'+v.index,v.title,function(){if(!dead)filter.onSelect('filter',row,v);});
                if(v.selected)b.attr('style','background:#27845c;color:#fff;flex:0 0 auto;white-space:nowrap;');
                else b.attr('style','flex:0 0 auto;white-space:nowrap;');
                b.on('hover:focus',function(){var el=b[0];if(el&&el.scrollIntoView)el.scrollIntoView({block:'nearest',inline:'nearest'});});
                seasonShelf.append(b);
            });
        }
        function control(key,label,action){
            var b=$('<div class="simple-button simple-button--filter selector kp-pro-control"></div>').text(label);
            var el=b[0],last=-Infinity;
            function invoke(e){
                if(e&&e.type==='click'){if(e.preventDefault)e.preventDefault();if(e.stopImmediatePropagation)e.stopImmediatePropagation();if(e.stopPropagation)e.stopPropagation();}
                var now=Date.now();if(now-last<250)return;last=now;
                if(action)action();else openFilters(key);
            }
            b.on('hover:enter',invoke);
            if(el&&el.addEventListener)el.addEventListener('click',invoke,true);
            else b.on('click.kinopubpro',invoke);
            if(!action)controls[key]=b;return b;
        }
        function openFilters(key){
            if(dead)return;if(key==='voice'&&allAudioEnabled()){notify('Все дорожки HLS4 передаются плееру. Выберите озвучку во время просмотра.');return;}var row=filterRows.filter(function(v){return v.stype===key;})[0];
            if(!row){notify('Параметры ещё не загружены');return;}
            if(filterMenuOpen){var c=Lampa.Controller.enabled&&Lampa.Controller.enabled();if(!c||c.name==='select')return;filterMenuOpen=false;}
            filterMenuOpen=true;var n=seq;
            function closeMenu(){filterMenuOpen=false;if(current(n))focus();}
            try{Lampa.Select.show({title:'KinoPub · '+row.title,items:row.items.map(function(v){return {title:esc(v.title),index:v.index,selected:v.selected};}),
                onBack:closeMenu,onSelect:function(b){filterMenuOpen=false;if(current(n))filter.onSelect('filter',row,b);}});}
            catch(e){filterMenuOpen=false;notify('Не удалось открыть список');focus();}
        }
        function playEpisode(ep,index){
            if(dead||busy||watchBusy)return;userTouched=true;busy=true;var run=++playSeq,g=epoch;loader(true);
            var allAudio=allAudioEnabled(),requestedVoice=allAudio?'':choice.voice,requestedQuality=choice.quality,mode=allAudio?'hls4':streamMode();playbackReport('request',mode,requestedQuality,0);
            var id=ep.id||ep.mid||ep.media_id;
            var fallback={files:filesOf(ep),audios:audiosOf(ep),subtitles:ep.subtitles||[]};
            var p=/^\d+$/.test(String(id))?api('items/media-links',{mid:id}):Promise.resolve(fallback);
            p.then(function(r){
                if(dead||run!==playSeq||g!==epoch||!active())return;
                var all=(Array.isArray(r.files)?r.files:[]).filter(function(f){return streams(f,mode).length>0;}).sort(function(a,b){return resolution(b)-resolution(a);});
                if(!all.length)throw {code:allAudio?'no_hls4':'no_stream'};
                var file=requestedQuality?all.filter(function(f){return resolution(f)===requestedQuality;})[0]:all[0];
                if(!file)throw {code:'quality_unavailable'};
                var audios=Array.isArray(r.audios)&&r.audios.length?r.audios:fallback.audios;
                var audio=requestedVoice?audios.filter(function(a){return voiceKey(a)===requestedVoice;})[0]:null;
                if(requestedVoice&&!audio)throw {code:'voice_unavailable'};
                var candidates=streams(file,mode),picked=candidates[0],url=picked.url,qualities={};
                // Player.play may replace the requested URL with its global quality preference.
                // Supply only the explicitly selected (or maximum Auto) stream.
                if(resolution(file))qualities[resolution(file)+'p']=url;
                var subs=Array.isArray(r.subtitles)?r.subtitles:fallback.subtitles;
                var play={url:url,title:String(movie.title||movie.name||item.title||'')+(item.seasons&&item.seasons.length?' · Серия '+(ep.number||index+1):''),quality:qualities,subtitles:subs.filter(function(s){return /^https:\/\//i.test(s.url||'');}).map(function(s){return {label:s.lang||'Субтитры',url:s.url};})};
                var timeline=playbackTimeline(ep,index);if(timeline)play.timeline=timeline;
                playbackReport('launch',picked.format,resolution(file),0);
                var attempt=0;
                play.error=function(work,cb){if(g!==epoch||typeof cb!=='function')return;attempt++;if(attempt>=candidates.length){playbackReport('player_error',picked.format,resolution(file),0);notify(allAudio?'HLS4 не открылся. Отключите режим всех дорожек для обычного воспроизведения.':'Плеер не открыл поток. Выберите другой формат в настройках KinoPub.');return;}picked=candidates[attempt];playbackReport('fallback',picked.format,resolution(file),0);if(audio)prepareAudio(play,audio,g);notify('Резервный формат: '+picked.format.toUpperCase());cb(picked.url);};
                focusIndex=index;pending=null;voiceState=allAudio?'HLS4: выбор в плеере':'По умолчанию';
                if(allAudio)play.kinopubAllAudio=true;
                if(audio){
                    play.kinopubVoiceRun=++voiceSerial;
                    prepareAudio(play,audio,g);
                    if(Lampa.Storage.get(PREFIX+'voice_player','configured')==='inner')play.launch_player='lampa';
                }
                loader(false);busy=false;Lampa.Player.play(play);Lampa.Player.playlist([play]);
            }).catch(function(e){if(dead||run!==playSeq)return;playbackReport('request_error',mode,requestedQuality,e&&e.status);var m={no_hls4:'Для этой серии нет HTTPS HLS4. Отключите режим всех дорожек для обычного воспроизведения.',no_stream:'Нет HTTPS-потока выбранного формата. Проверьте настройки KinoPub',quality_unavailable:'Выбранное качество недоступно для серии',voice_unavailable:'Выбранная озвучка недоступна для серии'};if(m[e.code])notify(m[e.code]);else report(e);}).then(function(){if(!dead&&run===playSeq){busy=false;loader(false);}});
        }
        function buildList(){
            html.empty();var episodes=visibleEpisodes(),target=resumeTarget();
            if(!episodes.length){message('Нет доступных серий');return;}
            episodes.forEach(function(ep,i){
                var row=$('<div class="online selector"></div>'),serial=!!(item.seasons&&item.seasons.length),st=statusOf(ep,i,choice.season),v=displayView(ep,i,choice.season),isResume=target&&target.season===choice.season&&target.index===i;
                var title=serial?'Серия '+(ep.number||i+1)+(ep.title?' · '+ep.title:''):episodes.length===1?'Смотреть фильм':(ep.title||'Видео '+(i+1));
                $('<div class="online__title"></div>').text((v.status==='done'||v.status==='inferred'?'✓ ':isResume?'▶ ':'')+title).appendTo(row);
                var voices=audiosOf(ep),audio=choice.voice?voices.filter(function(a){return voiceKey(a)===choice.voice;})[0]:null;
                var qs=distinct(filesOf(ep).map(resolution).filter(Boolean)).sort(function(a,b){return b-a;});
                var quality=choice.quality?choice.quality+'p':qs.length?qs[0]+'p':'Авто';
                var voice=allAudioEnabled()?'Все дорожки · выбор в плеере':choice.voice?(audio?audioLabel(audio):'Озвучка недоступна'):'По умолчанию';
                $('<div class="online__quality"></div>').text(voice+' · '+quality+(choice.quality&&qs.length&&qs.indexOf(choice.quality)<0?' (недоступно)':'')).appendTo(row);
                episodeUiButtonV1(row,displayView(ep,i,choice.season),function(){sharedMark(ep,i);});
                row.on('hover:enter',function(){playEpisode(ep,i);});
                row.on('hover:long',function(){sharedMark(ep,i);});
                row.on('hover:focus',function(){focusIndex=i;if(scroll.update)scroll.update(row);});
                html.append(row);
            });
            scroll.append(html);if(active())Lampa.Controller.enable('content');
        }
        function load(found,n){
            if(!current(n))return;n=++seq;watchRun++;sharedRun++;progressSerial++;sharedVerified=false;verifiedSeasons=Object.create(null);manualEpisodes=Object.create(null);watchReady=false;watchBusy=false;watch=Object.create(null);selectedId=found.id;userTouched=false;loader(true);
            api('items/'+found.id,{nolinks:0}).then(function(r){
                if(!current(n))return;if(!r.item)throw {code:'bad_response'};item=r.item;
                seasons=Array.isArray(item.seasons)&&item.seasons.length?item.seasons.map(function(s,i){var known=s.number!=null&&/^(?:0|[1-9]\d{0,2})$/.test(String(s.number));return {id:known?String(s.number):'unknown_'+i,title:known?(Number(s.number)===0?'Спецвыпуски':'Сезон '+s.number):'Сезон (номер неизвестен)',episodes:Array.isArray(s.episodes)?s.episodes:[]};}):[{id:'movie',title:'Фильм',episodes:Array.isArray(item.videos)?item.videos:[]}];
                storageKey='choice_'+String(found.id);var saved=read(storageKey)||{};
                choice={season:String(saved.season||seasons[0].id),voice:typeof saved.voice==='string'?saved.voice:'',quality:Number(saved.quality)||0};focusIndex=0;
                if(!seasons.some(function(s){return s.id===choice.season;}))choice.season=seasons[0].id;
                buildFilter();buildList();loader(false);if(active())self.activity.toggle();refreshWatching(true);
            }).catch(function(e){if(current(n))fail(e);});
        }
        function find(query){
            var n=++seq;playSeq++;watchRun++;sharedRun++;progressSerial++;sharedVerified=false;verifiedSeasons=Object.create(null);manualEpisodes=Object.create(null);watchReady=false;watchBusy=false;selectedId=null;watch=Object.create(null);busy=false;item=null;seasons=[];focusIndex=0;filterRows=[];filterMenuOpen=false;updateControls();html.empty();loader(true);
            searchItems(movie,query).then(function(r){
                if(!current(n))return;loader(false);
                if(r.exact){load(r.exact,n);return;}
                if(!r.items.length){message('В каталоге KinoPub ничего не найдено');focus();return;}
                html.empty();r.items.forEach(function(x){var row=$('<div class="online selector"></div>');$('<div class="online__title"></div>').text(x.title||'').appendTo(row);$('<div class="online__quality"></div>').text(String(x.year||'')+' · '+String(x.type||'')).appendTo(row);row.on('hover:enter',function(){load(x,n);});html.append(row);});scroll.append(html);if(active()){Lampa.Controller.enable('content');self.activity.toggle();}
            }).catch(function(e){if(current(n))fail(e);});
        }
        this.create=function(){
            scroll.minus();explorer.appendFiles(scroll.render());
            // Keep only Lampa's search widget; attach our independent buttons
            // as siblings, not to the widget's possibly replaced DOM subtree.
            filter.set('filter',[]);filter.set('sort',[]);
            header=$('<div class="kp-pro-header" style="display:flex;flex-direction:column;gap:.45em;min-width:0"></div>');
            seasonShelf=$('<div style="display:flex;gap:.4em;overflow-x:auto;max-width:100%;padding:.15em 0;white-space:nowrap"></div>');
            var actions=$('<div></div>').attr('style','display:flex;align-items:center;flex-wrap:nowrap;gap:.4em;min-width:0;width:100%;max-width:100%;box-sizing:border-box');
            var search=filter.render();search.attr('style','flex:0 0 auto;min-width:0;width:auto;max-width:25%;');actions.append(search);
            var voiceButton=control('voice','Озвучка'),qualityButton=control('quality','Качество');
            voiceButton.attr('style','display:block;flex:1 1 0;min-width:0;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-sizing:border-box;');
            qualityButton.attr('style','flex:0 0 auto;white-space:nowrap;max-width:40%;overflow:hidden;text-overflow:ellipsis;box-sizing:border-box;');
            actions.append(voiceButton);actions.append(qualityButton);
            header.append(seasonShelf);header.append(actions);
            updateControls();explorer.appendHead(header);
            filter.onSearch=function(value){find(value);};filter.onBack=function(){self.start();};return this.render();
        };
        this.render=function(){return explorer.render();};
        this.start=function(){
            if(!active())return;
            Lampa.Controller.add('content',{toggle:function(){if(watchDirty&&!watchBusy){watchDirty=false;refreshWatching(false);}Lampa.Controller.collectionSet(explorer.render());var rows=html.find('.online.selector');Lampa.Controller.collectionFocus(rows.length?rows.eq(Math.min(focusIndex,rows.length-1)):false,explorer.render());},up:function(){if(Navigator.canmove('up'))Navigator.move('up');else Lampa.Controller.toggle('head');},down:function(){Navigator.move('down');},left:function(){Lampa.Controller.toggle('menu');},right:function(){Navigator.move('right');},back:self.back});
            if(movie&&Lampa.Background&&Lampa.Background.immediately&&Lampa.Utils&&Lampa.Utils.cardImgBackgroundBlur)Lampa.Background.immediately(Lampa.Utils.cardImgBackgroundBlur(movie));
            if(!started){started=true;find(object.search||'');}else if(watchDirty)refreshWatching(false);
            Lampa.Controller.toggle('content');
        };
        this.pause=function(){playSeq++;busy=false;loader(false);};
        this.stop=function(){};
        this.back=function(){Lampa.Activity.backward();};
        this.destroy=function(){dead=true;filterMenuOpen=false;seq++;watchRun++;playSeq++;sharedRun++;progressSerial++;if(typeof sharedUnsubscribe==='function')sharedUnsubscribe();sharedUnsubscribe=null;scroll.destroy();explorer.destroy();filter.destroy();if(header)header.remove();controls={};html.remove();};
    }
    function prepareAudio(play,audio,g){
        pending={run:play.kinopubVoiceRun,index:Number(audio.index),epoch:g,started:false,until:Date.now()+60000};
        voiceState='Ожидает дорожки';
        // A transport retry keeps the original playback identity.
        var work=Lampa.Player&&Lampa.Player.playdata&&Lampa.Player.playdata();
        if(work&&work.kinopubVoiceRun===pending.run)pending.started=true;
    }
    function audioNumber(t){
        var names=[t.name,t.label,t.title];
        for(var i=0;i<names.length;i++){
            var m=String(names[i]||'').trim().match(/^(\d+)(?:\s|[.:-]|$)/);
            if(m)return Number(m[1]);
        }
        return 0;
    }
    function applyAudio(e){
        if(!pending||!pending.started||pending.epoch!==epoch||Date.now()>pending.until)return;
        var work=Lampa.Player&&Lampa.Player.playdata&&Lampa.Player.playdata();
        if(typeof Lampa.Player.playdata==='function'&&(!work||work.kinopubVoiceRun!==pending.run))return;
        if(!e||!e.tracks||!e.tracks.length)return;
        var tracks=Array.prototype.slice.call(e.tracks),matched=tracks.filter(function(t){return audioNumber(t)===pending.index;});
        if(matched.length!==1||!Number.isInteger(pending.index)||pending.index<=0){
            voiceState='Дорожка не идентифицирована';
            notify('Не удалось однозначно определить выбранную озвучку. Выберите её в плеере.');
            pending=null;return;
        }
        var target=matched[0];
        try{
            // The native tracks event contains the actual HLS/native track
            // objects. Lampa attaches an enabled setter to the HLS objects.
            if(!('enabled' in target))throw Error('track control unavailable');
            tracks.forEach(function(t){if(t!==target){if('enabled' in t)t.enabled=false;t.selected=false;}});
            target.enabled=true;target.selected=true;
            voiceState='Команда переключения передана · дорожка '+pending.index;
        }catch(_){voiceState='Переключение недоступно';notify('Плеер не поддерживает автоматический выбор озвучки');}
        pending=null;
    }
    function open(movie,context){var run=++openRun;pending=null;function launch(){if(run===openRun)Lampa.Activity.push({url:'',title:'KinoPub '+VERSION+' - '+(movie.title||movie.name||''),component:'kinopub_pro_online',movie:movie,syncCard:context?{id:context.id,source:context.source,method:context.method}:null,page:1});}if(!read('token'))authenticate(launch);else launch();}
    function cardButtonEnabled(){var v=Lampa.Storage.get(PREFIX+'card_button',false);return v===true||v==='true'||v===1||v==='1';}
    function settings(){
        if(!Lampa.SettingsApi)return;
        Lampa.SettingsApi.addComponent({component:'kinopub_pro',name:'KinoPub Pro',icon:ICON});
        Lampa.SettingsApi.addParam({component:'kinopub_pro',param:{name:PREFIX+'card_button',type:'trigger',default:false},field:{name:'Кнопка KinoPub в карточке',description:'Показывать сразу после кнопки «Смотреть»; меню источников остаётся доступным.'},onChange:function(v){var enabled=v===true||v==='true'||v===1||v==='1';Lampa.Storage.set(PREFIX+'card_button',enabled);$('.view--kinopub-pro-card').toggleClass('hide',!enabled);}});
        function action(name,title,description,fn){Lampa.SettingsApi.addParam({component:'kinopub_pro',param:{name:PREFIX+name,type:'button'},field:{name:title,description:description},onChange:fn});}
        action('client_edit','OAuth-клиент','Необязательно: свои реквизиты заменяют совместимый клиент XBMC.',function(){
            Lampa.Input.edit({title:'Client ID',value:'',free:true,nosave:true},function(id){
                if(!String(id||'').trim())return;
                Lampa.Input.edit({title:'Client secret',value:'',free:true,nosave:true},function(secret){
                    if(!String(secret||'').trim())return;
                    logout();write('client',{id:String(id).trim(),secret:String(secret).trim()});notify('OAuth-клиент сохранён');
                });
            });
        });
        action('format','Формат видеопотока','Авто: HLS2 → HLS → HLS4. Для проверки внешнего плеера можно выбрать MP4.',function(){var m=streamMode();Lampa.Select.show({title:'KinoPub · Формат потока',items:[{title:'Авто (HLS2)',value:'auto'},{title:'HLS2',value:'hls2'},{title:'HLS',value:'hls'},{title:'HLS4',value:'hls4'},{title:'MP4 (HTTPS)',value:'http'}].map(function(v){v.selected=v.value===m;return v;}),onBack:function(){Lampa.Controller.toggle('settings_component');},onSelect:function(v){Lampa.Storage.set(PREFIX+'stream_mode',v.value);notify('Формат: '+v.title);Lampa.Controller.toggle('settings_component');}});});
        Lampa.SettingsApi.addParam({component:'kinopub_pro',param:{name:PREFIX+'all_audio',type:'trigger',default:false},field:{name:'Передавать все аудиодорожки внешнему плееру',description:'Передаёт оригинальный HLS4 без прокси. Озвучка выбирается в плеере. Приоритет над форматом потока и принудительным встроенным плеером; при отсутствии HLS4 запуск не выполняется.'},onChange:function(v){Lampa.Storage.set(PREFIX+'all_audio',v===true||v==='true'||v===1||v==='1');}});
        action('voice_player','Плеер для выбранной озвучки','Системный: внешний плеер выбирает дорожку вручную. Встроенный: автоматический выбор по номеру дорожки.',function(){
            var m=Lampa.Storage.get(PREFIX+'voice_player','configured');
            Lampa.Select.show({title:'KinoPub · Плеер для озвучки',items:[{title:'Системный плеер',value:'configured',selected:m!=='inner'},{title:'Встроенный плеер Lampa',value:'inner',selected:m==='inner'}],onBack:function(){Lampa.Controller.toggle('settings_component');},onSelect:function(v){Lampa.Storage.set(PREFIX+'voice_player',v.value);Lampa.Controller.toggle('settings_component');}});
        });
        action('diagnostics','Диагностика воспроизведения','Этап, формат, разрешение, HTTP и состояние озвучки; без ссылок и токенов.',function(){Lampa.Select.show({title:'KinoPub '+VERSION,items:[{title:'Этап: '+lastPlayback.stage},{title:'Формат: '+(lastPlayback.format||'—')},{title:'Качество: '+(lastPlayback.quality||'—')},{title:'HTTP: '+(lastPlayback.status||'—')},{title:'Озвучка: '+voiceState}],onBack:function(){Lampa.Controller.toggle('settings_component');},onSelect:function(){Lampa.Controller.toggle('settings_component');}});});
        action('login','Авторизоваться','Код активации и 2FA на сайте KinoPub',function(){authenticate();});
        action('logout','Выйти из аккаунта','Удалить локальную сессию',logout);
        action('unlink','Отвязать устройство','Отозвать текущую сессию на стороне KinoPub',function(){api('device/unlink',{},'POST').then(function(){logout();notify('Устройство отвязано');}).catch(report);});
        action('clear','Сбросить OAuth-клиент','Возвращает совместимый режим XBMC и удаляет локальную сессию',function(){logout();write('client',null);});
    }
    function init(){
        if(window.__kinopubProLoaded)return;window.__kinopubProLoaded=VERSION;window.LampaKinoPubImport=createImportReader();settings();Lampa.Component.add('kinopub_pro_online',sourceComponent);
        Lampa.Listener.follow('full',function(e){
            if(!e||e.type!=='complite'||!e.object||!e.object.activity||!e.object.activity.render)return;
            var root=e.object.activity.render();if(!root||!root.find)return;
            var movie=(e.data&&e.data.movie)||e.object.card||{};
            var cards=root.find('.full-start-new__buttons').first();if(!cards.length)cards=root.find('.full-start__buttons').first();
            if(cards.length){
                var shortcut=cards.children('.view--kinopub-pro-card');
                if(!shortcut.length)shortcut=$('<div class="full-start__button selector view--kinopub-pro-card">'+ICON+'<span>KinoPub</span></div>');
                shortcut.off('hover:enter.kinopubpro').on('hover:enter.kinopubpro',function(){open(movie,e.object);});
                function placeCard(){var play=cards.find('.button--play').first();if(play.length)play.after(shortcut);else cards.append(shortcut);shortcut.toggleClass('hide',!cardButtonEnabled());}
                placeCard();setTimeout(function(){if(shortcut.closest('.full-start-new__buttons,.full-start__buttons').length)placeCard();},0);
            }
            var container=root.find('.buttons--container').first();if(!container.length)return;
            var button=container.children('.view--kinopub-pro');
            if(!button.length)button=$('<div class="full-start__button selector view--kinopub-pro">'+ICON+'<span>KinoPub</span></div>');
            button.off('hover:enter.kinopubpro').on('hover:enter.kinopubpro',function(){open(movie,e.object);});
            function place(){var hd=container.children('.view--rezka-source').first();if(hd.length)hd.after(button);else{var online=container.children('.full-start__button').filter(function(){return /^(онлайн|online)/i.test($(this).text().trim());}).first();if(online.length)online.before(button);else container.append(button);}}
            place();setTimeout(function(){if(button.closest('.buttons--container').length)place();},0);
        });
        if(Lampa.PlayerVideo&&Lampa.PlayerVideo.listener)Lampa.PlayerVideo.listener.follow('tracks',applyAudio);
        if(Lampa.Player&&Lampa.Player.listener){
            Lampa.Player.listener.follow('create',function(e){if(pending&&(!e||!e.data||e.data.kinopubVoiceRun!==pending.run))pending=null;});
            Lampa.Player.listener.follow('start',function(data){if(pending&&data&&data.kinopubVoiceRun===pending.run){pending.started=true;pending.until=Date.now()+60000;}else pending=null;});
            Lampa.Player.listener.follow('external',function(data){if(data&&data.kinopubAllAudio){voiceState='HLS4 передан внешнему плееру';notify('Выберите аудиодорожку в плеере');}if(pending&&data&&data.kinopubVoiceRun===pending.run){voiceState='Внешний плеер: ручной выбор';notify('Внешний плеер: выберите аудиодорожку в самом плеере');}pending=null;});
            Lampa.Player.listener.follow('destroy',function(){pending=null;});
        }
    }
    if(window.appready)init();else if(window.Lampa&&Lampa.Listener)Lampa.Listener.follow('app',function(e){if(e.type==='ready')init();});
})();
