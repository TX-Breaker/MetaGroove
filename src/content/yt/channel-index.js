// MetaGroove channel index mode. Scrolling a channel renders it, and
// rendering is what costs: measured on a 23,658-video channel the DOM walk
// stops at 2,624 videos (11%) with a 706 MB heap, because YouTube retains
// every continuation's data and a content script cannot free it.
//
// The same list is available as JSON. Walking /youtubei/v1/browse
// continuations reads ~30 videos per call with no DOM, no images and nothing
// retained, so the whole channel is reachable at constant memory. The matches
// are then shown in our own list rather than by hiding cards in YouTube's
// grid, because nothing was rendered to hide.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createChannelIndex = function (ctx) {

  const INDEX_PANEL_ID = 'metagroove-index';
  const INDEX_PAGE_LIMIT = 400;        // ~12,000 videos; a hard backstop
  const INDEX_PAGE_DELAY_MS = 120;     // be a polite client
  // Matches are counted in full but only this many are drawn: a 6,000-card grid
  // would recreate the memory problem this mode exists to avoid, and redrawing
  // the whole grid on every page is quadratic.
  const INDEX_RENDER_CAP = 300;
  const INDEX_RENDER_THROTTLE_MS = 1200;

  let lastIndexRender = 0;
  // The run that owns the panel: { stop, done }. Removing the panel
  // (navigation, changed filters) retires it, so a late answer cannot bring
  // the panel back on another page.
  let run = null;
  const running = () => !!(run && !run.done);

  function innertubeClient() {
    return MG.innertube.context(document.documentElement.lang, 'US');
  }

  async function browseContinuation(token) {
    const response = await fetch(MG.innertube.URLS.browse, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ context: { client: innertubeClient() }, continuation: token })
    });
    if (!response.ok) throw new Error(`browse ${response.status}`);
    const data = await response.json();

    // A continuation answers either as an append action or, for the first hop
    // after a sort chip, as a fresh grid.
    let items = data?.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems;
    if (!items) {
      const tabs = data?.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
      const grid = tabs.find(t => t.tabRenderer?.selected)?.tabRenderer?.content?.richGridRenderer;
      items = grid?.contents || [];
    }
    return items || [];
  }

  // lockupViewModel -> the same shape the DOM extractors produce.
  function parseIndexItem(entry) {
    const lockup = entry?.richItemRenderer?.content?.lockupViewModel;
    if (!lockup?.contentId) return null;

    const meta = lockup.metadata?.lockupMetadataViewModel;
    const title = meta?.title?.content || '';
    const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
    const parts = rows.flatMap(row => (row.metadataParts || []).map(part => part.text?.content || ''));
    const published = parts.find(text => MG.hasRelativeDate(text)) || '';

    let duration = null;
    const overlays = lockup.contentImage?.thumbnailViewModel?.overlays || [];
    for (const overlay of overlays) {
      for (const badge of (overlay.thumbnailBottomOverlayViewModel?.badges || [])) {
        const text = badge.thumbnailBadgeViewModel?.text;
        const seconds = MG.parseDuration(text);
        if (seconds) duration = seconds;
      }
    }

    return { videoId: lockup.contentId, title, publishedText: published, duration };
  }

  function nextContinuationToken(items) {
    const cont = items.find(x => x.continuationItemRenderer);
    return cont?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token || null;
  }

  // The walk starts from what the grid already holds (videos loaded so far and
  // the continuation for the next page), so the sort order the page is on —
  // including the smart sorting tab's choice — carries over.
  //
  // That data is a JavaScript property of YouTube's grid element, which a
  // content script cannot see (isolated world / Xray). yt/page-bridge.js runs
  // in the page's world and hands it over via postMessage; the direct read
  // below covers Firefox (wrappedJSObject) and main-world test harnesses.
  const BRIDGE_TIMEOUT_MS = 1500;

  function readGridDirectly() {
    try {
      const unwrap = (obj) => (obj && obj.wrappedJSObject) || obj;
      const el = unwrap(document.querySelector('ytd-browse:not([hidden]) ytd-rich-grid-renderer'));
      let contents = el && el.data && Array.isArray(el.data.contents) ? el.data.contents : null;
      if (!contents) {
        const win = unwrap(window);
        const tabs = win.ytInitialData?.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
        const grid = tabs.find(t => t.tabRenderer?.selected)?.tabRenderer?.content?.richGridRenderer;
        contents = grid && Array.isArray(grid.contents) ? grid.contents : null;
      }
      // Copy out of the page's compartment (Firefox) before using it.
      return contents ? JSON.parse(JSON.stringify(contents)) : null;
    } catch (e) {
      return null;
    }
  }

  function gridContents() {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const timer = setTimeout(() => { cleanup(); resolve(readGridDirectly()); }, BRIDGE_TIMEOUT_MS);
      function cleanup() { clearTimeout(timer); window.removeEventListener('message', onReply); }
      function onReply(event) {
        if (event.source !== window || typeof event.data !== 'string' || !event.data.includes('metagroove:grid-reply')) return;
        let reply = null;
        try { reply = JSON.parse(event.data); } catch (e) { return; }
        if (!reply || reply.type !== 'metagroove:grid-reply' || reply.id !== id) return;
        cleanup();
        resolve(Array.isArray(reply.contents) ? reply.contents : readGridDirectly());
      }
      window.addEventListener('message', onReply);
      window.postMessage(JSON.stringify({ type: 'metagroove:grid-request', id }), location.origin);
    });
  }

  function isPastWantedEra(range) {
    const yearFilter = ctx.getEffective()?.filters?.year;
    if (!yearFilter?.enabled || !range) return false;
    const order = ctx.chips.getCurrentSortOrder();
    const minYear = yearFilter.min || MG.schema.YEAR_FLOOR;
    const maxYear = yearFilter.max ?? new Date().getFullYear();
    if (order === 'oldest') return range.min > maxYear;
    if (order === 'newest') return range.max < minYear;
    return false;
  }

  function isChannelVideosPage() {
    if (!/^\/(@[^/]+|channel\/[^/]+)/.test(location.pathname)) return false;
    return location.pathname.includes('/videos');
  }

  // Returns false when this page has no channel list to read.
  function start() {
    const effective = ctx.getEffective();
    if (!effective || !effective.enabled || !isChannelVideosPage()) return false;
    if (!running()) build(effective);
    return true;
  }

  async function build(effective) {
    const me = run = { stop: false, done: false };
    const current = () => run === me;
    const pageChannel = ctx.pageChannel();
    ctx.setScanning(true);
    ctx.runtime.setScanState({ state: 'running', mode: 'index', partial: false, stopReason: '' });

    const matches = [];
    const seen = new Set();
    let scanned = 0;
    let pages = 0;
    let outOfRange = 0;
    let stopReason = 'end_of_channel';

    const filters = effective.filters;
    const consider = (entry) => {
      const item = parseIndexItem(entry);
      if (!item || seen.has(item.videoId)) return;
      seen.add(item.videoId);
      scanned++;

      const range = MG.parseYearRange(item.publishedText);
      const hidden = MG.evaluate(
        { title: item.title, channel: '', pageChannel, yearRange: range, duration: item.duration },
        filters
      ).hidden;

      if (hidden) {
        if (isPastWantedEra(range)) outOfRange++;
        return;
      }
      outOfRange = 0;
      matches.push({ ...item, range });
    };

    try {
      render(matches, { scanned, running: true, pages: 0, resolved: false, stopReasonText: '' });
      const seed = await gridContents();
      // Without the grid data there is nothing to continue from; say so
      // instead of reporting an empty channel as "finished".
      if (!seed) throw new Error(MG.t('mgScanNoPageData'));
      seed.forEach(consider);
      let token = nextContinuationToken(seed);

      while (token && pages < INDEX_PAGE_LIMIT && !me.stop && current()) {
        const items = await browseContinuation(token);
        if (!items.length) break;
        items.forEach(consider);
        pages++;
        token = nextContinuationToken(items);

        if (!current()) break;
        if (Date.now() - lastIndexRender > INDEX_RENDER_THROTTLE_MS) {
          lastIndexRender = Date.now();
          render(matches, { scanned, running: true, pages });
        }
        ctx.runtime.setScanState({ state: 'running', mode: 'index', progress: scanned });

        // Sorted feed: once it has clearly left the wanted years, nothing
        // below can match.
        if (outOfRange >= 40) { stopReason = 'past_wanted_years'; break; }
        await new Promise(r => setTimeout(r, INDEX_PAGE_DELAY_MS));
      }
      if (pages >= INDEX_PAGE_LIMIT) stopReason = 'page_limit';
      if (me.stop) stopReason = 'cancelled';
    } catch (error) {
      stopReason = `error:${error.message}`;
      ctx.log('channel index: failed', error.message);
    }

    me.done = true;
    if (!current()) return;
    ctx.setScanning(false);
    ctx.log(`channel index: ${scanned} videos read in ${pages} pages, ${matches.length} matches (${stopReason})`);
    ctx.runtime.setScanState({
      state: stopReason === 'cancelled' ? 'stopped' : 'done',
      mode: 'index',
      partial: stopReason !== 'end_of_channel' && stopReason !== 'past_wanted_years' && stopReason !== 'page_limit',
      stopReason: stopReason.startsWith('error:')
        ? MG.t('mgScanError', [stopReason.slice(6)])
        : localizeReason(stopReason)
    });
    const stopReasonText = stopReason.startsWith('error:')
      ? MG.t('mgScanError', [stopReason.slice(6)])
      : localizeReason(stopReason);
    render(matches, { scanned, running: false, pages, stopReasonText });
    if (filters.year?.enabled) resolveIndexYears(matches, filters, pageChannel, current);
  }

  function localizeReason(reason) {
    switch (reason) {
      case 'end_of_channel': return MG.t('mgScanEndOfChannel');
      case 'past_wanted_years': return MG.t('mgScanPastWantedYears');
      case 'cancelled': return MG.t('mgScanCancelled');
      case 'page_limit': return MG.t('mgScanPageLimit');
      default: return reason || '';
    }
  }

  function abort() {
    if (running()) run.stop = true;
  }

  // Ambiguous relative dates get the same exact-date treatment as the grid, so
  // the index never shows a range either.
  async function resolveIndexYears(matches, filters, pageChannel, current) {
    const ambiguous = matches.filter(m => m.range && !m.range.exact).slice(0, 400);
    let cursor = 0;
    const workers = Array.from({ length: 4 }, async () => {
      while (cursor < ambiguous.length && current()) {
        const item = ambiguous[cursor++];
        const year = await MG.innertube.resolveYear(item.videoId);
        if (year) item.range = { min: year, max: year, exact: true };
      }
    });
    await Promise.all(workers);
    if (!current()) return;
    // Drop anything the real date pushes out of range.
    const kept = matches.filter(m => !MG.evaluate(
      { title: m.title, channel: '', pageChannel, yearRange: m.range, duration: m.duration }, filters).hidden);
    render(kept, { running: false, resolved: true });
  }

  // === Channel index panel ===
  // Nothing was rendered by YouTube for these videos, so there is nothing to
  // hide: the matches are drawn here instead, above the channel grid, in a
  // Shadow DOM host. Only INDEX_RENDER_CAP cards are drawn at a time; "Show
  // more" adds another batch instead of cutting the list silently.

  let panelHost = null;
  let panelRoot = null;
  let lastMatches = [];
  let lastState = { scanned: 0, running: false, pages: 0 };
  const view = { query: '', sort: 'read', cap: INDEX_RENDER_CAP };

  function indexMount() {
    const root = MG.yt.extract.activeRoot();
    return root.querySelector('ytd-rich-grid-renderer') ||
           root.querySelector('#contents') ||
           document.body;
  }

  function removePanel() {
    if (running()) ctx.setScanning(false);
    run = null;
    if (panelHost) MG.pageUI.releaseHost(panelHost);
    panelHost = null;
    panelRoot = null;
    view.query = '';
    view.sort = 'read';
    view.cap = INDEX_RENDER_CAP;
  }

  function sortedVisible() {
    const q = view.query.trim().toLowerCase();
    let list = q ? lastMatches.filter(m => m.title.toLowerCase().includes(q)) : lastMatches.slice();
    const yearOf = (m) => (m.range ? m.range.min : null);
    if (view.sort === 'oldest') list.sort((a, b) => (yearOf(a) ?? 1e9) - (yearOf(b) ?? 1e9));
    if (view.sort === 'newest') list.sort((a, b) => (yearOf(b) ?? -1) - (yearOf(a) ?? -1));
    if (view.sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title));
    return list;
  }

  function render(matches, state) {
    lastMatches = matches;
    lastState = { ...lastState, ...state };
    const mount = indexMount();
    if (!mount) return;
    if (!panelHost || !panelHost.isConnected) {
      if (panelHost) MG.pageUI.releaseHost(panelHost);
      const created = MG.pageUI.createHost('metagroove-index');
      panelHost = created.host;
      panelRoot = created.root;
      panelHost.id = INDEX_PANEL_ID;
      panelHost.style.margin = '0 0 24px';
      // YouTube's grid lays its children out as a centred column: without
      // this the panel shrinks to its content (~550 px, seen live).
      panelHost.style.width = '100%';
      panelHost.style.alignSelf = 'stretch';
      panelHost.style.boxSizing = 'border-box';
      mount.prepend(panelHost);
      buildShell();
    }
    paint();
  }

  function buildShell() {
    const { h, icon } = MGUI;
    const search = h('input', { type: 'search', placeholder: MG.t('mgIndexFilterPlaceholder'), aria: { label: MG.t('mgIndexFilterPlaceholder') } });
    search.addEventListener('input', () => { view.query = search.value; view.cap = INDEX_RENDER_CAP; paintGrid(); });
    const sort = h('select', { aria: { label: MG.t('mgIndexSortLabel') } },
      [['read', 'mgIndexSortRead'], ['oldest', 'mgIndexSortOldest'], ['newest', 'mgIndexSortNewest'], ['title', 'mgIndexSortTitle']]
        .map(([value, key]) => h('option', { value, text: MG.t(key) })));
    sort.addEventListener('change', () => { view.sort = sort.value; paintGrid(); });
    const stop = h('button', { type: 'button', class: 'mg-btn mg-btn--sm', data: { role: 'stop' }, on: { click: () => abort() } }, icon('stop', 13), MG.t('popupScanStop'));

    panelRoot.append(h('section', { class: 'mgp', aria: { label: MG.t('scanModeIndex') } },
      h('div', { class: 'mgp-head' },
        icon('scan', 16),
        h('div', { class: 'mgp-title' }, h('h2', { data: { role: 'title' } }), h('p', { data: { role: 'sub' }, aria: { live: 'polite' } })),
        h('div', { class: 'mgp-tools' }, search, sort, stop)),
      h('div', { class: 'mgp-bar', data: { role: 'bar' } }, h('i')),
      h('div', { data: { role: 'body' } })));
  }

  function paint() {
    if (!panelRoot) return;
    const $r = (role) => panelRoot.querySelector(`[data-role="${role}"]`);
    const yearFilter = ctx.getEffective()?.filters?.year;
    const era = yearFilter?.enabled ? MGUI.format.yearSummary(yearFilter) : '';
    $r('title').textContent = era
      ? MG.t('mgIndexTitleEra', [MGUI.format.number(lastMatches.length), era])
      : MG.t('mgIndexTitle', [MGUI.format.number(lastMatches.length)]);

    const s = lastState;
    let sub;
    if (s.running) sub = MG.t('mgIndexReadingPages', [MGUI.format.number(s.scanned), MGUI.format.number(s.pages || 0)]);
    else if (s.resolved) sub = MG.t('mgIndexDoneResolved', [MGUI.format.number(s.scanned)]);
    else sub = MG.t('mgIndexDone', [MGUI.format.number(s.scanned)]) + (s.stopReasonText ? ` · ${s.stopReasonText}` : '');
    $r('sub').textContent = sub;
    $r('bar').hidden = !s.running;
    $r('stop').hidden = !s.running;
    paintGrid();
  }

  function paintGrid() {
    const { h, clear, icon } = MGUI;
    const body = clear(panelRoot.querySelector('[data-role="body"]'));
    const list = sortedVisible();
    if (!list.length) {
      body.append(h('div', { class: 'mgp-empty' }, h('p', {
        text: lastState.running ? MG.t('mgIndexReadingPanel')
          : view.query ? MG.t('mgIndexNoFilterMatch') : MG.t('mgIndexNoMatches')
      })));
      return;
    }
    const grid = h('div', { class: 'mgi-grid' });
    for (const item of list.slice(0, view.cap)) {
      const year = item.range && item.range.exact ? `${item.range.max}` : '';
      let duration = null;
      if (item.duration) duration = `${Math.floor(item.duration / 60)}:${String(item.duration % 60).padStart(2, '0')}`;
      grid.append(h('a', { class: 'mgi-card', href: `/watch?v=${encodeURIComponent(item.videoId)}` },
        h('div', { class: 'mgp-thumb' },
          h('img', { src: `https://i.ytimg.com/vi/${encodeURIComponent(item.videoId)}/mqdefault.jpg`, alt: '', loading: 'lazy' }),
          duration ? h('span', { class: 'mgp-dur', text: duration }) : null),
        h('div', { class: 'mgp-name', text: item.title }),
        year ? h('div', { class: 'mgp-meta', text: year }) : null));
    }
    body.append(grid);
    if (list.length > view.cap) {
      const rest = list.length - view.cap;
      body.append(h('div', { class: 'mgi-more' }, h('button', {
        type: 'button', class: 'mg-btn',
        on: { click: () => { view.cap += INDEX_RENDER_CAP; paintGrid(); } }
      }, icon('down', 14), MG.t('mgIndexShowMore', [MGUI.format.number(Math.min(rest, INDEX_RENDER_CAP)), MGUI.format.number(rest)]))));
    }
  }

  return { start, abort, removePanel, render, get running() { return running(); } };

};
