import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(import.meta.dirname, '..');
const srcDir = path.join(rootDir, 'src');
const shared = require(path.join(srcDir, 'shared.js'));
const logic = require(path.join(srcDir, 'logic.js'));

const SHARED_SRC = fs.readFileSync(path.join(srcDir, 'shared.js'), 'utf8');
const YT_PLAYLIST_SRC = fs.readFileSync(path.join(srcDir, 'yt_playlist.js'), 'utf8');
const CONTENT_SRC = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');

function runYouTubeBundle(context) {
    vm.runInNewContext(SHARED_SRC, context);
    vm.runInNewContext(YT_PLAYLIST_SRC, context);
    vm.runInNewContext(CONTENT_SRC, context);
}

// ---------------------------------------------------------------------------
// 1. Pure logic tests (logic.js)
// ---------------------------------------------------------------------------

test('classifyRoute detects all YouTube route categories accurately', () => {
    assert.equal(logic.classifyRoute('https://www.youtube.com/'), 'home');
    assert.equal(logic.classifyRoute('https://www.youtube.com/index.html'), 'home');
    assert.equal(logic.classifyRoute('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'watch');
    assert.equal(logic.classifyRoute('https://www.youtube.com/results?search_query=rust'), 'results');
    assert.equal(logic.classifyRoute('https://www.youtube.com/playlist?list=PL123'), 'playlist');
    assert.equal(logic.classifyRoute('https://www.youtube.com/feed/playlists'), 'playlists_feed');
    assert.equal(logic.classifyRoute('https://www.youtube.com/feed/library'), 'playlists_feed');
    assert.equal(logic.classifyRoute('https://www.youtube.com/feed/subscriptions'), 'blocked_feed');
    assert.equal(logic.classifyRoute('https://www.youtube.com/feed/explore'), 'blocked_feed');
    assert.equal(logic.classifyRoute('https://www.youtube.com/feed/trending'), 'blocked_feed');
    assert.equal(logic.classifyRoute('https://www.youtube.com/gaming'), 'blocked_feed');
    assert.equal(logic.classifyRoute('https://www.youtube.com/shorts/abc123XYZ'), 'shorts');
    assert.equal(logic.classifyRoute('https://www.youtube.com/@mkbhd'), 'channel');
    assert.equal(logic.classifyRoute('https://www.youtube.com/channel/UC123'), 'channel');
    assert.equal(logic.classifyRoute('https://www.youtube.com/account'), 'other');
});

test('getShortsRedirectUrl rewrites /shorts/<id> to /watch?v=<id> and preserves params', () => {
    assert.equal(
        logic.getShortsRedirectUrl('https://www.youtube.com/shorts/abc123XYZ'),
        '/watch?v=abc123XYZ'
    );
    assert.equal(
        logic.getShortsRedirectUrl('/shorts/abc123XYZ/?t=15&feature=share'),
        '/watch?v=abc123XYZ&t=15'
    );
    assert.equal(logic.getShortsRedirectUrl('/shorts/'), '/');
    assert.equal(logic.getShortsRedirectUrl('https://www.youtube.com/watch?v=abc123XYZ'), null);
    assert.equal(logic.getShortsRedirectUrl('/results?search_query=shorts'), null);
});

test('isMixPlaylistUrl distinguishes RD mixes from real playlists', () => {
    assert.equal(logic.isMixPlaylistUrl('/watch?v=123&list=RD12345'), true);
    assert.equal(logic.isMixPlaylistUrl('https://www.youtube.com/watch?v=123&list=RDMMabc'), true);
    assert.equal(logic.isMixPlaylistUrl('/playlist?list=PL_real_playlist_123'), false);
    assert.equal(logic.isMixPlaylistUrl('/watch?v=123&list=WL'), false);
    assert.equal(logic.isMixPlaylistUrl('/watch?v=123'), false);
});

test('hasWatchPlaylistParam detects playlist playback only on /watch with non-empty list', () => {
    assert.equal(logic.hasWatchPlaylistParam('https://www.youtube.com/watch?v=1&list=PLabc'), true);
    assert.equal(logic.hasWatchPlaylistParam('https://www.youtube.com/watch?v=1&list='), false);
    assert.equal(logic.hasWatchPlaylistParam('https://www.youtube.com/watch?v=1'), false);
    assert.equal(logic.hasWatchPlaylistParam('https://www.youtube.com/playlist?list=PLabc'), false);
});

test('isShortsLabel and isCreateButtonLabel handle English and Russian labels', () => {
    assert.equal(logic.isShortsLabel('Shorts'), true);
    assert.equal(logic.isShortsLabel('  shorts  '), true);
    assert.equal(logic.isShortsLabel('Videos'), false);

    assert.equal(logic.isCreateButtonLabel('Create'), true);
    assert.equal(logic.isCreateButtonLabel('Создать'), true);
    assert.equal(logic.isCreateButtonLabel('Создать видео или запись'), true);
    assert.equal(logic.isCreateButtonLabel('Notifications'), false);
    assert.equal(logic.isCreateButtonLabel('Уведомления'), false);

    assert.equal(logic.isSearchClutterLabel('Очистить поисковый запрос'), true);
    assert.equal(logic.isSearchClutterLabel('Clear search query'), true);
    assert.equal(logic.isSearchClutterLabel('Экранная клавиатура'), true);
    assert.equal(logic.isSearchClutterLabel('Голосовой поиск'), true);
    assert.equal(logic.isSearchClutterLabel('Введите запрос'), false);
    assert.equal(logic.isSearchClutterLabel('Search'), false);

    assert.equal(logic.isWatchActionClutterLabel('Скачать'), true);
    assert.equal(logic.isWatchActionClutterLabel('Download'), true);
    assert.equal(logic.isWatchActionClutterLabel('Ещё'), true);
    assert.equal(logic.isWatchActionClutterLabel('Другие действия'), true);
    assert.equal(logic.isWatchActionClutterLabel('More actions'), true);
    assert.equal(logic.isWatchActionClutterLabel('Поделиться'), false);
    assert.equal(logic.isWatchActionClutterLabel('Сохранить'), false);

    assert.equal(logic.isDescriptionClutterHeading('Сведения о видео\nДата\n13 окт.'), true);
    assert.equal(logic.isDescriptionClutterHeading('Video details'), true);
    assert.equal(logic.isDescriptionClutterHeading('О канале'), true);
    assert.equal(logic.isDescriptionClutterHeading('This is a song submission'), false);

    assert.equal(logic.isCommentTranslateLabel('Перевести на русский'), true);
    assert.equal(logic.isCommentTranslateLabel('Translate to English'), true);
    assert.equal(logic.isCommentTranslateLabel('Показать оригинал'), true);
    assert.equal(logic.isCommentTranslateLabel('Ответить'), false);
});

test('playlist HTML, InnerTube continuation, header count, and cookie parsers work accurately', () => {
    assert.deepEqual(logic.parsePlaylistHeaderCounts('1 / 220'), { currentIndex: 1, totalCount: 220 });
    assert.deepEqual(logic.parsePlaylistHeaderCounts('14 видео из 350'), { currentIndex: 14, totalCount: 350 });
    assert.equal(logic.parsePlaylistHeaderCounts('no numbers'), null);

    const mockInitialObj = {
        contents: {
            twoColumnBrowseResultsRenderer: {
                tabs: [
                    {
                        tabRenderer: {
                            content: {
                                sectionListRenderer: {
                                    contents: [
                                        {
                                            itemSectionRenderer: {
                                                contents: [
                                                    {
                                                        playlistVideoListRenderer: {
                                                            contents: [
                                                                {
                                                                    playlistVideoRenderer: {
                                                                        videoId: 'vid1',
                                                                        index: { simpleText: '1' },
                                                                        title: {
                                                                            runs: [{ text: 'Song {with} "braces"' }]
                                                                        },
                                                                        shortBylineText: {
                                                                            runs: [{ text: 'Artist 1' }]
                                                                        }
                                                                    }
                                                                },
                                                                {
                                                                    continuationItemRenderer: {
                                                                        continuationEndpoint: {
                                                                            continuationCommand: {
                                                                                token: 'PAGE_2_TOKEN'
                                                                            }
                                                                        }
                                                                    }
                                                                }
                                                            ]
                                                        }
                                                    }
                                                ]
                                            }
                                        }
                                    ]
                                }
                            }
                        }
                    }
                ]
            }
        }
    };
    const mockHtml = `
        <script>ytcfg.set({"INNERTUBE_API_KEY":"TEST_KEY","INNERTUBE_CLIENT_VERSION":"2.20260101.00.00","VISITOR_DATA":"VIS123","HL":"ru","GL":"RU","SESSION_INDEX":"1"});</script>
        <script>var ytInitialData = ${JSON.stringify(mockInitialObj)};</script>
    `;

    const parsed = logic.parsePlaylistPageHtml(mockHtml);
    assert.equal(parsed.apiKey, 'TEST_KEY');
    assert.equal(parsed.clientVersion, '2.20260101.00.00');
    assert.equal(parsed.visitorData, 'VIS123');
    assert.equal(parsed.hl, 'ru');
    assert.equal(parsed.sessionIndex, '1');

    const page1 = logic.parsePlaylistBrowsePayload(parsed.initialData, 1);
    assert.equal(page1.videos.length, 1);
    assert.equal(page1.videos[0].videoId, 'vid1');
    assert.equal(page1.videos[0].title, 'Song {with} "braces"');
    assert.equal(page1.videos[0].author, 'Artist 1');
    assert.equal(page1.continuationToken, 'PAGE_2_TOKEN');

    const page2Payload = {
        onResponseReceivedActions: [
            {
                appendContinuationItemsAction: {
                    continuationItems: [
                        {
                            playlistVideoRenderer: {
                                videoId: 'vid201',
                                index: { simpleText: '201' },
                                title: { simpleText: 'Track 201' },
                                shortBylineText: { runs: [{ text: 'Artist 201' }] }
                            }
                        }
                    ]
                }
            }
        ]
    };
    const page2 = logic.parsePlaylistBrowsePayload(page2Payload, 201);
    assert.equal(page2.videos.length, 1);
    assert.equal(page2.videos[0].index, 201);
    assert.equal(page2.videos[0].title, 'Track 201');
    assert.equal(page2.continuationToken, null);

    assert.equal(logic.getCookieValue('foo=bar; SAPISID=secret123; baz=qux', 'SAPISID'), 'secret123');
    assert.equal(logic.getCookieValue('foo=bar', 'SAPISID'), '');
});

// ---------------------------------------------------------------------------
// 2. Manifest & CSS structural tests
// ---------------------------------------------------------------------------

test('manifest.json is valid MV3 with MAIN-world bridges, translator, popup, and content scripts at document_start', () => {
    const raw = fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(raw);

    assert.equal(manifest.manifest_version, 3);
    assert.ok(manifest.permissions.includes('storage'));
    assert.ok(manifest.host_permissions.includes('https://translate.googleapis.com/*'));
    assert.equal(manifest.action.default_popup, 'src/popup.html');
    assert.equal(manifest.background.service_worker, 'src/background.js');
    assert.equal(manifest.content_scripts.length, 5);

    const bridge = manifest.content_scripts[0];
    assert.equal(bridge.run_at, 'document_start');
    assert.equal(bridge.world, 'MAIN');
    assert.deepEqual(bridge.js, ['src/page_bridge.js']);

    const cs = manifest.content_scripts[1];
    assert.equal(cs.run_at, 'document_start');
    assert.deepEqual(cs.js, ['src/shared.js', 'src/logic.js', 'src/yt_playlist.js', 'src/content.js']);
    assert.deepEqual(cs.css, ['src/styles.css']);
    assert.ok(cs.matches.includes('*://*.youtube.com/*'));

    const xBridge = manifest.content_scripts[2];
    assert.equal(xBridge.run_at, 'document_start');
    assert.equal(xBridge.world, 'MAIN');
    assert.deepEqual(xBridge.js, ['src/x_logic.js', 'src/x_bridge.js']);
    assert.ok(xBridge.matches.includes('*://*.x.com/*'));

    const xCs = manifest.content_scripts[3];
    assert.equal(xCs.run_at, 'document_start');
    assert.deepEqual(xCs.js, ['src/shared.js', 'src/challenge_logic.js', 'src/challenge_ui.js', 'src/x_content.js']);
    assert.deepEqual(xCs.css, ['src/x_styles.css']);

    const trCs = manifest.content_scripts[4];
    assert.equal(trCs.run_at, 'document_end');
    assert.deepEqual(trCs.js, ['src/translate_logic.js', 'src/translate_content.js']);
    assert.ok(trCs.matches.includes('*://*.youtube.com/*'));
    assert.ok(trCs.matches.includes('*://*.x.com/*'));
});

test('styles.css has balanced braces and protects comments/playlists while hiding distractions', () => {
    const css = fs.readFileSync(path.join(srcDir, 'styles.css'), 'utf8');
    const openBraces = (css.match(/\{/g) || []).length;
    const closeBraces = (css.match(/\}/g) || []).length;
    assert.equal(openBraces, closeBraces, 'CSS braces must be balanced');
    assert.ok(openBraces > 10);

    // Must never hide #comments
    assert.equal(/#comments\s*\{[^}]*display:\s*none/i.test(css), false);
    // Must keep playlist panel safe inside #secondary
    assert.ok(css.includes(':not(:has(ytd-playlist-panel-renderer))'));
    assert.ok(css.includes(':not(ytd-playlist-panel-renderer *)'));
    // Must center #center on home and style #ytf-playlists-btn
    assert.ok(css.includes('html[data-ytf-route="home"] ytd-masthead #center'));
    assert.ok(css.includes('#ytf-playlists-btn'));
    // Must hide modern Shorts view models
    assert.ok(css.includes('ytm-shorts-lockup-view-model'));
    assert.ok(css.includes('grid-shelf-view-model'));
    // Must hide loading skeletons, home scrollbar, dark-theme button contrast, and search suggestions
    assert.ok(css.includes('#home-page-skeleton'));
    assert.ok(css.includes('#masthead-skeleton'));
    assert.ok(css.includes('#guide-skeleton'));
    assert.ok(css.includes('overflow: hidden !important'));
    assert.ok(css.includes('html[data-ytf-theme="dark"] #ytf-playlists-btn'));
    assert.ok(css.includes('.ytSearchboxComponentSuggestionsContainer'));
    assert.equal(css.includes('tp-yt-iron-dropdown:has([role="listbox"])'), false);
    // Must center #center on non-home pages and hide voice/clear/keyboard clutter
    assert.ok(css.includes('html[data-ytf-route]:not([data-ytf-route="home"]) ytd-masthead #center'));
    assert.ok(css.includes('.ytSearchboxComponentClearButton'));
    assert.ok(css.includes('#voice-search-button'));
    assert.ok(css.includes('ytd-download-button-renderer'));
    assert.ok(css.includes('ytd-video-description-infocards-section-renderer'));
    assert.ok(css.includes('ytd-tri-state-button-view-model.translate-button'));
    assert.ok(css.includes('ytd-comment-view-model #main > #expander'));
    assert.ok(css.includes('ytd-playlist-panel-video-renderer ytd-thumbnail-overlay-resume-playback-renderer'));
    assert.ok(css.includes('ytd-playlist-panel-video-renderer ytd-thumbnail-overlay-time-status-renderer'));
    assert.ok(css.includes('ytd-playlist-panel-renderer#playlist'));
});

// ---------------------------------------------------------------------------
// 3. Content script DOM sandbox tests (content.js)
// ---------------------------------------------------------------------------

function createMockEnvironment(initialHref) {
    const replacedUrls = [];
    const assignedUrls = [];
    const windowListeners = new Map();
    const docListeners = new Map();

    class MockElement {
        constructor(tagName) {
            this.tagName = tagName.toUpperCase();
            this.id = '';
            this.dataset = {};
            this.attributes = new Map();
            this.children = [];
            this.parentElement = null;
            this.textContent = '';
            this._innerHTML = '';
            this.clickedCount = 0;
            this.listeners = new Map();
            this.dispatchedEvents = [];
            this.classList = {
                contains: (cls) => (this.getAttribute('class') || '').split(/\s+/).includes(cls)
            };
        }
        dispatchEvent(ev) {
            this.dispatchedEvents.push(ev);
            for (const fn of this.listeners.get(ev.type) || []) {
                fn(ev);
            }
            return true;
        }
        blur() {
            this.blurredCount = (this.blurredCount || 0) + 1;
            if (mockDoc.activeElement === this) {
                mockDoc.activeElement = null;
            }
        }
        setAttribute(k, v) {
            this.attributes.set(k, String(v));
            if (k === 'id') this.id = String(v);
        }
        getAttribute(k) {
            return this.attributes.has(k) ? this.attributes.get(k) : null;
        }
        hasAttribute(k) {
            return this.attributes.has(k);
        }
        appendChild(child) {
            child.parentElement = this;
            this.children.push(child);
            return child;
        }
        get firstChild() {
            return this.children[0] || null;
        }
        get firstElementChild() {
            return this.children[0] || null;
        }
        get nextSibling() {
            if (!this.parentElement) return null;
            const idx = this.parentElement.children.indexOf(this);
            return idx !== -1 ? this.parentElement.children[idx + 1] || null : null;
        }
        insertBefore(child, ref) {
            child.parentElement = this;
            const idx = ref ? this.children.indexOf(ref) : -1;
            if (idx === -1) {
                this.children.push(child);
            } else {
                this.children.splice(idx, 0, child);
            }
            return child;
        }
        remove() {
            if (this.parentElement) {
                this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
                this.parentElement = null;
            }
        }
        set innerHTML(val) {
            this._innerHTML = String(val);
        }
        get innerHTML() {
            return this._innerHTML;
        }
        click() {
            this.clickedCount += 1;
            if (this.getAttribute('aria-checked') === 'true') {
                this.setAttribute('aria-checked', 'false');
            }
        }
        addEventListener(type, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push(fn);
        }
        matches(sel) {
            return sel.split(',').some((s) => matchesSimpleSelector(this, s.trim()));
        }
        closest(sel) {
            let cur = this;
            while (cur) {
                if (cur.matches(sel)) return cur;
                cur = cur.parentElement;
            }
            return null;
        }
        querySelector(sel) {
            return this.querySelectorAll(sel)[0] || null;
        }
        querySelectorAll(sel) {
            const parts = sel.split(',').map((s) => s.trim());
            const results = [];
            const visit = (node) => {
                for (const child of node.children) {
                    if (parts.some((p) => matchesSimpleSelector(child, p))) {
                        results.push(child);
                    }
                    visit(child);
                }
            };
            visit(this);
            return results;
        }
    }

    function matchesSimpleSelector(el, selector) {
        if (selector === '#avatar-btn') return el.id === 'avatar-btn';
        if (selector === 'ytd-notification-topbar-button-renderer') {
            return el.tagName === 'YTD-NOTIFICATION-TOPBAR-BUTTON-RENDERER';
        }
        if (selector === 'ytd-masthead #center') {
            return el.id === 'center' && el.parentElement && el.parentElement.tagName === 'YTD-MASTHEAD';
        }
        if (selector === 'ytd-masthead #end') {
            return el.id === 'end' && el.parentElement && el.parentElement.tagName === 'YTD-MASTHEAD';
        }
        if (selector === 'ytd-button-renderer') return el.tagName === 'YTD-BUTTON-RENDERER';
        if (selector === 'ytd-topbar-menu-button-renderer') return el.tagName === 'YTD-TOPBAR-MENU-BUTTON-RENDERER';
        if (selector === 'yt-button-shape') return el.tagName === 'YT-BUTTON-SHAPE';
        if (selector === 'button[aria-label]') return el.tagName === 'BUTTON' && el.hasAttribute('aria-label');
        if (selector === 'a[aria-label]') return el.tagName === 'A' && el.hasAttribute('aria-label');
        if (selector === '[title]') return el.hasAttribute('title');
        if (selector === 'button') return el.tagName === 'BUTTON';
        if (selector === 'a') return el.tagName === 'A';
        if (selector === 'yt-chip-cloud-chip-renderer') return el.tagName === 'YT-CHIP-CLOUD-CHIP-RENDERER';
        if (selector === 'ytd-playlist-renderer') return el.tagName === 'YTD-PLAYLIST-RENDERER';
        if (selector === 'yt-lockup-view-model') return el.tagName === 'YT-LOCKUP-VIEW-MODEL';
        if (selector === 'ytd-radio-renderer') return el.tagName === 'YTD-RADIO-RENDERER';
        if (selector === 'a[href*="list="]') {
            return el.tagName === 'A' && (el.getAttribute('href') || '').includes('list=');
        }
        if (selector === '#secondary ytd-playlist-panel-renderer') {
            return el.tagName === 'YTD-PLAYLIST-PANEL-RENDERER' && el.parentElement?.id === 'secondary';
        }
        if (selector === '#secondary ytd-item-section-renderer') {
            return el.tagName === 'YTD-ITEM-SECTION-RENDERER' && el.parentElement?.id === 'secondary';
        }
        if (selector === 'ytd-playlist-panel-renderer') {
            return el.tagName === 'YTD-PLAYLIST-PANEL-RENDERER';
        }
        if (selector === 'button[data-tooltip-target-id="ytp-autonav-toggle-button"]') {
            return (
                el.tagName === 'BUTTON' &&
                el.getAttribute('data-tooltip-target-id') === 'ytp-autonav-toggle-button'
            );
        }
        if (selector === '.ytp-autonav-toggle-button') {
            return (el.getAttribute('class') || '').includes('ytp-autonav-toggle-button');
        }
        if (selector === '.ytp-autonav-endscreen-upnext-cancel-button') {
            return (el.getAttribute('class') || '').includes('ytp-autonav-endscreen-upnext-cancel-button');
        }
        if (selector === 'ytd-watch-flexy') {
            return el.tagName === 'YTD-WATCH-FLEXY';
        }
        if (selector === '.ytp-size-button') {
            return el.classList.contains('ytp-size-button');
        }
        if (selector === 'video.html5-main-video') {
            return el.tagName === 'VIDEO' && (el.getAttribute('class') || '').includes('html5-main-video');
        }
        if (selector === 'ytd-app[dark]' || selector === '[darker-dark-theme]') {
            return el.hasAttribute('dark') || el.hasAttribute('darker-dark-theme');
        }
        if (selector === 'yt-searchbox input') {
            return el.tagName === 'INPUT' && el.parentElement?.tagName === 'YT-SEARCHBOX';
        }
        if (selector === 'ytd-searchbox input') {
            return el.tagName === 'INPUT' && el.parentElement?.tagName === 'YTD-SEARCHBOX';
        }
        if (selector === 'input#search') {
            return el.tagName === 'INPUT' && el.id === 'search';
        }
        if (selector === 'ytd-masthead #center button') {
            return el.tagName === 'BUTTON' && hasAncestor(el, (a) => a.id === 'center' && a.parentElement?.tagName === 'YTD-MASTHEAD');
        }
        if (selector === 'ytd-masthead #center a:not(#ytf-playlists-btn)') {
            return el.tagName === 'A' && el.id !== 'ytf-playlists-btn' && hasAncestor(el, (a) => a.id === 'center' && a.parentElement?.tagName === 'YTD-MASTHEAD');
        }
        if (selector === 'ytd-masthead #center .gsst_a') {
            return (el.getAttribute('class') || '').includes('gsst_a') && hasAncestor(el, (a) => a.id === 'center' && a.parentElement?.tagName === 'YTD-MASTHEAD');
        }
        if (selector === 'ytd-masthead #center [id^="gs_ok"]') {
            return (el.id || '').startsWith('gs_ok') && hasAncestor(el, (a) => a.id === 'center' && a.parentElement?.tagName === 'YTD-MASTHEAD');
        }
        if (selector === 'ytd-watch-metadata #actions button') {
            return el.tagName === 'BUTTON' && hasAncestor(el, (a) => a.id === 'actions') && hasAncestor(el, (a) => a.tagName === 'YTD-WATCH-METADATA');
        }
        if (selector === 'ytd-watch-metadata #actions a') {
            return el.tagName === 'A' && hasAncestor(el, (a) => a.id === 'actions') && hasAncestor(el, (a) => a.tagName === 'YTD-WATCH-METADATA');
        }
        if (selector === 'ytd-download-button-renderer') return el.tagName === 'YTD-DOWNLOAD-BUTTON-RENDERER';
        if (selector === 'yt-button-view-model') return el.tagName === 'YT-BUTTON-VIEW-MODEL';
        if (selector === 'ytd-structured-description-content-renderer > #items > *') {
            return el.parentElement?.id === 'items' && el.parentElement?.parentElement?.tagName === 'YTD-STRUCTURED-DESCRIPTION-CONTENT-RENDERER';
        }
        if (selector === 'ytd-structured-description-content-renderer > *') {
            return el.parentElement?.tagName === 'YTD-STRUCTURED-DESCRIPTION-CONTENT-RENDERER';
        }
        if (selector === 'ytd-macro-markers-list-item-renderer') {
            return el.tagName === 'YTD-MACRO-MARKERS-LIST-ITEM-RENDERER';
        }
        if (selector === 'ytd-ticket-shelf-renderer') {
            return el.tagName === 'YTD-TICKET-SHELF-RENDERER';
        }
        if (selector === 'yt-ticket-shelf-view-model') {
            return el.tagName === 'YT-TICKET-SHELF-VIEW-MODEL';
        }
        if (selector === '#ticket-shelf') {
            return el.id === 'ticket-shelf';
        }
        if (selector === 'ytd-comment-view-model ytd-tri-state-button-view-model') {
            return el.tagName === 'YTD-TRI-STATE-BUTTON-VIEW-MODEL' && hasAncestor(el, (a) => a.tagName === 'YTD-COMMENT-VIEW-MODEL');
        }
        if (selector === 'ytd-comment-renderer ytd-tri-state-button-view-model') {
            return el.tagName === 'YTD-TRI-STATE-BUTTON-VIEW-MODEL' && hasAncestor(el, (a) => a.tagName === 'YTD-COMMENT-RENDERER');
        }
        if (selector === 'ytd-comment-view-model tp-yt-paper-button') {
            return el.tagName === 'TP-YT-PAPER-BUTTON' && hasAncestor(el, (a) => a.tagName === 'YTD-COMMENT-VIEW-MODEL');
        }
        if (selector === 'ytd-comment-view-model button') {
            return el.tagName === 'BUTTON' && hasAncestor(el, (a) => a.tagName === 'YTD-COMMENT-VIEW-MODEL');
        }
        if (selector === '#items.playlist-items' || selector === '#items') {
            return el.id === 'items';
        }
        if (selector === 'ytd-playlist-panel-video-renderer') {
            return el.tagName === 'YTD-PLAYLIST-PANEL-VIDEO-RENDERER';
        }
        if (selector === '.index-message-wrapper' || selector === '.index-message') {
            return (el.getAttribute('class') || '').includes('index-message');
        }
        if (selector === 'a[href*="v="]') {
            return el.tagName === 'A' && (el.getAttribute('href') || '').includes('v=');
        }
        if (selector === '#index') {
            return el.id === 'index';
        }
        if (selector === '[dragging]' || selector === '[is-dragging]' || selector === '.dragging') {
            return (
                el.hasAttribute('dragging') ||
                el.hasAttribute('is-dragging') ||
                (el.getAttribute('class') || '').includes('dragging')
            );
        }
        if (selector === 'a[href]') {
            return el.tagName === 'A' && el.hasAttribute('href');
        }
        if (selector === 'ytd-app') {
            return el.tagName === 'YTD-APP';
        }
        if (selector === '.ytf-playlist-extra-item') {
            return el.classList.contains('ytf-playlist-extra-item');
        }
        if (selector === '.ytf-playlist-extra-index') {
            return el.classList.contains('ytf-playlist-extra-index');
        }
        if (selector === '[data-ytf-hidden="true"]') {
            return el.dataset?.ytfHidden === 'true';
        }
        return false;
    }

    function hasAncestor(el, predicate) {
        let cur = el.parentElement;
        while (cur) {
            if (predicate(cur)) return true;
            cur = cur.parentElement;
        }
        return false;
    }

    const documentElement = new MockElement('html');
    const body = new MockElement('body');
    documentElement.appendChild(body);

    const mockDoc = {
        readyState: 'complete',
        documentElement,
        body,
        activeElement: null,
        createElement: (tag) => new MockElement(tag),
        getElementById: (id) => {
            const visit = (node) => {
                if (node.id === id) return node;
                for (const c of node.children) {
                    const found = visit(c);
                    if (found) return found;
                }
                return null;
            };
            return visit(documentElement);
        },
        querySelector: (sel) => documentElement.querySelector(sel),
        querySelectorAll: (sel) => documentElement.querySelectorAll(sel),
        addEventListener: (type, fn) => {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        }
    };

    const mockWindow = {
        location: {
            href: initialHref,
            replace: (u) => {
                replacedUrls.push(u);
                mockWindow.location.href = new URL(u, 'https://www.youtube.com').href;
            },
            assign: (u) => {
                assignedUrls.push(u);
                mockWindow.location.href = new URL(u, 'https://www.youtube.com').href;
            }
        },
        addEventListener: (type, fn) => {
            if (!windowListeners.has(type)) windowListeners.set(type, []);
            windowListeners.get(type).push(fn);
        },
        dispatchEvent: (ev) => {
            for (const fn of windowListeners.get(ev.type) || []) {
                fn(ev);
            }
            return true;
        }
    };

    class MockCustomEvent {
        constructor(type, init = {}) {
            this.type = type;
            this.detail = init.detail;
            this.bubbles = Boolean(init.bubbles);
            this.cancelable = Boolean(init.cancelable);
        }
    }

    const context = {
        globalThis: { YTFLogic: logic },
        window: mockWindow,
        document: mockDoc,
        Element: MockElement,
        CustomEvent: MockCustomEvent,
        requestAnimationFrame: (fn) => fn(),
        setTimeout,
        clearTimeout,
        URL,
        URLSearchParams
    };
    context.globalThis.window = mockWindow;

    return {
        MockElement,
        context,
        mockDoc,
        mockWindow,
        replacedUrls,
        assignedUrls,
        emitWindow: (type, eventObj = {}) => {
            for (const fn of windowListeners.get(type) || []) {
                fn(eventObj);
            }
        },
        emitDoc: (type, eventObj = {}) => {
            for (const fn of docListeners.get(type) || []) {
                fn(eventObj);
            }
        }
    };
}

test('content.js immediately redirects /shorts/<id> at document_start', () => {
    const env = createMockEnvironment('https://www.youtube.com/shorts/xyz987?t=12');
    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);

    assert.deepEqual(env.replacedUrls, ['/watch?v=xyz987&t=12']);
});

test('content.js injects Playlists button, filters Create/Mix/Shorts, and kills autoplay off-playlist', () => {
    const env = createMockEnvironment('https://www.youtube.com/');
    const { MockElement, mockDoc, mockWindow } = env;

    // Build minimal YouTube masthead
    const masthead = new MockElement('ytd-masthead');
    const center = new MockElement('div');
    center.setAttribute('id', 'center');
    const end = new MockElement('div');
    end.setAttribute('id', 'end');

    const createBtnWrap = new MockElement('ytd-button-renderer');
    const createBtn = new MockElement('button');
    createBtn.setAttribute('aria-label', 'Создать');
    createBtnWrap.appendChild(createBtn);

    const bell = new MockElement('ytd-notification-topbar-button-renderer');
    const avatarWrap = new MockElement('ytd-topbar-menu-button-renderer');
    const avatarBtn = new MockElement('button');
    avatarBtn.setAttribute('id', 'avatar-btn');
    avatarWrap.appendChild(avatarBtn);

    end.appendChild(createBtnWrap);
    end.appendChild(bell);
    end.appendChild(avatarWrap);
    masthead.appendChild(center);
    masthead.appendChild(end);
    mockDoc.body.appendChild(masthead);

    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);

    // 1. Home route + Playlists button injected once + Create button hidden (bell & avatar kept)
    assert.equal(mockDoc.documentElement.dataset.ytfRoute, 'home');
    const playlistsBtn = mockDoc.getElementById('ytf-playlists-btn');
    assert.ok(playlistsBtn);
    assert.equal(playlistsBtn.getAttribute('href'), '/feed/playlists');
    assert.equal(createBtnWrap.dataset.ytfHidden, 'true');
    assert.equal(bell.dataset.ytfHidden, undefined);
    assert.equal(avatarWrap.dataset.ytfHidden, undefined);

    // 2. Navigate to search results with Shorts chip and RD-mix
    mockWindow.location.href = 'https://www.youtube.com/results?search_query=music';
    const shortsChip = new MockElement('yt-chip-cloud-chip-renderer');
    shortsChip.textContent = 'Shorts';
    const videosChip = new MockElement('yt-chip-cloud-chip-renderer');
    videosChip.textContent = 'Видео';

    const mixCard = new MockElement('yt-lockup-view-model');
    const mixLink = new MockElement('a');
    mixLink.setAttribute('href', '/watch?v=1&list=RDMM1');
    mixCard.appendChild(mixLink);

    const realPlaylistCard = new MockElement('ytd-playlist-renderer');
    const realLink = new MockElement('a');
    realLink.setAttribute('href', '/playlist?list=PL_study');
    realPlaylistCard.appendChild(realLink);

    mockDoc.body.appendChild(shortsChip);
    mockDoc.body.appendChild(videosChip);
    mockDoc.body.appendChild(mixCard);
    mockDoc.body.appendChild(realPlaylistCard);

    env.emitWindow('yt-navigate-finish');
    assert.equal(mockDoc.documentElement.dataset.ytfRoute, 'results');
    assert.equal(shortsChip.dataset.ytfHidden, 'true');
    assert.equal(videosChip.dataset.ytfHidden, undefined);
    assert.equal(mixCard.dataset.ytfHidden, 'true');
    assert.equal(realPlaylistCard.dataset.ytfHidden, undefined);

    // 3. Navigate to standalone /watch -> autoplay toggle forced OFF, hasPlaylist = false
    mockWindow.location.href = 'https://www.youtube.com/watch?v=abc123';
    const autonavBtn = new MockElement('button');
    autonavBtn.setAttribute('data-tooltip-target-id', 'ytp-autonav-toggle-button');
    autonavBtn.setAttribute('aria-checked', 'true');
    mockDoc.body.appendChild(autonavBtn);

    env.emitWindow('yt-navigate-finish');
    assert.equal(mockDoc.documentElement.dataset.ytfRoute, 'watch');
    assert.equal(mockDoc.documentElement.dataset.ytfHasPlaylist, 'false');
    assert.equal(autonavBtn.clickedCount, 1);
    assert.equal(autonavBtn.getAttribute('aria-checked'), 'false');

    // 4. Navigate to playlist /watch -> hasPlaylist = true, autoplay toggle untouched
    autonavBtn.setAttribute('aria-checked', 'true');
    mockWindow.location.href = 'https://www.youtube.com/watch?v=abc123&list=PL_study';
    env.emitWindow('yt-navigate-finish');
    assert.equal(mockDoc.documentElement.dataset.ytfHasPlaylist, 'true');
    assert.equal(autonavBtn.clickedCount, 1);
});

test('content.js hides non-playlist #secondary sections, intercepts /shorts/ clicks, and blocks post-ended autoplay jump', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=vid1');
    const { MockElement, mockDoc, mockWindow } = env;

    const secondary = new MockElement('div');
    secondary.setAttribute('id', 'secondary');

    const recSection = new MockElement('ytd-item-section-renderer');
    const playlistSection = new MockElement('ytd-item-section-renderer');
    playlistSection.appendChild(new MockElement('ytd-playlist-panel-renderer'));

    secondary.appendChild(recSection);
    secondary.appendChild(playlistSection);
    mockDoc.body.appendChild(secondary);

    const video = new MockElement('video');
    video.setAttribute('class', 'html5-main-video');
    mockDoc.body.appendChild(video);

    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);

    // Recommendation section hidden; playlist section untouched
    assert.equal(recSection.dataset.ytfHidden, 'true');
    assert.equal(playlistSection.dataset.ytfHidden, undefined);

    // Trigger video ended, then simulate automatic YouTube navigation without user input
    for (const fn of video.listeners.get('ended') || []) {
        fn();
    }
    // Wait until user-interaction window has passed? Here lastUserInteractionAt === 0, so Date.now() - 0 > 1500
    env.emitWindow('yt-navigate-start', {
        detail: { url: 'https://www.youtube.com/watch?v=autoplayNext' }
    });
    assert.deepEqual(env.replacedUrls, ['https://www.youtube.com/watch?v=vid1']);

    // Direct click on a /shorts/ link should call location.assign('/watch?v=short99')
    const shortsAnchor = new MockElement('a');
    shortsAnchor.setAttribute('href', '/shorts/short99');
    shortsAnchor.closest = (sel) => (sel === 'a[href]' ? shortsAnchor : null);
    let prevented = false;
    let stopped = false;
    env.emitDoc('click', {
        defaultPrevented: false,
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        target: shortsAnchor,
        preventDefault: () => {
            prevented = true;
        },
        stopPropagation: () => {
            stopped = true;
        }
    });
    assert.equal(prevented, true);
    assert.equal(stopped, true);
    assert.deepEqual(env.assignedUrls, ['/watch?v=short99']);
});

