// MetaGroove background — Chrome MV3 service worker / Firefox MV3 event page.
//
// Shared modules are loaded two ways (they cannot be ES modules: content
// scripts and Firefox event pages do not support them uniformly):
//   Chrome : importScripts below — available only in a service worker.
//   Firefox: build.js lists the same files in background.scripts; there is no
//            importScripts in an event page (a document, not a worker).
// Keep the two lists in lockstep — build.js validate() checks they match.
//
// All state lives in MG.store (background/store.js); this file is the date
// fetchers, the toolbar badge and the message surface. The message names are
// the shared contract from shared/messages.js plus the few legacy actions that
// predate it (stats reporting, exploration search fallback, API key aliases).

'use strict';

if (typeof importScripts === 'function') {
  importScripts(
    '../shared/platform.js',
    '../shared/messages.js',
    '../shared/schema.js',
    '../shared/i18n.js',
    '../shared/innertube.js',
    './store.js',
    './watched.js'
  );
}

const MSG = MG.MSG;

// Video dates never change, so this is really only a size bound.
const CACHE_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const VIDEO_DATE_CACHE_KEY = 'metagroove_video_dates';
const BADGE_COLOR = '#C8361B';   // the vermilion MetaGroove keeps for what it hid

// === Video date cache ===

// Oldest entries go past this many: about 3 MB of the 10 MB quota.
const DATE_CACHE_MAX = 60000;

// The cache is read and written once per resolved video. Round-tripping the
// whole object through storage every time turned a page of 400 lookups into
// 800 full serialisations, so it is held in memory and flushed on a debounce.
let dateCacheMemo = null;
let dateCacheFlushTimer = null;

async function getVideoDateCache() {
  if (dateCacheMemo) return dateCacheMemo;
  const result = await MG.storage.get(VIDEO_DATE_CACHE_KEY);
  dateCacheMemo = result[VIDEO_DATE_CACHE_KEY] || {};
  return dateCacheMemo;
}

function scheduleDateCacheFlush() {
  if (dateCacheFlushTimer) return;
  dateCacheFlushTimer = setTimeout(async () => {
    dateCacheFlushTimer = null;
    if (!dateCacheMemo) return;
    trimDateCache();
    await MG.storage.set({ [VIDEO_DATE_CACHE_KEY]: dateCacheMemo });
  }, 2000);
}

function trimDateCache() {
  const entries = Object.entries(dateCacheMemo);
  const live = entries.filter(([, e]) => Date.now() - e.fetchedAt <= CACHE_TTL_MS);
  if (live.length === entries.length && live.length <= DATE_CACHE_MAX) return;
  live.sort((a, b) => b[1].fetchedAt - a[1].fetchedAt);
  dateCacheMemo = Object.fromEntries(live.slice(0, DATE_CACHE_MAX));
}

async function clearDateCache() {
  dateCacheMemo = {};
  if (dateCacheFlushTimer) { clearTimeout(dateCacheFlushTimer); dateCacheFlushTimer = null; }
  await MG.storage.remove(VIDEO_DATE_CACHE_KEY);
}

async function getCachedVideoDate(videoId) {
  const cache = await getVideoDateCache();
  const cached = cache[videoId];
  if (!cached) return null;
  if (Date.now() - cached.fetchedAt > CACHE_TTL_MS) return null;
  return cached;
}

async function cacheVideoDate(videoId, year) {
  const cache = await getVideoDateCache();
  cache[videoId] = { year, fetchedAt: Date.now() };
  scheduleDateCacheFlush();
}

// === YouTube date fetchers ===

// === Exploration: candidate discovery ===
// The watch sidebar stopped carrying the chip cloud exploration mode used to
// drive, and its suggestions are barely related anyway (measured September
// 2026: 1 of 40 entries actually matched the video being watched). Candidates
// are therefore searched for directly. This only fetches and flattens; the
// content script owns parsing, scoring and filtering, so the date logic lives
// in exactly one place (shared/core.js).

const INNERTUBE_SEARCH_URL = MG.innertube.URLS.search;
const SEARCH_CACHE_TTL_MS = 60 * 60 * 1000;
const searchCache = new Map();

