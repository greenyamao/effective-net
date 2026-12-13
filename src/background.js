// Background Service Worker for Focus Extension translation requests.
importScripts('translate_logic.js');

const logic = globalThis.YTFTranslateLogic;
const translationCache = new Map();
const inFlightRequests = new Map();
const MAX_CACHE_SIZE = 1000;
const MAX_PERSIST_SIZE = 600;
const STORAGE_CACHE_KEY = 'ytf_tr_cache_v1';
const REQUEST_TIMEOUT_MS = 8000;
const MIN_NETWORK_GAP_MS = 180;
const BASE_COOLDOWN_MS = 15 * 1000;
const MAX_COOLDOWN_MS = 60 * 1000;
const MAX_QUERY_CHARS = 3500;

let rateLimitedUntil = 0;
let consecutiveRateLimits = 0;
let lastNetworkFetchAt = 0;
let networkQueueTail = Promise.resolve();
let persistTimer = null;

const cacheReadyPromise = (() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        try {
            chrome.storage.local.get(STORAGE_CACHE_KEY, (items) => {
                const entries = items && items[STORAGE_CACHE_KEY];
                if (Array.isArray(entries)) {
                    for (const entry of entries) {
                        if (Array.isArray(entry) && typeof entry[0] === 'string' && entry[1]) {
                            translationCache.set(entry[0], entry[1]);
                        }
                    }
                }
                resolve();
            });
        } catch {
            resolve();
        }
    });
})();

function schedulePersistCache() {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
        return;
    }
    if (persistTimer) {
        clearTimeout(persistTimer);
    }
    persistTimer = setTimeout(() => {
        persistTimer = null;
        try {
            const entries = Array.from(translationCache.entries()).slice(-MAX_PERSIST_SIZE);
            chrome.storage.local.set({ [STORAGE_CACHE_KEY]: entries });
        } catch {
            // Ignore storage quota errors cleanly.
        }
    }, 400);
}

/**
 * Serializes actual Google Translate HTTP requests across all tabs with a minimum gap.
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
function enqueueNetworkFetch(task) {
    const run = networkQueueTail.then(async () => {
        if (Date.now() < rateLimitedUntil) {
            const err = new Error('Google Translate HTTP 429 rate-limit cooldown');
            err.rateLimited = true;
            throw err;
        }
        const waitMs = Math.max(0, lastNetworkFetchAt + MIN_NETWORK_GAP_MS - Date.now());
        if (waitMs > 0) {
            await new Promise((r) => setTimeout(r, waitMs));
        }
        lastNetworkFetchAt = Date.now();
        return task();
    });
    networkQueueTail = run.catch(() => {});
    return run;
}

/**
 * Fetches translation from Google Translate using a single standard GET request
 * (with browser credentials so user-completed Google verification cookies are honored),
 * persistent LRU caching, in-flight deduplication, global rate pacing, and 429 backoff.
 * @param {string} text
 * @param {string} lang
 * @returns {Promise<{ translation: string, detectedLang: string | null, fromCache?: boolean }>}
 */
async function fetchTranslation(text, lang) {
    await cacheReadyPromise;

    const normalizedText = text.length > MAX_QUERY_CHARS ? text.slice(0, MAX_QUERY_CHARS) : text;
    const cacheKey = `${lang}:${normalizedText}`;
    if (translationCache.has(cacheKey)) {
        return { ...translationCache.get(cacheKey), fromCache: true };
    }

    if (Date.now() < rateLimitedUntil) {
        const err = new Error('Google Translate HTTP 429 rate-limit cooldown');
        err.rateLimited = true;
        throw err;
    }

    if (inFlightRequests.has(cacheKey)) {
        return inFlightRequests.get(cacheKey);
    }

    const requestPromise = enqueueNetworkFetch(async () => {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(normalizedText)}`;
        const fetchOptions =
            typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
                ? { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
                : undefined;

        const response = await fetch(url, fetchOptions);
        if (!response.ok) {
            const err = new Error(`Google Translate API HTTP ${response.status}`);
            if (response.status === 429) {
                consecutiveRateLimits += 1;
                const backoff = Math.min(
                    MAX_COOLDOWN_MS,
                    BASE_COOLDOWN_MS * Math.pow(2, consecutiveRateLimits - 1)
                );
                rateLimitedUntil = Date.now() + backoff;
                err.rateLimited = true;
            }
            throw err;
        }
        const data = await response.json();
        const result = logic.parseGoogleTranslateResponse(data);
        consecutiveRateLimits = 0;
        rateLimitedUntil = 0;

        if (translationCache.size >= MAX_CACHE_SIZE) {
            const firstKey = translationCache.keys().next().value;
            translationCache.delete(firstKey);
        }
        translationCache.set(cacheKey, result);
        schedulePersistCache();
        return result;
    });

    inFlightRequests.set(cacheKey, requestPromise);
    try {
        return await requestPromise;
    } finally {
        inFlightRequests.delete(cacheKey);
    }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request) {
        return false;
    }

    if (request.type === 'getTranslateStatus') {
        sendResponse({
            rateLimited: Date.now() < rateLimitedUntil,
            retryAfterMs: Math.max(0, rateLimitedUntil - Date.now())
        });
        return false;
    }

    if (request.type === 'clearRateLimit') {
        rateLimitedUntil = 0;
        consecutiveRateLimits = 0;
        sendResponse({ ok: true });
        return false;
    }

    if (request.type !== 'translate') {
        return false;
    }

    const lang = request.targetLang || logic.DEFAULT_SETTINGS.targetLang;
    const text = (request.text || '').trim();

    if (!text) {
        sendResponse({ success: false, error: 'Empty text' });
        return false;
    }

    fetchTranslation(text, lang)
        .then((result) => {
            sendResponse({ success: true, ...result });
        })
        .catch((error) => {
            sendResponse({
                success: false,
                rateLimited: Boolean(error?.rateLimited),
                error: error?.message || 'Translation failed'
            });
        });

    return true;
});
