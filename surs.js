/**
* SURS Pro / Fixed & Configurable (Полный контроль над Главным экраном)
* Версия: 4.0.48 (Hot Discovery 6.0 fresh data on upgrade)
* Релиз: сбалансированный рейтинг 8+ с порогами 300/150 голосов; диагностика глубины и отбора.
*   - Нормализация карточек Trakt (извлечение show/movie/episode, замена {release_year} реальным годом, TMDB-постеры).
*   - Прямые кнопки на строке: [ ▲ ] на 1 шаг выше, [ ▼ ] на 1 шаг ниже, [ ⤒ В топ ], [ ✓ Вкл ], [ ··· ].
*   - Интерактивная иконка перетаскивания [ ≡ ]: доступна с пульта ТВ и по клику/тапу сразу открывает меню порядка.
* Авторы: aviamovie (оригинальная идея) & Lampa Community / Alexgood321 (стабилизация и визуальный редактор)
*
* Особенности:
*   - Порядок полок фиксирован; фильмы в двух полках 2000-х/2010-х обновляют порядок каждые 5 минут при открытии главной.
*   - Интерактивный редактор полок прямо на ТВ пультом (Вверх ▲ / Вниз ▼ / Скрыть ✕ / Добавить +).
*   - Быстрый доступ к редактору через кнопку «⚙️ Порядок полок» в верхней строке.
*   - Все стриминги РФ (Кинопоиск, Premier, Start, Иви, Okko, Kion, Wink) и Мира (Netflix, Apple TV, Disney, HBO...).
*   - Жанровые полки с иконками, новинки РФ и Мира, турецкие сериалы, дорамы, расписание серий.
*   - Железная фиксация: при клике «Домой», «Новинки» экран всегда остаётся в выбранном вами порядке.
*/

(function () {
'use strict';


function escapeHtml(value) {
return String(value == null ? '' : value).replace(/[&<>"']/g, function(ch) {
return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
});
}

if (window.plugin_surs_fixed_ready || window.__SURS_LIFECYCLE_432) return;
window.__SURS_LIFECYCLE_432 = true;
window.surs_retry_count = window.surs_retry_count || 0;



var SURS_NAV_SETTINGS = [
{ id: 'surs_main', title: 'Главная' },
{ id: 'surs_new', title: 'Новинки Мир' },
{ id: 'surs_rus', title: 'Новинки Россия' },
{ id: 'surs_shelf_manager', title: 'Порядок полок' },
{ id: 'surs_bookmarks', title: 'Закладки' },
{ id: 'surs_history', title: 'История' },
{ id: 'surs_settings', title: 'Настройки' }
];

function navButtonSettingKey(id) {
return 'surs_nav_visible_' + id;
}

function navButtonVisible(id) {
var found = SURS_NAV_SETTINGS.some(function(option) { return option.id === id; });
if (!found) return false;
try {
var key = navButtonSettingKey(id);
var value = Lampa.Storage && typeof Lampa.Storage.field === 'function' ?
Lampa.Storage.field(key) :
Lampa.Storage.get(key, true);

return value !== false && value !== 0 && value !== 'false' && value !== '0';
} catch(e) {
return true;
}
}



window.__SURS_MAIN_SCRIPT_URL = (function() {
try { return document.currentScript && document.currentScript.src || ''; }
catch(e) { return ''; }
})();




window.SURS_EXTERNAL_SHELVES = window.SURS_EXTERNAL_SHELVES || {};
var STORAGE_DISCOVERED_KEY = 'surs_discovered_shelves_v2';
var discoveredLoadedOnce = false;
window.SURS_PERFORMANCE = window.SURS_PERFORMANCE || { script_evaluated_at: Date.now(), screens: {} };
try {
var resourceURL = window.__SURS_MAIN_SCRIPT_URL || '';
var perf = window.performance;
var entries = resourceURL && perf && typeof perf.getEntriesByName === 'function' ?
perf.getEntriesByName(resourceURL, 'resource') : null;
if (entries && entries.length && typeof entries[entries.length - 1].duration === 'number')
window.SURS_PERFORMANCE.resource_duration_ms = entries[entries.length - 1].duration;
} catch(e) {}
window.SURS_SHELF_STATUS = window.SURS_SHELF_STATUS || {};
function recordShelfStatus(id, state) {
if (id) window.SURS_SHELF_STATUS[id] = { state: state, timestamp: Date.now() };
}



function isAnonymousShelf(item) {
if (!item || !item.id) return false;
var title = String(item.title || '');
return title === 'Сторонняя полка' || /^Lampa Row #\d+$/.test(title) || /^ext_row_[a-z0-9]{6}$/.test(item.id) || /^ext_lampa_row_\d+$/.test(item.id);
}

function registerDiscoveredShelf(def) {
if (!def || !def.id) return false;

loadDiscoveredFromStorage();

var previous = window.SURS_EXTERNAL_SHELVES[def.id] || {};
window.SURS_EXTERNAL_SHELVES[def.id] = {
id: def.id,
title: def.title || def.name || previous.title || def.id,
cat: def.cat || previous.cat || 'plugin',
desc: def.desc || previous.desc || 'Сторонний сервис',
def: def.def !== undefined ? def.def : (previous.def !== undefined ? previous.def : false),
loader: typeof def.loader === 'function' ? def.loader : (previous.loader || null),
call: typeof def.call === 'function' ? def.call : (previous.call || null),
raw: def.raw || previous.raw || def,
screen: def.screen !== undefined ? def.screen : previous.screen
};
saveDiscoveredToStorage();
return true;
}



var discoveredSaveTimer = null, discoveredSaveRevision = 0, discoveredSavePending = false;
function flushDiscoveredToStorage() {
if (!discoveredSavePending) return;
discoveredSavePending = false;
if (discoveredSaveTimer !== null) {
clearTimeout(discoveredSaveTimer);
discoveredSaveTimer = null;
}
try {
if (typeof Lampa === 'undefined' || !Lampa.Storage) {
discoveredSavePending = true;
return;
}
var list = [];
for (var key in window.SURS_EXTERNAL_SHELVES) {
var it = window.SURS_EXTERNAL_SHELVES[key];
if (isAnonymousShelf(it)) continue;
list.push({
id: it.id, title: it.title, cat: it.cat,
desc: it.desc, def: it.def
});
}
var existing = Lampa.Storage.get(STORAGE_DISCOVERED_KEY, []);
if (JSON.stringify(existing) !== JSON.stringify(list)) {
Lampa.Storage.set(STORAGE_DISCOVERED_KEY, list);
window.SURS_PERFORMANCE.discovered_writes =
(window.SURS_PERFORMANCE.discovered_writes || 0) + 1;
}
} catch(e) {
discoveredSavePending = true;
}
}
function saveDiscoveredToStorage() {
discoveredSavePending = true;
var revision = ++discoveredSaveRevision;
if (discoveredSaveTimer !== null) clearTimeout(discoveredSaveTimer);
discoveredSaveTimer = setTimeout(function() {
if (revision === discoveredSaveRevision) flushDiscoveredToStorage();
}, 400);
}
try {
if (typeof window.addEventListener === 'function')
window.addEventListener('pagehide', flushDiscoveredToStorage);
if (typeof document !== 'undefined' && document.addEventListener)
document.addEventListener('visibilitychange', function() {
if (document.hidden) flushDiscoveredToStorage();
});
} catch(e) {}

function loadDiscoveredFromStorage() {
if (discoveredLoadedOnce) return;
try {
if (typeof Lampa === 'undefined' || !Lampa.Storage) return;
var saved = Lampa.Storage.get(STORAGE_DISCOVERED_KEY, []);
if (Array.isArray(saved)) {
saved.forEach(function(item) {
if (item && item.id && !isAnonymousShelf(item) && !window.SURS_EXTERNAL_SHELVES[item.id]) {
window.SURS_EXTERNAL_SHELVES[item.id] = item;
}
});
}
discoveredLoadedOnce = true;
} catch(e) {}
}


window.surs_register_shelf = registerDiscoveredShelf;


function patchContentRows() {
try {
if (typeof Lampa !== 'undefined' && Lampa.ContentRows && Lampa.ContentRows.add) {
if (!Lampa.ContentRows.add.__sursWrapped) {
var origAdd = Lampa.ContentRows.add;
var wrappedAdd = function(rowDef) {

var result = origAdd.apply(this, arguments);
try {
if (rowDef && typeof rowDef === 'object' && typeof rowDef.call === 'function' && rowDef.name) {
registerDiscoveredShelf({
id: 'ext_' + String(rowDef.name),
title: rowDef.title || rowDef.name || 'Сторонняя полка',
cat: 'plugin',
desc: 'Lampa ContentRow (' + rowDef.name + ')',
call: rowDef.call,
screen: rowDef.screen,
raw: rowDef
});
}
} catch(e) {
console.error('[SURS Hub] Ошибка перехвата ContentRows.add:', e);
}
return result;
};
wrappedAdd.__sursWrapped = true;
Lampa.ContentRows.add = wrappedAdd;
Lampa.ContentRows.__surs_patched = true;
}
}
} catch(e) {}
}
patchContentRows();




function addPluginStyles() {
if ($('#surs-fixed-styles').length) return;
var style = $(`
            <style id="surs-fixed-styles">
                .surs-project-badge {position:absolute;top:.44em;right:.44em;z-index:3;max-width:76%;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:.28em;padding:.35em .52em;color:#fff;font-family:inherit;font-size:.80em;line-height:1.2;font-weight:600;letter-spacing:0;text-shadow:none;pointer-events:none;box-shadow:none;-webkit-transform:none;transform:none;}
                .surs-project-badge--original {background:#62418e;}
                .surs-project-badge--production {background:#37566b;}
                .surs-project-badge--commissioned {background:#315c86;}
                .surs-project-badge--joint {background:#2c6352;}
                .surs-project-badge--exclusive {background:#80602c;}
                .surs-project-badge--premiere {background:#3b424d;}
                .surs-project-badges-hidden .surs-project-badge {display:none!important;}
                @media(max-width:600px){.surs-project-badge{font-size:.72em;padding:.32em .45em;top:.38em;right:.38em;max-width:76%;}}

                /* Скрытие стандартных надписей (год, заголовок) на компактных карточках */
                .card--button-compact .card__title,
                .card--button-compact .card__age,
                .streaming-card--button-compact .card__title,
                .streaming-card--button-compact .card__age,
                .genre-card--button-compact .card__title,
                .genre-card--button-compact .card__age {
                    display: none !important;
                }

                /* Базовые стили: Кнопки навигации SURS */
                .card--button-compact {
                    width: 7.5em !important;
                    height: 5.2em !important;
                    padding-top: 0 !important;
                    margin-right: 0.8em !important;
                    touch-action: manipulation;
                    cursor: pointer;
                }
                .card--button-compact .card__view {
                    padding-bottom: 0 !important;
                    height: 100% !important;
                    display: flex !important;
                    flex-direction: column !important;
                    align-items: center !important;
                    justify-content: center !important;
                    border-radius: 0.8em !important;
                    background: rgba(255, 255, 255, 0.08) !important;
                    border: 1px solid rgba(255, 255, 255, 0.12) !important;
                    transition: all 0.2s ease !important;
                }
                .card--button-compact.focus .card__view,
                .card--button-compact:hover .card__view {
                    background: rgba(255, 255, 255, 0.25) !important;
                    border-color: #fff !important;
                    transform: scale(1.06) !important;
                    box-shadow: 0 0 15px rgba(255, 255, 255, 0.3) !important;
                }
                .card__button-icon {
                    width: 2.2em;
                    height: 2.2em;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                .card__button-icon svg {
                    width: 100%;
                    height: 100%;
                    fill: currentColor;
                }
                .card__button-label {
                    font-size: 0.85em;
                    font-weight: 600;
                    margin-top: 0.3em;
                    color: #fff;
                    text-align: center;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    max-width: 90%;
                }

                /* Карточки стримингов */
                .streaming-card--button-compact {
                    width: 8em !important;
                    height: 5em !important;
                    padding-top: 0 !important;
                    margin-right: 0.8em !important;
                    touch-action: manipulation;
                    cursor: pointer;
                }
                .streaming-card--button-compact .card__view {
                    padding-bottom: 0 !important;
                    height: 100% !important;
                    display: flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    border-radius: 0.8em !important;
                    background: rgba(20, 20, 25, 0.85) !important;
                    border: 1px solid rgba(255, 255, 255, 0.12) !important;
                    transition: all 0.2s ease !important;
                    padding: 0.5em !important;
                }
                .streaming-card--button-compact.focus .card__view,
                .streaming-card--button-compact:hover .card__view {
                    background: rgba(45, 45, 55, 0.95) !important;
                    border-color: #fff !important;
                    transform: scale(1.08) !important;
                    box-shadow: 0 0 15px rgba(255, 255, 255, 0.35) !important;
                }
                .streaming-card--button-compact[data-surs-stream-selected="true"] .card__view {
                    border-color: #45b87a !important;
                    box-shadow: inset 0 0 0 1px #45b87a !important;
                }
                .streaming-card__svg-icon {
                    width: 100%;
                    height: 100%;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }

                /* Карточки жанров */
                .genre-card--button-compact {
                    width: 8em !important;
                    height: 5.2em !important;
                    padding-top: 0 !important;
                    margin-right: 0.8em !important;
                    touch-action: manipulation;
                    cursor: pointer;
                }
                .genre-card--button-compact .card__view {
                    padding-bottom: 0 !important;
                    height: 100% !important;
                    display: flex !important;
                    flex-direction: column !important;
                    align-items: center !important;
                    justify-content: center !important;
                    border-radius: 0.8em !important;
                    background: rgba(255, 255, 255, 0.08) !important;
                    border: 1px solid rgba(255, 255, 255, 0.12) !important;
                    transition: all 0.2s ease !important;
                }
                .genre-card--button-compact.focus .card__view,
                .genre-card--button-compact:hover .card__view {
                    background: rgba(255, 255, 255, 0.25) !important;
                    border-color: #fff !important;
                    transform: scale(1.08) !important;
                    box-shadow: 0 0 15px rgba(255, 255, 255, 0.3) !important;
                }
                .genre-card__svg-icon {
                    width: 2.2em;
                    height: 2.2em;
                }
                .genre-card__svg-icon svg {
                    width: 100%;
                    height: 100%;
                    fill: #fff;
                }
                .genre-card__label {
                    font-size: 0.85em;
                    font-weight: 600;
                    margin-top: 0.3em;
                    color: #fff;
                    text-align: center;
                }

                /* Адаптация для мобильных устройств (iPhone, Android <= 767px) */
                @media screen and (max-width: 767px) {
                    .card--button-compact {
                        width: 6.8em !important;
                        height: 4.8em !important;
                        margin-right: 0.5em !important;
                    }
                    .card__button-icon {
                        width: 1.8em !important;
                        height: 1.8em !important;
                    }
                    .card__button-label {
                        font-size: 0.75em !important;
                    }
                    .streaming-card--button-compact {
                        width: 7.5em !important;
                        height: 4.5em !important;
                        margin-right: 0.5em !important;
                    }
                    .genre-card--button-compact {
                        width: 6.8em !important;
                        height: 4.8em !important;
                        margin-right: 0.5em !important;
                    }
                    .genre-card__svg-icon {
                        width: 1.8em !important;
                        height: 1.8em !important;
                    }
                    .genre-card__label {
                        font-size: 0.75em !important;
                    }

                }

                /* Адаптация для планшетов (iPad / Tablets 768px - 1024px) */
                @media screen and (min-width: 768px) and (max-width: 1024px) {
                    .card--button-compact {
                        width: 7.5em !important;
                        height: 5em !important;
                    }
                    .streaming-card--button-compact {
                        width: 8.5em !important;
                        height: 4.8em !important;
                    }
                    .genre-card--button-compact {
                        width: 7.5em !important;
                        height: 5em !important;
                    }
                    .surs-sm-wrap {
                        max-width: 92% !important;
                        padding: 1.2em !important;
                    }
                }

                /* Модальное окно настройки полок (SURS v3.7.0 Pro Anti-Slop) */
                .surs-sm-wrap {
                    padding: 1.2em 1.5em;
                    max-width: 920px;
                    margin: 0 auto;
                    box-sizing: border-box;
                }
                .surs-sm-header {
                    margin-bottom: 0.9em;
                    border-bottom: 1px solid rgba(255,255,255,0.1);
                    padding-bottom: 0.8em;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    flex-wrap: wrap;
                    gap: 0.6em;
                }
                .surs-sm-title-group {
                    display: flex;
                    align-items: baseline;
                    gap: 0.8em;
                    flex-wrap: wrap;
                }
                .surs-sm-title {
                    font-size: 1.5em;
                    font-weight: 700;
                    color: #fff;
                    letter-spacing: -0.01em;
                }
                .surs-sm-counter {
                    display: inline-flex;
                    align-items: center;
                    padding: 0.2em 0.7em;
                    border-radius: 999px;
                    background: rgba(41, 128, 185, 0.2);
                    border: 1px solid rgba(52, 152, 219, 0.4);
                    color: #5dade2;
                    font-size: 0.8em;
                    font-weight: 600;
                }
                .surs-sm-legend {
                    color: rgba(255,255,255,0.45);
                    font-size: 0.8em;
                    letter-spacing: 0.02em;
                }
                /* Вкладки категорий */
                .surs-sm-tabs {
                    display: flex;
                    gap: 0.5em;
                    overflow-x: auto;
                    padding-bottom: 0.4em;
                    margin-bottom: 0.8em;
                    scrollbar-width: none;
                    -webkit-overflow-scrolling: touch;
                }
                .surs-sm-tabs::-webkit-scrollbar {
                    display: none;
                }
                .surs-sm-tab {
                    padding: 0.4em 0.9em;
                    border-radius: 8px;
                    background: rgba(255, 255, 255, 0.06);
                    color: rgba(255, 255, 255, 0.7);
                    font-size: 0.85em;
                    font-weight: 600;
                    cursor: pointer;
                    white-space: nowrap;
                    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
                    border: 1px solid rgba(255, 255, 255, 0.08);
                    user-select: none;
                }
                .surs-sm-tab.active {
                    background: #2980b9;
                    color: #fff;
                    border-color: rgba(255, 255, 255, 0.3);
                    box-shadow: 0 2px 8px rgba(41, 128, 185, 0.4);
                }
                .surs-sm-tab.focus {
                    transform: scale(1.05);
                    box-shadow: 0 0 12px rgba(52, 152, 219, 0.8);
                    border-color: #3498db;
                    background: #2980b9;
                    color: #fff;
                }
                .surs-sm-list {
                    position: relative;
                    max-height: 52vh;
                    overflow-y: auto;
                    padding-right: 0.4em;
                    margin-bottom: 0.9em;
                    scroll-behavior: smooth;
                    -webkit-overflow-scrolling: touch;
                }
                .surs-sm-item {
                    display: flex;
                    align-items: center;
                    background: rgba(255,255,255,0.04);
                    border: 1px solid rgba(255,255,255,0.08);
                    border-radius: 10px;
                    padding: 0.6em 0.9em;
                    margin-bottom: 0.5em;
                    transition: background 0.15s, border-color 0.15s, transform 0.15s;
                    box-sizing: border-box;
                }
                .surs-sm-item:hover {
                    background: rgba(255,255,255,0.07);
                    border-color: rgba(255,255,255,0.15);
                }
                .surs-sm-item:focus-within,
                .surs-sm-item.focus {
                    background: rgba(41, 128, 185, 0.12);
                    border-color: rgba(52, 152, 219, 0.5);
                }
                .surs-sm-item--disabled {
                    opacity: 0.45;
                }
                .surs-sm-drag-handle {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    width: 32px;
                    height: 36px;
                    margin-right: 0.5em;
                    color: rgba(255, 255, 255, 0.45);
                    background: rgba(255, 255, 255, 0.04);
                    border: 1px solid rgba(255, 255, 255, 0.07);
                    border-radius: 6px;
                    cursor: grab;
                    user-select: none;
                    touch-action: none;
                    flex-shrink: 0;
                    transition: color 0.15s, transform 0.15s, background 0.15s, border-color 0.15s;
                }
                .surs-sm-drag-handle:hover,
                .surs-sm-drag-handle.focus {
                    color: #fff;
                    background: rgba(41, 128, 185, 0.3);
                    border-color: #3498db;
                    box-shadow: 0 0 10px rgba(52, 152, 219, 0.5);
                    transform: scale(1.08);
                }
                .surs-sm-drag-handle:active {
                    cursor: grabbing;
                    background: #2980b9;
                }
                .surs-sm-item--dragging {
                    opacity: 0.35;
                    background: rgba(41, 128, 185, 0.2) !important;
                    border: 2px dashed #3498db !important;
                    pointer-events: none !important;
                }
                .surs-sm-item--drag-over {
                    border-top: 3px solid #3498db !important;
                    transform: translateY(-2px);
                    transition: transform 0.15s ease;
                }
                .surs-sm-info {
                    flex: 1;
                    min-width: 0;
                    margin-right: 0.8em;
                }
                .surs-sm-title-line {
                    display: flex;
                    align-items: center;
                    flex-wrap: wrap;
                    gap: 0.5em;
                }
                .surs-sm-badge {
                    display: inline-flex;
                    align-items: center;
                    padding: 0.15em 0.5em;
                    border-radius: 4px;
                    font-size: 0.7em;
                    font-weight: 700;
                    text-transform: uppercase;
                    letter-spacing: 0.04em;
                    vertical-align: middle;
                    flex-shrink: 0;
                }
                .surs-sm-badge--surs {
                    background: rgba(41, 128, 185, 0.25);
                    color: #54a0ff;
                    border: 1px solid rgba(84, 160, 255, 0.4);
                }
                .surs-sm-badge--core {
                    background: rgba(230, 126, 34, 0.25);
                    color: #f39c12;
                    border: 1px solid rgba(243, 156, 18, 0.4);
                }
                .surs-sm-badge--plugin {
                    background: rgba(39, 174, 96, 0.25);
                    color: #2ecc71;
                    border: 1px solid rgba(46, 204, 113, 0.4);
                }
                .surs-sm-badge--trakt {
                    background: rgba(231, 76, 60, 0.25);
                    color: #ff6b6b;
                    border: 1px solid rgba(255, 107, 107, 0.4);
                }
                .surs-sm-name {
                    font-size: 1.05em;
                    font-weight: 600;
                    color: #fff;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .surs-sm-desc {
                    font-size: 0.78em;
                    color: rgba(255, 255, 255, 0.5);
                    margin-top: 0.15em;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .surs-sm-actions {
                    display: flex;
                    align-items: center;
                    gap: 0.45em;
                    flex-shrink: 0;
                }
                .surs-sm-toggle {
                    min-width: 5.2em;
                    padding: 0.38em 0.8em;
                    border-radius: 6px;
                    font-weight: 600;
                    font-size: 0.88em;
                    text-align: center;
                    cursor: pointer;
                    background: rgba(255,255,255,0.08);
                    color: #aaa;
                    transition: all 0.2s;
                    border: 1px solid rgba(255,255,255,0.06);
                    user-select: none;
                }
                .surs-sm-toggle.active {
                    background: #27ae60;
                    color: #fff;
                    border-color: rgba(46, 204, 113, 0.4);
                }
                .surs-sm-toggle.focus {
                    box-shadow: 0 0 12px #27ae60;
                    transform: scale(1.06);
                }
                .surs-sm-navbtn {
                    height: 2.2em;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    padding: 0 0.65em;
                    background: rgba(255,255,255,0.08);
                    border: 1px solid rgba(255,255,255,0.08);
                    border-radius: 6px;
                    color: #fff;
                    font-size: 0.9em;
                    font-weight: 600;
                    cursor: pointer;
                    transition: all 0.2s;
                    user-select: none;
                    gap: 0.3em;
                }
                .surs-sm-navbtn.focus {
                    background: #2980b9;
                    box-shadow: 0 0 10px #2980b9;
                    border-color: #3498db;
                    transform: scale(1.06);
                    color: #fff;
                }
                .surs-sm-navbtn--top {
                    background: rgba(41, 128, 185, 0.2);
                    border: 1px solid rgba(52, 152, 219, 0.4);
                    color: #5dade2;
                }
                .surs-sm-navbtn--top.focus {
                    background: #2980b9;
                    color: #fff;
                    box-shadow: 0 0 12px #3498db;
                    border-color: #5dade2;
                }
                .surs-sm-navbtn--more {
                    min-width: 2.2em;
                    padding: 0 0.4em;
                    color: rgba(255,255,255,0.7);
                    font-weight: 700;
                    letter-spacing: 0.1em;
                }
                .surs-sm-navbtn--step {
                    min-width: 2.1em;
                    padding: 0 0.4em;
                    font-size: 0.95em;
                    line-height: 1;
                }
                .surs-sm-navbtn--step svg {
                    pointer-events: none;
                }
                .surs-sm-navbtn--disabled {
                    opacity: 0.35;
                    cursor: default;
                    pointer-events: none;
                }
                /* Нижний колонтитул (Dock) */
                .surs-sm-footer {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 0.8em;
                    border-top: 1px solid rgba(255,255,255,0.1);
                    padding-top: 0.8em;
                    position: sticky;
                    bottom: 0;
                    background: #14161b;
                    z-index: 10;
                    margin-top: auto;
                }
                .surs-sm-footer-left {
                    display: flex;
                    align-items: center;
                    gap: 0.6em;
                }
                .surs-sm-footer-right {
                    display: flex;
                    align-items: center;
                    gap: 0.6em;
                }
                .surs-sm-btn {
                    padding: 0.65em 1.2em;
                    border-radius: 8px;
                    font-size: 0.95em;
                    font-weight: 600;
                    cursor: pointer;
                    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: 0.4em;
                    user-select: none;
                    border: 1px solid transparent;
                }
                .surs-sm-btn.focus {
                    transform: scale(1.05);
                    box-shadow: 0 0 15px rgba(255,255,255,0.3);
                }
                .surs-sm-btn--primary {
                    background: #2980b9;
                    color: #fff;
                    border-color: rgba(255,255,255,0.2);
                    box-shadow: 0 2px 10px rgba(41, 128, 185, 0.4);
                }
                .surs-sm-btn--primary.focus {
                    background: #3498db;
                    box-shadow: 0 0 15px rgba(52, 152, 219, 0.8);
                }
                .surs-sm-btn--ghost {
                    background: rgba(255,255,255,0.08);
                    color: rgba(255,255,255,0.85);
                    border-color: rgba(255,255,255,0.1);
                }
                .surs-sm-btn--ghost:hover, .surs-sm-btn--ghost.focus {
                    background: rgba(255,255,255,0.16);
                    color: #fff;
                    border-color: rgba(255,255,255,0.25);
                }
                .surs-sm-btn--rescan {
                    background: rgba(41, 128, 185, 0.15);
                    color: #5dade2;
                    border-color: rgba(52, 152, 219, 0.3);
                }
                .surs-sm-btn--rescan.focus {
                    background: #2980b9;
                    color: #fff;
                    box-shadow: 0 0 15px rgba(52, 152, 219, 0.7);
                }
                .surs-sm-btn--reset {
                    background: transparent;
                    color: rgba(231, 76, 60, 0.8);
                    border-color: transparent;
                }
                .surs-sm-btn--reset:hover, .surs-sm-btn--reset.focus {
                    background: rgba(231, 76, 60, 0.15);
                    color: #ff6b6b;
                    border-color: rgba(231, 76, 60, 0.3);
                    box-shadow: 0 0 10px rgba(231, 76, 60, 0.5);
                }
                /* Legacy 680px/3.8 overrides removed in 3.9; the scoped editor
                   below has separate phone, tablet, desktop and TV layouts. */
                .surs-sm-item--unavailable .surs-sm-desc { color: #e5af71; }

                /* SURS 3.8.4: row-specific adaptive navigation (no impact on films). */
                .items-line.surs-nav-line {
                    padding-bottom: 1.6em !important;
                }
                .surs-nav-line .scroll--horizontal,
                .surs-nav-line .scroll__content {
                    width: 100% !important;
                    box-sizing: border-box;
                }
                .surs-nav-line .scroll__content {
                    padding-left: 0.8em !important;
                    padding-right: 0.8em !important;
                }
                .surs-nav-line .scroll__body.mapping--line {
                    display: grid !important;
                    grid-template-columns: repeat(var(--surs-nav-count, 7), minmax(0, 1fr));
                    column-gap: 0.7em;
                    row-gap: 0.7em;
                    align-items: stretch;
                    width: 100% !important;
                    max-width: calc(var(--surs-nav-count, 7) * 10em);
                    min-width: 0;
                    margin-left: auto;
                    margin-right: auto;
                    box-sizing: border-box;
                }
                /* Fixed fallback widths for browsers without calc() multiplication. */
                .surs-nav-line[data-surs-nav-count="1"] .scroll__body.mapping--line { max-width: 10em !important; }
                .surs-nav-line[data-surs-nav-count="2"] .scroll__body.mapping--line { max-width: 20em !important; }
                .surs-nav-line[data-surs-nav-count="3"] .scroll__body.mapping--line { max-width: 30em !important; }
                .surs-nav-line[data-surs-nav-count="4"] .scroll__body.mapping--line { max-width: 40em !important; }
                .surs-nav-line[data-surs-nav-count="5"] .scroll__body.mapping--line { max-width: 50em !important; }
                .surs-nav-line[data-surs-nav-count="6"] .scroll__body.mapping--line { max-width: 60em !important; }
                .surs-nav-line .card--button-compact {
                    width: 100% !important;
                    min-width: 0 !important;
                    height: 5.6em !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    box-sizing: border-box;
                }
                .surs-nav-line .card--button-compact .card__view {
                    height: 100% !important;
                    min-height: 0 !important;
                    margin: 0 !important;
                    padding: 0.45em !important;
                    box-sizing: border-box;
                    gap: 0.22em;
                    transform: none !important;
                }
                .surs-nav-line .card__button-icon {
                    width: 2em !important;
                    height: 2em !important;
                    flex: 0 0 auto;
                }
                .surs-nav-line .card__button-icon svg {
                    display: block;
                    width: 100% !important;
                    height: 100% !important;
                }
                .surs-nav-line .card__button-label {
                    display: block;
                    margin: 0 !important;
                    max-width: 100% !important;
                    font-size: 0.79em !important;
                    font-weight: 600;
                    line-height: 1.18;
                    white-space: normal !important;
                    overflow-wrap: break-word;
                    text-overflow: clip;
                    text-align: center;
                }
                /* Third-party movie badges are never meaningful on navigation tiles. */
                .surs-nav-line .card__type,
                .surs-nav-line .card__quality,
                .surs-nav-line .card__vote,
                .surs-nav-line .card__marker,
                .surs-nav-line .card__icons,
                .surs-nav-line .card__age,
                .surs-nav-line .card__title {
                    display: none !important;
                }
                .surs-nav-line .card--button-compact.focus .card__view,
                .surs-nav-line .card--button-compact.hover .card__view,
                .surs-nav-line .card--button-compact:hover .card__view {
                    background: rgba(255,255,255,0.16) !important;
                    border-color: rgba(255,255,255,0.65) !important;
                    box-shadow: 0 0 0 0.12em rgba(255,255,255,0.18) !important;
                    transform: none !important;
                }
                /* Touch layouts: all seven icons are always in ONE row, including
                   iPhone portrait and narrow iPad Split View. Film rows are unaffected. */
                .surs-nav-line .card__button-label--mobile {
                    display: none !important;
                }
                @media screen and (max-width: 820px) {
                    .surs-nav-line--touch .scroll__content {
                        padding-left: 0.2em !important;
                        padding-right: 0.2em !important;
                    }
                    .surs-nav-line--touch .scroll__body.mapping--line {
                        grid-template-columns: repeat(var(--surs-nav-count, 7), minmax(0, 1fr)) !important;
                        column-gap: clamp(2px, 0.65vw, 5px) !important;
                        row-gap: 0 !important;
                        max-width: 100%;
                        max-width: min(100%, calc(var(--surs-nav-count, 7) * 7.8em)) !important;
                    }
                    .surs-nav-line--touch .card--button-compact {
                        height: 4.5em !important;
                        min-width: 0 !important;
                        max-width: none !important;
                    }
                    .surs-nav-line--touch .card--button-compact .card__view {
                        padding: 0.2em 0.05em !important;
                        gap: 0.15em !important;
                    }
                    .surs-nav-line--touch .card__button-icon {
                        width: clamp(20px, 5.2vw, 27px) !important;
                        height: clamp(20px, 5.2vw, 27px) !important;
                    }
                    .surs-nav-line--touch .card__button-label:not(.card__button-label--mobile) {
                        display: none !important;
                    }
                    .surs-nav-line--touch .card__button-label--mobile {
                        display: block !important;
                        font-size: clamp(9px, 2.5vw, 11px) !important;
                        line-height: 1.1 !important;
                        white-space: nowrap !important;
                        overflow: hidden !important;
                        text-overflow: clip !important;
                    }
                }
                @media screen and (max-width: 350px) {
                    .surs-nav-line--touch .card--button-compact {
                        height: 3.65em !important;
                    }
                    .surs-nav-line--touch .card__button-label--mobile {
                        display: none !important;
                    }
                }
                @media screen and (max-width: 690px) and (hover: hover) {
                    .surs-nav-line:not(.surs-nav-line--touch) .scroll__body.mapping--line {
                        width: max-content !important;
                        min-width: 44em;
                        margin-left: 0;
                    }
                }

            </style>
        `);
$('body').append(style);
}



var globalStreaming = [
{ id: 213, title: 'Netflix' },
{ id: 2552, title: 'Apple TV+' },
{ id: 2739, title: 'Disney+' },
{ id: 1024, title: 'Amazon Prime Video' },
{ id: 3186, title: 'Max' },
{ id: 4330, title: 'Paramount+' },
{ id: 3353, title: 'Peacock' },
{ id: 453, title: 'Hulu' },
{ id: 49, title: 'HBO' },
{ id: 318, title: 'Starz' }
];

var russianStreaming = [
{ id: 3827, title: 'Кинопоиск HD' },
{ id: 2859, title: 'Premier' },
{ id: 2493, title: 'Start' },
{ id: 3923, title: 'ИВИ' },
{ id: 3871, title: 'Okko' },
{ id: 4085, title: 'KION' },
{ id: 5806, title: 'Wink' },
{ id: 3882, title: 'More.TV' },
{ id: 1191, title: 'ТНТ' },
{ id: 806, title: 'СТС' }
];

var movieGenres = [
{ id: 28, title: 'filter_genre_ac', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M30 4C28.896 4 28 4.896 28 6C28 7.104 28.896 8 30 8C31.104 8 32 7.104 32 6C32 4.896 31.104 4 30 4ZM23.91 5.01599L13.757 0.285004C13.258 0.0530037 12.66 0.269005 12.428 0.768005C12.195 1.26901 12.411 1.86398 12.911 2.09698L22.746 6.67999L23.085 7.01999L19.082 11.022C18.618 10.18 18.018 9.39499 17.344 8.82999L9.345 2.12C8.556 1.46 7.31902 1.459 6.52802 2.121L6.17401 2.41901L4.48599 0H1C0.447 0 0 0.447 0 1C0 1.553 0.447 2 1 2H3.44299L10.862 12.636C11.709 13.848 12.534 16.121 12.664 17.598L13.758 30.091C13.851 31.161 14.766 32 15.841 32H20V18.997C26.609 18.951 28.932 18.305 28.977 11.506C28.983 10.687 28.564 9.669 27.981 9.086L23.91 5.01599ZM18 30H15.841C15.808 30 15.753 29.95 15.75 29.917L14.656 17.424C14.496 15.597 13.55 12.99 12.502 11.49L7.32101 4.06299L7.811 3.65201C7.864 3.60901 8.00799 3.60901 8.05899 3.65201L16.058 10.36C17.092 11.228 17.999 12.961 17.999 14.068V30H18ZM20 16.998C20 16.998 20.001 14.021 20 14H26.848C26.476 16.725 25.066 16.977 20 16.998ZM26.968 12H20.933L24.5 8.43399L26.566 10.5C26.767 10.701 26.978 11.211 26.976 11.492C26.976 11.672 26.971 11.832 26.968 12Z"/></svg>' },
{ id: 12, title: 'filter_genre_ad', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M8 16.001C5.794 16.001 4 17.795 4 20C4 22.206 5.794 24 8 24C10.206 24 12 22.206 12 20C12 17.795 10.206 16.001 8 16.001ZM8 22C6.897 22 6 21.103 6 20C6 18.897 6.897 18.001 8 18.001C9.103 18.001 10 18.897 10 20C10 21.103 9.103 22 8 22ZM27.707 8.29199C27.316 7.90099 26.684 7.90099 26.293 8.29199L24 10.586L21.707 8.29199C21.316 7.90099 20.684 7.90099 20.293 8.29199C19.902 8.68299 19.902 9.31499 20.293 9.70599L22.586 12L20.293 14.293C19.902 14.684 19.902 15.316 20.293 15.707C20.488 15.902 20.744 16 21 16C21.256 16 21.512 15.902 21.707 15.707L24 13.414L26.293 15.707C26.488 15.902 26.744 16 27 16C27.256 16 27.512 15.902 27.707 15.707C28.098 15.316 28.098 14.684 27.707 14.293L25.414 12L27.707 9.70599C28.098 9.31499 28.098 8.68299 27.707 8.29199ZM30.442 2.552C28.506 1.784 26.227 1 24 1C21.21 1 18.309 2.21999 15.503 3.39899C12.817 4.52799 10.281 5.59399 8 5.59399C6.161 5.59399 4.085 4.86199 2.298 4.14499C2.066 4.05099 1.82999 4.004 1.59799 4.004C0.686992 4.004 0 4.73099 0 5.69299V27.1C0 28.06 0.667009 29.051 1.55301 29.407C3.61701 30.235 5.827 31.001 8 31.001C10.685 31.001 13.528 29.806 16.278 28.649C18.901 27.546 21.613 26.406 24 26.406C25.89 26.406 27.944 27.119 29.705 27.817C29.935 27.908 30.169 27.955 30.399 27.955C31.311 27.955 32 27.227 32 26.264V4.85901C32 3.89601 31.331 2.904 30.442 2.552ZM30 25.784C28.163 25.076 26.059 24.405 24 24.405C21.21 24.405 18.309 25.625 15.503 26.804C12.817 27.934 10.281 29 8 29C6.161 29 4.085 28.268 2.298 27.551C2.167 27.498 2 27.245 2 27.1V6.17899C3.935 6.93599 5.983 7.595 8 7.595C10.685 7.595 13.528 6.40001 16.278 5.24301C18.901 4.14001 21.613 3 24 3C25.89 3 27.944 3.71301 29.705 4.41101C29.835 4.46201 30 4.71299 30 4.85699V25.784ZM23 18C22.447 18 22 18.447 22 19C22 19.553 22.447 20 23 20C23.553 20 24 19.553 24 19C24 18.447 23.553 18 23 18ZM20 20C19.447 20 19 20.447 19 21C19 21.553 19.447 22 20 22C20.553 22 21 21.553 21 21C21 20.447 20.553 20 20 20ZM17 18C16.447 18 16 18.447 16 19C16 19.553 16.447 20 17 20C17.553 20 18 19.553 18 19C18 18.447 17.553 18 17 18ZM9 14C9.553 14 10 13.553 10 13C10 12.447 9.553 12 9 12C8.447 12 8 12.447 8 13C8 13.553 8.447 14 9 14ZM17 16C17 15.447 16.553 15 16 15C15.447 15 15 15.447 15 16C15 16.553 15.447 17 16 17C16.553 17 17 16.553 17 16ZM16 13C16 12.447 15.553 12 15 12C14.447 12 14 12.447 14 13C14 13.553 14.447 14 15 14C15.553 14 16 13.553 16 13ZM12 10C11.447 10 11 10.447 11 11C11 11.553 11.447 12 12 12C12.553 12 13 11.553 13 11C13 10.447 12.553 10 12 10Z"/></svg>' },
{ id: 16, title: 'filter_genre_mv', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M31.0747 14.7325C30.5167 14.2365 29.7527 14.0346 28.9447 14.1116C29.0967 12.2086 28.9527 10.1776 28.0347 8.71458C27.3257 7.58458 26.2137 6.89952 24.8167 6.73252C24.6417 6.71152 24.4627 6.62754 24.3817 6.56254C24.3747 6.06954 24.7977 5.58857 25.8107 4.92857C26.3787 4.55857 26.6587 4.00153 26.5547 3.44053C26.4517 2.88153 25.9997 2.46657 25.3457 2.32957C23.2507 1.89257 18.2067 1.29357 15.7777 5.02757C14.4637 3.84857 12.0667 2.17354 9.16966 2.45854C8.63566 2.51054 8.17968 2.78956 7.91868 3.22556C7.63369 3.70056 7.60365 4.30758 7.83665 4.89158C8.11165 5.58058 8.1897 6.30855 8.1967 6.85655C6.6907 6.62055 4.5987 6.61055 2.9987 7.83055C1.8767 8.68455 1.2077 9.98353 1.0117 11.6905C0.959703 12.1345 1.0137 13.2256 2.5977 13.7676C2.7257 13.8116 2.85165 13.9325 2.97465 14.1065C2.19665 14.0495 1.46165 14.2545 0.922652 14.7345C0.0686524 15.4955 -0.628325 17.1145 0.908675 20.5075C1.72168 22.3075 2.60765 23.3176 3.61265 23.5956C4.16265 23.7496 4.7167 23.6786 5.2827 23.3666C7.2617 27.5266 11.2487 30.0016 15.9967 30.0016C20.7257 30.0016 24.6967 27.5486 26.7137 23.3666C27.2417 23.6716 27.8147 23.7535 28.3817 23.5965C29.3887 23.3205 30.2757 22.3105 31.0907 20.5085C32.6287 17.1115 31.9317 15.4925 31.0747 14.7325ZM4.1887 9.42558C5.3267 8.56058 7.05167 8.69052 7.97667 8.84452C8.55767 8.94352 9.12767 8.79155 9.54967 8.43455C9.94567 8.10055 10.1677 7.62352 10.1757 7.09452C10.1857 6.42052 10.1227 5.44355 9.77971 4.42655C11.9377 4.42555 13.7437 5.83356 14.6787 6.72056C15.0877 7.11056 15.5867 7.28255 16.0837 7.21055C16.5867 7.13655 17.0257 6.81555 17.3186 6.30955C18.6616 3.98655 21.6047 3.84855 23.6297 4.07755C22.9387 4.70955 22.2847 5.62554 22.4187 6.85954C22.5317 7.92454 23.5957 8.60155 24.5857 8.71855C25.4017 8.81655 25.9667 9.15555 26.3617 9.78355C27.0127 10.8215 27.0977 12.4675 26.9477 14.1045L26.5117 13.4435C25.9517 12.5945 24.7737 12.2276 23.8267 12.5986L22.8847 12.9726C22.7917 13.0116 22.5647 12.9516 22.4987 12.8686L20.4007 10.1745C20.0497 9.72454 19.5427 9.46653 19.0077 9.46653H18.9917C18.4517 9.47153 17.9427 9.73753 17.5967 10.1985L15.7957 12.5986C15.7427 12.6676 15.5497 12.7146 15.4707 12.6866L10.3077 10.4726C9.75366 10.2366 9.17171 10.2746 8.71471 10.5746C8.26171 10.8766 7.99968 11.3956 7.99968 11.9996V14.9996H5.50566C5.08066 13.5786 4.38467 12.2656 3.23167 11.8716C3.12067 11.8336 3.04469 11.7995 2.99669 11.7735C3.14569 10.6915 3.5367 9.92358 4.1887 9.42558ZM29.2697 19.6816C28.4677 21.4526 27.9137 21.6505 27.8527 21.6665C27.8277 21.6745 27.7857 21.6866 27.6667 21.6026C27.0197 21.1516 26.4727 21.1726 26.1247 21.2646C25.7827 21.3596 25.3087 21.6185 24.9927 22.3175C23.3617 25.9285 20.0827 28.0005 15.9967 28.0005C11.9137 28.0005 8.63571 25.9316 7.00371 22.3246C6.68771 21.6256 6.21265 21.3665 5.87065 21.2715C5.52265 21.1745 4.9757 21.1576 4.3297 21.6056C4.2157 21.6846 4.17165 21.6736 4.14665 21.6676C4.08465 21.6506 3.53066 21.4515 2.72966 19.6825C1.74066 17.4985 1.96266 16.4836 2.25066 16.2286C2.52366 15.9846 3.15069 16.0556 3.70769 16.3916C3.73969 16.4116 3.77665 16.4126 3.81065 16.4286C3.99465 17.2696 4.12271 18.2055 4.16771 19.0755C4.19771 19.6265 4.67166 20.0545 5.20866 20.0205C5.75466 19.9915 6.17367 19.5215 6.14567 18.9695C6.12367 18.5415 6.06865 17.8206 5.94365 16.9986H7.99968C9.10268 16.9986 9.99968 16.1016 9.99968 14.9986V12.5155L14.6877 14.5256C15.6247 14.9256 16.7887 14.6125 17.3987 13.7995L19.0137 11.6465L20.9217 14.0965C21.5327 14.8825 22.6927 15.2005 23.6237 14.8315L24.5657 14.4576C24.6397 14.4266 24.7997 14.4806 24.8417 14.5436L26.1627 16.5486C26.2517 16.6846 26.3707 16.7875 26.5017 16.8625C26.3277 17.6405 26.1387 18.3065 25.9907 18.7555C25.8167 19.2785 26.0957 19.8455 26.6147 20.0215C26.7187 20.0565 26.8257 20.0735 26.9287 20.0735C27.3417 20.0735 27.7277 19.8095 27.8667 19.3905C27.9657 19.0925 28.3637 17.8295 28.6607 16.2135C29.1037 16.0435 29.5307 16.0376 29.7447 16.2276C30.0357 16.4836 30.2587 17.4986 29.2697 19.6816ZM12.9997 18.9996C13.5527 18.9996 13.9997 18.5526 13.9997 17.9996C13.9997 17.4466 13.5527 16.9996 12.9997 16.9996C12.4467 16.9996 11.9997 17.4466 11.9997 17.9996C11.9997 18.5526 12.4467 18.9996 12.9997 18.9996ZM18.9997 18.9996C19.5527 18.9996 19.9997 18.5526 19.9997 17.9996C19.9997 17.4466 19.5527 16.9996 18.9997 16.9996C18.4467 16.9996 17.9997 17.4466 17.9997 17.9996C17.9997 18.5526 18.4467 18.9996 18.9997 18.9996ZM21.3367 20.0306C16.8487 24.0036 15.1507 24.0036 10.6627 20.0306C10.2497 19.6666 9.61666 19.7046 9.25066 20.1166C8.88465 20.5306 8.92365 21.1625 9.33665 21.5285C11.9517 23.8415 13.9767 24.9996 15.9997 24.9996C18.0227 24.9996 20.0477 23.8425 22.6627 21.5285C23.0757 21.1625 23.1147 20.5306 22.7487 20.1166C22.3837 19.7036 21.7497 19.6656 21.3367 20.0306Z"/></svg>' },
{ id: 35, title: 'filter_genre_cm', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M16 0C7.178 0 0 7.178 0 16C0 24.822 7.178 32 16 32C24.822 32 32 24.822 32 16C32 7.178 24.822 0 16 0ZM16 30C8.28 30 2 23.72 2 16C2 8.28 8.28 2 16 2C23.72 2 30 8.28 30 16C30 23.72 23.72 30 16 30ZM19.394 13.749L23.58 15.691C23.716 15.754 23.859 15.784 24 15.784C24.378 15.784 24.739 15.57 24.908 15.205C25.14 14.704 24.923 14.109 24.422 13.877L20.914 12.249L24.262 11.345C24.795 11.2 25.111 10.652 24.967 10.118C24.822 9.58398 24.268 9.27102 23.74 9.41302L19.671 10.514C18.39 10.86 18.14 11.6 18.105 12.01C18.069 12.419 18.19 13.19 19.394 13.749ZM7.09299 15.205C7.26199 15.57 7.62301 15.784 8.00101 15.784C8.14201 15.784 8.28499 15.755 8.42099 15.691L12.607 13.749C13.81 13.19 13.931 12.419 13.897 12.01C13.862 11.6 13.612 10.86 12.331 10.513L8.26199 9.41302C7.73499 9.26702 7.18 9.58298 7.035 10.118C6.891 10.651 7.20699 11.2 7.73999 11.345L11.088 12.249L7.57999 13.877C7.07799 14.109 6.85999 14.704 7.09299 15.205ZM23 17H9C7.897 17 7 17.878 7 18.957C7 19.766 7.43599 20.764 8.03699 21.331C11.163 24.278 13.469 25.984 16 25.984C18.531 25.984 20.837 24.278 23.964 21.331C24.565 20.764 25 19.766 25 18.957C25 17.878 24.103 17 23 17ZM22.592 19.876C19.414 22.871 17.627 23.984 16 23.984C14.373 23.984 12.586 22.871 9.409 19.876C9.21 19.688 9 19.216 9 19L23 18.957C23 19.216 22.79 19.688 22.592 19.876Z"/></svg>' },
{ id: 80, title: 'filter_genre_cr', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M22 9C22.553 9 23 8.553 23 8C23 7.447 22.553 7 22 7C21.447 7 21 7.447 21 8C21 8.553 21.447 9 22 9ZM26 9C26.553 9 27 8.553 27 8C27 7.447 26.553 7 26 7C25.447 7 25 7.447 25 8C25 8.553 25.447 9 26 9ZM30 7C29.447 7 29 7.447 29 8C29 8.553 29.447 9 30 9C30.553 9 31 8.553 31 8C31 7.447 30.553 7 30 7ZM27.5 12.33C27.979 12.605 28.589 12.441 28.866 11.963C29.141 11.484 28.979 10.873 28.499 10.598C28.02 10.321 27.41 10.485 27.134 10.963C26.858 11.441 27.021 12.053 27.5 12.33ZM14.24 13H17C18.103 13 19 12.103 19 11V5C19 3.897 18.103 3 16.999 3H15.87C15.504 3 14.973 2.782 14.399 2.483C14.394 2.481 14.39 2.47801 14.385 2.47601C13.855 2.19901 13.29 1.85599 12.784 1.54599C12.54 1.39699 12.3 1.25 12.067 1.112C10.841 0.385 9.434 0 8 0C3.589 0 0 3.589 0 8C0 12.411 3.589 16 8 16C10.431 16 12.726 14.888 14.24 13ZM15 4.87299C15.297 4.95099 15.589 5 15.87 5H17V11H15V4.87299ZM13 11.312L12.92 11.427C11.796 13.037 9.956 13.999 8 13.999C4.691 13.999 2 11.308 2 7.99899C2 4.68999 4.691 1.99899 8 1.99899C9.075 1.99899 10.129 2.28701 11.049 2.83301C11.275 2.96701 11.507 3.10799 11.743 3.25299C12.16 3.50799 12.581 3.76199 13 3.99799V11.312ZM29.102 15.972L23.906 12.972C22.982 12.441 21.705 12.784 21.174 13.704L19.795 16.095C17.402 16.462 15.292 17.894 14.076 19.999C13.008 21.85 12.723 24.005 13.277 26.069C13.83 28.132 15.153 29.858 17.004 30.926C18.22 31.628 19.602 31.998 20.998 31.998C23.851 31.998 26.508 30.465 27.933 27.997C28.649 26.757 29.019 25.346 29.003 23.918C29 23.647 28.993 23.365 28.985 23.079C28.97 22.485 28.956 21.825 28.981 21.228V21.219C29.009 20.571 29.086 19.998 29.27 19.68L29.833 18.702C30.1 18.239 30.171 17.701 30.033 17.185C29.896 16.671 29.564 16.239 29.102 15.972ZM26.199 26.998C25.131 28.85 23.137 29.999 20.997 29.999C19.95 29.999 18.915 29.721 18.003 29.194C16.615 28.393 15.623 27.099 15.208 25.551C14.793 24.002 15.006 22.386 15.808 20.998C16.786 19.304 18.538 18.191 20.496 18.022L20.633 18.01L26.969 21.668C26.963 22.148 26.973 22.64 26.986 23.127C26.993 23.404 27 23.677 27.003 23.939C27.014 25.011 26.736 26.068 26.199 26.998ZM27.537 18.682C27.396 18.926 27.293 19.203 27.211 19.5L21.905 16.437L22.905 14.705L28.099 17.707L27.537 18.682ZM8 4C5.794 4 4 5.79501 4 8.00101C4 10.206 5.794 12 8 12C10.206 12 12 10.206 12 8.00101C12 5.79501 10.206 4 8 4ZM8 10C6.897 10 6 9.10401 6 8.00101C6 6.89701 6.897 6 8 6C9.103 6 10 6.89701 10 8.00101C10 9.10401 9.103 10 8 10ZM21.102 20C18.896 20 17.102 21.795 17.102 24.001C17.102 26.206 18.896 28 21.102 28C23.308 28 25.102 26.206 25.102 24.001C25.102 21.795 23.308 20 21.102 20ZM21.102 26C19.999 26 19.102 25.104 19.102 24.001C19.102 22.897 19.999 22 21.102 22C22.205 22 23.102 22.897 23.102 24.001C23.102 25.104 22.204 26 21.102 26Z"/></svg>' },

{ id: 18, title: 'filter_genre_dr', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M16 0C7.178 0 0 7.178 0 16C0 24.822 7.178 32 16 32C24.822 32 32 24.822 32 16C32 7.178 24.822 0 16 0ZM16 30C8.28 30 2 23.72 2 16C2 8.28 8.28 2 16 2C23.72 2 30 8.28 30 16C30 23.72 23.72 30 16 30ZM21 13.999C22.4 13.999 23.718 13.454 24.708 12.463C25.098 12.072 25.098 11.439 24.707 11.049C24.316 10.658 23.683 10.658 23.292 11.049C22.069 12.276 19.931 12.276 18.708 11.049C18.317 10.658 17.684 10.658 17.293 11.049C16.902 11.439 16.902 12.072 17.292 12.463C18.282 13.454 19.6 13.999 21 13.999ZM14.708 12.463C15.098 12.072 15.098 11.439 14.707 11.049C14.316 10.658 13.683 10.658 13.292 11.049C12.069 12.276 9.93101 12.276 8.70801 11.049C8.31701 10.658 7.68403 10.658 7.29303 11.049C6.90203 11.439 6.90199 12.072 7.29199 12.463C8.28199 13.454 9.6 13.999 11 13.999C12.4 13.999 13.718 13.454 14.708 12.463ZM25.631 19.583L24.365 16.87C23.734 15.778 22.304 15.701 21.595 16.947L20.685 18.909C16.599 17.432 13.107 17.78 8.54401 20.109C8.05301 20.36 7.85697 20.963 8.10797 21.455C8.28497 21.801 8.635 22 9 22C9.152 22 9.30898 21.965 9.45398 21.891C13.565 19.792 16.436 19.486 20.027 20.794C20.023 20.863 20 20.931 20 21C20 22.654 21.346 24 23 24C24.654 24 26 22.654 26 21C26 20.485 25.858 19.968 25.631 19.583ZM23 22C22.448 22 22 21.552 22 21C22 20.834 22.048 20.667 22.182 20.427L23 18.665L23.858 20.505C23.952 20.667 24 20.834 24 21C24 21.552 23.552 22 23 22Z"/></svg>' },
{ id: 10751, title: 'filter_genre_fm', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M10 7.99781C12.206 7.99781 14 6.2043 14 3.9989C14 1.79351 12.206 0 10 0C7.794 0 6 1.79351 6 3.9989C6 6.2043 7.794 7.99781 10 7.99781ZM10 1.99945C11.103 1.99945 12 2.89621 12 3.9989C12 5.1016 11.103 5.99835 10 5.99835C8.897 5.99835 8 5.1016 8 3.9989C8 2.89621 8.897 1.99945 10 1.99945ZM6 19.9945C6 22.1999 7.794 23.9934 10 23.9934C12.206 23.9934 14 22.1999 14 19.9945C14 17.7891 12.206 15.9956 10 15.9956C7.794 15.9956 6 17.7891 6 19.9945ZM12 19.9945C12 21.0972 11.103 21.994 10 21.994C8.897 21.994 8 21.0972 8 19.9945C8 18.8918 8.897 17.9951 10 17.9951C11.103 17.9951 12 18.8918 12 19.9945ZM22 15.9956C23.389 15.9956 24.611 15.2838 25.329 14.2071C25.565 15.4368 26.31 16.5675 27.497 17.2553C28.777 17.9961 30.274 18.0341 31.519 17.4922C31.361 16.1496 30.582 14.8739 29.298 14.1331C28.109 13.4453 26.741 13.3714 25.556 13.7892C25.83 13.2474 25.999 12.6435 25.999 11.9967C25.999 9.79131 24.205 7.99781 21.999 7.99781C19.793 7.99781 17.999 9.79131 17.999 11.9967C17.999 14.2021 19.794 15.9956 22 15.9956ZM22 9.99726C23.103 9.99726 24 10.894 24 11.9967C24 13.0994 23.103 13.9962 22 13.9962C20.897 13.9962 20 13.0994 20 11.9967C20 10.894 20.897 9.99726 22 9.99726ZM10 25.9929C5.946 25.9929 3.99399 26.4777 3.61099 30.9135C3.56299 31.4634 3.97 31.9483 4.521 31.9953C5.081 32.0492 5.555 31.6363 5.603 31.0855C5.843 28.3112 6.29402 27.9923 9.99902 27.9923C13.704 27.9923 14.155 28.3102 14.395 31.0855C14.44 31.6063 14.876 31.9992 15.39 31.9992C15.418 31.9992 15.448 31.9983 15.477 31.9953C16.028 31.9483 16.435 31.4634 16.387 30.9135C16.006 26.4777 14.054 25.9929 10 25.9929ZM10 11.9967C12.04 11.9967 13.614 12.0747 14.667 12.4566C15.185 12.6426 15.76 12.3756 15.948 11.8567C16.136 11.3369 15.868 10.764 15.348 10.5761C14.017 10.0942 12.314 9.99726 10 9.99726C1.721 9.99726 1 11.9637 1 21.994C1 22.5468 1.447 22.9937 2 22.9937C2.553 22.9937 3 22.5468 3 21.994C3 12.2746 3.593 11.9967 10 11.9967ZM22.072 17.9951C22.002 17.9941 21.933 17.9941 21.867 17.9951C18.444 17.9951 17.177 18.7729 15.497 23.6705C15.318 24.1924 15.597 24.7612 16.119 24.9412C16.642 25.1151 17.21 24.8402 17.39 24.3193C18.876 19.9815 19.518 19.9725 21.977 19.9955C24.997 19.9745 25.375 19.9785 28.061 29.206C28.188 29.6439 28.587 29.9268 29.021 29.9268C29.113 29.9268 29.208 29.9138 29.3 29.8868C29.83 29.7329 30.135 29.178 29.981 28.6481C27.322 19.5137 26.552 17.9951 22.072 17.9951Z"/></svg>' },
{ id: 14, title: 'filter_genre_fe', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M24.9818 19.9374C24.9428 19.1434 24.8058 18.0984 24.6448 16.8985C24.2409 13.8976 23.3999 7.65174 25.2808 7.09976C25.3378 7.08276 25.3898 7.06181 25.4408 7.03781C26.1248 7.96878 27.0528 8.99973 29.3217 8.99973C29.8747 8.99973 30.3217 8.55274 30.3217 7.99976C30.3217 6.02082 30.3217 0 23.9998 0C18.512 0 11.5262 2.42792 9.4193 13.9946C9.2813 14.7485 8.91631 15.1795 8.45332 15.7235C7.80634 16.4865 7.00037 17.4355 7.00037 19.2794C7.00037 19.3374 7.00835 19.3994 7.01135 19.4594C3.11447 22.0773 0.0515774 24.1652 0.000578963 27.1121C-0.0194204 28.2491 0.482577 28.9091 0.907564 29.2621C2.43852 30.5351 5.40442 29.9341 8.01834 29.4041C9.04431 29.1961 10.0143 28.9991 10.5603 28.9991C14.2401 28.9991 16.4221 29.8481 18.534 30.6681C20.239 31.3311 21.8499 31.957 23.9798 31.999C23.9948 31.999 24.0309 32 24.0879 32C24.8168 32 28.8307 31.9071 30.8516 29.9251C31.6026 29.1891 31.9986 28.2551 31.9986 27.2262C31.9996 23.0613 26.6778 20.6124 24.9818 19.9374ZM23.0049 20.3204C22.6799 21.2023 17.505 22.6953 12.7142 21.8474C11.3272 21.6004 9.0003 20.9384 9.0003 19.2794C9.0003 18.8295 9.07029 18.4844 9.18829 18.1854C10.6182 18.9464 12.7232 19.9984 15.8571 19.9984C18.753 19.9984 21.3489 19.5334 22.8729 18.7875C22.9489 19.4174 23.0019 19.9544 23.0049 20.3204ZM23.9998 1.99994C26.3858 1.99994 28.0387 2.86294 28.2887 6.87381C27.6417 6.67582 27.3338 6.24682 26.8848 5.62184C26.2158 4.68887 25.3818 3.52889 23.2279 3.02591C22.6819 2.89791 22.1519 3.23487 22.0269 3.77186C21.9009 4.30984 22.2359 4.84787 22.7729 4.97287C23.3019 5.09687 23.7028 5.26887 24.0268 5.47786C21.4069 7.02081 22.0049 12.2306 22.5959 16.6595C22.5339 16.6905 22.4659 16.7105 22.4089 16.7565C21.6619 17.3595 19.112 17.9995 15.8571 17.9995C13.3702 17.9995 11.6522 17.2205 10.3653 16.5465C10.7882 16.0065 11.2092 15.3295 11.3862 14.3536C12.8802 6.15582 17.1241 1.99994 23.9998 1.99994ZM29.4517 28.4971C28.1407 29.7821 25.0268 30.0201 24.0188 29.9991C22.2439 29.9651 20.8599 29.4271 19.258 28.8041C17.0811 27.9581 14.6141 26.9992 10.5603 26.9992C9.81328 26.9992 8.79631 27.2052 7.62034 27.4442C5.88539 27.7972 2.98049 28.3871 2.18652 27.7241C2.12752 27.6761 1.99251 27.5632 1.99951 27.1472C2.03051 25.3212 4.59544 23.4963 7.68534 21.4154C8.13333 22.0463 8.8433 22.6553 9.98227 23.1393C11.8292 23.9223 14.0881 24.0873 15.6591 24.0873C18.638 24.0873 22.7599 23.4573 24.3399 21.8313C26.2948 22.6123 29.9997 24.6272 29.9997 27.2262C29.9997 27.7271 29.8257 28.1311 29.4517 28.4971Z"/></svg>' },
{ id: 36, title: 'filter_genre_hi', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M31.9878 3.10504C32.0478 2.56704 31.8778 2.03103 31.5208 1.63303C31.1608 1.23103 30.6358 0.999023 30.0828 0.999023H21.9998V4.99902H19.9998V0.999023H11.9998V4.99902H9.99979V0.999023H1.91782C1.36582 0.999023 0.842803 1.22904 0.480803 1.63104C0.124803 2.02704 -0.0462284 2.56403 0.0107716 3.10303C0.363772 6.35903 1.23676 8.79602 4.20376 9.98502C4.06176 11.682 3.99979 13.85 3.99979 17C3.99979 19.894 4.05079 21.887 4.16879 23.522C3.10379 24.686 2.51879 26.3321 2.24179 28.8921C2.18179 29.4301 2.35177 29.966 2.70877 30.364C3.06877 30.766 3.59376 30.998 4.14676 30.998H12.9928C12.9968 30.998 12.9988 31 13.0028 31C13.0068 31 13.0088 30.998 13.0128 30.998H18.9928C18.9968 30.998 18.9988 31 19.0028 31C19.0068 31 19.0088 30.998 19.0128 30.998H28.1858C28.7388 30.998 29.2628 30.767 29.6238 30.364C29.9798 29.967 30.1498 29.43 30.0908 28.894C29.7928 26.138 29.1138 24.401 27.8538 23.227C27.9568 21.648 28.0018 19.695 28.0018 16.999C28.0018 13.849 27.9398 11.681 27.7968 9.98502C30.7638 8.79802 31.6368 6.36004 31.9878 3.10504ZM17.9998 29H13.9998V23C13.9998 21.897 14.8968 21 15.9998 21C17.1028 21 17.9998 21.897 17.9998 23V29ZM26.4428 8.33902L25.6388 8.57504L25.7298 9.40704C25.9178 11.139 25.9998 13.41 25.9998 17C25.9998 19.941 25.9448 21.973 25.8208 23.587L25.7788 24.1291L26.2118 24.458C27.2658 25.262 27.8298 26.645 28.1258 29H19.9998V23C19.9998 20.794 18.2058 19 15.9998 19C13.7938 19 11.9998 20.794 11.9998 23V29H4.24277C4.49577 26.76 4.98581 25.452 5.87381 24.644L6.23776 24.313L6.19681 23.8221C6.06081 22.1771 5.99979 20.073 5.99979 17C5.99979 13.41 6.0808 11.14 6.2698 9.40604L6.36081 8.57404L5.55679 8.33804C3.26279 7.66504 2.39179 6.36203 2.01279 3.00003H7.99979V5.00003C7.99979 6.10303 8.89679 7.00003 9.99979 7.00003H11.9998C13.1028 7.00003 13.9998 6.10303 13.9998 5.00003V3.00003H17.9998V5.00003C17.9998 6.10303 18.8968 7.00003 19.9998 7.00003H21.9998C23.1028 7.00003 23.9998 6.10303 23.9998 5.00003V3.00003H29.9868C29.6088 6.36203 28.7378 7.66602 26.4428 8.33902ZM16.0018 9.00003C15.4488 9.00003 15.0018 9.44703 15.0018 10V12C15.0018 12.553 15.4488 13 16.0018 13C16.5548 13 17.0018 12.553 17.0018 12V10C17.0018 9.44703 16.5548 9.00003 16.0018 9.00003ZM11.0018 9.00003C10.4488 9.00003 10.0018 9.44703 10.0018 10V12C10.0018 12.553 10.4488 13 11.0018 13C11.5548 13 12.0018 12.553 12.0018 12V10C12.0018 9.44703 11.5548 9.00003 11.0018 9.00003ZM21.0018 9.00003C20.4488 9.00003 20.0018 9.44703 20.0018 10V12C20.0018 12.553 20.4488 13 21.0018 13C21.5548 13 22.0018 12.553 22.0018 12V10C22.0018 9.44703 21.5548 9.00003 21.0018 9.00003Z"/></svg>' },
{ id: 27, title: 'filter_genre_ho', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M16 0C8.906 0 5 4.30898 5 12.131C5 15.555 6.21602 17.65 7.28802 19.497C7.84302 20.453 8.36698 21.356 8.68298 22.376C8.97698 23.325 9.19399 24.252 9.40399 25.148C10.229 28.671 11.008 32 16.001 32C20.994 32 21.772 28.672 22.598 25.148C22.808 24.252 23.025 23.325 23.319 22.376C23.634 21.356 24.159 20.453 24.714 19.497C25.786 17.649 27.002 15.555 27.002 12.131C27 4.30898 23.094 0 16 0ZM16.033 29.711L15.672 29.586C15.254 27.567 15 23.978 15 21.534C15 19.375 15.661 18.869 15.859 18.853C15.889 18.856 16.052 18.856 16.084 18.856C16.339 18.869 17 19.375 17 21.534C17 24.684 16.567 28.173 16.033 29.711ZM22.982 18.493C22.395 19.504 21.789 20.549 21.407 21.784C21.093 22.801 20.867 23.763 20.649 24.692C20.024 27.361 19.574 28.945 18.13 29.617C18.75 27.278 18.999 23.76 18.999 21.534C18.999 19.786 18.623 18.494 17.882 17.693C17.184 16.937 16.37 16.874 16.042 16.861C16.012 16.858 15.94 16.856 15.91 16.856C15.424 16.856 12.999 17.082 12.999 21.534C12.999 23.595 13.195 27.106 13.62 29.493C12.368 28.759 11.938 27.205 11.349 24.692C11.131 23.762 10.906 22.8 10.591 21.784C10.209 20.549 9.60299 19.504 9.01599 18.493C7.97799 16.705 6.99799 15.016 6.99799 12.131C6.99799 5.40798 10.026 2 15.998 2C21.97 2 24.998 5.40798 24.998 12.131C25 15.017 24.021 16.705 22.982 18.493ZM22.664 10.997C18.687 10.241 18.648 6.15899 18.648 5.98499C18.651 5.43399 18.209 4.984 17.658 4.979H17.648C17.1 4.979 16.653 5.41999 16.648 5.96899C16.628 8.01299 17.783 12.105 22.291 12.961C22.353 12.973 22.417 12.979 22.479 12.979C22.95 12.979 23.37 12.645 23.46 12.166C23.563 11.624 23.207 11.101 22.664 10.997ZM14.223 4.98401C13.682 4.93001 13.201 5.36699 13.162 5.91699C13.152 6.06299 12.876 9.532 9.28101 11.06C8.77301 11.276 8.53599 11.863 8.75299 12.372C8.91399 12.752 9.28397 12.98 9.67297 12.98C9.80397 12.98 9.937 12.955 10.065 12.9C14.825 10.878 15.148 6.23502 15.159 6.03802C15.19 5.48802 14.772 5.01901 14.223 4.98401ZM16.902 12.423C16.689 12.121 16.338 11.988 15.993 12.021C15.648 11.989 15.298 12.122 15.084 12.423L13.67 14.423C13.351 14.874 13.458 15.498 13.909 15.817C14.084 15.941 14.286 16.001 14.485 16.001C14.798 16.001 15.108 15.854 15.302 15.578L15.992 14.601L16.682 15.578C16.876 15.853 17.186 16.001 17.499 16.001C17.698 16.001 17.9 15.941 18.075 15.817C18.526 15.499 18.634 14.875 18.314 14.423L16.902 12.423Z"/></svg>' },

{ id: 9648, title: 'filter_genre_de', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M17.9805 21.9963C17.3125 21.2754 16.0545 21.0944 15.1946 21.5903L10.9137 24.0623C10.0328 24.5722 9.57577 25.7212 9.87276 26.6762C10.1388 27.5372 10.3917 28.1491 10.7217 28.7211C11.8707 30.713 13.8907 32 15.8666 32C16.6446 32 17.3705 31.809 18.0235 31.4321C20.3954 30.0631 20.9804 26.6182 19.3264 23.7513C18.9975 23.1843 18.5955 22.6593 17.9805 21.9963ZM17.0225 29.6991C16.6765 29.8981 16.2885 30.0001 15.8656 30.0001C14.5916 30.0001 13.2526 29.1051 12.4537 27.7221C12.1997 27.2812 12.0067 26.8082 11.7837 26.0852C11.7627 26.0172 11.8337 25.8402 11.9137 25.7942L16.1945 23.3223C16.2135 23.3113 16.2565 23.2983 16.3165 23.2983C16.4185 23.2983 16.4955 23.3363 16.5135 23.3563C17.0285 23.9123 17.3415 24.3162 17.5935 24.7522C18.6965 26.6622 18.4395 28.8821 17.0225 29.6991ZM14.1906 19.8974C14.9886 19.4364 15.5676 18.4434 15.5676 17.5365C15.5636 14.7475 15.3066 9.6337 13.6247 6.71879C13.4427 6.4048 13.2626 6.08282 13.0816 5.75883C11.5687 3.05991 9.85574 0 6.60284 0C5.50387 0 4.3579 0.353983 3.09794 1.08096C1.33699 2.09793 0.28403 3.7849 0.0510368 5.95883C-0.531945 11.4107 3.99992 18.7074 7.49582 21.8793C7.8998 22.2453 8.4788 22.4553 9.08378 22.4553C9.52377 22.4553 9.94274 22.3483 10.2927 22.1443L14.1906 19.8974ZM8.84081 20.3974C5.25292 17.1425 1.577 10.4997 2.03999 6.1708C2.20698 4.61385 2.87995 3.51588 4.09892 2.8129C5.03389 2.27292 5.87587 1.99994 6.60385 1.99994C8.68378 1.99994 9.97274 4.30086 11.3367 6.73579C11.5227 7.06678 11.7067 7.39676 11.8927 7.71775C13.4387 10.3977 13.5666 15.9115 13.5686 17.5365C13.5686 17.7244 13.3646 18.0645 13.1916 18.1645L9.29477 20.4124C9.23178 20.4474 8.87681 20.4294 8.84081 20.3974ZM31.8651 19.4994L28.3242 13.4916C29.0131 12.9506 29.6082 12.2806 30.0592 11.5007C31.9871 8.15776 30.8381 3.86888 27.4972 1.93894C26.4343 1.32495 25.2253 0.999969 24.0023 0.999969C21.5064 0.999969 19.1824 2.34194 17.9365 4.50188C16.0065 7.84377 17.1565 12.1316 20.4984 14.0626C21.5624 14.6765 22.7704 15.0005 23.9923 15.0005C24.8963 15.0005 25.7752 14.8196 26.5922 14.4926L30.1331 20.4994C30.3191 20.8204 30.6541 20.9994 31.0001 20.9994C31.1701 20.9994 31.3421 20.9564 31.4991 20.8654C31.9781 20.5894 32.1421 19.9784 31.8651 19.4994ZM23.9923 13.0006C23.1213 13.0006 22.2594 12.7696 21.4984 12.3296C19.1115 10.9517 18.2915 7.88877 19.6695 5.50185C20.5594 3.95889 22.2204 2.99991 24.0033 2.99991C24.8753 2.99991 25.7373 3.2319 26.4982 3.67189C28.8842 5.04984 29.7042 8.11276 28.3272 10.5007C27.4372 12.0426 25.7753 13.0006 23.9923 13.0006Z"/></svg>' },
{ id: 10749, title: 'filter_genre_md', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M7.41498 4C9.52398 4 11.315 5.25 12.892 7.823C13.396 8.641 14.605 8.64202 15.109 7.82202C16.685 5.25002 18.476 4 20.586 4C23.248 4 26.001 6.21601 26.001 9.92401C26.001 10.597 25.902 11.306 25.706 12.029C25.562 12.562 25.878 13.111 26.411 13.256C26.943 13.397 27.492 13.084 27.638 12.551C27.879 11.656 28.001 10.773 28.001 9.92401C28.001 4.96401 24.23 2 20.586 2C18.045 2 15.834 3.30199 14.001 5.87299C12.168 3.30199 9.95702 2 7.41602 2C3.77102 2 0.000976562 4.96401 0.000976562 9.92401C0.000976562 15.378 4.972 20.815 9.229 23.814C9.405 23.937 9.60502 23.997 9.80402 23.997C10.118 23.997 10.428 23.85 10.622 23.573C10.94 23.121 10.832 22.498 10.381 22.179C6.20998 19.241 2.00098 14.312 2.00098 9.92401C1.99998 6.21601 4.75298 4 7.41498 4ZM31.266 18.214C30.556 16.963 29.374 16.038 28.025 15.677C26.356 15.228 24.634 15.638 22.983 16.885C22.175 14.969 20.912 13.771 19.218 13.318C18.784 13.202 18.335 13.143 17.882 13.143C15.34 13.143 13.161 14.896 12.462 17.505C11.594 20.746 13.326 24.257 14.436 26.062C15.744 28.188 17.808 30.539 19.222 30.917C19.431 30.973 19.664 31 19.937 31C22.792 31 30.417 27.772 31.781 22.682C32.198 21.122 32.016 19.535 31.266 18.214ZM29.849 22.164C28.757 26.24 21.952 29.001 19.937 29C19.797 29 19.741 28.985 19.741 28.985C19.257 28.855 17.595 27.378 16.139 25.013C15.199 23.483 13.719 20.539 14.394 18.022C14.927 16.033 16.53 15.142 17.882 15.142C18.16 15.142 18.436 15.177 18.7 15.248C19.972 15.589 20.862 16.633 21.422 18.441C21.601 19.016 22.078 19.388 22.639 19.387C22.967 19.387 23.291 19.254 23.555 19.011C24.949 17.72 26.227 17.264 27.507 17.607C28.343 17.831 29.079 18.412 29.527 19.2C30.016 20.062 30.13 21.115 29.849 22.164Z"/></svg>' },
{ id: 878, title: 'filter_genre_fa', icon: '<svg width="800px" height="800px" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M13 12C13 12.5523 12.5523 13 12 13C11.4477 13 11 12.5523 11 12C11 11.4477 11.4477 11 12 11C12.5523 11 13 11.4477 13 12Z"/><path d="M8 11C8 11.5523 7.55228 12 7 12C6.44772 12 6 11.5523 6 11C6 10.4477 6.44772 10 7 10C7.55228 10 8 10.4477 8 11Z"/><path d="M18 11C18 11.5523 17.5523 12 17 12C16.4477 12 16 11.5523 16 11C16 10.4477 16.4477 10 17 10C17.5523 10 18 10.4477 18 11Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M6.36662 6.59895C6.88733 4.11517 9.09023 2.25 11.7288 2.25H12.2712C14.9098 2.25 17.1127 4.11517 17.6334 6.59895C18.9914 6.96685 20.1722 7.47324 21.0543 8.09778C22.0199 8.78151 22.75 9.70191 22.75 10.8262C22.75 11.6633 22.3404 12.3932 21.7409 12.9846C21.1442 13.5735 20.3191 14.0693 19.3599 14.4696C17.4384 15.2715 14.8358 15.7499 12 15.7499C9.16417 15.7499 6.56159 15.2715 4.64006 14.4696C3.68091 14.0693 2.85581 13.5735 2.25907 12.9846C1.65964 12.3932 1.25 11.6633 1.25 10.8262C1.25 9.70191 1.98006 8.78151 2.94573 8.09778C3.8278 7.47324 5.00857 6.96685 6.36662 6.59895ZM6.31758 8.1738C5.27525 8.49234 4.425 8.88832 3.81252 9.32198C3.02544 9.87927 2.75 10.4057 2.75 10.8262C2.75 11.1417 2.9 11.5098 3.31263 11.9169C3.72794 12.3267 4.36731 12.7303 5.2178 13.0853C6.91556 13.7939 9.31299 14.2499 12 14.2499C14.687 14.2499 17.0844 13.7939 18.7822 13.0853C19.6327 12.7303 20.2721 12.3267 20.6874 11.9169C21.1 11.5098 21.25 11.1417 21.25 10.8262C21.25 10.4057 20.9746 9.87927 20.1875 9.32198C19.575 8.88832 18.7247 8.49234 17.6824 8.1738C17.6121 8.39507 17.4763 8.62375 17.2285 8.79611C16.6273 9.21425 15.2456 9.75 12 9.75C8.75443 9.75 7.37265 9.21425 6.77147 8.79611C6.52367 8.62375 6.38791 8.39507 6.31758 8.1738ZM7.751 7.63868C8.13808 7.84517 9.25423 8.25 12 8.25C14.7458 8.25 15.8619 7.84517 16.249 7.63868C16.2011 5.48287 14.4385 3.75 12.2712 3.75H11.7288C9.56146 3.75 7.79889 5.48287 7.751 7.63868ZM16.2497 7.73583C16.2497 7.73582 16.2497 7.73538 16.2498 7.73451L16.2497 7.73583ZM6 16.25C6.41421 16.25 6.75 16.5858 6.75 17V20C6.75 20.4142 6.41421 20.75 6 20.75C5.58579 20.75 5.25 20.4142 5.25 20V17C5.25 16.5858 5.58579 16.25 6 16.25ZM18 16.25C18.4142 16.25 18.75 16.5858 18.75 17V20C18.75 20.4142 18.4142 20.75 18 20.75C17.5858 20.75 17.25 20.4142 17.25 20V17C17.25 16.5858 17.5858 16.25 18 16.25ZM12 17.25C12.4142 17.25 12.75 17.5858 12.75 18V21C12.75 21.4142 12.4142 21.75 12 21.75C11.5858 21.75 11.25 21.4142 11.25 21V18C11.25 17.5858 11.5858 17.25 12 17.25Z"/></svg>' },

{ id: 53, title: 'filter_genre_tr', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M23.75 7.01001C20.298 3.55801 17.276 2.83301 15.35 2.83301C15.216 2.83301 15.09 2.83699 14.971 2.84399C14.322 2.87899 13.812 3.222 13.608 3.759C13.397 4.313 13.56 4.93099 14.045 5.41199L17.334 8.68201L16.063 9.953C16.042 9.97 16.017 9.976 15.998 9.996L13.401 12.595L13.325 12.788C13.297 12.86 13.261 12.963 13.217 13.092C12.934 13.922 12.27 15.865 10.447 17.077C9.98702 17.384 9.86203 18.004 10.168 18.464C10.361 18.754 10.679 18.91 11.002 18.91C11.192 18.91 11.385 18.856 11.555 18.743C13.943 17.154 14.79 14.673 15.11 13.738C15.115 13.725 15.119 13.714 15.123 13.702L16.407 12.417L18.917 14.925L8.44397 25.396C8.05297 25.787 8.05297 26.419 8.44397 26.81C8.63897 27.005 8.895 27.103 9.151 27.103C9.407 27.103 9.66297 27.005 9.85797 26.81L20.292 16.378C21.981 18.512 22.02 21.158 21.981 21.952L21.928 23.057L23.032 22.998C28.572 22.703 31.192 18.148 31.803 15.78L31.947 15.228L23.75 7.01001ZM23.969 20.878C23.871 19.252 23.377 16.766 21.481 14.664L17.831 11.014L20.166 8.67599L16.395 4.92899C17.809 5.17699 19.914 6.001 22.335 8.423L29.691 15.801C29.213 17.055 27.664 20.189 23.969 20.878ZM14.135 26.123C13.605 25.954 13.046 26.25 12.88 26.774C12.192 28.944 9.92502 30 5.94702 30C5.45302 30 5.20999 29.898 5.16699 29.831C4.82599 29.291 5.91902 26.983 6.50702 25.744C7.26902 24.136 7.981 22.616 7.992 21.421C8.006 19.92 7.999 15.607 7.995 12.851L8 10.529C7.995 3.43299 8.74701 2.18801 9.01801 2.00201C9.52201 2.21501 9.84198 4.81301 10.014 6.20801C10.187 7.60601 10.366 9.05301 10.711 10.342C10.855 10.876 11.403 11.193 11.936 11.049C12.47 10.906 12.787 10.358 12.643 9.82401C12.333 8.66901 12.164 7.29301 11.999 5.96301C11.62 2.89601 11.263 0 9 0C6.818 0 6.40803 3.357 6.25403 4.621C5.99703 6.724 5.999 9.106 6 10.53L6.00299 12.853C6.00699 15.602 6.014 19.905 6 21.402C5.993 22.157 5.30597 23.607 4.69897 24.887C3.59297 27.223 2.54699 29.43 3.47699 30.9C3.93799 31.629 4.76902 32 5.94702 32C10.841 32 13.814 30.445 14.786 27.378C14.953 26.852 14.661 26.29 14.135 26.123ZM4 17V1C4 0.447 3.553 0 3 0C2.447 0 2 0.447 2 1V17C2 17.553 2.447 18 3 18C3.553 18 4 17.553 4 17ZM18 21C17.447 21 17 21.447 17 22V31C17 31.553 17.447 32 18 32C18.553 32 19 31.553 19 31V22C19 21.447 18.553 21 18 21Z"/></svg>' },
{ id: 10752, title: 'filter_genre_mi', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M12.9999 21.9967C12.9999 21.4438 13.4469 20.9969 13.9999 20.9969H17.9999C18.5529 20.9969 18.9999 21.4438 18.9999 21.9967C18.9999 22.5497 18.5529 22.9966 17.9999 22.9966H13.9999C13.4469 22.9966 12.9999 22.5497 12.9999 21.9967Z M12.9999 17.9974C12.9999 17.4445 13.4469 16.9976 13.9999 16.9976H17.9999C18.5529 16.9976 18.9999 17.4445 18.9999 17.9974C18.9999 18.5503 18.5529 18.9972 17.9999 18.9972H13.9999C13.4469 18.9972 12.9999 18.5503 12.9999 17.9974Z M12.9999 25.9961C12.9999 25.4432 13.4469 24.9963 13.9999 24.9963H17.9999C18.5529 24.9963 18.9999 25.4432 18.9999 25.9961C18.9999 26.549 18.5529 26.9959 17.9999 26.9959H13.9999C13.4469 26.9959 12.9999 26.549 12.9999 25.9961Z M11.6878 5.27249C12.9338 4.47062 14.4109 3.99969 15.9999 3.99969C20.4109 3.99969 23.9999 7.5881 23.9999 11.9984V23.9964C23.9999 28.4067 20.4109 31.9951 15.9999 31.9951C11.5889 31.9951 7.99985 28.4067 7.99985 23.9964V11.9984C7.99985 9.89773 8.81984 7.99105 10.1488 6.56128L5.28886 1.70209C4.89786 1.31115 4.89786 0.679255 5.28886 0.288319C5.67986 -0.102617 6.31186 -0.102617 6.70286 0.288319L11.6878 5.27249ZM15.9999 29.9954C19.3089 29.9954 21.9999 27.3049 21.9999 23.9964L21.9989 11.9994C21.9989 8.6909 19.3079 6.00034 15.9989 6.00034C14.9639 6.00034 13.9909 6.26435 13.1399 6.72727L14.7049 8.29098C15.0919 8.10901 15.5189 8.00001 15.9739 8.00001C17.6279 8.00001 18.9739 9.34579 18.9739 10.9995C18.9739 12.6533 17.6279 13.999 15.9739 13.999C14.3199 13.999 12.9739 12.6533 12.9739 10.9995C12.9739 10.5306 13.0919 10.0937 13.2839 9.69773L11.5619 7.97603C10.5949 9.04085 9.99985 10.4496 9.99985 11.9984V23.9964C9.99985 27.3049 12.6909 29.9954 15.9999 29.9954ZM16 11.998C16.5523 11.998 17 11.5504 17 10.9982C17 10.446 16.5523 9.99837 16 9.99837C15.4477 9.99837 15 10.446 15 10.9982C15 11.5504 15.4477 11.998 16 11.998Z M25.2929 0.298266C25.6839 -0.0926697 26.3158 -0.0926697 26.7068 0.298266C27.0978 0.688203 27.0978 1.3211 26.7068 1.71204L23.9779 4.43962C23.7829 4.63459 23.5268 4.73254 23.2708 4.73254C23.0148 4.73254 22.7589 4.63459 22.5639 4.43962C22.1729 4.04868 22.1729 3.41678 22.5639 3.02585L25.2929 0.298266Z"/></svg>' },
{ id: 37, title: 'filter_genre_ve', icon: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M31.528 9.758C30.823 8.864 29.37 8.802 28.237 9.508L25.007 11.179C24.975 8.80302 24.631 3.63401 22.342 1.26501C21.531 0.426015 20.557 0 19.446 0C18.513 0 17.777 0.582008 17.127 1.09601C16.743 1.40001 16.266 1.77698 16.007 1.77698C15.748 1.77698 15.271 1.40001 14.887 1.09601C14.238 0.582008 13.5 0 12.568 0C11.458 0 10.484 0.426015 9.67303 1.26501C7.38103 3.63701 7.03899 8.81699 7.00799 11.188L3.82702 9.54498C2.55002 8.75698 1.177 8.863 0.470999 9.758C0.0179991 10.33 -0.113973 11.15 0.100027 12.063C1.36803 17.463 5.69199 18.001 16 18.001C26.308 18.001 30.632 17.464 31.899 12.063C32.113 11.149 31.981 10.33 31.528 9.758ZM11.11 2.65399C11.542 2.20799 12.005 2 12.567 2C12.805 2 13.292 2.38498 13.647 2.66498C14.306 3.18598 15.053 3.776 16.006 3.776C16.96 3.776 17.707 3.18498 18.366 2.66498C18.721 2.38398 19.207 2 19.445 2C20.007 2 20.47 2.20802 20.902 2.65302C21.953 3.74002 22.5 5.92 22.77 8H9.24004C9.51104 5.922 10.058 3.74299 11.11 2.65399ZM9.05504 10H22.958C23.005 10.784 23.016 11.477 23.007 12H9.00799C8.99899 11.477 9.01004 10.784 9.05504 10ZM29.956 11.605C29.099 15.26 26.751 16 16 16C5.24899 16 2.90002 15.261 2.04302 11.605C1.95102 11.215 2.01399 11.028 2.10399 11C2.18699 11 2.418 11.024 2.846 11.285L8.096 14H23.904L29.219 11.248C29.581 11.024 29.814 11 29.964 11C29.985 11.028 30.048 11.216 29.956 11.605ZM24.158 19.787C23.627 19.656 23.081 19.985 22.948 20.52C22.61 21.899 21.11 26.397 15.999 26.397C10.888 26.397 9.38804 21.899 9.05004 20.52C8.91804 19.984 8.37602 19.655 7.84002 19.787C7.30402 19.919 6.97599 20.461 7.10699 20.997C7.88699 24.177 10.183 27.55 14.346 28.261L13.053 30.5C12.777 30.979 12.941 31.59 13.419 31.866C13.576 31.957 13.748 32 13.918 32C14.264 32 14.6 31.821 14.785 31.5L15.999 29.397L17.213 31.5C17.399 31.821 17.734 32 18.08 32C18.25 32 18.422 31.957 18.579 31.866C19.058 31.59 19.222 30.978 18.945 30.5L17.652 28.261C21.815 27.55 24.111 24.177 24.891 20.997C25.022 20.461 24.694 19.919 24.158 19.787Z"/></svg>' }
];
var tvGenres = [
{ id: 10759, title: 'filter_genre_aa', icon: '<svg fill="currentColor" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M15.2,31.3c0-0.6-0.5-1.1-1.1-1.1c-5.2,0-9.4,4.2-9.4,9.4c0,0.6,0.5,1.1,1.1,1.1s1.1-0.5,1.1-1.1c0-4,3.2-7.2,7.2-7.2C14.7,32.4,15.2,31.9,15.2,31.3z"/><path d="M21.3,39.6c0,4-3.2,7.2-7.2,7.2c-0.6,0-1.1,0.5-1.1,1.1c0,0.6,0.5,1.1,1.1,1.1c5.2,0,9.4-4.2,9.4-9.4c0-0.6-0.5-1.1-1.1-1.1S21.3,38.9,21.3,39.6z"/><path d="M61.2,31.2C61.2,31.2,61.2,31.2,61.2,31.2L48.6,12.8c0,0-0.1-0.1-0.1-0.1c-1.4-1.5-3.3-2.3-5.3-2.3c-4,0-7.3,3.3-7.3,7.3c0,1-0.3,4.6-2,4.6h-3.7c-1.6,0-2-3.6-2-4.6c0-4-3.3-7.3-7.3-7.3c-2,0-4,0.8-5.3,2.3c0,0-0.1,0.1-0.1,0.1L2.8,31.1c0,0,0,0.1-0.1,0.1C1,33.6,0,36.5,0,39.6c0,7.8,6.3,14.1,14.1,14.1s14.1-6.3,14.1-14.1c0-7,1.9-8.4,2.2-8.6h3.3c0.4,0.3,2.2,1.8,2.2,8.6c0,7.8,6.3,14.1,14.1,14.1S64,47.3,64,39.6C64,36.5,63.1,33.7,61.2,31.2z M14.1,51.4c-6.5,0-11.9-5.3-11.9-11.9c0-2.6,0.8-5,2.3-7c0,0,0.1-0.1,0.1-0.1c2.3-3,5.7-4.8,9.5-4.8c6.5,0,11.9,5.3,11.9,11.9S20.6,51.4,14.1,51.4z M26.6,33.2c0-0.1-0.1-0.2-0.1-0.2c-0.1-0.1-0.1-0.2-0.2-0.3c-0.2-0.3-0.3-0.6-0.5-0.9c0-0.1-0.1-0.1-0.1-0.2c-0.2-0.3-0.5-0.6-0.7-1c-0.1-0.1-0.1-0.1-0.2-0.2c-0.2-0.2-0.4-0.5-0.6-0.7c-0.1-0.1-0.1-0.2-0.2-0.2c-0.3-0.3-0.6-0.5-0.9-0.8c0,0-0.1-0.1-0.1-0.1c-0.3-0.2-0.5-0.4-0.8-0.6c-0.1-0.1-0.2-0.1-0.3-0.2c-0.3-0.2-0.6-0.4-0.9-0.6c0,0-0.1-0.1-0.1-0.1c-0.4-0.2-0.7-0.4-1.1-0.5c-0.1,0-0.2-0.1-0.3-0.1c-0.3-0.1-0.6-0.2-0.9-0.3c-0.1,0-0.2-0.1-0.3-0.1c-0.4-0.1-0.8-0.2-1.2-0.3c-0.1,0-0.2,0-0.2,0c-0.3-0.1-0.7-0.1-1-0.2c-0.1,0-0.2,0-0.3,0c-0.4,0-0.9-0.1-1.3-0.1c-0.5,0-1,0-1.6,0.1c-0.2,0-0.3,0.1-0.5,0.1c-0.3,0-0.7,0.1-1,0.2c-0.2,0-0.4,0.1-0.6,0.1c-0.3,0.1-0.6,0.2-0.9,0.3c-0.2,0.1-0.4,0.1-0.6,0.2c-0.1,0-0.2,0.1-0.3,0.1l8.5-12.4c1-1,2.3-1.6,3.7-1.6c2.8,0,5.1,2.3,5.1,5.1c0,2.2,0.7,5.8,3.1,6.6v4.9C28.3,29.7,27.3,30.8,26.6,33.2z M31.2,24.4h1.5v4.3h-1.5V24.4z M37.4,33.2c-0.7-2.4-1.7-3.6-2.4-4.1v-4.9c2.4-0.8,3.1-4.4,3.1-6.6c0-2.8,2.3-5.1,5.1-5.1c1.4,0,2.7,0.6,3.7,1.6l8.5,12.4c-0.1,0-0.2-0.1-0.4-0.1c-0.2-0.1-0.4-0.1-0.6-0.2c-0.3-0.1-0.6-0.2-0.9-0.3c-0.2,0-0.4-0.1-0.6-0.1c-0.3-0.1-0.7-0.1-1-0.2c-0.2,0-0.3-0.1-0.5-0.1c-0.5-0.1-1-0.1-1.6-0.1c-0.4,0-0.9,0-1.3,0.1c-0.1,0-0.2,0-0.3,0c-0.3,0-0.7,0.1-1,0.2c-0.1,0-0.2,0-0.2,0c-0.4,0.1-0.8,0.2-1.2,0.3c-0.1,0-0.2,0.1-0.3,0.1c-0.3,0.1-0.6,0.2-0.9,0.3c-0.1,0-0.2,0.1-0.3,0.1c-0.4,0.2-0.7,0.3-1.1,0.5c0,0-0.1,0.1-0.1,0.1c-0.3,0.2-0.6,0.4-0.9,0.6c-0.1,0.1-0.2,0.1-0.3,0.2c-0.3,0.2-0.6,0.4-0.8,0.6c0,0-0.1,0.1-0.1,0.1c-0.3,0.3-0.6,0.5-0.9,0.8c-0.1,0.1-0.1,0.2-0.2,0.2c-0.2,0.2-0.4,0.5-0.6,0.7c-0.1,0.1-0.1,0.1-0.2,0.2c-0.3,0.3-0.5,0.6-0.7,1c0,0.1-0.1,0.1-0.1,0.2c-0.2,0.3-0.4,0.6-0.5,0.9c-0.1,0.1-0.1,0.2-0.2,0.3C37.5,33.1,37.4,33.1,37.4,33.2z M49.9,51.4c-6.5,0-11.9-5.3-11.9-11.9s5.3-11.9,11.9-11.9c3.8,0,7.2,1.7,9.5,4.8c1.5,2.1,2.3,4.5,2.3,7C61.8,46.1,56.5,51.4,49.9,51.4z"/><path d="M49.9,30.2c-0.6,0-1.1,0.5-1.1,1.1c0,0.6,0.5,1.1,1.1,1.1c4,0,7.2,3.2,7.2,7.2c0,0.6,0.5,1.1,1.1,1.1s1.1-0.5,1.1-1.1C59.3,34.4,55.1,30.2,49.9,30.2z"/><path d="M49.9,46.7c-4,0-7.2-3.2-7.2-7.2c0-0.6-0.5-1.1-1.1-1.1s-1.1,0.5-1.1,1.1c0,5.2,4.2,9.4,9.4,9.4c0.6,0,1.1-0.5,1.1-1.1C51,47.2,50.5,46.7,49.9,46.7z"/></svg>' }, // Боевик и Приключения

{ id: 16, title: 'filter_genre_mv', icon: '' }, // Мультфильм
{ id: 35, title: 'filter_genre_cm', icon: '' }, // Комедия
{ id: 80, title: 'filter_genre_cr', icon: '' }, // Криминал
{ id: 18, title: 'filter_genre_dr', icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>' }, // Драма

{ id: 10751, title: 'filter_genre_fm', icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 2.15 2.15 0 0 1-1.7 1.2A2.1 2.1 0 0 1 18 16.5a2.1 2.1 0 0 1-1.3-.6 2.1 2.1 0 0 1-.6-1.3 2.1 2.1 0 0 1 1.2-1.9 2.15 2.15 0 0 1 1.2-.5 2.1 2.1 0 0 1 1.3.6 2.1 2.1 0 0 1 .6 1.3z"/><path d="M23 22a10 10 0 0 1-20 0"/><path d="M9 19H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-4"/></svg>' }, // Семейный

{ id: 10762, title: 'filter_genre_ch', icon: '<svg fill="currentColor" viewBox="0 0 24.432 24.432" xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M6.42,9.301c1.771,0,3.205-1.435,3.205-3.208c0-1.105,0.389-2.117-0.465-2.691C8.648,3.053,6.4,2.888,5.736,2.888c-0.79,0-1.817,0.644-2.376,1.119C2.665,4.594,3.213,5.111,3.213,6.092C3.213,7.866,4.646,9.301,6.42,9.301z M4.186,5.779c0.589-0.107,0.989,0.087,0.989,0.087l0.984-0.479c0,0-0.501,0.724-0.051,0.479C7.11,5.53,8.231,5.67,8.801,5.782c0.02,0.125,0.038,0.253,0.038,0.386c0,1.32-1.048,2.387-2.349,2.387c-1.294,0-2.343-1.067-2.343-2.387C4.147,6.035,4.165,5.907,4.186,5.779z"/><path d="M22.066,5.643c-0.015-0.183-0.03-0.365-0.07-0.541c-0.127-1.124-1.133-3.408-4.02-3.34c-2.488,0.059-3.031,1.932-3.162,3.072c-0.088,0.28-0.145,0.573-0.164,0.878c-3.236,0.565-2.88,3.849-0.904,3.905c-0.188-1.715,0.63-2.745,0.945-3.076c0.291,1.771,1.82,3.132,3.672,3.132c1.756,0,3.222-1.223,3.619-2.858c0.303,0.534,0.812,1.628,0.688,2.803C25.783,9.591,24.251,6.032,22.066,5.643z M18.363,8.617c-1.455,0-2.639-1.172-2.672-2.621c0.531-0.193,0.925-1.113,0.925-1.113s0.315,0.108,0.315,1.147c0.551,0.192,1.508-1.614,1.508-1.614v1.423c0.607,0.166,2.521-0.054,2.521-0.054l0.071,0.06c0.001,0.03,0.009,0.061,0.009,0.092C21.042,7.415,19.842,8.617,18.363,8.617z"/><polygon points="19.143,9.769 17.568,9.769 16.253,9.769 12.402,14.409 8.675,9.827 4.438,9.827 0,14.699 0.93,15.658 4.107,12.947 4.107,18.205 4.744,18.205 4.744,22.202 4.339,22.202 4.339,22.671 6.184,22.671 6.184,22.202 6.184,18.205 6.875,18.205 6.875,22.202 6.875,22.671 8.716,22.671 8.716,22.202 8.312,22.202 8.312,18.205 9.085,18.205 9.085,13.046 11.625,15.654 12.663,15.398 13.238,15.542 16.115,12.249 16.279,13.554 13.607,18.146 16.689,18.146 16.689,22.144 16.284,22.144 16.284,22.609 18.127,22.609 18.127,22.144 18.129,22.144 18.129,18.146 18.818,18.146 18.818,22.144 18.818,22.609 20.662,22.609 20.662,22.144 20.257,22.144 20.257,18.146 22.646,18.146 20.292,13.554 20.421,11.948 22.67,14.962 24.16,14.591 20.594,9.769"/></svg>' }, // Детский

{ id: 9648, title: 'filter_genre_de', icon: '' }, // Детектив
{ id: 10765, title: 'filter_genre_hf', icon: '<svg fill="currentColor" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M52.71,42.72H36.9A5.89,5.89,0,0,0,32,45.34a5.89,5.89,0,0,0-4.9-2.62H11.29A4.29,4.29,0,0,0,7,47v7.57A2.42,2.42,0,0,0,9.42,57H54.58A2.42,2.42,0,0,0,57,54.58V47A4.29,4.29,0,0,0,52.71,42.72Zm-15.81,2H52.71A2.3,2.3,0,0,1,55,47v.6H39.48a1,1,0,0,0,0,2H55v1.48H33V48.62A3.91,3.91,0,0,1,36.9,44.72Zm-25.61,0H27.1a3.91,3.91,0,0,1,3.9,3.9v2.47H9V49.61H24.52a1,1,0,0,0,0-2H9V47A2.29,2.29,0,0,1,11.29,44.72ZM9,54.58V53.09H31V55H9.42A.42.42,0,0,1,9,54.58Zm46,0a.42.42,0,0,1-.42.42H33V53.09H55Z"/><path d="M20.38,25.17a1,1,0,0,0-1.21.61,10.44,10.44,0,0,0,1.48,9.67A13.17,13.17,0,0,0,32,41.2c5.91,0,12.42-3,13.24-8.83,1.25-8.78-3.19-10.83-3.38-10.91a1,1,0,0,0-1.28,1.38,3.72,3.72,0,0,1,.25,2.74,2.17,2.17,0,0,1-.68.84c-.07-2.52-2-5.38-5.5-8.26-2.71-2.21-.15-5.95,0-6.11a1,1,0,0,0,0-1.14,1,1,0,0,0-1.06-.4c-4.12,1-11.46,5.09-9.78,13.14.6,2.92.21,4.37-.36,4.76a1.32,1.32,0,0,1-1.35-.2,2,2,0,0,1-1-1.87A1,1,0,0,0,20.38,25.17ZM35.2,37.84c-.22.73-1,1.17-2.29,1.31-.4,0-.82,0-1.26,0-1,0-2.21-.22-2.67-.92-.78-1.18.38-3.92,1.23-5.92.31-.72.59-1.38.81-2C33.49,32.46,35.74,36,35.2,37.84ZM24.5,30.07c1-.71,2.1-2.46,1.19-6.83-1.19-5.77,3.24-8.72,6.09-10a5.6,5.6,0,0,0,1.58,6.46c3.69,3,5.39,6,4.54,8a1,1,0,0,0,1.18,1.36,5,5,0,0,0,3.55-2.69,3.37,3.37,0,0,0,.22-.68,12.9,12.9,0,0,1,.38,6.39c-.35,2.49-2.36,5-6.1,6.25.94-3.39-3-8.48-6.16-10.52a1,1,0,0,0-1.54.75,13.3,13.3,0,0,1-1.06,3c-.93,2.19-2,4.62-1.56,6.57a11.21,11.21,0,0,1-4.51-3.82,9.49,9.49,0,0,1-1.72-4.69l.34.25A3.19,3.19,0,0,0,24.5,30.07Z"/><path d="M9.06,13.13c-1.24.63-2.06,1-2.06,1.95S7.82,16.4,9.06,17a9.28,9.28,0,0,1,4.07,4.08c.63,1.23,1,2,1.95,2s1.32-.82,1.94-2A9.25,9.25,0,0,1,21.1,17c1.23-.62,2-1,2-1.94s-.82-1.32-2-1.95A9.23,9.23,0,0,1,17,9.06C16.4,7.82,16,7,15.08,7s-1.32.82-1.95,2.06A9.26,9.26,0,0,1,9.06,13.13ZM14.92,10c0-.09.1-.2.16-.31l.15.31a11.24,11.24,0,0,0,5,5l.31.16-.31.15a11.32,11.32,0,0,0-5,5c0,.09-.1.19-.15.31-.06-.12-.12-.22-.16-.31a11.35,11.35,0,0,0-5-5l-.32-.15.32-.16A11.27,11.27,0,0,0,14.92,10Z"/><path d="M55.33,18.11a6.6,6.6,0,0,1-2.91-2.91c-.47-.93-.84-1.67-1.67-1.67s-1.2.74-1.67,1.67a6.6,6.6,0,0,1-2.91,2.91h0c-.93.47-1.67.84-1.67,1.67s.74,1.21,1.67,1.68a6.58,6.58,0,0,1,2.91,2.9c.47.94.84,1.67,1.67,1.67s1.2-.73,1.67-1.67a6.58,6.58,0,0,1,2.91-2.9C56.26,21,57,20.62,57,19.78S56.26,18.58,55.33,18.11Zm-4.58,5.14a8.69,8.69,0,0,0-3.46-3.47,8.66,8.66,0,0,0,3.46-3.46,8.63,8.63,0,0,0,3.47,3.46A8.65,8.65,0,0,0,50.75,23.25Z"/></svg>' }, // НФ и Фэнтези

{ id: 10768, title: 'filter_genre_mp', icon: '<svg fill="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M20 6h3v2h-1v11h1v2H1v-2h1V8H1V6h3V4a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2zm0 2H4v11h3v-7h2v7h2v-7h2v7h2v-7h2v7h3V8zM6 5v1h12V5H6z"/></svg>' }, // Война и Политика

{ id: 37, title: 'filter_genre_ve', icon: '' } // Вестерн
];
var buttonIcons = {
surs_select: '<svg fill="#ffffff" width="64px" height="64px" viewBox="0 0 52 52" xmlns="http://www.w3.org/2000/svg"><g id="SVGRepo_bgCarrier" stroke-width="0"></g><g id="SVGRepo_tracerCarrier" stroke-linecap="round" stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"> <path d="M31.9981689,11.9995104 C33.4659424,11.9985117 34.998291,13.1328 34.998291,16.1348 L34.998291,16.1348 L34.998291,26 C34.998291,27.5134277 36.3779053,28.1114014 36.9779053,28.3114014 L36.9779053,28.3114014 L43.8,30.8 C46.7,31.9 48.5,35 47.7,38.2 L47.7,38.2 L44.5,48.5995 C44.3,49.3995 43.6,49.9995 42.7,49.9995 L42.7,49.9995 L26.6,49.9995 C25.8,49.9995 25.1,49.5995 24.8,48.8995 C20.9318685,39.9190553 18.7869873,34.9395752 18.3653564,33.9610596 C17.9437256,32.9825439 18.2219401,32.1955241 19.2,31.6 C21,30.3 23.7,31.6395508 24.8,33.5395508 L24.8,33.5395508 L26.4157715,35.7431828 C27.0515137,36.9508 29,36.9508 29,35.1508 L29,35.1508 L29,16.1348 C29,13.1328 30.5303955,12.0005117 31.9981689,11.9995104 Z M46,2 C48.2,2 50,3.8 50,6 L50,6 L50,21 C50,22.882323 48.1813389,25.0030348 46,25 L46,25 L40.010437,25 C39,25 39,24.1881157 39,24.059082 L39,15.5 C39,11.6547018 37.0187988,8 32,8 C26.9812012,8 25,11.1879783 25,15.5 L25,15.5 L25,24.059082 C25,24.4078007 24.7352295,25 23.987793,25 L23.987793,25 L6,25 C3.8,25 2,23.2 2,21 L2,21 L2,6 C2,3.8 3.8,2 6,2 L6,2 Z"></path> </g></svg>',
surs_new: '<svg fill="#ffffff" version="1.1" id="Capa_1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 31.603 31.603" xml:space="preserve"><g id="SVGRepo_bgCarrier" stroke-width="0"></g><g id="SVGRepo_tracerCarrier" stroke-linecap="round" stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"> <g> <g> <path d="M7.703,15.973c0,0,5.651-5.625,5.651-10.321C13.354,2.53,10.824,0,7.703,0S2.052,2.53,2.052,5.652 C2.052,10.614,7.703,15.973,7.703,15.973z M4.758,5.652c0-1.628,1.319-2.946,2.945-2.946s2.945,1.318,2.945,2.946 c0,1.626-1.319,2.944-2.945,2.944S4.758,7.278,4.758,5.652z"></path> <path d="M28.59,7.643l-0.459,0.146l-2.455,0.219l-0.692,1.106l-0.501-0.16l-1.953-1.76l-0.285-0.915l-0.377-0.977L20.639,4.2 l-1.446-0.283L19.159,4.58l1.418,1.384l0.694,0.817l-0.782,0.408l-0.636-0.188l-0.951-0.396l0.033-0.769l-1.25-0.514L17.27,7.126 l-1.258,0.286l0.125,1.007l1.638,0.316l0.284-1.609l1.353,0.201l0.629,0.368h1.011l0.69,1.384l1.833,1.859l-0.134,0.723 l-1.478-0.189l-2.553,1.289l-1.838,2.205l-0.239,0.976h-0.661l-1.229-0.566l-1.194,0.566l0.297,1.261l0.52-0.602l0.913-0.027 l-0.064,1.132l0.757,0.22l0.756,0.85l1.234-0.347l1.41,0.222l1.636,0.441l0.819,0.095l1.384,1.573l2.675,1.574l-1.729,3.306 l-1.826,0.849l-0.693,1.889l-2.643,1.765l-0.282,1.019c6.753-1.627,11.779-7.693,11.779-14.95 C31.194,13.038,30.234,10.09,28.59,7.643z"></path> <path d="M17.573,24.253l-1.12-2.078l1.028-2.146l-1.028-0.311l-1.156-1.159l-2.56-0.573l-0.85-1.779v1.057h-0.375l-1.625-2.203 c-0.793,0.949-1.395,1.555-1.47,1.629L7.72,17.384l-0.713-0.677c-0.183-0.176-3.458-3.315-5.077-7.13 c-0.966,2.009-1.52,4.252-1.52,6.63c0,8.502,6.891,15.396,15.393,15.396c0.654,0,1.296-0.057,1.931-0.135l-0.161-1.864 c0,0,0.707-2.77,0.707-2.863C18.28,26.646,17.573,24.253,17.573,24.253z"></path> <path d="M14.586,3.768l1.133,0.187l2.75-0.258l0.756-0.834l1.068-0.714l1.512,0.228l0.551-0.083 c-1.991-0.937-4.207-1.479-6.553-1.479c-1.096,0-2.16,0.128-3.191,0.345c0.801,0.875,1.377,1.958,1.622,3.163L14.586,3.768z M16.453,2.343l1.573-0.865l1.009,0.582l-1.462,1.113l-1.394,0.141L15.55,2.907L16.453,2.343z"></path> </g> </g> </g></svg>',
surs_rus: '<svg fill="#ffffff" version="1.1" id="Layer_1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="64px" height="64px" viewBox="0 0 260 166" enable-background="new 0 0 260 166" xml:space="preserve"><g id="SVGRepo_bgCarrier" stroke-width="0"></g><g id="SVGRepo_tracerCarrier" stroke-linecap="round" stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"><polygon points="243.199,112.566 235.896,102.51 227.168,100.247 223.726,106.665 218.71,106.395 217.235,85.568 223.332,72.563 228.373,69.98 223.431,56.336 226.922,47.976 230.807,50.312 238.625,65.851 242.928,68.949 258,72.66 245.928,52.033 238.675,52.77 233.659,48.344 233.683,36.961 227.856,22.331 220.406,17.831 217.456,12.299 221.586,6.57 214.407,2.096 213.079,9.152 203.589,19.134 200.368,28.871 201.622,33.937 192.918,42.984 190.509,49.598 185.001,50.065 178.043,56.213 179.149,61.277 172.757,70.006 168.134,64.99 162.848,69.367 150.112,72.047 149.907,72.438 148.416,62.924 143.646,63.269 128.598,69.857 125.328,75.882 119.059,76.397 115.789,80.21 109.789,80.799 105.954,76.102 96.684,85.691 79.646,76.725 56.386,71.48 52.477,73.423 57.05,63.785 57.02,63.678 59.853,70.62 67.205,70.448 65.262,54.836 59.632,54.393 45.814,64.792 44.634,68.629 33.865,71.063 29.046,69.39 20.465,75.242 21.817,80.947 13.9,98.182 17.539,110.624 7.95,113.598 2,114.238 2.86,125.154 10.409,138.333 12.179,145.783 18.104,135.087 21.227,134.227 26.489,135.456 26.71,124.883 32.217,122.007 46.052,124.576 59.036,138.117 66.737,131.522 86.678,135.309 91.005,143.52 96.611,142.611 104.11,156.01 114.068,157.928 121.985,163.904 132.975,158.445 147.063,160.633 149.866,151.88 158.054,153.158 162.529,156.355 172.535,154.143 180.625,154.314 187.435,147.257 196.434,145.783 198.081,141.529 198.647,128.915 206.638,125.424 216.62,131.62 224.832,129.137 228.299,131.522 233.167,123.777 236.585,128.768 239.855,141.676 244.034,140.053 246.272,134.055 "></polygon><text x="130" y="125" font-family="Arial, sans-serif" font-size="47" font-weight="bold" fill="black" text-anchor="middle">NEW</text></g></svg>',

surs_kids: '<svg fill="#ffffff" version="1.1" id="Layer_1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="64px" height="64px" viewBox="0 0 300 300" enable-background="new 0 0 300 300" xml:space="preserve"><g id="SVGRepo_bgCarrier" stroke-width="0"></g><g id="SVGRepo_tracerCarrier" stroke-linecap="round" stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"> <path d="M213,163v-48l8.2-2.8l29.1,37.8L213,163z M176.5,55.5c0-25.8-20.9-46.7-46.7-46.7S83.1,29.7,83.1,55.5s20.9,46.7,46.7,46.7 C155.6,102.3,176.5,81.3,176.5,55.5z M203.7,135.5c-2.4-9.9-12.4-16-22.4-13.5l-35.1,8.6c0,0-47-28.4-47.8-28.8 c-16.9-7.7-37.2-1.1-46.3,15.4l-34.3,62.4c-6.9,12.6-5.5,27.5,2.4,38.4c0.2,0.3,30.4,34.9,30.4,34.9H27.5 c-11.4,0-20.4,9.7-19.4,21.3C9,284.4,17.8,292,28,292h66.5c5.7,0,14.5-2.6,18.7-12c4-8.8,0.6-17.4-4.5-23l-31.5-36.1l36.7-66.7 l19.8,12c3.7,2.2,9.6,3.2,14,2.1c10.7-2.5,42.5-10.4,42.5-10.4C200.1,155.5,206.1,145.5,203.7,135.5z M268.5,222l-7.6-23H214 l-7.6,23H268.5z M272.5,234h-70.1l-7.6,23h85.4L272.5,234z M284.1,269h-93.4l-7.6,23h108.7L284.1,269z"></path> </g></svg>',                  };

function getAllButtons() {
var baseButtons = [
{ id: 'surs_main', title: 'surs_main' },
{ id: 'surs_bookmarks', title: 'surs_bookmarks' },
{ id: 'surs_history', title: 'surs_history' },
{ id: 'surs_select', title: 'surs_select' },
{ id: 'surs_new', title: 'surs_btns_new' },
{ id: 'surs_rus', title: 'surs_btns_rus' },
{ id: 'surs_kids', title: 'surs_kids' },
{ id: 'surs_settings', title: 'title_settings' }
];

var externalButtons = window.surs_external_buttons || [];
var result = [];


for (var i = 0; i < Math.min(3, baseButtons.length); i++) {
result.push(baseButtons[i]);
}


for (var j = 0; j < externalButtons.length; j++) {
result.push(externalButtons[j]);
}


for (var k = 3; k < baseButtons.length - 1; k++) {
result.push(baseButtons[k]);
}


result.push(baseButtons[baseButtons.length - 1]);

return result;
}

var buttonActions = {
surs_main: function() {
Lampa.Activity.push({
source: 'SURS',
title: Lampa.Lang.translate('title_main'),
component: 'main',
page: 1
});
},
surs_bookmarks: function() {
Lampa.Activity.push({
url: '',
title: Lampa.Lang.translate('surs_bookmarks'),
component: 'bookmarks',
page: 1
});
},
surs_history: function() {
Lampa.Activity.push({
url: '',
title: Lampa.Lang.translate('surs_history'),
component: 'favorite',
type: 'history',
page: 1
});
},
surs_select: function() {
if (window.SursSelect && typeof window.SursSelect.showSursSelectMenu === 'function') {
window.SursSelect.showSursSelectMenu();
}
},
surs_new: function() {
var sourceName = Lampa.Storage.get('surs_name') || 'SURS';
Lampa.Activity.push({
source: sourceName + ' NEW',
title: Lampa.Lang.translate('title_main') + ' - ' + sourceName + ' NEW',
component: 'main',
page: 1
});
},
surs_rus: function() {
var sourceName = Lampa.Storage.get('surs_name') || 'SURS';
Lampa.Activity.push({
source: sourceName + ' RUS',
title: Lampa.Lang.translate('title_main') + ' - ' + sourceName + ' RUS',
component: 'main',
page: 1
});
},
surs_kids: function() {
var sourceName = Lampa.Storage.get('surs_name') || 'SURS';
Lampa.Activity.push({
source: sourceName + ' KIDS',
title: Lampa.Lang.translate('title_main') + ' - ' + sourceName + ' KIDS',
component: 'main',
page: 1
});
},
surs_settings: function() {
Lampa.Controller.toggle('settings');
}
};;


buttonIcons.surs_shelf_manager = '<svg width="64px" height="64px" viewBox="0 0 24 24" fill="#ffffff"><path d="M3 6h18v2H3V6m0 5h18v2H3v-2m0 5h18v2H3v-2Z"/></svg>';


var sursLogoRequests = {}, sursLogoQueue = [], sursLogoActive = 0, sursLogoPumping = false;
var sursLogoStats = { requests: 0, deduplicated: 0, active: 0, queued: 0, max_active: 0, failures: 0, timeouts: 0 };
window.SURS_PERFORMANCE.logos = sursLogoStats;
function pumpSursLogos() {
if (sursLogoPumping) return;
sursLogoPumping = true;
while (sursLogoActive < 3 && sursLogoQueue.length) {
(function(request) {
sursLogoActive++;
sursLogoStats.active = sursLogoActive;
sursLogoStats.queued = sursLogoQueue.length;
sursLogoStats.max_active = Math.max(sursLogoStats.max_active, sursLogoActive);
sursLogoStats.requests++;
var finished = false;
var timer = setTimeout(function() { finish('', 'timeout'); }, 4500);
function finish(logo, error) {
if (finished) return;
finished = true;
clearTimeout(timer);
delete sursLogoRequests[request.key];
sursLogoActive--;
sursLogoStats.active = sursLogoActive;
if (error) sursLogoStats.failures++;
if (error === 'timeout') sursLogoStats.timeouts++;
request.callbacks.forEach(function(done) {
try { done(logo || ''); }
catch(e) { console.warn('[SURS] Logo DOM callback error', e); }
});
if (!sursLogoPumping) pumpSursLogos();
}
try {
var url = Lampa.TMDB.api('network/' + request.id + '?api_key=' + Lampa.TMDB.key());
Lampa.Network.silent(url, function(data) {
finish(data && data.logo_path ? Lampa.TMDB.image('t/p/w154' + data.logo_path) : '');
}, function() { finish('', 'network'); }, false, {
cache: { life: 60 * 24 * 7 }
});
} catch(e) {
finish('', 'exception');
}
})(sursLogoQueue.shift());
}
sursLogoPumping = false;
}
function getLogoUrl(networkId, name, callback) {
if (typeof callback !== 'function') return;
var key = String(networkId), pending = sursLogoRequests[key];
if (pending) {
pending.callbacks.push(callback);
sursLogoStats.deduplicated++;
return;
}
var request = { key: key, id: networkId, callbacks: [callback] };
sursLogoRequests[key] = request;
sursLogoQueue.push(request);
sursLogoStats.queued = sursLogoQueue.length;
pumpSursLogos();
}



var STREAMING_CATALOG_PREFIX = 'surs_stream_discover/';
var STREAMING_CATALOG_CACHE = { life: 60 * 3 }; // minutes; 3h, not TMDB's native 48h list cache
var STREAMING_PREMIERE_DAYS = 120, STREAMING_EPISODE_DAYS = 45;


var STREAMING_CATALOG_NEW_DAYS = 365;
var streamingProviders = {}, streamingProviderWaiters = {};
var streamingProviderNames = {
'Netflix': ['Netflix'],
'Apple TV+': ['Apple TV+', 'Apple TV Plus'],
'Disney+': ['Disney+', 'Disney Plus'],
'Amazon Prime Video': ['Amazon Prime Video', 'Prime Video'],
'Max': ['Max', 'HBO Max'],
'Paramount+': ['Paramount+', 'Paramount Plus'],
'Peacock': ['Peacock', 'Peacock Premium'],
'Hulu': ['Hulu'],
'HBO': ['HBO'],
'Starz': ['Starz'],
'Кинопоиск HD': ['Kinopoisk', 'Кинопоиск', 'Kinopoisk HD'],
'Premier': ['Premier', 'TNT Premier'],
'Start': ['Start', 'START'],
'ИВИ': ['Ivi', 'Иви'],
'Okko': ['Okko'],
'KION': ['KION','КИОН'],
'Wink': ['Wink'],
'More.TV': ['More TV', 'more.tv'],
'ТНТ': ['ТНТ', 'TNT'],
'СТС': ['СТС', 'STS']
};
function streamingCleanName(name) {
return String(name || '').toLowerCase().replace(/\+/g, 'plus')
.replace(/[^a-z0-9а-яё]/g, '');
}
function streamingDate(days) {
var today = new Date();
var end = today.toISOString().slice(0, 10);
today.setUTCDate(today.getUTCDate() - days);
return {start: today.toISOString().slice(0, 10), end: end};
}
function streamingRegion(service) {
return russianStreaming.some(function(s) { return s.id === service.id; }) ? 'RU' : 'US';
}


function streamingFindProvider(service, raw) {
var names = streamingProviderNames[service.title] || [service.title];
var allowed = names.map(streamingCleanName);
if (!raw || !Array.isArray(raw.results)) return null;
return raw.results.find(function(p) {
return p && Number(p.provider_id) > 0 &&
allowed.indexOf(streamingCleanName(p.provider_name)) !== -1;
}) || null;
}
function streamingResolveProvider(service, type, done) {
var region = streamingRegion(service), key = region + ':' + type;
var cached = streamingProviders[key];
if (cached && Date.now() - cached.at < 12 * 3600000) {
done(streamingFindProvider(service, cached.data), null);
return;
}
if (streamingProviderWaiters[key]) {
streamingProviderWaiters[key].push(function(raw,error) {
done(streamingFindProvider(service, raw),error);
});
return;
}
streamingProviderWaiters[key] = [function(raw,error) {
done(streamingFindProvider(service,raw),error);
}];
var finished = false, timer = setTimeout(function() {
finish(null,'timeout');
}, 4000);
function finish(raw,error) {
if (finished) return;
finished = true; clearTimeout(timer);
if (raw && Array.isArray(raw.results))
streamingProviders[key] = {at:Date.now(),data:raw};
var callbacks = streamingProviderWaiters[key] || [];
delete streamingProviderWaiters[key];
callbacks.forEach(function(fn) { try { fn(raw,error); } catch(e) {} });
}
try {
if (!Lampa.Network || typeof Lampa.Network.silent !== 'function' ||
!Lampa.TMDB || typeof Lampa.TMDB.api !== 'function' ||
typeof Lampa.TMDB.key !== 'function')
return finish(null,'tmdb_unavailable');
var url = Lampa.TMDB.api('watch/providers/' + type +
'?api_key=' + encodeURIComponent(Lampa.TMDB.key()) +
'&watch_region=' + region);
Lampa.Network.silent(url, function(json) {
finish(json && Array.isArray(json.results) ? json : null,
json && Array.isArray(json.results) ? null : 'invalid_response');
}, function() { finish(null,'network'); }, false,
{cache:{life:60*12}});
} catch(e) { finish(null,'exception'); }
}


function streamingCatalogQuery(service, provider, sort) {
var url = 'discover/tv?';
if (provider) {
url += 'with_watch_providers=' + provider.provider_id +
'&watch_region=' + streamingRegion(service) +
'&with_watch_monetization_types=flatrate|free|ads';
} else {


url += 'with_networks=' + service.id;
}
if(streamingRegion(service)==='RU')url+='&with_origin_country=RU&without_genres=16';
var votes = sort === 'vote_average.desc' ? 15 :
sort === 'vote_count.desc' ? 30 : 10;
url += '&sort_by=' + sort;


if (sort !== 'first_air_date.desc')
url += '&vote_count.gte=' + votes;
if (sort === 'first_air_date.desc') {
var dates = streamingDate(STREAMING_CATALOG_NEW_DAYS);
url += '&first_air_date.gte=' + dates.start +
'&first_air_date.lte=' + dates.end;
}
return url;
}

function streamingCatalogList(listParams, owner, onComplete, onError) {
var path = String(listParams.url || '').slice(STREAMING_CATALOG_PREFIX.length);
var match = /^tv\?network=(\d+)&sort=(popularity\.desc|first_air_date\.desc|vote_average\.desc|vote_count\.desc)$/.exec(path);
if (!match || typeof owner.get !== 'function') {
if (typeof onError === 'function') onError();
return;
}
var id = Number(match[1]), sort = match[2];
var service = globalStreaming.concat(russianStreaming).find(function(item) {
return item.id === id;
});
if (!service) {
if (typeof onError === 'function') onError();
return;
}
var finished = false, didFallback = false;


var requestParams = Object.assign({}, listParams);
delete requestParams.sort_by;
delete requestParams.networks;
delete requestParams.watch_region;
delete requestParams.watch_providers;
if(streamingRegion(service)==='RU'){
delete requestParams.with_origin_country;
delete requestParams.without_genres;
}

function query(provider, reason) {
var url = streamingCatalogQuery(service, provider, sort);
window.SURS_PERFORMANCE.streaming = {
service: service.title, region: streamingRegion(service),
section: sort, provider_id: provider ? provider.provider_id : null,
status: provider ? 'watch_provider' : 'network_fallback',
fallback_reason: reason || '', refreshed_after_minutes: 180
};
try {
owner.get(url, requestParams, function(json) {
if (finished) return;
if (provider && (!json || !Array.isArray(json.results) ||
!json.results.length) && !didFallback) {
didFallback = true;
return query(null, 'provider_empty');
}
finished = true;
if (json && Array.isArray(json.results)){
if(streamingRegion(service)==='RU')json=Object.assign({},json,{results:json.results.filter(function(c){return !!streamRussianOrigin(c,true)&&!streamIsAnimation(c);})});
onComplete(json);
}else if (typeof onError === 'function') onError();
}, function() {
if (finished) return;
if (provider && !didFallback) {
didFallback = true;
return query(null, 'provider_request_failed');
}
finished = true;
if (typeof onError === 'function') onError();
}, STREAMING_CATALOG_CACHE);
} catch(error) {
if (finished) return;
if (provider && !didFallback) {
didFallback = true;
return query(null, 'provider_exception');
}
finished = true;
console.error('[SURS] Streaming catalog request failed:', error);
if (typeof onError === 'function') onError();
}
}



streamingResolveProvider(service, 'tv', function(provider, error) {
if (finished) return;
query(provider, provider ? '' : (error || 'provider_not_listed'));
});
}



var STREAM_FEED_PREFIX='surs_stream_feed/';
var STREAM_FEED_SLUGS={3827:'kinopoisk',2859:'premier',2493:'start',3923:'ivi',3871:'okko',4085:'kion',5806:'wink',3882:'more',1191:'tnt',806:'sts'};
var STREAM_FEED_NAMES={kinopoisk:'Кинопоиск',premier:'Premier',start:'Start',ivi:'Иви',okko:'Okko',kion:'KION',wink:'Wink',more:'More.TV (Архив)',tnt:'ТНТ (Сеть)',sts:'СТС (Сеть)',russian:'Российские новинки'};
var STREAM_FEED_SECTIONS={new:'Новинки',popular:'Популярное',rating:'По рейтингу',votes:'Самые оцениваемые',seasons:'Новые сезоны'};
var STREAM_FEED_MEDIA={all:'Всё',movie:'Фильмы',tv:'Сериалы'};
var STREAM_FEED_STORAGE='surs_streaming_discovery_v6',streamFeedMemory={},streamFeedWaiting={},streamFeedAttempt={};
var STREAM_FEED_MAX_AGE=48*3600000,STREAM_FEED_TTL=10*60000;
function streamRussianOrigin(c,filtered){
if(!c)return null;
var codes=(Array.isArray(c.origin_country)?c.origin_country:[]).concat(
(Array.isArray(c.production_countries)?c.production_countries:[]).map(function(x){return x&&x.iso_3166_1;})).filter(Boolean);
if(codes.length&&codes.indexOf('RU')===-1)return null;
if(codes.indexOf('RU')!==-1)return 'tmdb_production_country';
return filtered?'tmdb_origin_filter':null;
}
function streamIsAnimation(c){
if(!c)return false;
if(c.stream_is_animation===true)return true;

var titles=[c.title,c.name,c.original_title,c.original_name,c.alternativeName,c.enName];
if(titles.some(function(t){return ['смешарикисквозьвселенные','smesharikiskvozvselennye','kikorikithroughuniverses'].indexOf(String(t||'').toLowerCase().replace(/[^a-zа-яё0-9]/g,''))!==-1;}))return true;
if(String(c.id)==='1427128'&&(c.media_type||c.type)==='movie')return true;
if(['cartoon','animatedseries','anime','animation','мультфильм','мультсериал','аниме'].indexOf(String(c.type||'').toLowerCase().replace(/[-_ ]/g,''))!==-1)return true;
if(Array.isArray(c.genre_ids)&&c.genre_ids.some(function(g){return String(g)==='16';}))return true;
return Array.isArray(c.genres)&&c.genres.some(function(g){
return g&&(String(g.id)==='16'||['animation','animated','cartoon','anime','анимация','мультфильм','мультсериал','мультфильмы','аниме'].indexOf(String(g.name||'').toLowerCase().trim())!==-1);
});
}
function streamLiveAction(c){return !!c&&c.stream_is_animation===false&&!streamIsAnimation(c);}
function streamRussianVerified(c){
return !!c&&c.stream_country_ru===true&&['poiskkino_production_country','tmdb_production_country','tmdb_origin_filter'].indexOf(c.stream_country_evidence)!==-1&&!!streamRussianOrigin(c,true);
}
function streamIndependentEvidence(c,slug){
if(!c||!Array.isArray(c.stream_sources)||c.stream_sources.indexOf('independent_calendar')===-1||c.stream_calendar_verification!=='calendar_and_tmdb_release_metadata'||!streamRussianVerified(c))return false;
var age=Date.now()/1000-Number(c.stream_calendar_verified_at);
if(!isFinite(age)||age < -300||age>7*86400)return false;
var rows=c.stream_calendar_evidence,date=c.stream_calendar_date;
if(!Array.isArray(rows)||!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return false;
var dates=streamingDate(120);
if(date<dates.start||date>dates.end)return false;
var platforms=slug==='russian'?c.stream_calendar_platforms:[slug];
if(!Array.isArray(platforms)||!platforms.length)return false;
var hosts={kinopoisk:'kinopoisk.ru',premier:'premier.one',start:'start.ru',ivi:'ivi.ru',okko:'okko.tv',kion:'kion.ru',wink:'wink.ru'};
var season=c.stream_new_evidence==='independent_calendar_release'?null:Number(c.stream_season);
if(season===null){if(c.stream_date!==date)return false;}
else if(!season||season<2||c.media_type!=='tv'||c.stream_season_date!==date||date<streamingDate(45).start)return false;
if(c.media_type==='movie'&&!(Number(c.stream_runtime)>=40))return false;
function matches(e){return e&&e.media===c.media_type&&e.date===date&&(season===null?(!e.season||e.season===1):e.season===season)&&streamProjectNorm(e.title)===streamProjectNorm(c.title);}
var other=rows.some(function(e){return matches(e)&&e.source==='kinovoice';});
var platform=rows.some(function(e){
if(!matches(e)||e.source!=='telegram'||platforms.indexOf(e.platform)===-1||!hosts[e.platform])return false;
var m=/^https:\/\/([^/]+)\/.+/.exec(e.platform_url||'');
if(!m||(m[1]!==hosts[e.platform]&&m[1].slice(-(hosts[e.platform].length+1))!=='.'+hosts[e.platform]))return false;
return other||rows.some(function(o){return matches(o)&&o.source==='official_platform'&&o.platform===e.platform&&o.verification==='explicit_platform_premiere'&&o.evidence_url===e.platform_url;});
});
return platform&&(slug==='russian'||c.stream_platform===slug);
}
function streamFeedValid(feed,slug){
if(!feed||feed.schema!==1||feed.quality_version!==5||feed.service!==slug||!feed.sections||!Array.isArray(feed.items)||feed.items.length>1200)return false;
var kind=slug==='russian'?'premieres':slug==='more'?'archive':(slug==='tnt'||slug==='sts'?'network':'vod');
if(feed.kind!==kind)return false;
var age=Date.now()-Date.parse(feed.generated_at||'');
if(!isFinite(age)||age < -300000||age>STREAM_FEED_MAX_AGE)return false;
var seen=Object.create(null);
if(!feed.items.every(function(c){
if(!c||!c.id||!['movie','tv'].includes(c.media_type)||c.source!=='tmdb'||c.type!==c.media_type||typeof c.poster_path!=='string'||c.poster_path.charAt(0)!=='/'||!Array.isArray(c.stream_sources))return false;
var independent=feed.hybrid_version===1&&streamIndependentEvidence(c,slug);
if(kind==='vod'&&((!c.stream_sources.some(function(x){return x==='poiskkino'||x==='tmdb_provider';})&&!independent)||c.stream_platform!==slug||!Array.isArray(c.stream_platform_evidence)||!c.stream_platform_evidence.length))return false;
if(!streamLiveAction(c)||(kind!=='premieres'&&!streamRussianVerified(c)))return false;
if(kind==='premieres'){
if(c.stream_country_ru!==true||(!c.stream_sources.some(function(x){return x==='poiskkino'||x==='tmdb_country';})&&!independent))return false;
var date=Date.parse(c.stream_date||'');
if(!isFinite(date)||(!streamNewEvidence(c)&&!independent))return false;
if(c.media_type==='movie'&&!(Number(c.stream_runtime)>=40)&&c.stream_runtime_evidence!=='tmdb_discover_filter')return false;
}
if(c.media_type==='movie'&&Number(c.stream_runtime)>0&&Number(c.stream_runtime)<40)return false;
var key=c.media_type+':'+c.id;if(seen[key])return false;seen[key]=true;return true;
}))return false;
return Object.keys(STREAM_FEED_MEDIA).every(function(media){
var group=feed.sections[media];
return group&&Object.keys(STREAM_FEED_SECTIONS).every(function(lane){
var refs=group[lane],used=Object.create(null);
return Array.isArray(refs)&&refs.length<=120&&refs.every(function(key){
if(!seen[key]||used[key]||(media!=='all'&&key.indexOf(media+':')!==0))return false;
used[key]=true;return true;
});
});
});
}
function streamFeedSanitize(feed,slug){
if(streamFeedValid(feed,slug))return feed;


if(!feed||feed.hybrid_version!==1||!Array.isArray(feed.items)||!feed.sections)return null;
var expired=Object.create(null),seen=Object.create(null),now=Date.now()/1000;
if(!feed.items.every(function(c){
if(!c||!c.id||!['movie','tv'].includes(c.media_type))return false;
var key=c.media_type+':'+c.id;if(seen[key])return false;seen[key]=true;
var age=now-Number(c.stream_calendar_verified_at);
if(Array.isArray(c.stream_sources)&&c.stream_sources.length===1&&c.stream_sources[0]==='independent_calendar'&&isFinite(age)&&age>7*86400){

var checked=Object.assign({},c,{stream_calendar_verified_at:now});
if(!streamIndependentEvidence(checked,slug)||!streamLiveAction(c))return false;
expired[key]=true;
}
return true;
})||!Object.keys(expired).length)return null;
var probe=Object.assign({},feed,{items:feed.items.map(function(c){
return expired[c.media_type+':'+c.id]?Object.assign({},c,{stream_calendar_verified_at:now}):c;
})});
if(!streamFeedValid(probe,slug))return null;
var sections={};
if(!Object.keys(STREAM_FEED_MEDIA).every(function(media){
var group=feed.sections[media];if(!group)return false;
sections[media]={};
return Object.keys(STREAM_FEED_SECTIONS).every(function(lane){
var refs=group[lane],used=Object.create(null);
if(!Array.isArray(refs)||refs.length>120||!refs.every(function(key){
if(!seen[key]||used[key]||(media!=='all'&&key.indexOf(media+':')!==0))return false;
used[key]=true;return true;
}))return false;
sections[media][lane]=refs.filter(function(key){return !expired[key];});
return true;
});
}))return null;
var clean=Object.assign({},feed,{sections:sections,items:feed.items.filter(function(c){return !expired[c.media_type+':'+c.id];})});
return streamFeedValid(clean,slug)?clean:null;
}
function streamFeedRead(slug){
function usable(entry){
if(!entry)return null;
var clean=streamFeedSanitize(entry.feed,slug);
return clean?{at:entry.at,feed:clean}:null;
}
var entry=usable(streamFeedMemory[slug]);
if(entry)return entry;
try{
var saved=Lampa.Storage.get(STREAM_FEED_STORAGE,{});
entry=usable(saved&&saved[slug]);if(entry)return entry;
var legacy=Lampa.Storage.get('surs_streaming_discovery_v5',{});
entry=usable(legacy&&legacy[slug]);if(entry)return {at:0,feed:entry.feed};
}catch(e){}
return null;
}
function streamFeedRemember(slug,feed){
var entry={at:Date.now(),feed:feed};
streamFeedMemory[slug]=entry;
var keys=Object.keys(streamFeedMemory).sort(function(a,b){return streamFeedMemory[b].at-streamFeedMemory[a].at;});
keys.slice(3).forEach(function(k){delete streamFeedMemory[k];});
try{
var old=Lampa.Storage.get(STREAM_FEED_STORAGE,{})||{},next={};
old[slug]=entry;
Object.keys(old).filter(function(k){return old[k]&&streamFeedSanitize(old[k].feed,k);}).sort(function(a,b){return old[b].at-old[a].at;}).slice(0,2).forEach(function(k){
next[k]=old[k];if(JSON.stringify(next).length>850000)delete next[k];
});
Lampa.Storage.set(STREAM_FEED_STORAGE,next);
}catch(e){}
}
function streamFeedLoad(slug,owner,done){
var started=Date.now(),old=streamFeedRead(slug);
if(old&&started-old.at>=0&&started-old.at<STREAM_FEED_TTL)return done(old.feed,'cache');
if(streamFeedWaiting[slug]){streamFeedWaiting[slug].push(done);return;}
if(started-(streamFeedAttempt[slug]||0)<30000)return done(old&&old.feed,'cached_or_unavailable');
streamFeedAttempt[slug]=started;streamFeedWaiting[slug]=[done];
var hybrid=slug==='russian'||['kinopoisk','premier','start','ivi','okko','kion','wink'].indexOf(slug)!==-1;
var root='https://raw.githubusercontent.com/Alexgood321/lampa-plugins/main/data/streaming-discovery/';
var cdn='https://cdn.jsdelivr.net/gh/Alexgood321/lampa-plugins@main/data/streaming-discovery/';
var routes=hybrid?[{base:root+'hybrid/',name:'raw_hybrid'},{base:cdn+'hybrid/',name:'cdn_hybrid'}]:[{base:root,name:'raw'},{base:cdn,name:'cdn'}];
if(hybrid&&!(old&&old.feed.hybrid_version===1))routes.push({base:cdn,name:'cdn_baseline'});
var finished=false,attempt=0,serial=0,perTimer=null,errors=[];
var timer=setTimeout(function(){finish(null,'timeout','cache');},4200);
function finish(feed,status,route){
if(finished)return;finished=true;clearTimeout(timer);clearTimeout(perTimer);serial++;
if(feed){streamFeedRemember(slug,feed);}
else{feed=old&&streamFeedSanitize(old.feed,slug);status=feed?'stale_cache':'unavailable';}
var d=window.SURS_PERFORMANCE.streaming_discovery||(window.SURS_PERFORMANCE.streaming_discovery={});
d[slug]={status:status,route:feed?route:'none',duration_ms:Date.now()-started,errors:errors,
generated_at:feed&&feed.generated_at||null,count:feed?feed.items.length:0,
sources:feed&&feed.source_updates||{},kind:feed&&feed.kind||null};
var callbacks=streamFeedWaiting[slug]||[];delete streamFeedWaiting[slug];
callbacks.forEach(function(fn){try{fn(feed,status);}catch(e){}});
}
function request(){
if(finished)return;
if(attempt>=routes.length||Date.now()-started>=4200)return finish(null,'network_error','cache');
var route=routes[attempt],ticket=++serial,settled=false;
function retry(reason){
if(finished||settled||ticket!==serial)return;
settled=true;clearTimeout(perTimer);errors.push(route.name+':'+reason);attempt++;request();
}
var budget=Math.min(hybrid?1800:2100,Math.max(1,4200-(Date.now()-started)));
perTimer=setTimeout(function(){retry('timeout');},budget);
try{
var network=new Lampa.Reguest();
if(!network||typeof network.silent!=='function')return retry('network_unavailable');
network.silent(route.base+slug+'.json?v='+Math.floor(Date.now()/STREAM_FEED_TTL),function(data){
if(finished||settled||ticket!==serial)return;
try{if(typeof data==='string')data=JSON.parse(data);}catch(e){data=null;}
var clean=streamFeedSanitize(data,slug);
if(!clean)return retry('invalid');
if(/_hybrid$/.test(route.name)&&clean.hybrid_version!==1)return retry('not_hybrid');
if(old&&((old.feed.hybrid_version===1&&clean.hybrid_version!==1)||
Date.parse(clean.generated_at)<Date.parse(old.feed.generated_at)||
(old.feed.sections.all.new.length&&!clean.sections.all.new.length)))return retry('inferior');
settled=true;finish(clean,clean.hybrid_version===1?'hybrid_ready':'ready',route.name);
},function(){retry('network_error');});
}catch(e){retry('network_error');}
}
request();
}
function streamNewEvidence(c){
var evidence=c.stream_new_evidence;
return evidence==='poiskkino_digital'||evidence==='tmdb_ru_digital'||(c.media_type==='tv'&&evidence==='verified_tv_first_air');
}


var STREAM_PROJECT_EVIDENCE=[["tv:337070","ИИнга","start","original","https://start.ru/main/start-predstavlyaet-web"],["tv:318560","Айда!","start","original","https://start.ru/collection/originalnye-serialy-start"],["tv:295831","Хутор","start","original","https://start.ru/main/start-predstavlyaet-web"],["tv:299779","Олдскул","start","original","https://start.ru/collection/originalnye-serialy-start"],["tv:318354","Холод","start","original","https://start.ru/main/start-predstavlyaet-web"],["tv:318158","Красота","kion","original","https://kion.ru/podborka/mainKIONOriginals"],["tv:230568","Марик","kion","original","https://kion.ru/podborka/mainKIONOriginals"],["tv:318010","Полдень","okko","joint","https://www.kinometro.ru/news/show/name/iri_season2526_26092025"],["tv:318010","Полдень","kion","joint","https://www.kinometro.ru/news/show/name/iri_season2526_26092025"],["tv:301187","Искусство падения","okko","original","https://okko.tv/collection/series-setout"],["tv:337738","Тяжёлый люкс","wink","original","https://www.company.rt.ru/press/news/d480370/"],["tv:249720","Трудно быть богом","wink","original","https://www.company.rt.ru/press/news_project/d478993/"],["tv:321273","Горнолыжка","premier","joint","https://www.kinometro.ru/production/show/name/gornolyzhka_filming_19022026"],["tv:318558","Очарованные","kinopoisk","original","https://kinovoice.com/coming-soon/ocharovannye-serial/"],["tv:315035","Седьмой игрок","kinopoisk","original","https://www.kinobusiness.com/news/anton-lapenko-grigoriy-vernik-i-nikolay-fomenko-sygrayut-v-khokkeynom-dramedi-kinopoiska-sedmoy-igrok/"],["tv:318009","Тайный город","kinopoisk","premiere","https://www.kinopoisk.ru/media/article/4012814/"],["tv:337087","Арсеньев","okko","premiere","https://okko.tv/media/news/sostoyalas-premera-seriala-arsenev-s-evgeniem-mironovym"],["tv:301191","Полураспад","okko","premiere","https://okko.tv/media/news/v-okko-startoval-serial-poluraspad-s-annoi-mikhalkovoi-15-10-2026"],["tv:316083","Сталин","kion","premiere","https://blog.kion.ru/novosti/istoricheskaya-drama-stalin-vyjdet-na-kion-27-noyabrya"],["tv:318356","Околоточный","ivi","premiere","https://www.kinopoisk.ru/media/article/4013432/"]];
var STREAM_PROJECT_LABELS={production:{text:'ПРОИЗВОДСТВО',rank:3,description:'Компания платформы указана среди производителей'},original:{text:'ORIGINAL',rank:5,description:'Оригинальный проект'},commissioned:{text:'ПО ЗАКАЗУ',rank:4,description:'Производство по заказу стриминга'},joint:{text:'СОВМЕСТНЫЙ',rank:3,description:'Совместное производство'},exclusive:{text:'ЭКСКЛЮЗИВ',rank:2,description:'Подтверждённая эксклюзивная премьера'},premiere:{text:'ПРЕМЬЕРА',rank:1,description:'Подтверждённая премьера на площадке'}};
var STREAM_PROJECT_INDEX=Object.create(null);
STREAM_PROJECT_EVIDENCE.forEach(function(e){STREAM_PROJECT_INDEX[e[0]+'@'+e[2]]=e;});
function streamProjectNorm(s){return String(s||'').toLowerCase().replace(/ё/g,'е').replace(/[^a-zа-я0-9]/g,'');}
function streamProjectSetting(name){
try{var v=Lampa.Storage.get(name,true);return v!==false&&v!==0&&v!=='false'&&v!=='0';}catch(e){return true;}
}
function streamProjectRole(card,slug){
if(!card||card.stream_platform!==slug)return null;
var identity=card.media_type+':'+card.id;
var e=STREAM_PROJECT_INDEX[identity+'@'+slug],d=card.stream_project_role;
var names=[card.title,card.name,card.original_name,card.original_title];
var titleMatches=function(t){return !!streamProjectNorm(t)&&names.some(function(n){return streamProjectNorm(n)===streamProjectNorm(t);});};
var seed=e&&STREAM_PROJECT_LABELS[e[3]]&&titleMatches(e[1])?{kind:e[3],source:e[4]}:null;
var age=Date.now()/1000-Number(d&&d.checked_at);
var official=d&&d.kind==='original'&&d.evidence==='official_originals_collection'&&age<=7*86400;
var credits=d&&(d.kind==='production'||d.kind==='joint')&&d.evidence==='tmdb_production_credits'&&d.companies&&Array.isArray(d.companies[slug])&&d.companies[slug].length&&age<=14*86400;
var dynamic=d&&d.platform===slug&&d.identity===identity&&titleMatches(d.title)&&age>=-300&&typeof d.source==='string'&&d.source.indexOf('https://')===0&&(official||credits)?d:null;

var role=seed&&seed.kind!=='premiere'?seed:dynamic||seed;
if(!role||!STREAM_PROJECT_LABELS[role.kind])return null;
var label=STREAM_PROJECT_LABELS[role.kind];
return {kind:role.kind,label:label.text,rank:label.rank,description:label.description,source:role.source};
}
function streamProjectBadgeVisibility(){
try{document.documentElement.classList.toggle('surs-project-badges-hidden',!streamProjectSetting('surs_project_badges'));}catch(e){}
}
function streamProjectRender(instance,role){
try{
var node=instance&&instance.html;
if(node&&node.jquery)node=node[0];
if(!node||typeof node.querySelector!=='function')return;
var view=node.querySelector('.card__view');
if(!view)return;
var old=view.querySelector('.surs-project-badge');
var badge=old||document.createElement('span');
badge.className='surs-project-badge surs-project-badge--'+role.kind;
badge.textContent=role.label;
badge.setAttribute('title',role.description);
badge.setAttribute('aria-label',role.description);
if(!old)view.appendChild(badge);
}catch(e){}
}
function streamProjectDecorate(card,slug){
var role=streamProjectRole(card,slug);
if(!role)return card;

var out=Object.assign({},card),params=Object.assign({},card.params||{}),emit=Object.assign({},params.emit||{});
var old=emit.onCreate;
emit.onCreate=function(){if(typeof old==='function')old.apply(this,arguments);streamProjectRender(this,role);};
params.emit=emit;out.params=params;
return out;
}
function streamFeedRows(feed,media,lane){
var cards=Object.create(null),dates=streamingDate(120);
feed.items.forEach(function(c){
var age=Date.now()-Date.parse(c.stream_observed_at||feed.generated_at);
if(isFinite(age)&&age>=-300000&&age<=STREAM_FEED_MAX_AGE&&streamLiveAction(c)&&(feed.kind==='premieres'||streamRussianVerified(c)))cards[c.media_type+':'+c.id]=c;
});
var rows=feed.sections[media][lane].map(function(k){return cards[k];}).filter(Boolean);
if(lane==='new'){
rows=rows.filter(function(c){
if(!c.stream_date||c.stream_date<dates.start||c.stream_date>dates.end)return false;
if(feed.kind==='archive')return false;
if(feed.kind==='network')return c.media_type==='tv'&&Array.isArray(c.stream_platform_evidence)&&c.stream_platform_evidence.length;
if(!streamNewEvidence(c)&&!(feed.hybrid_version===1&&streamIndependentEvidence(c,feed.service)))return false;
if(c.media_type==='tv'&&c.first_air_date&&c.first_air_date>dates.end)return false;
return true;
}).sort(function(a,b){
return String(b.stream_date).localeCompare(String(a.stream_date))||
(Number(b.stream_kp_votes)||Number(b.vote_count)||0)-(Number(a.stream_kp_votes)||Number(a.vote_count)||0);
});
}
return feed.kind==='vod'?rows.map(function(c){return streamProjectDecorate(c,feed.service);}):rows;
}
function streamFeedTitle(slug,media,lane){
if(slug==='russian')return media==='movie'?'Российские фильмы (Новинки)':media==='tv'?'Российские сериалы (Новинки)':'Российские новинки';
return STREAM_FEED_NAMES[slug]+' · '+STREAM_FEED_MEDIA[media]+' · '+STREAM_FEED_SECTIONS[lane];
}
function streamFeedRoute(slug,media,lane){return STREAM_FEED_PREFIX+slug+'/'+media+'/'+lane;}


function nationalOnlineFallback(media,owner,done){
var dates=streamingDate(120),field=media==='movie'?'release_date':'first_air_date';
var query='discover/'+media+'?with_origin_country=RU&without_genres=16&sort_by='+field+'.desc&'+field+'.gte='+dates.start+'&'+field+'.lte='+dates.end;
var finished=false,items=[],seen=Object.create(null),pending=0;
var timer=setTimeout(finish,4200);
function finish(){if(finished)return;finished=true;clearTimeout(timer);done(items.sort(function(a,b){return b.stream_date.localeCompare(a.stream_date);}).slice(0,40));}
function load(url){
pending=3;
var proxy=adaptiveShelfOwner('stream_national_online',owner);
[1,2,3].forEach(function(page){
var settled=false;
function receive(data){
if(settled||finished)return;settled=true;
(data&&Array.isArray(data.results)?data.results:[]).forEach(function(c){
if(!c||!c.id||seen[c.id]||!c.poster_path||streamIsAnimation(c))return;
var date=media==='movie'?c.release_date:c.first_air_date;
if(!date||date<dates.start||date>dates.end)return;
if(Array.isArray(c.origin_country)&&c.origin_country.length&&c.origin_country.indexOf('RU')===-1)return;
if(media==='movie'&&Number(c.runtime)>0&&Number(c.runtime)<40)return;
seen[c.id]=true;
items.push(Object.assign({},c,{source:'tmdb',type:media,media_type:media,stream_country_ru:true,
stream_date:date,stream_sources:['tmdb_country'],stream_is_animation:false,
stream_new_evidence:media==='movie'?'tmdb_ru_digital':'verified_tv_first_air'}));
});
if(--pending===0)finish();
}
try{proxy.get(url,{page:page},receive,function(){receive(null);});}catch(e){receive(null);}
});
}
if(media==='movie')return load(query+'&region=RU&with_release_type=4&with_runtime.gte=40');
var services=russianStreaming.filter(function(x){return ['more','tnt','sts'].indexOf(STREAM_FEED_SLUGS[x.id])===-1;});
var left=services.length,providers=[];
services.forEach(function(service){
streamingResolveProvider(service,'tv',function(p){
if(finished)return;
if(p&&providers.indexOf(p.provider_id)===-1)providers.push(p.provider_id);
if(--left===0){
if(!providers.length)return finish();
load(query+'&watch_region=RU&with_watch_monetization_types=flatrate|free|ads&with_watch_providers='+providers.join('|'));
}
});
});
}
function streamFeedFallback(slug,media,lane,owner,done){
if(slug==='russian'){
if(lane!=='new'||media==='all')return done([]);
return nationalOnlineFallback(media,owner,done);
}
var service=russianStreaming.find(function(x){return STREAM_FEED_SLUGS[x.id]===slug;});
if(!service||lane==='seasons'||(slug==='more'&&lane==='new'))return done([]);
var networkOnly=slug==='tnt'||slug==='sts'||slug==='more';
var types=media==='all'?['movie','tv']:[media];
if(networkOnly)types=types.filter(function(t){return t==='tv';});
if(!types.length)return done([]);
var remaining=types.length,items=[],seen={},finished=false;
var timer=setTimeout(finish,4200);
function finish(){
if(finished)return;finished=true;clearTimeout(timer);
var field=lane==='rating'?'vote_average':lane==='votes'?'vote_count':'popularity';
items.sort(function(a,b){
return lane==='new'?String(b.release_date||b.first_air_date||'').localeCompare(String(a.release_date||a.first_air_date||'')):(Number(b[field])||0)-(Number(a[field])||0);
});
done(items);
}
types.forEach(function(type){
var settled=false;
function receive(json){
if(settled||finished)return;settled=true;
(json&&Array.isArray(json.results)?json.results:[]).forEach(function(c){
if(!c||!c.id||!c.poster_path)return;
var origin=streamRussianOrigin(c,true);
if(!origin||streamIsAnimation(c))return;
var key=type+':'+c.id;if(seen[key])return;seen[key]=true;
if(type==='movie'&&Number(c.runtime)>0&&Number(c.runtime)<40)return;
var date=type==='movie'?c.release_date:c.first_air_date;
if(lane==='new'){
var dates=streamingDate(120);
if(!date||date<dates.start||date>dates.end)return;
}
items.push(Object.assign({},c,{source:'tmdb',type:type,media_type:type,
stream_sources:[networkOnly?'tmdb_network':'tmdb_provider'],stream_platform:slug,
stream_country_ru:true,stream_country_evidence:origin,stream_is_animation:false,
stream_platform_evidence:[networkOnly?'tmdb_network':'tmdb_ru_provider'],
stream_date:date,stream_new_evidence:lane==='new'?(type==='movie'?'tmdb_ru_digital':'verified_tv_first_air'):undefined}));
});
if(--remaining===0)finish();
}
function query(provider){
if(!provider&&!networkOnly)return receive(null);
var url='discover/'+type+'?'+(provider?'with_watch_providers='+provider.provider_id+'&watch_region=RU&with_watch_monetization_types=flatrate|free|ads':'with_networks='+service.id);
url+='&with_origin_country=RU&without_genres=16';
var dateField=type==='movie'?'release_date':'first_air_date';
if(lane==='new'){
var dates=streamingDate(120);
url+='&sort_by='+dateField+'.desc&'+dateField+'.gte='+dates.start+'&'+dateField+'.lte='+dates.end;
if(type==='movie')url+='&region=RU&with_release_type=4';
}else url+='&sort_by='+(lane==='rating'?'vote_average.desc&vote_count.gte=30':lane==='votes'?'vote_count.desc':'popularity.desc');
if(type==='movie')url+='&with_runtime.gte=40';
try{owner.get(url,{page:1},receive,function(){receive(null);},{life:30});}catch(e){receive(null);}
}
if(networkOnly)query(null);else streamingResolveProvider(service,type,function(provider){query(provider);});
});
}
function streamFeedCatalog(params,owner,ok,fail){
var match=/^surs_stream_feed\/([a-z]+)\/(all|movie|tv)\/(new|popular|rating|votes|seasons)$/.exec(params.url||'');
if(!match||!Object.prototype.hasOwnProperty.call(STREAM_FEED_NAMES,match[1]))return typeof fail==='function'&&fail();
if(match[1]==='russian'&&(match[2]==='all'||match[3]!=='new'))return typeof fail==='function'&&fail();
var slug=match[1],media=match[2],lane=match[3],page=Math.max(1,Number(params.page)||1);
var session=params._sursStreamSession;
function publish(list,status){
if(!session||session.url!==params.url||session.quality_version!==6){
session={url:params.url,quality_version:6,items:list.filter(function(c){return streamLiveAction(c)&&(slug==='russian'||streamRussianVerified(c));}).slice(0,120),status:status};params._sursStreamSession=session;
}
var rows=session.items.slice((page-1)*20,page*20);
var d=window.SURS_PERFORMANCE.streaming_discovery||(window.SURS_PERFORMANCE.streaming_discovery={});
d[slug]=Object.assign({},d[slug]||{},{section:lane,media:media,section_count:session.items.length,display_status:session.status});
ok({source:'SURS',url:params.url,title:streamFeedTitle(slug,media,lane),page:page,
total_pages:Math.ceil(session.items.length/20),total_results:session.items.length,results:rows});
}
if(session&&session.url===params.url&&session.quality_version===6)return publish(session.items,session.status);
streamFeedLoad(slug,owner,function(feed,status){
if(feed){
var rows=streamFeedRows(feed,media,lane);
return publish(rows,status);
}
streamFeedFallback(slug,media,lane,owner,function(list){publish(list,'tmdb_fallback');});
});
}
function streamFeedPreview(slug,owner,callback){
var url=streamFeedRoute(slug,'all','new');
streamFeedLoad(slug,owner,function(feed,status){
function deliver(list){
callback({title:STREAM_FEED_NAMES[slug]+' · Новинки',source:'SURS',url:url,page:1,
total_pages:Math.ceil(list.length/20),results:list.slice(0,20)});
}
if(feed)return deliver(streamFeedRows(feed,'all','new'));
streamFeedFallback(slug,'all','new',owner,deliver);
});
}

var STREAM_HOME_PREFIX='surs_stream_home/',STREAM_WORLD_PREFIX='surs_stream_world/';
function streamHomeService(url){
var m=/^surs_stream_home\/(\d+)$/.exec(String(url||''));
return m?globalStreaming.concat(russianStreaming).find(function(s){return s.id===Number(m[1]);}):null;
}
function streamServiceName(service){
var slug=STREAM_FEED_SLUGS[service.id];
return slug?STREAM_FEED_NAMES[slug]:service.title;
}
function streamWorldRoute(id,media,lane){return STREAM_WORLD_PREFIX+id+'/'+media+'/'+lane;}
function streamWorldTitle(service,media,lane){
return streamServiceName(service)+' · '+(media==='all'?STREAM_FEED_SECTIONS[lane]:STREAM_FEED_MEDIA[media]+' · '+STREAM_FEED_SECTIONS[lane]);
}
function streamWorldCatalog(params,owner,ok,fail){
var m=/^surs_stream_world\/(\d+)\/(all|movie|tv)\/(new|popular|rating|votes|seasons)$/.exec(String(params.url||''));
var service=m&&globalStreaming.find(function(s){return s.id===Number(m[1]);});
if(!service||m[3]==='seasons'&&m[2]!=='tv')return typeof fail==='function'&&fail();
var media=m[2],lane=m[3],page=Math.max(1,Math.floor(Number(params.page)||1)),types=media==='all'?['movie','tv']:[media];
var remaining=types.length,items=[],pages=0,total=0,ended=false,networkUsed=false;
var seen=Object.create(null),proxy=adaptiveShelfOwner('stream_world_catalog',owner);
var timer=setTimeout(finish,8500);
function finish(){
if(ended)return;ended=true;clearTimeout(timer);
var field=lane==='rating'?'vote_average':lane==='votes'?'vote_count':'popularity';
items.sort(function(a,b){
if(lane==='new'||lane==='seasons'){
var da=lane==='seasons'?a.stream_season_date:a.release_date||a.first_air_date;
var db=lane==='seasons'?b.stream_season_date:b.release_date||b.first_air_date;
return String(db||'').localeCompare(String(da||''))||(lane==='new'?(Number(b.vote_count)||0)-(Number(a.vote_count)||0):0);
}
return (Number(b[field])||0)-(Number(a[field])||0);
});
ok({source:'SURS',url:params.url,title:streamWorldTitle(service,media,lane)+(networkUsed?' · включая оригиналы сети':''),
page:page,total_pages:Math.min(500,pages),total_results:total,results:items,
stream_network_fallback:networkUsed});
}
function add(c,type,network){
if(!c||!c.id)return;
var key=type+':'+c.id;if(seen[key])return;seen[key]=true;
var copy=Object.assign({},c,{source:'tmdb',type:type,media_type:type,stream_sources:[network?'tmdb_network':'tmdb_provider']});

if(type==='tv'){copy.original_name=copy.original_name||copy.name||copy.title;copy.name=copy.name||copy.title;}
else if(copy.original_name)delete copy.original_name;
items.push(copy);
}
types.forEach(function(type){
var settled=false,retried=false;
function done(){if(settled||ended)return;settled=true;if(--remaining===0)finish();}
function seasonDetails(list,network){
var dates=streamingDate(45),queue=list.slice(0,12),active=0,processed=0;
if(!queue.length)return done();
function pump(){
if(ended||settled)return;
while(active<3&&queue.length){
(function(card){
active++;var returned=false;
var watchdog=setTimeout(function(){receive(null);},2200);
function receive(data){
if(returned||ended||settled)return;returned=true;clearTimeout(watchdog);active--;processed++;
var seasons=data&&Array.isArray(data.seasons)?data.seasons:[];
var recent=seasons.filter(function(s){return Number(s.season_number)>=2&&s.air_date>=dates.start&&s.air_date<=dates.end;}).sort(function(a,b){return b.air_date.localeCompare(a.air_date);})[0];
if(recent&&Number(data.id)===Number(card.id)){
add(Object.assign({},card,{stream_season_date:recent.air_date,stream_season:recent.season_number}),type,network);
}
if(!queue.length&&!active)done();else pump();
}
try{owner.get('tv/'+card.id,{},receive,function(){receive(null);},{life:720});}catch(e){receive(null);}
})(queue.shift());
}
}
pump();
}
function query(provider){
if(ended||settled)return;
var network=!provider;
if(network&&type==='movie')return done();
var url='discover/'+type+'?'+(provider?'with_watch_providers='+provider.provider_id+'&watch_region=US&with_watch_monetization_types=flatrate|free|ads':'with_networks='+service.id);
var field=type==='movie'?'primary_release_date':'first_air_date';
if(lane==='new'){
var d=streamingDate(STREAMING_CATALOG_NEW_DAYS);
url+='&sort_by='+field+'.desc&'+field+'.gte='+d.start+'&'+field+'.lte='+d.end;
}else if(lane==='seasons'){
var d2=streamingDate(45);
url+='&sort_by=popularity.desc&air_date.gte='+d2.start+'&air_date.lte='+d2.end;
}else url+='&sort_by='+(lane==='rating'?'vote_average.desc&vote_count.gte=15':lane==='votes'?'vote_count.desc&vote_count.gte=30':'popularity.desc&vote_count.gte=10');
if(type==='movie')url+='&with_runtime.gte=40';
var answered=false;
function receive(data){
if(answered||ended||settled)return;answered=true;
var valid=data&&Array.isArray(data.results),list=valid?data.results:[];
if(!list.length&&provider&&type==='tv'&&!retried&&page===1){retried=true;return query(null);}
if(network&&list.length)networkUsed=true;
if(valid){pages=Math.max(pages,Number(data.total_pages)||1);total+=Number(data.total_results)||list.length;}
if(lane==='seasons')return seasonDetails(list,network);
list.forEach(function(c){
if(lane==='new'){
var date=c&&(c.release_date||c.first_air_date);
if(date&&(date<d.start||date>d.end))return;
}
if(type==='movie'&&Number(c&&c.runtime)>0&&Number(c.runtime)<40)return;
add(c,type,network);
});
done();
}
try{proxy.get(url,{page:page},receive,function(){receive(null);});}catch(e){receive(null);}
}
streamingResolveProvider(service,type,function(provider){query(provider);});
});
}
function streamShowcaseLoaders(service,owner){
var slug=STREAM_FEED_SLUGS[service.id],archive=slug==='more',tvOnly=slug==='tnt'||archive;
var specs=[['all','new','Новинки'],['all','popular','Популярное'],['all','rating','По рейтингу'],
['all','votes','Самые оцениваемые'],['tv','seasons','Новые сезоны'],['movie','popular','Фильмы'],['tv','popular','Сериалы']];
return specs.filter(function(spec){
return !(archive&&(spec[1]==='new'||spec[1]==='seasons'))&&!(tvOnly&&spec[0]==='movie');
}).map(function(spec){
var media=tvOnly?'tv':spec[0],lane=spec[1],label=spec[2];
var url=slug?streamFeedRoute(slug,media,lane):streamWorldRoute(service.id,media,lane);
var loader=function(callback){
function receive(data){
if(!data||!Array.isArray(data.results))return callback({results:[]});

var suffix=data.stream_network_fallback?' · оригиналы сети также':'';
var result=Object.assign({},data,{title:label+suffix,source:'SURS',url:url,page:1,results:data.results.slice(0,20)});
callback(result);
}
if(slug){
streamFeedLoad(slug,owner,function(feed){
if(feed){
var list=streamFeedRows(feed,media,lane);
return receive({results:list,total_pages:Math.ceil(list.length/20),total_results:list.length});
}
streamFeedFallback(slug,media,lane,owner,function(list){receive({results:list,total_pages:Math.ceil(list.length/20)});});
});
}else streamWorldCatalog({url:url,page:1},owner,receive,function(){callback({results:[]});});
};
loader.__sursId='stream_showcase_'+service.id+'_'+media+'_'+lane;
loader.__sursTimeout=10000;
return loader;
});
}
function streamRegion(service){
return russianStreaming.some(function(s){return s.id===service.id;})?'RUS':'NEW';
}
function streamSwitcherScope(params){
var service=streamHomeService(params&&params.url);
if(service)return streamRegion(service);
if(params&&params.source==='SURS'&&['RUS','NEW'].indexOf(params.surs_stream_scope)!==-1)return params.surs_stream_scope;
return params&&params.source==='SURS RUS'?'RUS':params&&params.source==='SURS NEW'?'NEW':'';
}
function openStreamSelection(service,scope){
var active=sursActive(),record=sursReadLoad(active);
var url=service?STREAM_HOME_PREFIX+service.id:'';
var title=service?streamServiceName(service):shelfScopeTitle(scope);
if(active&&active.component==='main'&&streamSwitcherScope(active)===scope){
if(String(active.url||'')===url)return;
if(record&&typeof record.switchView==='function'&&record.switchView(service,scope))return;


if(Lampa.Activity.replace){
Lampa.Activity.replace({url:url,title:title,component:'main',source:service?active.source:sursModeSource(scope),page:1},true);
return;
}
}
Lampa.Activity.push({url:url,title:title,component:'main',source:service?'SURS':sursModeSource(scope),page:1});
}
function openStreamingService(service) {
if(!service||!streamHomeService(STREAM_HOME_PREFIX+service.id))return;
openStreamSelection(service,streamRegion(service));
}
function makeStreamingSelector(scope,params,pinned){
return function(callback){
var services=scope==='RUS'?russianStreaming:globalStreaming;
var selected=streamHomeService(params&&params.url);
var choices=pinned?[{id:0,title:'Все'}].concat(services):services;
var results=choices.map(function(s){
function choose(){
if(s.id===0)openStreamSelection(null,scope);
else openStreamingService(s);
}
return {source:'custom',title:s.title,params:{
createInstance:function(item_data){return createCardMaker(item_data,'Card');},
emit:{
onCreate:function(){
var $h=$(this.html);
$h.addClass('streaming-card--button-compact');
$h.attr('data-streaming-title',s.title);
$h.attr('data-surs-stream-id',String(s.id));
if(pinned){
var isSelected=selected?selected.id===s.id:s.id===0;
$h.attr('data-surs-stream-selected',String(isSelected));
$h.attr('aria-pressed',String(isSelected));
}
$h.on('click',function(e){
if(e&&e.stopPropagation)e.stopPropagation();
choose();
});
var imgElement=$h.find('.card__img');
var container=$('<div class="streaming-card__svg-icon"></div>');
if(s.id===0)container.html('<div style="color:#fff;font-size:1.1em;font-weight:700;text-align:center;">Все</div>');
else getLogoUrl(s.id,s.title,function(logo){
if(logo)container.html('<img src="'+logo+'" style="width:100%;height:100%;object-fit:contain;">');
else container.html('<div style="color:#fff;font-size:1.1em;font-weight:700;text-align:center;">'+s.title+'</div>');
});
imgElement.replaceWith(container);
},
onlyEnter:choose
}
}};
});
callback({results:results,title:scope==='RUS'?'Российские стриминги':'Мировые стриминги',
params:{items:{view:20,mapping:'line'},sursPinned:pinned?'stream_selector':null}});
};
}


function openGenre(genre) {
var hasMovie = movieGenres.some(function(g) { return g.id === genre.id; });
var hasTv = tvGenres.some(function(g) { return g.id === genre.id; });

var typeChoices = [];
if (hasMovie) typeChoices.push({ title: Lampa.Lang.translate('menu_movies'), value: 'movie' });
if (hasTv) typeChoices.push({ title: Lampa.Lang.translate('menu_tv'), value: 'tv' });

var title = Lampa.Lang.translate(genre.title) || genre.title;

if (typeChoices.length === 1) {
showGenreSortMenu(genre, typeChoices[0].value, title);
return;
}

Lampa.Select.show({
title: title,
items: typeChoices.map(function(tc) {
return {
title: tc.title,
action: function() { showGenreSortMenu(genre, tc.value, title + ' · ' + tc.title); }
};
}),
onSelect: function(i) { i.action(); },
onBack: function() { Lampa.Controller.toggle('content'); }
});
}

function showGenreSortMenu(genre, type, fullTitle) {
var sorts = [
{ title: 'Популярное', sort: 'popularity.desc', extra: '&vote_count.gte=20' },
{ title: 'Новинки', sort: type === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc', extra: '&vote_count.gte=5' },
{ title: 'Высокий рейтинг', sort: 'vote_average.desc', extra: '&vote_count.gte=100' }
];

Lampa.Select.show({
title: fullTitle,
items: sorts.map(function(s) {
return {
title: s.title,
action: function() {
Lampa.Activity.push({
url: 'discover/' + type + '?with_genres=' + genre.id + '&sort_by=' + s.sort + s.extra,
title: fullTitle + ' · ' + s.title,
component: 'category_full',
card_type: 'true',
page: 1
});
}
};
}),
onSelect: function(i) { i.action(); },
onBack: function() { Lampa.Controller.toggle('content'); }
});
}




var STORAGE_SHELVES_KEY = 'surs_fixed_shelves_v2';

var SURS_BASE_SHELVES = [
{ id: 'nav_buttons', title: 'Панель кнопок SURS (Главная, Закладки, Новинки)', cat: 'surs', def: true, desc: 'Навигационная строка SURS' },
{ id: 'kp_new_8', title: 'Новинки США · КП 7,5+', cat: 'surs', def: false, desc: 'Фильмы и сериалы США по рейтингу Кинопоиска 7,5+ (текущий и предыдущий год); требуется источник KP' },
{ id: 'us_new_8', title: 'Новинки США 8+', cat: 'surs', def: false, desc: 'Игровые новинки США: рейтинг от 8,0, подтверждённый числом голосов' },
{ id: 'hot_us_new', title: 'Горячие новинки США', cat: 'surs', def: true, desc: 'Подборка свежих американских фильмов и сериалов по качеству, трендам и реальным премьерам' },
{ id: 'hot_docs_new', title: 'Горячие документальные новинки', cat: 'surs', def: true, desc: 'Документальные фильмы и сериалы мира: свежесть, интерес и качество' },
{ id: 'streaming_russian', title: 'Российские стриминги (Иконки)', cat: 'surs', def: true, desc: 'Быстрый переход к сервисам РФ' },
{ id: 'streaming_global', title: 'Мировые стриминги (Иконки)', cat: 'surs', def: true, desc: 'Быстрый переход к мировым сервисам' },
{ id: 'genres_icons', title: 'Быстрый выбор жанров (Иконки)', cat: 'surs', def: true, desc: 'Комедии, боевики, драма и др.' },
{ id: 'trend_movies', title: 'В тренде: Фильмы недели', cat: 'surs', def: true, desc: 'Популярное кино по версии TMDB' },
{ id: 'trend_tv', title: 'В тренде: Сериалы недели', cat: 'surs', def: true, desc: 'Популярные сериалы по версии TMDB' },
{ id: 'upcoming_episodes', title: 'Расписание новых серий (Выходят скоро)', cat: 'surs', def: true, desc: 'График релизов TimeTable' },
{ id: 'new_movies', title: 'Новинки мирового кино', cat: 'surs', def: true, desc: 'Свежие мировые премьеры' },
{ id: 'new_tv', title: 'Новинки зарубежных сериалов', cat: 'surs', def: true, desc: 'Свежие зарубежные сериалы' },
{ id: 'rus_movies', title: 'Российские фильмы (Новинки)', cat: 'surs', def: true, desc: 'Свежее российское кино' },
{ id: 'rus_tv', title: 'Российские сериалы (Новинки)', cat: 'surs', def: true, desc: 'Свежие российские сериалы' },
{ id: 'stream_kinopoisk', title: 'Кинопоиск (Популярное)', cat: 'streaming', def: true, desc: 'Релизы Кинопоиска' },
{ id: 'stream_premier', title: 'Premier (Популярное)', cat: 'streaming', def: true, desc: 'Релизы Premier' },
{ id: 'stream_start', title: 'Start (Популярное)', cat: 'streaming', def: false, desc: 'Релизы Start' },
{ id: 'stream_ivi', title: 'Иви (Популярное)', cat: 'streaming', def: false, desc: 'Релизы Иви' },
{ id: 'stream_okko', title: 'Okko (Популярное)', cat: 'streaming', def: false, desc: 'Релизы Okko' },
{ id: 'stream_kion', title: 'KION (Популярное)', cat: 'streaming', def: false, desc: 'Релизы Kion' },
{ id: 'stream_wink', title: 'Wink (Популярное)', cat: 'streaming', def: false, desc: 'Релизы Wink' },
{ id: 'stream_netflix', title: 'Netflix (Популярное)', cat: 'streaming', def: true, desc: 'Релизы Netflix' },
{ id: 'stream_apple', title: 'Apple TV+ (Популярное)', cat: 'streaming', def: true, desc: 'Релизы Apple TV+' },
{ id: 'stream_disney', title: 'Disney+ (Популярное)', cat: 'streaming', def: false, desc: 'Релизы Disney+' },
{ id: 'stream_hbo', title: 'Max / HBO (Популярное)', cat: 'streaming', def: false, desc: 'Релизы Max (HBO)' },
{ id: 'stream_amazon', title: 'Amazon Prime (Популярное)', cat: 'streaming', def: false, desc: 'Релизы Amazon' },
{ id: 'turkish_tv', title: 'Турецкие сериалы', cat: 'regional', def: true, desc: 'Популярные сериалы Турции' },
{ id: 'korean_tv', title: 'Корейские дорамы', cat: 'regional', def: true, desc: 'Популярные дорамы Кореи' },
{ id: 'anime', title: 'Популярное Аниме', cat: 'regional', def: false, desc: 'Топ японской анимации' },
{ id: 'genre_comedy', title: 'Комедии (Популярные)', cat: 'genre', def: true, desc: 'Лучшие комедии' },
{ id: 'genre_action', title: 'Боевики (Популярные)', cat: 'genre', def: true, desc: 'Экшн и приключения' },
{ id: 'genre_scifi', title: 'Фантастика (Популярное)', cat: 'genre', def: true, desc: 'Научная фантастика и космос' },
{ id: 'genre_thriller', title: 'Триллеры и детективы', cat: 'genre', def: false, desc: 'Саспенс и расследования' },
{ id: 'genre_horror', title: 'Фильмы ужасов', cat: 'genre', def: false, desc: 'Хорроры и мистика' },
{ id: 'genre_drama', title: 'Драмы', cat: 'genre', def: false, desc: 'Глубокие драматические сюжеты' },
{ id: 'genre_family', title: 'Семейное кино и мультфильмы', cat: 'genre', def: false, desc: 'Для просмотра всей семьей' },
{ id: 'period_90s', title: 'Классика 90-х годов', cat: 'period', def: true, desc: 'Золотая эпоха кино 90-х' },
{ id: 'period_00s', title: 'Лучшие фильмы 2000-х', cat: 'period', def: true, desc: 'Культовые хиты 2000-2009' },
{ id: 'period_10s', title: 'Хиты 2010-х годов', cat: 'period', def: false, desc: 'Популярное кино 2010-2019' }
];

var LAMPA_CORE_SHELVES = [
{ id: 'core_continue', title: 'Продолжить просмотр (Все)', cat: 'core', def: true, desc: 'Lampa Timeline / Недосмотренное' },
{ id: 'core_continue_tv', title: 'Продолжить просмотр: Сериалы', cat: 'core', def: false, desc: 'Lampa Недосмотренные сериалы' },
{ id: 'core_continue_movie', title: 'Продолжить просмотр: Фильмы', cat: 'core', def: false, desc: 'Lampa Недосмотренные фильмы' },
{ id: 'core_bookmarks', title: 'Мои закладки', cat: 'core', def: false, desc: 'Lampa Избранное' },
{ id: 'core_history', title: 'История просмотров', cat: 'core', def: false, desc: 'Lampa История' },
{ id: 'core_timetable', title: 'Расписание новых серий (Lampa)', cat: 'core', def: false, desc: 'Lampa TimeTable' },
{ id: 'core_now_playing', title: 'TMDB: Сейчас в кинотеатрах', cat: 'core', def: false, desc: 'Свежий кинопрокат' },
{ id: 'core_top_rated_movies', title: 'TMDB: Топ рейтинга (Фильмы)', cat: 'core', def: false, desc: 'Высокие зрительские оценки' },
{ id: 'core_top_rated_tv', title: 'TMDB: Топ рейтинга (Сериалы)', cat: 'core', def: false, desc: 'Культовые сериалы с топ-оценками' },
{ id: 'core_cartoons', title: 'Семейные мультфильмы (Топ)', cat: 'core', def: false, desc: 'Анимация и семейные ленты' }
];

function getAllAvailableShelves() {
loadDiscoveredFromStorage();
var map = {};
var list = [];

function add(item) {
if (!item || !item.id) return;
if (!map[item.id]) {
map[item.id] = true;
list.push(item);
}
}

SURS_BASE_SHELVES.forEach(add);
LAMPA_CORE_SHELVES.forEach(add);

for (var k in window.SURS_EXTERNAL_SHELVES) {
add(window.SURS_EXTERNAL_SHELVES[k]);
}

return list;
}

function getShelfCategory(id) {
var all = getAllAvailableShelves();
for (var i = 0; i < all.length; i++) {
if (all[i].id === id) return all[i].cat || 'surs';
}
if (id.indexOf('core_') === 0) return 'core';
if (id.indexOf('trakt_') === 0) return 'trakt';
if (id.indexOf('ext_') === 0) return 'plugin';
if (id.indexOf('cr_') === 0) return 'plugin';
return 'surs';
}

function getShelfDesc(id) {
var all = getAllAvailableShelves();
for (var i = 0; i < all.length; i++) {
if (all[i].id === id) return all[i].desc || '';
}
return '';
}

function getBadgeHtml(cat) {
if (cat === 'core') return '<span class="surs-sm-badge surs-sm-badge--core">Lampa</span>';
if (cat === 'plugin') return '<span class="surs-sm-badge surs-sm-badge--plugin">Плагин</span>';
if (cat === 'trakt') return '<span class="surs-sm-badge surs-sm-badge--trakt">Trakt</span>';
if (cat === 'streaming') return '<span class="surs-sm-badge surs-sm-badge--surs">Стриминг</span>';
if (cat === 'genre') return '<span class="surs-sm-badge surs-sm-badge--surs">Жанр</span>';
if (cat === 'regional') return '<span class="surs-sm-badge surs-sm-badge--surs">Регион</span>';
if (cat === 'period') return '<span class="surs-sm-badge surs-sm-badge--surs">Эпоха</span>';
return '<span class="surs-sm-badge surs-sm-badge--surs">SURS</span>';
}

function getBadgePrefix(cat) {
if (cat === 'core') return '[Lampa]';
if (cat === 'plugin') return '[Плагин]';
if (cat === 'trakt') return '[Trakt]';
if (cat === 'streaming') return '[Стриминг]';
if (cat === 'genre') return '[Жанр]';
return '[SURS]';
}

function runAutoDiscovery(notifyUser) {
loadDiscoveredFromStorage();
var beforeCount = Object.keys(window.SURS_EXTERNAL_SHELVES).length;







try {
var traktToken = (typeof Lampa !== 'undefined' && Lampa.Storage) ?
(Lampa.Storage.get('trakt_token') || Lampa.Storage.get('trakt')) : null;
var hasTraktObj = (typeof Lampa !== 'undefined' && typeof Lampa.Trakt !== 'undefined') ||
(typeof window !== 'undefined' && typeof window.TraktTV !== 'undefined');
if (traktToken || hasTraktObj) {
registerDiscoveredShelf({
id: 'trakt_continue',
title: 'Trakt: Смотреть дальше',
cat: 'trakt',
desc: 'Недосмотренные фильмы и сериалы Trakt.tv',
def: false
});
registerDiscoveredShelf({
id: 'trakt_watchlist',
title: 'Trakt: Хочу посмотреть',
cat: 'trakt',
desc: 'Ваш список к просмотру (Watchlist) из Trakt',
def: false
});
registerDiscoveredShelf({
id: 'trakt_recommendations',
title: 'Trakt: Рекомендации',
cat: 'trakt',
desc: 'Персональные рекомендации Trakt',
def: false
});
registerDiscoveredShelf({
id: 'trakt_trending',
title: 'Trakt: В тренде',
cat: 'trakt',
desc: 'Тренды кино и сериалов Trakt',
def: false
});
}
} catch(e) {}

saveDiscoveredToStorage();

var all = getAllAvailableShelves();
var afterCount = Object.keys(window.SURS_EXTERNAL_SHELVES).length;
var diff = afterCount - beforeCount;

if (notifyUser && typeof Lampa !== 'undefined' && Lampa.Noty) {
var msg = 'Ресерч завершён: доступно ' + all.length + ' полок';
if (diff > 0) msg += ' (найдено новых: ' + diff + ')';
Lampa.Noty.show(msg);
}

return {
total: all.length,
discovered: afterCount,
newCount: diff
};
}





function getDefaultShelvesList() {
return [
{ id: 'nav_buttons', title: 'Панель кнопок SURS (Главная, Закладки, Новинки)', enabled: true, cat: 'surs' },
{ id: 'hot_us_new', title: 'Горячие новинки США', enabled: true, cat: 'surs' },
{ id: 'kp_new_8', title: 'Новинки США · КП 7,5+', enabled: false, cat: 'surs' },
{ id: 'us_new_8', title: 'Новинки США 8+', enabled: false, cat: 'surs' },
{ id: 'core_continue', title: 'Продолжить просмотр (Все)', enabled: true, cat: 'core' },
{ id: 'new_movies', title: 'Новинки мирового кино', enabled: false, cat: 'surs' },
{ id: 'new_tv', title: 'Новинки зарубежных сериалов', enabled: false, cat: 'surs' },
{ id: 'trend_movies', title: 'В тренде: Фильмы недели', enabled: true, cat: 'surs' },
{ id: 'trend_tv', title: 'В тренде: Сериалы недели', enabled: true, cat: 'surs' },
{ id: 'hot_docs_new', title: 'Горячие документальные новинки', enabled: true, cat: 'surs' },
{ id: 'period_10s', title: 'Хиты 2010-х годов', enabled: true, cat: 'period' },
{ id: 'period_00s', title: 'Лучшие фильмы 2000-х', enabled: true, cat: 'period' },
{ id: 'period_90s', title: 'Классика 90-х годов', enabled: true, cat: 'period' },
{ id: 'genres_icons', title: 'Быстрый выбор жанров (Иконки)', enabled: true, cat: 'surs' },
{ id: 'streaming_global', title: 'Мировые стриминги (Иконки)', enabled: true, cat: 'surs' },
{ id: 'streaming_russian', title: 'Российские стриминги (Иконки)', enabled: true, cat: 'surs' },
{ id: 'upcoming_episodes', title: 'Расписание новых серий (Выходят скоро)', enabled: false, cat: 'surs' },
{ id: 'rus_movies', title: 'Российские фильмы (Новинки)', enabled: false, cat: 'surs' },
{ id: 'rus_tv', title: 'Российские сериалы (Новинки)', enabled: false, cat: 'surs' },
{ id: 'stream_kinopoisk', title: 'Кинопоиск (Популярное)', enabled: false, cat: 'streaming' },
{ id: 'stream_premier', title: 'Premier (Популярное)', enabled: false, cat: 'streaming' },
{ id: 'stream_netflix', title: 'Netflix (Популярное)', enabled: false, cat: 'streaming' },
{ id: 'stream_apple', title: 'Apple TV+ (Популярное)', enabled: false, cat: 'streaming' },
{ id: 'turkish_tv', title: 'Турецкие сериалы', enabled: false, cat: 'regional' },
{ id: 'korean_tv', title: 'Корейские дорамы', enabled: false, cat: 'regional' },
{ id: 'genre_comedy', title: 'Комедии (Популярные)', enabled: false, cat: 'genre' },
{ id: 'genre_action', title: 'Боевики (Популярные)', enabled: false, cat: 'genre' },
{ id: 'genre_scifi', title: 'Фантастика (Популярное)', enabled: false, cat: 'genre' }
];
}



var SURS_SECTION_PROFILES = {
NEW: {
key: 'surs_shelves_world_v1',
title: 'Новинки Мир',
source: 'SURS NEW',
defaults: ['nav_buttons', 'streaming_global', 'new_movies', 'new_tv', 'trend_movies', 'trend_tv'],
enabled: ['nav_buttons', 'streaming_global', 'new_movies', 'new_tv', 'trend_movies', 'trend_tv']
},
RUS: {
key: 'surs_shelves_russia_v1',
title: 'Новинки Россия',
source: 'SURS RUS',
defaults: ['nav_buttons', 'streaming_russian', 'rus_movies', 'rus_tv',
'stream_kinopoisk', 'stream_premier', 'stream_start'],
enabled: ['nav_buttons', 'streaming_russian', 'rus_movies', 'rus_tv']
}
};

function normalizeShelfScope(scope) {
return scope === 'NEW' || scope === 'RUS' ? scope : 'MAIN';
}

function shelfScopeTitle(scope) {
return normalizeShelfScope(scope) === 'MAIN' ? 'Главная' :
SURS_SECTION_PROFILES[scope].title;
}

function activeShelfScope() {
try {
var activity = Lampa.Activity && Lampa.Activity.active && Lampa.Activity.active();
var source = activity && activity.source;
if (source === 'SURS NEW') return 'NEW';
if (source === 'SURS RUS') return 'RUS';
} catch(e) {}
return 'MAIN';
}

function getDefaultSectionShelves(scope) {
var name = normalizeShelfScope(scope), config = SURS_SECTION_PROFILES[name];
if (!config) return getDefaultShelvesList();
var catalog = getAllAvailableShelves();
var known = {};
catalog.forEach(function(shelf) { if (shelf && shelf.id) known[shelf.id] = shelf; });
return config.defaults.map(function(id) {
var item = known[id] || { id: id, title: id, cat: 'surs' };
return {
id: id, title: item.title, cat: item.cat,
desc: item.desc, enabled: config.enabled.indexOf(id) !== -1
};
});
}

function executeBulletproofReset(scope) {


var name = normalizeShelfScope(scope);
var cleanDefaults = getDefaultSectionShelves(name);
if (!saveShelves(cleanDefaults, name)) return null;
if (name === 'MAIN') Lampa.Storage.set('surs_plugins_default_off_v2', 'true');
return cleanDefaults;
}

function refreshSursHome(scope) {
setTimeout(function() {
try {
var name = normalizeShelfScope(scope);
var profile = SURS_SECTION_PROFILES[name];
var activity = {
title: shelfScopeTitle(name), component: 'main',
source: profile ? profile.source : 'SURS', page: 1
};
if (Lampa.Activity && typeof Lampa.Activity.replace === 'function') {
Lampa.Activity.replace(activity, true);
} else if (Lampa.Activity && typeof Lampa.Activity.push === 'function') {
Lampa.Activity.push(activity);
}
} catch(err) {
console.error('[SURS] Ошибка обновления главного экрана после сброса:', err);
}
}, 80);
}



function migrateLegacyFactoryOrder(saved) {
if (!Array.isArray(saved) || saved.length !== 22) return saved;
var legacyIds = [
'nav_buttons', 'core_continue', 'streaming_russian', 'streaming_global',
'genres_icons', 'trend_movies', 'trend_tv', 'upcoming_episodes',
'new_movies', 'new_tv', 'rus_movies', 'rus_tv',
'stream_kinopoisk', 'stream_premier', 'stream_netflix', 'stream_apple',
'turkish_tv', 'korean_tv', 'genre_comedy', 'genre_action',
'genre_scifi', 'period_00s'
];
var lastFactoryIds = [
'nav_buttons', 'core_continue', 'new_movies', 'new_tv',
'trend_movies', 'trend_tv', 'upcoming_episodes', 'rus_movies',
'rus_tv', 'genres_icons', 'streaming_russian', 'streaming_global',
'stream_kinopoisk', 'stream_premier', 'stream_netflix', 'stream_apple',
'turkish_tv', 'korean_tv', 'genre_comedy', 'genre_action',
'genre_scifi', 'period_00s'
];
var originalFactory = saved.every(function(item, index) {
return item && item.id === legacyIds[index] && item.enabled === true;
});
var lastFactory = saved.every(function(item, index) {
return item && item.id === lastFactoryIds[index] && item.enabled === (index < 12);
});
if (!originalFactory && !lastFactory) return saved;
var defaults = getDefaultShelvesList();
return saveShelves(defaults) ? defaults : saved;
}

function getSavedShelves(scope) {
var name = normalizeShelfScope(scope);
var profile = SURS_SECTION_PROFILES[name];
var saved = null;
try {
saved = Lampa.Storage.get(profile ? profile.key : STORAGE_SHELVES_KEY, null);
if (!profile) saved = migrateLegacyFactoryOrder(saved);
} catch(e) {}

if (Array.isArray(saved)) {
var seen = {};
var unique = [];
var hadSmart = !profile && saved.some(function(item) {
return item && item.id === 'smart_us_new';
});
saved.forEach(function(s) {
if (s && s.id && !seen[s.id] && (!isAnonymousShelf(s) || s.enabled)) {
seen[s.id] = true;

if (!profile && s.id === 'smart_us_new') return;

unique.push(!profile && s.id === 'kp_new_8' ?
Object.assign({}, s, {title: 'Новинки США · КП 7,5+'}) : s);
}
});



if (!unique.length) {
if (profile) return getDefaultSectionShelves(name);
var fallback = hadSmart ? getDefaultShelvesList().slice(0, 2) :
[getDefaultShelvesList()[0]];
if (hadSmart) saveShelves(fallback, 'MAIN');
return fallback;
}


if (!profile && seen.nav_buttons && !seen.hot_us_new &&
!Lampa.Storage.get('surs_hot_default_v402', false)) {
var navIndex = unique.findIndex(function(x) { return x.id === 'nav_buttons'; });
unique.splice(navIndex + 1, 0, {
id: 'hot_us_new', title: 'Горячие новинки США',
enabled: true, cat: 'surs'
});
}



var addedDocs = false;
if (!profile && seen.trend_tv && !seen.hot_docs_new &&
!Lampa.Storage.get('surs_docs_default_v426', false)) {
var trendIndex = unique.findIndex(function(x) { return x.id === 'trend_tv'; });
unique.splice(trendIndex + 1, 0, {id:'hot_docs_new',title:'Горячие документальные новинки',enabled:true,cat:'surs'});
addedDocs = true;
}


var changed90 = false;
if (!profile && !Lampa.Storage.get('surs_90s_default_v429', false)) {
var idx00 = unique.findIndex(function(x) { return x.id === 'period_00s'; });
var idxGenres = unique.findIndex(function(x) { return x.id === 'genres_icons'; });
var idx90 = unique.findIndex(function(x) { return x.id === 'period_90s'; });
if (idx00 >= 0 && idxGenres > idx00 &&
(idx90 < 0 || (unique[idx90].enabled && idx90 !== idx00 + 1))) {
var classic90 = idx90 < 0 ?
{id:'period_90s',title:'Классика 90-х годов',enabled:true,cat:'period'} :
unique.splice(idx90, 1)[0];
idx00 = unique.findIndex(function(x) { return x.id === 'period_00s'; });
unique.splice(idx00 + 1, 0, classic90);
changed90 = true;
}
}
if (hadSmart || addedDocs || changed90) saveShelves(unique, 'MAIN');
return unique;
}

return getDefaultSectionShelves(name);
}

function saveShelves(list, scope) {
var profile = SURS_SECTION_PROFILES[normalizeShelfScope(scope)];
var key = profile ? profile.key : STORAGE_SHELVES_KEY;
try {
if (!Array.isArray(list)) throw new Error('Invalid shelf list');
var saveError = null;


Lampa.Storage.set(key, list, false, function(err) {
saveError = err || new Error('Storage error');
});
if (saveError) throw saveError;
var stored = Lampa.Storage.get(key, null);
if (JSON.stringify(stored) !== JSON.stringify(list))
throw new Error('Storage read-back mismatch');

if (!profile) {
Lampa.Storage.set('surs_hot_default_v402', true);
Lampa.Storage.set('surs_docs_default_v426', true);
Lampa.Storage.set('surs_90s_default_v429', true);
}
return true;
} catch(err) {
console.error('[SURS] Ошибка сохранения полок:', key, err);
if (Lampa.Noty && typeof Lampa.Noty.show === 'function') {
Lampa.Noty.show('Не удалось сохранить полки. Изменения остались в редакторе.');
}
return false;
}
}






var SURS_PREVIEW_CACHE_PREFIX = 'surs_preview_cache_v1_';
var SURS_PREVIEW_CACHE_MAX_AGE = 24 * 60 * 60 * 1000;
function readSursPreviewCache(id) {
try {
var stored = Lampa.Storage.get(SURS_PREVIEW_CACHE_PREFIX + id, null);
if (!stored || !Array.isArray(stored.results) || !stored.results.length) return null;
var age = Date.now() - Number(stored.saved_at);
if (!isFinite(age) || age < 0 || age > SURS_PREVIEW_CACHE_MAX_AGE) return null;
return {
age: age, results: stored.results,
total_pages: Number(stored.total_pages) || 1
};
} catch(e) { return null; }
}
function saveSursPreviewCache(id, result) {
if (!result || !Array.isArray(result.results) || !result.results.length) return;
try {
Lampa.Storage.set(SURS_PREVIEW_CACHE_PREFIX + id, {
saved_at: Date.now(),
total_pages: Number(result.total_pages) || 1,
results: result.results.slice(0, 60)
});
} catch(e) {}
}



var HOT_US_ID='hot_us_new',HOT_US_TITLE='Горячие новинки США';
var HOT_US_CATALOG_URL='surs_hot_us_new';
var HOT_US_URL='https://raw.githubusercontent.com/Alexgood321/lampa-plugins/main/data/hot-discovery.json';


var HOT_CACHE_KEY='surs_hot_json_v12',HOT_OLD_CACHE_KEY='surs_hot_json_v11',
HOT_OLDER_CACHE_KEY='surs_hot_json_v10',
HOT_OLDER2_CACHE_KEY='surs_hot_json_v9',
HOT_OLDER3_CACHE_KEY='surs_hot_json_v8',
HOT_OLDER4_CACHE_KEY='surs_hot_json_v7',
HOT_OLDEST_CACHE_KEY='surs_hot_json_v6',HOT_MAX_AGE=7*86400000;
var hotRequesting=false,hotCallbacks=[],hotLastTry=0;
function hotValid(feed){
if(!feed||feed.schema!==1||!Array.isArray(feed.items)||
feed.items.length<(feed.algorithm==='hot-discovery-6.0'?1:12)||feed.items.length>40)return false;
var age=Date.now()-Date.parse(feed.generated_at||'');
if(!isFinite(age)||age<0||age>HOT_MAX_AGE)return false;
var seen={};
return feed.items.every(function(c){
var key=c.type+':'+c.id;
if(seen[key]||!c.id||!['movie','tv'].includes(c.type)||
!c.poster_path||!String(c.poster_path).startsWith('/')||
c.source!=='tmdb'||!isFinite(Number(c.surs_hot_score)))
return false;
seen[key]=true;return true;
});
}
function hotReadCached(){
try{
var f=Lampa.Storage.get(HOT_CACHE_KEY,null);
return hotValid(f)?f:null;
}catch(e){return null;}
}


function hotReadLegacyCached(){
try{
var recent=Lampa.Storage.get(HOT_OLD_CACHE_KEY,null),
older=Lampa.Storage.get(HOT_OLDER_CACHE_KEY,null),
older2=Lampa.Storage.get(HOT_OLDER2_CACHE_KEY,null),
older3=Lampa.Storage.get(HOT_OLDER3_CACHE_KEY,null),
older4=Lampa.Storage.get(HOT_OLDER4_CACHE_KEY,null),
oldest=Lampa.Storage.get(HOT_OLDEST_CACHE_KEY,null);
return hotValid(recent)?recent:
hotValid(older)?older:hotValid(older2)?older2:
hotValid(older3)?older3:hotValid(older4)?older4:
hotValid(oldest)?oldest:null;
}catch(e){return null;}
}
function hotRow(feed){
return {title:HOT_US_TITLE,source:'SURS',url:HOT_US_CATALOG_URL,page:1,
total_pages:Math.ceil(feed.items.length/20),
results:feed.items.slice(0,40),
params:{items:{view:20,mapping:'line'}}};
}

function sursMirrorFeed(owner,url,valid,old,done){
var started=Date.now(),finished=false,index=0,serial=0,perTimer=null,errors=[];
var cdn=url.replace('https://raw.githubusercontent.com/Alexgood321/lampa-plugins/main/',
'https://cdn.jsdelivr.net/gh/Alexgood321/lampa-plugins@main/');
var routes=[url,cdn],timer=setTimeout(function(){finish(null,'timeout','none');},3500);
function finish(data,error,route){
if(finished)return;finished=true;serial++;clearTimeout(timer);clearTimeout(perTimer);
done(data,error,{route:route,duration_ms:Date.now()-started,errors:errors});
}
function request(){
if(finished)return;
if(index>=routes.length||Date.now()-started>=3500)return finish(null,'network_error','none');
var ticket=++serial,settled=false,route=index===0?'raw':'cdn';
function retry(reason){
if(finished||settled||ticket!==serial)return;
settled=true;clearTimeout(perTimer);errors.push(route+':'+reason);index++;request();
}
perTimer=setTimeout(function(){retry('timeout');},Math.min(1700,Math.max(1,3500-(Date.now()-started))));
try{
var network=index===0&&owner&&owner.network&&typeof owner.network.silent==='function'?owner.network:new Lampa.Reguest();
if(!network||typeof network.silent!=='function')return retry('network_unavailable');
network.silent(routes[index]+'?v='+Math.floor(Date.now()/3600000),function(json){
if(finished||settled||ticket!==serial)return;
try{if(typeof json==='string')json=JSON.parse(json);}catch(e){json=null;}
if(!valid(json))return retry('invalid_feed');
if(old&&Date.parse(json.generated_at)<Date.parse(old.generated_at))return retry('older_feed');
settled=true;finish(json,null,route);
},function(){retry('request_failed');});
}catch(e){retry('network_error');}
}
request();
}
function hotLoad(owner,done){
var old=hotReadCached();
if(old){done(old);if(Date.now()-hotLastTry<3*3600000)return;}
if(hotRequesting){if(!old)hotCallbacks.push(done);return;}
if(!old&&Date.now()-hotLastTry<30000)return done(hotReadLegacyCached());
hotRequesting=true;hotLastTry=Date.now();
if(!old)hotCallbacks.push(done);
function finish(feed,error,delivery){
hotRequesting=false;
if(hotValid(feed)){
try{Lampa.Storage.set(HOT_CACHE_KEY,feed);}catch(e){}
window.SURS_PERFORMANCE.hot_us={
status:'ready',generated_at:feed.generated_at,
algorithm:feed.algorithm||'unknown',
source:feed.sources||{},diagnostics:feed.diagnostics||{},
top10:feed.items.slice(0,10).map(function(c){
return {title:c.title||c.name,score:c.surs_hot_score,
quality:c.surs_hot_quality,heat:c.surs_hot_heat,
release:c.surs_hot_premiere_date,kind:c.surs_hot_premiere_kind};
})
};
}else{
var fallback=old||hotReadLegacyCached();
feed=fallback;
window.SURS_PERFORMANCE.hot_us={
status:fallback?'cached':'unavailable',
algorithm:fallback?fallback.algorithm||'unknown':'unknown',
error:error||'invalid_feed',
generated_at:fallback?fallback.generated_at:null,
diagnostics:fallback?fallback.diagnostics||{}:{}
};
}
window.SURS_PERFORMANCE.hot_us.delivery=delivery;
hotCallbacks.splice(0).forEach(function(fn){try{fn(feed);}catch(e){}});
}
sursMirrorFeed(owner,HOT_US_URL,hotValid,old,finish);
}
function hotPreview(owner,params,callback){
hotLoad(owner,function(feed){callback(feed?hotRow(feed):{results:[]});});
}
function hotCatalog(page,owner,params,ok,fail){
params=params||{};
var session=params._sursHotSession;
function publish(feed){
var list=session||feed&&Array.isArray(feed.items)&&feed.items;
if(!list||!list.length)return typeof fail==='function'&&fail();
if(!session){
session=list.slice(0,40);params._sursHotSession=session;
}
var slice=session.slice((page-1)*20,page*20);
if(!slice.length)return typeof fail==='function'&&fail();
ok({title:HOT_US_TITLE,url:HOT_US_CATALOG_URL,source:'SURS',
page:page,total_pages:Math.ceil(session.length/20),results:slice});
}
if(session)return publish(null);
hotLoad(owner,publish);
}


var DOCS_TITLE='Горячие документальные новинки', DOCS_URL='surs_hot_docs_new';
var DOCS_CACHE='surs_hot_docs_json_v3', DOCS_FEED='https://raw.githubusercontent.com/Alexgood321/lampa-plugins/main/data/hot-docs.json';
var docsBusy=false, docsWaiters=[], docsLastTry=0;
function docsValid(feed) {
if (!feed || feed.algorithm!=='hot-docs-1.0' || !hotValid(Object.assign({},feed,{algorithm:'hot-discovery-6.0'}))) return false;
return feed.items.every(function(c) {
return Array.isArray(c.genre_ids) && c.genre_ids.indexOf(99)!==-1 &&
!c.genre_ids.some(function(g){return [16,10763,10764,10766,10767].indexOf(g)!==-1;});
});
}
function docsCache() {
try {
var f=Lampa.Storage.get(DOCS_CACHE,null);
return docsValid(f)?f:null;
}catch(e){return null;}
}
function docsLoad(owner,done) {
var old=docsCache();
if(old){done(old);if(Date.now()-docsLastTry<3*3600000)return;}
if(docsBusy){if(!old)docsWaiters.push(done);return;}
if(!old&&Date.now()-docsLastTry<30000)return done(null);
docsBusy=true;docsLastTry=Date.now();if(!old)docsWaiters.push(done);
function finish(feed,error,delivery){
docsBusy=false;
var fresh=docsValid(feed);
if(docsValid(feed)){
try{Lampa.Storage.set(DOCS_CACHE,feed);}catch(e){}
}else {
feed=old;
if(!feed)try{var previous=Lampa.Storage.get('surs_hot_docs_json_v2',null);if(!docsValid(previous))previous=Lampa.Storage.get('surs_hot_docs_json_v1',null);if(docsValid(previous))feed=previous;}catch(e){}
}
window.SURS_PERFORMANCE.hot_docs={status:fresh?'ready':feed?'cached':'unavailable',generated_at:feed&&feed.generated_at||null,delivery:delivery,diagnostics:feed&&feed.diagnostics||{},error:error};
docsWaiters.splice(0).forEach(function(fn){try{fn(feed);}catch(e){}});
}
sursMirrorFeed(owner,DOCS_FEED,docsValid,old,finish);
}
function docsPreview(owner,callback) {
docsLoad(owner,function(feed){
callback(feed?{title:DOCS_TITLE,source:'SURS',url:DOCS_URL,page:1,
total_pages:Math.ceil(feed.items.length/20),results:feed.items.slice(0,40),
params:{items:{view:20,mapping:'line'}}}:{results:[]});
});
}
function docsCatalog(owner,params,ok,fail) {
var page=Number(params.page)||1;
function publish(feed){
var list=params._sursDocsSession||feed&&feed.items;
if(!list||!list.length||page<1||Math.floor(page)!==page)return typeof fail==='function'&&fail();
if(!params._sursDocsSession)params._sursDocsSession=list.slice(0,40);
var results=params._sursDocsSession.slice((page-1)*20,page*20);
if(!results.length)return typeof fail==='function'&&fail();
ok({title:DOCS_TITLE,source:'SURS',url:DOCS_URL,page:page,
total_pages:Math.ceil(params._sursDocsSession.length/20),results:results});
}
if(params._sursDocsSession)return publish(null);
docsLoad(owner,publish);
}

function openHotDiagnostics(){
if(!Lampa.Select||!Lampa.Select.show)return;
var current=window.SURS_PERFORMANCE.hot_us||{},
cached=hotReadCached()||hotReadLegacyCached(),
d=current.diagnostics||cached&&cached.diagnostics||{},
algorithm=current.algorithm||cached&&cached.algorithm||'неизвестен',
rejects=d.rejections||{};
var status=current.status||(cached?'кэш':'не загружен');
var kinds=d.selected_by_kind||{},tracks=d.selected_by_track||{},
cover=d.rating_coverage||{},demand=d.external_demand||{},
w=d.weights_with_growth||{},noGrowth=d.weights_without_growth||{};
var items=[
{title:'Алгоритм: '+algorithm+' · '+status},
{title:'Модель: '+(d.ranking_model||'нет данных')},
{title:'Внешний спрос: '+(demand.available?'Кинопоиск ТОП':'нет данных')},
{title:'Совпадений в подборке: '+(demand.selected_matching||0)+
' · также в трендах TMDB: '+(demand.selected_cross_confirmed||0)},
{title:'Источник спроса: '+(demand.source||'нет данных')},
{title:'Обновление спроса: '+(demand.refreshed_at||'нет данных')},
{title:'Веса с ростом: интерес '+(w.attention||0)+
'% · качество '+(w.quality||0)+'% · свежесть '+
(w.freshness||0)+'% · рост '+(w.growth||0)+'%'},
{title:'Веса без роста: интерес '+(noGrowth.attention||0)+
'% · качество '+(noGrowth.quality||0)+'% · свежесть '+
(noGrowth.freshness||0)+'%'},
{title:'Рейтинги в подборке: TMDB '+(cover.tmdb||0)+
' · IMDb '+(cover.imdb||0)+' · КП '+(cover.kinopoisk||0)},
{title:'Три рейтинга: '+(cover.triple||0)+
' · согласованы '+(cover.triple_agreement||0)+
' · согласованы два '+(cover.double_agreement||0)},
{title:'Рост подтверждён за 3+ дней: '+
(cover.growth_confirmed||0)+' из '+(d.selected||0)},
{title:'Состав: фильмы '+(kinds.movie||0)+
' · новые сериалы '+(kinds.new_tv||0)+
' · новые сезоны '+(kinds.returning_tv||0)},
{title:'Сезонов в топ-10: '+(d.returning_top10||0)+
' · топ-20: '+(d.returning_top20||0)},
{title:'Резонансных с неоднозначной оценкой: '+(tracks.breakout||0)},
{title:'JSON: '+(current.generated_at||cached&&cached.generated_at||'пока нет')},
{title:'Качество от '+(d.quality_floor==null?'нет данных':d.quality_floor)+
' · голосов от '+(d.min_votes==null?'нет данных':d.min_votes)},
{title:'Приоритет: до '+(d.primary_window_days||60)+' дней'},
{title:'По срокам: 0–60 '+((d.selected_by_recency||{})['0-60']||0)+
' · 61–120 '+((d.selected_by_recency||{})['61-120']||0)+
' · 121–365 '+((d.selected_by_recency||{})['121-365']||0)+
' · 366+ '+((d.selected_by_recency||{})['366+']||0)},
{title:'Отсеяно: качество '+(rejects.quality_below_floor||0)+
' · голоса '+(rejects.insufficient_votes||0)+
' · сезон '+((rejects.season_not_verified||0)+
(rejects.season_rating_unconfirmed||0))},
{title:'TMDB запросов: '+(d.tmdb_calls||0)+' · ошибок '+(d.tmdb_failures||0)},
{title:'MDBList запросов: '+(d.mdblist_calls||0)+' · ошибок '+(d.mdblist_failures||0)},
{title:'Кинопоиск запросов: '+(d.kp_calls||0)+
' · сопоставлено '+(d.kp_matched||0)+
' · ошибок '+(d.kp_failures||0)},
{title:'Запросов к топу КП: '+(d.kp_popularity_calls||0)+
' · ошибок '+(d.kp_popularity_failures||0)+
' · совпадений '+(d.kp_popularity_matched||0)},
{title:'Кандидатов: '+(d.discovered||0)+' · США '+(d.us_verified||0)+
' · выбрано '+(d.selected||0)},
{title:'Перспективных с предварительной оценкой: '+(d.provisional||0)},
{title:'История роста доступна: '+(d.measured_growth||0)+' карточкам'},
{title:'Статус API: '+(current.error||'нет ошибок')},
{title:'Основная подборка американских новинок'}
];
if(cached)cached.items.slice(0,10).forEach(function(c){
items.push({title:'#'+c.surs_hot_rank+' '+(c.title||c.name)+
' · Hot '+c.surs_hot_score+' · премьера '+c.surs_hot_premiere_date});
});
Lampa.Select.show({title:'SURS Hot Discovery · диагностика',
items:items,onSelect:function(){}});
}

var US8_CATALOG_URL = 'surs_us_new_8';
var US8_TYPES = [
{ id: 'movie', date: 'primary_release_date', sort: 'release_date.desc',
votes: 300, weight: 400, blocked: '16,99,10770' },
{ id: 'tv', date: 'first_air_date', sort: 'first_air_date.desc',
votes: 150, weight: 200, blocked: '16,99,10763,10764,10766,10767' }
];
function us8Dates() {
var now = new Date();
var end = now.toISOString().slice(0, 10);
now.setFullYear(now.getFullYear() - 1);
return { start: now.toISOString().slice(0, 10), end: end };
}
function us8Query(type, dates, page) {
return 'discover/' + type.id +
'?with_origin_country=US&with_original_language=en' +
'&include_adult=false&without_genres=' + type.blocked +
'&vote_average.gte=8&vote_count.gte=' + type.votes +
'&' + type.date + '.gte=' + dates.start +
'&' + type.date + '.lte=' + dates.end +
'&sort_by=' + type.sort + '&page=' + page;
}
function us8CardDate(card) {
return card.release_date || card.first_air_date || '';
}


function us8WeightedRating(item, type) {
var votes = Number(item.vote_count) || 0;
var rating = Number(item.vote_average) || 0;
return (votes * rating + type.weight * 7) / (votes + type.weight);
}
function us8Compare(a, b) {
var da = us8CardDate(a), db = us8CardDate(b);
if (da !== db) return da > db ? -1 : 1;
if (a.surs_weighted_score !== b.surs_weighted_score)
return b.surs_weighted_score - a.surs_weighted_score;
return Number(b.vote_count) - Number(a.vote_count);
}
function us8Collect(json, type, dates, seen, cards) {
if (!json || !Array.isArray(json.results)) return;
var blocked = type.blocked.split(',');
json.results.forEach(function(item) {
if (!item || !item.id || !item.poster_path ||
!item.overview || !String(item.overview).trim() ||
item.original_language !== 'en' || item.adult === true ||
Number(item.vote_average) < 8 || Number(item.vote_count) < type.votes) return;
var weightedScore = us8WeightedRating(item, type);
if (weightedScore < 7.5) return;
var date = type.id === 'tv' ? item.first_air_date : item.release_date;
if (!date || date < dates.start || date > dates.end) return;
if (type.id === 'tv' && (!Array.isArray(item.origin_country) ||
item.origin_country.indexOf('US') < 0)) return;
if (Array.isArray(item.genre_ids) && item.genre_ids.some(function(id) {
return blocked.indexOf(String(id)) >= 0;
})) return;
var key = type.id + ':' + item.id;
if (seen[key]) return;
seen[key] = true;
item.source = 'tmdb';
item.type = type.id;
item.media_type = type.id;
item.surs_weighted_score = weightedScore;
cards.push(item);
});
}
function us8RequestParams(params) {
var copy = Object.assign({}, params || {});
delete copy.page;
delete copy.url;
delete copy.source;
delete copy._sursUS8Session;
return copy;
}
function us8CatalogSession(owner, params) {
var dates = us8Dates();
var requestParams = us8RequestParams(params);
var seen = {}, cards = [], queue = [], working = false;
var states = US8_TYPES.map(function(type) {
return { type: type, next: 1, total: 0, boundary: null, exhausted: false };
});
function run() {
if (working || !queue.length) return;
working = true;
var req = queue.shift(), page = req.page, target = page * 20;
var settled = false;
var deadline = setTimeout(complete, 8500);
function complete() {
if (settled) return;
settled = true;
clearTimeout(deadline);
cards.sort(us8Compare);
var results = cards.slice((page - 1) * 20, target);
var morePossible = states.some(function(st) { return !st.exhausted; });
var totalPages = Math.max(1, Math.ceil(cards.length / 20));
if (morePossible) {
var rawPages = states.reduce(function(n, st) {
return n + (st.total || Math.max(2, st.next));
}, 0);
totalPages = Math.max(totalPages, page + 1,
Math.min(100, rawPages));
}

if (results.length) {
req.ok({
title: 'Новинки США 8+', url: US8_CATALOG_URL,
source: 'SURS', page: page, total_pages: totalPages,
results: results
});
} else if (req.fail) req.fail();
working = false;
run();
}
function next() {
if (settled) return;
cards.sort(us8Compare);
var cutoff = cards[target - 1] ? us8CardDate(cards[target - 1]) : null;
var needs = states.filter(function(st) {
return !st.exhausted &&
(!cutoff || !st.boundary || st.boundary >= cutoff);
});
if (!needs.length) return complete();
var pending = needs.length;
needs.forEach(function(st) {
var rawPage = st.next++;
var responded = false;
function receive(json) {
if (responded) return;
responded = true;
if (!settled) {
var raw = json && Array.isArray(json.results) ? json.results : [];
if (json && typeof json.total_pages === 'number')
st.total = Math.min(500, Math.max(1, json.total_pages));
st.boundary = raw.length ? us8CardDate(raw[raw.length - 1]) : '';
us8Collect(json, st.type, dates, seen, cards);
if (!raw.length || (st.total && rawPage >= st.total) ||
((!json || typeof json.total_pages !== 'number') && raw.length < 20))
st.exhausted = true;
}
if (--pending === 0) next();
}
try {
owner.get(us8Query(st.type, dates, rawPage), requestParams,
receive, function() { receive(null); });
} catch(e) { receive(null); }
});
}
next();
}
return {
load: function(page, ok, fail) {
var number = Math.max(1, Math.min(500, Number(page) || 1));
queue.push({ page: number, ok: ok, fail: fail });
run();
}
};
}







var KP8_SOURCE_URL = 'https://cdn.jsdelivr.net/gh/nb557/plugins@cde2cf057e6634df43553fe8deeaef5030f95945/kp_source.js';
var KP8_CATALOG_URL = 'surs_kp_new_8';


var KP8_MIN_RATING = 7.5;
var KP8_PREVIEW_TARGET = 20;
var KP8_PREVIEW_PAGES_PER_TYPE = 10;
var KP8_PREVIEW_BATCH_PAGES = 2;

var KP8_PREVIEW_CACHE_KEY = 'kp_new_8_rating75_v1';

var KP8_CATALOG_PAGES_PER_YEAR = 5;
var KP8_TYPES = [
{ id: 'movie', sourceType: 'FILM', votes: 300 },
{ id: 'tv', sourceType: 'TV_SERIES', votes: 150 },
{ id: 'tv', sourceType: 'MINI_SERIES', votes: 150 }
];


var KP8_US_COUNTRY_ID = 1;

function kp8Years() {
var year = new Date().getFullYear();
return { from: year - 1, to: year };
}

var kp8DependencyStatus = 'idle';
var kp8DependencyFailedAt = 0;
var kp8DependencyWaiters = [];
var kp8DependencyError = '';
function kp8RegisteredSource() {
var source = Lampa.Api && Lampa.Api.sources && Lampa.Api.sources.KP;
return source && typeof source.list === 'function' ? source : null;
}
function kp8LoadDependency(done) {
var source = kp8RegisteredSource();
if (source) {
kp8DependencyStatus = 'ready';
done(source);
return;
}
if (typeof document === 'undefined' || !document.head ||
typeof document.createElement !== 'function') {
kp8DependencyError = 'no_document';
done(null);
return;
}
kp8DependencyWaiters.push(done);
if (kp8DependencyStatus === 'loading') return;
if (kp8DependencyStatus === 'failed') {

if(Date.now()-kp8DependencyFailedAt<15*60000){
var failedWaiters=kp8DependencyWaiters.splice(0);
failedWaiters.forEach(function(fn){try{fn(null);}catch(e){}});
return;
}
kp8DependencyStatus='idle';
}

kp8DependencyStatus = 'loading';
kp8DependencyError = '';
var settled = false, script = null;
var timer = setTimeout(function() { finish(null, 'load_timeout'); }, 6500);
function finish(found, error) {
if (settled) return;
settled = true;
clearTimeout(timer);
kp8DependencyStatus = found ? 'ready' : 'failed';
kp8DependencyFailedAt=found?0:Date.now();
kp8DependencyError = found ? '' : (error || 'not_registered');
window.SURS_PERFORMANCE.kp8_dependency = {
status: kp8DependencyStatus,
error: kp8DependencyError,
url: KP8_SOURCE_URL
};
if (script) {
script.onload = null;
script.onerror = null;
}
var callbacks = kp8DependencyWaiters.splice(0);
callbacks.forEach(function(fn) {
try { fn(found); } catch(e) {
console.warn('[SURS] KP dependency callback failed:', e);
}
});
}
function waitForRegistration() {
if (settled) return;
var registered = kp8RegisteredSource();
if (registered) return finish(registered, null);

setTimeout(waitForRegistration, 150);
}
try {
script = document.createElement('script');
script.async = true;
script.src = KP8_SOURCE_URL;
script.onload = waitForRegistration;
script.onerror = function() { finish(null, 'script_download_failed'); };
document.head.appendChild(script);
} catch(e) {
finish(null, 'script_injection_failed');
}
}
function kp8FindSource(done) {
kp8LoadDependency(function(source) {
done(source ? { source: source, country: KP8_US_COUNTRY_ID } : null);
});
}
function kp8PreloadEnabledSource() {
try {
if (getSavedShelves('MAIN').some(function(item) {
return item.id === 'kp_new_8' && item.enabled;
})) kp8LoadDependency(function() {});
} catch(e) {}
}

function kp8Notice(reason, message) {
if (!message || window.__SURS_KP_LAST_NOTICE === reason) return;
window.__SURS_KP_LAST_NOTICE = reason;
try {
if (Lampa.Noty && typeof Lampa.Noty.show === 'function') Lampa.Noty.show(message);
} catch(e) {}
}

function kp8Query(type, country, years) {
return 'api/v2.2/films?order=YEAR&countries=' + encodeURIComponent(country) +
'&ratingFrom=' + KP8_MIN_RATING + '&ratingTo=10&yearFrom=' + years.from +
'&yearTo=' + years.to + '&type=' + type.sourceType;
}

function kp8Fetch(type, page, ready, onFinish, years) {
var responded = false;
var timeout = setTimeout(function() { finish(null, 'timeout'); }, 11000);
function finish(data, reason) {
if (responded) return;
responded = true;
clearTimeout(timeout);
onFinish(data, reason || '');
}
try {
ready.source.list({
url: 'filter',
filter_url: kp8Query(type, ready.country, years || kp8Years()),
page: page
}, function(json) { finish(json, null); },
function() { finish(null, 'request_failed'); });
} catch(e) { finish(null, 'exception'); }
}

function kp8Date(card) {
var date = card.release_date || card.first_air_date || '';
return String(date).slice(0, 10);
}
function kp8Compare(a, b) {
var dateA = kp8Date(a), dateB = kp8Date(b);
if (dateA !== dateB) return dateA > dateB ? -1 : 1;
if (a.kp_rating !== b.kp_rating) return b.kp_rating - a.kp_rating;
return (Number(b.vote_count) || 0) - (Number(a.vote_count) || 0);
}
function kp8Collect(json, type, seen, result) {
if (!json || !Array.isArray(json.results)) return;
var years = kp8Years();
json.results.forEach(function(card) {
if (!card || !card.id || card.adult === true ||
card.type !== type.id || !isFinite(Number(card.kp_rating)) ||
Number(card.kp_rating) < KP8_MIN_RATING ||
(Number(card.vote_count) > 0 && Number(card.vote_count) < type.votes)) return;
var year = Number(kp8Date(card).slice(0, 4));
if (!year || year < years.from || year > years.to) return;
var genres = Array.isArray(card.genres) ? card.genres : [];
if (genres.some(function(g) {
return /аниме|мультфильм|анимац|короткометраж|документальн|реалити|ток.шоу|телешоу|для взрослых/i.test(g.name || '');
})) return;
var countries = Array.isArray(card.production_countries) ? card.production_countries : [];
if (countries.length && !countries.some(function(c) { return c.name === 'США'; })) return;
var key = String(card.id);
if (seen[key]) return;
seen[key] = true;
card.kp_rating = Number(card.kp_rating);
card.source = 'KP';
result.push(card);
});
}

function kp8Preview(callback) {
var cachedPreview = readSursPreviewCache(KP8_PREVIEW_CACHE_KEY);
var metrics = {
source: 'loading', status: 'loading', pages_requested: 0,
pages_completed: 0, pages_failed: 0, raw_candidates: 0,
matched: 0, timeout: false, failed_reason: '',
stop_reason: '', max_pages_per_type: KP8_PREVIEW_PAGES_PER_TYPE,
target: KP8_PREVIEW_TARGET, cache_hit: !!cachedPreview,
pages_movie: 0, pages_series: 0, pages_mini_series: 0
};
window.SURS_PERFORMANCE.kp8_preview = metrics;
if (cachedPreview) {
callback({
title: 'Новинки США · КП 7,5+', url: KP8_CATALOG_URL,
source: 'SURS', page: 1,
total_pages: cachedPreview.total_pages,
results: cachedPreview.results,
params: { items: { view: 20, mapping: 'line' } }
});
metrics.source = 'cache';
metrics.status = 'cached';
if (cachedPreview.age < 4 * 60 * 60 * 1000) {
metrics.matched = cachedPreview.results.length;
metrics.stop_reason = 'cache';
return;
}
}
kp8FindSource(function(ready) {
if (!ready) {
metrics.source = 'missing';
metrics.status = 'missing_source';
metrics.failed_reason = kp8DependencyError || 'source_not_registered';
metrics.dependency_status = kp8DependencyStatus;
kp8Notice('missing_source', 'КП 7,5+: не удалось загрузить источник Кинопоиска (' + metrics.failed_reason + ').');
if (!cachedPreview) callback({ results: [] });
return;
}
metrics.source = 'KP';
var seen = {}, cards = [], finished = false, round = 0;
var states = KP8_TYPES.map(function(type, index) {
return { type: type, next: 1, last: KP8_PREVIEW_PAGES_PER_TYPE,
metric: index === 0 ? 'pages_movie' :
(index === 1 ? 'pages_series' : 'pages_mini_series') };
});


var deadline = setTimeout(function() {
metrics.timeout = true;
metrics.stop_reason = 'timeout';
deliver();
}, 6900);

function deliver() {
if (finished) return;
finished = true;
clearTimeout(deadline);
cards.sort(kp8Compare);
metrics.matched = cards.length;
if (cards.length) {
metrics.status = 'ready';
window.__SURS_KP_LAST_NOTICE = '';
} else if (metrics.pages_failed === metrics.pages_requested && metrics.pages_requested) {
metrics.status = 'api_error';
kp8Notice('api_error', 'КП 7,5+: источник KP не отвечает. Проверьте его работу в Lampa.');
} else if (metrics.timeout && metrics.pages_failed) {
metrics.status = 'timeout';
kp8Notice('timeout', 'КП 7,5+: превышено время ожидания ответа источника KP.');
} else if (metrics.raw_candidates) {
metrics.status = 'filtered';
kp8Notice('filtered', 'КП 7,5+: API ответил, но по фильтрам США и рейтингу 8+ подходящих новинок нет.');
} else {
metrics.status = 'empty_api';
kp8Notice('empty_api', 'КП 7,5+: источник вернул пустую подборку. Проверьте фильтры и доступность API.');
}
var result = {
title: 'Новинки США · КП 7,5+', url: KP8_CATALOG_URL,
source: 'SURS', page: 1, total_pages: cards.length ? 2 : 1,
results: cards.slice(0, 60),
params: { items: { view: 20, mapping: 'line' } }
};
saveSursPreviewCache(KP8_PREVIEW_CACHE_KEY, result);
if (!cachedPreview) callback(result);
}

function nextBatch() {
if (finished) return;
if (round > 0 && cards.length >= KP8_PREVIEW_TARGET) {
metrics.stop_reason = 'target';
return deliver();
}
var jobs = [];


var batchPages = round === 0 ? 1 : KP8_PREVIEW_BATCH_PAGES;
states.forEach(function(state) {
for (var n = 0; n < batchPages &&
state.next <= state.last; n++) {
jobs.push({ state: state, page: state.next++ });
}
});
if (!jobs.length) {
metrics.stop_reason = 'exhausted';
return deliver();
}
round++;
var pending = jobs.length;
jobs.forEach(function(job) {
metrics.pages_requested++;
kp8Fetch(job.state.type, job.page, ready, function(json, failure) {
if (finished) return;
metrics.pages_completed++;
metrics[job.state.metric]++;
if (!json || !Array.isArray(json.results)) {
metrics.pages_failed++;
if (failure) metrics.failed_reason = failure;
job.state.last = Math.min(job.state.last, job.page);
} else {
metrics.raw_candidates += json.results.length;
kp8Collect(json, job.state.type, seen, cards);
if (typeof json.total_pages === 'number' &&
isFinite(json.total_pages)) {
job.state.last = Math.min(job.state.last,
Math.max(1, Math.floor(json.total_pages)));
} else if (json.results.length < 20) {
job.state.last = Math.min(job.state.last, job.page);
}
if (!json.results.length)
job.state.last = Math.min(job.state.last, job.page);
}
if (--pending === 0) nextBatch();
});
});
}
nextBatch();
});
}

function kp8CatalogSession() {


var ready = null, queued = [], working = false;
var seen = {}, cards = [], ordered = [], orderedIds = {};
var range = kp8Years(), states = [];
[range.to, range.from].forEach(function(year) {
KP8_TYPES.forEach(function(type) {
states.push({
type: type, year: year, next: 1,
total: KP8_CATALOG_PAGES_PER_YEAR, exhausted: false
});
});
});
var metrics = { pages_requested: 0, pages_completed: 0,
matched: 0, failed: 0, timeout: false };
window.SURS_PERFORMANCE.kp8_catalog = metrics;

function run() {
if (working || !queued.length) return;
working = true;
var job = queued.shift(), page = job.page, completed = false;
var deadline = setTimeout(function() {
metrics.timeout = true;
finish();
}, 14500);
function freeze() {
cards.sort(kp8Compare);
cards.forEach(function(card) {
if (!orderedIds[card.id]) {
orderedIds[card.id] = true;
ordered.push(card);
}
});
metrics.matched = ordered.length;
}
function finish() {
if (completed) return;
completed = true;
clearTimeout(deadline);
freeze();
var more = states.some(function(st) {
return !st.exhausted && st.next <= st.total;
});
var pages = Math.max(1, Math.ceil(ordered.length / 20));
if (more && ordered.length >= page * 20)
pages = Math.max(pages, page + 1);
var results = ordered.slice((page - 1) * 20, page * 20);
if (results.length) {
job.ok({ title: 'Новинки США · КП 7,5+',
url: KP8_CATALOG_URL, source: 'SURS',
page: page, total_pages: pages, results: results });
} else if (job.fail) job.fail();
working = false;
run();
}
function next() {
if (completed) return;

if (cards.length >= page * 20) return finish();
var todo = states.filter(function(st) {
return !st.exhausted && st.next <= st.total;
});
if (!todo.length) return finish();
var pending = todo.length;
todo.forEach(function(st) {
var n = st.next++;
metrics.pages_requested++;
kp8Fetch(st.type, n, ready, function(json) {
if (completed) return;
metrics.pages_completed++;
if (!json || !Array.isArray(json.results)) {
st.exhausted = true;
metrics.failed++;
} else {
var pages = Number(json.total_pages);
if (isFinite(pages) && pages > 0)
st.total = Math.min(st.total, Math.floor(pages));
if (n >= st.total || !json.results.length)
st.exhausted = true;
kp8Collect(json, st.type, seen, cards);
}
if (--pending === 0) next();
}, { from: st.year, to: st.year });
});
}
if (ready) next();
else kp8FindSource(function(found) {
if (completed) return;
ready = found;
if (!ready) return finish();
next();
});
}
return {
load: function(page, ok, fail) {
queued.push({ page: Math.max(1, Number(page) || 1),
ok: ok, fail: fail });
run();
}
};
}

function filterCyrillic(items) {
var stored = Lampa.Storage.get('cirillic');
if (stored === '0') return items;
return (items || []).filter(function (it) {
var str = (it.title || it.name || '') + ' ' + (it.overview || '');
return /[а-яА-ЯёЁїЇіІєЄґҐ]/.test(str);
});
}

function prepareResults(json, title) {
if (!json || !Array.isArray(json.results)) return { results: [] };
if (Lampa.Utils && Lampa.Utils.addSource) {
json = Lampa.Utils.addSource(json, 'tmdb');
}
json.results = filterCyrillic(json.results);
if (title) json.title = title;
return json;
}

function createCardMaker(data, type) {
return Lampa.Maker.make(type, data, function (module) {
return module.only('Card', 'Callback');
});
}


function resolveExternalPayload(value, callback) {
var delivered = false;
function finish(data) {
if (delivered) return;
delivered = true;
callback(data);
}
if (value && typeof value.then === 'function') {
try {
value.then(function(data) { resolveExternalPayload(data, finish); }, function() {
finish({ results: [] });
});
} catch(e) {
console.warn('[SURS] Ошибка Promise сторонней полки:', e);
finish({ results: [] });
}
return;
}
if (typeof value === 'function') {
try { value(function(data) { resolveExternalPayload(data, finish); }); }
catch(e) { console.warn('[SURS] Ошибка функции ContentRow:', e); finish({ results: [] }); }
return;
}
if (Array.isArray(value)) {
var asRows = value.some(function(entry) {
return typeof entry === 'function' || (entry && Array.isArray(entry.results));
});
if (!asRows) {
finish({ results: value.filter(function(card) { return card && typeof card === 'object'; }) });
return;
}
if (!value.length) { finish({ results: [] }); return; }
var rows = new Array(value.length);
var pending = value.length;
value.forEach(function(entry, index) {
var completed = false;
resolveExternalPayload(entry, function(row) {
if (completed) return;
completed = true;
rows[index] = row && Array.isArray(row.results) ? row : { results: [] };
if (--pending === 0) {
var merged = { results: [] };
rows.forEach(function(part) {
if (!merged.title && part.title) merged.title = part.title;
merged.results = merged.results.concat(part.results);
});
finish(merged);
}
});
});
return;
}
if (value && Array.isArray(value.results)) { finish(value); return; }
finish({ results: [] });
}

function shelfTimeout(id) {
if (id === 'us_new_8') return 8500;
if (id === 'hot_us_new' || id === 'hot_docs_new') return 4500;
if (/^stream_(kinopoisk|premier|start|ivi|okko|kion|wink)$/.test(id)||id==='rus_movies'||id==='rus_tv') return 9500;
if (id === 'kp_new_8') return 8000;
if (/^(hdrezka_|ext_hdrezka_)/i.test(id)) return 11000;
if (/^(trakt_|ext_Trakt)/i.test(id)) return 5500;
if (/^ext_/i.test(id)) return 6000;
return 5000;
}



function createAdaptiveShelfCache(clock, defer, storage, watchdog) {
var entries = Object.create(null), pending = Object.create(null), failures = Object.create(null);
var high = [], low = [], running = 0, background = 0, bytes = 0, loaded = false, writing = false;
var MAX_ENTRIES = 80, MAX_BYTES = 750000, MAX_ACTIVE = 4, MAX_PENDING = 160;
var KEY = 'surs_adaptive_pages_v1';
var metrics = {hit:0, stale:0, miss:0, requests:0, joined:0, errors:0, evictions:0, peak:0};
function drop(key) {
if (!entries[key]) return;
bytes -= entries[key].data.length * 2;
delete entries[key];
}
function trim() {
var now = clock();
Object.keys(entries).forEach(function(key) {
if (now < entries[key].at || now - entries[key].at >= entries[key].reserve) drop(key);
});
var keys = Object.keys(entries).sort(function(a,b) { return entries[a].used - entries[b].used; });
while (keys.length > MAX_ENTRIES || bytes > MAX_BYTES) {
drop(keys.shift()); metrics.evictions++;
}
}
function load() {
if (loaded) return;
loaded = true;
try {
var saved = storage.get(KEY, {});
Object.keys(saved || {}).slice(0, MAX_ENTRIES).forEach(function(key) {
var e = saved[key];
if (!e || typeof e.data !== 'string' || typeof e.at !== 'number' ||
typeof e.reserve !== 'number' || e.reserve > 604800000 ||
clock() < e.at || clock() - e.at >= e.reserve ||
e.data.length * 2 > MAX_BYTES) return;
try { if (!Array.isArray(JSON.parse(e.data).results)) return; } catch(err) { return; }
entries[key] = {data:e.data, at:e.at, reserve:e.reserve, used:e.at, retry:0, failures:0};
bytes += e.data.length * 2;
});
} catch(err) {}
trim();
}
function save() {
if (writing) return;
writing = true;
defer(function() {
writing = false;
trim();
var snapshot = {};
Object.keys(entries).forEach(function(key) {
var e = entries[key];
snapshot[key] = {data:e.data, at:e.at, reserve:e.reserve};
});
try { storage.set(KEY, snapshot); } catch(err) {}
}, 250);
}
function deliver(waiter, data) {
try { if (data) waiter.ok(JSON.parse(data)); else if (waiter.fail) waiter.fail(); }
catch(err) {}
}
function pump() {
while (running < MAX_ACTIVE && (high.length || (low.length && background < 2))) {
(function(job) {
running++; if (job.background) background++; metrics.peak = Math.max(metrics.peak, running); metrics.requests++;
var done = false, stopWatch = null;
function finish(json) {
if (done) return;
done = true; if (stopWatch) stopWatch(); running--; if (job.background) background--; delete pending[job.key];
var old = entries[job.key], data = null, valid = json && Array.isArray(json.results);
try { if (valid) data = JSON.stringify(json); } catch(err) {}

if (data && (!old || json.results.length || !JSON.parse(old.data).results.length)) {
delete failures[job.key];
drop(job.key);
if (data.length * 2 <= MAX_BYTES) {
entries[job.key] = {data:data, at:clock(), used:clock(), reserve:job.reserve, failures:0, retry:0};
bytes += data.length * 2; trim(); save();
}
} else {
metrics.errors++;
var previous = failures[job.key], count = previous ? previous.count + 1 : 1;
failures[job.key] = {count:count, retry:clock()+Math.min(300000,15000*Math.pow(2,Math.min(5,count-1)))};
var failedKeys = Object.keys(failures).sort(function(a,b){return failures[a].retry-failures[b].retry;});
while (failedKeys.length > MAX_PENDING) delete failures[failedKeys.shift()];
if (old && clock() - old.at < old.reserve && clock() >= old.at) {
old.failures = (old.failures || 0) + 1;
old.retry = clock() + Math.min(300000, 15000 * Math.pow(2, Math.min(5, old.failures-1)));
data = old.data;
} else if (!valid) data = null;
}
job.waiters.forEach(function(w) { deliver(w, data); });
pump();
}
try {
if (watchdog) stopWatch = watchdog(function(){finish(null);});
job.fetch(function(json){finish(json);}, function(){finish(null);});
}
catch(err) { finish(null); }
})(high.length ? high.shift() : low.shift());
}
}
function get(key, ttl, reserve, fetch, ok, fail) {
load(); trim();
var e = entries[key], age = e ? clock() - e.at : Infinity;
var w = {ok:ok, fail:fail}, stale = e && age < reserve;
if (e && age < ttl) { metrics.hit++; e.used = clock(); return deliver(w, e.data); }
if (stale) { metrics.stale++; e.used = clock(); deliver(w, e.data); }
else metrics.miss++;
if (pending[key]) {
metrics.joined++;
if (!stale) {
if (pending[key].waiters.length >= 64) return deliver(w,null);
pending[key].waiters.push(w);
var index = low.indexOf(pending[key]);
if (index >= 0) { pending[key].background = false; high.push(low.splice(index,1)[0]); }
}
return;
}
if ((failures[key] && failures[key].retry > clock()) || Object.keys(pending).length >= MAX_PENDING) {
if (!stale) deliver(w,null);
return;
}
var job = {key:key, reserve:reserve, fetch:fetch, background:!!stale, waiters:stale ? [] : [w]};
pending[key] = job;
if (stale) { low.push(job); defer(pump,0); }
else { high.push(job); pump(); }
}
return {get:get, metrics:metrics, size:function(){return {entries:Object.keys(entries).length, bytes:bytes, pending:Object.keys(pending).length, running:running};}};
}

var adaptiveShelfCache = null;
function adaptiveShelfPolicy(id) {
if (/^(new_movies|new_tv|rus_movies|rus_tv|core_now_playing)$/.test(id) || /^stream_/.test(id)) return [1,24];
if (/^(trend_movies|trend_tv|turkish_tv|korean_tv|anime)$/.test(id)) return [3,48];
if (/^genre_/.test(id) || id === 'core_cartoons') return [6,72];
if (/^period_/.test(id)) return [24,168];
return null;
}
function adaptiveStable(value) {
if (Array.isArray(value)) return value.map(adaptiveStable);
if (value && typeof value === 'object') {
var out = {};
Object.keys(value).sort().forEach(function(k){out[k]=adaptiveStable(value[k]);});
return out;
}
return value;
}
function adaptiveShelfOwner(id, owner) {
var policy = adaptiveShelfPolicy(id);
if (!policy) return owner;
if (!adaptiveShelfCache) {
adaptiveShelfCache = createAdaptiveShelfCache(function(){return Date.now();}, setTimeout, Lampa.Storage, function(expire){
var timer = setTimeout(expire,12000);
return function(){clearTimeout(timer);};
});
window.SURS_PERFORMANCE.adaptive_cache = {metrics:adaptiveShelfCache.metrics, size:adaptiveShelfCache.size};
}
var proxy = Object.create(owner);
proxy.get = function(url, params, ok, fail) {
var key;
try {
var relevant = {};
['genres','langs','page','query','keywords','watch_region','watch_providers','companies','networks','sort_by','orig_lang','filter'].forEach(function(k) {
if (params && params[k] !== undefined) relevant[k] = params[k];
});
var scope = ['tmdb_lang','tmdb_only_released','cirillic','language','region','tmdb_region','adult','child','tmdb_proxy'].map(function(k){return Lampa.Storage.field(k);});
var profile = (Lampa.Storage.get('account', {}) || {}).profile || {};
scope.push(!!(Lampa.Permit && Lampa.Permit.child_small), !!profile.child, profile.child ? Number(profile.age) || 0 : 0);
key = JSON.stringify(adaptiveStable(['tmdb',id,url,relevant,scope]));
} catch(err) { return owner.get(url,params,ok,fail); }
adaptiveShelfCache.get(key,policy[0]*3600000,policy[1]*3600000,
function(success,error){owner.get(url,params,success,error);},ok,fail);
};
return proxy;
}





var RUS_MOVIE_CATALOG = 'surs_rus_movies_40';
var rusDetailCache = Object.create(null), rusDetailPending = Object.create(null);
var rusDetailQueue = [], rusDetailActive = 0;
function rusCountry(card) {
var countries = Array.isArray(card.production_countries) && card.production_countries.length ?
card.production_countries.map(function(c){return c && c.iso_3166_1;}).filter(Boolean) :
Array.isArray(card.origin_country) ? card.origin_country : [];
return countries.length ? countries.indexOf('RU') !== -1 : null;
}
function rusRuntime(card) {
var n = Number(card && card.runtime);
return isFinite(n) && n > 0 ? n : null;
}
function rusKnownEligible(card) {
var duration = rusRuntime(card);
return !streamIsAnimation(card) && rusCountry(card) !== false && (duration === null || duration >= 40);
}
function rusDetails(owner,id,done) {
var key = String(id), cached = rusDetailCache[key];
if (cached && Date.now()-cached.at < 86400000) return done(cached.data);
if (rusDetailPending[key]) {
if (rusDetailPending[key].callbacks.length < 16) rusDetailPending[key].callbacks.push(done);
else done(null);
return;
}
if (rusDetailQueue.length >= 16) return done(null);
var job = {key:key,owner:owner,callbacks:[done]};
rusDetailPending[key]=job;rusDetailQueue.push(job);
rusPumpDetails();
}
function rusPumpDetails() {
while(rusDetailActive < 4 && rusDetailQueue.length) {
(function(job){
rusDetailActive++;
var settled=false,timer=setTimeout(function(){finish(null);},2000);
function finish(data){
if(settled)return;
settled=true;clearTimeout(timer);rusDetailActive--;delete rusDetailPending[job.key];
if(data && Number(data.id)===Number(job.key)){
rusDetailCache[job.key]={at:Date.now(),data:{runtime:rusRuntime(data),
production_countries:data.production_countries,origin_country:data.origin_country}};
var keys=Object.keys(rusDetailCache);
if(keys.length>128)delete rusDetailCache[keys.sort(function(a,b){return rusDetailCache[a].at-rusDetailCache[b].at;})[0]];
data=rusDetailCache[job.key].data;
}else data=null;
job.callbacks.forEach(function(fn){try{fn(data);}catch(e){}});
rusPumpDetails();
}
try{job.owner.get('movie/'+job.key,{},finish,function(){finish(null);},{life:1440});}
catch(e){finish(null);}
})(rusDetailQueue.shift());
}
}
function rusMovieLoad(owner,params,firstPage,maxPages,callback) {
var rawOwner=owner;owner=adaptiveShelfOwner('rus_movies',owner);
var today=new Date(),end=today.toISOString().slice(0,10);
today.setUTCDate(today.getUTCDate()-120);
var start=today.toISOString().slice(0,10);
var prefix='discover/movie?with_origin_country=RU&without_genres=16&region=RU&with_release_type=4&sort_by=release_date.desc&release_date.gte='+start+
'&release_date.lte='+end;
var known=prefix+'&with_runtime.gte=40&vote_count.gte=1';
var unknown=prefix+'&with_runtime.lte=0&vote_count.gte=1';
var pages={},extra=[],waiting=firstPage===1?2:1,finished=false,expanded=false;
var deadline=setTimeout(finish,4500);
function validDate(card){return !card.release_date || (card.release_date>=start && card.release_date<=end);}
function finish(){
if(finished)return;
finished=true;clearTimeout(deadline);
var base=pages[firstPage],items=[],seen={};
Object.keys(pages).sort(function(a,b){return a-b;}).forEach(function(page){
if(!base)base=pages[page];
pages[page].results.forEach(function(card){
if(!card||card.id==null||seen[card.id]||!validDate(card)||!rusKnownEligible(card))return;
seen[card.id]=true;items.push(card);
});
});
extra.forEach(function(card){if(!seen[card.id]){seen[card.id]=true;items.push(card);}});
items=filterCyrillic(items).sort(function(a,b){return (b.release_date||'').localeCompare(a.release_date||'');});
if(!base&&!items.length)return callback({results:[]});
var data=Object.assign({},base||{total_pages:1},{page:firstPage,results:items.slice(0,maxPages>1?40:24)});
if(Lampa.Utils&&Lampa.Utils.addSource)data=Lampa.Utils.addSource(data,'tmdb');
data.results=data.results.map(function(card){return Object.assign({},card,{source:'tmdb'});});
data.title='Российские фильмы (Новинки)';data.source='SURS';data.url=RUS_MOVIE_CATALOG;
callback(data);
}
function settled(){if(--waiting===0)finish();}
function request(page){
var answered=false;
function receive(json){
if(answered||finished)return;
answered=true;
if(json&&Array.isArray(json.results))pages[page]=json;
if(page===firstPage&&!expanded){
expanded=true;
var count=pages[page]?Math.min(maxPages,Math.max(1,(Number(pages[page].total_pages)||page)-page+1)):maxPages;
waiting+=count-1;
for(var p=page+1;p<page+count;p++)request(p);
}
settled();
}
try{owner.get(known,Object.assign({},params,{page:page}),receive,function(){receive(null);});}
catch(e){receive(null);}
}
function checkUnknown(){
var answered=false;
function receive(json){
if(answered||finished)return;
answered=true;
var candidates=filterCyrillic(json&&Array.isArray(json.results)?json.results:[]).filter(function(card){
return card&&card.id!=null&&validDate(card)&&rusKnownEligible(card)&&
!Object.keys(pages).some(function(p){return pages[p].results.some(function(c){return c&&c.id===card.id;});});
}).slice(0,4);
var remaining=candidates.length;
if(!remaining)return settled();
candidates.forEach(function(card){
rusDetails(rawOwner,card.id,function(detail){
if(finished)return;
if(detail && !streamIsAnimation(detail) && rusCountry(detail)!==false &&
(rusRuntime(detail)>=40 || (rusRuntime(detail)===null && rusCountry(detail)===true))) {
extra.push(Object.assign({},card,{runtime:detail.runtime}));
}
if(--remaining===0)settled();
});
});
}
try{owner.get(unknown,Object.assign({},params,{page:1}),receive,function(){receive(null);});}
catch(e){receive(null);}
}
request(firstPage);
if(firstPage===1&&!finished)checkUnknown();
}


function getShelfLoader(shelfId, owner, params, legacyRussian) {
if(!legacyRussian&&(shelfId==='rus_movies'||shelfId==='rus_tv'))return function(callback){
var media=shelfId==='rus_movies'?'movie':'tv',url=streamFeedRoute('russian',media,'new');
streamFeedLoad('russian',owner,function(feed,status){
var list=feed?streamFeedRows(feed,media,'new'):[];
function publish(items){callback({title:streamFeedTitle('russian',media,'new'),source:'SURS',
url:url,page:1,total_pages:Math.ceil(items.length/20),total_results:items.length,results:items.slice(0,40)});}
if(feed)return publish(list);
nationalOnlineFallback(media,owner,publish);
});
};
if(shelfId==='rus_movies')return function(callback){rusMovieLoad(owner,params,1,3,callback);};
owner = adaptiveShelfOwner(shelfId, owner);

if (shelfId === 'nav_buttons') {
return function(callback) {
var baseButtons = [
{ id: 'surs_main', title: 'Главная', icon: '<svg><use xlink:href="#sprite-home"></use></svg>', action: function() {
Lampa.Activity.push({ source: 'SURS', title: 'Главная', component: 'main', page: 1 });
} },
{ id: 'surs_new', title: 'Новинки Мир', icon: buttonIcons.surs_new, action: function() {
Lampa.Activity.push({ source: 'SURS NEW', title: 'Новинки Мир', component: 'main', page: 1 });
} },
{ id: 'surs_rus', title: 'Новинки Россия', icon: buttonIcons.surs_rus, action: function() {
Lampa.Activity.push({ source: 'SURS RUS', title: 'Новинки Россия', component: 'main', page: 1 });
} },
{ id: 'surs_shelf_manager', title: 'Порядок полок', icon: buttonIcons.surs_shelf_manager, action: function() {
openShelfManagerModal();
} },
{ id: 'surs_bookmarks', title: 'Закладки', icon: '<svg><use xlink:href="#sprite-favorite"></use></svg>', action: function() {
Lampa.Activity.push({ url: '', title: 'Закладки', component: 'bookmarks', page: 1 });
} },
{ id: 'surs_history', title: 'История', icon: '<svg><use xlink:href="#sprite-history"></use></svg>', action: function() {
Lampa.Activity.push({ url: '', title: 'История', component: 'favorite', type: 'history', page: 1 });
} },
{ id: 'surs_settings', title: 'Настройки', icon: '<svg><use xlink:href="#sprite-settings"></use></svg>', action: function() {
Lampa.Controller.toggle('settings');
} }
];

var mobileLabels = {
surs_main: 'Главная', surs_new: 'Мир', surs_rus: 'Россия',
surs_shelf_manager: 'Полки', surs_bookmarks: 'Избр.',
surs_history: 'История', surs_settings: 'Настр.'
};
var visibleButtons = baseButtons.filter(function(b) { return navButtonVisible(b.id); });
var results = visibleButtons.map(function(b) {
return {
source: 'custom',
title: b.title,
params: {
createInstance: function(item_data) { return createCardMaker(item_data, 'Card'); },
emit: {
onCreate: function() {
var $h = $(this.html);
$h.addClass('card--button-compact');
$h.attr('data-nav-id', b.id);
$h.attr('aria-label', b.title);
$h.attr('title', b.title);


$h.on('click', function(e) {
if (e && e.stopPropagation) e.stopPropagation();
b.action();
});
var imgElement = $h.find('.card__img');
var iconContainer = $('<div class="card__button-icon">' + b.icon + '</div>');
imgElement.replaceWith(iconContainer);

var label = $('<div class="card__button-label">' + b.title + '</div>');
var mobileLabel = $('<div class="card__button-label card__button-label--mobile">' +
(mobileLabels[b.id] || b.title) + '</div>');
$h.find('.card__view').append(label).append(mobileLabel);
},
onlyEnter: b.action
}
}
};
});


if (!results.length) {
callback({ results: [] });
return;
}

callback({
results: results,
title: 'Быстрый переход',
params: {
items: { view: visibleButtons.length, mapping: 'line', align_left: true },
emit: {
onCreate: function() {
var line = $(this.html);
line.addClass('surs-nav-line');
line.css('--surs-nav-count', String(visibleButtons.length));
line.attr('data-surs-nav-count', String(visibleButtons.length));
var touch = false, tv = false;
try {
tv = !!(Lampa.Platform && Lampa.Platform.screen &&
Lampa.Platform.screen('tv'));
touch = !tv && (
!!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
!!(window.navigator && window.navigator.maxTouchPoints > 0)
);
} catch(e) {}
if (touch) line.addClass('surs-nav-line--touch');
}
}
}
});
};
}


if(shelfId==='streaming_russian'||shelfId==='streaming_global')
return makeStreamingSelector(shelfId==='streaming_russian'?'RUS':'NEW',params,false);


if (shelfId === 'genres_icons') {
return function(callback) {
var results = movieGenres.slice(0, 15).map(function(g) {
var genreTitle = Lampa.Lang.translate(g.title) || g.title;
return {
source: 'custom',
title: genreTitle,
params: {
createInstance: function(item_data) { return createCardMaker(item_data, 'Card'); },
emit: {
onCreate: function() {
var $h = $(this.html);
$h.addClass('genre-card--button-compact');
$h.attr('data-genre-title', genreTitle);
$h.on('hover:enter click', function(e) {
if (e && e.stopPropagation) e.stopPropagation();
openGenre(g);
});
var imgElement = $h.find('.card__img');
var iconContainer = $('<div class="genre-card__svg-icon">' + g.icon + '</div>');
imgElement.replaceWith(iconContainer);

var label = $('<div class="genre-card__label">' + genreTitle + '</div>');
$h.find('.card__view').append(label);
},
onlyEnter: function() { openGenre(g); }
}
}
};
});
callback({
results: results,
title: 'Жанры кино и сериалов',
params: { items: { view: 20, mapping: 'line' } }
});
};
}


if (shelfId === 'trend_movies') {
return function(callback) {
owner.get('trending/movie/week', params, function(json) {
callback(prepareResults(json, 'В тренде: Фильмы недели'));
}, function() { callback({ results: [] }); });
};
}


if (shelfId === 'trend_tv') {
return function(callback) {
owner.get('trending/tv/week', params, function(json) {
callback(prepareResults(json, 'В тренде: Сериалы недели'));
}, function() { callback({ results: [] }); });
};
}


if (shelfId === 'upcoming_episodes') {
return function(callback) {
var lately = Lampa.TimeTable ? Lampa.TimeTable.lately().slice(0, 20) : [];
lately.forEach(function(item) {
item.params = {
createInstance: function(item_data) {
return Lampa.Maker.make('Episode', item_data, function(mod) { return mod.only('Card', 'Callback'); });
},
emit: {
onlyEnter: function() { Lampa.Router.call('full', item.card); },
onlyFocus: function() { Lampa.Background.change(Lampa.Utils.cardImgBackgroundBlur(item.card)); }
}
};
Lampa.Arrays.extend(item, item.episode);
});
callback({
results: lately,
title: 'Расписание: новые серии',
params: { items: { view: 20, mapping: 'line' } }
});
};
}


if (shelfId === 'us_new_8') {
return function(callback) {
var cachedPreview = readSursPreviewCache('us_new_8');
if (cachedPreview) {
callback({
title: 'Новинки США 8+', url: US8_CATALOG_URL,
source: 'SURS', page: 1, total_pages: cachedPreview.total_pages,
results: cachedPreview.results,
params: { items: { view: 20, mapping: 'line' } }
});
if (cachedPreview.age < 4 * 60 * 60 * 1000) {
window.SURS_PERFORMANCE.us8_preview = {
source: 'cache', cache_hit: true, pages_requested: 0,
pages_completed: 0, matched: cachedPreview.results.length,
stop_reason: 'cache', timeout: false
};
return;
}
}
var dates = us8Dates();
var requestParams = us8RequestParams(params);
var delivered = false, cards = [], seen = {};
var pageCount = 1, round = 0;
var target = 40, maxPages = 10, batchPages = 2;
var states = US8_TYPES.map(function(type) {
return { type: type, next: 1, last: maxPages };
});
var metrics = {
pages_requested: 0, pages_completed: 0, matched: 0,
raw_candidates: 0, pages_movie: 0, pages_tv: 0,
tmdb_total_movie: null, tmdb_total_tv: null,
stop_reason: '', max_pages_per_type: maxPages, timeout: false
};
window.SURS_PERFORMANCE.us8_preview = metrics;
var deadline = setTimeout(function() {
metrics.timeout = true;
metrics.stop_reason = 'timeout';
deliver();
}, 7200);
function deliver() {
if (delivered) return;
delivered = true;
clearTimeout(deadline);
cards.sort(us8Compare);
metrics.matched = cards.length;
var result = {
title: 'Новинки США 8+',
url: US8_CATALOG_URL,
source: 'SURS',
page: 1,
total_pages: cards.length ? Math.max(pageCount, 2) : 1,
results: cards.slice(0, 60),
params: { items: { view: 20, mapping: 'line' } }
};
saveSursPreviewCache('us_new_8', result);
if (!cachedPreview) callback(result);
}
function nextBatch() {
if (delivered) return;
if (round > 0 && cards.length >= target) {
metrics.stop_reason = 'target';
return deliver();
}
var jobs = [];
states.forEach(function(state) {
for (var n = 0; n < batchPages && state.next <= state.last; n++) {
jobs.push({ state: state, page: state.next++ });
}
});
if (!jobs.length) {
metrics.stop_reason = 'exhausted';
return deliver();
}
round++;
var pending = jobs.length;
jobs.forEach(function(job) {
var replied = false;
metrics.pages_requested++;
function finish(json) {
if (replied) return;
replied = true;
if (delivered) return;
metrics.pages_completed++;
metrics['pages_' + job.state.type.id]++;
var rows = json && Array.isArray(json.results) ? json.results : [];
metrics.raw_candidates += rows.length;
if (json && typeof json.total_results === 'number' &&
isFinite(json.total_results)) {
metrics['tmdb_total_' + job.state.type.id] =
Math.max(0, Math.floor(json.total_results));
}
if (!json || !Array.isArray(json.results)) {
job.state.last = Math.min(job.state.last, job.page);
} else {
if (typeof json.total_pages === 'number' && isFinite(json.total_pages)) {
var count = Math.max(1, Math.floor(json.total_pages));
job.state.last = Math.min(job.state.last, count);
pageCount = Math.max(pageCount, count);
} else if (rows.length < 20) {
job.state.last = Math.min(job.state.last, job.page);
}
if (!rows.length) job.state.last = Math.min(job.state.last, job.page);
us8Collect(json, job.state.type, dates, seen, cards);
}
if (--pending === 0) nextBatch();
}
try {
owner.get(us8Query(job.state.type, dates, job.page),
requestParams, finish, function() { finish(null); });
} catch(e) {
finish(null);
}
});
}
nextBatch();
};
}


if (shelfId === 'kp_new_8') return kp8Preview;
if (shelfId === 'hot_us_new') return function(callback) { hotPreview(owner, params, callback); };
if (shelfId === 'hot_docs_new') return function(callback) { docsPreview(owner, callback); };

if (shelfId === 'new_movies') {
return function(callback) {
var d = new Date();
var end = d.toISOString().split('T')[0];
d.setUTCDate(d.getUTCDate() - 120);
var start = d.toISOString().split('T')[0];
var url = 'discover/movie?sort_by=primary_release_date.desc&primary_release_date.gte=' + start + '&primary_release_date.lte=' + end + '&vote_count.gte=10';
owner.get(url, params, function(json) {
callback(prepareResults(json, 'Свежие новинки кино'));
}, function() { callback({ results: [] }); });
};
}


if (shelfId === 'new_tv') {
return function(callback) {
var d = new Date();
d.setUTCDate(d.getUTCDate() - 120);
var start = d.toISOString().split('T')[0];
var url = 'discover/tv?sort_by=first_air_date.desc&first_air_date.gte=' + start + '&first_air_date.lte=' + new Date().toISOString().slice(0,10) + '&vote_count.gte=5';
owner.get(url, params, function(json) {
callback(prepareResults(json, 'Свежие новинки сериалов'));
}, function() { callback({ results: [] }); });
};
}



if (shelfId === 'rus_tv') {
return function(callback) {
var movie = shelfId === 'rus_movies';
var field = movie ? 'primary_release_date' : 'first_air_date';
var title = movie ? 'Российские фильмы (Новинки)' : 'Российские сериалы (Новинки)';
var d = new Date(), end = d.toISOString().slice(0,10);
d.setUTCDate(d.getUTCDate() - 120);
var start = d.toISOString().slice(0,10);
var url = 'discover/' + (movie ? 'movie' : 'tv') +
'?with_origin_country=RU&without_genres=16&sort_by=' + field + '.desc&' +
field + '.gte=' + start + '&' + field + '.lte=' + end +
'&vote_count.gte=' + (movie ? 1 : 0);
var pages = {}, waiting = 0, finished = false, expanded = false;
var deadline = setTimeout(finish, 4500);

function collect() {
var items = [], seen = {};
[1,2,3].forEach(function(page) {
if (!pages[page]) return;
pages[page].results.forEach(function(item) {
if (!item || item.id == null || seen[item.id] || streamIsAnimation(item)) return;
var date = movie ? item.release_date : item.first_air_date;
if (date && (date < start || date > end)) return;
seen[item.id] = true;
items.push(item);
});
});
return filterCyrillic(items).sort(function(a,b) {
var dateA = (movie ? a.release_date : a.first_air_date) || '';
var dateB = (movie ? b.release_date : b.first_air_date) || '';
return dateB.localeCompare(dateA);
});
}

function finish() {
if (finished) return;
finished = true;
clearTimeout(deadline);
var base = pages[1] || pages[2] || pages[3];
if (!base) return callback({results:[]});
var data = Object.assign({}, base, {page:1, results:collect().slice(0,40)});
if (Lampa.Utils && Lampa.Utils.addSource) data = Lampa.Utils.addSource(data,'tmdb');
data.title = title;
callback(data);
}

function request(page) {
var answered = false;
function received(json) {
if (answered || finished) return;
answered = true;
if (json && Array.isArray(json.results)) pages[page] = json;
waiting--;
if (page === 1 && !expanded) {
expanded = true;



var max = pages[1] ? Math.min(3, Math.max(1, Number(pages[1].total_pages) || 1)) : 3;
if (max > 1) {
waiting += max - 1;
for (var p=2;p<=max;p++) request(p);
}
}
if (!waiting) finish();
}
try {
owner.get(url,Object.assign({},params,{page:page}),received,function(){received(null);});
} catch(err) { received(null); }
}
waiting = 1;
request(1);
};
}


var streamMap = {
stream_kinopoisk: { id: 3827, title: 'Кинопоиск' },
stream_premier: { id: 2859, title: 'Premier' },
stream_start: { id: 2493, title: 'Start' },
stream_ivi: { id: 3923, title: 'Иви' },
stream_okko: { id: 3871, title: 'Okko' },
stream_kion: { id: 4085, title: 'KION' },
stream_wink: { id: 5806, title: 'Wink' },
stream_netflix: { id: 213, title: 'Netflix' },
stream_apple: { id: 2552, title: 'Apple TV+' },
stream_disney: { id: 2739, title: 'Disney+' },
stream_hbo: { id: 3186, title: 'Max (HBO)' },
stream_amazon: { id: 1024, title: 'Amazon Prime' }
};

if (streamMap[shelfId]) {
var sm = streamMap[shelfId],streamSlug=STREAM_FEED_SLUGS[sm.id];
if(streamSlug)return function(callback){streamFeedPreview(streamSlug,owner,callback);};
return function(callback) {


var windowDates = streamingDate(STREAMING_PREMIERE_DAYS);
var url = 'discover/tv?with_networks=' + sm.id +
'&first_air_date.gte=' + windowDates.start +
'&first_air_date.lte=' + windowDates.end +
'&sort_by=first_air_date.desc&vote_count.gte=1';
owner.get(url, params, function(json) {
callback(prepareResults(json, sm.title + ': Премьеры сериалов за 120 дней'));
}, function() { callback({ results: [] }); });
};
}


if (shelfId === 'turkish_tv') {
return function(callback) {
var url = 'discover/tv?with_origin_country=TR&sort_by=popularity.desc&vote_count.gte=5';
owner.get(url, params, function(json) {
callback(prepareResults(json, 'Турецкие сериалы'));
}, function() { callback({ results: [] }); });
};
}

if (shelfId === 'korean_tv') {
return function(callback) {
var url = 'discover/tv?with_origin_country=KR&sort_by=popularity.desc&vote_count.gte=10';
owner.get(url, params, function(json) {
callback(prepareResults(json, 'Корейские дорамы'));
}, function() { callback({ results: [] }); });
};
}

if (shelfId === 'anime') {
return function(callback) {
var url = 'discover/tv?with_genres=16&with_original_language=ja&sort_by=popularity.desc&vote_count.gte=20';
owner.get(url, params, function(json) {
callback(prepareResults(json, 'Популярное Аниме'));
}, function() { callback({ results: [] }); });
};
}


var genreMap = {
genre_comedy: { id: 35, title: 'Комедии' },
genre_action: { id: 28, title: 'Боевики' },
genre_scifi: { id: 878, title: 'Фантастика' },
genre_thriller: { id: 53, title: 'Триллеры' },
genre_horror: { id: 27, title: 'Ужасы' },
genre_drama: { id: 18, title: 'Драмы' },
genre_family: { id: 10751, title: 'Семейное кино' }
};

if (genreMap[shelfId]) {
var gm = genreMap[shelfId];
return function(callback) {
var url = 'discover/movie?with_genres=' + gm.id + '&sort_by=popularity.desc&vote_count.gte=50';
owner.get(url, params, function(json) {
callback(prepareResults(json, gm.title + ': Лучшее'));
}, function() { callback({ results: [] }); });
};
}



function mixClassicMovies(cards, id, slot) {
var mixed = cards.slice();
var seed = (Math.imul(slot + 1, 0x9e3779b1) ^
(id === 'period_90s' ? 0x27d4eb2f : id === 'period_00s' ? 0x85ebca77 : 0xc2b2ae3d)) >>> 0;
if (!seed) seed = 1;
for (var i = mixed.length - 1; i > 0; i--) {
seed ^= seed << 13;
seed ^= seed >>> 17;
seed ^= seed << 5;
var n = (seed >>> 0) % (i + 1);
var tmp = mixed[i];
mixed[i] = mixed[n];
mixed[n] = tmp;
}
return mixed;
}


if (shelfId === 'period_90s' || shelfId === 'period_00s' || shelfId === 'period_10s') {
return function(callback) {
var is90s = shelfId === 'period_90s';
var is2000s = shelfId === 'period_00s';
var from = is90s ? '1990-01-01' : is2000s ? '2000-01-01' : '2010-01-01';
var to = is90s ? '1999-12-31' : is2000s ? '2009-12-31' : '2019-12-31';
var title = is90s ? 'Золотая классика 90-х' : is2000s ? 'Культовые фильмы 2000-х' : 'Хиты кино 2010-х';
var url = 'discover/movie?primary_release_date.gte=' + from +
'&primary_release_date.lte=' + to + '&sort_by=vote_count.desc';
var slot = Math.floor(Date.now() / 300000);
var pages = {}, firstPage = null, fallback = null;
var remaining = 3, completed = false;

var deadline = setTimeout(finish, 3000);

function finish() {
if (completed) return;
completed = true;
clearTimeout(deadline);
var items = [], seen = {};
for (var p = 1; p <= 3; p++) {
(pages[p] || []).forEach(function(item) {
if (!item || item.id == null || seen[item.id]) return;
seen[item.id] = true;
items.push(item);
});
}
var result = firstPage || fallback;
if (!result) return callback({ results: [] });
var shuffled = mixClassicMovies(filterCyrillic(items), shelfId, slot);
callback(Object.assign({}, result, {
title: title, page: 1, results: shuffled.slice(0, 40)
}));
}

for (var page = 1; page <= 3; page++) {
(function(pageNumber) {
var requestParams = Object.assign({}, params, {page: pageNumber});
var answered = false;
function received(json) {
if (answered) return;
answered = true;
if (completed) return;
if (json && Array.isArray(json.results)) {
pages[pageNumber] = json.results;
if (!fallback) fallback = json;
if (pageNumber === 1) firstPage = json;
}
if (--remaining === 0) finish();
}
try {
owner.get(url, requestParams, received, function() {
received(null);
});
} catch (error) {
received(null);
}
})(page);
}
};
}




if (shelfId === 'core_continue' || shelfId === 'core_continue_tv' || shelfId === 'core_continue_movie') {
return function(callback) {
try {
var tv = (shelfId === 'core_continue_movie') ? [] : (Lampa.Favorite && typeof Lampa.Favorite.continues === 'function' ? Lampa.Favorite.continues('tv') : []);
var movie = (shelfId === 'core_continue_tv') ? [] : (Lampa.Favorite && typeof Lampa.Favorite.continues === 'function' ? Lampa.Favorite.continues('movie') : []);
var items = [].concat(tv || [], movie || []);

if (!items.length) {
return callback({ results: [] });
}

items.forEach(function(item) {


if (!item.release_date && item.first_air_date) {
item.release_date = item.first_air_date;
}
if (!item.params) {
item.params = {
createInstance: function(data) {
return Lampa.Maker.make('Card', data, function(mod) {
return mod.only('Card', 'Release', 'Callback');
});
},
emit: {
onlyEnter: function() {
Lampa.Router.call('full', item);
},
onlyFocus: function() {
if (Lampa.Background && Lampa.Utils && Lampa.Utils.cardImgBackgroundBlur) {
Lampa.Background.change(Lampa.Utils.cardImgBackgroundBlur(item));
}
}
}
};
}
});

var title = 'Продолжить просмотр';
if (shelfId === 'core_continue_tv') title = 'Продолжить просмотр: Сериалы';
if (shelfId === 'core_continue_movie') title = 'Продолжить просмотр: Фильмы';

callback({
results: items,
title: title,
params: { items: { view: 20, mapping: 'line' } }
});
} catch(e) {
console.error('[SURS Hub] Ошибка загрузки Продолжить просмотр:', e);
callback({ results: [] });
}
};
}

if (shelfId === 'core_bookmarks') {
return function(callback) {
try {
var items = (Lampa.Favorite && Lampa.Favorite.get) ? Lampa.Favorite.get({ type: 'book' }) : [];
callback({
results: items || [],
title: 'Мои закладки',
params: { items: { view: 20, mapping: 'line' } }
});
} catch(e) { callback({ results: [] }); }
};
}

if (shelfId === 'core_history') {
return function(callback) {
try {
var items = (Lampa.Favorite && Lampa.Favorite.get) ? Lampa.Favorite.get({ type: 'history' }) : [];
callback({
results: items || [],
title: 'История просмотров',
params: { items: { view: 20, mapping: 'line' } }
});
} catch(e) { callback({ results: [] }); }
};
}

if (shelfId === 'core_timetable') {
return function(callback) {
try {
var lately = Lampa.TimeTable ? Lampa.TimeTable.lately().slice(0, 20) : [];
lately.forEach(function(item) {
item.params = {
createInstance: function(item_data) {
return Lampa.Maker.make('Episode', item_data, function(mod) { return mod.only('Card', 'Callback'); });
},
emit: {
onlyEnter: function() { Lampa.Router.call('full', item.card); },
onlyFocus: function() { Lampa.Background.change(Lampa.Utils.cardImgBackgroundBlur(item.card)); }
}
};
Lampa.Arrays.extend(item, item.episode);
});
callback({
results: lately,
title: 'Расписание новых серий (Lampa)',
params: { items: { view: 20, mapping: 'line' } }
});
} catch(e) { callback({ results: [] }); }
};
}

if (shelfId === 'core_now_playing') {
return function(callback) {
owner.get('movie/now_playing', params, function(json) {
callback(prepareResults(json, 'Сейчас в кинотеатрах'));
}, function() { callback({ results: [] }); });
};
}

if (shelfId === 'core_top_rated_movies') {
return function(callback) {
owner.get('movie/top_rated', params, function(json) {
callback(prepareResults(json, 'Фильмы с высоким рейтингом'));
}, function() { callback({ results: [] }); });
};
}

if (shelfId === 'core_top_rated_tv') {
return function(callback) {
owner.get('tv/top_rated', params, function(json) {
callback(prepareResults(json, 'Сериалы с высоким рейтингом'));
}, function() { callback({ results: [] }); });
};
}

if (shelfId === 'core_cartoons') {
return function(callback) {
var url = 'discover/movie?with_genres=16,10751&sort_by=popularity.desc&vote_count.gte=30';
owner.get(url, params, function(json) {
callback(prepareResults(json, 'Семейные мультфильмы'));
}, function() { callback({ results: [] }); });
};
}




if (shelfId.indexOf('trakt_') === 0 || shelfId === 'ext_TraktUpNextRow' || shelfId === 'ext_TraktWatchlistRow' || shelfId === 'ext_TraktRecommendationsRow' || shelfId === 'ext_TraktTrendingRow') {
return function(callback) {
var called = false;
var timer = setTimeout(function() {
if (!called) {
called = true;
recordShelfStatus(shelfId, 'timeout');
console.warn('[SURS Trakt] Таймаут полки Trakt (3.5с):', shelfId);
callback({ results: [] });
}
}, 3500);

function normalizeTraktItem(raw) {
if (!raw) return null;
var media = raw.movie || raw.show || raw;
var ep = raw.episode || null;
var isTv = Boolean(raw.show || (raw.type === 'tv') || (media && media.first_aired));

var title = media.title || media.name || (ep ? ep.title : '') || 'Без названия';
var episodeNote = '';
if (ep && (ep.season != null || ep.number != null)) {
var sNum = (ep.season != null) ? (ep.season < 10 ? '0' + ep.season : '' + ep.season) : '01';
var eNum = (ep.number != null) ? (ep.number < 10 ? '0' + ep.number : '' + ep.number) : '01';
episodeNote = ' (s' + sNum + 'e' + eNum + (ep.title ? ' · ' + ep.title : '') + ')';
}

var year = media.year || (media.released ? ('' + media.released).slice(0, 4) : (media.first_aired ? ('' + media.first_aired).slice(0, 4) : ''));
var releaseDate = media.released || media.first_aired || (year ? year + '-01-01' : '');
var tmdbId = (media.ids && media.ids.tmdb) || raw.tmdb_id || media.tmdb_id || (media.source === 'tmdb' ? media.id : null);
if (!tmdbId) return null; // Без TMDB ID карточку нельзя корректно открыть.
var traktId = (media.ids && media.ids.trakt) || raw.trakt_id || media.trakt_id;
var imdbId = (media.ids && media.ids.imdb) || raw.imdb_id;

var posterPath = (media.images && media.images.poster && (media.images.poster.medium || media.images.poster.full)) || media.poster_path || raw.poster_path || '';
var backdropPath = (media.images && media.images.fanart && (media.images.fanart.medium || media.images.fanart.full)) || media.backdrop_path || raw.backdrop_path || '';

var card = {
source: 'tmdb',
method: isTv ? 'tv' : 'movie',
type: isTv ? 'tv' : 'movie',
id: tmdbId || traktId || raw.id,
tmdb_id: tmdbId,
trakt_id: traktId,
imdb_id: imdbId,
title: title + episodeNote,
name: title + episodeNote,
original_title: media.original_title || media.title || '',
original_name: media.original_name || media.name || '',
release_date: releaseDate,
first_air_date: releaseDate,
release_year: year ? ('' + year) : (releaseDate ? releaseDate.slice(0, 4) : ''),
vote_average: media.rating != null ? Math.round(media.rating * 10) / 10 : (raw.vote_average != null ? raw.vote_average : undefined),
overview: (ep && ep.overview) || media.overview || '',
poster_path: posterPath,
backdrop_path: backdropPath,
img: posterPath ? (posterPath.indexOf('http') === 0 ? posterPath : (Lampa.TMDB ? Lampa.TMDB.image('t/p/w300' + posterPath) : posterPath)) : '',
background_image: backdropPath ? (backdropPath.indexOf('http') === 0 ? backdropPath : (Lampa.TMDB ? Lampa.TMDB.image('t/p/w1280' + backdropPath) : backdropPath)) : ''
};

return card;
}

function enrichCardsWithTMDB(cards, onComplete) {
var needEnrich = cards.filter(function(c) {
return c && c.tmdb_id && !c.poster_path && !c.img;
});

if (!needEnrich.length || !Lampa.TMDB || !Lampa.TMDB.key || !Lampa.Network) {
return onComplete();
}

var count = Math.min(needEnrich.length, 6);
var done = 0;
var finished = false;
var tmdbTimer = setTimeout(function() {
if (!finished) {
finished = true;
onComplete();
}
}, 1200);

needEnrich.slice(0, 6).forEach(function(cardItem) {
var endpoint = (cardItem.type === 'tv' ? 'tv/' : 'movie/') + cardItem.tmdb_id + '?api_key=' + Lampa.TMDB.key() + '&language=ru';
var apiUrl = Lampa.TMDB.api(endpoint);
Lampa.Network.silent(apiUrl, function(data) {
if (data) {
if (data.poster_path) {
cardItem.poster_path = data.poster_path;
cardItem.img = Lampa.TMDB.image('t/p/w300' + data.poster_path);
}
if (data.backdrop_path) {
cardItem.backdrop_path = data.backdrop_path;
cardItem.background_image = Lampa.TMDB.image('t/p/w1280' + data.backdrop_path);
}
if (data.title || data.name) {
var origTitle = cardItem.title;
var baseTitle = data.title || data.name;
if (origTitle.indexOf(' (s') > 0) {
var epPart = origTitle.slice(origTitle.indexOf(' (s'));
cardItem.title = baseTitle + epPart;
cardItem.name = cardItem.title;
} else {
cardItem.title = baseTitle;
cardItem.name = baseTitle;
}
}
if (data.vote_average) cardItem.vote_average = Math.round(data.vote_average * 10) / 10;
if (data.release_date || data.first_air_date) {
var rel = data.release_date || data.first_air_date;
cardItem.release_date = rel;
cardItem.first_air_date = rel;
cardItem.release_year = ('' + rel).slice(0, 4);
}
}
done++;
if (done >= count && !finished) {
finished = true;
clearTimeout(tmdbTimer);
onComplete();
}
}, function() {
done++;
if (done >= count && !finished) {
finished = true;
clearTimeout(tmdbTimer);
onComplete();
}
}, false, { cache: { life: 60 * 24 * 3 } });
});
}

function finishTrakt(line) {
if (!called) {
called = true;
clearTimeout(timer);
if (!line) return callback({ results: [] });

var rawCards = Array.isArray(line) ? line : (line.results || line.items || []);
if (!Array.isArray(rawCards) || !rawCards.length) return callback({ results: [] });

var cards = rawCards.map(normalizeTraktItem).filter(Boolean);
if (!cards.length) return callback({ results: [] });

enrichCardsWithTMDB(cards, function() {
cards.forEach(function(item) {
if (!item.params) {
item.params = {
createInstance: function() { return Lampa.Maker.make('Card', item); },
emit: {
onlyEnter: function() { Lampa.Router.call('full', item); },
onlyFocus: function() {
if (Lampa.Background && Lampa.Utils && Lampa.Utils.cardImgBackgroundBlur) {
Lampa.Background.change(Lampa.Utils.cardImgBackgroundBlur(item));
}
}
}
};
}
});

var shelfTitle = line.title;
if (!shelfTitle) {
if (shelfId === 'trakt_continue' || shelfId === 'ext_TraktUpNextRow') shelfTitle = 'Trakt: Смотреть дальше';
else if (shelfId === 'trakt_watchlist' || shelfId === 'ext_TraktWatchlistRow') shelfTitle = 'Trakt: Хочу посмотреть';
else if (shelfId === 'trakt_recommendations' || shelfId === 'ext_TraktRecommendationsRow') shelfTitle = 'Trakt: Рекомендации';
else if (shelfId === 'trakt_trending' || shelfId === 'ext_TraktTrendingRow') shelfTitle = 'Trakt: В тренде';
else shelfTitle = 'Trakt.TV';
}

callback({
results: cards,
title: shelfTitle,
params: { items: { view: 20, mapping: 'line' } }
});
});
}
}

try {
var targetRowName = 'TraktUpNextRow';
var apiMethod = 'upnext';
if (shelfId === 'trakt_watchlist' || shelfId === 'ext_TraktWatchlistRow') {
targetRowName = 'TraktWatchlistRow';
apiMethod = 'watchlist';
} else if (shelfId === 'trakt_recommendations' || shelfId === 'ext_TraktRecommendationsRow') {
targetRowName = 'TraktRecommendationsRow';
apiMethod = 'recommendations';
} else if (shelfId === 'trakt_trending' || shelfId === 'ext_TraktTrendingRow') {
targetRowName = 'TraktTrendingRow';
apiMethod = 'trending';
}


var crShelf = window.SURS_EXTERNAL_SHELVES ? (window.SURS_EXTERNAL_SHELVES['ext_' + targetRowName] || window.SURS_EXTERNAL_SHELVES[shelfId]) : null;
if (crShelf && typeof crShelf.call === 'function') {
var nativeRow = crShelf.raw && typeof crShelf.raw.call === 'function' ? crShelf.raw : crShelf;
var resFunc = crShelf.call.call(nativeRow, params || {}, 'main');
if (resFunc != null) {
resolveExternalPayload(resFunc, finishTrakt);
return;
}
}


if (typeof window !== 'undefined' && window.TraktTV && window.TraktTV.api) {
var api = window.TraktTV.api;
if (typeof api[apiMethod] === 'function') {
var response = api[apiMethod]({ limit: 20, page: 1 });
if (response && typeof response.then === 'function') {
response.then(finishTrakt, function() { finishTrakt(null); });
} else {
finishTrakt(response);
}
return;
}
}



finishTrakt(null);
} catch(e) {
console.error('[SURS Trakt] Ошибка загрузчика Trakt:', e);
finishTrakt(null);
}
};
}




var extShelf = window.SURS_EXTERNAL_SHELVES ? window.SURS_EXTERNAL_SHELVES[shelfId] : null;
if (extShelf) {
return function(callback) {
var complete = false;
var timer = setTimeout(function() {
if (complete) return;
complete = true;
recordShelfStatus(shelfId, 'timeout');
console.warn('[SURS] Внешняя полка превысила таймаут:', shelfId);
callback({ results: [] });
}, shelfTimeout(shelfId) - 500);

function finish(payload) {
if (complete) return;
complete = true;
clearTimeout(timer);

if (!payload || !Array.isArray(payload.results)) {
payload = { results: [], title: extShelf.title || shelfId };
} else if (!payload.title) {
payload = Object.assign({}, payload, { title: extShelf.title || shelfId });
}
callback(payload);
}

try {
if (typeof extShelf.loader === 'function') {
extShelf.loader(function(data) {
resolveExternalPayload(data, finish);
}, params, owner);
} else if (typeof extShelf.call === 'function') {

var nativeRow = extShelf.raw && typeof extShelf.raw.call === 'function' ? extShelf.raw : extShelf;
resolveExternalPayload(extShelf.call.call(nativeRow, params || {}, 'main'), finish);
} else {

finish({ results: [], title: extShelf.title || shelfId });
}
} catch(err) {
console.warn('[SURS] Ошибка стороннего загрузчика:', shelfId, err);
finish({ results: [] });
}
};
}

return null;
}





var sursEditorOpen = null;
var sursEditorLoading = false;
var sursEditorPendingScope = null;
var sursEditorRequestToken = 0;
function openShelfManagerModal(scope) {
if (sursEditorOpen) return sursEditorOpen(scope);
sursEditorPendingScope = scope;
if (sursEditorLoading) return;
sursEditorLoading = true;
var token = ++sursEditorRequestToken;
var script = document.createElement('script');
var baseUrl = window.__SURS_MAIN_SCRIPT_URL || '';
var resolved = /\/surs\.js(?:[?#]|$)/.test(baseUrl);
script.src = resolved ?
baseUrl.replace(/\/surs\.js(?=[?#]|$)/, '/surs-editor.js') :
'https://cdn.jsdelivr.net/gh/Alexgood321/lampa-plugins@main/surs-editor.js?v=4.0.48';
script.async = true;
var completed = false, timer;
function done(error) {
if (completed || token !== sursEditorRequestToken) return;
completed = true;
clearTimeout(timer);
sursEditorLoading = false;
script.onload = null;
script.onerror = null;
if (error || typeof window.__SURS_EDITOR_FACTORY_398 !== 'function') {
try { if (script.parentNode) script.parentNode.removeChild(script); } catch(e) {}
console.error('[SURS] Не удалось загрузить редактор полок:', error || 'factory missing');
if (Lampa.Noty && Lampa.Noty.show)
Lampa.Noty.show('Редактор полок не загрузился. Повторите открытие.');
return;
}
try {
sursEditorOpen = window.__SURS_EDITOR_FACTORY_398({
escapeHtml: escapeHtml,
getAllAvailableShelves: getAllAvailableShelves,
getShelfCategory: getShelfCategory,
getShelfDesc: getShelfDesc,
getBadgeHtml: getBadgeHtml,
getBadgePrefix: getBadgePrefix,
runAutoDiscovery: runAutoDiscovery,
normalizeShelfScope: normalizeShelfScope,
shelfScopeTitle: shelfScopeTitle,
activeShelfScope: activeShelfScope,
executeBulletproofReset: executeBulletproofReset,
refreshSursHome: refreshSursHome,
getSavedShelves: getSavedShelves,
saveShelves: saveShelves
});
if (typeof sursEditorOpen !== 'function') throw new Error('Invalid editor module');
sursEditorOpen(sursEditorPendingScope);
} catch(e) {
sursEditorOpen = null;
console.error('[SURS] Ошибка редактора полок:', e);
if (Lampa.Noty && Lampa.Noty.show)
Lampa.Noty.show('Ошибка запуска редактора полок.');
}
}
script.onload = function() { done(null); };
script.onerror = function() { done('Script download failed'); };
timer = setTimeout(function() { done('Script download timed out'); }, 10000);
try { document.head.appendChild(script); } catch(e) { done(e); }
}




function createSourceTMDB(parent, mode) {
return function() {
this.network = new Lampa.Reguest();
this.discovery = false;



this.list = function(listParams, onComplete, onError) {
if(listParams&&typeof listParams.url==='string'&&listParams.url.indexOf(STREAM_WORLD_PREFIX)===0)
return streamWorldCatalog(listParams,this,onComplete,onError);
if(listParams&&typeof listParams.url==='string'&&listParams.url.indexOf(STREAM_FEED_PREFIX)===0)
return streamFeedCatalog(listParams,this,onComplete,onError);
if (listParams && typeof listParams.url === 'string' &&
listParams.url.indexOf(STREAMING_CATALOG_PREFIX) === 0) {


return streamingCatalogList(listParams, this, onComplete, onError);
}
if (listParams && listParams.url === RUS_MOVIE_CATALOG) {
var movieOwner=this, page=Math.max(1,Number(listParams.page)||1);
function loadMoviePage(p,remaining){
rusMovieLoad(movieOwner,listParams,p,1,function(data){
if(data.results&&data.results.length){listParams.page=p;onComplete(data);}
else if(remaining>0 && data.total_pages>p)loadMoviePage(p+1,remaining-1);
else if(typeof onError==='function')onError();
});
}
return loadMoviePage(page,2);
}
if (listParams && listParams.url === DOCS_URL) return docsCatalog(this, listParams, onComplete, onError);
if (listParams && listParams.url === HOT_US_CATALOG_URL) {
hotCatalog(listParams.page || 1, this, listParams, onComplete, onError);
return;
}
if (listParams && listParams.url === KP8_CATALOG_URL) {
if (!listParams._sursKP8Session) listParams._sursKP8Session = kp8CatalogSession();
listParams._sursKP8Session.load(listParams.page || 1, onComplete, onError);
return;
}
if (listParams && listParams.url === US8_CATALOG_URL) {
if (!listParams._sursUS8Session)
listParams._sursUS8Session = us8CatalogSession(this, listParams);
listParams._sursUS8Session.load(listParams.page || 1, onComplete, onError);
return;
}
if (typeof parent.list === 'function')
return parent.list(listParams, onComplete, onError);
if (typeof onError === 'function') onError();
};

this.main = function(params, onComplete, onError, internal) {
params = params || {};
internal=internal||{};
var lifecycle = sursRecordLoad(params, mode);
var complete = onComplete, fail = onError;
onComplete = function(rows) {
var result = complete(rows);
lifecycle.state = 'DELIVERED';
lifecycle.rows = Array.isArray(rows) ? rows.length : 0;
if (sursActive() === params) sursRecoveryAttempts = 0;
return result;
};
onError = function() {
lifecycle.state = 'EMPTY_OR_ERROR';
if (typeof fail === 'function') return fail();
};
var owner = this;
var showcase=streamHomeService(params.url);
var showcasePath=showcase?params.url:'';
if(!showcase&&String(params.url||'').indexOf(STREAM_HOME_PREFIX)===0){onError();return function(resolve,reject){if(reject)reject();};}



if(!showcase)patchContentRows();

var scope=streamSwitcherScope(params)||internal.scope||'';
var regionMode=scope||mode;
var selectorId=scope==='RUS'?'streaming_russian':'streaming_global';
var savedShelves = showcase?[]:getSavedShelves(regionMode);
var combinedData = [];
var pinned=!!scope&&(!!showcase||savedShelves.some(function(sh){return sh.enabled&&sh.id===selectorId;}));
function pin(loader,id){
if(!loader)return;
var fn=function(callback){loader(function(data){
if(data&&data.results&&data.results.length){
data.params=data.params||{};
data.params.sursPinned=id;
}
callback(data);
});};
fn.__sursId=id;fn.__sursTimeout=shelfTimeout(id);
combinedData.push(fn);
}
if(pinned&&!internal.skipHeader){
var navVisible=getSavedShelves(regionMode).some(function(sh){return sh.id==='nav_buttons'&&sh.enabled;});
if(navVisible)pin(getShelfLoader('nav_buttons',owner,params),'nav_buttons');
pin(makeStreamingSelector(scope,params,true),'stream_selector');
}
if(showcase)combinedData=combinedData.concat(streamShowcaseLoaders(showcase,owner));
if (!showcase&&!savedShelves.some(function(sh) { return sh.enabled; })) {
savedShelves = [getDefaultSectionShelves(mode)[0]];
}



savedShelves.forEach(function(shelf) {
if (!shelf.enabled) return;
if((pinned||internal.skipHeader)&&(shelf.id===selectorId||shelf.id==='nav_buttons'))return;
var fn = getShelfLoader(shelf.id, owner, params);
if (fn) {
fn.__sursId = shelf.id;
fn.__sursTimeout = shelfTimeout(shelf.id);
combinedData.push(fn);
}
});

if (!combinedData.length&&!internal.skipHeader) {
var nav = getShelfLoader('nav_buttons', owner, params);
if (nav) { nav.__sursId = 'nav_buttons'; nav.__sursTimeout = shelfTimeout('nav_buttons'); combinedData.push(nav); }
}




var protectedData = combinedData.map(function(fn, i) {
return function(callback) {
var finished = false;
var shelfId = fn.__sursId;
recordShelfStatus(shelfId, 'loading');
var timer = setTimeout(function() {
if (!finished) {
finished = true;
recordShelfStatus(shelfId, 'timeout');
callback({ results: [] });
}
}, fn.__sursTimeout || 5000);

try {
fn(function(res) {
if (!finished) {
finished = true;
clearTimeout(timer);
var old = window.SURS_SHELF_STATUS[shelfId];
if (!old || old.state !== 'timeout') recordShelfStatus(shelfId, res && res.results && res.results.length ? 'ready' : 'empty');
callback(res || { results: [] });
}
});
} catch(err) {
if (!finished) {
finished = true;
clearTimeout(timer);
recordShelfStatus(shelfId, 'error');
callback({ results: [] });
}
}
};
});




if (Lampa.Manifest && Number(Lampa.Manifest.app_digital) >= 300) {
window.SURS_LOAD_GENERATION = window.SURS_LOAD_GENERATION || {};
var generationKey=showcase?'STREAM:'+showcase.id:mode;
var generation = (window.SURS_LOAD_GENERATION[generationKey] || 0) + 1;
window.SURS_LOAD_GENERATION[generationKey] = generation;
var targetSource = mode === 'NEW' ? 'SURS NEW' :
mode === 'RUS' ? 'SURS RUS' : 'SURS';
var metrics = { started_at: Date.now(), first_row_ms: null,
completed_ms: null, total: protectedData.length, completed: 0,
render_batches: 0, rendered_rows: 0 };
window.SURS_PERFORMANCE.screens[generationKey] = metrics;
var rows = protectedData.map(function() { return { done: false, data: null }; });
var queued = 0, emitted = 0, running = 0;
var pumping = false, flushPending = false, initialBuilt = false;
var deferred = [], terminal = false;



var slide = params.activity;
function ownsLoad() {
return sursReadLoad(params) === lifecycle &&
!lifecycle.destroyed &&
(!slide || (params.activity === slide &&
!(slide.component && slide.component.destroyed)));
}
function currentScreen() {
if (!ownsLoad()) return false;
var active = sursActive();

if(!active||typeof active!=='object'||!active.component)return true;
return active===params &&
active.component==='main' && active.source===targetSource;
}
function resume() {
if(terminal||!currentScreen())return;


scheduleFlush();
pump();
}
lifecycle.resume=resume;
lifecycle.slide=slide;
if(scope)lifecycle.switchView=function(service,newScope){
if(!currentScreen()||newScope!==scope||!slide)return false;
var component=slide.component;
if(!component||!Array.isArray(component.items)||!Array.isArray(component.loaded)||typeof component.emit!=='function')return false;
var header=component.items.find(function(item){return item&&item.data&&item.data.params&&item.data.params.sursPinned==='stream_selector';});
if(!header||typeof header.render!=='function'||typeof header.toggle!=='function')return false;
var node=header.render(true);
if(!node||typeof node.querySelectorAll!=='function')return false;
var keep=component.items.filter(function(item){return item&&item.data&&item.data.params&&item.data.params.sursPinned;});
var remove=component.items.filter(function(item){return keep.indexOf(item)===-1;});
if(remove.some(function(item){return !item||typeof item.destroy!=='function';}))return false;


lifecycle.destroyed=true;lifecycle.resume=null;
component.loaded.length=0;component.next_wait=false;
component.items.splice(0,component.items.length);
keep.forEach(function(item){component.items.push(item);});
remove.forEach(function(item){try{item.destroy();}catch(e){console.warn('[SURS] Row cleanup',e);}});
component.active=component.items.indexOf(header);
params.url=service?STREAM_HOME_PREFIX+service.id:'';
params.surs_stream_scope=scope;
params.title=service?streamServiceName(service):shelfScopeTitle(scope);
params.page=1;
Array.prototype.forEach.call(node.querySelectorAll('[data-surs-stream-id]'),function(el){
var chosen=el.getAttribute('data-surs-stream-id')===String(service?service.id:0);
el.setAttribute('data-surs-stream-selected',String(chosen));
el.setAttribute('aria-pressed',String(chosen));
});
try{
if(Lampa.Head&&Lampa.Head.title)Lampa.Head.title(params.title);
if(Lampa.Activity.pushState)Lampa.Activity.pushState(params,true);
if(component.scroll&&component.scroll.immediate)component.scroll.immediate(node);
if(Lampa.Platform&&Lampa.Platform.screen&&Lampa.Platform.screen('tv'))header.toggle();
}catch(e){console.warn('[SURS] Switcher focus',e);}


var next=owner.main(params,function(batch){
if(sursActive()===params&&!component.destroyed)component.emit('build',batch);
},function(){
if(sursActive()===params&&slide.loader)slide.loader(false);
},{skipHeader:true,scope:scope});
var replacement=sursReadLoad(params);
if(replacement)replacement.next=next;
return true;
};
function publish(batch) {
if (!batch.length || !currentScreen()) return;
metrics.render_batches++;
metrics.rendered_rows += batch.length;
if (metrics.first_row_ms === null)
metrics.first_row_ms = Date.now() - metrics.started_at;
if (!initialBuilt) {
initialBuilt = true;
onComplete(batch);
return;
}
var component = slide && slide.component;
if (component && !component.destroyed && typeof component.emit === 'function') {
component.emit('build', batch);
} else {
deferred = deferred.concat(batch);
}
}
function flushReady() {
flushPending = false;
if (terminal || !currentScreen()) return;
var batch = [];
while (emitted < rows.length && rows[emitted].done) {
var data = rows[emitted].data;
if (data && Array.isArray(data.results) && data.results.length) batch.push(data);
emitted++;
}
if (batch.length) publish(batch);
if (emitted === rows.length && !terminal) {
terminal = true;
lifecycle.resume = null;
metrics.completed_ms = Date.now() - metrics.started_at;
if (!initialBuilt) onError();
}
}
function scheduleFlush() {
if (flushPending) return;
flushPending = true;
setTimeout(flushReady, 0);
}
function pump() {
if (terminal || pumping || !currentScreen()) return;
pumping = true;
while (running < 4 && queued < protectedData.length) {
(function(index) {
queued++;
running++;
var done = false;
function finish(data) {
if (done) return;
done = true;
running--;
if(!ownsLoad())return;
rows[index].done = true;
rows[index].data = data;
metrics.completed++;
scheduleFlush();
if (!pumping) pump();
}
try { protectedData[index](finish); }
catch(e) { finish({ results: [] }); }
})(queued);
}
pumping = false;
}

setTimeout(pump, 0);
return function(resolve, reject) {
if (!ownsLoad()) {
var latest=sursReadLoad(params);
if(latest&&latest!==lifecycle&&!latest.destroyed&&latest.slide===slide&&typeof latest.next==='function')return latest.next(resolve,reject);
if(typeof reject==='function')reject();return;
}
if (deferred.length) resolve(deferred.splice(0, deferred.length));
else if (typeof reject === 'function') reject();
};
}


var isFirstBatch = true;
function loadPart(partLoaded, partEmpty) {
var chunkLimit = isFirstBatch ? 6 : 4;
isFirstBatch = false;
Lampa.Api.partNext(protectedData, chunkLimit, partLoaded, partEmpty);
}

loadPart(onComplete, onError);
return loadPart;
};
};
}









function registerSursSourceOptions() {
if (!Lampa.Params || typeof Lampa.Params.select !== 'function') return false;
try {
var existing = Lampa.Params.values && Lampa.Params.values.source || {};
var options = Object.assign({}, existing, {
'SURS': 'SURS',
'SURS NEW': 'SURS NEW',
'SURS RUS': 'SURS RUS'
});
Lampa.Params.select('source', options, 'tmdb');
window.SURS_PERFORMANCE.source_options_registered = true;
return true;
} catch (error) {
console.warn('[SURS] Cannot register source options:', error);
return false;
}
}



var sursSourceListenerBound = false;
function bindSursSourceChange() {
if (sursSourceListenerBound) return true;
var storageListener = Lampa.Storage && Lampa.Storage.listener;
if (!storageListener || typeof storageListener.follow !== 'function') return false;
storageListener.follow('change', function(event) {
if (!event || event.name !== 'source') return;
sursRecoveryAttempts = 0;
var selected = event.value;
if (selected !== 'SURS' && selected !== 'SURS NEW' &&
selected !== 'SURS RUS') return;
setTimeout(function() {
if (!window.plugin_surs_fixed_ready ||
!Lampa.Storage || Lampa.Storage.get('source') !== selected ||
!sursEnsureSources()) return;
try {
var active = Lampa.Activity && Lampa.Activity.active &&
Lampa.Activity.active();
if (!active || (active.component === 'main' &&
active.source === selected)) return;
var destination = {
url: '', title: 'Главная', component: 'main',
source: selected, page: 1
};
if (active.component === 'main' &&
typeof Lampa.Activity.replace === 'function') {
Lampa.Activity.replace(destination, true);
} else if (Lampa.Activity &&
typeof Lampa.Activity.push === 'function') {
Lampa.Activity.push(destination);
}
window.SURS_PERFORMANCE.source_selection_redirects =
(window.SURS_PERFORMANCE.source_selection_redirects || 0) + 1;
} catch (error) {
console.error('[SURS] Cannot open selected source:', error);
}
}, 40);
});
sursSourceListenerBound = true;
window.SURS_PERFORMANCE.source_change_listener_bound = true;
return true;
}



function isNativeFallbackHomeSource(value) {
return value == null || value === '' || value === 'tmdb' || value === 'surs_mod';
}

var sursBootRecoveryBound = false, sursBootChecked = false;
var sursRecoveryPending = false, sursRecoveryAttempts = 0, sursRecoveryTotal = 0;
var sursOwnedSources = null, sursOwnedParent = null;
var sursLifecycleRecords = typeof WeakMap === 'function' ? new WeakMap() : null;
var sursLastError = '';
function sursActive() {
return Lampa.Activity && Lampa.Activity.active && Lampa.Activity.active();
}
function sursModeSource(mode) {
return mode === 'NEW' ? 'SURS NEW' : mode === 'RUS' ? 'SURS RUS' : 'SURS';
}
function sursIsSource(value) {
return value === 'SURS' || value === 'SURS NEW' || value === 'SURS RUS';
}
function sursRecordLoad(params, mode) {
var record = {source:sursModeSource(mode), state:'LOADING', rows:0, at:Date.now()};
if (sursLifecycleRecords) sursLifecycleRecords.set(params, record);
else try { Object.defineProperty(params, '__surs_load_432', {value:record,configurable:true}); } catch(e) {}
return record;
}
function sursReadLoad(activity) {
if (!activity || typeof activity !== 'object') return null;
return sursLifecycleRecords ? sursLifecycleRecords.get(activity) : activity.__surs_load_432;
}
function sursEnsureSources() {
var api = Lampa.Api && Lampa.Api.sources;
if (!api || !api.tmdb) return false;
if (!sursOwnedSources || sursOwnedParent !== api.tmdb) {
var parent = api.tmdb;
var Main = createSourceTMDB(parent,'MAIN'), New = createSourceTMDB(parent,'NEW'), Rus = createSourceTMDB(parent,'RUS');
sursOwnedSources = {SURS:Object.assign({},parent,new Main()),
'SURS NEW':Object.assign({},parent,new New()), 'SURS RUS':Object.assign({},parent,new Rus())};
sursOwnedSources.surs_mod = sursOwnedSources.SURS;
sursOwnedParent = parent;
}
Object.keys(sursOwnedSources).forEach(function(key) {
if (api[key] !== sursOwnedSources[key]) api[key] = sursOwnedSources[key];
});
return true;
}
function sursTarget(active, selected) {
if (!active || active.component !== 'main' || !sursIsSource(selected)) return '';
if (sursIsSource(active.source)) return active.source;
return isNativeFallbackHomeSource(active.source) ? selected : '';
}
function sursLifecycleCheck(reason) {
if (!window.plugin_surs_fixed_ready) return;
try {
var active = sursActive(), selected = Lampa.Storage.get('source');
var target = sursTarget(active,selected);
if (!target) return;
if (!sursEnsureSources()) return;
var record = sursReadLoad(active);
if (record && record.source === target && active.source === target) {
sursRecoveryAttempts = 0;
sursLastError = '';
return;
}
if (sursRecoveryPending || sursRecoveryAttempts >= 2) {
if (sursRecoveryAttempts >= 2) sursLastError = 'recovery_limit';
return;
}
sursRecoveryPending = true;
setTimeout(function() {
sursRecoveryPending = false;
try {
var current = sursActive(), preference = Lampa.Storage.get('source');
if (preference !== selected || sursTarget(current,preference) !== target ||
(active.activity && current !== active)) return;
var loaded = sursReadLoad(current);
if (loaded && loaded.source === target && current.source === target) return;
if (!sursEnsureSources()) return;
sursRecoveryAttempts++;
sursRecoveryTotal++;
window.SURS_PERFORMANCE.boot_rescue = {from:current.source,to:target,at:Date.now(),reason:reason};
var store=streamHomeService(current.url);
var destination = {url:store?current.url:'',title:store?streamServiceName(store):shelfScopeTitle(target === 'SURS NEW' ? 'NEW' : target === 'SURS RUS' ? 'RUS' : 'MAIN'),component:'main',source:target,page:1};
if (typeof Lampa.Activity.replace === 'function') Lampa.Activity.replace(destination,true);
else Lampa.Activity.push(destination);
} catch(e) { sursLastError = 'recovery_navigation_failed'; console.warn('[SURS] Recovery failed',e); }
},80);
} catch(e) { sursLastError = 'source_registration_failed'; console.warn('[SURS] Lifecycle check failed',e); }
}
function ensureSursActiveOnBoot() {
if (sursBootChecked || sursRecoveryPending) return;
var active = sursActive();
if (!active || typeof active !== 'object' || !active.component) return;
sursBootChecked = true;
sursLifecycleCheck('boot');
}
function handleSursHomeMenuAction(event) {
if (!event || event.type !== 'action' || event.action !== 'main' || !window.plugin_surs_fixed_ready) return;
var active = sursActive(), selected = Lampa.Storage.get('source');
var onSurs = active && active.component === 'main' && sursIsSource(active.source);
if (!sursIsSource(selected) && !onSurs) return;
try {
if (!sursEnsureSources()) return;
sursRecoveryAttempts = 0;
if (selected !== 'SURS') Lampa.Storage.set('source','SURS');
if (typeof event.abort === 'function') event.abort();
var destination = {url:'',source:'SURS',title:'Главная',component:'main',page:1};
if (active && active.component === 'main' && typeof Lampa.Activity.replace === 'function')
Lampa.Activity.replace(destination,true);
else if (Lampa.Activity && typeof Lampa.Activity.push === 'function') Lampa.Activity.push(destination);
window.SURS_PERFORMANCE.native_home_redirects = (window.SURS_PERFORMANCE.native_home_redirects || 0) + 1;
} catch(e) { sursLastError = 'home_navigation_failed'; console.error('[SURS] Cannot open SURS',e); }
}
function scheduleSursBootRecovery() {
if (!sursBootRecoveryBound && Lampa.Listener && Lampa.Listener.follow) {
sursBootRecoveryBound = true;
Lampa.Listener.follow('activity', function(e) {
if (!e) return;
var record=sursReadLoad(e.object);
if(e.type==='destroy'){


if(record&&(!record.slide||record.slide===e.object.activity)){
record.destroyed=true;
record.resume=null;
}
return;
}
if(e.type!=='start'&&e.type!=='archive')return;
if (e.component !== 'main') { sursRecoveryAttempts = 0; return; }
if(record&&typeof record.resume==='function'){
setTimeout(function(){
if(sursActive()===e.object&&sursReadLoad(e.object)===record&&typeof record.resume==='function')record.resume();
},0);
}
if(e.type==='start')setTimeout(function() { sursLifecycleCheck('activity_start'); },0);
});
Lampa.Listener.follow('menu',handleSursHomeMenuAction);
Lampa.Listener.follow('profile',function(e) {
if (!e || e.type !== 'changed') return;
sursRecoveryAttempts = 0;
setTimeout(function() { sursLifecycleCheck('profile_changed'); },0);
});
}
setTimeout(ensureSursActiveOnBoot,0);
setTimeout(ensureSursActiveOnBoot,650);
}
function sursLifecycleDiagnostics() {
var active = sursActive(), record = sursReadLoad(active), api = Lampa.Api && Lampa.Api.sources || {};
var registered = {};
['SURS','SURS NEW','SURS RUS'].forEach(function(key) {
registered[key] = !!sursOwnedSources && api[key] === sursOwnedSources[key];
});
return {version:'4.0.48', ready:!!window.plugin_surs_fixed_ready,
registered:registered, selected:Lampa.Storage.get('source'),
active:active && active.source || '', loader:record && record.source || '',
state:record && record.state || 'NOT_OBSERVED', delivered_rows:record && record.rows || 0,
recovery_attempts:sursRecoveryTotal, recovery_pending:sursRecoveryPending, last_error:sursLastError,
delivery:{hot:window.SURS_PERFORMANCE.hot_us||null,docs:window.SURS_PERFORMANCE.hot_docs||null,
streaming:window.SURS_PERFORMANCE.streaming_discovery||{}},
cache:adaptiveShelfCache?{metrics:adaptiveShelfCache.metrics,size:adaptiveShelfCache.size()}:null};
}
function openSursLifecycleDiagnostics() {
if (!Lampa.Select || !Lampa.Select.show) return;
var d = sursLifecycleDiagnostics(), report = JSON.stringify(d,null,2);
var items = [{title:'SURS Pro '+d.version+' · '+d.state},
{title:'Регистрация: '+(Object.keys(d.registered).every(function(k){return d.registered[k];})?'OK':'ERROR')},
{title:'Выбран: '+(d.selected||'нет')+' · экран: '+(d.active||'нет')},
{title:'Загрузчик: '+(d.loader||'не обнаружен')+' · передано полок: '+d.delivered_rows},
{title:'Восстановлений: '+d.recovery_attempts+' · ошибка: '+(d.last_error||'нет')},
{title:'Восстановить SURS без сброса',action:'recover'},
{title:'Копировать отчёт',action:'copy'}];
function age(value){
var ms=Date.now()-Date.parse(value||'');
return isFinite(ms)&&ms>=0?Math.floor(ms/60000)+' мин':'нет данных';
}
function line(title,entry,cached){
entry=entry||{};
return {title:title+' · '+(entry.status||(cached?'кэш':'нет данных'))+
' · '+age(entry.generated_at||cached&&cached.generated_at)+' · '+(entry.delivery&&entry.delivery.route||entry.route||'источник неизвестен')};
}
items.splice(5,0,line('Hot Discovery',d.delivery.hot,hotReadCached()||hotReadLegacyCached()),line('Документальные',d.delivery.docs,docsCache()));
Object.keys(d.delivery.streaming).forEach(function(slug){items.splice(items.length-2,0,line(slug,d.delivery.streaming[slug]));});
if(d.cache)items.splice(items.length-2,0,{title:'Кэш: '+d.cache.size.entries+' записей · '+d.cache.size.bytes+' байт · попаданий '+d.cache.metrics.hit});
Lampa.Select.show({title:'Диагностика SURS Pro',items:items,onSelect:function(item){
if (item.action === 'recover') {
sursRecoveryAttempts = 0;
sursEnsureSources();
if (Lampa.Storage.get('source') !== 'SURS') Lampa.Storage.set('source','SURS');
else refreshSursHome('MAIN');
} else if (item.action === 'copy') {
console.log('[SURS] '+report);
try {
if (window.navigator && window.navigator.clipboard && window.navigator.clipboard.writeText) {
window.navigator.clipboard.writeText(report).then(function(){Lampa.Noty.show('Отчёт скопирован');},
function(){Lampa.Noty.show('Копирование недоступно; отчёт в консоли');});
} else Lampa.Noty.show('Копирование недоступно; отчёт в консоли');
} catch(e) { Lampa.Noty.show('Копирование недоступно; отчёт в консоли'); }
}
}});
}

function startPlugin() {
if (window.plugin_surs_fixed_ready || window.plugin_surs_fixed_starting) return;
var initStartedAt = Date.now();
if (typeof Lampa === 'undefined' || !Lampa.Api || !Lampa.Api.sources || !Lampa.Api.sources.tmdb) {
if (window.surs_retry_count++ < 66) {
setTimeout(startPlugin, 150);
} else {
console.error('SURS: не удалось дождаться источника TMDB');
}
return;
}
window.plugin_surs_fixed_starting = true;
try {
addPluginStyles();
streamProjectBadgeVisibility();

if (!sursEnsureSources()) throw new Error('SURS sources unavailable');


if (!registerSursSourceOptions()) {
setTimeout(registerSursSourceOptions, 750);
setTimeout(registerSursSourceOptions, 1800);
}


var curSource = Lampa.Storage.get('source');
if (!curSource || curSource === 'tmdb' || curSource === 'surs_mod') {
Lampa.Storage.set('source', 'SURS');
}

if (!bindSursSourceChange()) {
setTimeout(bindSursSourceChange, 750);
}


if (Lampa.SettingsApi) {
Lampa.SettingsApi.addComponent({
component: 'surs',
name: 'SURS: Главный экран',
icon: '<svg height="24" width="24" viewBox="0 0 24 24" fill="#ffffff"><path d="M3 6h18v2H3V6m0 5h18v2H3v-2m0 5h18v2H3v-2Z"/></svg>'
});



Lampa.SettingsApi.addParam({
component: 'surs',
param: { name: 'surs_activate_main', type: 'button' },
field: {
name: 'Открыть главную SURS',
description: 'Выбрать SURS как источник и открыть настроенные полки'
},
onChange: function() {
var selected = Lampa.Storage.get('source');
if (selected !== 'SURS') Lampa.Storage.set('source', 'SURS');
else refreshSursHome('MAIN');
}
});

Lampa.SettingsApi.addParam({
component: 'surs',
param: { name: 'surs_open_editor', type: 'button' },
field: {
name: 'Настройка полок Главного экрана',
description: 'Изменить порядок полок (▲/▼), скрыть лишние или добавить новые'
},
onChange: function() {
openShelfManagerModal('MAIN');
}
});

Lampa.SettingsApi.addParam({
component:'surs',param:{name:'surs_lifecycle_diagnostics',type:'button'},
field:{name:'Диагностика SURS Pro',description:'Регистрация, загрузчик, полки и восстановление'},
onChange:openSursLifecycleDiagnostics
});

Lampa.SettingsApi.addParam({
component: 'surs',
param: {name:'surs_hot_diagnostics',type:'button'},
field: {name:'Диагностика «Горячие новинки США»',
description:'Публикация GitHub Actions, источники, кандидаты, актуальность'},
onChange:openHotDiagnostics
});

Lampa.SettingsApi.addParam({
component: 'surs',
param: { name: 'surs_open_world_editor', type: 'button' },
field: {
name: 'Настроить «Новинки Мир»',
description: 'Отдельные полки мировых новинок, независимо от главной'
},
onChange: function() { openShelfManagerModal('NEW'); }
});
Lampa.SettingsApi.addParam({
component: 'surs',
param: { name: 'surs_open_russia_editor', type: 'button' },
field: {
name: 'Настроить «Новинки Россия»',
description: 'Отдельные российские фильмы и сериалы, не меняя главную'
},
onChange: function() { openShelfManagerModal('RUS'); }
});

Lampa.SettingsApi.addParam({
component: 'surs',
param: { type: 'title' },
field: {
name: 'Кнопки быстрого перехода'
}
});

Lampa.SettingsApi.addParam({
component:'surs',param:{name:'surs_project_badges',type:'trigger',default:true},
field:{name:'Плашки проектов стримингов',description:'Оригинал, производство, совместный проект, заказ и премьера только при подтверждении'},
onChange:function(){streamProjectBadgeVisibility();}
});

SURS_NAV_SETTINGS.forEach(function(option) {
Lampa.SettingsApi.addParam({
component: 'surs',
param: {
name: navButtonSettingKey(option.id),
type: 'trigger',
default: true
},
field: {
name: 'Показывать: ' + option.title,
description: 'Отображение кнопки на главном экране SURS'
},
onChange: function() {


if (Lampa.Noty && typeof Lampa.Noty.show === 'function') {
Lampa.Noty.show('Кнопки сохранены. Откройте главную SURS для обновления.');
}
}
});
});

Lampa.SettingsApi.addParam({
component: 'surs',
param: { name: 'surs_nav_refresh', type: 'button' },
field: {
name: 'Применить расположение кнопок',
description: 'Обновить главный экран после изменения видимости'
},
onChange: function() {
refreshSursHome();
}
});

Lampa.SettingsApi.addParam({
component: 'surs',
param: { name: 'surs_reset_order', type: 'button' },
field: {
name: 'Сбросить порядок по умолчанию',
description: 'Вернуть исходную структуру полок'
},
onChange: function() {
Lampa.Select.show({
title: 'Сбросить полки SURS по умолчанию?',
items: [
{ title: 'Да, сбросить и отключить сторонние полки', action: 'confirm' },
{ title: 'Отмена', action: 'cancel' }
],
onSelect: function(choice) {
if (choice.action === 'confirm') {
if (executeBulletproofReset()) {
Lampa.Noty.show('Восстановлены 9 активных полок из 23');
refreshSursHome();
}
}
},
onBack: function() { Lampa.Controller.toggle('settings'); }
});
}
});
}


patchContentRows();
loadDiscoveredFromStorage();


function setupMainMenuIntegration() {
try {
var menuList = $('.menu .menu__list').eq(0);
if (!menuList.length) return;

var mainButton = $('.menu__item[data-action="main"]');

if (mainButton.length && !mainButton.hasClass('surs-customized')) {
mainButton.addClass('surs-customized');
}


if (!$('.menu__item[data-action="surs-manager"]').length) {
var managerBtn = $('<li class="menu__item selector" data-action="surs-manager">' +
'<div class="menu__ico">' + buttonIcons.surs_shelf_manager + '</div>' +
'<div class="menu__text">Порядок полок</div>' +
'</li>');
managerBtn.on('hover:enter click', function(e) {
if (e && e.stopPropagation) e.stopPropagation();
openShelfManagerModal();
});
var settingsBtn = $('.menu__item[data-action="settings"]');
if (settingsBtn.length) {
settingsBtn.before(managerBtn);
} else {
menuList.append(managerBtn);
}
}
} catch (e) {
console.error('SURS: Ошибка в setupMainMenuIntegration', e);
}
}

setTimeout(setupMainMenuIntegration, 400);
Lampa.Listener.follow('activity', function(e) {
if (e.type === 'start') setTimeout(setupMainMenuIntegration, 300);
});
Lampa.Listener.follow('profile', function(e) {
if (e.type === 'changed') setTimeout(setupMainMenuIntegration, 300);
});


window.plugin_surs_fixed_ready = true;
window.surs_retry_count = 0;
window.SURS_PERFORMANCE.ready_at = Date.now();
window.SURS_PERFORMANCE.init_ms = Date.now() - initStartedAt;
scheduleSursBootRecovery();
kp8PreloadEnabledSource();
console.log('SURS Pro v4.0.48 (Hot Discovery 6.0) успешно инициализирован.');
} catch(err) {
console.error('[SURS] Ошибка запуска, повторная попытка:', err);
if (window.surs_retry_count++ < 10) {
setTimeout(startPlugin, 1000);
} else {
console.error('[SURS] Не удалось завершить инициализацию');
}
} finally {
window.plugin_surs_fixed_starting = false;
}
}


window.openSursShelfManager = openShelfManagerModal;
window.LampaShelfManager = {
open: openShelfManagerModal,
register: registerDiscoveredShelf,
rescan: function(notify) { return runAutoDiscovery(notify !== false); },
getAllShelves: getAllAvailableShelves,
getSavedShelves: getSavedShelves,
saveShelves: saveShelves,
resetDefaults: function(scope) {
var name = normalizeShelfScope(scope);
var defaults = executeBulletproofReset(name);
if (defaults) refreshSursHome(name);
return defaults;
},
getDefaultSectionShelves: getDefaultSectionShelves,
hotDiagnostics: function(){return window.SURS_PERFORMANCE.hot_us||{};},
openHotDiagnostics: openHotDiagnostics,
lifecycleDiagnostics: sursLifecycleDiagnostics,
version: '4.0.48'
};


if (window.appready || (typeof Lampa !== 'undefined' && Lampa.Activity && Lampa.Activity.active && Lampa.Activity.active())) {
startPlugin();
} else if (typeof Lampa !== 'undefined' && Lampa.Listener && typeof Lampa.Listener.follow === 'function') {
Lampa.Listener.follow('app', function (e) {
if (e.type === 'ready') startPlugin();
});
} else {

startPlugin();
}
})();