async function innertubeSearch(query, hl, gl) {
  const cacheKey = `${hl}|${gl}|${query}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL_MS) return cached.items;

  try {
    const response = await fetch(INNERTUBE_SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: { client: MG.innertube.context(hl, gl) },
        query
      })
    });
    if (!response.ok) return [];

    const data = await response.json();
    const sections = data?.contents?.twoColumnSearchResultsRenderer
      ?.primaryContents?.sectionListRenderer?.contents || [];

    const items = [];
    for (const section of sections) {
      for (const entry of (section.itemSectionRenderer?.contents || [])) {
        const video = entry.videoRenderer;
        if (!video?.videoId) continue;
        items.push({
          videoId: video.videoId,
          title: video.title?.runs?.[0]?.text || video.title?.simpleText || '',
          channel: video.ownerText?.runs?.[0]?.text || video.longBylineText?.runs?.[0]?.text || '',
          publishedText: video.publishedTimeText?.simpleText || '',
          lengthText: video.lengthText?.simpleText || ''
        });
      }
    }

    // Bound the cache; these are throwaway result sets.
    if (searchCache.size > 60) searchCache.clear();
    searchCache.set(cacheKey, { at: Date.now(), items });
    return items;
  } catch (error) {
    return [];
  }
}

async function fetchYearFromHTML(videoId) {
  try {
    const response = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`);
    if (!response.ok) return null;
    const html = await response.text();

    const uploadDateMatch = html.match(/<meta\s+itemprop="uploadDate"\s+content="([^"]+)"/i);
    if (uploadDateMatch) return parseInt(uploadDateMatch[1].substring(0, 4), 10);

    const datePublishedMatch = html.match(/<meta\s+itemprop="datePublished"\s+content="([^"]+)"/i);
    if (datePublishedMatch) return parseInt(datePublishedMatch[1].substring(0, 4), 10);

    const ytDataMatch = html.match(/var ytInitialData = ({.+?});/);
    if (ytDataMatch) {
      try {
        const ytData = JSON.parse(ytDataMatch[1]);
        const publishDate = ytData?.contents?.twoColumnWatchNextResults?.results?.results?.contents?.[0]
          ?.videoPrimaryInfoRenderer?.dateText?.simpleText;
        if (publishDate) {
          const yearMatch = publishDate.match(/\b(19\d{2}|20\d{2})\b/);
          if (yearMatch) return parseInt(yearMatch[1], 10);
        }
      } catch (e) { /* malformed initial data */ }
    }
    return null;
  } catch (error) {
    return null;
  }
}

