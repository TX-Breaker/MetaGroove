// MetaGroove theme bootstrap — popup, options, guide and onboarding pages.
// Modes: 'auto' (follow the system), 'light', 'dark'. The source of truth is
// prefs.theme, read through state/get and written through prefs/set. A copy in
// localStorage only avoids a light flash before the background answers.
// CSS handles 'auto' via prefers-color-scheme; an explicit choice is applied
// as a data-theme attribute on <html>, which overrides the media query.

'use strict';

globalThis.MGTheme = (() => {
  const MODES = ['auto', 'light', 'dark'];
  const HINT_KEY = 'metagroove_theme_hint';
  let mode = 'auto';
  const listeners = [];

  function apply() {
    const root = document.documentElement;
    if (mode === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', mode);
    try { localStorage.setItem(HINT_KEY, mode); } catch (e) { /* storage blocked */ }
    listeners.forEach(fn => fn(mode));
  }

  function set(newMode) {
    mode = MODES.includes(newMode) ? newMode : 'auto';
    apply();
    try {
      chrome.runtime.sendMessage({ action: 'prefs/set', patch: { theme: mode } }, () => {
        void chrome.runtime.lastError;
      });
    } catch (e) { /* context unavailable */ }
  }

  function cycle() {
    set(MODES[(MODES.indexOf(mode) + 1) % MODES.length]);
  }

  function onChange(fn) {
    listeners.push(fn);
    fn(mode);
  }

  try {
    const hint = localStorage.getItem(HINT_KEY);
    if (MODES.includes(hint)) { mode = hint; apply(); }
  } catch (e) { /* storage blocked */ }

  try {
    chrome.runtime.sendMessage({ action: 'state/get' }, (response) => {
      void chrome.runtime.lastError;
      const stored = response && response.prefs ? response.prefs.theme : null;
      if (MODES.includes(stored) && stored !== mode) { mode = stored; apply(); }
    });
  } catch (e) { /* context unavailable */ }

  return { get: () => mode, set, cycle, onChange, MODES };
})();
