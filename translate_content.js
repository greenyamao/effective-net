// Simple, reliable auto-translation content script for YouTube comments and X.com posts.

(function () {
    'use strict';

    const tLogic = globalThis.YTFTranslateLogic;
    const shared = globalThis.YTFShared;
    if (!tLogic) {
        return;
    }

    const THROTTLE_MS = 180;
    const DEBOUNCE_MS = 350;
    const MAX_WAIT_MS = 900;
    const EXPANSION_MIN_GROWTH = 25;

    let settings = { ...tLogic.DEFAULT_SETTINGS };
    const queue = [];
    const translatedSourceText = new WeakMap();
    const deferredShowMore = new WeakSet();
    let isProcessingQueue = false;
    let debounceTimer = null;
    let debounceStartedAt = 0;

    const host = window.location.hostname || '';
    const isX = host.includes('x.com') || host.includes('twitter.com');
    const isYT = host.includes('youtube.com');

    const styleTag = document.createElement('style');
    styleTag.id = 'ytf-translate-style';
    const styleParent = document.head || document.documentElement;
    if (styleParent) {
        styleParent.appendChild(styleTag);
    }

    function isEnabledOnCurrentSite() {
        return (isX && Boolean(settings.enableX)) || (isYT && Boolean(settings.enableYT));
    }

    function updateGlobalStyles() {
        const color = isX ? settings.colorX : settings.colorYT;
        const fontSizePx = isX ? settings.sizeX : settings.sizeYT;
        styleTag.textContent = tLogic.buildTranslationCss({ color, fontSizePx });
    }

    function getElementText(element) {
        if (!element) {
            return '';
        }
        const raw = isYT ? element.textContent : element.innerText || element.textContent;
        return String(raw || '').trim();
    }

    function removeSiblingTranslationBlock(element) {
        const next = element && element.nextElementSibling;
        if (next && next.classList && next.classList.contains('custom-translation-block')) {
            next.remove();
        }
    }

    function isExpandableButton(el) {
        if (!el) return false;
        if (el.tagName === 'A' || (typeof el.hasAttribute === 'function' && el.hasAttribute('href'))) {
            return false;
        }
        if (typeof el.closest === 'function' && el.closest('a[href]')) {
            return false;
        }
        return true;
    }

    function hasPendingInPlaceShowMore(element) {
        const parent = element && element.parentElement;
        if (!parent) {
            return false;
        }
        let btn = null;
        if (typeof parent.querySelector === 'function') {
            btn = parent.querySelector('[data-testid="tweet-text-show-more-link"]');
        } else if (typeof parent.querySelectorAll === 'function') {
            btn = parent.querySelectorAll('[data-testid="tweet-text-show-more-link"]')[0] || null;
        }
        return isExpandableButton(btn);
    }

    function clearRenderedTranslations() {
        queue.length = 0;
        document.querySelectorAll('.custom-translation-block').forEach((el) => el.remove());
        document.querySelectorAll('[data-translated]').forEach((el) => {
            translatedSourceText.delete(el);
            el.removeAttribute('data-translated');
        });
    }

    function translateElement(element) {
        return new Promise((resolve) => {
            if (!isEnabledOnCurrentSite()) {
                element.removeAttribute('data-translated');
                return resolve({ fromCache: true });
            }

            const requestText = getElementText(element);
            if (!tLogic.isValidTranslationText(requestText)) {
                removeSiblingTranslationBlock(element);
                translatedSourceText.set(element, requestText);
                element.setAttribute('data-translated', 'skipped');
                return resolve({ fromCache: true });
            }

            translatedSourceText.set(element, requestText);
            element.setAttribute('data-translated', 'processing');

            chrome.runtime.sendMessage(
                {
                    type: 'translate',
                    text: requestText,
                    targetLang: settings.targetLang
                },
                (response) => {
                    if (!isEnabledOnCurrentSite()) {
                        element.removeAttribute('data-translated');
                        return resolve({ fromCache: true });
                    }

                    if (!document.contains(element)) {
                        return resolve({ fromCache: true });
                    }

                    // If Polymer recycled this DOM node (e.g. YouTube comment sort changed) while in-flight,
                    // discard the stale response and queue the new text instead.
                    if (isYT && getElementText(element) !== requestText) {
                        removeSiblingTranslationBlock(element);
                        element.removeAttribute('data-translated');
                        translatedSourceText.delete(element);
                        scheduleFindAndTranslate(50);
                        return resolve({ fromCache: true });
                    }

                    if (response?.rateLimited) {
                        // Leave element untranslated (not permanently errored) and pause remaining queue.
                        element.removeAttribute('data-translated');
                        translatedSourceText.delete(element);
                        return resolve({ fromCache: false, rateLimited: true });
                    }

                    if (chrome.runtime.lastError || !response || !response.success) {
                        element.setAttribute('data-translated', 'error');
                        return resolve({ fromCache: false });
                    }

                    const translation = (response.translation || '').trim();
                    if (
                        tLogic.shouldSkipTranslation(
                            requestText,
                            translation,
                            response.detectedLang,
                            settings.targetLang
                        )
                    ) {
                        removeSiblingTranslationBlock(element);
                        element.setAttribute('data-translated', 'same-lang');
                        return resolve({ fromCache: Boolean(response.fromCache) });
                    }

                    const existingBlock = element.nextElementSibling;
                    if (existingBlock?.classList?.contains('custom-translation-block')) {
                        existingBlock.textContent = translation;
                    } else {
                        const translationDiv = document.createElement('div');
                        translationDiv.className = 'custom-translation-block';
                        translationDiv.textContent = translation;
                        element.insertAdjacentElement('afterend', translationDiv);
                    }

                    element.setAttribute('data-translated', 'true');
                    resolve({ fromCache: Boolean(response.fromCache) });
                }
            );
        });
    }

    async function processQueue() {
        if (isProcessingQueue) {
            return;
        }
        isProcessingQueue = true;

        try {
            while (queue.length > 0) {
                const element = queue.shift();
                if (!element || !document.contains(element)) {
                    continue;
                }
                const result = await translateElement(element);
                if (result?.rateLimited) {
                    while (queue.length > 0) {
                        const pending = queue.shift();
                        pending?.removeAttribute?.('data-translated');
                    }
                    break;
                }
                if (!result?.fromCache && queue.length > 0) {
                    await new Promise((resolve) => setTimeout(resolve, THROTTLE_MS));
                }
            }
        } finally {
            isProcessingQueue = false;
        }
    }

    function enqueueElement(element) {
        if (element.hasAttribute('data-translated')) {
            return;
        }
        element.setAttribute('data-translated', 'queued');
        queue.push(element);
        processQueue();
    }

    function findAndTranslate() {
        debounceTimer = null;
        debounceStartedAt = 0;

        if (!isEnabledOnCurrentSite() || (typeof document !== 'undefined' && document.hidden)) {
            return;
        }
        const selector = isX ? '[data-testid="tweetText"]' : isYT ? '#content-text' : '';
        if (!selector) {
            return;
        }

        let shouldRetryDeferred = false;

        document.querySelectorAll(selector).forEach((element) => {
            if (isX && hasPendingInPlaceShowMore(element) && !deferredShowMore.has(element)) {
                deferredShowMore.add(element);
                shouldRetryDeferred = true;
                return;
            }

            if (element.hasAttribute('data-translated')) {
                const status = element.getAttribute('data-translated');
                if (status === 'queued' || status === 'processing') {
                    return;
                }
                const prevText = translatedSourceText.get(element);
                const curText = getElementText(element);

                if (isYT) {
                    // YouTube Polymer recycles #content-text DOM nodes when comment sort changes (Top -> Newest)
                    // or on SPA navigation; clear stale translation and re-translate whenever source text changed.
                    if (prevText !== curText) {
                        removeSiblingTranslationBlock(element);
                        element.removeAttribute('data-translated');
                        translatedSourceText.delete(element);
                        enqueueElement(element);
                    }
                    return;
                }

                // Only re-translate on X if the post actually expanded significantly (e.g. Show more).
                if (
                    isX &&
                    status === 'true' &&
                    typeof prevText === 'string' &&
                    curText.length - prevText.length >= EXPANSION_MIN_GROWTH
                ) {
                    element.removeAttribute('data-translated');
                    removeSiblingTranslationBlock(element);
                    enqueueElement(element);
                }
                return;
            }

            enqueueElement(element);
        });

        if (shouldRetryDeferred) {
            scheduleFindAndTranslate(200);
        }
    }

    function scheduleFindAndTranslate(delayMs = DEBOUNCE_MS) {
        const now = Date.now();
        if (!debounceStartedAt) {
            debounceStartedAt = now;
        }
        const elapsed = now - debounceStartedAt;
        const remainingMax = Math.max(0, MAX_WAIT_MS - elapsed);
        const effectiveDelay = Math.min(delayMs, remainingMax);

        if (debounceTimer) {
            clearTimeout(debounceTimer);
        }
        debounceTimer = setTimeout(findAndTranslate, effectiveDelay);
    }

    function hasRelevantMutation(mutations) {
        if (!Array.isArray(mutations) || mutations.length === 0) {
            return true;
        }
        for (const mutation of mutations) {
            const target = mutation?.target;
            const el = target && target.nodeType === 1 ? target : target?.parentElement;
            if (el && typeof el.closest === 'function') {
                if (el.closest('.custom-translation-block, #ytf-translate-style')) {
                    continue;
                }
                if (
                    isYT &&
                    el.closest('#movie_player, .html5-video-player, ytd-player, ytd-masthead')
                ) {
                    continue;
                }
            }
            if (
                mutation.addedNodes &&
                mutation.addedNodes.length > 0 &&
                Array.from(mutation.addedNodes).some(
                    (node) =>
                        node?.nodeType !== 1 ||
                        (!node.classList?.contains?.('custom-translation-block') &&
                            node.id !== 'ytf-translate-style')
                )
            ) {
                return true;
            }
            if (
                isYT &&
                mutation.removedNodes &&
                mutation.removedNodes.length > 0 &&
                el &&
                (el.id === 'content-text' ||
                    (typeof el.closest === 'function' && el.closest('#comments, ytd-comments, #content-text')))
            ) {
                return true;
            }
        }
        return false;
    }

    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
        chrome.storage.sync.get(tLogic.DEFAULT_SETTINGS, (items) => {
            settings = { ...tLogic.DEFAULT_SETTINGS, ...items };
            updateGlobalStyles();
            findAndTranslate();
        });

        chrome.storage.onChanged.addListener((changes, areaName) => {
            if (areaName && areaName !== 'sync') {
                return;
            }
            let langChanged = false;
            let disabledNow = false;
            let enabledNow = false;

            for (const [key, change] of Object.entries(changes)) {
                settings[key] = change.newValue;
                if (key === 'targetLang') langChanged = true;
                if ((key === 'enableX' && isX) || (key === 'enableYT' && isYT)) {
                    if (change.newValue === false) disabledNow = true;
                    else if (change.newValue === true) enabledNow = true;
                }
            }

            updateGlobalStyles();

            if (langChanged || disabledNow) {
                clearRenderedTranslations();
            }
            if ((langChanged || enabledNow) && !disabledNow) {
                findAndTranslate();
            }
        });
    } else {
        updateGlobalStyles();
    }

    if (isX && typeof document.addEventListener === 'function') {
        document.addEventListener(
            'click',
            (event) => {
                if (event.target?.closest?.('[data-testid="tweet-text-show-more-link"]')) {
                    scheduleFindAndTranslate(200);
                }
            },
            true
        );
    }

    if (isYT && typeof document.addEventListener === 'function') {
        document.addEventListener(
            'click',
            (event) => {
                if (
                    event.target?.closest?.(
                        '#sort-menu, yt-sort-filter-sub-menu-renderer, ytd-comments-header-renderer tp-yt-paper-listbox'
                    )
                ) {
                    scheduleFindAndTranslate(450);
                    setTimeout(() => findAndTranslate(), 1200);
                }
            },
            true
        );
    }

    const handleMutations = (mutations) => {
        if (!isEnabledOnCurrentSite() || (typeof document !== 'undefined' && document.hidden)) {
            return;
        }
        if (hasRelevantMutation(mutations)) {
            scheduleFindAndTranslate();
        }
    };

    if (typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && isEnabledOnCurrentSite()) {
                scheduleFindAndTranslate(150);
            }
        });
    }

    const observerOptions = { childList: true, subtree: true };
    if (shared) {
        shared.observeDocumentMutations(handleMutations, observerOptions);
    } else if (typeof MutationObserver !== 'undefined') {
        const target = document.body || document.documentElement;
        if (target) {
            new MutationObserver(handleMutations).observe(target, observerOptions);
        }
    }
})();
