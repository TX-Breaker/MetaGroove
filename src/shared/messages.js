// MetaGroove message contract. Every message crosses a context boundary
// through one of these action names; the constants are the only spelling
// allowed in code. LEGACY_* names are pre-contract actions that still have
// callers (see the list for who).

'use strict';

globalThis.MG = globalThis.MG || {};

(() => {

  const MSG = {
    // Contract §5.2
    STATE_GET: 'state/get',
    FILTERS_SET: 'filters/set',
    PRESET_SAVE: 'preset/save',
    PRESET_APPLY: 'preset/apply',
    PRESET_RENAME: 'preset/rename',
    PRESET_DELETE: 'preset/delete',
    PREFS_SET: 'prefs/set',
    PAGE_CONTEXT: 'page/context',
    SCAN_START: 'scan/start',
    SCAN_STOP: 'scan/stop',
    REVEAL_HIDDEN: 'page/revealHidden',
    STATE_CHANGED: 'state/changed',
    YEAR_RESOLVE: 'year/resolve',
    DATA_EXPORT: 'data/export',
    DATA_IMPORT: 'data/import',
    DATA_RESET: 'data/reset',
    CACHE_STATS: 'cache/stats',
    CACHE_CLEAR: 'cache/clear',

    // Contract extensions for the v3 UI
    UI_OPEN: 'ui/open',                 // content → background: open popup/options/guide
    SECRETS_GET: 'secrets/get',
    SECRETS_SET: 'secrets/set',
    APIKEY_VERIFY: 'apikey/verify',
    YEAR_REMEMBER: 'year/remember',     // content → background: cache a year found from the page
    WATCHED_CHECK: 'watched/check',     // content → background: which of these videos were watched
    WATCHED_ADD: 'watched/add',
    WATCHED_STATS: 'watched/stats',
    WATCHED_CLEAR: 'watched/clear',

    // Pre-contract actions that still have callers. Everything else speaks
    // the contract above.
    LEGACY_EXPLORATION_SEARCH: 'explorationSearch',   // exploration fallback
    LEGACY_GET_STATS: 'getStats',                     // answered for old popups only
    LEGACY_REPORT_STATS: 'reportStats'                // toolbar badge updates
  };

  // Registers handlers by action name. Handlers may return a value or a
  // Promise; unhandled actions answer { success: false, error: 'unknown' } so
  // a misrouted message surfaces immediately instead of hanging the sender.
  function listen(handlers) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      const handler = handlers[message && message.action];
      if (!handler) {
        sendResponse({ success: false, error: 'unknown' });
        return;
      }
      const result = handler(message, sender);
      if (result instanceof Promise) {
        result.then(sendResponse).catch((e) => sendResponse({ success: false, error: e.message }));
        return true;
      }
      sendResponse(result);
    });
  }

  MG.MSG = MSG;
  MG.listen = listen;

})();
