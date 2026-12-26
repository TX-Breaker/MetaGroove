// MetaGroove shared platform layer. Loaded first in every extension context
// (content scripts, service worker, popup, options): promise wrappers over the
// chrome.* APIs, tolerant of both the callback and the promise forms so the
// same code runs on Chrome MV3 and Firefox MV3.

'use strict';

globalThis.MG = globalThis.MG || {};

(() => {

  MG.storage = {
    // Rejects when storage could not be read: for callers that must tell
    // "nothing saved" from "could not look" (the store writes defaults only
    // in the first case).
    getStrict: (keys) => new Promise((resolve, reject) => {
      try {
        const result = chrome.storage.local.get(keys);
        if (result && typeof result.then === 'function') {
          result.then(data => resolve(data || {}), reject);
          return;
        }
      } catch (e) { reject(e); return; }
      reject(new Error('storage promises unavailable'));
    }),

    get: (keys) => new Promise((resolve) => {
      try {
        const result = chrome.storage.local.get(keys);
        if (result && typeof result.then === 'function') {
          result.then(resolve).catch(() => resolve({}));
          return;
        }
      } catch (e) { /* fall through to callback form */ }
      chrome.storage.local.get(keys, (result) => {
        void chrome.runtime.lastError;
        resolve(result || {});
      });
    }),

    set: (items) => new Promise((resolve) => {
      try {
        const result = chrome.storage.local.set(items);
        if (result && typeof result.then === 'function') {
          result.then(() => resolve(true)).catch(() => resolve(false));
          return;
        }
      } catch (e) { /* fall through */ }
      chrome.storage.local.set(items, () => resolve(!chrome.runtime.lastError));
    }),

    remove: (keys) => new Promise((resolve) => {
      try {
        const result = chrome.storage.local.remove(keys);
        if (result && typeof result.then === 'function') {
          result.then(() => resolve(true)).catch(() => resolve(false));
          return;
        }
      } catch (e) { /* fall through */ }
      chrome.storage.local.remove(keys, () => resolve(!chrome.runtime.lastError));
    })
  };

  // The optional "spoof video streams" scripts ship only in the personal build
  // (scripts/build.js *-playback); the store build has neither the scripts nor
  // the option.
  MG.hasPlayback = () => {
    try {
      return (chrome.runtime.getManifest().content_scripts || [])
        .some(entry => (entry.js || []).some(file => file.endsWith('spoof-streams.js')));
    } catch (e) { return false; }
  };

  // Resolve is always reached: { success: false, error } instead of a rejection,
  // so callers never need a try/catch around messaging.
  MG.sendMessage = (message) => new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ success: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(response);
      });
    } catch (e) {
      resolve({ success: false, error: e.message });
    }
  });

  MG.tabsQuery = (queryInfo) => new Promise((resolve) => {
    try {
      chrome.tabs.query(queryInfo, (tabs) => {
        void chrome.runtime.lastError;
        resolve(tabs || []);
      });
    } catch (e) {
      resolve([]);
    }
  });

  // null instead of an error object: callers only branch on "did it answer".
  MG.tabsSendMessage = (tabId, message) => new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, message, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response);
      });
    } catch (e) {
      resolve(null);
    }
  });

})();