test('content.js detects dark/light theme and disables search input autocomplete', () => {
    const env = createMockEnvironment('https://www.youtube.com/');
    const { MockElement, mockDoc } = env;

    mockDoc.documentElement.setAttribute('dark', '');

    const searchbox = new MockElement('yt-searchbox');
    const searchInput = new MockElement('input');
    searchbox.appendChild(searchInput);
    mockDoc.body.appendChild(searchbox);

    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);

    assert.equal(mockDoc.documentElement.dataset.ytfTheme, 'dark');
    assert.equal(searchInput.getAttribute('autocomplete'), 'off');
    assert.equal(searchInput.getAttribute('aria-autocomplete'), 'none');
});

test('content.js hides clear, keyboard, and voice buttons while keeping submit search button', () => {
    const env = createMockEnvironment('https://www.youtube.com/results?search_query=test');
    const { MockElement, mockDoc } = env;

    const masthead = new MockElement('ytd-masthead');
    const center = new MockElement('div');
    center.setAttribute('id', 'center');

    const searchbox = new MockElement('yt-searchbox');
    const clearBtn = new MockElement('button');
    clearBtn.setAttribute('aria-label', 'Очистить');
    const kbBtn = new MockElement('a');
    kbBtn.setAttribute('class', 'gsst_a');
    const submitBtn = new MockElement('button');
    submitBtn.setAttribute('class', 'ytSearchboxComponentSearchButton');
    submitBtn.setAttribute('aria-label', 'Введите запрос');
    const voiceBtn = new MockElement('button');
    voiceBtn.setAttribute('id', 'voice-search-button');

    searchbox.appendChild(clearBtn);
    searchbox.appendChild(kbBtn);
    searchbox.appendChild(submitBtn);
    center.appendChild(searchbox);
    center.appendChild(voiceBtn);
    masthead.appendChild(center);
    mockDoc.body.appendChild(masthead);

    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);

    assert.equal(clearBtn.dataset.ytfHidden, 'true');
    assert.equal(kbBtn.dataset.ytfHidden, 'true');
    assert.equal(voiceBtn.dataset.ytfHidden, 'true');
    assert.equal(submitBtn.dataset.ytfHidden, undefined);
    const playlistsBtn = mockDoc.getElementById('ytf-playlists-btn');
    assert.equal(playlistsBtn.dataset.ytfHidden, undefined);
    assert.equal(center.firstElementChild, playlistsBtn, 'Playlists button must be placed to the left of searchbox');
});

