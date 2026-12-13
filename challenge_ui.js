/**
 * Minimalist dark-theme mindful friction challenge overlay UI.
 * Reusable in both the extension popup (compact mode) and full-page X.com overlays (Shadow DOM).
 * Exposed as `globalThis.YTFChallengeUI`.
 */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.YTFChallengeUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const OVERLAY_HOST_ID = 'ytf-challenge-host';

    const SHADOW_STYLES = `
        * { box-sizing: border-box; }
        .backdrop {
            position: fixed;
            inset: 0;
            width: 100vw;
            height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            background: rgba(7, 7, 9, 0.92);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            font-family: "Inter", "SF Pro Text", "Segoe UI", system-ui, -apple-system, sans-serif;
            color: #f4f4f5;
        }
        .card {
            width: min(310px, calc(100vw - 24px));
            background: #131316;
            border: 1px solid rgba(255, 255, 255, 0.14);
            border-radius: 12px;
            padding: 14px;
            box-shadow: 0 20px 48px rgba(0, 0, 0, 0.78);
        }
        .card.is-compact {
            width: calc(100vw - 16px);
            max-width: 258px;
            padding: 11px;
        }
        .top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 8px;
        }
        .title {
            font-size: 11.5px;
            font-weight: 600;
            letter-spacing: 0.04em;
            text-transform: uppercase;
            color: #a1a1aa;
        }
        .step-badge {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 10.5px;
            color: #71717a;
            padding: 1px 6px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            background: #0a0a0b;
        }
        .subtitle {
            font-size: 12px;
            color: #a1a1aa;
            margin: 0 0 10px;
            line-height: 1.35;
        }
        .prompt-box {
            background: #0a0a0b;
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 8px;
            padding: 10px;
            text-align: center;
            margin-bottom: 10px;
            user-select: none;
            -webkit-user-select: none;
        }
        .prompt-math {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 20px;
            font-weight: 600;
            letter-spacing: 0.04em;
            color: #f4f4f5;
        }
        .prompt-phrase {
            font-size: 13px;
            font-weight: 500;
            color: #f4f4f5;
            line-height: 1.4;
        }
        .text-input {
            width: 100%;
            height: 32px;
            padding: 0 10px;
            border-radius: 7px;
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: #0a0a0b;
            color: #f4f4f5;
            font-family: inherit;
            font-size: 13px;
            outline: none;
            margin-bottom: 8px;
        }
        .text-input:focus {
            border-color: rgba(255, 255, 255, 0.34);
        }
        .grid-5x5 {
            display: grid;
            grid-template-columns: repeat(5, 1fr);
            gap: 5px;
            margin-bottom: 8px;
        }
        .card.is-compact .grid-5x5 {
            gap: 4px;
        }
        .grid-cell {
            aspect-ratio: 1 / 1;
            border-radius: 6px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            background: #0a0a0b;
            cursor: pointer;
            padding: 0;
            transition: background-color 0.12s ease, border-color 0.12s ease, transform 0.08s ease;
        }
        .grid-cell:hover:not(:disabled) {
            border-color: rgba(255, 255, 255, 0.28);
        }
        .grid-cell:disabled {
            cursor: default;
        }
        .grid-cell.is-flash {
            background: #418b60;
            border-color: #4ade80;
            transform: scale(0.95);
        }
        .grid-cell.is-hit {
            background: rgba(65, 139, 96, 0.45);
            border-color: #4ade80;
        }
        .grid-cell.is-wrong {
            background: rgba(239, 68, 68, 0.45);
            border-color: #f87171;
        }
        .error {
            min-height: 15px;
            font-size: 11px;
            color: #f87171;
            margin: 0 0 8px;
        }
        .actions {
            display: flex;
            align-items: center;
            justify-content: flex-end;
            gap: 6px;
        }
        .btn {
            height: 28px;
            padding: 0 11px;
            border-radius: 7px;
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: #1c1c21;
            color: #d4d4d8;
            font-family: inherit;
            font-size: 12px;
            font-weight: 500;
            cursor: pointer;
        }
        .btn:hover {
            border-color: rgba(255, 255, 255, 0.28);
            color: #ffffff;
        }
        .btn-primary {
            background: #f4f4f5;
            border-color: #f4f4f5;
            color: #0a0a0b;
            font-weight: 600;
        }
        .btn-primary:hover {
            background: #ffffff;
            color: #0a0a0b;
        }
        /* --- Cursed Mode Styling --- */
        .card.is-cursed {
            width: min(350px, calc(100vw - 24px));
            border-color: rgba(239, 68, 68, 0.42);
            box-shadow: 0 20px 56px rgba(127, 29, 29, 0.45), 0 0 0 1px rgba(239, 68, 68, 0.16);
        }
        .card.is-compact.is-cursed {
            width: calc(100vw - 16px);
            max-width: 258px;
        }
        .card.is-cursed .title {
            color: #f87171;
        }
        .card.is-cursed .step-badge {
            border-color: rgba(239, 68, 68, 0.36);
            color: #fca5a5;
            background: rgba(127, 29, 29, 0.28);
        }
        .prompt-cursed-math {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 16px;
            font-weight: 600;
            color: #fecaca;
            line-height: 1.4;
        }
        .prompt-hint {
            margin-top: 4px;
            font-family: inherit;
            font-size: 11px;
            font-weight: 400;
            color: #a1a1aa;
        }
        .runaway-arena {
            position: relative;
            width: 100%;
            height: 164px;
            border-radius: 9px;
            border: 1px dashed rgba(239, 68, 68, 0.35);
            background: radial-gradient(circle at 50% 50%, rgba(127, 29, 29, 0.14), #09090b);
            overflow: hidden;
            margin-bottom: 8px;
        }
        .card.is-compact .runaway-arena {
            height: 136px;
        }
        .runaway-btn {
            position: absolute;
            height: 28px;
            padding: 0 10px;
            border-radius: 7px;
            border: 1px solid #f87171;
            background: #dc2626;
            color: #ffffff;
            font-family: inherit;
            font-size: 11.5px;
            font-weight: 600;
            cursor: pointer;
            white-space: nowrap;
            transition: left 0.11s ease-out, top 0.11s ease-out, transform 0.08s ease;
        }
        .runaway-btn:hover {
            background: #ef4444;
        }
        .runaway-taunt {
            position: absolute;
            left: 8px;
            bottom: 6px;
            font-size: 11px;
            color: #a1a1aa;
            pointer-events: none;
        }
        /* --- Interactive CSS 3D Rubik's Cube --- */
        .cube-viewport {
            position: relative;
            width: 100%;
            height: 178px;
            border-radius: 9px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            background: radial-gradient(circle at 50% 42%, #18181f, #08080a);
            display: flex;
            align-items: center;
            justify-content: center;
            perspective: 520px;
            overflow: hidden;
            cursor: grab;
            user-select: none;
            -webkit-user-select: none;
            margin-bottom: 8px;
        }
        .cube-viewport:active {
            cursor: grabbing;
        }
        .card.is-compact .cube-viewport {
            height: 142px;
        }
        .cube-scene {
            position: relative;
            width: 0;
            height: 0;
            transform-style: preserve-3d;
        }
        .cube-pivot {
            position: absolute;
            left: 0;
            top: 0;
            width: 0;
            height: 0;
            transform-style: preserve-3d;
            transition: transform 190ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cubie {
            position: absolute;
            left: 0;
            top: 0;
            transform-style: preserve-3d;
        }
        .cubie-face {
            position: absolute;
            inset: 0;
            border-radius: 4px;
            border: 2px solid #09090b;
            backface-visibility: hidden;
            box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
            cursor: pointer;
        }
        .cube-hud {
            position: absolute;
            left: 8px;
            top: 6px;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 10px;
            color: #a1a1aa;
            pointer-events: none;
        }
        .cube-solved-banner {
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            background: rgba(10, 10, 11, 0.72);
            color: #4ade80;
            font-size: 18px;
            font-weight: 700;
            letter-spacing: 0.08em;
        }
        .cube-controls {
            display: grid;
            grid-template-columns: repeat(6, 1fr);
            gap: 4px;
            margin-bottom: 8px;
        }
        .cube-move-btn {
            height: 26px;
            padding: 0;
            border-radius: 6px;
            border: 1px solid rgba(255, 255, 255, 0.12);
            background: #18181c;
            color: #e4e4e7;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 11px;
            font-weight: 600;
            cursor: pointer;
        }
        .cube-move-btn:hover {
            border-color: rgba(248, 113, 113, 0.5);
            background: #222228;
            color: #ffffff;
        }
        .card.is-compact .cube-move-btn {
            height: 23px;
            font-size: 10.5px;
        }
        /* --- 3x3 Micro-Shade Color Grid --- */
        .grid-3x3 {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 6px;
            margin-bottom: 8px;
        }
        .color-tile {
            aspect-ratio: 1 / 1;
            border-radius: 8px;
            border: 2px solid rgba(255, 255, 255, 0.1);
            cursor: pointer;
            padding: 4px;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: transform 0.08s ease, border-color 0.12s ease;
        }
        .color-tile:hover:not(:disabled) {
            transform: scale(0.97);
            border-color: rgba(255, 255, 255, 0.35);
        }
        .color-tile:disabled {
            cursor: default;
        }
        .color-tile.is-odd-reveal {
            border-color: #4ade80;
            box-shadow: 0 0 0 2px rgba(74, 222, 128, 0.45);
        }
        .color-tile.is-wrong-pick {
            border-color: #f87171;
            box-shadow: 0 0 0 2px rgba(248, 113, 113, 0.5);
        }
        .color-hex {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 10px;
            font-weight: 700;
            color: #ffffff;
            background: rgba(10, 10, 11, 0.72);
            padding: 2px 5px;
            border-radius: 4px;
            opacity: 0;
            transition: opacity 0.12s ease;
        }
        .color-hex.is-visible {
            opacity: 1;
        }
        .card.is-compact .color-hex {
            font-size: 9px;
            padding: 1px 3px;
        }
        /* --- Meme Photo Upload Dropzone --- */
        .upload-dropzone {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 6px;
            width: 100%;
            min-height: 92px;
            padding: 12px;
            border-radius: 9px;
            border: 1.5px dashed rgba(248, 113, 113, 0.45);
            background: rgba(127, 29, 29, 0.12);
            color: #e4e4e7;
            cursor: pointer;
            text-align: center;
            margin-bottom: 8px;
            transition: background-color 0.14s ease, border-color 0.14s ease;
        }
        .upload-dropzone:hover {
            background: rgba(127, 29, 29, 0.22);
            border-color: rgba(248, 113, 113, 0.75);
        }
        .upload-input {
            position: absolute;
            width: 1px;
            height: 1px;
            opacity: 0;
            pointer-events: none;
        }
        .upload-icon {
            font-size: 20px;
            line-height: 1;
        }
        .upload-label {
            font-size: 12px;
            font-weight: 500;
            color: #f4f4f5;
            word-break: break-all;
        }
        .upload-note {
            font-size: 10.5px;
            color: #a1a1aa;
        }
    `;

    let activeClose = null;

    function closeActiveChallenge() {
        if (typeof activeClose === 'function') {
            const fn = activeClose;
            activeClose = null;
            fn();
        }
    }

    /**
     * Opens a minimalist dark challenge overlay and resolves to `true` when solved or `false` if cancelled.
     * @param {{
     *   mode: 'full' | 'scroll',
     *   title?: string,
     *   subtitle?: string,
     *   cancellable?: boolean,
     *   compact?: boolean
     * }} options
     * @returns {Promise<boolean>}
     */
    function openChallenge(options = {}) {
        const logic = globalThis.YTFChallengeLogic;
        if (!logic || typeof document === 'undefined') {
            return Promise.resolve(true);
        }

        closeActiveChallenge();

        const mode = options.mode === 'scroll' ? 'scroll' : 'full';
        const difficulty = options.difficulty === 'cursed' ? 'cursed' : 'default';
        const isCursed = difficulty === 'cursed';
        const cancellable = Boolean(options.cancellable);
        const compact = Boolean(options.compact);

        const remainingStages =
            mode === 'full'
                ? isCursed
                    ? ['cursed_math', 'micro_color', 'fake_upload', 'cursed_phrase', 'runaway', 'rubik3d']
                    : ['math', 'phrase', 'grid']
                : [logic.generateScrollChallenge(Math.random, difficulty).kind];

        return new Promise((resolve) => {
            let settled = false;
            let poolIndex = 0;
            let solvedCount = 0;
            let flashTimers = [];

            const clearFlashTimers = () => {
                for (const id of flashTimers) clearTimeout(id);
                flashTimers = [];
            };

            const host = document.createElement('div');
            host.id = OVERLAY_HOST_ID;
            if (host.style) {
                host.style.cssText =
                    'position:fixed!important;top:0!important;left:0!important;right:0!important;bottom:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important;display:block!important;visibility:visible!important;opacity:1!important;margin:0!important;padding:0!important;border:0!important;pointer-events:auto!important;';
            }
            const shadow =
                typeof host.attachShadow === 'function' ? host.attachShadow({ mode: 'open' }) : host;

            const style = document.createElement('style');
            style.textContent = SHADOW_STYLES;
            shadow.appendChild(style);

            const backdrop = document.createElement('div');
            backdrop.className = 'backdrop';
            shadow.appendChild(backdrop);

            const card = document.createElement('div');
            card.className = [
                'card',
                compact ? 'is-compact' : '',
                isCursed ? 'is-cursed' : ''
            ]
                .filter(Boolean)
                .join(' ');
            backdrop.appendChild(card);

            const prevOverflow = document.documentElement ? document.documentElement.style.overflow : '';
            const prevBodyMinHeight = document.body ? document.body.style.minHeight : '';
            if (!compact && document.documentElement) {
                document.documentElement.style.overflow = 'hidden';
            } else if (compact && document.body) {
                document.body.style.minHeight = isCursed ? '372px' : '316px';
            }

            const stopKeyLeak = (e) => {
                if (e.key === 'Escape' && cancellable) {
                    e.preventDefault();
                    e.stopPropagation();
                    finish(false);
                    return;
                }
                e.stopPropagation();
            };

            const finish = (passed) => {
                if (settled) return;
                settled = true;
                clearFlashTimers();
                host.removeEventListener('keydown', stopKeyLeak, true);
                host.removeEventListener('keyup', stopKeyLeak, true);
                host.removeEventListener('keypress', stopKeyLeak, true);
                host.remove();
                if (!compact && document.documentElement) {
                    document.documentElement.style.overflow = prevOverflow;
                } else if (compact && document.body) {
                    document.body.style.minHeight = prevBodyMinHeight;
                }
                if (activeClose === cancelNow) {
                    activeClose = null;
                }
                resolve(passed);
            };

            const cancelNow = () => finish(false);
            activeClose = cancelNow;

            host.addEventListener('keydown', stopKeyLeak, true);
            host.addEventListener('keyup', stopKeyLeak, true);
            host.addEventListener('keypress', stopKeyLeak, true);

            const mountParent = compact
                ? document.body || document.documentElement
                : document.documentElement || document.body;
            if (mountParent) {
                mountParent.appendChild(host);
            }

            const renderStage = () => {
                clearFlashTimers();
                while (card.firstChild) {
                    card.firstChild.remove();
                }

                const stage = remainingStages[poolIndex % remainingStages.length];
                card.dataset.stage = stage;
                const top = document.createElement('div');
                top.className = 'top';

                const titleEl = document.createElement('span');
                titleEl.className = 'title';
                const baseTitle =
                    options.title || (mode === 'scroll' ? 'Scroll check' : 'Focus check');
                titleEl.textContent = isCursed ? `☠ ${baseTitle}` : baseTitle;

                const stepEl = document.createElement('span');
                stepEl.className = 'step-badge';
                stepEl.textContent = `${solvedCount + 1} / ${solvedCount + remainingStages.length}`;

                top.appendChild(titleEl);
                top.appendChild(stepEl);
                card.appendChild(top);

                const subEl = document.createElement('p');
                subEl.className = 'subtitle';
                if (stage === 'math') {
                    subEl.textContent = options.subtitle || 'Solve to continue:';
                } else if (stage === 'cursed_math') {
                    subEl.textContent = 'Cursed math — prove your brain still works:';
                } else if (stage === 'phrase') {
                    subEl.textContent = 'Type this phrase manually:';
                } else if (stage === 'cursed_phrase') {
                    subEl.textContent = 'Sign the doomscrolling waiver manually:';
                } else if (stage === 'micro_color') {
                    subEl.textContent = 'Pick the ONE tile with a slightly different shade:';
                } else if (stage === 'fake_upload') {
                    subEl.textContent = 'Biometric check — attach a photo of your dick:';
                } else if (stage === 'runaway') {
                    subEl.textContent = 'Catch the cowardly button 5 times:';
                } else if (stage === 'rubik3d') {
                    subEl.textContent = 'Solve the 3D Rubik’s Cube (drag to orbit, buttons/keys U D F B L R):';
                } else {
                    subEl.textContent = 'Watch and repeat the 5×5 sequence:';
                }
                card.appendChild(subEl);

                const errEl = document.createElement('p');
                errEl.className = 'error';

                const nextStage = () => {
                    remainingStages.splice(poolIndex % remainingStages.length, 1);
                    solvedCount += 1;
                    if (remainingStages.length === 0) {
                        finish(true);
                    } else {
                        poolIndex = poolIndex % remainingStages.length;
                        renderStage();
                    }
                };

                const rotateOnFail = (delayMs = 750) => {
                    clearFlashTimers();
                    if (remainingStages.length > 1) {
                        poolIndex = (poolIndex + 1) % remainingStages.length;
                    } else if (mode === 'scroll') {
                        remainingStages[0] = logic.generateScrollChallenge(Math.random, difficulty).kind;
                    }
                    flashTimers.push(setTimeout(renderStage, delayMs));
                };

                const removeGagAndAdvance = (delayMs = 1700) => {
                    clearFlashTimers();
                    remainingStages.splice(poolIndex % remainingStages.length, 1);
                    if (remainingStages.length === 0) {
                        flashTimers.push(setTimeout(() => finish(true), delayMs));
                    } else {
                        poolIndex = poolIndex % remainingStages.length;
                        flashTimers.push(setTimeout(renderStage, delayMs));
                    }
                };

                if (
                    stage === 'math' ||
                    stage === 'phrase' ||
                    stage === 'cursed_math' ||
                    stage === 'cursed_phrase'
                ) {
                    const isMathStage = stage === 'math' || stage === 'cursed_math';
                    const data =
                        stage === 'math'
                            ? logic.generateMathChallenge()
                            : stage === 'cursed_math'
                              ? logic.generateCursedMathChallenge()
                              : stage === 'cursed_phrase'
                                ? logic.generateCursedPhraseChallenge()
                                : logic.generatePhraseChallenge();

                    const promptBox = document.createElement('div');
                    promptBox.className = 'prompt-box';
                    promptBox.classList.add(
                        stage === 'cursed_math'
                            ? 'prompt-cursed-math'
                            : isMathStage
                              ? 'prompt-math'
                              : 'prompt-phrase'
                    );
                    promptBox.textContent = isMathStage ? data.prompt : data.phrase;
                    if (stage === 'cursed_math' && data.hint) {
                        const hintEl = document.createElement('div');
                        hintEl.className = 'prompt-hint';
                        hintEl.textContent = data.hint;
                        promptBox.appendChild(hintEl);
                    }
                    card.appendChild(promptBox);

                    const input = document.createElement('input');
                    input.type = 'text';
                    input.className = 'text-input';
                    input.autocomplete = 'off';
                    input.spellcheck = false;
                    input.placeholder = isMathStage ? 'Enter integer result...' : 'Type exact phrase...';

                    // Prevent pasting or dropping text so keyboard entry is genuine.
                    const blockPaste = (e) => {
                        e.preventDefault();
                        errEl.textContent = isCursed
                            ? 'Nice try, paste goblin. Type it out.'
                            : 'Type manually (paste disabled)';
                    };
                    input.addEventListener('paste', blockPaste);
                    input.addEventListener('drop', blockPaste);
                    card.appendChild(input);
                    card.appendChild(errEl);

                    const actions = document.createElement('div');
                    actions.className = 'actions';

                    if (cancellable) {
                        const cancelBtn = document.createElement('button');
                        cancelBtn.type = 'button';
                        cancelBtn.className = 'btn';
                        cancelBtn.textContent = 'Cancel';
                        cancelBtn.addEventListener('click', () => finish(false));
                        actions.appendChild(cancelBtn);
                    }

                    const submitBtn = document.createElement('button');
                    submitBtn.type = 'button';
                    submitBtn.className = 'btn btn-primary';
                    submitBtn.textContent = remainingStages.length === 1 ? 'Unlock' : 'Next';

                    let locked = false;
                    const handleSubmit = () => {
                        if (locked) return;
                        const ok = isMathStage
                            ? logic.validateMathInput(input.value, data.answer)
                            : logic.validatePhraseInput(input.value, data.phrase);
                        if (ok) {
                            locked = true;
                            nextStage();
                        } else {
                            locked = true;
                            input.disabled = true;
                            submitBtn.disabled = true;
                            errEl.textContent = isMathStage
                                ? isCursed
                                    ? 'Wrong. Switching to another trial...'
                                    : 'Incorrect — switching to next challenge...'
                                : isCursed
                                  ? 'Typo detected. Rotating to next trial...'
                                  : 'Mismatch — switching to next challenge...';
                            rotateOnFail(750);
                        }
                    };

                    submitBtn.addEventListener('click', handleSubmit);
                    input.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSubmit();
                        }
                    });

                    actions.appendChild(submitBtn);
                    card.appendChild(actions);
                    setTimeout(() => input.focus(), 10);
                    return;
                }

                if (stage === 'micro_color') {
                    const data = logic.generateMicroColorChallenge();
                    const grid = document.createElement('div');
                    grid.className = 'grid-3x3';
                    const tileEls = [];
                    const hexEls = [];
                    let picked = false;

                    for (let i = 0; i < 9; i++) {
                        const tile = document.createElement('button');
                        tile.type = 'button';
                        tile.className = 'color-tile';
                        tile.dataset.tileIndex = String(i);
                        tile.style.background = data.tiles[i];

                        const hexSpan = document.createElement('span');
                        hexSpan.className = 'color-hex';
                        hexSpan.textContent = data.tiles[i];
                        tile.appendChild(hexSpan);

                        tile.addEventListener('click', () => {
                            if (picked) return;
                            picked = true;
                            for (let j = 0; j < 9; j++) {
                                tileEls[j].disabled = true;
                                hexEls[j].classList.add('is-visible');
                            }
                            tileEls[data.oddIndex].classList.add('is-odd-reveal');

                            if (i === data.oddIndex) {
                                errEl.style.color = '#4ade80';
                                errEl.textContent = `Superhuman vision! (${data.oddHex} vs ${data.baseHex})`;
                                flashTimers.push(setTimeout(nextStage, 950));
                            } else {
                                tile.classList.add('is-wrong-pick');
                                errEl.textContent = `Wrong! Odd tile was ${data.oddHex} vs ${data.baseHex}. Next trial...`;
                                rotateOnFail(1500);
                            }
                        });

                        tileEls.push(tile);
                        hexEls.push(hexSpan);
                        grid.appendChild(tile);
                    }

                    card.appendChild(grid);
                    card.appendChild(errEl);

                    const actions = document.createElement('div');
                    actions.className = 'actions';
                    if (cancellable) {
                        const cancelBtn = document.createElement('button');
                        cancelBtn.type = 'button';
                        cancelBtn.className = 'btn';
                        cancelBtn.textContent = 'Cancel';
                        cancelBtn.addEventListener('click', () => finish(false));
                        actions.appendChild(cancelBtn);
                    }
                    card.appendChild(actions);
                    return;
                }

                if (stage === 'fake_upload') {
                    let chosenName = '';
                    let submitted = false;

                    const dropzone = document.createElement('label');
                    dropzone.className = 'upload-dropzone';

                    const fileInput = document.createElement('input');
                    fileInput.type = 'file';
                    fileInput.accept = 'image/*';
                    fileInput.className = 'upload-input';

                    const iconEl = document.createElement('span');
                    iconEl.className = 'upload-icon';
                    iconEl.textContent = '📷';

                    const labelEl = document.createElement('span');
                    labelEl.className = 'upload-label';
                    labelEl.textContent = 'Click to attach image file...';

                    const noteEl = document.createElement('span');
                    noteEl.className = 'upload-note';
                    noteEl.textContent = 'JPG / PNG / WEBP · Processed 100% locally (never uploaded)';

                    fileInput.addEventListener('change', () => {
                        const file = fileInput.files && fileInput.files[0];
                        if (file) {
                            chosenName = file.name || 'selected_photo.jpg';
                            labelEl.textContent = `Selected: ${chosenName}`;
                            errEl.textContent = '';
                        }
                    });

                    dropzone.appendChild(fileInput);
                    dropzone.appendChild(iconEl);
                    dropzone.appendChild(labelEl);
                    dropzone.appendChild(noteEl);
                    card.appendChild(dropzone);
                    card.appendChild(errEl);

                    const actions = document.createElement('div');
                    actions.className = 'actions';

                    if (cancellable) {
                        const cancelBtn = document.createElement('button');
                        cancelBtn.type = 'button';
                        cancelBtn.className = 'btn';
                        cancelBtn.textContent = 'Cancel';
                        cancelBtn.addEventListener('click', () => finish(false));
                        actions.appendChild(cancelBtn);
                    }

                    const submitBtn = document.createElement('button');
                    submitBtn.type = 'button';
                    submitBtn.className = 'btn btn-primary';
                    submitBtn.textContent = 'Next';
                    submitBtn.addEventListener('click', () => {
                        if (submitted) return;
                        if (!chosenName && !(fileInput.files && fileInput.files.length > 0)) {
                            errEl.textContent = 'Please attach a photo first.';
                            return;
                        }
                        submitted = true;
                        fileInput.disabled = true;
                        submitBtn.disabled = true;
                        if (Math.random() < 0.4) {
                            errEl.style.color = '#4ade80';
                            errEl.textContent =
                                'Impressive! Your dick is big enough — verification passed.';
                            flashTimers.push(setTimeout(nextStage, 1200));
                        } else {
                            errEl.textContent =
                                'Your dick is too small — verification failed. Moving to another trial...';
                            removeGagAndAdvance(1700);
                        }
                    });

                    actions.appendChild(submitBtn);
                    card.appendChild(actions);
                    return;
                }

                if (stage === 'runaway') {
                    const targetHits = logic.CURSED_RUNAWAY_HITS || 5;
                    const taunts = logic.RUNAWAY_TAUNTS || ['Too slow.'];
                    let hits = 0;
                    let dodges = 0;

                    const arena = document.createElement('div');
                    arena.className = 'runaway-arena';

                    const tauntEl = document.createElement('span');
                    tauntEl.className = 'runaway-taunt';
                    tauntEl.textContent = `Catches: 0 / ${targetHits}`;

                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'runaway-btn';
                    btn.textContent = 'Click me (0/5)';
                    btn.style.left = '16px';
                    btn.style.top = '16px';

                    const moveRandomly = () => {
                        const maxLeft = Math.max(20, (arena.clientWidth || (compact ? 230 : 310)) - 116);
                        const maxTop = Math.max(20, (arena.clientHeight || (compact ? 136 : 164)) - 52);
                        const nx = Math.floor(Math.random() * maxLeft);
                        const ny = Math.floor(Math.random() * maxTop);
                        btn.style.left = `${nx}px`;
                        btn.style.top = `${ny}px`;
                    };

                    btn.addEventListener('mouseenter', () => {
                        // Gets slightly more tired every few dodges so it stays fun & catchable!
                        const dodgeChance = Math.max(0.25, 0.78 - dodges * 0.05);
                        if (Math.random() < dodgeChance) {
                            dodges += 1;
                            moveRandomly();
                            tauntEl.textContent = `${taunts[dodges % taunts.length]} (${hits}/${targetHits})`;
                        }
                    });

                    btn.addEventListener('click', () => {
                        hits += 1;
                        if (hits >= targetHits) {
                            nextStage();
                            return;
                        }
                        btn.textContent = `Click me (${hits}/${targetHits})`;
                        tauntEl.textContent = `Nice catch! ${hits} / ${targetHits}`;
                        moveRandomly();
                    });

                    arena.appendChild(btn);
                    arena.appendChild(tauntEl);
                    card.appendChild(arena);
                    card.appendChild(errEl);

                    const actions = document.createElement('div');
                    actions.className = 'actions';
                    if (cancellable) {
                        const cancelBtn = document.createElement('button');
                        cancelBtn.type = 'button';
                        cancelBtn.className = 'btn';
                        cancelBtn.textContent = 'Cancel';
                        cancelBtn.addEventListener('click', () => finish(false));
                        actions.appendChild(cancelBtn);
                    }
                    card.appendChild(actions);
                    return;
                }

                if (stage === 'rubik3d') {
                    const STICKER_COLORS = {
                        U: '#f4f4f5',
                        D: '#facc15',
                        F: '#22c55e',
                        B: '#3b82f6',
                        R: '#ef4444',
                        L: '#f97316'
                    };
                    const cubieSize = compact ? 25 : 34;
                    const half = cubieSize / 2;

                    const MOVE_CSS_ROTATION = {
                        R: 'rotateX(90deg)',
                        "L'": 'rotateX(90deg)',
                        "M'": 'rotateX(90deg)',
                        "R'": 'rotateX(-90deg)',
                        L: 'rotateX(-90deg)',
                        M: 'rotateX(-90deg)',
                        U: 'rotateY(-90deg)',
                        "D'": 'rotateY(-90deg)',
                        "E'": 'rotateY(-90deg)',
                        "U'": 'rotateY(90deg)',
                        D: 'rotateY(90deg)',
                        E: 'rotateY(90deg)',
                        F: 'rotateZ(90deg)',
                        "B'": 'rotateZ(90deg)',
                        S: 'rotateZ(90deg)',
                        "F'": 'rotateZ(-90deg)',
                        B: 'rotateZ(-90deg)',
                        "S'": 'rotateZ(-90deg)'
                    };
                    const MOVE_OMEGA = {
                        R: [-1, 0, 0],
                        "L'": [-1, 0, 0],
                        "M'": [-1, 0, 0],
                        "R'": [1, 0, 0],
                        L: [1, 0, 0],
                        M: [1, 0, 0],
                        U: [0, -1, 0],
                        "D'": [0, -1, 0],
                        "E'": [0, -1, 0],
                        "U'": [0, 1, 0],
                        D: [0, 1, 0],
                        E: [0, 1, 0],
                        F: [0, 0, -1],
                        "B'": [0, 0, -1],
                        S: [0, 0, -1],
                        "F'": [0, 0, 1],
                        B: [0, 0, 1],
                        "S'": [0, 0, 1]
                    };
                    const FACE_NORMALS = {
                        R: [1, 0, 0],
                        L: [-1, 0, 0],
                        U: [0, 1, 0],
                        D: [0, -1, 0],
                        F: [0, 0, 1],
                        B: [0, 0, -1]
                    };
                    const allMoves = logic.ALL_CUBE_MOVES || logic.CUBE_MOVES;
                    const isCubieInLayer = (cubie, move) => {
                        const f = move[0];
                        if (f === 'R') return cubie.x === 1;
                        if (f === 'L') return cubie.x === -1;
                        if (f === 'M') return cubie.x === 0;
                        if (f === 'U') return cubie.y === 1;
                        if (f === 'D') return cubie.y === -1;
                        if (f === 'E') return cubie.y === 0;
                        if (f === 'F') return cubie.z === 1;
                        if (f === 'B') return cubie.z === -1;
                        if (f === 'S') return cubie.z === 0;
                        return false;
                    };

                    const initialScramble = logic.scrambleCube(logic.CURSED_RUBIK_SCRAMBLE_STEPS || 4);
                    let cubeState = initialScramble.cube;
                    let moveCount = 0;
                    let rotX = -26;
                    let rotY = -34;
                    let isSolved = false;
                    let isAnimating = false;
                    const moveQueue = [];
                    const cubieDomMap = new Map();

                    const viewport = document.createElement('div');
                    viewport.className = 'cube-viewport';

                    const hud = document.createElement('span');
                    hud.className = 'cube-hud';
                    hud.textContent = 'Moves: 0 · Drag cube to turn, bg to orbit';
                    viewport.appendChild(hud);

                    const scene = document.createElement('div');
                    scene.className = 'cube-scene';
                    const applyCamera = () => {
                        scene.style.transform = `rotateX(${rotX}deg) rotateY(${rotY}deg)`;
                    };
                    applyCamera();
                    viewport.appendChild(scene);

                    const faceTransforms = {
                        F: `translateZ(${half}px)`,
                        B: `rotateY(180deg) translateZ(${half}px)`,
                        R: `rotateY(90deg) translateZ(${half}px)`,
                        L: `rotateY(-90deg) translateZ(${half}px)`,
                        U: `rotateX(90deg) translateZ(${half}px)`,
                        D: `rotateX(-90deg) translateZ(${half}px)`
                    };

                    const renderCubeDom = () => {
                        cubieDomMap.clear();
                        while (scene.firstChild) {
                            scene.firstChild.remove();
                        }
                        for (const cubie of cubeState) {
                            const el = document.createElement('div');
                            el.className = 'cubie';
                            el.style.width = `${cubieSize}px`;
                            el.style.height = `${cubieSize}px`;
                            el.style.marginLeft = `${-half}px`;
                            el.style.marginTop = `${-half}px`;
                            el.style.transform = `translate3d(${cubie.x * cubieSize}px, ${-cubie.y * cubieSize}px, ${cubie.z * cubieSize}px)`;

                            for (const faceName of ['U', 'D', 'F', 'B', 'L', 'R']) {
                                const faceEl = document.createElement('div');
                                faceEl.className = 'cubie-face';
                                faceEl.style.transform = faceTransforms[faceName];
                                const sticker = cubie.stickers[faceName];
                                faceEl.style.background = sticker ? STICKER_COLORS[sticker] : '#111114';
                                if (sticker) {
                                    faceEl.dataset.cubieId = String(cubie.id);
                                    faceEl.dataset.face = faceName;
                                }
                                el.appendChild(faceEl);
                            }
                            cubieDomMap.set(cubie.id, el);
                            scene.appendChild(el);
                        }
                    };
                    renderCubeDom();

                    const projectVecToScreen = (vx, vy, vz) => {
                        // Convert math +Y-up to CSS +Y-down
                        const x0 = vx;
                        const y0 = -vy;
                        const z0 = vz;
                        const ry = (rotY * Math.PI) / 180;
                        const rx = (rotX * Math.PI) / 180;
                        const cosY = Math.cos(ry);
                        const sinY = Math.sin(ry);
                        const x1 = x0 * cosY + z0 * sinY;
                        const y1 = y0;
                        const z1 = -x0 * sinY + z0 * cosY;
                        const cosX = Math.cos(rx);
                        const sinX = Math.sin(rx);
                        const x2 = x1;
                        const y2 = y1 * cosX - z1 * sinX;
                        return [x2, y2];
                    };

                    const resolveDragMove = (cubie, faceName, dx, dy) => {
                        const dragLen = Math.hypot(dx, dy);
                        if (dragLen < 16) return null;
                        const ndx = dx / dragLen;
                        const ndy = dy / dragLen;

                        const n = FACE_NORMALS[faceName];
                        if (!n) return null;
                        const px = cubie.x + 0.5 * n[0];
                        const py = cubie.y + 0.5 * n[1];
                        const pz = cubie.z + 0.5 * n[2];

                        let bestMove = null;
                        let bestDot = 0.45;

                        for (const move of allMoves) {
                            if (!isCubieInLayer(cubie, move)) continue;
                            // Skip rotating around the clicked face's own normal (spin in place)
                            if (move[0] === faceName) continue;
                            const [ox, oy, oz] = MOVE_OMEGA[move];
                            // Instantaneous tangent velocity = omega x P
                            const tx = oy * pz - oz * py;
                            const ty = oz * px - ox * pz;
                            const tz = ox * py - oy * px;
                            const [sx, sy] = projectVecToScreen(tx, ty, tz);
                            const sLen = Math.hypot(sx, sy);
                            if (sLen < 0.05) continue;
                            const dot = (sx / sLen) * ndx + (sy / sLen) * ndy;
                            if (dot > bestDot) {
                                bestDot = dot;
                                bestMove = move;
                            }
                        }
                        return bestMove;
                    };

                    const runNextMove = () => {
                        if (isSolved || isAnimating || moveQueue.length === 0) return;
                        const move = moveQueue.shift();
                        isAnimating = true;

                        const pivot = document.createElement('div');
                        pivot.className = 'cube-pivot';
                        pivot.style.transform = 'rotateX(0deg)';
                        scene.appendChild(pivot);

                        for (const cubie of cubeState) {
                            if (isCubieInLayer(cubie, move)) {
                                const el = cubieDomMap.get(cubie.id);
                                if (el) pivot.appendChild(el);
                            }
                        }

                        const startAnim = () => {
                            pivot.style.transform = MOVE_CSS_ROTATION[move] || 'rotateX(0deg)';
                        };
                        if (typeof requestAnimationFrame === 'function') {
                            requestAnimationFrame(() => requestAnimationFrame(startAnim));
                        } else {
                            startAnim();
                        }

                        flashTimers.push(
                            setTimeout(() => {
                                cubeState = logic.applyCubeMove(cubeState, move);
                                moveCount += 1;
                                hud.textContent = `Moves: ${moveCount} · Last: ${move}`;
                                isAnimating = false;
                                renderCubeDom();
                                errEl.textContent = '';
                                runNextMove();
                            }, 205)
                        );
                    };

                    const performMove = (move) => {
                        if (isSolved) return;
                        if (moveQueue.length < 3) {
                            moveQueue.push(move);
                            runNextMove();
                        }
                    };

                    // Pointer interaction: drag on cubie sticker -> turn slice; drag on background -> orbit camera
                    let dragMode = null; // 'orbit' | 'slice'
                    let startX = 0;
                    let startY = 0;
                    let lastX = 0;
                    let lastY = 0;
                    let dragCubie = null;
                    let dragFace = '';

                    viewport.addEventListener('pointerdown', (e) => {
                        if (isSolved) return;
                        startX = e.clientX;
                        startY = e.clientY;
                        lastX = e.clientX;
                        lastY = e.clientY;

                        const faceEl =
                            e.target && typeof e.target.closest === 'function'
                                ? e.target.closest('.cubie-face[data-cubie-id]')
                                : null;
                        if (faceEl && !isAnimating) {
                            const cid = Number(faceEl.dataset.cubieId);
                            const found = cubeState.find((c) => c.id === cid);
                            const fName = faceEl.dataset.face || '';
                            // Check if this cubie has any non-face slice moves (center stickers only orbit)
                            const hasSliceMove =
                                found &&
                                allMoves.some((m) => m[0] !== fName && isCubieInLayer(found, m));
                            if (hasSliceMove) {
                                dragMode = 'slice';
                                dragCubie = found;
                                dragFace = fName;
                                viewport.setPointerCapture?.(e.pointerId);
                                return;
                            }
                        }

                        dragMode = 'orbit';
                        dragCubie = null;
                        dragFace = '';
                        viewport.setPointerCapture?.(e.pointerId);
                    });

                    viewport.addEventListener('pointermove', (e) => {
                        if (!dragMode) return;
                        if (dragMode === 'slice') {
                            const dx = e.clientX - startX;
                            const dy = e.clientY - startY;
                            const move = resolveDragMove(dragCubie, dragFace, dx, dy);
                            if (move) {
                                dragMode = null;
                                dragCubie = null;
                                dragFace = '';
                                performMove(move);
                            }
                            return;
                        }
                        const dx = e.clientX - lastX;
                        const dy = e.clientY - lastY;
                        lastX = e.clientX;
                        lastY = e.clientY;
                        rotY += dx * 0.7;
                        rotX = Math.max(-85, Math.min(85, rotX - dy * 0.7));
                        applyCamera();
                    });

                    const endDrag = () => {
                        dragMode = null;
                        dragCubie = null;
                        dragFace = '';
                    };
                    viewport.addEventListener('pointerup', endDrag);
                    viewport.addEventListener('pointercancel', endDrag);

                    const controls = document.createElement('div');
                    controls.className = 'cube-controls';
                    for (const move of logic.CUBE_MOVES) {
                        const mBtn = document.createElement('button');
                        mBtn.type = 'button';
                        mBtn.className = 'cube-move-btn';
                        mBtn.dataset.cubeMove = move;
                        mBtn.textContent = move;
                        mBtn.addEventListener('click', () => performMove(move));
                        controls.appendChild(mBtn);
                    }

                    const handleCubeKey = (e) => {
                        const k = String(e.key || '').toUpperCase();
                        if (['U', 'D', 'F', 'B', 'L', 'R', 'M', 'E', 'S'].includes(k)) {
                            e.preventDefault();
                            performMove(e.shiftKey ? `${k}'` : k);
                        }
                    };
                    card.tabIndex = -1;
                    card.addEventListener('keydown', handleCubeKey);

                    card.appendChild(viewport);
                    card.appendChild(controls);
                    card.appendChild(errEl);

                    const actions = document.createElement('div');
                    actions.className = 'actions';

                    const resetBtn = document.createElement('button');
                    resetBtn.type = 'button';
                    resetBtn.className = 'btn';
                    resetBtn.textContent = 'Reset';
                    resetBtn.addEventListener('click', () => {
                        if (isSolved || isAnimating) return;
                        moveQueue.length = 0;
                        cubeState = initialScramble.cube;
                        moveCount = 0;
                        hud.textContent = 'Moves: 0 · Reset';
                        renderCubeDom();
                    });
                    actions.appendChild(resetBtn);

                    if (cancellable) {
                        const cancelBtn = document.createElement('button');
                        cancelBtn.type = 'button';
                        cancelBtn.className = 'btn';
                        cancelBtn.textContent = 'Cancel';
                        cancelBtn.addEventListener('click', () => finish(false));
                        actions.appendChild(cancelBtn);
                    }

                    const doneBtn = document.createElement('button');
                    doneBtn.type = 'button';
                    doneBtn.className = 'btn btn-primary';
                    doneBtn.textContent = remainingStages.length === 1 ? 'Done & Unlock' : 'Done';
                    doneBtn.addEventListener('click', () => {
                        if (isSolved || isAnimating) return;
                        if (logic.isCubeSolved(cubeState)) {
                            isSolved = true;
                            moveQueue.length = 0;
                            doneBtn.disabled = true;
                            resetBtn.disabled = true;
                            const banner = document.createElement('div');
                            banner.className = 'cube-solved-banner';
                            banner.textContent = 'SOLVED!';
                            viewport.appendChild(banner);
                            flashTimers.push(setTimeout(nextStage, 550));
                        } else if (remainingStages.length > 1) {
                            doneBtn.disabled = true;
                            resetBtn.disabled = true;
                            errEl.textContent = 'Not solved yet! Switching to next trial...';
                            rotateOnFail(900);
                        } else {
                            errEl.textContent = 'Cube is not solved yet — keep twisting!';
                        }
                    });
                    actions.appendChild(doneBtn);

                    card.appendChild(actions);
                    setTimeout(() => card.focus?.(), 10);
                    return;
                }

                // Stage 3: 5x5 Memory Grid Sequence
                const sequence = logic.generateGridSequence(logic.GRID_SIZE, logic.GRID_SEQUENCE_LENGTH);
                let userStep = 0;
                let isShowing = true;

                const grid = document.createElement('div');
                grid.className = 'grid-5x5';
                const cells = [];

                const setCellsDisabled = (disabled) => {
                    for (const c of cells) c.disabled = disabled;
                };

                const playSequence = () => {
                    clearFlashTimers();
                    isShowing = true;
                    userStep = 0;
                    errEl.textContent = '';
                    setCellsDisabled(true);
                    for (const c of cells) {
                        c.classList.remove('is-flash', 'is-hit', 'is-wrong');
                    }

                    sequence.forEach((cellIdx, stepNum) => {
                        const onAt = 300 + stepNum * 620;
                        const offAt = onAt + 420;
                        flashTimers.push(
                            setTimeout(() => {
                                cells[cellIdx]?.classList.add('is-flash');
                            }, onAt)
                        );
                        flashTimers.push(
                            setTimeout(() => {
                                cells[cellIdx]?.classList.remove('is-flash');
                            }, offAt)
                        );
                    });

                    const doneAt = 300 + sequence.length * 620 + 120;
                    flashTimers.push(
                        setTimeout(() => {
                            isShowing = false;
                            setCellsDisabled(false);
                        }, doneAt)
                    );
                };

                for (let i = 0; i < logic.GRID_SIZE * logic.GRID_SIZE; i++) {
                    const cell = document.createElement('button');
                    cell.type = 'button';
                    cell.className = 'grid-cell';
                    cell.dataset.cellIndex = String(i);
                    cell.disabled = true;
                    cell.addEventListener('click', () => {
                        if (isShowing) return;
                        if (sequence[userStep] === i) {
                            cell.classList.add('is-hit');
                            userStep += 1;
                            if (userStep >= sequence.length) {
                                nextStage();
                            }
                        } else {
                            cell.classList.add('is-wrong');
                            errEl.textContent =
                                remainingStages.length > 1
                                    ? 'Wrong order — switching to next challenge...'
                                    : 'Wrong order — replaying sequence...';
                            setCellsDisabled(true);
                            if (remainingStages.length > 1) {
                                rotateOnFail(700);
                            } else {
                                flashTimers.push(setTimeout(playSequence, 700));
                            }
                        }
                    });
                    cells.push(cell);
                    grid.appendChild(cell);
                }

                card.appendChild(grid);
                card.appendChild(errEl);

                const actions = document.createElement('div');
                actions.className = 'actions';

                const replayBtn = document.createElement('button');
                replayBtn.type = 'button';
                replayBtn.className = 'btn';
                replayBtn.textContent = 'Replay';
                replayBtn.addEventListener('click', playSequence);
                actions.appendChild(replayBtn);

                if (cancellable) {
                    const cancelBtn = document.createElement('button');
                    cancelBtn.type = 'button';
                    cancelBtn.className = 'btn';
                    cancelBtn.textContent = 'Cancel';
                    cancelBtn.addEventListener('click', () => finish(false));
                    actions.appendChild(cancelBtn);
                }

                card.appendChild(actions);
                playSequence();
            };

            renderStage();
        });
    }

    return {
        OVERLAY_HOST_ID,
        openChallenge,
        closeActiveChallenge
    };
});
