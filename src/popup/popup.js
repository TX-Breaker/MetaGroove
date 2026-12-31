// MetaGroove popup. Opens on what happened on this page (how much was hidden,
// out of how much, and the one next step), then the filter strips. Everything
// saves as it changes: switches and chips at once, typed numbers and sliders
// after a short pause. Expensive work (channel search, suggestions) is always
// an explicit button with a Stop.
//
// Filters belong to the tab the popup was opened on: changing one turns
// MetaGroove on there, and nowhere else.
//
// Talks only to the contract: state/get, filters/set, prefs/set,
// preset/* to the background; page/context, page/revealHidden, scan/start,
// scan/stop to the tab's content script.

(function () {
  'use strict';

  const { h, icon, clear, switchEl, setSwitch, segmented, radioCards, chipInput, durationRange, menu, toast, banner, debounce, format } = MGUI;
  const t = MG.t;
  const MSG = MG.MSG;
  const $ = (id) => document.getElementById(id);

  const GUIDE_PAGE = 'guide/guide.html';
  const ONBOARDING_PAGE = 'onboarding/onboarding.html';
  const ISSUES_PAGE = 'https://github.com/TX-Breaker/MetaGroove/issues/new';
  const CURRENT_YEAR = new Date().getFullYear();
  const YEAR_MIN = MG.schema.YEAR_FLOOR;
  const YEAR_MAX = CURRENT_YEAR + 1;

  const SITES = [
    { platform: 'youtube', url: 'https://www.youtube.com/', icon: 'youtube', name: 'platformNameYouTube' },
    { platform: 'soundcloud', url: 'https://soundcloud.com/', icon: 'cloud', name: 'platformNameSoundCloud' },
    { platform: 'youtubeMusic', url: 'https://music.youtube.com/', icon: 'music', name: 'platformNameYouTubeMusic', experimental: true }
  ];

  // === State ===

  const S = {
    tab: null,
    platform: null,          // youtube | youtubeMusic | soundcloud | null
    filters: null,           // editable copy: this tab's, or the ones used last
    enabled: false,          // on in this tab
    prefs: null,
    presets: [],
    ctx: null,               // page/context answer, null when no content script
    ctxKey: '',
    expanded: new Set(),
    scanChoice: null,
    shortcut: '',
    strip: null,             // the year strip element, updated in place
    whyKey: '',
    channelKey: '',
    lastKey: null,           // the filter touched last: where the delta appears
    change: null,            // { anchor, before, until } while a change lands
    fastTimer: 0
  };

  // Saving is silent when it works: the page's answer (the count, the strip,
  // the delta) is the confirmation. A failure says so.
  function confirmSave(r) {
    const ok = !!(r && r.success);
    if (!ok) toast(t('uiSaveFailed'), { error: true });
    return ok;
  }

  // === Messaging ===

  const send = (message) => MG.sendMessage(message);
  const sendToTab = (message) => MG.tabsSendMessage(S.tab.id, message);

  async function loadState() {
    const r = await send({ action: MSG.STATE_GET, tabId: S.tab.id });
    if (!r || !r.success) throw new Error(r && r.error ? r.error : 'state/get failed');
    S.filters = MG.schema.normalizeFilters(r.effective.filters);
    S.enabled = r.effective.enabled === true;
    S.prefs = r.prefs;
    S.presets = r.presets || [];
  }

  async function loadContext() {
    const r = await sendToTab({ action: MSG.PAGE_CONTEXT });
    S.ctx = r && r.success ? r : null;
  }

  function detectPlatform(url) {
    try {
      const host = new URL(url).hostname;
      if (host === 'music.youtube.com') return 'youtubeMusic';
      if (host === 'youtube.com' || host.endsWith('.youtube.com')) return 'youtube';
      if (host === 'soundcloud.com' || host.endsWith('.soundcloud.com')) return 'soundcloud';
    } catch (e) { /* not a URL we can read */ }
    return null;
  }

  function mode() {
    if (!S.platform) return 'unsupported';
    if (S.prefs && S.prefs.platforms && S.prefs.platforms[S.platform] === false) return 'disabled';
    if (!S.ctx) return 'noscript';
    return 'page';
  }

  // === Saving ===

  const pushFilters = debounce(async () => {
    // Choosing a filter is asking for it: no second switch to find.
    if (!S.enabled && MG.schema.hasActiveFilters(S.filters)) { S.enabled = true; renderMaster(); }
    const r = await send({ action: MSG.FILTERS_SET, tabId: S.tab.id, filters: S.filters, enabled: S.enabled });
    if (confirmSave(r)) watchChange();
    refreshPresetButton();
  }, 400);

  function commitFilters(immediate) {
    if (immediate) pushFilters.now(); else pushFilters();
  }

  async function setEnabled(value) {
    S.enabled = value;
    renderMaster();
    const r = await send({ action: MSG.FILTERS_SET, tabId: S.tab.id, enabled: value });
    confirmSave(r);
    renderPage();
  }

  async function setPrefs(patch) {
    const r = await send({ action: MSG.PREFS_SET, patch });
    confirmSave(r);
    const fresh = await send({ action: MSG.STATE_GET, tabId: S.tab.id });
    if (fresh && fresh.success) S.prefs = fresh.prefs;
  }

  // === Header ===

  function pageTypeLabel() {
    if (!S.ctx) return '';
    const type = S.ctx.pageType;
    if (S.platform === 'soundcloud' && (type === 'channel-videos' || type === 'channel-other')) return t('pageTypeProfile');
    const keys = {
      'channel-videos': 'pageTypeChannel', 'channel-other': 'pageTypeChannel', watch: 'pageTypeVideo',
      search: 'pageTypeSearch', home: 'pageTypeHome', feed: 'pageTypeFeed', playlist: 'pageTypePlaylist'
    };
    return keys[type] ? t(keys[type]) : '';
  }

  function renderContext() {
    const parts = [];
    if (S.platform) {
      parts.push(t(SITES.find(s => s.platform === S.platform).name));
      const type = pageTypeLabel();
      if (type) parts.push(type);
      if (mode() !== 'disabled') parts.push(t('popupThisTab'));
    } else {
      // Only web pages show their host; browser and extension pages get a plain label.
      let host = '';
      try { const u = new URL(S.tab.url); if (/^https?:$/.test(u.protocol)) host = u.hostname; } catch (e) { /* no URL */ }
      parts.push(host || t('popupBrowserPage'));
    }
    $('context').textContent = parts.join(' · ');
  }

  function renderMaster() {
    $('app').classList.toggle('is-paused', !S.enabled && mode() === 'page');
    const box = clear($('master'));
    if (mode() === 'disabled') return;
    box.append(
      h('span', {
        class: `pp-master__label ${S.enabled ? 'is-on' : 'is-off'}`, aria: { hidden: true },
        text: S.enabled ? t('popupActive') : t('popupPaused')
      }),
      switchEl({ checked: S.enabled, label: t('popupMasterLabel'), onChange: (v) => setEnabled(v) })
    );
  }

  // Opens a new issue with the version filled in; the user writes and sends it.
  function reportProblem() {
    const body = `MetaGroove ${chrome.runtime.getManifest().version}\n\n`;
    chrome.tabs.create({ url: `${ISSUES_PAGE}?${new URLSearchParams({ body })}` });
    window.close();
  }

  function openPage(path) {
    chrome.tabs.create({ url: chrome.runtime.getURL(path) });
    window.close();
  }

  function setupMoreMenu() {
    const btn = $('moreBtn');
    btn.append(icon('more', 18));
    menu(btn, () => [
      { label: t('menuOptions'), icon: 'gear', onSelect: () => { chrome.runtime.openOptionsPage(); window.close(); } },
      { label: t('menuGuide'), icon: 'book', onSelect: () => openPage(GUIDE_PAGE) },
      { label: t('menuWelcome'), icon: 'spark', onSelect: () => openPage(ONBOARDING_PAGE) },
      { label: t('guideAboutIssues'), icon: 'info', onSelect: reportProblem },
      'sep',
      { heading: true, label: t('menuTheme') },
      ...MGTheme.MODES.map(m => ({
        label: t(`theme_${m}`), icon: { auto: 'contrast', light: 'sun', dark: 'moon' }[m],
        checked: MGTheme.get() === m, onSelect: () => MGTheme.set(m)
      })),
      'sep',
      { label: t('menuShortcut'), icon: 'keyboard', hint: S.shortcut || t('shortcutNone'), onSelect: openShortcutSettings }
    ], { align: 'right', container: $('app') });
  }

  function openShortcutSettings() {
    const isFirefox = /firefox/i.test(navigator.userAgent);
    if (isFirefox) { openPage('options/options.html#general'); return; }
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
    window.close();
  }

  // === Body ===
  //
  // Cards in the order of the task: This page (your years, what the page
  // holds as a strip of years, what was hidden), Why hidden, Filters, Whole
  // channel. The page card is built once and updated in place on every poll,
  // so the strip's bars and the counts move instead of being redrawn.

  function render() {
    renderContext();
    renderMaster();
    const body = clear($('body'));
    S.strip = null;
    S.whyKey = '';
    S.channelKey = '';
    const m = mode();
    if (m === 'unsupported') {
      body.append(unsupportedState());
    } else if (m === 'disabled') {
      body.append(disabledState());
    } else if (m === 'noscript') {
      body.append(h('section', { class: 'mg-card pp-card', id: 'pageSec', data: { card: 'page' } }, banner({
        kind: 'info', text: t('popupNoScript'),
        actions: [{ label: t('uiReloadPage'), icon: 'refresh', onClick: reloadTab }]
      })));
      body.append(filtersSection({ withYear: true }));
    } else {
      body.append(
        pageCard(),
        h('section', { class: 'mg-card pp-card', id: 'whySec', data: { card: 'why' }, hidden: true }),
        filtersSection({ withYear: false }),
        h('section', { class: 'mg-card pp-card', id: 'channelSec', data: { card: 'channel' }, hidden: true }));
      renderPage();
      // Choosing the years is the first thing to do here: no extra click.
      if (!isOn('year')) toggleEditor(true);
    }
    renderFooter();
    $('app').setAttribute('aria-busy', 'false');
  }

  function stats() {
    return (S.ctx && S.ctx.stats) || { scanned: 0, hidden: 0, pruned: 0, byRule: {}, years: {}, approxYears: 0 };
  }

  function yearRange() {
    const y = S.filters.year;
    return y.enabled ? { min: y.min, max: y.max } : null;
  }

  // --- This page ---

  function pageCard() {
    const card = h('section', { class: 'mg-card pp-card pp-page', id: 'pageSec', data: { card: 'page' }, aria: { label: t('popupThisPage') } });
    const pill = h('button', {
      type: 'button', class: 'mg-range', id: 'rangePill',
      aria: { expanded: false, controls: 'rangeEditor' },
      on: { click: () => toggleEditor() }
    });
    const num = h('span', { class: 'pp-hidden__num mg-num', id: 'hiddenNum' });
    const word = h('span', { class: 'pp-hidden__word', id: 'hiddenWord' });
    const editor = h('div', { class: 'pp-editor', id: 'rangeEditor', hidden: true });
    card.append(
      h('div', { class: 'pp-page__head' }, pill, h('p', { class: 'pp-hidden', id: 'hiddenLine' }, num, word)),
      editor,
      h('div', { class: 'pp-strip', id: 'stripSlot' }),
      h('p', { class: 'pp-meta', id: 'pageMeta' }),
      h('div', { class: 'pp-live', id: 'pageLive' }));
    return card;
  }

  function toggleEditor(force) {
    const pill = $('rangePill');
    const editor = $('rangeEditor');
    if (!pill || !editor) return;
    const open = force === undefined ? editor.hidden : force;
    MGUI.insight.morph(() => {
      if (open && !editor.firstChild) MGUI.append(editor, yearEditor());
      editor.hidden = !open;
      pill.setAttribute('aria-expanded', String(open));
    });
    if (open) S.lastKey = 'year';
  }

  function yearEditor() {
    const sw = switchEl({
      checked: isOn('year'), label: t('rangeFilterOn'),
      onChange: (v) => { setOn('year', v); commitFilters(true); }
    });
    sw.id = 'yearSwitch';
    return [h('p', { class: 'pp-ask', text: t('rangeAsk') }), h('div', { class: 'pp-row' }, h('span', { class: 'pp-row__label', text: t('rangeFilterOn') }), sw), ...yearBody()];
  }

  function paintPill() {
    const pill = $('rangePill');
    if (!pill) return;
    const on = isOn('year');
    const label = on ? format.yearSummary(S.filters.year) : t('rangeAny');
    clear(pill);
    pill.append(h('span', { text: label }), icon('edit', 14));
    pill.classList.toggle('mg-range--off', !on);
    pill.setAttribute('aria-label', `${t('rangeEdit')}: ${label}`);
    const sw = $('yearSwitch');
    if (sw) setSwitch(sw, on);
  }

  function updatePageCard() {
    const st = stats();
    const ctx = S.ctx;
    const scan = ctx.scan || {};
    paintPill();

    const empty = !st.scanned && !st.hidden;
    $('hiddenLine').hidden = empty;
    if (!empty) {
      MGUI.insight.roll($('hiddenNum'), st.hidden);
      $('hiddenNum').classList.toggle('is-zero', st.hidden === 0);
      $('hiddenWord').textContent = st.hidden === 1 ? t('popupStatHiddenLabelOne') : t('popupStatHiddenLabel');
    }

    const slot = $('stripSlot');
    const model = MGUI.insight.yearStripModel(st.years || {}, yearRange(), CURRENT_YEAR);
    if (model.empty) {
      S.strip = null;
      clear(slot).append(h('p', { class: 'pp-none', text: S.enabled ? t('popupStatNone') : t('popupStatPaused') }));
    } else if (S.strip && slot.contains(S.strip)) {
      S.strip.mgUpdate(model);
    } else {
      S.strip = MGUI.insight.yearStrip(model);
      clear(slot).append(S.strip);
    }

    const meta = clear($('pageMeta'));
    meta.hidden = empty;
    if (!empty) {
      const shown = Math.max(0, st.scanned - st.hidden);
      const parts = [shown === 1 ? t('metaShownOne') : t('metaShown', [format.number(shown)])];
      if (st.hidden === 0 && isOn('year') && st.scanned) {
        parts[0] = t('whyNone', [format.number(st.scanned), nounFor(), format.yearSummary(S.filters.year)]);
      }
      if (st.approxYears) parts.push(t('stripApprox', [format.number(st.approxYears)]));
      meta.textContent = parts.join(' · ');
    }

    const live = $('pageLive');
    const active = document.activeElement;
    const focusKey = active && live.contains(active) && active.dataset ? active.dataset.fk : null;
    clear(live);
    // Nothing chosen yet: the question about the years is above already.
    if (!S.enabled && MG.schema.hasActiveFilters(S.filters)) {
      live.append(banner({
        kind: 'brand', iconName: 'power', strong: t('popupOffHere'), text: format.filtersSummary(S.filters),
        actions: [{ label: t('popupTurnOnHere'), icon: 'power', onClick: () => setEnabled(true) }]
      }));
    }
    if (S.enabled && ctx.notice) live.append(banner({ kind: 'info', text: ctx.notice }));
    const next = nextStep(ctx, scan, st);
    if (next && next.kind === 'pruned') live.append(next.el);
    if (!canScanHere()) {
      const status = statusLine(scan);
      if (status) live.append(h('p', { class: 'pp-status' }, h('span', { class: `pp-dot pp-dot--${status.kind}`, aria: { hidden: true } }), status.text));
    }
    const there = goThere(ctx);
    if (there) live.append(there);
    const reveal = switchEl({
      checked: !!ctx.revealHidden,
      label: t('popupRevealHidden'),
      onChange: async (v) => {
        await sendToTab({ action: MSG.REVEAL_HIDDEN, on: v });
        await refreshContext(true);
      }
    });
    reveal.dataset.fk = 'reveal';
    live.append(h('div', { class: 'pp-row' },
      h('span', { class: 'pp-row__label' }, t('popupRevealHidden'), h('small', { text: t('popupRevealHiddenHint') })),
      reveal));
    if (S.platform === 'youtube' && ctx.pageType === 'watch') watchControls(live);
    if (focusKey) {
      const again = live.querySelector(`[data-fk="${focusKey}"]`);
      if (again) again.focus();
    }
  }

  // YouTube's home and feeds hold recent videos only: offer the years instead.
  function goThere(ctx) {
    if (S.platform !== 'youtube' || !S.enabled || !isOn('year')) return null;
    if (!['home', 'feed', 'other'].includes(ctx.pageType)) return null;
    return h('button', {
      type: 'button', class: 'mg-btn mg-btn--primary mg-btn--block', data: { fk: 'there' },
      on: { click: async () => { await chrome.tabs.update(S.tab.id, { url: MG.period.topUrl(t('periodTopicMusic'), S.filters.year) }); window.close(); } }
    }, icon('play', 14), t('popupGoThere', [format.yearSummary(S.filters.year)]));
  }

  // Re-render what the page reports (polled), keeping keyboard focus in place.
  function renderPage() {
    if (!$('rangePill') || mode() !== 'page' || !S.ctx) return;
    updatePageCard();
    renderWhy();
    renderChannel();
    paintEffects();
  }

  // --- Why hidden ---

  function renderWhy() {
    const sec = $('whySec');
    if (!sec) return;
    const st = stats();
    const rows = MGUI.insight.whyHiddenModel(st.byRule || {}, S.filters, st.years || {});
    const key = JSON.stringify(rows);
    if (key === S.whyKey) return;
    S.whyKey = key;
    sec.hidden = !rows.length;
    clear(sec);
    if (rows.length) sec.append(h('h2', { class: 'mg-card__title', text: t('whyTitle') }), MGUI.insight.whyHidden(rows));
  }

  function nextStep(ctx, scan, st) {
    if (!S.enabled || scan.state === 'running') return null;
    if (scan.partial) {
      const canIndex = S.platform === 'youtube' && ctx.pageType === 'channel-videos' && scan.mode !== 'index';
      return {
        kind: 'partial',
        el: banner({
          kind: 'warn', strong: scan.stopReason ? t('popupPartialTitleBecause', [scan.stopReason]) : t('popupPartialTitle'), text: canIndex ? t('popupPartialText') : t('popupPartialTextRetry'),
          actions: [canIndex
            ? { label: t('popupReadFullList'), icon: 'scan', onClick: () => scanStart('index') }
            : { label: t('uiRetry'), icon: 'refresh', onClick: () => scanStart(scan.mode || 'full') }]
        })
      };
    }
    if (scan.state === 'stale') {
      return {
        kind: 'stale',
        el: banner({
          kind: 'info', text: t('popupStaleText'),
          actions: [{ label: t('popupScanRepeat'), icon: 'refresh', onClick: () => scanStart(scan.mode || 'full') }]
        })
      };
    }
    if (st.pruned > 0) {
      return {
        kind: 'pruned',
        el: banner({
          kind: 'info', text: t('popupPrunedText', [format.number(st.pruned)]),
          actions: [{ label: t('uiReloadPage'), icon: 'refresh', onClick: reloadTab }]
        })
      };
    }
    return null;
  }

  function nounFor() {
    return S.platform === 'soundcloud' || S.platform === 'youtubeMusic' ? t('nounTracks') : t('nounVideos');
  }

  function statusLine(scan) {
    if (!S.enabled) return null;
    const modeName = scan.mode === 'index' ? t('scanModeIndex') : t('scanModeFull');
    switch (scan.state) {
      case 'running':
        return { kind: 'busy', text: scan.mode === 'index' && scan.progress ? t('popupScanReading', [format.number(scan.progress)]) : `${t('popupScanRunning')} · ${modeName}` };
      case 'done':
        if (scan.mode === 'full' || scan.mode === 'index') return { kind: 'ok', text: `${t('popupScanDone')} · ${modeName}` };
        return { kind: 'ok', text: t('popupLiveUpdate') };
      case 'stopped':
        return { kind: 'warn', text: scan.stopReason ? t('popupScanStoppedBecause', [scan.stopReason]) : t('popupScanStopped') };
      case 'stale':
        return { kind: 'info', text: t('popupScanStale') };
      default:
        return canScanHere()
          ? { kind: 'idle', text: t('popupOnlyLoaded') }
          : { kind: 'ok', text: t('popupLiveUpdate') };
    }
  }

  function canScanHere() {
    const ctx = S.ctx;
    if (!ctx || !(ctx.capabilities || []).includes('scan')) return false;
    if (S.platform === 'youtube') return ctx.pageType === 'channel-videos';
    if (S.platform === 'soundcloud') return ['channel-videos', 'channel-other', 'search', 'home'].includes(ctx.pageType);
    return false;
  }

  // --- Whole channel ---

  function renderChannel() {
    const sec = $('channelSec');
    if (!sec) return;
    const ctx = S.ctx;
    const scan = ctx.scan || {};
    const st = stats();
    const can = canScanHere();
    const key = JSON.stringify([can, scan, st.scanned, st.pruned, ctx.page && ctx.page.totalVideos, S.enabled,
      MG.schema.hasActiveFilters(S.filters), S.filters.year, S.scanChoice, S.prefs.channelScan, S.prefs.autoPickSortOrder]);
    if (key === S.channelKey) return;
    S.channelKey = key;
    sec.hidden = !can;
    const active = document.activeElement;
    const focusKey = active && sec.contains(active) && active.dataset ? active.dataset.fk : null;
    const openMethod = !!sec.querySelector('details[open]');
    clear(sec);
    if (!can) return;
    const isYT = S.platform === 'youtube';
    sec.append(h('h2', { class: 'mg-card__title', text: isYT ? t('scanCardTitle') : t('scanCardTitleSc') }));

    if (scan.state === 'running') {
      const status = statusLine(scan);
      sec.append(
        h('div', { class: 'mg-progress mg-progress--indeterminate', role: 'progressbar', aria: { label: t('popupScanRunning') } }, h('i')),
        h('p', { class: 'pp-status' }, h('span', { class: 'pp-dot pp-dot--busy', aria: { hidden: true } }), status.text),
        h('div', { class: 'pp-row' },
          h('p', { class: 'pp-row__hint', text: t('popupScanKeepsGoing') }),
          h('button', { type: 'button', class: 'mg-btn mg-btn--sm', data: { fk: 'stop' }, on: { click: () => scanStop() } }, icon('stop', 13), t('popupScanStop'))));
    } else {
      const next = nextStep(ctx, scan, st);
      if (next && next.kind !== 'pruned') {
        sec.append(next.el);
      } else {
        const total = ctx.page && ctx.page.totalVideos;
        sec.append(h('p', { class: 'pp-line', text: total
          ? t('channelShowsOf', [format.number(st.scanned), format.number(total), nounFor()])
          : t('channelLoadedOnly', [format.number(st.scanned), nounFor()]) }));
        const status = statusLine(scan);
        if (status && scan.state && scan.state !== 'idle') {
          sec.append(h('p', { class: 'pp-status' }, h('span', { class: `pp-dot pp-dot--${status.kind}`, aria: { hidden: true } }), status.text));
        }
        sec.append(channelActions(openMethod));
      }
    }
    if (focusKey) {
      const again = sec.querySelector(`[data-fk="${focusKey}"]`);
      if (again) again.focus();
    }
  }

  function channelActions(openMethod) {
    const isYT = S.platform === 'youtube';
    const auto = S.prefs.channelScan.defaultMode;
    if (!S.scanChoice) S.scanChoice = auto === 'index' && isYT ? 'index' : 'full';
    const active = MG.schema.hasActiveFilters(S.filters);
    const autoCheck = h('input', { type: 'checkbox', checked: auto === 'full' || auto === 'index' });
    autoCheck.addEventListener('change', () => {
      setPrefs({ channelScan: { defaultMode: autoCheck.checked ? S.scanChoice : 'ask' } });
    });

    const method = h('details', { class: 'pp-method', open: openMethod },
      h('summary', {}, h('span', { text: t('channelMethod') }),
        h('em', { text: isYT && S.scanChoice === 'index' ? t('scanModeIndex') : t('scanModeFull') }),
        icon('down', 13, 'pp-method__chev')));
    if (isYT) {
      method.append(radioCards({
        options: [
          { value: 'full', title: t('scanModeFull'), desc: t('scanModeFullDesc') },
          { value: 'index', title: t('scanModeIndex'), desc: t('scanModeIndexDesc') }
        ],
        value: S.scanChoice, label: t('channelMethod'),
        onChange: (v) => {
          S.scanChoice = v;
          if (autoCheck.checked) setPrefs({ channelScan: { defaultMode: v } });
          const em = method.querySelector('summary em');
          if (em) em.textContent = v === 'index' ? t('scanModeIndex') : t('scanModeFull');
        }
      }));
    } else {
      method.append(h('p', { class: 'mg-hint', text: t('scanModeFullDescSc') }));
    }
    method.append(h('label', { class: 'mg-check' }, autoCheck, h('span', { text: isYT ? t('scanAuto') : t('scanAutoSc') })));

    return h('div', { class: 'pp-channel' },
      h('button', {
        type: 'button', class: 'mg-btn mg-btn--primary mg-btn--block', disabled: !active || !S.enabled,
        data: { fk: 'scanStart' }, on: { click: () => scanStart(isYT ? S.scanChoice : 'full') }
      }, icon('play', 14), isYT ? t('scanStart') : t('scanStartSc')),
      !active ? h('p', { class: 'mg-hint', text: t('scanNeedsFilter') }) : null,
      active && isYT && S.prefs.autoPickSortOrder && S.filters.year.enabled ? sortNote() : null,
      method);
  }

  function sortNote() {
    const y = S.filters.year;
    const max = y.max === null ? CURRENT_YEAR : y.max;
    const oldest = max < CURRENT_YEAR - 2;
    return h('p', { class: 'mg-hint pp-sortnote' }, icon('sort', 14),
      oldest ? t('scanSortOldest', [String(y.min)]) : t('scanSortNewest', [String(max)]));
  }

  async function scanStart(scanMode) {
    const r = await sendToTab({ action: MSG.SCAN_START, mode: scanMode });
    if (!r || !r.success) toast(t('scanStartFailed'), { error: true });
    await refreshContext(true);
  }

  async function scanStop() {
    await sendToTab({ action: MSG.SCAN_STOP });
    await refreshContext(true);
  }

  // --- Answering a change where it was made ---
  //
  // After a filter change the page re-evaluates in a few hundred ms. Poll
  // faster (for up to eight seconds) until the count settles: the page is
  // idle and two readings agree. Then a "+8" / "−3" chip appears beside the
  // control that caused it.

  function anchorFor(key) {
    if (!key || key === 'year') return $('rangePill');
    return document.querySelector(`.pp-frow[data-key="${key}"] .pp-frow__sum`) || $('rangePill');
  }

  function watchChange() {
    if (!S.ctx || !S.ctx.stats || !$('rangePill')) return;
    S.change = { anchor: anchorFor(S.lastKey), before: S.ctx.stats.hidden, until: Date.now() + 8000 };
    clearTimeout(S.fastTimer);
    const tick = async () => {
      if (!S.change) return;
      if (Date.now() > S.change.until) { S.change = null; return; }
      await refreshContext(false);
      S.fastTimer = setTimeout(tick, 250);
    };
    S.fastTimer = setTimeout(tick, 250);
  }

  function noteChangeLanded() {
    const c = S.change;
    if (!c || !S.ctx || !S.ctx.stats) return;
    const diff = MGUI.insight.settleChange(c, S.ctx.stats.hidden, !!S.ctx.busy);
    if (diff === null) return;
    S.change = null;
    MGUI.insight.delta(c.anchor, diff);
  }

  // Each "on" filter row shows what it hides on this page: "−3".
  function paintEffects() {
    const byRule = stats().byRule || {};
    document.querySelectorAll('.pp-frow[data-key]').forEach(row => {
      const key = row.dataset.key;
      const el = row.querySelector('.pp-frow__effect');
      if (!el) return;
      const n = isOn(key) ? (byRule[key] || 0) : 0;
      el.textContent = n ? `−${format.number(n)}` : '';
      el.hidden = !n;
    });
  }

  // === Video page ===

  function watchControls(sec) {
    const ex = S.prefs.exploration;
    sec.append(prefRow(t('prefFilterSidebar'), S.prefs.filterSidebar !== false, (v) => setPrefs({ filterSidebar: v }), 'sidebar'));
    sec.append(prefRow(t('prefRelatedChip'), ex.autoSelectRelatedChip !== false, (v) => setPrefs({ exploration: { autoSelectRelatedChip: v } }), 'related'));

    const card = h('div', { class: 'mg-card' }, h('h2', { class: 'mg-card__title', text: t('suggestTitle') }));
    if (ex.enabled === false) {
      card.append(h('p', { class: 'mg-hint', text: t('suggestOff') }),
        h('button', { type: 'button', class: 'mg-btn mg-btn--block', data: { fk: 'suggest' }, on: { click: async () => { await setPrefs({ exploration: { enabled: true } }); renderPage(); } } }, icon('power', 14), t('suggestTurnOn')));
    } else {
      const open = ex.panelOpen === true;
      card.append(h('p', { class: 'mg-hint', text: t('suggestIntro') }),
        h('button', {
          type: 'button', class: 'mg-btn mg-btn--block', data: { fk: 'suggest' },
          on: { click: async () => { await setPrefs({ exploration: { panelOpen: !open } }); renderPage(); } }
        }, icon(open ? 'eyeOff' : 'eye', 14), open ? t('suggestHidePanel') : t('suggestShowPanel')));
    }
    sec.append(card);
  }

  function prefRow(label, checked, onChange, fk) {
    const sw = switchEl({ checked, label, onChange });
    sw.dataset.fk = fk;
    return h('div', { class: 'pp-row' }, h('span', { class: 'pp-row__label', text: label }), sw);
  }

  // === Empty states ===

  function unsupportedState() {
    const sites = h('div', { class: 'pp-sites' }, SITES.map(site => {
      const off = S.prefs && S.prefs.platforms[site.platform] === false;
      return h('div', { class: 'pp-site' }, icon(site.icon, 18),
        h('span', { class: 'pp-site__name' }, t(site.name),
          site.experimental || off ? h('small', { text: off ? t('platformOffNote') : t('platformExperimental') }) : null),
        h('button', {
          type: 'button', class: 'mg-btn mg-btn--sm', aria: { label: t('uiOpenSite', [t(site.name)]) },
          on: { click: () => { chrome.tabs.create({ url: site.url }); window.close(); } }
        }, t('uiOpen'), icon('external', 13)));
    }));
    return h('div', { class: 'mg-empty' },
      h('h2', { text: t('unsupportedTitle') }),
      h('p', { text: t('unsupportedText') }),
      sites);
  }

  function disabledState() {
    const site = SITES.find(s => s.platform === S.platform);
    return h('div', { class: 'mg-empty' },
      h('h2', { text: t('disabledTitle', [t(site.name)]) }),
      h('p', { text: site.experimental ? `${t('disabledText')} ${t('platformExperimentalLong')}` : t('disabledText') }),
      h('div', { class: 'pp-row' },
        h('button', {
          type: 'button', class: 'mg-btn mg-btn--primary',
          on: {
            click: async () => {
              await setPrefs({ platforms: { [S.platform]: true } });
              toast(t('disabledTurnedOn'));
              render();
              await reloadTab();
            }
          }
        }, icon('power', 14), t('disabledTurnOn')),
        h('button', { type: 'button', class: 'mg-btn mg-btn--ghost', on: { click: () => { chrome.runtime.openOptionsPage(); window.close(); } } }, t('menuOptions'))));
  }

  async function reloadTab() {
    try { await chrome.tabs.reload(S.tab.id); } catch (e) { /* tab gone */ }
    setTimeout(() => refreshContext(true), 1500);
  }

  // === Filters ===

  // withYear: the year keeps a row only where there is no page card (an
  // unsupported site, or a tab without the content script); elsewhere it
  // lives on the range pill.
  function filtersSection({ withYear = true }) {
    const sec = h('section', { class: 'mg-card pp-card', data: { card: 'filters' }, aria: { labelledby: 'filtersTitle' } });
    sec.append(h('h2', { class: 'mg-card__title', id: 'filtersTitle' }, t('popupFilters'), h('small', { id: 'activeCount' })));

    const rows = h('div', { class: 'pp-frows' },
      withYear ? filterRow('year', t('filterYear'), yearBody) : null,
      filterRow('duration', t('filterDuration'), durationBody),
      filterRow('include', t('filterInclude'), () => termsBody('include', 'terms', t('filterIncludeHint'), t('filterAddWord'))),
      filterRow('exclude', t('filterExclude'), () => termsBody('exclude', 'terms', t('filterExcludeHint'), t('filterAddWord'))),
      S.platform === 'youtube' ? filterRow('kinds', t('filterKinds'), kindsBody) : null,
      filterRow('alwaysShowChannels', t('filterAlways'), alwaysBody));
    const showHashtags = S.platform === 'soundcloud';
    if (showHashtags) rows.append(filterRow('hashtags', t('filterHashtags'), hashtagsBody));
    sec.append(rows);

    if (!showHashtags && S.filters.hashtags.enabled) {
      sec.append(h('p', { class: 'pp-na' }, icon('info', 14), t('filterHashtagsNotHere')));
    }
    sec.append(h('p', { class: 'mg-hint pp-only-here' }, icon('tab', 14), t('popupOnlyHere')));
    queueMicrotask(updateActiveCount);
    return sec;
  }

  function isOn(key) {
    return !!S.filters[key].enabled;
  }

  function summaryOf(key) {
    const f = S.filters;
    switch (key) {
      case 'year': return format.yearSummary(f.year);
      case 'duration': return format.durationSummary(f.duration);
      case 'include': return f.include.terms.length ? format.countWords(f.include.terms.length) : '–';
      case 'exclude': return f.exclude.terms.length ? format.countWords(f.exclude.terms.length) : '–';
      case 'alwaysShowChannels': return f.alwaysShowChannels.channels.length ? format.countChannels(f.alwaysShowChannels.channels.length) : '–';
      case 'kinds': return isOn('kinds') ? format.kindsSummary(f.kinds) : '–';
      case 'hashtags': return f.hashtags.tags.length ? format.countTags(f.hashtags.tags.length, f.hashtags.match) : '–';
      default: return '';
    }
  }

  // The year row carries the band while the filter is on.
  function paintSummary(el, key) {
    el.textContent = summaryOf(key);
    el.className = `pp-frow__sum${key === 'year' && isOn('year') ? ' mg-band' : ''}`;
  }

  function updateActiveCount() {
    const el = $('activeCount');
    if (!el) return;
    const keys = ['year', 'duration', 'include', 'exclude', 'alwaysShowChannels', 'hashtags'];
    if (S.platform === 'youtube') keys.push('kinds');
    const n = keys.filter(isOn).length;
    el.textContent = n === 0 ? t('filtersNoneActive') : n === 1 ? t('filtersOneActive') : t('filtersActive', [String(n)]);
    el.classList.toggle('is-on', n > 0);
  }

  // Refreshes a row's switch, summary and on-state after its value changed.
  function syncRow(key) {
    updateActiveCount();
    if (key === 'year') { paintPill(); renderPage(); }
    if (key === 'kinds') {
      document.querySelectorAll('[data-kind]').forEach(input => { input.checked = isOn('kinds') && S.filters.kinds[input.dataset.kind]; });
    }
    const row = document.querySelector(`.pp-frow[data-key="${key}"]`);
    if (!row) return;
    row.classList.toggle('is-on', isOn(key));
    setSwitch(row.querySelector('.pp-frow__head .mg-switch'), isOn(key));
    paintSummary(row.querySelector('.pp-frow__sum'), key);
  }

  function setOn(key, value) {
    S.filters[key].enabled = value;
    S.lastKey = key;
    syncRow(key);
  }

  function filterRow(key, name, buildBody) {
    const bodyId = `fbody-${key}`;
    const open = S.expanded.has(key);
    const body = h('div', { class: 'pp-frow__body', id: bodyId, hidden: !open });
    let built = false;
    const build = () => { if (!built) { MGUI.append(body, [buildBody()]); built = true; } };
    if (open) build();

    const sum = h('span');
    paintSummary(sum, key);
    const toggle = h('button', {
      type: 'button', class: 'pp-frow__toggle', aria: { expanded: open, controls: bodyId }
    }, icon('chevron', 14, 'pp-frow__chev'),
    h('span', { class: 'pp-frow__name', text: name }), sum,
    h('span', { class: 'pp-frow__effect mg-num', hidden: true }));
    toggle.addEventListener('click', () => {
      const next = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(next));
      MGUI.insight.morph(() => {
        if (next) { build(); S.expanded.add(key); } else S.expanded.delete(key);
        body.hidden = !next;
      });
    });

    const sw = switchEl({
      checked: isOn(key), label: name,
      onChange: (v) => { setOn(key, v); commitFilters(true); }
    });

    return h('div', { class: `pp-frow${isOn(key) ? ' is-on' : ''}`, data: { key } },
      h('div', { class: 'pp-frow__head' }, toggle, sw), body);
  }

  // --- Year ---

  function yearBody() {
    const y = S.filters.year;
    const error = h('p', { class: 'mg-field-error', role: 'alert', hidden: true });
    const minInput = h('input', { type: 'number', class: 'mg-input mg-num', id: 'yearMin', min: String(YEAR_MIN), max: String(YEAR_MAX), value: String(y.min), inputMode: 'numeric' });
    const maxInput = h('input', { type: 'number', class: 'mg-input mg-num', id: 'yearMax', min: String(YEAR_MIN), max: String(YEAR_MAX), value: y.max === null ? '' : String(y.max), placeholder: t('filterYearToday'), inputMode: 'numeric' });

    const quick = [
      { label: t('yearQuick2005'), min: 2005, max: 2009 },
      { label: t('yearQuick2010'), min: 2010, max: 2014 },
      { label: t('yearQuick2015'), min: 2015, max: 2019 },
      { label: t('yearQuickLast5'), min: CURRENT_YEAR - 4, max: null }
    ];
    const quickBox = h('div', { class: 'mg-quick', role: 'group', aria: { label: t('yearQuickLabel') } });
    const paintQuick = () => {
      quickBox.querySelectorAll('button').forEach((b, i) => {
        b.setAttribute('aria-pressed', String(quick[i].min === S.filters.year.min && quick[i].max === S.filters.year.max));
      });
    };
    quick.forEach(q => quickBox.append(h('button', {
      type: 'button', text: q.label,
      on: {
        click: () => {
          Object.assign(S.filters.year, { min: q.min, max: q.max });
          minInput.value = String(q.min);
          maxInput.value = q.max === null ? '' : String(q.max);
          showError(null);
          setOn('year', true);
          paintQuick();
          commitFilters(true);
        }
      }
    })));
    paintQuick();

    function showError(message) {
      error.hidden = !message;
      error.textContent = message || '';
      minInput.setAttribute('aria-invalid', String(!!message));
      maxInput.setAttribute('aria-invalid', String(!!message));
    }

    function onInput() {
      const min = parseInt(minInput.value, 10);
      const maxRaw = maxInput.value.trim();
      const max = maxRaw === '' ? null : parseInt(maxRaw, 10);
      if (!Number.isFinite(min) || min < YEAR_MIN || min > YEAR_MAX || (max !== null && (!Number.isFinite(max) || max > YEAR_MAX))) {
        showError(t('filterYearInvalid', [String(YEAR_MIN), String(YEAR_MAX)]));
        pushFilters.cancel();
        return;
      }
      if (max !== null && min > max) {
        showError(t('filterYearOrder'));
        pushFilters.cancel();
        return;
      }
      showError(null);
      Object.assign(S.filters.year, { min, max });
      setOn('year', true);
      paintQuick();
      commitFilters(false);
    }
    minInput.addEventListener('input', onInput);
    maxInput.addEventListener('input', onInput);

    const unknown = h('input', { type: 'checkbox', checked: y.includeUnknown === true });
    unknown.addEventListener('change', () => { S.filters.year.includeUnknown = unknown.checked; commitFilters(true); });

    return [
      h('div', { class: 'pp-fields' },
        h('label', { for: 'yearMin', text: t('filterYearFrom') }), minInput,
        h('label', { for: 'yearMax', text: t('filterYearTo') }), maxInput),
      error,
      quickBox,
      h('label', { class: 'mg-check' }, unknown, h('span', { text: t('filterYearIncludeUnknown') })),
      h('p', { class: 'mg-hint', text: t('filterYearHint') })
    ];
  }

  // --- Length ---

  function durationBody() {
    const d = S.filters.duration;
    const line = h('p', { class: 'pp-readout-line', aria: { live: 'polite' }, text: format.durationSummary(d) });
    const quick = [
      { label: t('durationQuickNoShorts'), minSec: 60, maxSec: null },
      { label: t('durationQuickLongMixes'), minSec: 1800, maxSec: null }
    ];
    const quickBox = h('div', { class: 'mg-quick', role: 'group', aria: { label: t('durationQuickLabel') } });
    const paintQuick = () => quickBox.querySelectorAll('button').forEach((b, i) => {
      b.setAttribute('aria-pressed', String(quick[i].minSec === S.filters.duration.minSec && quick[i].maxSec === S.filters.duration.maxSec));
    });
    const range = durationRange({
      minSec: d.minSec, maxSec: d.maxSec,
      onInput: ({ minSec, maxSec }) => {
        Object.assign(S.filters.duration, { minSec, maxSec });
        line.textContent = format.durationSummary(S.filters.duration);
        setOn('duration', !!(minSec || maxSec !== null));
        paintQuick();
        commitFilters(false);
      },
      onChange: () => commitFilters(true)
    });
    quick.forEach(q => quickBox.append(h('button', {
      type: 'button', text: q.label,
      on: {
        click: () => {
          Object.assign(S.filters.duration, { minSec: q.minSec, maxSec: q.maxSec });
          range.range.set(q.minSec, q.maxSec);
          line.textContent = format.durationSummary(S.filters.duration);
          setOn('duration', true);
          paintQuick();
          commitFilters(true);
        }
      }
    })));
    paintQuick();
    return [line, range, quickBox, h('p', { class: 'mg-hint', text: t('filterDurationHint') })];
  }

  // --- Word and channel lists ---

  function termsBody(key, field, hint, placeholder) {
    const input = chipInput({
      values: S.filters[key][field], placeholder, label: placeholder,
      onChange: (list) => {
        S.filters[key][field] = list;
        setOn(key, list.length > 0);
        commitFilters(true);
      }
    });
    return [input, h('p', { class: 'mg-hint', text: hint })];
  }

  function alwaysBody() {
    const parts = termsBody('alwaysShowChannels', 'channels', t('filterAlwaysHint'), t('filterAddChannel'));
    const name = S.ctx && S.ctx.page && S.ctx.page.channelName;
    if (name) {
      const value = name.trim().toLowerCase();
      const btn = h('button', {
        type: 'button', class: 'mg-btn mg-btn--sm',
        disabled: S.filters.alwaysShowChannels.channels.includes(value),
        on: { click: () => { parts[0].chips.add(value); btn.disabled = true; } }
      }, icon('plus', 13), t('filterAddThisChannel', [name]));
      parts.splice(1, 0, btn);
    }
    return parts;
  }

  function hashtagsBody() {
    const input = chipInput({
      values: S.filters.hashtags.tags, placeholder: t('filterAddTag'), label: t('filterAddTag'),
      normalize: (s) => s.trim().toLowerCase().replace(/^#+/, ''),
      onChange: (list) => { S.filters.hashtags.tags = list; setOn('hashtags', list.length > 0); commitFilters(true); }
    });
    const match = segmented({
      label: t('filterHashtagsMatch'), value: S.filters.hashtags.match,
      options: [{ value: 'any', label: t('filterHashtagsAnyLabel') }, { value: 'all', label: t('filterHashtagsAllLabel') }],
      onChange: (v) => { S.filters.hashtags.match = v; syncRow('hashtags'); commitFilters(true); }
    });
    return [input, h('div', { class: 'pp-scope' }, h('span', { class: 'pp-scope__label', text: t('filterHashtagsMatch') }), match),
      h('p', { class: 'mg-hint', text: t('filterHashtagsHint') })];
  }

  // --- Live, premieres, mixes ---

  function kindsBody() {
    const box = (key, label) => {
      const input = h('input', { type: 'checkbox', checked: isOn('kinds') && S.filters.kinds[key] });
      input.addEventListener('change', () => {
        // The row was off: only what is ticked now counts.
        if (!isOn('kinds')) Object.assign(S.filters.kinds, { live: false, upcoming: false, mixes: false });
        S.filters.kinds[key] = input.checked;
        const { live, upcoming, mixes } = S.filters.kinds;
        const any = live || upcoming || mixes;
        // Switched on again later, the row starts from all three.
        if (!any) Object.assign(S.filters.kinds, { live: true, upcoming: true, mixes: true });
        setOn('kinds', any);
        commitFilters(true);
      });
      input.dataset.kind = key;
      return h('label', { class: 'mg-check' }, input, h('span', { text: label }));
    };
    return [box('live', t('filterKindsLive')), box('upcoming', t('filterKindsUpcoming')), box('mixes', t('filterKindsMixes')),
      h('p', { class: 'mg-hint', text: t('filterKindsHint') })];
  }

  // === Footer: presets ===

  function matchingPreset() {
    const current = JSON.stringify(MG.schema.normalizeFilters(S.filters));
    return S.presets.find(p => JSON.stringify(MG.schema.normalizeFilters(p.filters)) === current) || null;
  }

  function refreshPresetButton() {
    const label = document.querySelector('.pp-preset-btn span');
    if (!label) return;
    const match = matchingPreset();
    label.textContent = match ? match.name : t('presetButton');
  }

  function renderFooter() {
    const footer = $('footer');
    const m = mode();
    footer.hidden = m === 'disabled' || m === 'unsupported';
    clear(footer);
    if (footer.hidden) return;

    const presetBtn = h('button', { type: 'button', class: 'mg-btn pp-preset-btn' }, icon('layers', 15), h('span'), icon('down', 13));
    menu(presetBtn, () => {
      const match = matchingPreset();
      const items = S.presets.length
        ? S.presets.slice().sort((a, b) => a.name.localeCompare(b.name)).map(p => ({
          label: p.name, checked: match ? match.id === p.id : false, onSelect: () => applyPreset(p)
        }))
        : [{ label: t('presetNone'), disabled: true }];
      return [
        { heading: true, label: t('presetMenuTitle') }, ...items, 'sep',
        { label: t('presetSaveAs'), icon: 'plus', onSelect: showSaveForm },
        { label: t('presetManage'), icon: 'sliders', onSelect: () => openPage('options/options.html#presets') }
      ];
    }, { container: $('app') });

    footer.append(presetBtn,
      h('button', { type: 'button', class: 'mg-btn mg-btn--ghost', on: { click: showSaveForm } }, t('presetSaveShort')));
    refreshPresetButton();
  }

  async function applyPreset(preset) {
    pushFilters.flush();
    const previous = { filters: JSON.parse(JSON.stringify(S.filters)), enabled: S.enabled };
    const r = await send({ action: MSG.PRESET_APPLY, id: preset.id, tabId: S.tab.id });
    if (!r || !r.success) { toast(t('uiSaveFailed'), { error: true }); return; }
    await loadState();
    render();
    toast(t('presetApplied', [preset.name]), {
      actionLabel: t('uiUndo'),
      onAction: async () => {
        await send({ action: MSG.FILTERS_SET, tabId: S.tab.id, ...previous });
        await loadState();
        render();
      }
    });
  }

  function showSaveForm() {
    const footer = $('footer');
    clear(footer);
    const input = h('input', { type: 'text', class: 'mg-input', placeholder: t('presetNamePlaceholder'), aria: { label: t('presetNamePlaceholder') }, maxLength: 60, required: true });
    const form = h('form', { class: 'pp-save' }, input,
      h('button', { type: 'submit', class: 'mg-btn mg-btn--primary', text: t('uiSave') }),
      h('button', { type: 'button', class: 'mg-btn mg-btn--ghost', text: t('uiCancel'), on: { click: () => renderFooter() } }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      pushFilters.flush();
      const existed = S.presets.some(p => p.name === name);
      const r = await send({ action: MSG.PRESET_SAVE, name, filters: S.filters });
      if (!r || !r.success) { toast(t('uiSaveFailed'), { error: true }); return; }
      await loadState();
      renderFooter();
      toast(existed ? t('presetUpdated', [name]) : t('presetSaved', [name]));
    });
    form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); renderFooter(); } });
    footer.append(form);
    input.focus();
  }

  // === Polling ===

  async function refreshContext(force) {
    if (!S.platform || mode() === 'disabled') return;
    const before = S.ctxKey;
    const hadScript = !!S.ctx;
    const known = S.ctx;
    await loadContext();
    // The tab is loading (a search asked again inside new years): keep what
    // is on screen for a few seconds instead of calling the page dead.
    if (S.ctx) S.lostAt = 0;
    else if (hadScript && Date.now() - (S.lostAt || (S.lostAt = Date.now())) < 6000) { S.ctx = known; return; }
    S.ctxKey = JSON.stringify(S.ctx);
    if (!!S.ctx !== hadScript) { render(); return; }
    if (force || S.ctxKey !== before) {
      renderContext();
      renderPage();
    }
    noteChangeLanded();
  }

  // === Init ===

  async function init() {
    MG.applyI18n();
    setupMoreMenu();
    // The control the user works in is where the answer to a change appears.
    $('body').addEventListener('focusin', (e) => {
      const row = e.target.closest && e.target.closest('.pp-frow[data-key]');
      if (row) S.lastKey = row.dataset.key;
      else if (e.target.closest && e.target.closest('#rangeEditor, #rangePill')) S.lastKey = 'year';
    });
    try {
      chrome.commands.getAll((commands) => {
        void chrome.runtime.lastError;
        const cmd = (commands || []).find(c => c.name === 'toggle-filters');
        S.shortcut = cmd && cmd.shortcut ? cmd.shortcut : '';
      });
    } catch (e) { /* commands API missing */ }

    let tabs = await MG.tabsQuery({ active: true, currentWindow: true });
    if (!tabs.length) tabs = await MG.tabsQuery({ active: true, lastFocusedWindow: true });
    S.tab = tabs[0] || { id: null, url: '' };
    S.platform = detectPlatform(S.tab.url || '');

    try {
      await loadState();
    } catch (error) {
      clear($('body')).append(h('div', { class: 'pp-sec' }, banner({ kind: 'danger', text: t('popupLoadFailed') })));
      $('app').setAttribute('aria-busy', 'false');
      return;
    }
    if (S.platform && S.prefs.platforms[S.platform] !== false) await loadContext();
    S.ctxKey = JSON.stringify(S.ctx);
    render();
    setInterval(() => refreshContext(false), 1000);
    // Closing the popup saves a number still being typed, and nothing else.
    window.addEventListener('pagehide', () => pushFilters.flush());
  }

  init();
})();
