import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(import.meta.dirname, '..', 'src');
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

test('Cursed mode generates exact-integer calculus/algebra problems and valid 3x3x3 Rubik Cube moves', () => {
    // 1. Verify all 5 cursed math types produce integer answers and pass validateMathInput
    for (let t = 0; t < 5; t++) {
        let first = true;
        const rng = () => {
            if (first) {
                first = false;
                return (t + 0.1) / 5;
            }
            return 0.42;
        };
        const m = cLogic.generateCursedMathChallenge(rng);
        assert.equal(m.kind, 'cursed_math');
        assert.ok(Number.isInteger(m.answer), `Cursed math type ${t} must have an integer answer`);
        assert.ok(m.prompt.length > 5);
        assert.equal(cLogic.validateMathInput(String(m.answer), m.answer), true);
        assert.equal(cLogic.validateMathInput(String(m.answer + 1), m.answer), false);
    }

    const p = cLogic.generateCursedPhraseChallenge(() => 0);
    assert.equal(p.kind, 'cursed_phrase');
    assert.ok(p.phrase.length > 25);

    const cursedScroll = cLogic.generateScrollChallenge(() => 0.1, 'cursed');
    assert.equal(cursedScroll.kind, 'cursed_math');

    // 2. Verify 3D Rubik's Cube group laws: M * M' = I, M^4 = I, (R U R' U')^6 = I
    const solved = cLogic.createSolvedCube();
    assert.equal(cLogic.isCubeSolved(solved), true);

    for (const move of cLogic.ALL_CUBE_MOVES) {
        const once = cLogic.applyCubeMove(solved, move);
        assert.equal(cLogic.isCubeSolved(once), false, `Single move ${move} must scramble cube`);

        const back = cLogic.applyCubeMove(once, cLogic.invertCubeMove(move));
        assert.equal(cLogic.isCubeSolved(back), true, `${move} followed by inverse must solve cube`);

        let four = solved;
        for (let i = 0; i < 4; i++) four = cLogic.applyCubeMove(four, move);
        assert.equal(cLogic.isCubeSolved(four), true, `${move}^4 must return to solved state`);
    }

    // Classic sexy move commutator (R U R' U') has exact order 6
    let sexy = solved;
    for (let rep = 0; rep < 6; rep++) {
        for (const m of ['R', 'U', "R'", "U'"]) {
            sexy = cLogic.applyCubeMove(sexy, m);
        }
        if (rep < 5) {
            assert.equal(cLogic.isCubeSolved(sexy), false);
        }
    }
    assert.equal(cLogic.isCubeSolved(sexy), true, "(R U R' U')^6 must return to solved state");

    // 3. Reversing scrambleCube(4) moves solves the cube
    const { cube: scrambled, moves } = cLogic.scrambleCube(4, () => 0.37);
    assert.equal(moves.length, 4);
    assert.equal(cLogic.isCubeSolved(scrambled), false);
    let unscrambled = scrambled;
    for (let i = moves.length - 1; i >= 0; i--) {
        unscrambled = cLogic.applyCubeMove(unscrambled, cLogic.invertCubeMove(moves[i]));
    }
    assert.equal(cLogic.isCubeSolved(unscrambled), true, 'Reversing scramble moves must solve the cube');
});

test('x_content.js passes challengeDifficulty: cursed from chrome.storage.sync to openChallenge', () => {
    const challengeCalls = [];
    const loc = { pathname: '/home', href: 'https://x.com/home' };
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
            addEventListener: () => {}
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
                sync: { get: (d, cb) => cb({ focusX: true, challengeDifficulty: 'cursed' }) },
                onChanged: { addListener: () => {} }
            }
        },
        requestAnimationFrame: (fn) => fn(),
        setTimeout,
        clearTimeout
    });

    assert.equal(challengeCalls.length, 1);
    assert.equal(challengeCalls[0].difficulty, 'cursed');
});

