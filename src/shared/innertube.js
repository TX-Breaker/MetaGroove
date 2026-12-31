// MetaGroove shared innertube client descriptor. One client identity for
// every request (date resolution, exploration search, channel index walk);
// before v3 the background and the content scripts shipped different version
// strings. The version is the newest one measured working against youtube.com
// (September 2026).

'use strict';

globalThis.MG = globalThis.MG || {};

(() => {

  const CLIENT_NAME = 'WEB';
  const CLIENT_VERSION = '2.20260708.00.00';

  const URLS = {
    player: 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
    search: 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
    browse: '/youtubei/v1/browse?prettyPrint=false'          // same-origin only
  };

  function context(hl, gl) {
    return {
      clientName: CLIENT_NAME,
      clientVersion: CLIENT_VERSION,
      hl: (hl || 'en').slice(0, 2),
      gl: gl || 'US'
    };
  }

  // === Exact publish year (content scripts only) ===
  // The player request is made from the page's own origin: YouTube answers it,
  // while the same request from the extension background gets a 403 "Sorry"
  // page (measured September 2026 in a real Chrome install). The background
  // keeps the shared cache and the last-resort fallbacks (video page, API key).

  function yearOf(date) {
    const year = date ? parseInt(String(date).slice(0, 4), 10) : NaN;
    return Number.isFinite(year) ? year : null;
  }

  // When YouTube's bot check kicks in, the player answers LOGIN_REQUIRED
  // ("Sign in to confirm you're not a bot") without any date — seen live
  // after heavy use from one IP. The watch-page endpoint ("next") still
  // carries the date, but weighs ~400 KB instead of ~7 KB, so it is used only
  // then, and only NEXT_BUDGET times per page; past that, dates stay ranges
  // (the filter already keeps any video whose range overlaps).
  const NEXT_BUDGET = 40;
  // YouTube Music answers neither endpoint with a date: there, and only
  // there, the background may read the watch page (~1.6 MB) for a few videos.
  const PAGE_BUDGET = 40;
  let playerBlocked = false;
  let nextBudget = NEXT_BUDGET;
  let pageBudget = PAGE_BUDGET;

  // A new page of the single-page app starts with full budgets.
  function resetBudgets() {
    nextBudget = NEXT_BUDGET;
    pageBudget = PAGE_BUDGET;
  }

  function post(path, videoId, hl) {
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ context: { client: context(hl, 'US') }, videoId })
    });
  }

  async function nextEndpointYear(videoId) {
    if (nextBudget <= 0) return null;
    nextBudget--;
    const response = await post('/youtubei/v1/next?prettyPrint=false', videoId, 'en');
    if (!response.ok) return null;
    const text = await response.text();
    const match = text.match(/"dateText":\{"simpleText":"[^"]*?\b(19\d{2}|20\d{2})\b/);
    return match ? parseInt(match[1], 10) : null;
  }

  async function pagePlayerYear(videoId, light = false) {
    if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return null;
    try {
      if (!playerBlocked) {
        const response = await post('/youtubei/v1/player?prettyPrint=false', videoId, 'en');
        if (response.ok) {
          const data = await response.json();
          const micro = data && data.microformat && data.microformat.playerMicroformatRenderer;
          const year = yearOf(micro && (micro.publishDate || micro.uploadDate));
          if (year) return year;
          // Private and age-restricted videos answer LOGIN_REQUIRED as well:
          // only the bot check says anything about the next request.
          const status = data && data.playabilityStatus;
          if (status && status.status === 'LOGIN_REQUIRED' && /\bbot\b/i.test(status.reason || '')) playerBlocked = true;
          else if (status && status.status === 'LOGIN_REQUIRED') return null;
        }
      }
      return light ? null : await nextEndpointYear(videoId);
    } catch (e) {
      return null;
    }
  }

  // light: the year only labels a card, so the small request is enough; the
  // heavy fallbacks are for a year that decides what stays.
  async function resolveYear(videoId, { light = false } = {}) {
    const cached = await MG.sendMessage({ action: MG.MSG.YEAR_RESOLVE, videoId, cacheOnly: true });
    if (cached && cached.success && cached.year) return cached.year;
    const year = await pagePlayerYear(videoId, light);
    if (year) {
      MG.sendMessage({ action: MG.MSG.YEAR_REMEMBER, videoId, year });
      return year;
    }
    if (light) return null;
    const allowPage = location.hostname === 'music.youtube.com' && pageBudget-- > 0;
    const full = await MG.sendMessage({ action: MG.MSG.YEAR_RESOLVE, videoId, allowPage });
    return full && full.success ? full.year : null;
  }

  MG.innertube = { CLIENT_NAME, CLIENT_VERSION, URLS, context, resolveYear, pagePlayerYear, resetBudgets };

})();