test('content.js hides download, overflow menu, channel infocards, and video details while keeping share/save/chapters', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=forest1');
    const { MockElement, mockDoc } = env;

    const meta = new MockElement('ytd-watch-metadata');
    const actions = new MockElement('div');
    actions.setAttribute('id', 'actions');

    const shareWrap = new MockElement('yt-button-view-model');
    const shareBtn = new MockElement('button');
    shareBtn.setAttribute('aria-label', 'Поделиться');
    shareWrap.appendChild(shareBtn);

    const downloadWrap = new MockElement('ytd-download-button-renderer');
    const downloadBtn = new MockElement('button');
    downloadBtn.setAttribute('aria-label', 'Скачать');
    downloadWrap.appendChild(downloadBtn);

    const moreShape = new MockElement('yt-button-shape');
    const moreBtn = new MockElement('button');
    moreBtn.setAttribute('aria-label', 'Ещё');
    moreShape.appendChild(moreBtn);

    actions.appendChild(shareWrap);
    actions.appendChild(downloadWrap);
    actions.appendChild(moreShape);
    meta.appendChild(actions);

    const structuredDesc = new MockElement('ytd-structured-description-content-renderer');
    const items = new MockElement('div');
    items.setAttribute('id', 'items');

    const infocards = new MockElement('ytd-video-description-infocards-section-renderer');
    const detailsBox = new MockElement('div');
    detailsBox.textContent = 'Сведения о видео Дата 13 окт. 2026';
    const chapters = new MockElement('ytd-horizontal-card-list-renderer');
    chapters.appendChild(new MockElement('ytd-macro-markers-list-item-renderer'));

    items.appendChild(infocards);
    items.appendChild(detailsBox);
    items.appendChild(chapters);
    structuredDesc.appendChild(items);
    meta.appendChild(structuredDesc);

    const ticketShelf = new MockElement('ytd-ticket-shelf-renderer');
    mockDoc.body.appendChild(meta);
    mockDoc.body.appendChild(ticketShelf);

    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);

    assert.equal(shareWrap.dataset.ytfHidden, undefined);
    assert.equal(downloadWrap.dataset.ytfHidden, 'true');
    assert.equal(moreShape.dataset.ytfHidden, 'true');
    assert.equal(infocards.dataset.ytfHidden, 'true');
    assert.equal(detailsBox.dataset.ytfHidden, 'true');
    assert.equal(chapters.dataset.ytfHidden, undefined);
    assert.equal(ticketShelf.dataset.ytfHidden, 'true');
});

