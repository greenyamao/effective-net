import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(import.meta.dirname, '..', 'src');
const shared = require(path.join(rootDir, 'shared.js'));
const xLogic = require(path.join(rootDir, 'x_logic.js'));

const NOW_MS = Date.parse('2026-12-01T12:00:00Z');

function makeTweet({
    following = false,
    createdAt = 'Mon Jan 01 00:00:00 +0000 2020',
    followersCount = 1000,
    statusesCount = 500,
    description = 'Audio engineer & synth builder',
    fullText = 'Built a new granular synth in Rust today!',
    possiblySensitive = false,
    isRepost = false,
    urls = []
} = {}) {
    return {
        core: {
            user_results: {
                result: {
                    is_blue_verified: false,
                    legacy: {
                        following,
                        created_at: createdAt,
                        followers_count: followersCount,
                        statuses_count: statusesCount,
                        description,
                        entities: {
                            description: { urls }
                        }
                    }
                }
            }
        },
        legacy: {
            full_text: fullText,
            possibly_sensitive: possiblySensitive,
            ...(isRepost ? { retweeted_status_result: { result: {} } } : {})
        }
    };
}

test('getGraphqlOperation recognizes target X GraphQL endpoints', () => {
    assert.equal(
        xLogic.getGraphqlOperation('https://x.com/i/api/graphql/abc123/HomeLatestTimeline?variables={}'),
        'HomeLatestTimeline'
    );
    assert.equal(
        xLogic.getGraphqlOperation('https://x.com/i/api/graphql/xyz/TweetDetail?variables={}'),
        'TweetDetail'
    );
    assert.equal(
        xLogic.getGraphqlOperation('https://x.com/i/api/graphql/xyz/UserByScreenName'),
        null
    );
});

test('evaluateTweet drops reposts, NSFW, new accounts, warmed-up porn bots, and adult promo while keeping real creators', () => {
    // 1. Followed musician's own tweet -> KEEP
    assert.deepEqual(
        xLogic.evaluateTweet(makeTweet({ following: true }), 'HomeLatestTimeline', NOW_MS),
        { drop: false, reason: '' }
    );

    // 2. Repost in HomeLatestTimeline -> DROP
    assert.deepEqual(
        xLogic.evaluateTweet(makeTweet({ following: true, isRepost: true }), 'HomeLatestTimeline', NOW_MS),
        { drop: true, reason: 'repost' }
    );

    // 3. Non-followed tweet in HomeTimeline / HomeLatestTimeline -> DROP
    assert.deepEqual(
        xLogic.evaluateTweet(makeTweet({ following: false }), 'HomeTimeline', NOW_MS),
        { drop: true, reason: 'non_followed_home' }
    );

    // 4. Legitimate non-followed scientist/dev in TweetDetail replies -> KEEP
    assert.deepEqual(
        xLogic.evaluateTweet(makeTweet({ following: false }), 'TweetDetail', NOW_MS),
        { drop: false, reason: '' }
    );

    // 5. NSFW flag on non-followed reply -> DROP
    assert.deepEqual(
        xLogic.evaluateTweet(makeTweet({ possiblySensitive: true }), 'TweetDetail', NOW_MS),
        { drop: true, reason: 'nsfw_flag' }
    );

    // 6. Newly created account (< 45 days) with 3 posts -> DROP
    assert.deepEqual(
        xLogic.evaluateTweet(
            makeTweet({ createdAt: 'Thu Nov 26 00:00:00 +0000 2026', statusesCount: 3, followersCount: 2 }),
            'TweetDetail',
            NOW_MS
        ),
        { drop: true, reason: 'new_account' }
    );

    // 7. Warmed-up bot: 2,500 followers with only 10 posts -> DROP
    assert.deepEqual(
        xLogic.evaluateTweet(
            makeTweet({ followersCount: 2500, statusesCount: 10 }),
            'TweetDetail',
            NOW_MS
        ),
        { drop: true, reason: 'warmup_bot_ratio' }
    );

    // 8. Adult promo in bio/URL -> DROP
    assert.deepEqual(
        xLogic.evaluateTweet(
            makeTweet({
                followersCount: 5000,
                statusesCount: 400,
                description: 'Check my bio 🔞',
                urls: [{ expanded_url: 'https://onlyfans.com/fakebot' }]
            }),
            'SearchTimeline',
            NOW_MS
        ),
        { drop: true, reason: 'adult_spam' }
    );
});

