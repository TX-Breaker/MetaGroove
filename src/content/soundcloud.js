// MetaGroove SoundCloud content script, on the shared runtime.
// SoundCloud renders many different list layouts, so discovery is three-way:
// CSS selectors (lifecycle observer), a <time>-element scan and a "Spotlight"
// header scan — the two fallbacks run in ONE throttled pass instead of three
// perpetual intervals, and everything stops while the platform is off.
// Hiding is class-based (reversible) so live re-apply can restore tracks.
// Year parsing goes through the shared range parser (MG.parseYearRange), which
// fixes the off-by-one the relative-label floor used to cause here.

(async () => {
  'use strict';

  if (!(await MG.isPlatformEnabled('soundcloud'))) {
    return;
  }

  // === Configuration ===

  const TRACK_SELECTOR = 'li.soundList__item, div.soundList__item, li.compactTrackList__item, li.lazyLoadingList__listItem, li.trackList__item, li.searchList__item, li.userStream__item, div.soundBadge, .trackItem, div.visualSound, li.relatedTracks__item, .audibleTile, li.visualList__item, .userHome__spotlight .visualList__item, [class*="visualList__item"], a.soundTitle__title';

  // No bare `article` here: it also matches page furniture (the "457 likes /
  // View all" sidebar module was being hidden as if it were a track).
  const CONTAINER_SELECTOR = 'li.soundList__item, div.soundList__item, li.compactTrackList__item, li.lazyLoadingList__listItem, li.trackList__item, li.searchList__item, li.userStream__item, div.soundBadge, article.audibleTile, .visualSound';

  // The header of a track or playlist page: what the user opened on purpose is
  // never judged, whatever the filters say.
  const HERO_SELECTOR = '.fullHero, .fullListenHero, .fullHero__foreground, .fullListenHero__foreground, .l-listen-hero';

  const SET_ROW_SELECTOR = 'li.compactTrackList__item, li.trackList__item';

  const DISCOVERY_INTERVAL_MS = 2000;

  // === Global CSS for hidden tracks ===

  function injectGlobalCSS() {
    if (document.getElementById('metagroove-filter-css')) return;
    const style = document.createElement('style');
    style.id = 'metagroove-filter-css';
    style.textContent = `
      .metagroove-hidden,
      [data-metagroove-filtered="true"] {
        display: none !important;
        visibility: hidden !important;
        height: 0 !important;
        overflow: hidden !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
      }

      /* While auto-scrolling, filtered tracks keep their box so the page stays
         tall. Collapsing them first shrinks the document below the viewport,
         and SoundCloud's infinite loader then never fires again — discovery
         used to die at the first 40 tracks whenever a filter matched most of
         them. Their content is still hidden, so nothing leaks visually. */
      body.metagroove-scanning .metagroove-hidden,
      body.metagroove-scanning [data-metagroove-filtered="true"] {
        display: block !important;
        visibility: hidden !important;
        height: auto !important;
      }
    `;
    document.head.appendChild(style);
  }

  injectGlobalCSS();

  // === Runtime and state ===

  let rt = null;
  const scStats = { scanned: 0 };
  let discoveryInterval = null;

  // === Extraction ===

  function extractTrackData(trackNode) {
    try {
      // Specific classes first to avoid false positives (reposter names, time links).
      const titleEl = trackNode.querySelector('.trackItem__trackTitle, .soundTitle__title > span, .soundTitle__title, .soundBadge__title, .compactTrackListItem__content');
      const titleLinkFallback = trackNode.querySelector('a.soundTitle__title') ||
        Array.from(trackNode.querySelectorAll('a[href]')).find(a =>
          /\/(tracks|sets)\//.test(a.href) && !a.classList.contains('soundTitle__username')
        );
      const targetTitleEl = titleEl || titleLinkFallback;
      if (!targetTitleEl) return null;

      const artistEl = trackNode.querySelector('.trackItem__username, .soundTitle__username, .soundBadge__username, .compactTrackListItem__user');
      const durationEl = trackNode.querySelector('.trackItem__duration span, .soundBadge time, time, span[aria-label*="Duration"], .playbackTimeline__duration span:not(.sc-visuallyhidden)');

      const title = targetTitleEl.textContent.trim().toLowerCase();
      const artist = artistEl ? artistEl.textContent.trim().toLowerCase() : '';
      const duration = durationEl ? (MG.parseDuration(durationEl.textContent.trim()) || 0) : 0;

      return {
        title,
        channel: artist,
        duration,
        yearRange: extractYearRange(trackNode) || setYearRange(trackNode),
        hashtags: extractHashtags(trackNode)
      };
    } catch (error) {
      return null;
    }
  }

  // Range-aware parsing (shared with YouTube): a floored "12 anni fa" maps to
  // two candidate years and the engine keeps the track if either is wanted.
  // An HTML5 <time datetime="..."> is exact.
  function extractYearRange(trackNode) {
    for (const t of trackNode.querySelectorAll('time')) {
      const dt = t.getAttribute('datetime');
      if (dt) {
        const m = dt.match(/^(\d{4})/);
        if (m) {
          const year = parseInt(m[1], 10);
          return { min: year, max: year, exact: true };
        }
      }
    }

    for (const el of trackNode.querySelectorAll('time, span, div, a')) {
      const raw = el.textContent.trim();
      if (!raw) continue;
      const range = MG.relativeYearRange(raw);
      if (range) return range;
    }
    return null;
  }

  // The rows of a set's own list carry no date: they take the one shown by the
  // card or the page header of the set. Judged on their own they all counted as
  // "no date found", which left a set of the chosen years with an empty list.
  function setYearRange(trackNode) {
    if (!trackNode.matches(SET_ROW_SELECTOR)) return null;
    const set = trackNode.closest('.soundList__item') || document.querySelector(HERO_SELECTOR);
    const year = parseInt(set?.querySelector('time[datetime]')?.getAttribute('datetime'), 10);
    return year ? { min: year, max: year, exact: true } : null;
  }

  function extractHashtags(trackNode) {
    const hashtags = [];
    trackNode.querySelectorAll('a[href*="/tags/"]').forEach(link => {
      const href = link.getAttribute('href');
      const tagMatch = href && href.match(/\/tags\/([^\/\?]+)/);
      if (tagMatch) hashtags.push(tagMatch[1].toLowerCase());
    });
    if (hashtags.length === 0) {
      const plainTags = trackNode.textContent.match(/#(\w+)/g);
      if (plainTags) plainTags.forEach(t => hashtags.push(t.substring(1).toLowerCase()));
    }
    return hashtags;
  }

  // === Verified year badge ===

  function injectVerifiedYear(trackNode, year) {
    const timeEls = trackNode.querySelectorAll('time, .relativeTime, span[class*="at-"]');
    let targetEl = null;

    for (const el of timeEls) {
      if (el.querySelector('.metagroove-year')) return;
      if (/\d/.test(el.textContent) && /(ago|fa|jahren|years|anni)/i.test(el.textContent)) {
        targetEl = el;
        break;
      }
    }

    if (targetEl) {
      targetEl.appendChild(MG.pageUI.yearTag(year));
    }
  }

  // === Hide / show (reversible) ===

  function getRemovableContainer(node) {
    return node.closest(CONTAINER_SELECTOR) || node;
  }

  function hideTrack(node) {
    const targetNode = getRemovableContainer(node);
    if (!targetNode) return;
    targetNode.classList.add('metagroove-hidden');
    targetNode.setAttribute('data-metagroove-filtered', 'true');
  }

  function showTrack(node) {
    const targetNode = getRemovableContainer(node);
    if (!targetNode) return;
    targetNode.classList.remove('metagroove-hidden');
    targetNode.removeAttribute('data-metagroove-filtered');
  }

  // === Processing ===

  function processTrackNode(initialNode) {
    if (!rt.effective || !rt.effective.enabled) return;

    let node = initialNode;

    // When discovery caught a title element, ascend to its track container.
    if (node.tagName === 'A' || node.classList.contains('soundTitle__title')) {
      const container = node.closest('li') ||
                        node.closest('.visualSound') ||
                        node.closest('.soundList__item');
      if (!container) return;   // a title on its own is not a list item
      node = container;
    }
    // A side-column badge or a set row fills its list item: judge the item, once.
    if (node.classList.contains('soundBadge') || node.classList.contains('trackItem')) node = node.closest('li') || node;
    if (node.closest(HERO_SELECTOR) || node.querySelector(HERO_SELECTOR)) return;

    if (node.dataset.mgRev === String(rt.revision)) return;
    node.dataset.mgRev = String(rt.revision);

    const trackData = extractTrackData(node);
    if (!trackData) return;
    scStats.scanned++;

    const result = MG.evaluate(trackData, rt.effective.filters);
    if (result.hidden) {
      rt.markHidden(node, result, MG.yearCandidates(trackData));
    } else {
      rt.markShown(node, MG.yearCandidates(trackData));
      if (rt.prefs?.showYearBadge && trackData.yearRange && trackData.yearRange.exact) {
        injectVerifiedYear(node, trackData.yearRange.max);
      }
    }
    rt.reportStats();
  }

  // === Discovery fallbacks (one pass, one interval) ===

  // Scans visible date elements to find track containers the CSS selectors missed.
  function scanTimeElements() {
    const dateEls = [
      ...document.querySelectorAll('time'),
      ...document.querySelectorAll('span[class*="at-"]'),
      ...document.querySelectorAll('.relativeTime')
    ];

    dateEls.forEach(el => {
      const text = el.textContent.trim();
      if (!text.match(/\d+\s+(an|year|mes|mon|gior|day|week|sett|ore|hour|min|sec)/i)) {
        if (el.tagName !== 'TIME') return;
      }

      let container = el.closest('li') ||
                      el.closest('.visualSound') ||
                      el.closest('.audibleTile') ||
                      el.closest('.soundList__item') ||
                      el.closest('[role="listitem"]');

      if (!container) {
        // Manual ascent for layouts without standard wrappers.
        let parent = el.parentElement;
        for (let i = 0; i < 7; i++) {
          if (!parent || parent === document.body) break;
          if (parent.tagName === 'UL') break;
          if (parent.querySelector('.soundTitle__title')) {
            container = parent;
            const liCheck = parent.closest('li');
            if (liCheck) container = liCheck;
            break;
          }
          parent = parent.parentElement;
        }
      }

      // The selectors already found this item, or the item inside it.
      if (container && (container.matches(TRACK_SELECTOR) || container.querySelector(TRACK_SELECTOR))) return;

      if (container && !container.hasAttribute('data-mg-processed')) {
        container.setAttribute('data-mg-processed', 'true');
        processTrackNode(container);
      }
    });
  }

  // Finds "Spotlight" / "In evidenza" sections whose items use custom markup.
  function scanSpotlightTracks() {
    const xpath = "//*[contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'in evidenza') or contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'spotlight')]";
    const result = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);

    for (let i = 0; i < result.snapshotLength; i++) {
      const header = result.snapshotItem(i);
      if (header.offsetParent === null) continue;

      let container = header.nextElementSibling;
      if (!container) container = header.parentElement?.nextElementSibling;
      if (!container) container = header.parentElement?.parentElement?.nextElementSibling;
      if (!container) continue;

      const items = container.querySelectorAll('li, div > div');
      items.forEach(item => {
        // Only whole items the selectors missed: never a piece of a track, nor
        // a box around several.
        if (item.closest(CONTAINER_SELECTOR) || item.querySelector(TRACK_SELECTOR)) return;
        if (item.querySelector('.soundTitle__title')) {
          if (!item.hasAttribute('data-mg-processed')) {
            item.setAttribute('data-mg-processed', 'true');
            processTrackNode(item);
          }
        }
      });
    }
  }

  function startDiscovery() {
    stopDiscovery();
    discoveryInterval = setInterval(() => {
      if (!rt.effective || !rt.effective.enabled) return;
      scanTimeElements();
      scanSpotlightTracks();
    }, DISCOVERY_INTERVAL_MS);
  }

  function stopDiscovery() {
    if (discoveryInterval) { clearInterval(discoveryInterval); discoveryInterval = null; }
  }

  // === Scan (auto-scroll, an explicit action with a Stop) ===
  // SoundCloud lazy-loads; with active filters most items may end up hidden,
  // so scroll deep to give the user a meaningful amount of results.

  let scrollInterval = null;

  // Returns false when there is nothing to search for.
  function autoScroll() {
    if (scrollInterval) return true;
    if (!rt.effective?.enabled || !MG.schema.hasActiveFilters(rt.effective.filters)) return false;

    let lastHeight = 0;
    let sameHeightCount = 0;
    let scrollCount = 0;
    let lastProcessedCount = 0;
    const MAX_SCROLLS = 500;
    // SoundCloud needs a moment to answer each continuation request; the old
    // 15-tick (3 s) patience gave up while the fetch was still in flight.
    const IDLE_TICKS_BEFORE_STOP = 40;

    rt.setScanState({ state: 'running', mode: 'full', partial: false, stopReason: '' });
    document.body.classList.add('metagroove-scanning');

    scrollInterval = setInterval(() => {
      scrollCount++;
      const currentHeight = document.body.scrollHeight;
      const scrollPosition = window.scrollY + window.innerHeight;
      const currentProcessedCount = scStats.scanned;

      window.scrollBy(0, 1000);

      const isAtBottom = scrollPosition >= currentHeight - 200;

      // Hidden items shrink the page; only count "no progress" when nothing
      // new got processed either, to avoid stopping too early.
      if (currentProcessedCount > lastProcessedCount) {
        sameHeightCount = 0;
        lastProcessedCount = currentProcessedCount;
      } else if (currentHeight === lastHeight) {
        if (isAtBottom) sameHeightCount++;
      } else {
        sameHeightCount = 0;
        lastHeight = currentHeight;
      }

      if ((sameHeightCount >= IDLE_TICKS_BEFORE_STOP && isAtBottom) || scrollCount >= MAX_SCROLLS) {
        stopScan(scrollCount >= MAX_SCROLLS ? 'scroll_cap' : 'end_of_feed');
      }
    }, 200);
    return true;
  }

  // Stops the scroll and, when a reason is given, reports the outcome.
  function stopScan(reason) {
    if (!scrollInterval) return;
    clearInterval(scrollInterval);
    scrollInterval = null;
    document.body.classList.remove('metagroove-scanning');
    // Back to the top of the list the search scrolled, not of a new page.
    if (reason) window.scrollTo(0, 0);
    if (reason) {
      rt.setScanState({
        state: reason === 'cancelled' ? 'stopped' : 'done',
        partial: reason === 'scroll_cap',
        stopReason: reason === 'cancelled' ? MG.t('mgScanCancelled')
          : reason === 'scroll_cap' ? MG.t('mgScanPageLimit') : ''
      });
    }
  }

  // Resolves false when this page shows no track within ten seconds, or the
  // user has moved to another one.
  function waitForTracks() {
    const page = location.href;
    return new Promise((resolve) => {
      let left = 20;
      const checkTracks = () => {
        if (location.href !== page || left-- <= 0) return resolve(false);
        if (document.querySelector(TRACK_SELECTOR)) return resolve(true);
        setTimeout(checkTracks, 500);
      };
      checkTracks();
    });
  }

  // === Page description ===

  function detectPageType() {
    const p = location.pathname;
    if (p === '/' || p === '/stream') return 'home';
    if (p.startsWith('/search')) return 'search';
    // A user profile: /<handle> with optional /tracks, /sets, /albums ...
    if (/^\/[^/]+/.test(p) &&
        !['you', 'notifications', 'messages', 'pages', 'terms', 'jobs', 'imprint'].includes(p.split('/')[1])) {
      return p.includes('/tracks') ? 'channel-videos' : 'channel-other';
    }
    return 'other';
  }

  function capabilities() {
    return ['scan', 'hashtags', 'statusBadge'];
  }

  // The profile this page belongs to, for "+ add this channel".
  function pageInfo() {
    const type = detectPageType();
    if (type !== 'channel-videos' && type !== 'channel-other') return null;
    const el = document.querySelector('.profileHeaderInfo__userName, h2.profileHeaderInfo__userName, .profileHeader__info h2');
    // The heading also holds the "Verified" badge on its own line
    // ("Virtual Riot\n    Verified", seen live): keep the first line only.
    const channelName = el && el.textContent ? el.textContent.trim().split('\n')[0].trim() : '';
    if (!channelName) return null;
    return { channelName, channelKey: location.pathname.split('/')[1] || null };
  }

  // === Lifecycle hooks ===

  function onReady() {
    startDiscovery();
    if (!rt.effective || !rt.effective.enabled) {
      stopDiscovery();
    }
  }

  function onPrefs(before) {
    if (before.showYearBadge === rt.prefs.showYearBadge) return;
    document.querySelectorAll('.metagroove-year').forEach(el => el.remove());
    document.querySelectorAll('[data-mg-processed]').forEach(el => el.removeAttribute('data-mg-processed'));
    scStats.scanned = 0;   // the runtime judges the page again
  }

  function onReapply() {
    scStats.scanned = 0;
    document.querySelectorAll('[data-mg-processed]').forEach(el => el.removeAttribute('data-mg-processed'));
    document.querySelectorAll('.metagroove-year').forEach(el => el.remove());

    if (!rt.effective || !rt.effective.enabled) {
      stopDiscovery();
      stopScan();
      rt.setScanState({ state: 'idle' });
    } else {
      // A changed filter invalidates the previous scan result.
      const scan = rt.scanState();
      if (scan.state === 'running' || scan.state === 'done' || scan.state === 'stopped') {
        stopScan();
        rt.setScanState({ state: 'stale', partial: false, stopReason: MG.t('mgScanStale') });
      }
      startDiscovery();
    }
    rt.reportStats();
  }

  function onNavigate() {
    scStats.scanned = 0;
    stopScan();
    rt.setScanState({ state: 'idle' });
    // After the new page settles, run the configured scan (only in 'full').
    setTimeout(async () => {
      rt.rescanAll();
      if (rt.prefs?.channelScan?.defaultMode === 'full' &&
          MG.schema.hasActiveFilters(rt.effective?.filters)) {
        if (await waitForTracks()) autoScroll();
      }
    }, 1200);
  }

  function onStart() {
    // Automatic scan on page load, honouring the channelScan preference
    // (the migration maps the v2 always-scroll behaviour to 'full').
    if (rt.prefs?.channelScan?.defaultMode === 'full') {
      (async () => {
        if (MG.schema.hasActiveFilters(rt.effective?.filters)) {
          if (await waitForTracks()) autoScroll();
        }
      })();
    }
  }

  rt = MG.createFilterRuntime({
    platform: 'soundcloud',
    selectors: TRACK_SELECTOR,
    process: processTrackNode,
    hide: hideTrack,
    show: showTrack,
    // No navigation events: SoundCloud is a pushState SPA, the runtime polls.
    detectPageType,
    capabilities,
    pageInfo,
    cleanup: { hideReposts: 'data-mg-no-reposts' },
    getScanned: () => scStats.scanned,
    scan: {
      start: (mode) => mode === 'full' && autoScroll(),
      stop: () => { if (scrollInterval) stopScan('cancelled'); }
    },
    onReady,
    onReapply,
    onPrefs,
    onNavigate,
    onStart
  });

  rt.init();

})();
