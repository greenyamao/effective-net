import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(import.meta.dirname, '..');
const cLogic = require(path.join(rootDir, 'challenge_logic.js'));
const tLogic = require(path.join(rootDir, 'translate_logic.js'));
const xLogic = require(path.join(rootDir, 'x_logic.js'));
const shared = require(path.join(rootDir, 'shared.js'));

test('challenge_logic.js generates add/sub math (no multiplication), phrases, 5x5 grid sequences, and keyboard scroll checks', () => {
    for (let i = 0; i < 40; i++) {
        const m = cLogic.generateMathChallenge();
        assert.equal(m.kind, 'math');
        assert.ok(m.prompt.includes(' + ') || m.prompt.includes(' - '));
        assert.equal(m.prompt.includes('*'), false);
        assert.equal(m.prompt.includes('×'), false);
        assert.equal(cLogic.validateMathInput(String(m.answer), m.answer), true);
        assert.equal(cLogic.validateMathInput(String(m.answer + 1), m.answer), false);
        assert.equal(cLogic.validateMathInput('abc', m.answer), false);
    }

    const p = cLogic.generatePhraseChallenge();
    assert.equal(p.kind, 'phrase');
    assert.ok(p.phrase.length >= 15);
    assert.equal(cLogic.validatePhraseInput(`  ${p.phrase.toUpperCase()}  `, p.phrase), true);
    assert.equal(cLogic.validatePhraseInput('wrong phrase', p.phrase), false);

    const seq = cLogic.generateGridSequence();
    assert.equal(seq.length, 4);
    assert.equal(new Set(seq).size, 4);
    for (const idx of seq) {
        assert.ok(idx >= 0 && idx < 25);
    }

    for (let i = 0; i < 20; i++) {
        const sc = cLogic.generateScrollChallenge();
        assert.ok(sc.kind === 'math' || sc.kind === 'phrase');
    }
});

test('popup.js gates disabling focusYT and focusX behind the 3-step challenge', async () => {
    const elements = new Map();
    const makeControl = (id, type = 'text', tagName = 'DIV') => {
        const el = {
            id,
            type,
            tagName,
            value: '',
            textContent: '',
            checked: false,
            hidden: true,
            style: {},
            children: [],
            classList: { toggle: () => {} },
            setAttribute: () => {},
            appendChild(c) {
                this.children.push(c);
                return c;
            },
            addEventListener: () => {}
        };
        elements.set(id, el);
        return el;
    };

    for (const [id, type, tag] of [
        ['targetLang', 'select-one', 'SELECT'],
        ['focusX', 'checkbox', 'INPUT'],
        ['enableX', 'checkbox', 'INPUT'],
        ['colorX', 'button', 'BUTTON'],
        ['swatchX', 'text', 'SPAN'],
        ['sizeX', 'range', 'INPUT'],
        ['focusYT', 'checkbox', 'INPUT'],
        ['enableYT', 'checkbox', 'INPUT'],
        ['colorYT', 'button', 'BUTTON'],
        ['swatchYT', 'text', 'SPAN'],
        ['sizeYT', 'range', 'INPUT'],
        ['cardX', 'text', 'SECTION'],
        ['cardYT', 'text', 'SECTION'],
        ['sizeXVal', 'text', 'SPAN'],
        ['sizeYTVal', 'text', 'SPAN'],
        ['previewX', 'text', 'DIV'],
        ['previewYT', 'text', 'DIV'],
        ['colorPopover', 'text', 'DIV']
    ]) {
        makeControl(id, type, tag);
    }

    const bodyListeners = new Map();
    const savedPatches = [];
    const challengeCalls = [];
    let nextResult = false;

    const ctx = {
        globalThis: {
            YTFTranslateLogic: tLogic,
            YTFChallengeUI: {
                openChallenge: async (opts) => {
                    challengeCalls.push(opts);
                    return nextResult;
                }
            }
        },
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
                    get: (defaults, cb) => cb({ ...defaults }),
                    set: (patch) => savedPatches.push(patch)
                }
            }
        }
    };

    vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'popup.js'), 'utf8'), ctx);

    // Cancel challenge -> focusYT stays ON, nothing saved
    nextResult = false;
    elements.get('focusYT').checked = false;
    bodyListeners.get('change')({ type: 'change', target: elements.get('focusYT') });
    await new Promise((r) => setTimeout(r, 220));
    assert.equal(challengeCalls.length, 1);
    assert.equal(challengeCalls[0].mode, 'full');
    assert.equal(challengeCalls[0].cancellable, true);
    assert.equal(elements.get('focusYT').checked, true);
    assert.equal(savedPatches.length, 0);

    // Solve challenge -> focusYT switches OFF and persists
    nextResult = true;
    elements.get('focusYT').checked = false;
    bodyListeners.get('change')({ type: 'change', target: elements.get('focusYT') });
    await new Promise((r) => setTimeout(r, 220));
    assert.equal(challengeCalls.length, 2);
    assert.equal(elements.get('focusYT').checked, false);
    assert.ok(savedPatches.some((p) => p.focusYT === false));
});