test('content.js hides native comment translate buttons while preserving Reply button', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=forest1');
    const { MockElement, mockDoc } = env;

    const comment = new MockElement('ytd-comment-view-model');
    const translateBtn = new MockElement('ytd-tri-state-button-view-model');
    translateBtn.textContent = 'Перевести на русский';
    const replyBtn = new MockElement('button');
    replyBtn.textContent = 'Ответить';

    comment.appendChild(translateBtn);
    comment.appendChild(replyBtn);
    mockDoc.body.appendChild(comment);

    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);

    assert.equal(translateBtn.dataset.ytfHidden, 'true');
    assert.equal(replyBtn.dataset.ytfHidden, undefined);
});

test('content.js fetches and renders playlist items past YouTube 200-video sidebar cap', async () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=v1&list=PLbig300&index=1');
    const { MockElement, mockDoc } = env;

    // Build watch sidebar playlist with 200 native items while header says 220
    const secondary = new MockElement('div');
    secondary.setAttribute('id', 'secondary');
    const panel = new MockElement('ytd-playlist-panel-renderer');
    panel.setAttribute('id', 'playlist');

    const indexMsg = new MockElement('span');
    indexMsg.setAttribute('class', 'index-message');
    indexMsg.textContent = '1 / 220';

    const items = new MockElement('div');
    items.setAttribute('id', 'items');
    items.setAttribute('class', 'playlist-items');

    for (let i = 1; i <= 200; i++) {
        const row = new MockElement('ytd-playlist-panel-video-renderer');
        const a = new MockElement('a');
        a.setAttribute('href', `/watch?v=v${i}&list=PLbig300&index=${i}`);
        const idx = new MockElement('span');
        idx.setAttribute('id', 'index');
        idx.textContent = String(i);
        row.appendChild(a);
        row.appendChild(idx);
        items.appendChild(row);
    }

    panel.appendChild(indexMsg);
    panel.appendChild(items);
    secondary.appendChild(panel);
    mockDoc.body.appendChild(secondary);

    // Mock fetch: page 1 HTML (1..200) + continuation JSON (201..220)
    const firstBatch = [];
    for (let i = 1; i <= 200; i++) {
        firstBatch.push({
            playlistVideoRenderer: {
                videoId: `v${i}`,
                index: { simpleText: String(i) },
                title: { simpleText: `Song ${i}` },
                shortBylineText: { runs: [{ text: `Artist ${i}` }] }
            }
        });
    }
    firstBatch.push({
        continuationItemRenderer: {
            continuationEndpoint: { continuationCommand: { token: 'NEXT_201' } }
        }
    });

    const secondBatch = [];
    for (let i = 201; i <= 220; i++) {
        secondBatch.push({
            playlistVideoRenderer: {
                videoId: `v${i}`,
                index: { simpleText: String(i) },
                title: { simpleText: `Song ${i}` },
                shortBylineText: { runs: [{ text: `Artist ${i}` }] }
            }
        });
    }

    const htmlPayload = `
        <script>ytcfg.set({"INNERTUBE_API_KEY":"K1","INNERTUBE_CLIENT_VERSION":"2.2026","HL":"ru","GL":"RU"});</script>
        <script>var ytInitialData = ${JSON.stringify({
            contents: {
                twoColumnBrowseResultsRenderer: {
                    tabs: [
                        {
                            tabRenderer: {
                                content: {
                                    sectionListRenderer: {
                                        contents: [
                                            {
                                                itemSectionRenderer: {
                                                    contents: [
                                                        {
                                                            playlistVideoListRenderer: {
                                                                contents: firstBatch
                                                            }
                                                        }
                                                    ]
                                                }
                                            }
                                        ]
                                    }
                                }
                            }
                        }
                    ]
                }
            }
        })};</script>
    `;

    env.context.fetch = async (url) => {
        if (String(url).startsWith('/playlist?list=PLbig300')) {
            return { ok: true, text: async () => htmlPayload };
        }
        return {
            ok: true,
            json: async () => ({
                onResponseReceivedActions: [
                    { appendContinuationItemsAction: { continuationItems: secondBatch } }
                ]
            })
        };
    };

    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);

    // Wait briefly for async fetch chain to complete and scheduleSync() to run
    await new Promise((r) => setTimeout(r, 40));

    const extraAfter = mockDoc.getElementById('ytf-playlist-extra-after');
    assert.ok(extraAfter, 'Extra container past 200 items should be rendered');
    assert.equal(extraAfter.parentElement, panel, 'Extra container must be sibling outside #items to keep drag-and-drop working');
    assert.equal(items.children.length, 200, '#items must contain only native playlist items');
    assert.equal(extraAfter.children.length, 20);
    assert.equal(
        extraAfter.children[0].getAttribute('href'),
        '/watch?v=v201&list=PLbig300&index=201'
    );
    assert.equal(
        extraAfter.children[19].getAttribute('href'),
        '/watch?v=v220&list=PLbig300&index=220'
    );
});