test('filterGraphqlPayload filters ads, spam modules, keeps cursors and TweetDetail focal tweet', () => {
    const payload = {
        data: {
            threaded_conversation_with_injections_v2: {
                instructions: [
                    {
                        entries: [
                            // Focal tweet from non-followed author -> MUST KEEP in TweetDetail
                            {
                                entryId: 'tweet-999',
                                content: {
                                    itemContent: {
                                        tweet_results: {
                                            result: makeTweet({
                                                following: false,
                                                createdAt: 'Thu Nov 26 00:00:00 +0000 2026'
                                            })
                                        }
                                    }
                                }
                            },
                            // Promoted tweet -> DROP
                            {
                                entryId: 'promoted-tweet-1',
                                content: {
                                    itemContent: { promotedMetadata: { ad: true } }
                                }
                            },
                            // Conversation thread with 1 warmup bot + 1 real engineer -> keeps module with only real engineer
                            {
                                entryId: 'conversationthread-1',
                                content: {
                                    items: [
                                        {
                                            item: {
                                                itemContent: {
                                                    tweet_results: {
                                                        result: makeTweet({ followersCount: 2400, statusesCount: 12 })
                                                    }
                                                }
                                            }
                                        },
                                        {
                                            item: {
                                                itemContent: {
                                                    tweet_results: {
                                                        result: makeTweet({ followersCount: 900, statusesCount: 300 })
                                                    }
                                                }
                                            }
                                        }
                                    ]
                                }
                            },
                            // Cursor -> KEEP
                            {
                                entryId: 'cursor-bottom-1',
                                content: { entryType: 'TimelineTimelineCursor', cursorType: 'Bottom' }
                            }
                        ]
                    }
                ]
            }
        }
    };

    const dropped = xLogic.filterGraphqlPayload(payload, 'TweetDetail', NOW_MS);
    assert.equal(dropped, 1);
    const entries = payload.data.threaded_conversation_with_injections_v2.instructions[0].entries;
    assert.deepEqual(
        entries.map((e) => e.entryId),
        ['tweet-999', 'conversationthread-1', 'cursor-bottom-1']
    );
    assert.equal(entries[1].content.items.length, 1);
});

test('x_bridge.js intercepts fetch on HomeLatestTimeline and strips reposts/bots', async () => {
    const rawPayload = {
        data: {
            home: {
                home_timeline_urt: {
                    instructions: [
                        {
                            entries: [
                                {
                                    entryId: 'tweet-keep',
                                    content: {
                                        itemContent: {
                                            tweet_results: { result: makeTweet({ following: true }) }
                                        }
                                    }
                                },
                                {
                                    entryId: 'tweet-repost',
                                    content: {
                                        itemContent: {
                                            tweet_results: {
                                                result: makeTweet({ following: true, isRepost: true })
                                            }
                                        }
                                    }
                                }
                            ]
                        }
                    ]
                }
            }
        }
    };

    class MockResponse {
        constructor(body, init = {}) {
            this._body = body;
            this.status = init.status || 200;
            this.statusText = init.statusText || 'OK';
            this.headers = init.headers || {};
        }
        clone() {
            return new MockResponse(this._body, this);
        }
        async text() {
            return this._body;
        }
    }

    const mockWindow = {
        fetch: async () => new MockResponse(JSON.stringify(rawPayload))
    };

    const ctx = {
        globalThis: { XTFLogic: xLogic },
        window: mockWindow,
        Response: MockResponse
    };

    const bridgeCode = fs.readFileSync(path.join(rootDir, 'x_bridge.js'), 'utf8');
    vm.runInNewContext(bridgeCode, ctx);

    const res = await mockWindow.fetch('https://x.com/i/api/graphql/q1/HomeLatestTimeline?vars=1');
    const filtered = JSON.parse(await res.text());
    const entries = filtered.data.home.home_timeline_urt.instructions[0].entries;
    assert.deepEqual(entries.map((e) => e.entryId), ['tweet-keep']);
});

