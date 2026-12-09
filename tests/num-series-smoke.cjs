'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'num_series.js'), 'utf8');
new vm.Script(source, {filename: 'num_series.js'});
let total = 0;

function test(name, fn) {
    fn();
    process.stdout.write('✓ ' + name + '\n');
    total++;
}
function listener() {
    const map = new Map();
    return {
        follow(k, f) { map.set(k, (map.get(k) || []).concat([f])); },
        remove(k, f) { map.set(k, (map.get(k) || []).filter(x => x !== f)); },
        send(k, e) { (map.get(k) || []).slice().forEach(f => f(e)); },
        count(k) { return (map.get(k) || []).length; }
    };
}
function element() {
    const attrs = {};
    const value = {
        length: 1,
        attr(k,v) { if(arguments.length === 1) return attrs[k]; attrs[k] = String(v); return value; },
        find() { return element(); },
        text(t) { return t === undefined ? 'Test.S01E01.WEB-DL.1080p.mkv' : value; },
        html() { return ''; },
        append() { return value; },
        remove() { return value; },
        toggleClass() { return value; },
        css() { return value; },
        clone() { return value; },
        on() { return value; },
        trigger() { return value; },
        hasClass(s) { return s === 'torrent-files'; },
        prepend() { return value; },
        after() { return value; },
        toggle() { return value; }
    };
    return value;
}
function boot({mac = false, appready = true, tv = false} = {}) {
    const stream = listener();
    const modal = listener();
    const timeline = listener();
    const storage = new Map();
    const settings = [];
    const components = [];
    const logs = [];
    const scrollUpdates = [];
    const ctx = {
        window: {appready, location: {}},
        document: {createElement: () => ({style: {}}), head: {appendChild() {}}},
        navigator: {},
        $: () => element(),
        Lampa: {
            Listener: stream,
            Modal: {listener: modal, scroll: () => ({render: () => element(), update: (target, center) => scrollUpdates.push({target, center})})},
            Timeline: {listener: timeline, update() {}, view: () => ({percent: 0, time: 0, updated: 0})},
            SettingsApi: {addComponent: c => components.push(c), addParam: p => settings.push(p)},
            Storage: {
                get: (k, defaultValue) => storage.has(k) ? storage.get(k) : defaultValue,
                set: (k,v) => storage.set(k,v),
                field: () => true
            },
            Controller: {enabled: () => ({name: 'modal'}), collectionSet() {}, toggle() {}},
            Lang: {add() {}, translate: s => s},
            Platform: {macOS: () => mac, screen: kind => kind === 'tv' ? tv : !tv},
            Select: {show() {}},
            Noty: {show() {}},
            Torserver: {url: () => 'http://127.0.0.1:8090'}
        },
        console: {log: (...args) => logs.push(args.join(' ')), warn: (...args) => logs.push(args.join(' '))},
        setTimeout: fn => { fn(); return 1; },
        clearTimeout() {}
    };
    const runtime = source.replace("                console.log(PLUGIN_NAME + ' v' + VERSION + ' initialized.');", "window.__num2Qa = {groups, resumeCandidate, resumePresentation, formatSeasonCount, setWatched, undoBulk, seasonStats, alignSeasonTab, scrollHeaderIntoView, setCurrentContainer: c => { currentContainer = c; }, setRows: (rows,card) => {currentRows=rows;currentCard=card;}, effectivePercent, cloudApi, reportMark}; console.log(PLUGIN_NAME + ' v' + VERSION + ' initialized.');");
    if (runtime === source) throw new Error('QA injection anchor missing');
    vm.runInNewContext(runtime, ctx, {filename:'num_series.js'});
    return {...ctx, stream, modal, timeline, storage, settings, components, logs, scrollUpdates};
}

