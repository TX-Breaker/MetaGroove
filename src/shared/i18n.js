// MetaGroove shared i18n. One implementation for popup, options, about and
// the content scripts (badge, panels and hide reasons were hard-coded English
// until v3). Falls back to the key itself when a
// translation is missing, and to a no-op when chrome.i18n is absent (Node
// tests load these modules too).

'use strict';

globalThis.MG = globalThis.MG || {};

(() => {

  function t(key, subs) {
    try {
      if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getMessage) {
        const text = chrome.i18n.getMessage(key, subs);
        if (text) return text;
      }
    } catch (e) { /* extension context gone */ }
    return key;
  }

  // Applies data-i18n (text), data-i18n-placeholder, data-i18n-title and
  // data-i18n-html (trusted strings from the bundled _locales only).
  function uiLanguage() {
    try {
      if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getUILanguage) {
        return chrome.i18n.getUILanguage() || 'en';
      }
    } catch (e) { /* extension context gone */ }
    return 'en';
  }

  function applyI18n(root) {
    const scope = root || document;
    // Whole-document pass: the page language follows the UI language, so
    // screen readers and hyphenation pick the right one.
    if (!root) document.documentElement.lang = uiLanguage().replace('_', '-');
    scope.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    scope.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      el.placeholder = t(el.getAttribute('data-i18n-placeholder'));
    });
    scope.querySelectorAll('[data-i18n-title]').forEach(el => {
      el.title = t(el.getAttribute('data-i18n-title'));
    });
    scope.querySelectorAll('[data-i18n-aria-label]').forEach(el => {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria-label')));
    });
    scope.querySelectorAll('[data-i18n-html]').forEach(el => {
      el.innerHTML = t(el.getAttribute('data-i18n-html'));
    });
  }

  MG.t = t;
  MG.applyI18n = applyI18n;
  MG.uiLanguage = uiLanguage;

})();