test('x_content.js hides For You tab, switches to Following, cleans sidebar while keeping Search, and hides DOM reposts', () => {
    class MockEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.dataset = {};
            this.attrs = new Map();
            this.children = [];
            this.parentElement = null;
            this.textContent = '';
            this.clicked = 0;
        }
        setAttribute(k, v) {
            this.attrs.set(k, String(v));
        }
        getAttribute(k) {
            return this.attrs.has(k) ? this.attrs.get(k) : null;
        }
        appendChild(c) {
            c.parentElement = this;
            this.children.push(c);
            return c;
        }
        click() {
            this.clicked += 1;
            this.setAttribute('aria-selected', 'true');
        }
        matches(sel) {
            return sel.split(',').some((s) => matchesSel(this, s.trim()));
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
            const out = [];
            const walk = (n) => {
                for (const c of n.children) {
                    if (parts.some((p) => matchesSel(c, p))) out.push(c);
                    walk(c);
                }
            };
            walk(this);
            return out;
        }
    }

    function matchesSel(el, sel) {
        if (sel === '[role="tablist"]') return el.getAttribute('role') === 'tablist';
        if (sel === '[data-testid="ScrollSnap-List"]') return el.getAttribute('data-testid') === 'ScrollSnap-List';
        if (sel === '[role="tab"]') return el.getAttribute('role') === 'tab';
        if (sel === 'a') return el.tagName === 'A';
        if (sel === 'button') return el.tagName === 'BUTTON';
        if (sel === '[tabindex="0"]') return el.getAttribute('tabindex') === '0';
        if (sel === '[role="presentation"]') return el.getAttribute('role') === 'presentation';
        if (sel === '[data-testid="ScrollSnap-List"] > *') {
            return el.parentElement?.getAttribute('data-testid') === 'ScrollSnap-List';
        }
        if (sel === '[data-testid="sidebarColumn"]') return el.getAttribute('data-testid') === 'sidebarColumn';
        if (sel === 'section') return el.tagName === 'SECTION';
        if (sel === 'aside') return el.tagName === 'ASIDE';
        if (sel === '[data-testid="SearchBox_Search_Input"]') return el.getAttribute('data-testid') === 'SearchBox_Search_Input';
        if (sel === 'form[role="search"]') return el.tagName === 'FORM' && el.getAttribute('role') === 'search';
        if (sel === 'form') return el.tagName === 'FORM';
        if (sel === 'input') return el.tagName === 'INPUT';
        if (sel === '[role="search"]') return el.getAttribute('role') === 'search';
        if (sel === '[data-testid="searchFilters"]') return el.getAttribute('data-testid') === 'searchFilters';
        if (sel === 'article[data-testid="tweet"]') return el.tagName === 'ARTICLE' && el.getAttribute('data-testid') === 'tweet';
        if (sel === '[data-testid="cellInnerDiv"]') return el.getAttribute('data-testid') === 'cellInnerDiv';
        if (sel === '[data-testid="socialContext"]') return el.getAttribute('data-testid') === 'socialContext';
        if (sel === '[data-testid="placementTracking"]') return el.getAttribute('data-testid') === 'placementTracking';
        return false;
    }

    const docEl = new MockEl('html');
    const body = new MockEl('body');
    docEl.appendChild(body);

    // Tablist: For you (selected) + Following (unselected)
    const tabList = new MockEl('div');
    tabList.setAttribute('role', 'tablist');
    const forYouWrap = new MockEl('div');
    forYouWrap.setAttribute('role', 'presentation');
    const forYouTab = new MockEl('a');
    forYouTab.setAttribute('role', 'tab');
    forYouTab.setAttribute('aria-selected', 'true');
    forYouTab.textContent = 'Для вас';
    forYouWrap.appendChild(forYouTab);

    const followingTab = new MockEl('a');
    followingTab.setAttribute('role', 'tab');
    followingTab.setAttribute('aria-selected', 'false');
    followingTab.textContent = 'Подписки';

    tabList.appendChild(forYouWrap);
    tabList.appendChild(followingTab);
    body.appendChild(tabList);

    // Sidebar: Search section (keep) + Trends section (hide)
    const sidebar = new MockEl('div');
    sidebar.setAttribute('data-testid', 'sidebarColumn');
    const searchSection = new MockEl('section');
    const searchInput = new MockEl('input');
    searchInput.setAttribute('data-testid', 'SearchBox_Search_Input');
    searchSection.appendChild(searchInput);
    const trendsSection = new MockEl('section');
    sidebar.appendChild(searchSection);
    sidebar.appendChild(trendsSection);
    body.appendChild(sidebar);

    // Home tweets: 1 normal + 1 repost
    const cell1 = new MockEl('div');
    cell1.setAttribute('data-testid', 'cellInnerDiv');
    const tweet1 = new MockEl('article');
    tweet1.setAttribute('data-testid', 'tweet');
    cell1.appendChild(tweet1);

    const cell2 = new MockEl('div');
    cell2.setAttribute('data-testid', 'cellInnerDiv');
    const tweet2 = new MockEl('article');
    tweet2.setAttribute('data-testid', 'tweet');
    const socialCtx = new MockEl('span');
    socialCtx.setAttribute('data-testid', 'socialContext');
    socialCtx.textContent = 'Artist репостнул(а)';
    tweet2.appendChild(socialCtx);
    cell2.appendChild(tweet2);

    body.appendChild(cell1);
    body.appendChild(cell2);

    const mockWindow = {
        location: { pathname: '/home', href: 'https://x.com/home' },
        addEventListener: () => {}
    };
    const mockDoc = {
        readyState: 'complete',
        documentElement: docEl,
        body,
        querySelector: (s) => docEl.querySelector(s),
        querySelectorAll: (s) => docEl.querySelectorAll(s),
        addEventListener: () => {}
    };

    const code = fs.readFileSync(path.join(rootDir, 'x_content.js'), 'utf8');
    vm.runInNewContext(code, {
        globalThis: { XTFLogic: xLogic, YTFShared: shared },
        window: mockWindow,
        document: mockDoc,
        requestAnimationFrame: (fn) => fn(),
        setTimeout
    });

    assert.equal(forYouWrap.dataset.xtfHidden, 'true');
    assert.equal(followingTab.clicked, 1);
    assert.equal(searchSection.dataset.xtfHidden, undefined);
    assert.equal(trendsSection.dataset.xtfHidden, 'true');
    assert.equal(cell1.dataset.xtfHidden, undefined);
    assert.equal(cell2.dataset.xtfHidden, 'true');
});