async function fetchYearFromAPI(videoId) {
  const { youtubeApiKey: apiKey } = await MG.store.getSecrets();
  if (!apiKey) return null;

  try {
    const url = `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(videoId)}&part=snippet&key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url);
    if (!response.ok) return null;

    const data = await response.json();
    if (data.items && data.items.length > 0) {
      return parseInt(data.items[0].snippet.publishedAt.substring(0, 4), 10);
    }
    return null;
  } catch (error) {
    return null;
  }
}

// Last resort, after the page could not find the date itself: the user's own
// Data API key, then (only when the page asks, within its budget) the watch
// page, which weighs ~1.6 MB. Returns the year and where it came from.
async function resolveVideoYear(videoId, allowPage) {
  const cached = await getCachedVideoDate(videoId);
  if (cached) return { year: cached.year, source: 'cache' };

  let year = await fetchYearFromAPI(videoId);
  let source = year ? 'api' : null;
  if (!year && allowPage) { year = await fetchYearFromHTML(videoId); source = year ? 'html' : null; }

  if (year !== null) await cacheVideoDate(videoId, year);
  return { year, source };
}

// === Toolbar badge ===

function updateBadge(tabId, hiddenCount) {
  try {
    const quiet = (p) => { if (p && p.catch) p.catch(() => {}); };   // tab may be gone
    quiet(chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR }));
    quiet(chrome.action.setBadgeText({
      tabId,
      text: hiddenCount > 0 ? String(hiddenCount > 999 ? '999+' : hiddenCount) : ''
    }));
  } catch (e) { /* tab may be gone */ }
}

// === Message handlers ===

// A page speaks for its own tab; MetaGroove's pages name the one they mean,
// also when they are open in a tab themselves.
function senderTabId(message, sender) {
  if (message.tabId && fromOwnPage(sender)) return message.tabId;
  return sender.tab?.id || message.tabId || null;
}

// Settings, backups and the API key answer to MetaGroove's own pages only. A
// content script shares its process with the web page: if that page is ever
// compromised, it must not be able to read the key or wipe the settings.
function fromOwnPage(sender) {
  return !!(sender && sender.url && sender.url.startsWith(chrome.runtime.getURL('')));
}

const own = (handler) => (message, sender) =>
  (fromOwnPage(sender) ? handler(message, sender) : { success: false, error: 'not allowed' });

const handlers = {
  // --- Contract §5.2 ---

  // Pages say whether a link led to them (openedFromLink); the popup does not.
  async [MSG.STATE_GET](message, sender) {
    const tabId = senderTabId(message, sender);
    if (sender.tab && typeof message.openedFromLink === 'boolean') await MG.store.confirmChild(tabId, message.openedFromLink);
    return MG.store.describe(tabId);
  },

  [MSG.FILTERS_SET](message, sender) {
    return MG.store.setFilters({
      tabId: senderTabId(message, sender),
      filters: message.filters,
      enabled: typeof message.enabled === 'boolean' ? message.enabled : null
    });
  },

  [MSG.PRESET_SAVE]: own((message) => MG.store.presetSave(message)),
  [MSG.PRESET_APPLY]: (message) => MG.store.presetApply(message),
  [MSG.PRESET_RENAME]: own((message) => MG.store.presetRename(message)),
  [MSG.PRESET_DELETE]: own((message) => MG.store.presetDelete(message)),

  [MSG.PREFS_SET]: (message) => MG.store.setPrefs(message.patch),

  // Content scripts ask with cacheOnly first and look the year up from the
  // page themselves (YouTube refuses the same request from this origin); the
  // full resolve is their last resort.
  [MSG.YEAR_RESOLVE]: async (message) => {
    if (!message.videoId) return { success: false, error: 'videoId missing' };
    if (message.cacheOnly) {
      const cached = await getCachedVideoDate(message.videoId);
      return { success: true, year: cached ? cached.year : null, source: cached ? 'cache' : null };
    }
    const { year, source } = await resolveVideoYear(String(message.videoId), message.allowPage === true);
    return { success: true, year, source };
  },

  [MSG.YEAR_REMEMBER]: async (message) => {
    const year = Number(message.year);
    if (!message.videoId || !Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1) {
      return { success: false, error: 'invalid year' };
    }
    await cacheVideoDate(String(message.videoId), year);
    return { success: true };
  },

  // A page learns about the videos it shows, never the whole list.
  [MSG.WATCHED_CHECK]: async (message) => ({ success: true, watched: await MG.watched.check(message.ids) }),
  [MSG.WATCHED_ADD]: async (message) => {
    const added = await MG.watched.add(message.ids);
    return added === null ? { success: false, error: 'storage' } : { success: true, added };
  },
  [MSG.WATCHED_STATS]: own(async () => ({ success: true, count: await MG.watched.count() })),
  [MSG.WATCHED_CLEAR]: own(async () => ({ success: await MG.watched.clear() })),

  [MSG.DATA_EXPORT]: own(async (message) => {
    const result = await MG.store.exportData({ includeSecrets: message.includeSecrets === true });
    if (result.success) result.data.watched = await MG.watched.dump();
    return result;
  }),
  [MSG.DATA_IMPORT]: own(async (message) => {
    const result = await MG.store.importData(message.data);
    // Watched videos add up: a backup never takes one away.
    if (result.success && message.data.watched && await MG.watched.add(MG.watched.parse(message.data.watched)) === null) {
      return { success: false, error: 'storage' };
    }
    return result;
  }),
  [MSG.DATA_RESET]: own(async () => {
    const result = await MG.store.resetAll();
    if (result.success) { await clearDateCache(); await MG.watched.clear(); }
    return result;
  }),

  [MSG.CACHE_STATS]: async () => {
    const cache = await getVideoDateCache();
    return {
      success: true,
      count: Object.keys(cache).length,
      sizeBytes: JSON.stringify(cache).length,
      // The UI shows the real lifetime instead of a number written in a string.
      ttlDays: Math.round(CACHE_TTL_MS / (24 * 60 * 60 * 1000))
    };
  },

  [MSG.SECRETS_GET]: own(() => MG.store.getSecrets()),
  [MSG.SECRETS_SET]: own((message) => MG.store.setSecrets({ youtubeApiKey: message.youtubeApiKey })),

  // One cheap call (part=id of a permanent public video) tells a valid key
  // from a mistyped, restricted or quota-less one.
  [MSG.APIKEY_VERIFY]: own(async (message) => {
    const apiKey = String(message.apiKey || '').trim();
    if (!apiKey) return { success: true, ok: false, error: 'empty' };
    try {
      const url = `https://www.googleapis.com/youtube/v3/videos?id=jNQXAC9IVRw&part=id&key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(url);
      const data = await response.json().catch(() => ({}));
      if (response.ok && Array.isArray(data.items)) return { success: true, ok: true };
      return { success: true, ok: false, error: data?.error?.message || `HTTP ${response.status}` };
    } catch (error) {
      return { success: true, ok: false, error: error.message };
    }
  }),

  // Content scripts cannot open extension pages themselves.
  [MSG.UI_OPEN]: async (message) => {
    if (message.target === 'popup' && chrome.action && typeof chrome.action.openPopup === 'function') {
      try {
        await chrome.action.openPopup();
        return { success: true, opened: 'popup' };
      } catch (e) { /* no focused window or no user gesture: fall back */ }
    }
    try { chrome.runtime.openOptionsPage(); } catch (e) { /* context gone */ }
    return { success: true, opened: 'options' };
  },

  [MSG.CACHE_CLEAR]: async () => {
    await clearDateCache();
    return { success: true };
  },

  // --- Legacy actions (still sent by content scripts) ---

  // Runs the content script's queries and returns a deduped candidate pool.
  async explorationSearch(message) {
    const queries = Array.isArray(message.queries) ? message.queries.slice(0, 4) : [];
    if (queries.length === 0) return { success: true, items: [] };

    const batches = await Promise.all(
      queries.map(query => innertubeSearch(query, message.hl, message.gl))
    );

    const seen = new Set();
    const items = [];
    for (const batch of batches) {
      for (const item of batch) {
        if (seen.has(item.videoId)) continue;
        seen.add(item.videoId);
        items.push(item);
      }
    }
    return { success: true, items };
  },

  async reportStats(message, sender) {
    const tabId = sender.tab?.id;
    if (tabId) updateBadge(tabId, message.hidden || 0);
    return { success: true };
  }
};

