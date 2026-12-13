/**
 * Pure, DOM-independent mindful friction challenge generators and validators.
 * Supports:
 *  - Stage 1: Mental addition/subtraction (no multiplication)
 *  - Stage 2: Short manual phrase typing
 *  - Stage 3: 5x5 grid memory sequence
 *  - Scroll check: 1-step keyboard-only challenge (math or phrase)
 *
 * Exposed as `globalThis.YTFChallengeLogic` in browsers and via `module.exports` in Node.js.
 */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.YTFChallengeLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const GRID_SIZE = 5;
    const GRID_SEQUENCE_LENGTH = 4;
    const SCROLL_POST_LIMIT = 25;

    const X_RESERVED_FIRST_SEGMENTS = new Set([
        'home',
        'explore',
        'search',
        'notifications',
        'messages',
        'i',
        'compose',
        'settings',
        'login',
        'logout',
        'signup',
        'hashtag',
        'jobs',
        'tos',
        'privacy'
    ]);

    const X_PROFILE_SUBTABS = new Set([
        'with_replies',
        'highlights',
        'articles',
        'media',
        'likes',
        'followers',
        'following',
        'verified_followers',
        'lists'
    ]);

    const PHRASES = [
        'I am opening this on purpose',
        'Check what matters then leave',
        'My attention is worth protecting',
        'Stay aware of my time',
        'No mindless scrolling right now',
        'Choose focus over impulse',
        'Close the tab when finished',
        'Use this tool with intent',
        'Do not drift into autopilot',
        'Keep my mind clear today'
    ];

    /**
     * Generates a 2-digit addition or subtraction problem (never multiplication).
     * @param {() => number} [rng=Math.random]
     * @returns {{ kind: 'math', prompt: string, answer: number }}
     */
    function generateMathChallenge(rng = Math.random) {
        const randInt = (min, max) => Math.floor(rng() * (max - min + 1)) + min;
        const isAdd = rng() < 0.5;
        if (isAdd) {
            const a = randInt(19, 88);
            const b = randInt(14, 79);
            return { kind: 'math', prompt: `${a} + ${b}`, answer: a + b };
        }
        const a = randInt(43, 98);
        const b = randInt(14, a - 12);
        return { kind: 'math', prompt: `${a} - ${b}`, answer: a - b };
    }

    /**
     * Picks a short anti-autopilot phrase for manual keyboard entry.
     * @param {() => number} [rng=Math.random]
     * @returns {{ kind: 'phrase', phrase: string }}
     */
    function generatePhraseChallenge(rng = Math.random) {
        const idx = Math.floor(rng() * PHRASES.length) % PHRASES.length;
        return { kind: 'phrase', phrase: PHRASES[idx] };
    }

    /**
     * Validates a math answer input string against the expected numeric answer.
     * @param {string} input
     * @param {number} expected
     * @returns {boolean}
     */
    function validateMathInput(input, expected) {
        const trimmed = String(input || '').trim();
        if (!/^-?\d+$/.test(trimmed)) {
            return false;
        }
        return Number(trimmed) === expected;
    }

    /**
     * Validates a typed phrase against the target (case-insensitive, collapsed spaces).
     * @param {string} input
     * @param {string} expected
     * @returns {boolean}
     */
    function validatePhraseInput(input, expected) {
        const normalize = (s) =>
            String(s || '')
                .trim()
                .replace(/\s+/g, ' ')
                .toLowerCase();
        return normalize(input) === normalize(expected);
    }

    /**
     * Generates a sequence of unique cell indices for a gridSize x gridSize memory grid.
     * @param {number} [gridSize=5]
     * @param {number} [length=5]
     * @param {() => number} [rng=Math.random]
     * @returns {number[]}
     */
    function generateGridSequence(
        gridSize = GRID_SIZE,
        length = GRID_SEQUENCE_LENGTH,
        rng = Math.random
    ) {
        const total = gridSize * gridSize;
        const targetLen = Math.min(length, total);
        const pool = [];
        for (let i = 0; i < total; i++) {
            pool.push(i);
        }
        const seq = [];
        for (let i = 0; i < targetLen; i++) {
            const pickIdx = Math.floor(rng() * pool.length);
            seq.push(pool.splice(pickIdx, 1)[0]);
        }
        return seq;
    }

    /**
     * Generates a lighter 1-step keyboard-only challenge (math or phrase) for scroll checks.
     * @param {() => number} [rng=Math.random]
     * @returns {{ kind: 'math', prompt: string, answer: number } | { kind: 'phrase', phrase: string }}
     */
    function generateScrollChallenge(rng = Math.random) {
        return rng() < 0.5 ? generateMathChallenge(rng) : generatePhraseChallenge(rng);
    }

    /**
     * Returns true when an X.com pathname is a user profile or an individual post link
     * (exempt from entry and scroll challenges).
     * @param {string} pathname
     * @returns {boolean}
     */
    function isExemptXChallengeRoute(pathname) {
        const clean =
            String(pathname || '/')
                .split('?')[0]
                .split('#')[0]
                .replace(/\/+$/, '') || '/';
        if (clean === '/') {
            return false;
        }
        const parts = clean.slice(1).split('/').filter(Boolean);
        if (parts.length === 0) {
            return false;
        }
        const first = parts[0].toLowerCase();
        if (first === 'i') {
            return (
                (parts[1] === 'status' && Boolean(parts[2])) ||
                (parts[1] === 'web' && parts[2] === 'status' && Boolean(parts[3]))
            );
        }
        if (X_RESERVED_FIRST_SEGMENTS.has(first)) {
            return false;
        }
        if (parts.length === 1) {
            return true;
        }
        if (parts[1].toLowerCase() === 'status' && Boolean(parts[2])) {
            return true;
        }
        return X_PROFILE_SUBTABS.has(parts[1].toLowerCase());
    }

    return {
        GRID_SIZE,
        GRID_SEQUENCE_LENGTH,
        SCROLL_POST_LIMIT,
        PHRASES,
        generateMathChallenge,
        generatePhraseChallenge,
        validateMathInput,
        validatePhraseInput,
        generateGridSequence,
        generateScrollChallenge,
        isExemptXChallengeRoute
    };
});