test('x_content.js also switches Following when tabs live inside ScrollSnap-List without role="tablist"', () => {
    class SimpleEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.dataset = {};
            this.attrs = new Map();
            this.children = [];
            this.parentElement = null;
            this.textContent = '';
            this.clicked = 0;
        }
        setAttribute(k, v) { this.attrs.set(k, String(v)); }
        getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
        appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
        click() { this.clicked += 1; this.setAttribute('aria-selected', 'true'); }
        matches(sel) {
            return sel.split(',').some((s) => {
                const t = s.trim();
                if (t === '[data-testid="ScrollSnap-List"]') return this.getAttribute('data-testid') === 'ScrollSnap-List';
                if (t === '[data-testid="ScrollSnap-List"] > *') return this.parentElement?.getAttribute('data-testid') === 'ScrollSnap-List';
                if (t === 'a') return this.tagName === 'A';
                return false;
            });
        }
        closest(sel) {
            let cur = this;
            while (cur) {
                if (cur.matches(sel)) return cur;
                cur = cur.parentElement;
            }
            return null;
        }
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
        querySelectorAll(sel) {
            const out = [];
            const walk = (n) => {
                for (const c of n.children) {
                    if (c.matches(sel)) out.push(c);
                    walk(c);
                }
            };
            walk(this);
            return out;
        }
    }

    const docEl = new SimpleEl('html');
    const body = new SimpleEl('body');
    docEl.appendChild(body);

    const scrollList = new SimpleEl('div');
    scrollList.setAttribute('data-testid', 'ScrollSnap-List');
    const slot1 = new SimpleEl('div');
    const forYouLink = new SimpleEl('a');
    forYouLink.textContent = 'For you';
    forYouLink.setAttribute('aria-selected', 'true');
    slot1.appendChild(forYouLink);

    const slot2 = new SimpleEl('div');
    const followingLink = new SimpleEl('a');
    followingLink.textContent = 'Following';
    followingLink.setAttribute('aria-selected', 'false');
    slot2.appendChild(followingLink);

    scrollList.appendChild(slot1);
    scrollList.appendChild(slot2);
    body.appendChild(scrollList);

    const code = fs.readFileSync(path.join(rootDir, 'x_content.js'), 'utf8');
    vm.runInNewContext(code, {
        globalThis: { XTFLogic: xLogic, YTFShared: shared },
        window: { location: { pathname: '/home', href: 'https://x.com/home' }, addEventListener: () => {} },
        document: {
            readyState: 'complete',
            documentElement: docEl,
            body,
            querySelector: (s) => docEl.querySelector(s),
            querySelectorAll: (s) => docEl.querySelectorAll(s),
            addEventListener: () => {}
        },
        requestAnimationFrame: (fn) => fn(),
        setTimeout
    });

    assert.equal(slot1.dataset.xtfHidden, 'true');
    assert.equal(followingLink.clicked, 1);
});

