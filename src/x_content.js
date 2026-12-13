// X.com (Twitter) Focus Extension - Content Script

(function () {
    'use strict';

    const FALLBACK_LABELS = {
        isForYouTabLabel(text) {
            if (!text || typeof text !== 'string') return false;
            const n = text.replace(/\s+/g, ' ').trim().toLowerCase();
            return (
                n === 'for you' ||
                n === 'для вас' ||
                n === 'рекомендации' ||
                n.startsWith('for you ') ||
                n.startsWith('для вас ')
            );
        },
        isFollowingTabLabel(text) {
            if (!text || typeof text !== 'string') return false;
            const n = text.replace(/\s+/g, ' ').trim().toLowerCase();
            return (
                n === 'following' ||
                n === 'подписки' ||
                n === 'читаемые' ||
                n.startsWith('following ') ||
                n.startsWith('подписки ')
            );
        },
        isRepostContextLabel(text) {
            if (!text || typeof text !== 'string') return false;
            const n = text.trim().toLowerCase();
            return (
                n.includes('reposted') ||
                n.includes('retweeted') ||
                n.includes('репостнул') ||
                n.includes('ретвитнул')
            );
        }
    };

    const logic = globalThis.XTFLogic || FALLBACK_LABELS;
    const shared = globalThis.YTFShared;
    const challengeLogic = globalThis.YTFChallengeLogic;
    const challengeUI = globalThis.YTFChallengeUI;

    let lastHref = '';
    let focusEnabled = true;
    let challengeDifficulty = 'default';
    let settingsLoaded = !(typeof chrome !== 'undefined' && chrome.storage?.sync);
    let isTabUnlocked = false;
    let isChallengeOpen = false;
    let activeChallengeToken = 0;
    let lastChallengeOpenAt = 0;
    let rapidReopenCount = 0;
    let reopenBlockedUntil = 0;
    let scrolledTweetCount = 0;
    let scrollCheckTimer = null;
    let lastFollowingClickAt = 0;
    let followingRetryTimer = null;
    let followingClickAttempts = 0;
    let processedTweets = new WeakSet();
    let processedSidebarBlocks = new WeakSet();
    const seenScrolledTweets = new WeakSet();
    const clickedShowMoreButtons = new WeakSet();

    const getNormalizedPath = () => {
        const raw = window.location.pathname || '/';
        return shared ? shared.normalizePathname(raw) : raw.replace(/\/+$/, '') || '/';
    };

    const markHidden = (el) => {
        if (shared) {
            shared.markHidden(el, 'xtfHidden');
        } else if (el && el.dataset && el.dataset.xtfHidden !== 'true') {
            el.dataset.xtfHidden = 'true';
        }
    };

    const clearHidden = (el) => {
        if (shared) {
            shared.clearHidden(el, 'xtfHidden');
        } else if (el && el.dataset && el.dataset.xtfHidden) {
            delete el.dataset.xtfHidden;
        }
    };

    function ensureEntryChallenge(forceReopen = false) {
        const currentPath = getNormalizedPath();
        const isExempt = Boolean(
            challengeLogic &&
                typeof challengeLogic.isExemptXChallengeRoute === 'function' &&
                challengeLogic.isExemptXChallengeRoute(currentPath)
        );
        if (!focusEnabled || !settingsLoaded || isTabUnlocked || !challengeUI || isExempt) {
            return;
        }
        if (!document.body) {
            return;
        }
        const now = Date.now();
        if (!forceReopen && now < reopenBlockedUntil) {
            return;
        }
        if (isChallengeOpen) {
            if (
                !forceReopen &&
                typeof document.getElementById === 'function' &&
                challengeUI.OVERLAY_HOST_ID &&
                !document.getElementById(challengeUI.OVERLAY_HOST_ID)
            ) {
                if (now - lastChallengeOpenAt < 1200) {
                    return;
                }
                isChallengeOpen = false;
                rapidReopenCount += 1;
                if (rapidReopenCount >= 3) {
                    reopenBlockedUntil = now + 15000;
                    rapidReopenCount = 0;
                    return;
                }
            } else if (!forceReopen) {
                return;
            }
        }
        if (!forceReopen && lastChallengeOpenAt > 0 && now - lastChallengeOpenAt < 1200) {
            return;
        }
        lastChallengeOpenAt = now;
        isChallengeOpen = true;
        const token = ++activeChallengeToken;
        challengeUI
            .openChallenge({
                mode: 'full',
                difficulty: challengeDifficulty,
                title: 'X Focus Gate',
                subtitle: 'Solve to open X:',
                cancellable: false
            })
            .then((passed) => {
                if (token !== activeChallengeToken) {
                    return;
                }
                isChallengeOpen = false;
                if (passed) {
                    isTabUnlocked = true;
                    syncAll();
                }
            });
    }

    function checkScrollLimit() {
        scrollCheckTimer = null;
        if (!focusEnabled || !isTabUnlocked || isChallengeOpen || !challengeUI || !challengeLogic) {
            return;
        }
        if (
            typeof challengeLogic.isExemptXChallengeRoute === 'function' &&
            challengeLogic.isExemptXChallengeRoute(getNormalizedPath())
        ) {
            return;
        }
        const viewportH = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 900;
        const tweets = document.querySelectorAll('article[data-testid="tweet"]');
        for (const tweet of tweets) {
            if (seenScrolledTweets.has(tweet)) {
                continue;
            }
            const rect =
                typeof tweet.getBoundingClientRect === 'function'
                    ? tweet.getBoundingClientRect()
                    : { top: 0, height: 100 };
            if (rect.height > 0 && rect.top < viewportH) {
                seenScrolledTweets.add(tweet);
                scrolledTweetCount += 1;
            }
        }
        if (scrolledTweetCount >= challengeLogic.SCROLL_POST_LIMIT) {
            scrolledTweetCount = 0;
            isChallengeOpen = true;
            const token = ++activeChallengeToken;
            challengeUI
                .openChallenge({
                    mode: 'scroll',
                    difficulty: challengeDifficulty,
                    title: 'Scroll Check',
                    subtitle: `You scrolled ${challengeLogic.SCROLL_POST_LIMIT} posts. Type to continue:`,
                    cancellable: false
                })
                .then(() => {
                    if (token !== activeChallengeToken) {
                        return;
                    }
                    isChallengeOpen = false;
                });
        }
    }

    function applyFocusState(enabled) {
        focusEnabled = enabled !== false;
        const root = typeof document !== 'undefined' ? document.documentElement : null;
        if (!focusEnabled) {
            if (root && root.dataset) {
                root.dataset.xtfFocus = 'off';
            }
            if (followingRetryTimer) {
                clearTimeout(followingRetryTimer);
                followingRetryTimer = null;
            }
            if (scrollCheckTimer) {
                clearTimeout(scrollCheckTimer);
                scrollCheckTimer = null;
            }
            if (challengeUI && typeof challengeUI.closeActiveChallenge === 'function') {
                challengeUI.closeActiveChallenge();
            }
            isChallengeOpen = false;
            if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
                document.querySelectorAll('[data-xtf-hidden="true"]').forEach(clearHidden);
            }
            return;
        }

        if (root && root.dataset && root.dataset.xtfFocus) {
            delete root.dataset.xtfFocus;
        }
        processedTweets = new WeakSet();
        processedSidebarBlocks = new WeakSet();
        followingClickAttempts = 0;
        syncAll();
        ensureEntryChallenge();
    }

    /**
     * Triggers a realistic single press sequence compatible with both native <a> tabs
     * and react-native-web Pressable components on X.com.
     * @param {Element} el
     */
    function triggerTabClick(el) {
        if (!el) return;
        if (typeof el.dispatchEvent === 'function') {
            if (typeof PointerEvent === 'function') {
                el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
            }
            if (typeof MouseEvent === 'function') {
                el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
            }
            if (typeof PointerEvent === 'function') {
                el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
            }
            if (typeof MouseEvent === 'function') {
                el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
            }
        }
        if (typeof el.click === 'function') {
            el.click();
        } else if (typeof MouseEvent === 'function' && typeof el.dispatchEvent === 'function') {
            el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        }
    }

    /**
     * Hides the algorithmic "For you" tab and switches to "Following" on /home.
     * Works across [role="tablist"], [data-testid="primaryColumn"], and [data-testid="ScrollSnap-List"].
     */
    function enforceFollowingTab() {
        const path = getNormalizedPath();
        if (path !== '/home' && path !== '/') {
            return;
        }

        const candidateSet = new Set();
        const roleTabs = document.querySelectorAll(
            '[data-testid="primaryColumn"] [role="tab"], [role="tablist"] [role="tab"]'
        );
        for (const t of roleTabs) {
            candidateSet.add(t);
        }
        if (candidateSet.size === 0) {
            const containers = document.querySelectorAll(
                '[role="tablist"], [data-testid="ScrollSnap-List"]'
            );
            for (const container of containers) {
                const fallbackTabs = container.querySelectorAll('[role="tab"], a, button, [tabindex="0"]');
                for (const t of fallbackTabs) {
                    candidateSet.add(t);
                }
            }
        }

        let followingTab = null;
        let forYouSelected = false;

        for (const tab of candidateSet) {
            if (tab.querySelector && tab.querySelector('[role="tab"]')) {
                continue;
            }
            const label = (tab.textContent || tab.getAttribute('aria-label') || '').trim();
            if (!label || label.length > 40) {
                continue;
            }
            if (logic.isForYouTabLabel(label)) {
                const wrapper =
                    tab.closest('[role="presentation"]') ||
                    tab.closest('[data-testid="ScrollSnap-List"] > *') ||
                    tab;
                markHidden(wrapper);
                if (tab.getAttribute('aria-selected') === 'true') {
                    forYouSelected = true;
                }
            } else if (logic.isFollowingTabLabel(label)) {
                followingTab = tab;
            }
        }

        let needsRetry = false;
        if (followingTab) {
            const isFollowingSelected = followingTab.getAttribute('aria-selected') === 'true';
            if (isFollowingSelected && !forYouSelected) {
                followingClickAttempts = 0;
            } else {
                needsRetry = true;
                const now = Date.now();
                if (now - lastFollowingClickAt >= 260 && followingClickAttempts < 20) {
                    lastFollowingClickAt = now;
                    followingClickAttempts += 1;
                    triggerTabClick(followingTab);
                }
            }
        }

        if (needsRetry && followingClickAttempts < 20 && !followingRetryTimer) {
            followingRetryTimer = setTimeout(() => {
                followingRetryTimer = null;
                enforceFollowingTab();
            }, 280);
        } else if (!needsRetry && followingRetryTimer) {
            clearTimeout(followingRetryTimer);
            followingRetryTimer = null;
        }
    }

    /**
     * Hides distraction widgets in the right sidebar while keeping the Search box intact.
     */
    function cleanSidebar() {
        const sidebar = document.querySelector('[data-testid="sidebarColumn"]');
        if (!sidebar) {
            return;
        }

        const blocks = sidebar.querySelectorAll('section, aside');
        for (const block of blocks) {
            if (processedSidebarBlocks.has(block)) {
                continue;
            }
            if (
                block.querySelector(
                    '[data-testid="SearchBox_Search_Input"], form[role="search"], form, input, [role="search"], [data-testid="searchFilters"]'
                )
            ) {
                continue;
            }
            processedSidebarBlocks.add(block);
            markHidden(block);
        }
    }

    /**
     * DOM fallback on /home to hide Reposts or Promoted tweets that slip past GraphQL filtering.
     */
    function cleanHomeTimelineDom() {
        const path = getNormalizedPath();
        if (path !== '/home' && path !== '/') {
            return;
        }

        const tweets = document.querySelectorAll('article[data-testid="tweet"]');
        for (const tweet of tweets) {
            if (processedTweets.has(tweet)) {
                continue;
            }
            processedTweets.add(tweet);

            const cell = tweet.closest('[data-testid="cellInnerDiv"]') || tweet;
            const socialCtx = tweet.querySelector('[data-testid="socialContext"]');
            if (socialCtx && logic.isRepostContextLabel(socialCtx.textContent || '')) {
                markHidden(cell);
                continue;
            }

            if (tweet.querySelector('[data-testid="placementTracking"]')) {
                markHidden(cell);
            }
        }
    }

    /**
     * Returns true for in-place "Show more" expander buttons (excludes anchor navigation links).
     * @param {Element | null} el
     * @returns {boolean}
     */
    function isInPlaceShowMoreButton(el) {
        if (!el) return false;
        if (el.tagName === 'A' || (typeof el.hasAttribute === 'function' && el.hasAttribute('href'))) {
            return false;
        }
        if (typeof el.closest === 'function' && el.closest('a[href]')) {
            return false;
        }
        return true;
    }

    /**
     * Automatically expands truncated long tweets in-place across X feeds and threads.
     */
    function expandTruncatedTweets() {
        const buttons = document.querySelectorAll('[data-testid="tweet-text-show-more-link"]');
        for (const btn of buttons) {
            if (clickedShowMoreButtons.has(btn) || !isInPlaceShowMoreButton(btn)) {
                continue;
            }
            clickedShowMoreButtons.add(btn);
            if (typeof btn.click === 'function') {
                btn.click();
            } else if (typeof MouseEvent === 'function' && typeof btn.dispatchEvent === 'function') {
                btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            }
        }
    }

    /**
     * Hides distracting Trends/For-you sections if user visits /explore directly.
     */
    function cleanExplore() {
        if (!getNormalizedPath().startsWith('/explore')) {
            return;
        }
        const trends = document.querySelectorAll(
            '[data-testid="trend"], [aria-label*="Timeline: Explore" i]'
        );
        for (const el of trends) {
            markHidden(el.closest('[data-testid="cellInnerDiv"]') || el);
        }
    }

    function syncAll() {
        if (!focusEnabled) {
            return;
        }
        if (window.location.href !== lastHref) {
            lastHref = window.location.href;
            followingClickAttempts = 0;
        }
        ensureEntryChallenge();
        if (isChallengeOpen) {
            return;
        }
        enforceFollowingTab();
        cleanSidebar();
        cleanHomeTimelineDom();
        expandTruncatedTweets();
        cleanExplore();
    }

    const scheduleSync = shared
        ? shared.createRafScheduler(syncAll)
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

    const onMutations = (mutations) => {
        if (window.location.href !== lastHref) {
            syncAll();
            return;
        }
        if (Array.isArray(mutations) && mutations.length > 0 && challengeUI?.OVERLAY_HOST_ID) {
            const onlyOwnOverlay = mutations.every((m) => {
                const t = m?.target;
                return t && (t.id === challengeUI.OVERLAY_HOST_ID || t.closest?.(`#${challengeUI.OVERLAY_HOST_ID}`));
            });
            if (onlyOwnOverlay) {
                return;
            }
        }
        scheduleSync();
    };

    if (shared) {
        shared.observeDocumentMutations(onMutations);
    } else if (typeof MutationObserver !== 'undefined') {
        const target = document.documentElement || document.body;
        if (target) {
            new MutationObserver(onMutations).observe(target, { childList: true, subtree: true });
        }
    }

    window.addEventListener('popstate', syncAll, true);
    window.addEventListener(
        'scroll',
        () => {
            if (!scrollCheckTimer && focusEnabled && isTabUnlocked && !isChallengeOpen) {
                scrollCheckTimer = setTimeout(checkScrollLimit, 250);
            }
        },
        { passive: true }
    );

    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
        chrome.storage.sync.get({ focusX: true, challengeDifficulty: 'default' }, (items) => {
            settingsLoaded = true;
            challengeDifficulty = items?.challengeDifficulty === 'cursed' ? 'cursed' : 'default';
            applyFocusState(items?.focusX !== false);
        });
        chrome.storage.onChanged?.addListener?.((changes, areaName) => {
            if (areaName && areaName !== 'sync') {
                return;
            }
            if (changes && Object.prototype.hasOwnProperty.call(changes, 'challengeDifficulty')) {
                const nextDiff =
                    changes.challengeDifficulty.newValue === 'cursed' ? 'cursed' : 'default';
                if (nextDiff !== challengeDifficulty) {
                    challengeDifficulty = nextDiff;
                    // If entry gate is currently open, reload it live with the newly selected difficulty.
                    if (focusEnabled && isChallengeOpen && !isTabUnlocked && challengeUI) {
                        challengeUI.closeActiveChallenge?.();
                        isChallengeOpen = false;
                        ensureEntryChallenge(true);
                    }
                }
            }
            if (changes && Object.prototype.hasOwnProperty.call(changes, 'focusX')) {
                applyFocusState(changes.focusX.newValue !== false);
            }
        });
    } else if (challengeUI) {
        const bootGate = () => ensureEntryChallenge();
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', bootGate);
        } else {
            bootGate();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', syncAll);
    } else {
        syncAll();
    }
    window.addEventListener('load', syncAll);
})();
