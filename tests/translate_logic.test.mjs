import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(import.meta.dirname, '..', 'src');
const tLogic = require(path.join(rootDir, 'translate_logic.js'));
const shared = require(path.join(rootDir, 'shared.js'));

test('translate_logic.js clamps font sizes, validates colors, filters non-translatable text, and builds CSS', () => {
    assert.equal(tLogic.clampFontSize(5), 10);
    assert.equal(tLogic.clampFontSize(99), 22);
    assert.equal(tLogic.clampFontSize('15'), 15);
    assert.equal(tLogic.clampFontSize('abc', 13), 13);

    assert.equal(tLogic.sanitizeHexColor('#AABBCC', '#000000'), '#aabbcc');
    assert.equal(tLogic.sanitizeHexColor('38bdf8', '#000000'), '#38bdf8');
    assert.equal(tLogic.sanitizeHexColor('#abc', '#000000'), '#aabbcc');
    assert.equal(tLogic.sanitizeHexColor('red', '#8c8c96'), '#8c8c96');

    const hsv = tLogic.hexToHsv('#38bdf8');
    assert.equal(tLogic.hsvToHex(hsv.h, hsv.s, hsv.v), '#38bdf8');
    assert.equal(tLogic.hsvToHex(0, 0, 1), '#ffffff');
    assert.equal(tLogic.hsvToHex(0, 0, 0), '#000000');

    assert.equal(tLogic.isValidTranslationText('🤣🤣 123 !?'), false);
    assert.equal(tLogic.isValidTranslationText('@user https://example.com/test'), false);
    assert.equal(tLogic.isValidTranslationText('Hello world!'), true);

    const parsed = tLogic.parseGoogleTranslateResponse([
        [['Привет ', 'Hello '], ['мир', 'world']],
        null,
        'en'
    ]);
    assert.deepEqual(parsed, { translation: 'Привет мир', detectedLang: 'en' });

    assert.equal(tLogic.shouldSkipTranslation('Hello', 'Hello', 'en', 'en'), true);
    assert.equal(tLogic.shouldSkipTranslation('Привет', 'Привет', 'ru', 'ru'), true);
    assert.equal(tLogic.shouldSkipTranslation('Hello', 'Привет', 'en', 'ru'), false);

    const css = tLogic.buildTranslationCss({ color: '#38BDF8', fontSizePx: 16 });
    assert.ok(css.includes('color: #38bdf8 !important;'));
    assert.ok(css.includes('font-size: 16px !important;'));
    assert.ok(css.includes('border-top: 1px dashed rgba(128, 128, 128, 0.24) !important;'));
});

test('background.js deduplicates concurrent identical requests, caches persistently, and chunks GET calls', async () => {
    let messageListener = null;
    let fetchCalls = 0;
    let lastFetchOpts = null;
    let lastFetchUrl = '';
    const storedLocal = new Map();

    const ctx = {
        globalThis: { YTFTranslateLogic: tLogic },
        importScripts: () => {},
        URLSearchParams,
        AbortSignal,
        setTimeout,
        clearTimeout,
        fetch: async (url, opts) => {
            fetchCalls += 1;
            lastFetchUrl = url;
            lastFetchOpts = opts;
            await new Promise((r) => setTimeout(r, 15));
            return {
                ok: true,
                status: 200,
                json: async () => [[['Привет мир', 'Hello world']], null, 'en']
            };
        },
        chrome: {
            storage: {
                local: {
                    get: (key, cb) => cb({ [key]: storedLocal.get(key) }),
                    set: (obj) => {
                        for (const [k, v] of Object.entries(obj)) storedLocal.set(k, v);
                    }
                }
            },
            runtime: {
                onMessage: {
                    addListener: (fn) => {
                        messageListener = fn;
                    }
                }
            }
        }
    };

    const bgCode = fs.readFileSync(path.join(rootDir, 'background.js'), 'utf8');
    vm.runInNewContext(bgCode, ctx);

    const sendMsg = (req) =>
        new Promise((resolve) => {
            messageListener(req, {}, resolve);
        });

    // Two concurrent identical requests should trigger only 1 GET fetch
    const [r1, r2] = await Promise.all([
        sendMsg({ type: 'translate', text: 'Hello world', targetLang: 'ru' }),
        sendMsg({ type: 'translate', text: 'Hello world', targetLang: 'ru' })
    ]);

    assert.equal(fetchCalls, 1);
    assert.equal(lastFetchOpts?.method, undefined);
    assert.ok(lastFetchUrl.includes('q=Hello%20world'));
    assert.equal(r1.success, true);
    assert.equal(r1.translation, 'Привет мир');
    assert.equal(r2.translation, 'Привет мир');

    // Third request hits LRU cache -> still 1 fetch
    const r3 = await sendMsg({ type: 'translate', text: 'Hello world', targetLang: 'ru' });
    assert.equal(fetchCalls, 1);
    assert.equal(r3.fromCache, true);

    // Long text stays a single standard GET call without credentials override (avoids CORS failures)
    await sendMsg({ type: 'translate', text: 'word '.repeat(500), targetLang: 'ru' });
    assert.equal(fetchCalls, 2);
    assert.equal(lastFetchOpts?.method, undefined);
    assert.equal(lastFetchOpts?.credentials, undefined);
});