test('x_content.js auto-clicks in-place Show more buttons without clicking anchor links', () => {
    class MockEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.dataset = {};
            this.attrs = new Map();
            this.children = [];
            this.parentElement = null;
            this.clicked = 0;
        }
        setAttribute(k, v) {
            this.attrs.set(k, String(v));
        }
        getAttribute(k) {
            return this.attrs.has(k) ? this.attrs.get(k) : null;
        }
        hasAttribute(k) {
            return this.attrs.has(k);
        }
        appendChild(c) {
            c.parentElement = this;
            this.children.push(c);
            return c;
        }
        click() {
            this.clicked += 1;
        }
        closest(sel) {
            let cur = this;
            while (cur) {
                if (sel === 'a[href]' && cur.tagName === 'A' && cur.hasAttribute('href')) return cur;
                cur = cur.parentElement;
            }
            return null;
        }
        querySelectorAll(sel) {
            const out = [];
            const walk = (node) => {
                for (const c of node.children) {
                    if (sel === '[data-testid="tweet-text-show-more-link"]' && c.getAttribute('data-testid') === 'tweet-text-show-more-link') {
                        out.push(c);
                    }
                    walk(c);
                }
            };
            walk(this);
            return out;
        }
    }

    const docEl = new MockEl('html');
    const body = new MockEl('body');
    docEl.appendChild(body);

    const inlineBtn = new MockEl('button');
    inlineBtn.setAttribute('data-testid', 'tweet-text-show-more-link');
    const anchorLink = new MockEl('a');
    anchorLink.setAttribute('href', '/user/status/123');
    anchorLink.setAttribute('data-testid', 'tweet-text-show-more-link');
    body.appendChild(inlineBtn);
    body.appendChild(anchorLink);

    let mutationCb = null;
    const mockShared = {
        ...shared,
        observeDocumentMutations: (cb) => {
            mutationCb = cb;
            return null;
        }
    };

    const code = fs.readFileSync(path.join(rootDir, 'x_content.js'), 'utf8');
    vm.runInNewContext(code, {
        globalThis: { XTFLogic: xLogic, YTFShared: mockShared },
        window: { location: { pathname: '/home', href: 'https://x.com/home' }, addEventListener: () => {} },
        document: {
            readyState: 'complete',
            documentElement: docEl,
            body,
            querySelector: (s) => docEl.querySelectorAll(s)[0] || null,
            querySelectorAll: (s) => docEl.querySelectorAll(s),
            addEventListener: () => {}
        },
        requestAnimationFrame: (fn) => fn(),
        setTimeout
    });

    assert.equal(inlineBtn.clicked, 1);
    assert.equal(anchorLink.clicked, 0);

    // Repeating mutations should not re-click already expanded buttons
    mutationCb([]);
    assert.equal(inlineBtn.clicked, 1);
});

