// Runs in YouTube MAIN world to trigger native SPA transitions without full page reloads.
(function () {
    'use strict';

    window.addEventListener('ytf-spa-navigate', function (event) {
        if (!event || typeof event.detail !== 'string') {
            return;
        }

        let payload;
        try {
            payload = JSON.parse(event.detail);
        } catch {
            return;
        }

        if (!payload || !payload.url) {
            return;
        }

        const app = document.querySelector('ytd-app');
        if (!app) {
            window.location.assign(payload.url);
            return;
        }

        let endpoint = null;
        if (payload.videoId) {
            const watchEndpoint = { videoId: payload.videoId };
            if (payload.playlistId) {
                watchEndpoint.playlistId = payload.playlistId;
            }
            if (typeof payload.index === 'number' && payload.index >= 0) {
                watchEndpoint.index = payload.index;
            }
            endpoint = {
                commandMetadata: {
                    webCommandMetadata: {
                        url: payload.url,
                        webPageType: 'WEB_PAGE_TYPE_WATCH',
                        rootVe: 3832
                    }
                },
                watchEndpoint
            };
        } else if (payload.browseId) {
            endpoint = {
                commandMetadata: {
                    webCommandMetadata: {
                        url: payload.url,
                        webPageType: 'WEB_PAGE_TYPE_BROWSE',
                        rootVe: 3832
                    }
                },
                browseEndpoint: {
                    browseId: payload.browseId
                }
            };
        }

        if (!endpoint) {
            window.location.assign(payload.url);
            return;
        }

        if (typeof app.resolveCommand === 'function') {
            try {
                app.resolveCommand(endpoint);
                return;
            } catch {
                // Fall back to yt-navigate event if resolveCommand signature differs
            }
        }

        app.dispatchEvent(
            new CustomEvent('yt-navigate', {
                bubbles: true,
                cancelable: true,
                detail: { endpoint }
            })
        );
    });
})();
