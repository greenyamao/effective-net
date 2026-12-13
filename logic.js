/**
 * Pure, DOM-independent helper logic for YouTube Focus Extension.
 * Exposed as `globalThis.YTFLogic` in browsers and via `module.exports` in Node.js.
 */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.YTFLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const BLOCKED_FEED_PATHS = new Set([
        '/feed/subscriptions',
        '/feed/explore',
        '/feed/trending',
        '/feed/channels',
        '/feed/history',
        '/gaming',
        '/podcasts',
        '/news',
        '/courses',
        '/playables'
    ]);

    const PLAYLIST_FEED_PATHS = new Set([
        '/feed/playlists',
        '/feed/library',
        '/feed/you'
    ]);

    /**
     * Parses a URL string or partial path against https://www.youtube.com.
     * @param {string} urlLike
     * @returns {URL | null}
     */
    function parseYouTubeUrl(urlLike) {
        if (!urlLike || typeof urlLike !== 'string') {
            return null;
        }
        try {
            return new URL(urlLike, 'https://www.youtube.com');
        } catch {
            return null;
        }
    }

    /**
     * Normalizes pathname by trimming trailing slashes (except root '/').
     * @param {string} pathname
     * @returns {string}
     */
    function normalizePathname(pathname) {
        if (typeof globalThis !== 'undefined' && globalThis.YTFShared) {
            return globalThis.YTFShared.normalizePathname(pathname);
        }
        if (!pathname || pathname === '/') {
            return '/';
        }
        const trimmed = pathname.replace(/\/+$/, '');
        return trimmed || '/';
    }

    /**
     * Classifies a YouTube URL into a high-level route category.
     * @param {string} urlLike
     * @returns {'home' | 'watch' | 'results' | 'playlist' | 'playlists_feed' | 'blocked_feed' | 'shorts' | 'channel' | 'other'}
     */
    function classifyRoute(urlLike) {
        const parsed = parseYouTubeUrl(urlLike);
        if (!parsed) {
            return 'other';
        }

        const path = normalizePathname(parsed.pathname);

        if (path === '/' || path === '/index.html') {
            return 'home';
        }
        if (path === '/watch') {
            return 'watch';
        }
        if (path === '/results') {
            return 'results';
        }
        if (path === '/playlist') {
            return 'playlist';
        }
        if (path === '/shorts' || path.startsWith('/shorts/')) {
            return 'shorts';
        }
        if (PLAYLIST_FEED_PATHS.has(path)) {
            return 'playlists_feed';
        }
        if (BLOCKED_FEED_PATHS.has(path) || path.startsWith('/feed/trending')) {
            return 'blocked_feed';
        }
        if (
            path.startsWith('/@') ||
            path.startsWith('/channel/') ||
            path.startsWith('/c/') ||
            path.startsWith('/user/')
        ) {
            return 'channel';
        }
        return 'other';
    }

    /**
     * Extracts the video ID from a /shorts/<id> URL and returns the equivalent /watch?v=<id> path+query.
     * Returns null if the URL is not a direct Shorts video URL.
     * @param {string} urlLike
     * @returns {string | null}
     */
    function getShortsRedirectUrl(urlLike) {
        const parsed = parseYouTubeUrl(urlLike);
        if (!parsed) {
            return null;
        }

        const path = normalizePathname(parsed.pathname);
        if (path === '/shorts') {
            return '/';
        }
        if (!path.startsWith('/shorts/')) {
            return null;
        }

        const segments = path.slice('/shorts/'.length).split('/').filter(Boolean);
        const videoId = segments[0];
        if (!videoId) {
            return '/';
        }

        const targetParams = new URLSearchParams();
        targetParams.set('v', videoId);

        // Preserve useful playback parameters (e.g. timestamp t= or list=)
        for (const [key, value] of parsed.searchParams.entries()) {
            if (key !== 'v' && key !== 'feature') {
                targetParams.set(key, value);
            }
        }

        return '/watch?' + targetParams.toString();
    }

    /**
     * Checks whether a URL points to an auto-generated YouTube Mix (list=RD...).
     * @param {string} href
     * @returns {boolean}
     */
    function isMixPlaylistUrl(href) {
        const parsed = parseYouTubeUrl(href);
        if (!parsed) {
            return false;
        }
        const listId = parsed.searchParams.get('list');
        if (!listId) {
            return false;
        }
        return /^RD/i.test(listId);
    }

    /**
     * Checks whether a /watch URL contains a non-empty list= playlist parameter.
     * @param {string} urlLike
     * @returns {boolean}
     */
    function hasWatchPlaylistParam(urlLike) {
        const parsed = parseYouTubeUrl(urlLike);
        if (!parsed) {
            return false;
        }
        if (normalizePathname(parsed.pathname) !== '/watch') {
            return false;
        }
        const listId = parsed.searchParams.get('list');
        return Boolean(listId && listId.trim().length > 0);
    }

    /**
     * Determines if a search chip or navigation label specifically targets Shorts.
     * @param {string} label
     * @returns {boolean}
     */
    function isShortsLabel(label) {
        if (!label || typeof label !== 'string') {
            return false;
        }
        return label.trim().toLowerCase() === 'shorts';
    }

    /**
     * Determines if a topbar button label corresponds to the "Create" / upload action
     * (covering English and Russian UI locales).
     * @param {string} label
     * @returns {boolean}
     */
    function isCreateButtonLabel(label) {
        if (!label || typeof label !== 'string') {
            return false;
        }
        const normalized = label.trim().toLowerCase();
        return (
            normalized === 'create' ||
            normalized === 'создать' ||
            normalized.startsWith('create ') ||
            normalized.startsWith('создать ')
        );
    }

    /**
     * Determines if a button/control inside the search box is clutter
     * (voice search, clear text X, or on-screen keyboard) rather than the search submit button.
     * @param {string} label
     * @returns {boolean}
     */
    function isSearchClutterLabel(label) {
        if (!label || typeof label !== 'string') {
            return false;
        }
        const normalized = label.trim().toLowerCase();
        return (
            normalized.includes('очистить') ||
            normalized.includes('clear') ||
            normalized.includes('удалить') ||
            normalized.includes('клавиатур') ||
            normalized.includes('keyboard') ||
            normalized.includes('инструменты ввода') ||
            normalized.includes('input tools') ||
            normalized.includes('голосов') ||
            normalized.includes('voice')
        );
    }

    /**
     * Determines if an action button in ytd-watch-metadata #actions should be hidden
     * (Download and More-actions overflow menu), preserving Like/Dislike, Share, and Save.
     * @param {string} label
     * @returns {boolean}
     */
    function isWatchActionClutterLabel(label) {
        if (!label || typeof label !== 'string') {
            return false;
        }
        const normalized = label.trim().toLowerCase();
        return (
            normalized === 'ещё' ||
            normalized === 'more actions' ||
            normalized.includes('другие действия') ||
            normalized.includes('скачать') ||
            normalized.includes('download')
        );
    }

    /**
     * Determines if a structured description heading corresponds to hidden metadata/details blocks.
     * @param {string} text
     * @returns {boolean}
     */
    function isDescriptionClutterHeading(text) {
        if (!text || typeof text !== 'string') {
            return false;
        }
        const normalized = text.trim().toLowerCase();
        return (
            normalized.includes('сведения о видео') ||
            normalized.includes('video details') ||
            normalized === 'о канале' ||
            normalized === 'about'
        );
    }

    /**
     * Determines if a button inside a comment corresponds to YouTube's native "Translate" action.
     * @param {string} label
     * @returns {boolean}
     */
    function isCommentTranslateLabel(label) {
        if (!label || typeof label !== 'string') {
            return false;
        }
        const normalized = label.trim().toLowerCase();
        return (
            normalized.startsWith('перевести на ') ||
            normalized.startsWith('translate to ') ||
            normalized === 'показать оригинал' ||
            normalized === 'see original'
        );
    }

    /**
     * Parses YouTube playlist index header text (e.g. "1 / 220" or "1 видео из 220").
     * @param {string} text
     * @returns {{ currentIndex: number, totalCount: number } | null}
     */
    function parsePlaylistHeaderCounts(text) {
        if (!text || typeof text !== 'string') {
            return null;
        }
        const cleaned = text.replace(/\u00a0/g, ' ').trim();
        const slashMatch = cleaned.match(/(\d+)\s*\/\s*(\d+)/);
        if (slashMatch) {
            return {
                currentIndex: Number(slashMatch[1]),
                totalCount: Number(slashMatch[2])
            };
        }
        const nums = cleaned.match(/\d+/g);
        if (nums && nums.length >= 2) {
            return {
                currentIndex: Number(nums[0]),
                totalCount: Number(nums[nums.length - 1])
            };
        }
        return null;
    }

    /**
     * Checks whether a playlist panel header index string is in YouTube's broken/uninitialized state (e.g. "NaN / NaN").
     * @param {string} text
     * @returns {boolean}
     */
    function isPlaylistHeaderBroken(text) {
        if (!text || typeof text !== 'string') {
            return false;
        }
        return /\bNaN\b/i.test(text);
    }

    /**
     * Extracts a balanced JSON object starting at the first '{' after a given marker.
     * @param {string} source
     * @param {string[]} markers
     * @returns {any | null}
     */
    function extractJsonAfterMarker(source, markers) {
        if (!source || typeof source !== 'string') {
            return null;
        }
        let startIdx = -1;
        for (const marker of markers) {
            const idx = source.indexOf(marker);
            if (idx !== -1) {
                const braceIdx = source.indexOf('{', idx + marker.length);
                if (braceIdx !== -1) {
                    startIdx = braceIdx;
                    break;
                }
            }
        }
        if (startIdx === -1) {
            return null;
        }

        let depth = 0;
        let inString = false;
        let escaped = false;
        for (let i = startIdx; i < source.length; i++) {
            const ch = source[i];
            if (inString) {
                if (escaped) {
                    escaped = false;
                } else if (ch === '\\') {
                    escaped = true;
                } else if (ch === '"') {
                    inString = false;
                }
                continue;
            }
            if (ch === '"') {
                inString = true;
            } else if (ch === '{') {
                depth++;
            } else if (ch === '}') {
                depth--;
                if (depth === 0) {
                    try {
                        return JSON.parse(source.slice(startIdx, i + 1));
                    } catch {
                        return null;
                    }
                }
            }
        }
        return null;
    }

    /**
     * Extracts ytInitialData and InnerTube config fields from a /playlist HTML response.
     * @param {string} html
     * @returns {{ initialData: any | null, apiKey: string, clientVersion: string, hl: string, gl: string, sessionIndex: string }}
     */
    function parsePlaylistPageHtml(html) {
        const initialData = extractJsonAfterMarker(html, [
            'var ytInitialData = ',
            'window["ytInitialData"] = ',
            'ytInitialData = '
        ]);

        const apiKeyMatch = html && html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
        const clientVersionMatch = html && html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
        const visitorDataMatch = html && html.match(/"VISITOR_DATA":"([^"]+)"/);
        const hlMatch = html && html.match(/"HL":"([^"]+)"/);
        const glMatch = html && html.match(/"GL":"([^"]+)"/);
        const sessionMatch = html && html.match(/"SESSION_INDEX":"([^"]+)"/);

        return {
            initialData,
            apiKey: apiKeyMatch ? apiKeyMatch[1] : '',
            clientVersion: clientVersionMatch ? clientVersionMatch[1] : '2.20251110.01.00',
            visitorData: visitorDataMatch ? visitorDataMatch[1] : '',
            hl: hlMatch ? hlMatch[1] : 'ru',
            gl: glMatch ? glMatch[1] : 'RU',
            sessionIndex: sessionMatch ? sessionMatch[1] : '0'
        };
    }

    /**
     * Parses a YouTube InnerTube playlist browse / continuation payload into video items + next token.
     * @param {any} data
     * @param {number} [startIndex=1]
     * @returns {{ videos: Array<{ videoId: string, title: string, author: string, index: number, thumbnail: string }>, continuationToken: string | null }}
     */
    function parsePlaylistBrowsePayload(data, startIndex = 1) {
        if (!data || typeof data !== 'object') {
            return { videos: [], continuationToken: null };
        }

        let contents = [];

        if (data.contents && data.contents.twoColumnBrowseResultsRenderer) {
            const tabs = data.contents.twoColumnBrowseResultsRenderer.tabs || [];
            for (const tab of tabs) {
                const sectionContents = tab?.tabRenderer?.content?.sectionListRenderer?.contents || [];
                for (const section of sectionContents) {
                    const itemContents = section?.itemSectionRenderer?.contents || [];
                    for (const entry of itemContents) {
                        if (entry?.playlistVideoListRenderer?.contents) {
                            contents = entry.playlistVideoListRenderer.contents;
                            break;
                        }
                    }
                    if (contents.length) break;
                }
                if (contents.length) break;
            }
        } else if (Array.isArray(data.onResponseReceivedActions)) {
            for (const action of data.onResponseReceivedActions) {
                const items = action?.appendContinuationItemsAction?.continuationItems;
                if (Array.isArray(items)) {
                    contents = items;
                    break;
                }
            }
        }

        const videos = [];
        let continuationToken = null;
        let fallbackIndex = startIndex;

        for (const item of contents) {
            if (item && item.playlistVideoRenderer) {
                const v = item.playlistVideoRenderer;
                const title =
                    (v.title && Array.isArray(v.title.runs)
                        ? v.title.runs.map((r) => r.text).join('')
                        : v.title?.simpleText) || '';
                if (!v.videoId && !title) {
                    continue;
                }
                const author =
                    (v.shortBylineText && Array.isArray(v.shortBylineText.runs)
                        ? v.shortBylineText.runs.map((r) => r.text).join('')
                        : v.longBylineText && Array.isArray(v.longBylineText.runs)
                          ? v.longBylineText.runs.map((r) => r.text).join('')
                          : '') || '';
                const parsedIndex = Number(v.index?.simpleText);
                const index = Number.isFinite(parsedIndex) && parsedIndex > 0 ? parsedIndex : fallbackIndex;
                fallbackIndex = index + 1;

                const thumbs = v.thumbnail?.thumbnails;
                const thumbnail =
                    (Array.isArray(thumbs) && thumbs.length > 0 && thumbs[0].url) ||
                    (v.videoId ? `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg` : '');

                videos.push({
                    videoId: v.videoId || '',
                    unavailable: v.isPlayable === false || !v.videoId,
                    title,
                    author,
                    index,
                    thumbnail
                });
            } else if (item && item.continuationItemRenderer) {
                const renderer = item.continuationItemRenderer;
                continuationToken =
                    renderer?.continuationEndpoint?.continuationCommand?.token ||
                    renderer?.button?.buttonRenderer?.command?.continuationCommand?.token ||
                    continuationToken;
            }
        }

        return { videos, continuationToken };
    }

    /**
     * Reads a named cookie from a document.cookie string.
     * @param {string} cookieHeader
     * @param {string} name
     * @returns {string}
     */
    function getCookieValue(cookieHeader, name) {
        if (!cookieHeader || typeof cookieHeader !== 'string' || !name) {
            return '';
        }
        const prefix = name + '=';
        for (const part of cookieHeader.split(';')) {
            const trimmed = part.trim();
            if (trimmed.startsWith(prefix)) {
                return trimmed.slice(prefix.length);
            }
        }
        return '';
    }

    return {
        BLOCKED_FEED_PATHS,
        PLAYLIST_FEED_PATHS,
        parseYouTubeUrl,
        normalizePathname,
        classifyRoute,
        getShortsRedirectUrl,
        isMixPlaylistUrl,
        hasWatchPlaylistParam,
        isShortsLabel,
        isCreateButtonLabel,
        isSearchClutterLabel,
        isWatchActionClutterLabel,
        isDescriptionClutterHeading,
        isCommentTranslateLabel,
        parsePlaylistHeaderCounts,
        isPlaylistHeaderBroken,
        extractJsonAfterMarker,
        parsePlaylistPageHtml,
        parsePlaylistBrowsePayload,
        getCookieValue
    };
});