test('x_content.js retries switching from For you to Following until aria-selected becomes true', async () => {
    class SimpleEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.dataset = {};
            this.attrs = new Map();
            this.children = [];
            this.parentElement = null;
            this.textContent = '';
            this.clicked = 0;
        }
        setAttribute(k, v) {
            this.attrs.set(k, String(v));
        }
        getAttribute(k) {
            return this.attrs.has(k) ? this.attrs.get(k) : null;
        }
        appendChild(c) {
            c.parentElement = this;
            this.children.push(c);
            return c;
        }
        click() {
            this.clicked += 1;
            // First click arrives before React hydration -> ignore until second click
            if (this.clicked >= 2) {
                this.setAttribute('aria-selected', 'true');
                forYouTab.setAttribute('aria-selected', 'false');
            }
        }
        closest(sel) {
            let cur = this;
            while (cur) {
                if (sel === '[role="presentation"]' && cur.getAttribute('role') === 'presentation') {
                    return cur;
                }
                cur = cur.parentElement;
            }
            return null;
        }
        querySelector() {
            return null;
        }
        querySelectorAll(sel) {
            const out = [];
            const walk = (node) => {
                for (const c of node.children) {
                    if (
                        (sel.includes('[role="tab"]') && c.getAttribute('role') === 'tab') ||
                        (!sel.includes('[role="tab"]') && sel.includes('[role="tablist"]') && c.getAttribute('role') === 'tablist')
                    ) {
                        out.push(c);
                    }
                    walk(c);
                }
            };
            walk(this);
            return out;
        }
    }

    const docEl = new SimpleEl('html');
    const body = new SimpleEl('body');
    docEl.appendChild(body);

    const tablist = new SimpleEl('div');
    tablist.setAttribute('role', 'tablist');
    const p1 = new SimpleEl('div');
    p1.setAttribute('role', 'presentation');
    const forYouTab = new SimpleEl('a');
    forYouTab.setAttribute('role', 'tab');
    forYouTab.setAttribute('aria-selected', 'true');
    forYouTab.textContent = 'For you';
    p1.appendChild(forYouTab);

    const p2 = new SimpleEl('div');
    p2.setAttribute('role', 'presentation');
    const followingTab = new SimpleEl('a');
    followingTab.setAttribute('role', 'tab');
    followingTab.setAttribute('aria-selected', 'false');
    followingTab.textContent = 'Following';
    p2.appendChild(followingTab);

    tablist.appendChild(p1);
    tablist.appendChild(p2);
    body.appendChild(tablist);

    const code = fs.readFileSync(path.join(rootDir, 'x_content.js'), 'utf8');
    vm.runInNewContext(code, {
        globalThis: { XTFLogic: xLogic, YTFShared: shared },
        window: { location: { pathname: '/home', href: 'https://x.com/home' }, addEventListener: () => {} },
        document: {
            readyState: 'complete',
            documentElement: docEl,
            body,
            querySelector: (s) => docEl.querySelectorAll(s)[0] || null,
            querySelectorAll: (s) => docEl.querySelectorAll(s),
            addEventListener: () => {}
        },
        requestAnimationFrame: (fn) => fn(),
        setTimeout,
        clearTimeout
    });

    assert.equal(followingTab.clicked, 1);
    await new Promise((r) => setTimeout(r, 340));
    assert.equal(followingTab.clicked, 2);
    assert.equal(followingTab.getAttribute('aria-selected'), 'true');
});