test('generateMicroColorChallenge creates 3x3 grid with a 2-unit single-channel RGB micro-shade difference', () => {
    const c = cLogic.generateMicroColorChallenge(() => 0.4);
    assert.equal(c.kind, 'micro_color');
    assert.equal(c.tiles.length, 9);
    assert.match(c.baseHex, /^#[0-9A-F]{6}$/);
    assert.match(c.oddHex, /^#[0-9A-F]{6}$/);
    assert.notEqual(c.baseHex, c.oddHex);

    const oddCount = c.tiles.filter((t) => t === c.oddHex).length;
    const baseCount = c.tiles.filter((t) => t === c.baseHex).length;
    assert.equal(oddCount, 1);
    assert.equal(baseCount, 8);
    assert.equal(c.tiles[c.oddIndex], c.oddHex);

    const parseRgb = (hex) => [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16)
    ];
    const bRgb = parseRgb(c.baseHex);
    const oRgb = parseRgb(c.oddHex);
    const diffs = [0, 1, 2].map((i) => Math.abs(bRgb[i] - oRgb[i]));
    assert.equal(diffs.reduce((s, d) => s + d, 0), 2, 'Odd tile must differ by exactly +-2 in a single RGB channel');
});

test('challenge_ui.js rotates to next unsolved stage on mistake and removes solved stages from pool', async () => {
    class MockEl {
        constructor(tag) {
            this.tagName = tag.toUpperCase();
            this.id = '';
            this.className = '';
            this.textContent = '';
            this.value = '';
            this.disabled = false;
            this.dataset = {};
            this.style = { cssText: '', overflow: '', minHeight: '', color: '' };
            this.children = [];
            this.parentElement = null;
            this.listeners = new Map();
            this.classList = {
                add: (...cls) => {
                    const set = new Set((this.className || '').split(/\s+/).filter(Boolean));
                    cls.forEach((c) => set.add(c));
                    this.className = Array.from(set).join(' ');
                },
                remove: (...cls) => {
                    const set = new Set((this.className || '').split(/\s+/).filter(Boolean));
                    cls.forEach((c) => set.delete(c));
                    this.className = Array.from(set).join(' ');
                },
                contains: (c) => (this.className || '').split(/\s+/).includes(c)
            };
        }
        get firstChild() {
            return this.children[0] || null;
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
        addEventListener(type, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push(fn);
        }
        removeEventListener(type, fn) {
            const arr = this.listeners.get(type);
            if (arr) this.listeners.set(type, arr.filter((f) => f !== fn));
        }
        click() {
            for (const fn of this.listeners.get('click') || []) fn({ preventDefault() {}, stopPropagation() {} });
        }
        focus() {}
        findByClass(cls) {
            for (const c of this.children) {
                if (c.classList.contains(cls)) return c;
                const deep = c.findByClass(cls);
                if (deep) return deep;
            }
            return null;
        }
    }

    const docEl = new MockEl('html');
    const body = new MockEl('body');
    docEl.appendChild(body);

    const ctx = {
        globalThis: { YTFChallengeLogic: cLogic },
        document: {
            documentElement: docEl,
            body,
            createElement: (t) => new MockEl(t)
        },
        setTimeout,
        clearTimeout
    };
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'challenge_ui.js'), 'utf8'), ctx);

    const ui = ctx.globalThis.YTFChallengeUI;
    const promise = ui.openChallenge({ mode: 'full', difficulty: 'default', cancellable: true });

    const host = body.children.find((c) => c.id === ui.OVERLAY_HOST_ID);
    const card = host.findByClass('card');
    assert.equal(card.dataset.stage, 'math');

    // Submit wrong math answer -> should rotate to 'phrase' after ~750ms
    card.findByClass('text-input').value = '999999';
    card.findByClass('btn-primary').click();
    await new Promise((r) => setTimeout(r, 820));
    assert.equal(card.dataset.stage, 'phrase', 'Wrong math answer must rotate to phrase stage');

    // Solve 'phrase' -> removes 'phrase' from pool, advances to 'grid'
    const phraseText = card.findByClass('prompt-box').textContent;
    card.findByClass('text-input').value = phraseText;
    card.findByClass('btn-primary').click();
    assert.equal(card.dataset.stage, 'grid', 'Solving phrase must remove it and advance to grid');

    // Cleanly cancel so no timers stay open
    ui.closeActiveChallenge();
    assert.equal(await promise, false);
});

