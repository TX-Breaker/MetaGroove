// MetaGroove YouTube channel scan: smart sorting-tab selection and the
// "load everything" auto-scroll, now behind explicit scan/start|stop actions.
//
// Behaviour changes against v2: a channel scan is an
// action, not a side effect of saving filters. It auto-starts on page load
// only when prefs.channelScan.defaultMode says so ('full' / 'index'; the v2→v3
// migration maps the old eager default to 'full', so existing users keep the
// behaviour). Changing filters while a scan runs does NOT restart it: the scan
// is invalidated and reported as 'stale' so the UI can offer a rerun.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createScan = function (ctx) {

  // Cross-browser guards for the eager scroll (performance.memory is Chrome
  // only). Measured live on a 23k-video channel: ~1900 processed videos cost
  // ~650 MB of JS heap after GC, with transient GC peaks well above. Stop
  // while the tab is still healthy.
  const DOM_CARD_GUARD = 2500;       // real cards still in the DOM
  const PROCESSED_GUARD = 3500;      // total videos discovered in one scan
  // The feed is sorted, so once this many consecutive videos sit past the
  // wanted range nothing below can match.
  const EARLY_STOP_WINDOW = 8;
  // Ticks of 400 ms without a new video: one short wait is the end of a list
  // that has nothing left to load, a long one is YouTube not answering.
  const IDLE_TICKS = 12;
  const STALL_TICKS = 75;

  let hasAutoSelectedTab = false;    // smart sorting tab: once per page view
  let scrollActive = false;
  let scrollDone = false;
  let selfChipClickAt = 0;           // timestamp of our own synthetic chip click
  let recentYears = [];
  // Cards of the feed a sort chip is replacing. YouTube marks the new chip
  // before it swaps the grid, so their years say nothing about where the new
  // order is: they used to end a search on its first tick.
  const staleIds = new Set();
  let scrollInterval = null;

  // === Smart sorting tab ===
  // On /videos channel pages with a year filter, pre-select "Oldest"/"Newest"
  // so the wanted era loads first: searching 2014 on a channel posting since
  // 2013 must start from the oldest videos, not from today.

  function selectSmartSortingTab() {
    return new Promise((resolve) => {
      if (hasAutoSelectedTab) return resolve(false);
      if (!window.location.pathname.includes('/videos')) return resolve(false);
      const effective = ctx.getEffective();
      if (!effective || !effective.enabled) return resolve(false);
      // The automatic click is a preference, not a reflex (v2 had no setting).
      if (ctx.getPrefs()?.autoPickSortOrder === false) return resolve(false);

      const yearFilter = effective.filters?.year;
      if (!yearFilter || !yearFilter.enabled) return resolve(false);

      const currentYear = new Date().getFullYear();
      // If the wanted range ends well in the past, walking from the oldest
      // video is far cheaper than scrolling down from today.
      const maxYear = yearFilter.max ?? currentYear;
      const targetTab = maxYear < currentYear - 2 ? 'oldest' : 'newest';

      const bar = ctx.chips.getSortChipBar();
      if (!bar) {
        ctx.log('sort chip bar not found');
        return resolve(false);
      }

      const chips = ctx.chips.getChips(bar);
      for (let i = 0; i < chips.length; i++) {
        const chip = chips[i];
        if (ctx.chips.sortOrderOfChip(chip, i, chips.length) !== targetTab) continue;

        hasAutoSelectedTab = true;
        if (chip.selected) {
          ctx.log(`sort tab "${chip.text}" already selected`);
          return resolve(false);
        }

        ctx.log(`auto-selecting sort tab "${chip.text}" (target: ${targetTab})`);
        ctx.resetProcessed();
        markStale();
        selfChipClickAt = Date.now();
        chip.click();

        // Give YouTube time to swap the feed before anything else runs.
        setTimeout(() => {
          ctx.rescanAll();
          resolve(true);
        }, 1200);
        return;
      }

      resolve(false);
    });
  }

  // Whether our own synthetic chip click is still settling (the page-level
  // click listener must not treat it as a user action).
  function isSelfChipClick() {
    return Date.now() - selfChipClickAt < 3000;
  }

  // === Early stop heuristics ===

  // Called just before a sort chip swaps the feed.
  function markStale() {
    recentYears = [];
    MG.yt.extract.activeRoot().querySelectorAll('ytd-rich-item-renderer').forEach(card => {
      const id = MG.yt.extract.extractVideoId(card);
      if (id) staleIds.add(id);
    });
  }

  function trackYearForEarlyStop(year, videoId) {
    if (staleIds.has(videoId)) return;
    recentYears.push(year);
    if (recentYears.length > EARLY_STOP_WINDOW) recentYears.shift();
  }

  // True while the feed is still showing videos on the near side of the wanted
  // range — everything seen recently is older than min (oldest-first) or newer
  // than max (newest-first).
  function isBeforeWantedEra() {
    const yearFilter = ctx.getEffective()?.filters?.year;
    if (!yearFilter?.enabled || recentYears.length < 4) return false;
    const order = ctx.chips.getCurrentSortOrder();
    const minYear = yearFilter.min || MG.schema.YEAR_FLOOR;
    const maxYear = yearFilter.max ?? new Date().getFullYear();
    if (order === 'oldest') return recentYears.every(y => y < minYear);
    if (order === 'newest') return recentYears.every(y => y > maxYear);
    return false;
  }

  function shouldStopEarly() {
    const yearFilter = ctx.getEffective()?.filters?.year;
    if (!yearFilter?.enabled || recentYears.length < EARLY_STOP_WINDOW) return false;

    const order = ctx.chips.getCurrentSortOrder();
    const minYear = yearFilter.min || MG.schema.YEAR_FLOOR;
    const maxYear = yearFilter.max ?? new Date().getFullYear();
    if (order === 'newest') {
      // Feed runs newest -> oldest: once everything is older than the range,
      // nothing further down can match.
      return recentYears.every(y => y < minYear);
    }
    if (order === 'oldest') {
      return recentYears.every(y => y > maxYear);
    }
    return false;
  }

  function heapPressure() {
    const mem = performance.memory; // Chrome only
    if (!mem) return false;
    return mem.usedJSHeapSize > 1024 * 1024 * 1024;
  }

  // === Runaway-loading guard ===
  // With most cards hidden the page stays short, YouTube's continuation
  // spinner stays on screen and YouTube fetches page after page by itself —
  // measured on @TheThizzler: ~35 videos/s and +7 MB of heap per second with
  // no scrolling at all, in the default mode. Outside an explicit search,
  // YouTube may load at most AUTO_LOAD_BUDGET videos without the user
  // scrolling; then its loader is paused by hiding the continuation element
  // (it only fetches when that element is on screen). Scrolling, navigating,
  // changing filters or starting a search resumes it.
  const AUTO_LOAD_BUDGET = 300;
  let loadedAtInteraction = 0;
  let feedPaused = false;

  function continuations() {
    return MG.yt.extract.activeRoot().querySelectorAll('ytd-continuation-item-renderer');
  }

  function hideContinuations() {
    continuations().forEach(el => {
      if (el.dataset.mgPaused) return;
      el.dataset.mgPaused = '1';
      el.style.display = 'none';
    });
  }

  function pauseFeed(report) {
    if (!feedPaused) {
      feedPaused = true;
      ctx.log(`auto-load paused after ${ctx.counters.scanned} videos`);
      if (report) {
        ctx.runtime.setScanState({
          state: 'stopped', mode: 'progressive', partial: true,
          stopReason: MG.t('mgAutoLoadPaused', [String(ctx.counters.scanned)])
        });
      }
    }
    hideContinuations();
  }

  function resumeFeed() {
    // The "paused" notice only describes the pause: drop it once loading resumes.
    const scan = ctx.scanState();
    if (feedPaused && scan.mode === 'progressive' && scan.state === 'stopped') {
      ctx.runtime.setScanState({ state: 'idle', mode: null, partial: false, stopReason: '' });
    }
    feedPaused = false;
    loadedAtInteraction = ctx.counters.scanned;
    document.querySelectorAll('ytd-continuation-item-renderer[data-mg-paused]').forEach(el => {
      el.style.display = '';
      delete el.dataset.mgPaused;
    });
  }

  // Called after every processed batch.
  function checkAutoLoad() {
    if (scrollActive || ctx.channelIndex.running) return;
    const effective = ctx.getEffective();
    if (!effective || !effective.enabled) return;
    if (feedPaused) { hideContinuations(); return; }   // YouTube may render a new one
    if (ctx.counters.scanned - loadedAtInteraction > AUTO_LOAD_BUDGET) pauseFeed(true);
  }

  // Counters restart (navigation, sort chip): so does the budget.
  function resetAutoLoad() {
    loadedAtInteraction = 0;
  }

  // Only real user gestures count; the channel search scrolls with
  // window.scrollBy, which fires none of these.
  function onUserScroll(event) {
    if (event.type === 'keydown' && !['PageDown', 'End', 'ArrowDown', ' ', 'Spacebar'].includes(event.key)) return;
    if (feedPaused) resumeFeed();
    else loadedAtInteraction = ctx.counters.scanned;
  }
  ['wheel', 'touchmove', 'keydown'].forEach(type => window.addEventListener(type, onUserScroll, { passive: true, capture: true }));

  // === Scan lifecycle ===

  function reportRunning() {
    ctx.runtime.setScanState({ state: 'running', partial: false, stopReason: '' });
    ctx.statusBadge.update('processing');
  }

  function finish(reason) {
    if (scrollInterval) { clearInterval(scrollInterval); scrollInterval = null; }
    scrollActive = false;
    ctx.setScanning(false);
    // "early stop" and "end of feed" mean the search finished; everything
    // else means it was cut short and the result is partial.
    const complete = reason === 'early_stop' || reason === 'end_of_feed';
    ctx.runtime.setScanState({
      state: complete ? 'done' : 'stopped',
      partial: !complete,
      stopReason: localizeReason(reason)
    });
    ctx.log(`eager load: stopped (${reason}) — ${ctx.counters.scanned} videos processed`);
    window.scrollTo(0, 0);
    // Whatever ended the search, YouTube must not keep loading on its own
    // behind it (it would, with everything hidden). Scrolling resumes it.
    if (reason !== 'settings_changed') pauseFeed(false);
    ctx.statusBadge.update('ready');
  }

  function localizeReason(reason) {
    switch (reason) {
      case 'early_stop': return MG.t('mgScanEarlyStop');
      case 'end_of_feed': return MG.t('mgScanEndOfFeed');
      case 'end_of_channel': return MG.t('mgScanEndOfChannel');
      case 'past_wanted_years': return MG.t('mgScanPastWantedYears');
      case 'cancelled': return MG.t('mgScanCancelled');
      case 'stalled': return MG.t('mgScanStalled');
      case 'scroll_cap':
      case 'page_limit': return MG.t('mgScanPageLimit');
      case 'memory_heap':
      case 'memory_processed':
      case 'memory_dom':
        return MG.t('mgScanMemoryGuard');
      default: return reason || '';
    }
  }

  // "Load everything": auto-scroll to force YouTube's lazy loader to render
  // the whole channel, so every video gets discovered and filtered.
  // Returns false when there is nothing to search here.
  function startFull() {
    if (scrollActive || scrollDone) return true;
    const effective = ctx.getEffective();
    if (!effective || !effective.enabled) return false;
    if (window.location.pathname === '/watch') return false;
    // Nothing to look for means nothing to scroll for.
    if (!MG.schema.hasActiveFilters(effective.filters)) {
      ctx.log('eager load: skipped, no active filters');
      return false;
    }

    scrollActive = true;
    scrollDone = true;
    ctx.setScanning(true);
    recentYears = [];

    let lastHeight = 0;
    let sameHeightCount = 0;
    let scrollCount = 0;
    let lastProcessedCount = 0;
    // With DOM pruning the page stays light, so the cap can be generous;
    // at 400ms per tick this allows roughly 13 minutes of scrolling.
    const MAX_SCROLLS = 2000;

    ctx.log('eager load: auto-scroll started');
    reportRunning();

    scrollInterval = setInterval(() => {
      const current = ctx.getEffective();
      if (!current || !current.enabled) return finish('settings_changed');

      scrollCount++;
      const currentHeight = document.documentElement.scrollHeight;
      // Before the wanted era there is nothing to look at, only distance to
      // cover: on a channel sorted oldest-first, a 2013 filter has to get past
      // every 2010-2012 upload first. Jump a screenful at a time there, and
      // only crawl once the era is actually in view.
      if (isBeforeWantedEra()) {
        window.scrollTo(0, document.documentElement.scrollHeight);
      } else {
        window.scrollBy(0, 2000);
      }

      if (ctx.counters.scanned > lastProcessedCount) {
        sameHeightCount = 0;
        lastProcessedCount = ctx.counters.scanned;
      } else if (currentHeight === lastHeight) {
        sameHeightCount++;
      } else {
        sameHeightCount = 0;
        lastHeight = currentHeight;
      }

      if (shouldStopEarly()) return finish('early_stop');
      if (heapPressure()) return finish('memory_heap');
      if (ctx.counters.scanned > PROCESSED_GUARD) return finish('memory_processed');
      if (scrollCount % 10 === 0 && MG.yt.extract.domCardCount() > DOM_CARD_GUARD) {
        return finish('memory_dom');
      }
      // A continuation still in the grid means the list goes on, whatever the
      // silence: scrolling away and back makes YouTube's loader look again.
      if (sameHeightCount >= IDLE_TICKS) {
        if (!continuations().length) return finish('end_of_feed');
        if (sameHeightCount >= STALL_TICKS) return finish('stalled');
        if (sameHeightCount % IDLE_TICKS === 0) window.scrollBy(0, -3000);
      }
      if (scrollCount >= MAX_SCROLLS) return finish('scroll_cap');
    }, 400);
    return true;
  }

  // Entry point for scan/start { mode } and for the automatic start on page
  // load (prefs.channelScan.defaultMode).
  function start(mode) {
    if (mode === 'index') return ctx.channelIndex.start();
    resumeFeed();
    // An explicit start (or "Try again") may run again on the same page.
    if (mode === 'full') { scrollDone = false; return startFull(); }
    // 'progressive' means "filter whatever the page renders" — there is no
    // scan to run, only the always-on observer (with YouTube's loader resumed).
    ctx.runtime.setScanState({ state: 'done', partial: false, mode });
    return true;
  }

  function stop() {
    if (scrollActive) finish('cancelled');
    ctx.channelIndex.abort();
  }

  // A filter change invalidates the current or last scan result; the scan is
  // never restarted from here (it is an explicit action).
  function invalidate() {
    if (scrollActive) finish('cancelled');
    ctx.channelIndex.abort();
    resumeFeed();
    const scan = ctx.scanState();
    if (scan.state === 'running' || scan.state === 'done' || scan.state === 'stopped') {
      ctx.runtime.setScanState({ state: 'stale', partial: false, stopReason: MG.t('mgScanStale') });
    }
  }

  // Called on SPA navigation: counters and one-shot flags reset.
  function reset() {
    hasAutoSelectedTab = false;
    scrollDone = false;
    recentYears = [];
    staleIds.clear();
    if (scrollInterval) { clearInterval(scrollInterval); scrollInterval = null; }
    scrollActive = false;
    ctx.setScanning(false);
    resumeFeed();
    loadedAtInteraction = 0;
  }

  // Automatic start on page load / SPA navigation, honouring the preference.
  // Returns the mode that auto-started, or null.
  function maybeAutoStart() {
    const mode = ctx.getPrefs()?.channelScan?.defaultMode;
    if (mode !== 'full' && mode !== 'index') return null;
    start(mode);
    return mode;
  }

  return {
    selectSmartSortingTab,
    isSelfChipClick,
    markStale,
    trackYearForEarlyStop,
    start,
    stop,
    invalidate,
    reset,
    maybeAutoStart,
    checkAutoLoad,
    resetAutoLoad,
    get running() { return scrollActive; },
    get feedPaused() { return feedPaused; }
  };

};