test('background.js enters cooldown on HTTP 429 without hammering Google Translate', async () => {
    let messageListener = null;
    let fetchCalls = 0;

    const ctx = {
        globalThis: { YTFTranslateLogic: tLogic },
        importScripts: () => {},
        URLSearchParams,
        AbortSignal,
        setTimeout,
        clearTimeout,
        fetch: async () => {
            fetchCalls += 1;
            return { ok: false, status: 429 };
        },
        chrome: {
            runtime: {
                onMessage: {
                    addListener: (fn) => {
                        messageListener = fn;
                    }
                }
            }
        }
    };

    const bgCode = fs.readFileSync(path.join(rootDir, 'background.js'), 'utf8');
    vm.runInNewContext(bgCode, ctx);

    const sendMsg = (req) =>
        new Promise((resolve) => {
            messageListener(req, {}, resolve);
        });

    const r1 = await sendMsg({ type: 'translate', text: 'First', targetLang: 'ru' });
    const r2 = await sendMsg({ type: 'translate', text: 'Second', targetLang: 'ru' });
    assert.equal(r1.success, false);
    assert.equal(r1.rateLimited, true);
    assert.equal(r2.rateLimited, true);
    assert.equal(fetchCalls, 1, 'Second call during 429 cooldown must not hit fetch');
});

