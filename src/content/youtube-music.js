// MetaGroove YouTube Music content script, on the shared runtime.
// Year resolution is two-level: the local DOM first (artist/album pages show
// it), then a background fetch from youtube.com through the shared exact-year
// resolver (bounded concurrency, per-page budget; dates are cached for 180
// days — the header here used to claim 7). Cards without a real videoId are
// skipped instead of being tracked under a random id.

(async function () {
  'use strict';

  // YouTube Music is opt-in: disabled unless the user explicitly enabled it.
  if (!(await MG.isPlatformEnabled('youtubeMusic'))) {
    return;
  }

  const TRACK_SELECTORS = 'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer';

  // === Runtime and state ===

  let rt = null;
  const ytmStats = { scanned: 0 };
  const seenIds = new Set();
  const exactYears = new Map();     // videoId -> year resolved in background

  // === Year badge (new for YTM, parity with YouTube) ===

  function injectYearBadge(container, year) {
    if (container.querySelector('.metagroove-year')) return;
    const titleEl = container.querySelector('.flex-columns .title-column yt-formatted-string a, .flex-columns yt-formatted-string.title a, a.yt-simple-endpoint[href*="/watch?"]');
    if (!titleEl) return;
    titleEl.parentElement.appendChild(MG.pageUI.yearTag(year));
  }

  function removeYearBadge(container) {
    container.querySelectorAll('.metagroove-year').forEach(el => el.remove());
  }

  // === Extraction ===

  function extractTrackId(container) {
    const playButton = container.querySelector('ytmusic-play-button-renderer');
    if (playButton) {
      const videoId = playButton.getAttribute('video-id');
      if (videoId) return videoId;
    }

    const link = container.querySelector('a.yt-simple-endpoint');
    if (link?.href) {
      try {
        const url = new URL(link.href);
        const videoId = url.searchParams.get('v');
        if (videoId) return videoId;
      } catch (e) { /* invalid URL */ }
    }

    // No id, no card: a made-up id used to inflate the scanned counter and
    // re-fired a network lookup on every re-render.
    return null;
  }

  // Album and single cards play nothing by themselves: no video id, only the
  // page of the release and its year under the title ("2024", "Single • 2024").
  function extractRelease(container) {
    const href = container.querySelector('a[href*="browse/MPRE"]')?.getAttribute('href');
    const subtitle = container.querySelector('.subtitle')?.textContent.trim() || '';
    const year = subtitle.match(/(?:^|[•·]\s*)((?:19|20)\d{2})$/);
    return href && year ? { id: href.split('browse/')[1], year: Number(year[1]) } : null;
  }

  function extractTitle(container) {
    const titleFlexCol = container.querySelector(
      '.flex-columns .title-column yt-formatted-string a, .flex-columns yt-formatted-string.title a'
    );
    if (titleFlexCol?.textContent) {
      const title = titleFlexCol.textContent.trim();
      if (title.length > 1) return title.toLowerCase();
    }

    const playButton = container.querySelector('ytmusic-play-button-renderer');
    if (playButton) {
      const ariaLabel = playButton.getAttribute('aria-label');
      if (ariaLabel) {
        const playMatch = ariaLabel.match(/(?:Riproduci|Play)\s+(.+?)\s+(?:di|by|de|von)\s+/i);
        if (playMatch) return playMatch[1].trim().toLowerCase();
        const simpleMatch = ariaLabel.match(/(?:Riproduci|Play)\s+(.+)/i);
        if (simpleMatch) return simpleMatch[1].trim().toLowerCase();
      }
    }

    const firstLink = container.querySelector('a.yt-simple-endpoint[href*="/watch?"]');
    if (firstLink?.textContent) {
      const text = firstLink.textContent.trim();
      if (text.length > 2 && !/^\d+$/.test(text) && !/^\d+:\d+$/.test(text)) {
        return text.toLowerCase();
      }
    }

    return '';
  }

  function extractArtist(container) {
    const channelLink = container.querySelector('a.yt-simple-endpoint[href*="/channel/"]');
    if (channelLink?.textContent) {
      const artist = channelLink.textContent.trim();
      if (artist.length > 0) return artist.toLowerCase();
    }

    const secondaryCol = container.querySelector(
      '.secondary-flex-columns yt-formatted-string a, .flex-columns .secondary-flex-columns a'
    );
    if (secondaryCol?.textContent) {
      const artist = secondaryCol.textContent.trim();
      if (artist.length > 0) return artist.toLowerCase();
    }

    const allLinks = container.querySelectorAll('a.yt-simple-endpoint');
    if (allLinks.length > 1) {
      const artistCandidate = allLinks[1].textContent.trim();
      if (artistCandidate.length > 0 && !/^\d+$/.test(artistCandidate)) {
        return artistCandidate.toLowerCase();
      }
    }

    return '';
  }

  function extractDuration(container) {
    const parse = (text) => {
      const match = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      if (!match) return null;
      const hours = match[3] ? parseInt(match[1], 10) : 0;
      const minutes = match[3] ? parseInt(match[2], 10) : parseInt(match[1], 10);
      const seconds = match[3] ? parseInt(match[3], 10) : parseInt(match[2], 10);
      const totalSeconds = hours * 3600 + minutes * 60 + seconds;
      return totalSeconds > 0 && totalSeconds < 10800 ? totalSeconds : null;
    };

    const fixedColSelectors = [
      '.fixed-columns yt-formatted-string',
      '.fixed-columns span',
      'ytmusic-responsive-list-item-renderer .fixed-columns yt-formatted-string',
      'ytmusic-responsive-list-item-renderer .fixed-columns span',
      '.fixed-columns',
      '[class*="fixed"] yt-formatted-string',
      '[class*="fixed"] span'
    ];

    for (const selector of fixedColSelectors) {
      for (const el of container.querySelectorAll(selector)) {
        const duration = parse(el.textContent?.trim() || '');
        if (duration) return duration;
      }
    }

    const allElements = Array.from(container.querySelectorAll('yt-formatted-string, span, div, a'));
    for (const el of allElements) {
      const text = el.textContent?.trim() || '';
      if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(text)) {
        const duration = parse(text);
        if (duration) return duration;
      }
    }

    for (const el of allElements) {
      const duration = parse(el.textContent?.trim() || '');
      if (duration) return duration;
    }

    return null;
  }

  function extractYearFromDOM(container) {
    const currentYear = new Date().getFullYear();
    const allText = container.querySelectorAll('yt-formatted-string, span, div, a');

    // Pattern "Album • YYYY", "EP • YYYY", "Single • YYYY"
    for (const el of allText) {
      const text = el.textContent?.trim() || '';
      const releaseMatch = text.match(/(?:Album|EP|Single|Singolo|Álbum)\s*[•·]\s*(19[5-9]\d|20[0-2]\d|20[3-4]\d)/i);
      if (releaseMatch) {
        const year = parseInt(releaseMatch[1], 10);
        if (year <= currentYear) return year;
      }
    }

    // Any plausible year, ignoring track numbers before a colon (e.g. "3:42").
    for (const el of allText) {
      const text = el.textContent?.trim() || '';
      const ariaLabel = el.getAttribute('aria-label') || '';

      for (const searchText of [text, ariaLabel]) {
        const yearMatch = searchText.match(/\b(19[5-9]\d|20[0-4]\d)\b/);
        if (yearMatch) {
          const year = parseInt(yearMatch[1], 10);
          const colonPos = searchText.indexOf(':');
          const yearPos = searchText.indexOf(yearMatch[1]);
          if (colonPos === -1 || yearPos > colonPos + 3) {
            if (year >= MG.schema.YEAR_FLOOR && year <= currentYear) return year;
          }
        }
      }
    }

    return null;
  }

  function extractTrackData(container, trackId) {
    const data = {
      videoId: trackId,
      title: extractTitle(container),
      channel: extractArtist(container),
      duration: extractDuration(container),
      year: extractYearFromDOM(container)
    };
    const resolved = exactYears.get(trackId);
    if (!data.year && resolved) data.year = resolved;
    return data;
  }

  // === Processing ===

  function processTrackNode(trackNode) {
    try {
      if (!rt.judging()) return;
      // What the search box suggests while typing is not part of the page.
      if (trackNode.closest('ytmusic-search-box, ytmusic-search-suggestions-section')) return;

      let trackId = extractTrackId(trackNode);
      const release = trackId ? null : extractRelease(trackNode);
      if (release) trackId = release.id;
      if (!trackId) return;

      const rev = String(rt.revision);
      if (trackNode.dataset.mgVid === trackId && trackNode.dataset.mgRev === rev) return;
      trackNode.dataset.mgVid = trackId;
      trackNode.dataset.mgRev = rev;

      const firstSeen = !seenIds.has(trackId);
      if (firstSeen) {
        seenIds.add(trackId);
        ytmStats.scanned++;
      }

      const trackData = release
        ? { title: trackNode.querySelector('.title')?.textContent.trim().toLowerCase() || '', channel: '', duration: null, year: release.year }
        : extractTrackData(trackNode, trackId);

      // Fallback: ask the background to resolve the year from youtube.com.
      // Only worth it when the year matters (filter on or badges on).
      if (!trackData.year &&
          (rt.activeFilters().year.enabled || rt.prefs?.showYearBadge)) {
        yearResolver.queueResolve(trackId);
      }

      const result = MG.evaluate(trackData, rt.activeFilters());
      if (result.hidden) {
        rt.markHidden(trackNode, result, MG.yearCandidates(trackData));
      } else {
        rt.markShown(trackNode, MG.yearCandidates(trackData));
        if (rt.prefs?.showYearBadge && trackData.year) {
          injectYearBadge(trackNode, trackData.year);
        }
      }
      rt.reportStats();
    } catch (error) {
      console.error('MetaGroove YTM: track processing error', error);
    }
  }

  // === Exact-year resolver (shared, bounded) ===

  const yearResolver = MG.yt.createYearResolver({
    // Cache first, then the page's own request, then background fallbacks.
    lookup: (videoId) => MG.innertube.resolveYear(videoId),
    apply: (videoId, year) => {
      exactYears.set(videoId, year);
      for (const node of document.querySelectorAll(`[data-mg-vid="${CSS.escape(videoId)}"]`)) {
        removeYearBadge(node);
        const trackData = extractTrackData(node, videoId);
        const result = MG.evaluate(trackData, rt.activeFilters());
        if (result.hidden) {
          rt.markHidden(node, result, MG.yearCandidates(trackData));
        } else {
          rt.markShown(node, MG.yearCandidates(trackData));
          if (rt.prefs?.showYearBadge) injectYearBadge(node, year);
        }
      }
      rt.reportStats();
    },
    budget: 400,
    concurrency: 4
  });

  // === Page description ===

  function detectPageType() {
    const p = location.pathname;
    if (p === '/watch') return 'watch';
    if (p === '/' || p.startsWith('/home')) return 'home';
    if (p.startsWith('/search')) return 'search';
    if (p.startsWith('/playlist') || p.startsWith('/album')) return 'playlist';
    if (p.startsWith('/library') || p.startsWith('/channel')) return 'feed';
    return 'other';
  }

  function capabilities() {
    return ['yearBadge', 'statusBadge'];
  }

  // === Lifecycle hooks ===

  function onPrefs(before) {
    if (before.showYearBadge !== rt.prefs.showYearBadge) removeYearBadgeAll();
  }

  function onReapply() {
    ytmStats.scanned = 0;
    seenIds.clear();
    exactYears.clear();
    yearResolver.reset();
    removeYearBadgeAll();
    rt.reportStats();
  }

  function removeYearBadgeAll() {
    document.querySelectorAll('.metagroove-year').forEach(el => el.remove());
  }

  function onNavigate() {
    ytmStats.scanned = 0;
    seenIds.clear();
    yearResolver.reset();
    rt.setScanState({ state: 'idle' });
    setTimeout(() => rt.rescanAll(), 1200);
  }

  rt = MG.createFilterRuntime({
    platform: 'youtube-music',
    selectors: TRACK_SELECTORS,
    process: processTrackNode,
    // Year labels are not a filter: they stay in tabs where MetaGroove is off.
    readsWhenOff: (prefs) => !!prefs.showYearBadge,
    hide: (node) => {
      node.style.display = 'none';
      node.setAttribute('data-metagroove-hidden', 'true');
    },
    show: (node) => {
      node.style.display = '';
      node.removeAttribute('data-metagroove-hidden');
    },
    // yt-navigate-finish fires on music.youtube.com too.
    navigationEvents: ['yt-navigate-finish'],
    detectPageType,
    capabilities,
    getScanned: () => ytmStats.scanned,
    onReapply,
    onPrefs,
    onNavigate
  });

  rt.init();

})();