MG.listen(handlers);

// === Lifecycle ===

chrome.runtime.onInstalled.addListener(async (details) => {
  // Convert the v2 keys right away; the store also migrates lazily on first
  // state read, so an extension update without the event firing is covered.
  let state = null;
  try { state = await MG.store.ensureState(); } catch (e) { return; /* storage unreadable: nothing was changed */ }
  // A fresh install gets the welcome tour once; updates never do (the popup
  // and the options page can reopen it).
  if (details && details.reason === 'install' && !state.prefs.onboardingDone) {
    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding/onboarding.html') });
    } catch (e) { /* no window to open it in */ }
  }
});

chrome.runtime.onStartup.addListener(() => { MG.store.onBrowserStart().catch(() => {}); });

chrome.tabs.onRemoved.addListener((tabId) => {
  MG.store.onTabRemoved(tabId).catch(() => {});
});

// A link opened in a new tab (e.g. middle-click on a video) carries the
// filters of the tab it came from. No other tab ever gets them.
chrome.tabs.onCreated.addListener((tab) => {
  MG.store.onTabCreated(tab).catch(() => {});
});

if (chrome.tabs.onReplaced) {
  chrome.tabs.onReplaced.addListener((newId, oldId) => { MG.store.onTabReplaced(newId, oldId).catch(() => {}); });
}

// === Keyboard command: filters on or off in the active tab ===

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== 'toggle-filters') return;
    const tabs = await MG.tabsQuery({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab || !tab.id) return;
    await MG.store.toggleEnabled(tab.id);
  });
}

MG.store.ensureState().catch(() => {});
