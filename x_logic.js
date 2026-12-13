/**
 * Pure, DOM-independent filtering and GraphQL payload logic for X.com (Twitter).
 * Exposed as `globalThis.XTFLogic` in browsers and via `module.exports` in Node.js.
 */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.XTFLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const TARGET_GRAPHQL_OPERATIONS = [
        'HomeTimeline',
        'HomeLatestTimeline',
        'TweetDetail',
        'SearchTimeline',
        'ListLatestTweetsTimeline'
    ];

    const ADULT_DOMAIN_RE =
        /(onlyfans\.com|fansly\.com|loyalfans\.com|justfor\.fans|manyvids\.com|fancentro\.com|chaturbate\.com|stripchat\.com|pornhub\.com|xvideos\.com)/i;

    const ADULT_TEXT_RE =
        /(onlyfans|fansly|\bnsfw\b|\b18\+\b|spicy\s*(content|page|link)|vip\s*page|link\s*in\s*bio|links?\s*in\s*bio|check\s*my\s*bio|ссылка\s*в\s*(профиле|био)|только\s*18\+|🔞|🍑|💦)/i;

    const MIN_ACCOUNT_AGE_DAYS = 45;
    const LOW_ACTIVITY_MAX_POSTS = 25;
    const LOW_ACTIVITY_MAX_FOLLOWERS = 100;
    const WARMUP_MIN_FOLLOWERS = 300;
    const WARMUP_MAX_POSTS = 35;

    /**
     * Checks if a fetch URL corresponds to one of the supported X GraphQL timeline endpoints.
     * @param {string} url
     * @returns {string | null} matched operation name or null
     */
    function getGraphqlOperation(url) {
        if (!url || typeof url !== 'string' || !url.includes('/i/api/graphql/')) {
            return null;
        }
        for (const op of TARGET_GRAPHQL_OPERATIONS) {
            if (url.includes('/' + op)) {
                return op;
            }
        }
        return null;
    }

    /**
     * Computes account age in days from Twitter's legacy created_at string.
     * @param {string} createdAt
     * @param {number} [nowMs=Date.now()]
     * @returns {number}
     */
    function getAccountAgeDays(createdAt, nowMs = Date.now()) {
        if (!createdAt || typeof createdAt !== 'string') {
            return Infinity;
        }
        const parsed = Date.parse(createdAt);
        if (!Number.isFinite(parsed)) {
            return Infinity;
        }
        return Math.max(0, (nowMs - parsed) / (1000 * 60 * 60 * 24));
    }

    /**
     * Unwraps tweet_results.result (handling TweetWithVisibilityResults wrapper).
     * @param {any} rawResult
     * @returns {any | null}
     */
    function unwrapTweetResult(rawResult) {
        if (!rawResult || typeof rawResult !== 'object') {
            return null;
        }
        if (rawResult.__typename === 'TweetWithVisibilityResults' && rawResult.tweet) {
            return rawResult.tweet;
        }
        if (rawResult.__typename === 'TweetTombstone') {
            return null;
        }
        return rawResult;
    }

    /**
     * Extracts expanded URLs from user/tweet entities.
     * @param {any} entities
     * @returns {string[]}
     */
    function collectExpandedUrls(entities) {
        if (!entities || typeof entities !== 'object') {
            return [];
        }
        const urls = [];
        const groups = [entities.urls, entities.url?.urls, entities.description?.urls];
        for (const list of groups) {
            if (!Array.isArray(list)) continue;
            for (const item of list) {
                if (item?.expanded_url) urls.push(item.expanded_url);
                if (item?.display_url) urls.push(item.display_url);
            }
        }
        return urls;
    }

    /**
     * Extracts user core/legacy profile data safely across GraphQL schema variations.
     * @param {any} tweet
     * @returns {any | null}
     */
    function extractUser(tweet) {
        const rawUser = tweet?.core?.user_results?.result;
        if (!rawUser || typeof rawUser !== 'object') {
            return null;
        }
        const legacy = rawUser.legacy || {};
        const core = rawUser.core || {};
        return {
            following: Boolean(legacy.following || rawUser.relationship_perspectives?.following),
            isBlueVerified: Boolean(rawUser.is_blue_verified),
            followersCount: typeof legacy.followers_count === 'number' ? legacy.followers_count : null,
            statusesCount: typeof legacy.statuses_count === 'number' ? legacy.statuses_count : null,
            createdAt: legacy.created_at || core.created_at || '',
            description: legacy.description || '',
            urls: collectExpandedUrls(legacy.entities)
        };
    }

    /**
     * Evaluates whether a single tweet object should be filtered out for a given operation.
     * Always preserves accounts the user explicitly follows (unless it is a pure repost in Following feed).
     * @param {any} rawTweetResult
     * @param {string} operation
     * @param {number} [nowMs=Date.now()]
     * @returns {{ drop: boolean, reason: string }}
     */
    function evaluateTweet(rawTweetResult, operation, nowMs = Date.now()) {
        const tweet = unwrapTweetResult(rawTweetResult);
        if (!tweet) {
            return { drop: false, reason: '' };
        }

        const legacy = tweet.legacy || {};

        // 1. Strip pure Retweets/Reposts in Home feeds (keep Quote Tweets)
        const isRepost = Boolean(legacy.retweeted_status_result || tweet.retweeted_status_result);
        if (isRepost && (operation === 'HomeLatestTimeline' || operation === 'HomeTimeline')) {
            return { drop: true, reason: 'repost' };
        }

        const user = extractUser(tweet);
        if (user && user.following) {
            return { drop: false, reason: '' };
        }

        // 2. Strip recommended non-followed tweets injected into Home feeds
        if (operation === 'HomeLatestTimeline' || operation === 'HomeTimeline') {
            if (user && !user.following) {
                return { drop: true, reason: 'non_followed_home' };
            }
        }

        // 3. Strip NSFW-flagged tweets from non-followed accounts
        if (legacy.possibly_sensitive === true) {
            return { drop: true, reason: 'nsfw_flag' };
        }

        if (!user) {
            return { drop: false, reason: '' };
        }

        // 4. Newly created or near-empty accounts
        const ageDays = getAccountAgeDays(user.createdAt, nowMs);
        if (ageDays < MIN_ACCOUNT_AGE_DAYS) {
            return { drop: true, reason: 'new_account' };
        }

        if (
            user.statusesCount !== null &&
            user.followersCount !== null &&
            user.statusesCount < LOW_ACTIVITY_MAX_POSTS &&
            user.followersCount < LOW_ACTIVITY_MAX_FOLLOWERS
        ) {
            return { drop: true, reason: 'low_activity_account' };
        }

        // 5. Warmed-up bot fingerprint (e.g. 2-3k followers with ~10 posts)
        if (
            user.followersCount !== null &&
            user.statusesCount !== null &&
            user.followersCount >= WARMUP_MIN_FOLLOWERS &&
            user.statusesCount <= WARMUP_MAX_POSTS
        ) {
            return { drop: true, reason: 'warmup_bot_ratio' };
        }

        // 6. Adult/promo domain or bio/tweet spam patterns
        const bioAndText = [user.description, legacy.full_text || '', ...user.urls].join(' ');
        if (ADULT_DOMAIN_RE.test(bioAndText) || ADULT_TEXT_RE.test(bioAndText)) {
            return { drop: true, reason: 'adult_spam' };
        }

        return { drop: false, reason: '' };
    }

    /**
     * Filters an array of timeline module items (used in conversation threads and moduleItems).
     * @param {Array} items
     * @param {string} operation
     * @param {number} nowMs
     * @returns {Array}
     */
    function filterModuleItems(items, operation, nowMs) {
        return items.filter((sub) => {
            const subItem = sub?.item?.itemContent;
            if (!subItem) return true;
            if (subItem.promotedMetadata) return false;
            if (subItem.tweet_results?.result) {
                return !evaluateTweet(subItem.tweet_results.result, operation, nowMs).drop;
            }
            return true;
        });
    }

    /**
     * Checks whether a GraphQL timeline entry should be removed (ads, non-followed bots/NSFW, reposts).
     * @param {any} entry
     * @param {string} operation
     * @param {number} [nowMs=Date.now()]
     * @returns {boolean}
     */
    function shouldDropTimelineEntry(entry, operation, nowMs = Date.now()) {
        if (!entry || typeof entry !== 'object') {
            return false;
        }

        const entryId = typeof entry.entryId === 'string' ? entry.entryId : '';
        if (entryId.startsWith('promoted-tweet-') || entryId.startsWith('who-to-follow-')) {
            return true;
        }

        const content = entry.content;
        if (!content || typeof content !== 'object') {
            return false;
        }

        // Keep pagination cursors intact
        if (content.entryType === 'TimelineTimelineCursor' || content.cursorType) {
            return false;
        }

        const itemContent = content.itemContent;
        if (itemContent) {
            if (itemContent.promotedMetadata) {
                return true;
            }
            // In TweetDetail, never drop the focal tweet the user explicitly opened
            if (operation === 'TweetDetail' && entryId.startsWith('tweet-')) {
                return false;
            }
            if (itemContent.tweet_results?.result) {
                return evaluateTweet(itemContent.tweet_results.result, operation, nowMs).drop;
            }
        }

        // Conversation / reply thread modules (filter individual spam items inside module)
        if (Array.isArray(content.items)) {
            content.items = filterModuleItems(content.items, operation, nowMs);
            const hasRemainingTweet = content.items.some(
                (sub) => sub?.item?.itemContent?.tweet_results?.result
            );
            return !hasRemainingTweet;
        }

        return false;
    }

    /**
     * Recursively finds and filters timeline instruction entry arrays inside a GraphQL JSON response.
     * Mutates `data` in place and returns total dropped count.
     * @param {any} data
     * @param {string} operation
     * @param {number} [nowMs=Date.now()]
     * @returns {number}
     */
    function filterGraphqlPayload(data, operation, nowMs = Date.now()) {
        if (!data || typeof data !== 'object') {
            return 0;
        }

        let dropped = 0;

        const visit = (node) => {
            if (!node || typeof node !== 'object') {
                return;
            }
            if (Array.isArray(node.instructions)) {
                for (const inst of node.instructions) {
                    if (Array.isArray(inst.entries)) {
                        const before = inst.entries.length;
                        inst.entries = inst.entries.filter(
                            (entry) => !shouldDropTimelineEntry(entry, operation, nowMs)
                        );
                        dropped += before - inst.entries.length;
                    }
                    if (Array.isArray(inst.moduleItems)) {
                        const before = inst.moduleItems.length;
                        inst.moduleItems = filterModuleItems(inst.moduleItems, operation, nowMs);
                        dropped += before - inst.moduleItems.length;
                    }
                }
            }
            for (const value of Object.values(node)) {
                if (value && typeof value === 'object') {
                    visit(value);
                }
            }
        };

        visit(data);
        return dropped;
    }

    /**
     * Checks if a tab label corresponds to the algorithmic "For you" feed.
     * @param {string} text
     * @returns {boolean}
     */
    function isForYouTabLabel(text) {
        if (!text || typeof text !== 'string') return false;
        const normalized = text.replace(/\s+/g, ' ').trim().toLowerCase();
        return (
            normalized === 'for you' ||
            normalized === 'для вас' ||
            normalized === 'рекомендации' ||
            normalized.startsWith('for you ') ||
            normalized.startsWith('для вас ')
        );
    }

    /**
     * Checks if a tab label corresponds to the chronological "Following" feed.
     * @param {string} text
     * @returns {boolean}
     */
    function isFollowingTabLabel(text) {
        if (!text || typeof text !== 'string') return false;
        const normalized = text.replace(/\s+/g, ' ').trim().toLowerCase();
        return (
            normalized === 'following' ||
            normalized === 'подписки' ||
            normalized === 'читаемые' ||
            normalized.startsWith('following ') ||
            normalized.startsWith('подписки ')
        );
    }

    /**
     * Checks if a socialContext string indicates a Repost/Retweet.
     * @param {string} text
     * @returns {boolean}
     */
    function isRepostContextLabel(text) {
        if (!text || typeof text !== 'string') return false;
        const normalized = text.trim().toLowerCase();
        return (
            normalized.includes('reposted') ||
            normalized.includes('retweeted') ||
            normalized.includes('репостнул') ||
            normalized.includes('ретвитнул')
        );
    }

    return {
        TARGET_GRAPHQL_OPERATIONS,
        getGraphqlOperation,
        getAccountAgeDays,
        unwrapTweetResult,
        extractUser,
        evaluateTweet,
        shouldDropTimelineEntry,
        filterGraphqlPayload,
        isForYouTabLabel,
        isFollowingTabLabel,
        isRepostContextLabel
    };
});