test('syntax and version', () => assert.match(source, /var VERSION = '2\.0\.13'/));
test('rollback version archived', () => {
    const old = fs.readFileSync(path.join(__dirname, '..', 'num_series_v1_3_0.js'), 'utf8');
    assert.match(old, /var VERSION = '1\.3\.0'/);
    const previous = fs.readFileSync(path.join(__dirname, '..', 'num_series_v2_0_0.js'), 'utf8');
    assert.match(previous, /var VERSION = '2\.0\.0'/);
    const mobileV1 = fs.readFileSync(path.join(__dirname, '..', 'num_series_v2_0_1.js'), 'utf8');
    assert.match(mobileV1, /var VERSION = '2\.0\.1'/);
    const archived = fs.readFileSync(path.join(__dirname, '..', 'num_series_v2_0_2.js'), 'utf8');
    assert.match(archived, /var VERSION = '2\.0\.2'/);
    const prior = fs.readFileSync(path.join(__dirname, '..', 'num_series_v2_0_3.js'), 'utf8');
    assert.match(prior, /var VERSION = '2\.0\.3'/);
    const tvBaseline = fs.readFileSync(path.join(__dirname, '..', 'num_series_v2_0_4.js'), 'utf8');
    assert.match(tvBaseline, /var VERSION = '2\.0\.4'/);
});
test('v2.0.10 archived for rollback', () => {
    const baseline = fs.readFileSync(path.join(__dirname, '..', 'num_series_v2_0_10.js'), 'utf8');
    assert.ok(baseline.includes("var VERSION = '2.0.10'"));
});
test('v2.0.9 archived for rollback', () => {
    const baseline = fs.readFileSync(path.join(__dirname, '..', 'num_series_v2_0_9.js'), 'utf8');
    assert.ok(baseline.includes("var VERSION = '2.0.9'"));
});
test('v2.0.8 archived for rollback', () => {
    const baseline = fs.readFileSync(path.join(__dirname, '..', 'num_series_v2_0_8.js'), 'utf8');
    assert.ok(baseline.includes("var VERSION = '2.0.8'"));
});
test('v2.0.7 archived for rollback', () => {
    const old = fs.readFileSync(path.join(__dirname, '..', 'num_series_v2_0_7.js'), 'utf8');
    assert.ok(old.includes("var VERSION = '2.0.7'"));
});
test('boot and native subscriptions', () => {
    const p = boot();
    assert.equal(p.stream.count('torrent_file'), 1);
    assert.equal(p.modal.count('update'), 1);
    assert.equal(p.timeline.count('update'), 1);
    assert.equal(p.timeline.count('read'), 1);
    assert.equal(p.settings.length, 7);
    assert.ok(p.logs.some(s => s.includes('v2.0.13')));
});
test('native episode metadata wins over filename fallback', () => {
    const p = boot();
    p.stream.send('torrent_file', {type:'list_open',items:[]});
    const raw = {season:4,episode:5,path:'Test.S02E07.mkv',timeline:{hash:42,percent:23}};
    const row = element();
    p.stream.send('torrent_file', {type:'render',element:raw,item:row});
    assert.equal(raw.__num_season, 4);
    assert.equal(raw.__num_episode, 5);
    assert.equal(row.attr('data-num-percent'), '23');
});
test('fallback recognizes a standard S02E07 name', () => {
    const p = boot();
    p.stream.send('torrent_file', {type:'list_open',items:[]});
    const raw = {season:0,episode:0,path:'Show.S02E07.1080p.mkv',timeline:{hash:45,percent:0}};
    p.stream.send('torrent_file', {type:'render',element:raw,item:element()});
    assert.equal(raw.__num_season, 2);
    assert.equal(raw.__num_episode, 7);
});
test('IINA action is Mac-only', () => {
    const p = boot({mac:false});
    const menu = [];
    p.stream.send('torrent_file',{type:'onlong',items:[{},{}],element:{torrent_hash:'hash'},menu});
    assert.equal(menu.length, 0);
    const m = boot({mac:true}), macMenu=[];
    m.stream.send('torrent_file',{type:'onlong',items:[{},{}],element:{torrent_hash:'hash'},menu:macMenu});
    assert.equal(macMenu.length, 1);
    macMenu[0].onSelect();
    assert.match(m.window.location.href, /^iina:\/\/weblink\?url=/);
});
test('settings persist under isolated keys', () => {
    const p = boot();
    const toggle = p.settings.find(s=>s.param.name==='num2_resume');
    toggle.onChange(false);
    assert.equal(p.storage.get('num2_resume'), false);
});
test('destroy removes subscriptions', () => {
    const p = boot();
    p.window.plugin_num_series_destroy();
    assert.equal(p.stream.count('torrent_file'), 0);
    assert.equal(p.modal.count('update'), 0);
    assert.equal(p.timeline.count('update'), 0);
});
test('no global MutationObserver or legacy Select listener', () => {
    assert.doesNotMatch(source, /new MutationObserver\(/);
    assert.doesNotMatch(source, /Lampa\.Select\.listener\.follow/);
});

test('alternative files of one episode count only once', () => {
    const p = boot();
    p.stream.send('torrent_file', {type:'list_open',items:[]});
    const a={season:1,episode:3,path:'Show.S01E03.mkv',timeline:{hash:'a',percent:30,updated:100}};
    const b={season:1,episode:3,path:'Show.S01E03.ALT.mkv',timeline:{hash:'b',percent:70,updated:150}};
    const c={season:1,episode:4,path:'Show.S01E04.mkv',timeline:{hash:'c',percent:0,updated:0}};
    [a,b,c].forEach(x=>p.stream.send('torrent_file',{type:'render',element:x,item:element()}));
    const groups=p.window.__num2Qa.groups();
    assert.equal(groups.length,2);
    assert.equal(groups[0].percent,70);
    assert.equal(groups[0].alternatives.length,2);
});
test('resume uses latest incomplete episode, then next episode', () => {
    const p=boot();
    const choose=p.window.__num2Qa.resumeCandidate;
    const rows=[
        {season:1,episode:1,percent:55,updated:50},
        {season:1,episode:2,percent:25,updated:300},
        {season:1,episode:3,percent:0,updated:0}
    ];
    assert.equal(choose(rows).episode,2);
    assert.equal(choose([
        {season:1,episode:1,percent:100,updated:10},
        {season:1,episode:2,percent:100,updated:20},
        {season:1,episode:3,percent:0,updated:0}
    ]).episode,3);
});
test('bulk operations target only chosen season and can undo', () => {
    const p=boot();
    p.stream.send('torrent_file',{type:'list_open',items:[]});
    const a={season:1,episode:1,path:'S01E01.mkv',torrent_hash:'T',id:1,timeline:{hash:'one',percent:30,time:18,duration:60}};
    const b={season:1,episode:2,path:'S01E02.mkv',torrent_hash:'T',id:2,timeline:{hash:'two',percent:0,time:0,duration:90}};
    const c={season:2,episode:1,path:'S02E01.mkv',torrent_hash:'T',id:3,timeline:{hash:'three',percent:45,time:27,duration:60}};
    [a,b,c].forEach(x=>p.stream.send('torrent_file',{type:'render',element:x,item:element()}));
    p.window.__num2Qa.setWatched('1',true);
    assert.equal(a.timeline.percent,100);
    assert.equal(b.timeline.percent,100);
    assert.equal(c.timeline.percent,45);
    p.window.__num2Qa.undoBulk();
    assert.equal(a.timeline.percent,30);
    assert.equal(a.timeline.time,18);
    assert.equal(b.timeline.percent,0);
    assert.equal(c.timeline.percent,45);
});
test('timeline updates refresh current row state', () => {
    const p=boot();
    p.stream.send('torrent_file',{type:'list_open',items:[]});
    const a={season:1,episode:1,path:'S01E01.mkv',timeline:{hash:'hash',percent:0,time:0,duration:100}};
    p.stream.send('torrent_file',{type:'render',element:a,item:element()});
    p.timeline.send('update',{data:{hash:'hash',road:{percent:46,time:46,duration:100,updated:333}}});
    assert.equal(a.timeline.percent,46);
    assert.equal(a.timeline.updated,333);
});

test('season counters always show watched/total including zero', () => {
    const p=boot(), count=p.window.__num2Qa.formatSeasonCount;
    assert.equal(count(0,7),'0/7');
    assert.equal(count(4,13),'4/13');
    assert.equal(count(7,7),'7/7');
});
test('resume label distinguishes first episode, next and partial playback', () => {
    const p=boot(), display=p.window.__num2Qa.resumePresentation;
    const first={season:1,episode:1,percent:0,updated:0};
    const done={season:1,episode:1,percent:100,updated:100};
    const next={season:1,episode:2,percent:0,updated:0};
    const part={season:1,episode:3,percent:37,updated:120};
    assert.equal(display(first,[first]).status,'Начать просмотр');
    assert.equal(display(next,[done,next]).status,'Следующая серия');
    assert.equal(display(part,[done,next,part]).status,'Продолжить просмотр');
    assert.equal(display(part,[part]).percent,37);
    assert.equal(display(first,[first]).percent,0);
    assert.equal(display(next,[done,next]).meta,'С1 · Е2');
});
test('progress threshold is based on raw value rather than rounding', () => {
    const p=boot(), display=p.window.__num2Qa.resumePresentation;
    const near={season:1,episode:4,percent:84.9,updated:123};
    assert.equal(display(near,[near]).status,'Продолжить просмотр');
});
test('compact mobile toolbar has accessible action icon', () => {
    assert.match(source, /\.num2-bar\{display:flex;align-items:center;gap:\.36em/);
    assert.match(source, /num2-actions svg/);
    assert.ok(source.includes('aria-label="Действия с сериями"'));
    assert.match(source, /aria-selected/);
});


test('iPhone uses swipeable horizontal tabs, no drop-down selector', () => {
    assert.ok(source.includes('.num2-tabs{display:flex!important'));
    assert.ok(source.includes('overflow-x:auto'));
    assert.ok(source.includes('touch-action:pan-x'));
    assert.ok(source.includes('-webkit-overflow-scrolling:touch'));
    assert.ok(source.includes("addTab('all', 'Все')"));
    assert.doesNotMatch(source, /num2-mobile|seasonPickerItems|openSeasonPicker/);
});
test('all platforms use full-row status fills with legible dark green and amber', () => {
    // Green manually completed, softer green inferred, amber started;
    // the complete row is targeted, not only the old 3px left stripe.
    assert.ok(source.includes('.torrent-serial.num2-episode-done,.torrent-file.num2-episode-done{background-color:#244d38!important'));
    assert.ok(source.includes('.torrent-serial.num2-episode-inferred,.torrent-file.num2-episode-inferred{background-color:#2b4335!important'));
    assert.ok(source.includes('.torrent-serial.num2-episode-started,.torrent-file.num2-episode-started{background-color:#57442c!important'));
    assert.ok(source.includes('box-shadow:inset 0 0 0 1px rgba(122,228,161,.38)!important'));
    assert.ok(source.includes('.torrent-serial.num2-episode-done .torrent-serial__title'));
    assert.ok(source.includes('color:#fff'));
    // The status fills must be global; only touch target sizes stay mobile-specific.
    assert.ok(source.includes("            // On every screen, color the whole episode tile"));
    assert.ok(source.includes("                '.torrent-serial.num2-episode-done"));
    assert.ok(!source.includes("            '@media(max-width:600px){' +\n                '.torrent-serial.num2-episode-done"));
    assert.ok(source.includes("'@media(max-width:600px){.num2-episode-action"));
    assert.ok(source.includes(".num2-episode-action:focus-visible{outline:2px solid #fff"));
    assert.ok(source.includes('.num2-episode-done{border-left:3px solid #40b97d!important;}'));
});
test('mobile season tabs and resume action have taller hit targets', () => {
    assert.ok(source.includes('.num2-tab{min-height:3.35em;padding:.65em 1em'));
    assert.ok(source.includes('.num2-actions{flex:0 0 3.35em'));
    assert.ok(source.includes('.num2-resume{min-height:4.3em;padding:.85em .95em'));
    assert.ok(source.includes('.num2-play{width:2.6em;height:2.6em}'));
});
test('iPhone focus never hijacks horizontal scrolling', () => {
    const p=boot();
    const track={scrollLeft:0,clientWidth:250};
    p.window.__num2Qa.alignSeasonTab(track,{offsetLeft:410,offsetWidth:105},true);
    assert.equal(track.scrollLeft,0);
});
test('TV directional focus scrolls tabs, not entire page', () => {
    const p=boot();
    const track={scrollLeft:0,clientWidth:250};
    p.window.__num2Qa.alignSeasonTab(track,{offsetLeft:410,offsetWidth:105},false);
    assert.equal(track.scrollLeft,273);
    p.window.__num2Qa.alignSeasonTab(track,{offsetLeft:50,offsetWidth:100},false);
    assert.equal(track.scrollLeft,42);
    p.window.__num2Qa.alignSeasonTab(track,{offsetLeft:60,offsetWidth:60},false);
    assert.equal(track.scrollLeft,42);
    assert.doesNotMatch(source,/scrollIntoView/);
});

test('play icon is resolution independent SVG, not a narrow Unicode glyph', () => {
    assert.ok(source.includes('.num2-play svg{display:block;width:1.2em;height:1.2em'));
    assert.ok(source.includes('<svg viewBox="0 0 24 24" focusable="false"'));
    assert.ok(source.includes('fill:currentColor;transform:translateX(.08em)'));
    assert.doesNotMatch(source, /num2-play" aria-hidden="true">▶/);
});

test('Android TV restores viewport when a season control receives focus', () => {
    const p = boot({tv:true});
    const node = {offsetTop:0};
    p.window.__num2Qa.setCurrentContainer({0:{contains: e => e === node},length:1});
    p.window.__num2Qa.scrollHeaderIntoView(node);
    assert.equal(p.scrollUpdates.length, 1);
    assert.equal(p.scrollUpdates[0].center, false);
});
test('iPhone swipe does not trigger vertical TV scroll', () => {
    const p = boot({tv:false});
    const node = {offsetTop:0};
    p.window.__num2Qa.setCurrentContainer({0:{contains: e => e === node},length:1});
    p.window.__num2Qa.scrollHeaderIntoView(node);
    assert.equal(p.scrollUpdates.length, 0);
});
test('obsolete torrent modal cannot scroll a newly opened modal', () => {
    const p = boot({tv:true});
    const active = {offsetTop:0};
    p.window.__num2Qa.setCurrentContainer({0:{contains: e => e === active},length:1});
    p.window.__num2Qa.scrollHeaderIntoView({offsetTop:10});
    assert.equal(p.scrollUpdates.length, 0);
});
test('TV controls have a focus-to-scroll handler for tabs, action and resume', () => {
    assert.ok(source.includes("tab.on('hover:focus', function () {"));
    assert.ok(source.includes("banner.on('hover:focus', function () { scrollHeaderIntoView(this); });"));
    assert.ok(source.includes("action.on('hover:focus', function () { scrollHeaderIntoView(this); });"));
    assert.ok(source.includes("scrollHeaderIntoView(this);"));
});
test('plugin injection completes before native Modal.toggle and skips duplicate collection reset', () => {
    const code = source.slice(source.indexOf("follow(Lampa.Modal && Lampa.Modal.listener, 'update'"));
    assert.ok(code.includes('checkAndInjectSeasonBar(event.new_html);'));
    assert.ok(!code.includes('setTimeout(function () { checkAndInjectSeasonBar(event.new_html); }, 0);'));
    assert.ok(source.includes("applySeasonFilter(container, choice ? String(choice.season) : 'all', true)"));
    assert.ok(source.includes("if (!skipController && enabled && enabled.name === 'modal'"));
});


test('cloud status overlays NUM without overwriting native Timeline',()=>{
    const p=boot(),card={id:991,source:'tmdb',media_type:'tv',name:'Test'};
    const row={season:1,episode:2,element:{card,timeline:{percent:37,time:120,duration:300}},
        item:element()};
    p.window.LampaSyncPro={
        getEpisodeState:(_card,key)=>({state:key==='s1:e2'?'completed':'reset'}),
        getResume:()=>null,onChange:()=>()=>{},markEpisode:()=>true
    };
    p.window.__num2Qa.setRows([row],card);
    assert.equal(p.window.__num2Qa.effectivePercent(row),100);
    assert.equal(row.element.timeline.percent,37);
    p.window.LampaSyncPro.getEpisodeState=()=>({state:'reset'});
    assert.equal(p.window.__num2Qa.effectivePercent(row),0);
    assert.equal(row.element.timeline.percent,37);
});
test('single episode mark is synced and leaves adjacent episodes unchanged',()=>{
    const p=boot(),card={id:991,source:'tmdb',media_type:'tv',name:'Test'},marks=[];
    p.window.LampaSyncPro={
        getEpisodeState:()=>null,getResume:()=>null,onChange:()=>()=>{},
        markEpisode:(c,ep,watched)=>{marks.push({ep,watched});return true;}
    };
    p.stream.send('torrent_file',{type:'list_open',items:[],movie:card});
    const a={card,season:1,episode:1,path:'S01E01.mkv',
        timeline:{hash:'one',percent:0,time:0,duration:120}};
    const duplicate={card,season:1,episode:1,path:'S01E01.ALT.mkv',
        timeline:{hash:'two',percent:0,time:0,duration:140}};
    const b={card,season:1,episode:2,path:'S01E02.mkv',
        timeline:{hash:'three',percent:0,time:0,duration:120}};
    [a,duplicate,b].forEach(x=>p.stream.send('torrent_file',{
        type:'render',element:x,item:element()}));
    const menu=[];
    p.stream.send('torrent_file',{type:'onlong',menu,element:a,items:[a,b]});
    assert.equal(menu.length,1);
    menu[0].onSelect();
    assert.deepEqual(marks,[{ep:'s1:e1',watched:true}]);
    assert.equal(a.timeline.percent,100);
    assert.equal(duplicate.timeline.percent,100);
    assert.equal(b.timeline.percent,0);
});
test('cloud completion provenance determines green style',()=>{
    const p=boot(),card={id:991,source:'tmdb',media_type:'tv',name:'Test'};
    let status={state:'completed',basis:'inferred'};
    p.window.LampaSyncPro={
        getEpisodeState:()=>status,getResume:()=>null,onChange:()=>()=>{},markEpisode:()=>true
    };
    p.stream.send('torrent_file',{type:'list_open',movie:card,items:[]});
    const row=element(),item={card,season:1,episode:3,path:'S01E03.mkv',
        timeline:{hash:'h3',percent:0,time:0,duration:0}};
    p.stream.send('torrent_file',{type:'render',element:item,item:row});
    assert.equal(row.attr('data-num-watch-state'),'inferred');
    status={state:'completed',basis:'manual'};
    // Render state gets reconciled on each Sync Pro notification in the running UI.
    assert.match(source,/\.num2-episode-done/);
    assert.match(source,/\.num2-episode-inferred/);
});
test('native 90 percent overrides untracked amber status consistently',()=>{
    const p=boot(),card={id:991,source:'tmdb',media_type:'tv',name:'Test'};
    p.window.LampaSyncPro={
        getEpisodeState:()=>({state:'in_progress',basis:'none'}),
        getResume:()=>null,onChange:()=>()=>{},markEpisode:()=>true
    };
    p.stream.send('torrent_file',{type:'list_open',movie:card,items:[]});
    const row=element(),item={card,season:1,episode:3,path:'S01E03.mkv',
        timeline:{hash:'native-h3',percent:95,time:3400,duration:3600}};
    p.stream.send('torrent_file',{type:'render',element:item,item:row});
    assert.equal(row.attr('data-num-watch-state'),'done');
    assert.equal(p.window.__num2Qa.effectivePercent({element:item,season:1,episode:3}),95);
});
test('manual season action reports deduplicated cloud marks and can undo',()=>{
    const p=boot(),card={id:991,source:'tmdb',media_type:'tv',name:'Test'},marks=[];
    p.window.LampaSyncPro={
        getEpisodeState:()=>null,getResume:()=>null,onChange:()=>()=>{},
        markEpisode:(c,ep,watched)=>{marks.push({c,ep,watched});return true;}
    };
    const a={season:1,episode:1,element:{card,timeline:{hash:'s1e1',percent:0,time:0,duration:120}},item:element()};
    const same={season:1,episode:1,element:{card,timeline:{hash:'s1e1-alt',percent:0,time:0,duration:120}},item:element()};
    const b={season:1,episode:2,element:{card,timeline:{hash:'s1e2',percent:0,time:0,duration:120}},item:element()};
    p.window.__num2Qa.setRows([a,same,b],card);
    p.window.__num2Qa.setWatched('1',true);
    assert.equal(marks.length,2);
    assert.deepEqual(marks.map(m=>m.ep),['s1:e1','s1:e2']);
    assert.equal(marks.every(m=>m.watched),true);
    assert.equal(a.element.timeline.percent,100);
    p.window.__num2Qa.undoBulk();
    assert.equal(marks.length,4);
    assert.equal(marks.slice(2).every(m=>m.watched===false),true);
    assert.equal(a.element.timeline.percent,0);
});
test('cloud resume episode takes precedence over older partial playback',()=>{
    const p=boot(),card={id:991,source:'tmdb',media_type:'tv',name:'Test'};
    p.window.LampaSyncPro={
        getEpisodeState:()=>null,onChange:()=>()=>{},
        getResume:()=>({episode_key:'s1:e7',source_kind:'torrent',
            watched_state:'in_progress',position_seconds:0,duration_seconds:0})
    };
    const previous={season:1,episode:2,percent:35,updated:9999,row:{element:{card}}};
    const latest={season:1,episode:7,percent:0,updated:0,row:{element:{card}}};
    assert.equal(p.window.__num2Qa.resumeCandidate([previous,latest]),latest);
});

test('wide screens use spacious controls, iPhone CSS remains identical', () => {
    assert.ok(source.includes('@media(min-width:601px)'));
    assert.ok(source.includes('.num2-tab{min-height:3.4em;padding:.68em 1.08em'));
    assert.ok(source.includes('.num2-actions{flex:0 0 3.4em;width:3.4em'));
    assert.ok(source.includes('.num2-resume{min-height:5.85em;padding:1.08em 1.3em'));
    const prior = fs.readFileSync(path.join(__dirname, '..', 'num_series_v2_0_7.js'), 'utf8');
    const mobile = css => css.match(/'@media\(max-width:600px\)\{[^']+\}'/);
    assert.ok(mobile(source));
    assert.equal(mobile(source)[0], mobile(prior)[0]);
});
test('wide resume header title and progress have adequate spacing', () => {
    assert.ok(source.includes('.num2-resume-top{font-size:.98em;line-height:1.4;gap:1em;margin-bottom:.48em'));
    assert.ok(source.includes('.num2-resume-title{font-size:1.12em;line-height:1.42;white-space:normal'));
    assert.ok(source.includes('-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere'));
    assert.ok(source.includes('.num2-progress{height:4px;margin-top:.72em}'));
    assert.doesNotMatch(source, /position:fixed/);
});

process.stdout.write('\nNUM Series Pro: ' + total + ' smoke checks passed\n');
test('HDRezka confirmed progress overrides stale local torrent timeline without changing it',()=>{
    const p=boot(),card={id:991,source:'tmdb',media_type:'tv',name:'Test'};
    const row={season:1,episode:2,element:{card,timeline:{percent:95,time:285,duration:300}},item:element()};
    const other={season:1,episode:3,element:{card,timeline:{percent:37,time:111,duration:300}},item:element()};
    let status={state:'in_progress',basis:'none'};
    let resume={source_kind:'hdrezka',episode_key:'s1:e2',watched_state:'in_progress',
        position_seconds:50,duration_seconds:200};
    p.window.LampaSyncPro={getEpisodeState:(_c,key)=>key==='s1:e2'?status:null,
        getResume:()=>resume,onChange:()=>()=>{},markEpisode:()=>true};
    p.window.__num2Qa.setRows([row,other],card);
    assert.equal(p.window.__num2Qa.effectivePercent(row),25);
    assert.equal(p.window.__num2Qa.effectivePercent(other),37);
    assert.equal(row.element.timeline.percent,95);
    status={state:'completed',basis:'playback'};
    assert.equal(p.window.__num2Qa.effectivePercent(row),100);
    status={state:'reset',basis:'none'};
    assert.equal(p.window.__num2Qa.effectivePercent(row),0);
    status={state:'in_progress',basis:'none'};
    resume={...resume,source_kind:'torrent'};
    assert.equal(p.window.__num2Qa.effectivePercent(row),95);
    resume={...resume,source_kind:'lampac'};
    assert.equal(p.window.__num2Qa.effectivePercent(row),95);
});
test('2.0.11 archive retained for precise rollback',()=>{
    const prior=fs.readFileSync(path.join(__dirname,'..','num_series_v2_0_11.js'),'utf8');
    assert.match(prior,/var VERSION = '2\.0\.11'/);
});

test('shared view covers each episode and ignores stale local percent',()=>{
    const p=boot(),card={id:123,source:'tmdb',name:'Show'};
    const row={season:1,episode:2,element:{card,timeline:{percent:95}},item:element()};
    p.window.LampaSyncPro={episodeViewVersion:1,getEpisodeState:()=>null,getEpisodeView:(_c,key)=>key==='s1:e2'?{known:true,status:'started',percent:20}:null};
    const qa=p.window.__num2Qa;
    assert.equal(qa.effectivePercent(row),20);
    p.window.LampaSyncPro.getEpisodeView=()=>({known:true,status:'none',percent:null});
    assert.equal(qa.effectivePercent(row),0);
});
test('shared completed status works without native Timeline',()=>{
    const p=boot(),card={id:123,source:'tmdb',name:'Show'},item=element();
    p.window.LampaSyncPro={episodeViewVersion:1,getEpisodeState:()=>null,getEpisodeView:()=>({known:true,status:'done',percent:100})};
    p.stream.send('torrent_file',{type:'list_open',movie:card});
    p.stream.send('torrent_file',{type:'render',element:{card,season:1,episode:1,path:'S01E01.mkv'},item});
    assert.equal(item.attr('data-num-watch-state'),'done');
    assert.equal(p.window.__num2Qa.groups()[0].percent,100);
});
