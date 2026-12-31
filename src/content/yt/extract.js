// MetaGroove YouTube extraction: selectors and card → data readers. Pure
// DOM reading, no state. Registered as MG.yt.extract.
//
// YouTube shipped two markup generations side by side; as of September 2026 the
// channel grid and the watch sidebar serve *only* the lockup one (measured:
// ytd-grid-video-renderer / ytd-video-renderer / ytd-compact-video-renderer all
// return 0). The legacy selectors are kept as a fallback for surfaces that may
// still lag, but lockup is the live path:
//   legacy : ytd-*-renderer cards, a#thumbnail links, #metadata-line spans,
//            ytd-thumbnail-overlay-time-status-renderer durations,
//            yt-chip-cloud-chip-renderer chips
//   lockup : yt-lockup-view-model cards, content-id-<videoId> classes,
//            .ytContentMetadataViewModelMetadataText metadata,
//            .ytBadgeShapeText durations,
//            chip-view-model > button[aria-selected] chips
// Every extractor tries legacy selectors first, then lockup, then a generic
// fallback, so either generation keeps working.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createExtract = function () {

  const VIDEO_SELECTORS = [
    'ytd-rich-item-renderer',           // homepage/channel grid (legacy + lockup wrapper)
    'ytd-video-renderer',               // search results (legacy)
    'ytd-grid-video-renderer',          // channel videos (legacy)
    'ytd-compact-video-renderer',       // watch sidebar (legacy)
    'yt-lockup-view-model'              // 2025+ cards (search, sidebar, grids)
  ].join(', ');

  const WRAPPER_SELECTORS = 'ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer';

  // Broad selector list covers legacy Chrome/Firefox markup plus lockup.
  const METADATA_SELECTORS = [
    '#metadata-line span',
    '.ytd-video-meta-block span',
    '.inline-metadata-item',
    '#metadata-line .inline-metadata-item',
    '.ytd-video-meta-block .inline-metadata-item',
    '.ytContentMetadataViewModelMetadataText'
  ].join(', ');

  // A lockup card may live inside a legacy wrapper (rich grid): always hide
  // the outermost card so the grid cell collapses.
  function normalizeContainer(node) {
    return node.closest(WRAPPER_SELECTORS) || node;
  }

  // Counting VIDEO_SELECTORS directly double-counts grid videos (the lockup
  // card sits inside a legacy wrapper); the real card count is the larger of
  // the two generations.
  // YouTube keeps the pages it navigated away from in the DOM, hidden
  // (ytd-page-manager > ytd-browse[hidden] …). Anything that reads "the
  // page" must look at the visible one: the first chip bar or grid in the
  // document can belong to the previous page (seen live: a stale "Newest"
  // chip bar inverted the channel search's early stop).
  function activeRoot() {
    return document.querySelector('ytd-page-manager > :not([hidden])') || document;
  }

  function isOnInactivePage(node) {
    return !!(node && node.closest && node.closest('ytd-page-manager > [hidden]'));
  }

  function domCardCount() {
    const root = activeRoot();
    return Math.max(
      root.querySelectorAll(WRAPPER_SELECTORS).length,
      root.querySelectorAll('yt-lockup-view-model').length
    );
  }

  function extractVideoId(container) {
    // Lockup: the host div carries a content-id-<videoId> class.
    const idHost = container.classList?.toString().includes('content-id-')
      ? container
      : container.querySelector('[class*="content-id-"]');
    if (idHost) {
      const cls = Array.from(idHost.classList).find(c => c.startsWith('content-id-'));
      if (cls) return cls.slice('content-id-'.length);
    }

    // Legacy: thumbnail anchor.
    const thumbnail = container.querySelector('a#thumbnail, a.ytd-thumbnail');
    if (thumbnail?.href) {
      try {
        const videoId = new URL(thumbnail.href).searchParams.get('v');
        if (videoId) return videoId;
      } catch (e) { /* invalid URL */ }
    }

    // Generic: any watch link.
    const watchLink = container.querySelector('a[href*="watch?v="]');
    if (watchLink?.href) {
      try {
        const videoId = new URL(watchLink.href, location.origin).searchParams.get('v');
        if (videoId) return videoId;
      } catch (e) { /* invalid URL */ }
    }

    // Shorts.
    const shortsLink = container.querySelector('a[href*="/shorts/"]');
    if (shortsLink) {
      const m = shortsLink.getAttribute('href').match(/\/shorts\/([\w-]+)/);
      if (m) return m[1];
    }

    const videoIdAttr = container.querySelector('[data-video-id]');
    if (videoIdAttr) return videoIdAttr.getAttribute('data-video-id');

    return null;
  }

  function extractTitle(container) {
    const titleEl = container.querySelector('#video-title, #video-title-link, h3 a, h3');
    if (titleEl) {
      const text = titleEl.textContent.trim();
      if (text) return text.toLowerCase();
    }
    const watchLink = container.querySelector('a[href*="watch?v="][title]');
    if (watchLink) return watchLink.getAttribute('title').trim().toLowerCase();
    return '';
  }

  // Patterns that mark a metadata text as something other than a channel name.
  const NOT_CHANNEL = /\d\s*(visualizzazioni|views|vues|aufrufe|visualizaciones|visualizações|weergaven|wyświetleń|просмотр|görüntüleme|回視聴|次观看|visningar)|^\d+[.,]?\d*\s*(k|m|b|mln|mila)?\s*$|\b(fa|ago|vor|hace)\b|^\d{1,2}:\d{2}/i;

  function extractChannel(container) {
    const channelSelectors = [
      'ytd-channel-name a',
      '#channel-name a',
      '#text.ytd-channel-name',
      '.ytd-channel-name #text'
    ];
    for (const selector of channelSelectors) {
      const channelEl = container.querySelector(selector);
      if (channelEl) return channelEl.textContent.trim().toLowerCase();
    }

    // Lockup: an /@handle or /channel/ link when present.
    const handleLink = container.querySelector('a[href^="/@"], a[href*="/channel/"]');
    if (handleLink?.textContent.trim()) {
      return handleLink.textContent.trim().toLowerCase();
    }

    // Lockup fallback: the first metadata row that is not views/date/duration
    // (watch sidebar shows ["Channel", "85K views", "8 months ago"]).
    for (const span of container.querySelectorAll('.ytContentMetadataViewModelMetadataText')) {
      const text = span.textContent.trim();
      if (text && !NOT_CHANNEL.test(text) && !MG.hasRelativeDate(text)) {
        return text.toLowerCase();
      }
    }

    return '';
  }

  // Our own "(2012–2013)" badge lives inside the metadata span, and
  // parseYearRange() treats any 4-digit year as exact — so re-reading a badged
  // card would turn an honest range back into a confident wrong year. Always
  // read metadata with our injected text removed.
  function metadataText(el) {
    const badge = el.querySelector('.metagroove-year');
    if (!badge) return el.textContent.trim();
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.metagroove-year').forEach(n => n.remove());
    return clone.textContent.trim();
  }

  // Grid cards only expose a floored relative label ("13 anni fa"), which maps
  // to two possible calendar years. Returns { min, max, exact } or null;
  // the exact-year resolver upgrades the ambiguous ones to a single year.
  function extractYearRange(container) {
    const scopes = [METADATA_SELECTORS, '#info span, #date-text yt-formatted-string'];
    for (const selector of scopes) {
      for (const span of container.querySelectorAll(selector)) {
        const text = metadataText(span);
        const range = MG.relativeYearRange(text);
        if (range) return range;
      }
    }
    return null;
  }

  function extractDuration(container) {
    // Legacy badge.
    const legacyEl = container.querySelector('ytd-thumbnail-overlay-time-status-renderer span, #text');
    if (legacyEl) {
      const duration = MG.parseDuration(legacyEl.textContent.trim());
      if (duration) return duration;
    }

    // Lockup badge.
    for (const el of container.querySelectorAll('.ytBadgeShapeText, [class*="BadgeShapeText"]')) {
      const text = el.textContent.trim();
      if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(text)) {
        return MG.parseDuration(text);
      }
    }

    return null;
  }

  // The channels behind the video being watched. A collaboration shows one
  // link without an address, "Virtual Riot and Lunacy", in the page's language.
  const NAME_SEPARATOR = /\s*(?:,|、|&|\s(?:and|e|y|et|und|en|och|og|i|ve|и|і|та)\s|和|및)\s*/i;

  function ownerNames() {
    const owner = document.querySelector('ytd-watch-metadata #owner, ytd-video-owner-renderer');
    if (!owner) return [];
    const link = [...owner.querySelectorAll('a')].find(a => a.textContent.trim());
    if (!link) return [];
    const text = link.textContent.trim().replace(/\s+/g, ' ');
    return link.getAttribute('href') ? [text] : text.split(NAME_SEPARATOR).filter(Boolean);
  }

  // What is not a finished video: 'live', 'upcoming' (premieres and scheduled
  // streams), 'mix', or null. Read from ids, classes and attributes, never
  // from words, which change with the page's language. A recorded stream is a
  // normal video.
  const LIVE_BADGES = '.ytBadgeShapeThumbnailLive, .ytBadgeShapeLive, [overlay-style="LIVE"]';

  function extractKind(container, videoId) {
    if (/^RD/.test(videoId || '')) return 'mix';
    const onCard = (el) => !el.closest('yt-avatar-shape, yt-decorated-avatar-view-model, #channel-thumbnail, #channel-info');
    if ([...container.querySelectorAll(LIVE_BADGES)].some(onCard)) return 'live';
    if (container.querySelector('[overlay-style="UPCOMING"]')) return 'upcoming';
    // A thumbnail badge holds the length; one without a digit on a video that
    // is neither live nor a Short says it has not started yet.
    if (container.querySelector('a[href*="/shorts/"]')) return null;
    const badges = [...container.querySelectorAll('.ytBadgeShapeThumbnailBadge')].map(el => el.textContent.trim()).filter(Boolean);
    return badges.length && !badges.some(text => /\p{N}/u.test(text)) ? 'upcoming' : null;
  }

  function extractData(container, videoId) {
    return {
      videoId,
      kind: extractKind(container, videoId),
      title: extractTitle(container),
      channel: extractChannel(container),
      yearRange: extractYearRange(container),
      duration: extractDuration(container)
    };
  }

  MG.yt.extract = {
    VIDEO_SELECTORS,
    WRAPPER_SELECTORS,
    METADATA_SELECTORS,
    normalizeContainer,
    activeRoot,
    isOnInactivePage,
    domCardCount,
    extractVideoId,
    extractTitle,
    extractChannel,
    extractYearRange,
    extractDuration,
    extractKind,
    metadataText,
    ownerNames,
    extractData
  };

  return MG.yt.extract;

};
