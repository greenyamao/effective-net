/**
 * Full-playlist loader (>200 videos), session cache, and drag-safe DOM renderer for YouTube.
 * Exposed as `globalThis.YTFPlaylist` in browsers and via `module.exports` in Node.js.
 */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.YTFPlaylist = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const PLAYLIST_STORAGE_PREFIX = 'ytf_pl_v1_';
    const PLAYLIST_STORAGE_TTL_MS = 10 * 60 * 1000;
    const MAX_CONTINUATION_PAGES = 50;

    /**
     * Creates an isolated playlist controller bound to YTFLogic + YTFShared.
     * @param {{ logic: any, shared?: any, onUpdated: () => void }} deps
     */
    function createPlaylistController(deps) {
        const logic = deps.logic;
        const shared = deps.shared || globalThis.YTFShared;
        const onUpdated = deps.onUpdated;

        const playlistCache = new Map();
        const playlistAttempted = new Set();
        const playlistFetchInFlight = new Set();
        let lastSelectedExtraVideoId = null;

        /**
         * Computes YouTube's SAPISIDHASH authorization header using Web Crypto SHA-1.
         * @param {string} sapisid
         * @returns {Promise<string>}
         */
        async function computeSapisidHash(sapisid) {
            if (!sapisid || typeof crypto === 'undefined' || !crypto.subtle) {
                return '';
            }
            const ts = Math.floor(Date.now() / 1000);
            const input = `${ts} ${sapisid} https://www.youtube.com`;
            const bytes = new TextEncoder().encode(input);
            const digest = await crypto.subtle.digest('SHA-1', bytes);
            const hex = Array.from(new Uint8Array(digest))
                .map((b) => b.toString(16).padStart(2, '0'))
                .join('');
            return `SAPISIDHASH ${ts}_${hex}`;
        }

        /**
         * Reads cached playlist items from memory or sessionStorage (10-min TTL).
         * @param {string} listId
         * @returns {Array | null}
         */
        function getCachedPlaylist(listId) {
            if (playlistCache.has(listId)) {
                return playlistCache.get(listId);
            }
            try {
                if (typeof sessionStorage !== 'undefined') {
                    const raw = sessionStorage.getItem(PLAYLIST_STORAGE_PREFIX + listId);
                    if (raw) {
                        const parsed = JSON.parse(raw);
                        if (
                            parsed &&
                            Array.isArray(parsed.videos) &&
                            typeof parsed.ts === 'number' &&
                            Date.now() - parsed.ts < PLAYLIST_STORAGE_TTL_MS
                        ) {
                            playlistCache.set(listId, parsed.videos);
                            return parsed.videos;
                        }
                        sessionStorage.removeItem(PLAYLIST_STORAGE_PREFIX + listId);
                    }
                }
            } catch {
                // Ignore storage access or JSON errors
            }
            return null;
        }

        /**
         * Persists playlist items in memory and sessionStorage.
         * @param {string} listId
         * @param {Array} videos
         */
        function setCachedPlaylist(listId, videos) {
            playlistCache.set(listId, videos);
            try {
                if (typeof sessionStorage !== 'undefined' && videos.length > 0) {
                    sessionStorage.setItem(
                        PLAYLIST_STORAGE_PREFIX + listId,
                        JSON.stringify({ ts: Date.now(), videos })
                    );
                }
            } catch {
                // Ignore storage quota errors
            }
        }

        /**
         * Checks whether the user is still viewing the given playlist ID.
         * @param {string} listId
         * @returns {boolean}
         */
        function isStillViewingPlaylist(listId) {
            const parsed = logic.parseYouTubeUrl(window.location.href);
            return Boolean(parsed && parsed.searchParams.get('list') === listId);
        }

        /**
         * Fetches all videos in a playlist (beyond YouTube's 200-item watch panel cap)
         * via same-origin /playlist HTML + /youtubei/v1/browse continuation paging.
         * Strictly single-attempt per listId per session to prevent request spam.
         * @param {string} listId
         */
        async function fetchAndCacheFullPlaylist(listId) {
            if (
                !listId ||
                getCachedPlaylist(listId) ||
                playlistAttempted.has(listId) ||
                playlistFetchInFlight.has(listId) ||
                typeof fetch !== 'function'
            ) {
                return;
            }
            playlistAttempted.add(listId);
            playlistFetchInFlight.add(listId);
            try {
                const htmlResp = await fetch('/playlist?list=' + encodeURIComponent(listId), {
                    credentials: 'include'
                });
                if (!htmlResp || !htmlResp.ok) {
                    return;
                }
                const html = await htmlResp.text();
                const { initialData, apiKey, clientVersion, visitorData, hl, gl, sessionIndex } =
                    logic.parsePlaylistPageHtml(html);
                if (!initialData) {
                    return;
                }

                let page = logic.parsePlaylistBrowsePayload(initialData, 1);
                const allVideos = [...page.videos];
                let token = page.continuationToken;
                const seenTokens = new Set();

                const cookieStr = typeof document.cookie === 'string' ? document.cookie : '';
                const sapisid =
                    logic.getCookieValue(cookieStr, 'SAPISID') ||
                    logic.getCookieValue(cookieStr, '__Secure-3PAPISID') ||
                    logic.getCookieValue(cookieStr, '__Secure-1PAPISID');
                const authHeader = await computeSapisidHash(sapisid);

                let safetyPages = 0;
                while (token && safetyPages < MAX_CONTINUATION_PAGES && isStillViewingPlaylist(listId)) {
                    if (seenTokens.has(token)) {
                        break;
                    }
                    seenTokens.add(token);
                    safetyPages += 1;
                    const browseUrl =
                        '/youtubei/v1/browse?' +
                        (apiKey ? 'key=' + encodeURIComponent(apiKey) + '&' : '') +
                        'prettyPrint=false';
                    const headers = {
                        'Content-Type': 'application/json',
                        'X-Origin': 'https://www.youtube.com',
                        'X-Goog-AuthUser': sessionIndex || '0',
                        'X-Youtube-Client-Name': '1',
                        'X-Youtube-Client-Version': clientVersion
                    };
                    if (visitorData) {
                        headers['X-Goog-Visitor-Id'] = visitorData;
                    }
                    if (authHeader) {
                        headers.Authorization = authHeader;
                    }

                    const clientCtx = {
                        clientName: 'WEB',
                        clientVersion,
                        hl,
                        gl
                    };
                    if (visitorData) {
                        clientCtx.visitorData = visitorData;
                    }

                    const contResp = await fetch(browseUrl, {
                        method: 'POST',
                        credentials: 'include',
                        headers,
                        body: JSON.stringify({
                            context: { client: clientCtx },
                            continuation: token
                        })
                    });
                    if (!contResp || !contResp.ok) {
                        break;
                    }
                    const contJson = await contResp.json();
                    page = logic.parsePlaylistBrowsePayload(contJson, allVideos.length + 1);
                    if (!page.videos.length) {
                        break;
                    }
                    allVideos.push(...page.videos);
                    token = page.continuationToken;
                }

                if (allVideos.length > 0 && isStillViewingPlaylist(listId)) {
                    setCachedPlaylist(listId, allVideos);
                    onUpdated();
                } else if (token && !isStillViewingPlaylist(listId)) {
                    playlistAttempted.delete(listId);
                }
            } catch {
                // Ignore transient errors; playlistAttempted prevents retry spam
            } finally {
                playlistFetchInFlight.delete(listId);
            }
        }

        /**
         * Builds a safe DOM element for an extra playlist item.
         * @param {{ videoId: string, title: string, author: string, index: number, thumbnail: string }} item
         * @param {string} listId
         * @param {string} currentVideoId
         * @param {boolean} isFullPage
         * @returns {HTMLElement}
         */
        function createPlaylistExtraItemElement(item, listId, currentVideoId, isFullPage) {
            const tag = item.videoId ? 'a' : 'div';
            const link = document.createElement(tag);
            link.className = isFullPage
                ? 'ytf-playlist-extra-item ytf-playlist-page-extra-item'
                : 'ytf-playlist-extra-item';
            if (item.videoId) {
                link.setAttribute(
                    'href',
                    `/watch?v=${encodeURIComponent(item.videoId)}&list=${encodeURIComponent(listId)}&index=${item.index}`
                );
                link.dataset.ytfVideoId = item.videoId;
            }
            link.dataset.ytfIndex = String(item.index);
            const isSelected = Boolean(currentVideoId && item.videoId === currentVideoId);
            if (isSelected) {
                link.dataset.ytfSelected = 'true';
            }

            const idxSpan = document.createElement('span');
            idxSpan.className = 'ytf-playlist-extra-index';
            idxSpan.textContent = isSelected ? '▶' : String(item.index);

            const thumb = document.createElement('img');
            thumb.className = 'ytf-playlist-extra-thumb';
            thumb.setAttribute('loading', 'lazy');
            thumb.setAttribute('alt', '');
            if (item.thumbnail) {
                thumb.setAttribute('src', item.thumbnail);
            }

            const meta = document.createElement('span');
            meta.className = 'ytf-playlist-extra-meta';

            const titleEl = document.createElement('span');
            titleEl.className = 'ytf-playlist-extra-title';
            titleEl.textContent = item.title;

            const authorEl = document.createElement('span');
            authorEl.className = 'ytf-playlist-extra-author';
            authorEl.textContent = item.author;

            meta.appendChild(titleEl);
            meta.appendChild(authorEl);
            link.appendChild(idxSpan);
            link.appendChild(thumb);
            link.appendChild(meta);
            return link;
        }

        /**
         * Checks if YouTube is currently dragging/reordering a playlist item.
         * @returns {boolean}
         */
        function isPlaylistDragActive() {
            return Boolean(document.querySelector('[dragging], [is-dragging], .dragging'));
        }

        /**
         * Mounts extra playlist items into a wrapper using DocumentFragment and yields
         * huge tails (>150 items) across animation frames so long playlists stay responsive.
         */
        function mountExtraItemsBatch(wrap, items, listId, currentVideoId, isFullPage) {
            const SYNC_CHUNK = 150;
            const immediateItems = items.length > SYNC_CHUNK ? items.slice(0, SYNC_CHUNK) : items;
            const frag =
                typeof document.createDocumentFragment === 'function'
                    ? document.createDocumentFragment()
                    : wrap;
            for (const item of immediateItems) {
                frag.appendChild(
                    createPlaylistExtraItemElement(item, listId, currentVideoId, isFullPage)
                );
            }
            if (frag !== wrap) {
                wrap.appendChild(frag);
            }
            if (items.length <= SYNC_CHUNK) {
                return;
            }

            let offset = SYNC_CHUNK;
            const scheduleChunk =
                typeof requestAnimationFrame === 'function'
                    ? requestAnimationFrame
                    : (fn) => setTimeout(fn, 16);

            const appendNextChunk = () => {
                if (!wrap.parentElement || (wrap.isConnected === false)) {
                    return;
                }
                const nextEnd = Math.min(items.length, offset + SYNC_CHUNK);
                const chunkFrag =
                    typeof document.createDocumentFragment === 'function'
                        ? document.createDocumentFragment()
                        : wrap;
                for (let i = offset; i < nextEnd; i++) {
                    chunkFrag.appendChild(
                        createPlaylistExtraItemElement(items[i], listId, currentVideoId, isFullPage)
                    );
                }
                if (chunkFrag !== wrap) {
                    wrap.appendChild(chunkFrag);
                }
                offset = nextEnd;
                if (offset < items.length) {
                    scheduleChunk(appendNextChunk);
                }
            };
            scheduleChunk(appendNextChunk);
        }

        /**
         * Updates active selection marker on existing extra playlist items in-place without rebuilding DOM.
         * Skips redundant full scans when currentVideoId has not changed.
         * @param {string} currentVideoId
         * @param {boolean} [force=false]
         */
        function updateExtraPlaylistSelection(currentVideoId, force = false) {
            if (!force && lastSelectedExtraVideoId === currentVideoId) {
                return;
            }
            const extraItems = document.querySelectorAll('.ytf-playlist-extra-item');
            if (extraItems.length === 0) {
                lastSelectedExtraVideoId = currentVideoId;
                return;
            }
            lastSelectedExtraVideoId = currentVideoId;
            for (const itemEl of extraItems) {
                let vId = itemEl.dataset ? itemEl.dataset.ytfVideoId || '' : '';
                let idx = itemEl.dataset ? itemEl.dataset.ytfIndex || '' : '';
                if (!vId) {
                    const href = itemEl.getAttribute('href') || '';
                    const itemUrl = logic.parseYouTubeUrl(href);
                    vId = itemUrl?.searchParams.get('v') || '';
                    idx = itemUrl?.searchParams.get('index') || '';
                }
                const isSelected = Boolean(currentVideoId && vId === currentVideoId);
                const wasSelected = itemEl.dataset.ytfSelected === 'true';
                if (isSelected === wasSelected) {
                    continue;
                }
                if (isSelected) {
                    itemEl.dataset.ytfSelected = 'true';
                } else {
                    delete itemEl.dataset.ytfSelected;
                }
                const idxEl = itemEl.querySelector('.ytf-playlist-extra-index');
                if (idxEl) {
                    idxEl.textContent = isSelected ? '▶' : idx;
                }
            }
        }

        /**
         * Builds the watchEndpoint payload for an extra playlist item.
         * Omits `index` unless `videoId` appears multiple times in the cached playlist,
         * preventing off-by-N jumps when hidden unavailable videos exist.
         * @param {string} href
         * @returns {{ url: string, videoId: string, playlistId: string, index?: number } | null}
         */
        function buildWatchEndpointPayload(href) {
            const parsed = logic.parseYouTubeUrl(href);
            const videoId = parsed?.searchParams.get('v') || '';
            const playlistId = parsed?.searchParams.get('list') || '';
            if (!videoId) {
                return null;
            }
            const rawIdx = Number(parsed?.searchParams.get('index'));
            const cached = playlistId ? getCachedPlaylist(playlistId) : null;
            let includeIndex = true;
            if (Array.isArray(cached) && cached.length > 0) {
                let occurrences = 0;
                for (const item of cached) {
                    if (item.videoId === videoId) {
                        occurrences += 1;
                        if (occurrences > 1) break;
                    }
                }
                includeIndex = occurrences > 1;
            }
            return {
                url: href,
                videoId,
                playlistId,
                index:
                    includeIndex && Number.isFinite(rawIdx) && rawIdx > 0
                        ? rawIdx - 1
                        : undefined
            };
        }

        function removeWatchExtraWrappers(panel) {
            const oldBefore = document.getElementById('ytf-playlist-extra-before');
            const oldAfter = document.getElementById('ytf-playlist-extra-after');
            if (oldBefore) oldBefore.remove();
            if (oldAfter) oldAfter.remove();
            const targetPanel = panel || document.querySelector('#secondary ytd-playlist-panel-renderer');
            if (targetPanel && targetPanel.dataset) {
                delete targetPanel.dataset.ytfLastSig;
            }
        }

        /**
         * Ensures the watch sidebar playlist panel displays all items even past YouTube's 200-video cap,
         * and recovers the list from cache/InnerTube if YouTube's native panel glitches into "NaN / NaN" with 0 items.
         * Places extra wrappers outside #items inside #container so native drag-and-drop stays intact.
         * @param {{ isNavigating: boolean }} state
         */
        function syncFullWatchPlaylist(state) {
            if (isPlaylistDragActive()) {
                return;
            }
            const parsed = logic.parseYouTubeUrl(window.location.href);
            if (!parsed) {
                return;
            }
            const listId = parsed.searchParams.get('list');
            if (!listId || logic.isMixPlaylistUrl(window.location.href)) {
                removeWatchExtraWrappers();
                return;
            }
            const currentVideoId = parsed.searchParams.get('v') || '';

            if (state && state.isNavigating) {
                updateExtraPlaylistSelection(currentVideoId);
                return;
            }

            const panel = document.querySelector('#secondary ytd-playlist-panel-renderer');
            if (!panel) {
                return;
            }
            const itemsContainer =
                panel.querySelector('#items.playlist-items') || panel.querySelector('#items');
            if (!itemsContainer) {
                return;
            }
            const panelHost = itemsContainer.parentElement || panel;

            const nativeItems = itemsContainer.querySelectorAll('ytd-playlist-panel-video-renderer');
            const headerEl = panel.querySelector('.index-message-wrapper, .index-message');
            const headerText = headerEl?.textContent || '';
            const isBrokenNative =
                nativeItems.length === 0 &&
                typeof logic.isPlaylistHeaderBroken === 'function' &&
                logic.isPlaylistHeaderBroken(headerText);

            if (nativeItems.length === 0 && !isBrokenNative) {
                return;
            }

            const counts = logic.parsePlaylistHeaderCounts(headerText);
            const needsExtra =
                isBrokenNative ||
                (counts && counts.totalCount > nativeItems.length) ||
                (!counts && nativeItems.length >= 199);

            if (!needsExtra) {
                removeWatchExtraWrappers(panel);
                return;
            }

            const allVideos = getCachedPlaylist(listId);
            if (!allVideos) {
                fetchAndCacheFullPlaylist(listId);
                return;
            }
            if (allVideos.length === 0) {
                return;
            }

            if (isBrokenNative && headerEl) {
                const curPos = currentVideoId
                    ? allVideos.findIndex((item) => item.videoId === currentVideoId)
                    : -1;
                const displayIdx = curPos >= 0 ? curPos + 1 : 1;
                headerEl.textContent = `${displayIdx} / ${allVideos.length}`;
            }

            const signature = `${listId}|${currentVideoId}|${nativeItems.length}|${allVideos.length}`;
            if (panel.dataset && panel.dataset.ytfLastSig === signature) {
                return;
            }

            const nativeIndices = new Set();
            const nativeVideoIds = new Set();
            let firstNativeVideoId = '';
            let lastNativeVideoId = '';
            let minIdx = Infinity;
            let maxIdx = -Infinity;

            for (const el of nativeItems) {
                const anchor = el.querySelector('a[href*="v="]');
                if (anchor) {
                    const itemUrl = logic.parseYouTubeUrl(anchor.getAttribute('href') || '');
                    const vId = itemUrl?.searchParams.get('v');
                    const idx = Number(itemUrl?.searchParams.get('index'));
                    if (vId) {
                        if (!firstNativeVideoId) firstNativeVideoId = vId;
                        lastNativeVideoId = vId;
                        nativeVideoIds.add(vId);
                    }
                    if (Number.isFinite(idx) && idx > 0) {
                        nativeIndices.add(idx);
                        if (idx < minIdx) minIdx = idx;
                        if (idx > maxIdx) maxIdx = idx;
                    }
                }
                const idxText = Number((el.querySelector('#index')?.textContent || '').trim());
                if (Number.isFinite(idxText) && idxText > 0) {
                    nativeIndices.add(idxText);
                    if (idxText < minIdx) minIdx = idxText;
                    if (idxText > maxIdx) maxIdx = idxText;
                }
            }

            const firstNativePos = firstNativeVideoId
                ? allVideos.findIndex((item) => item.videoId === firstNativeVideoId)
                : -1;
            const lastNativePos = lastNativeVideoId
                ? allVideos.findIndex((item) => item.videoId === lastNativeVideoId)
                : -1;

            const beforeItems = [];
            const afterItems = [];

            if (firstNativePos !== -1 && lastNativePos !== -1) {
                for (let i = 0; i < firstNativePos; i++) {
                    if (!nativeVideoIds.has(allVideos[i].videoId)) {
                        beforeItems.push(allVideos[i]);
                    }
                }
                for (let i = lastNativePos + 1; i < allVideos.length; i++) {
                    if (!nativeVideoIds.has(allVideos[i].videoId)) {
                        afterItems.push(allVideos[i]);
                    }
                }
            } else {
                for (const item of allVideos) {
                    if (item.videoId && nativeVideoIds.has(item.videoId)) continue;
                    if (nativeIndices.has(item.index)) continue;
                    if (Number.isFinite(minIdx) && item.index < minIdx) {
                        beforeItems.push(item);
                    } else if (Number.isFinite(maxIdx) && item.index > maxIdx) {
                        afterItems.push(item);
                    } else if (!item.videoId || !nativeVideoIds.has(item.videoId)) {
                        afterItems.push(item);
                    }
                }
            }

            const existingBefore = document.getElementById('ytf-playlist-extra-before');
            const existingAfter = document.getElementById('ytf-playlist-extra-after');
            if (existingBefore) existingBefore.remove();
            if (existingAfter) existingAfter.remove();

            if (beforeItems.length > 0) {
                const beforeWrap = document.createElement('div');
                beforeWrap.id = 'ytf-playlist-extra-before';
                beforeWrap.dataset.ytfSignature = signature;
                mountExtraItemsBatch(beforeWrap, beforeItems, listId, currentVideoId, false);
                panelHost.insertBefore(beforeWrap, itemsContainer);
            }

            if (afterItems.length > 0) {
                const afterWrap = document.createElement('div');
                afterWrap.id = 'ytf-playlist-extra-after';
                afterWrap.dataset.ytfSignature = signature;
                mountExtraItemsBatch(afterWrap, afterItems, listId, currentVideoId, false);
                panelHost.insertBefore(afterWrap, itemsContainer.nextSibling || null);
            }

            lastSelectedExtraVideoId = currentVideoId;
            if (panel.dataset) {
                panel.dataset.ytfLastSig = signature;
            }
        }

        /**
         * Automatically loads and appends remaining items on /playlist?list=... outside #contents.
         */
        function syncFullPlaylistPage() {
            if (isPlaylistDragActive()) {
                return;
            }
            const parsed = logic.parseYouTubeUrl(window.location.href);
            const listId = parsed?.searchParams.get('list');
            if (!listId) {
                return;
            }

            const listRenderer = document.querySelector('ytd-playlist-video-list-renderer');
            const contents = listRenderer?.querySelector('#contents');
            if (!listRenderer || !contents) {
                return;
            }

            const continuation = listRenderer.querySelector('ytd-continuation-item-renderer');
            const nativeItems = contents.querySelectorAll('ytd-playlist-video-renderer');
            if (!continuation && nativeItems.length < 100) {
                return;
            }

            const allVideos = getCachedPlaylist(listId);
            if (!allVideos) {
                fetchAndCacheFullPlaylist(listId);
                return;
            }
            if (allVideos.length <= nativeItems.length) {
                return;
            }

            if (continuation) {
                if (shared) {
                    shared.markHidden(continuation, 'ytfHidden');
                } else {
                    continuation.dataset.ytfHidden = 'true';
                }
            }

            const signature = `page|${listId}|${nativeItems.length}|${allVideos.length}`;
            const existingWrap = document.getElementById('ytf-playlist-page-extra');
            if (existingWrap && existingWrap.dataset.ytfSignature === signature) {
                return;
            }

            const nativeVideoIds = new Set();
            for (const el of nativeItems) {
                const anchor = el.querySelector('a[href*="v="]');
                const vId =
                    anchor &&
                    logic.parseYouTubeUrl(anchor.getAttribute('href') || '')?.searchParams.get('v');
                if (vId) nativeVideoIds.add(vId);
            }

            const remaining = allVideos.filter((item) => !nativeVideoIds.has(item.videoId));
            if (existingWrap) existingWrap.remove();
            if (!remaining.length) {
                return;
            }

            const wrap = document.createElement('div');
            wrap.id = 'ytf-playlist-page-extra';
            wrap.dataset.ytfSignature = signature;
            mountExtraItemsBatch(wrap, remaining, listId, '', true);
            listRenderer.appendChild(wrap);
        }

        return {
            syncFullWatchPlaylist,
            syncFullPlaylistPage,
            buildWatchEndpointPayload,
            updateExtraPlaylistSelection
        };
    }

    return {
        createPlaylistController
    };
});
