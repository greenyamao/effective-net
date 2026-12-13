// Minimalist dark-theme translation control panel script with custom HSV/HEX color popover.

(function () {
    'use strict';

    const tLogic = globalThis.YTFTranslateLogic;
    if (!tLogic) {
        return;
    }

    const DEFAULTS = tLogic.DEFAULT_SETTINGS;
    const SETTING_KEYS = [
        'focusYT',
        'focusX',
        'challengeDifficulty',
        'enableX',
        'enableYT',
        'colorX',
        'colorYT',
        'sizeX',
        'sizeYT',
        'targetLang'
    ];

    let saveTimer = null;
    let pendingChanges = {};

    function saveToStorage(patch) {
        Object.assign(pendingChanges, patch);
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
                chrome.storage.sync.set(pendingChanges);
            }
            pendingChanges = {};
        }, 180);
    }

    function syncPlatformCardUI(platform, state) {
        const suffix = platform === 'X' ? 'X' : 'YT';
        const enabled = Boolean(state['enable' + suffix]);
        const color = tLogic.sanitizeHexColor(state['color' + suffix], DEFAULTS['color' + suffix]);
        const size = tLogic.clampFontSize(state['size' + suffix], DEFAULTS['size' + suffix]);

        const card = document.getElementById('card' + suffix);
        const swatchEl = document.getElementById('swatch' + suffix);
        const sizeValEl = document.getElementById('size' + suffix + 'Val');
        const previewEl = document.getElementById('preview' + suffix);

        if (card) {
            card.classList.toggle('is-translate-off', !enabled);
        }
        if (swatchEl) {
            swatchEl.style.background = color;
        }
        if (sizeValEl) {
            sizeValEl.textContent = `${size}px`;
        }
        if (previewEl) {
            previewEl.style.color = color;
            previewEl.style.fontSize = `${size}px`;
        }
    }

    function populateLanguages(selectEl) {
        Object.entries(tLogic.LANGUAGES)
            .sort((a, b) => a[1].localeCompare(b[1]))
            .forEach(([code, name]) => {
                const opt = document.createElement('option');
                opt.value = code;
                opt.textContent = name;
                selectEl.appendChild(opt);
            });
    }

    function init() {
        const langSelect = document.getElementById('targetLang');
        if (langSelect) {
            populateLanguages(langSelect);
        }

        let currentState = { ...DEFAULTS };
        let activeColorKey = null;
        let activeHsv = { h: 0, s: 0, v: 0.6 };

        const popover = document.getElementById('colorPopover');
        const svPanel = document.getElementById('svPanel');
        const svCursor = document.getElementById('svCursor');
        const popoverHue = document.getElementById('popoverHue');
        const popoverSwatch = document.getElementById('popoverSwatch');
        const popoverHex = document.getElementById('popoverHex');
        const colorBtnX = document.getElementById('colorX');
        const colorBtnYT = document.getElementById('colorYT');
        const rateLimitBanner = document.getElementById('rateLimitBanner');
        const diffDefaultBtn = document.getElementById('diffDefault');
        const diffCursedBtn = document.getElementById('diffCursed');

        const syncDifficultyUI = (diff) => {
            const clean = tLogic.sanitizeDifficulty ? tLogic.sanitizeDifficulty(diff) : diff === 'cursed' ? 'cursed' : 'default';
            diffDefaultBtn?.classList.toggle('is-active', clean === 'default');
            diffCursedBtn?.classList.toggle('is-active', clean === 'cursed');
        };

        const setDifficulty = (diff) => {
            const clean = tLogic.sanitizeDifficulty ? tLogic.sanitizeDifficulty(diff) : diff === 'cursed' ? 'cursed' : 'default';
            currentState.challengeDifficulty = clean;
            syncDifficultyUI(clean);
            if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
                chrome.storage.sync.set({ challengeDifficulty: clean });
            } else {
                saveToStorage({ challengeDifficulty: clean });
            }
        };

        diffDefaultBtn?.addEventListener('click', () => setDifficulty('default'));
        diffCursedBtn?.addEventListener('click', () => setDifficulty('cursed'));

        if (rateLimitBanner && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
            try {
                chrome.runtime.sendMessage({ type: 'getTranslateStatus' }, (res) => {
                    if (!chrome.runtime.lastError && res && res.rateLimited) {
                        rateLimitBanner.hidden = false;
                    }
                });
            } catch {
                // Ignore if service worker is inactive.
            }
            rateLimitBanner.addEventListener('click', () => {
                try {
                    chrome.runtime.sendMessage({ type: 'clearRateLimit' });
                } catch {
                    // Ignore.
                }
                rateLimitBanner.hidden = true;
            });
        }

        const renderPopoverFromHsv = (skipHexInput = false) => {
            const hex = tLogic.hsvToHex(activeHsv.h, activeHsv.s, activeHsv.v);
            if (svPanel) {
                svPanel.style.backgroundColor = `hsl(${Math.round(activeHsv.h)}, 100%, 50%)`;
            }
            if (svCursor) {
                svCursor.style.left = `${Math.round(activeHsv.s * 1000) / 10}%`;
                svCursor.style.top = `${Math.round((1 - activeHsv.v) * 1000) / 10}%`;
            }
            if (popoverHue) {
                popoverHue.value = String(Math.round(activeHsv.h));
            }
            if (popoverSwatch) {
                popoverSwatch.style.background = hex;
            }
            if (popoverHex && !skipHexInput && document.activeElement !== popoverHex) {
                popoverHex.value = hex.toUpperCase();
            }
            return hex;
        };

        const commitActiveColor = (hex, skipHexInput = false) => {
            if (!activeColorKey) {
                return;
            }
            const clean = tLogic.sanitizeHexColor(hex, currentState[activeColorKey]);
            currentState[activeColorKey] = clean;
            syncPlatformCardUI(activeColorKey === 'colorX' ? 'X' : 'YT', currentState);
            if (popoverSwatch) {
                popoverSwatch.style.background = clean;
            }
            if (popoverHex && !skipHexInput && document.activeElement !== popoverHex) {
                popoverHex.value = clean.toUpperCase();
            }
            saveToStorage({ [activeColorKey]: clean });
        };

        const closePopover = () => {
            activeColorKey = null;
            if (popover) {
                popover.hidden = true;
            }
            colorBtnX?.setAttribute('aria-expanded', 'false');
            colorBtnYT?.setAttribute('aria-expanded', 'false');
        };

        const openPopover = (settingKey, triggerBtn) => {
            if (!popover || !triggerBtn) {
                return;
            }
            if (activeColorKey === settingKey && !popover.hidden) {
                closePopover();
                return;
            }

            activeColorKey = settingKey;
            activeHsv = tLogic.hexToHsv(currentState[settingKey]);
            renderPopoverFromHsv(false);
            if (popoverHex) {
                popoverHex.value = String(currentState[settingKey]).toUpperCase();
            }

            colorBtnX?.setAttribute('aria-expanded', settingKey === 'colorX' ? 'true' : 'false');
            colorBtnYT?.setAttribute('aria-expanded', settingKey === 'colorYT' ? 'true' : 'false');

            popover.hidden = false;
            if (typeof triggerBtn.getBoundingClientRect === 'function') {
                const triggerRect = triggerBtn.getBoundingClientRect();
                const popHeight = popover.offsetHeight || 168;
                const bodyHeight = document.body?.offsetHeight || 250;
                const openAbove =
                    settingKey === 'colorYT' || triggerRect.bottom + popHeight + 8 > bodyHeight;
                const topPx = openAbove
                    ? Math.max(6, triggerRect.top - popHeight - 5)
                    : Math.min(Math.max(6, bodyHeight - popHeight - 6), triggerRect.bottom + 5);
                popover.style.top = `${Math.round(topPx)}px`;
                popover.style.left = `${Math.max(8, Math.round(triggerRect.left))}px`;
            }
        };

        const applyStateToDom = (items) => {
            currentState = {
                ...DEFAULTS,
                ...items,
                challengeDifficulty: tLogic.sanitizeDifficulty
                    ? tLogic.sanitizeDifficulty(items.challengeDifficulty)
                    : items.challengeDifficulty === 'cursed'
                      ? 'cursed'
                      : 'default',
                sizeX: tLogic.clampFontSize(items.sizeX, DEFAULTS.sizeX),
                sizeYT: tLogic.clampFontSize(items.sizeYT, DEFAULTS.sizeYT),
                colorX: tLogic.sanitizeHexColor(items.colorX, DEFAULTS.colorX),
                colorYT: tLogic.sanitizeHexColor(items.colorYT, DEFAULTS.colorYT)
            };

            for (const key of SETTING_KEYS) {
                const el = document.getElementById(key);
                if (!el) continue;
                if (el.type === 'checkbox') {
                    el.checked = Boolean(currentState[key]);
                } else if (el.tagName !== 'BUTTON') {
                    el.value = String(currentState[key]);
                }
            }

            syncDifficultyUI(currentState.challengeDifficulty);
            syncPlatformCardUI('X', currentState);
            syncPlatformCardUI('YT', currentState);
        };

        if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
            chrome.storage.sync.get(DEFAULTS, applyStateToDom);
        } else {
            applyStateToDom(DEFAULTS);
        }

        colorBtnX?.addEventListener('click', (e) => {
            e.stopPropagation();
            openPopover('colorX', colorBtnX);
        });
        colorBtnYT?.addEventListener('click', (e) => {
            e.stopPropagation();
            openPopover('colorYT', colorBtnYT);
        });

        if (svPanel) {
            let draggingSv = false;
            const updateSvFromPointer = (clientX, clientY) => {
                const rect = svPanel.getBoundingClientRect();
                if (!rect.width || !rect.height) return;
                activeHsv.s = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
                activeHsv.v = Math.min(1, Math.max(0, 1 - (clientY - rect.top) / rect.height));
                const hex = renderPopoverFromHsv(false);
                if (popoverHex) {
                    popoverHex.value = hex.toUpperCase();
                }
                commitActiveColor(hex, false);
            };

            svPanel.addEventListener('pointerdown', (e) => {
                draggingSv = true;
                svPanel.setPointerCapture?.(e.pointerId);
                updateSvFromPointer(e.clientX, e.clientY);
            });
            svPanel.addEventListener('pointermove', (e) => {
                if (draggingSv) {
                    updateSvFromPointer(e.clientX, e.clientY);
                }
            });
            svPanel.addEventListener('pointerup', () => {
                draggingSv = false;
            });
            svPanel.addEventListener('pointercancel', () => {
                draggingSv = false;
            });
        }

        popoverHue?.addEventListener('input', () => {
            activeHsv.h = Number(popoverHue.value) || 0;
            const hex = renderPopoverFromHsv(false);
            if (popoverHex) {
                popoverHex.value = hex.toUpperCase();
            }
            commitActiveColor(hex, false);
        });

        const handleHexInput = (event) => {
            if (!popoverHex || !activeColorKey) return;
            const parsed = tLogic.sanitizeHexColor(popoverHex.value, null);
            if (parsed) {
                activeHsv = tLogic.hexToHsv(parsed);
                renderPopoverFromHsv(true);
                if (event.type === 'change') {
                    popoverHex.value = parsed.toUpperCase();
                }
                commitActiveColor(parsed, true);
            } else if (event.type === 'change') {
                popoverHex.value = String(currentState[activeColorKey]).toUpperCase();
            }
        };
        popoverHex?.addEventListener('input', handleHexInput);
        popoverHex?.addEventListener('change', handleHexInput);

        const handleControlChange = (event) => {
            const target = event.target;
            const id = target && target.id;
            if (!id || !SETTING_KEYS.includes(id) || id === 'colorX' || id === 'colorYT') {
                return;
            }
            if (target.type === 'checkbox' && event.type === 'input') {
                return;
            }

            if (
                (id === 'focusX' || id === 'focusYT') &&
                target.type === 'checkbox' &&
                !target.checked &&
                currentState[id] &&
                globalThis.YTFChallengeUI
            ) {
                target.checked = true;
                closePopover();
                globalThis.YTFChallengeUI.openChallenge({
                    mode: 'full',
                    difficulty: currentState.challengeDifficulty || 'default',
                    title: id === 'focusX' ? 'Disable X Focus' : 'Disable YT Focus',
                    subtitle:
                        currentState.challengeDifficulty === 'cursed'
                            ? 'Survive the Cursed Gauntlet to disable Focus:'
                            : 'Complete 3 steps to disable Focus mode:',
                    cancellable: true,
                    compact: true
                }).then((passed) => {
                    if (!passed) return;
                    target.checked = false;
                    currentState[id] = false;
                    saveToStorage({ [id]: false });
                });
                return;
            }

            let value;
            if (target.type === 'checkbox') {
                value = Boolean(target.checked);
            } else if (target.type === 'range') {
                value = tLogic.clampFontSize(target.value, DEFAULTS[id]);
            } else {
                value = target.value;
            }

            currentState[id] = value;
            syncPlatformCardUI('X', currentState);
            syncPlatformCardUI('YT', currentState);
            saveToStorage({ [id]: value });
        };

        document.body.addEventListener('input', handleControlChange);
        document.body.addEventListener('change', handleControlChange);

        document.addEventListener('pointerdown', (e) => {
            if (!popover || popover.hidden) return;
            const target = e.target;
            if (
                popover.contains?.(target) ||
                colorBtnX?.contains?.(target) ||
                colorBtnYT?.contains?.(target)
            ) {
                return;
            }
            closePopover();
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && popover && !popover.hidden) {
                closePopover();
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