test('parsePlaylistBrowsePayload preserves unavailable video placeholders when present', () => {
    const payload = {
        onResponseReceivedActions: [
            {
                appendContinuationItemsAction: {
                    continuationItems: [
                        {
                            playlistVideoRenderer: {
                                isPlayable: false,
                                index: { simpleText: '42' },
                                title: { simpleText: '[Удаленное видео]' }
                            }
                        }
                    ]
                }
            }
        ]
    };
    const res = logic.parsePlaylistBrowsePayload(payload, 42);
    assert.equal(res.videos.length, 1);
    assert.equal(res.videos[0].unavailable, true);
    assert.equal(res.videos[0].index, 42);
    assert.equal(res.videos[0].title, '[Удаленное видео]');
});

test('content.js never spams requests on failed fetch, repeated continuation tokens, or repeated syncs', async () => {
    // Case A: failed fetch -> strictly 1 attempt despite repeated yt-navigate-finish events
    {
        const env = createMockEnvironment('https://www.youtube.com/watch?v=v1&list=PLfail1&index=1');
        const { MockElement, mockDoc } = env;

        const secondary = new MockElement('div');
        secondary.setAttribute('id', 'secondary');
        const panel = new MockElement('ytd-playlist-panel-renderer');
        panel.setAttribute('id', 'playlist');
        const indexMsg = new MockElement('span');
        indexMsg.setAttribute('class', 'index-message');
        indexMsg.textContent = '1 / 250';
        const items = new MockElement('div');
        items.setAttribute('id', 'items');
        for (let i = 1; i <= 200; i++) {
            const row = new MockElement('ytd-playlist-panel-video-renderer');
            items.appendChild(row);
        }
        panel.appendChild(indexMsg);
        panel.appendChild(items);
        secondary.appendChild(panel);
        mockDoc.body.appendChild(secondary);

        let fetchCalls = 0;
        env.context.fetch = async () => {
            fetchCalls += 1;
            return { ok: false, status: 500 };
        };

        runYouTubeBundle(env.context);
        await new Promise((r) => setTimeout(r, 20));

        // Simulate 10 repeated DOM/navigation sync triggers
        for (let k = 0; k < 10; k++) {
            env.emitWindow('yt-navigate-finish');
        }
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(fetchCalls, 1, 'Failed playlist fetch must not retry in a spam loop');
    }

    // Case B: duplicate continuation token -> stops immediately instead of looping 50 times
    {
        const env = createMockEnvironment('https://www.youtube.com/watch?v=v1&list=PLloop1&index=1');
        const { MockElement, mockDoc } = env;

        const secondary = new MockElement('div');
        secondary.setAttribute('id', 'secondary');
        const panel = new MockElement('ytd-playlist-panel-renderer');
        panel.setAttribute('id', 'playlist');
        const indexMsg = new MockElement('span');
        indexMsg.setAttribute('class', 'index-message');
        indexMsg.textContent = '1 / 250';
        const items = new MockElement('div');
        items.setAttribute('id', 'items');
        for (let i = 1; i <= 200; i++) {
            items.appendChild(new MockElement('ytd-playlist-panel-video-renderer'));
        }
        panel.appendChild(indexMsg);
        panel.appendChild(items);
        secondary.appendChild(panel);
        mockDoc.body.appendChild(secondary);

        let fetchCalls = 0;
        const htmlPayload = `
            <script>ytcfg.set({"INNERTUBE_API_KEY":"K1"});</script>
            <script>var ytInitialData = ${JSON.stringify({
                contents: {
                    twoColumnBrowseResultsRenderer: {
                        tabs: [
                            {
                                tabRenderer: {
                                    content: {
                                        sectionListRenderer: {
                                            contents: [
                                                {
                                                    itemSectionRenderer: {
                                                        contents: [
                                                            {
                                                                playlistVideoListRenderer: {
                                                                    contents: [
                                                                        {
                                                                            playlistVideoRenderer: {
                                                                                videoId: 'v1',
                                                                                index: { simpleText: '1' },
                                                                                title: { simpleText: 'T1' }
                                                                            }
                                                                        },
                                                                        {
                                                                            continuationItemRenderer: {
                                                                                continuationEndpoint: {
                                                                                    continuationCommand: { token: 'SAME_TOKEN' }
                                                                                }
                                                                            }
                                                                        }
                                                                    ]
                                                                }
                                                            }
                                                        ]
                                                    }
                                                }
                                            ]
                                        }
                                    }
                                }
                            }
                        ]
                    }
                }
            })};</script>
        `;

        env.context.fetch = async (url) => {
            fetchCalls += 1;
            if (String(url).startsWith('/playlist?list=PLloop1')) {
                return { ok: true, text: async () => htmlPayload };
            }
            return {
                ok: true,
                json: async () => ({
                    onResponseReceivedActions: [
                        {
                            appendContinuationItemsAction: {
                                continuationItems: [
                                    {
                                        playlistVideoRenderer: {
                                            videoId: 'v201',
                                            index: { simpleText: '201' },
                                            title: { simpleText: 'T201' }
                                        }
                                    },
                                    {
                                        continuationItemRenderer: {
                                            continuationEndpoint: {
                                                continuationCommand: { token: 'SAME_TOKEN' }
                                            }
                                        }
                                    }
                                ]
                            }
                        }
                    ]
                })
            };
        };

        runYouTubeBundle(env.context);
        await new Promise((r) => setTimeout(r, 30));

        assert.equal(fetchCalls, 2, 'Duplicate continuation token must break the pagination loop immediately');
    }

    // Case C: sessionStorage cache prevents any network fetch after full reload
    {
        const storage = new Map();
        const env = createMockEnvironment('https://www.youtube.com/watch?v=v205&list=PLcached&index=205');
        const { MockElement, mockDoc } = env;

        env.context.sessionStorage = {
            getItem: (k) => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v)),
            removeItem: (k) => storage.delete(k)
        };
        const cachedVideos = [];
        for (let i = 1; i <= 210; i++) {
            cachedVideos.push({
                videoId: `v${i}`,
                index: i,
                title: `Track ${i}`,
                author: 'A',
                thumbnail: 'https://i.ytimg.com/vi/v1/mqdefault.jpg'
            });
        }
        storage.set('ytf_pl_v1_PLcached', JSON.stringify({ ts: Date.now(), videos: cachedVideos }));

        const secondary = new MockElement('div');
        secondary.setAttribute('id', 'secondary');
        const panel = new MockElement('ytd-playlist-panel-renderer');
        panel.setAttribute('id', 'playlist');
        const indexMsg = new MockElement('span');
        indexMsg.setAttribute('class', 'index-message');
        indexMsg.textContent = '205 / 210';
        const items = new MockElement('div');
        items.setAttribute('id', 'items');
        for (let i = 1; i <= 200; i++) {
            const row = new MockElement('ytd-playlist-panel-video-renderer');
            const a = new MockElement('a');
            a.setAttribute('href', `/watch?v=v${i}&list=PLcached&index=${i}`);
            row.appendChild(a);
            items.appendChild(row);
        }
        panel.appendChild(indexMsg);
        panel.appendChild(items);
        secondary.appendChild(panel);
        mockDoc.body.appendChild(secondary);

        let fetchCalls = 0;
        env.context.fetch = async () => {
            fetchCalls += 1;
            return { ok: true };
        };

        runYouTubeBundle(env.context);
        await new Promise((r) => setTimeout(r, 20));

        assert.equal(fetchCalls, 0, 'Valid sessionStorage cache must serve extra items with 0 network calls');
        assert.equal(mockDoc.getElementById('ytf-playlist-extra-after').children.length, 10);
    }
});

