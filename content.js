// YouTube Focus Extension v2.1 - Coordinator Content Script

(function () {
    'use strict';

    const logic = globalThis.YTFLogic;
    const shared = globalThis.YTFShared;
    const playlistMod = globalThis.YTFPlaylist;
    if (!logic) {
        return;
    }

    const PLAYLISTS_BTN_ID = 'ytf-playlists-btn';
    const FOCUS_HINT_KEY = 'ytf_focus_yt_hint';
    const PLAYLIST_ICON_SVG =
        '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
        '<path d="M22 7H2v1h20V7zm-9 5H2v-1h11v1zm0 4H2v-1h11v1zm2 3v-8l7 4-7 4z"></path>' +
        '</svg>';

    function readFocusHint() {
        try {
            if (typeof localStorage !== 'undefined') {
                const val = localStorage.getItem(FOCUS_HINT_KEY);
                if (val === 'off') return false;
                if (val === 'on') return true;
            }
        } catch {
            // Ignore storage access restrictions
        }
        return true;
    }

    function writeFocusHint(enabled) {
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(FOCUS_HINT_KEY, enabled ? 'on' : 'off');
            }
        } catch {
            // Ignore storage quota/access restrictions
        }
    }

    let lastHref = '';
    let focusEnabled = readFocusHint();
    let domObserver = null;
    let isNavigating = false;
    let navigationTimer = null;
    let lastUserInteractionAt = 0;
    let lastStandaloneEndedAt = 0;
    let lastValidNonAutoplayUrl = '';
    let lastTheaterAttemptUrl = '';
    let theaterAttemptsForUrl = 0;
    let userToggledSizeOnUrl = '';
    let lastThemeFallbackAt = 0;
    let commentsDirty = true;

    const boundVideos = new WeakSet();
    let processedNodes = new WeakSet();

    const markHidden = (el) => {
        if (shared) {
            shared.markHidden(el, 'ytfHidden');
        } else if (el && el.dataset && el.dataset.ytfHidden !== 'true') {
            el.dataset.ytfHidden = 'true';
        }
    };

    const clearHidden = (el) => {
        if (shared) {
            shared.clearHidden(el, 'ytfHidden');
        } else if (el && el.dataset && el.dataset.ytfHidden) {
            delete el.dataset.ytfHidden;
        }
    };

    const scheduleSync = shared
        ? shared.createRafScheduler(() => syncAll())
        : (() => {
              let scheduled = false;
              const raf =
                  typeof requestAnimationFrame === 'function'
                      ? requestAnimationFrame
                      : (fn) => setTimeout(fn, 16);
              return () => {
                  if (scheduled) return;
                  scheduled = true;
                  raf(() => {
                      scheduled = false;
                      syncAll();
                  });
              };
          })();

    const playlistController = playlistMod
        ? playlistMod.createPlaylistController({
              logic,
              shared,
              onUpdated: scheduleSync
          })
        : null;

    /**
     * Redirects immediately if the given URL is a /shorts/ route.
     * @param {string} [href]
     * @returns {boolean}
     */
    function redirectIfShorts(href) {
        if (!focusEnabled) {
            return false;
        }
        const targetHref = href || window.location.href;
        const redirectTarget = logic.getShortsRedirectUrl(targetHref);
        if (!redirectTarget) {
            return false;
        }
        window.location.replace(redirectTarget);
        return true;
    }

    /**
     * Checks whether a playlist panel is actively loaded/visible on /watch.
     * Ignores stale/empty/broken ("NaN / NaN") playlist panels when URL has no list= param.
     * @returns {boolean}
     */
    function isWatchPlaylistActive() {
        if (logic.hasWatchPlaylistParam(window.location.href)) {
            return true;
        }
        const panel = document.querySelector('#secondary ytd-playlist-panel-renderer');
        if (!panel || panel.hasAttribute('hidden')) {
            return false;
        }
        const headerText =
            panel.querySelector('.index-message-wrapper, .index-message')?.textContent || '';
        if (typeof logic.isPlaylistHeaderBroken === 'function' && logic.isPlaylistHeaderBroken(headerText)) {
            return false;
        }
        return Boolean(
            panel.querySelector('ytd-playlist-panel-video-renderer, .ytf-playlist-extra-item')
        );
    }

    /**
     * Detects YouTube dark/light theme and syncs data-ytf-theme on <html>.
     */
    function syncThemeAttribute() {
        const root = document.documentElement;
        if (!root) {
            return;
        }

        let isDark = root.hasAttribute('dark');
        const isExplicitLight = !isDark && root.hasAttribute('light');

        if (!isDark && !isExplicitLight) {
            const now = Date.now();
            if (lastThemeFallbackAt !== 0 && now - lastThemeFallbackAt < 1000 && root.dataset.ytfTheme) {
                return;
            }
            lastThemeFallbackAt = now;

            isDark = Boolean(document.querySelector('ytd-app[dark], [darker-dark-theme]'));

            if (!isDark && document.body && typeof getComputedStyle === 'function') {
                const bg = getComputedStyle(document.body).backgroundColor || '';
                const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
                if (match) {
                    const luminance =
                        (Number(match[1]) * 299 + Number(match[2]) * 587 + Number(match[3]) * 114) / 1000;
                    if (luminance < 128) {
                        isDark = true;
                    }
                }
            }

            if (!isDark && typeof window.matchMedia === 'function') {
                if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
                    isDark = true;
                }
            }
        }

        const nextTheme = isDark ? 'dark' : 'light';
        if (root.dataset.ytfTheme !== nextTheme) {
            root.dataset.ytfTheme = nextTheme;
        }
    }

    /**
     * Syncs route, theme, and playlist state attributes on <html>.
     * @returns {string} current route
     */
    function syncRouteAttributes() {
        const root = document.documentElement;
        if (!root) {
            return 'other';
        }

        syncThemeAttribute();

        const href = window.location.href;
        lastHref = href;

        const route = logic.classifyRoute(href);
        if (route === 'shorts') {
            redirectIfShorts(href);
            return route;
        }

        if (root.dataset.ytfRoute !== route) {
            root.dataset.ytfRoute = route;
        }

        if (route === 'watch') {
            const flag = isWatchPlaylistActive() ? 'true' : 'false';
            if (root.dataset.ytfHasPlaylist !== flag) {
                root.dataset.ytfHasPlaylist = flag;
            }
            if (flag === 'false') {
                lastValidNonAutoplayUrl = href;
            }
        } else if (root.dataset.ytfHasPlaylist) {
            delete root.dataset.ytfHasPlaylist;
        }

        return route;
    }

    /**
     * Ensures the Playlists shortcut button sits to the left of the search box in ytd-masthead #center.
     */
    function ensurePlaylistsButton() {
        const center = document.querySelector('ytd-masthead #center');
        if (!center) {
            return;
        }
        const existing = document.getElementById(PLAYLISTS_BTN_ID);
        if (existing && existing.parentElement === center) {
            if (center.firstElementChild !== existing) {
                center.insertBefore(existing, center.firstChild);
            }
            return;
        }
        if (existing) {
            existing.remove();
        }

        const btn = document.createElement('a');
        btn.id = PLAYLISTS_BTN_ID;
        btn.setAttribute('href', '/feed/playlists');
        btn.setAttribute('title', 'Open playlists');
        btn.setAttribute('aria-label', 'Playlists');
        btn.innerHTML = PLAYLIST_ICON_SVG + '<span>Playlists</span>';
        center.insertBefore(btn, center.firstChild);
    }

    /**
     * Clears accidental post-navigation focus from #ytf-playlists-btn unless user navigated via Tab.
     */
    function clearAccidentalPlaylistsFocus() {
        const root = document.documentElement;
        if (!root || root.dataset.ytfKbdTab === 'true') {
            return;
        }
        const active = document.activeElement;
        if (active && active.id === PLAYLISTS_BTN_ID && typeof active.blur === 'function') {
            active.blur();
        }
    }

    /**
     * Disables autocomplete on search inputs and hides clear, virtual keyboard, and voice buttons.
     */
    function cleanSearchBox() {
        const inputs = document.querySelectorAll(
            'yt-searchbox input, ytd-searchbox input, input#search'
        );
        for (const input of inputs) {
            if (input.getAttribute('autocomplete') !== 'off') {
                input.setAttribute('autocomplete', 'off');
            }
            if (input.getAttribute('aria-autocomplete') !== 'none') {
                input.setAttribute('aria-autocomplete', 'none');
            }
        }

        const searchButtons = document.querySelectorAll(
            'ytd-masthead #center button, ytd-masthead #center a:not(#ytf-playlists-btn), ytd-masthead #center .gsst_a, ytd-masthead #center [id^="gs_ok"]'
        );
        for (const el of searchButtons) {
            if (processedNodes.has(el)) {
                continue;
            }
            processedNodes.add(el);

            if (
                el.id === 'search-icon-legacy' ||
                el.getAttribute('type') === 'submit' ||
                (el.getAttribute('class') || '').includes('ytSearchboxComponentSearchButton')
            ) {
                continue;
            }
            const label = el.getAttribute('aria-label') || el.getAttribute('title') || '';
            const id = el.id || '';
            const cls = el.getAttribute('class') || '';
            if (
                logic.isSearchClutterLabel(label) ||
                id.startsWith('gs_ok') ||
                id === 'search-clear-button' ||
                id === 'voice-search-button' ||
                cls.includes('gsst_a') ||
                cls.includes('ClearButton') ||
                Boolean(el.querySelector && el.querySelector('img[src*="tia"]'))
            ) {
                markHidden(el);
            }
        }
    }

    /**
     * Marks Create/Upload controls in ytd-masthead #end hidden while preserving bell and avatar.
     */
    function cleanMastheadEnd() {
        const end = document.querySelector('ytd-masthead #end');
        if (!end) {
            return;
        }

        const candidates = end.querySelectorAll(
            'ytd-button-renderer, ytd-topbar-menu-button-renderer, yt-button-shape'
        );
        for (const el of candidates) {
            if (processedNodes.has(el)) {
                continue;
            }
            processedNodes.add(el);

            if (
                el.matches('ytd-notification-topbar-button-renderer') ||
                el.querySelector('#avatar-btn, ytd-notification-topbar-button-renderer')
            ) {
                continue;
            }

            const innerBtn = el.querySelector('button[aria-label], a[aria-label], [title], button, a');
            const label =
                el.getAttribute('aria-label') ||
                (innerBtn && (innerBtn.getAttribute('aria-label') || innerBtn.getAttribute('title'))) ||
                '';

            if (logic.isCreateButtonLabel(label)) {
                markHidden(el);
            }
        }
    }

    /**
     * Hides native "Translate to ..." buttons inside comments once per element.
     */
    function cleanComments() {
        if (!commentsDirty) {
            return;
        }
        commentsDirty = false;

        const translateBtns = document.querySelectorAll(
            'ytd-comment-view-model ytd-tri-state-button-view-model, ytd-comment-renderer ytd-tri-state-button-view-model, ytd-comment-view-model tp-yt-paper-button, ytd-comment-view-model button'
        );
        for (const el of translateBtns) {
            if (processedNodes.has(el)) {
                continue;
            }
            processedNodes.add(el);
            const label = el.textContent || el.getAttribute('aria-label') || '';
            if (logic.isCommentTranslateLabel(label)) {
                markHidden(el);
            }
        }
    }

    /**
     * Hides Download / More-actions (...) in watch actions and infocard/details in description.
     */
    function cleanWatchMetadata() {
        const actionButtons = document.querySelectorAll(
            'ytd-watch-metadata #actions button, ytd-watch-metadata #actions a'
        );
        for (const btn of actionButtons) {
            if (processedNodes.has(btn)) {
                continue;
            }
            processedNodes.add(btn);

            const label =
                btn.getAttribute('aria-label') || btn.getAttribute('title') || btn.textContent || '';
            if (!logic.isWatchActionClutterLabel(label)) {
                continue;
            }
            const container =
                btn.closest(
                    'ytd-download-button-renderer, yt-button-view-model, ytd-button-renderer, yt-button-shape'
                ) || btn;
            markHidden(container);
        }

        const descSections = document.querySelectorAll(
            'ytd-structured-description-content-renderer > #items > *, ytd-structured-description-content-renderer > *'
        );
        for (const section of descSections) {
            if (section.id === 'items' || processedNodes.has(section)) {
                continue;
            }
            processedNodes.add(section);

            if (section.querySelector && section.querySelector('ytd-macro-markers-list-item-renderer')) {
                continue;
            }
            const tag = section.tagName ? section.tagName.toLowerCase() : '';
            if (
                tag === 'ytd-video-description-infocards-section-renderer' ||
                tag === 'ytd-metadata-row-container-renderer' ||
                tag === 'yt-video-attributes-section-view-model' ||
                logic.isDescriptionClutterHeading(section.textContent || '')
            ) {
                markHidden(section);
            }
        }

        const ticketShelves = document.querySelectorAll(
            'ytd-ticket-shelf-renderer, yt-ticket-shelf-view-model, #ticket-shelf'
        );
        for (const shelf of ticketShelves) {
            if (!processedNodes.has(shelf)) {
                processedNodes.add(shelf);
                markHidden(shelf);
            }
        }

        const ticketLinks = document.querySelectorAll(
            '#below a[href*="ticketmaster."], #below a[href*="bandsintown."], #below a[href*="livenation."], #below a[href*="axs.com"], #below a[href*="seatgeek."]'
        );
        for (const link of ticketLinks) {
            if (processedNodes.has(link)) {
                continue;
            }
            processedNodes.add(link);
            if (link.closest('ytd-comments, #comments, #description')) {
                continue;
            }
            const shelf =
                link.closest(
                    'ytd-ticket-shelf-renderer, yt-ticket-shelf-view-model, ytd-metadata-row-container-renderer, ytd-watch-metadata > *, #below > *'
                ) || link;
            if (shelf && !shelf.matches?.('ytd-watch-metadata, ytd-comments, #comments')) {
                markHidden(shelf);
            }
        }
    }

    /**
     * Applies route-specific DOM filters.
     * @param {string} route
     */
    function applyDomFilters(route) {
        if (route === 'results') {
            const chips = document.querySelectorAll('yt-chip-cloud-chip-renderer');
            for (const chip of chips) {
                if (processedNodes.has(chip)) continue;
                processedNodes.add(chip);
                if (logic.isShortsLabel(chip.textContent)) {
                    markHidden(chip);
                }
            }

            const mixCandidates = document.querySelectorAll(
                'ytd-playlist-renderer, yt-lockup-view-model, ytd-radio-renderer'
            );
            for (const item of mixCandidates) {
                if (processedNodes.has(item)) continue;
                processedNodes.add(item);

                if (item.tagName.toLowerCase() === 'ytd-radio-renderer') {
                    markHidden(item);
                    continue;
                }
                const link = item.querySelector('a[href*="list="]');
                if (link && logic.isMixPlaylistUrl(link.getAttribute('href') || '')) {
                    markHidden(item);
                }
            }
        }

        if (route === 'watch') {
            const secSections = document.querySelectorAll('#secondary ytd-item-section-renderer');
            for (const section of secSections) {
                if (!section.querySelector('ytd-playlist-panel-renderer')) {
                    markHidden(section);
                } else {
                    clearHidden(section);
                }
            }

            cleanWatchMetadata();
            cleanComments();
            if (playlistController) {
                playlistController.syncFullWatchPlaylist({ isNavigating });
            }
        }

        if (route === 'playlist' && playlistController) {
            playlistController.syncFullPlaylistPage();
        }
    }

    /**
     * Disables native YouTube autoplay when watching a standalone video (not a playlist).
     * @param {string} route
     */
    function enforceNoAutoplay(route) {
        if (route !== 'watch' || isWatchPlaylistActive()) {
            return;
        }

        const toggleContainer = document.querySelector(
            'button[data-tooltip-target-id="ytp-autonav-toggle-button"]'
        );
        const toggleInner = document.querySelector('.ytp-autonav-toggle-button');
        const isChecked =
            (toggleContainer && toggleContainer.getAttribute('aria-checked') === 'true') ||
            (toggleInner && toggleInner.getAttribute('aria-checked') === 'true');

        if (isChecked) {
            const clickable = toggleContainer || toggleInner;
            if (clickable && typeof clickable.click === 'function') {
                clickable.click();
            }
        }

        const cancelBtn = document.querySelector('.ytp-autonav-endscreen-upnext-cancel-button');
        if (cancelBtn && typeof cancelBtn.click === 'function') {
            cancelBtn.click();
        }

        const video = document.querySelector('video.html5-main-video');
        if (video && !boundVideos.has(video)) {
            boundVideos.add(video);
            video.addEventListener('ended', () => {
                if (logic.classifyRoute(window.location.href) === 'watch' && !isWatchPlaylistActive()) {
                    lastStandaloneEndedAt = Date.now();
                    setTimeout(() => {
                        const cancel = document.querySelector(
                            '.ytp-autonav-endscreen-upnext-cancel-button'
                        );
                        if (cancel && typeof cancel.click === 'function') {
                            cancel.click();
                        }
                    }, 50);
                }
            });
        }
    }

    /**
     * Defaults standalone videos to Theater mode and keeps playlists in side-by-side mode.
     * @param {string} route
     */
    function enforceWatchTheaterMode(route) {
        if (route !== 'watch') {
            return;
        }
        const href = window.location.href;
        if (userToggledSizeOnUrl === href) {
            return;
        }
        if (lastTheaterAttemptUrl !== href) {
            lastTheaterAttemptUrl = href;
            theaterAttemptsForUrl = 0;
        }
        if (theaterAttemptsForUrl >= 3) {
            return;
        }

        const watchFlexy = document.querySelector('ytd-watch-flexy');
        const sizeBtn = document.querySelector('.ytp-size-button');
        if (!watchFlexy || !sizeBtn || watchFlexy.hasAttribute('fullscreen')) {
            return;
        }

        const desiredTheater = !isWatchPlaylistActive();
        if (watchFlexy.hasAttribute('theater') !== desiredTheater) {
            theaterAttemptsForUrl += 1;
            if (typeof sizeBtn.click === 'function') {
                sizeBtn.click();
            }
        }
    }

    /**
     * Master synchronization pass (batched via rAF when called from MutationObserver).
     */
    function syncAll() {
        if (!focusEnabled) {
            return;
        }
        const route = syncRouteAttributes();
        if (route === 'shorts') {
            return;
        }
        ensurePlaylistsButton();
        clearAccidentalPlaylistsFocus();
        cleanSearchBox();
        cleanMastheadEnd();
        applyDomFilters(route);
        enforceNoAutoplay(route);
        enforceWatchTheaterMode(route);
    }

    /**
     * Intercepts /shorts/ links, extra playlist items, and the Playlists button for SPA navigation.
     * @param {MouseEvent} event
     */
    function handleDocumentClick(event) {
        if (!focusEnabled) {
            return;
        }
        lastUserInteractionAt = Date.now();

        if (event.isTrusted !== false && event.target instanceof Element) {
            if (event.target.closest('.ytp-size-button')) {
                userToggledSizeOnUrl = window.location.href;
            }
        }

        if (event.defaultPrevented || event.button !== 0) {
            return;
        }
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
            return;
        }
        const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
        if (!target) {
            return;
        }
        const href = target.getAttribute('href') || '';
        const redirectTarget = logic.getShortsRedirectUrl(href);
        if (redirectTarget) {
            event.preventDefault();
            event.stopPropagation();
            window.location.assign(redirectTarget);
            return;
        }

        const isExtraPlaylistItem =
            target.classList && target.classList.contains('ytf-playlist-extra-item');
        const isPlaylistsShortcut = target.id === PLAYLISTS_BTN_ID;

        if ((isExtraPlaylistItem || isPlaylistsShortcut) && typeof CustomEvent === 'function') {
            if (!document.querySelector('ytd-app')) {
                return;
            }
            const payload = isPlaylistsShortcut
                ? { url: '/feed/playlists', browseId: 'FEplaylists' }
                : playlistController
                  ? playlistController.buildWatchEndpointPayload(href)
                  : null;
            if (payload) {
                event.preventDefault();
                event.stopPropagation();
                window.dispatchEvent(
                    new CustomEvent('ytf-spa-navigate', { detail: JSON.stringify(payload) })
                );
            }
        }
    }

    function beginNavigationWindow() {
        isNavigating = true;
        commentsDirty = true;
        if (navigationTimer) {
            clearTimeout(navigationTimer);
        }
        navigationTimer = setTimeout(() => {
            isNavigating = false;
            navigationTimer = null;
            scheduleSync();
        }, 1500);
    }

    function finishNavigationWindow() {
        isNavigating = false;
        commentsDirty = true;
        if (navigationTimer) {
            clearTimeout(navigationTimer);
            navigationTimer = null;
        }
        syncAll();
    }

    function handleNavigateStart(event) {
        if (!focusEnabled) {
            return;
        }
        const destUrl = event && event.detail && event.detail.url;
        if (redirectIfShorts(destUrl || window.location.href)) {
            return;
        }

        const now = Date.now();
        if (
            lastStandaloneEndedAt > 0 &&
            now - lastStandaloneEndedAt < 6000 &&
            now - lastUserInteractionAt > 1500 &&
            destUrl &&
            logic.classifyRoute(destUrl) === 'watch' &&
            !logic.hasWatchPlaylistParam(destUrl) &&
            lastValidNonAutoplayUrl &&
            destUrl !== lastValidNonAutoplayUrl
        ) {
            lastStandaloneEndedAt = 0;
            window.location.replace(lastValidNonAutoplayUrl);
            return;
        }

        beginNavigationWindow();
        scheduleSync();
    }

    function isRelevantYouTubeMutation(mutations) {
        if (!Array.isArray(mutations) || mutations.length === 0) {
            return true;
        }
        for (const m of mutations) {
            const target = m?.target;
            const el = target && target.nodeType === 1 ? target : target?.parentElement;
            if (
                el &&
                typeof el.closest === 'function' &&
                el.closest('#movie_player, .html5-video-player, ytd-player, .custom-translation-block')
            ) {
                continue;
            }
            if (
                (m.addedNodes && m.addedNodes.length > 0) ||
                (m.removedNodes &&
                    m.removedNodes.length > 0 &&
                    el &&
                    typeof el.closest === 'function' &&
                    el.closest('ytd-playlist-panel-renderer, #secondary'))
            ) {
                return true;
            }
        }
        return false;
    }

    function stopObserver() {
        if (domObserver) {
            try {
                domObserver.disconnect();
            } catch {
                // Ignore disconnect errors in synthetic environments
            }
            domObserver = null;
        }
    }

    function initObserver() {
        if (!focusEnabled || domObserver) {
            return;
        }
        const onMutations = (mutations) => {
            if (!focusEnabled) {
                return;
            }
            if (window.location.href !== lastHref) {
                commentsDirty = true;
                syncRouteAttributes();
                scheduleSync();
                return;
            }
            if (!isRelevantYouTubeMutation(mutations)) {
                return;
            }
            commentsDirty = true;
            scheduleSync();
        };
        if (shared) {
            domObserver = shared.observeDocumentMutations(onMutations);
        } else if (typeof MutationObserver !== 'undefined') {
            const target = document.documentElement || document.body;
            if (target) {
                domObserver = new MutationObserver(onMutations);
                domObserver.observe(target, { childList: true, subtree: true });
            }
        }
    }

    // Immediate document_start bootstrap (respects synchronous focus hint so disabled tabs stay inert)
    if (!focusEnabled) {
        if (document.documentElement && document.documentElement.dataset) {
            document.documentElement.dataset.ytfFocus = 'off';
        }
    } else {
        if (redirectIfShorts(window.location.href)) {
            return;
        }
        syncRouteAttributes();
        initObserver();
    }

    document.addEventListener('click', handleDocumentClick, true);
    document.addEventListener(
        'pointerdown',
        () => {
            lastUserInteractionAt = Date.now();
            if (document.documentElement && document.documentElement.dataset.ytfKbdTab) {
                delete document.documentElement.dataset.ytfKbdTab;
            }
        },
        true
    );
    document.addEventListener(
        'keydown',
        (event) => {
            lastUserInteractionAt = Date.now();
            if (document.documentElement) {
                if (event && event.key === 'Tab') {
                    document.documentElement.dataset.ytfKbdTab = 'true';
                } else if (document.documentElement.dataset.ytfKbdTab) {
                    delete document.documentElement.dataset.ytfKbdTab;
                }
            }
        },
        true
    );

    window.addEventListener('yt-navigate-start', handleNavigateStart, true);
    window.addEventListener('yt-navigate-finish', finishNavigationWindow, true);
    window.addEventListener('yt-page-data-updated', finishNavigationWindow, true);
    window.addEventListener('popstate', finishNavigationWindow, true);
    window.addEventListener('pageshow', finishNavigationWindow, true);
    document.addEventListener('prerenderingchange', finishNavigationWindow, true);

    function applyFocusState(enabled) {
        focusEnabled = enabled !== false;
        writeFocusHint(focusEnabled);
        const root = document.documentElement;
        if (!focusEnabled) {
            stopObserver();
            if (root && root.dataset) {
                root.dataset.ytfFocus = 'off';
                delete root.dataset.ytfRoute;
                delete root.dataset.ytfHasPlaylist;
            }
            document.getElementById(PLAYLISTS_BTN_ID)?.remove?.();
            document.getElementById('ytf-playlist-extra-before')?.remove?.();
            document.getElementById('ytf-playlist-extra-after')?.remove?.();
            document.getElementById('ytf-playlist-page-extra')?.remove?.();
            document.querySelectorAll('[data-ytf-hidden="true"]').forEach(clearHidden);
            return;
        }

        if (root && root.dataset && root.dataset.ytfFocus) {
            delete root.dataset.ytfFocus;
        }
        processedNodes = new WeakSet();
        commentsDirty = true;
        initObserver();
        if (redirectIfShorts(window.location.href)) {
            return;
        }
        syncAll();
    }

    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
        chrome.storage.sync.get({ focusYT: true }, (items) => {
            applyFocusState(items?.focusYT !== false);
        });
        chrome.storage.onChanged?.addListener?.((changes, areaName) => {
            if (areaName && areaName !== 'sync') {
                return;
            }
            if (changes && Object.prototype.hasOwnProperty.call(changes, 'focusYT')) {
                applyFocusState(changes.focusYT.newValue !== false);
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', syncAll);
    } else {
        syncAll();
    }
})();
