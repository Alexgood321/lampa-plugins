/* KinoPub Pro 0.1.1-alpha. Independent Lampa source; official API.
 * Compatibility mode uses publicly distributed XBMC application credentials; no public proxy or telemetry.
 * Experimental: direct CORS and audio selection require device validation.
 */
(function () {
    'use strict';
    var VERSION = '0.1.1-alpha', BASE = 'https://api.service-kp.com';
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
            $.ajax({url:BASE+path,method:method||'GET',data:data||{},dataType:'json',timeout:15000,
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
    function search(movie, run){
        var query=movie.title||movie.name||movie.original_title||movie.original_name;
        if(!query){notify('Нет названия для поиска');return;}
        var year=String(movie.release_date||movie.first_air_date||movie.year||'').slice(0,4);
        var original=movie.original_title||movie.original_name||'';
        function score(x){
            var names=String(x.title||'').split(' / ').map(normalize);
            return (names.indexOf(normalize(query))>=0?100:0)+(original&&names.indexOf(normalize(original))>=0?100:0)+(year&&String(x.year)===year?30:0);
        }
        api('items/search',{q:query,field:'title',perpage:40}).then(function(r){
            var list=Array.isArray(r.items)?r.items:[];
            if(!list.length&&original&&normalize(original)!==normalize(query))return api('items/search',{q:original,field:'title',perpage:40}).then(function(v){return v.items||[];});
            return list;
        }).then(function(list){
            if(run!==openRun)return;
            list=list.filter(function(x){return /^\d+$/.test(String(x.id));}).sort(function(a,b){return score(b)-score(a);});
            if(!list.length){notify('В каталоге ничего не найдено');return;}
            choose('KinoPub · Результаты поиска',list.map(function(x){return {title:esc(x.title)+' · '+esc(x.year||'')+' · '+esc(x.type||''),item:x};}),function(x){detail(movie,x.item,run);});
        }).catch(report);
    }
    function detail(movie, found, run){
        api('items/'+found.id,{nolinks:0}).then(function(r){
            if(run!==openRun)return;
            var item=r.item;if(!item)throw {code:'bad_response'};
            function mediaList(list,title,back){
                choose(title,list.map(function(v,i){return {title:esc(v.title||('Видео '+(v.number||i+1))),media:v};}),function(x){quality(movie,item,x.media,run,function(){mediaList(list,title,back);});},back);
            }
            function seasons(){
                choose('KinoPub · Сезон',(item.seasons||[]).map(function(s){return {title:'Сезон '+esc(s.number||s.title),season:s};}),function(x){mediaList(x.season.episodes||[],'KinoPub · Серия',seasons);},function(){search(movie,run);});
            }
            if(item.seasons&&item.seasons.length)seasons();
            else if(item.videos&&item.videos.length===1)quality(movie,item,item.videos[0],run,function(){search(movie,run);});
            else mediaList(item.videos||[],'KinoPub · Видео',function(){search(movie,run);});
        }).catch(report);
    }
    function audioLabel(a){return [a.author&&a.author.title,a.type&&a.type.title,a.lang,a.codec,a.channels? a.channels+' ch':''].filter(Boolean).join(' · ')||'Дорожка '+a.index;}
    function stream(f){var u=f.urls||f.url||{};return [u.hls4,u.hls2,u.hls,u.http,typeof u==='string'?u:''].filter(function(s){return typeof s==='string'&&/^https:\/\//.test(s);})[0];}
    function quality(movie,item,media,run,back){
        var id=media.id||media.mid||media.media_id;
        var fallback={files:media.files||[],subtitles:media.subtitles||[]};
        var req=id?api('items/media-links',{mid:id}).catch(function(e){if(e.code!=='cancelled'&&fallback.files.some(stream))return fallback;throw e;}):Promise.resolve(fallback);
        req.then(function(r){
            if(run!==openRun)return;
            var files=(r.files||[]).filter(function(f){return !!stream(f);}).sort(function(a,b){return (parseInt(b.quality,10)||b.h||0)-(parseInt(a.quality,10)||a.h||0);});
            function selectQuality(){
                choose('KinoPub · Качество',files.map(function(f){return {title:esc(f.quality||f.h||'Авто')+(f.codec?' · '+esc(f.codec):''),file:f};}),function(x){
                    var audios=Array.isArray(media.audios)?media.audios:(Array.isArray(r.audios)?r.audios:[]);
                    function launch(a){
                        var url=stream(x.file);
                        var play={url:url,title:String(movie.title||movie.name||item.title||''),quality:{},subtitles:(r.subtitles||[]).filter(function(s){return /^https:\/\//.test(s.url||'');}).map(function(s){return {label:s.lang||'Субтитры',url:s.url};})};
                        play.quality[String(x.file.quality||x.file.h||'auto')]=url;
                        pending=a?{url:url,index:Number(a.index),label:audioLabel(a),until:Date.now()+20000}:null;
                        Lampa.Player.play(play);Lampa.Player.playlist([play]);
                        if(a)notify('Выбрана дорожка: '+audioLabel(a)+'. Применение зависит от плеера.');
                    }
                    if(audios.length)choose('KinoPub · Озвучка',audios.map(function(a){return {title:esc(audioLabel(a)),audio:a};}),function(a){launch(a.audio);},selectQuality);
                    else launch(null);
                },back);
            }
            selectQuality();
        }).catch(report);
    }
    function applyAudio(){
        if(!pending||Date.now()>pending.until)return;
        var video=document.querySelector('video');
        var hls=video&&(video.hls||video._hls||video.hlsInstance);
        if(!hls&&Lampa.PlayerVideo)hls=Lampa.PlayerVideo.hls;
        // Prefer explicit rendition numbering; do not assume array order.
        if(hls&&Array.isArray(hls.audioTracks)&&isFinite(pending.index)){
            var match=hls.audioTracks.map(function(t,i){return {name:String(t.name||''),i:i};}).filter(function(t){return Number((t.name.match(/^(\d+)[.\s]/)||[])[1])===pending.index;});
            if(match.length===1){hls.audioTrack=match[0].i;pending=null;return;}
        }
        if(video&&video.audioTracks&&isFinite(pending.index)){
            var indices=[];for(var j=0;j<video.audioTracks.length;j++){var track=video.audioTracks[j];if(Number((String(track.label||'').match(/^(\d+)[.\s]/)||[])[1])===pending.index)indices.push(j);}
            if(indices.length===1){for(var k=0;k<video.audioTracks.length;k++)video.audioTracks[k].enabled=k===indices[0];pending=null;}
        }
    }
    function open(movie){var run=++openRun;pending=null;if(!read('token'))authenticate(function(){if(run===openRun)search(movie,run);});else search(movie,run);}
    function settings(){
        if(!Lampa.SettingsApi)return;
        Lampa.SettingsApi.addComponent({component:'kinopub_pro',name:'KinoPub Pro',icon:ICON});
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
        action('login','Авторизоваться','Код активации и 2FA на сайте KinoPub',function(){authenticate();});
        action('logout','Выйти из аккаунта','Удалить локальную сессию',logout);
        action('unlink','Отвязать устройство','Отозвать текущую сессию на стороне KinoPub',function(){api('device/unlink',{},'POST').then(function(){logout();notify('Устройство отвязано');}).catch(report);});
        action('clear','Сбросить OAuth-клиент','Возвращает совместимый режим XBMC и удаляет локальную сессию',function(){logout();write('client',null);});
    }
    function init(){
        if(window.__kinopubProLoaded)return;window.__kinopubProLoaded=VERSION;settings();
        Lampa.Listener.follow('full',function(e){
            if(!e||e.type!=='complite'||!e.object||!e.object.activity||!e.object.activity.render)return;
            var root=e.object.activity.render();if(!root||!root.find)return;
            var container=root.find('.buttons--container').first();if(!container.length)return;
            var movie=(e.data&&e.data.movie)||e.object.card||{};
            var button=container.children('.view--kinopub-pro');
            if(!button.length)button=$('<div class="full-start__button selector view--kinopub-pro">'+ICON+'<span>KinoPub</span></div>');
            button.off('hover:enter.kinopubpro').on('hover:enter.kinopubpro',function(){open(movie);});
            function place(){var hd=container.children('.view--rezka-source').first();if(hd.length)hd.after(button);else{var online=container.children('.full-start__button').filter(function(){return /^(онлайн|online)/i.test($(this).text().trim());}).first();if(online.length)online.before(button);else container.append(button);}}
            place();setTimeout(function(){if(button.closest('.buttons--container').length)place();},0);
        });
        if(Lampa.PlayerVideo&&Lampa.PlayerVideo.listener)['canplay','tracks','loadeddata'].forEach(function(e){Lampa.PlayerVideo.listener.follow(e,applyAudio);});
        if(Lampa.Player&&Lampa.Player.listener)['destroy','external'].forEach(function(e){Lampa.Player.listener.follow(e,function(){pending=null;});});
    }
    if(window.appready)init();else if(window.Lampa&&Lampa.Listener)Lampa.Listener.follow('app',function(e){if(e.type==='ready')init();});
})();
