// MetaGroove YouTube content script — wiring. The behaviours live in the
// yt/* modules (extraction, DOM budget, verdict cache, chips, channel scan,
// channel index, exploration, year resolver, badges); this file assembles
// them on the shared runtime (lifecycle.js) and owns the batch pipeline that
// turns a card into a verdict.
//
// State flows in through the runtime: state/get on init, state/changed on
// every change — there is no per-platform settings copy anymore.

(async function () {
  'use strict';

  if (!(await MG.isPlatformEnabled('youtube'))) {
    return;
  }

  // === Shared context for the yt/* modules ===

  const BATCH_SIZE = 30;
  const BATCH_DELAY = 150;
  const MAX_SET_SIZE = 3000;
  // Hidden cards get their thumbnails stripped past this many processed
  // videos: images are what actually exhausts memory on 10k+ video channels.
  const PRUNE_THRESHOLD = 1000;

  const ctx = {
    counters: { scanned: 0 },
    PRUNE_THRESHOLD,
    log: () => {},
    getEffective: () => rt.effective,
    activeFilters: () => rt.activeFilters(),
    getPrefs: () => rt.prefs,
    isScanning: () => scanning,
    setScanning: (v) => { scanning = v; },
    hiddenCount: () => (rt ? rt.stats.hidden + domBudget.removedCount : 0),
    queuedCount: () => processingQueue.length,
    scanState: () => (rt ? rt.scanState() : { state: 'idle', partial: false })
  };
  let scanning = false;
  let rt = null;

  // === Modules (creation order = dependency order) ===

  MG.yt.createExtract();
  const extract = MG.yt.extract;
  ctx.extract = extract;

  const domBudget = MG.yt.createDomBudget(ctx);
  ctx.domBudget = domBudget;

  const verdicts = MG.yt.createVerdicts(ctx);
  ctx.verdicts = verdicts;

  const chips = MG.yt.createChips(ctx);
  ctx.chips = chips;

  const yearBadge = MG.yt.createYearBadge(ctx);
  ctx.yearBadge = yearBadge;

  // The status badge is shared by every platform and owned by the runtime
  // (content/ui-host.js); the YouTube modules only ask it to refresh.
  const statusBadge = { update: () => { if (rt) rt.refreshUI(); } };
  ctx.statusBadge = statusBadge;

  const yearResolver = MG.yt.createYouTubeYearResolver(ctx);
  ctx.yearResolver = yearResolver;

  const scan = MG.yt.createScan(ctx);
  ctx.scan = scan;

  const channelIndex = MG.yt.createChannelIndex(ctx);
  ctx.channelIndex = channelIndex;

  const exploration = MG.yt.createExploration(ctx);
  ctx.exploration = exploration;

  const period = MG.yt.createPeriod(ctx);
  const watched = MG.yt.createWatched(ctx);
  const upNext = MG.yt.createUpNext(ctx);

  // === Batch pipeline: card → verdict → hide/show ===

  const processedVideoIds = new Set();
  let processingQueue = [];
  let isProcessingBatch = false;

  function resetProcessed() {
    processedVideoIds.clear();
    ctx.counters.scanned = 0;
    if (ctx.scan) ctx.scan.resetAutoLoad();
  }
  ctx.resetProcessed = resetProcessed;
  ctx.rescanAll = () => rt.rescanAll();

  // The watch page's suggestions are filtered like anything else, which is
  // often the point — a 2013 filter quietly drops today's trending noise out of
  // the sidebar. Some people want their recommendations left alone though, so
  // it is a setting rather than a behaviour.
  function isRecommendationNode(node) {
    if (location.pathname !== '/watch') return false;
    return !!node.closest('#secondary, #related');
  }

  function processVideoNode(videoNode) {
    if (!rt.judging()) return;
    if (rt.prefs?.filterSidebar === false && isRecommendationNode(videoNode)) {
      rt.release(extract.normalizeContainer(videoNode));
      return;
    }
    // Cards of a page YouTube keeps hidden after navigating away are left
    // alone; the rescan after the next navigation picks them up if it returns.
    if (extract.isOnInactivePage(videoNode)) return;
    processingQueue.push(extract.normalizeContainer(videoNode));
    if (!isProcessingBatch) processBatch();
  }

  // === Whose page is this ===
  // The cards on a channel's own page do not repeat its name, so "Always show
  // these channels" needs it from the page.

  function pageChannel() {
    if (!verdicts.currentChannelKey()) return '';
    const info = pageInfo();
    if (info) return info.channelName;
    // The header renders after the first cards; the tab title is there already.
    return document.title.replace(/^\(\d+\)\s*/, '').replace(/ - YouTube$/, '');
  }
  ctx.pageChannel = pageChannel;

  // === Dates MetaGroove cannot read ===
  // If almost no card has a readable date, the reader is at fault (a language
  // or a new label format), not the videos: hiding the whole page would be
  // wrong. Then cards without a date stay, and the page says so.

  const DATES_SAMPLE = 20;
  let datesSeen = 0;
  let datesRead = 0;
  let datesUnreadable = false;

  function resetDates() {
    datesSeen = 0;
    datesRead = 0;
    datesUnreadable = false;
  }

  // Returns true when the page has just turned out to be unreadable.
  function noteDate(range) {
    if (datesUnreadable || yearsOff()) return false;
    datesSeen++;
    if (range) datesRead++;
    const year = rt.activeFilters().year;
    if (!year?.enabled || year.includeUnknown || datesSeen < DATES_SAMPLE || datesRead > datesSeen * 0.1) return false;
    datesUnreadable = true;
    return true;
  }

  // The Subscriptions page shows what is new from the channels the user
  // follows: inside past years it would be empty, so the years skip it.
  function yearsOff() {
    return location.pathname === '/feed/subscriptions' && rt.prefs?.keepSubscriptions !== false;
  }
  ctx.yearsOff = yearsOff;

  function currentFilters() {
    const filters = yearsOff() ? filtersWithoutYear(rt.activeFilters()) : rt.activeFilters();
    return datesUnreadable ? { ...filters, year: { ...filters.year, includeUnknown: true } } : filters;
  }

  function filtersWithoutYear(filters) {
    const copy = { ...filters };
    copy.year = { ...(filters.year || {}), enabled: false };
    return copy;
  }

  async function processBatch() {
    if (processingQueue.length === 0) {
      isProcessingBatch = false;
      statusBadge.update('ready');
      rt.reportStats();
      return;
    }

    isProcessingBatch = true;
    statusBadge.update('processing');

    const batch = processingQueue.splice(0, BATCH_SIZE);
    const rev = String(rt.revision);
    const channel = pageChannel();

    for (const videoNode of batch) {
      try {
        if (!videoNode.isConnected) continue;

        const videoId = extract.extractVideoId(videoNode);
        if (!videoId) {
          ctx.log('no videoId for node', videoNode.tagName, videoNode.className?.toString?.().slice(0, 60));
          continue;
        }

        // YouTube recycles card nodes: skip only when this exact node was
        // already evaluated for this videoId under the current settings.
        if (videoNode.dataset.mgRev === rev && videoNode.dataset.mgVid === videoId) continue;
        videoNode.dataset.mgRev = rev;
        videoNode.dataset.mgVid = videoId;

        if (!processedVideoIds.has(videoId)) {
          processedVideoIds.add(videoId);
          ctx.counters.scanned++;

          // Rolling window: keep the set bounded on endless feeds.
          if (processedVideoIds.size > MAX_SET_SIZE) {
            const toDelete = Array.from(processedVideoIds).slice(0, 1000);
            toDelete.forEach(id => processedVideoIds.delete(id));
          }
        }

        // Verdict cache: re-rendered known videos skip extraction.
        let verdict = verdicts.map.get(videoId);
        if (!verdict) {
          const videoData = extract.extractData(videoNode, videoId);
          const range = videoData.yearRange;
          if (noteDate(range)) {
            ctx.log('no readable dates on this page: undated cards stay');
            verdicts.clear();
            rt.rejudge();
            break;
          }
          videoData.pageChannel = channel;
          const filters = currentFilters();
          const result = MG.evaluate(videoData, filters);
          verdict = {
            filtered: result.hidden,
            ruleId: result.ruleId,
            detail: result.detail,
            // Kept so the exact-year resolver can revisit the year rule alone
            // without discarding what the other rules already decided.
            otherFiltered: MG.evaluate(videoData, filtersWithoutYear(filters)).hidden,
            year: range && range.exact ? range.max : null,
            yearMin: range ? range.min : null,
            yearMax: range ? range.max : null
          };
          verdicts.remember(videoId, verdict);
          if (range) scan.trackYearForEarlyStop(range.max, videoId);
        }
        // Also for verdicts restored from the last visit: the resolver asks
        // once per video.
        yearResolver.request(videoNode, videoId, verdict);

        const years = verdict.yearMax != null ? { min: verdict.yearMin, max: verdict.yearMax } : null;
        if (verdict.filtered) {
          rt.markHidden(videoNode, { ruleId: verdict.ruleId, detail: verdict.detail }, years);
        } else {
          rt.markShown(videoNode, years);
          // Ambiguous years stay blank for the moment the resolver needs.
          const label = rt.prefs?.showYearBadge ? yearResolver.labelFor(videoId, verdict) : null;
          if (label) {
            requestAnimationFrame(() => yearBadge.inject(videoNode, label));
          } else {
            yearBadge.remove(videoNode);
          }
        }
      } catch (error) {
        console.error('MetaGroove YouTube: video processing error', error);
      }
    }

    rt.reportStats();
    scan.checkAutoLoad();
    setTimeout(processBatch, BATCH_DELAY);
  }

  // === Page description (page/context) ===

  function detectPageType() {
    const p = location.pathname;
    if (p === '/watch') return 'watch';
    if (p === '/') return 'home';
    if (p === '/results') return 'search';
    if (p.startsWith('/playlist')) return 'playlist';
    if (p.startsWith('/feed/')) return 'feed';
    if (/^\/(@[^/]+|channel\/[^/]+)/.test(p)) {
      return p.includes('/videos') ? 'channel-videos' : 'channel-other';
    }
    return 'other';
  }

  function capabilities() {
    return ['scan', 'exploration', 'sidebarFilter', 'yearBadge', 'statusBadge'];
  }

  // The channel this page is about: the uploader on a watch page, the header
  // on a channel page. Feeds "+ add this channel" in the popup.
  function pageInfo() {
    const text = (el) => (el && el.textContent ? el.textContent.trim() : '');
    let channelName = '';
    if (location.pathname === '/watch') {
      channelName = extract.ownerNames()[0] || '';
    } else if (/^\/(@[^/]+|channel\/[^/]+)/.test(location.pathname)) {
      channelName = text(document.querySelector(
        'yt-page-header-view-model h1, yt-dynamic-text-view-model h1, #page-header h1, #channel-header ytd-channel-name #text, ytd-c4-tabbed-header-renderer ytd-channel-name #text'
      ));
    }
    if (!channelName) return null;
    return { channelName, channelKey: verdicts.currentChannelKey(), totalVideos: channelVideoCount() };
  }

  // The channel header's video count ("235 videos", "1.2K videos"), or null.
  // Only channel pages carry it; the word is localised, so any word follows.
  function channelVideoCount() {
    if (!/^\/(@[^/]+|channel\/[^/]+)/.test(location.pathname)) return null;
    const header = document.querySelector('yt-page-header-view-model, #page-header, #channel-header');
    if (!header) return null;
    const rows = [...header.querySelectorAll('yt-content-metadata-view-model span, #videos-count, .yt-content-metadata-view-model-wiz__metadata-text')]
      .filter(el => !el.querySelector('span'))
      .map(el => el.textContent.trim()).filter(Boolean);
    // The same row also holds the subscriber count: only a word that means
    // "video" in the page's language counts.
    for (const text of rows) {
      const m = /^([\d.,]+)\s*([KkMm])?\s+(\S+)$/.exec(text);
      if (!m || !/^(vid|видео|відео|動画|视频|影片|동영상)/i.test(m[3])) continue;
      const n = MG.pageStats.parseCount(m[1], m[2]);
      if (n !== null) return n;
    }
    // Since December 2026 the row is icons and bare numbers in one element:
    // subscribers first, videos last ("541K", "238").
    const bare = [];
    header.querySelectorAll('[class*="ContentMetadata"]').forEach(el => el.childNodes.forEach(node => {
      const m = node.nodeType === Node.TEXT_NODE && /^\s*([\d.,]+)\s*([KkMm])?\s*$/.exec(node.textContent);
      if (m) bare.push(m);
    }));
    return bare.length > 1 ? MG.pageStats.parseCount(bare[bare.length - 1][1], bare[bare.length - 1][2]) : null;
  }

  // === Spoofed video streams (status from content/yt/spoof-streams.js) ===
  // The page-world script reports what it did with each watch page; the badge
  // panel shows it so the option is never a silent guess.

  let spoofStatus = null;

  window.addEventListener('message', (event) => {
    if (event.source !== window || typeof event.data !== 'string' || !event.data.includes('metagroove:spoof-status"')) return;
    try {
      const message = JSON.parse(event.data);
      if (message && message.type === 'metagroove:spoof-status' && message.status) {
        spoofStatus = message.status;
        if (rt) rt.refreshUI();
      }
    } catch (e) { /* not ours */ }
  });
  // The first page load reported before this script existed: ask again.
  if (MG.hasPlayback()) window.postMessage(JSON.stringify({ type: 'metagroove:spoof-status-request' }), location.origin);

  function panelRows() {
    const spoof = rt && rt.prefs && rt.prefs.spoofStreams;
    if (!MG.hasPlayback()) return [];
    if (!spoof || !spoof.enabled || location.pathname !== '/watch') return [];
    const client = spoof.client === 'VISIONOS' ? 'visionOS' : 'Android VR';
    const s = spoofStatus;
    let value;
    if (!s || !s.installed) value = MG.t('pgStreamsReload');
    else if (s.result === 'spoofed') value = MG.t('pgStreamsSpoofed', [client]);
    else if (s.result === 'blocked') value = MG.t('pgStreamsBlocked');
    else if (s.result === 'unavailable') value = MG.t('pgStreamsUnavailable', [client]);
    else if (s.result === 'codecs') value = MG.t('pgStreamsCodecs', [client]);
    else if (s.result === 'skipped') value = MG.t('pgStreamsLive');
    else value = MG.t('pgStreamsWeb');
    return [{ label: MG.t('pgPanelStreams'), value }];
  }

  // === Lifecycle hooks ===

  function refreshLogger() {
    const makeLog = MG.makeLogger('MetaGroove YT', rt.prefs?.debugLogs === true);
    ctx.log = makeLog;
  }

  function onPrefs(before) {
    refreshLogger();
    if (before.showYearBadge !== rt.prefs.showYearBadge) yearBadge.removeAll();
    if (before.searchInYears !== rt.prefs.searchInYears) period.onChange();
    if (before.markWatched !== rt.prefs.markWatched) watched.onPrefs();
    if (before.keepSubscriptions !== rt.prefs.keepSubscriptions && location.pathname === '/feed/subscriptions') {
      verdicts.clear();
      rt.rejudge();
    }
    if (before.exploration?.autoSelectRelatedChip !== rt.prefs.exploration?.autoSelectRelatedChip) chips.watchRelatedChip();
    if (JSON.stringify(before.exploration) !== JSON.stringify(rt.prefs.exploration)) exploration.onPrefsChanged();
    statusBadge.update();
  }

  function onReapply() {
    refreshLogger();
    resetDates();

    verdicts.refreshFingerprint();
    verdicts.clear();
    verdicts.resetDirty();
    verdicts.loadFor();

    const prunedBefore = domBudget.resetMemoryState();
    if (prunedBefore > 0) {
      ctx.log(`reapply: ${prunedBefore} cards were pruned for memory and need a page reload to reappear`);
    }
    yearBadge.removeAll();

    resetProcessed();
    processingQueue.length = 0;
    yearResolver.reset();

    // A changed filter invalidates the scan result; restarting is explicit.
    scan.invalidate();
    channelIndex.removePanel();
    exploration.resetForNewFilters();
    period.onChange();

    if (rt.effective.enabled) {
      statusBadge.update('ready');
    } else {
      statusBadge.update('disabled');
    }
  }

  let navigationTimer = null;
  let hadYearsOff = false;

  function onNavigate() {
    watched.onPage();
    // What the years decided on other pages does not hold there, or back.
    if (yearsOff() !== hadYearsOff) { hadYearsOff = yearsOff(); verdicts.clear(); }
    channelIndex.abort();
    channelIndex.removePanel();

    const nextChannel = verdicts.currentChannelKey();
    if (nextChannel !== verdicts.channelKey) {
      verdicts.saveFor(verdicts.channelKey);
      verdicts.clear();
      verdicts.resetDirty();
      verdicts.channelKey = nextChannel;
      verdicts.loadFor();
    }

    resetProcessed();
    resetDates();
    processingQueue.length = 0;
    domBudget.resetMemoryState();
    yearResolver.reset();
    chips.resetRelatedChip();
    scan.reset();
    exploration.onNavigate();
    period.onPage();

    ctx.log('SPA navigation ->', location.pathname);
    clearTimeout(navigationTimer);
    navigationTimer = setTimeout(async () => {
      rt.rescanAll();
      chips.watchRelatedChip();
      exploration.maybeStart();
      await scan.selectSmartSortingTab();
      scan.maybeAutoStart();
    }, 1200);
  }

  function onReady() {
    refreshLogger();
    verdicts.refreshFingerprint();
    verdicts.channelKey = verdicts.currentChannelKey();
    verdicts.loadFor();
    // Hiding the tab comes before closing or reloading it and leaves time for
    // the write; pagehide alone often did not.
    document.addEventListener('visibilitychange', () => { if (document.hidden) verdicts.saveFor(); });
    window.addEventListener('pagehide', () => verdicts.saveFor());
    statusBadge.update();
    period.onPage();
    hadYearsOff = yearsOff();
    watched.start();
    chips.watchRelatedChip();
    upNext.start();
  }

  function onStart() {
    // Channel pages with a year filter: jump to the most useful sorting tab,
    // then run the configured channel scan.
    setTimeout(async () => {
      await scan.selectSmartSortingTab();
      scan.maybeAutoStart();
      exploration.maybeStart();
    }, 1500);
  }

  // === Runtime ===

  rt = MG.createFilterRuntime({
    platform: 'youtube',
    selectors: extract.VIDEO_SELECTORS,
    process: processVideoNode,
    hide: (node) => domBudget.hideVideo(node),
    show: (node) => domBudget.showVideo(node),
    navigationEvents: ['yt-navigate-finish'],
    detectPageType,
    capabilities,
    pageInfo,
    panelRows,
    cleanup: { hideShorts: 'data-mg-no-shorts' },
    pageFlags: (filters, prefs) => ({ 'data-mg-no-endscreen': upNext.wanted(filters, prefs) }),
    // Year labels are not a filter: they stay in tabs where MetaGroove is off.
    readsWhenOff: (prefs) => !!prefs.showYearBadge,
    getScanned: () => ctx.counters.scanned,
    isBusy: () => isProcessingBatch || processingQueue.length > 0,
    scan: {
      start: (mode) => scan.start(mode),
      stop: () => scan.stop()
    },
    onReady,
    onStart,
    onReapply,
    onPrefs,
    onNavigate,
    notice: () => (yearsOff() && rt.activeFilters().year.enabled ? MG.t('noticeSubscriptions')
      : datesUnreadable ? MG.t('noticeDatesUnread') : null)
  });
  ctx.runtime = rt;

  // Clicking a YouTube sort chip swaps the whole feed: reset and re-scan.
  // The scan's own chip click already rescans, so a synthetic click must not
  // trigger a second reset here.
  document.addEventListener('click', (e) => {
    if (!rt.judging()) return;
    if (scan.isSelfChipClick()) return;
    const chip = e.target.closest('yt-chip-cloud-chip-renderer, chip-view-model');
    if (!chip) return;
    ctx.log('sort chip clicked by user, rescanning');
    scan.markStale();
    resetProcessed();
    setTimeout(() => rt.rescanAll(), 1000);
  }, true);

  rt.init();

})();
