// MetaGroove in-page UI host. Everything MetaGroove draws inside YouTube,
// YouTube Music or SoundCloud lives in a Shadow DOM: the platform's CSS cannot
// reach in and ours cannot leak out. Each host carries data-theme="light|dark"
// taken from the platform's own theme (YouTube marks dark mode with a `dark`
// attribute on <html>), so the shared tokens (MG.uiStyles) pick the palette.
//
// Also the status badge, shared by the three platforms through lifecycle.js:
// a pill in a corner (prefs.statusBadgeCorner). Its round button turns the
// filters of this tab on and off; the rest of it opens a small panel with the
// counts, the search state, Stop, "show hidden" and "open MetaGroove".

'use strict';

globalThis.MG = globalThis.MG || {};

(() => {

  const { h, icon, clear } = MGUI;
  const t = (key, subs) => MG.t(key, subs);
  const hosts = new Set();

  // === Theme ===

  function pageTheme() {
    const root = document.documentElement;
    if (root.hasAttribute('dark')) return 'dark';
    const host = location.hostname;
    if (/(^|\.)youtube\.com$/.test(host)) return 'light';   // YouTube states dark explicitly
    try {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch (e) { return 'light'; }
  }

  function syncThemes() {
    const theme = pageTheme();
    hosts.forEach(host => { if (host.getAttribute('data-theme') !== theme) host.setAttribute('data-theme', theme); });
  }

  let themeWatch = false;
  function watchTheme() {
    if (themeWatch) return;
    themeWatch = true;
    new MutationObserver(syncThemes).observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
    try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemes); } catch (e) { /* old engine */ }
  }

  // Creates a host element with an open shadow root and the shared styles.
  // `open` (not closed) so accessibility tools and tests can see inside; the
  // page gains nothing from reading it.
  function createHost(className) {
    const host = document.createElement('div');
    host.className = className || '';
    host.setAttribute('data-metagroove', '');
    host.setAttribute('data-theme', pageTheme());
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = MG.uiStyles || '';
    root.append(style);
    hosts.add(host);
    watchTheme();
    return { host, root };
  }

  function releaseHost(host) {
    hosts.delete(host);
    host.remove();
  }

  // === Status badge ===
  // api: { getState() → { enabled, hidden, scanned, pruned, busy, scan, reveal,
  //        filters, prefs }, setReveal(bool), setEnabled(bool), stopScan(),
  //        canStop() }

  const CORNERS = {
    br: { bottom: '20px', right: '20px' },
    bl: { bottom: '20px', left: '20px' },
    tr: { top: '72px', right: '20px' },      // below YouTube's masthead
    tl: { top: '72px', left: '20px' }
  };

  // A fullscreen video owns the screen: the badge steps aside. YouTube puts
  // the whole page in fullscreen (so a fixed badge stays on top of the video)
  // and also marks its player; either signal is enough.
  function isVideoFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement ||
      document.querySelector('ytd-watch-flexy[fullscreen], ytd-app[fullscreen], .html5-video-player.ytp-fullscreen'));
  }

  function createStatusBadge(api) {
    let hostRef = null;
    let rootRef = null;
    let pill = null;           // the frame around the two buttons
    let power = null;
    let more = null;
    let panel = null;
    let open = false;
    let lastKey = '';
    let lastHidden = null;     // the last settled count, to pulse when a change moves it
    let panelStrip = null;     // the panel's year strip, kept so its bars move
    let fullscreenWatch = false;

    function syncFullscreen() {
      if (!hostRef) return;
      const full = isVideoFullscreen();
      hostRef.style.display = full ? 'none' : '';
      if (full && open) setOpen(false);
    }

    function watchFullscreen() {
      if (fullscreenWatch) return;
      fullscreenWatch = true;
      ['fullscreenchange', 'webkitfullscreenchange'].forEach(name => document.addEventListener(name, syncFullscreen));
      // YouTube's own fullscreen attribute can land a frame after the event.
      document.addEventListener('fullscreenchange', () => setTimeout(syncFullscreen, 250));
    }

    function mount() {
      if (hostRef) return;
      const { host, root } = createHost('metagroove-badge');
      hostRef = host;
      rootRef = root;
      host.style.position = 'fixed';
      host.style.zIndex = '2147483000';

      power = h('button', { type: 'button', class: 'mgb-lamp', role: 'switch', on: { click: toggle } });
      more = h('button', { type: 'button', class: 'mgb-more', on: { click: () => (api.getState().enabled ? setOpen(!open) : toggle()) } });
      pill = h('div', { class: 'mgb-pill', role: 'group', aria: { label: 'MetaGroove' } }, power, more);
      panel = h('div', { class: 'mgb-panel', id: 'mgb-panel', role: 'dialog', aria: { label: 'MetaGroove' }, hidden: true });
      const wrap = h('div', { class: 'mgb' }, panel, pill);
      root.append(wrap);

      root.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); more.focus(); }
      });
      document.addEventListener('pointerdown', (e) => {
        if (open && !e.composedPath().includes(hostRef)) setOpen(false);
      }, true);

      (document.body || document.documentElement).append(host);
      watchFullscreen();
      syncFullscreen();
    }

    function unmount() {
      if (!hostRef) return;
      releaseHost(hostRef);
      hostRef = rootRef = pill = power = more = panel = null;
      open = false;
      lastKey = '';
      lastHidden = null;
      panelStrip = null;
    }

    // Filters on or off, in this tab only. With no filter chosen yet there is
    // nothing to turn on: the popup asks for the years.
    function toggle() {
      const s = api.getState();
      if (s.enabled) { setOpen(false); api.setEnabled(false); return; }
      if (MG.schema.hasActiveFilters(s.filters)) api.setEnabled(true);
      else MG.sendMessage({ action: MG.MSG.UI_OPEN, target: 'popup' });
    }

    function setOpen(next) {
      open = next;
      if (!pill) return;
      more.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
      if (open) {
        renderPanel(api.getState());
        const first = panel.querySelector('button');
        if (first) first.focus();
      }
    }

    function describe(s) {
      if (!s.enabled) return { kind: 'off', iconName: 'power', label: t('pgBadgeOff') };
      if (s.busy) {
        // The channel index reads far more than the page shows: count what it read.
        const n = s.scan && s.scan.mode === 'index' && s.scan.progress ? s.scan.progress : s.scanned;
        return { kind: 'busy', iconName: 'refresh', label: t('pgBadgeChecking', [MGUI.format.number(n)]), spin: true };
      }
      // "1 hidden" / "1 nascosto": Italian agrees in number, so one is its own key.
      const count = (key) => (s.hidden === 1 ? t(key + 'One') : t(key, [MGUI.format.number(s.hidden)]));
      if (s.scan && s.scan.partial) return { kind: 'warn', iconName: 'alert', label: count('pgBadgePartial') };
      if (s.scan && s.scan.state === 'stale') return { kind: 'info', iconName: 'info', label: count('pgBadgeStale') };
      if (s.reveal) return { kind: 'reveal', iconName: 'eye', label: count('pgBadgeRevealed') };
      if (s.hidden > 0) return { kind: 'ok', iconName: 'check', label: count('pgBadgeHidden') };
      return { kind: 'ok', iconName: 'check', label: t('pgBadgeOn') };
    }

    function scanText(s) {
      const scan = s.scan || {};
      const reason = scan.stopReason ? ` · ${scan.stopReason}` : '';
      switch (scan.state) {
        case 'running': return t('pgScanRunning');
        case 'done': return scan.mode === 'full' || scan.mode === 'index' ? t('pgScanDone') : t('pgScanLive');
        case 'stopped': return `${t('pgScanStopped')}${reason}`;
        case 'stale': return t('pgScanStale');
        default: return t('pgScanLive');
      }
    }

    // What the page holds, as in the popup: the strip of years and why
    // things were hidden.
    function pageInsight(s) {
      const y = s.filters && s.filters.year;
      const range = y && y.enabled ? { min: y.min, max: y.max } : null;
      const tally = s.getTally ? s.getTally() : { byRule: {}, years: {} };
      const model = MGUI.insight.yearStripModel(tally.years || {}, range, new Date().getFullYear());
      if (model.empty) return null;
      const rows = MGUI.insight.whyHiddenModel(tally.byRule || {}, s.filters || {}, tally.years || {});
      if (panelStrip) panelStrip.mgUpdate(model);
      else {
        panelStrip = MGUI.insight.yearStrip(model, { compact: true });
        panelStrip.dataset.fk = 'strip';
      }
      return h('div', { class: 'mgb-insight' },
        panelStrip,
        rows.length ? MGUI.insight.whyHidden(rows) : null);
    }

    function renderPanel(s) {
      clear(panel);
      const kv = h('dl', { class: 'mgb-kv' },
        h('dt', { text: t('pgPanelChecked') }), h('dd', { text: MGUI.format.number(s.scanned) }),
        h('dt', { text: t('pgPanelHidden') }), h('dd', { text: MGUI.format.number(s.hidden) }),
        s.pruned ? [h('dt', { text: t('pgPanelPruned') }), h('dd', { text: MGUI.format.number(s.pruned) })] : null,
        h('dt', { text: t('pgPanelSearch') }), h('dd', { text: scanText(s) }),
        (s.rows || []).map(r => [h('dt', { text: r.label }), h('dd', { text: r.value })]));

      const actions = h('div', { class: 'mgb-acts' });
      if (api.canStop()) {
        actions.append(h('button', { type: 'button', class: 'mg-btn mg-btn--sm', data: { fk: 'stop' }, on: { click: () => { api.stopScan(); } } }, icon('stop', 13), t('popupScanStop')));
      }
      if (s.enabled) {
        actions.append(h('button', {
          type: 'button', class: 'mg-btn mg-btn--sm', aria: { pressed: !!s.reveal }, data: { fk: 'reveal' },
          on: { click: () => { api.setReveal(!s.reveal); } }
        }, icon(s.reveal ? 'eyeOff' : 'eye', 13), s.reveal ? t('pgPanelHideAgain') : t('pgPanelShowHidden')));
      }
      actions.append(h('button', {
        type: 'button', class: 'mg-btn mg-btn--primary mg-btn--sm', data: { fk: 'open' },
        on: { click: () => MG.sendMessage({ action: MG.MSG.UI_OPEN, target: 'popup' }) }
      }, icon('sliders', 13), t('pgPanelOpen')));

      // MGUI.append skips null children; native append would print "null".
      MGUI.append(panel, [
        h('div', { class: 'mgb-head' },
          h('strong', { class: 'mg-wordmark', text: 'MetaGroove' }),
          h('button', { type: 'button', class: 'mg-icon-btn', aria: { label: t('uiClose') }, on: { click: () => { setOpen(false); more.focus(); } } }, icon('x', 14))),
        h('div', { class: 'mgb-body' },
          h('p', { class: 'mgb-sum', text: MGUI.format.filtersSummary(s.filters) }),
          pageInsight(s),
          kv,
          s.scan && s.scan.partial ? h('p', { class: 'mgb-warn' }, icon('alert', 13), t('pgPanelPartial')) : null,
          actions)]);
    }

    function update() {
      const s = api.getState();
      const prefs = s.prefs || {};
      if (prefs.showStatusBadge === false) { unmount(); return; }
      mount();
      syncFullscreen();
      const corner = CORNERS[prefs.statusBadgeCorner] ? prefs.statusBadgeCorner : 'br';
      if (hostRef.dataset.corner !== corner) {
        hostRef.dataset.corner = corner;
        ['top', 'right', 'bottom', 'left'].forEach(side => { hostRef.style[side] = ''; });
        Object.assign(hostRef.style, CORNERS[corner]);
        rootRef.querySelector('.mgb').dataset.corner = corner;
      }
      if (!s.enabled && open) setOpen(false);
      const d = describe(s);
      // The year range rides on the pill as its band: the years in use, or the
      // ones a click goes back to.
      const y = s.filters && s.filters.year && s.filters.year.enabled ? MGUI.format.yearSummary(s.filters.year) : '';
      const key = `${d.kind}|${d.label}|${y}|${open ? JSON.stringify(s) : ''}`;
      if (key === lastKey) return;
      lastKey = key;
      // A filter change that moved the count answers with one pulse.
      // Only the settled count counts: a rescan passes through partial ones.
      if (!s.busy) {
        if (lastHidden !== null && s.hidden !== lastHidden && Date.now() - (s.stateChangedAt || 0) < 10000) {
          pill.classList.remove('mgb-pill--pulse');
          void pill.offsetWidth;
          pill.classList.add('mgb-pill--pulse');
        }
        lastHidden = s.hidden;
      }
      pill.dataset.kind = d.kind;
      clear(power).append(icon(d.spin ? d.iconName : 'power', 14, d.spin ? 'mgb-spin' : ''));
      const action = t(s.enabled ? 'pgBadgeTurnOff' : 'pgBadgeTurnOn');
      power.setAttribute('aria-checked', String(s.enabled));
      power.setAttribute('aria-label', action);
      power.title = action;
      MGUI.append(clear(more), [
        h('span', { class: 'mgb-label', text: d.label }),
        y ? h('span', { class: 'mg-band mgb-range', aria: { hidden: true }, text: y }) : null]);
      more.setAttribute('aria-label', `MetaGroove: ${d.label}${y ? `, ${y}` : ''}`);
      more.title = s.enabled ? t('pgBadgeDetails') : action;
      if (s.enabled) {
        more.setAttribute('aria-haspopup', 'dialog');
        more.setAttribute('aria-controls', 'mgb-panel');
        more.setAttribute('aria-expanded', String(open));
      } else ['aria-haspopup', 'aria-controls', 'aria-expanded'].forEach(name => more.removeAttribute(name));
      if (open) {
        const active = rootRef.activeElement;
        const focusKey = active && active.dataset ? active.dataset.fk : null;
        renderPanel(s);
        if (focusKey) {
          const again = panel.querySelector(`[data-fk="${focusKey}"]`);
          if (again) again.focus();
        }
      }
    }

    return { update, unmount };
  }

  // The exact year MetaGroove found, set next to the platform's relative date
  // as a small outlined label in the strip face. It lives in the platform's
  // own DOM (no Shadow DOM), so it carries its style inline and takes the
  // colour of the text around it, which suits both light and dark pages.
  function yearTag(year, exact = true) {
    const span = document.createElement('span');
    span.className = 'metagroove-year';
    span.title = exact ? t('mgYearExactTitle') : t('mgYearRangeTitle');
    span.textContent = String(year);
    Object.assign(span.style, {
      display: 'inline-block',
      marginLeft: '6px',
      padding: '0 4px',
      border: '1px solid currentColor',
      borderRadius: '3px',
      font: '600 0.92em/1.35 Bahnschrift, "DIN Condensed", "Roboto Condensed", "Arial Narrow", sans-serif',
      fontStretch: 'semi-condensed',
      fontVariantNumeric: 'tabular-nums',
      verticalAlign: '1px',
      opacity: '0.85'
    });
    return span;
  }

  MG.pageUI = { createHost, releaseHost, pageTheme, syncThemes, createStatusBadge, yearTag };

})();
