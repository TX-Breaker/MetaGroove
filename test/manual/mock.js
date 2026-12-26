// Minimal chrome.* mock so the real content scripts can run inside a plain
// page (Playwright harness). Configured per page through window.__MG_MOCK.
'use strict';

(() => {
  const listeners = [];
  const state = window.__MG_MOCK.state;
  const years = window.__MG_MOCK.years || {};

  const storageData = { metagroove_state_v3: state };

  // Real translations when the harness sets __MG_MOCK.lang (visual checks);
  // otherwise keys come back verbatim (proves strings go through MG.t).
  let messages = null;
  if (window.__MG_MOCK.lang) {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', `/src/_locales/${window.__MG_MOCK.lang}/messages.json`, false);
    xhr.send();
    messages = JSON.parse(xhr.responseText);
  }
  function getMessage(key, subs) {
    if (!messages) return key;
    const entry = messages[key];
    if (!entry) return '';
    const list = subs == null ? [] : (Array.isArray(subs) ? subs : [subs]).map(String);
    const ph = entry.placeholders || {};
    return entry.message
      .replace(/\$([A-Za-z0-9_@]+)\$/g, (m, name) => (ph[name.toLowerCase()]
        ? ph[name.toLowerCase()].content.replace(/\$(\d)/g, (x, d) => list[d - 1] ?? '') : m))
      .replace(/\$(\d)/g, (m, d) => list[d - 1] ?? '');
  }

  window.chrome = {
    runtime: {
      lastError: null,
      sendMessage(message, callback) {
        const respond = (response) => { if (callback) callback(response); };
        switch (message && message.action) {
          case 'state/get':
            // Same shape as MG.store.describe().
            respond({
              success: true,
              effective: state.global,
              scope: 'global',
              global: state.global,
              override: null,
              prefs: state.prefs,
              presets: state.presets || []
            });
            return;
          case 'year/resolve': {
            const year = years[message.videoId] !== undefined ? years[message.videoId] : null;
            respond({ success: true, year, source: year ? 'mock' : null });
            return;
          }
          case 'explorationSearch':
            respond({ success: true, items: window.__MG_MOCK.search || [] });
            return;
          case 'ui/open':
            window.__mgOpened = (window.__mgOpened || 0) + 1;
            respond({ success: true, opened: 'popup' });
            return;
          case 'reportStats':
          case 'prefs/set':
          case 'filters/set':
            respond({ success: true });
            return;
          default:
            respond({ success: false, error: 'unknown' });
        }
      },
      onMessage: {
        addListener(fn) { listeners.push(fn); }
      },
      getURL: (p) => p
    },
    storage: {
      local: {
        get(keys, cb) {
          const out = {};
          (Array.isArray(keys) ? keys : [keys]).forEach(k => { if (k in storageData) out[k] = storageData[k]; });
          if (cb) cb(out);
          return Promise.resolve(out);
        },
        set(items, cb) { Object.assign(storageData, items); if (cb) cb(); return Promise.resolve(true); },
        remove(keys, cb) { (Array.isArray(keys) ? keys : [keys]).forEach(k => delete storageData[k]); if (cb) cb(); }
      }
    },
    i18n: {
      // No translations in the harness: keys come back verbatim, which also
      // proves the strings go through MG.t rather than being hard-coded.
      getMessage,
      getUILanguage: () => window.__MG_MOCK.lang || 'en'
    },
    tabs: {
      query: async () => [],
      sendMessage: async () => null,
      create() {},
      reload() {}
    }
  };

  // Delivers a broadcast to the registered listeners, like tabs.sendMessage.
  window.__mgBroadcast = (message) => listeners.forEach(fn => fn(message, {}, () => {}));
  window.__mgListeners = listeners;
})();
