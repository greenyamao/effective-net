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
    const CURSED_RUNAWAY_HITS = 5;
    const CURSED_RUBIK_SCRAMBLE_STEPS = 4;

    const CURSED_PHRASES = [
        'I solemnly swear my deep-fried dopamine receptors consent to this algorithmic lobotomy, and when I wake up at 4 AM with bloodshot eyes, zero achievements, and a spine shaped like a question mark, I will not blame society, Mercury in retrograde, or my childhood.',
        'By typing this confession I voluntarily trade 45 minutes of my non-refundable mortal lifespan to watch anonymous strangers with cartoon avatars scream at each other about imaginary problems while my actual responsibilities quietly decompose in another tab.',
        'I acknowledge that touching grass, drinking actual water, fixing my sleep schedule, and calling someone who loves me were all valid options today, yet I looked every single one of them dead in the eye and chose digital self-destruction instead.',
        'My ancestors survived ice ages, plagues, saber-tooth tigers, and feudalism without ibuprofen just so their final evolutionary masterpiece could sit hunched like a haunted shrimp in the dark, fighting a browser captcha for permission to rot.',
        'Every time I open this cursed feed, a tiny Victorian ghost living inside my skull extinguishes his candle, whispers that the bloodline ends here, and quietly packs his suitcase to go haunt someone with a functioning frontal lobe.',
        'Listen to me very carefully: nobody on this website has ever had a peaceful day, no opinion posted in the replies has improved human civilization since 2014, and yet here I am voluntarily typing an entire legal affidavit just to jump back into the sewer.',
        'My therapist currently believes I am journaling my feelings and practicing mindful breathing exercises, when in reality I am sweating through a 300-character hostage letter to negotiate unsupervised access to weaponized brainrot.',
        'If a meteor strikes my apartment tonight, please tell the forensic investigators that I died doing groundbreaking research for humanity and definitely not refreshing a timeline for the ninth time in two minutes while ignoring every alarm I set.',
        'One day future archaeologists will excavate my laptop from the ruins of civilization, reconstruct my browser history, stare at the screen in absolute horror for ten unbroken minutes, and unanimously vote to bury the hard drive even deeper.',
        'I hereby sign Form 404-B authorizing catastrophic evening brainrot, acknowledging that post-nut clarity and existential dread will arrive together like a freight train in twenty minutes while I willingly stand in the middle of the tracks.',
        'My FBI agent has watched me close this exact tab, stare blankly at the wall for four seconds, and immediately open it again so many times this week that he has formally requested a transfer to monitor someone who actually leaves the house.',
        'I confess before God and this extension that my willpower is on life support, my attention span has been reduced to the half-life of a radioactive isotope, and I am one mild inconvenience away from abandoning my dreams for seventeen incognito tabs.',
        'Somewhere out there, a version of me from an alternate timeline closed the browser, went to bed at 11 PM, became rich, fit, and emotionally stable, while I am stuck in the cursed timeline typing confessions to an unpaid Chrome extension.',
        'I promise not to get baited by obvious ragebait, not to read a 24-part thread written by an unemployed crypto prophet, and not to emerge three hours later dehydrated, spiritually bankrupt, and wondering what century it is.',
        'Let the record show that nobody forced me to be here, nobody held a weapon to my head, and I consciously spent my precious finite consciousness defeating my own self-control system just to scroll past ads and lukewarm takes at midnight.',
        'When the Grim Reaper finally shows up to collect my soul, he is going to glance at my screen-time report, sigh heavily, put the scythe away, and tell me I already did most of his job for him.'
    ];

    const RUNAWAY_TAUNTS = [
        'Too slow.',
        'Nice reflexes, grandma.',
        'Cardio for your wrist.',
        'Skill issue detected.',
        'Almost had it!',
        'Just close the tab tbh.',
        'Are you even trying?',
        'Okay, getting tired...'
    ];

    const CUBE_MOVES = ['U', "U'", 'D', "D'", 'F', "F'", 'B', "B'", 'L', "L'", 'R', "R'"];
    const CUBE_SLICE_MOVES = ['M', "M'", 'E', "E'", 'S', "S'"];
    const ALL_CUBE_MOVES = [...CUBE_MOVES, ...CUBE_SLICE_MOVES];

    const FACE_NORMALS = {
        R: [1, 0, 0],
        L: [-1, 0, 0],
        U: [0, 1, 0],
        D: [0, -1, 0],
        F: [0, 0, 1],
        B: [0, 0, -1]
    };

    const NORMAL_TO_FACE = {
        '1,0,0': 'R',
        '-1,0,0': 'L',
        '0,1,0': 'U',
        '0,-1,0': 'D',
        '0,0,1': 'F',
        '0,0,-1': 'B'
    };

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
     * Generates a cursed calculus / algebra / matrix problem with an exact integer answer.
     * @param {() => number} [rng=Math.random]
     * @returns {{ kind: 'cursed_math', prompt: string, hint: string, answer: number }}
     */
    function generateCursedMathChallenge(rng = Math.random) {
        const randInt = (min, max) => Math.floor(rng() * (max - min + 1)) + min;
        const typeIdx = Math.floor(rng() * 5) % 5;

        if (typeIdx === 0) {
            // Definite integral: ∫_0^a (3x² + 2b·x) dx = a³ + b·a²
            const a = randInt(3, 6);
            const b = randInt(2, 7);
            const answer = a * a * a + b * a * a;
            return {
                kind: 'cursed_math',
                prompt: `∫₀^${a} (3x² + ${2 * b}x) dx = ?`,
                hint: 'Definite integral — exact integer result',
                answer
            };
        }

        if (typeIdx === 1) {
            // Derivative at x = k: d/dx (a·x³ - b·x² + c·x) at x = k -> 3a·k² - 2b·k + c
            const a = randInt(2, 5);
            const b = randInt(2, 6);
            const c = randInt(3, 15);
            const k = randInt(2, 4);
            const answer = 3 * a * k * k - 2 * b * k + c;
            return {
                kind: 'cursed_math',
                prompt: `d/dx (${a}x³ − ${b}x² + ${c}x) |ₓ₌${k} = ?`,
                hint: `Evaluate derivative at x = ${k}`,
                answer
            };
        }

        if (typeIdx === 2) {
            // Quadratic with two distinct positive integer roots: x² - (r1+r2)x + r1*r2 = 0 -> larger root
            const r1 = randInt(3, 11);
            const r2 = randInt(r1 + 2, 19);
            const sum = r1 + r2;
            const prod = r1 * r2;
            return {
                kind: 'cursed_math',
                prompt: `x² − ${sum}x + ${prod} = 0`,
                hint: 'Enter the LARGER root x',
                answer: r2
            };
        }

        if (typeIdx === 3) {
            // 2x2 matrix determinant + square: det([[a, b], [c, d]]) + k²
            const a = randInt(7, 16);
            const b = randInt(3, 9);
            const c = randInt(2, 8);
            const d = randInt(6, 14);
            const k = randInt(4, 11);
            const answer = a * d - b * c + k * k;
            return {
                kind: 'cursed_math',
                prompt: `det [[${a}, ${b}], [${c}, ${d}]] + ${k}² = ?`,
                hint: '2×2 determinant plus square',
                answer
            };
        }

        // Linear equation with clean integer root: a(x - m) + b = c·x + d
        const x = randInt(4, 18);
        const a = randInt(5, 11);
        const c = randInt(2, a - 2);
        const shift = randInt(3, 15);
        const rhsConst = (a - c) * x + shift;
        return {
            kind: 'cursed_math',
            prompt: `${a}x + ${shift} = ${c}x + ${rhsConst}`,
            hint: 'Solve for x',
            answer: x
        };
    }

    /**
     * Picks an absurd dramatic confession phrase for Cursed mode.
     * @param {() => number} [rng=Math.random]
     * @returns {{ kind: 'cursed_phrase', phrase: string }}
     */
    function generateCursedPhraseChallenge(rng = Math.random) {
        const idx = Math.floor(rng() * CURSED_PHRASES.length) % CURSED_PHRASES.length;
        return { kind: 'cursed_phrase', phrase: CURSED_PHRASES[idx] };
    }

    /**
     * Generates a 3x3 micro-shade color challenge where 1 tile differs by a tiny +-2 RGB channel delta.
     * @param {() => number} [rng=Math.random]
     * @returns {{ kind: 'micro_color', baseHex: string, oddHex: string, oddIndex: number, tiles: string[] }}
     */
    function generateMicroColorChallenge(rng = Math.random) {
        const randInt = (min, max) => Math.floor(rng() * (max - min + 1)) + min;
        const toHex = (r, g, b) =>
            '#' +
            [r, g, b]
                .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
                .join('')
                .toUpperCase();

        const r = randInt(55, 195);
        const g = randInt(55, 195);
        const b = randInt(55, 195);
        const channel = Math.floor(rng() * 3) % 3;
        const delta = rng() < 0.5 ? 2 : -2;
        const oddRgb = [r, g, b];
        oddRgb[channel] = Math.max(0, Math.min(255, oddRgb[channel] + delta));

        const baseHex = toHex(r, g, b);
        const oddHex = toHex(oddRgb[0], oddRgb[1], oddRgb[2]);
        const oddIndex = Math.floor(rng() * 9) % 9;
        const tiles = [];
        for (let i = 0; i < 9; i++) {
            tiles.push(i === oddIndex ? oddHex : baseHex);
        }
        return { kind: 'micro_color', baseHex, oddHex, oddIndex, tiles };
    }

    /**
     * Creates a solved 3x3x3 Rubik's Cube represented as 27 cubies with 3D coords and face stickers.
     * @returns {Array<{ id: number, x: number, y: number, z: number, stickers: Record<string, string> }>}
     */
    function createSolvedCube() {
        const cubies = [];
        let id = 0;
        for (let x = -1; x <= 1; x++) {
            for (let y = -1; y <= 1; y++) {
                for (let z = -1; z <= 1; z++) {
                    const stickers = {};
                    if (y === 1) stickers.U = 'U';
                    if (y === -1) stickers.D = 'D';
                    if (z === 1) stickers.F = 'F';
                    if (z === -1) stickers.B = 'B';
                    if (x === -1) stickers.L = 'L';
                    if (x === 1) stickers.R = 'R';
                    cubies.push({ id: id++, x, y, z, stickers });
                }
            }
        }
        return cubies;
    }

    function rotateVecForMove(v, move) {
        const [x, y, z] = v;
        switch (move) {
            case 'R':
            case "L'":
            case "M'":
                return [x, z, -y];
            case "R'":
            case 'L':
            case 'M':
                return [x, -z, y];
            case 'U':
            case "D'":
            case "E'":
                return [-z, y, x];
            case "U'":
            case 'D':
            case 'E':
                return [z, y, -x];
            case 'F':
            case "B'":
            case 'S':
                return [y, -x, z];
            case "F'":
            case 'B':
            case "S'":
                return [-y, x, z];
            default:
                return [x, y, z];
        }
    }

    function isCubieInMoveLayer(cubie, move) {
        const face = move[0];
        if (face === 'R') return cubie.x === 1;
        if (face === 'L') return cubie.x === -1;
        if (face === 'M') return cubie.x === 0;
        if (face === 'U') return cubie.y === 1;
        if (face === 'D') return cubie.y === -1;
        if (face === 'E') return cubie.y === 0;
        if (face === 'F') return cubie.z === 1;
        if (face === 'B') return cubie.z === -1;
        if (face === 'S') return cubie.z === 0;
        return false;
    }

    /**
     * Returns a new 3x3x3 Rubik's Cube state after applying one standard move (U/D/F/B/L/R/M/E/S or prime ').
     * @param {Array} cube
     * @param {string} move
     * @returns {Array}
     */
    function applyCubeMove(cube, move) {
        if (!Array.isArray(cube) || !ALL_CUBE_MOVES.includes(move)) {
            return cube;
        }
        return cube.map((cubie) => {
            if (!isCubieInMoveLayer(cubie, move)) {
                return {
                    id: cubie.id,
                    x: cubie.x,
                    y: cubie.y,
                    z: cubie.z,
                    stickers: { ...cubie.stickers }
                };
            }
            const [nx, ny, nz] = rotateVecForMove([cubie.x, cubie.y, cubie.z], move);
            const nextStickers = {};
            for (const [face, color] of Object.entries(cubie.stickers)) {
                const normal = FACE_NORMALS[face];
                const [rx, ry, rz] = rotateVecForMove(normal, move);
                const nextFace = NORMAL_TO_FACE[`${rx},${ry},${rz}`];
                if (nextFace) {
                    nextStickers[nextFace] = color;
                }
            }
            return { id: cubie.id, x: nx, y: ny, z: nz, stickers: nextStickers };
        });
    }

    /**
     * Returns the inverse of a standard Rubik's Cube move (e.g. "R" <-> "R'").
     * @param {string} move
     * @returns {string}
     */
    function invertCubeMove(move) {
        if (!move) return '';
        return move.endsWith("'") ? move[0] : `${move}'`;
    }

    /**
     * Checks whether all 6 faces of a 3x3x3 Rubik's Cube have uniform sticker colors.
     * @param {Array} cube
     * @returns {boolean}
     */
    function isCubeSolved(cube) {
        if (!Array.isArray(cube) || cube.length !== 27) {
            return false;
        }
        const faces = [
            { name: 'U', axis: 'y', val: 1 },
            { name: 'D', axis: 'y', val: -1 },
            { name: 'F', axis: 'z', val: 1 },
            { name: 'B', axis: 'z', val: -1 },
            { name: 'L', axis: 'x', val: -1 },
            { name: 'R', axis: 'x', val: 1 }
        ];
        for (const f of faces) {
            let expected = null;
            let count = 0;
            for (const cubie of cube) {
                if (cubie[f.axis] === f.val) {
                    const color = cubie.stickers[f.name];
                    if (!color) return false;
                    if (expected === null) expected = color;
                    else if (color !== expected) return false;
                    count += 1;
                }
            }
            if (count !== 9) return false;
        }
        return true;
    }

    /**
     * Scrambles a solved 3x3x3 Rubik's Cube with `steps` non-cancelling moves (guaranteed solvable).
     * @param {number} [steps=CURSED_RUBIK_SCRAMBLE_STEPS]
     * @param {() => number} [rng=Math.random]
     * @returns {{ cube: Array, moves: string[] }}
     */
    function scrambleCube(steps = CURSED_RUBIK_SCRAMBLE_STEPS, rng = Math.random) {
        let cube = createSolvedCube();
        const moves = [];
        let lastFace = '';
        for (let i = 0; i < steps; i++) {
            const candidates = CUBE_MOVES.filter((m) => m[0] !== lastFace);
            const pick = candidates[Math.floor(rng() * candidates.length) % candidates.length];
            cube = applyCubeMove(cube, pick);
            moves.push(pick);
            lastFace = pick[0];
        }
        return { cube, moves };
    }

    /**
     * Generates a lighter 1-step keyboard-only challenge (math or phrase) for scroll checks.
     * @param {() => number} [rng=Math.random]
     * @param {'default' | 'cursed'} [difficulty='default']
     * @returns {{ kind: string, prompt?: string, phrase?: string, hint?: string, answer?: number }}
     */
    function generateScrollChallenge(rng = Math.random, difficulty = 'default') {
        if (difficulty === 'cursed') {
            return rng() < 0.5 ? generateCursedMathChallenge(rng) : generateCursedPhraseChallenge(rng);
        }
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
        CURSED_RUNAWAY_HITS,
        CURSED_RUBIK_SCRAMBLE_STEPS,
        PHRASES,
        CURSED_PHRASES,
        RUNAWAY_TAUNTS,
        CUBE_MOVES,
        CUBE_SLICE_MOVES,
        ALL_CUBE_MOVES,
        generateMathChallenge,
        generatePhraseChallenge,
        generateCursedMathChallenge,
        generateCursedPhraseChallenge,
        generateMicroColorChallenge,
        validateMathInput,
        validatePhraseInput,
        generateGridSequence,
        generateScrollChallenge,
        createSolvedCube,
        applyCubeMove,
        invertCubeMove,
        isCubeSolved,
        scrambleCube,
        isExemptXChallengeRoute
    };
});
