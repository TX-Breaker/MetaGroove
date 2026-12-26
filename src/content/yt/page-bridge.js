// MetaGroove page bridge — the one script that runs in YouTube's own
// JavaScript world ("world": "MAIN" in the manifest).
//
// Content scripts run in an isolated world (Chrome) or behind Xray wrappers
// (Firefox): they share the DOM with the page but not its JavaScript objects.
// The channel index needs the data behind the video grid — the videos already
// loaded and the continuation token for the next page — which YouTube keeps
// only as a JS property of the grid element (and in window.ytInitialData for
// the first page load). Read from a content script, both are simply
// undefined, so "Read the full list" used to stop at once.
//
// This bridge answers one question over window.postMessage, with JSON
// strings so nothing depends on cross-world object sharing:
//   request  {"type":"metagroove:grid-request","id":"…"}
//   reply    {"type":"metagroove:grid-reply","id":"…","contents":[…]|null}
// It has no chrome.* access and does nothing else.

(() => {
  'use strict';

  const REQUEST = 'metagroove:grid-request';
  const REPLY = 'metagroove:grid-reply';

  // If a browser ignores "world" and runs this isolated, Firefox's
  // wrappedJSObject still reaches the page objects.
  const unwrap = (obj) => (obj && obj.wrappedJSObject) || obj;

  function currentGridContents() {
    const el = unwrap(document.querySelector('ytd-browse:not([hidden]) ytd-rich-grid-renderer'));
    if (el && el.data && Array.isArray(el.data.contents)) return el.data.contents;
    // First page load, before the grid element has its data.
    const win = unwrap(window);
    const tabs = win.ytInitialData?.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
    const grid = tabs.find(t => t.tabRenderer?.selected)?.tabRenderer?.content?.richGridRenderer;
    return grid && Array.isArray(grid.contents) ? grid.contents : null;
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || typeof event.data !== 'string' || !event.data.includes(REQUEST)) return;
    let message = null;
    try { message = JSON.parse(event.data); } catch (e) { return; }
    if (!message || message.type !== REQUEST || typeof message.id !== 'string') return;

    let contents = null;
    try {
      // Only the entries the index reads: video lockups and the continuation.
      const all = currentGridContents();
      contents = all ? all.filter(x => x && (x.richItemRenderer || x.continuationItemRenderer)) : null;
    } catch (e) { contents = null; }

    window.postMessage(JSON.stringify({ type: REPLY, id: message.id, contents }), location.origin);
  });
})();
