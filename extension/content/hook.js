// Runs in the page's MAIN world at document_start.
// The chat UI is a cross-origin iframe, so its DOM is out of reach. The page itself calls
// api.zeta-ai.io with window.fetch, so we wrap fetch and copy (clone) the responses we
// care about to the content script. The page still gets the original, untouched response.
(() => {
  'use strict';
  if (window.__zmcHooked) return;
  window.__zmcHooked = true;

  const API_ORIGIN = 'https://api.zeta-ai.io';
  const WATCHED = /^\/v1\/(rooms\/|plots\/[^/]+\/rooms\/[^/]+\/user-personas\/selected$)/;
  const originalFetch = window.fetch;
  // GET responses are kept so a content script that starts listening late can ask again.
  const recentGets = new Map();

  function post(record) {
    window.postMessage({ source: 'zmc-hook', record }, location.origin);
  }

  function describe(input, init) {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input), location.href);
    if (url.origin !== API_ORIGIN || !WATCHED.test(url.pathname)) return null;
    const method = String((init && init.method) || (request && request.method) || 'GET').toUpperCase();
    const body = init && typeof init.body === 'string' ? init.body : null;
    return { url: url.href, method, requestBody: body };
  }

  window.fetch = function (input, init) {
    let info = null;
    try {
      info = describe(input, init);
    } catch {
      info = null;
    }
    const pending = originalFetch.apply(window, arguments);
    if (info) {
      pending
        .then((response) => {
          if (!response.ok) return;
          // text() on a streamed clone resolves when the SSE stream ends.
          return response
            .clone()
            .text()
            .then((body) => {
              const record = { ...info, body };
              if (info.method === 'GET') {
                recentGets.set(info.url, record);
                if (recentGets.size > 20) recentGets.delete(recentGets.keys().next().value);
              }
              post(record);
            });
        })
        .catch(() => {});
    }
    return pending;
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== 'zmc-content') return;
    if (event.data.type === 'replay') recentGets.forEach(post);
  });
})();