test('page_bridge.js and content.js route extra playlist & Playlists button clicks through SPA yt-navigate', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=v1&list=PLspa&index=1');
    const { MockElement, mockDoc } = env;

    const app = new MockElement('ytd-app');
    const masthead = new MockElement('ytd-masthead');
    const center = new MockElement('div');
    center.setAttribute('id', 'center');
    masthead.appendChild(center);
    app.appendChild(masthead);
    mockDoc.body.appendChild(app);

    // Load MAIN-world bridge and isolated content script into the test context
    const bridgeCode = fs.readFileSync(path.join(srcDir, 'page_bridge.js'), 'utf8');
    vm.runInNewContext(bridgeCode, env.context);
    runYouTubeBundle(env.context);

    // 1. Clicking #ytf-playlists-btn dispatches yt-navigate with FEplaylists browseEndpoint
    const playlistsBtn = mockDoc.getElementById('ytf-playlists-btn');
    let prevented = false;
    env.emitDoc('click', {
        defaultPrevented: false,
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        target: playlistsBtn,
        preventDefault: () => {
            prevented = true;
        },
        stopPropagation: () => {}
    });
    assert.equal(prevented, true);
    assert.equal(app.dispatchedEvents.length, 1);
    assert.equal(app.dispatchedEvents[0].type, 'yt-navigate');
    assert.equal(app.dispatchedEvents[0].detail.endpoint.browseEndpoint.browseId, 'FEplaylists');

    // 2. Clicking an extra playlist item dispatches yt-navigate with 0-based watchEndpoint index
    const extraLink = new MockElement('a');
    extraLink.setAttribute('class', 'ytf-playlist-extra-item');
    extraLink.setAttribute('href', '/watch?v=v205&list=PLspa&index=205');
    app.appendChild(extraLink);

    prevented = false;
    env.emitDoc('click', {
        defaultPrevented: false,
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        target: extraLink,
        preventDefault: () => {
            prevented = true;
        },
        stopPropagation: () => {}
    });
    assert.equal(prevented, true);
    assert.equal(app.dispatchedEvents.length, 2);
    assert.deepEqual(
        JSON.parse(JSON.stringify(app.dispatchedEvents[1].detail.endpoint.watchEndpoint)),
        {
            videoId: 'v205',
            playlistId: 'PLspa',
            index: 204
        }
    );
});

