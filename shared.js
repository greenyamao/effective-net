/**
 * Shared runtime utilities for YouTube and X.com content scripts.
 * Exposed as `globalThis.YTFShared` in browsers and via `module.exports` in Node.js.
 */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.YTFShared = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    /**
     * Normalizes a URL pathname by stripping trailing slashes (preserving root '/').
     * @param {string} pathname
     * @returns {string}
     */
    function normalizePathname(pathname) {
        if (!pathname || pathname === '/') {
            return '/';
        }
        const trimmed = pathname.replace(/\/+$/, '');
        return trimmed || '/';
    }

    /**
     * Marks a DOM element hidden via a dataset flag without redundant writes.
     * @param {Element | null | undefined} el
     * @param {string} [datasetKey='ytfHidden']
     */
    function markHidden(el, datasetKey = 'ytfHidden') {
        if (el && el.dataset && el.dataset[datasetKey] !== 'true') {
            el.dataset[datasetKey] = 'true';
        }
    }

    /**
     * Clears a dataset hidden flag if present.
     * @param {Element | null | undefined} el
     * @param {string} [datasetKey='ytfHidden']
     */
    function clearHidden(el, datasetKey = 'ytfHidden') {
        if (el && el.dataset && el.dataset[datasetKey]) {
            delete el.dataset[datasetKey];
        }
    }

    /**
     * Creates a requestAnimationFrame-debounced scheduler so bursts of DOM mutations
     * collapse into at most one sync pass per frame.
     * @param {() => void} fn
     * @returns {() => void}
     */
    function createRafScheduler(fn) {
        let scheduled = false;
        const scheduleFrame =
            typeof requestAnimationFrame === 'function'
                ? requestAnimationFrame
                : (cb) => setTimeout(cb, 16);

        return function schedule() {
            if (scheduled) {
                return;
            }
            scheduled = true;
            scheduleFrame(() => {
                scheduled = false;
                fn();
            });
        };
    }

    /**
     * Starts a subtree MutationObserver on documentElement (falling back to body) once.
     * @param {(mutations: MutationRecord[]) => void} onMutations
     * @param {MutationObserverInit} [options]
     * @returns {MutationObserver | null}
     */
    function observeDocumentMutations(onMutations, options) {
        if (typeof MutationObserver === 'undefined') {
            return null;
        }
        const target =
            (typeof document !== 'undefined' && (document.documentElement || document.body)) || null;
        if (!target) {
            return null;
        }
        const observer = new MutationObserver((mutations) => {
            onMutations(mutations);
        });
        observer.observe(target, options || { childList: true, subtree: true });
        return observer;
    }

    return {
        normalizePathname,
        markHidden,
        clearHidden,
        createRafScheduler,
        observeDocumentMutations
    };
});
