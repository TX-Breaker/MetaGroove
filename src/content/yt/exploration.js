// MetaGroove exploration mode: on a watch page, builds its own suggestion
// list. Candidates are searched for from the video's own signal (channel,
// title tokens, collaborators), scored against what you are watching, run
// through the active MetaGroove filters, and shown in a panel above the
// native sidebar. YouTube's own sidebar entries are folded in as a zero-cost
// extra source, and the "Related videos" chip selection (chips.js) is the
// other half of the feature.
//
// The panel starts collapsed (prefs.exploration.panelOpen, remembered) and
// nothing is fetched until it is opened — searching costs ~1.6 MB per video.

'use strict';

MG.yt = MG.yt || {};

MG.yt.createExploration = function (ctx) {

  const EXPLORATION_PANEL_ID = 'metagroove-exploration';
  const EXPLORATION_MAX = 12;
  const REUPLOAD_MAX = 3;      // copies of the current track by other uploaders
  const PER_CHANNEL_MAX = 2;   // keep one re-uploader from filling the panel

  let explorationVideoId = null;
  let explorationRun = 0;          // the latest run: older ones give up
  let last = { videoId: null, title: '' };   // the video last explored
  let pool = null;                 // { videoId, asked, items, failed }: found once per video and years
  let explorationSearchFailed = false;
  let collapsedLoaded = false;

  // Words that carry no signal about what a track actually is.
  const TITLE_NOISE = new Set([
    'official', 'video', 'music', 'audio', 'lyric', 'lyrics', 'visualizer', 'hd', 'hq', '4k',
    'free', 'download', 'out', 'now', 'release', 'released', 'premiere', 'full', 'album',
    'the', 'and', 'feat', 'ft', 'with', 'vip', 'edit', 'version', 'new', 'original',
    'con', 'del', 'della', 'che', 'per', 'una', 'uno'
  ]);

  function titleTokens(title) {
    return (title || '')
      .toLowerCase()
      .replace(/\[[^\]]*\]/g, ' ')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(t => t.length >= 3 && !TITLE_NOISE.has(t));
  }

  // "X feat. Y", "A & B", "(C Remix)", "D vs E" — these name people, and on a
  // music channel the collaborator graph is the most useful similarity signal.
  function collaborators(title) {
    const found = [];
    const patterns = [
      /(?:feat\.?|ft\.?)\s+([^([\-|]+)/ig,
      /\(([^)]+?)\s+remix\)/ig,
      /\bvs\.?\s+([^([\-|]+)/ig,
      /&\s*([^([\-|,]+)/ig
    ];
    for (const pattern of patterns) {
      for (const match of (title || '').matchAll(pattern)) {
        const name = match[1].trim().toLowerCase();
        if (name.length >= 3 && name.length <= 40) found.push(name);
      }
    }
    return [...new Set(found)].slice(0, 3);
  }

  function currentVideoContext() {
    const videoId = new URLSearchParams(location.search).get('v');
    if (!videoId) return null;

    const titleEl = document.querySelector('h1.ytd-watch-metadata, #title h1');
    const title = titleEl ? titleEl.textContent.trim() : '';
    const [channel = '', ...partners] = MG.yt.extract.ownerNames();
    if (!title && !channel) return null;          // metadata not rendered yet

    return { videoId, title, channel, partners: partners.map(name => name.toLowerCase()) };
  }

  function buildQueries(context) {
    const tokens = titleTokens(context.title).slice(0, 4);
    const people = [...context.partners, ...collaborators(context.title)].slice(0, 3);
    const yearFilter = ctx.getEffective()?.filters?.year;
    // Asked inside the years: a plain search is mostly recent videos, which
    // the filters would throw away.
    const words = MG.period.operators(yearFilter);
    const era = words ? ` ${words}` : '';

    const queries = [];
    if (context.channel) queries.push(`${context.channel}${era}`);
    if (context.channel && tokens.length) queries.push(`${context.channel} ${tokens.slice(0, 2).join(' ')}${era}`);
    if (people.length) queries.push(`${people.join(' ')}${era}`);
    if (tokens.length >= 2) queries.push(`${tokens.join(' ')}${era}`);
    return queries.slice(0, 4);
  }

  // Candidates already on the page cost nothing to harvest.
  function sidebarCandidates() {
    const items = [];
    for (const card of document.querySelectorAll('#related yt-lockup-view-model')) {
      const videoId = MG.yt.extract.extractVideoId(card);
      if (!videoId) continue;
      const titleEl = card.querySelector('#video-title, h3 a, h3');
      const metas = [...card.querySelectorAll('.ytContentMetadataViewModelMetadataText')]
        .map(MG.yt.extract.metadataText);
      items.push({
        videoId,
        title: titleEl ? titleEl.textContent.trim() : '',
        channel: MG.yt.extract.extractChannel(card),
        publishedText: metas.find(m => MG.hasRelativeDate(m)) || '',
        lengthText: (card.querySelector('.ytBadgeShapeText') || {}).textContent || '',
        fromSidebar: true
      });
    }
    return items;
  }

  function scoreCandidate(candidate, context, contextTokens, contextPeople) {
    const range = MG.parseYearRange(candidate.publishedText);
    const yearFilter = ctx.getEffective()?.filters?.year;

    let score = 0;
    const reasons = [];

    if (yearFilter?.enabled && range) {
      const minYear = yearFilter.min || MG.schema.YEAR_FLOOR;
      const maxYear = yearFilter.max ?? new Date().getFullYear();
      const overlaps = !(range.max < minYear || range.min > maxYear);
      if (overlaps) { score += 2.0; reasons.push(MG.t('mgReasonSameEra')); }
    }

    const artist = (context.channel || '').toLowerCase();
    const channel = (candidate.channel || '').toLowerCase();
    const title = (candidate.title || '').toLowerCase();

    // Same artist, either as the uploader or named in the title — re-uploads
    // and remixes of a track live on other channels but still say who made it.
    // Weighted so the artist's own catalogue beats re-uploads of the very
    // track being watched: searching "sugar rush" otherwise returns ten copies
    // of one song, which is the opposite of exploring.
    let artistMatch = false;
    let reupload = false;
    if (artist && channel.includes(artist)) {
      score += 2.5; artistMatch = true; reasons.push(MG.t('mgReasonSameChannel'));
    } else if (artist && title.includes(artist)) {
      score += 0.75; artistMatch = true; reupload = true; reasons.push(MG.t('mgReasonSameArtist'));
    }

    const tokens = titleTokens(candidate.title);
    const overlap = tokens.filter(t => contextTokens.includes(t)).length;
    if (overlap > 0) {
      score += Math.min(overlap, 3) * 0.3;
      reasons.push(overlap === 1 ? MG.t('mgReasonSharedWord') : MG.t('mgReasonSharedWords', [String(overlap)]));
    }

    const haystack = `${title} ${channel}`;
    const peopleMatch = contextPeople.some(p => haystack.includes(p));
    if (peopleMatch) {
      score += 0.5;
      reasons.push(MG.t('mgReasonSharedCollaborator'));
    }

    // Title words alone are a weak signal: searching "sugar rush" surfaced a
    // K-pop single and an Italian gaming video. Require an identity signal, or
    // enough shared words that the overlap cannot be coincidental.
    const relevant = artistMatch || peopleMatch || overlap >= 3;

    const shown = reasons.length ? reasons : [MG.t('mgReasonRelated')];
    return { range, score, relevant, reupload, reasons: shown, reason: shown.join(' · ') };
  }

  // Same request the background makes, but issued from youtube.com itself, so
  // it carries the user's own session and the response shape matches what the
  // page expects. Returns null when the endpoint could not be used at all, so
  // the caller can tell "search broke" from "nothing matched".
  async function searchFromPage(queries) {
    const client = MG.innertube.context(document.documentElement.lang, 'US');
    const seen = new Set();
    const items = [];
    let anyOk = false;

    for (const query of queries) {
      try {
        const response = await fetch(MG.innertube.URLS.search, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ context: { client }, query })
        });
        if (!response.ok) continue;
        const data = await response.json();
        anyOk = true;
        const sections = data?.contents?.twoColumnSearchResultsRenderer
          ?.primaryContents?.sectionListRenderer?.contents || [];
        for (const section of sections) {
          for (const entry of (section.itemSectionRenderer?.contents || [])) {
            const video = entry.videoRenderer;
            if (!video?.videoId || seen.has(video.videoId)) continue;
            seen.add(video.videoId);
            items.push({
              videoId: video.videoId,
              title: video.title?.runs?.[0]?.text || video.title?.simpleText || '',
              channel: video.ownerText?.runs?.[0]?.text || video.longBylineText?.runs?.[0]?.text || '',
              publishedText: video.publishedTimeText?.simpleText || '',
              lengthText: video.lengthText?.simpleText || ''
            });
          }
        }
      } catch (e) { /* try the next query */ }
    }
    return anyOk ? items : null;
  }

  async function runExploration() {
    const effective = ctx.getEffective();
    const prefs = ctx.getPrefs();
    if (!effective?.enabled || prefs?.exploration?.enabled === false) {
      removePanel();
      return;
    }
    if (location.pathname !== '/watch') {
      removePanel();
      explorationVideoId = null;
      return;
    }
    const run = ++explorationRun;
    const context = await waitForVideoContext();
    if (run !== explorationRun) return;
    if (!context || context.videoId === explorationVideoId) return;

    explorationVideoId = context.videoId;
    last = { videoId: context.videoId, title: context.title };

    try {
      collapsedLoaded = true;   // panelOpen comes with prefs now
      const collapsed = ctx.getPrefs()?.exploration?.panelOpen !== true;

      // Collapsed is the default, and searching costs ~1.6 MB per video
      // (measured). Nothing is fetched until the panel is actually opened.
      if (collapsed) {
        renderPanel(null, 'idle');
        return;
      }

      const queries = buildQueries(context);
      ctx.log('exploration: querying', queries);
      renderPanel(null, 'loading');

      // Run the searches from the page itself. The background can reach
      // youtube.com too, but from the extension's own origin and without the
      // user's session, which is not the request this was validated against.
      // Changed filters judge the same finds again instead of asking again.
      const asked = queries.join('\n');       // other years are other questions
      if (!pool || pool.failed || pool.videoId !== context.videoId || pool.asked !== asked) {
        let items = await searchFromPage(queries);
        let failed = items === null;
        if (failed) {
          const response = await MG.sendMessage({
            action: MG.MSG.LEGACY_EXPLORATION_SEARCH, queries,
            hl: document.documentElement.lang || 'en', gl: 'US'
          });
          items = (response && response.items) || [];
          failed = !response || !response.success;
        }
        // Bail if the user moved on while the search was in flight.
        if (run !== explorationRun) return;
        pool = { videoId: context.videoId, asked, items, failed };
      }

      const candidates = [...pool.items, ...sidebarCandidates()];
      explorationSearchFailed = pool.failed;
      // The artist's own name is already the "same channel / same artist"
      // signal; counting "virtual" and "riot" again as shared words made every
      // suggestion read "2 shared words" (seen live).
      const artistTokens = new Set(titleTokens(context.channel));
      const contextTokens = titleTokens(context.title).filter(t => !artistTokens.has(t));
      const contextPeople = [...context.partners, ...collaborators(context.title)];

      const seen = new Set([context.videoId]);
      const scored = [];
      let offTopic = 0;

      const filters = ctx.getEffective().filters;
      for (const candidate of candidates) {
        if (seen.has(candidate.videoId) || !candidate.title) continue;
        seen.add(candidate.videoId);

        const { range, score, relevant, reupload, reason, reasons } = scoreCandidate(candidate, context, contextTokens, contextPeople);
        if (!relevant) { offTopic++; continue; }
        const duration = MG.parseDuration(candidate.lengthText);

        // Same rules the page itself is filtered by.
        const hidden = MG.evaluate({
          title: candidate.title,
          channel: candidate.channel,
          yearRange: range,
          duration
        }, filters).hidden;
        if (hidden) continue;

        scored.push({ ...candidate, range, duration, score, reupload, reason, reasons });
      }

      scored.sort((a, b) => b.score - a.score);

      // The same track is often re-uploaded by several channels; keep the
      // best-scoring copy so the list stays varied instead of showing one song
      // three times.
      const artistLower = (context.channel || '').toLowerCase();
      const byTitle = new Set();
      const perChannel = new Map();
      const top = [];
      let reuploads = 0;
      for (const candidate of scored) {
        const key = candidate.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
        if (byTitle.has(key)) continue;
        // Re-uploads of the current track are useful, but a handful is plenty.
        if (candidate.reupload && ++reuploads > REUPLOAD_MAX) continue;
        // The artist's own channel is the point of the panel, so only other
        // uploaders are capped.
        const channelKeyName = (candidate.channel || '').toLowerCase();
        const isArtistChannel = artistLower && channelKeyName.includes(artistLower);
        if (!isArtistChannel) {
          const seenFromChannel = perChannel.get(channelKeyName) || 0;
          if (seenFromChannel >= PER_CHANNEL_MAX) continue;
          perChannel.set(channelKeyName, seenFromChannel + 1);
        }
        byTitle.add(key);
        top.push(candidate);
        if (top.length >= EXPLORATION_MAX) break;
      }
      ctx.log(`exploration: ${candidates.length} candidates -> ${offTopic} off-topic dropped -> ${scored.length} pass filters -> showing ${top.length}`);
      renderPanel(top, 'ready');
    } catch (error) {
      ctx.log('exploration: failed', error.message);
      if (run === explorationRun) renderPanel([], 'ready');
    }
  }

  // One video to play next: inside the filters, not in `skip`. Uses the
  // panel's finds when it has them, otherwise searches from the closest
  // question (the same channel) to the loosest (the title) until one answers.
  async function findNext(skip) {
    const context = currentVideoContext();
    if (!context) return null;
    const usable = (id) => id !== context.videoId && !skip.has(id);
    const shown = lastRender && lastRender.items && lastRender.items.find(item => usable(item.videoId));
    if (shown) return shown.videoId;
    const filters = ctx.getEffective().filters;
    const byTitle = `${context.title} ${MG.period.operators(filters.year)}`.trim();
    for (const query of [...buildQueries(context), byTitle]) {
      const found = await searchFromPage([query]) || [];
      const next = found.find(item => usable(item.videoId) && !MG.evaluate({
        title: item.title,
        channel: item.channel,
        yearRange: MG.parseYearRange(item.publishedText),
        duration: MG.parseDuration(item.lengthText)
      }, filters).hidden);
      if (next) return next.videoId;
    }
    return null;
  }

  // The watch metadata renders after the shell; poll briefly rather than guess.
  function waitForVideoContext(attempts = 12) {
    return new Promise((resolve) => {
      let left = attempts;
      const tick = () => {
        const context = currentVideoContext();
        // After a click on another video the old title stays for a moment:
        // give it time to change before searching for the wrong song.
        const settled = context && context.title && (context.title !== last.title ||
          context.videoId === last.videoId || left <= attempts - 5);
        if (settled) return resolve(context);
        if (--left <= 0) return resolve(context);
        setTimeout(tick, 500);
      };
      tick();
    });
  }

  function maybeStart() {
    runExploration();
  }

  function resetForNewFilters() {
    explorationVideoId = null;    // force the panel to rebuild
    if (location.pathname === '/watch') runExploration();
  }

  // Another page of the app: the old video's suggestions go at once.
  function onNavigate() {
    explorationRun++;
    explorationVideoId = null;
    lastRender = null;
    removePanel();
  }

  // === Exploration panel ===
  // Drawn in a Shadow DOM host placed above YouTube's own suggestions, so the
  // page's styles never reach it. Open/closed is prefs.exploration.panelOpen.

  let panelHost = null;
  let panelRoot = null;

  function removePanel() {
    if (panelHost) MG.pageUI.releaseHost(panelHost);
    panelHost = null;
    panelRoot = null;
  }

  function explorationMount() {
    return document.querySelector('#related ytd-watch-next-secondary-results-renderer') ||
           document.querySelector('#related') ||
           document.querySelector('#secondary-inner');
  }

  function panelElement() {
    const mount = explorationMount();
    if (!mount) return null;
    if (!panelHost || !panelHost.isConnected) {
      removePanel();
      const created = MG.pageUI.createHost('metagroove-exploration');
      panelHost = created.host;
      panelRoot = created.root;
      panelHost.id = EXPLORATION_PANEL_ID;
      panelHost.style.margin = '0 0 16px';
      mount.prepend(panelHost);
    }
    const { h } = MGUI;
    let panel = panelRoot.querySelector('.mgp');
    if (!panel) {
      panel = h('section', { class: 'mgp', aria: { label: MG.t('suggestTitle') } });
      panelRoot.append(panel);
    }
    return panel;
  }

  function eraText() {
    const yearFilter = ctx.getEffective()?.filters?.year;
    if (!yearFilter?.enabled) return '';
    return MGUI.format.yearSummary(yearFilter);
  }

  let lastRender = null;

  // Preferences changed (from this panel, the popup or the options page).
  function onPrefsChanged() {
    if (location.pathname !== '/watch') return;
    const prefs = ctx.getPrefs();
    if (prefs?.exploration?.enabled === false || !ctx.getEffective()?.enabled) {
      removePanel();
      explorationVideoId = null;
      return;
    }
    const open = prefs?.exploration?.panelOpen === true;
    if (!panelHost || !lastRender || (open && lastRender.state === 'idle')) {
      explorationVideoId = null;
      runExploration();
      return;
    }
    renderPanel(lastRender.items, lastRender.state);
  }

  function renderPanel(items, state) {
    lastRender = { items, state };
    const panel = panelElement();
    if (!panel) return;
    const { h, icon, clear } = MGUI;
    const collapsed = ctx.getPrefs()?.exploration?.panelOpen !== true;
    clear(panel);

    let sub;
    if (state === 'loading') sub = MG.t('mgExplorationSearching');
    else if (state === 'idle') sub = eraText() ? MG.t('mgExplorationIdleEra', [eraText()]) : MG.t('mgExplorationIdle');
    else sub = MG.t('mgExplorationCount', [String(items ? items.length : 0)]) + (eraText() ? ` · ${eraText()}` : '');

    const toggle = h('button', {
      type: 'button', class: 'mg-btn mg-btn--sm mg-btn--ghost', aria: { expanded: !collapsed, controls: 'mgs-body' }
    }, icon(collapsed ? 'eye' : 'eyeOff', 13), collapsed ? MG.t('uiShow') : MG.t('uiHide'));
    toggle.addEventListener('click', () => {
      const next = ctx.getPrefs()?.exploration?.panelOpen !== true;
      // Panel open/closed is a preference; the broadcast comes back through
      // onPrefsChanged, which re-renders (and searches on a first open).
      MG.sendMessage({ action: MG.MSG.PREFS_SET, patch: { exploration: { panelOpen: next } } });
    });

    panel.append(h('div', { class: 'mgp-head' },
      icon('spark', 16),
      h('div', { class: 'mgp-title' }, h('h2', { text: MG.t('suggestTitle') }), h('p', { text: sub })),
      toggle));

    if (state === 'loading') {
      panel.append(h('div', { class: 'mgp-bar', role: 'progressbar', aria: { label: MG.t('mgExplorationSearching') } }, h('i')));
      return;
    }
    if (state === 'idle' || collapsed) return;

    const body = h('div', { id: 'mgs-body' });
    if (!items || items.length === 0) {
      body.append(h('div', { class: 'mgp-empty' },
        h('p', { text: explorationSearchFailed ? MG.t('mgExplorationSearchFailed') : MG.t('mgExplorationNoMatch') }),
        explorationSearchFailed
          ? h('button', { type: 'button', class: 'mg-btn mg-btn--sm', on: { click: () => { explorationVideoId = null; runExploration(); } } }, icon('refresh', 13), MG.t('uiRetry'))
          : h('button', { type: 'button', class: 'mg-btn mg-btn--sm', on: { click: () => MG.sendMessage({ action: MG.MSG.UI_OPEN, target: 'popup' }) } }, icon('sliders', 13), MG.t('pgPanelOpen'))));
    } else {
      const list = h('div', { class: 'mgs-list' });
      for (const item of items) {
        const year = item.range && item.range.exact ? `${item.range.max}` : '';
        list.append(h('a', { class: 'mgs-item', href: `/watch?v=${encodeURIComponent(item.videoId)}` },
          h('div', { class: 'mgp-thumb' },
            h('img', { src: `https://i.ytimg.com/vi/${encodeURIComponent(item.videoId)}/mqdefault.jpg`, alt: '', loading: 'lazy' }),
            item.lengthText ? h('span', { class: 'mgp-dur', text: item.lengthText }) : null),
          h('div', null,
            h('div', { class: 'mgp-name', text: item.title }),
            h('div', { class: 'mgp-meta', text: [item.channel, year].filter(Boolean).join(' · ') }),
            h('div', { class: 'mgs-reasons' }, (item.reasons || []).map(r => h('span', { text: r }))))));
      }
      body.append(list);
    }
    panel.append(body, h('p', { class: 'mgp-foot' }, icon('info', 12), MG.t('mgExplorationSession')));
  }

  return { maybeStart, runExploration, findNext, removePanel, resetForNewFilters, onNavigate, onPrefsChanged };

};