test('content.js slices before/after extra items by videoId even when on #212 with shifted indices', async () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=v212&list=PLshifted&index=212');
    const { MockElement, mockDoc } = env;

    env.context.sessionStorage = (() => {
        const storage = new Map();
        const videos = [];
        for (let i = 1; i <= 220; i++) {
            videos.push({
                videoId: `v${i}`,
                index: i,
                title: `Song ${i}`,
                author: 'Artist',
                thumbnail: 'https://i.ytimg.com/vi/v1/mqdefault.jpg'
            });
        }
        storage.set('ytf_pl_v1_PLshifted', JSON.stringify({ ts: Date.now(), videos }));
        return {
            getItem: (k) => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v)),
            removeItem: (k) => storage.delete(k)
        };
    })();

    const secondary = new MockElement('div');
    secondary.setAttribute('id', 'secondary');
    const panel = new MockElement('ytd-playlist-panel-renderer');
    panel.setAttribute('id', 'playlist');
    const indexMsg = new MockElement('span');
    indexMsg.setAttribute('class', 'index-message');
    indexMsg.textContent = '212 / 220';
    const items = new MockElement('div');
    items.setAttribute('id', 'items');

    // Native window contains v13..v212, with shifted index numbers (e.g. due to 8 hidden videos)
    for (let i = 13; i <= 212; i++) {
        const row = new MockElement('ytd-playlist-panel-video-renderer');
        const a = new MockElement('a');
        a.setAttribute('href', `/watch?v=v${i}&list=PLshifted&index=${i + 8}`);
        row.appendChild(a);
        items.appendChild(row);
    }

    panel.appendChild(indexMsg);
    panel.appendChild(items);
    secondary.appendChild(panel);
    mockDoc.body.appendChild(secondary);

    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);
    await new Promise((r) => setTimeout(r, 20));

    const beforeWrap = mockDoc.getElementById('ytf-playlist-extra-before');
    const afterWrap = mockDoc.getElementById('ytf-playlist-extra-after');
    assert.ok(beforeWrap);
    assert.ok(afterWrap);
    assert.equal(beforeWrap.children.length, 12, 'Must show exact v1..v12 before native window');
    assert.equal(beforeWrap.children[0].getAttribute('href'), '/watch?v=v1&list=PLshifted&index=1');
    assert.equal(afterWrap.children.length, 8, 'Must show exact v213..v220 after native window');
    assert.equal(afterWrap.children[0].getAttribute('href'), '/watch?v=v213&list=PLshifted&index=213');
});

test('page_bridge.js prefers app.resolveCommand when available', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=v1');
    const { MockElement, mockDoc, mockWindow } = env;
    const app = new MockElement('ytd-app');
    const resolved = [];
    app.resolveCommand = (cmd) => resolved.push(cmd);
    mockDoc.body.appendChild(app);

    const bridgeCode = fs.readFileSync(path.join(srcDir, 'page_bridge.js'), 'utf8');
    vm.runInNewContext(bridgeCode, env.context);

    mockWindow.dispatchEvent(
        new env.context.CustomEvent('ytf-spa-navigate', {
            detail: JSON.stringify({ url: '/watch?v=v9&list=PL1&index=9', videoId: 'v9', playlistId: 'PL1', index: 8 })
        })
    );

    assert.equal(resolved.length, 1);
    assert.equal(resolved[0].watchEndpoint.videoId, 'v9');
    assert.equal(app.dispatchedEvents.length, 0);
});

test('content.js enables Theater mode for standalone videos and disables it for playlists while respecting manual toggle', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=standalone1');
    const { MockElement, mockDoc, mockWindow } = env;

    const watchFlexy = new MockElement('ytd-watch-flexy');
    const sizeBtn = new MockElement('button');
    sizeBtn.setAttribute('class', 'ytp-size-button');
    sizeBtn.click = () => {
        sizeBtn.clickedCount += 1;
        if (watchFlexy.hasAttribute('theater')) {
            watchFlexy.attributes.delete('theater');
        } else {
            watchFlexy.setAttribute('theater', '');
        }
    };

    watchFlexy.appendChild(sizeBtn);
    mockDoc.body.appendChild(watchFlexy);

    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);

    // 1. Standalone video automatically switches ON theater mode
    assert.equal(watchFlexy.hasAttribute('theater'), true);
    assert.equal(sizeBtn.clickedCount, 1);

    // 2. Manual user click exits theater mode and stays respected on subsequent syncs
    sizeBtn.click();
    assert.equal(watchFlexy.hasAttribute('theater'), false);
    env.emitDoc('click', {
        defaultPrevented: false,
        isTrusted: true,
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        target: sizeBtn
    });
    env.emitWindow('yt-navigate-finish');
    assert.equal(watchFlexy.hasAttribute('theater'), false);

    // 3. Navigating to a playlist when theater was ON automatically switches OFF theater mode
    watchFlexy.setAttribute('theater', '');
    mockWindow.location.href = 'https://www.youtube.com/watch?v=track1&list=PLmusic&index=1';
    env.emitWindow('yt-navigate-finish');
    assert.equal(watchFlexy.hasAttribute('theater'), false);
});

test('content.js blurs accidental focus on Playlists button after Enter search submit but preserves Tab focus', () => {
    const env = createMockEnvironment('https://www.youtube.com/results?search_query=music');
    const { MockElement, mockDoc } = env;

    const masthead = new MockElement('ytd-masthead');
    const center = new MockElement('div');
    center.setAttribute('id', 'center');
    masthead.appendChild(center);
    mockDoc.body.appendChild(masthead);

    const code = fs.readFileSync(path.join(srcDir, 'content.js'), 'utf8');
    runYouTubeBundle(env.context);

    const playlistsBtn = mockDoc.getElementById('ytf-playlists-btn');

    // Simulate Enter in search box followed by YouTube focusing #ytf-playlists-btn
    env.emitDoc('keydown', { key: 'Enter' });
    mockDoc.activeElement = playlistsBtn;
    env.emitWindow('yt-navigate-finish');

    assert.equal(playlistsBtn.blurredCount, 1);
    assert.equal(mockDoc.activeElement, null);

    // Simulate explicit Tab navigation -> focus should be preserved
    env.emitDoc('keydown', { key: 'Tab' });
    mockDoc.activeElement = playlistsBtn;
    env.emitWindow('yt-navigate-finish');

    assert.equal(playlistsBtn.blurredCount, 1);
    assert.equal(mockDoc.activeElement, playlistsBtn);
});

test('YTFShared utilities normalize paths, collapse burst rAF calls, and toggle hidden flags', () => {
    assert.equal(shared.normalizePathname('/'), '/');
    assert.equal(shared.normalizePathname('/home///'), '/home');

    const el = { dataset: {} };
    shared.markHidden(el, 'ytfHidden');
    assert.equal(el.dataset.ytfHidden, 'true');
    shared.clearHidden(el, 'ytfHidden');
    assert.equal(el.dataset.ytfHidden, undefined);

    let runs = 0;
    let queued = null;
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (fn) => {
        queued = fn;
    };
    try {
        const schedule = shared.createRafScheduler(() => {
            runs += 1;
        });
        schedule();
        schedule();
        schedule();
        assert.equal(runs, 0);
        queued();
        assert.equal(runs, 1);
    } finally {
        globalThis.requestAnimationFrame = origRaf;
    }
});

test('YTFPlaylist.buildWatchEndpointPayload omits index unless videoId is duplicated in playlist', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=v1&list=PLdup&index=1');
    env.context.sessionStorage = (() => {
        const storage = new Map();
        const videos = [
            { videoId: 'v1', index: 1, title: 'Unique', author: 'A', thumbnail: '' },
            { videoId: 'v_rep', index: 2, title: 'Dup 1', author: 'A', thumbnail: '' },
            { videoId: 'v_rep', index: 3, title: 'Dup 2', author: 'A', thumbnail: '' }
        ];
        storage.set('ytf_pl_v1_PLdup', JSON.stringify({ ts: Date.now(), videos }));
        return {
            getItem: (k) => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v)),
            removeItem: (k) => storage.delete(k)
        };
    })();
    vm.runInNewContext(SHARED_SRC, env.context);
    vm.runInNewContext(YT_PLAYLIST_SRC, env.context);
    const controller = env.context.globalThis.YTFPlaylist.createPlaylistController({
        logic,
        shared: env.context.globalThis.YTFShared,
        onUpdated: () => {}
    });

    const uniquePayload = controller.buildWatchEndpointPayload('/watch?v=v1&list=PLdup&index=1');
    assert.equal(uniquePayload.videoId, 'v1');
    assert.equal(uniquePayload.index, undefined);

    const dupPayload = controller.buildWatchEndpointPayload('/watch?v=v_rep&list=PLdup&index=3');
    assert.equal(dupPayload.videoId, 'v_rep');
    assert.equal(dupPayload.index, 2);
});