test('generateCursedPhraseChallenge never repeats back-to-back across retries or bag refills', () => {
    let prev = '';
    for (let i = 0; i < 40; i++) {
        const next = cLogic.generateCursedPhraseChallenge().phrase;
        assert.notEqual(next, prev, `Iteration ${i} must never repeat previous phrase`);
        prev = next;
    }
});

test('x_content.js does not enter a rapid reopen loop if overlay host is stripped by an adblocker', () => {
    const challengeCalls = [];
    const windowListeners = new Map();
    const loc = { pathname: '/home', href: 'https://x.com/home' };
    const docEl = { tagName: 'HTML', dataset: {}, children: [] };
    const body = { tagName: 'BODY', dataset: {}, children: [] };

    vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'x_content.js'), 'utf8'), {
        globalThis: {
            XTFLogic: xLogic,
            YTFShared: shared,
            YTFChallengeLogic: cLogic,
            YTFChallengeUI: {
                OVERLAY_HOST_ID: 'ytf-challenge-host',
                openChallenge: (opts) => {
                    challengeCalls.push(opts);
                    return new Promise(() => {});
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
            // Simulate an adblocker immediately removing #ytf-challenge-host every time
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener: () => {}
        },
        chrome: {
            storage: {
                sync: { get: (d, cb) => cb({ focusX: true, challengeDifficulty: 'cursed' }) },
                onChanged: { addListener: () => {} }
            }
        },
        requestAnimationFrame: (fn) => fn(),
        setTimeout,
        clearTimeout
    });

    // Simulate 50 rapid DOM syncs / popstate triggers right after open
    for (let i = 0; i < 50; i++) {
        windowListeners.get('popstate')?.();
    }
    assert.equal(challengeCalls.length, 1, 'Must not rapidly reopen overlay within cooldown when stripped');
});

test('x_content.js stale challenge promise rejection never triggers 60fps reopen chain reaction', async () => {
    const challengeCalls = [];
    const windowListeners = new Map();
    let onChanged = null;
    let activeResolver = null;
    const loc = { pathname: '/home', href: 'https://x.com/home' };
    const docEl = { tagName: 'HTML', dataset: {}, children: [] };
    const body = { tagName: 'BODY', dataset: {}, children: [] };

    vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'x_content.js'), 'utf8'), {
        globalThis: {
            XTFLogic: xLogic,
            YTFShared: shared,
            YTFChallengeLogic: cLogic,
            YTFChallengeUI: {
                OVERLAY_HOST_ID: 'ytf-challenge-host',
                openChallenge: (opts) => {
                    challengeCalls.push(opts);
                    if (activeResolver) {
                        const prev = activeResolver;
                        activeResolver = null;
                        prev(false);
                    }
                    return new Promise((r) => {
                        activeResolver = r;
                    });
                },
                closeActiveChallenge: () => {
                    if (activeResolver) {
                        const prev = activeResolver;
                        activeResolver = null;
                        prev(false);
                    }
                }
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
            getElementById: (id) => (id === 'ytf-challenge-host' ? { id } : null),
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener: () => {}
        },
        chrome: {
            storage: {
                sync: { get: (d, cb) => cb({ focusX: true, challengeDifficulty: 'default' }) },
                onChanged: { addListener: (fn) => { onChanged = fn; } }
            }
        },
        requestAnimationFrame: (fn) => fn(),
        setTimeout,
        clearTimeout
    });

    assert.equal(challengeCalls.length, 1);

    // Live-switching difficulty closes Challenge #1 and opens Challenge #2
    onChanged({ challengeDifficulty: { newValue: 'cursed' } }, 'sync');
    assert.equal(challengeCalls.length, 2);

    // Let Challenge #1's stale .then(false) microtask run, then fire 30 syncs
    await new Promise((r) => setTimeout(r, 20));
    for (let i = 0; i < 30; i++) {
        windowListeners.get('popstate')?.();
    }
    assert.equal(challengeCalls.length, 2, 'Stale Challenge #1 .then(false) must NOT clear isChallengeOpen and start a loop');
});