test('x_content.js requires full 3-step entry challenge on X load and keyboard scroll check after 25 posts', async () => {
    class MockEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.dataset = {};
            this.attrs = new Map();
            this.children = [];
            this.parentElement = null;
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
        getBoundingClientRect() {
            return { top: 100, height: 120 };
        }
        closest() {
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
                        sel === 'article[data-testid="tweet"]' &&
                        c.tagName === 'ARTICLE' &&
                        c.getAttribute('data-testid') === 'tweet'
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

    const docEl = new MockEl('html');
    const body = new MockEl('body');
    docEl.appendChild(body);
    for (let i = 0; i < 25; i++) {
        const tweet = new MockEl('article');
        tweet.setAttribute('data-testid', 'tweet');
        body.appendChild(tweet);
    }

    const challengeCalls = [];
    let resolveEntry = null;
    const windowListeners = new Map();

    vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'x_content.js'), 'utf8'), {
        globalThis: {
            XTFLogic: xLogic,
            YTFShared: shared,
            YTFChallengeLogic: cLogic,
            YTFChallengeUI: {
                openChallenge: (opts) => {
                    challengeCalls.push(opts);
                    if (opts.mode === 'full') {
                        return new Promise((r) => {
                            resolveEntry = r;
                        });
                    }
                    return Promise.resolve(true);
                },
                closeActiveChallenge: () => {}
            }
        },
        window: {
            innerHeight: 900,
            location: { pathname: '/home', href: 'https://x.com/home' },
            addEventListener: (type, fn) => windowListeners.set(type, fn)
        },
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
                onChanged: { addListener: () => {} }
            }
        },
        requestAnimationFrame: (fn) => fn(),
        setTimeout,
        clearTimeout
    });

    // Entry gate opens immediately on X load
    assert.equal(challengeCalls.length, 1);
    assert.equal(challengeCalls[0].mode, 'full');
    assert.equal(challengeCalls[0].cancellable, false);

    // Solve entry gate -> unlocks tab, then scrolling 25 posts triggers scroll check
    resolveEntry(true);
    await new Promise((r) => setTimeout(r, 20));
    windowListeners.get('scroll')();
    await new Promise((r) => setTimeout(r, 290));

    assert.equal(challengeCalls.length, 2);
    assert.equal(challengeCalls[1].mode, 'scroll');
});

test('isExemptXChallengeRoute exempts only user profiles and individual posts, triggering gate if navigating to /home', () => {
    assert.equal(cLogic.isExemptXChallengeRoute('/dillongoostudio'), true);
    assert.equal(cLogic.isExemptXChallengeRoute('/dillongoostudio/media'), true);
    assert.equal(cLogic.isExemptXChallengeRoute('/dillongoostudio/with_replies'), true);
    assert.equal(cLogic.isExemptXChallengeRoute('/dillongoostudio/status/1900123456'), true);
    assert.equal(cLogic.isExemptXChallengeRoute('/dillongoostudio/status/1900123456/photo/1'), true);
    assert.equal(cLogic.isExemptXChallengeRoute('/i/web/status/1900123456'), true);

    assert.equal(cLogic.isExemptXChallengeRoute('/'), false);
    assert.equal(cLogic.isExemptXChallengeRoute('/home'), false);
    assert.equal(cLogic.isExemptXChallengeRoute('/explore'), false);
    assert.equal(cLogic.isExemptXChallengeRoute('/search'), false);
    assert.equal(cLogic.isExemptXChallengeRoute('/notifications'), false);
    assert.equal(cLogic.isExemptXChallengeRoute('/i/lists/12345'), false);

    // Direct open on a post -> no challenge; SPA navigation to /home -> challenge triggers
    const challengeCalls = [];
    const windowListeners = new Map();
    const loc = { pathname: '/dillongoostudio/status/1900123456', href: 'https://x.com/dillongoostudio/status/1900123456' };
    const docEl = { tagName: 'HTML', dataset: {}, children: [] };
    const body = { tagName: 'BODY', dataset: {}, children: [] };

    vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'x_content.js'), 'utf8'), {
        globalThis: {
            XTFLogic: xLogic,
            YTFShared: shared,
            YTFChallengeLogic: cLogic,
            YTFChallengeUI: {
                openChallenge: (opts) => {
                    challengeCalls.push(opts);
                    return Promise.resolve(true);
                },
                closeActiveChallenge: () => {}
            }
        },
        window: {
            innerHeight: 900,
            location: loc,
            addEventListener: (type, fn) => windowListeners.set(type, fn)
        },
        document: {
            readyState: 'complete',
            documentElement: docEl,
            body,
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener: () => {}
        },
        chrome: {
            storage: {
                sync: { get: (d, cb) => cb({ focusX: true }) },
                onChanged: { addListener: () => {} }
            }
        },
        requestAnimationFrame: (fn) => fn(),
        setTimeout,
        clearTimeout
    });

    assert.equal(challengeCalls.length, 0, 'Direct post link must not trigger entry challenge');

    loc.pathname = '/home';
    loc.href = 'https://x.com/home';
    windowListeners.get('popstate')();
    assert.equal(challengeCalls.length, 1, 'Navigating from exempt post to /home must trigger entry challenge');
    assert.equal(challengeCalls[0].mode, 'full');
});
