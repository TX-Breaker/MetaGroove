// chrome.* mock for the extension PAGES (popup, options, guide, onboarding),
// injected before any page script with Playwright's page.addInitScript.
//
// Unlike mock.js (content scripts), the background here is the REAL one: the
// shared modules, background/store.js and background/service-worker.js are
// evaluated in an isolated scope against an in-memory chrome.storage, so the
// pages talk to the actual contract handlers. The active tab's content script
// is simulated from a scenario (page/context, reveal, scan).
//
// Select a scenario with ?scenario=<name>&lang=<en|it> on the page URL.
// Inspect what happened through window.__mg (storage, sent messages, tabs
// opened, reloads).

'use strict';

(() => {
  if (window.__mg) return;

  const params = new URLSearchParams(location.search);
  const LANG = params.get('lang') || 'en';
  const SCENARIO = params.get('scenario') || 'channel-idle';

  const syncGet = (url) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, false);
    xhr.send();
    if (xhr.status !== 200) throw new Error(`ui-mock: cannot load ${url}`);
    return xhr.responseText;
  };

  // === i18n with Chrome's substitution rules (placeholders, $1..$9, $$) ===

  const messages = JSON.parse(syncGet(`/src/_locales/${LANG}/messages.json`));
  function getMessage(key, subs) {
    const entry = messages[key];
    if (!entry) return '';
    const list = subs == null ? [] : (Array.isArray(subs) ? subs : [subs]).map(String);
    const ph = entry.placeholders || {};
    let text = entry.message.replace(/\$([A-Za-z0-9_@]+)\$/g, (m, name) => {
      const p = ph[name.toLowerCase()];
      if (!p) return m;
      return p.content.replace(/\$(\d)/g, (mm, d) => list[d - 1] ?? '');
    });
    text = text.replace(/\$(\d)/g, (m, d) => list[d - 1] ?? '');
    return text.replace(/\$\$/g, '$');
  }
  const i18n = { getMessage, getUILanguage: () => LANG };

  // === Scenario data ===

  const YEAR = new Date().getFullYear();
  const baseFilters = () => ({
    year: { enabled: true, min: 2012, max: 2014, includeUnknown: false },
    duration: { enabled: false, minSec: 0, maxSec: null },
    include: { enabled: false, terms: [] },
    exclude: { enabled: true, terms: ['reaction', 'live', '1 hour'] },
    alwaysShowChannels: { enabled: false, channels: [] },
    hashtags: { enabled: false, tags: [], match: 'any' },
    kinds: { enabled: false, live: true, upcoming: true, mixes: true }
  });
  const baseState = () => ({
    schema: 3,
    global: { filters: baseFilters() },
    tabOverrides: {},
    presets: [
      { id: 'p1', name: 'Dubstep 2011–13', filters: { ...baseFilters(), year: { enabled: true, min: 2011, max: 2013, includeUnknown: false } }, updatedAt: Date.UTC(YEAR, 8, 12) },
      { id: 'p2', name: 'Long mixes', filters: { ...baseFilters(), year: { enabled: false, min: 2010, max: null, includeUnknown: false }, exclude: { enabled: false, terms: [] }, duration: { enabled: true, minSec: 1800, maxSec: null } }, updatedAt: Date.UTC(YEAR, 7, 3) }
    ],
    prefs: {
      theme: 'auto',
      platforms: { youtube: true, soundcloud: true, youtubeMusic: false },
      showYearBadge: true, showStatusBadge: true, statusBadgeCorner: 'br', filterSidebar: true,
      exploration: { enabled: true, panelOpen: false, autoSelectRelatedChip: true },
      channelScan: { defaultMode: 'ask' }, autoPickSortOrder: true, debugLogs: false, onboardingDone: true
    },
    secrets: { youtubeApiKey: '' },
    migratedFrom: 0
  });

  const YT_CAPS = ['scan', 'exploration', 'sidebarFilter', 'yearBadge', 'statusBadge'];
  const ctx = (over) => ({
    success: true, platform: 'youtube', pageType: 'channel-videos',
    stats: { scanned: 36, hidden: 4, pruned: 0 },
    scan: { state: 'idle', mode: null, progress: null, stopReason: '', partial: false },
    capabilities: YT_CAPS, page: { channelName: 'Virtual Riot', channelKey: '@virtualriot', totalVideos: 237 },
    revealHidden: false, ...over
  });

  const SCENARIOS = {
    'channel-idle': { url: 'https://www.youtube.com/@virtualriot/videos', context: ctx({}) },
    'channel-running': { url: 'https://www.youtube.com/@virtualriot/videos', context: ctx({ stats: { scanned: 1240, hidden: 211, pruned: 0 }, scan: { state: 'running', mode: 'full', progress: 1240, stopReason: '', partial: false } }) },
    'channel-partial': {
      url: 'https://www.youtube.com/@monstercat/videos',
      context: ctx({ page: { channelName: 'Monstercat', channelKey: '@monstercat' }, stats: { scanned: 3512, hidden: 2980, pruned: 1240 }, scan: { state: 'stopped', mode: 'full', progress: null, stopReason: 'memory', partial: true } })
    },
    'channel-stale': { url: 'https://www.youtube.com/@virtualriot/videos', context: ctx({ stats: { scanned: 412, hidden: 38, pruned: 0 }, scan: { state: 'stale', mode: 'full', progress: null, stopReason: '', partial: false } }) },
    'channel-index': { url: 'https://www.youtube.com/@monstercat/videos', context: ctx({ page: { channelName: 'Monstercat', channelKey: '@monstercat' }, stats: { scanned: 30, hidden: 12, pruned: 0 }, scan: { state: 'done', mode: 'index', progress: 8420, stopReason: '', partial: false } }) },
    watch: { url: 'https://www.youtube.com/watch?v=abc', context: ctx({ pageType: 'watch', stats: { scanned: 40, hidden: 6, pruned: 0 }, revealHidden: true }) },
    search: { url: 'https://www.youtube.com/results?search_query=dubstep', context: ctx({ pageType: 'search', page: null, stats: { scanned: 20, hidden: 7, pruned: 0 } }) },
    soundcloud: { url: 'https://soundcloud.com/virtual-riot/tracks', context: ctx({ platform: 'soundcloud', capabilities: ['scan', 'hashtags'], page: { channelName: 'Virtual Riot', channelKey: 'virtual-riot' }, stats: { scanned: 60, hidden: 21, pruned: 0 } }) },
    unsupported: { url: 'https://en.wikipedia.org/wiki/Dubstep', context: null },
    'ytm-disabled': { url: 'https://music.youtube.com/playlist?list=x', context: null },
    'no-script': { url: 'https://www.youtube.com/@virtualriot/videos', context: null },
    paused: { url: 'https://www.youtube.com/results?search_query=dubstep', paused: true, context: ctx({ pageType: 'search', page: null, stats: { scanned: 0, hidden: 0, pruned: 0 } }) },
    'channel-fresh': { url: 'https://www.youtube.com/@virtualriot/videos', context: ctx({ stats: { scanned: 0, hidden: 0, pruned: 0 } }) },
    fresh: { url: 'https://www.youtube.com/', fresh: true, context: ctx({ pageType: 'home', page: null, stats: { scanned: 0, hidden: 0, pruned: 0 } }) }
  };
  const scenario = SCENARIOS[SCENARIO] || SCENARIOS['channel-idle'];

  const TAB_ID = 7;
  const activeTab = { id: TAB_ID, url: scenario.url, title: 'Tab', active: true };
  const state = baseState();
  if (!scenario.paused && !scenario.fresh) state.tabOverrides[String(TAB_ID)] = { enabled: true, filters: baseFilters() };
  if (scenario.fresh) {
    state.global.filters = { ...baseFilters(), year: { enabled: false, min: 2010, max: null, includeUnknown: false }, exclude: { enabled: false, terms: [] } };
    state.presets = [];
    state.prefs.onboardingDone = false;
  }

  // === Shared storage ===

  const storageData = { metagroove_state_v3: state, metagroove_watched: { v: 1, ids: 'dQw4w9WgXcQjNQXAC9IVRw' }, metagroove_video_dates: { a: { year: 2013, fetchedAt: Date.now() }, b: { year: 2014, fetchedAt: Date.now() } } };
  const pick = (keys) => {
    if (keys == null) return JSON.parse(JSON.stringify(storageData));
    const out = {};
    (Array.isArray(keys) ? keys : [keys]).forEach(k => { if (k in storageData) out[k] = JSON.parse(JSON.stringify(storageData[k])); });
    return out;
  };
  const storage = {
    local: {
      get(keys, cb) { const r = pick(keys); if (cb) { setTimeout(() => cb(r)); return undefined; } return Promise.resolve(r); },
      set(items, cb) { Object.assign(storageData, JSON.parse(JSON.stringify(items))); if (cb) { setTimeout(cb); return undefined; } return Promise.resolve(); },
      remove(keys, cb) { (Array.isArray(keys) ? keys : [keys]).forEach(k => delete storageData[k]); if (cb) { setTimeout(cb); return undefined; } return Promise.resolve(); }
    }
  };

  const log = { sent: [], toContent: [], created: [], reloaded: [], openPopup: 0, options: 0 };

  // === Simulated content script of the active tab ===

  const content = scenario.context ? JSON.parse(JSON.stringify(scenario.context)) : null;

  // A made-up page behind the scenario's numbers: items with an upload year
  // (or none) and a few titles that match the excluded words. Built so the
  // scenario's base filters hide exactly stats.hidden of stats.scanned, and
  // re-evaluated on every state/changed, so the popup's counts, year strip
  // and deltas move as they would on a real page.
  function buildCatalogue(scanned, hidden) {
    const items = [];
    const kept = Math.max(0, scanned - hidden);
    const inRange = [2012, 2013, 2014];
    for (let i = 0; i < kept; i++) items.push({ year: inRange[i % 3], word: false });
    const words = Math.min(3, hidden);
    for (let i = 0; i < words; i++) items.push({ year: inRange[i % 3], word: true });
    const outside = [2016, 2018, 2019, 2021, 2023, 2024, 2025, YEAR, 2009, 2011, 2015, 2020, 2022, 2010, 2017];
    const rest = hidden - words;
    for (let i = 0; i < rest; i++) items.push({ year: i % 11 === 5 ? null : outside[i % outside.length], word: false });
    return items;
  }
  function evaluateCatalogue(filters) {
    if (!content || !content.catalogue) return;
    const f = filters || {};
    const y = f.year || {};
    const byRule = { year: 0, duration: 0, include: 0, exclude: 0, hashtags: 0 };
    const years = {};
    let hidden = 0;
    for (const item of content.catalogue) {
      let rule = null;
      if (f.exclude && f.exclude.enabled && f.exclude.terms.length && item.word) rule = 'exclude';
      else if (y.enabled) {
        const max = y.max == null ? YEAR : y.max;
        if (item.year == null) { if (!y.includeUnknown) rule = 'year'; }
        else if (item.year < y.min || item.year > max) rule = 'year';
      }
      const key = item.year == null ? 'unknown' : String(item.year);
      const slot = years[key] || (years[key] = { kept: 0, hidden: 0, approx: 0 });
      if (rule) { byRule[rule]++; slot.hidden++; hidden++; } else slot.kept++;
    }
    byRule.year += content.stats.pruned || 0;
    Object.assign(content.stats, { hidden: hidden + (content.stats.pruned || 0), byRule, years, approxYears: 0 });
  }
  if (content && content.stats) {
    content.catalogue = buildCatalogue(content.stats.scanned - (content.stats.pruned || 0), content.stats.hidden - (content.stats.pruned || 0));
    evaluateCatalogue(scenario.fresh ? state.global.filters : baseFilters());
  }

  function contentHandle(message) {
    if (!content) return undefined;
    switch (message.action) {
      case 'page/context': { const c = JSON.parse(JSON.stringify(content)); delete c.catalogue; return c; }
      case 'getStats': return { success: true, scanned: content.stats.scanned, hidden: content.stats.hidden };
      case 'page/revealHidden': content.revealHidden = !!message.on; return { success: true, on: content.revealHidden };
      case 'scan/start': content.scan = { state: 'running', mode: message.mode, progress: 0, stopReason: '', partial: false }; return { success: true };
      case 'scan/stop': content.scan = { ...content.scan, state: 'stopped', stopReason: 'cancelled', partial: true }; return { success: true };
      case 'state/changed':
        if (message.effective) setTimeout(() => evaluateCatalogue(message.effective.enabled === false ? {} : message.effective.filters), 150);
        return { success: true };
      default: return { success: false, error: 'unknown' };
    }
  }

  // === Background: real modules in an isolated scope ===

  const bgMG = {};
  const bgListeners = [];
  const noopEvent = { addListener() {} };
  const bgChrome = {
    runtime: { lastError: null, onMessage: { addListener: fn => bgListeners.push(fn) }, onInstalled: noopEvent, onStartup: noopEvent, getURL: p => `/src/${p}`, getManifest: () => manifest },
    storage,
    i18n,
    tabs: {
      query(q, cb) { setTimeout(() => cb([activeTab])); },
      sendMessage(tabId, message, cb) { deliverToContent(message, cb, bgChrome); },
      reload(tabId) { log.reloaded.push(tabId); return Promise.resolve(); },
      create(opts) { log.created.push(opts.url); return Promise.resolve({ id: 99 }); },
      onRemoved: noopEvent, onCreated: noopEvent, onReplaced: noopEvent
    },
    commands: { onCommand: noopEvent },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {}, openPopup() { log.openPopup++; return Promise.resolve(); } },
    runtimeOpenOptions() { log.options++; }
  };
  const manifest = JSON.parse(syncGet('/src/manifest.json'));

  function deliverToContent(message, cb, chromeObj) {
    log.toContent.push(message);
    const answer = contentHandle(message);
    setTimeout(() => {
      if (answer === undefined) {
        chromeObj.runtime.lastError = { message: 'Could not establish connection. Receiving end does not exist.' };
        if (cb) cb(undefined);
        chromeObj.runtime.lastError = null;
      } else if (cb) {
        cb(answer);
      }
    }, 5);
  }

  const BG_FILES = [
    'shared/platform.js', 'shared/messages.js', 'shared/schema.js', 'shared/i18n.js',
    'shared/innertube.js', 'background/store.js', 'background/watched.js', 'background/service-worker.js'
  ];
  for (const file of BG_FILES) {
    const code = syncGet(`/src/${file}`) + `\n//# sourceURL=mg-background/${file}`;
    // The files open with `globalThis.MG = globalThis.MG || {}`; everything
    // else resolves MG / chrome through these parameters.
    new Function('MG', 'chrome', 'importScripts', 'console', code)(bgMG, bgChrome, undefined, { log() {}, error: console.error, warn: console.warn });
  }

  // === Page chrome ===

  const pageListeners = [];
  window.chrome = {
    runtime: {
      id: 'metagroove-mock',
      lastError: null,
      getURL: p => `/src/${p}`,
      getManifest: () => manifest,
      onMessage: { addListener: fn => pageListeners.push(fn) },
      openOptionsPage() { log.options++; },
      sendMessage(message, cb) {
        log.sent.push(message);
        let answered = false;
        const respond = (r) => { if (answered) return; answered = true; setTimeout(() => cb && cb(r), 1); };
        const sender = { id: 'metagroove-mock', url: `/src/${location.pathname}` };   // one of MetaGroove's own pages
        let async = false;
        for (const fn of bgListeners) {
          if (fn(message, sender, respond) === true) async = true;
        }
        if (!async && !answered) respond(undefined);
      }
    },
    storage,
    i18n,
    tabs: {
      query(q, cb) { setTimeout(() => cb([activeTab])); },
      sendMessage(tabId, message, cb) { deliverToContent(message, cb, window.chrome); },
      create(opts) { log.created.push(opts.url); if (typeof arguments[1] === 'function') arguments[1]({ id: 99 }); return Promise.resolve({ id: 99 }); },
      reload(tabId) { log.reloaded.push(tabId); return Promise.resolve(); }
    },
    commands: { getAll(cb) { const r = [{ name: 'toggle-filters', shortcut: 'Alt+Shift+M', description: 'toggle' }]; if (cb) setTimeout(() => cb(r)); return Promise.resolve(r); } },
    action: { openPopup() { log.openPopup++; return Promise.resolve(); } }
  };

  window.__mg = { log, storage: storageData, content: () => content, scenario: SCENARIO, lang: LANG };
})();
