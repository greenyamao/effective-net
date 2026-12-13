// Runs in X.com MAIN world to filter GraphQL timeline payloads before React renders them.
(function () {
    'use strict';

    const logic = globalThis.XTFLogic;
    if (!logic || typeof window.fetch !== 'function') {
        return;
    }

    const originalFetch = window.fetch;

    window.fetch = async function (...args) {
        const response = await originalFetch.apply(this, args);

        let url = '';
        if (typeof args[0] === 'string') {
            url = args[0];
        } else if (args[0] && typeof args[0].url === 'string') {
            url = args[0].url;
        }

        const operation = logic.getGraphqlOperation(url);
        if (!operation) {
            return response;
        }
        if (typeof document !== 'undefined' && document.documentElement?.dataset?.xtfFocus === 'off') {
            return response;
        }

        try {
            const clone = response.clone();
            const text = await clone.text();
            if (!text) {
                return response;
            }
            const data = JSON.parse(text);
            const dropped = logic.filterGraphqlPayload(data, operation);
            if (dropped === 0) {
                return response;
            }

            return new Response(JSON.stringify(data), {
                status: response.status,
                statusText: response.statusText,
                headers: response.headers
            });
        } catch {
            return response;
        }
    };
})();