test('x_content.js and x_styles.css toggle X focus mode via focusX cleanly', () => {
    const xCss = fs.readFileSync(path.join(rootDir, 'x_styles.css'), 'utf8');
    assert.equal((xCss.match(/\{/g) || []).length, (xCss.match(/\}/g) || []).length);
    assert.ok(xCss.includes('html:not([data-xtf-focus="off"])'));

    class SimpleEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.dataset = {};
            this.attrs = new Map();
            this.children = [];
            this.parentElement = null;
            this.textContent = '';
        }
        setAttribute(k, v) {
            this.attrs.set(k, String(v));
        }
        getAttribute(k) {
            return this.attrs.has(k) ? this.attrs.get(k) : null;
        }
        appendChild(c) {
            c.parentElement = this;
            this.children.push(c);
            return c;
        }
        closest(sel) {
            let cur = this;
            while (cur) {
                if (sel === '[data-testid="cellInnerDiv"]' && cur.getAttribute('data-testid') === 'cellInnerDiv') return cur;
                cur = cur.parentElement;
            }
            return null;
        }
        querySelector() {
            return null;
        }
        querySelectorAll(sel) {
            const out = [];
            const walk = (n) => {
                for (const c of n.children) {
                    if (
                        (sel === '[data-xtf-hidden="true"]' && c.dataset.xtfHidden === 'true') ||
                        (sel === 'article[data-testid="tweet"]' && c.tagName === 'ARTICLE' && c.getAttribute('data-testid') === 'tweet')
                    ) {
                        out.push(c);
                    }
                    walk(c);
                }
            };
            walk(this);
            return out;
        }
    }

    const docEl = new SimpleEl('html');
    const body = new SimpleEl('body');
    const cell = new SimpleEl('div');
    cell.setAttribute('data-testid', 'cellInnerDiv');
    const tweet = new SimpleEl('article');
    tweet.setAttribute('data-testid', 'tweet');
    tweet.dataset.xtfHidden = 'true';
    cell.appendChild(tweet);
    body.appendChild(cell);
    docEl.appendChild(body);

    let onChanged = null;
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'x_content.js'), 'utf8'), {
        globalThis: { XTFLogic: xLogic, YTFShared: shared },
        window: { location: { pathname: '/home', href: 'https://x.com/home' }, addEventListener: () => {} },
        document: {
            readyState: 'complete',
            documentElement: docEl,
            body,
            querySelector: () => null,
            querySelectorAll: (s) => docEl.querySelectorAll(s),
            addEventListener: () => {}
        },
        chrome: {
            storage: {
                sync: { get: (d, cb) => cb({ focusX: true }) },
                onChanged: { addListener: (fn) => { onChanged = fn; } }
            }
        },
        requestAnimationFrame: (fn) => fn(),
        setTimeout,
        clearTimeout
    });

    assert.equal(docEl.dataset.xtfFocus, undefined);
    onChanged({ focusX: { newValue: false } }, 'sync');
    assert.equal(docEl.dataset.xtfFocus, 'off');
    assert.equal(tweet.dataset.xtfHidden, undefined);

    onChanged({ focusX: { newValue: true } }, 'sync');
    assert.equal(docEl.dataset.xtfFocus, undefined);
});