test('YTFPlaylist skips redundant extra-item DOM scans when signature and videoId are unchanged', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=v1&list=PLfast&index=1');
    env.context.sessionStorage = (() => {
        const storage = new Map();
        const videos = [];
        for (let i = 1; i <= 210; i++) {
            videos.push({ videoId: 'v' + i, index: i, title: 'Track ' + i, author: 'Artist', thumbnail: '' });
        }
        storage.set('ytf_pl_v1_PLfast', JSON.stringify({ ts: Date.now(), videos }));
        return {
            getItem: (k) => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v)),
            removeItem: (k) => storage.delete(k)
        };
    })();

    const createEl = env.mockDoc.createElement;
    const secondary = createEl('div');
    secondary.setAttribute('id', 'secondary');
    const panel = createEl('ytd-playlist-panel-renderer');
    const items = createEl('div');
    items.setAttribute('id', 'items');
    items.setAttribute('class', 'playlist-items');
    for (let i = 1; i <= 200; i++) {
        const row = createEl('ytd-playlist-panel-video-renderer');
        const link = createEl('a');
        link.setAttribute('href', `/watch?v=v${i}&list=PLfast&index=${i}`);
        row.appendChild(link);
        items.appendChild(row);
    }
    panel.appendChild(items);
    secondary.appendChild(panel);
    env.mockDoc.body.appendChild(secondary);

    let extraItemQueries = 0;
    const origQSA = env.mockDoc.querySelectorAll;
    env.mockDoc.querySelectorAll = (sel) => {
        if (sel === '.ytf-playlist-extra-item') extraItemQueries += 1;
        return origQSA(sel);
    };

    vm.runInNewContext(SHARED_SRC, env.context);
    vm.runInNewContext(YT_PLAYLIST_SRC, env.context);
    const controller = env.context.globalThis.YTFPlaylist.createPlaylistController({
        logic,
        shared: env.context.globalThis.YTFShared,
        onUpdated: () => {}
    });

    controller.syncFullWatchPlaylist({ isNavigating: false });
    assert.equal(env.mockDoc.getElementById('ytf-playlist-extra-after').children.length, 10);

    extraItemQueries = 0;
    for (let i = 0; i < 20; i++) {
        controller.syncFullWatchPlaylist({ isNavigating: false });
        controller.updateExtraPlaylistSelection('v1');
    }
    assert.equal(extraItemQueries, 0, 'Unchanged watch playlist must perform 0 extra-item DOM queries');
});

test('content.js disables focus filters and restores hidden elements when focusYT is toggled off', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=vid1');
    const { MockElement, mockDoc } = env;

    const masthead = new MockElement('ytd-masthead');
    const center = new MockElement('div');
    center.setAttribute('id', 'center');
    masthead.appendChild(center);
    mockDoc.body.appendChild(masthead);

    const secondary = new MockElement('div');
    secondary.setAttribute('id', 'secondary');
    const relatedSection = new MockElement('ytd-item-section-renderer');
    secondary.appendChild(relatedSection);
    mockDoc.body.appendChild(secondary);

    let onChanged = null;
    env.context.chrome = {
        storage: {
            sync: {
                get: (defaults, cb) => cb({ ...defaults, focusYT: true }),
                set: () => {}
            },
            onChanged: {
                addListener: (fn) => {
                    onChanged = fn;
                }
            }
        }
    };

    runYouTubeBundle(env.context);
    assert.equal(mockDoc.documentElement.dataset.ytfRoute, 'watch');
    assert.ok(mockDoc.getElementById('ytf-playlists-btn'));
    assert.equal(relatedSection.dataset.ytfHidden, 'true');

    // Toggle focusYT off -> sets data-ytf-focus="off", cleans injected UI, unhides sections
    onChanged({ focusYT: { newValue: false } }, 'sync');
    assert.equal(mockDoc.documentElement.dataset.ytfFocus, 'off');
    assert.equal(mockDoc.documentElement.dataset.ytfRoute, undefined);
    assert.equal(mockDoc.getElementById('ytf-playlists-btn'), null);
    assert.equal(relatedSection.dataset.ytfHidden, undefined);

    // Toggle focusYT back on -> restores watch focus mode live
    onChanged({ focusYT: { newValue: true } }, 'sync');
    assert.equal(mockDoc.documentElement.dataset.ytfFocus, undefined);
    assert.equal(mockDoc.documentElement.dataset.ytfRoute, 'watch');
    assert.ok(mockDoc.getElementById('ytf-playlists-btn'));
});

test('isPlaylistHeaderBroken detects NaN headers and styles.css respects [hidden]/[collapsed] on playlist panel', () => {
    assert.equal(logic.isPlaylistHeaderBroken('NaN / NaN'), true);
    assert.equal(logic.isPlaylistHeaderBroken('nan / 20'), true);
    assert.equal(logic.isPlaylistHeaderBroken('1 / 220'), false);
    assert.equal(logic.isPlaylistHeaderBroken(''), false);

    const css = fs.readFileSync(path.join(srcDir, 'styles.css'), 'utf8');
    assert.ok(css.includes('ytd-playlist-panel-renderer#playlist:not([hidden]):not([collapsed])'));
});

test('content.js ignores stale empty NaN/NaN playlist panel on standalone /watch URLs', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=ENHFZ0CmvUI');
    const { MockElement, mockDoc } = env;

    const secondary = new MockElement('div');
    secondary.setAttribute('id', 'secondary');
    const panel = new MockElement('ytd-playlist-panel-renderer');
    const header = new MockElement('span');
    header.setAttribute('class', 'index-message-wrapper');
    header.textContent = 'NaN / NaN';
    panel.appendChild(header);
    secondary.appendChild(panel);
    mockDoc.body.appendChild(secondary);

    runYouTubeBundle(env.context);
    assert.equal(mockDoc.documentElement.dataset.ytfRoute, 'watch');
    assert.equal(mockDoc.documentElement.dataset.ytfHasPlaylist, 'false');
});

test('YTFPlaylist recovers broken NaN/NaN watch playlist panel with 0 native items from cache', () => {
    const env = createMockEnvironment('https://www.youtube.com/watch?v=v2&list=PLbroken1');
    const { MockElement, mockDoc } = env;

    const videos = [
        { videoId: 'v1', title: 'Track 1', author: 'Artist', index: 1, thumbnail: '' },
        { videoId: 'v2', title: 'Track 2', author: 'Artist', index: 2, thumbnail: '' },
        { videoId: 'v3', title: 'Track 3', author: 'Artist', index: 3, thumbnail: '' }
    ];
    const store = new Map([
        ['ytf_pl_v1_PLbroken1', JSON.stringify({ ts: Date.now(), videos })]
    ]);
    env.context.sessionStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, v),
        removeItem: (k) => store.delete(k)
    };

    const secondary = new MockElement('div');
    secondary.setAttribute('id', 'secondary');
    const panel = new MockElement('ytd-playlist-panel-renderer');
    const container = new MockElement('div');
    container.setAttribute('id', 'container');
    const header = new MockElement('span');
    header.setAttribute('class', 'index-message-wrapper');
    header.textContent = 'NaN / NaN';
    const items = new MockElement('div');
    items.setAttribute('id', 'items');
    items.setAttribute('class', 'playlist-items');
    container.appendChild(header);
    container.appendChild(items);
    panel.appendChild(container);
    secondary.appendChild(panel);
    mockDoc.body.appendChild(secondary);

    vm.runInNewContext(SHARED_SRC, env.context);
    vm.runInNewContext(YT_PLAYLIST_SRC, env.context);

    const controller = env.context.globalThis.YTFPlaylist.createPlaylistController({
        logic,
        shared: env.context.globalThis.YTFShared,
        onUpdated: () => {}
    });

    controller.syncFullWatchPlaylist({ isNavigating: false });

    const recoveredWrap = mockDoc.getElementById('ytf-playlist-extra-after');
    assert.ok(recoveredWrap, 'Must render recovered playlist items when native panel breaks to NaN / NaN');
    assert.equal(recoveredWrap.children.length, 3);
    assert.equal(header.textContent, '2 / 3');
});

test('content.js stays completely inert at document_start when localStorage focus hint is off', () => {
    const env = createMockEnvironment('https://www.youtube.com/shorts/abc123XYZ');
    const store = new Map([['ytf_focus_yt_hint', 'off']]);
    env.context.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v))
    };

    runYouTubeBundle(env.context);

    assert.equal(env.replacedUrls.length, 0, 'Must not redirect /shorts/ at document_start when focusYT hint is off');
    assert.equal(env.mockDoc.documentElement.dataset.ytfFocus, 'off');
    assert.equal(env.mockDoc.documentElement.dataset.ytfRoute, undefined);
});