test('translate_content.js inserts translations, applies font size & color, and clears when disabled', async () => {
    let storageChangedListener = null;

    class MockEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.id = '';
            this.attrs = new Map();
            this.children = [];
            this.parentElement = null;
            this.textContent = '';
            this.innerText = '';
            this.classList = {
                contains: (c) => (this.getAttribute('class') || '').split(/\s+/).includes(c)
            };
        }
        setAttribute(k, v) {
            this.attrs.set(k, String(v));
            if (k === 'id') this.id = String(v);
        }
        get className() {
            return this.getAttribute('class') || '';
        }
        set className(v) {
            this.setAttribute('class', v);
        }
        getAttribute(k) {
            return this.attrs.has(k) ? this.attrs.get(k) : null;
        }
        hasAttribute(k) {
            return this.attrs.has(k);
        }
        removeAttribute(k) {
            this.attrs.delete(k);
        }
        appendChild(c) {
            c.parentElement = this;
            this.children.push(c);
            return c;
        }
        remove() {
            if (this.parentElement) {
                this.parentElement.children = this.parentElement.children.filter((x) => x !== this);
                this.parentElement = null;
            }
        }
        get nextElementSibling() {
            if (!this.parentElement) return null;
            const idx = this.parentElement.children.indexOf(this);
            return idx !== -1 ? this.parentElement.children[idx + 1] || null : null;
        }
        insertAdjacentElement(pos, el) {
            if (pos === 'afterend' && this.parentElement) {
                const idx = this.parentElement.children.indexOf(this);
                el.parentElement = this.parentElement;
                this.parentElement.children.splice(idx + 1, 0, el);
            }
        }
        querySelectorAll(sel) {
            const out = [];
            const walk = (n) => {
                for (const c of n.children) {
                    if (
                        (sel.includes('#content-text') && c.id === 'content-text' && (!sel.includes(':not([data-translated])') || !c.hasAttribute('data-translated'))) ||
                        (sel === '.custom-translation-block' && c.classList.contains('custom-translation-block')) ||
                        (sel === '[data-translated]' && c.hasAttribute('data-translated'))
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

    const html = new MockEl('html');
    const head = new MockEl('head');
    const body = new MockEl('body');
    html.appendChild(head);
    html.appendChild(body);

    const commentWrap = new MockEl('div');
    const commentText = new MockEl('span');
    commentText.setAttribute('id', 'content-text');
    commentText.textContent = 'Amazing track!';
    commentWrap.appendChild(commentText);
    body.appendChild(commentWrap);

    const mockDoc = {
        documentElement: html,
        head,
        body,
        createElement: (tag) => new MockEl(tag),
        contains: (el) => {
            let cur = el;
            while (cur) {
                if (cur === html) return true;
                cur = cur.parentElement;
            }
            return false;
        },
        querySelectorAll: (sel) => html.querySelectorAll(sel)
    };

    const ctx = {
        globalThis: { YTFTranslateLogic: tLogic, YTFShared: shared },
        window: { location: { hostname: 'www.youtube.com' } },
        document: mockDoc,
        setTimeout,
        clearTimeout,
        chrome: {
            runtime: {
                lastError: null,
                sendMessage: (msg, cb) => {
                    cb({ success: true, translation: 'Потрясающий трек!', detectedLang: 'en' });
                }
            },
            storage: {
                sync: {
                    get: (defaults, cb) => cb({ ...defaults, sizeYT: 15, colorYT: '#10b981' })
                },
                onChanged: {
                    addListener: (fn) => {
                        storageChangedListener = fn;
                    }
                }
            }
        }
    };

    const code = fs.readFileSync(path.join(rootDir, 'translate_content.js'), 'utf8');
    vm.runInNewContext(code, ctx);
    await new Promise((r) => setTimeout(r, 25));

    const styleEl = head.children[0];
    assert.ok(styleEl.textContent.includes('font-size: 15px !important;'));
    assert.ok(styleEl.textContent.includes('color: #10b981 !important;'));

    const block = commentText.nextElementSibling;
    assert.ok(block && block.classList.contains('custom-translation-block'));
    assert.equal(block.textContent, 'Потрясающий трек!');

    // Live font size update
    storageChangedListener({ sizeYT: { newValue: 18 } }, 'sync');
    assert.ok(styleEl.textContent.includes('font-size: 18px !important;'));

    // Disabling YT translation clears rendered blocks live
    storageChangedListener({ enableYT: { newValue: false } }, 'sync');
    assert.equal(mockDoc.querySelectorAll('.custom-translation-block').length, 0);
    assert.equal(commentText.hasAttribute('data-translated'), false);
});

test('popup.html, popup.css, and popup.js provide compact dark UI with focus + translation toggles and HEX popover', async () => {
    const html = fs.readFileSync(path.join(rootDir, 'popup.html'), 'utf8');
    const css = fs.readFileSync(path.join(rootDir, 'popup.css'), 'utf8');

    for (const id of ['targetLang', 'focusX', 'enableX', 'colorX', 'swatchX', 'sizeX', 'focusYT', 'enableYT', 'colorYT', 'swatchYT', 'sizeYT', 'colorPopover', 'svPanel', 'popoverHue', 'popoverHex']) {
        assert.ok(html.includes(`id="${id}"`), `popup.html must define #${id}`);
    }
    assert.ok(html.includes('name="color-scheme" content="dark"'));
    assert.equal(html.includes('type="color"'), false, 'Native white OS color picker must not be used');
    assert.equal(html.includes('copy-btn'), false, 'External copy button must not be present');
    assert.ok(css.includes('color-scheme: dark'));
    assert.ok(css.includes('--bg: #0a0a0b'));
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length);

    // Sandbox popup.js execution
    const elements = new Map();
    const makeControl = (id, type = 'text', tagName = 'DIV') => {
        const listeners = new Map();
        const attrs = new Map();
        const el = {
            id,
            type,
            tagName,
            value: '',
            textContent: '',
            checked: false,
            hidden: true,
            offsetHeight: 200,
            style: {},
            children: [],
            listeners,
            classList: {
                _set: new Set(),
                toggle(cls, force) {
                    if (force) this._set.add(cls);
                    else this._set.delete(cls);
                }
            },
            setAttribute(k, v) {
                attrs.set(k, String(v));
            },
            getAttribute(k) {
                return attrs.get(k) || null;
            },
            appendChild(c) {
                this.children.push(c);
                return c;
            },
            addEventListener(name, fn) {
                listeners.set(name, fn);
            },
            getBoundingClientRect() {
                return { left: 26, top: 150, bottom: 178, width: 196, height: 120 };
            },
            contains(target) {
                return target === this;
            }
        };
        elements.set(id, el);
        return el;
    };

    makeControl('targetLang', 'select-one', 'SELECT');
    makeControl('focusX', 'checkbox', 'INPUT');
    makeControl('enableX', 'checkbox', 'INPUT');
    makeControl('colorX', 'button', 'BUTTON');
    makeControl('swatchX');
    makeControl('sizeX', 'range', 'INPUT');
    makeControl('focusYT', 'checkbox', 'INPUT');
    makeControl('enableYT', 'checkbox', 'INPUT');
    makeControl('colorYT', 'button', 'BUTTON');
    makeControl('swatchYT');
    makeControl('sizeYT', 'range', 'INPUT');
    makeControl('cardX');
    makeControl('cardYT');
    makeControl('sizeXVal');
    makeControl('sizeYTVal');
    makeControl('previewX');
    makeControl('previewYT');
    makeControl('colorPopover');
    makeControl('svPanel');
    makeControl('svCursor');
    makeControl('popoverHue', 'range', 'INPUT');
    makeControl('popoverSwatch');
    makeControl('popoverHex', 'text', 'INPUT');

    const bodyListeners = new Map();
    const savedPatches = [];

    const ctx = {
        globalThis: { YTFTranslateLogic: tLogic },
        document: {
            readyState: 'complete',
            activeElement: null,
            getElementById: (id) => elements.get(id) || null,
            createElement: (tag) => makeControl('opt_' + Math.random(), tag, tag.toUpperCase()),
            body: {
                addEventListener: (type, fn) => bodyListeners.set(type, fn)
            },
            addEventListener: () => {}
        },
        setTimeout,
        clearTimeout,
        chrome: {
            storage: {
                sync: {
                    get: (defaults, cb) => cb({ ...defaults, sizeX: 14, targetLang: 'ru' }),
                    set: (patch) => savedPatches.push(patch)
                }
            }
        }
    };

    const popupCode = fs.readFileSync(path.join(rootDir, 'popup.js'), 'utf8');
    vm.runInNewContext(popupCode, ctx);

    assert.ok(elements.get('targetLang').children.length > 50);
    assert.equal(elements.get('sizeX').value, '14');
    assert.equal(elements.get('sizeXVal').textContent, '14px');
    assert.equal(elements.get('previewX').style.fontSize, '14px');
    assert.equal(elements.get('focusX').checked, true);
    assert.equal(elements.get('focusYT').checked, true);
    assert.equal(elements.get('sizeYT').value, '16');
    assert.equal(elements.get('swatchX').style.background, '#418b60');
    assert.equal(elements.get('swatchYT').style.background, '#418b60');
    assert.equal(elements.get('colorPopover').hidden, true);

    // Toggle focusYT off -> persists focusYT: false
    elements.get('focusYT').checked = false;
    bodyListeners.get('change')({ type: 'change', target: elements.get('focusYT') });
    await new Promise((r) => setTimeout(r, 210));
    assert.ok(savedPatches.some((p) => p.focusYT === false));

    // Click X color swatch -> opens dark popover with editable HEX
    elements.get('colorX').listeners.get('click')({ stopPropagation: () => {} });
    assert.equal(elements.get('colorPopover').hidden, false);
    assert.equal(elements.get('popoverHex').value, '#418B60');

    // Type HEX inside popover -> updates swatch, preview, and Hue slider
    elements.get('popoverHex').value = '38bdf8';
    elements.get('popoverHex').listeners.get('change')({ type: 'change' });
    assert.equal(elements.get('popoverHex').value, '#38BDF8');
    assert.equal(elements.get('swatchX').style.background, '#38bdf8');
    assert.equal(elements.get('previewX').style.color, '#38bdf8');

    // Drag font size slider on YouTube
    elements.get('sizeYT').value = '17';
    bodyListeners.get('input')({ type: 'input', target: elements.get('sizeYT') });
    assert.equal(elements.get('sizeYTVal').textContent, '17px');
    assert.equal(elements.get('previewYT').style.fontSize, '17px');
});

test('translate_content.js defers truncated X posts and re-translates when a post expands', async () => {
    class MockEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.id = '';
            this.attrs = new Map();
            this.children = [];
            this.parentElement = null;
            this.textContent = '';
            this.innerText = '';
            this.classList = {
                contains: (c) => (this.getAttribute('class') || '').split(/\s+/).includes(c)
            };
        }
        setAttribute(k, v) {
            this.attrs.set(k, String(v));
            if (k === 'id') this.id = String(v);
        }
        get className() {
            return this.getAttribute('class') || '';
        }
        set className(v) {
            this.setAttribute('class', v);
        }
        getAttribute(k) {
            return this.attrs.has(k) ? this.attrs.get(k) : null;
        }
        hasAttribute(k) {
            return this.attrs.has(k);
        }
        removeAttribute(k) {
            this.attrs.delete(k);
        }
        appendChild(c) {
            c.parentElement = this;
            this.children.push(c);
            return c;
        }
        remove() {
            if (this.parentElement) {
                this.parentElement.children = this.parentElement.children.filter((x) => x !== this);
                this.parentElement = null;
            }
        }
        get nextElementSibling() {
            if (!this.parentElement) return null;
            const idx = this.parentElement.children.indexOf(this);
            return idx !== -1 ? this.parentElement.children[idx + 1] || null : null;
        }
        insertAdjacentElement(pos, el) {
            if (pos === 'afterend' && this.parentElement) {
                const idx = this.parentElement.children.indexOf(this);
                el.parentElement = this.parentElement;
                this.parentElement.children.splice(idx + 1, 0, el);
            }
        }
        closest() {
            return null;
        }
        querySelector(sel) {
            return this.querySelectorAll(sel)[0] || null;
        }
        querySelectorAll(sel) {
            const out = [];
            const walk = (n) => {
                for (const c of n.children) {
                    const testId = c.getAttribute('data-testid');
                    if (
                        (sel.includes('[data-testid="tweetText"]') && testId === 'tweetText') ||
                        (sel === '[data-testid="tweet-text-show-more-link"]' && testId === 'tweet-text-show-more-link') ||
                        (sel === '.custom-translation-block' && c.classList.contains('custom-translation-block')) ||
                        (sel === '[data-translated]' && c.hasAttribute('data-translated'))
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

    const html = new MockEl('html');
    const head = new MockEl('head');
    const body = new MockEl('body');
    html.appendChild(head);
    html.appendChild(body);

    const tweetWrap = new MockEl('div');
    const tweetText = new MockEl('div');
    tweetText.setAttribute('data-testid', 'tweetText');
    tweetText.innerText = 'Short truncated preview...';
    const showMoreBtn = new MockEl('button');
    showMoreBtn.setAttribute('data-testid', 'tweet-text-show-more-link');
    tweetWrap.appendChild(tweetText);
    tweetWrap.appendChild(showMoreBtn);
    body.appendChild(tweetWrap);

    let observerCb = null;
    let observerOpts = null;
    const mockShared = {
        ...shared,
        observeDocumentMutations: (cb, opts) => {
            observerCb = cb;
            observerOpts = opts;
            return null;
        }
    };

    const sentTexts = [];
    const ctx = {
        globalThis: { YTFTranslateLogic: tLogic, YTFShared: mockShared },
        window: { location: { hostname: 'x.com' } },
        document: {
            documentElement: html,
            head,
            body,
            createElement: (tag) => new MockEl(tag),
            contains: (el) => {
                let cur = el;
                while (cur) {
                    if (cur === html) return true;
                    cur = cur.parentElement;
                }
                return false;
            },
            querySelectorAll: (sel) => html.querySelectorAll(sel),
            addEventListener: () => {}
        },
        setTimeout,
        clearTimeout,
        chrome: {
            runtime: {
                lastError: null,
                sendMessage: (msg, cb) => {
                    sentTexts.push(msg.text);
                    cb({ success: true, translation: 'RU: ' + msg.text, detectedLang: 'en' });
                }
            },
            storage: {
                sync: { get: (defaults, cb) => cb({ ...defaults }) },
                onChanged: { addListener: () => {} }
            }
        }
    };

    const code = fs.readFileSync(path.join(rootDir, 'translate_content.js'), 'utf8');
    vm.runInNewContext(code, ctx);

    // Wait briefly (< 180ms retry): truncated text must NOT have been translated yet
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(sentTexts, []);

    // Auto-expander expands the post before the retry fires
    showMoreBtn.remove();
    tweetText.innerText = 'Short truncated preview... plus the complete expanded paragraph!';

    await new Promise((r) => setTimeout(r, 240));
    assert.deepEqual(sentTexts, ['Short truncated preview... plus the complete expanded paragraph!']);
    assert.equal(
        tweetText.nextElementSibling.textContent,
        'RU: Short truncated preview... plus the complete expanded paragraph!'
    );

    // Now simulate an even later real expansion (+25 chars) in-place -> old translation is replaced
    assert.equal(observerOpts?.characterData, undefined);
    tweetText.innerText =
        'Short truncated preview... plus the complete expanded paragraph! Plus a much longer second paragraph appended on Show more.';
    observerCb([]);
    await new Promise((r) => setTimeout(r, 480));
    assert.equal(tweetWrap.querySelectorAll('.custom-translation-block').length, 1);
    assert.equal(
        tweetText.nextElementSibling.textContent,
        'RU: Short truncated preview... plus the complete expanded paragraph! Plus a much longer second paragraph appended on Show more.'
    );
});

test('translate_content.js ignores noisy YouTube movie_player ticks so comment translations never starve', async () => {
    class MockEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.id = '';
            this.nodeType = 1;
            this.attrs = new Map();
            this.children = [];
            this.parentElement = null;
            this.textContent = '';
            this.classList = {
                contains: (c) => (this.getAttribute('class') || '').split(/\s+/).includes(c)
            };
        }
        setAttribute(k, v) {
            this.attrs.set(k, String(v));
            if (k === 'id') this.id = String(v);
        }
        get className() {
            return this.getAttribute('class') || '';
        }
        set className(v) {
            this.setAttribute('class', v);
        }
        getAttribute(k) {
            return this.attrs.has(k) ? this.attrs.get(k) : null;
        }
        hasAttribute(k) {
            return this.attrs.has(k);
        }
        removeAttribute(k) {
            this.attrs.delete(k);
        }
        appendChild(c) {
            c.parentElement = this;
            this.children.push(c);
            return c;
        }
        remove() {
            if (this.parentElement) {
                this.parentElement.children = this.parentElement.children.filter((x) => x !== this);
                this.parentElement = null;
            }
        }
        get nextElementSibling() {
            if (!this.parentElement) return null;
            const idx = this.parentElement.children.indexOf(this);
            return idx !== -1 ? this.parentElement.children[idx + 1] || null : null;
        }
        insertAdjacentElement(pos, el) {
            if (pos === 'afterend' && this.parentElement) {
                const idx = this.parentElement.children.indexOf(this);
                el.parentElement = this.parentElement;
                this.parentElement.children.splice(idx + 1, 0, el);
            }
        }
        closest(sel) {
            let cur = this;
            while (cur) {
                if (sel.includes('#movie_player') && cur.id === 'movie_player') return cur;
                if (sel.includes('#content-text') && cur.id === 'content-text') return cur;
                if (sel.includes('.custom-translation-block') && cur.classList.contains('custom-translation-block')) return cur;
                cur = cur.parentElement;
            }
            return null;
        }
        querySelectorAll(sel) {
            const out = [];
            const walk = (n) => {
                for (const c of n.children) {
                    if (
                        (sel.includes('#content-text') && c.id === 'content-text') ||
                        (sel === '.custom-translation-block' && c.classList.contains('custom-translation-block')) ||
                        (sel === '[data-translated]' && c.hasAttribute('data-translated'))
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

    const html = new MockEl('html');
    const head = new MockEl('head');
    const body = new MockEl('body');
    const player = new MockEl('div');
    player.setAttribute('id', 'movie_player');
    const playerTimer = new MockEl('span');
    player.appendChild(playerTimer);
    body.appendChild(player);

    const commentWrap = new MockEl('div');
    const commentText = new MockEl('span');
    commentText.setAttribute('id', 'content-text');
    commentText.textContent = 'Great melody!';
    commentWrap.appendChild(commentText);
    body.appendChild(commentWrap);
    html.appendChild(head);
    html.appendChild(body);

    let observerCb = null;
    const mockShared = {
        ...shared,
        observeDocumentMutations: (cb) => {
            observerCb = cb;
            return null;
        }
    };

    const ctx = {
        globalThis: { YTFTranslateLogic: tLogic, YTFShared: mockShared },
        window: { location: { hostname: 'www.youtube.com' } },
        document: {
            documentElement: html,
            head,
            body,
            createElement: (tag) => new MockEl(tag),
            contains: (el) => {
                let cur = el;
                while (cur) {
                    if (cur === html) return true;
                    cur = cur.parentElement;
                }
                return false;
            },
            querySelectorAll: (sel) => html.querySelectorAll(sel),
            addEventListener: () => {}
        },
        setTimeout,
        clearTimeout,
        chrome: {
            runtime: {
                lastError: null,
                sendMessage: (msg, cb) => cb({ success: true, translation: 'Отличная мелодия!', detectedLang: 'en' })
            },
            storage: {
                sync: { get: (defaults, cb) => cb({ ...defaults }) },
                onChanged: { addListener: () => {} }
            }
        }
    };

    const code = fs.readFileSync(path.join(rootDir, 'translate_content.js'), 'utf8');
    vm.runInNewContext(code, ctx);

    // Wait initial translation, then reset and test a comment added during rapid player timer ticks
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(commentText.nextElementSibling?.textContent, 'Отличная мелодия!');

    const lateComment = new MockEl('span');
    lateComment.setAttribute('id', 'content-text');
    lateComment.textContent = 'Awesome bassline!';
    const lateWrap = new MockEl('div');
    lateWrap.appendChild(lateComment);
    body.appendChild(lateWrap);
    observerCb([{ type: 'childList', target: body, addedNodes: [lateWrap] }]);

    // Bomb observer with player timer characterData mutations every 40ms
    for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 45));
        observerCb([{ type: 'characterData', target: playerTimer, addedNodes: [] }]);
    }

    assert.equal(lateComment.nextElementSibling?.textContent, 'Отличная мелодия!');
});

test('translate_content.js caps per-element re-translations and background.js spaces concurrent requests', async () => {
    // 1. Verify background.js serializes concurrent distinct texts without bursting
    let listener = null;
    const callTimes = [];
    const bgCtx = {
        globalThis: { YTFTranslateLogic: tLogic },
        importScripts: () => {},
        URLSearchParams,
        AbortSignal,
        setTimeout,
        clearTimeout,
        fetch: async () => {
            callTimes.push(Date.now());
            return {
                ok: true,
                status: 200,
                json: async () => [[['Перевод', 'Text']], null, 'en']
            };
        },
        chrome: {
            runtime: {
                onMessage: {
                    addListener: (fn) => {
                        listener = fn;
                    }
                }
            }
        }
    };
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'background.js'), 'utf8'), bgCtx);
    const sendBg = (text) => new Promise((r) => listener({ type: 'translate', text, targetLang: 'ru' }, {}, r));
    await Promise.all([sendBg('First distinct comment'), sendBg('Second distinct comment')]);
    assert.equal(callTimes.length, 2);
    assert.ok(callTimes[1] - callTimes[0] >= 150, 'Network calls must be paced sequentially across tabs');

    // 2. Verify per-element attempt cap stops infinite text-mutation loops
    class MockEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.id = '';
            this.nodeType = 1;
            this.attrs = new Map();
            this.children = [];
            this.parentElement = null;
            this.textContent = '';
            this.classList = {
                contains: (c) => (this.getAttribute('class') || '').split(/\s+/).includes(c)
            };
        }
        setAttribute(k, v) {
            this.attrs.set(k, String(v));
            if (k === 'id') this.id = String(v);
        }
        get className() {
            return this.getAttribute('class') || '';
        }
        set className(v) {
            this.setAttribute('class', v);
        }
        getAttribute(k) {
            return this.attrs.has(k) ? this.attrs.get(k) : null;
        }
        hasAttribute(k) {
            return this.attrs.has(k);
        }
        removeAttribute(k) {
            this.attrs.delete(k);
        }
        appendChild(c) {
            c.parentElement = this;
            this.children.push(c);
            return c;
        }
        remove() {
            if (this.parentElement) {
                this.parentElement.children = this.parentElement.children.filter((x) => x !== this);
                this.parentElement = null;
            }
        }
        get nextElementSibling() {
            if (!this.parentElement) return null;
            const idx = this.parentElement.children.indexOf(this);
            return idx !== -1 ? this.parentElement.children[idx + 1] || null : null;
        }
        insertAdjacentElement(pos, el) {
            if (pos === 'afterend' && this.parentElement) {
                const idx = this.parentElement.children.indexOf(this);
                el.parentElement = this.parentElement;
                this.parentElement.children.splice(idx + 1, 0, el);
            }
        }
        closest() {
            return null;
        }
        querySelectorAll(sel) {
            const out = [];
            const walk = (n) => {
                for (const c of n.children) {
                    if (sel.includes('#content-text') && c.id === 'content-text') out.push(c);
                    walk(c);
                }
            };
            walk(this);
            return out;
        }
    }

    const html = new MockEl('html');
    const head = new MockEl('head');
    const body = new MockEl('body');
    const wrap = new MockEl('div');
    const el = new MockEl('span');
    el.setAttribute('id', 'content-text');
    el.textContent = 'Initial wording';
    wrap.appendChild(el);
    body.appendChild(wrap);
    html.appendChild(head);
    html.appendChild(body);

    let observerCb = null;
    let sendCount = 0;
    const mockShared = { ...shared, observeDocumentMutations: (cb) => { observerCb = cb; return null; } };

    vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'translate_content.js'), 'utf8'), {
        globalThis: { YTFTranslateLogic: tLogic, YTFShared: mockShared },
        window: { location: { hostname: 'www.youtube.com' } },
        document: {
            documentElement: html,
            head,
            body,
            createElement: (t) => new MockEl(t),
            contains: (n) => { let c = n; while (c) { if (c === html) return true; c = c.parentElement; } return false; },
            querySelectorAll: (s) => html.querySelectorAll(s),
            addEventListener: () => {}
        },
        setTimeout,
        clearTimeout,
        chrome: {
            runtime: {
                lastError: null,
                sendMessage: (msg, cb) => {
                    sendCount += 1;
                    cb({ success: true, translation: 'RU ' + msg.text, detectedLang: 'en' });
                }
            },
            storage: {
                sync: { get: (d, cb) => cb({ ...d }) },
                onChanged: { addListener: () => {} }
            }
        }
    });

    await new Promise((r) => setTimeout(r, 40));
    assert.equal(sendCount, 1);
    assert.equal(el.nextElementSibling?.textContent, 'RU Initial wording');

    // Repeated mutations with unchanged text must NOT re-translate
    for (let i = 0; i < 3; i++) {
        observerCb([]);
        await new Promise((r) => setTimeout(r, 380));
    }
    assert.equal(sendCount, 1, 'Unchanged YouTube comment text must not trigger duplicate translations');

    // When YouTube Polymer recycles #content-text on sort (Top -> Newest), stale translation must be replaced
    el.textContent = 'Brand new newest comment';
    observerCb([]);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(sendCount, 2, 'Recycled YouTube comment node must be re-translated with its new text');
    assert.equal(el.nextElementSibling?.textContent, 'RU Brand new newest comment');
});
