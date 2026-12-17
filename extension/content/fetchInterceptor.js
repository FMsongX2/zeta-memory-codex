// Runs in the page's MAIN world at document_start and copies Zeta API responses to the
// content script. Why: the chat UI is a cross-origin iframe (frame.pingpong.ai), so its DOM
// is out of reach. Calling the API again would mean reading the player's auth token and
// sending extra requests in their name, which this extension does not do. The page itself
// calls api.zeta-ai.io with window.fetch, so wrapping fetch and reading a clone() of each
// watched response sees the same data without touching the token.
// The page still gets the original, untouched response.
(() => {
  'use strict';
  if (window.__zetaCodexFetchIntercepted) return;
  window.__zetaCodexFetchIntercepted = true;

  // Must match main.js (a MAIN-world script cannot share code with the content script).
  const INTERCEPTOR_MESSAGE_SOURCE = 'zeta-codex-fetch-interceptor';
  const CONTENT_SCRIPT_MESSAGE_SOURCE = 'zeta-codex-content-script';
  const API_ORIGIN = 'https://api.zeta-ai.io';
  const WATCHED_PATH = /^\/v1\/(rooms\/|plots\/[^/]+\/rooms\/[^/]+\/user-personas\/selected$)/;
  const MAX_REMEMBERED_GET_RESPONSES = 20;

  const originalFetch = window.fetch;
  // GET responses are kept so a content script that starts listening late can ask again.
  const recentGetResponses = new Map();

  function forwardToContentScript(record) {
    window.postMessage({ source: INTERCEPTOR_MESSAGE_SOURCE, record }, location.origin);
  }

  // { url, method, requestBody } for a watched API call, null for anything else.
  function describeWatchedRequest(input, init) {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input), location.href);
    if (url.origin !== API_ORIGIN || !WATCHED_PATH.test(url.pathname)) return null;
    const method = String((init && init.method) || (request && request.method) || 'GET').toUpperCase();
    const requestBody = init && typeof init.body === 'string' ? init.body : null;
    return { url: url.href, method, requestBody };
  }

  window.fetch = function (input, init) {
    let watched = null;
    try {
      watched = describeWatchedRequest(input, init);
    } catch {
      watched = null;
    }
    const pendingResponse = originalFetch.apply(window, arguments);
    if (watched) {
      pendingResponse
        .then((response) => {
          if (!response.ok) return;
          // text() on a streamed clone resolves when the SSE stream ends.
          return response
            .clone()
            .text()
            .then((body) => {
              const record = { ...watched, body };
              if (watched.method === 'GET') {
                recentGetResponses.set(watched.url, record);
                if (recentGetResponses.size > MAX_REMEMBERED_GET_RESPONSES) recentGetResponses.delete(recentGetResponses.keys().next().value);
              }
              forwardToContentScript(record);
            });
        })
        .catch(() => {});
    }
    return pendingResponse;
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== CONTENT_SCRIPT_MESSAGE_SOURCE) return;
    if (event.data.type === 'replayRecentResponses') recentGetResponses.forEach(forwardToContentScript);
  });
})();
