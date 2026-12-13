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
        const cancellable = Boolean(options.cancellable);
        const compact = Boolean(options.compact);

        const stages =
            mode === 'full'
                ? ['math', 'phrase', 'grid']
                : [logic.generateScrollChallenge().kind];

        return new Promise((resolve) => {
            let settled = false;
            let stageIndex = 0;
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
            card.className = compact ? 'card is-compact' : 'card';
            backdrop.appendChild(card);

            const prevOverflow = document.documentElement ? document.documentElement.style.overflow : '';
            const prevBodyMinHeight = document.body ? document.body.style.minHeight : '';
            if (!compact && document.documentElement) {
                document.documentElement.style.overflow = 'hidden';
            } else if (compact && document.body) {
                document.body.style.minHeight = '316px';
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

                const stage = stages[stageIndex];
                const top = document.createElement('div');
                top.className = 'top';

                const titleEl = document.createElement('span');
                titleEl.className = 'title';
                titleEl.textContent =
                    options.title || (mode === 'scroll' ? 'Scroll check' : 'Focus check');

                const stepEl = document.createElement('span');
                stepEl.className = 'step-badge';
                stepEl.textContent = `${stageIndex + 1} / ${stages.length}`;

                top.appendChild(titleEl);
                top.appendChild(stepEl);
                card.appendChild(top);

                const subEl = document.createElement('p');
                subEl.className = 'subtitle';
                if (stage === 'math') {
                    subEl.textContent = options.subtitle || 'Solve to continue:';
                } else if (stage === 'phrase') {
                    subEl.textContent = 'Type this phrase manually:';
                } else {
                    subEl.textContent = 'Watch and repeat the 5×5 sequence:';
                }
                card.appendChild(subEl);

                const errEl = document.createElement('p');
                errEl.className = 'error';

                const nextStage = () => {
                    stageIndex += 1;
                    if (stageIndex >= stages.length) {
                        finish(true);
                    } else {
                        renderStage();
                    }
                };

                if (stage === 'math' || stage === 'phrase') {
                    const data =
                        stage === 'math'
                            ? logic.generateMathChallenge()
                            : logic.generatePhraseChallenge();

                    const promptBox = document.createElement('div');
                    promptBox.className = 'prompt-box';
                    promptBox.classList.add(stage === 'math' ? 'prompt-math' : 'prompt-phrase');
                    promptBox.textContent = stage === 'math' ? data.prompt : data.phrase;
                    card.appendChild(promptBox);

                    const input = document.createElement('input');
                    input.type = 'text';
                    input.className = 'text-input';
                    input.autocomplete = 'off';
                    input.spellcheck = false;
                    input.placeholder = stage === 'math' ? 'Enter result...' : 'Type exact phrase...';

                    // Prevent pasting or dropping text so keyboard entry is genuine.
                    const blockPaste = (e) => {
                        e.preventDefault();
                        errEl.textContent = 'Type manually (paste disabled)';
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
                    submitBtn.textContent = stageIndex === stages.length - 1 ? 'Unlock' : 'Next';

                    const handleSubmit = () => {
                        const ok =
                            stage === 'math'
                                ? logic.validateMathInput(input.value, data.answer)
                                : logic.validatePhraseInput(input.value, data.phrase);
                        if (ok) {
                            nextStage();
                        } else {
                            errEl.textContent =
                                stage === 'math' ? 'Incorrect answer, try again.' : 'Phrase does not match.';
                            input.focus();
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
                            errEl.textContent = 'Wrong order — replaying sequence...';
                            setCellsDisabled(true);
                            flashTimers.push(setTimeout(playSequence, 700));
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
